/* What the count and the result share: nine cards with what each of them scored, the players' names
   and pictures, and what the browser says about its window. */
import { useSyncExternalStore } from 'react';
import type { CSSProperties } from 'react';
import type { CastleCount, Placed, Shield, TableInfo } from '../protocol/generated/castle';
import { CardBack, CastleCard } from './cards';
import type { CountStep, Ring } from './countSteps';
import { cardOf } from './countWhy';
import { Name } from './Name';
import { CoinSign, ShieldSign } from './signs';
import { useSize } from './width';

/** Whether a media query holds, now and when it changes. A browser that cannot say is taken to agree. */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (changed) => {
      const media = typeof matchMedia === 'function' ? matchMedia(query) : null;
      media?.addEventListener?.('change', changed);
      return () => media?.removeEventListener?.('change', changed);
    },
    () => typeof matchMedia !== 'function' || matchMedia(query).matches,
  );
}
/** From here on the rows, the castle and the players stand side by side. */
export const WIDE = '(min-width: 1024px)';
export const STILL = '(prefers-reduced-motion: reduce)';

/** What a seat is called: you are "You". */
export const nameAt = (table: TableInfo, you: number, seat: number): string =>
  seat === you ? 'You' : (table.players[seat]?.name ?? `Seat ${seat + 1}`);

type Style = CSSProperties & Record<`--${string}`, string | number>;
/** How many players share the height beside the castle (castle-count.css). */
export const many = (players: number): Style => ({ '--n': players });
/** Which of its kind something is, from 0: what comes in later waits longer (castle-win.css). */
export const nth = (k: number): Style => ({ '--k': k });

/** "Your castle", "Counting Anne’s castle": a name too long for the line is cut, and nothing else is. */
export function CastleOf({ name, yours, before = '' }: { name: string; yours: boolean; before?: string }) {
  if (yours) return <span className="cc-line">{before ? `${before} your castle` : 'Your castle'}</span>;
  return (
    <span className="cc-line">
      {before && `${before} `}
      <Name className="cc-name" hugs>
        {name}
      </Name>
      ’s castle
    </span>
  );
}

export const Crown = ({ className }: { className: string }) => (
  <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
    <path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z" />
  </svg>
);

/** What one thing gave. Points are red, as their seal is everywhere; gold is the coin. */
function Share({ ring, gold }: { ring: Ring; gold: boolean }) {
  if (ring.gives === null) return null;
  return (
    <b className={gold ? 'cc-share cc-of-gold' : 'cc-share'}>
      {`+${ring.gives}`}
      {gold && <CoinSign />}
    </b>
  );
}

const none: Shield[] = [];

/**
 * A castle as it lies, in reading order. Without a step it is counted: every card shows its points.
 * With one it is in the middle of the count: the card that scores is outlined, what it counts is
 * ringed with its share, the cards behind it show their points, and all but these are dimmed.
 *
 * Where shields are ringed they stand further apart than on the card, so that there is room for the
 * rings: the card is drawn without them, and they are laid over it.
 */
export function CountedCastle({ castle, count, step }: { castle: Placed[]; count: CastleCount; step?: CountStep }) {
  const [first, { width }] = useSize<HTMLSpanElement>(154);
  const scoring = count.cards.findIndex((c) => c.at === step?.scores),
    all = !step || step.scores === 'castle' || step.scores === 'keys',
    dims = step !== undefined && step.scores !== 'castle';
  const size: Style = { '--w': `${width}px` };
  return (
    <div className="cc-nine">
      {count.cards.map(({ at, points }, i) => {
        const placed = castle[at],
          card = cardOf(placed?.card),
          rings = step?.ringed.filter((r) => r.at === at) ?? [],
          ringOf = (on: Ring['on']): Ring | undefined => rings.find((r) => r.on === on),
          whole = ringOf('card'),
          purse = ringOf('purse'),
          shields = rings.some((r) => typeof r.on === 'number'),
          scores = scoring === i,
          counted = all || i <= scoring,
          lit = !dims || scores || rings.length > 0,
          moved = count.moved.find((m) => m.at === at)?.gold ?? 0;
        return (
          <span
            key={i}
            ref={i === 0 ? first : undefined}
            className={['cc-cell', width > 100 && 'cc-big', !lit && (counted ? 'cc-behind' : 'cc-ahead')]
              .filter(Boolean)
              .join(' ')}
            style={size}
          >
            {card ? (
              <CastleCard
                card={shields ? { ...card, shields: none } : card}
                width={width}
                points={counted ? points : null}
                purse={card.purse === null ? null : (placed?.purse ?? 0) + moved}
                picked={scores}
              />
            ) : (
              <>
                <CardBack width={width} picked={scores} />
                {/* The count says what each card gave by itself, and is hidden from who listens. */}
                {!step && <span className="cc-sr">A face-down card, 0 points</span>}
              </>
            )}
            {shields && (
              <span className="cc-shields">
                {card?.shields.map((of, n) => {
                  const ring = ringOf(n);
                  return (
                    // Two shields can be the same, and they never change places.
                    <span key={n} className={ring ? 'cc-shield cc-ringed' : 'cc-shield'}>
                      <ShieldSign of={of} />
                      {ring && <Share ring={ring} gold={false} />}
                    </span>
                  );
                })}
              </span>
            )}
            {whole && (
              <span className="cc-whole">
                <Share ring={whole} gold={false} />
              </span>
            )}
            {purse && (
              <span className="cc-purse">
                <Share ring={purse} gold={step?.scores === 'purses'} />
              </span>
            )}
          </span>
        );
      })}
    </div>
  );
}
