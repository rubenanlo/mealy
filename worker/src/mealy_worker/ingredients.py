"""Deterministic ingredient-line parsing for the no-LLM ingestion paths.

The JSON-LD short-circuit and the recipe-scrapers fallback map ingredient
lines directly without a model call, so quantities/units must be parsed
here. The original line is always preserved untouched in ``raw``; parsing
only fills ``quantity``/``unit`` and trims them off ``name``. A line that
doesn't start with a number passes through with ``name == raw``.
"""

from __future__ import annotations

import re

from .models import Ingredient

_UNICODE_FRACTIONS = {
    "¼": 0.25,
    "½": 0.5,
    "¾": 0.75,
    "⅓": 1 / 3,
    "⅔": 2 / 3,
    "⅕": 0.2,
    "⅖": 0.4,
    "⅗": 0.6,
    "⅘": 0.8,
    "⅙": 1 / 6,
    "⅚": 5 / 6,
    "⅛": 0.125,
    "⅜": 0.375,
    "⅝": 0.625,
    "⅞": 0.875,
}
_FRACTION_CHARS = "".join(_UNICODE_FRACTIONS)

# Units the mobile app's aggregator recognizes (lib/aggregate.ts) — matched
# tokens are kept verbatim (lowercased), so plural forms stay plural.
# Multi-word units first: the alternation must try the longest match.
_UNIT_WORDS = [
    "cuillère(s) à soupe",
    "cuillère(s) à café",
    "cuillères à soupe",
    "cuillère à soupe",
    "cuillères à café",
    "cuillère à café",
    "cuillerées à soupe",
    "cuillerée à soupe",
    "cuillerées à café",
    "cuillerée à café",
    "cuil. à soupe",
    "cuil. à café",
    "cuil à soupe",
    "cuil à café",
    "c. à s.",
    "c. à c.",
    "c. à s",
    "c. à c",
    "fl oz",
    "tablespoons",
    "tablespoon",
    "teaspoons",
    "teaspoon",
    "tbsp",
    "tbs",
    "tsp",
    "cups",
    "cup",
    "ounces",
    "ounce",
    "oz",
    "pounds",
    "pound",
    "lbs",
    "lb",
    "grammes",
    "gramme",
    "grams",
    "gram",
    "gramos",
    "gramo",
    "grammi",
    "grammo",
    "kilos",
    "kilo",
    "kg",
    "gr",
    "g",
    "mg",
    "ml",
    "cl",
    "dl",
    "litres",
    "litre",
    "liters",
    "liter",
    "litros",
    "litro",
    "litri",
    "l",
    "cucharadas",
    "cucharada",
    "cucharaditas",
    "cucharadita",
    "cdta",
    "cda",
    "tazas",
    "taza",
    "cucchiai",
    "cucchiaio",
    "cucchiaini",
    "cucchiaino",
    "tazze",
    "tazza",
    "verres",
    "verre",
    "càs",
    "càc",
    "cas",
    "cac",
    "c.s.",
    "c.c.",
    "c/s",
    "c/c",
    "cs",
    "cc",
    "tbsps",
    "tbps",
    "tsps",
    # Small measures and pieces: kept as units so the name stays clean
    # ("2 cloves garlic" → garlic) and the amount scales with the recipe.
    "pinches",
    "pinch",
    "pincées",
    "pincée",
    "pizcas",
    "pizca",
    "pizzichi",
    "pizzico",
    "dashes",
    "dash",
    "cloves",
    "clove",
    "gousses",
    "gousse",
    "dientes",
    "diente",
    "spicchi",
    "spicchio",
    "cans",
    "can",
    "tins",
    "tin",
    "boîtes",
    "boîte",
    "latas",
    "lata",
    "slices",
    "slice",
    "tranches",
    "tranche",
    "rebanadas",
    "rebanada",
    "fette",
    "fetta",
    "sprigs",
    "sprig",
    "brins",
    "brin",
    "ramitas",
    "ramita",
    "rametti",
    "rametto",
    "bunches",
    "bunch",
    "bottes",
    "botte",
    "manojos",
    "manojo",
    "mazzi",
    "mazzo",
    "handfuls",
    "handful",
    "poignées",
    "poignée",
    "puñados",
    "puñado",
    "manciate",
    "manciata",
    "sachets",
    "sachet",
    "sobres",
    "sobre",
    "bustine",
    "bustina",
    "sticks",
    "stick",
]

# Spellings the app's unit tables don't list → the one they do, so groceries
# and the recipe page's spoon maths understand them.
_UNIT_ALIASES = {
    "cuillerées à soupe": "cuillères à soupe",
    "cuillerée à soupe": "cuillère à soupe",
    "cuillerées à café": "cuillères à café",
    "cuillerée à café": "cuillère à café",
    "cuil. à soupe": "c. à s.",
    "cuil. à café": "c. à c.",
    "cuil à soupe": "c. à s.",
    "cuil à café": "c. à c.",
    "c.s.": "c. à s.",
    "c.c.": "c. à c.",
    "c/s": "c. à s.",
    "c/c": "c. à c.",
    "cs": "c. à s.",
    "cc": "c. à c.",
    "tbsps": "tbsp",
    "tbps": "tbsp",
    "tsps": "tsp",
}

_NUMBER = rf"""
    (?:
        \d+\s+\d+\s*/\s*\d+        # mixed fraction: 1 1/2
      | \d+\s*[{_FRACTION_CHARS}]  # mixed unicode: 1½ or 1 ½
      | \d+\s*/\s*\d+              # plain fraction: 2/3
      | [{_FRACTION_CHARS}]        # unicode fraction: ⅔
      | \d+(?:[.,]\d+)?            # integer / decimal (1,5 or 1.5)
    )
"""

# Leading quantity, optionally a range ("2-3", "2 to 3", "2 à 3", "2 or 3") —
# ranges keep the first number, matching how cooks read them ("at least").
_QTY_RE = re.compile(
    rf"^\s*(?P<qty>{_NUMBER})(?:\s*(?:[-–—]|to|or|à|a|o)\s*{_NUMBER})?\s*",
    re.IGNORECASE | re.VERBOSE,
)

# Boundary allows "1 lb. steak" — the trailing period is consumed below.
_UNIT_RE = re.compile(
    r"^(?P<unit>" + "|".join(re.escape(u) for u in _UNIT_WORDS) + r")(?=[\s(.]|$)",
    re.IGNORECASE,
)

# Filler between unit and name: "2 cups of flour", "200 g de lardons",
# "1,5 l d'eau" (the apostrophe form binds without a space).
_OF_RE = re.compile(r"^(?:(?:of|de|di|du|des)\s+|d['’]\s*)", re.IGNORECASE)


def _parse_number(token: str) -> float:
    token = token.strip()
    m = re.fullmatch(r"(\d+)\s*([" + _FRACTION_CHARS + r"])", token)
    if m:
        return int(m.group(1)) + _UNICODE_FRACTIONS[m.group(2)]
    if token in _UNICODE_FRACTIONS:
        return _UNICODE_FRACTIONS[token]
    m = re.fullmatch(r"(?:(\d+)\s+)?(\d+)\s*/\s*(\d+)", token)
    if m:
        whole = int(m.group(1) or 0)
        return whole + int(m.group(2)) / int(m.group(3))
    return float(token.replace(",", "."))


# "a pinch of salt", "une cuillère à soupe d'huile", "una cucharada de
# aceite": an article in place of the number means one — only before a unit.
_ONE_RE = re.compile(r"^\s*(?:an?|une?|una|un['’]|uno)\s+", re.IGNORECASE)

# Amount written after the name: "Sel : 1 pincée", "Harina 200 g",
# "Salt, ½ tsp". Needs a unit, so "Tomatoes 2" style lines aren't guessed.
_TRAILING_RE = re.compile(
    rf"^(?P<name>[^\d{_FRACTION_CHARS}]+?)\s*[,:–—-]?\s+(?P<amount>{_NUMBER}\s*\S.*)$",
    re.IGNORECASE | re.VERBOSE,
)


def _unit_at(text: str) -> re.Match[str] | None:
    return _UNIT_RE.match(text)


def _clean_unit(token: str) -> str:
    # "cuillère(s) à soupe" → the spelling the app's unit table knows.
    unit = token.lower().replace("(s)", "")
    return _UNIT_ALIASES.get(unit, unit)


def _trailing_amount(raw: str, text: str) -> Ingredient | None:
    m = _TRAILING_RE.match(text)
    if not m:
        return None
    amount = m.group("amount").strip()
    qty_match = _QTY_RE.match(amount)
    if not qty_match:
        return None
    unit_match = _unit_at(amount[qty_match.end() :])
    if not unit_match or amount[qty_match.end() + unit_match.end() :].strip(" .()"):
        return None  # only a bare "name, amount unit" line
    try:
        quantity = _parse_number(qty_match.group("qty"))
    except ValueError:
        return None
    name = m.group("name").strip(" \t.,;:-–—")
    if not name:
        return None
    return Ingredient(
        raw=raw, quantity=round(quantity, 4), unit=_clean_unit(unit_match.group("unit")), name=name
    )


def parse_ingredient_line(line: str) -> Ingredient:
    """Split ``"1 pound medium shrimp"`` into quantity/unit/name.

    ``raw`` always carries the untouched line (verbatim rule).
    """
    raw = str(line)
    text = raw.strip()
    qty_match = _QTY_RE.match(text)
    if not qty_match:
        one = _ONE_RE.match(text)
        if one and _unit_at(text[one.end() :]):
            return parse_ingredient_line("1 " + text[one.end() :]).model_copy(update={"raw": raw})
        return _trailing_amount(raw, text) or Ingredient(raw=raw, name=text or raw)
    try:
        quantity = _parse_number(qty_match.group("qty"))
    except ValueError:
        return Ingredient(raw=raw, name=text)
    rest = text[qty_match.end() :]

    unit: str | None = None
    unit_match = _UNIT_RE.match(rest)
    # Size note before the unit: "1 (400 g) can tomatoes" → 1 can.
    sized = re.match(r"^\([^)]*\)\s*", rest)
    if not unit_match and sized and _UNIT_RE.match(rest[sized.end() :]):
        rest = rest[sized.end() :]
        unit_match = _UNIT_RE.match(rest)
    if unit_match:
        unit = _clean_unit(unit_match.group("unit"))
        rest = rest[unit_match.end() :].lstrip(". \t")
        # Alt-measure parenthetical after a unit: "1 pound (450 g) shrimp".
        rest = re.sub(r"^\([^)]*\)\s*", "", rest)
        rest = _OF_RE.sub("", rest)

    name = rest.strip(" \t.,;:")
    if not name:
        # Bare "2" or "½ l" lines keep the raw text as the name.
        return Ingredient(raw=raw, name=text)
    return Ingredient(raw=raw, quantity=round(quantity, 4), unit=unit, name=name)
