"""Security helpers: upload checks, password strength, login lockout.

Everything here is dependency-free apart from Pillow (already required) and Django's cache.
"""
import os

from django.core.cache import cache
from rest_framework.exceptions import Throttled, ValidationError

# --------------------------------------------------------------------------- uploads
SAFE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".mp4", ".webm", ".mov"}
IMAGE_FORMATS = {"JPEG", "PNG", "WEBP"}
MAX_PIXELS = 40_000_000


def safe_ext(filename):
    """Extension to store an upload under. Anything unexpected (.html, .svg, .js ...) becomes .bin, so a file can never
    be served back by the web server as an active document, whatever the client claimed."""
    ext = os.path.splitext(str(filename or ""))[1].lower()
    return ext if ext in SAFE_EXTENSIONS else ".bin"


def shrink_image(upload, max_px=1600, min_bytes=300 * 1024):
    """Make a big photo small: fix rotation, drop EXIF/GPS, cap the longest side and re-encode (JPEG, or PNG when it has
    transparency). Done in place on the uploaded file, so everything saved afterwards is lighter and loads fast.
    Small images and anything that would not get smaller are left alone. Never raises: on any problem the original is kept."""
    if not upload:
        return upload
    try:
        import io
        import os
        import tempfile
        from PIL import Image, ImageOps
        upload.seek(0)
        with Image.open(upload) as im:
            width, height = im.size
            if upload.size <= min_bytes and max(width, height) <= max_px:
                upload.seek(0)
                return upload
            im = ImageOps.exif_transpose(im)
            has_alpha = im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info)
            im.thumbnail((max_px, max_px))
            buf = io.BytesIO()
            if has_alpha:
                im.convert("RGBA").save(buf, "PNG", optimize=True)
                ext, ctype = ".png", "image/png"
            else:
                im.convert("RGB").save(buf, "JPEG", quality=85, optimize=True)
                ext, ctype = ".jpg", "image/jpeg"
        data = buf.getvalue()
        if len(data) >= upload.size and max(width, height) <= max_px:
            upload.seek(0)
            return upload
        if callable(getattr(upload, "temporary_file_path", None)):
            resized = tempfile.NamedTemporaryFile(suffix=ext)
            resized.write(data)
            resized.flush()
            resized.seek(0)
            original = upload.file
            upload.file = resized
            original.close()
        else:
            upload.file = io.BytesIO(data)
        upload.size = len(data)
        upload.name = os.path.splitext(upload.name or "image")[0] + ext
        upload.content_type = ctype
        upload.seek(0)
    except Exception:
        try:
            upload.seek(0)
        except Exception:
            pass
    return upload


def check_image_upload(upload, max_bytes=5 * 1024 * 1024, label="image"):
    """Really decode the file (the Content-Type header is client-controlled and proves nothing)."""
    if not upload:
        return
    if upload.size > max_bytes:
        raise ValidationError(f"The {label} must be {max_bytes // (1024 * 1024)} MB or smaller.")
    from PIL import Image
    try:
        upload.seek(0)
        with Image.open(upload) as im:
            fmt = im.format
            too_big = im.size[0] * im.size[1] > MAX_PIXELS   # a tiny file can still unpack to gigabytes
            if not too_big:
                im.verify()
    except Exception:
        raise ValidationError(f"Upload a JPEG, PNG or WebP {label}.")
    finally:
        try:
            upload.seek(0)
        except Exception:
            pass
    if too_big:
        raise ValidationError(f"That {label} is too large in pixels. Use a photo under 40 megapixels.")
    if fmt not in IMAGE_FORMATS:
        raise ValidationError(f"Upload a JPEG, PNG or WebP {label}.")
    shrink_image(upload)


def check_video_upload(upload, max_bytes=25 * 1024 * 1024):
    if not upload:
        return
    if upload.size > max_bytes:
        raise ValidationError(f"Videos must be {max_bytes // (1024 * 1024)} MB or smaller.")
    try:
        upload.seek(0)
        head = upload.read(12)
        upload.seek(0)
    except Exception:
        head = b""
    is_mp4_or_mov = len(head) >= 8 and head[4:8] == b"ftyp"
    is_webm = head[:4] == b"\x1a\x45\xdf\xa3"
    if not (is_mp4_or_mov or is_webm):
        raise ValidationError("Upload an MP4, WebM or MOV video.")


# --------------------------------------------------------------------------- passwords
COMMON_PASSWORDS = {
    "123456", "1234567", "12345678", "123456789", "1234567890", "111111", "000000", "121212", "123123", "654321",
    "112233", "666666", "888888", "999999", "555555", "222222", "333333", "444444", "777777", "987654", "987654321",
    "password", "passw0rd", "qwerty", "qwerty123", "qwertyuiop", "abcdef", "abc123", "abcd1234", "iloveyou",
    "admin123", "welcome", "letmein", "india123", "offlet", "offlet123",
}


def weak_password(password, mobile=""):
    """Return a user-facing message when the password is too easy to guess, else None."""
    if not isinstance(password, str) or len(password) < 6:
        return "Use a password with at least 6 characters."
    p = password.strip().lower()
    if p in COMMON_PASSWORDS:
        return "That password is too common. Choose something harder to guess."
    if mobile and p == str(mobile).strip().lower():
        return "Your password cannot be your mobile number."
    if len(set(p)) == 1:
        return "Your password cannot be one repeated character."
    return None


# --------------------------------------------------------------------------- login lockout
LOGIN_MAX_FAILURES = 8
LOGIN_WINDOW_SECONDS = 15 * 60


def _login_key(identifier):
    return "login-fail:" + str(identifier or "").strip().lower()[:64]


def login_check_locked(identifier):
    """Per-account guard on top of the per-IP throttle (many users share one carrier IP, so IP limits alone are weak)."""
    if (cache.get(_login_key(identifier)) or 0) >= LOGIN_MAX_FAILURES:
        raise Throttled(detail="Too many wrong attempts. Wait 15 minutes or reset your password with an OTP.",
                        wait=LOGIN_WINDOW_SECONDS)


def login_record_failure(identifier):
    key = _login_key(identifier)
    try:
        cache.add(key, 0, LOGIN_WINDOW_SECONDS)
        cache.incr(key)
    except Exception:
        cache.set(key, (cache.get(key) or 0) + 1, LOGIN_WINDOW_SECONDS)


def login_clear_failures(identifier):
    cache.delete(_login_key(identifier))
