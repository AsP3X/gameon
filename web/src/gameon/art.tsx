/* What the frame's pages are drawn with: the GameOn logo, the keys (the coloured tiles an icon or
   the mascot sits on), and the cards of Skull King. The cards and the mascot are the renderer's own
   artwork (src/tableview/art.ts), which is HTML in strings. Every string put on the page here is
   built from constants of this file: nothing a player typed and nothing the server sent. */
import type { CSSProperties } from 'react';
import { CARD_NAME } from '../castle/names';
import { CardFace } from '../ocho/cards';
import type { Card } from '../ocho/wire';
import { mascot } from '../tableview/art';

import { Icon } from './icons';
import type { IconName } from './icons';
import { WORDMARK_BOX, WORDMARK_GAME, WORDMARK_ON } from './wordmark';

/** The mark of design/brand/gameon/gameon-mark.svg: the G on its key, with the key's lower edge. */
export function Mark() {
  return (
    <svg className="go-mark" viewBox="0 0 512 512" aria-hidden="true">
      <rect width="512" height="512" rx="112" fill="var(--green-d)" />
      <rect width="512" height="482" rx="112" fill="var(--green)" />
      <path
        d="M382.39 353.43A168 168 0 1 1 382.39 146.57A30 30 0 0 1 335.11 183.51A108 108 0 1 0 335.11 316.49A30 30 0 0 1 382.39 353.43ZM256 220H400a30 30 0 0 1 0 60H256a30 30 0 0 1 0 -60Z"
        fill="var(--green-d)"
      />
      <path
        d="M382.39 341.43A168 168 0 1 1 382.39 134.57A30 30 0 0 1 335.11 171.51A108 108 0 1 0 335.11 304.49A30 30 0 0 1 382.39 341.43ZM256 208H400a30 30 0 0 1 0 60H256a30 30 0 0 1 0 -60Z"
        fill="var(--white)"
      />
    </svg>
  );
}

/** The GameOn logo: the mark and the wordmark. The link around it carries the name. */
export function Logo() {
  return (
    <span className="go-logo">
      <Mark />
      <svg className="go-wordmark" viewBox={WORDMARK_BOX} aria-hidden="true">
        <path d={WORDMARK_GAME} fill="var(--fg)" />
        <path d={WORDMARK_ON} fill="var(--green)" />
      </svg>
    </span>
  );
}

export type KeyTone = 'blue' | 'gold' | 'green' | 'orange' | 'purple' | 'red' | 'kraken';

/** An icon on its key. */
export function IconKey({ icon, tone }: { icon: IconName; tone: KeyTone }) {
  return (
    <span className={`go-key ${tone}`} aria-hidden="true">
      <Icon name={icon} />
    </span>
  );
}

const MASCOT = mascot('wink', 'sm');

/** The mascot of Skull King, by itself. */
export function Mascot() {
  return <span className="go-mascot" aria-hidden="true" dangerouslySetInnerHTML={{ __html: MASCOT }} />;
}

// Web-sized copies of design/card-art/fronts. Playable cards still use the renderer.
export function CardFan() {
  return (
    <div className="go-fan trio" aria-hidden="true">
      {['mermaid', 'skull-king', 'pirate'].map((name) => (
        <div key={name}>
          <img src={'/cards/' + name + '.jpg'} alt="" width="104" height="146" />
        </div>
      ))}
    </div>
  );
}

const OCHO_FAN: Card[] = [
  { id: 0, color: 'blue', kind: { number: 3 } },
  { id: 1, color: 'red', kind: { number: 8 } },
  { id: 2, color: 'green', kind: { number: 6 } },
];

export function OchoFan() {
  return (
    <div className="oc-fan" aria-hidden="true">
      {OCHO_FAN.map((card) => (
        <CardFace key={card.id} card={card} />
      ))}
    </div>
  );
}

/** Three of the castle game's cards, by their ids and slugs. The one in the middle lies on top. The name
    of one with the Messenger's sign (`walks`) begins below that. */
export const CASTLE_FAN = [
  { id: 4, slug: 'jester', deck: 'castle', walks: true },
  { id: 7, slug: 'queen-mother', deck: 'castle', walks: false },
  { id: 73, slug: 'farmer', deck: 'village', walks: true },
] as const;

/**
 * The castle game's hand. It stands on pages that everybody sees, and what draws the game's cards is
 * loaded with the game (src/castle/pages.ts), so these three are pictures of them, taken 172 px wide
 * without the name, which is written on their banners. The stylesheet of the page the fan stands on scales it
 * as a whole.
 */
export function CastleFan() {
  return (
    <div className="go-castle-fan" aria-hidden="true">
      {CASTLE_FAN.map(({ id, slug, deck, walks }) => {
        const name = CARD_NAME[slug] ?? '';
        return (
          <span key={id}>
            <span
              className={`cl-card cl-${deck}${walks ? ' cl-walks' : ''}`}
              style={{ '--letters': name.length } as CSSProperties & Record<'--letters', number>}
            >
              <img
                src={`/cards/castle/fan-${slug}.webp`}
                alt=""
                width={172}
                height={241}
                loading="lazy"
                decoding="async"
              />
              <b>{name}</b>
            </span>
          </span>
        );
      })}
    </div>
  );
}

/** Ocho's key: its eight on the black tile. */
export function OchoKey() {
  return (
    <span className="go-key oc-key" aria-hidden="true">
      8
    </span>
  );
}
