"""Photo transcription tests. The Anthropic client is always mocked."""

import io
import json
from types import SimpleNamespace

from PIL import Image

from mealy_worker import ocr, structure


def jpeg(w: int, h: int, orientation: int | None = None) -> bytes:
    img = Image.new("RGB", (w, h), "white")
    img.paste((0, 0, 0), (0, 0, 10, 10))  # a black mark in the top-left corner
    buf = io.BytesIO()
    exif = Image.Exif()
    if orientation:
        exif[274] = orientation
    img.save(buf, "JPEG", exif=exif.tobytes())
    return buf.getvalue()


def size(data: bytes) -> tuple[int, int]:
    return Image.open(io.BytesIO(data)).size


class FakeClient:
    def __init__(self, replies: list[dict], stop_reason: str = "end_turn"):
        self.calls: list[dict] = []
        self._replies = list(replies)
        self._stop = stop_reason
        self.messages = SimpleNamespace(create=self._create)

    async def _create(self, **kwargs):
        self.calls.append(kwargs)
        reply = self._replies.pop(0)
        return SimpleNamespace(
            stop_reason=self._stop,
            content=[SimpleNamespace(type="text", text=json.dumps(reply))],
        )


def use(monkeypatch, client: FakeClient) -> FakeClient:
    monkeypatch.setattr(structure, "get_anthropic_client", lambda: client)
    return client


def test_prepare_photo_applies_exif_and_caps_the_long_edge():
    # stored landscape with "rotate 90° CW to display" → upright portrait
    data, mime = ocr.prepare_photo(jpeg(4032, 3024, orientation=6), "image/heic")
    assert mime == "image/jpeg"
    assert size(data) == (1176, 1568)


def test_prepare_photo_keeps_small_photos_and_passes_unknown_bytes_through():
    assert size(ocr.prepare_photo(jpeg(800, 600), "image/jpeg")[0]) == (800, 600)
    assert ocr.prepare_photo(b"not an image", "image/png") == (b"not an image", "image/png")


def test_rotate_clockwise_turns_the_page():
    turned = Image.open(io.BytesIO(ocr.rotate_clockwise(jpeg(40, 20), 90)))
    assert turned.size == (20, 40)
    # the top-left mark ends up top-right after a clockwise quarter turn
    assert turned.getpixel((15, 2))[0] < 80
    assert turned.getpixel((2, 2))[0] > 170


async def test_upright_photo_is_read_once(monkeypatch):
    client = use(monkeypatch, FakeClient([{"rotation": 0, "text": " Suquet de Rape \n"}]))
    text = await ocr.transcribe_photo(jpeg(800, 600), "image/jpeg")
    assert text == "Suquet de Rape"
    assert len(client.calls) == 1
    call = client.calls[0]
    assert call["model"] == ocr.OCR_MODEL
    assert call["output_config"]["format"]["type"] == "json_schema"
    assert "tool_choice" not in call  # forced tool use is not allowed on this model


async def test_sideways_photo_is_rotated_and_read_again(monkeypatch):
    client = use(
        monkeypatch,
        FakeClient([
            {"rotation": 90, "text": "garbled sideways guess"},
            {"rotation": 0, "text": "Pelamos y troceamos las patatas"},
        ]),
    )
    text = await ocr.transcribe_photo(jpeg(1600, 1200), "image/jpeg")
    assert text == "Pelamos y troceamos las patatas"
    assert len(client.calls) == 2
    second = client.calls[1]["messages"][0]["content"][0]["source"]
    import base64

    assert size(base64.b64decode(second["data"])) == (1176, 1568)


async def test_photos_join_in_upload_order(monkeypatch):
    use(monkeypatch, FakeClient([{"rotation": 0, "text": "uno"}, {"rotation": 0, "text": "dos"}]))
    text = await ocr.transcribe_photos([jpeg(50, 50), jpeg(60, 60)], ["image/jpeg"] * 2)
    assert text == "uno\n\ndos"


async def test_refused_or_cut_off_transcription_raises(monkeypatch):
    use(monkeypatch, FakeClient([{"rotation": 0, "text": "x"}], stop_reason="max_tokens"))
    try:
        await ocr.transcribe_photo(jpeg(50, 50), "image/jpeg")
    except ocr.OcrError:
        pass
    else:  # pragma: no cover
        raise AssertionError("expected OcrError")


def test_steps_match_source_ignores_bullets_case_and_line_breaks():
    source = "ELABORACIÓN:\n• Rallamos los tomates y removeremos. Picaremos\n\ndos dientes de ajos. Reservamos"
    assert ocr.steps_match_source(
        ["Rallamos los tomates y removeremos. Picaremos dos dientes de ajos. Reservamos"], source
    )
    assert ocr.steps_match_source(["• rallamos los tomates"], source)
    assert not ocr.steps_match_source(["Las chasquearas no espesa después"], source)
