import sys
from PIL import Image
logo = Image.open(sys.argv[1]).convert('RGBA')
d = logo.load()
for y in range(logo.size[1]):
    for x in range(logo.size[0]):
        r,g,b,a = d[x,y]
        if r>235 and g>235 and b>235: d[x,y]=(r,g,b,0)
bb = logo.getbbox(); logo = logo.crop(bb)
logo.save(sys.argv[2]+'/../assets/logos/GQJ.png')
# icon: gorilla part only (top ~62%)
top = logo.crop((0,0,logo.size[0],int(logo.size[1]*0.56)))
top = top.crop(top.getbbox())
for size,pad,name in [(192,0.12,'icon-192.png'),(512,0.12,'icon-512.png'),(512,0.22,'icon-maskable-512.png'),(180,0.12,'apple-touch-icon.png'),(64,0.06,'favicon-64.png')]:
    bg = Image.new('RGBA',(size,size),(255,240,247,255))
    inner = int(size*(1-2*pad)); t = top.copy(); t.thumbnail((inner,inner), Image.LANCZOS)
    bg.alpha_composite(t,((size-t.size[0])//2,(size-t.size[1])//2))
    bg.convert('RGB').save(sys.argv[2]+'/'+name)
print('ok', logo.size)
