"""P1167: puts the icons rendered by render-icons.mjs in place, keeping each old file's size and colour mode
(iOS icon RGB, no alpha) and the Android round icons' circle mask. Run: python scripts/p1167/place-icons.py <renderDir>"""
import sys, os, shutil
import numpy as np
from PIL import Image
R = sys.argv[1]
def put(src, dst, mask_from=None):
    old = Image.open(dst); mode, size = old.mode, old.size
    im = Image.open(os.path.join(R, src + '.png')).convert('RGBA')
    assert im.size == size, (src, im.size, dst, size)
    if mask_from:  # keep the old file's alpha (the circle)
        a = np.array(old.convert('RGBA'))[..., 3]
        arr = np.array(im); arr[..., 3] = np.minimum(arr[..., 3], a); im = Image.fromarray(arr)
    if mode == 'RGB': im = im.convert('RGB')
    elif mode == 'P' or mode == 'L': im = im.convert('RGBA')
    im.save(dst, optimize=True); print(dst, mode, size)
put('icon-1024', 'assets/icon-only.png')
put('icon-1024', 'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png')
put('fg-1024', 'assets/icon-foreground.png')
for n in ('pwa-192', 'pwa-512', 'pwa-maskable-512'): put(n, f'public/{n}.png')
put('og-478', 'public/ohvara-favicon.png')
put('fav-32', 'public/ohvara-favicon-32.png'); put('fav-48', 'public/ohvara-favicon-48.png')
for d in ('ldpi', 'mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'):
    base = f'android/app/src/main/res/mipmap-{d}/'
    put(f'mip-{d}', base + 'ic_launcher.png')
    put(f'mip-{d}', base + 'ic_launcher_round.png', mask_from=True)
    put(f'mipfg-{d}', base + 'ic_launcher_foreground.png')
shutil.copy(os.path.join(R, 'ohvara-mark-favicon.svg'), 'public/ohvara-mark-favicon.svg'); print('public/ohvara-mark-favicon.svg')
