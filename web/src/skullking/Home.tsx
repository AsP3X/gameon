/* Skull King's home, as design/skt.pen draws it (plan item W2): the two ways to play, each opening
   its choice of two, the way back into a game that is not over, this device's stats, and the
   scoresheet for a real table. A game saved on this device alone can be dropped from here, after
   the page asked. It is a
   page of the frame (src/gameon) and takes the place of the legacy renderer's home screen. The
   renderer is still "at home" underneath and keeps what it alone can draw there: the greeting, the
   sound settings and the rules, which are its sheets (a control here opens one with `data-act`,
   the renderer's own way).

   Everything about the player is what the server said (`Me`): who they are, the game their seat is
   kept in, and whether ranked is closed for them. The page works no rating, tier or cooldown out.
   It starts no game: every way in is a link to the screen that does. */
import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { Mark, Mascot, CardFan } from '../gameon/art';
import { GoContext, Link } from '../gameon/Frame';
import type { Go, Who } from '../gameon/Frame';
import { Icon } from '../gameon/icons';
import { savedGame } from '../gameon/saved';
import type { SavedGame } from '../gameon/saved';
import { useWho } from '../gameon/who';
import { Choice, LegacyIcon, Option, Player } from './parts';
import type { Online, OnlineState } from '../net/online';
import { useAhead } from '../online/ahead';
import { BackIcon } from '../online/icons';
import type { Me } from '../protocol/generated';
import { AT } from '../router/addresses';
import { Sound } from '../sound/sound';
import { forgetSavedGame } from '../tableview';
import { prefs, session, stats } from '../tableview/state';

/** "3 bots", "1 bot". */
const bots = (n: number): string => `${n} bot${n === 1 ? '' : 's'}`;

/** The solo game the server keeps for this player, with the numbers it sent. */
interface ServerSolo {
  bots: number;
  round: number;
  rounds: number;
}
function serverSolo(me: Me | null): ServerSolo | null {
  const active = me?.active;
  if (active?.kind !== 'game' || active.table !== 'solo') return null;
  // An older reply names the table and not the rest: then it is a game like any other.
  if (active.bots == null || active.round == null || active.rounds == null) return null;
  return { bots: active.bots, round: active.round, rounds: active.rounds };
}

interface JumpProps {
  me: Me | null;
  saved: SavedGame | null;
  onRejoin: () => void;
  /** The player wants the game on this device gone. The page asks before it is. */
  onForget: () => void;
  /** The button that says so: the keyboard comes back to it when the game is kept. */
  forgetButton: RefObject<HTMLButtonElement | null>;
}

/**
 * The way back into a game that is not over. A seat the server keeps comes first. A game saved on
 * this device alone is then a second line under it, not a replacement. Only the device game can
 * be forgotten: a seat the server keeps is not the page's to drop.
 */
function JumpBack({ me, saved, onRejoin, onForget, forgetButton }: JumpProps) {
  const solo = serverSolo(me),
    seat = me?.active?.kind === 'game';
  if (!seat && !saved) return null;
  const device = saved && (
    <>
      Round {saved.round} of {saved.rounds} · offline, on this device only
    </>
  );
  const deviceTitle =
    saved && (saved.humans === 1 ? `Solo against ${bots(saved.bots)}` : `One screen with ${saved.humans} pirates`);
  const forget = (
    <button
      type="button"
      ref={forgetButton}
      className="sk-jump-forget"
      onClick={() => {
        Sound.play('tap');
        onForget();
      }}
    >
      Forget this game
    </button>
  );
  return (
    <section className="sk-jump" aria-labelledby="sk-jump-title">
      <div className="sk-jump-text">
        <small id="sk-jump-title">Jump back in</small>
        <b>{solo ? `Solo against ${bots(solo.bots)}` : seat ? 'Skull King · your table' : deviceTitle}</b>
        <span>
          {solo
            ? `Round ${solo.round} of ${solo.rounds} · saved to your account`
            : seat
              ? 'Game running · your seat is kept'
              : device}
        </span>
        {seat && saved && (
          <div className="sk-jump-device">
            <Link to={AT.table} className="sk-jump-also">
              {device}
            </Link>
            {forget}
          </div>
        )}
      </div>
      {seat ? (
        <Link to={AT.table} className="btn go-btn full" onFollow={onRejoin}>
          {solo ? 'Continue' : 'Rejoin'}
        </Link>
      ) : (
        <>
          <Link to={AT.table} className="btn go-btn full">
            Continue
          </Link>
          {forget}
        </>
      )}
    </section>
  );
}

/**
 * The question before a device game is dropped. It takes the keyboard while it is up, on the
 * answer that loses nothing, and Escape keeps the game.
 */
function ForgetAsk({ onKeep, onForget }: { onKeep: () => void; onForget: () => void }) {
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    keep.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div
      className="table-overlay"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="sk-forget-title"
      aria-describedby="sk-forget-text"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onKeep();
      }}
    >
      <div className="box">
        <h2 id="sk-forget-title">Forget this game?</h2>
        <p id="sk-forget-text">It is only on this device.</p>
        <div className="sk-forget-actions">
          <button
            type="button"
            ref={keep}
            className="btn ghost"
            onClick={() => {
              Sound.play('tap');
              onKeep();
            }}
          >
            Keep it
          </button>
          <button
            type="button"
            className="btn red"
            onClick={() => {
              Sound.play('trash');
              onForget();
            }}
          >
            Forget
          </button>
        </div>
      </div>
    </div>
  );
}

/** This device's own tally, as the renderer keeps it. Nothing before the first game. */
function Stats() {
  if (!stats.games) return null;
  const made = stats.bids ? Math.round((stats.made / stats.bids) * 100) : 0;
  return (
    <section className="sk-block sk-stats" aria-labelledby="sk-stats-title">
      <h2 className="label" id="sk-stats-title">
        Your stats
      </h2>
      <div className="stats">
        <div className="stat hot">
          <b>
            <LegacyIcon icon="flame" />
            {stats.streak}
          </b>
          <small>Day streak</small>
        </div>
        <div className="stat">
          <b>{stats.games}</b>
          <small>Games</small>
        </div>
        <div className="stat">
          <b>{stats.wins}</b>
          <small>Wins</small>
        </div>
        <div className="stat">
          <b>{made}%</b>
          <small>Bids made</small>
        </div>
      </div>
    </section>
  );
}

/** The scoresheet for a game played with real cards: a new one, or the one that is running. */
function RealTable({ behind }: { behind: boolean }) {
  const section = useRef<HTMLElement>(null);
  const cancelling = useRef(false);
  // Wait until Home is interactive again. Discard replaces the cancel control with the setup link.
  useEffect(() => {
    if (!behind && cancelling.current) {
      cancelling.current = false;
      const root = section.current;
      (root?.querySelector<HTMLElement>('.sk-cancel') ?? root?.querySelector<HTMLElement>('.sk-real'))?.focus({
        preventScroll: true,
      });
    }
  }, [behind]);
  const sheet = session.trk,
    live = sheet != null && !sheet.finished;
  return (
    <section ref={section} className="sk-block sk-real-block" aria-labelledby="sk-real-title">
      <h2 className="label" id="sk-real-title">
        At a real table
      </h2>
      <span className="sk-real-row" onClickCapture={() => Sound.play('tap')}>
        <Link to={AT.score} className="sk-real">
          <LegacyIcon icon="pencil" />
          <span className="sk-real-text">
            <b>{live ? 'Continue scoring' : 'Score a real game'}</b>
            <small>
              {live
                ? `Round ${sheet.cur + 1} of ${sheet.schedule.length} · ${sheet.seats.length} players`
                : 'Playing with physical cards? Track bids, tricks and bonuses.'}
            </small>
          </span>
          <span className="sk-way-go">
            <Icon name="chevronRight" />
          </span>
        </Link>
        {live && (
          <button
            type="button"
            className="btn red sk-cancel"
            aria-label="Cancel game"
            title="Cancel game"
            data-act="trkCancel"
            aria-haspopup="dialog"
            onClick={() => {
              cancelling.current = true;
            }}
          >
            <svg
              aria-hidden="true"
              width="23"
              height="23"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M3 6h18M9 6V3h6v3M5 6l1 14q0 1 1 1h10q1 0 1-1l1-14M10 10v7m4-7v7" />
            </svg>
          </button>
        )}
      </span>
    </section>
  );
}

export interface SkullKingHomeProps {
  online: Online;
  state: OnlineState;
  go: Go;
  /**
   * Back to the seat the server keeps: the page connects, and the `welcome` that follows puts the
   * table back.
   */
  onRejoin: () => void;
  /** One of the renderer's sheets is open over the page: what is behind it takes no input. */
  behind: boolean;
}

export function SkullKingHome({ online, state, go, onRejoin, behind }: SkullKingHomeProps) {
  // Asked with `GET /me`: looking at the home makes nobody. A browser without a session is a
  // visitor here, and gets its guest when it connects, as it always did.
  const who: Who = useWho(online, state.me, false);
  const [saved, setSaved] = useState(savedGame);
  /** The page is asking whether the game on this device may go. */
  const [asking, setAsking] = useState(false);
  const forgetButton = useRef<HTMLButtonElement>(null),
    asked = useRef(false),
    page = useRef<HTMLDivElement>(null);
  // When the question is answered the keyboard goes back to the button that asked. That button is
  // gone with the game it was about: then it goes to the first way to play.
  useEffect(() => {
    if (asked.current && !asking)
      (forgetButton.current ?? page.current?.querySelector<HTMLElement>('button.sk-way'))?.focus({
        preventScroll: true,
      });
    asked.current = asking;
  }, [asking]);
  /** The card that is open. One at a time: opening the other closes this one. */
  const [open, setOpen] = useState<'solo' | 'online' | null>(null);
  const toggle = (card: 'solo' | 'online') => (): void => setOpen((was) => (was === card ? null : card));
  const me = who.is === 'player' ? who.me : null,
    down = who.is === 'unknown',
    season = state.config?.season ?? null,
    solo = serverSolo(me),
    closed = useAhead(online, me?.cooldownUntil ?? null);

  useEffect(() => {
    const before = document.title;
    document.title = 'Skull King · GameOn';
    return () => {
      document.title = before;
    };
  }, []);

  const seasonPill = season && <span className="pill gold narrow-only">{season.name}</span>;
  return (
    <GoContext value={go}>
      <div id="gameon" ref={page} className="sk-home" inert={behind || asking}>
        <header className="sk-bar">
          <Link to={AT.games} className="sk-back" label="Back to GameOn's games">
            <span className="sk-back-arrow">
              <BackIcon />
            </span>
            <Mark />
            <span>Games</span>
          </Link>
          <div className="sk-bar-right">
            <button type="button" className="icon-btn" data-act="soundSheet" aria-label="Sound settings">
              <LegacyIcon icon={prefs.muted ? 'mute' : 'sound'} />
            </button>
            {me && <Player me={me} />}
          </div>
        </header>
        <main className="sk-body">
          <div className="sk-side">
            <div className="sk-identity">
              <Mascot />
              <div>
                <h1 className="logo">
                  Skull <span>King</span>
                </h1>
                <p>The pirate trick-taking game</p>
              </div>
            </div>
            <JumpBack
              me={me}
              saved={saved}
              onRejoin={onRejoin}
              onForget={() => setAsking(true)}
              forgetButton={forgetButton}
            />
            <Stats />
            <RealTable behind={behind} />
            {/* The rules are one of the renderer's sheets: `data-act` is how it is asked for one. */}
            <button type="button" className="sk-rules" data-act="rules">
              <Icon name="info" />
              How to play
            </button>
          </div>
          <div className="sk-felt">
            <div className="wide-only">
              <CardFan />
            </div>
            <section className="sk-play" aria-labelledby="sk-play-title">
              <h2 className="label" id="sk-play-title">
                Play
              </h2>
              {down && (
                <p className="go-banner" role="status">
                  <Icon name="wifiOff" />
                  Not connected. Solo still works.
                </p>
              )}
              <ul className="sk-ways">
                <Choice
                  id="sk-solo-ways"
                  name="Solo"
                  icon="bot"
                  tone="blue"
                  line="Against bots, or one screen for the crew."
                  open={open === 'solo'}
                  onToggle={toggle('solo')}
                >
                  {solo ? (
                    <Option
                      name="Against bots"
                      icon="bot"
                      tone="blue"
                      line={`Round ${solo.round} of ${solo.rounds} is waiting.`}
                      to={AT.table}
                      onFollow={onRejoin}
                    >
                      <span className="pill blue sk-way-button">Back to your game</span>
                    </Option>
                  ) : down ? (
                    <Option
                      name="Against bots"
                      icon="bot"
                      tone="blue"
                      line="Offline: runs on this device and is not counted in your stats."
                      to={AT.solo}
                      pill={<span className="pill gold">Offline</span>}
                    />
                  ) : (
                    <Option
                      name="Against bots"
                      icon="bot"
                      tone="blue"
                      line="Any time. Saved to your account."
                      to={AT.solo}
                    />
                  )}
                  <Option
                    name="One screen"
                    icon="smartphone"
                    tone="gold"
                    line={
                      <>
                        Pass one <span className="narrow-only">phone</span>
                        <span className="wide-only">device</span> around. 2 to 8 pirates.
                      </>
                    }
                    to={AT.oneScreen}
                  />
                </Choice>
                {down ? (
                  <Choice
                    id="sk-online-ways"
                    name="Online"
                    icon="globe"
                    tone="green"
                    line="Needs a connection."
                    open={false}
                    onToggle={toggle('online')}
                    dim
                  />
                ) : (
                  <Choice
                    id="sk-online-ways"
                    name="Online"
                    icon="globe"
                    tone="green"
                    line="Tables with friends or strangers, and ranked."
                    open={open === 'online'}
                    onToggle={toggle('online')}
                  >
                    <Option
                      name="Tables"
                      icon="globe"
                      tone="green"
                      line="Quick play, public tables, a table of your own, or a code."
                      to={AT.online}
                    />
                    {who.is === 'visitor' || me?.guest ? (
                      <Option
                        name="Ranked"
                        icon="crown"
                        tone="purple"
                        line="Needs a free account."
                        to={AT.signUp}
                        pill={<span className="pill blue">Sign up</span>}
                      />
                    ) : closed ? (
                      // The server closed ranked for this player. The row says so and leads nowhere.
                      <Option
                        name="Ranked"
                        icon="crown"
                        tone="purple"
                        line="Ranked is closed for you."
                        pill={<span className="pill red">Cooldown</span>}
                      />
                    ) : me && !me.rating ? (
                      <Option
                        name="Ranked"
                        icon="crown"
                        tone="purple"
                        line="Five placement games set your tier."
                        to={AT.ranked}
                        pill={seasonPill}
                      />
                    ) : (
                      <Option
                        name="Ranked"
                        icon="crown"
                        tone="purple"
                        line="This quarter. The standard rules. No bots."
                        to={AT.ranked}
                        pill={seasonPill}
                      />
                    )}
                  </Choice>
                )}
              </ul>
            </section>
          </div>
        </main>
      </div>
      {asking && (
        <ForgetAsk
          onKeep={() => setAsking(false)}
          onForget={() => {
            // The save is this device's alone: it is dropped here, and the server is told nothing.
            forgetSavedGame();
            setSaved(null);
            setAsking(false);
          }}
        />
      )}
    </GoContext>
  );
}
