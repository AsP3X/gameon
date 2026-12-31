"""usage: python plates.py OUT

Makes the pictures the page shows, copied from OUT to web/public/cards/castle, from ../figures and ../back-art.webp:
  OUT/SLUG.webp           520 x 728, at most 120 KB: the figure alone on a clear ground, as it stands on a card. The page
                          draws everything else: the card, the panel behind the figure in the colours of its shields, and
                          every sign (web/src/castle/cards.tsx)
  OUT/back.jpg            520 x 728: the back art inside a plain midnight margin, so that rounded corners cut nothing off
  OUT/messenger-head.jpg  280 x 280: the Messenger's head, for the table
A figure is named after its card's slug (server/crates/castle-engine/src/cards.rs).
"""
import io
import os
import sys
from concurrent.futures import ProcessPoolExecutor

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ART = f'{ROOT}/figures'
SLUGS = """
steward chatelaine apothecary baron jester nun princess queen-mother architect cardinal devout goldsmith gravedigger
judge pawnbroker professor royal-guard scribe astronomer captain chaplain duchess glassblower guildmaster knight
mother-superior officer templar alchemist chancellor his-majesty lookout pilgrim prince banker general
her-majesty-the-queen his-holiness patron
baker beggar carpenter executioner farmhand innkeeper spice-merchant squire traveler vicar woodcutter barbarian
beekeeper bombardier fisherman inventor master-at-arms militiaman miraculously-cured philosopher potter winemaker
armorer clockmaker sculptor stonemason locksmith monk revolutionary spy stable-boy witch blacksmith doctor farmer
shepherd usurper mercenary brigand
cartographer ambassador relic-guard bell-ringer grand-archivist seal-cutter
auctioneer puppeteer night-watchman tax-collector matchmaker village-elder
""".split()
MOST = 120_000  # bytes in one picture
W, H = 1040, 1456  # a card, twice as large as its picture
TOP = 80  # where the highest hat begins


def under_most(picture, name, kind, **more):
    """The picture's bytes, in the best quality that keeps it under MOST."""
    for quality in range(88, 59, -4):
        out = io.BytesIO()
        picture.save(out, kind, quality=quality, **more)
        if out.tell() <= MOST:
            return out.getvalue()
    sys.exit(f'{name} is {out.tell():,} bytes at the lowest quality, more than {MOST:,}')


def figure(name):
    im = Image.open(f'{ART}/{name}.webp').convert('RGBA')
    box = im.getchannel('A').point(lambda v: 255 if v > 40 else 0).getbbox()
    cut = im.crop((box[0], box[1], box[2], im.height))
    # One that is cut off at the sides of its picture is as wide as the card, or the cuts would show.
    k = W / cut.width if cut.width > im.width - 8 else min(max((H - TOP) / cut.height, 0.9), 1000 / cut.width)
    return cut.resize((round(cut.width * k), round(cut.height * k)), Image.LANCZOS)


def make(name, out):
    fig = figure(name)
    if name == 'messenger':
        c = Image.new('RGB', (560, 560), '#a9e5ff')
        h = fig.crop(((fig.width - 640) // 2, 0, (fig.width + 640) // 2, 640)).resize((520, 520), Image.LANCZOS)
        c.paste(h, (20, 40), h)
        c = c.resize((280, 280), Image.LANCZOS)
        c.save(f'{out}/messenger-head.jpg', quality=88, optimize=True, progressive=True)
        return
    card = Image.new('RGBA', (W, H))
    card.paste(fig, ((W - fig.width) // 2, TOP))
    with open(f'{out}/{name}.webp', 'wb') as f:
        f.write(under_most(card.resize((520, 728), Image.LANCZOS), name, 'WEBP', method=5))


def back(out):
    m = round(W * 0.032)
    art = Image.open(f'{ROOT}/back-art.webp').convert('RGB').resize((W - 2 * m, H - 2 * m), Image.LANCZOS)
    card = Image.new('RGB', (W, H), '#132349')
    card.paste(art, (m, m))
    with open(f'{out}/back.jpg', 'wb') as f:
        f.write(under_most(card.resize((520, 728), Image.LANCZOS), 'back', 'JPEG', optimize=True, progressive=True))


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    figures = {f.removesuffix('.webp') for f in os.listdir(ART)}
    if figures != {*SLUGS, 'messenger'}:
        sys.exit(f'not one figure for each card: {", ".join(sorted(figures ^ {*SLUGS, "messenger"}))}')
    os.makedirs(sys.argv[1], exist_ok=True)
    with ProcessPoolExecutor(8) as pool:
        for done in [pool.submit(make, name, sys.argv[1]) for name in sorted(figures)]:
            done.result()
    back(sys.argv[1])
