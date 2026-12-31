/* The home of a game: one layout for Skull King, Ocho and Castle Combo, so that the same thing is in the
   same place, looks the same and does the same wherever a player is. A game brings its name, its art, its
   colour, its ways to play and its rules; everything around them is here.

   A wide window has who and what is open on the left (the name, the way back in, the stats, how to
   play) and the game on the right (its cards, and "Play"). A phone reads it in one column: the name, the
   way back in, the cards, "Play", the rules, the stats. The order is the stylesheet's (game-home.css).

   Nothing here decides anything about a game. It draws what a page hands it, and says what was pressed. */
import { useEffect, useId, useRef } from 'react';
import type { FormEvent, ReactNode, RefObject } from 'react';
import type { Me } from '../protocol/generated';
import { AT } from '../router/addresses';
import { LegacyIcon, Player } from '../skullking/parts';
import { Sound } from '../sound/sound';
import { prefs } from '../tableview/state';
import { IconKey } from './art';
import type { KeyTone } from './art';
import { DOOR } from './doors';
import type { Game } from './doors';
import { Link, useTitle } from './Frame';
import { Icon } from './icons';
import type { IconName } from './icons';

/* ---------- the bar ---------- */

/** The bar of a game's pages: the way back, the sound settings, the player. */
export function Bar({ to, label, onBack, me }: { to: string; label: string; onBack?: () => void; me?: Me | null }) {
  return (
    <header className="gh-bar">
      <Link to={to} className="go-text-link gh-back" onFollow={onBack}>
        <Icon name="chevronLeft" />
        {label}
      </Link>
      <div className="gh-bar-right">
        {/* The sound settings are one of the renderer's sheets: `data-act` is how it is asked for one. */}
        <button type="button" className="icon-btn gh-sound" data-act="soundSheet" aria-label="Sound settings">
          <LegacyIcon icon={prefs.muted ? 'mute' : 'sound'} />
        </button>
        {me && <Player me={me} />}
      </div>
    </header>
  );
}

/* ---------- when the game is not there ---------- */

/** What is said when a game can't be reached, whether that is its server or its code. */
export const unreached = (name: string): { title: string; text: string; action: string } => ({
  title: `${name} can’t be reached right now.`,
  text: 'The page keeps trying. If you have a seat, it is kept.',
  action: 'Try again',
});

/** Something the player has to do before the game goes on here, in the page's place. */
export function Notice(props: { tab: string; title: string; text: string; action: string; onAct: () => void }) {
  useTitle(props.tab);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    button.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div className="gh-page">
      <Bar to={AT.games} label="Games" />
      <main className="gh-notice">
        <div role="alert">
          <h1>{props.title}</h1>
          <p>{props.text}</p>
        </div>
        <button type="button" className="btn" ref={button} onClick={props.onAct}>
          {props.action}
        </button>
      </main>
    </div>
  );
}

/* ---------- the left side ---------- */

/** Why the player is here and not at a table. It comes into sight by itself. */
export function HomeNote({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  // On the way back to the home the browser scrolls it to where it was left, once it is drawn.
  useEffect(() => {
    // jsdom draws nothing, so it has no such method.
    const frame = requestAnimationFrame(() => box.current?.scrollIntoView?.({ block: 'center' }));
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <div ref={box} className="gh-note" role="status">
      {children}
    </div>
  );
}

export interface JumpRowProps {
  /** What kind of game it is, how far it got and who is in it: "Solo · round 4 of 10 · 3 bots". */
  line: string;
  to: string;
  onFollow?: () => void;
  title?: string;
  /** What can be done with this game besides going on: a button at the end of the row. */
  children?: ReactNode;
}

/** The way back into a game that is not over. The whole row is the link. */
export function JumpRow({ line, to, onFollow, title = 'Jump back in', children }: JumpRowProps) {
  const id = useId();
  return (
    <section className="gh-jump" aria-labelledby={id}>
      <Icon name="rotate" />
      <div className="gh-jump-text">
        <h2 id={id}>{title}</h2>
        <span>{line}</span>
      </div>
      {children}
      <Link to={to} className="gh-jump-go" onFollow={onFollow}>
        <span className="go-sr">Continue</span>
        <Icon name="chevronRight" />
      </Link>
    </section>
  );
}

/** A small round button with a bin: the game of this row is dropped. The page asks before it is. */
export function DropButton(props: {
  label: string;
  onDrop?: () => void;
  /** One of the renderer's own actions, for a game that is the renderer's. */
  act?: string;
  field?: RefObject<HTMLButtonElement | null>;
}) {
  return (
    <button
      type="button"
      ref={props.field}
      className="gh-drop"
      aria-label={props.label}
      title={props.label}
      aria-haspopup="dialog"
      data-act={props.act}
      onClick={props.onDrop}
    >
      <Icon name="trash" />
    </button>
  );
}

/** The player's own numbers. The page shows them once there are any. */
export function Stats({ from }: { from: [label: string, value: ReactNode][] }) {
  const id = useId();
  return (
    <section className="gh-stats" aria-labelledby={id}>
      <h2 id={id}>Your stats</h2>
      <dl data-many={from.length > 3 || undefined}>
        {from.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export interface RulesLink {
  label: string;
  /** Where the rules are. Without it they are one of the renderer's sheets, which `act` asks for. */
  to?: string;
  act?: string;
}

function Rules({ steps, rules }: { steps: ReactNode[]; rules: RulesLink }) {
  const id = useId();
  const inside = (
    <>
      <Icon name="book" />
      <span>{rules.label}</span>
      <Icon name="chevronRight" />
    </>
  );
  return (
    <section className="gh-how" aria-labelledby={id}>
      <h2 id={id} className="wide-only">
        How to play
      </h2>
      <ol className="wide-only">
        {steps.map((step, i) => (
          <li key={i}>{step}</li>
        ))}
      </ol>
      {rules.to ? (
        <Link to={rules.to} className="gh-rules">
          {inside}
        </Link>
      ) : (
        <button type="button" className="gh-rules" data-act={rules.act} aria-haspopup="dialog">
          {inside}
        </button>
      )}
    </section>
  );
}

/* ---------- the page ---------- */

export interface GameHomeProps {
  game: Game;
  me: Me | null;
  /** Why the player is here and not at a table (`HomeNote`). */
  note?: ReactNode;
  /** The ways back into a game that is not over (`JumpRow`). */
  jump?: ReactNode;
  /** The player's own numbers (`Stats`). */
  stats?: ReactNode;
  /** The game in three lines, and where all of its rules are. */
  steps: ReactNode[];
  rules: RulesLink;
  /** The server can't be reached: what still works, if anything does, and trying again now. */
  down: { still?: string; onAgain: () => void } | null;
  /** A question or a sheet is up over the page: it takes no input. */
  behind: boolean;
  /** The ways to play: `Choice` cards (src/skullking/parts.tsx), Solo first, and `WayLink`. */
  children: ReactNode;
}

export function GameHome({ game, me, note, jump, stats, steps, rules, down, behind, children }: GameHomeProps) {
  const door = DOOR[game];
  const title = useTitle(`GameOn · ${door.name}`);
  const id = useId();
  return (
    <div className="gh-page gh-home" data-game={game} inert={behind}>
      <Bar to={AT.games} label="Games" me={me} />
      <main className="gh-body">
        <div className="gh-side">
          <div className="gh-name">
            {door.mark}
            <h1 className="logo" tabIndex={-1} ref={title}>
              {door.logo}
            </h1>
            <p>{door.line}</p>
          </div>
          {note}
          {jump}
          {stats}
          <Rules steps={steps} rules={rules} />
        </div>
        <div className="gh-felt">{door.fan}</div>
        <section className="gh-play" aria-labelledby={id}>
          <h2 id={id}>Play</h2>
          {down && (
            <div className="gh-down" role="alert">
              <p>
                {unreached(door.name).title}
                {down.still && <span> {down.still}</span>}
              </p>
              <button type="button" className="btn ghost" onClick={down.onAgain}>
                {unreached(door.name).action}
              </button>
            </div>
          )}
          <ul className="gh-ways">{children}</ul>
        </section>
      </main>
    </div>
  );
}

/* ---------- what the ways to play are made of ---------- */

/** A way to play that has a page of its own: a card like the two that open, and it leads there. */
export function WayLink(props: { name: string; icon: IconName; line: string; to: string; children?: ReactNode }) {
  return (
    <li className="sk-choice gh-way-link">
      <span onClickCapture={() => Sound.play('tap')}>
        <Link to={props.to} className="sk-way">
          <IconKey icon={props.icon} tone="blue" />
          <span className="sk-way-text">
            <b>{props.name}</b>
            <span>{props.line}</span>
          </span>
          <span className="sk-way-go">
            <Icon name="chevronRight" />
          </span>
        </Link>
      </span>
      {props.children}
    </li>
  );
}

/** Why the server said no, on the card it was asked from. */
export function Refused({ children }: { children: ReactNode }) {
  return (
    <p className="alert gh-refused" role="alert">
      {children}
    </p>
  );
}

/** One number out of a few, as a row of pills. `only` is the one that can be had, when there is no choice. */
export function Numbers(props: {
  label: string;
  from: number[];
  value: number;
  only?: number;
  onPick: (n: number) => void;
}) {
  const id = useId();
  return (
    <div className="gh-field">
      <span className="gh-label" id={id}>
        {props.label}
      </span>
      <span
        className="gh-numbers"
        role="group"
        aria-labelledby={id}
        // From six on they take a line of their own on a phone.
        data-many={props.from.length > 5 || undefined}
      >
        {props.from.map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={n === props.value}
            disabled={props.only !== undefined && n !== props.only}
            onClick={() => props.onPick(n)}
          >
            {n}
          </button>
        ))}
      </span>
    </div>
  );
}

/** One of a few words, in the browser's own list. A wide window has its label in the pill. */
export function Pick<T extends string>(props: {
  label: string;
  /** What it is about, below the label where that is on screen. */
  line?: string;
  from: readonly (readonly [T, string])[];
  value: T;
  onPick: (value: T) => void;
}) {
  return (
    <label className="gh-pick">
      <span className="gh-pick-name">
        {props.label}
        {props.line && <small> {props.line}</small>}
      </span>
      <select
        value={props.value}
        onChange={(e) => {
          const picked = props.from[e.target.selectedIndex];
          if (picked) props.onPick(picked[0]);
        }}
      >
        {props.from.map(([value, name]) => (
          <option key={value} value={value}>
            {name}
          </option>
        ))}
      </select>
      <Icon name="chevronDown" />
    </label>
  );
}

/** One of two or more answers, with a line on what it means. */
export function ChoiceButton(props: { label: string; sub?: string; on: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      className={props.on ? 'oc-choice oc-on' : 'oc-choice'}
      aria-pressed={props.on}
      onClick={props.onPick}
    >
      <b>{props.label}</b>
      {props.sub && <small>{props.sub}</small>}
    </button>
  );
}

/** What starts a game or opens a table: the last thing on its card. */
export function StartButton(props: { children: ReactNode; ready: boolean; busy: boolean; onStart: () => void }) {
  return (
    <button
      type="button"
      className="btn gh-start"
      disabled={!props.ready}
      aria-disabled={props.busy || undefined}
      onClick={props.onStart}
    >
      {props.children}
    </button>
  );
}

/** An open table: whose it is, what is played there, and sitting down. */
export interface OpenRow {
  id: string;
  /** The host's name, which another player typed: text, cut at its own end where it is too long. */
  host: ReactNode;
  line: string;
  /** Null while the row is there and cannot be followed. */
  onJoin: (() => void) | null;
}

/** The open tables, or what there is to say in their place. */
export function OpenTables(props: {
  rows: OpenRow[];
  load: 'loading' | 'failed' | 'ready';
  tone: KeyTone;
  to: string;
  onAgain: () => void;
}) {
  const id = useId();
  const inside = (row: OpenRow): ReactNode => (
    <>
      <IconKey icon="users" tone={props.tone} />
      <span className="sk-way-text">
        <b>{row.host}’s table</b>
        <span>{row.line}</span>
      </span>
      <span className="pill green">Join</span>
      <span className="sk-way-go">
        <Icon name="chevronRight" />
      </span>
    </>
  );
  return (
    <li className="gh-part">
      <h3 id={id}>Open tables</h3>
      {props.rows.length > 0 ? (
        <ul className="gh-tables" aria-labelledby={id}>
          {props.rows.map((row) =>
            row.onJoin ? (
              <li key={row.id} onClickCapture={() => Sound.play('tap')}>
                <Link to={props.to} className="sk-opt" onFollow={row.onJoin}>
                  {inside(row)}
                </Link>
              </li>
            ) : (
              <li key={row.id}>
                <div className="sk-opt" aria-disabled="true">
                  {inside(row)}
                </div>
              </li>
            ),
          )}
        </ul>
      ) : props.load === 'loading' ? (
        <div className="gh-tables-wait" role="status" aria-label="Looking for open tables">
          <span></span>
        </div>
      ) : props.load === 'failed' ? (
        <div className="gh-tables-note">
          <p>The open tables could not be loaded.</p>
          <button type="button" className="btn ghost" onClick={props.onAgain}>
            Try again
          </button>
        </div>
      ) : (
        <p className="gh-tables-note">No open tables right now. Open one and others can sit down.</p>
      )}
    </li>
  );
}

/** A code as it can be typed. Whether a table has it is the server's to say. */
const CODE = /^[A-Z0-9]{6}$/;

/** Joining a table by its code. */
export function JoinCode(props: {
  code: string;
  onCode: (code: string) => void;
  field: RefObject<HTMLInputElement | null>;
  ready: boolean;
  busy: boolean;
  onJoin: (code: string) => void;
}) {
  const id = useId();
  const typed = props.code.trim().toUpperCase();
  const join = (e: FormEvent): void => {
    e.preventDefault();
    if (CODE.test(typed)) props.onJoin(typed);
  };
  return (
    <li className="gh-part">
      <h3 id={id}>Join with a code</h3>
      <form className="gh-code" onSubmit={join}>
        <input
          ref={props.field}
          name="code"
          aria-labelledby={id}
          value={props.code}
          maxLength={6}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          placeholder="CODE"
          onChange={(e) => props.onCode(e.target.value)}
        />
        <button
          type="submit"
          className="btn ghost"
          disabled={!props.ready || !CODE.test(typed)}
          aria-disabled={props.busy || undefined}
        >
          Join
        </button>
      </form>
    </li>
  );
}
