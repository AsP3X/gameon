/* What the castle game's table sounds like. Each view is handed over once and plays once: a card for
   every take, coins and keys when they are yours, a key when one is spent or opens a padlock, and the bell
   for your turn.

   The sounds keep to the times of the motion (motion.ts), and sound where nothing moves too. One that
   is still to come goes with its view: the next one silences it, except the bell, which rings then. A
   hidden tab hears the bell and nothing else, and nothing is made up for afterwards. The switch and the
   volume are the mixer's, which reads them on every call. */
import type { View } from '../protocol/generated/castle';
import { Sound } from '../sound/sound';
import type { SoundName } from '../sound/sound';
import { CARD_MS, timeline } from './motion';
import { same } from './moves';

export type Play = (name: SoundName, arg?: number) => void;

/**
 * Whether the table has begun another game between two of its views, which do not say so. The turns of a
 * game only go up, and as long as one of yours lasts, only your key changes the rows.
 */
function another(last: View, next: View): boolean {
  if (next.turn !== last.turn) return next.turn < last.turn;
  const keys = ({ seats, you }: View): number | undefined => seats[you]?.keys,
    rows = (['castle', 'village'] as const).every((deck) => same(last.rows[deck].cards, next.rows[deck].cards));
  return !next.happened.length && !rows && keys(next) === keys(last);
}

/** What the bell is for: your turn, or your gold once all turns are played. */
const calls = ({ active, you, phase, leftover }: View): boolean =>
  (phase === 'turn' && active === you) || (leftover?.purses ?? null) !== null;

export class CastleSounds {
  private last: View | null = null;
  /** The table that view is of. */
  private table = '';
  /** The turn whose bell has rung. */
  private rung = -1;
  private timers = new Set<ReturnType<typeof setTimeout>>();

  constructor(
    private play: Play = (name, arg) => Sound.play(name, arg),
    private hidden: () => boolean = () => document.hidden,
  ) {}

  /** The table is gone: what was still to come is not played, and the next table starts fresh. */
  reset(): void {
    this.silence();
    this.last = null;
    this.rung = -1;
  }

  /** The table was there before its page was: nothing of it is new. */
  known(view: View, table: string): void {
    this.last = view;
    this.table = table;
    if (calls(view)) this.rung = view.turn;
  }

  view(next: View, table: string): void {
    if (next === this.last) return;
    this.silence();
    if (this.last && (table !== this.table || another(this.last, next))) this.rung = -1;
    this.last = next;
    this.table = table;
    // The end is the count's to play.
    if (next.phase === 'over') return;

    const { you } = next,
      happened = this.hidden() ? [] : next.happened,
      gains = timeline(happened).find((scene) => scene.t === 'gains');
    let bell = 0;
    for (const h of happened) {
      if (h.t === 'key' || h.t === 'unlock') this.at(0, 'key');
      if (h.t !== 'take') continue;
      this.at(0, 'cardPlay', h.seat);
      bell = gains?.at ?? CARD_MS;
    }
    if (gains) {
      const mine = gains.gains.filter((gain) => gain.seat === you),
        purses = happened.some((h) => h.t === 'purse' && h.seat === you);
      if (purses || mine.some((gain) => gain.gold > 0)) this.at(gains.at, 'coins');
      if (mine.some((gain) => gain.keys > 0)) this.at(gains.at, 'key');
      if (mine.length) bell = gains.at + gains.ms;
    } else if (happened.some((h) => h.t === 'purse' && h.seat === you)) this.at(bell, 'coins');

    if (!calls(next) || this.rung === next.turn) return;
    this.at(bell, 'yourTurn');
  }

  private silence(): void {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
  }

  private at(ms: number, name: SoundName, arg?: number): void {
    const sound = (): void => {
      if (name === 'yourTurn') this.rung = this.last?.turn ?? -1;
      else if (this.hidden()) return;
      this.play(name, arg);
    };
    if (!ms) return sound();
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      sound();
    }, ms);
    this.timers.add(timer);
  }
}
