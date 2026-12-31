"""Photo & PDF ingestion (Task 7).

Photos: multiple images = one recipe (spec §3.2). Each photo is transcribed
word for word (``ocr.transcribe_photos``), the transcription is stored
verbatim, and the recipe is structured from that text, so steps are copied
from what the photos say. If transcription fails, the older single
multi-image call (OCR + structuring together) is the fallback.

PDFs: text layer via ``pypdf`` fed to the structuring brain; scanned PDFs are
rasterised with ``pypdfium2`` and treated as photos.
"""

from __future__ import annotations

import io
import logging

import pypdf
import pypdfium2 as pdfium

from ..models import CanonicalRecipe, IngestResult, Verbatim
from ..ocr import steps_match_source, transcribe_photos
from ..structure import structure_images, structure_text

log = logging.getLogger(__name__)

MAX_PDF_PAGES = 8
CONFIDENCE_REVIEW_THRESHOLD = 0.6


PHOTO_HINT = (
    "The OCR text is a word-for-word transcription of printed or handwritten "
    "recipe photos, one photo after another; the photos may be out of order, "
    "so follow the text (a sentence cut off at the end of one photo carries "
    "on in another). Copy every ingredient line and every step EXACTLY as "
    "transcribed — same words, same language — one step per bullet, number "
    "or paragraph of the method. Do not shorten, merge, reword, translate or "
    "fix them. Introductions, stories and closing remarks are not steps."
)


async def _structure_photos(
    images: list[bytes], media_types: list[str], kind: str
) -> tuple[CanonicalRecipe, str, bool]:
    """(canonical, verbatim text, needs_review) for photos or scanned pages."""
    try:
        ocr_text = await transcribe_photos(images, media_types)
    except Exception:
        log.exception("photo transcription failed; using the single vision call")
        ocr_text = ""
    if not ocr_text.strip():
        canonical, ocr_text = await structure_images(images, media_types)
        return canonical, ocr_text, canonical.confidence < CONFIDENCE_REVIEW_THRESHOLD

    canonical = await structure_text(Verbatim(kind=kind, ocr_text=ocr_text), hint=PHOTO_HINT)
    needs_review = (
        canonical.confidence < CONFIDENCE_REVIEW_THRESHOLD
        or not steps_match_source(canonical.steps, ocr_text)
    )
    return canonical, ocr_text, needs_review


async def ingest_images(images: list[bytes], media_types: list[str]) -> IngestResult:
    """N photos of one recipe → verbatim transcription → {verbatim OCR, canonical}."""
    canonical, ocr_text, needs_review = await _structure_photos(images, media_types, "photo")
    return IngestResult(
        verbatim=Verbatim(kind="photo", ocr_text=ocr_text or None),
        canonical=canonical,
        needs_review=needs_review,
    )


def _extract_pdf_text(data: bytes) -> str:
    try:
        reader = pypdf.PdfReader(io.BytesIO(data))
        pages = [page.extract_text() or "" for page in reader.pages]
    except Exception:
        return ""
    return "\n\n".join(p for p in pages if p.strip())


def _rasterize(data: bytes) -> list[bytes]:
    """Render PDF pages to PNG bytes (scanned PDFs → photos)."""
    try:
        doc = pdfium.PdfDocument(data)
    except Exception:
        return []
    pngs: list[bytes] = []
    try:
        for index in range(min(len(doc), MAX_PDF_PAGES)):
            page = doc[index]
            bitmap = page.render(scale=2.0)
            image = bitmap.to_pil()
            buf = io.BytesIO()
            image.save(buf, format="PNG")
            pngs.append(buf.getvalue())
    except Exception:
        pass
    finally:
        doc.close()
    return pngs


async def ingest_pdf(data: bytes) -> IngestResult:
    """PDF → text layer if present, else rasterise pages → vision."""
    text = _extract_pdf_text(data)
    if text.strip():
        verbatim = Verbatim(kind="pdf", ocr_text=text)
        canonical = await structure_text(verbatim)
        return IngestResult(
            verbatim=verbatim,
            canonical=canonical,
            needs_review=canonical.confidence < CONFIDENCE_REVIEW_THRESHOLD,
        )

    pages = _rasterize(data)
    if not pages:
        return IngestResult(
            verbatim=Verbatim(kind="pdf"),
            canonical=None,
            needs_review=True,
        )
    canonical, ocr_text, needs_review = await _structure_photos(
        pages, ["image/png"] * len(pages), "pdf"
    )
    return IngestResult(
        verbatim=Verbatim(kind="pdf", ocr_text=ocr_text or None),
        canonical=canonical,
        needs_review=needs_review,
    )
