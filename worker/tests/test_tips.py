"""Recipe tips: only the source's own tips, word for word (tips.py)."""

from types import SimpleNamespace

from mealy_worker import jobs, structure, tips, translate
from mealy_worker.models import CanonicalRecipe, IngestResult, Ingredient, Verbatim

SOURCE = (
    "Cordero lechal guisado\n"
    "1. Rehoga el cordero.\n2. Añade el vino.\n"
    "Consejos\n"
    "- El caldo, siempre sin sal: la sal se ajusta en el guiso.\n"
    "- Pide al carnicero los huesos del mismo cordero al comprarlo.\n"
)


class Fake:
    def __init__(self, tool_input: dict):
        self.calls: list[dict] = []
        self._tool_input = tool_input
        self.messages = SimpleNamespace(create=self._create)

    async def _create(self, **kwargs):
        self.calls.append(kwargs)
        return SimpleNamespace(content=[SimpleNamespace(type="tool_use", input=self._tool_input)])


def test_source_tips_keeps_only_verbatim_tips():
    found = tips.source_tips(
        [
            "- El caldo, siempre sin sal: la sal se ajusta en el guiso.",
            "Sirve con patatas fritas.",  # not in the source: invented
            "El caldo, siempre sin sal: la sal se ajusta en el guiso.",  # duplicate
            "pide al carnicero los huesos   del mismo cordero al comprarlo.",
        ],
        SOURCE,
    )
    assert found == [
        "El caldo, siempre sin sal: la sal se ajusta en el guiso.",
        "pide al carnicero los huesos   del mismo cordero al comprarlo.",
    ]


def test_mentions_tips_in_the_app_languages():
    assert tips.mentions_tips("Trucos y consejos")
    assert tips.mentions_tips("Nos astuces")
    assert tips.mentions_tips("I consigli dello chef")
    assert not tips.mentions_tips("Rehoga el cordero y añade el vino.")


def test_json_ld_howtotip_becomes_a_tip_not_a_step():
    recipe = structure.recipe_from_json_ld(
        {
            "name": "Guiso",
            "inLanguage": "es",
            "recipeIngredient": ["1 kg cordero", "1 cebolla"],
            "recipeInstructions": [
                {"@type": "HowToStep", "text": "Rehoga el cordero."},
                {"@type": "HowToTip", "text": "Mejor de un día para otro."},
                {"@type": "HowToStep", "text": "Cuece 2 horas."},
            ],
        }
    )
    assert recipe is not None
    assert recipe.steps == ["Rehoga el cordero.", "Cuece 2 horas."]
    assert recipe.tips == ["Mejor de un día para otro."]


async def test_structure_text_drops_tips_the_model_invented(monkeypatch):
    fake = Fake(
        {
            "title": "Cordero lechal guisado",
            "language": "es",
            "ingredients": [{"raw": "1 kg cordero", "name": "cordero"}],
            "steps": ["Rehoga el cordero.", "Añade el vino."],
            "tips": [
                "El caldo, siempre sin sal: la sal se ajusta en el guiso.",
                "Acompaña con un buen tinto.",
            ],
            "confidence": 0.9,
        }
    )
    monkeypatch.setattr(structure, "get_anthropic_client", lambda: fake)
    recipe = await structure.structure_text(Verbatim(kind="paste", pasted=SOURCE))
    assert recipe.tips == ["El caldo, siempre sin sal: la sal se ajusta en el guiso."]
    assert "tips" in structure.SYSTEM_PROMPT.lower()


async def test_page_tips_skip_the_model_when_the_page_mentions_none(monkeypatch):
    fake = Fake({"tips": ["x"]})
    monkeypatch.setattr(structure, "get_anthropic_client", lambda: fake)
    found = await tips.find_page_tips(
        Verbatim(kind="url", page_text="Rehoga el cordero."), ["Rehoga el cordero."]
    )
    assert found == [] and fake.calls == []


async def test_page_tips_are_copied_and_never_repeat_a_step(monkeypatch):
    fake = Fake(
        {
            "tips": [
                "Pide al carnicero los huesos del mismo cordero al comprarlo.",
                "Añade el vino.",  # a step, not a tip
                "Un tip que la página no tiene.",
            ]
        }
    )
    monkeypatch.setattr(structure, "get_anthropic_client", lambda: fake)
    found = await tips.find_page_tips(Verbatim(kind="url", page_text=SOURCE), ["Añade el vino."])
    assert found == ["Pide al carnicero los huesos del mismo cordero al comprarlo."]


async def test_page_tips_failure_gives_no_tips(monkeypatch):
    def boom():
        raise RuntimeError("no key")

    monkeypatch.setattr(structure, "get_anthropic_client", boom)
    assert await tips.find_page_tips(Verbatim(kind="url", page_text=SOURCE), []) == []


def _result(tip_list: list[str]) -> IngestResult:
    return IngestResult(
        verbatim=Verbatim(kind="paste", pasted=SOURCE),
        canonical=CanonicalRecipe(
            title="Guiso",
            language="es",
            ingredients=[Ingredient(raw="1 kg cordero", name="cordero")],
            steps=["Rehoga el cordero."],
            tips=tip_list,
            confidence=0.9,
        ),
        needs_review=False,
    )


def test_recipe_rows_send_tips_only_when_there_are_some():
    with_tips, _, _ = jobs.recipe_rows(_result(["Sin sal."]), household_id="h", created_by="u", source_url=None)
    without, _, _ = jobs.recipe_rows(_result([]), household_id="h", created_by="u", source_url=None)
    assert with_tips["tips"] == ["Sin sal."]
    assert "tips" not in without


def _translation(tip_list: list[str]) -> dict:
    return {
        "title": "Stew",
        "ingredients": [{"raw": "1 kg lamb", "name": "lamb"}],
        "steps": ["Brown the lamb."],
        "tips": tip_list,
    }


async def test_translation_keeps_aligned_tips_and_drops_misaligned_ones(monkeypatch):
    fake = Fake(
        {
            "source_language": "es",
            "translations": {
                "en": _translation(["No salt.", "Ask the butcher."]),
                "fr": _translation(["Sans sel."]),  # one tip lost
                "it": _translation(["Senza sale.", "Chiedi al macellaio."]),
            },
        }
    )
    monkeypatch.setattr(structure, "get_anthropic_client", lambda: fake)
    reply = await translate.translate_recipe(
        translate.TranslateRequest(
            title="Guiso",
            language="es",
            ingredients=[Ingredient(raw="1 kg cordero", name="cordero")],
            steps=["Rehoga el cordero."],
            tips=["Sin sal.", "Pide los huesos al carnicero."],
        )
    )
    assert reply.translations["en"].tips == ["No salt.", "Ask the butcher."]
    assert reply.translations["fr"].tips == []
    assert "Tips:" in fake.calls[0]["messages"][0]["content"][0]["text"]
