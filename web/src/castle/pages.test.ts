/* What of the castle game is in everybody's first download. Its pages come when somebody opens the game
   (pages.ts), but a file that one of the frame's pages imports is there for every visitor, with all that
   it imports in turn, and nothing on the page shows it. */
import { existsSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { parseSync } from 'vite-plus';

const SRC = new URL('../', import.meta.url);

/** The files of `src` that these files name for more than types. What is asked for later is not among them. */
function importsOf(name: string): string[] {
  const { module, errors } = parseSync(name, readFileSync(new URL(name, SRC), 'utf8'));
  expect(errors).toEqual([]);
  const asked = [
    ...module.staticImports
      .filter(({ entries }) => !entries.length || entries.some((entry) => !entry.isType))
      .map((one) => one.moduleRequest.value),
    ...module.staticExports.flatMap(({ entries }) =>
      entries.flatMap((entry) => (entry.isType || !entry.moduleRequest ? [] : entry.moduleRequest.value)),
    ),
  ];
  return asked
    .filter((path) => path.startsWith('.'))
    .flatMap((path) => {
      const at = posix.join(posix.dirname(name), path),
        found = ['.ts', '.tsx', '/index.ts', ''].find(
          (end) => /\.tsx?$/.test(at + end) && existsSync(new URL(at + end, SRC)),
        );
      return found === undefined ? [] : at + found;
    });
}
function reach(from: string): Set<string> {
  const files = new Set([from]);
  // What is added on the way has its turn too.
  for (const name of files) for (const next of importsOf(name)) files.add(next);
  return files;
}

describe('what everybody loads of the castle game', () => {
  const first = [...reach('main.tsx')];

  it('is what the frame shows and does before it is opened, and nothing else', () => {
    expect(first.length).toBeGreaterThan(80);
    expect(first.filter((name) => name.startsWith('castle/')).toSorted()).toEqual([
      'castle/Loading.tsx',
      'castle/client.ts',
      'castle/clock.ts',
      'castle/code.ts',
      'castle/measures.ts',
      'castle/names.ts',
      'castle/own.ts',
      'castle/sitting.tsx',
      'castle/transport.ts',
      'castle/wire.ts',
      'castle/words.ts',
    ]);
  });

  it('is not its card table, which its pages take along', () => {
    const cards = 'protocol/generated/castle/cards.ts';
    expect(first).not.toContain(cards);
    expect([...reach('castle/pages.ts')]).toContain(cards);
  });
});
