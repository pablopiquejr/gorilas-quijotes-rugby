"""Banderas en píxeles de las selecciones (public/assets/logos/flag-XXX.png).

Se dibujan a 30x20 y se escalan x4 sin suavizado. Son versiones simplificadas de las
banderas nacionales (las de rugby que usan otro símbolo, como Irlanda o Nueva Zelanda,
llevan una versión sencilla de ese símbolo).
Uso: python scripts/flags.py
"""
import math
import os
from PIL import Image, ImageDraw

W, H, SCALE = 30, 20, 4
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'assets', 'logos')

RED, WHITE, BLUE, NAVY = '#C8102E', '#FFFFFF', '#0039A6', '#012169'
GREEN, GOLD, BLACK, SKY = '#007A3D', '#FCD116', '#111111', '#75AADB'


def new(bg):
    im = Image.new('RGB', (W, H), bg)
    return im, ImageDraw.Draw(im)


def hstripes(d, colors, weights=None):
    weights = weights or [1] * len(colors)
    tot, y = sum(weights), 0.0
    for c, w in zip(colors, weights):
        h = H * w / tot
        d.rectangle([0, round(y), W - 1, round(y + h) - 1], fill=c)
        y += h


def vstripes(d, colors, weights=None, x0=0, x1=W):
    weights = weights or [1] * len(colors)
    tot, x = sum(weights), float(x0)
    for c, w in zip(colors, weights):
        ww = (x1 - x0) * w / tot
        d.rectangle([round(x), 0, round(x + ww) - 1, H - 1], fill=c)
        x += ww


def cross(d, color, cx=W // 2, cy=H // 2, t=2):
    d.rectangle([cx - t // 2 - (t % 2), 0, cx + t // 2 - 1, H - 1], fill=color)
    d.rectangle([0, cy - t // 2 - (t % 2), W - 1, cy + t // 2 - 1], fill=color)


def saltire(d, color, w=2, box=(0, 0, W - 1, H - 1)):
    x0, y0, x1, y1 = box
    d.line([x0, y0, x1, y1], fill=color, width=w)
    d.line([x0, y1, x1, y0], fill=color, width=w)


def union_jack(d, x0, y0, x1, y1):
    d.rectangle([x0, y0, x1, y1], fill=NAVY)
    saltire(d, WHITE, 2, (x0, y0, x1, y1))
    saltire(d, RED, 1, (x0, y0, x1, y1))
    cx, cy = (x0 + x1) // 2, (y0 + y1) // 2
    d.rectangle([cx - 1, y0, cx + 1, y1], fill=WHITE)
    d.rectangle([x0, cy - 1, x1, cy + 1], fill=WHITE)
    d.line([cx, y0, cx, y1], fill=RED)
    d.line([x0, cy, x1, cy], fill=RED)


def dot(d, x, y, c, r=0):
    if r <= 0:
        d.point((x, y), fill=c)
    else:
        d.ellipse([x - r, y - r, x + r, y + r], fill=c)


def star(d, x, y, c):
    for dx, dy in ((0, 0), (1, 0), (-1, 0), (0, 1), (0, -1)):
        d.point((x + dx, y + dy), fill=c)


def flag(code):
    if code == 'ENG':
        im, d = new(WHITE); cross(d, RED, t=4)
    elif code == 'FRA':
        im, d = new(WHITE); vstripes(d, ['#0055A4', WHITE, '#EF4135'])
    elif code == 'IRL':
        # rugby: toda la isla; trébol blanco sobre verde
        im, d = new('#169B62')
        for cx, cy in ((15, 6), (11, 10), (19, 10)):
            dot(d, cx, cy, WHITE, 3)
        d.line([15, 11, 17, 17], fill=WHITE, width=2)
    elif code == 'SCO':
        im, d = new('#005EB8'); saltire(d, WHITE, 3)
    elif code == 'WAL':
        im, d = new(WHITE); d.rectangle([0, 10, W - 1, H - 1], fill='#00B140')
        # dragón rojo simplificado
        d.rectangle([9, 7, 20, 13], fill=RED); d.rectangle([19, 4, 23, 8], fill=RED)
        d.polygon([(9, 8), (4, 4), (8, 11)], fill=RED); d.rectangle([10, 13, 11, 16], fill=RED); d.rectangle([17, 13, 18, 16], fill=RED)
        d.polygon([(13, 7), (16, 2), (17, 7)], fill=RED)
    elif code == 'ITA':
        im, d = new(WHITE); vstripes(d, ['#009246', WHITE, '#CE2B37'])
    elif code == 'NZL':
        # helecho plateado sobre negro
        im, d = new(BLACK)
        n = 16
        pts = []
        for i in range(n + 1):
            t = i / n
            pts.append((5 + 20 * t, 17 - 14 * t - 2.2 * math.sin(math.pi * t)))
        for i in range(1, n):
            (x0, y0), (x1, y1) = pts[i - 1], pts[i + 1]
            dx, dy = x1 - x0, y1 - y0
            ln = math.hypot(dx, dy) or 1
            nx, ny = -dy / ln, dx / ln
            L = 4.2 * (1 - i / n) + 0.8
            x, y = pts[i]
            d.line([round(x), round(y), round(x + nx * L + dx / ln), round(y + ny * L + dy / ln)], fill='#D9D9D9')
            d.line([round(x), round(y), round(x - nx * L + dx / ln), round(y - ny * L + dy / ln)], fill='#D9D9D9')
        d.line([(round(x), round(y)) for x, y in pts], fill=WHITE, width=1)
    elif code == 'RSA':
        im, d = new(WHITE)
        d.rectangle([0, 0, W - 1, 6], fill='#E03C31'); d.rectangle([0, 13, W - 1, H - 1], fill='#001489')
        d.polygon([(0, 2), (0, 17), (13, 12), (W - 1, 12), (W - 1, 7), (13, 7)], fill=WHITE)
        d.polygon([(0, 4), (0, 15), (11, 11), (W - 1, 11), (W - 1, 8), (11, 8)], fill='#007749')
        d.polygon([(0, 5), (0, 14), (8, 9)], fill='#FFB81C')
        d.polygon([(0, 6), (0, 13), (6, 9)], fill=BLACK)
    elif code == 'AUS':
        im, d = new(NAVY); union_jack(d, 0, 0, 13, 9)
        star(d, 6, 15, WHITE)
        for x, y in ((21, 4), (25, 8), (19, 10), (23, 15), (27, 12)):
            star(d, x, y, WHITE)
    elif code == 'ARG':
        im, d = new(WHITE); hstripes(d, [SKY, WHITE, SKY]); dot(d, 15, 10, '#F6B40E', 2)
    elif code == 'FIJ':
        im, d = new('#68BFE5'); union_jack(d, 0, 0, 13, 9)
        d.rectangle([19, 6, 26, 15], fill=WHITE); d.rectangle([19, 6, 26, 8], fill=RED)
        d.line([22, 9, 22, 15], fill=RED); d.line([19, 12, 26, 12], fill=RED)
    elif code == 'SAM':
        im, d = new('#CE1126'); d.rectangle([0, 0, 14, 9], fill='#002B7F')
        for x, y in ((7, 2), (4, 5), (10, 5), (7, 8), (9, 7)):
            dot(d, x, y, WHITE)
    elif code == 'TGA':
        im, d = new('#C10000'); d.rectangle([0, 0, 12, 9], fill=WHITE)
        d.rectangle([5, 2, 7, 7], fill='#C10000'); d.rectangle([3, 4, 9, 5], fill='#C10000')
    elif code == 'JPN':
        im, d = new(WHITE); dot(d, 15, 10, '#BC002D', 5)
    elif code == 'CAN':
        im, d = new(WHITE); d.rectangle([0, 0, 6, H - 1], fill='#D80621'); d.rectangle([23, 0, W - 1, H - 1], fill='#D80621')
        # hoja de arce simplificada
        d.polygon([(15, 3), (17, 7), (20, 6), (19, 10), (21, 11), (17, 14), (16, 13), (16, 17), (14, 17), (14, 13), (13, 14), (9, 11), (11, 10), (10, 6), (13, 7)], fill='#D80621')
    elif code == 'USA':
        im, d = new(WHITE)
        for i in range(7):
            y0 = round(i * H / 6.5)
            d.rectangle([0, y0, W - 1, min(H - 1, y0 + 1)], fill='#B22234')
        d.rectangle([0, 0, 12, 10], fill='#3C3B6E')
        for yy in range(2, 10, 2):
            for xx in range(2 + (yy // 2) % 2, 12, 3):
                dot(d, xx, yy, WHITE)
    elif code == 'GEO':
        im, d = new(WHITE); cross(d, '#E8112D', t=4)
        for cx, cy in ((6, 4), (23, 4), (6, 15), (23, 15)):
            d.rectangle([cx - 1, cy, cx + 1, cy], fill='#E8112D'); d.rectangle([cx, cy - 1, cx, cy + 1], fill='#E8112D')
    elif code == 'ESP':
        im, d = new(WHITE); hstripes(d, ['#AA151B', '#F1BF00', '#AA151B'], [1, 2, 1])
    elif code == 'NED':
        im, d = new(WHITE); hstripes(d, ['#AE1C28', WHITE, '#21468B'])
    elif code == 'SUI':
        im, d = new('#D52B1E'); d.rectangle([13, 4, 16, 15], fill=WHITE); d.rectangle([9, 8, 20, 11], fill=WHITE)
    elif code == 'POR':
        im, d = new('#DA291C'); d.rectangle([0, 0, 11, H - 1], fill='#046A38'); dot(d, 12, 10, '#FFE900', 4); dot(d, 12, 10, '#DA291C', 2)
    elif code == 'ROU':
        im, d = new(WHITE); vstripes(d, ['#002B7F', '#FCD116', '#CE1126'])
    elif code == 'BEL':
        im, d = new(WHITE); vstripes(d, [BLACK, '#FDDA24', '#EF3340'])
    elif code == 'GER':
        im, d = new(WHITE); hstripes(d, [BLACK, '#DD0000', '#FFCE00'])
    elif code == 'CHI':
        im, d = new(WHITE); d.rectangle([0, 10, W - 1, H - 1], fill='#D52B1E'); d.rectangle([0, 0, 9, 9], fill='#0039A6'); star(d, 5, 5, WHITE)
    elif code == 'HKG':
        im, d = new('#DE2910')
        for k in range(5):
            a = -math.pi / 2 + k * 2 * math.pi / 5
            x, y = 15 + math.cos(a) * 4, 10 + math.sin(a) * 4
            d.polygon([(15, 10), (round(x + math.cos(a + 1.2) * 2), round(y + math.sin(a + 1.2) * 2)), (round(x), round(y))], fill=WHITE)
        dot(d, 15, 10, WHITE)
    elif code == 'URU':
        im, d = new(WHITE)
        for i in range(4):
            y0 = round((2 * i + 1) * H / 9)
            d.rectangle([0, y0, W - 1, round((2 * i + 2) * H / 9) - 1], fill='#0038A8')
        d.rectangle([0, 0, 10, 9], fill=WHITE); dot(d, 5, 5, '#FCD116', 3)
    elif code == 'ZIM':
        im, d = new(WHITE); hstripes(d, ['#319208', '#FFD200', '#DE2010', BLACK, '#DE2010', '#FFD200', '#319208'])
        d.polygon([(0, 0), (0, H - 1), (11, 10)], fill=WHITE); d.line([(0, 0), (11, 10), (0, H - 1)], fill=BLACK)
        star(d, 4, 10, '#DE2010')
    else:
        raise ValueError(code)
    # marco negro de 1 px
    d.rectangle([0, 0, W - 1, H - 1], outline=BLACK)
    return im


CODES = ['ENG', 'FRA', 'IRL', 'SCO', 'WAL', 'ITA', 'NZL', 'RSA', 'AUS', 'ARG', 'FIJ', 'SAM', 'TGA', 'JPN', 'CAN', 'USA',
         'GEO', 'ESP', 'NED', 'SUI', 'POR', 'ROU', 'BEL', 'GER', 'CHI', 'HKG', 'URU', 'ZIM']

if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    sheet = Image.new('RGB', (7 * (W + 4) * SCALE, 4 * (H + 4) * SCALE), '#333333')
    for i, c in enumerate(CODES):
        im = flag(c).resize((W * SCALE, H * SCALE), Image.NEAREST)
        im.save(os.path.join(OUT, f'flag-{c}.png'), optimize=True)
        sheet.paste(im, ((i % 7) * (W + 4) * SCALE + 8, (i // 7) * (H + 4) * SCALE + 8))
    if os.environ.get('FLAG_SHEET'):
        sheet.save(os.environ['FLAG_SHEET'])
    print(len(CODES), 'banderas')
