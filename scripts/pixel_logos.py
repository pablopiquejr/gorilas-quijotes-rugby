"""Convierte los escudos HD (scripts/source/logos) en pixel art y regenera los iconos de la app.
Uso: python scripts/pixel_logos.py"""
import glob, os
from PIL import Image

SRC = 'scripts/source/logos'
OUT = 'public/assets/logos'
ICONS = 'public/icons'

def pixelate(img, max_side, colors=14):
    img = img.convert('RGBA')
    w, h = img.size
    k = max_side / max(w, h)
    small = img.resize((max(1, round(w * k)), max(1, round(h * k))), Image.BOX)
    # alfa binaria
    a = small.getchannel('A').point(lambda v: 255 if v >= 110 else 0)
    rgb = Image.new('RGB', small.size, (0, 0, 0))
    rgb.paste(small.convert('RGB'), mask=a)
    q = rgb.quantize(colors=colors, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).convert('RGB')
    out = q.convert('RGBA'); out.putalpha(a)
    # contorno oscuro de 1 px
    W, H = out.size
    canvas = Image.new('RGBA', (W + 2, H + 2), (0, 0, 0, 0))
    canvas.paste(out, (1, 1))
    px = canvas.load(); src = canvas.copy().load()
    for y in range(H + 2):
        for x in range(W + 2):
            if src[x, y][3] == 0 and any(0 <= x + dx < W + 2 and 0 <= y + dy < H + 2 and src[x + dx, y + dy][3] for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                px[x, y] = (12, 12, 16, 255)
    return canvas

for f in sorted(glob.glob(f'{SRC}/*.png')):
    name = os.path.basename(f)
    img = Image.open(f).convert('RGBA')
    if name == 'GQJ.png':  # solo el gorila: el texto pequeño no se lee en pixel
        img = img.crop((0, 0, img.size[0], int(img.size[1] * 0.56)))
        img = img.crop(img.getbbox())
    pixelate(img, 40 if name == 'GQJ.png' else 30, 12).save(f'{OUT}/{name}')
    print('pixel', name)

# Iconos: gorila (parte superior del escudo GQJ) en pixel art, escalado sin suavizar
logo = Image.open(f'{SRC}/GQJ.png').convert('RGBA')
top = logo.crop((0, 0, logo.size[0], int(logo.size[1] * 0.56)))
top = top.crop(top.getbbox())
pix = pixelate(top, 30, 12)
for size, pad, fname in [(192, 0.12, 'icon-192.png'), (512, 0.12, 'icon-512.png'), (512, 0.22, 'icon-maskable-512.png'), (180, 0.12, 'apple-touch-icon.png'), (64, 0.06, 'favicon-64.png')]:
    bg = Image.new('RGBA', (size, size), (255, 240, 247, 255))
    inner = int(size * (1 - 2 * pad))
    k = max(1, inner // max(pix.size))
    t = pix.resize((pix.size[0] * k, pix.size[1] * k), Image.NEAREST)
    bg.alpha_composite(t, ((size - t.size[0]) // 2, (size - t.size[1]) // 2))
    bg.convert('RGB').save(f'{ICONS}/{fname}')
print('iconos ok')
