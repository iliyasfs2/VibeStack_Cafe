from io import BytesIO

from PIL import Image, ImageOps, UnidentifiedImageError

from app.core.exceptions import BadRequestError

ALLOWED_IMAGE_FORMATS = {"JPEG", "PNG", "WEBP"}


def process_image_to_webp(
    raw_bytes: bytes,
    max_dimension: int,
    quality: int,
) -> tuple[bytes, int, int]:
    if not raw_bytes:
        raise BadRequestError("Uploaded file is empty")

    try:
        with Image.open(BytesIO(raw_bytes)) as opened:
            if opened.format not in ALLOWED_IMAGE_FORMATS:
                raise BadRequestError("Only JPEG, PNG, and WebP images are supported")
            transposed = ImageOps.exif_transpose(opened)
            if transposed.mode not in ("RGB", "RGBA"):
                has_alpha = "A" in transposed.getbands()
                transposed = transposed.convert("RGBA" if has_alpha else "RGB")
            transposed.thumbnail((max_dimension, max_dimension), Image.Resampling.LANCZOS)
            width, height = transposed.size
            output = BytesIO()
            transposed.save(output, format="WEBP", quality=quality, method=4)
            return output.getvalue(), width, height
    except UnidentifiedImageError as exc:
        raise BadRequestError("Invalid image file") from exc
    except OSError as exc:
        raise BadRequestError("Corrupted image file") from exc
