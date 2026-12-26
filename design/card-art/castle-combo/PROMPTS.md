# Castle Combo card pictures

Made with ChatGPT image generation (Codex CLI) on 2026-12-26. Style references: `../fronts/pirate.png`,
`../fronts/mermaid.png` and, for the back, `../back.png`. Use the same brief and the same references for the
51 characters still to be made, so that the deck stays one family. Descriptions are our own; never describe
or attach the published game's art.

- `figures/`: each figure cut out, exactly as ChatGPT returned it.
- `wall.webp`, `back-art.webp`: the stone wall at the foot of every front, and the art of the back.
- `fronts/`, `back.webp`: finished cards, 1040 by 1456. Price, shields, name and rules are drawn, never part
  of the picture; the editable version is the frame `Castle-Deck` in `design/web.quill`.
- `tools/plates.py OUT`: rebuilds the card pictures (figure on deck colour, web sizes, wall, back) from these.

## Brief for a character

```text
Use the built-in image generation tool. Make exactly ONE image per item listed, one tool call per item, in the order listed. Do not write, copy, move or edit any file and do not run commands. When finished, reply with one line per item: the item key, then the saved file path.

The attached cards are a STYLE REFERENCE ONLY, from the same family of games: bold black ink outlines of varying weight, comic cel shading with hard-edged shadows, saturated colours, gold accents, confident adult characters with real faces. Do not copy their subjects, frames, ribbons, waves, emblems or text.

Shared rules for every CHARACTER item:
- Portrait orientation, 1024x1536, on a genuinely TRANSPARENT background (alpha). Only the figure: no ground, no scenery, no glow, no cast shadow, no white outline or sticker edge around the figure.
- An original medieval storybook character for a premium playing card. Adults with varied ages, builds and skin tones; a little humour and warmth in the face. Fully and practically clothed.
- One figure, front or slight three-quarter view, from the head down to the hips. The body is cut off cleanly by the bottom edge of the image. The top of the head, hat or crown sits about 10% from the top edge and the chin at about 42% of the height. The figure is centred and about 80% of the image width at the shoulders and arms.
- Any prop is held close to the body and above the middle of the image. The lowest third shows only clothing.
- Leave the top left and top right corners empty.
- Absolutely no text, letters, numbers, logos, frame, border, ribbon or coin symbols.
```

## Brief for the wall

```text
Use your built-in image generation tool to make exactly ONE image. Do not write code or files yourself.

The attached picture is one playing card from our own game. Look only at the dark navy waves across its foot: bold black ink outlines, flat navy shapes with one or two lighter blue tones, crisp hand-inked comic style.

Make the matching foot for a sister deck about castles: a wide stretch of CASTLE WALL seen straight on, in exactly that ink style and those navy blues.
- Wide landscape image, 1536 x 1024, transparent background.
- The wall fills the full width from the left edge to the right edge and runs off the bottom edge. Its top edge is about one quarter down from the top of the image.
- Along the top: a row of 7 even, chunky square battlements with a flat stone cap on each, the gaps between them fully transparent.
- Below the battlements: large, irregular rounded stone blocks in deep navy (#132349, #1b2f5e) with lighter blue (#2f4d8c) highlights on the upper edges, thick black outlines, and a few small chips and cracks. Keep it calm and dark in the lower two thirds, since text panels will cover it.
- Strictly frontal, level, evenly lit. No sky, no towers, no windows, no door, no plants, no people, no letters, no numbers, no border, no shadow on the background.
```

## Characters and back

- **monk**: a kindly, round, middle-aged monk, light skin, ring of brown hair around a bald crown, rosy cheeks, brown wool habit with a deep hood on the shoulders, holding a small wooden bowl of barley in both hands at chest height.
- **queen-mother**: the Queen Mother, about seventy, light brown skin, silver hair swept up under a tall gold crown with red and blue stones, a wry knowing smile, pearl earrings, crimson velvet gown with a wide white ermine collar, one hand holding a folded fan at chest height.
- **knight**: a knight of about thirty-five, a woman with dark brown skin and a calm brave look, polished steel plate armour with gold trim, open helmet with the visor up and a red plume, both gauntlets resting on the pommel of a sword held upright close to the chest.
- **back**: NOT a character and NOT transparent. The shared BACK of the deck, portrait 1040x1456, proportion 5 to 7, flat and straight on, filling the whole image edge to edge, square corners. It must be point-symmetric: identical when turned upside down, like a classic playing card back. Near-black navy ground with a quiet tonal pattern of small diamonds. A gold border near the edge shaped like a castle wall with small battlements, a thin purple line just inside it, and a small gold crown medallion in each of the four corners. In the middle a tall gold oval ring; inside it a gold and ivory castle with three towers, battlements and an arched gate, standing upright in the upper half and mirrored upside down in the lower half, joined at the middle by two crossed gold keys. Bold and simple enough to read when printed very small. No text.
- **jester**: a court jester of about thirty, pale freckled skin, gap-toothed grin, three-pointed cap in red, blue and yellow with gold bells, motley doublet in red and yellow halves with a ruffled collar, juggling one wooden ball at chest height.
- **banker**: a banker of about fifty-five, a stout man with olive skin and a grand curled brown moustache, flat dark cap, deep green robe with fur trim and a heavy gold chain, hugging a small ironbound strongbox to the chest.
- **princess**: a princess of about twenty-five, tan skin, long golden-brown braid over one shoulder, slim gold crown with a ruby, rose-pink gown with gold embroidery and long sleeves, holding a small songbird on a raised finger near the shoulder.
- **professor**: a professor of about forty-five, a man with dark brown skin, round gold spectacles, short greying beard, square dark academic cap with a gold tassel, blue robe, an open book held against the chest.
- **judge**: a judge of about sixty, a woman with light skin and stern raised eyebrow, long white curled wig, black robe with white collar bands, holding a small pair of brass scales at chest height.
- **philosopher**: an old philosopher, dark skin, long flowing white beard, green laurel wreath, white and blue draped robe, one finger raised to the temple in thought, a rolled scroll in the other hand at chest height.
- **woodcutter**: a broad woodcutter of about forty, light skin, thick auburn beard, red knitted cap with a white band, green tunic with a leather strap, a felling axe resting on one shoulder.
- **vicar**: a village vicar of about fifty, a thin man with tan skin and a gentle lopsided smile, wide round black hat with a gold band, black cassock with a white collar, holding a small leather book at chest height.
- **farmer**: a farmer of about thirty, a sturdy woman with brown skin and a warm broad smile, wide straw hat with a red band, blue work smock with rolled sleeves, a bundle of ripe wheat in the arms at chest height.
- **shepherd**: a shepherd of about sixty, a weathered man with brown skin and a short grey beard, sand-coloured hooded cloak, wooden crook held upright close to the body, a small lamb tucked under one arm at chest height.
- **stonemason**: a stonemason of about thirty-five, a strong woman with light skin and freckles, orange headscarf knotted at the side, grey work shirt with rolled sleeves and a leather apron, a wooden mallet and a chisel held at chest height.
- **spice-merchant**: a spice merchant of about forty-five, a man with deep brown skin and a neat pointed black beard, large orange turban with a blue gem, richly patterned crimson coat, holding a small brass dish heaped with yellow and red spice at chest height.
- **baker**: a village baker of about fifty, a round cheerful man with brown skin, floppy white baker's cap, white shirt and flour-dusted apron, holding a big round loaf at chest height.
- **duchess**: a duchess of about forty, a woman with tan skin and an amused proud look, dark brown hair in a high bun with a pearl comb, emerald green gown with a white lace collar and a pearl necklace, one gloved hand touching the pearls.
- **captain**: a guard captain of about fifty, a man with very dark skin and a square jaw with a scar, open steel helmet with a blue plume, blue surcoat over chainmail, gold shoulder guards, arms folded across the chest.
- **carpenter**: a carpenter of about twenty-eight, a man with light skin and a short blond beard, a pencil behind the ear, linen shirt and brown leather apron, a hand saw held across the chest.
- **fisherman**: a fisherman of about sixty-five, a wiry man with tanned wrinkled skin, white stubble and a squinting grin, bright yellow oilskin hat and coat, holding a shiny silver fish at chest height.
- **cardinal**: a cardinal of about sixty, a plump man with light skin and a sly half smile, small round red skullcap, scarlet robe with a white collar and a thin gold chain, fingertips pressed together at chest height.
- **messenger**: the Messenger, a lively young adult of about twenty-two with light brown skin, short dark curly hair, green felt cap with a long red feather, forest green tunic with a brown satchel strap across the chest, holding up a sealed letter near the shoulder, mid-stride and grinning.
- **astronomer**: an astronomer of about fifty-five, a tall woman with dark brown skin and silver-streaked braided hair under a deep blue pointed cap with small gold stars, midnight blue robe with gold trim, holding a small brass armillary sphere at chest height, one eyebrow raised in delight.
- **witch**: a village herb witch of about sixty, light freckled skin, wild grey curls under a crooked soft green hat with a sprig of leaves, moss green shawl over a plum dress, stirring a small copper pot held in one arm at chest height, a sly friendly grin.
- **innkeeper**: an innkeeper of about forty-five, a big jolly man with olive skin, bald head, black beard tied with a ribbon, white shirt, dark red waistcoat and cream apron, holding one foaming wooden tankard at chest height.
- **nun**: a nun of about thirty, tan skin, bright mischievous smile, black and white habit with a plain white coif and a black veil, a small ring of old iron keys held in both hands at chest height.
- **beekeeper**: a beekeeper of about thirty-five, a slim man with golden brown skin and short black hair, wide woven hat with its net folded up over the brim, pale yellow smock, a golden straw bee skep held in both arms at chest height, two bees close to the hat.
- **clockmaker**: a clockmaker of about seventy, a small woman with fair wrinkled skin, white hair in a bun, round brass magnifying spectacles pushed up on the forehead, dark teal coat with brass buttons and a leather tool apron, holding a round brass clockwork with visible gears and no numerals at chest height.
