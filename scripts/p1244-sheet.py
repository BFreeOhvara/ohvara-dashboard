import sys
from PIL import Image
out, w, cols, *files = sys.argv[1:]
w, cols = int(w), int(cols)
ims = [Image.open(f).convert('RGB') for f in files]
ims = [i.resize((w, round(i.height * w / i.width))) for i in ims]
h = max(i.height for i in ims); rows = -(-len(ims) // cols)
s = Image.new('RGB', (cols * (w + 8), rows * (h + 8)), (128, 128, 128))
for n, i in enumerate(ims): s.paste(i, ((n % cols) * (w + 8), (n // cols) * (h + 8)))
s.save(out)
