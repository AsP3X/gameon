/* Score tracker: what its buttons do. The state and the screens are in tracker.ts.
   Ported from the legacy build (legacy/Skull King Tavern.html, "tracker actions") without changing behavior. */
import { toggleBid, toggleWon } from './trackerSlider';
import { showDealerDraw } from './dealer';
import { clamp } from '../game/util';
import { Sound } from '../sound/sound';
import type { SoundName } from '../sound/sound';
import { $ } from './dom';
import type { ActionFn } from './dom';
import { confetti, playFinale } from './motion';
import { go, render } from './render';
import { isFormat, isScoring, patchUi, prefs, savePrefs, session, ui } from './state';
import type { TrackerRecord } from './state';
import { Tracker, trkCreate, trkNewRecord, trkNow, trkRound, trkValidate, trkView } from './tracker';
import type { TrackToggle } from './tracker';
import { scored } from './views';

const isToggle = (k: string | undefined): k is TrackToggle =>
  k === 'cannonball' || k === 'loot' || k === 'kraken' || k === 'whale' || k === 'abilities';
const isCount = (k: string | undefined): k is 'bids' | 'b14' | 'mp' | 'ps' =>
  k === 'bids' || k === 'b14' || k === 'mp' || k === 'ps';
const isHolder = (k: string | undefined): k is 'black14' | 'sm' => k === 'black14' || k === 'sm';

/** Change the round on screen, save, and redraw. `just` names what changed so it can animate; the rest is a sound. */
function trkSet(fn: (R: TrackerRecord) => void, just: string | null, sound?: SoundName, arg?: number): void {
  fn(trkRound());
  if (just) ui.just = just;
  Tracker.save();
  if (sound) Sound.play(sound, arg);
  // A change made on a sheet draws the sheet again where it is: it does not rise or scroll back.
  const scrolled = ui.sheet ? $('.sheet')?.scrollTop : undefined;
  ui.still = ui.sheet != null;
  render();
  const drawn = scrolled ? $('.sheet') : null;
  if (drawn && scrolled) drawn.scrollTop = scrolled;
}
function trkFinish(): void {
  trkNow().finished = true;
  Tracker.save();
  session.view = trkView();
  ui.endFrom = 'track';
  ui.finaleDone = false;
  go('end');
  void playFinale();
}

export const TRK_ACTIONS: Record<string, ActionFn> = {
  track() {
    if (session.trk && !session.trk.finished) {
      ui.lastPct = null;
      ui.pick = null;
      go('track');
    } else go('trackSetup');
  },
  trkCrewAdd() {
    if (prefs.track.players.length < 8) {
      prefs.track.players.push({ name: '' });
      ui.just = 'tadd';
      savePrefs();
      render();
      document.getElementById('tcrew-' + (prefs.track.players.length - 1))?.focus();
    }
  },
  trkCrewRm(d) {
    prefs.track.players.splice(Number(d.i), 1);
    savePrefs();
    render();
  },
  trkScoring(d) {
    if (isScoring(d.v)) prefs.track.scoring = d.v;
    savePrefs();
    render();
  },
  trkFormat(d) {
    if (isFormat(d.v)) prefs.track.format = d.v;
    savePrefs();
    render();
  },
  trkOptions(_, opener) {
    if (ui.screen !== 'trackSetup') return;
    // Not every browser gives a button the keyboard when it is tapped. The sheet hands the keyboard
    // back to whatever had it when it opened, so the button takes it first.
    opener.focus({ preventScroll: true });
    ui.sheet = 'trkOptions';
    render();
  },
  trkTog(d, el) {
    if (!isToggle(d.k)) return;
    prefs.track[d.k] = !prefs.track[d.k];
    Sound.play(prefs.track[d.k] ? 'toggleOn' : 'toggleOff');
    savePrefs();
    // The sheet is not drawn again: it would rise a second time, and lose where it was scrolled to.
    // The setup screen behind it says how many are on when the sheet closes, which draws it.
    el.setAttribute('aria-pressed', String(prefs.track[d.k]));
  },
  trkStart() {
    const s = prefs.track;
    session.trk = trkCreate(
      s.players.map((p) => p.name),
      {
        scoring: s.scoring,
        cannonball: s.scoring === 'rascal' && !!s.cannonball,
        loot: !!s.loot,
        kraken: !!s.kraken,
        whale: !!s.whale,
        abilities: !!s.abilities,
        format: s.format,
      },
    );
    Tracker.save();
    Sound.play('start');
    patchUi({ lastPct: 0, pick: null });
    go('track');
    showDealerDraw(session.trk);
  },
  trkPick(d, el) {
    toggleBid(el, Number(d.i));
  },
  trkCannon(d) {
    trkSet(
      (R) => {
        R.cannon[Number(d.i)] = d.v === '1';
      },
      null,
      d.v === '1' ? 'clash' : 'select',
    );
  },
  trkLock() {
    if (!trkRound().bids.every((b) => b != null)) return;
    trkNow().phase = 'tricks';
    ui.pick = null;
    Tracker.save();
    Sound.play('yoho');
    ui.enter = true;
    window.scrollTo(0, 0);
    render();
  },
  trkBackBids() {
    trkNow().phase = 'bid';
    ui.pick = null;
    Tracker.save();
    ui.enter = true;
    window.scrollTo(0, 0);
    render();
  },
  trkWon(d, el) {
    toggleWon(el, Number(d.i));
  },
  trkBidFix(d, opener) {
    if (!trkNow().seats[Number(d.i)]) return;
    // The sheet hands the keyboard back to what had it when it opened: the button takes it first.
    opener.focus({ preventScroll: true });
    patchUi({ detail: Number(d.i), sheet: 'trkBid' });
    render();
  },
  trkExtras(_, opener) {
    opener.focus({ preventScroll: true });
    ui.sheet = 'trkExtras';
    render();
  },
  trkStep(d) {
    trkSet(
      (R) => {
        const mn = Number(d.min),
          mx = Number(d.max),
          dd = Number(d.d);
        if (d.k === 'destroyed') {
          R.destroyed = clamp((R.destroyed || 0) + dd, mn, mx);
          return;
        }
        if (!isCount(d.k)) return;
        const i = Number(d.i),
          cur = R[d.k][i];
        R[d.k][i] = clamp(cur == null ? mn : cur + dd, mn, mx);
      },
      `ts:${d.k}:${d.i}:${d.d}`,
      Number(d.d) > 0 ? 'stepUp' : 'stepDown',
    );
  },
  trkRadio(d) {
    const k = d.k;
    if (!isHolder(k)) return;
    const on = trkRound()[k] !== Number(d.i);
    trkSet(
      (R) => {
        const i = Number(d.i);
        R[k] = R[k] === i ? -1 : i;
      },
      `tr:${k}:${d.i}`,
      on ? (k === 'sm' ? 'gong' : 'coins') : 'toggleOff',
    );
  },
  trkWager(d) {
    trkSet(
      (R) => {
        R.wager[Number(d.i)] = Number(d.v);
      },
      `tw:${d.i}:${d.v}`,
      Number(d.v) ? 'coins' : 'select',
    );
  },
  trkOpen(d, opener) {
    if (!trkNow().seats[Number(d.i)]) return;
    opener.focus({ preventScroll: true });
    patchUi({ detail: Number(d.i), sheet: 'trkBonus', just: `to:${d.i}` });
    render();
  },
  trkLootAdd() {
    trkSet(
      (R) => {
        if (R.loot.length < 2) R.loot.push({ from: -1, to: -1 });
      },
      null,
      'coins',
    );
  },
  trkLootRm(d) {
    trkSet(
      (R) => {
        R.loot.splice(Number(d.k), 1);
      },
      null,
      'trash',
    );
  },
  trkCheck() {
    const t = trkNow(),
      R = trkRound(t);
    if (trkValidate(R, t).length) return;
    const n = t.seats.length,
      hits = t.seats.filter((_, i) => scored(t.cfg, R, i)?.hit).length;
    ui.sheet = 'trkResults';
    ui.anim = true;
    render();
    if (hits === n) {
      Sound.play('fanfare');
      setTimeout(confetti, 250);
    } else Sound.play(hits * 2 >= n ? 'roundGood' : 'roundBad');
  },
  trkNext() {
    const t = trkNow();
    if (ui.sheet !== 'trkResults' || t.edit != null || t.finished || trkRound(t).done) return;
    trkRound(t).done = true;
    ui.sheet = null;
    ui.pick = null;
    if (t.cur < t.schedule.length - 1) {
      t.cur++;
      t.log.push(trkNewRecord(t.seats.length, t.schedule[t.cur]));
      t.phase = 'bid';
      Tracker.save();
      ui.enter = true;
      window.scrollTo(0, 0);
      render();
    } else trkFinish();
  },
  trkCancel() {
    if (ui.screen !== 'home' || !session.trk || session.trk.finished) return;
    ui.sheet = 'trkCancel';
    render();
    document
      .querySelector<HTMLButtonElement>('#app .sheet button[data-act="closeSheet"]')
      ?.focus({ preventScroll: true });
  },
  trkDiscard() {
    if (ui.screen !== 'home' || ui.sheet !== 'trkCancel' || !session.trk || session.trk.finished) return;
    if (!Tracker.discard(session.trk)) {
      ui.sheet = 'trkDiscardFailed';
      return render();
    }
    session.trk = null;
    patchUi({ lastPct: null, pick: null });
    ui.sheet = null;
    render();
  },
  trkBoard() {
    ui.sheet = 'trkBoard';
    render();
  },
  trkEdit(d) {
    const t = trkNow();
    const index = Number(d.r);
    if (!t.log[index]?.done || t.edit != null) return;
    t.edit = index;
    t.draft = structuredClone(t.log[index]);
    Tracker.save();
    patchUi({ sheet: null, pick: null, enter: true });
    window.scrollTo(0, 0);
    render();
  },
  trkSave() {
    const t = trkNow();
    if (t.edit == null || trkValidate(trkRound(t)).length) return;
    if (t.draft) t.log[t.edit] = t.draft;
    delete t.draft;
    t.edit = null;
    ui.pick = null;
    Tracker.save();
    Sound.play('confirm');
    ui.sheet = 'trkBoard';
    ui.enter = true;
    render();
  },
};
