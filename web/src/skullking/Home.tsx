/* Skull King's home. Where everything is, and how it looks, it shares with the other games
   (src/gameon/GameHome.tsx); what is here is the game's own: the ways to play it, the way back into a game
   that is not over, this device's stats, and the scoresheet for a real table. A game saved on this device
   alone can be dropped from here, after the page asked.

   It takes the place of the legacy renderer's home screen. The renderer is still "at home" underneath and
   keeps what it alone can draw there: the greeting, the sound settings and the rules, which are its sheets (a
   control here opens one with `data-act`, the renderer's own way).

   Everything about the player is what the server said (`Me`): who they are, the game their seat is
   kept in, and whether ranked is closed for them. The page works no rating, tier or cooldown out.
   It starts no game: every way in is a link to the screen that does. */
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { amount } from '../castle/words';
import { GoContext } from '../gameon/Frame';
import type { Go, Who } from '../gameon/Frame';
import { DropButton, GameHome, JumpRow, Stats, WayLink } from '../gameon/GameHome';
import { savedGame } from '../gameon/saved';
import type { SavedGame } from '../gameon/saved';
import { Ask } from '../gameon/sitting';
import { useWho } from '../gameon/who';
import { Choice, LegacyIcon, Option } from './parts';
import type { Online, OnlineState } from '../net/online';
import { useAhead } from '../online/ahead';
import type { Me } from '../protocol/generated';
import { AT } from '../router/addresses';
import { forgetSavedGame } from '../tableview';
import { session, stats } from '../tableview/state';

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

const roundLine = ({ round, rounds }: { round: number; rounds: number }): string => `round ${round} of ${rounds}`;

/** The game saved on this device alone: the server does not know of it. */
const deviceLine = (saved: SavedGame): string =>
  saved.humans === 1
    ? `Solo on this device · ${roundLine(saved)} · ${amount(saved.bots, 'bot')}`
    : `One screen · ${roundLine(saved)} · ${amount(saved.humans, 'pirate')}`;

/** This device's own tally, as the renderer keeps it. Nothing before the first game. */
function tally(): [string, ReactNode][] | null {
  if (!stats.games) return null;
  const made = stats.bids ? Math.round((stats.made / stats.bids) * 100) : 0;
  return [
    ['Games', stats.games],
    ['Wins', stats.wins],
    ['Bids made', `${made}%`],
    [
      'Day streak',
      <>
        <LegacyIcon icon="flame" />
        {stats.streak}
      </>,
    ],
  ];
}

/** The scoresheet for a game played with real cards: a new one, or the one that is running. */
function RealTable({ behind }: { behind: boolean }) {
  const cancel = useRef<HTMLButtonElement>(null);
  const cancelling = useRef(false);
  // Wait until Home is interactive again. Discard replaces the cancel control with the setup link.
  useEffect(() => {
    if (!behind && cancelling.current) {
      cancelling.current = false;
      (cancel.current ?? document.querySelector<HTMLElement>('.gh-way-link a'))?.focus({ preventScroll: true });
    }
  }, [behind]);
  const sheet = session.trk,
    live = sheet != null && !sheet.finished;
  return (
    <WayLink
      name={live ? 'Continue scoring' : 'Score a real game'}
      icon="pencil"
      line={
        live
          ? `Round ${sheet.cur + 1} of ${sheet.schedule.length} · ${amount(sheet.seats.length, 'player')}`
          : 'Real cards? Keep the score here.'
      }
      to={AT.score}
    >
      {live && (
        <DropButton
          label="Cancel game"
          act="trkCancel"
          field={cancel}
          onDrop={() => {
            cancelling.current = true;
          }}
        />
      )}
    </WayLink>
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
  /** Counts the times the player asked for the server to be tried again. */
  const [again, setAgain] = useState(0);
  // Asked with `GET /me`: looking at the home makes nobody. A browser without a session is a
  // visitor here, and gets its guest when it connects, as it always did.
  const who: Who = useWho(online, state.me, false, again);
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
  const [open, setOpen] = useState<'solo' | 'online' | null>('solo');
  const toggle = (card: 'solo' | 'online') => (): void => setOpen((was) => (was === card ? null : card));
  const me = who.is === 'player' ? who.me : null,
    down = who.is === 'unknown',
    season = state.config?.season ?? null,
    solo = serverSolo(me),
    seat = me?.active?.kind === 'game',
    numbers = tally(),
    closed = useAhead(online, me?.cooldownUntil ?? null);

  const seasonPill = season && <span className="pill gold narrow-only">{season.name}</span>;
  return (
    <GoContext value={go}>
      <div id="gameon" ref={page} className="sk-home">
        <GameHome
          game="sk"
          me={me}
          jump={
            <>
              {/* A seat the server keeps comes first. A game saved on this device alone is a second row under
                  it, and the only one that can be forgotten: a seat is not the page's to drop. */}
              {seat && (
                <JumpRow
                  line={
                    solo ? `Solo · ${roundLine(solo)} · ${amount(solo.bots, 'bot')}` : 'Your table · your seat is kept'
                  }
                  to={AT.table}
                  onFollow={onRejoin}
                />
              )}
              {saved && (
                <JumpRow title={seat ? 'Or go on here' : undefined} line={deviceLine(saved)} to={AT.table}>
                  <DropButton label="Forget this game" field={forgetButton} onDrop={() => setAsking(true)} />
                </JumpRow>
              )}
            </>
          }
          stats={numbers && <Stats from={numbers} />}
          steps={[
            'Look at your cards and say how many tricks you will win.',
            'Follow the suit that was led, or play a special card.',
            'Win exactly as many as you said, and you score.',
          ]}
          rules={{ label: 'Rules and scoring', act: 'rules' }}
          down={down ? { still: 'Solo still works.', onAgain: () => setAgain((n) => n + 1) } : null}
          behind={behind || asking}
        >
          <Choice
            id="gh-solo"
            name="Solo"
            icon="user"
            tone="green"
            line="Bots, or one screen for the crew"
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
                pill={<span className="pill blue">Go on</span>}
              />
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
                line="1 to 7 bots. Saved to your account."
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
          <Choice
            id="gh-online"
            name="Online"
            icon="users"
            tone="blue"
            line="Open tables, a friend’s code, or ranked"
            open={open === 'online'}
            onToggle={toggle('online')}
            dim={down}
          >
            <Option
              name="Tables"
              icon="globe"
              tone="green"
              line="Quick play, open tables, a table of your own, or a code."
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
            ) : (
              <Option
                name="Ranked"
                icon="crown"
                tone="purple"
                line={
                  me && !me.rating
                    ? 'Five placement games set your tier.'
                    : 'This quarter. The standard rules. No bots.'
                }
                to={AT.ranked}
                pill={seasonPill}
              />
            )}
          </Choice>
          <RealTable behind={behind} />
        </GameHome>
      </div>
      {asking && (
        <Ask
          title="Forget this game?"
          text="It is only on this device."
          keep="Keep it"
          give="Forget"
          sound="trash"
          onKeep={() => setAsking(false)}
          onGive={() => {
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
