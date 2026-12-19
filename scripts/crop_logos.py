import sys
from PIL import Image
src = Image.open(sys.argv[1]).convert('RGB')
W,H = src.size
names = ['QRC','ALC','CAU','CIS','SIL','CAN','VAL','MAD','OSO']
band = H/9
out = sys.argv[2]
for i,n in enumerate(names):
    y0,y1 = int(i*band)+6, int((i+1)*band)-6
    crop = src.crop((8,y0,W-8,y1))
    px = crop.load(); w,h = crop.size
    xs=[];ys=[]
    for y in range(h):
        for x in range(w):
            r,g,b = px[x,y]
            if not (r>225 and g>225 and b>225) and not (abs(r-g)<6 and abs(g-b)<6 and r>200):
                xs.append(x); ys.append(y)
    bb = (min(xs),min(ys),max(xs)+1,max(ys)+1)
    logo = crop.crop(bb).convert('RGBA')
    d = logo.load()
    for y in range(logo.size[1]):
        for x in range(logo.size[0]):
            r,g,b,a = d[x,y]
            if r>235 and g>235 and b>235: d[x,y]=(r,g,b,0)
    logo.save(f'{out}/{n}.png'); print(n, logo.size)
