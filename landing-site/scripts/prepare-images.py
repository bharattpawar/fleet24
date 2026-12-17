"""Builds the landing site's optimised images from the brand art already in the repo.

Run from landing-site/:  python scripts/prepare-images.py   (needs Pillow)
Writes into public/images/ and public/ (og-image.jpg, apple-touch-icon.png).
Re-run after swapping any source file below; the page reads the output names only.
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

SITE = Path(__file__).resolve().parent.parent
REPO = SITE.parent
OUT = SITE / "public" / "images"
OUT.mkdir(parents=True, exist_ok=True)

HOME_ART = REPO / "admin-dashboard/public/home-art"
COVERS = REPO / "customer-app/assets/restaurant-covers"
RIDER = REPO / "customer-app/assets/illustrations/rider/rider-poster.webp"
FONT_BOLD = REPO / "admin-dashboard/public/fonts/DMSans-800.ttf"
FONT_REG = REPO / "admin-dashboard/public/fonts/DMSans-400.ttf"

GREEN = (36, 83, 63)
IVORY = (248, 244, 234)
AMBER = (232, 163, 61)
LIME = (217, 240, 120)


def save_widths(src: Path, name: str, widths, quality=70):
    im = Image.open(src)
    im = im.convert("RGBA" if im.mode in ("RGBA", "LA", "P") else "RGB")
    for w in widths:
        h = round(im.height * w / im.width)
        im.resize((w, h), Image.LANCZOS).save(OUT / f"{name}-{w}.webp", "WEBP", quality=quality, method=6)
        print(f"{name}-{w}.webp  {w}x{h}")


# Hero: transparent biryani cut-out
save_widths(HOME_ART / "biryani.webp", "hero-biryani", [560, 820], quality=74)
# Story moments
save_widths(COVERS / "cover-kitchen.webp", "story-kitchen", [480, 720])
save_widths(HOME_ART / "paneer.webp", "story-paneer", [400, 640])
save_widths(RIDER, "story-rider", [480], quality=82)
# Featured food strip (same warm table grading across all five)
for key in ["biryani", "dosa", "kulcha", "rolls", "chai"]:
    save_widths(COVERS / f"cover-{key}.webp", f"food-{key}", [480, 800])


# Social preview 1200x630
og = Image.new("RGB", (1200, 630), GREEN)
d = ImageDraw.Draw(og)
dish = Image.open(HOME_ART / "biryani.webp").convert("RGBA").resize((600, 600), Image.LANCZOS)
d.ellipse((640, 40, 1240, 640), fill=(47, 100, 77))
og.paste(dish, (630, 45), dish)
big = ImageFont.truetype(str(FONT_BOLD), 84)
small = ImageFont.truetype(str(FONT_REG), 34)
tag = ImageFont.truetype(str(FONT_BOLD), 26)
d.text((80, 90), "Fleet", font=ImageFont.truetype(str(FONT_BOLD), 52), fill=IVORY)
d.text((80 + d.textlength("Fleet", font=ImageFont.truetype(str(FONT_BOLD), 52)), 90), "24",
       font=ImageFont.truetype(str(FONT_BOLD), 52), fill=LIME)
d.text((80, 230), "Good food.", font=big, fill=IVORY)
d.text((80, 325), "Closer than ever.", font=big, fill=IVORY)
d.text((80, 450), "Your neighbourhood favourites,", font=small, fill=(214, 226, 216))
d.text((80, 494), "delivered to your door.", font=small, fill=(214, 226, 216))
d.rounded_rectangle((80, 160, 80 + d.textlength("COMING SOON", font=tag) + 36, 160 + 44), radius=22, fill=AMBER)
d.text((98, 167), "COMING SOON", font=tag, fill=(23, 33, 27))
og.save(SITE / "public" / "og-image.jpg", "JPEG", quality=84, optimize=True, progressive=True)
print("og-image.jpg")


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
