"""Turns a customer's camera capture into the finished post: crop, filter, text overlay and the OFFLet watermark.

Everything is done on the server with ffmpeg, so the watermark cannot be removed on the phone and a reel always ends up as
H.264 + AAC MP4 (what Instagram accepts), whatever the browser recorded (Chrome gives WebM, Safari gives MP4).

Nothing from the client is ever put into an ffmpeg command as text: the filter and the crop shape come from fixed tables,
the crop position and zoom are clamped numbers, and the text layer is a PNG that is re-encoded by Pillow first.
"""
import json
import logging
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

from django.conf import settings

log = logging.getLogger(__name__)
MAX_SECONDS = 90
SIZES = {"9:16": (1080, 1920), "1:1": (1080, 1080), "4:5": (1080, 1350)}
FILTERS = {
    "none": "",
    "warm": "colorbalance=rs=.10:gs=.02:bs=-.10,eq=saturation=1.10",
    "cool": "colorbalance=rs=-.08:bs=.12,eq=saturation=1.05",
    "vivid": "eq=saturation=1.50:contrast=1.08",
    "fade": "eq=saturation=.78:contrast=.90:brightness=.05",
    "mono": "hue=s=0,eq=contrast=1.10",
    "noir": "hue=s=0,eq=contrast=1.40:brightness=-.06",
}
WATERMARK = Path(__file__).resolve().parent / "static" / "app" / "ugc-watermark.png"
TIMEOUT = 240


class RenderError(Exception):
    """Message is safe to show to the customer."""


def ffmpeg_ready():
    return bool(shutil.which("ffmpeg") and shutil.which("ffprobe") and WATERMARK.exists())


def sniff(path):
    """Real container type from the first bytes, not from the file name: 'webm', 'mp4' or '' (anything else is refused)."""
    with open(path, "rb") as f:
        head = f.read(16)
    if head[:4] == b"\x1a\x45\xdf\xa3":
        return "webm"
    if head[4:8] in (b"ftyp", b"moov", b"mdat", b"wide", b"free", b"skip"):
        return "mp4"
    return ""


def _limits():
    import resource
    resource.setrlimit(resource.RLIMIT_CPU, (200, 200))
    resource.setrlimit(resource.RLIMIT_AS, (4 * 1024 ** 3, 4 * 1024 ** 3))


def _run(args):
    try:
        done = subprocess.run(args, capture_output=True, timeout=TIMEOUT, preexec_fn=_limits, check=False)
    except subprocess.TimeoutExpired:
        raise RenderError("That took too long to process. Try a shorter clip.")
    if done.returncode != 0:
        log.warning("ffmpeg failed: %s", done.stderr.decode("utf-8", "replace")[-600:])
        raise RenderError("We could not process that recording. Please try again.")
    return done


def _num(value, low, high, default):
    try:
        number = float(value)
    except (TypeError, ValueError):
        return default
    if number != number:   # NaN
        return default
    return max(low, min(high, number))


def probe_duration(path):
    done = _run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "json", str(path)])
    try:
        return float(json.loads(done.stdout)["format"]["duration"])
    except (KeyError, ValueError, TypeError):
        return 0.0


def clean_overlay(raw_path, size, out_path):
    """The text layer: must be a real image; re-encoded at the final size so nothing from the upload reaches ffmpeg."""
    from PIL import Image
    Image.MAX_IMAGE_PIXELS = 40_000_000
    with Image.open(raw_path) as im:
        im.load()
        im = im.convert("RGBA").resize(size, Image.LANCZOS)
        im.save(out_path, "PNG")


def render(src, kind, ratio="9:16", px=0.5, py=0.5, zoom=1.0, filt="none", overlay=None, workdir=None):
    """Returns (final_path, poster_path_or_None, duration_seconds). `src` is a server-side temp file."""
    if not ffmpeg_ready():
        raise RenderError("Photo and reel processing is not available on this server yet.")
    ratio = ratio if ratio in SIZES else "9:16"
    filt = filt if filt in FILTERS else "none"
    W, H = SIZES[ratio]
    px, py, zoom = _num(px, 0, 1, .5), _num(py, 0, 1, .5), _num(zoom, 1, 3, 1)
    A = W / H
    cw = f"trunc(min(iw\\,ih*{A:.6f})/{zoom:.4f}/2)*2"   # commas inside an expression must be escaped for ffmpeg
    chain = (f"crop=w={cw}:h=trunc({cw}/{A:.6f}/2)*2:x={px:.4f}*(iw-out_w):y={py:.4f}*(ih-out_h),"
             f"scale={W}:{H}:flags=lanczos,setsar=1")
    if FILTERS[filt]:
        chain += "," + FILTERS[filt]
    wm_w = int(W * .24)
    wm_y = 150 if ratio == "9:16" else 48
    inputs, graph = [], f"[0:v]{chain},format=yuv420p[b0]"
    last, idx = "b0", 1
    work = Path(workdir or tempfile.mkdtemp(prefix="ugc-"))
    if overlay:
        ov = work / "overlay.png"
        clean_overlay(overlay, (W, H), ov)
        inputs += ["-i", str(ov)]
        graph += f";[{idx}:v]format=rgba[ov];[{last}][ov]overlay=0:0:format=auto[b{idx}]"
        last, idx = f"b{idx}", idx + 1
    inputs += ["-i", str(WATERMARK)]
    graph += f";[{idx}:v]scale={wm_w}:-1[wm];[{last}][wm]overlay=x=W-w-36:y={wm_y}:format=auto,format=" + \
        ("yuvj420p" if kind == "photo" else "yuv420p") + "[out]"
    base = ["ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error", "-y", "-protocol_whitelist", "file"]
    if kind == "photo":
        out = work / "final.jpg"
        _run(base + ["-f", "image2", "-i", str(src)] + inputs + ["-filter_complex", graph, "-map", "[out]",
                                                                  "-frames:v", "1", "-q:v", "2", "-update", "1", str(out)])
        return out, None, 0.0
    container = sniff(src)
    if not container:
        raise RenderError("That recording is not a video we can use.")
    demuxer = "matroska,webm" if container == "webm" else "mov,mp4,m4a,3gp,3g2,mj2"
    out = work / "final.mp4"
    _run(base + ["-f", demuxer, "-i", str(src)] + inputs + [
        "-filter_complex", graph, "-map", "[out]", "-map", "0:a:0?", "-t", str(MAX_SECONDS),
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-r", "30", "-pix_fmt", "yuv420p", "-profile:v", "high",
        "-movflags", "+faststart", "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-ac", "2", str(out)])
    duration = probe_duration(out)
    if duration < 1:
        raise RenderError("That reel is too short. Record at least 1 second.")
    poster = work / "poster.jpg"
    try:
        _run(base + ["-ss", str(min(.5, duration / 2)), "-i", str(out), "-frames:v", "1", "-q:v", "3", "-update", "1", str(poster)])
    except RenderError:
        poster = None
    return out, poster, min(duration, MAX_SECONDS)
