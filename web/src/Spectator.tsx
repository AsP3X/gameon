import { useEffect, useState } from 'react';
import type { DisplayBoard, DisplaySeat } from './protocol/generated';
import { scoreLine, scoreLegend, toneOf } from './tableview/dom';
import { Mascot } from './gameon/art';
import { displayRequest, DisplayError } from './tableview/display';
import {
  moments,
  awards,
  highlightMs,
  showdownMs,
  type Award,
  acceptFrame,
  type Frame,
  place,
  ranks,
  ramp,
  timeline,
  seatTime,
} from './displayTimeline';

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
function appear(ms: number, delay: number, duration = 580) {
  const x = 1 - (1 - ramp(ms - delay, duration)) ** 3;
  return { opacity: x, transform: 'translateY(' + (1 - x) * 1.15 + 'em) scale(' + (0.9 + x * 0.1) + ')' };
}
function Progress({ value }: { value: number }) {
  return (
    <div className="moment-progress">
      <div style={{ width: ramp(value, 1) * 100 + '%' }} />
    </div>
  );
}
function Highlight({ board, cards, ms, still }: { board: DisplayBoard; cards: Award[]; ms: number; still: boolean }) {
  const index = Math.floor(ms / highlightMs),
    award = cards[index],
    p = board.seats[award.seat];
  const t = still ? 1800 : ms % highlightMs;
  return (
    <>
      <section className="moment-highlight" style={{ opacity: ramp(highlightMs - t, 220) }}>
        <div className="moment-medal" style={appear(t, 0)}>
          <svg viewBox="0 0 240 272" aria-hidden="true">
            <path fill="var(--red-d)" d="M63 138 14 255l39-13 25 29 42-124 42 124 25-29 39 13-49-117Z" />
            <path fill="var(--red)" d="M79 151 39 247l14-5 43-85m65-6 40 96-14-5-43-85" />
            <circle cx="120" cy="111" r="96" fill="var(--night)" stroke="var(--gold)" strokeWidth="11" />
            <circle
              cx="120"
              cy="111"
              r="96"
              fill="none"
              stroke="var(--gold-bg)"
              strokeWidth="4"
              strokeDasharray="3 20"
            />
          </svg>
          <Avatar player={p} />
          {[0, 1, 2, 3].map((i) => (
            <i key={i} style={{ ...appear(t, 200 + i * 100), color: i % 2 ? p.color : undefined }}>
              ✦
            </i>
          ))}
        </div>
        <div style={appear(t, 170)}>
          <h1>{award.title}</h1>
          <h2 style={{ color: p.color }}>{p.name}</h2>
          <strong>{award.value}</strong>
          <div className="muted">{award.detail}</div>
        </div>
      </section>
      <footer>
        Round {board.round + 1} highlights
        <div className="moment-steps">
          {cards.map((a, i) => (
            <Progress key={a.title} value={still ? Number(i <= index) : ms / highlightMs - i} />
          ))}
        </div>
      </footer>
    </>
  );
}
function Showdown({ board, ms, still }: { board: DisplayBoard; ms: number; still: boolean }) {
  const rows = board.seats,
    order = ranks(rows),
    lead = rows[order[0]].total,
    gap = lead - rows[order[1]].total;
  const floor = Math.min(0, rows[order[order.length - 1]].total);
  const dense = rows.length > 5;
  return (
    <section className={'moment-duel' + (dense ? ' dense' : '')}>
      <div className="watch-head">
        <h1>One round left</h1>
        <span className="muted">
          {board.cards} {board.cards === 1 ? 'card' : 'cards'} each
        </span>
      </div>
      <div className="moment-grid" style={{ gridTemplateRows: 'repeat(' + rows.length + ',1fr)' }}>
        {order.map((i, k) => {
          const p = rows[i],
            diff = lead - p.total,
            g = still ? 1 : ramp(ms - 300 - (k * 3300) / rows.length, 710);
          const width = lead === floor ? 1 : (p.total - floor) / (lead - floor);
          return (
            <div key={i} className="moment-gap">
              <Avatar player={p} dealer={board.dealer === i} />
              <strong>{p.name}</strong>
              <div className="moment-bar">
                <div style={{ width: 100 * width * (1 - (1 - g) ** 3) + '%', backgroundColor: p.color }} />
              </div>
              <b style={{ opacity: g }}>{p.total}</b>
              <span style={{ opacity: g }} className={diff ? 'muted' : 'moment-gold'}>
                {diff ? diff + ' behind' : gap ? 'Leader' : 'Joint lead'}
              </span>
            </div>
          );
        })}
      </div>
      <div className="moment-gold" style={appear(still ? 6000 : ms, 3900)}>
        {gap ? gap + (gap === 1 ? ' point separates' : ' points separate') + ' the top two' : 'Tied for the lead'}
      </div>
      <Progress value={still ? 1 : ms / showdownMs} />
    </section>
  );
}
function Crown() {
  return (
    <svg className="moment-crown" aria-hidden="true" viewBox="0 0 100 74">
      <path fill="var(--gold)" d="M5 24 31 38 50 6 69 38 95 24 86 57H14Z" />
      <path fill="var(--gold-d)" d="M14 61h72v8H14z" />
      <path fill="var(--gold-ink)" d="m50 31 4 8 7 3-7 3-4 8-4-8-7-3 7-3z" />
      {[5, 50, 95].map((x) => (
        <circle key={x} cx={x} cy={x === 50 ? 6 : 24} r="5" fill="var(--gold)" />
      ))}
    </svg>
  );
}
function Podium({ board, ms }: { board: DisplayBoard; ms: number }) {
  const rows = board.seats,
    order = ranks(rows);
  const winners = order.filter((i) => place(rows, i) === 1);
  const top = order.filter((i) => place(rows, i) <= 3),
    rest = order.slice(top.length);
  const stage = top.length === 3 && winners.length === 1 ? [top[1], top[0], top[2]] : top;
  const rising = [...top].sort((a, b) => place(rows, b) - place(rows, a));
  const badges = winners.length ? awards(board, true) : [];
  const title =
    !winners.length || ms < 3400
      ? 'Final standings'
      : winners.length === 1
        ? rows[winners[0]].name + ' wins!'
        : 'Shared victory';
  return (
    <section className={'moment-final' + (top.length > 3 ? ' crowded' : '')}>
      <h1>{title}</h1>
      <div className="moment-stage">
        {stage.map((i) => {
          const p = rows[i],
            rank = place(rows, i),
            start = 490 + (2730 * rising.indexOf(i)) / Math.max(1, top.length - 1);
          return (
            <div key={i} style={appear(ms, top.length === 1 ? 800 : start, 820)}>
              <div className="moment-head">
                {rank === 1 && (
                  <div style={appear(ms, 4110 + (390 * winners.indexOf(i)) / Math.max(1, winners.length - 1))}>
                    <Crown />
                  </div>
                )}
                <Avatar player={p} />
              </div>
              <strong>{p.name}</strong>
              <div className={'moment-plinth podium-' + rank}>
                <b>{p.total}</b>#{rank}
              </div>
            </div>
          );
        })}
      </div>
      {rest.length > 0 && (
        <div className="moment-rest" style={appear(ms, top.length ? 4950 : 0)}>
          {rest.map((i) => (
            <span key={i}>
              #{place(rows, i)}　{rows[i].name} · {rows[i].total}
            </span>
          ))}
        </div>
      )}
      {badges.length > 0 && (
        <div className="moment-awards">
          {badges.map((a, j) => (
            <div key={a.title} style={appear(ms, 6000 + j * 1030)}>
              <b>✦</b>
              <div>
                <small>{a.title}</small>
                {rows[a.seat].name} · {a.title === 'Longest streak' ? a.value : a.detail}
              </div>
            </div>
          ))}
        </div>
      )}
      <Progress value={ms / 10600} />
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
  const tied = place(rows, order[1]) === 1;
  const winner =
    place(rows, order[0]) !== 1
      ? 'Final standings'
      : tied
        ? board.phase === 'final'
          ? 'Shared victory'
          : 'Shared lead'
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
          const top = result && rank === 1 && show === 1 && (settled || (to[0] === i && eased === 1));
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
                  const rank = place(seats, i);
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
  const scene = frame && moments(frame, now);
  const sequence = scene?.sequence;
  const details = frame?.snapshot.board.scoreboard;
  const playing = !details && !!sequence && !sequence.done;
  const ticking = !details && scene?.ticking;
  useEffect(() => {
    if (!ticking) return;
    let raf = 0;
    const advance = (at: number) => {
      setNow(at);
      raf = requestAnimationFrame(advance);
    };
    raf = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(raf);
  }, [ticking]);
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
        ) : scene?.highlight && reveal ? (
          <Highlight board={reveal.board} cards={scene.cards} ms={scene.after} still={still} />
        ) : scene?.showdown ? (
          <Showdown board={board} ms={scene.bidAge} still={still} />
        ) : scene?.ceremony ? (
          <Podium board={board} ms={still ? 10600 : scene.after} />
        ) : sequence && sequence.elapsed < 0 ? (
          <Reveal key={sequence.seat} board={board} seat={sequence.seat} ms={sequence.ms} still={still} />
        ) : (
          <Standings board={board} elapsed={elapsed} still={still} />
        ))}
    </main>
  );
}
