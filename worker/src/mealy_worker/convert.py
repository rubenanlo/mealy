"""Switch an imported item between a recipe and a Kitchen Notes article.

Both directions rebuild the new item from the verbatim capture that is
already stored (``recipe_sources.verbatim`` / ``articles.source_verbatim``),
so nothing is fetched again except, best effort, a reel's metadata for its
author or thumbnail. The old item is never touched here: the app removes it
only after its Undo window passes, so a failure or an app closed mid-way
leaves both items rather than neither.
"""

from __future__ import annotations

import asyncio

from . import articles, jobs
from .db import SupabaseDb
from .ingest import social
from .models import IngestResult, Verbatim
from .structure import structure_text


class ConvertError(Exception):
    """Maps to an HTTP status in main.py."""

    def __init__(self, status: int, code: str) -> None:
        super().__init__(code)
        self.status = status
        self.code = code


# Captures an article can be written from: a shared reel or web page.
ARTICLE_SOURCE_KINDS = ("reel", "url")


async def _member(db: SupabaseDb, household_id: str, user_id: str) -> bool:
    rows = await db.select(
        "household_members", {"household_id": household_id, "user_id": user_id}, "user_id"
    )
    return bool(rows)


async def _reel_info(url: str | None) -> dict:
    """yt-dlp metadata (author, thumbnail); {} on any failure."""
    if not url:
        return {}
    try:
        return await asyncio.to_thread(social._extract_info, url)
    except Exception:  # noqa: BLE001 — extras only
        return {}


async def recipe_to_article(recipe_id: str, user_id: str, db: SupabaseDb | None = None) -> str:
    """Write a Kitchen Notes article from a recipe's stored capture; returns
    the article id. The recipe itself is left as it is."""
    db = db or jobs.get_db()
    recipes = await db.select("recipes", {"id": recipe_id}, "id,household_id")
    if not recipes or not await _member(db, recipes[0]["household_id"], user_id):
        raise ConvertError(404, "not_found")
    household_id = recipes[0]["household_id"]
    sources = await db.select("recipe_sources", {"recipe_id": recipe_id}, "kind,url,verbatim")
    if not sources or not sources[0].get("verbatim"):
        raise ConvertError(422, "no_source")
    verbatim = Verbatim.model_validate(sources[0]["verbatim"])
    if verbatim.kind not in ARTICLE_SOURCE_KINDS or not articles.has_article_words(verbatim):
        raise ConvertError(422, "no_source")

    slug = f"reel-{recipe_id}"
    existing = await db.select("articles", {"household_id": household_id, "slug": slug}, "id")
    if existing:  # switched before and kept both: reuse that article
        return existing[0]["id"]

    written, info = await asyncio.gather(
        articles.write_reel_article(verbatim),
        _reel_info(verbatim.url) if verbatim.kind == "reel" else asyncio.sleep(0, {}),
    )
    guides = await db.select("articles", {"household_id": household_id, "kind": "technique"}, "slug")
    row = articles.reel_article_row(
        household_id=household_id,
        created_by=user_id,
        job_id=recipe_id,
        url=sources[0].get("url"),
        author=info.get("uploader") or info.get("channel") or info.get("uploader_id"),
        verbatim=verbatim,
        written=written,
        known_slugs={g["slug"] for g in guides},
    )
    inserted = await db.insert("articles", row, returning=True)
    return inserted[0]["id"]


async def article_to_recipe(article_id: str, user_id: str, db: SupabaseDb | None = None) -> str:
    """Build a recipe from an article's stored capture; returns the recipe id.
    The new recipe is marked needs review. The article is left as it is."""
    db = db or jobs.get_db()
    found = await db.select(
        "articles", {"id": article_id}, "id,household_id,kind,source_url,source_verbatim"
    )
    if not found or not await _member(db, found[0]["household_id"], user_id):
        raise ConvertError(404, "not_found")
    article = found[0]
    if article["kind"] != "reel" or not article.get("source_verbatim"):
        raise ConvertError(422, "no_source")
    verbatim = Verbatim.model_validate(article["source_verbatim"])
    if not articles.has_article_words(verbatim):
        raise ConvertError(422, "no_source")

    canonical, info = await asyncio.gather(
        structure_text(verbatim),
        _reel_info(verbatim.url) if verbatim.kind == "reel" else asyncio.sleep(0, {}),
    )
    if not canonical.ingredients and not canonical.steps:
        raise ConvertError(422, "no_recipe")
    thumbnail = info.get("thumbnail")
    result = IngestResult(
        verbatim=verbatim,
        canonical=canonical,
        needs_review=True,
        image_urls=[thumbnail] if thumbnail else [],
    )
    recipe, source, images = jobs.recipe_rows(
        result,
        household_id=article["household_id"],
        created_by=user_id,
        source_url=article.get("source_url"),
    )
    inserted = await db.insert("recipes", recipe, returning=True)
    recipe_id = inserted[0]["id"]
    await db.insert("recipe_sources", {**source, "recipe_id": recipe_id})
    if images:
        await db.insert("recipe_images", [{**img, "recipe_id": recipe_id} for img in images])
    try:
        await jobs._store_translations(db, recipe_id, {**recipe, "ingredients": canonical.ingredients})
    except Exception:  # noqa: BLE001 — translations never fail the switch
        pass
    try:
        await jobs._tag_recipe(db, article["household_id"], recipe_id, recipe)
    except Exception:  # noqa: BLE001 — tagging never fails the switch
        pass
    return recipe_id
