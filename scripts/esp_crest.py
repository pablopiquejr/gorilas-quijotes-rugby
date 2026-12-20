"""Escudo propio de la Selección Española para el juego (no es el de la Federación).

Escudo en pixel art: bandas roja, gualda y roja (como la bandera) con un balón ovalado blanco.
Uso: python scripts/esp_crest.py  ->  public/assets/logos/ESP.png (30 px de alto)
"""
from PIL import Image

W, H = 26, 30
RED = (198, 16, 46, 255)
RED_D = (150, 10, 34, 255)
GOLD = (241, 191, 0, 255)
GOLD_D = (201, 150, 0, 255)
WHITE = (250, 250, 250, 255)
LINE = (12, 12, 16, 255)
LACE = (120, 70, 30, 255)


def half_width(y):
    """Media anchura del escudo en la fila y: recto arriba y en punta abajo."""
    top = 0.58 * H
    full = W / 2 - 1
    if y < top:
        return full
    t = (y - top) / (H - 1 - top)
    return full * (1 - t ** 1.6)


img = Image.new('RGBA', (W, H), (0, 0, 0, 0))
px = img.load()
inside = [[False] * W for _ in range(H)]
cx = (W - 1) / 2
for y in range(H):
    hw = half_width(y)
    for x in range(W):
        if abs(x - cx) <= hw:
            inside[y][x] = True

# bandas: roja 1/4, gualda 1/2, roja 1/4 (con un poco de sombra a la derecha)
for y in range(H):
    for x in range(W):
        if not inside[y][x]:
            continue
        f = y / H
        gold = 0.27 <= f < 0.70
        shade = x > cx + 5
        px[x, y] = (GOLD_D if shade else GOLD) if gold else (RED_D if shade else RED)

# balón ovalado en el centro de la banda gualda
bx, by, rx, ry = cx, H * 0.485, 7.2, 4.2
for y in range(H):
    for x in range(W):
        d = ((x - bx) / rx) ** 2 + ((y - by) / ry) ** 2
        if d <= 1:
            px[x, y] = WHITE
        elif d <= 1.45 and inside[y][x]:
            px[x, y] = LINE
# costura y cordones
yy = round(by)
for x in range(round(bx - 3), round(bx + 4)):
    px[x, yy] = LACE
for x in (round(bx - 2), round(bx), round(bx + 2)):
    px[x, yy - 1] = LACE
    px[x, yy + 1] = LACE

# contorno oscuro de 1 px alrededor del escudo
out = Image.new('RGBA', (W + 2, H + 2), (0, 0, 0, 0))
out.paste(img, (1, 1))
o = out.load()
src = out.copy().load()
for y in range(H + 2):
    for x in range(W + 2):
        if src[x, y][3]:
            continue
        if any(0 <= x + dx < W + 2 and 0 <= y + dy < H + 2 and src[x + dx, y + dy][3] for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
            o[x, y] = LINE
out.save('public/assets/logos/ESP.png')
out.resize(((W + 2) * 8, (H + 2) * 8), Image.NEAREST).save('scripts/source/logos/ESP.png')
print('ESP.png', out.size)
