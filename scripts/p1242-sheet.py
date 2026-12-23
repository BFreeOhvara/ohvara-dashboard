# P1242 — the labelled picture sheets. python scripts/p1242-sheet.py <shotsDir> <outDir>
import sys
from PIL import Image, ImageDraw, ImageFont
sd, od = sys.argv[1:3]
def font(n):
    try: return ImageFont.truetype('C:/Windows/Fonts/segoeui.ttf', n)
    except OSError: return ImageFont.load_default()
def sheet(items, w, cols, out):
    ims = []
    for name, label in items:
        i = Image.open(f'{sd}/{name}.png').convert('RGB'); ims.append((i.resize((w, int(i.height * w / i.width)), Image.LANCZOS), label))
    h = max(i.height for i, _ in ims) + 46; rows = -(-len(ims) // cols)
    s = Image.new('RGB', (cols * (w + 24) + 24, rows * (h + 20) + 20), '#f4f2ec'); d = ImageDraw.Draw(s)
    for k, (i, label) in enumerate(ims):
        x, y = 24 + (k % cols) * (w + 24), 16 + (k // cols) * (h + 20)
        d.text((x, y), f'{k + 1}. {label}', fill='#222', font=font(20)); s.paste(i, (x, y + 36))
    s.save(f'{od}/{out}.jpg', quality=86)
sheet([('contest-desk-light', 'Teammate: a contest'), ('picture-desk-dark', 'Teammate: a post with a picture (dark)'), ('leader-desk-light', 'Leader: one line, how many read it'), ('form-desk-light', 'Leader: writing one'), ('leaderlist-desk-dark', 'Leader: edit, end, delete (dark)'), ('call-desk-light', 'Recruiting call: questions to ask')], 860, 2, 'computer')
sheet([('contest-phone-light', 'A contest'), ('gotit-phone-light', 'After "Got it"'), ('post-phone-dark', 'A plain post (dark)'), ('past-phone-light', 'Past announcements'), ('leader-phone-dark', 'Leader (dark)'), ('form-phone-light', 'Leader: writing one'), ('call-phone-light', 'Questions to ask'), ('calledit-phone-light', 'Editing the list')], 390, 4, 'phone')
