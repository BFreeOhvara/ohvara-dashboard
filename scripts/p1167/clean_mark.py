"""P1167 - one clean Ohvara mark. Fits smooth curves to the traced bird in ohvara-site/_src/mark.json
(a bitmap trace: 1-unit stair steps, a blob where the wing meets the big piece) and writes src/lib/brandMark.js.
Front (big piece): 4 sharp corners, curved left edge, slightly curved right edge, straight notch and bottom edges.
Back (wing): curved outer edge, straight top edge, straight inner edge; its right end runs well under the big piece,
so the two never just touch (no hairline gap) and nothing of the wing shows past the big piece's edge.
Run: python scripts/p1167/clean_mark.py [path/to/mark.json]"""
import json, re, sys, math, os
import numpy as np

SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), '../../../ohvara-site/_src/mark.json')
OUT = os.path.join(os.path.dirname(__file__), '../../src/lib/brandMark.js')
m = json.load(open(SRC))
pts = lambda k: [(float(a), float(b)) for a, b in re.findall(r'[ML]\s*([\d.]+)\s+([\d.]+)', m[k])]
F, B = pts('front'), pts('back')

def bez(P, t):
    t = np.asarray(t)[:, None]; u = 1 - t
    return u**3 * P[0] + 3 * u * u * t * P[1] + 3 * u * t * t * P[2] + t**3 * P[3]

def fit(data, p0, p3, iters=60):
    """Least-squares cubic with fixed ends (Schneider style: chord-length params, Newton re-parameterisation)."""
    D = np.array(data, float); p0 = np.array(p0, float); p3 = np.array(p3, float)
    d = np.r_[0, np.cumsum(np.hypot(*np.diff(np.vstack([p0, D, p3]), axis=0).T))]
    t = (d / d[-1])[1:-1]
    for _ in range(iters):
        u = 1 - t
        A1 = (3 * u * u * t)[:, None]; A2 = (3 * u * t * t)[:, None]
        R = D - (u**3)[:, None] * p0 - (t**3)[:, None] * p3
        M = np.hstack([A1, A2])
        sol, *_ = np.linalg.lstsq(M, R, rcond=None)
        P = np.array([p0, sol[0], sol[1], p3])
        # Newton step on each t
        Q = bez(P, t)
        d1 = 3 * ((1 - t)[:, None]**2 * (P[1] - P[0]) + 2 * ((1 - t) * t)[:, None] * (P[2] - P[1]) + (t[:, None]**2) * (P[3] - P[2]))
        d2 = 6 * ((1 - t)[:, None] * (P[2] - 2 * P[1] + P[0]) + t[:, None] * (P[3] - 2 * P[2] + P[1]))
        num = ((Q - D) * d1).sum(1); den = (d1 * d1).sum(1) + ((Q - D) * d2).sum(1)
        t = np.clip(t - np.where(np.abs(den) > 1e-9, num / den, 0), 0, 1)
    err = np.hypot(*(bez(P, t) - D).T)
    return P, err.max(), err.mean()

r = lambda v: f'{v:.1f}'.rstrip('0').rstrip('.')
pt = lambda p: f'{r(p[0])} {r(p[1])}'
def line_at(a, b, x):  # point on line a-b at x
    return (x, a[1] + (x - a[0]) * (b[1] - a[1]) / (b[0] - a[0]))

# ---- front: corners from the trace
BOT, TOP, NOTCH, RIGHT = (52.0, 353.0), (255.3, 1.0), (247.2, 231.2), (290.4, 252.3)
e1, e1max, e1avg = fit(F[3:40], BOT, TOP)          # long left (outer) edge
e2, e2max, e2avg = fit(F[43:52], TOP, NOTCH)       # right edge down to the notch
front = f'M{pt(BOT)} C{pt(e1[1])} {pt(e1[2])} {pt(TOP)} C{pt(e2[1])} {pt(e2[2])} {pt(NOTCH)} L{pt(RIGHT)} Z'

# ---- back: outer curve + straight top edge + straight inner edge, the right end tucked under the front
WB, WL = (72.0, 296.0), (1.1, 113.8)
b1, b1max, b1avg = fit(B[18:2:-1], WL, WB)          # outer curve, left tip -> bottom tip
top_a, top_b = WL, (167.2, 188.5)                   # straight top edge (trace pts 21..35)
inn_a, inn_b = WB, (145.4, 235.3)                   # straight inner edge (trace pts 91..93)
H1 = line_at(top_a, top_b, 186.0)                   # both run on ~10+ units under the big piece
H2 = line_at(inn_a, inn_b, 166.0)
# starts at the bottom tip, like the trace (the app intro draws the outline from there)
back = f'M{pt(WB)} C{pt(b1[2])} {pt(b1[1])} {pt(WL)} L{pt(H1)} L{pt(H2)} Z'

for name, mx, av in (('front left', e1max, e1avg), ('front right', e2max, e2avg), ('wing outer', b1max, b1avg)):
    print(f'{name}: max {mx:.2f} avg {av:.2f} units off the trace')

open(OUT, 'w', newline='\n').write(f"""// P1167 - the one clean Ohvara mark (made by scripts/p1167/clean_mark.py from ohvara-site/_src/mark.json, the
// traced original). Smooth curves, no stair steps, no strokes. FRONT = the big piece, BACK = the wing; the wing's right
// end runs under the big piece, so always paint BACK first, then FRONT, both fully opaque.
// Colours: on light, big piece navy #0A1F44 + wing teal #00BFA6; on navy/dark, big piece teal + wing white.
export const MARK_VIEWBOX = '0 0 291.4 354'
export const MARK_FRONT = '{front}'
export const MARK_BACK = '{back}'
""")
print(front); print(back)
