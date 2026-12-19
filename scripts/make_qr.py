"""QR pixel art con el gorila en el centro. Uso: python scripts/make_qr.py"""
import qrcode
from PIL import Image
URL = 'https://pablopiquejr.github.io/gorilas-quijotes-rugby/'
q = qrcode.QRCode(border=0, box_size=1, error_correction=qrcode.constants.ERROR_CORRECT_H)
q.add_data(URL); q.make()
m = q.get_matrix(); n = len(m)
B = 12  # px por módulo
DARK, LIGHT = (0, 0, 0), (255, 255, 255)
pad = 4
size = (n + pad * 2) * B
img = Image.new('RGB', (size, size), LIGHT)
px = img.load()
def block(cx, cy, col):
    for y in range(cy * B, cy * B + B):
        for x in range(cx * B, cx * B + B):
            px[x, y] = col
for y in range(n):
    for x in range(n):
        if m[y][x]:
            block(x + pad, y + pad, DARK)
# gorila en el centro (cubre ~20 % del área, dentro del margen de corrección H)
g = Image.open('public/assets/logos/GQJ.png').convert('RGBA')
mods = int(n * 0.26)
k = max(1, (mods * B) // max(g.size))
gz = g.resize((g.width * k, g.height * k), Image.NEAREST)
box = Image.new('RGBA', (gz.width + 2 * B, gz.height + 2 * B), LIGHT + (255,))
box.alpha_composite(gz, (B, B))
img.paste(box, ((size - box.width) // 2, (size - box.height) // 2), box)
img.save('QR-Gorilas-Quijotes-Rugby.png')
print('QR', n, 'módulos ->', img.size)
