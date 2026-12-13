"""Kitchen Notes articles (articles.py) and the reel → article path in jobs.py."""

from __future__ import annotations

import pytest

from mealy_worker import articles, jobs
from mealy_worker.models import CanonicalRecipe, IngestResult, Ingredient, Verbatim


def _content(title="Searing"):
    body = {"title": title, "lede": "l", "why": "w", "steps": ["a"], "mistakes": ["m"], "moments": [], "tip": "t"}
    return {loc: dict(body) for loc in articles.LOCALES}


class TestHelpers:
    def test_slugify(self):
        assert articles.slugify("Pasta Water!") == "pasta-water"
        assert articles.slugify("") == "technique"

    def test_clean_content_needs_english(self):
        with pytest.raises(ValueError):
            articles._clean_content({"es": {"title": "Sellar"}})

    def test_clean_content_drops_bad_locales(self):
        raw = _content()
        raw["it"] = "nope"
        cleaned = articles._clean_content(raw)
        assert set(cleaned) == {"en", "es", "fr"}
        assert cleaned["en"]["steps"] == ["a"]

    def test_parse_uses_drops_out_of_range(self):
        recipes = [{"id": "r1", "title": "Lomo", "steps": ["cut", "sear"]}]
        uses = articles.parse_uses(
            [
                {"recipe": 1, "step": 2, "slug": "searing"},
                {"recipe": 1, "step": 2, "slug": "Searing"},  # duplicate after slugify
                {"recipe": 2, "step": 1, "slug": "x"},  # no such recipe
                {"recipe": 1, "step": 9, "slug": "x"},  # no such step
                {"recipe": "a", "step": 1, "slug": "x"},
            ],
            recipes,
        )
        assert [(u["recipe_id"], u["step_index"], u["slug"]) for u in uses] == [("r1", 1, "searing")]

    def test_full_recipe_is_never_an_article(self):
        full = CanonicalRecipe(
            title="T", language="en",
            ingredients=[Ingredient(raw=x, name=x) for x in "abc"],
            steps=["1", "2"], confidence=0.9,
        )
        assert articles.looks_like_full_recipe(full)
        assert not articles.looks_like_full_recipe(None)
        thin = full.model_copy(update={"ingredients": full.ingredients[:1]})
        assert not articles.looks_like_full_recipe(thin)


class SyncDb:
    def __init__(self, existing=None, recipes=None):
        self.articles = list(existing or [])
        self.recipes = list(recipes or [])
        self.inserts = []
        self.updates = []

    async def select(self, table, match, columns="*"):
        if table == "articles":
            return list(self.articles)
        if table == "recipes":
            return list(self.recipes)
        if table == "household_members":
            return [{"user_id": "u"}]
        return []

    async def insert(self, table, rows, returning=False):
        self.inserts.append((table, rows))
        if table == "articles":
            row = {**rows, "id": f"a-{rows['slug']}"}
            self.articles.append(row)
            return [row] if returning else []
        return []

    async def update(self, table, match, values, returning=False):
        self.updates.append((table, match, values))
        return []


async def test_sync_writes_starters_tags_and_new_guides(monkeypatch):
    written = []

    async def fake_write(name, examples=None):
        written.append(name)
        return {"content": _content(name), "read_minutes": 3}

    async def fake_tag(batch, known):
        assert ("searing", "Searing meat") in known
        return [
            {"recipe_id": "r1", "step_index": 1, "slug": "searing", "name": None, "title": "Lomo"},
            {"recipe_id": "r1", "step_index": 0, "slug": "velveting", "name": "Velveting", "title": "Lomo"},
        ]

    monkeypatch.setattr(articles, "write_technique_article", fake_write)
    monkeypatch.setattr(articles, "tag_batch", fake_tag)
    existing = [
        {"id": f"a-{slug}", "slug": slug, "kind": "technique", "content": _content(name)}
        for slug, name in articles.STARTER_TECHNIQUES
        if slug != "searing"
    ]
    db = SyncDb(existing, [{"id": "r1", "title": "Lomo", "steps": ["cut", "sear"]}, {"id": "r2", "steps": []}])
    stats = await articles.sync_household(db, "hh")

    assert written == ["Searing meat", "Velveting"]
    links = [rows for t, rows in db.inserts if t == "recipe_techniques"][0]
    assert {(l["article_id"], l["step_index"]) for l in links} == {("a-searing", 1), ("a-velveting", 0)}
    assert all(l["household_id"] == "hh" for l in links)
    # only recipes with steps are marked tagged
    assert db.updates[-1][1] == {"id": ("r1",)}
    assert stats == {"guides": 2, "tagged": 1, "links": 2}


async def test_sync_leaves_batch_untagged_when_model_fails(monkeypatch):
    async def boom(batch, known):
        raise RuntimeError("down")

    monkeypatch.setattr(articles, "tag_batch", boom)
    existing = [{"id": f"a-{s}", "slug": s, "kind": "technique", "content": _content()} for s, _ in articles.STARTER_TECHNIQUES]
    db = SyncDb(existing, [{"id": "r1", "title": "x", "steps": ["a"]}])
    await articles.sync_household(db, "hh")
    assert db.updates == []


# --- jobs: reel → article -----------------------------------------------------

from test_jobs import JOB, FakeDb


def _reel(canonical=None):
    return IngestResult(
        verbatim=Verbatim(kind="reel", url=JOB["input"], caption="tip", transcript="always use pasta water"),
        canonical=canonical,
        author="chef",
    )


@pytest.fixture
def reel_db(monkeypatch):
    db = FakeDb(dict(JOB))
    monkeypatch.setattr(jobs, "get_db", lambda: db)

    async def no_translations(*a):
        return None

    monkeypatch.setattr(jobs, "_store_translations", no_translations)
    return db


async def test_technique_reel_becomes_an_article(reel_db, monkeypatch):
    async def fake_ingest(db, job):
        return _reel()

    async def classify(v):
        return "technique"

    async def write(v):
        return {"content": _content("Pasta water"), "read_minutes": 2, "technique": "Pasta water"}

    monkeypatch.setattr(jobs, "_ingest", fake_ingest)
    monkeypatch.setattr(articles, "classify_reel", classify)
    monkeypatch.setattr(articles, "write_reel_article", write)
    await jobs.run_capture_job("job-1", "u-1")

    table, row = reel_db.inserts[0]
    assert table == "articles" and len(reel_db.inserts) == 1
    assert row["kind"] == "reel" and row["slug"] == "reel-job-1"
    assert row["source_author"] == "chef"
    assert row["source_verbatim"]["transcript"] == "always use pasta water"
    done = reel_db.updates[-1][2]
    assert done == {"status": "done", "article_id": "recipe-1", "updated_at": done["updated_at"]}


async def test_full_recipe_reel_is_never_classified(reel_db, monkeypatch):
    full = CanonicalRecipe(
        title="T", language="en",
        ingredients=[Ingredient(raw=x, name=x) for x in "abc"],
        steps=["1", "2"], confidence=0.9,
    )

    async def fake_ingest(db, job):
        return _reel(full)

    async def classify(v):
        raise AssertionError("should not classify a full recipe")

    monkeypatch.setattr(jobs, "_ingest", fake_ingest)
    monkeypatch.setattr(articles, "classify_reel", classify)
    await jobs.run_capture_job("job-1", "u-1")
    assert [t for t, _ in reel_db.inserts][:2] == ["recipes", "recipe_sources"]


async def test_classifier_failure_falls_back_to_recipe_path(reel_db, monkeypatch):
    async def fake_ingest(db, job):
        return _reel()

    async def classify(v):
        raise RuntimeError("model down")

    monkeypatch.setattr(jobs, "_ingest", fake_ingest)
    monkeypatch.setattr(articles, "classify_reel", classify)
    await jobs.run_capture_job("job-1", "u-1")
    # no canonical → the old no_recipe failure, unchanged
    assert reel_db.updates[-1][2]["error"] == jobs.ERROR_NO_RECIPE


# --- jobs: the person's "Save it as" choice -----------------------------------


def _full_recipe():
    return CanonicalRecipe(
        title="T", language="en",
        ingredients=[Ingredient(raw=x, name=x) for x in "abc"],
        steps=["1", "2"], confidence=0.9,
    )


async def _no_classify(v):
    raise AssertionError("the person chose; Mealy must not classify")


async def _write(v):
    return {"content": _content("Guide"), "read_minutes": 3, "technique": None}


async def test_save_as_article_writes_one_even_for_a_full_recipe(reel_db, monkeypatch):
    async def fake_ingest(db, job):
        return _reel(_full_recipe())

    monkeypatch.setattr(jobs, "_ingest", fake_ingest)
    monkeypatch.setattr(articles, "classify_reel", _no_classify)
    monkeypatch.setattr(articles, "write_reel_article", _write)
    await jobs.run_capture_job("job-1", "u-1", "article")
    assert [t for t, _ in reel_db.inserts] == ["articles"]
    assert reel_db.updates[-1][2]["article_id"] == "recipe-1"


async def test_save_as_recipe_never_writes_an_article(reel_db, monkeypatch):
    async def fake_ingest(db, job):
        return _reel(_full_recipe())

    async def no_write(v):
        raise AssertionError("recipe was chosen")

    monkeypatch.setattr(jobs, "_ingest", fake_ingest)
    monkeypatch.setattr(articles, "classify_reel", _no_classify)
    monkeypatch.setattr(articles, "write_reel_article", no_write)
    await jobs.run_capture_job("job-1", "u-1", "recipe")
    assert [t for t, _ in reel_db.inserts][:2] == ["recipes", "recipe_sources"]


async def test_save_as_article_works_for_a_web_page(reel_db, monkeypatch):
    reel_db.job["kind"] = "url"
    seen = {}

    async def fake_ingest(db, job):
        return IngestResult(
            verbatim=Verbatim(kind="url", url=job["input"], page_text="How to sear a steak"),
            canonical=None,
        )

    async def write(v):
        seen["kind"] = v.kind
        return await _write(v)

    monkeypatch.setattr(jobs, "_ingest", fake_ingest)
    monkeypatch.setattr(articles, "write_reel_article", write)
    await jobs.run_capture_job("job-1", "u-1", "article")
    assert seen == {"kind": "url"}
    assert [t for t, _ in reel_db.inserts] == ["articles"]


async def test_save_as_article_falls_back_to_recipe_when_writing_fails(reel_db, monkeypatch):
    async def fake_ingest(db, job):
        return _reel(_full_recipe())

    async def broken(v):
        raise RuntimeError("model down")

    monkeypatch.setattr(jobs, "_ingest", fake_ingest)
    monkeypatch.setattr(articles, "write_reel_article", broken)
    await jobs.run_capture_job("job-1", "u-1", "article")
    assert [t for t, _ in reel_db.inserts][:2] == ["recipes", "recipe_sources"]


def test_verbatim_block_caps_page_text():
    block = articles._verbatim_block(Verbatim(kind="url", page_text="x" * 50_000))
    assert "<page_text>" in block and len(block) < articles.PAGE_TEXT_LIMIT + 100
    assert articles.has_article_words(Verbatim(kind="url", json_ld={"name": "x"}))
    assert not articles.has_article_words(Verbatim(kind="url", url="https://a.b"))


def test_job_body_defaults_to_auto():
    from mealy_worker.main import JobBody

    assert JobBody(job_id="j").save_as == "auto"
    with pytest.raises(ValueError):
        JobBody(job_id="j", save_as="other")
