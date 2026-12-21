"""Escudos de los dos equipos especiales del partido rápido, en pixel art:
  - GAS.png: el de los Gorilas Quijotes (GQJ.png) en oro, para los Gorilas All Star.
  - POL.png: el de los Pollos: un pollo con la perilla gris de Pollo.
Uso: python scripts/special_crests.py"""
import os
from PIL import Image

OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'assets', 'logos')
hexa = lambda s: tuple(int(s[i:i + 2], 16) for i in (1, 3, 5)) + (255,)

# --- Gorilas All Star: cada parte del escudo, en su gama de oro (más claro arriba, como el metal)
BODY = [hexa(c) for c in ('#FFF0A0', '#FFDF63', '#F7C531', '#E0A21B', '#C4820F')]
HELM = [hexa(c) for c in ('#F2B63A', '#D8921F', '#B97411', '#99590A', '#7D4506')]
EDGE = hexa('#6B3D06')
src = Image.open(os.path.join(OUT, 'GQJ.png')).convert('RGBA')
W, H = src.size
gold = Image.new('RGBA', (W, H), (0, 0, 0, 0))


def part(p):
    r, g, b, a = p
    if a == 0: return None
    if g > r + 20: return 'body'           # verde: el gorila
    if r > g + 40: return 'helm'           # granate: el yelmo
    if r > 90 and abs(r - g) < 40: return 'edge'  # filo entre las dos partes
    return 'line'                          # contorno


for y in range(H):
    for x in range(W):
        p = src.getpixel((x, y))
        k = part(p)
        if k is None: continue
        if k == 'line': gold.putpixel((x, y), p); continue
        if k == 'edge': gold.putpixel((x, y), EDGE); continue
        # banda según la altura, con un brillo en diagonal
        ramp, y0, y1 = (BODY, 10, H) if k == 'body' else (HELM, 0, 22)
        t = (y - y0) / (y1 - y0)
        shine = (x + y) % 23 in (0, 1, 2)
        i = max(0, min(4, int(t * 5) - (2 if shine else 0)))
        gold.putpixel((x, y), ramp[i])
# el ojo del gorila sigue blanco y un par de destellos
for y in range(H):
    for x in range(W):
        p = src.getpixel((x, y))
        if p[3] and min(p[:3]) > 200: gold.putpixel((x, y), p)
for x, y in ((10, 12), (29, 9), (9, 27)):
    for dx, dy in ((0, 0), (1, 0), (-1, 0), (0, 1), (0, -1)):
        q = (x + dx, y + dy)
        if part(src.getpixel(q)) in ('body', 'helm'): gold.putpixel(q, (255, 255, 240, 255) if dx == dy == 0 else hexa('#FFF6C4'))
gold.save(os.path.join(OUT, 'GAS.png'))

# --- Los Pollos
PAL = {
    'k': '#141014', 'r': '#D7263D', 'd': '#9E1428', 'w': '#FFFFFF', 'c': '#E9E4DA', 'y': '#FFC72C', 'o': '#E0982A',
    'l': '#FFE38A', 'n': '#FF8A1F', 'm': '#C75E0A', 'g': '#9A9A9A', 'h': '#6E6E6E',
}
ART = """
....kkkkkkkkkkkkkkkkkkkkkkkkkk....
...krrrrrrrrrrrrrrrrrrrrrrrrrrk...
..krrwwwwwwwwwwwwwwwwwwwwwwwwrrk..
.krrwwwwwwwwwkkwkkkwkkwwwwwwwwrrk.
.krwwwwwwwwwkrrkrrrkrrkwwwwwwwwrk.
.krwwwwwwwwwkrrrrrrrrrkwwwwwwwwrk.
.krwwwwwwwwwkrrrrrrrrdkwwwwwwwwrk.
.krwwwwwwwwkkkkrrrrdkkkwwwwwwwwrk.
.krwwwwwwwkyyyykkkkkyyykwwwwwwwrk.
.krwwwwwwkylllyyyyyyyyyykwwwwwwrk.
.krwwwwwkylllyyyyyyyyyyyokwwwwwrk.
.krwwwwwkyllyyyyyyykkkyyokkkwwwrk.
.krwwwwkyllyyyyyyyykwkyyoknnkkwrk.
.krwwwwkylyyyyyyyyykkkyyoknnnnkrk.
.krwwwwkylyyyyyyyyyyyyyyoknnnnnkk.
.krwwwwkylyyyyyyyyyyyyyyokmmmmkrk.
.krwwwwkyyyyyyyyyyyyyyyookkkkkwrk.
.krwwwwkyyyyyyyyyyyyyyoogggkwwwrk.
.krwwwwkyyyyyyyyyyyyyoohgggkwwwrk.
.krwwwwkyyyyyyyyyyyyyoohhggkwwwrk.
.krwwwkyyyyyyyyyyyyyyyookhgkwwwrk.
.krwwwkylyyyyyyyyyyyyyyookkwwwwrk.
.krwwkyllyyyyyyyyyyyyyyyookwwwwrk.
.krwwkylyyyyyyyyyyyyyyyyyookwwwrk.
.krwkyylyyyyyyyyyyyyyyyyyyokwwwrk.
.krrkyyyyyyyyyyyyyyyyyyyyyookwrrk.
..krryyyyyyyyyyyyyyyyyyyyyookrrk..
..krrryyyyyyyyyyyyyyyyyyyyoorrrk..
...krrryyyyyyyyyyyyyyyyyyoorrrk...
....krrryyyyyyyyyyyyyyyyoorrrk....
.....krrryyyyyyyyyyyyyyoorrrk.....
......krrrryyyyyyyyyyoorrrrk......
.......kkrrrroyyyyyoorrrrkk.......
.........kkrrrrrrrrrrrrkk.........
...........kkkrrrrrrkkk...........
..............kkkkkk..............
""".strip().split('\n')
w = max(len(r) for r in ART)
im = Image.new('RGBA', (w, len(ART)), (0, 0, 0, 0))
for y, row in enumerate(ART):
    for x, ch in enumerate(row):
        if ch != '.': im.putpixel((x, y), hexa(PAL[ch]))
im.save(os.path.join(OUT, 'POL.png'))
print('GAS.png', gold.size, 'POL.png', im.size)
