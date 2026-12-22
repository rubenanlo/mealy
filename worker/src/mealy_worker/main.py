"""Mealy worker API (Task 8).

Stateless capture service: every route turns raw material into an
``IngestResult`` ``{verbatim, canonical}``; the app persists both layers
itself. All routes except ``/health`` require a Supabase access token.
"""

from __future__ import annotations

from typing import Literal

from fastapi import BackgroundTasks, Depends, File, HTTPException, UploadFile
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import BaseModel

from .assist import (
    AskRequest,
    AskResponse,
    EditRequest,
    EditResponse,
    UnitsRequest,
    UnitsResponse,
    ask_recipe,
    edit_recipe,
    estimate_units,
)
from .auth import verify_token
from .fodmap import SwapRequest, SwapResponse, suggest_swaps
from .fodmap_list import (
    AlternativesRequest,
    AlternativesResponse,
    ListMatchRequest,
    ListMatchResponse,
    match_lines,
    suggest_alternatives,
)
from .images import fetch_validated_image
from .ingest.media import ingest_images, ingest_pdf
from .ingest.social import ingest_social
from .ingest.url import ingest_url
from .articles import run_sync
from .convert import ConvertError, article_to_recipe, recipe_to_article
from .jobs import run_capture_job
from .matching import IngredientMatch, match_ingredients
from .plan_import import (
    PlanImportRequest,
    PlanImportResponse,
    PlanTextResponse,
    import_plan,
    transcribe_plan,
)
from .plan_ai import (
    PlanChangeRequest,
    PlanChangeResponse,
    RoutineRuleCard,
    RoutineRuleRequest,
    change_plan,
    routine_rule,
)
from .models import CanonicalRecipe, IngestResult, Verbatim
from .structure import structure_text
from .translate import TranslateRequest, TranslateResponse, translate_recipe
from .units import UnitConversion, classify_units

app = FastAPI(title="Mealy Worker", version="0.1.0")

# The web app is a browser client; native apps send no Origin and are
# unaffected. Localhost covers `pnpm web` dev on any port.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["https://app.rawdev.link"],
    allow_origin_regex=r"http://localhost:\d+",
    allow_methods=["*"],
    allow_headers=["*"],
)


class UrlBody(BaseModel):
    url: str


class TextBody(BaseModel):
    text: str


class MatchBody(BaseModel):
    lines: list[str]
    candidates: list[str]


class MatchResponse(BaseModel):
    matches: list[IngredientMatch]


class StructureBody(BaseModel):
    verbatim: Verbatim
    force_llm: bool = False


class ImageUrlBody(BaseModel):
    url: str


class JobBody(BaseModel):
    job_id: str
    # The person's pick on the import screen; old app builds send nothing.
    save_as: Literal["auto", "recipe", "article"] = "auto"


class UnitsBody(BaseModel):
    units: list[str]


class UnitsResponse(BaseModel):
    conversions: list[UnitConversion]


@app.get("/health")
async def health() -> dict:
    return {"status": "ok"}


@app.post("/ingest/url", response_model=IngestResult)
async def ingest_url_route(body: UrlBody, _claims: dict = Depends(verify_token)) -> IngestResult:
    return await ingest_url(body.url)


@app.post("/ingest/text", response_model=IngestResult)
async def ingest_text_route(body: TextBody, _claims: dict = Depends(verify_token)) -> IngestResult:
    verbatim = Verbatim(kind="paste", pasted=body.text)
    canonical = await structure_text(verbatim)
    return IngestResult(
        verbatim=verbatim,
        canonical=canonical,
        needs_review=canonical.confidence < 0.6,
    )


@app.post("/structure", response_model=CanonicalRecipe)
async def structure_route(
    body: StructureBody, _claims: dict = Depends(verify_token)
) -> CanonicalRecipe:
    """Re-run extraction on a stored verbatim (spec Part 6)."""
    return await structure_text(body.verbatim, force_llm=body.force_llm)


@app.post("/match/ingredients", response_model=MatchResponse)
async def match_ingredients_route(
    body: MatchBody, _claims: dict = Depends(verify_token)
) -> MatchResponse:
    """LLM fallback matcher: raw lines → candidate slug or null (Phase 2 §4)."""
    return MatchResponse(matches=await match_ingredients(body.lines, body.candidates))


@app.post("/units/classify", response_model=UnitsResponse)
async def classify_units_route(
    body: UnitsBody, _claims: dict = Depends(verify_token)
) -> UnitsResponse:
    """LLM fallback unit classifier for grocery aggregation (units.py)."""
    return UnitsResponse(conversions=await classify_units(body.units))


@app.post("/jobs/run", status_code=202)
async def run_job_route(
    body: JobBody, background: BackgroundTasks, claims: dict = Depends(verify_token)
) -> dict:
    """Queue a background capture job (jobs.py) and return immediately.

    The runner itself re-checks that the caller belongs to the job's
    household before doing anything, since the service role bypasses RLS.
    """
    background.add_task(run_capture_job, body.job_id, claims.get("sub", ""), body.save_as)
    return {"queued": True}


class ArticlesSyncBody(BaseModel):
    household_id: str


@app.post("/articles/sync", status_code=202)
async def articles_sync_route(
    body: ArticlesSyncBody, background: BackgroundTasks, claims: dict = Depends(verify_token)
) -> dict:
    """Kitchen Notes: write missing guides and tag untagged recipes, in the
    background. Membership is checked inside the task (service role)."""
    background.add_task(run_sync, body.household_id, claims.get("sub", ""))
    return {"queued": True}


class RecipeToArticleBody(BaseModel):
    recipe_id: str


class ArticleToRecipeBody(BaseModel):
    article_id: str


@app.post("/convert/recipe-to-article")
async def recipe_to_article_route(
    body: RecipeToArticleBody, claims: dict = Depends(verify_token)
) -> dict:
    """Write a Kitchen Notes article from a recipe's stored capture. The
    recipe stays; the app removes it after its Undo window (convert.py)."""
    try:
        return {"article_id": await recipe_to_article(body.recipe_id, claims.get("sub", ""))}
    except ConvertError as exc:
        raise HTTPException(status_code=exc.status, detail=exc.code) from exc


@app.post("/convert/article-to-recipe")
async def article_to_recipe_route(
    body: ArticleToRecipeBody, claims: dict = Depends(verify_token)
) -> dict:
    """Build a recipe from an article's stored capture. The article stays;
    the app removes it after its Undo window (convert.py)."""
    try:
        return {"recipe_id": await article_to_recipe(body.article_id, claims.get("sub", ""))}
    except ConvertError as exc:
        raise HTTPException(status_code=exc.status, detail=exc.code) from exc


@app.post("/ingest/social", response_model=IngestResult)
async def ingest_social_route(body: UrlBody, _claims: dict = Depends(verify_token)) -> IngestResult:
    return await ingest_social(body.url)


@app.post("/ingest/images", response_model=IngestResult)
async def ingest_images_route(
    files: list[UploadFile] = File(...), _claims: dict = Depends(verify_token)
) -> IngestResult:
    images = [await f.read() for f in files]
    media_types = [f.content_type or "image/jpeg" for f in files]
    return await ingest_images(images, media_types)


@app.post("/ingest/pdf", response_model=IngestResult)
async def ingest_pdf_route(
    file: UploadFile = File(...), _claims: dict = Depends(verify_token)
) -> IngestResult:
    return await ingest_pdf(await file.read())


@app.post("/image/fetch")
async def image_fetch_route(
    body: ImageUrlBody, _claims: dict = Depends(verify_token)
) -> Response:
    """Download + validate a web image for the cover-replace flow (Part 4/7)."""
    data = await fetch_validated_image(body.url)
    if data is None:
        raise HTTPException(status_code=422, detail="image failed validation")
    return Response(content=data, media_type="image/jpeg")


@app.post("/translate", response_model=TranslateResponse)
async def translate_route(
    body: TranslateRequest, _claims: dict = Depends(verify_token)
) -> TranslateResponse:
    """Exact translation of canonical content into the supported languages."""
    try:
        return await translate_recipe(body)
    except ValueError as err:
        raise HTTPException(status_code=422, detail=str(err)) from err


@app.post("/fodmap/swaps", response_model=SwapResponse)
async def fodmap_swaps_route(
    body: SwapRequest, _claims: dict = Depends(verify_token)
) -> SwapResponse:
    """Low-FODMAP substitution suggestions (spec Part 8)."""
    return await suggest_swaps(body)


@app.post("/fodmap/list-match", response_model=ListMatchResponse)
async def fodmap_list_match_route(
    body: ListMatchRequest, _claims: dict = Depends(verify_token)
) -> ListMatchResponse:
    """Which entry of the household's FODMAP list each recipe line is."""
    return await match_lines(body)


@app.post("/fodmap/alternatives", response_model=AlternativesResponse)
async def fodmap_alternatives_route(
    body: AlternativesRequest, _claims: dict = Depends(verify_token)
) -> AlternativesResponse:
    """Chat about low-FODMAP alternatives for the flagged lines (proposal only)."""
    return await suggest_alternatives(body)


@app.post("/ai/edit", response_model=EditResponse)
async def ai_edit_route(body: EditRequest, _claims: dict = Depends(verify_token)) -> EditResponse:
    """Rewrite a recipe to accommodate the cook's change (proposal only)."""
    return await edit_recipe(body)


@app.post("/ai/ask", response_model=AskResponse)
async def ai_ask_route(body: AskRequest, _claims: dict = Depends(verify_token)) -> AskResponse:
    """Answer a question about a recipe."""
    return await ask_recipe(body)


@app.post("/ai/units", response_model=UnitsResponse)
async def ai_units_route(body: UnitsRequest, _claims: dict = Depends(verify_token)) -> UnitsResponse:
    """Estimate conversions the app's unit table can't do (density, tins)."""
    return await estimate_units(body)


@app.post("/ai/plan-change", response_model=PlanChangeResponse)
async def ai_plan_change_route(
    body: PlanChangeRequest, _claims: dict = Depends(verify_token)
) -> PlanChangeResponse:
    """Apply the family's free-text change to a proposed week plan (proposal only)."""
    return await change_plan(body)


@app.post("/ai/routine-rule", response_model=RoutineRuleCard)
async def ai_routine_rule_route(
    body: RoutineRuleRequest, _claims: dict = Depends(verify_token)
) -> RoutineRuleCard:
    """Turn a household rule written in plain words into a rule card."""
    return await routine_rule(body)


@app.post("/ai/plan-import", response_model=PlanImportResponse)
async def ai_plan_import_route(
    body: PlanImportRequest, _claims: dict = Depends(verify_token)
) -> PlanImportResponse:
    """Read a week plan written as a message into meals (proposal only)."""
    return await import_plan(body)


@app.post("/ai/plan-import/images", response_model=PlanTextResponse)
async def ai_plan_import_images_route(
    files: list[UploadFile] = File(...), _claims: dict = Depends(verify_token)
) -> PlanTextResponse:
    """Transcribe screenshots of a week-plan message, in order, without repeats."""
    if not files or len(files) > 8:
        raise HTTPException(status_code=422, detail="Send 1 to 8 screenshots.")
    images = [await f.read() for f in files]
    media_types = [f.content_type or "image/jpeg" for f in files]
    return await transcribe_plan(images, media_types)
