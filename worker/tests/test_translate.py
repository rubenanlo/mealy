"""Recipe translation endpoint. The Anthropic client is always mocked."""

from types import SimpleNamespace

import pytest

from mealy_worker import structure, translate
from mealy_worker.models import Ingredient


class FakeClient:
    def __init__(self, tool_input: dict):
        self.calls: list[dict] = []
        self._tool_input = tool_input
        self.messages = SimpleNamespace(create=self._create)

    async def _create(self, **kwargs):
        self.calls.append(kwargs)
        return SimpleNamespace(content=[SimpleNamespace(type="tool_use", input=self._tool_input)])


def _reply(steps_es=None):
    return {
        "source_language": "fr",
        "translations": {
            "en": {
                "title": "Vegetable soup",
                "ingredients": [
                    {"raw": "1 onion", "quantity": 1.0, "unit": None,
                     "name": "onion", "group": None, "fodmap": "high"}
                ],
                "steps": ["Slice the onion.", "Cook 30 min."],
            },
            "es": {
                "title": "Sopa de verduras",
                "ingredients": [
                    {"raw": "1 cebolla", "quantity": 1.0, "unit": None,
                     "name": "cebolla", "group": None, "fodmap": "high"}
                ],
                "steps": steps_es or ["Corta la cebolla.", "Cocina 30 min."],
            },
            "it": {
                "title": "Zuppa di verdure",
                "ingredients": [
                    {"raw": "1 cipolla", "quantity": 1.0, "unit": None,
                     "name": "cipolla", "group": None, "fodmap": "high"}
                ],
                "steps": ["Affetta la cipolla.", "Cuoci 30 min."],
            },
        },
    }


def _request():
    return translate.TranslateRequest(
        title="Soupe de légumes",
        language="fr",
        ingredients=[Ingredient(raw="1 oignon", quantity=1.0, name="oignon", fodmap="high")],
        steps=["Émincer l'oignon.", "Cuire 30 min."],
    )


async def test_translate_reaches_the_model_and_validates(monkeypatch):
    fake = FakeClient(_reply())
    monkeypatch.setattr(structure, "get_anthropic_client", lambda: fake)
    response = await translate.translate_recipe(_request())
    assert len(fake.calls) == 1
    assert fake.calls[0]["model"] == "claude-haiku-4-5"
    assert response.source_language == "fr"
    assert set(response.translations) == {"en", "es", "it"}
    assert response.translations["es"].title == "Sopa de verduras"
    # The source text reaches the prompt.
    assert "1 oignon" in fake.calls[0]["messages"][0]["content"][0]["text"]


async def test_source_language_is_excluded_from_targets(monkeypatch):
    fake = FakeClient(_reply())
    monkeypatch.setattr(structure, "get_anthropic_client", lambda: fake)
    response = await translate.translate_recipe(_request())
    assert "fr" not in response.translations


async def test_fidelity_guard_rejects_dropped_steps(monkeypatch):
    # The es translation loses a step: the module must refuse rather than
    # silently persist an unfaithful translation.
    fake = FakeClient(_reply(steps_es=["Corta la cebolla."]))
    monkeypatch.setattr(structure, "get_anthropic_client", lambda: fake)
    with pytest.raises(ValueError, match="es"):
        await translate.translate_recipe(_request())


def _english_request(stated="fr"):
    return translate.TranslateRequest(
        title="French Onion Soup",
        language=stated,
        ingredients=[Ingredient(raw="3 pounds yellow onions", quantity=3.0, unit="pounds", name="onions")],
        steps=[
            "Melt the butter in a heavy pot over medium heat and add the onions.",
            "Cook for 40 minutes, stirring until the onions are golden, then add the broth.",
        ],
    )


def _content(title, steps):
    return {
        "title": title,
        "ingredients": [{"raw": "x", "quantity": 3.0, "unit": None, "name": "x", "group": None, "fodmap": None}],
        "steps": steps,
    }


async def test_english_text_wins_over_a_wrong_stored_french(monkeypatch):
    # The NYT recipe came in labelled "fr". The text is English, so English is
    # the source, French is a real target, and the model's echo of "fr" is ignored.
    req = _english_request()
    fake = FakeClient(
        {
            "source_language": "fr",
            "translations": {
                "es": _content("Sopa de cebolla", ["Derrite.", "Cocina."]),
                "fr": _content("Soupe à l'oignon", ["Faites fondre.", "Faites cuire."]),
                "it": _content("Zuppa di cipolle", ["Sciogli.", "Cuoci."]),
            },
        }
    )
    monkeypatch.setattr(structure, "get_anthropic_client", lambda: fake)
    response = await translate.translate_recipe(req)
    assert response.source_language == "en"
    assert set(response.translations) == {"es", "fr", "it"}
    prompt = fake.calls[0]["messages"][0]["content"][0]["text"]
    assert "Target languages: es, fr, it" in prompt


async def test_a_copied_target_reveals_the_source(monkeypatch):
    # Too little text to detect: the model "translates" into en by copying,
    # so en is the source, and the missing fr is fetched in a second call.
    req = translate.TranslateRequest(
        title="Rice", language="fr",
        ingredients=[Ingredient(raw="rice", name="rice")], steps=["Boil rice."],
    )
    first = {
        "source_language": "fr",
        "translations": {
            "en": _content("Rice", ["Boil rice."]),
            "es": _content("Arroz", ["Hierve el arroz."]),
            "it": _content("Riso", ["Lessa il riso."]),
        },
    }
    second = {"source_language": "en", "translations": {"fr": _content("Riz", ["Faites bouillir le riz."])}}
    replies = iter([first, second])
    calls = []

    async def create(**kwargs):
        calls.append(kwargs)
        return SimpleNamespace(content=[SimpleNamespace(type="tool_use", input=next(replies))])

    monkeypatch.setattr(
        structure, "get_anthropic_client", lambda: SimpleNamespace(messages=SimpleNamespace(create=create))
    )
    response = await translate.translate_recipe(req)
    assert response.source_language == "en"
    assert set(response.translations) == {"es", "fr", "it"}
    assert len(calls) == 2
