/* A card of yours asks for a decision, as the frame `Castle-Phone-Choice` draws it: it takes the
   place of the two rows, so your castle stays in view. There are three kinds: one of two gains, which
   two purses to fill (they are tapped in your castle) and which card of the other row to throw away.
   Each says what it leads to and why, in the server's numbers, and nothing is chosen beforehand. */
import { Fragment, useState } from 'react';
import type { ReactNode } from 'react';
import { CARDS } from '../protocol/generated/castle';
import type { Gain, Option, View } from '../protocol/generated/castle';
import { theCard } from './cardNames';
import { CardFront } from './cards';
import { Change } from './Castle';
import type { Purses } from './Castle';
import type { Sizes } from './measures';
import { gainWords } from './sentences';
import { CoinSign, KeySign, PurseSign } from './signs';
import { changeWords, few } from './sums';
import { capital, noun } from './words';

export interface Decision {
  /** The card that asks, by its place in your castle. */
  asks: number | undefined;
  options: Option[];
  chosen: Option | undefined;
  choose: (option: Option) => void;
  /** The purses, when they are what is asked for. */
  purses?: Purses;
}

/** What you have chosen so far, for as long as the same card asks. Null while none of yours does. */
export function useDecision(view: View, busy: boolean): Decision | null {
  const [kept, setKept] = useState<{ turn: number; option: number | null; purses: number[] }>({
      turn: -1,
      option: null,
      purses: [],
    }),
    { choice } = view,
    options = choice?.options;
  if (!choice || !options || choice.seat !== view.you) return null;
  const now = kept.turn === view.turn ? kept : { turn: view.turn, option: null, purses: [] },
    fills = options.some((o) => o.fill.length > 0),
    needs = options[0]?.fill.length ?? 0,
    // The options have their purses in the order of the castle, whatever order you tap them in.
    filled = options.find((o) => o.fill.length === now.purses.length && o.fill.every((at) => now.purses.includes(at))),
    castle = view.seats[view.you]?.castle ?? [];
  const decision: Decision = {
    asks: castle.findIndex((c) => c.card === choice.card),
    options,
    chosen: fills ? (now.purses.length === needs ? filled : undefined) : options[now.option ?? -1],
    choose: (option) => {
      if (!busy) setKept({ ...now, option: options.indexOf(option) });
    },
  };
  if (!fills) return decision;
  const tap = (at: number): void => {
    const rest = now.purses.filter((p) => p !== at),
      // One more than there may be: the one tapped first makes room.
      purses = rest.length < now.purses.length ? rest : [...rest, at].slice(-needs);
    if (!busy) setKept({ ...now, purses });
  };
  return {
    ...decision,
    // While purses are chosen, only they are outlined.
    asks: undefined,
    purses: { open: [...new Set(options.flatMap((o) => o.fill))], chosen: now.purses, onTap: tap },
  };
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

export function Choice(p: {
  view: View;
  sizes: Sizes;
  decision: Decision;
  busy: boolean;
  onDecide: (option: number) => void;
}) {
  const { view, sizes, decision, busy } = p,
    { options, chosen, choose, purses } = decision,
    from = view.mine.points,
    castle = view.seats[view.you]?.castle ?? [],
    // Taken out of the count: how many purses there are is on the table for all to see.
    one = castle.filter((c) => c.purse !== null).length === 1,
    discards = options.some((o) => o.discard !== null),
    // What a card gives stands under it: on a phone in the height that a row's cards have alone.
    shown = Math.round(sizes.row * (sizes.wide ? 0.86 : sizes.tight ? 0.57 : 0.6));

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

  const left = (options[0]?.fill.length ?? 0) - (purses?.chosen.length ?? 0);
  const says = (): string => {
    if (purses) return chosen ? 'Fill both purses' : left > 1 ? 'Choose two purses' : 'Choose one more';
    if (!chosen) return 'Choose one';
    if (chosen.discard !== null) return `Discard ${theCard(chosen.discard)}`;
    if (chosen.purses) return `Put ${chosen.purses} gold on your ${one ? 'purse' : 'purses'}`;
    return `Take ${gainWords([chosen])}`;
  };

  return (
    <section className={`ct-rows ct-worded ct-choice${discards ? ' ct-discards' : ''}`}>
      <h2 tabIndex={-1} data-rest>
        {capital(theCard(view.choice?.card ?? null))} offers a choice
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
          {discards && <p className="ct-ask-for">Discard a card and gain its price</p>}
          <div className="ct-options">{options.map(discards ? discard : gain)}</div>
        </>
      )}
      <button
        type="button"
        className="ct-main"
        disabled={!chosen || busy}
        onClick={() => {
          if (chosen) p.onDecide(options.indexOf(chosen));
        }}
      >
        {says()}
      </button>
    </section>
  );
}
