"""Make the shipped startup atlas small: every second pose, 320 px each, in a 6 x 4 grid.

A 3840 x 2880 atlas takes 42 MB once decoded; this one takes about 9 MB. Run it after pack.py:

    python tools/startup-characters/shrink.py customer-app/assets/illustrations/rider/rider-cycle.json
"""
import json
import sys
from pathlib import Path
from PIL import Image

FRAMES, COLUMNS, ROWS, CELL = 24, 6, 4, 320

for name in sys.argv[1:]:
    meta_path = Path(name)
    atlas_path = meta_path.with_suffix('.webp')
    meta = json.loads(meta_path.read_text(encoding='utf8'))
    if meta['frames'] == FRAMES:
        continue
    source = Image.open(atlas_path).convert('RGBA')
    cell, step = source.width // meta['columns'], meta['frames'] // FRAMES
    small = Image.new('RGBA', (COLUMNS * CELL, ROWS * CELL))
    for i in range(FRAMES):
        x, y = (i * step) % meta['columns'] * cell, (i * step) // meta['columns'] * cell
        pose = source.crop((x, y, x + cell, y + cell)).resize((CELL, CELL), Image.LANCZOS)
        small.paste(pose, (i % COLUMNS * CELL, i // COLUMNS * CELL))
    small.save(atlas_path, 'WEBP', quality=88, method=6)
    meta.update(frames=FRAMES, columns=COLUMNS, rows=ROWS, cellPixels=CELL, atlasBytes=atlas_path.stat().st_size)
    meta_path.write_text(json.dumps(meta, indent=2) + '\n', encoding='utf8')
    print(name, atlas_path.stat().st_size)
