/* What is said aloud and not shown. A voice reads a live region when its words change, and not what was
   in it when the page was drawn: so the words come a moment after it. */
import { useEffect, useRef, useState } from 'react';
import type { TableInfo, View } from '../protocol/generated/castle';
import { opening, spoken } from './announce';

const HEARD_MS = 100;

/** `of` tells one thing from the next, also when they read the same. */
export function Aloud({ words, of, className }: { words: string; of: string | number; className: string }) {
  const [said, setSaid] = useState({ of, words: '' }),
    timer = useRef<ReturnType<typeof setTimeout>>(null),
    // What follows within that moment is said along with it. Nothing is dropped for something newer.
    waiting = useRef<string[]>([]);
  useEffect(() => {
    if (words) waiting.current.push(words);
    timer.current ??= setTimeout(() => {
      timer.current = null;
      setSaid({ of, words: waiting.current.join(' ') });
      waiting.current = [];
    }, HEARD_MS);
  }, [of, words]);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      waiting.current = [];
    },
    [],
  );
  return (
    <p className={className} role="status">
      {said.words && <span key={said.of}>{said.words}</span>}
    </p>
  );
}

/** What each view of the table tells. */
export function TableAloud({ view, table, forYou }: { view: View; table: TableInfo; forYou: boolean }) {
  const [now, setNow] = useState(() => {
    const words = [...opening(view, table), ...spoken(view, table, -1, forYou)];
    return { view, of: 0, words, called: -1 };
  });
  let said = now;
  if (now.view !== view) {
    const called = now.view.active === now.view.you && now.view.phase === 'turn' ? now.view.turn : now.called;
    said = { view, of: now.of + 1, words: spoken(view, table, called, forYou), called };
    setNow(said);
  }
  return <Aloud className="go-sr ct-aloud" of={said.of} words={said.words.join(' ')} />;
}
