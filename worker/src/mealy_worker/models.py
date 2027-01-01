"""Canonical recipe / verbatim models (Task 3).

Verbatim rule (spec §3.1): the ``Verbatim`` layer stores captured text
byte-for-byte and is never edited by any code path. ``CanonicalRecipe`` is
derived and re-generatable; every ingredient keeps its original ``raw`` line.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

SourceKind = Literal["url", "reel", "photo", "pdf", "paste"]


class Ingredient(BaseModel):
    raw: str
    quantity: float | None = None
    unit: str | None = None
    name: str
    group: str | None = None
    fodmap: str | None = None


class CanonicalRecipe(BaseModel):
    title: str
    language: str = "fr"
    servings: int | None = None
    prep_minutes: int | None = None
    cook_minutes: int | None = None
    dish_type: str | None = None
    tags: list[str] = Field(default_factory=list)
    ingredients: list[Ingredient] = Field(default_factory=list)
    steps: list[str] = Field(default_factory=list)
    tips: list[str] = Field(
        default_factory=list,
        description=(
            "Tips the source itself gives (Consejos, Trucos, Notas, Tips, Notes, "
            "Astuces, Conseils, Consigli, a 'Nota:' line, a cook's aside), each "
            "copied word for word. Empty when the source has none; never write "
            "your own."
        ),
    )
    nutrition: dict | None = None
    confidence: float = 0.0


class Verbatim(BaseModel):
    """Immutable capture layer — stored exactly as fetched, never edited."""

    kind: SourceKind
    url: str | None = None
    json_ld: dict | None = None
    page_text: str | None = None
    caption: str | None = None
    transcript: str | None = None
    overlay_text: str | None = None
    ocr_text: str | None = None
    pasted: str | None = None


class IngestResult(BaseModel):
    verbatim: Verbatim
    canonical: CanonicalRecipe | None = None
    needs_review: bool = False
    image_urls: list[str] = Field(default_factory=list)
    # Reels: the account that posted it, for crediting an article written from it.
    author: str | None = None
    # URLs: the site answered with a bot wall (e.g. DataDome) instead of the
    # page, so nothing could be read. Lets the app say why and what to do.
    blocked: bool = False
