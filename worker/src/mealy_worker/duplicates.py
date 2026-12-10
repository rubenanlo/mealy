"""Duplicate-recipe detection for background imports.

Mirror of app/src/lib/duplicates.ts — keep the two in step. A new recipe
matches an existing one on the same source link (query/www/trailing slash
ignored; Instagram/TikTok/YouTube reduced to their media id), the same title
in any language the library knows it in, or at least INGREDIENT_MATCH of the
same ingredient names (over the longer list). "My version" variants never
count.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass

INGREDIENT_MATCH = 0.8
MIN_INGREDIENTS = 4


@dataclass
class DuplicateMatch:
    recipe_id: str
    title: str
    reason: str  # 'link' | 'title' | 'ingredients'


def _strip_accents(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")


def normalize_source_url(url: str | None) -> str | None:
    if not url:
        return None
    trimmed = url.strip()
    if not re.match(r"^https?://", trimmed, re.I) and not re.match(
        r"^(www\.)?[a-z0-9-]+\.[a-z]{2,}/", trimmed, re.I
    ):
        return None
    full = re.sub(r"^https?://", "", trimmed, flags=re.I)
    full = re.sub(r"^(www\.|m\.)", "", full, flags=re.I)
    yt = re.match(r"^(?:youtube\.com/(?:watch\?(?:.*&)?v=|shorts/)|youtu\.be/)([\w-]+)", full, re.I)
    if yt:
        return f"youtube:{yt.group(1)}"
    rest = full.split("#")[0].split("?")[0].rstrip("/")
    lower = rest.lower()
    insta = re.match(r"^instagram\.com/(?:[^/]+/)?(reel|reels|p|tv)/([^/]+)", rest, re.I)
    if insta:
        return f"instagram:{insta.group(2)}"
    tiktok = re.match(r"^(?:vm\.)?tiktok\.com/.*/video/(\d+)", lower)
    if tiktok:
        return f"tiktok:{tiktok.group(1)}"
    return lower


def normalize_title(title: str | None) -> str:
    if not title:
        return ""
    s = _strip_accents(title).lower()
    s = re.sub(r"^\s*(§\s*)?\d+[.)]\s*", "", s)
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def normalize_ingredient(name: str | None) -> str:
    if not name:
        return ""
    s = _strip_accents(name).lower()
    s = re.sub(r"\(.*?\)", " ", s)
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def _names(items) -> set[str]:
    out = set()
    for i in items or []:
        key = normalize_ingredient((i or {}).get("name"))
        if key:
            out.add(key)
    return out


def find_duplicate(
    *,
    title: str | None,
    url: str | None,
    ingredient_names: list[str],
    library: list[dict],
    exclude_id: str | None = None,
) -> DuplicateMatch | None:
    """Best existing match (link > title > ingredients) or None. Library rows
    carry id, title, variant_of, ingredients, recipe_translations[{title,
    ingredients}] and recipe_sources[{url}]."""
    pool = [r for r in library if r.get("id") != exclude_id and not r.get("variant_of")]

    key = normalize_source_url(url)
    if key:
        for r in pool:
            if any(normalize_source_url(s.get("url")) == key for s in r.get("recipe_sources") or []):
                return DuplicateMatch(r["id"], r["title"], "link")

    t = normalize_title(title)
    if len(t) >= 3:
        for r in pool:
            titles = [r.get("title")] + [x.get("title") for x in r.get("recipe_translations") or []]
            if any(normalize_title(x) == t for x in titles):
                return DuplicateMatch(r["id"], r["title"], "title")

    mine = {k for k in (normalize_ingredient(n) for n in ingredient_names) if k}
    if len(mine) >= MIN_INGREDIENTS:
        best: DuplicateMatch | None = None
        best_ratio = 0.0
        for r in pool:
            sets = [_names(r.get("ingredients"))] + [
                _names(x.get("ingredients")) for x in r.get("recipe_translations") or []
            ]
            for theirs in sets:
                if len(theirs) < MIN_INGREDIENTS:
                    continue
                ratio = len(mine & theirs) / max(len(mine), len(theirs))
                if ratio >= INGREDIENT_MATCH and ratio > best_ratio:
                    best_ratio = ratio
                    best = DuplicateMatch(r["id"], r["title"], "ingredients")
        if best:
            return best
    return None
