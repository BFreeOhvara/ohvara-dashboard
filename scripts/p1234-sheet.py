# Contact sheet: python scripts/p1234-sheet.py out.jpg height a.png b.png ...
import sys
from PIL import Image
out, h, files = sys.argv[1], int(sys.argv[2]), sys.argv[3:]
ims = [Image.open(f).convert('RGB') for f in files]
ims = [i.resize((round(i.width * h / i.height), h), Image.LANCZOS) for i in ims]
g = 16; W = sum(i.width for i in ims) + g * (len(ims) + 1)
s = Image.new('RGB', (W, h + 2 * g), (120, 126, 132)); x = g
for i in ims: s.paste(i, (x, g)); x += i.width + g
s.save(out, quality=86); print(s.size)
