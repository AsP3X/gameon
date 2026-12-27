/* A card of yours asks for a decision, as the frame `Castle-Phone-Choice` draws it: it takes the
   place of the two rows, so your castle stays in view. There are three kinds: one of two gains, which
   two purses to fill (they are tapped in your castle) and which card of the other row to throw away.
   Each says what it leads to, in the server's numbers, and nothing is chosen beforehand. */
import { useState } from 'react';
import type { ReactNode } from 'react';
import { CARDS } from '../protocol/generated/castle';
import type { Option, View } from '../protocol/generated/castle';
import { CardFront } from './cards';
import { Change } from './Castle';
import type { Purses } from './Castle';
import { theCard } from './countWhy';
import type { Sizes } from './measures';
import { capital } from './moves';
import { gainWords } from './sentences';
import { CoinSign, KeySign, PurseSign } from './signs';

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
const Signs = ({ gold, keys, purses }: Option) => (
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

const Leads = ({ from, to }: { from: number; to: number }) => (
  <span className="ct-leads">
    <span>
      <Change from={from} to={to} always />
    </span>{' '}
    <span>{to === 1 ? 'point' : 'points'}</span>
  </span>
);

/** Where a gain stays, or what it is good for. */
function stays({ gold, keys, purses }: Option, one: boolean): string {
  if (purses) return `It stays on your ${one ? 'purse' : 'purses'}`;
  if (keys) return 'Each is worth 1 point at the end';
  return gold ? 'To spend. What is left at the end goes onto your purses' : 'You gain nothing';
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
    // Taken out of the count: how many purses there are is on the table for all to see.
    one = view.seats[view.you]?.castle.filter((c) => c.purse !== null).length === 1,
    discards = options.some((o) => o.discard !== null),
    // What a card gives stands under it: on a phone in the height that a row's cards have alone.
    shown = Math.round(sizes.row * (sizes.wide ? 0.86 : 0.76));

  const gain = (option: Option, i: number): ReactNode => (
    <button key={i} type="button" className="ct-option" aria-pressed={option === chosen} onClick={() => choose(option)}>
      <Signs {...option} />
      <span className="go-sr">{capital(gainWords([option]))}. </span>
      <span className="ct-stays">{stays(option, one)}</span> <Leads from={from} to={option.points} />
    </button>
  );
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
            <CardFront card={card} width={shown} named={sizes.wide} picked={option === chosen} />
          </span>
          <span className="go-sr">
            Discard {theCard(card.id)}: {gainWords([option])}.{' '}
          </span>
          <Signs {...option} /> <Leads from={from} to={option.points} />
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
          <p className="ct-filled" aria-live="polite">
            {chosen && (
              <>
                <Signs {...chosen} />
                <span className="go-sr">{capital(gainWords([chosen]))}. </span>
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
