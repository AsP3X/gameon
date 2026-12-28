/* The line across the top of the table: the way out, your turns, and the rules and the sound, which
   have an icon each on a wide window and one menu on a phone. */
import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode, Ref } from 'react';
import { useTitle } from '../gameon/Frame';
import { Icon } from '../gameon/icons';
import type { IconName } from '../gameon/icons';
import { Sound } from '../sound/sound';
import { prefs, savePrefs } from '../tableview/state';
import { Name } from './Name';
import { GAME } from './names';
import type { YourTurn } from './turns';

/** The app's one switch for its sounds, the same the other games turn (src/tableview/actions.ts). */
function useSound(): [on: boolean, turn: () => void] {
  const [on, setOn] = useState(!prefs.muted);
  return [
    on,
    () => {
      prefs.muted = !prefs.muted;
      savePrefs();
      Sound.setLevel();
      Sound.play(prefs.muted ? 'toggleOff' : 'toggleOn');
      setOn(!prefs.muted);
    },
  ];
}

/** A round button that is only an icon; what it does is written for those who can't see it. */
function IconButton(p: { icon: IconName; says: string; on: () => void; ref?: Ref<HTMLButtonElement> }) {
  return (
    <button type="button" className="ct-icon" ref={p.ref} onClick={p.on}>
      <Icon name={p.icon} />
      <span className="go-sr">{p.says}</span>
    </button>
  );
}

const RULES = 'Rules and all the cards';

/** The phone's menu. It closes with Escape, and when something beside it is pressed or gets the keyboard. */
function Menu({ onRules }: { onRules: () => void }) {
  const [open, setOpen] = useState(false),
    [on, turn] = useSound(),
    menu = useRef<HTMLDivElement>(null),
    opener = useRef<HTMLButtonElement>(null),
    id = useId();
  useEffect(() => {
    if (!open) return;
    const beside = (e: Event): void => {
      if (e.target instanceof Node && !menu.current?.contains(e.target)) setOpen(false);
    };
    // Wherever the keyboard is: a press on nothing in the menu leaves it on the page.
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      // The table puts a picked card back with the same key: this one is used up, and comes here first.
      e.preventDefault();
      setOpen(false);
      opener.current?.focus();
    };
    document.addEventListener('pointerdown', beside);
    document.addEventListener('focusin', beside);
    document.addEventListener('keydown', onKey, { capture: true });
    return () => {
      document.removeEventListener('pointerdown', beside);
      document.removeEventListener('focusin', beside);
      document.removeEventListener('keydown', onKey, { capture: true });
    };
  }, [open]);
  return (
    <div className="ct-menu" ref={menu}>
      <button
        type="button"
        className="ct-icon"
        ref={opener}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <Icon name="more" />
        <span className="go-sr">Menu</span>
      </button>
      <div className="ct-menu-list" id={id} hidden={!open}>
        {open && (
          <>
            <button type="button" onClick={onRules}>
              <Icon name="book" />
              {RULES}
            </button>
            <button type="button" role="switch" aria-checked={on} onClick={turn}>
              <Icon name={on ? 'volume' : 'volumeOff'} />
              Sound
              <span className="ct-switch" aria-hidden="true" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function Tools({ onRules }: { onRules: () => void }) {
  const [on, turn] = useSound();
  return (
    <div className="ct-tools">
      <button type="button" className="ct-icon" role="switch" aria-checked={on} onClick={turn}>
        <Icon name={on ? 'volume' : 'volumeOff'} />
        <span className="go-sr">Sound</span>
      </button>
      <IconButton icon="book" says={RULES} on={onRules} />
    </div>
  );
}

export function Top(p: {
  wide: boolean;
  turn: YourTurn;
  /** Who began the game: 'you', or somebody's name. Null once that tells nothing any more. */
  begins: 'you' | { name: string } | null;
  leaveRef: Ref<HTMLButtonElement>;
  onLeave: () => void;
  onRules: () => void;
}): ReactNode {
  // As much of the bar as you have turns behind you: all of it after your last.
  const played = p.turn.away === null ? p.turn.of : p.turn.number - 1;
  const title = useTitle(`GameOn · ${GAME.name} · The table`);
  return (
    <header className="ct-top">
      <IconButton icon="x" says="Leave the table" on={p.onLeave} ref={p.leaveRef} />
      <h1 className={p.wide ? 'ct-logo' : 'go-sr'} tabIndex={-1} ref={title}>
        {GAME.first} <span>{GAME.second}</span>
      </h1>
      <div className="ct-turns">
        <p className="ct-turn">
          Turn {p.turn.number} of {p.turn.of}
        </p>
        {p.begins && (
          <p className="ct-begins">
            {p.begins === 'you' ? (
              'You begin'
            ) : (
              <>
                <Name hugs>{p.begins.name}</Name> begins
              </>
            )}
          </p>
        )}
      </div>
      <span className="ct-bar" aria-hidden="true">
        <span style={{ width: `${(played / p.turn.of) * 100}%` }} />
      </span>
      {p.wide ? <Tools onRules={p.onRules} /> : <Menu onRules={p.onRules} />}
    </header>
  );
}
