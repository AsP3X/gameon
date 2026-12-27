/* The castle game's home, as the frames `Castle-Home` and `Castle-Phone-Home` draw it: the name, the
   way back into a game that is running, the player's record and the rules in three lines on the left,
   the cards and the two ways to play on the right. A phone reads the same in one column.

   Every number here is the server's (`castle.home`), and so are the open tables. The page asks for a
   seat and goes to the table's address when it has one; what is there is the server's to say. One
   account has one seat: before it takes another, the page asks what becomes of the one it has. */
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { CastleFan } from '../gameon/art';
import { Link, useTitle, useWide } from '../gameon/Frame';
import type { Go, Who } from '../gameon/Frame';
import { Icon } from '../gameon/icons';
import { Jump } from '../gameon/Resume';
import type { Resume } from '../gameon/Resume';
import { ChoiceButton } from '../ocho/Ocho';
import type { Me } from '../protocol/generated';
import type { Level } from '../protocol/generated/castle';
import { AT } from '../router/addresses';
import { Choice, LegacyIcon, Option, Player } from '../skullking/parts';
import { Sound } from '../sound/sound';
import { prefs } from '../tableview/state';
import type { CastleClient, CastleState } from './client';
import { GAME, MESSENGER } from './names';
import { HomeNote } from './States';
import type { Note } from './States';
import type { Intent } from './wire';

const TURNS = 9;
const BOTS = [1, 2, 3, 4];
const SEATS = [2, 3, 4, 5];
const LEVELS: [Level, string][] = [
  ['easy', 'Easy'],
  ['normal', 'Normal'],
  ['hard', 'Hard'],
];
/** A code as it can be typed. Whether a table has it is the server's to say. */
const CODE = /^[A-Z0-9]{6}$/;
const count = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

/* ---------- the bar ---------- */

/** The bar of the game's pages: the way back, the sound settings, the player. */
export function Bar({ to, label, onBack, me }: { to: string; label: string; onBack?: () => void; me?: Me | null }) {
  return (
    <header className="ch-bar">
      <Link to={to} className="go-text-link ch-back" onFollow={onBack}>
        <Icon name="chevronLeft" />
        {label}
      </Link>
      <div className="ch-bar-right">
        {/* The sound settings are one of the renderer's sheets: `data-act` is how it is asked for one. */}
        <button type="button" className="icon-btn ch-sound" data-act="soundSheet" aria-label="Sound settings">
          <LegacyIcon icon={prefs.muted ? 'mute' : 'sound'} />
        </button>
        {me && <Player me={me} />}
      </div>
    </header>
  );
}

/* ---------- the seat the player has ---------- */

/** What kind of seat this account has: at a game that runs, at one that is over, at a table that waits, or none. */
type Seat = 'solo' | 'online' | 'waiting' | 'over' | null;

function seatOf({ seated, home, lobby, view, table }: CastleState): Seat {
  // Newer than the last `castle.home`, which may still speak of a game that ran.
  if (seated === false) return null;
  if (view && table) return view.phase === 'over' ? 'over' : table.solo ? 'solo' : 'online';
  if (lobby) return 'waiting';
  return home?.running ? (home.running.solo ? 'solo' : 'online') : null;
}

const turnLine = (solo: boolean, turn: number, bots: number, people: number): string =>
  `${solo ? 'Solo' : 'Online'} · turn ${turn} of ${TURNS} · ${
    solo ? count(bots, 'bot') : count(people, 'player') + (bots ? ` and ${count(bots, 'bot')}` : '')
  }`;

/**
 * The way back to that seat. The view the page holds is newer than the server's last `castle.home`,
 * which is not sent again when a game starts. A game that is over is nothing to come back to.
 */
function resumeOf({ seated, home, lobby, view, table }: CastleState): Resume | null {
  const to = AT.castleTable;
  // Newer than the last `castle.home`, which may still speak of a game that ran.
  if (seated === false) return null;
  if (view && table) {
    if (view.phase === 'over') return null;
    const bots = table.players.filter((player) => player.bot).length,
      placed = view.seats[view.you]?.castle.length ?? 0;
    return { to, line: turnLine(table.solo, Math.min(TURNS, placed + 1), bots, table.players.length - bots) };
  }
  if (lobby) return { to, line: `Waiting to start · ${lobby.members.length} of ${lobby.seats} seats` };
  const running = home?.running;
  return running ? { to, line: turnLine(running.solo, running.turn, running.bots, running.people) } : null;
}

/**
 * The question before a seat is given up. It takes the keyboard while it is up, on the answer that
 * loses nothing, and Escape is that answer. The page behind it has to be inert. It looks like the
 * table's own question (Leave.tsx), in the colours of the page's theme.
 */
export function SeatAsk(props: {
  title: string;
  text: string;
  keep: string;
  give: string;
  onKeep: () => void;
  onGive: () => void;
}) {
  const ids = useId();
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    keep.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div
      className="ch-ask"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={`${ids}-title`}
      aria-describedby={`${ids}-text`}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        // A dialog this one stands in would close too.
        e.preventDefault();
        e.stopPropagation();
        props.onKeep();
      }}
    >
      <div className="ch-ask-box">
        <h2 id={`${ids}-title`}>{props.title}</h2>
        <p id={`${ids}-text`}>{props.text}</p>
        <button
          type="button"
          ref={keep}
          className="ch-ask-keep"
          onClick={() => {
            Sound.play('tap');
            props.onKeep();
          }}
        >
          {props.keep}
        </button>
        <button
          type="button"
          className="ch-ask-give"
          onClick={() => {
            Sound.play('tap');
            props.onGive();
          }}
        >
          {props.give}
        </button>
      </div>
    </div>
  );
}

const REFUSED: Record<string, string> = { NOT_FOUND: 'That table is gone.', LOBBY_FULL: 'That table is full.' };

/** Said after a refusal, when the old seat went before it: the player has neither now. */
const LOST: Record<NonNullable<Seat>, string> = {
  solo: ' Your old game is ended as well.',
  online: ' Your old seat is given up as well.',
  waiting: ' Your old seat is given up as well.',
  over: '',
};

export interface Sitting {
  /** Ask for a seat. When there is one already, the player is asked first what becomes of it. */
  take: (intent: Intent) => void;
  /** The server is being asked. What was pressed keeps the keyboard, so it is `aria-disabled` then. */
  busy: boolean;
  /** Why the last wish was refused. `gone` when its table went or filled up: a list that had it is old. */
  refused: { intent: Intent; text: string; gone: boolean } | null;
  /** Drop the refusal, and the question that was not answered: the player keeps the seat. */
  forget: () => void;
  /** The question, while it is up. What it stands over has to be inert. */
  ask: ReactNode;
}

/**
 * Sitting down at the castle game, from its home or from the open games: one account has one seat, so
 * the one there is has to be given up first, and not without a word. With the seat the page goes to
 * the table's address.
 */
export function useSitting(castle: CastleClient, go: Go): Sitting {
  const state = useSyncExternalStore(castle.subscribe, castle.getState),
    seat = seatOf(state);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<Sitting['refused']>(null);
  /** The wish that waits for the player's answer about the seat they have. */
  const [asking, setAsking] = useState<Intent | null>(null);

  // Nothing follows a player who went to another page while the server was asked.
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  // The keyboard goes back to what was pressed when the question has its answer.
  const pressed = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (asking) return;
    pressed.current?.focus({ preventScroll: true });
    pressed.current = null;
  }, [asking]);

  /** `giveUp` is the seat that goes first, if there is one. */
  const sit = async (intent: Intent, giveUp: Seat): Promise<void> => {
    setBusy(true);
    setRefused(null);
    const left = giveUp !== null ? await castle.send({ t: 'castle.leave' }) : null;
    // A seat that is gone already is as good as given up.
    const r = left && !left.ok && left.code !== 'NOT_SEATED' ? left : await castle.send(intent);
    // Whoever opens a table or sits down at one is ready to play, as at Ocho.
    if (r.ok && intent.t !== 'castle.solo') void castle.send({ t: 'castle.ready', ready: true });
    setBusy(false);
    if (!r.ok) {
      const why = REFUSED[r.code] ?? r.message;
      setRefused({
        intent,
        text: left?.ok && giveUp !== null ? why + LOST[giveUp] : why,
        gone: Object.hasOwn(REFUSED, r.code),
      });
    } else if (here.current) go(AT.castleTable);
  };
  const take = (intent: Intent): void => {
    // Until the server has said whether there is a seat, nothing can be asked about it.
    if (busy || state.link !== 'online' || state.seated === null) return;
    Sound.play('tap');
    // The code of the table the player sits at leads back to it. Nothing is left for that.
    const own = seat === 'waiting' ? state.lobby?.code : seat === 'online' ? state.table?.code : null;
    if (intent.t === 'castle.join' && intent.code === own) {
      go(AT.castleTable);
      return;
    }
    // A game that is over has nothing left to lose: its seat is given up without a word.
    if (seat === null || seat === 'over') {
      void sit(intent, seat);
      return;
    }
    pressed.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setAsking(intent);
  };

  const answer = {
    onKeep: () => setAsking(null),
    onGive: () => {
      setAsking(null);
      if (asking) void sit(asking, seat);
    },
  };
  const ask = !asking ? null : seat === 'solo' ? (
    <SeatAsk
      title="End the game you have running?"
      text="It ends without a result."
      keep="Keep it"
      give="End it"
      {...answer}
    />
  ) : seat === null ? (
    // It went while the question was up: there is nothing left to give for the new one.
    <SeatAsk
      title="Your seat is gone"
      text="You have nothing to give up any more."
      keep="Cancel"
      give="Go on"
      {...answer}
    />
  ) : seat === 'over' ? (
    <SeatAsk
      title="Your game is over"
      text="It ended just now. Give up your seat and you leave its result behind."
      keep="Keep my seat"
      give="Give up my seat"
      {...answer}
    />
  ) : (
    <SeatAsk
      title="You have a seat at a table"
      text={
        seat === 'waiting'
          ? 'You can sit at one table at a time.'
          : 'Give it up and a bot plays on for you, and you get no result.'
      }
      keep="Keep my seat"
      give="Give up my seat"
      {...answer}
    />
  );
  const forget = (): void => {
    setRefused(null);
    setAsking(null);
  };
  return { take, busy, refused, forget, ask };
}

/* ---------- pieces ---------- */

/** One number out of a few, as a row of pills. */
function Numbers(props: { label: string; from: number[]; value: number; onPick: (n: number) => void }) {
  const id = useId();
  return (
    <div className="ch-field">
      <span className="ch-label" id={id}>
        {props.label}
      </span>
      <span className="ch-numbers" role="group" aria-labelledby={id}>
        {props.from.map((n) => (
          <button key={n} type="button" aria-pressed={n === props.value} onClick={() => props.onPick(n)}>
            {n}
          </button>
        ))}
      </span>
    </div>
  );
}

function Refused({ children }: { children: ReactNode }) {
  return (
    <p className="alert ch-refused" role="alert">
      {children}
    </p>
  );
}

/* ---------- the page ---------- */

export interface HomeProps {
  castle: CastleClient;
  who: Who;
  go: Go;
  /** A code to fill in. Empty when the player is here to open a table, and null when neither. */
  invite: string | null;
  /** The server cannot be reached: try now. */
  onAgain: () => void;
  /** Why the player is here and not at a table. */
  note?: Note | null;
}

type Way = 'solo' | 'online';

export function Home({ castle, who, go, invite, onAgain, note = null }: HomeProps) {
  const title = useTitle(`GameOn · ${GAME.name}`);
  const wide = useWide();
  const state = useSyncExternalStore(castle.subscribe, castle.getState);
  /** The way that is open. One at a time: opening the other closes this one. */
  const [open, setOpen] = useState<Way | null>(invite === null ? 'solo' : 'online');
  const [bots, setBots] = useState(3);
  const [level, setLevel] = useState<Level>('normal');
  const [seats, setSeats] = useState(4);
  const [listed, setListed] = useState(true);
  const [code, setCode] = useState(invite ?? '');
  const { take, busy, refused, forget, ask } = useSitting(castle, go);
  const [load, setLoad] = useState<'loading' | 'failed' | 'ready'>('loading');
  const [round, setRound] = useState(0);
  const codeField = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLHeadingElement>(null);

  const me = who.is === 'player' ? who.me : null,
    down = who.is === 'unknown' || state.link === 'offline',
    ready = me != null && state.link === 'online' && state.seated !== null,
    resume = resumeOf(state),
    record = state.home?.record ?? null,
    /** The card the refused wish was made on. */
    refusedOn: Way | null = refused && (refused.intent.t === 'castle.solo' ? 'solo' : 'online');

  useEffect(() => {
    if (invite) codeField.current?.focus();
    else if (invite === '') {
      opener.current?.focus({ preventScroll: true });
      // What opens a table is the last thing on the card: the whole of it has to be in sight.
      opener.current?.scrollIntoView?.({ block: 'center' });
    }
  }, [invite]);

  // The open tables are asked for when their card is open and there is a connection, and again each
  // time it comes back: nothing pushes changes to them.
  const listing = open === 'online' && ready;
  useEffect(() => {
    if (!listing) return;
    let stale = false;
    void castle.send({ t: 'castle.tables' }).then((r) => {
      if (!stale) setLoad(r.ok ? 'ready' : 'failed');
    });
    return () => {
      stale = true;
    };
  }, [castle, listing, round]);
  const listAgain = (): void => {
    setLoad('loading');
    setRound((n) => n + 1);
  };

  // The table went or filled up: the list is read again.
  useEffect(() => {
    if (refused?.gone) listAgain();
  }, [refused]);
  const toggle = (way: Way) => (): void => {
    if (way === 'online' && open !== 'online') setLoad('loading');
    forget();
    setOpen(open === way ? null : way);
  };

  const typed = code.trim().toUpperCase();
  const join = (e: FormEvent): void => {
    e.preventDefault();
    if (CODE.test(typed)) take({ t: 'castle.join', code: typed });
  };
  // A player's own table is on the server's list too. It is not one to join.
  const tables = (state.tables ?? []).filter((table) => table.seated < table.seats && table.id !== state.lobby?.id);

  return (
    <>
      <div className="ch-page ch-home" inert={ask != null}>
        <Bar to={AT.games} label="Games" me={me} />
        <main className="ch-body">
          <div className="ch-side">
            <div className="ch-name">
              <h1 className="logo" tabIndex={-1} ref={title}>
                {GAME.first} <span>{GAME.second}</span>
              </h1>
              <p>{GAME.line}</p>
            </div>
            {note && <HomeNote note={note} />}
            {resume && <Jump resume={resume} game={GAME.name} home />}
            {record && (
              <section className="ch-record" aria-labelledby="ch-record-title">
                <h2 id="ch-record-title">Your castles</h2>
                <dl>
                  <div>
                    <dt>Games</dt>
                    <dd>{record.games}</dd>
                  </div>
                  <div>
                    <dt>Wins</dt>
                    <dd>{record.wins}</dd>
                  </div>
                  <div>
                    <dt>Best castle</dt>
                    <dd>{record.best}</dd>
                  </div>
                </dl>
              </section>
            )}
            <section className="ch-how" aria-labelledby="ch-how-title">
              <h2 id="ch-how-title" className="wide-only">
                How to play
              </h2>
              <ol className="wide-only">
                <li>Take a card from the {MESSENGER}&rsquo;s row, and pay its price.</li>
                <li>Set it beside a card you have. Its effect happens at once.</li>
                <li>After nine turns, every card in your castle scores.</li>
              </ol>
              <Link to={AT.castleRules} className="ch-rules">
                <Icon name="book" />
                <span>Rules and all the cards</span>
                <Icon name="chevronRight" />
              </Link>
            </section>
          </div>
          <div className="ch-felt">
            <CastleFan />
          </div>
          <section className="ch-play" aria-labelledby="ch-play-title">
            <h2 id="ch-play-title">Play</h2>
            {down && (
              <div className="ch-down" role="alert">
                <p>{GAME.name} can&rsquo;t be reached right now.</p>
                <button type="button" className="btn ghost" onClick={onAgain}>
                  Try again
                </button>
              </div>
            )}
            <ul className="ch-ways">
              <Choice
                id="ch-solo"
                name="Solo"
                icon="user"
                tone="green"
                line="Against 1 to 4 bots"
                open={open === 'solo'}
                onToggle={toggle('solo')}
                dim={down}
              >
                <li className="ch-solo">
                  <Numbers label="Bots" from={BOTS} value={bots} onPick={setBots} />
                  <label className="ch-skill">
                    <span className="ch-skill-name">Bot skill:</span>
                    <select value={level} onChange={(e) => setLevel(LEVELS[e.target.selectedIndex]?.[0] ?? 'normal')}>
                      {LEVELS.map(([value, name]) => (
                        <option key={value} value={value}>
                          {name}
                        </option>
                      ))}
                    </select>
                    <Icon name="chevronDown" />
                  </label>
                  {refusedOn === 'solo' && <Refused>{refused?.text}</Refused>}
                  <button
                    type="button"
                    className="btn ch-start"
                    disabled={!ready}
                    aria-disabled={busy || undefined}
                    onClick={() => take({ t: 'castle.solo', bots, level })}
                  >
                    {wide ? 'Start' : `Start with ${count(bots, 'bot')}`}
                  </button>
                </li>
              </Choice>
              <Choice
                id="ch-online"
                name="Online"
                icon="users"
                tone="purple"
                line="Open tables, or a friend’s code"
                open={open === 'online'}
                onToggle={toggle('online')}
                dim={down}
              >
                {refusedOn === 'online' && (
                  <li>
                    <Refused>{refused?.text}</Refused>
                  </li>
                )}
                <li className="ch-part">
                  <h3 id="ch-tables-title">Open tables</h3>
                  {tables.length > 0 ? (
                    <ul className="ch-tables" aria-labelledby="ch-tables-title">
                      {tables.map((table) => (
                        <Option
                          key={table.id}
                          name={`${table.hostName}’s table`}
                          icon="users"
                          tone="purple"
                          line={`${table.seated} of ${table.seats} seats`}
                          to={ready ? AT.castleTable : undefined}
                          onFollow={() => take({ t: 'castle.joinOpen', table: table.id })}
                          pill={<span className="pill green">Join</span>}
                        />
                      ))}
                    </ul>
                  ) : load === 'loading' ? (
                    <div className="ch-tables-wait" role="status" aria-label="Looking for open tables">
                      <span></span>
                    </div>
                  ) : load === 'failed' ? (
                    <div className="ch-tables-note">
                      <p>The open tables could not be loaded.</p>
                      <button type="button" className="btn ghost" onClick={listAgain}>
                        Try again
                      </button>
                    </div>
                  ) : (
                    <p className="ch-tables-note">No open tables right now. Open one and others can sit down.</p>
                  )}
                </li>
                <li className="ch-part">
                  <h3 id="ch-code-title">Join with a code</h3>
                  <form className="ch-code" onSubmit={join}>
                    <input
                      ref={codeField}
                      name="code"
                      aria-labelledby="ch-code-title"
                      value={code}
                      maxLength={6}
                      autoCapitalize="characters"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="CODE"
                      onChange={(e) => setCode(e.target.value)}
                    />
                    <button
                      type="submit"
                      className="btn ghost"
                      disabled={!ready || !CODE.test(typed)}
                      aria-disabled={busy || undefined}
                    >
                      Join
                    </button>
                  </form>
                </li>
                <li className="ch-part">
                  <h3 tabIndex={-1} ref={opener}>
                    Open a table
                  </h3>
                  <Numbers label="Seats" from={SEATS} value={seats} onPick={setSeats} />
                  <div className="oc-choices" role="group" aria-label="Who can join">
                    <ChoiceButton label="Open" sub="Anyone can sit down" on={listed} onPick={() => setListed(true)} />
                    <ChoiceButton label="Private" sub="By code only" on={!listed} onPick={() => setListed(false)} />
                  </div>
                  <button
                    type="button"
                    className="btn ch-start"
                    disabled={!ready}
                    aria-disabled={busy || undefined}
                    onClick={() => take({ t: 'castle.open', seats, open: listed })}
                  >
                    Open the table
                  </button>
                </li>
              </Choice>
            </ul>
          </section>
        </main>
      </div>
      {ask}
    </>
  );
}
