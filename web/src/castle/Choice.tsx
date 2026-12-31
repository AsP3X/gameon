/* A card of yours asks for a decision, as the frame `Castle-Phone-Choice` draws it: it takes the
   place of the two rows, so your castle stays in view. There are three kinds: one of two gains, which
   two purses to fill (they are tapped in your castle) and which card of the other row to throw away.
   Each says what it leads to and why, in the server's numbers, and nothing is chosen beforehand.

   A padlock asks in the same way (Padlock.tsx). It has a kind of its own: which row gets new cards. */
import { Fragment, useState } from 'react';
import type { ReactNode } from 'react';
import { CARDS } from '../protocol/generated/castle';
import type { CardId, Gain, Option, Placed, View } from '../protocol/generated/castle';
import { theCard } from './cardNames';
import { CardFront } from './cards';
import { Change } from './Castle';
import type { Purses } from './Castle';
import { cardIn } from './measures';
import type { Sizes } from './measures';
import { DECK_NAME } from './names';
import { gainWords } from './sentences';
import { CoinSign, DeckSign, KeySign, PurseSign } from './signs';
import { changeWords, few } from './sums';
import { capital, list, noun } from './words';

/** What there is to decide between, and what you have chosen of it. */
export interface Deciding {
  options: Option[];
  chosen: Option | undefined;
  choose: (option: Option) => void;
  /** The purses, when they are what is asked for. */
  purses?: Purses;
}
export interface Decision extends Deciding {
  /** The card that asks, by its place in your castle. */
  asks: number | undefined;
}

/** What you have chosen of these options, for as long as `of` is the same. Null without any. */
export function useOptions(options: Option[] | undefined, of: string, busy: boolean): Deciding | null {
  const [kept, setKept] = useState<{ of: string; option: number | null; purses: number[] }>({
    of: '',
    option: null,
    purses: [],
  });
  if (!options) return null;
  const now = kept.of === of ? kept : { of, option: null, purses: [] },
    fills = options.some((o) => o.fill.length > 0),
    needs = options[0]?.fill.length ?? 0,
    // The options have their purses in the order of the castle, whatever order you tap them in.
    filled = options.find((o) => o.fill.length === now.purses.length && o.fill.every((at) => now.purses.includes(at)));
  const deciding: Deciding = {
    options,
    // Where there is one way only, there is nothing to choose.
    chosen: fills
      ? now.purses.length === needs
        ? filled
        : undefined
      : options[now.option ?? (options.length === 1 ? 0 : -1)],
    choose: (option) => {
      if (!busy) setKept({ ...now, option: options.indexOf(option) });
    },
  };
  if (!fills) return deciding;
  const tap = (at: number): void => {
    const rest = now.purses.filter((p) => p !== at),
      // One more than there may be: the one tapped first makes room.
      purses = rest.length < now.purses.length ? rest : [...rest, at].slice(-needs);
    if (!busy) setKept({ ...now, purses });
  };
  return {
    ...deciding,
    purses: { open: [...new Set(options.flatMap((o) => o.fill))], chosen: now.purses, onTap: tap },
  };
}

/** What you have chosen so far, for as long as the same card asks. Null while none of yours does. */
export function useDecision(view: View, busy: boolean): Decision | null {
  const { choice } = view,
    yours = choice?.seat === view.you ? choice : null,
    deciding = useOptions(yours?.options ?? undefined, String(view.turn), busy);
  if (!yours || !deciding) return null;
  const at = (view.seats[view.you]?.castle ?? []).findIndex((c) => c.card === yours.card);
  // While purses are chosen, only they are outlined.
  return { ...deciding, asks: deciding.purses ? undefined : at };
}

/** "2 [coin] on [purse]", "3 [key]". */
export const Signs = ({ gold = 0, keys = 0, purses = 0 }: Partial<Gain>) => (
  <span className="ct-brings" aria-hidden="true">
    {gold > 0 && (
      <span>
        <b>{gold}</b> <CoinSign />
      </span>
    )}
    {keys > 0 && (
      <span>
        <b>{keys}</b> <KeySign light />
      </span>
    )}
    {purses > 0 && (
      <span>
        <b>{purses}</b> <CoinSign /> on <PurseSign />
      </span>
    )}
    {gold + keys + purses === 0 && 'Nothing'}
  </span>
);

export const Leads = ({ from, to }: { from: number; to: number }) => (
  <span className="ct-leads">
    <span>
      <Change from={from} to={to} always />
    </span>{' '}
    <span>{noun(to, 'point')}</span>
  </span>
);

/**
 * What a gain leaves you with, and what that is good for. The sentence about gold is true of every castle:
 * whether a purse still has room is in the points and in the cards that change, which the server sends.
 */
function stays({ gold, keys, purses, have }: Option, one: boolean): string[] {
  if (purses) return [`It stays on your ${one ? 'purse' : 'purses'}`];
  if (keys) return [`You would have ${have.keys}`, 'Each is worth 1\u00a0point at the end'];
  if (!gold) return ['You gain nothing'];
  return [`You would have ${have.gold}`, 'At the end, gold counts only on a purse with room'];
}

/** The width of a card with words under it: on a phone in the height that a row's cards have alone. */
export const shownWide = ({ row, wide, tight }: Sizes): number => Math.round(row * (wide ? 0.86 : tight ? 0.57 : 0.6));

/** Whether there is one purse only. How many there are is on the table for all to see. */
const onePurse = (castle: Placed[]): boolean => castle.filter((c) => c.purse !== null).length === 1;

/** What the button says for the way that is chosen. */
export function doing(option: Option, castle: Placed[]): string {
  if (option.fill.length) return 'Fill both purses';
  if (option.discard !== null) return `Discard ${theCard(option.discard)}`;
  if (option.row) return `Swap the ${DECK_NAME[option.row]} row`;
  if (option.purses) return `Put ${option.purses} gold on your ${onePurse(castle) ? 'purse' : 'purses'}`;
  return `Take ${gainWords([option])}`;
}

/** The one of two ways to leave the panel that decides nothing. */
export interface Aside {
  says: string;
  onPress: () => void;
}

/** The panel in the place of the rows: a title, the ways there are, and the button that takes the chosen one. */
export function Ways(p: {
  view: View;
  sizes: Sizes;
  deciding: Deciding;
  title: string;
  /** What is asked for, where the ways don't say it themselves. */
  asks?: string;
  busy: boolean;
  onDecide: (option: Option) => void;
  aside?: Aside;
}) {
  const { view, sizes, deciding, busy } = p,
    { options, chosen, choose, purses } = deciding,
    from = view.mine.points,
    castle = view.seats[view.you]?.castle ?? [],
    one = onePurse(castle),
    discards = options.some((o) => o.discard !== null),
    asks = p.asks ?? (discards ? 'Discard a card and gain its price' : undefined),
    shown = shownWide(sizes);

  /** The reasons in short lines for the eye, and in full for screen readers after `head`. */
  const why = (option: Option, lines: string[], head: string[]): ReactNode => {
    const words = changeWords(option.changes, castle);
    return (
      <>
        <span className="ct-stays" aria-hidden="true">
          {lines.map((line) => (
            <Fragment key={line}>
              <span>{line}</span>{' '}
            </Fragment>
          ))}
        </span>
        <span className="go-sr">{[...head, ...(words.length ? [words.join(', ')] : [])].join('. ')}. </span>
      </>
    );
  };
  const gain = (option: Option, i: number): ReactNode => {
    const holds = stays(option, one),
      nothing = option.gold + option.keys + option.purses === 0;
    return (
      <button
        key={i}
        type="button"
        className="ct-option"
        aria-pressed={option === chosen}
        onClick={() => choose(option)}
      >
        <Signs {...option} />{' '}
        {why(
          option,
          [...holds, ...few(changeWords(option.changes, castle), 2, sizes.gain)],
          [...(nothing ? [] : [capital(gainWords([option]))]), ...holds],
        )}
        <Leads from={from} to={option.points} />
      </button>
    );
  };
  /** Under a card on a phone there is room for two lines: the cards that change, or else what you would hold. */
  const short = (option: Option): string[] => {
    const words = few(changeWords(option.changes, castle), 2, sizes.thrown),
      holds = option.gold + option.keys > 0 && (sizes.wide || !words.length);
    return [...(holds ? stays(option, one).slice(0, 1) : []), ...words];
  };
  const discard = (option: Option, i: number): ReactNode => {
    const card = CARDS[option.discard ?? -1];
    return (
      card && (
        <button
          key={i}
          type="button"
          className="ct-option ct-thrown"
          aria-pressed={option === chosen}
          onClick={() => choose(option)}
        >
          {/* What it gives is its printed price, which this card shows without a word of its rules. */}
          <span aria-hidden="true">
            <CardFront card={card} width={shown} picked={option === chosen} />
          </span>
          <Signs {...option} />{' '}
          {why(option, short(option), [
            `Discard ${theCard(card.id)}: ${gainWords([option])}`,
            ...stays(option, one).slice(0, 1),
          ])}
          <Leads from={from} to={option.points} />
        </button>
      )
    );
  };

  /** A row that gets new cards. The three that go are what there is to see: nobody knows the new ones. */
  const swap = (option: Option, i: number): ReactNode => {
    const { row, keys } = option,
      cards: CardId[] = row ? view.rows[row].cards : [];
    return (
      row && (
        <button
          key={i}
          type="button"
          className="ct-option ct-swap"
          aria-pressed={option === chosen}
          onClick={() => choose(option)}
        >
          <span className="ct-goes" aria-hidden="true">
            {cards.map((id) => {
              const card = CARDS[id];
              return card && <CardFront key={id} card={card} width={cardIn(sizes, 2, 3)} />;
            })}
          </span>{' '}
          <span className="ct-brings" aria-hidden="true">
            <span>
              <DeckSign deck={row} /> {DECK_NAME[row]}
            </span>
            {keys > 0 && (
              <span>
                <b>+{keys}</b> <KeySign light />
              </span>
            )}
          </span>
          <span className="go-sr">
            New cards in the {DECK_NAME[row]} row. {capital(list(cards.map(theCard)))}{' '}
            {cards.length === 1 ? 'goes' : 'go'}. {keys > 0 && `${gainWords([option])}. `}
          </span>
          <Leads from={from} to={option.points} />
        </button>
      )
    );
  };

  const left = (options[0]?.fill.length ?? 0) - (purses?.chosen.length ?? 0);
  const says = (): string => {
    if (purses && !chosen) return left > 1 ? 'Choose two purses' : 'Choose one more';
    return chosen ? doing(chosen, castle) : 'Choose one';
  };

  return (
    <section className={`ct-rows ct-worded ct-choice${discards ? ' ct-discards' : ''}`}>
      <h2 tabIndex={-1} data-rest>
        {p.title}
      </h2>
      {purses ? (
        <div className="ct-fill">
          <p>Two of your purses are filled to the top. Tap them in your castle.</p>
          {/* A purse shows what lies on it, and its card the points it has with the gold you still hold. */}
          {(view.seats[view.you]?.gold ?? 0) > 0 && (
            <p className="ct-counted">The points count as if you put your gold on purses.</p>
          )}
          <p className="ct-filled" aria-live="polite">
            {chosen && (
              <>
                <Signs {...chosen} />{' '}
                {why(
                  chosen,
                  few(changeWords(chosen.changes, castle), 3).map((line, i, all) =>
                    i + 1 < all.length ? `${line},` : line,
                  ),
                  [capital(gainWords([chosen]))],
                )}
                <Leads from={from} to={chosen.points} />
              </>
            )}
          </p>
        </div>
      ) : (
        <>
          {asks && <p className="ct-ask-for">{asks}</p>}
          <div className="ct-options">{options.map(discards ? discard : options[0]?.row ? swap : gain)}</div>
        </>
      )}
      <Decides
        says={says()}
        aside={p.aside}
        busy={busy}
        onPress={
          chosen &&
          (() => {
            p.onDecide(chosen);
          })
        }
      />
    </section>
  );
}

/** The panel's main button, off without an `onPress`, and beside it the way out where there is one. */
export function Decides(p: { says: string; onPress?: () => void; aside?: Aside; busy: boolean }) {
  const { aside } = p,
    main = (
      <button type="button" className="ct-main" disabled={!p.onPress || p.busy} onClick={p.onPress}>
        {p.says}
      </button>
    );
  if (!aside) return main;
  return (
    <div className="ct-acts">
      <button type="button" className="ct-give" disabled={p.busy} onClick={aside.onPress}>
        {aside.says}
      </button>
      {main}
    </div>
  );
}

/** A card of yours asks, once it is placed. */
export const Choice = (p: {
  view: View;
  sizes: Sizes;
  decision: Decision;
  busy: boolean;
  onDecide: (option: number) => void;
}) => (
  <Ways
    view={p.view}
    sizes={p.sizes}
    deciding={p.decision}
    title={`${capital(theCard(p.view.choice?.card ?? null))} offers a choice`}
    busy={p.busy}
    onDecide={(option) => p.onDecide(p.decision.options.indexOf(option))}
  />
);
