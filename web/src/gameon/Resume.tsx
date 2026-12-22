import type { Me } from '../protocol/generated';
import { AT } from '../router/addresses';
import { Link } from './Frame';
import { savedTitle, type SavedGame } from './saved';
/** A game that is not over: what it is, how far it got, and where it goes on. */
interface Resume {
  mode: string;
  line: string;
  to: string;
}

/** The way back into a game that is not over: a seat the server keeps, or the game saved on this device. */
export function resumeOf(me: Me | null, seated: boolean, saved: SavedGame | null): Resume | null {
  const active = me?.active ?? null,
    running = active?.kind === 'game',
    waiting = !running && (seated || active?.kind === 'lobby');
  if (running || waiting)
    return {
      mode: 'your table',
      line: running ? 'Game running · your seat is kept' : 'Waiting to start · your seat is kept',
      to: AT.online,
    };
  if (saved)
    return {
      mode: savedTitle(saved),
      line: `Round ${saved.round} of ${saved.rounds} · saved on this device`,
      to: AT.table,
    };
  return null;
}

/** The way back into a game that is not over: what it is, how far it got, and Continue. */
export function Jump({ resume }: { resume: Resume }) {
  return (
    <section className="go-jump" aria-labelledby="go-jump-title">
      <div className="go-jump-text">
        <h2 id="go-jump-title">
          <span className="go-sr">Jump back in: </span>Skull King
        </h2>
        <b>{resume.mode}</b>
        <span>{resume.line}</span>
      </div>
      <Link to={resume.to} className="btn go-btn">
        Continue
      </Link>
    </section>
  );
}
