"""Switching between recipe and Kitchen Notes article (convert.py)."""

from __future__ import annotations

import pytest

from mealy_worker import articles, convert, jobs
from mealy_worker.models import CanonicalRecipe, Ingredient, Verbatim

REEL = Verbatim(
    kind="reel",
    url="https://instagram.com/reel/x",
    caption="That white stuff is albumin. A 15-minute saltwater soak helps.",
)


def _content():
    body = {"title": "Albumin", "lede": "l", "why": "w", "steps": ["a"], "mistakes": [], "moments": [], "tip": ""}
    return {loc: dict(body) for loc in articles.LOCALES}


class Db:
    def __init__(self, *, member=True, recipes=None, sources=None, arts=None):
        self.member = member
        self.recipes = list(recipes or [])
        self.sources = list(sources or [])
        self.arts = list(arts or [])
        self.inserts = []
        self.deletes = []

    async def select(self, table, match, columns="*"):
        if table == "household_members":
            return [{"user_id": "u"}] if self.member else []
        if table == "recipes":
            return [r for r in self.recipes if all(r.get(k) == v for k, v in match.items())]
        if table == "recipe_sources":
            return [s for s in self.sources if s["recipe_id"] == match["recipe_id"]]
        if table == "articles":
            return [a for a in self.arts if all(a.get(k) == v for k, v in match.items())]
        return []

    async def insert(self, table, rows, returning=False):
        self.inserts.append((table, rows))
        if table == "articles":
            row = {**rows, "id": "new-article"}
            self.arts.append(row)
            return [row]
        if table == "recipes":
            return [{**rows, "id": "new-recipe"}]
        return []

    async def delete(self, table, match):
        self.deletes.append((table, match))


@pytest.fixture(autouse=True)
def quiet(monkeypatch):
    async def info(url):
        return {"uploader": "chef", "thumbnail": "https://cdn.example.com/t.jpg"}

    async def nothing(*a, **k):
        return None

    monkeypatch.setattr(convert, "_reel_info", info)
    monkeypatch.setattr(jobs, "_store_translations", nothing)
    monkeypatch.setattr(jobs, "_tag_recipe", nothing)


def _recipe_db(**kw):
    return Db(
        recipes=[{"id": "r1", "household_id": "hh"}],
        sources=[{"recipe_id": "r1", "kind": "reel", "url": REEL.url, "verbatim": REEL.model_dump()}],
        **kw,
    )


async def test_recipe_becomes_article_and_recipe_is_kept(monkeypatch):
    async def write(v):
        assert v.caption == REEL.caption
        return {"content": _content(), "read_minutes": 2, "technique": None}

    monkeypatch.setattr(articles, "write_reel_article", write)
    db = _recipe_db()
    assert await convert.recipe_to_article("r1", "u", db) == "new-article"
    table, row = db.inserts[0]
    assert table == "articles"
    assert row["kind"] == "reel" and row["slug"] == "reel-r1"
    assert row["source_author"] == "chef"
    assert row["source_verbatim"] == REEL.model_dump()
    assert db.deletes == []  # the app removes the recipe after Undo


async def test_recipe_to_article_reuses_an_earlier_switch(monkeypatch):
    async def write(v):
        raise AssertionError("should not write twice")

    monkeypatch.setattr(articles, "write_reel_article", write)
    db = _recipe_db(arts=[{"id": "old", "household_id": "hh", "slug": "reel-r1"}])
    assert await convert.recipe_to_article("r1", "u", db) == "old"


async def test_recipe_to_article_needs_membership():
    with pytest.raises(convert.ConvertError) as err:
        await convert.recipe_to_article("r1", "u", _recipe_db(member=False))
    assert err.value.status == 404


async def test_recipe_from_photos_cannot_become_article():
    db = Db(
        recipes=[{"id": "r1", "household_id": "hh"}],
        sources=[{"recipe_id": "r1", "kind": "photo", "url": None, "verbatim": {"kind": "photo", "ocr_text": "x"}}],
    )
    with pytest.raises(convert.ConvertError) as err:
        await convert.recipe_to_article("r1", "u", db)
    assert err.value.code == "no_source"


def _article_db(**kw):
    return Db(
        arts=[{
            "id": "a1", "household_id": "hh", "kind": "reel",
            "source_url": REEL.url, "source_verbatim": REEL.model_dump(),
        }],
        **kw,
    )


async def test_article_becomes_recipe_marked_for_review(monkeypatch):
    async def structure(v):
        return CanonicalRecipe(
            title="Saltwater-Soaked Salmon", language="en",
            ingredients=[Ingredient(raw="salmon", name="salmon")], steps=["Soak.", "Dry."],
        )

    monkeypatch.setattr(convert, "structure_text", structure)
    db = _article_db()
    assert await convert.article_to_recipe("a1", "u", db) == "new-recipe"
    tables = [t for t, _ in db.inserts]
    assert tables == ["recipes", "recipe_sources", "recipe_images"]
    recipe = db.inserts[0][1]
    assert recipe["needs_review"] is True
    assert recipe["cover_image_path"] == "https://cdn.example.com/t.jpg"
    assert db.inserts[1][1]["verbatim"] == REEL.model_dump()
    assert db.deletes == []  # the app removes the article after Undo


async def test_technique_guides_cannot_become_recipes():
    db = Db(arts=[{"id": "a1", "household_id": "hh", "kind": "technique", "source_verbatim": None}])
    with pytest.raises(convert.ConvertError) as err:
        await convert.article_to_recipe("a1", "u", db)
    assert err.value.code == "no_source"


async def test_article_with_nothing_to_cook_is_refused(monkeypatch):
    async def structure(v):
        return CanonicalRecipe(title="Tip", language="en", ingredients=[], steps=[])

    monkeypatch.setattr(convert, "structure_text", structure)
    with pytest.raises(convert.ConvertError) as err:
        await convert.article_to_recipe("a1", "u", _article_db())
    assert err.value.code == "no_recipe"
