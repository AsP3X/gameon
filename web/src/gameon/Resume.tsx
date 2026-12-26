import type { Me } from '../protocol/generated';
import { AT } from '../router/addresses';
import { Link } from './Frame';
import { Icon } from './icons';
import { savedTitle, type SavedGame } from './saved';
/** A game that is not over: what it is, how far it got, and where it goes on. */
export interface Resume {
  /** Which of the game's ways it is played. Left out where the line says it. */
  mode?: string;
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

/**
 * The way back into a game that is not over: which game, what it is, how far it got, and Continue.
 * At the game's own home (`home`) its name is above already, and the card is titled with what it does.
 */
export function Jump({ resume, game, home = false }: { resume: Resume; game: string; home?: boolean }) {
  return (
    <section className={home ? 'go-jump ch-jump' : 'go-jump'} aria-labelledby="go-jump-title">
      {home && <Icon name="rotate" />}
      <div className="go-jump-text">
        <h2 id="go-jump-title">
          {home ? (
            'Jump back in'
          ) : (
            <>
              <span className="go-sr">Jump back in: </span>
              {game}
            </>
          )}
        </h2>
        {resume.mode && <b>{resume.mode}</b>}
        <span>{resume.line}</span>
      </div>
      {home ? (
        <Link to={resume.to} className="ch-jump-go">
          <span className="go-sr">Continue</span>
          <Icon name="chevronRight" />
        </Link>
      ) : (
        <Link to={resume.to} className="btn go-btn">
          Continue
        </Link>
      )}
    </section>
  );
}
