/* A padlock of your castle: what its card does, once, with the key that lies on it. You can use one a turn,
   before you take a card or once you have placed it. It is only offered when the server offers it
   (`view.padlocks`), with every way there is and what each leads to.

   The panel stands in the place of the two rows, as a card's choice does (Choice.tsx), so your castle stays
   in view. Before you take a card it opens when you press the card with the key, or the padlock under the
   rows, and it closes again. At the end of your turn it is there by itself, with the button that ends it.

   There are up to three steps, and only those that are needed: which padlock, by its card in your castle;
   which card beside it, for one that does what another card does; and which way. */
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { CARDS } from '../protocol/generated/castle';
import type { Option, Padlock, View } from '../protocol/generated/castle';
import { theCard } from './cardNames';
import { CardFront } from './cards';
import { Decides, doing, Leads, shownWide, Signs, useOptions, Ways } from './Choice';
import type { Aside, Deciding } from './Choice';
import { cardIn } from './measures';
import type { Sizes } from './measures';
import { endsTurn, momentOf } from './own';
import { gainWords } from './sentences';
import { changeWords, few } from './sums';
import { capital } from './words';

/** The ways of one card: the padlock's own, or those of a card beside it. */
interface Group {
  /** The place of the card beside it. Null for its own ability. */
  beside: number | null;
  options: Option[];
}
const grouped = ({ options }: Padlock): Group[] =>
  [...new Set(options.map((o) => o.beside))].map((beside) => ({
    beside,
    options: options.filter((o) => o.beside === beside),
  }));

/** It asks nothing: what it gives stands with its card. */
const plain = ({ options: [only, ...more] }: Group): boolean =>
  only !== undefined && !more.length && !only.row && only.discard === null && !only.fill.length;

export interface Unlocking {
  /** The panel is open. */
  shown: boolean;
  /** Your card is placed: what is left of your turn is a padlock, or its end. */
  ending: boolean;
  /** The cards whose padlock you can use, by their places in your castle. */
  open: number[];
  /** The one the panel is about. None yet while there are several. */
  lock: Padlock | undefined;
  /** The cards beside it to choose from. Empty where there is no such choice, or it is made. */
  beside: Group[];
  /** The one of them that is chosen. */
  group: Group | undefined;
  deciding: Deciding | null;
  /** Open the panel, for the card at this place or for whichever there is. */
  press: (at: number | null) => void;
  choose: (beside: number | null) => void;
  /** One step back, or out of the panel. Null at the end of a turn, which has a button of its own. */
  back: (() => void) | null;
}

/** What you do with a padlock, for as long as the moment lasts. Null while there is none to use. */
export function useUnlock(view: View, busy: boolean): Unlocking | null {
  const of = momentOf(view),
    ending = endsTurn(view),
    shut = { of, shown: false, at: null, beside: null },
    [kept, setKept] = useState<{ of: string; shown: boolean; at: number | null; beside: number | null }>(shut),
    now = kept.of === of ? kept : shut,
    { padlocks } = view,
    shown = now.shown || ending,
    lock = shown
      ? (padlocks.find((l) => l.at === now.at) ?? (padlocks.length === 1 ? padlocks[0] : undefined))
      : undefined,
    groups = lock ? grouped(lock) : [],
    group = groups.length > 1 ? groups.find((g) => g.beside === now.beside && g.beside !== null) : groups[0],
    // A card that asks nothing itself is chosen where it lies among the others.
    asks = groups.length > 1 && (!group || plain(group)),
    deciding = useOptions(group?.options, `${of} ${lock?.at} ${group?.beside}`, busy);
  if (!padlocks.length) return null;
  const change = (to: Partial<typeof now>): void => {
    if (!busy) setKept({ ...now, ...to });
  };
  return {
    shown,
    ending,
    open: padlocks.map((l) => l.at),
    lock,
    beside: asks ? groups : [],
    group,
    deciding,
    press: (at) => change({ shown: true, at, beside: null }),
    choose: (beside) => change({ beside }),
    back: groups.length > 1 && !asks ? () => change({ beside: null }) : ending ? null : () => change(shut),
  };
}

export function Unlock(p: {
  view: View;
  sizes: Sizes;
  unlocking: Unlocking;
  busy: boolean;
  onUnlock: (at: number, option: number) => void;
  onEnd: () => void;
}) {
  const { view, sizes, unlocking, busy } = p,
    { lock, beside, group, deciding, ending, back } = unlocking,
    panel = useRef<HTMLDivElement>(null),
    castle = view.seats[view.you]?.castle ?? [],
    nameAt = (at: number | null): string => theCard(castle[at ?? -1]?.card ?? null),
    chosen = deciding?.chosen,
    aside: Aside = back ? { says: 'Back', onPress: back } : { says: 'End turn', onPress: p.onEnd };

  // What was pressed is gone with each step, or lies in the castle: the keyboard goes on from the title. At the end
  // of a turn the panel comes by itself, and takes the keyboard only from nothing.
  const step = `${lock?.at} ${beside.length ? '' : group?.beside}`,
    was = useRef(ending ? step : '');
  useEffect(() => {
    const moved = was.current !== step;
    was.current = step;
    if (moved) panel.current?.querySelector<HTMLElement>('[data-rest]')?.focus({ preventScroll: true });
  }, [step]);

  const use = (option: Option): void => {
    if (lock) p.onUnlock(lock.at, lock.options.indexOf(option));
  };
  const title = lock ? `${capital(nameAt(lock.at))}’s padlock` : 'Use a padlock?';

  const asked = (): ReactNode => {
    if (!lock)
      return (
        <section className="ct-rows ct-worded ct-choice ct-unlock">
          <h2 tabIndex={-1} data-rest>
            {title}
          </h2>
          <div className="ct-fill">
            <p>Tap a card with a key in your castle.</p>
            <p className="ct-counted">Its key is used up, and it can do that once.</p>
          </div>
          <button type="button" className="ct-give" disabled={busy} onClick={aside.onPress}>
            {aside.says}
          </button>
        </section>
      );
    if (beside.length)
      return (
        <section className="ct-rows ct-worded ct-choice ct-discards ct-unlock">
          <h2 tabIndex={-1} data-rest>
            {title}
          </h2>
          <p className="ct-ask-for">Do what one of these cards does</p>
          <div className="ct-options">
            {beside.map((of) => (
              <Beside
                key={of.beside}
                view={view}
                sizes={sizes}
                group={of}
                of={beside.length}
                chosen={of === group}
                onChoose={() => unlocking.choose(of.beside)}
              />
            ))}
          </div>
          <Decides
            says={chosen ? doing(chosen, castle) : 'Choose a card'}
            onPress={
              chosen &&
              (() => {
                use(chosen);
              })
            }
            aside={aside}
            busy={busy}
          />
        </section>
      );
    if (!deciding) return null;
    const [first] = deciding.options;
    return (
      <Ways
        view={view}
        sizes={sizes}
        deciding={deciding}
        title={title}
        asks={
          first?.row
            ? 'Throw away the cards of a row for new ones'
            : first && first.discard === null
              ? 'Its key is used up. That was 1\u00a0point'
              : undefined
        }
        busy={busy}
        onDecide={use}
        aside={aside}
      />
    );
  };
  return (
    <div className="ct-panel" ref={panel}>
      {asked()}
    </div>
  );
}

/** A card beside the padlock's, with what it would give, or that it leaves you a choice of its own. */
function Beside(p: {
  view: View;
  sizes: Sizes;
  group: Group;
  /** How many there are to choose from. */
  of: number;
  chosen: boolean;
  onChoose: () => void;
}) {
  const { view, sizes, group } = p,
    castle = view.seats[view.you]?.castle ?? [],
    placed = castle[group.beside ?? -1],
    card = CARDS[placed?.card ?? -1],
    [only] = group.options,
    from = view.mine.points;
  if (!card || !only) return null;
  const words = few(changeWords(only.changes, castle), 2, sizes.thrown),
    most = Math.max(...group.options.map((o) => o.points));
  return (
    <button type="button" className="ct-option ct-thrown" aria-pressed={p.chosen} onClick={p.onChoose}>
      <span aria-hidden="true">
        <CardFront card={card} width={Math.min(shownWide(sizes), cardIn(sizes, p.of, 1))} picked={p.chosen} />
      </span>
      <span className="go-sr">{capital(theCard(card.id))}. </span>
      {!plain(group) ? (
        <>
          <span className="ct-brings">You choose</span> <span className="ct-stays" />
          <span className="ct-leads">
            <span>up to</span> <b>{most}</b> <span>points</span>
          </span>
        </>
      ) : (
        <>
          <Signs {...only} />{' '}
          <span className="ct-stays" aria-hidden="true">
            {words.map((line) => (
              <span key={line}>{line} </span>
            ))}
          </span>
          <span className="go-sr">{[capital(gainWords([only])), ...words].join('. ')}. </span>
          <Leads from={from} to={only.points} />
        </>
      )}
    </button>
  );
}
