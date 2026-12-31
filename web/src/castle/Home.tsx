/* The castle game's home, as the frames `Castle-Home` and `Castle-Phone-Home` draw it. Where everything is, and
   how it looks, it shares with the other games (src/gameon/GameHome.tsx); what is here is the game's own: its
   ways to play, and what it says of a game that runs.

   Every number here is the server's (`castle.home`), and so are the open tables. The page asks for a
   seat and goes to the table's address when it has one; what is there is the server's to say. One
   account has one seat: before it takes another, the page asks what becomes of the one it has. */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useWide } from '../gameon/Frame';
import type { Go, Who } from '../gameon/Frame';
import {
  ChoiceButton,
  GameHome,
  JoinCode,
  JumpRow,
  Numbers,
  OpenTables,
  Pick,
  Refused,
  StartButton,
  Stats,
} from '../gameon/GameHome';
import type { Level } from '../protocol/generated/castle';
import { AT } from '../router/addresses';
import { Choice } from '../skullking/parts';
import type { CastleClient, CastleState } from './client';
import { EXTRA, MESSENGER } from './names';
import { Name } from './Name';
import { useSitting } from './sitting';
import { NoteOf } from './States';
import type { Note } from './States';
import { amount } from './words';

const TURNS = 9;
const BOTS = [1, 2, 3, 4];
const SEATS = [2, 3, 4, 5];
const LEVELS = [
  ['easy', 'Easy'],
  ['normal', 'Normal'],
  ['hard', 'Hard'],
] as const;

/** The extra cards are off until somebody turns them on, each time the page is opened. */
const OFF_ON = [
  ['off', 'Off'],
  ['on', 'On'],
] as const;
function ExtraCards({ on, onTurn }: { on: boolean; onTurn: (on: boolean) => void }) {
  return (
    <div className="gh-extra">
      <Pick
        label={EXTRA.name}
        line={EXTRA.line}
        from={OFF_ON}
        value={on ? 'on' : 'off'}
        onPick={(value) => onTurn(value === 'on')}
      />
    </div>
  );
}

/* ---------- the seat the player has ---------- */

const turnLine = (solo: boolean, turn: number, bots: number, people: number): string =>
  `${solo ? 'Solo' : 'Online'} · turn ${turn} of ${TURNS} · ${
    solo ? amount(bots, 'bot') : amount(people, 'player') + (bots ? ` and ${amount(bots, 'bot')}` : '')
  }`;

/**
 * What there is to come back to. The view the page holds is newer than the server's last `castle.home`,
 * which is not sent again when a game starts. A game that is over is nothing to come back to.
 */
function resumeLine({ seated, home, lobby, view, table }: CastleState): string | null {
  // Newer than the last `castle.home`, which may still speak of a game that ran.
  if (seated === false) return null;
  if (view && table) {
    if (view.phase === 'over') return null;
    const bots = table.players.filter((player) => player.bot).length,
      placed = view.seats[view.you]?.castle.length ?? 0;
    return turnLine(table.solo, Math.min(TURNS, placed + 1), bots, table.players.length - bots);
  }
  if (lobby) return `Waiting to start · ${lobby.members.length} of ${lobby.seats} seats`;
  const running = home?.running;
  return running ? turnLine(running.solo, running.turn, running.bots, running.people) : null;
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
  const wide = useWide();
  const state = useSyncExternalStore(castle.subscribe, castle.getState);
  /** The way that is open. One at a time: opening the other closes this one. */
  const [open, setOpen] = useState<Way | null>(invite === null ? 'solo' : 'online');
  const [bots, setBots] = useState(3);
  const [level, setLevel] = useState<Level>('normal');
  const [extra, setExtra] = useState(false);
  const [seats, setSeats] = useState(4);
  const [listed, setListed] = useState(true);
  const [tableExtra, setTableExtra] = useState(false);
  const [code, setCode] = useState(invite ?? '');
  const { take, busy, refused, forget, ask } = useSitting(castle, go);
  const [load, setLoad] = useState<'loading' | 'failed' | 'ready'>('loading');
  const [round, setRound] = useState(0);
  const codeField = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLHeadingElement>(null);

  const me = who.is === 'player' ? who.me : null,
    down = who.is === 'unknown' || state.link === 'offline',
    ready = me != null && state.link === 'online' && state.seated !== null,
    resume = resumeLine(state),
    record = state.home?.record ?? null,
    /** The card the refused wish was made on. */
    refusedOn: Way | null = refused && (refused.wish.t === 'castle.solo' ? 'solo' : 'online');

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

  // A player's own table is on the server's list too. It is not one to join.
  const tables = (state.tables ?? []).filter((table) => table.seated < table.seats && table.id !== state.lobby?.id);

  return (
    <>
      <GameHome
        game="castle"
        me={me}
        note={note && <NoteOf note={note} />}
        jump={resume && <JumpRow line={resume} to={AT.castleTable} />}
        stats={
          record && (
            <Stats
              from={[
                ['Games', record.games],
                ['Wins', record.wins],
                ['Best castle', record.best],
              ]}
            />
          )
        }
        steps={[
          <>Take a card from the {MESSENGER}&rsquo;s row, and pay its price.</>,
          'Set it beside a card you have. Its effect happens at once.',
          'After nine turns, every card in your castle scores.',
        ]}
        rules={{ label: 'Rules and all the cards', to: AT.castleRules }}
        down={down ? { onAgain } : null}
        behind={ask != null}
      >
        <Choice
          id="gh-solo"
          name="Solo"
          icon="user"
          tone="green"
          line="Against 1 to 4 bots"
          open={open === 'solo'}
          onToggle={toggle('solo')}
          dim={down}
        >
          <li className="gh-solo gh-solo-short">
            <Numbers label="Bots" from={BOTS} value={bots} onPick={setBots} />
            <Pick label="Bot skill" from={LEVELS} value={level} onPick={setLevel} />
            <ExtraCards on={extra} onTurn={setExtra} />
            {refusedOn === 'solo' && <Refused>{refused?.text}</Refused>}
            <StartButton ready={ready} busy={busy} onStart={() => take({ t: 'castle.solo', bots, level, extra })}>
              {wide ? 'Start' : `Start with ${amount(bots, 'bot')}`}
            </StartButton>
          </li>
        </Choice>
        <Choice
          id="gh-online"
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
          <OpenTables
            rows={tables.map((table) => ({
              id: table.id,
              host: (
                <Name className="ch-player" hugs>
                  {table.hostName}
                </Name>
              ),
              line: `${table.seated} of ${table.seats} seats${table.extra ? ` · ${EXTRA.name}` : ''}`,
              onJoin: ready ? () => take({ t: 'castle.joinOpen', table: table.id }) : null,
            }))}
            load={load}
            tone="purple"
            to={AT.castleTable}
            onAgain={listAgain}
          />
          <JoinCode
            code={code}
            onCode={setCode}
            field={codeField}
            ready={ready}
            busy={busy}
            onJoin={(typed) => take({ t: 'castle.join', code: typed })}
          />
          <li className="gh-part">
            <h3 tabIndex={-1} ref={opener}>
              Open a table
            </h3>
            <Numbers label="Seats" from={SEATS} value={seats} onPick={setSeats} />
            <div className="oc-choices" role="group" aria-label="Who can join">
              <ChoiceButton label="Open" sub="Anyone can sit down" on={listed} onPick={() => setListed(true)} />
              <ChoiceButton label="Private" sub="By code only" on={!listed} onPick={() => setListed(false)} />
            </div>
            <ExtraCards on={tableExtra} onTurn={setTableExtra} />
            <StartButton
              ready={ready}
              busy={busy}
              onStart={() => take({ t: 'castle.open', seats, open: listed, extra: tableExtra })}
            >
              Open the table
            </StartButton>
          </li>
        </Choice>
      </GameHome>
      {ask}
    </>
  );
}
