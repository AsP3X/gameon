"""usage: python plates.py OUT

Makes the card pictures from ../figures, ../wall.webp and ../back-art.webp:
  OUT/full/SLUG.png    1040 x 1456: exact deck colour, a quiet emblem, the figure cut off cleanly at the inner line
  OUT/full/back.png    the back art inside a plain midnight margin, so that rounded corners cut nothing off
  OUT/web/             what the page shows, copied to web/public/cards/castle: the cards and the back at 520 wide and at
                       most 120 KB each, the Messenger's head, and the stone wall at the foot of every card
A figure is named after its card's slug (server/crates/castle-engine/src/cards.rs), which also says its deck.
"""
import io
import os
import sys

from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if len(sys.argv) != 2:
    sys.exit(__doc__)
ART, OUT, SMALL = f'{ROOT}/figures', f'{sys.argv[1]}/full', f'{sys.argv[1]}/web'
CASTLE = """
steward chatelaine apothecary baron jester nun princess queen-mother architect cardinal devout goldsmith gravedigger
judge pawnbroker professor royal-guard scribe astronomer captain chaplain duchess glassblower guildmaster knight
mother-superior officer templar alchemist chancellor his-majesty lookout pilgrim prince banker general
her-majesty-the-queen his-holiness patron
""".split()
VILLAGE = """
baker beggar carpenter executioner farmhand innkeeper spice-merchant squire traveler vicar woodcutter barbarian
beekeeper bombardier fisherman inventor master-at-arms militiaman miraculously-cured philosopher potter winemaker
armorer clockmaker sculptor stonemason locksmith monk revolutionary spy stable-boy witch blacksmith doctor farmer
shepherd usurper mercenary brigand
""".split()
MOST = 120_000  # bytes in one picture for the page
W, H, S = 1040, 1456, 2
EDGE = round(W * 0.034)  # where the inner line runs


def ground(castle):
    base, tone = ('#8b5cf6', '#7443e2') if castle else ('#11a99b', '#0c8f84')
    im = Image.new('RGB', (W * S, H * S), base)
    d = ImageDraw.Draw(im)
    if castle:  # three towers with battlements
        def tower(x0, x1, top, n):
            d.rectangle([x0 * S, top * S, x1 * S, H * S], fill=tone)
            m = (x1 - x0) / (2 * n - 1)
            for i in range(n):
                d.rectangle([(x0 + 2 * i * m) * S, (top - 46) * S, (x0 + (2 * i + 1) * m) * S, (top + 2) * S], fill=tone)
        tower(300, 740, 190, 4); tower(90, 330, 430, 3); tower(710, 950, 430, 3)
    else:  # three gabled houses with chimneys
        def house(x0, x1, eave, peak, chim):
            m = (x0 + x1) / 2
            d.rectangle([x0 * S, eave * S, x1 * S, H * S], fill=tone)
            d.polygon([((x0 - 34) * S, eave * S), (m * S, peak * S), ((x1 + 34) * S, eave * S)], fill=tone)
            d.rectangle([chim * S, (peak + 20) * S, (chim + 52) * S, eave * S], fill=tone)
        house(300, 740, 430, 130, 640); house(70, 330, 640, 450, 110); house(710, 970, 640, 450, 880)
    return im.resize((W, H), Image.LANCZOS), base


def figure(n):
    im = Image.open(f'{ART}/{n}.webp').convert('RGBA')
    box = im.getchannel('A').point(lambda v: 255 if v > 40 else 0).getbbox()
    return im.crop((box[0], box[1], box[2], im.height)), im.width


inside = Image.new('L', (W * S, H * S), 0)
ImageDraw.Draw(inside).rounded_rectangle([EDGE * S, EDGE * S, (W - EDGE) * S, (H - EDGE) * S], 40 * S, fill=255)
inside = inside.resize((W, H), Image.LANCZOS)

def small(card, n):
    """The picture for the page, in the best quality that keeps it under MOST."""
    card = card.resize((520, 728), Image.LANCZOS)
    for quality in range(88, 59, -2):
        out = io.BytesIO()
        card.save(out, 'JPEG', quality=quality, optimize=True, progressive=True)
        if out.tell() <= MOST:
            break
    else:
        print(f'{n}.jpg is {out.tell():,} bytes at the lowest quality, more than {MOST:,}', file=sys.stderr)
    with open(f'{SMALL}/{n}.jpg', 'wb') as f:
        f.write(out.getvalue())


os.makedirs(OUT, exist_ok=True)
os.makedirs(SMALL, exist_ok=True)
figures = sorted(f.removesuffix('.webp') for f in os.listdir(ART))
strange = set(figures) - {*CASTLE, *VILLAGE, 'messenger'}
if strange:
    sys.exit(f'no such card: {", ".join(sorted(strange))}')
for n in figures:
    fig, src = figure(n)
    cut, top = fig.width > src - 8, 80
    k = W / fig.width if cut else min(max((H - top) / fig.height, 0.9), 1000 / fig.width)
    fig = fig.resize((round(fig.width * k), round(fig.height * k)), Image.LANCZOS)
    if n == 'messenger':  # no card: only his head, for the table
        c = Image.new('RGB', (560, 560), '#a9e5ff')
        h = fig.crop(((fig.width - 640) // 2, 0, (fig.width + 640) // 2, 640)).resize((520, 520), Image.LANCZOS)
        c.paste(h, (20, 40), h)
        c.resize((280, 280), Image.LANCZOS).save(f'{SMALL}/messenger-head.jpg', quality=88, optimize=True, progressive=True)
        continue
    scene, base = ground(n in CASTLE)
    scene.paste(fig, ((W - fig.width) // 2, top), fig)
    card = Image.new('RGB', (W, H), base)
    card.paste(scene, (0, 0), inside)
    card.save(f'{OUT}/{n}.png')
    small(card, n)

art = Image.open(f'{ROOT}/back-art.webp').convert('RGB').resize((W, H), Image.LANCZOS)
m = round(W * 0.032)
back = Image.new('RGB', (W, H), '#132349')
back.paste(art.resize((W - 2 * m, H - 2 * m), Image.LANCZOS), (m, m))
back.save(f'{OUT}/back.png')
small(back, 'back')
wall = Image.open(f'{ROOT}/wall.webp').convert('RGBA')
wall.putalpha(wall.getchannel('A').point(lambda v: 0 if v < 40 else v))
tall = Image.new('RGBA', (wall.width, 1300))
tall.paste(wall.crop((0, 284, wall.width, 850)), (0, 0))  # battlements and two courses of stone
for y in (566, 843, 1120):
    tall.paste(wall.crop((0, 573, wall.width, 850)), (0, y))
# One wall for every size of card: the page scales it to the card's width and shows as much of the top as it needs.
tall.crop((0, 0, wall.width, round(wall.width * 0.594))).resize((620, 368), Image.LANCZOS).save(f'{SMALL}/wall.webp', quality=88, method=6)
