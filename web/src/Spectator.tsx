import { useEffect, useState } from 'react';
import type { DisplayBoard, DisplaySeat } from './protocol/generated';
import { scoreLine, scoreLegend, toneOf } from './tableview/dom';
import { Mascot } from './gameon/art';
import { displayRequest, DisplayError } from './tableview/display';
import { acceptFrame, type Frame, place, ranks, ramp, timeline, seatTime } from './displayTimeline';

const signed = (value: number) => (value > 0 ? '+' + value : String(value));
function Meter({ count, total }: { count: number; total: number }) {
  return (
    <div className="watch-meter">
      {Array.from({ length: total }, (_, i) => (
        <i key={i} className={i < count ? 'lit' : ''} />
      ))}
    </div>
  );
}
function Avatar({ player, dealer = false }: { player: DisplaySeat; dealer?: boolean }) {
  return (
    <span className="watch-face" style={{ backgroundColor: player.color }}>
      {Array.from(player.name)[0]?.toUpperCase()}
      {dealer && <b>D</b>}
    </span>
  );
}
function Reveal({ board, seat, ms, still }: { board: DisplayBoard; seat: number; ms: number; still: boolean }) {
  const p = board.seats[seat],
    made = p.bid === p.won;
  const t = still ? 2400 : (ms * 2400) / seatTime(board.seats.length);
  const base = p.delta - p.bonus;
  const delta = Math.round(base * ramp(t - 240, 820) + p.bonus * ramp(t - 1120, 440));
  return (
    <>
      <article className={'watch-reveal ' + (made ? 'hit' : 'miss')}>
        <aside>
          <div className="watch-hero">
            <Avatar player={p} />
            <b>{made ? '✓' : '−'}</b>
            {made &&
              Array.from({ length: 8 }, (_, i) => (
                <i key={i} style={{ rotate: i * 45 + 'deg' }}>
                  ✦
                </i>
              ))}
          </div>
          <h2 style={{ color: p.color }}>{p.name}</h2>
        </aside>
        <div className="watch-detail">
          {p.streak >= 2 && <span className="watch-streak">♨　{p.streak} bids in a row</span>}
          <h1>{made ? 'Made the bid!' : 'Missed by ' + Math.abs((p.bid ?? 0) - (p.won ?? 0))}</h1>
          <strong className="watch-delta">{signed(delta)}</strong>
          Bid {p.bid}　·　Won {p.won} {p.won === 1 ? 'trick' : 'tricks'}
          <div className="watch-break">
            {signed(base)} {made ? 'for the bid' : 'for the miss'}{' '}
            {p.bonus !== 0 && <span style={{ opacity: ramp(t - 1050, 200) }}>　✦ {signed(p.bonus)} bonus</span>}
          </div>
          <div className="watch-line">
            <small>TOTAL POINTS</small>
            <span>{p.total - p.delta}　→</span>
            <strong>{p.total - p.delta + delta}</strong>
          </div>
        </div>
      </article>
      <footer>
        Round {board.round + 1}　/　Player {seat + 1} of {board.seats.length}
        <Meter count={seat + 1} total={board.seats.length} />
      </footer>
    </>
  );
}
function Podium({ board }: { board: DisplayBoard }) {
  const seats = board.seats;
  const order = ranks(seats);
  const winners = order.filter((i) => place(seats, i) === 1);
  const top = order.slice(0, Math.max(3, winners.length));
  const rest = order.slice(top.length);
  return (
    <section className="watch-final">
      <h1>{winners.length === 1 ? seats[order[0]].name + ' wins!' : 'Shared victory!'}</h1>
      <p>{board.rounds} rounds complete</p>
      <div className={'watch-podium' + (top.length > 3 ? ' shared' : '')}>
        {top.map((i, k) => {
          const rank = place(seats, i);
          return (
            <div key={i} style={{ order: winners.length === 1 && top.length === 3 ? [1, 0, 2][k] : k }}>
              <Avatar player={seats[i]} />
              <strong>{seats[i].name}</strong>
              <div className={'place-' + rank}>
                <b>{rank === 1 ? '♛' : '#' + rank}</b> {seats[i].total}
              </div>
            </div>
          );
        })}
      </div>
      <div className="watch-rest">
        {rest.map((i) => (
          <span key={i}>
            #{place(seats, i)}　{seats[i].name}　{seats[i].total}
          </span>
        ))}
      </div>
    </section>
  );
}

function useMedia(query: string) {
  const [value, set] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query);
    const change = () => set(media.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, [query]);
  return value;
}

function Standings({ board, elapsed, still }: { board: DisplayBoard; elapsed: number; still: boolean }) {
  const rows = board.seats,
    order = ranks(rows),
    before = ranks(rows, true);
  const { focus, eased, move } = timeline(board, elapsed + rows.length * seatTime(rows.length));
  const split = useMedia('(min-aspect-ratio: 6/5) and (min-width: 900px)') && rows.length >= 7;
  const perColumn = split ? Math.ceil(rows.length / 2) : rows.length;
  const result = board.phase === 'result' || board.phase === 'final';
  const from = move?.from ?? (elapsed < 1100 ? before : order),
    to = move?.to ?? from;
  const tricks = board.destroyed + rows.reduce((sum, s) => sum + (s.won ?? 0), 0);
  const leader = rows[order[0]];
  const tied = leader.total === rows[order[1]].total;
  const winner = tied
    ? 'Shared lead'
    : leader.name +
      (board.phase === 'final' ? ' wins!' : before[0] === order[0] ? ' leads' : ' takes the lead') +
      (board.phase === 'final' ? '' : ' by ' + (leader.total - rows[order[1]].total) + ' points');
  const moving = move && focus !== -1 && !still;
  const caption = moving
    ? rows[focus].name + ' moves up to #' + place(rows, focus)
    : result
      ? move || elapsed < 1100
        ? 'Round points added'
        : winner
      : board.phase === 'bidding'
        ? 'Bids stay hidden until everyone locks in'
        : board.phase === 'provisional'
          ? 'Provisional counts'
          : board.destroyed
            ? board.destroyed + ' destroyed'
            : board.cards + ' cards each';
  return (
    <>
      <div className="watch-head">
        <h1>
          {board.phase === 'final'
            ? 'Final scores'
            : 'Round ' + (board.round + 1) + (result ? ' results' : ' of ' + board.rounds)}
        </h1>
        <div>
          <Meter count={tricks} total={board.cards} />
          {board.phase === 'bidding'
            ? 'Waiting for bids'
            : tricks + ' of ' + board.cards + ' tricks ' + (board.phase === 'provisional' ? 'entered' : 'complete')}
        </div>
      </div>
      <div className={split ? 'watch-labels split' : 'watch-labels'}>
        {[0, ...(split ? [1] : [])].map((column) => (
          <div key={column} className="watch-columns watch-label">
            <span>#</span>
            <span>PLAYER</span>
            <span>BID</span>
            <span>TRICKS</span>
            <span>{result ? 'ROUND' : 'STATUS'}</span>
            <span className="watch-phone">BID / WON</span>
            <span>POINTS</span>
          </div>
        ))}
      </div>
      <section className={'watch-rows' + (rows.length > 5 ? ' many' : '') + (split ? ' split' : '')}>
        {rows.map((p, i) => {
          const old = from.indexOf(i),
            next = to.indexOf(i),
            position = (old % perColumn) + ((next % perColumn) - (old % perColumn)) * eased,
            column = Math.floor(old / perColumn) + (Math.floor(next / perColumn) - Math.floor(old / perColumn)) * eased;
          const active = moving && focus === i;
          const shift = old !== next && !active && eased > 0 && eased < 1 ? Math.sin(eased * Math.PI) : 0;
          const left = (p.bid ?? 0) - (p.won ?? 0);
          const status =
            p.bid == null
              ? 'Hidden'
              : p.won == null
                ? 'Unset'
                : left > 0
                  ? left + ' to go'
                  : left < 0
                    ? 'Over bid'
                    : 'On bid';
          const rank = place(rows, i),
            settled = !move && elapsed >= 1100;
          const previous = rows.filter((s) => s.total - s.delta > p.total - p.delta).length + 1;
          const arrow = settled && result && rank !== previous ? (rank < previous ? '↑' : '↓') : '';
          const show = settled || !result ? rank : (eased === 1 ? next : old) + 1;
          const top = result && show === 1 && (settled || (to[0] === i && eased === 1));
          return (
            <div
              key={i}
              className={'watch-slot' + (active ? ' focus' : '')}
              style={{
                height: 100 / perColumn + '%',
                transform: 'translate(' + column * 100 + '%, ' + position * 100 + '%)',
                opacity: 1 - shift * 0.55,
              }}
            >
              <div
                className={'watch-columns watch-row' + (top ? ' winner' : '')}
                style={{ outlineColor: active ? p.color : undefined, transform: 'scale(' + (1 - shift * 0.05) + ')' }}
              >
                <span>{show}</span>
                <div className="watch-name">
                  <Avatar player={p} dealer={board.dealer === i} />
                  <div>
                    <strong>{p.name}</strong>
                    <small className="watch-phone">
                      {arrow} {result ? signed(p.delta) : status}
                    </small>
                  </div>
                  {top && <b>♛</b>}
                  <em className={rank < previous ? 'up' : 'down'}>{arrow}</em>
                </div>
                <span>{p.bid ?? '–'}</span>
                <span>{p.won ?? '–'}</span>
                <span
                  className={
                    result ? (p.delta >= 0 ? 'up' : 'down') : 'watch-status ' + (status === 'On bid' ? 'on' : '')
                  }
                >
                  {result ? signed(p.delta) : status}
                </span>
                <span className="watch-phone">
                  {p.bid ?? '–'} / {p.won ?? '–'}
                </span>
                <strong>{result ? Math.round(p.total - p.delta * (1 - ramp(elapsed, 650))) : p.total}</strong>
              </div>
            </div>
          );
        })}
      </section>
      <footer>
        <span>⚑　{caption}</span>
        {result && board.phase !== 'final' && <small>Next up　·　Round {board.round + 2}</small>}
      </footer>
    </>
  );
}

function Scoreboard({ board }: { board: DisplayBoard }) {
  const { seats, scoreboard = [] } = board;
  const running = seats.map(() => 0);
  const order = ranks(seats);
  return (
    <>
      <section
        className="watch-scoreboard"
        style={{ '--players': seats.length, '--rounds': scoreboard.length } as React.CSSProperties}
      >
        <div className="tablewrap">
          <table aria-label="Completed rounds">
            <thead>
              <tr>
                <th scope="col">Rd</th>
                {seats.map((p, i) => {
                  const rank = order.indexOf(i) + 1;
                  return (
                    <th key={i} scope="col">
                      <div className="score-player">
                        <span className={'rank r' + rank} aria-label={'Rank ' + rank}>
                          {rank}
                        </span>
                        <span className="score-name" title={p.name}>
                          {p.name}
                        </span>
                      </div>
                      <div className="score-player">
                        <span
                          className="total"
                          style={{ color: `light-dark(color-mix(in srgb, ${p.color} 58%, black), ${p.color})` }}
                        >
                          {p.total}
                        </span>
                        {i === board.dealer && board.phase !== 'final' && (
                          <span className="score-dealer" aria-label="Current dealer">
                            D
                          </span>
                        )}
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {scoreboard.map((row, r) => (
                <tr key={r}>
                  <td>
                    {r + 1}
                    <small className="muted">{row.cards}c</small>
                  </td>
                  {row.cells.map((c, i) => {
                    running[i] += c.points;
                    return (
                      <td key={i} className="cell">
                        <div className="score-player">
                          {row.dealer === i && (
                            <span className="score-dealer" aria-label="Dealer">
                              D
                            </span>
                          )}
                          <b className={toneOf(c.points)}>{signed(c.points)}</b>
                        </div>
                        <small>{scoreLine(c.bid, c.won, c.bonus, c.wager, running[i])}</small>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!scoreboard.length && <p className="muted">Scores appear after the first round.</p>}
      </section>
      {!!scoreboard.length && <small className="muted watch-legend">{scoreLegend}</small>}
    </>
  );
}

export function Spectator({ viewer }: { viewer: string }) {
  const [frame, setFrame] = useState<Frame>();
  const [notice, setNotice] = useState('Connecting…');
  const [now, setNow] = useState(() => performance.now());
  const [still, setStill] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)');
    const motion = () => setStill(media.matches);
    media.addEventListener('change', motion);
    let timer: number,
      closed = false,
      backoff = 1000;
    async function poll() {
      try {
        if (!/^[a-f0-9]{64}$/.test(viewer)) throw new DisplayError(404);
        const data = await displayRequest({ op: 'read', viewer });
        if (closed) return;
        if (data.op !== 'snapshot') throw Error();
        const snapshot = data.snapshot,
          received = performance.now();
        setNow(received);
        setFrame((prev) => acceptFrame(prev, snapshot, received));
        setNotice(snapshot.stale ? 'Waiting for the host to reconnect…' : '');
        backoff = 1000;
      } catch (e) {
        if (closed) return;
        if (e instanceof DisplayError && e.status === 404) {
          setFrame(undefined);
          setNotice('This display has ended.');
          return;
        }
        setNotice('Reconnecting…');
        backoff = Math.min(10000, backoff * 2);
      }
      if (!closed) timer = window.setTimeout(() => void poll(), backoff);
    }
    void poll();
    return () => {
      closed = true;
      clearTimeout(timer);
      media.removeEventListener('change', motion);
    };
  }, [viewer]);
  const reveal = frame?.snapshot.reveal;
  const age = Math.max(0, now - (frame?.origin ?? 0));
  const sequence = reveal && timeline(reveal.board, age);
  const details = frame?.snapshot.board.scoreboard;
  const playing = !details && !!sequence && !sequence.done;
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const advance = (at: number) => {
      setNow(at);
      raf = requestAnimationFrame(advance);
    };
    raf = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(raf);
  }, [playing]);
  const board = playing ? reveal?.board : frame?.snapshot.board;
  const elapsed = playing && !still && sequence ? sequence.elapsed : 1e6;
  return (
    <main className="watch">
      <header>
        <Mascot />
        SKULL KING
        {details && <h1>Scoreboard</h1>}
      </header>
      {notice && <p role="status">{notice}</p>}
      {board &&
        (details ? (
          <Scoreboard board={board} />
        ) : !playing && board.phase === 'final' ? (
          <Podium board={board} />
        ) : sequence && sequence.elapsed < 0 ? (
          <Reveal key={sequence.seat} board={board} seat={sequence.seat} ms={sequence.ms} still={still} />
        ) : (
          <Standings board={board} elapsed={elapsed} still={still} />
        ))}
    </main>
  );
}
