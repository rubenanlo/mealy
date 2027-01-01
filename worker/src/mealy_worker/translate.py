"""Exact recipe translation into the app's supported languages.

One forced tool-use call produces every target language at once. The prompt
forbids any content change beyond the language itself, and a post-validation
fidelity guard rejects replies whose ingredient or step counts drift. The
verbatim layer is never sent here — only the canonical structured content.
Spec: docs/superpowers/specs/2026-08-25-recipe-translations-design.md.
"""

from __future__ import annotations

from pydantic import BaseModel

from . import structure
from .language import detect_language, recipe_text
from .models import Ingredient
from .structure import MODEL, _tool_input

SUPPORTED_LOCALES = ("en", "es", "fr", "it")

TRANSLATE_SYSTEM = (
    "You translate recipes EXACTLY. Detect the source language, then translate "
    "the title, every ingredient, and every step into each requested target "
    "language. The translation must be faithful and complete: never add, drop, "
    "merge, reorder, or summarize anything; do not convert units or change "
    "quantities; keep numbers, times, and temperatures identical. Translate the "
    "`raw`, `name`, `unit`, and `group` fields of each ingredient; copy "
    "`quantity` and `fodmap` unchanged. Keep exactly the same number of "
    "ingredients and steps, in the same order. When the recipe has tips, "
    "translate every tip the same way, same number and order; with no tips, "
    "return `tips` empty. Report `source_language` as a lowercase two-letter code."
)


class TranslateRequest(BaseModel):
    title: str
    language: str | None = None
    ingredients: list[Ingredient]
    steps: list[str]
    tips: list[str] = []


class TranslatedContent(BaseModel):
    title: str
    ingredients: list[Ingredient]
    steps: list[str]
    tips: list[str] = []


class TranslateResponse(BaseModel):
    source_language: str
    translations: dict[str, TranslatedContent]


_TRANSLATE_TOOL = {
    "name": "emit_translations",
    "description": "Emit the detected source language and the exact translations.",
    "input_schema": TranslateResponse.model_json_schema(),
}


def _request_text(request: TranslateRequest, source: str, targets: list[str]) -> str:
    lines = [
        f"Recipe: {request.title} (likely source language: {source or 'unknown'}; "
        "check it against the steps, the title may name a foreign dish)",
        f"Target languages: {', '.join(targets)}",
        "Ingredients:",
    ]
    for ing in request.ingredients:
        lines.append(
            f"- raw: {ing.raw!r} | quantity: {ing.quantity} | unit: {ing.unit!r} "
            f"| name: {ing.name!r} | group: {ing.group!r} | fodmap: {ing.fodmap!r}"
        )
    lines.append("Steps:")
    lines.extend(f"{i + 1}. {step}" for i, step in enumerate(request.steps))
    if request.tips:
        lines.append("Tips:")
        lines.extend(f"{i + 1}. {tip}" for i, tip in enumerate(request.tips))
    return "\n".join(lines)


def _normalize(language: str | None) -> str:
    return (language or "")[:2].lower()


async def _call(request: TranslateRequest, source: str, targets: list[str]) -> TranslateResponse:
    # Looked up through the module so tests can monkeypatch structure.get_anthropic_client.
    client = structure.get_anthropic_client()
    response = await client.messages.create(
        model=MODEL,
        max_tokens=16384,
        system=TRANSLATE_SYSTEM,
        tools=[_TRANSLATE_TOOL],
        tool_choice={"type": "tool", "name": "emit_translations"},
        messages=[
            {
                "role": "user",
                "content": [{"type": "text", "text": _request_text(request, source, targets)}],
            }
        ],
    )
    return TranslateResponse.model_validate(_tool_input(response))


def _is_copy(content: TranslatedContent, request: TranslateRequest) -> bool:
    """A "translation" that repeats the source steps word for word."""
    return bool(request.steps) and [s.strip() for s in content.steps] == [
        s.strip() for s in request.steps
    ]


async def translate_recipe(request: TranslateRequest) -> TranslateResponse:
    stated = _normalize(request.language)
    # The stored language can be a bad default (a site without inLanguage used
    # to come in as "fr"), and the model tends to echo what it is told, so the
    # text itself decides whenever it is clear enough.
    detected = detect_language(recipe_text(request.title, request.ingredients, request.steps))
    source = detected or stated
    targets = [loc for loc in SUPPORTED_LOCALES if loc != source]
    result = await _call(request, source, targets)
    reported = _normalize(result.source_language)
    if not detected:
        # A target the model only copied is the real source language.
        copied = [loc for loc, c in result.translations.items() if _is_copy(c, request)]
        source = copied[0] if len(copied) == 1 else (reported or stated or "fr")
    result.source_language = source
    # Never keep a translation for the source language itself.
    result.translations.pop(source, None)
    missing = [
        loc for loc in SUPPORTED_LOCALES if loc != source and loc not in result.translations
    ]
    if missing:
        extra = await _call(request, source, missing)
        for loc in missing:
            if loc in extra.translations:
                result.translations[loc] = extra.translations[loc]
    # Fidelity guard: identical ingredient and step counts, or the reply is refused.
    for locale, content in result.translations.items():
        if len(content.ingredients) != len(request.ingredients) or len(content.steps) != len(
            request.steps
        ):
            raise ValueError(f"unfaithful translation for {locale}: count mismatch")
        # Tips that don't line up are dropped, not the whole translation: the
        # app then shows the original tips for that language.
        if len(content.tips) != len(request.tips):
            content.tips = []
    return result
