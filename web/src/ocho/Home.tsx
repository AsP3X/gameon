/* Ocho's home. Where everything is, and how it looks, it shares with the other games
   (src/gameon/GameHome.tsx); what is here is the game's own: a hand or a match against bots, the open
   tables, a code, and a table of one's own.

   The page asks for a seat and goes to the table's address when it has one; what is there is the server's to
   say. One account has one seat: before it takes another, the page asks what becomes of the one it has. */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { amount, plain } from '../castle/words';
import { useWide } from '../gameon/Frame';
import type { Go, Who } from '../gameon/Frame';
import {
  ChoiceButton,
  GameHome,
  HomeNote,
  JoinCode,
  JumpRow,
  Numbers,
  OpenTables,
  Pick,
  Refused,
  StartButton,
} from '../gameon/GameHome';
import { Icon } from '../gameon/icons';
import { AT } from '../router/addresses';
import { Choice } from '../skullking/parts';
import type { OchoClient, OchoState } from './client';
import { isAlone, useSitting } from './sitting';
import type { BotLevel, Match } from './wire';

const BOTS = [1, 2, 3, 4, 5, 6, 7];
const PLAYERS = [2, 3, 4, 5, 6, 7, 8];
/** Two against two: there is no other number. */
const TEAMS = 4;
const LEVELS = [
  ['easy', 'Easy'],
  ['normal', 'Normal'],
  ['hard', 'Hard'],
] as const;
const MATCHES = [
  ['one', 'One hand'],
  ['to500', 'First to 500'],
] as const;

/** What there is to come back to. A match that is over is nothing to come back to. */
function resumeLine(state: OchoState): string | null {
  const { seated, lobby, view } = state;
  if (!seated || !lobby || view?.phase === 'over') return null;
  if (!lobby.started) return `Waiting to start · ${lobby.members.length} of ${lobby.players} seats`;
  const bots = lobby.members.filter((member) => member.bot).length,
    people = lobby.members.length - bots,
    hand = view ? ` · hand ${view.handNo}` : '';
  return isAlone(state)
    ? `Solo${hand} · ${amount(bots, 'bot')}`
    : `Online${hand} · ${amount(people, 'player')}${bots ? ` and ${amount(bots, 'bot')}` : ''}`;
}

export interface OchoHomeProps {
  ocho: OchoClient;
  who: Who;
  go: Go;
  /** The player is here for a Teams table: Online is open, and Teams is picked. */
  teams?: boolean;
  /** A code to fill in. */
  invite?: string;
  /** The server cannot be reached: try now. */
  onAgain: () => void;
}

type Way = 'solo' | 'online';

export function OchoHome({ ocho, who, go, teams: teamsAtFirst = false, invite = '', onAgain }: OchoHomeProps) {
  const wide = useWide();
  const state = useSyncExternalStore(ocho.subscribe, ocho.getState);
  /** The way that is open. One at a time: opening the other closes this one. */
  const [open, setOpen] = useState<Way | null>(invite || teamsAtFirst ? 'online' : 'solo');
  const [bots, setBots] = useState(3);
  const [level, setLevel] = useState<BotLevel>('normal');
  const [solo, setSolo] = useState<Match>('one');
  const [players, setPlayers] = useState(TEAMS);
  const [teams, setTeams] = useState(teamsAtFirst);
  const [match, setMatch] = useState<Match>(teamsAtFirst ? 'to500' : 'one');
  const [listed, setListed] = useState(true);
  const [code, setCode] = useState(invite);
  const { take, busy, refused, forget, ask } = useSitting(ocho, go);
  const [load, setLoad] = useState<'loading' | 'failed' | 'ready'>('loading');
  const [round, setRound] = useState(0);
  const codeField = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLHeadingElement>(null);

  const me = who.is === 'player' ? who.me : null,
    down = who.is === 'unknown' || state.link === 'offline',
    ready = me != null && state.link === 'online' && state.seated !== null,
    // While a game is being started its seat is there already, and is no way back into anything.
    resume = busy ? null : resumeLine(state),
    /** The card the refused wish was made on. */
    refusedOn: Way | null = refused && (refused.wish.way === 'solo' ? 'solo' : 'online');

  useEffect(() => {
    if (invite) codeField.current?.focus();
  }, [invite]);
  useEffect(() => {
    if (!teamsAtFirst) return;
    opener.current?.focus({ preventScroll: true });
    // What opens a table is the last thing on the card: the whole of it has to be in sight.
    opener.current?.scrollIntoView?.({ block: 'center' });
  }, [teamsAtFirst]);

  // The open tables are asked for when their card is open and there is a connection, and again each
  // time it comes back: nothing pushes changes to them.
  const listing = open === 'online' && ready;
  useEffect(() => {
    if (!listing) return;
    let stale = false;
    void ocho.send({ t: 'ocho.tables' }).then((r) => {
      if (!stale) setLoad(r.ok ? 'ready' : 'failed');
    });
    return () => {
      stale = true;
    };
  }, [ocho, listing, round]);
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
  const tables = (state.tables ?? []).filter((table) => table.seated < table.players && table.id !== state.lobby?.id);

  return (
    <>
      <GameHome
        game="ocho"
        me={me}
        note={
          state.lost ? (
            <HomeNote>
              <p>
                <b>You lost your seat.</b> Your connection was gone for two turns in a row. That match no longer waits
                for you.
              </p>
            </HomeNote>
          ) : (
            state.closed && (
              <HomeNote>
                <p>Your seat is gone. You were away too long, or the table was closed.</p>
              </HomeNote>
            )
          )
        }
        jump={resume && <JumpRow line={resume} to={AT.ochoTable} />}
        steps={[
          'Match the top card: its colour, its number or its sign.',
          'No match? Draw a card. When it fits, you can play it at once.',
          'Be the first to play your last card, and you win the hand.',
        ]}
        rules={{ label: 'Rules and special cards', to: AT.ochoRules }}
        down={down ? { onAgain } : null}
        behind={ask != null}
      >
        <Choice
          id="gh-solo"
          name="Solo"
          icon="user"
          tone="green"
          line="Against 1 to 7 bots"
          open={open === 'solo'}
          onToggle={toggle('solo')}
          dim={down}
        >
          <li className="gh-solo">
            <Numbers label="Bots" from={BOTS} value={bots} onPick={setBots} />
            <div className="gh-picks">
              <Pick label="Bot skill" from={LEVELS} value={level} onPick={setLevel} />
              <Pick label="Match" from={MATCHES} value={solo} onPick={setSolo} />
            </div>
            {refusedOn === 'solo' && <Refused>{refused?.text}</Refused>}
            <StartButton ready={ready} busy={busy} onStart={() => take({ way: 'solo', bots, level, match: solo })}>
              {wide ? 'Start' : `Start with ${amount(bots, 'bot')}`}
            </StartButton>
          </li>
        </Choice>
        <Choice
          id="gh-online"
          name="Online"
          icon="users"
          tone="gold"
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
              host: <bdi className="gh-host">{plain(table.hostName)}</bdi>,
              line: `${table.seated} of ${table.players} seats${table.teams ? ' · Teams' : ''} · ${
                table.match === 'one' ? 'One hand' : 'First to 500'
              }`,
              onJoin: ready ? () => take({ way: 'table', lobby: table.id }) : null,
            }))}
            load={load}
            tone="gold"
            to={AT.ochoTable}
            onAgain={listAgain}
          />
          <JoinCode
            code={code}
            onCode={setCode}
            field={codeField}
            ready={ready}
            busy={busy}
            onJoin={(typed) => take({ way: 'code', code: typed })}
          />
          <li className="gh-part">
            <h3 tabIndex={-1} ref={opener}>
              Open a table
            </h3>
            <Numbers
              label="Players"
              from={PLAYERS}
              value={teams ? TEAMS : players}
              only={teams ? TEAMS : undefined}
              onPick={setPlayers}
            />
            <div className="oc-choices" role="group" aria-label="Table">
              <ChoiceButton label="Free-for-all" sub="2 to 8 players" on={!teams} onPick={() => setTeams(false)} />
              <ChoiceButton label="Teams" sub="2v2 only" on={teams} onPick={() => setTeams(true)} />
            </div>
            {teams && (
              <p className="gh-hint">
                <Icon name="info" />
                Partners sit opposite and see each other&rsquo;s cards.
              </p>
            )}
            <div className="oc-choices" role="group" aria-label="Match">
              {MATCHES.map(([value, name]) => (
                <ChoiceButton key={value} label={name} on={match === value} onPick={() => setMatch(value)} />
              ))}
            </div>
            <div className="oc-choices" role="group" aria-label="Who can join">
              <ChoiceButton label="Open" sub="Anyone can sit down" on={listed} onPick={() => setListed(true)} />
              <ChoiceButton label="Private" sub="By code only" on={!listed} onPick={() => setListed(false)} />
            </div>
            <StartButton
              ready={ready}
              busy={busy}
              onStart={() => take({ way: 'open', players: teams ? TEAMS : players, teams, match, open: listed })}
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
