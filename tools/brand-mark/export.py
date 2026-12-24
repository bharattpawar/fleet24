"""Draws the Fleet24 mark and writes every app icon and splash file. Needs Pillow only.

    python tools/brand-mark/export.py                 # all three apps, and mark.svg
    python tools/brand-mark/export.py --sheet out.png # compare the drafts
"""
import argparse
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
SLANT = 0.2  # Forward lean: x moves this much for each unit of height.
SCALE = 4    # Drawn this much larger, then reduced, for smooth edges.

# Each mark is on a 100 x 100 grid: strokes as (x1, y1, x2, y2, width) before the lean, and one dot (x, y, radius).
MARKS = {
    'a': {'strokes': [(30, 20, 30, 80, 17), (30, 20, 72, 20, 17), (30, 49, 60, 49, 17)], 'dot': (57, 78.5, 9.5)},
    'b': {'strokes': [(38, 20, 38, 80, 17), (17, 20, 76, 20, 17), (24, 49, 65, 49, 17)], 'dot': (64, 78.5, 9.5)},
    'c': {'strokes': [(32, 20, 32, 56, 17), (32, 20, 74, 20, 17), (32, 49, 62, 49, 17)], 'dot': (32, 80, 9.5)},
}
CHOSEN = 'a'
APPS = {
    'customer-app': {'back': '#193B2C', 'mark': '#D9F078', 'dot': '#D9F078'},
    'rider-app': {'back': '#D9F078', 'mark': '#193B2C', 'dot': '#193B2C'},
    'restaurant-app': {'back': '#F5F8F5', 'mark': '#24533F', 'dot': '#E98755'},
}


def leaned(mark):
    lean = lambda x, y: (x + (50 - y) * SLANT, y)
    strokes = [(*lean(a, b), *lean(c, d), w) for a, b, c, d, w in mark['strokes']]
    x, y, r = mark['dot']
    dot = (*lean(x, y), r)
    xs = [v for s in strokes for v in (s[0] - s[4] / 2, s[0] + s[4] / 2, s[2] - s[4] / 2, s[2] + s[4] / 2)] + [dot[0] - r, dot[0] + r]
    ys = [v for s in strokes for v in (s[1] - s[4] / 2, s[1] + s[4] / 2, s[3] - s[4] / 2, s[3] + s[4] / 2)] + [dot[1] - r, dot[1] + r]
    dx, dy = 50 - (min(xs) + max(xs)) / 2, 50 - (min(ys) + max(ys)) / 2
    strokes = [(a + dx, b + dy, c + dx, d + dy, w) for a, b, c, d, w in strokes]
    return strokes, (dot[0] + dx, dot[1] + dy, r), max(max(xs) - min(xs), max(ys) - min(ys))


def draw(size, mark, colour, dot_colour, back=None, share=0.61):
    """`share`: how much of the picture the mark fills."""
    strokes, dot, extent = leaned(mark)
    big = size * SCALE
    unit = big * share / extent
    at = lambda v: big / 2 + (v - 50) * unit
    image = Image.new('RGBA', (big, big), back or (0, 0, 0, 0))
    pen = ImageDraw.Draw(image)
    def ball(x, y, r, fill): pen.ellipse((at(x) - r * unit, at(y) - r * unit, at(x) + r * unit, at(y) + r * unit), fill=fill)
    for x1, y1, x2, y2, w in strokes:
        length = ((x2 - x1) ** 2 + (y2 - y1) ** 2) ** 0.5
        nx, ny = -(y2 - y1) / length * w / 2, (x2 - x1) / length * w / 2
        pen.polygon([(at(x1 + nx), at(y1 + ny)), (at(x2 + nx), at(y2 + ny)), (at(x2 - nx), at(y2 - ny)), (at(x1 - nx), at(y1 - ny))], fill=colour)
        ball(x1, y1, w / 2, colour); ball(x2, y2, w / 2, colour)
    ball(*dot, dot_colour)
    # A flat background colour under the clear parts keeps the reduced edges clean.
    return image.resize((size, size), Image.LANCZOS)


def svg(mark, colours):
    strokes, dot, extent = leaned(mark)
    k = 61 / extent
    lines = ''.join(f'<path d="M{a:.2f} {b:.2f}L{c:.2f} {d:.2f}" stroke-width="{w}"/>' for a, b, c, d, w in strokes)
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="{colours["back"]}"/>'
            f'<g transform="translate(50 50) scale({k:.4f}) translate(-50 -50)" fill="none" stroke="{colours["mark"]}" stroke-linecap="round">{lines}'
            f'<circle cx="{dot[0]:.2f}" cy="{dot[1]:.2f}" r="{dot[2]}" fill="{colours["dot"]}" stroke="none"/></g></svg>\n')


def export(app, colours, mark):
    out = ROOT / app / 'assets'
    ink, dot, back = colours['mark'], colours['dot'], colours['back']
    draw(1024, mark, ink, dot, back, 0.56).convert('RGB').save(out / 'icon.png', optimize=True)
    # Android shows the middle 66 of 108 units; the mark stays inside that circle.
    draw(1024, mark, ink, dot, None, 0.42).save(out / 'android-icon-foreground.png', optimize=True)
    Image.new('RGB', (1024, 1024), back).save(out / 'android-icon-background.png', optimize=True)
    draw(1024, mark, '#FFFFFF', '#FFFFFF', None, 0.42).save(out / 'android-icon-monochrome.png', optimize=True)
    draw(1024, mark, '#24533F', '#24533F', None, 0.56).save(out / 'splash-icon.png', optimize=True)
    draw(96, mark, '#FFFFFF', '#FFFFFF', None, 0.8).save(out / 'notification-icon.png', optimize=True)
    draw(48, mark, ink, dot, back, 0.66).convert('RGB').save(out / 'favicon.png', optimize=True)


def sheet(path):
    page = Image.new('RGB', (1080, 40 + 330 * len(MARKS)), '#FFFFFF')
    pen = ImageDraw.Draw(page)
    for row, (name, mark) in enumerate(MARKS.items()):
        y = 30 + row * 330
        pen.text((16, y), name.upper(), fill='#17211B', font_size=30)
        for column, colours in enumerate(APPS.values()):
            x = 60 + column * 340
            for size, dx, dy in ((192, 0, 0), (96, 204, 0), (48, 204, 112)):
                # What a launcher shows: the middle 72 of 108 units, cut to a shape.
                whole = draw(round(size * 1.5), mark, colours['mark'], colours['dot'], colours['back'], 0.42)
                edge = (whole.width - size) // 2
                shown = whole.crop((edge, edge, edge + size, edge + size))
                for shape in ('round', 'square'):
                    mask = Image.new('L', (size * 4, size * 4), 0)
                    m = ImageDraw.Draw(mask)
                    if shape == 'round': m.ellipse((0, 0, size * 4 - 1, size * 4 - 1), fill=255)
                    else: m.rounded_rectangle((0, 0, size * 4 - 1, size * 4 - 1), size, fill=255)
                    if shape == 'square' and size == 192: continue
                    ox = dx if size == 192 else dx + (0 if shape == 'round' else (0 if size == 96 else 56))
                    oy = dy if size != 96 or shape == 'round' else 176
                    page.paste(shown, (x + ox, y + oy), mask.resize((size, size), Image.LANCZOS))
    page.save(path)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--sheet', type=Path)
    args = parser.parse_args()
    if args.sheet:
        sheet(args.sheet)
    else:
        for app, colours in APPS.items():
            export(app, colours, MARKS[CHOSEN])
        (Path(__file__).parent / 'mark.svg').write_text(svg(MARKS[CHOSEN], APPS['customer-app']), encoding='utf8')
