/* The waiting room: who has sat down, the code for the others, and the bots. It is Ocho's
   (src/ocho/Ocho.tsx), with its classes and its words, without what the castle game has no choice
   of. The host adds and removes bots, sets the skill of all of them and starts. All of it is only
   asked for: the server checks who may, and the next `castle.lobby` is the answer. Whether the extra cards are
   in is the host's to say, and everybody reads it.

   Names are text React escapes. Nothing a player typed is put into a class, a style, an attribute or
   an address. */
import { useEffect, useState } from 'react';
import { useTitle } from '../gameon/Frame';
import { Bar, ChoiceButton } from '../gameon/GameHome';
import { Icon } from '../gameon/icons';
import type { Level, Lobby } from '../protocol/generated/castle';
import { AT } from '../router/addresses';
import { Sound } from '../sound/sound';
import { Avatar, seatColor } from './Avatar';
import type { CastleClient, CastleLink } from './client';
import { Name } from './Name';
import { EXTRA, GAME } from './names';
import { amount, plain } from './words';
import type { Intent } from './wire';

/** The bot skills, as Skull King and Ocho word them. */
const LEVELS: Record<Level, { name: string; line: string }> = {
  easy: { name: 'Easy', line: 'Makes mistakes' },
  normal: { name: 'Normal', line: 'Solid play' },
  hard: { name: 'Hard', line: 'Reads the table' },
};
const ORDER: Level[] = ['easy', 'normal', 'hard'];
/** Without the extra cards, and with them. */
const EXTRAS: [on: boolean, label: string, line: string][] = [
  [false, 'Off', 'The 78 cards'],
  [true, 'On', EXTRA.line],
];

export interface WaitingProps {
  castle: CastleClient;
  lobby: Lobby;
  meId: string | null;
  link: CastleLink;
  up: (parent: string) => void;
}

export function Waiting({ castle, lobby, meId, link, up }: WaitingProps) {
  const title = useTitle(`GameOn · ${GAME.name} · Your table`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const online = link === 'online',
    off = busy || !online,
    host = lobby.host === meId,
    mine = lobby.members.find((m) => m.user === meId),
    missing = Math.max(0, lobby.seats - lobby.members.length),
    allReady = missing === 0 && lobby.members.every((m) => m.ready),
    level = LEVELS[lobby.level];
  // What the last refusal was about is on the table no more.
  useEffect(() => setError(null), [lobby]);
  /** One wish at a time. What it changes comes as the next lobby, or as the table. */
  const send = async (intent: Intent): Promise<void> => {
    Sound.play('tap');
    setBusy(true);
    setError(null);
    const r = await castle.send(intent);
    setBusy(false);
    if (!r.ok) setError(r.message);
  };

  return (
    <div className="gh-page ch-waiting oc-page">
      <Bar to={AT.castle} label={GAME.name} onBack={() => up(AT.castle)} />
      <main className="oc-sit oc-wait">
        {!online && (
          <p className="go-banner oc-banner" role="status">
            <Icon name="wifiOff" />
            Not connected. Trying again…
          </p>
        )}
        <section className="oc-panel" aria-labelledby="ch-wait-title">
          <div className="oc-wait-head">
            <h1 id="ch-wait-title" className="logo" tabIndex={-1} ref={title}>
              {GAME.first} <span>{GAME.second}</span>
            </h1>
            <p className="oc-muted">
              {lobby.seats} players · {lobby.open ? 'Open table' : 'Private table'}
              {lobby.extra && ` · ${EXTRA.name}`}
            </p>
          </div>
          <div className="oc-field">
            <h2 className="oc-label" id="ch-players">
              Players · {lobby.members.length} of {lobby.seats}
            </h2>
            <ul className="oc-rows" aria-labelledby="ch-players">
              {lobby.members.map((m, seat) => (
                <li key={m.bot ? `bot-${seat}` : m.user} className="oc-row">
                  <Avatar name={m.name} color={seatColor(seat)} size={32} />
                  <span className="oc-row-text">
                    <b>{m.user === meId ? 'You' : <Name className="ch-player">{m.name}</Name>}</b>
                    <small>{m.user === lobby.host ? 'Host' : m.bot ? 'Bot' : 'Player'}</small>
                  </span>
                  {!m.bot ? (
                    <span className={m.ready ? 'pill green' : 'pill soft'}>{m.ready ? 'Ready' : 'Not ready'}</span>
                  ) : (
                    host && (
                      <button
                        type="button"
                        className="icon-btn oc-remove"
                        disabled={off}
                        onClick={() => void send({ t: 'castle.removeBot', index: seat })}
                      >
                        <Icon name="x" />
                        <span className="go-sr">Remove {plain(m.name)}</span>
                      </button>
                    )
                  )}
                </li>
              ))}
              {Array.from({ length: missing }, (_, i) => (
                <li key={`open-${i}`} className="oc-row oc-empty">
                  <span className="avatar empty" aria-hidden="true"></span>
                  <span className="oc-row-text">
                    <b>Open seat</b>
                  </span>
                </li>
              ))}
            </ul>
            {host && missing > 0 && (
              <>
                <button
                  type="button"
                  className="btn ghost"
                  disabled={off}
                  onClick={() => void send({ t: 'castle.addBot' })}
                >
                  Add a bot
                </button>
                <p className="oc-muted">Add a bot, or give them the code.</p>
              </>
            )}
          </div>
        </section>
        <section className="oc-panel oc-wait-side" aria-label="The table">
          <div className="oc-code">
            <h2 className="oc-label">Table code</h2>
            <b className="oc-code-value">{lobby.code}</b>
            <p className="oc-muted">Give this code to the others. They join from {GAME.name}&rsquo;s page.</p>
          </div>
          {host ? (
            <div className="oc-field">
              <h2 className="oc-label" id="ch-wait-skill">
                Bot skill
              </h2>
              <div className="oc-choices oc-levels" role="group" aria-labelledby="ch-wait-skill">
                {ORDER.map((value) => (
                  <ChoiceButton
                    key={value}
                    label={LEVELS[value].name}
                    sub={LEVELS[value].line}
                    on={lobby.level === value}
                    onPick={() => {
                      if (value !== lobby.level && !off) void send({ t: 'castle.bots', level: value });
                    }}
                  />
                ))}
              </div>
            </div>
          ) : (
            lobby.members.some((m) => m.bot) && (
              <div className="oc-field">
                <h2 className="oc-label">Bot skill</h2>
                <p className="oc-skill-text">
                  <b>{level.name}</b> · {level.line}
                </p>
              </div>
            )
          )}
          <div className="oc-field">
            <h2 className="oc-label" id="ch-wait-extra">
              {EXTRA.name}
            </h2>
            {host ? (
              <div className="oc-choices" role="group" aria-labelledby="ch-wait-extra">
                {EXTRAS.map(([value, label, sub]) => (
                  <ChoiceButton
                    key={label}
                    label={label}
                    sub={sub}
                    on={lobby.extra === value}
                    onPick={() => {
                      if (value !== lobby.extra && !off) void send({ t: 'castle.extra', extra: value });
                    }}
                  />
                ))}
              </div>
            ) : (
              <p className="oc-skill-text">
                <b>{lobby.extra ? 'On' : 'Off'}</b> · {EXTRAS[lobby.extra ? 1 : 0]?.[2]}
              </p>
            )}
          </div>
          <p className="oc-muted" role="status">
            {missing > 0
              ? `Waiting for ${amount(missing, 'more player')}`
              : allReady
                ? host
                  ? 'Everyone is ready'
                  : 'Everyone is ready · the host starts'
                : 'Waiting for everyone to be ready'}
          </p>
          {error && (
            <p className="alert" role="alert">
              {error}
            </p>
          )}
          {mine && (
            <button
              type="button"
              className="btn ghost"
              disabled={off}
              onClick={() => void send({ t: 'castle.ready', ready: !mine.ready })}
            >
              {mine.ready ? 'Not ready' : 'Ready'}
            </button>
          )}
          {host && (
            <button
              type="button"
              className="btn"
              disabled={off || !allReady}
              onClick={() => void send({ t: 'castle.start' })}
            >
              Start
            </button>
          )}
          <button
            type="button"
            className="go-text-link oc-leave"
            disabled={off}
            onClick={() => void send({ t: 'castle.leave' })}
          >
            Leave the table
          </button>
        </section>
      </main>
    </div>
  );
}
