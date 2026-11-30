from io import BytesIO

import qrcode
import qrcode.image.svg


def build_table_qr_target_url(base_url: str, qr_token: str) -> str:
    return f"{base_url.rstrip('/')}/t/{qr_token}"


def generate_qr_svg(content: str) -> str:
    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=10,
        border=2,
    )
    qr.add_data(content)
    qr.make(fit=True)
    img = qr.make_image(image_factory=qrcode.image.svg.SvgPathImage)
    buf = BytesIO()
    img.save(buf)
    return buf.getvalue().decode("utf-8")
