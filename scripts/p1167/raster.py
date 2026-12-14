"""P1167 check helper: rasterise SVG paths made of M/L/C/Z (absolute) with PIL. Also compares new vs traced mark."""
import re, json, sys, numpy as np
from PIL import Image, ImageDraw
def poly(d, n=64):
    out, cur = [], None
    for cmd, args in re.findall(r'([MLCZ])([^MLCZ]*)', d):
        v = [float(x) for x in re.findall(r'-?[\d.]+', args)]
        if cmd in 'ML': cur = (v[0], v[1]); out.append(cur)
        elif cmd == 'C':
            p0 = np.array(cur); p1, p2, p3 = np.array(v[0:2]), np.array(v[2:4]), np.array(v[4:6])
            for t in np.linspace(0, 1, n)[1:]:
                u = 1 - t; q = u**3*p0 + 3*u*u*t*p1 + 3*u*t*t*p2 + t**3*p3; out.append(tuple(q))
            cur = tuple(p3)
    return out
def mask(d, s, ox=0, oy=0, W=None, H=None):
    W = W or int(292*s); H = H or int(354*s)
    im = Image.new('L', (W, H), 0); ImageDraw.Draw(im).polygon([((x-ox)*s, (y-oy)*s) for x, y in poly(d)], fill=255)
    return np.array(im) > 127
if __name__ == '__main__':
    m = json.load(open(sys.argv[1])); src = open(sys.argv[2]).read()
    get = lambda k: re.search(k + r" = '([^']+)'", src).group(1)
    for old, new in ((m['front'], get('MARK_FRONT')), (m['back'], get('MARK_BACK'))):
        a, b = mask(old, 8), mask(new, 8)
        print(f'area old {a.sum()/64:.0f} new {b.sum()/64:.0f}  xor {(a ^ b).sum()/64:.0f} sq units ({(a ^ b).sum()/a.sum()*100:.2f}%)')
    # visible union compare (what the eye sees): old union vs new union
    a = mask(m['front'], 8) | mask(m['back'], 8); b = mask(get('MARK_FRONT'), 8) | mask(get('MARK_BACK'), 8)
    print(f'visible silhouette xor {(a ^ b).sum()/a.sum()*100:.2f}%')
