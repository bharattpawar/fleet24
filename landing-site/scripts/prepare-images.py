"""Builds the landing site's optimised images from the brand art already in the repo.

Run from landing-site/:  python scripts/prepare-images.py   (needs Pillow)
Writes into public/images/ and public/apple-touch-icon.png.
The social preview is built from scripts/og.html (see README).
Re-run after swapping any source file below; the page reads the output names only.
"""
from pathlib import Path
from PIL import Image, ImageDraw

SITE = Path(__file__).resolve().parent.parent
REPO = SITE.parent
OUT = SITE / "public" / "images"
OUT.mkdir(parents=True, exist_ok=True)

HOME_ART = REPO / "admin-dashboard/public/home-art"
COVERS = REPO / "customer-app/assets/restaurant-covers"

GREEN = (36, 83, 63)
IVORY = (248, 244, 234)
AMBER = (232, 163, 61)


def save_widths(src: Path, name: str, widths, quality=70):
    im = Image.open(src)
    im = im.convert("RGBA" if im.mode in ("RGBA", "LA", "P") else "RGB")
    if im.mode == "RGBA":  # stray near-transparent pixels show as haze on dark colours
        im.putalpha(im.getchannel("A").point(lambda v: 0 if v < 16 else v))
    for w in widths:
        h = round(im.height * w / im.width)
        im.resize((w, h), Image.LANCZOS).save(OUT / f"{name}-{w}.webp", "WEBP", quality=quality, method=6)
        print(f"{name}-{w}.webp  {w}x{h}")


# Cut-outs: hero thali, food panel, grocery panel
save_widths(HOME_ART / "thali.webp", "thali", [480, 900], quality=78)
save_widths(HOME_ART / "biryani.webp", "biryani", [480, 900], quality=78)
save_widths(HOME_ART / "shortcut-instant.webp", "grocery-bag", [384], quality=84)
# Table photos in the food panel and the phone
for key in ["dosa", "kulcha", "rolls", "chai"]:
    save_widths(COVERS / f"cover-{key}.webp", f"food-{key}", [480, 800])
# Phone only: two more 4:3 table photos
Image.open(COVERS / "cover-biryani.webp").convert("RGB").resize((480, 360), Image.LANCZOS).save(OUT / "food-biryani-480.webp", "WEBP", quality=70, method=6)
Image.open(COVERS / "cover-kitchen.webp").convert("RGB").crop((280, 270, 880, 720)).resize((480, 360), Image.LANCZOS).save(OUT / "food-paneer-480.webp", "WEBP", quality=70, method=6)
# Partners: a 4:5 crop of the kitchen table, bowl in the centre
kitchen = Image.open(COVERS / "cover-kitchen.webp").convert("RGB").crop((250, 0, 826, 720))
for w in (360, 576):
    kitchen.resize((w, round(720 * w / 576)), Image.LANCZOS).save(OUT / f"kitchen-{w}.webp", "WEBP", quality=74, method=6)
# Rider marker on the phone's map
save_widths(REPO / "customer-app/assets/tracking/rider-top@3x.png", "map-rider", [108], quality=90)


# Apple touch icon: same mark as favicon.svg (route from a dot to an amber destination)
def bezier(p0, p1, p2, p3, n=60):
    pts = []
    for i in range(n + 1):
        t = i / n
        a = (1 - t) ** 3
        b = 3 * (1 - t) ** 2 * t
        c = 3 * (1 - t) * t ** 2
        e = t ** 3
        pts.append((a * p0[0] + b * p1[0] + c * p2[0] + e * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + e * p3[1]))
    return pts


S = 180 / 64
icon = Image.new("RGB", (180, 180), GREEN)
di = ImageDraw.Draw(icon)
pts = [(x * S, y * S) for x, y in bezier((17, 46), (17, 28), (47, 36), (47, 19))]
di.line(pts, fill=IVORY, width=round(5 * S), joint="curve")
di.ellipse((17 * S - 6 * S, 46 * S - 6 * S, 17 * S + 6 * S, 46 * S + 6 * S), fill=IVORY)
di.ellipse((47 * S - 8 * S, 19 * S - 8 * S, 47 * S + 8 * S, 19 * S + 8 * S), fill=AMBER)
icon.save(SITE / "public" / "apple-touch-icon.png", optimize=True)
print("apple-touch-icon.png")
