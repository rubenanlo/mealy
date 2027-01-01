"""Background capture job runner (true background capture).

The app inserts a ``capture_jobs`` row and POSTs ``/jobs/run``; this module
fetches the job, runs the same ingestion pipeline as the synchronous routes,
and persists the recipe itself with the service role. The row mapping
mirrors the app's ``persistIngestResult`` (app/src/lib/worker.ts) for the
no-local-media case, and the translation pass mirrors ``translateAndStore``
(app/src/lib/translations.ts).

Status transitions: pending → processing → done | failed. A failed job can
be re-queued (the app resets it to pending and pings again).
"""

from __future__ import annotations

from datetime import datetime, timezone

from . import articles
from .db import SupabaseDb
from .duplicates import find_duplicate
from .ingest.media import ingest_images, ingest_pdf
from .ingest.social import ingest_social
from .ingest.url import ingest_url
from .models import IngestResult, Verbatim
from .structure import structure_text
from .translate import TranslateRequest, translate_recipe

MEDIA_BUCKET = "recipe-media"

ERROR_NO_RECIPE = "no_recipe"
# The site put up a bot wall (NYT Cooking's DataDome since Dec 2026).
ERROR_SITE_BLOCKED = "site_blocked"


def get_db() -> SupabaseDb:
    """Indirection point so tests can monkeypatch the client."""
    return SupabaseDb()


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def recipe_rows(
    result: IngestResult,
    *,
    household_id: str,
    created_by: str,
    source_url: str | None,
    media_paths: list[str] | None = None,
) -> tuple[dict, dict, list[dict]]:
    """Pure mirror of the app's persistIngestResult row shapes: recipes +
    source + gallery rows. ``media_paths`` are Storage paths of uploaded
    photos/PDF pages; like the app, they lead the gallery and become the
    cover when no remote image exists.

    The verbatim layer passes through byte-identical (spec §3.1): one
    ``model_dump`` of the exact object the pipeline produced.
    """
    canonical = result.canonical
    if canonical is None:
        raise ValueError("recipe_rows requires a canonical recipe")
    media_paths = media_paths or []
    remote_images = [u for u in result.image_urls if u.startswith("https://")]
    gallery = media_paths + remote_images
    recipe = {
        "household_id": household_id,
        "title": canonical.title,
        "language": canonical.language,
        "servings": canonical.servings,
        "prep_minutes": canonical.prep_minutes,
        "cook_minutes": canonical.cook_minutes,
        "dish_type": canonical.dish_type,
        "tags": canonical.tags,
        "ingredients": [i.model_dump() for i in canonical.ingredients],
        "steps": canonical.steps,
        "nutrition": canonical.nutrition,
        "cover_image_path": remote_images[0] if remote_images else (media_paths[0] if media_paths else None),
        "needs_review": result.needs_review,
        "created_by": created_by,
    }
    # Only sent when there are tips, so a recipe without any writes exactly
    # the row it always did (0047 adds the column).
    if canonical.tips:
        recipe["tips"] = canonical.tips
    source = {
        "kind": result.verbatim.kind,
        "url": result.verbatim.url or source_url,
        "verbatim": result.verbatim.model_dump(),
        "media_paths": media_paths,
    }
    images = [
        {"storage_path": path, "position": i, "is_cover": i == 0}
        for i, path in enumerate(gallery)
    ]
    return recipe, source, images


PAGE_HTML_MIME = "text/html"
# The edge function caps uploads too; this guards against anything bigger.
PAGE_HTML_MAX_BYTES = 3_000_000


def _page_files(job: dict) -> list[dict]:
    return [m for m in (job.get("media") or []) if m.get("mime") == PAGE_HTML_MIME]


def _photo_paths(job: dict) -> list[str]:
    """Uploaded photos/PDF pages; a shared page's HTML is not a photo."""
    return [m["path"] for m in (job.get("media") or []) if m.get("mime") != PAGE_HTML_MIME]


async def _page_html(db: SupabaseDb, job: dict) -> str | None:
    """HTML of the page the user had open, when their Shortcut sent it."""
    files = _page_files(job)
    if not files:
        return None
    try:
        blob = await db.download(MEDIA_BUCKET, files[0]["path"])
    except Exception:
        return None  # fall back to fetching the URL ourselves
    if len(blob) > PAGE_HTML_MAX_BYTES:
        return None
    return blob.decode("utf-8", errors="replace")


async def _ingest(db: SupabaseDb, job: dict) -> IngestResult:
    kind = job["kind"]
    payload = job["input"]
    if kind == "social":
        return await ingest_social(payload)
    if kind == "url":
        return await ingest_url(payload, await _page_html(db, job))
    if kind in ("images", "pdf"):
        media = job.get("media") or []
        if not media:
            raise ValueError("media job has no uploaded files")
        blobs = [await db.download(MEDIA_BUCKET, m["path"]) for m in media]
        if kind == "pdf":
            return await ingest_pdf(blobs[0])
        return await ingest_images(blobs, [m.get("mime") or "image/jpeg" for m in media])
    verbatim = Verbatim(kind="paste", pasted=payload)
    canonical = await structure_text(verbatim)
    return IngestResult(
        verbatim=verbatim,
        canonical=canonical,
        needs_review=canonical.confidence < 0.6,
    )


LIBRARY_COLUMNS = (
    "id,title,variant_of,ingredients,recipe_translations(title,ingredients),recipe_sources(url)"
)


async def _find_existing(
    db: SupabaseDb, household_id: str, recipe_id: str, recipe: dict, source: dict
) -> str | None:
    """Id of a recipe the household already has that this import duplicates
    (see duplicates.py). Best effort: never fails the capture."""
    try:
        library = await db.select("recipes", {"household_id": household_id}, LIBRARY_COLUMNS)
        match = find_duplicate(
            title=recipe.get("title"),
            url=source.get("url"),
            ingredient_names=[(i or {}).get("name") or "" for i in recipe.get("ingredients") or []],
            library=library,
            exclude_id=recipe_id,
        )
        return match.recipe_id if match else None
    except Exception:  # noqa: BLE001 — the check never blocks an import
        return None


async def _store_translations(db: SupabaseDb, recipe_id: str, recipe: dict) -> None:
    """Best-effort derived translation layer; the caller swallows failures."""
    reply = await translate_recipe(
        TranslateRequest(
            title=recipe["title"],
            language=recipe["language"],
            ingredients=recipe["ingredients"],
            steps=recipe["steps"],
            tips=recipe.get("tips") or [],
        )
    )
    rows = [
        {
            "recipe_id": recipe_id,
            "locale": locale,
            "title": t.title,
            "ingredients": [i.model_dump() for i in t.ingredients],
            "steps": t.steps,
            **({"tips": t.tips} if recipe.get("tips") else {}),
            "translated_at": _now(),
        }
        for locale, t in reply.translations.items()
    ]
    if rows:
        await db.insert("recipe_translations", rows)
    if reply.source_language and reply.source_language != recipe["language"]:
        await db.update("recipes", {"id": recipe_id}, {"language": reply.source_language})


async def _reel_article(
    db: SupabaseDb, job: dict, result: IngestResult, save_as: str = "auto"
) -> str | None:
    """When a shared link should become a Kitchen Notes article, write it up
    and return its id; else None (the job carries on as a recipe import,
    exactly as before).

    ``save_as`` is the person's choice on the import screen: "recipe" never
    writes an article, "article" always does for a link with words to work
    from, and "auto" lets Mealy sort reels (technique vs full recipe)."""
    if save_as == "recipe":
        return None
    if save_as == "article":
        if job["kind"] not in ("social", "url") or not articles.has_article_words(result.verbatim):
            return None
    else:
        if job["kind"] != "social" or not articles.has_video_words(result.verbatim):
            return None
        if articles.looks_like_full_recipe(result.canonical):
            return None  # a real recipe stays a recipe import, as before
        if await articles.classify_reel(result.verbatim) != "technique":
            return None
    written = await articles.write_reel_article(result.verbatim)
    guides = await db.select(
        "articles", {"household_id": job["household_id"], "kind": "technique"}, "slug"
    )
    row = articles.reel_article_row(
        household_id=job["household_id"],
        created_by=job["created_by"],
        job_id=job["id"],
        url=job["input"],
        author=result.author,
        verbatim=result.verbatim,
        written=written,
        known_slugs={g["slug"] for g in guides},
    )
    inserted = await db.insert("articles", row, returning=True)
    return inserted[0]["id"]


async def _tag_recipe(db: SupabaseDb, household_id: str, recipe_id: str, recipe: dict) -> None:
    """Best effort: link the new recipe's steps to existing technique guides."""
    await articles.tag_one_recipe(
        db, household_id, recipe_id, {"title": recipe["title"], "steps": recipe["steps"]}
    )


async def _mark(db: SupabaseDb, job_id: str, values: dict) -> None:
    await db.update("capture_jobs", {"id": job_id}, {**values, "updated_at": _now()})


async def run_capture_job(job_id: str, user_id: str, save_as: str = "auto") -> None:
    """Process one job end to end. Never raises — failures land on the row."""
    db = get_db()
    jobs = await db.select("capture_jobs", {"id": job_id})
    if not jobs:
        return
    job = jobs[0]
    if job["status"] not in ("pending", "failed"):
        return
    # The service role bypasses RLS, so membership is enforced here: the
    # caller must belong to the job's household.
    members = await db.select(
        "household_members",
        {"household_id": job["household_id"], "user_id": user_id},
        "user_id",
    )
    if not members:
        return

    # Atomic claim: the app re-pings jobs that look stuck, so two tasks may
    # race here — only the one whose conditional update returns a row runs.
    claimed = await db.update(
        "capture_jobs",
        {"id": job_id, "status": ("pending", "failed")},
        {"status": "processing", "error": None, "updated_at": _now()},
        returning=True,
    )
    if not claimed:
        return
    try:
        result = await _ingest(db, job)
        try:
            article_id = await _reel_article(db, job, result, save_as)
        except Exception:  # noqa: BLE001 — sorting never blocks the recipe import
            article_id = None
        if article_id:
            await _mark(db, job_id, {"status": "done", "article_id": article_id})
            return
        if result.canonical is None:
            error = ERROR_SITE_BLOCKED if result.blocked else ERROR_NO_RECIPE
            await _mark(db, job_id, {"status": "failed", "error": error})
            return
        recipe, source, images = recipe_rows(
            result,
            household_id=job["household_id"],
            created_by=job["created_by"],
            source_url=job["input"] if job["kind"] in ("url", "social") else None,
            media_paths=_photo_paths(job),
        )
        inserted = await db.insert("recipes", recipe, returning=True)
        recipe_id = inserted[0]["id"]
        await db.insert("recipe_sources", {**source, "recipe_id": recipe_id})
        if images:
            await db.insert("recipe_images", [{**img, "recipe_id": recipe_id} for img in images])
        duplicate_of = await _find_existing(db, job["household_id"], recipe_id, recipe, source)
        # Done as soon as the recipe exists — the library card clears now
        # (or asks "keep both?" when it looks like one already saved).
        # Translations are a derived layer and must never hold the capture up
        # (parity with the app's queueRecipeTranslation fire-and-forget).
        done = {"status": "done", "recipe_id": recipe_id}
        if duplicate_of:
            done["duplicate_of"] = duplicate_of
        await _mark(db, job_id, done)
        try:
            await _store_translations(db, recipe_id, {**recipe, "ingredients": result.canonical.ingredients})
        except Exception:  # noqa: BLE001 — translations never fail the capture
            pass
        try:
            await _tag_recipe(db, job["household_id"], recipe_id, recipe)
        except Exception:  # noqa: BLE001 — tagging never fails the capture
            pass
    except Exception as exc:  # noqa: BLE001 — surface anything on the job row
        await _mark(db, job_id, {"status": "failed", "error": str(exc)[:500]})
