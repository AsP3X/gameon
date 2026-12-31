/* The names may change before the game goes public (its publisher has a say in that), so each is
   written once: a change of names must touch names.ts and nothing else, not even cardNames.ts beside it.
   What counts is what the page can show, its strings and its JSX text; a comment may call the game by its
   working title. */
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vite-plus/test';
import { parseSync } from 'vite-plus';
import { CARDS } from '../protocol/generated/castle';
import { cardName, theCard } from './cardNames';
import { DECK_NAME, GAME, MESSENGER } from './names';

const SRC = new URL('../', import.meta.url);
const files = (readdirSync(SRC, { recursive: true }) as string[])
  .map((name) => name.split('\\').join('/'))
  .filter((name) => /\.tsx?$/.test(name) && name !== 'castle/names.ts');
const read = (name: string): string => readFileSync(new URL(name, SRC), 'utf8');

/** Every string and every piece of JSX text in a source file; comments and names in code are not. */
function texts(name: string, source: string): string[] {
  const out: string[] = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (typeof node !== 'object' || node === null) return;
    const { type, value } = node as { type?: string; value?: unknown };
    if ((type === 'Literal' || type === 'JSXText') && typeof value === 'string') out.push(value);
    if (type === 'TemplateElement') out.push((value as { raw: string }).raw);
    Object.values(node).forEach(walk);
  };
  const { program, errors } = parseSync(name, source);
  expect(errors).toEqual([]);
  walk(program);
  return out;
}
const holds = (text: string, word: string): boolean => new RegExp(`(?<![\\w-])${word}(?![\\w-])`).test(text);

describe('the names', () => {
  const names = CARDS.map((card) => cardName(card.id));

  it('are there for all 90 cards, each its own', () => {
    expect(names.every((name) => /^[A-Z]/.test(name))).toBe(true);
    expect(new Set(names).size).toBe(90);
  });

  it('of the game is its two words, and stands in no other text of the page', () => {
    expect(`${GAME.first} ${GAME.second}`).toBe(GAME.name);
    const page = files.filter((name) => !/\.test\.tsx?$/.test(name));
    expect(page.length).toBeGreaterThan(100);
    expect(page.filter((name) => texts(name, read(name)).some((text) => text.includes(GAME.name)))).toEqual([]);
  });

  it(`of the ${MESSENGER} and of the cards stand in no other text of the game's pages`, () => {
    const found = files
      .filter((name) => name.startsWith('castle/'))
      .flatMap((name) =>
        texts(name, read(name)).flatMap((text) =>
          [MESSENGER, ...names].filter((word) => holds(text, word)).map((word) => `${name}: ${word} in "${text}"`),
        ),
      );
    expect(found).toEqual([]);
  });

  it('of the two decks stand in no other text of the page', () => {
    // Neither the name of a file, nor a player's castle at the head of a list.
    const deck = (text: string, word: string): boolean => holds(text.replace(/^\.\/\w+$|^Castle: /, ''), word);
    const found = files
      .filter((name) => name.startsWith('castle/') && !/\.test\.tsx?$/.test(name))
      .flatMap((name) =>
        texts(name, read(name)).flatMap((text) =>
          Object.values(DECK_NAME)
            .filter((word) => deck(text, word))
            .map((word) => `${name}: ${word} in "${text}"`),
        ),
      );
    expect(found).toEqual([]);
  });

  it('of a card stands in a sentence with "the", but for a title, and one face down has none', () => {
    const title = CARDS.findIndex((card) => /^(His|Her) /.test(cardName(card.id))),
      other = CARDS.findIndex((card) => !/^(His|Her) /.test(cardName(card.id)));
    expect(theCard(title)).toBe(cardName(title));
    expect(theCard(other)).toBe(`the ${cardName(other)}`);
    expect(theCard(null)).toBe('a face-down card');
  });

  it('would be found in a string, in a template and in JSX text, and are left alone in a comment', () => {
    const word = cardName(0);
    const source = (body: string): string[] => texts('a.tsx', body).filter((text) => holds(text, word));
    expect(source(`const a = 'The ${word} is here';`)).toHaveLength(1);
    expect(source(`const a = \`\${1} ${word}\`;`)).toHaveLength(1);
    expect(source(`const a = <b title="${word}">Take ${word}</b>;`)).toHaveLength(2);
    expect(source(`/* ${word} */ const ${word} = 1;`)).toEqual([]);
  });
});
