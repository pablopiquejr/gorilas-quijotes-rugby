"""Iconos y splash del APK a partir del gorila pixel (public/assets/logos/GQJ.png)."""
import glob, os
from PIL import Image
RES = 'android/app/src/main/res'
g = Image.open('public/assets/logos/GQJ.png').convert('RGBA')
def place(size, frac, bg):
    im = Image.new('RGBA', size, bg)
    k = max(1, int(min(size) * frac) // max(g.size))
    t = g.resize((g.width * k, g.height * k), Image.NEAREST)
    im.alpha_composite(t, ((size[0] - t.width) // 2, (size[1] - t.height) // 2))
    return im
for f in glob.glob(f'{RES}/mipmap-*/ic_launcher*.png'):
    w, h = Image.open(f).size
    if f.endswith('foreground.png'):
        place((w, h), 0.5, (0, 0, 0, 0)).save(f)
    else:
        place((w, h), 0.72, (255, 240, 247, 255)).convert('RGB').save(f)
for f in glob.glob(f'{RES}/drawable*/splash.png'):
    w, h = Image.open(f).size
    place((w, h), 0.4, (5, 5, 5, 255)).convert('RGB').save(f)
bgxml = f'{RES}/values/ic_launcher_background.xml'
if os.path.exists(bgxml):
    open(bgxml, 'w').write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#FFF0F7</color>\n</resources>\n')
print('ok')
