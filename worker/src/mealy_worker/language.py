"""Cheap, deterministic source-language detection for recipe text.

Recipe sites often omit schema.org ``inLanguage``, and the translation model
tends to echo whatever language it is told. A stopword count over the steps
and ingredient lines is enough to tell English, Spanish, French, Italian and
Catalan recipes apart, and it never guesses: too little text, or no clear
winner, returns None so callers can fall back to what they had.
"""

from __future__ import annotations

import re

_STOPWORDS: dict[str, frozenset[str]] = {
    "en": frozenset(
        "the and with of to in for until add heat minutes into or over about cup cups "
        "tablespoon tablespoons teaspoon teaspoons oven stir set aside bowl large "
        "medium remove while then pan".split()
    ),
    "es": frozenset(
        "el la los las de y con en un una hasta añadir añade minutos para al del sal "
        "fuego cucharada cucharadas cucharadita taza horno mezcla agua cebolla aceite "
        "se por que".split()
    ),
    "fr": frozenset(
        "le la les de du des et avec dans un une jusqu ajouter ajoutez minutes pour au "
        "sel feu cuillère cuillères à soupe four mélangez eau oignon huile faire cuire "
        "sur".split()
    ),
    "it": frozenset(
        "il lo la le di e con in un una fino aggiungi minuti per al del sale fuoco "
        "cucchiaio cucchiai cucchiaino forno mescola acqua cipolla olio che sulla "
        "nella".split()
    ),
    "ca": frozenset(
        "el la els les de i amb en un una fins afegir afegeix minuts per al del sal "
        "foc cullerada cullerades forn barreja aigua ceba oli que dels".split()
    ),
}

_WORD = re.compile(r"[a-zàâäçéèêëîïôöùûüñíóúòìœ']+")
MIN_WORDS = 8
MIN_HITS = 4
LEAD = 1.5


def detect_language(text: str) -> str | None:
    """Two-letter code of the text's language, or None when unsure."""
    words = _WORD.findall(text.lower())
    if len(words) < MIN_WORDS:
        return None
    scores = {lang: sum(w in sw for w in words) for lang, sw in _STOPWORDS.items()}
    ranked = sorted(scores.values(), reverse=True)
    best = max(scores, key=scores.__getitem__)
    if ranked[0] < MIN_HITS or ranked[0] < ranked[1] * LEAD:
        return None
    return best


def recipe_text(title: str, ingredients: list, steps: list[str]) -> str:
    """The text detection runs on: steps first (most prose), then ingredients."""
    raws = [getattr(i, "raw", None) or (i.get("raw") if isinstance(i, dict) else "") or "" for i in ingredients]
    return " ".join([*steps, *raws, title])


def detect_message_language(text: str) -> str | None:
    """Language of a short chat message ("Change onions for something low
    FODMAP"): one clear stopword lead is enough, any tie is None."""
    words = _WORD.findall(text.lower())
    scores = {lang: sum(w in sw for w in words) for lang, sw in _STOPWORDS.items()}
    ranked = sorted(scores.items(), key=lambda kv: kv[1], reverse=True)
    if ranked[0][1] == 0 or ranked[0][1] == ranked[1][1]:
        return None
    if len(words) >= MIN_WORDS:
        return detect_language(text)
    return ranked[0][0]
