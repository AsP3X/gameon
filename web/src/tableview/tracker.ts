/* Score tracker — for a game played with real cards: its saved state, its validation and its screens.
   Same Rules.scoreSeat and round-record shape as the bot game, its own saved state, and the shared
   end-of-game finale. What its buttons do is in trackerActions.ts.
   Ported from the legacy build (legacy/Skull King Tavern.html, "Score tracker") without changing behavior. */
import { dealerToken, drawDealer, trackedName } from './dealer';
import { Rules } from '../game';
import type { Score } from '../game';
import { fill } from '../game/util';
import type { RoundRecord, Seat } from '../protocol/generated';
import { avatar, cardHTML, ICON, mascot } from './art';
import type { FaceCard } from './art';
import { cssColor, esc, initial, sgn, toneOf } from './dom';
import { sheet, sheetFoot } from './sheet';
import { sliderFace, sliderStyle, upTo } from './slider';
import { COLORS, prefs, session, ui } from './state';
import type { ScoreView, TrackerConfig, TrackerRecord, TrackerState, TrackPrefs } from './state';
import { Store } from './store';
import { scored } from './views';

export const Tracker = {
  KEY: 'skullking-tavern.tracker.v1',
  load(): TrackerState | null {
    const t = Store.get<TrackerState>(Tracker.KEY);
    return t && t.version === 1 ? t : null;
  },
  /** Never remove a finished sheet or one another tab has since changed. */
  discard(current: TrackerState): boolean {
    if (current.finished) return false;
    try {
      const saved = localStorage.getItem(Tracker.KEY);
      if (saved !== null && saved !== JSON.stringify(current)) return false;
      localStorage.removeItem(Tracker.KEY);
      return true;
    } catch {
      return false;
    }
  },
  save(): void {
    Store.set(Tracker.KEY, session.trk);
  },
};

/** The open scoresheet. The scorekeeper's screens and actions only exist while there is one. */
export function trkNow(): TrackerState {
  const t = session.trk;
  if (!t) throw new Error('No scoresheet is open');
  return t;
}

export function trkNewRecord(n: number, cards: number): TrackerRecord {
  return Object.assign(Rules.newRecord(n, cards), { cannon: fill(n, false) });
}
export function trkCreate(names: string[], cfg: TrackerConfig): TrackerState {
  const seats = names.map((nm, i) => ({
    name: (nm || '').trim() || `Pirate ${i + 1}`,
    color: COLORS[i % COLORS.length],
    bot: false,
  }));
  const max = Math.floor(Rules.buildDeck(cfg).length / seats.length);
  const schedule = Rules.FORMATS[cfg.format].seq.map((c) => Math.min(c, max));
  return {
    version: 1,
    firstDealer: drawDealer(seats.length),
    seats,
    cfg,
    schedule,
    log: [trkNewRecord(seats.length, schedule[0])],
    cur: 0,
    phase: 'bid',
    edit: null,
    finished: false,
  };
}
/** The round on screen: the one being corrected, else the current one. */
export const trkRound = (t: TrackerState = trkNow()): TrackerRecord =>
  t.edit == null ? t.log[t.cur] : (t.draft ?? t.log[t.edit]);
export const trkView = (t: TrackerState = trkNow()): ScoreView => ({
  seats: t.seats,
  log: t.log,
  cfg: t.cfg,
  rounds: t.schedule.length,
  me: -1,
});
function trkTotals(t: TrackerState): number[] {
  return Rules.totals(t.log, t.cfg, t.seats.length);
}
function trkStreak(t: TrackerState, i: Seat): number {
  let s = 0;
  for (let r = t.log.length - 1; r >= 0; r--) {
    const R = t.log[r];
    if (!R.done) continue;
    if (scored(t.cfg, R, i)?.hit) s++;
    else break;
  }
  return s;
}
const flame = (n: number): string =>
  n >= 2 ? `<span class="flame" title="${n} bids in a row">${ICON.flame}${n}</span>` : '';
const mini = (c: FaceCard): string => `<span class="mini">${cardHTML(c, { abilities: true })}</span>`;

/** Everything that can't be true about a finished round, in plain words. */
export function trkValidate(R: RoundRecord, t: TrackerState = trkNow()): string[] {
  const n = t.seats.length,
    o = t.cfg,
    e: string[] = [],
    name = (i: Seat): string => t.seats[i].name,
    sum = (a: (number | null)[]): number => a.reduce<number>((x, y) => x + (y || 0), 0);
  if (R.bids.some((b) => b == null)) e.push('Every pirate needs a bid.');
  if (R.tricks.some((t) => t == null)) e.push('Enter tricks won for every pirate.');
  const target = R.cards - (R.destroyed || 0);
  if (!R.tricks.some((t) => t == null) && sum(R.tricks) !== target)
    e.push(
      `Tricks add up to ${sum(R.tricks)}, but ${target} ${target === 1 ? 'trick was' : 'tricks were'} won this round.`,
    );
  if (sum(R.b14) > 3) e.push('There are only three standard 14s.');
  if (sum(R.mp) > 2) e.push('There are only two Mermaids.');
  if (sum(R.ps) > 6) e.push('There are only six Pirates, counting the Tigress.');
  if (R.sm >= 0 && sum(R.ps) > 0)
    e.push('If a Mermaid caught the Skull King, he never won a trick, so no Pirate bonuses.');
  if (R.ps.filter((x) => x > 0).length > 1)
    e.push('Only one pirate holds the Skull King, so only one can capture Pirates with him.');
  for (let i = 0; i < n; i++)
    if ((R.b14[i] || R.black14 === i || R.mp[i] || R.ps[i] || R.sm === i) && R.tricks[i] === 0)
      e.push(`${name(i)} took no tricks, so can't have captured bonus cards.`);
  R.loot.forEach((a, k) => {
    if (a.from < 0 || a.to < 0) e.push(`Loot ${k + 1}: pick who played it and who took it.`);
    else if (a.from === a.to) e.push(`Loot ${k + 1}: an alliance needs two different pirates.`);
    else if (R.tricks[a.to] === 0) e.push(`Loot ${k + 1}: ${name(a.to)} took no tricks, so couldn't capture it.`);
  });
  if ((R.destroyed || 0) > (o.kraken ? 1 : 0) + (o.whale ? 1 : 0))
    e.push('More tricks destroyed than beasts in the deck.');
  return [...new Set(e)];
}

/* --- tracker views --- */
/** The switches of the scorekeeper's setup screen. */
export type TrackToggle = { [K in keyof TrackPrefs]: TrackPrefs[K] extends boolean ? K : never }[keyof TrackPrefs];
export function trkSetupView(): string {
  const s = prefs.track,
    n = s.players.length;
  const max = Math.floor(Rules.buildDeck(s).length / n),
    capped = Rules.FORMATS[s.format].seq.some((c) => c > max);
  const rows = s.players
    .map(
      (p, i) => `<div class="crew-row ${ui.just === 'tadd' && i === n - 1 ? 'pop' : ''}">
    <span class="avatar sm" style="background:${COLORS[i]}">${initial(p.name || String(i + 1))}</span>
    <input class="name" id="tcrew-${i}" data-tcrew="${i}" maxlength="16" value="${esc(p.name)}" placeholder="Pirate ${i + 1}" autocomplete="off" aria-label="Name of pirate ${i + 1}">
    ${n > 2 ? `<button class="icon-btn" data-act="trkCrewRm" data-i="${i}" aria-label="Remove pirate ${i + 1}">${ICON.x}</button>` : ''}</div>`,
    )
    .join('');
  const enabled = [s.loot, s.kraken, s.whale, s.abilities, s.scoring === 'rascal' && s.cannonball].filter(
    Boolean,
  ).length;
  const hands = {
    classic: '1 → 10',
    brawl: '6 → 10',
    swift: '5 × 5',
    even: '2, 4, 6, 8, 10 × 2',
    whirl: '9, 7, 5, 3, 1 × 2',
  };
  return `<div class="quick-setup">
    <header><button class="icon-btn" data-act="home" aria-label="Back">${ICON.back}</button><h2>Score a real game</h2></header>
    <div class="quick-grid">
      <section class="quick-crew">
        <h3>Players in seating order<small>${n} of 8</small></h3>
        <div class="quick-list">${rows}</div>
        ${n < 8 ? '<button class="quick-add" data-act="trkCrewAdd"><span aria-hidden="true">＋</span> Add player</button>' : ''}
        <p>Blank names use Pirate 1, Pirate 2, and so on.</p>
      </section>
      <section class="quick-rules">
        <h3>Scoring</h3>
        <div class="quick-modes">
          <button data-act="trkScoring" data-v="classic" aria-pressed="${s.scoring === 'classic'}">Skull King's<small>Classic, high risk</small></button>
          <button data-act="trkScoring" data-v="rascal" aria-pressed="${s.scoring === 'rascal'}">Rascal's<small>10 per card dealt</small></button>
        </div>
        <h3>Rounds<small>Cards per round</small></h3>
        <div class="quick-rounds">
        ${Object.entries(Rules.FORMATS)
          .map(
            ([k, f]) =>
              `<button data-act="trkFormat" data-v="${k}" aria-pressed="${s.format === k}" aria-label="${f.name}, ${f.desc}">${f.name}<small>${hands[k as keyof typeof hands]}</small></button>`,
          )
          .join('')}
        </div>
        ${capped ? `<small>Up to ${max} cards each. Larger hands repeat ${max}.</small>` : ''}
        <button class="quick-options" data-act="trkOptions" aria-haspopup="dialog">Table options<small>${enabled ? enabled + ' on' : 'All off'} &nbsp; ›</small></button>
      </section>
    </div>
    <footer><span>${n} players · ${s.scoring === 'classic' ? "Skull King's" : "Rascal's"} · ${Rules.FORMATS[s.format].seq.length} rounds</span><button class="btn" data-act="trkStart">Start scoring</button></footer>
  </div>`;
}
/**
 * The optional rules of a scoresheet, over its setup screen: the same sheet a round's results come
 * on. A switch saves as it is pressed, so closing the sheet, however it is closed, keeps them all.
 */
export function trkOptionsSheet(): string {
  const s = prefs.track;
  const tg = (k: TrackToggle, t: string, d: string): string =>
    `<button class="toggle" data-act="trkTog" data-k="${k}" aria-pressed="${!!s[k]}"><span class="grow">${t}<small>${d}</small></span><span class="switch"></span></button>`;
  return sheet({
    name: { title: 'quick-title', info: 'quick-info' },
    modal: true,
    body: `<div><h2 id="quick-title">Table options</h2><p id="quick-info" class="muted">Changes save automatically.</p></div>
    <div class="quick-switches">
      ${s.scoring === 'rascal' ? tg('cannonball', 'Cannonball or Grapeshot', 'Each pirate picks a load after bidding. Cannonball pays 15 per card, all or nothing.') : ''}
      ${tg('loot', 'Loot cards', 'Alliance bonus of +20 each when both pirates make their bids.')}
      ${tg('kraken', 'Kraken', 'Destroys a trick. Nobody wins it.')}
      ${tg('whale', 'White Whale', 'Can destroy a trick if only special cards were played.')}
      ${tg('abilities', 'Pirate abilities', "Track the Gambler's bets and let the Giant change a bid by 1.")}
    </div>
    ${sheetFoot('<button class="btn quick-done" data-act="closeSheet">Done</button>')}`,
  });
}
import { shareButton } from './display';
function trkHeader(t: TrackerState, bidding = false): string {
  const R = trkRound(t),
    idx = t.edit != null ? t.edit : t.cur,
    done = t.log.filter((r) => r.done).length;
  const pct = Math.max(4, ((done + (t.phase === 'tricks' && t.edit == null ? 0.5 : 0)) / t.schedule.length) * 100);
  const from = ui.lastPct == null ? pct : ui.lastPct;
  ui.lastPct = pct;
  if (bidding)
    return `<div class="tk-top bid-head">
  <button class="icon-btn" data-act="home" aria-label="Save and leave">${ICON.x}</button>
  <div><strong>${ICON.skull} Skull King</strong>Round ${idx + 1} of ${t.schedule.length} &nbsp; · &nbsp; ${R.cards} ${R.cards === 1 ? 'card' : 'cards'}${t.cfg.scoring === 'rascal' ? ` · ${10 * R.cards} pts at stake` : ''}</div>
  ${t.edit == null ? shareButton : ''}<button class="icon-btn" data-act="trkBoard" aria-label="Scoreboard">${ICON.table}</button></div>`;
  return `<div class="tk-top">
    <div class="g-top"><button class="icon-btn" data-act="home" aria-label="Save and leave">${ICON.x}</button>
      <div class="bar grow" role="progressbar" aria-valuemin="0" aria-valuemax="${t.schedule.length}" aria-valuenow="${done}"><i style="width:${from}%" data-to="${pct}"></i></div>
      ${t.edit == null ? shareButton : ''}<button class="icon-btn" data-act="trkBoard" aria-label="Scoreboard">${ICON.table}</button></div>
    <div class="g-info"><span class="pill blue">Round ${idx + 1} of ${t.schedule.length}</span><span class="pill soft">${R.cards} ${R.cards === 1 ? 'card' : 'cards'} dealt</span>
      ${t.cfg.scoring === 'rascal' ? `<span class="pill gold">${10 * R.cards} pts at stake</span>` : ''}${t.edit != null ? '<span class="pill red">Editing</span>' : '<button class="tk-back" data-act="trkBackBids">Back to bids</button>'}</div></div>`;
}
function trkStepper(k: string, i: number, v: number | null, min: number, max: number): string {
  const just = ui.just,
    j = just != null && just.startsWith(`ts:${k}:${i}:`),
    dir = j ? +just.split(':')[3] : 0;
  return (
    `<span class="stepper"><button class="sbtn" data-act="trkStep" data-k="${k}" data-i="${i}" data-d="-1" data-min="${min}" data-max="${max}" ${v == null || v <= min ? 'disabled' : ''} aria-label="Decrease">−</button>` +
    `<output class="num ${j ? (dir > 0 ? 'bump-up' : 'bump-down') : ''}">${v == null ? '–' : v}</output>` +
    `<button class="sbtn" data-act="trkStep" data-k="${k}" data-i="${i}" data-d="1" data-min="${min}" data-max="${max}" ${v != null && v >= max ? 'disabled' : ''} aria-label="Increase">+</button></span>`
  );
}
const trkRadio = (k: string, i: number, on: boolean): string =>
  `<button class="radio ${ui.just === `tr:${k}:${i}` ? 'pop' : ''}" data-act="trkRadio" data-k="${k}" data-i="${i}" aria-pressed="${on}" aria-label="Toggle">${on ? ICON.check : ''}</button>`;

/** What a slider of the scoresheet says over its rail until a number is entered. */
const BID_HINT = 'Slide to set the bid',
  WON_HINT = 'Slide to set the tricks';

function trkBidView(t: TrackerState): string {
  const R = trkRound(t),
    tot = trkTotals(t),
    lead = Math.max(...tot),
    anyDone = t.log.some((r) => r.done);
  const cards = t.seats
    .map((p, i) => {
      const load = t.cfg.cannonball
        ? `<div class="seg">
      <button data-act="trkCannon" data-i="${i}" data-v="0" aria-pressed="${!R.cannon[i]}">Grapeshot<small>${10 * R.cards} / ${5 * R.cards} / 0</small></button>
      <button data-act="trkCannon" data-i="${i}" data-v="1" aria-pressed="${!!R.cannon[i]}">Cannonball<small>${15 * R.cards} or 0</small></button></div>`
        : '';
      const bid = R.bids[i],
        name = esc(p.name),
        token = dealerToken(t, i),
        leader = anyDone && tot[i] === lead,
        streak = trkStreak(t, i);
      return `<div class="pcard bid-card" style="--seat:${cssColor(p.color)}">
      <div class="bid-summary"><div class="bid-person">
        <div class="bid-face"><span class="avatar" aria-hidden="true">${initial(p.name)}</span>${token}</div>
        <strong class="pname">${name}</strong>
        <span class="bid-score">${tot[i]} pts</span>
        <div class="bid-facts">${token ? '<span>Dealer</span>' : ''}${leader ? `<span>${ICON.crown}Leader</span>` : ''}${streak >= 2 ? `<span>${ICON.flame}${streak} in a row</span>` : ''}</div>
      </div>
      <span class="bid-value" id="bid-value-${i}">${bid ?? '–'}</span>
      <button class="bid-toggle" data-act="trkPick" data-i="${i}" aria-expanded="false" aria-controls="bid-panel-${i}" aria-label="Bid for ${name}, ${bid ?? 'not entered'}"></button></div>
      <div class="bid-panel" id="bid-panel-${i}" inert aria-hidden="true"><div>
      <div class="bidslider bid-slider${bid == null ? '' : ' set'}" style="${sliderStyle(bid ?? 0, R.cards)}" data-empty="${bid == null}" data-hint="${BID_HINT}">
        <input type="range" min="0" max="${R.cards}" step="1" value="${bid ?? 0}" aria-label="Bid for ${name}" aria-valuetext="${bid ?? 'Not entered'}">
        ${sliderFace(bid, upTo(R.cards), BID_HINT)}
      </div></div></div>${load}</div>`;
    })
    .join('');
  return `<div class="wrap bidding">${trkHeader(t, true)}
    <div class="bid-intro"><h1>Call your tricks</h1><p>Tap a player, then tap or drag to bid.</p></div>
    <div class="bid-list">${cards}</div></div>
  <div class="footbar bid-footer"><div>${bidFooter(t)}</div></div>`;
}

export function bidFooter(t: TrackerState, bids = trkRound(t).bids): string {
  const R = trkRound(t);
  const entered = bids.filter((b) => b != null).length,
    all = entered === t.seats.length,
    sum = bids.reduce<number>((a, b) => a + (b || 0), 0);
  const next = t.seats[bids.findIndex((b) => b == null)];
  const difference = sum - R.cards;
  return `
    <div class="bid-progress" id="bid-progress" role="status" aria-atomic="true">
    <strong>${sum} ${sum === 1 ? 'bid' : 'bids'} for ${R.cards} ${R.cards === 1 ? 'trick' : 'tricks'}</strong>
    <span>${all ? `${ICON.check} All ${entered} entered` : `${entered} of ${t.seats.length} entered`}</span></div>
    <button class="btn" data-act="trkLock" aria-describedby="bid-progress" ${all ? '' : 'disabled'}>${all ? ICON.check : '<svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" fill="none"><rect x="4" y="10" width="16" height="12" rx="3"/><path d="M7 10V7a5 5 0 0 1 10 0v3"/></svg>'} Lock in bids</button>
    <small>${next ? `Waiting for ${esc(next.name)}` : difference ? `${difference > 0 ? 'Overbid' : 'Underbid'} by ${Math.abs(difference)}` : 'You can still change any bid.'}</small>
  `;
}
/* --- counting the tricks --- */
/** The round on screen, with the tricks a slider shows while it is dragged instead of the saved ones. */
const withTricks = (R: TrackerRecord, tricks: (number | null)[]): TrackerRecord =>
  tricks === R.tricks ? R : { ...R, tricks };
/** The most tiles the pool draws: two rows of a ten-card round. What is over that is a number. */
const POOL_TILES = 20;
const LOCK =
  '<svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" fill="none"><rect x="4" y="10" width="16" height="12" rx="3"/><path d="M7 10V7a5 5 0 0 1 10 0v3"/></svg>';

/**
 * The tricks of the round as tiles: one for each trick a pirate has been given, in the pirate's
 * colour, then the ones nobody has yet, then the ones a beast destroyed. Tricks given out beyond
 * what the round holds are drawn too, marked as too many, in the line of the heading: the row of
 * the round's own tricks is as long as before, so nothing under the pool moves. It only reports:
 * any count can be set.
 */
export function wonPool(t: TrackerState, tricks = trkRound(t).tricks): string {
  const R = trkRound(t),
    lost = Math.min(R.destroyed || 0, R.cards),
    target = R.cards - lost;
  const owners = tricks.flatMap((n, i) => Array.from({ length: n ?? 0 }, () => i));
  const left = target - owners.length;
  const shown = owners.length > POOL_TILES ? owners.slice(0, POOL_TILES - 1) : owners;
  const drawn = shown.map(
    (i, k) =>
      `<span class="pool-tile${k >= target ? ' over' : ''}" style="--seat:${cssColor(t.seats[i].color)}">${initial(t.seats[i].name)}</span>`,
  );
  const more =
    shown.length < owners.length ? `<span class="pool-tile more over">+${owners.length - shown.length}</span>` : '';
  const tiles =
    drawn.slice(0, target).join('') +
    '<span class="pool-tile free"></span>'.repeat(Math.max(0, left)) +
    '<span class="pool-tile lost">×</span>'.repeat(lost) +
    (left < 0 ? `<span class="pool-over">${drawn.slice(target).join('')}${more}</span>` : '');
  const count = left > 0 ? `${left} left` : left === 0 ? 'All assigned' : `${-left} over`;
  return `<div class="pool-head"><h2 id="pool-title">Trick pool</h2><span class="pool-count${left < 0 ? ' over' : left === 0 ? ' done' : ''}">${count}</span></div>
    <div class="pool-tiles" aria-hidden="true">${tiles}</div>`;
}

/** What a pirate's count comes to against their bid, and the points it is worth. */
export function wonPreview(t: TrackerState, i: Seat, tricks = trkRound(t).tricks, pop = false): string {
  const sc = Rules.scoreSeat(t.cfg, withTricks(trkRound(t), tricks), i);
  if (!sc) return '<span class="won-preview">Not entered</span>';
  const lab = sc.kind === 'hit' ? 'Made it' : sc.kind === 'glance' ? 'Glancing blow' : `Off by ${sc.diff}`;
  return `<span class="won-preview ${sc.kind}${pop ? ' pop' : ''}"><span class="won-label">${lab}</span> <b class="num">${sgn(sc.total)}</b></span>`;
}

/** The foot of the count: how many tricks are given out, what is still wrong, and the way on. */
export function wonFooter(t: TrackerState, tricks = trkRound(t).tricks): string {
  const R = withTricks(trkRound(t), tricks),
    editing = t.edit != null;
  const errs = trkValidate(R, t),
    sum = tricks.reduce<number>((a, b) => a + (b || 0), 0),
    target = R.cards - (R.destroyed || 0);
  const next = t.seats[tricks.findIndex((x) => x == null)];
  const note = next
    ? `<span class="muted">Waiting for ${esc(next.name)}</span>`
    : errs.length
      ? `<span class="err">${esc(errs[0])}</span>`
      : `<span class="okc">All ${t.seats.length} entered</span>`;
  return `<div class="tk-msg"><span class="muted">Tricks <b class="num ${sum === target ? 'okc' : ''}">${sum} / ${target}</b></span><span class="won-note" id="won-note" role="status">${note}</span></div>
    <button class="btn ${editing ? 'blue' : ''}" data-act="${editing ? 'trkSave' : 'trkCheck'}" aria-describedby="won-note" ${errs.length ? 'disabled' : ''}>${errs.length ? LOCK : ICON.check} ${editing ? 'Save changes' : 'Check'}</button>`;
}

/** What a pirate's captured cards are worth before the bid decides whether they count. */
const rawBonus = (R: TrackerRecord, i: Seat): number =>
  10 * R.b14[i] + (R.black14 === i ? 20 : 0) + 20 * R.mp[i] + 30 * R.ps[i] + (R.sm === i ? 40 : 0);

function trkTricksView(t: TrackerState): string {
  const R = trkRound(t),
    o = t.cfg,
    edit = t.edit,
    editing = edit != null;
  const beasts = (o.kraken ? 1 : 0) + (o.whale ? 1 : 0);
  const cards = t.seats
    .map((p, i) => {
      const raw = rawBonus(R, i),
        name = esc(p.name),
        won = R.tricks[i],
        open = ui.pick === i;
      const touched =
        ui.just != null &&
        (ui.just.startsWith(`ts:bids:${i}:`) ||
          ui.just.startsWith(`ts:b14:${i}:`) ||
          ui.just.startsWith(`ts:mp:${i}:`) ||
          ui.just.startsWith(`ts:ps:${i}:`) ||
          ui.just === `tr:black14:${i}` ||
          ui.just === `tr:sm:${i}` ||
          ui.just.startsWith(`tw:${i}:`));
      return `<div class="pcard bid-card won-card" style="--seat:${cssColor(p.color)}">
      <div class="bid-summary won-summary">
        <button class="bid-toggle won-toggle" data-act="trkWon" data-i="${i}" aria-expanded="${open}" aria-controls="won-panel-${i}" aria-label="Tricks won by ${name}, ${won ?? 'not entered'}"></button>
        <div class="bid-face"><span class="avatar" aria-hidden="true">${initial(p.name)}</span>${dealerToken(t, i)}</div>
        <div class="won-who"><strong class="pname">${name}</strong>${wonPreview(t, i, R.tricks, touched)}${o.cannonball && R.cannon[i] ? '<span class="won-load">Cannonball</span>' : ''}</div>
        <button class="won-bid" data-act="trkBidFix" data-i="${i}" aria-haspopup="dialog" aria-label="Change bid for ${name}, ${R.bids[i] ?? 'not entered'}"><span>Bid <b>${R.bids[i] ?? '–'}</b></span>${ICON.pencil}</button>
        <button class="won-bonus${raw || R.wager[i] ? ' on' : ''}" data-act="trkOpen" data-i="${i}" aria-haspopup="dialog" aria-label="Bonus cards for ${name}${raw ? `, +${raw}` : ''}">${ICON.stack}${raw ? `<b>+${raw}</b>` : '<span>+0</span>'}</button>
        <span class="bid-value" id="won-value-${i}">${won ?? '–'}</span>
      </div>
      <div class="bid-panel" id="won-panel-${i}"${open ? '' : ' inert aria-hidden="true"'}><div>
      <div class="bidslider bid-slider${won == null ? '' : ' set'}" style="${sliderStyle(won ?? 0, R.cards)}" data-empty="${won == null}" data-hint="${WON_HINT}">
        <input type="range" id="won-input-${i}" min="0" max="${R.cards}" step="1" value="${won ?? 0}" aria-label="Tricks won by ${name}" aria-valuetext="${won ?? 'Not entered'}">
        ${sliderFace(won, upTo(R.cards), WON_HINT)}
      </div></div></div></div>`;
    })
    .join('');
  const extras =
    beasts || o.loot
      ? `<button class="won-extras" data-act="trkExtras" aria-haspopup="dialog">${ICON.chest}<span class="grow">Round extras</span>
        ${beasts ? `<span class="x-lost">Lost tricks <b>${R.destroyed || 0}</b></span>` : ''}${o.loot ? `<span class="x-loot">Loot <b>${R.loot.length}</b></span>` : ''}${ICON.chev}</button>`
      : '';
  return `<div class="wrap counting">${trkHeader(t)}
    <div class="won-intro"><div class="grow"><h1>${editing ? `Fix round ${edit + 1}` : 'Count the tricks'}</h1><p class="muted">${editing ? 'Totals update everywhere when you save.' : 'Tap a pirate, then slide to count.'}</p></div>${mascot('wink', 'sm')}</div>
    <section class="pool" id="won-pool" aria-labelledby="pool-title">${wonPool(t)}</section>
    <div class="bid-list won-list">${cards}</div>
    ${extras}</div>
  <div class="footbar bid-footer won-footer"><div>${wonFooter(t)}</div></div>`;
}

/** The steppers and switches of one pirate's captured cards, as the round's record has them. */
function bonusRows(t: TrackerState, i: Seat): string {
  const R = trkRound(t),
    o = t.cfg;
  return `<div class="bonus ${ui.just === `to:${i}` ? 'opening' : ''}">
      <p class="muted" style="font-size:13px">${o.scoring === 'rascal' ? 'Full on a direct hit, half on a glancing blow' : 'Bonuses only count if the bid is made'}</p>
      <div class="brow">${mini({ kind: 'num', suit: 'yellow', rank: 14 })}<div class="grow">Standard 14s<small>Yellow, purple, green · +10 each</small></div>${trkStepper('b14', i, R.b14[i], 0, 3)}</div>
      <div class="brow">${mini({ kind: 'num', suit: 'black', rank: 14 })}<div class="grow">Jolly Roger 14<small>Black trump 14 · +20</small></div>${trkRadio('black14', i, R.black14 === i)}</div>
      <div class="brow">${mini({ kind: 'mermaid' })}<div class="grow">Mermaids taken by a Pirate<small>+20 each</small></div>${trkStepper('mp', i, R.mp[i], 0, 2)}</div>
      <div class="brow">${mini({ kind: 'sk' })}<div class="grow">Pirates taken by Skull King<small>Tigress as Pirate counts · +30 each</small></div>${trkStepper('ps', i, R.ps[i], 0, 6)}</div>
      <div class="brow">${mini({ kind: 'mermaid' })}<div class="grow">Skull King taken by a Mermaid<small>+40</small></div>${trkRadio('sm', i, R.sm === i)}</div>
      ${
        o.abilities
          ? `<div class="brow">${mini({ kind: 'pirate', ability: 'gambler' })}<div class="grow">Gambler's bet<small>Won if the bid is made, lost if not</small></div></div>
        <div class="seg">${[0, 10, 20].map((w) => `<button class="${ui.just === `tw:${i}:${w}` ? 'just' : ''}" data-act="trkWager" data-i="${i}" data-v="${w}" aria-pressed="${(R.wager[i] || 0) === w}">${w ? 'Bet ' + w : 'No bet'}</button>`).join('')}</div>`
          : ''
      }
    </div>`;
}
/** The head of a sheet about one pirate: who it is, and what their round comes to right now. */
const seatHead = (t: TrackerState, i: Seat, title: string): string =>
  `<div class="row trk-who">${avatar(t.seats[i])}<div class="grow"><h2 id="tkd-title">${title}</h2><p id="tkd-info" class="muted">${esc(t.seats[i].name)}</p></div>${wonPreview(t, i)}</div>`;
const DONE = sheetFoot('<button class="btn quick-done" data-act="closeSheet">Done</button>');

/**
 * One pirate's bonus cards, or their bid, over the count: the same sheet a round's results come on.
 * Every press saves, so closing the sheet, however it is closed, keeps what was entered.
 */
export function trkSeatSheet(part: 'bonus' | 'bid'): string {
  const t = trkNow(),
    R = trkRound(t),
    i = ui.detail;
  if (!t.seats[i]) return '';
  return sheet({
    name: { title: 'tkd-title', info: 'tkd-info' },
    modal: true,
    inner: 'trk-detail',
    settled: ui.still,
    body:
      part === 'bonus'
        ? `${seatHead(t, i, 'Bonus cards')}${bonusRows(t, i)}${DONE}`
        : `${seatHead(t, i, 'Change bid')}
      <div class="brow trk-bid"><div class="grow">Bid<small>Tricks called in this round of ${R.cards}</small></div>${trkStepper('bids', i, R.bids[i], 0, R.cards)}</div>${DONE}`,
  });
}

/** What happened to the round as a whole: tricks a beast destroyed, and the Loot alliances. */
export function trkExtrasSheet(): string {
  const t = trkNow(),
    R = trkRound(t),
    o = t.cfg;
  const beasts = (o.kraken ? 1 : 0) + (o.whale ? 1 : 0);
  const beastCard = beasts
    ? `<div class="card-box brow">${mini({ kind: o.kraken ? 'kraken' : 'whale' })}<div class="grow">Tricks destroyed<small>${[o.kraken && 'Kraken', o.whale && 'White Whale with only specials'].filter(Boolean).join(' or ')}</small></div>${trkStepper('destroyed', -1, R.destroyed || 0, 0, Math.min(beasts, R.cards))}</div>`
    : '';
  const opts = (sel: number): string =>
    '<option value="-1">Choose…</option>' +
    t.seats.map((p, i) => `<option value="${i}" ${sel === i ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
  const lootCard = o.loot
    ? `<div class="card-box stack" style="gap:10px"><div class="brow">${mini({ kind: 'loot' })}<div class="grow">Loot alliances<small>+20 each to both pirates if both make their bids</small></div>
      ${R.loot.length < 2 ? '<button class="sbtn" data-act="trkLootAdd" aria-label="Add loot alliance">+</button>' : ''}</div>
    ${R.loot
      .map(
        (
          a,
          k,
        ) => `<div class="row${ui.still ? '' : ' pop'}" style="gap:8px;flex-wrap:wrap"><div class="grow stack" style="gap:4px;min-width:120px"><label class="label" for="tloot-from-${k}">Played by</label><select id="tloot-from-${k}" data-tloot="${k}" data-f="from">${opts(a.from)}</select></div>
      <div class="grow stack" style="gap:4px;min-width:120px"><label class="label" for="tloot-to-${k}">Taken by</label><select id="tloot-to-${k}" data-tloot="${k}" data-f="to">${opts(a.to)}</select></div>
      <button class="icon-btn" data-act="trkLootRm" data-k="${k}" aria-label="Remove loot alliance" style="align-self:flex-end">${ICON.x}</button></div>`,
      )
      .join('')}</div>`
    : '';
  return sheet({
    name: { title: 'tkd-title', info: 'tkd-info' },
    modal: true,
    inner: 'trk-detail',
    settled: ui.still,
    body: `<div><h2 id="tkd-title">Round extras</h2><p id="tkd-info" class="muted">Tricks nobody won, and Loot alliances.</p></div>
    <div class="extras stack">${beastCard}${lootCard}</div>${DONE}`,
  });
}
export function trackScreen(): string {
  const t = trkNow();
  return t.phase === 'bid' && t.edit == null ? trkBidView(t) : trkTricksView(t);
}

export function trkCancelSheet(failed = false): string {
  return sheet({
    name: { title: 'tk-title', info: 'tk-info' },
    modal: true,
    body: `<h2 id="tk-title">${failed ? 'Could not discard game' : 'Cancel this game?'}</h2>
    <p id="tk-info">${failed ? 'The saved game changed or storage is unavailable. Reload before editing to avoid overwriting another scoresheet.' : 'Only the scores and progress in this unfinished game will be lost. Your other games and records will stay saved.'}</p>
    <button class="btn ghost" data-act="closeSheet">${failed ? 'Close' : 'Keep scoring'}</button>
    ${failed ? '' : '<button class="btn red" data-act="trkDiscard">Discard game</button>'}`,
  });
}

export function trkResultsSheet(): string {
  const t = trkNow(),
    R = trkRound(t),
    n = t.seats.length,
    before = fill(n, 0);
  t.log.forEach((X, r) => {
    if (X.done && r < t.cur) for (let i = 0; i < n; i++) before[i] += scored(t.cfg, X, i)?.total ?? 0;
  });
  // The sheet opens on a round that has been checked: every seat has a score. Without one there is no sheet.
  const sc: Score[] = [];
  for (let i = 0; i < n; i++) {
    const s = scored(t.cfg, R, i);
    if (!s) return '';
    sc.push(s);
  }
  const hits = sc.filter((s) => s.hit).length;
  const after = before.map((b, i) => b + sc[i].total),
    top = (): number => after.indexOf(Math.max(...after));
  const tone = hits === n ? 'good' : hits * 2 >= n ? 'mid' : 'bad';
  const title =
    hits === n ? 'Perfect round!' : hits === 0 ? 'Rough seas!' : hits * 2 >= n ? 'Well sailed!' : 'Choppy waters';
  const leadBefore = before.indexOf(Math.max(...before)),
    leadNow = top();
  const leadMsg =
    t.cur > 0 && leadBefore !== leadNow
      ? `${esc(t.seats[leadNow].name)} takes the lead!`
      : `${esc(t.seats[leadNow].name)} leads with ${after[leadNow]}`;
  const rows = t.seats
    .map((p, i) => {
      const s = sc[i],
        st = s.hit ? trkStreak(t, i) + 1 : 0;
      const lab = s.kind === 'hit' ? 'Bid made' : s.kind === 'glance' ? 'Glancing blow' : `Off by ${s.diff}`;
      const extra = [s.bonus ? `bonus +${s.bonus}` : '', s.wager ? `bet ${sgn(s.wager)}` : '']
        .filter(Boolean)
        .join(' · ');
      return `<div class="res pop" style="animation-delay:${i * 70}ms">${avatar(p, 'sm')}<div class="grow"><div class="row" style="gap:6px"><b class="pname" style="font-size:15px">${trackedName(t, i)}</b>${flame(st)}</div>
      <small class="muted" style="display:block;font-size:12px">${lab} · bid ${R.bids[i]}, won ${R.tricks[i]}${extra ? ' · ' + extra : ''}</small></div>
      <span class="pts ${toneOf(s.total)}" data-count="${s.total}">0</span></div>`;
    })
    .join('');
  const last = t.cur === t.schedule.length - 1;
  return sheet({
    name: 'Round results',
    tone,
    body: `<div class="row">${mascot(tone === 'bad' ? 'sad' : 'happy', 'sm ' + (tone === 'bad' ? 'droop' : 'jump'))}<div class="grow"><h2 class="title">${title}</h2><p style="font-size:15px">${hits} of ${n} made their bid · ${leadMsg}</p></div></div>
    <div class="stack" style="gap:8px">${rows}</div>
    <button class="btn ${tone === 'bad' ? 'red' : tone === 'mid' ? 'gold' : ''} wake late" data-act="trkNext">${last ? 'See final scores' : 'Next round'}</button>
    <button class="btn ghost" data-act="closeSheet">Fix something</button>`,
  });
}
