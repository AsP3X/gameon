/* What is said aloud and not shown. A voice reads a live region when its words change, and not what was
   in it when the page was drawn: so the words come a moment after it. */
import { useEffect, useState } from 'react';
import type { TableInfo, View } from '../protocol/generated/castle';
import { spoken } from './announce';

const HEARD_MS = 100;

function Later({ words }: { words: string }) {
  const [said, setSaid] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSaid(words), HEARD_MS);
    return () => clearTimeout(timer);
  }, [words]);
  return said;
}

/** `of` tells one thing from the next, also when they read the same. */
export const Aloud = ({ words, of, className }: { words: string; of: string | number; className: string }) => (
  <p className={className} role="status">
    {words && <Later key={of} words={words} />}
  </p>
);

/** What each view of the table tells. */
export function TableAloud({ view, table }: { view: View; table: TableInfo }) {
  const [now, setNow] = useState({ view, of: 0, words: spoken(view, table), called: -1 });
  let said = now;
  if (now.view !== view) {
    const called = now.view.active === now.view.you && now.view.phase === 'turn' ? now.view.turn : now.called;
    said = { view, of: now.of + 1, words: spoken(view, table, called), called };
    setNow(said);
  }
  return <Aloud className="go-sr ct-aloud" of={said.of} words={said.words.join(' ')} />;
}
