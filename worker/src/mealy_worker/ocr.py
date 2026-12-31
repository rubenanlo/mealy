"""Verbatim transcription of recipe photos (photo import + scanned PDFs).

Photo import used to ask one small model to read every photo AND structure
the recipe in a single call. On dense printed pages — and above all on a page
photographed sideways — it filled the steps with invented text. Reading is
now its own step, done per photo by a stronger vision model:

1. each photo is normalised: EXIF orientation applied, resized to the API's
   native 1568 px long edge so the API does not resample it again;
2. the model transcribes it word for word and says whether the text is
   upright; a sideways or upside-down photo is rotated here and read again;
3. the transcriptions, in upload order, are the verbatim ``ocr_text`` the
   structuring step extracts the recipe from (``structure_text``).
"""

from __future__ import annotations

import asyncio
import base64
import io
import json
import re
import unicodedata

from PIL import Image, ImageOps

from . import structure

OCR_MODEL = "claude-opus-5-6"
MAX_EDGE = 1568  # the API's native long edge; larger images get downsampled anyway
ROTATIONS = (0, 90, 180, 270)

OCR_PROMPT = (
    "Transcribe the text in this photo of a recipe EXACTLY as it is written: "
    "the same words, spelling, accents, capitals, punctuation, numbers and "
    "units, in the original language. Keep headings, and start each list "
    "item or paragraph on its own line, with its bullet or number if it has "
    "one. Never translate, correct, summarise, reorder or complete the text, "
    "and never add words that are not printed. If a word cannot be read, "
    "write [?] in its place instead of guessing.\n\n"
    "Transcribe the main page of the photo. Skip slivers of other sheets "
    "that are cut off at the edges of the photo, and site menus or buttons "
    "with no recipe content.\n\n"
    "`rotation` is how many degrees the photo must be turned CLOCKWISE for "
    "the main text to read upright: 0 when it already reads normally, 90 "
    "when the lines run from bottom to top, 270 when they run from top to "
    "bottom, 180 when it is upside down."
)

_OCR_FORMAT = {
    "type": "json_schema",
    "schema": {
        "type": "object",
        "properties": {
            "rotation": {"type": "integer", "enum": list(ROTATIONS)},
            "text": {"type": "string"},
        },
        "required": ["rotation", "text"],
        "additionalProperties": False,
    },
}


class OcrError(RuntimeError):
    """The transcription model gave no usable answer."""


def prepare_photo(data: bytes, media_type: str) -> tuple[bytes, str]:
    """Upright (EXIF applied), at most MAX_EDGE px, JPEG. Undecodable → as is."""
    try:
        img = Image.open(io.BytesIO(data))
        img = ImageOps.exif_transpose(img)
        img.load()
    except Exception:
        return data, media_type
    if max(img.size) > MAX_EDGE:
        img.thumbnail((MAX_EDGE, MAX_EDGE), Image.LANCZOS)
    buf = io.BytesIO()
    img.convert("RGB").save(buf, "JPEG", quality=90)
    return buf.getvalue(), "image/jpeg"


def rotate_clockwise(data: bytes, degrees: int) -> bytes:
    """JPEG bytes turned `degrees` clockwise (PIL rotates counter-clockwise)."""
    img = Image.open(io.BytesIO(data))
    buf = io.BytesIO()
    img.rotate(-degrees, expand=True).convert("RGB").save(buf, "JPEG", quality=90)
    return buf.getvalue()


async def _read_once(data: bytes, media_type: str) -> tuple[int, str]:
    client = structure.get_anthropic_client()
    response = await client.messages.create(
        model=OCR_MODEL,
        max_tokens=16000,
        output_config={"effort": "medium", "format": _OCR_FORMAT},
        messages=[
            {
                "role": "user",
                "content": [
                    {
                        "type": "image",
                        "source": {
                            "type": "base64",
                            "media_type": media_type,
                            "data": base64.b64encode(data).decode("ascii"),
                        },
                    },
                    {"type": "text", "text": OCR_PROMPT},
                ],
            }
        ],
    )
    if response.stop_reason != "end_turn":
        raise OcrError(f"transcription stopped: {response.stop_reason}")
    raw = "".join(b.text for b in response.content if getattr(b, "type", None) == "text")
    try:
        payload = json.loads(raw)
        rotation = int(payload["rotation"])
        text = str(payload["text"])
    except (ValueError, KeyError, TypeError) as exc:
        raise OcrError("transcription was not valid JSON") from exc
    return (rotation if rotation in ROTATIONS else 0), text


async def transcribe_photo(data: bytes, media_type: str) -> str:
    """One photo → its text, verbatim. Rotated photos are turned and re-read."""
    prepared, mime = prepare_photo(data, media_type)
    rotation, text = await _read_once(prepared, mime)
    if rotation:
        try:
            upright = rotate_clockwise(prepared, rotation)
        except Exception:
            return text
        _, text = await _read_once(upright, "image/jpeg")
    return text.strip()


async def transcribe_photos(images: list[bytes], media_types: list[str]) -> str:
    """All photos of one recipe, read in parallel, joined in upload order."""
    texts = await asyncio.gather(
        *(transcribe_photo(d, m) for d, m in zip(images, media_types, strict=True))
    )
    return "\n\n".join(t for t in texts if t)


# --- verbatim check ------------------------------------------------------------

_BULLET = re.compile(r"^\s*(?:[-•·*▪●◦]|\d+[.)])\s*")


def _normalise(text: str) -> str:
    text = unicodedata.normalize("NFC", text).lower()
    return re.sub(r"\s+", " ", text).strip()


def steps_match_source(steps: list[str], source: str) -> bool:
    """True when every step is copied word for word from the transcription."""
    haystack = _normalise(source)
    return all(_normalise(_BULLET.sub("", step)) in haystack for step in steps if step.strip())
