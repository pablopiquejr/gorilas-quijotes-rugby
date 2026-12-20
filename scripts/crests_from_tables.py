"""Recorta los escudos de capturas de clasificaciones/partidos de rugbymadrid.com y los pasa a pixel art.

Uso: python scripts/crests_from_tables.py <captura> <x0> <x1> <ID1,ID2,...> [--sheet hoja.png]
  Busca, entre las columnas x0..x1, los escudos de arriba abajo (uno por fila) y los guarda:
  - HD (fondo transparente) en scripts/source/logos/<ID>.png
  - pixel art (30 px) en public/assets/logos/<ID>.png
El fondo (blanco o gris claro de las filas alternas) se quita solo desde el borde hacia dentro,
así que el blanco de dentro del escudo se conserva.
"""
import sys
from collections import deque
from PIL import Image

SRC = 'scripts/source/logos'
OUT = 'public/assets/logos'


def is_bg(p):
    r, g, b = p[:3]
    return min(r, g, b) >= 228 and max(r, g, b) - min(r, g, b) <= 10


def pixelate(img, max_side, colors=12):
    img = img.convert('RGBA')
    w, h = img.size
    k = max_side / max(w, h)
    small = img.resize((max(1, round(w * k)), max(1, round(h * k))), Image.BOX)
    a = small.getchannel('A').point(lambda v: 255 if v >= 110 else 0)
    rgb = Image.new('RGB', small.size, (0, 0, 0))
    rgb.paste(small.convert('RGB'), mask=a)
    q = rgb.quantize(colors=colors, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).convert('RGB')
    out = q.convert('RGBA'); out.putalpha(a)
    W, H = out.size
    canvas = Image.new('RGBA', (W + 2, H + 2), (0, 0, 0, 0))
    canvas.paste(out, (1, 1))
    px = canvas.load(); src = canvas.copy().load()
    for y in range(H + 2):
        for x in range(W + 2):
            if src[x, y][3] == 0 and any(0 <= x + dx < W + 2 and 0 <= y + dy < H + 2 and src[x + dx, y + dy][3] for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                px[x, y] = (12, 12, 16, 255)
    return canvas


def segments(img, x0, x1, min_h=12, gap=4):
    """Tramos verticales con 'tinta' entre x0 y x1 (un escudo por tramo)."""
    px = img.load()
    W, H = img.size
    rows = [sum(1 for x in range(x0, x1) if not is_bg(px[x, y])) for y in range(H)]
    segs, start, last = [], None, None
    for y, n in enumerate(rows):
        if n >= 2:
            if start is None: start = y
            last = y
        elif start is not None and y - last > gap:
            if last - start + 1 >= min_h: segs.append((start, last + 1))
            start = None
    if start is not None and last - start + 1 >= min_h: segs.append((start, last + 1))
    return segs


def extract(img, box):
    crop = img.crop(box).convert('RGBA')
    w, h = crop.size
    px = crop.load()
    seen = [[False] * h for _ in range(w)]
    q = deque()
    for x in range(w):
        for y in (0, h - 1): q.append((x, y))
    for y in range(h):
        for x in (0, w - 1): q.append((x, y))
    while q:
        x, y = q.popleft()
        if x < 0 or y < 0 or x >= w or y >= h or seen[x][y] or not is_bg(px[x, y]): continue
        seen[x][y] = True
        px[x, y] = (255, 255, 255, 0)
        q.extend(((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)))
    bb = crop.getbbox()
    return crop.crop(bb) if bb else crop


def main():
    path, x0, x1, ids = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4].split(',')
    sheet = sys.argv[sys.argv.index('--sheet') + 1] if '--sheet' in sys.argv else None
    img = Image.open(path).convert('RGBA')
    segs = segments(img, x0, x1)
    if len(segs) != len(ids):
        print(f'ERROR: {len(segs)} escudos encontrados y {len(ids)} equipos: {segs}')
        sys.exit(1)
    crops = []
    for tid, (y0, y1) in zip(ids, segs):
        logo = extract(img, (x0, max(0, y0 - 1), x1, min(img.size[1], y1 + 1)))
        logo.save(f'{SRC}/{tid}.png')
        pix = pixelate(logo, 30)
        pix.save(f'{OUT}/{tid}.png')
        crops.append((tid, logo, pix))
        print(tid, 'hd', logo.size, 'pixel', pix.size)
    if sheet:
        cell = 110
        s = Image.new('RGBA', (cell * len(crops), cell * 2 + 4), (60, 120, 70, 255))
        for i, (_, logo, pix) in enumerate(crops):
            k = min(100 / logo.size[0], 100 / logo.size[1])
            s.alpha_composite(logo.resize((max(1, int(logo.size[0] * k)), max(1, int(logo.size[1] * k)))), (i * cell + 5, 5))
            big = pix.resize((pix.size[0] * 3, pix.size[1] * 3), Image.NEAREST)
            s.alpha_composite(big, (i * cell + 5, cell + 4))
        s.save(sheet)


if __name__ == '__main__':
    main()
