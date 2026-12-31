/* The online screens share a page with the table renderer's stylesheet. A class of theirs that
   tavern.css already styles for something else is drawn with those rules too, and no DOM test sees
   it: the ladder once came out shrunk and faint, as the how-to-play sheet's `.ladder`, with the
   standings' `.rank` for its numbers. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vite-plus/test';

/** A stylesheet without its comments: a class that is only talked about is not styled. */
const sheet = (name: string): string =>
  readFileSync(new URL(`./${name}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const styles = (css: string, name: string): boolean => new RegExp(`\\.${name}(?![\\w-])`).test(css);

/** The classes online.css introduces for the ranked screens, each meant to be styled by it alone. */
const RANKED = ['rating', 'unrated', 'searching', 'queue-seat', 'queue-seats', 'end-rating'];

describe('the class names of the ranked screens', () => {
  it('are styled by online.css and by nothing in the table renderer', () => {
    const tavern = sheet('tavern.css'),
      online = sheet('online.css');
    expect(RANKED.filter((name) => !styles(online, name))).toEqual([]);
    expect(RANKED.filter((name) => styles(tavern, name))).toEqual([]);
    // The two names that were taken, so the check is known to bite.
    expect(styles(tavern, 'ladder') && styles(tavern, 'rank')).toBe(true);
    expect(styles(online, 'ladder') || styles(online, 'rank')).toBe(false);
  });
});

/** The classes gameon.css introduces for the profile and the ladder, which are pages of the frame. */
const W5 = [
  'go-who',
  'go-card',
  'go-quarter',
  'go-lines',
  'go-best',
  'go-played',
  'go-account-card',
  'go-ladder-list',
  'go-ladder-rank',
  'go-ladder-rating',
];

describe('the class names of the profile and the ladder', () => {
  it('are styled by gameon.css and by nothing in the table renderer', () => {
    const tavern = sheet('tavern.css'),
      gameon = sheet('gameon.css');
    expect(W5.filter((name) => !styles(gameon, name))).toEqual([]);
    expect(W5.filter((name) => styles(tavern, name))).toEqual([]);
  });

  it("take the five lines' cells back from the scoresheet's table", () => {
    // tavern.css styles every `th` and `td` of the page for the scoresheet: upper case, a grey
    // first column, a sticky cell. The five lines are a table too, and came out drawn like one.
    const tavern = sheet('tavern.css'),
      gameon = sheet('gameon.css');
    expect(/(^|\n)th,\s*td\s*\{/.test(tavern)).toBe(true);
    const own = /#gameon \.go-lines :is\(th, td\) \{([^}]*)\}/.exec(gameon)?.[1] ?? '';
    for (const taken of ['position: static', 'border: 0', 'background: none', 'text-transform: none'])
      expect(own).toContain(taken);
  });
});

/** The classes gameon.css introduces for the four pages the footer leads to. */
const FOOTER_PAGES = ['go-suggest', 'go-plus', 'go-doc', 'go-doc-block', 'go-doc-way', 'go-saved'];

describe("the class names of the footer's pages", () => {
  it('are styled by their own stylesheet and by nothing in the table renderer', () => {
    const tavern = sheet('tavern.css'),
      gameon = sheet('gameon.css');
    expect(FOOTER_PAGES.filter((name) => !styles(gameon, name))).toEqual([]);
    expect(FOOTER_PAGES.filter((name) => styles(tavern, name))).toEqual([]);
  });
});

describe('the way cards on a wide window', () => {
  it('are one column, as wide as it is: the list has one rule, at every width', () => {
    // It once became a grid from 1280 px, for the home. The online index has the same list, and its
    // three doors came out as wide as their own lines, each a different width.
    const rules = loaded.flatMap((name) =>
      [...sheet(name).matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(([, rule = '', body = '']) =>
        styles(rule, 'sk-ways') ? [`${name}: ${body}`] : [],
      ),
    );
    expect(rules).toHaveLength(1);
    expect(rules[0]).toMatch(/^skullking\.css:\s*display: flex;\s*flex-direction: column;/);
  });
});

describe('the bar at the foot of a screen', () => {
  it('is as wide as the column above it', () => {
    // The column is `.wrap` less its padding. The bar was the whole 560 px, so on anything wider
    // than a phone its button stood 16 px out on each side of the field above it.
    const tavern = sheet('tavern.css');
    const px = (rule: RegExp): number => Number(rule.exec(tavern)?.[1] ?? Number.NaN);
    const wrap = px(/\.wrap \{[^}]*max-width: (\d+)px;/),
      pad = px(/\.wrap \{[^}]*padding-inline: (\d+)px;/),
      bar = px(/\.footbar > div \{[^}]*max-width: (\d+)px;/);
    expect(bar).toBe(wrap - 2 * pad);
  });
});

describe('the final scores on a desk window', () => {
  /** The body of the rule for `selector` inside the desk block of responsive.css. */
  const desk = sheet('responsive.css').split('@media (min-width: 1024px) {')[1] ?? '';
  const rule = (selector: string): string => new RegExp(`${selector} \\{([^}]*)\\}`).exec(desk)?.[1] ?? '';
  const row = (selector: string): number[] =>
    (/grid-row: ([^;]+);/.exec(rule(selector))?.[1] ?? '').split('/').map((n) => Number(n.trim()));

  it('give the solo note a place of its own and do not stretch its pill', () => {
    // The note had no place in the grid: it fell into a row that takes up the room, and its pill
    // was stretched into a green disc above the winner.
    expect(/\.end-rating,\s*\.end-note \{[^}]*grid-column: 2;[^}]*grid-row: 5;/.test(desk)).toBe(true);
    expect(/\.end-note \{[^}]*align-items: center;/.test(sheet('skullking.css'))).toBe(true);
  });

  it('share their rows with the winner, so the awards never push the buttons away', () => {
    // Six awards are three rows. They had rows of their own under the winner's, and the buttons in
    // the last of them: the buttons came out 200 px under the winner.
    const [hero, heroEnd] = row('\\.hero-win'),
      [awards, awardsEnd] = row('\\.awards'),
      [actions] = row('\\.end-actions');
    expect(heroEnd).toBeGreaterThan(awards);
    expect(awards).toBeGreaterThan(hero);
    expect(awardsEnd).toBeGreaterThan(actions);
  });
});

/** The bare names Ocho's pages put next to an `oc-` class: a card's size and colour, the clock's way. */
const OCHO_BARE = ['sm', 'md', 'lg', 'red', 'blue', 'green', 'yellow', 'black', 'back', 'ccw'];

describe("the class names of Ocho's pages", () => {
  it('are their own: no other stylesheet styles a bare name they use, and none of them is `oc-`', () => {
    const ocho = sheet('ocho.css');
    // A bare name styled by itself, not as part of another class's rule, would reach Ocho's cards.
    const alone = (css: string, name: string): boolean =>
      new RegExp(`(^|[\\s,>+~(])\\.${name}(?![\\w-])`, 'm').test(css);
    for (const other of ['tavern.css', 'online.css', 'gameon.css', 'responsive.css', 'skullking.css']) {
      const css = sheet(other);
      expect(OCHO_BARE.filter((name) => alone(css, name))).toEqual([]);
      expect(styles(css, 'oc-[a-z-]+')).toBe(false);
    }
    // The two that were taken: Skull King's `.lead` and `.num` once moved Ocho's leader over its top bar.
    expect(alone(sheet('tavern.css'), 'lead') && alone(sheet('tavern.css'), 'num')).toBe(true);
    expect(alone(ocho, 'lead') || alone(ocho, 'num') || /\.oc-[\w-]+\.(lead|num)(?![\w-])/.test(ocho)).toBe(false);
  });
});

describe("the bar over Ocho's table", () => {
  it('lies over all that comes after it, or its menu opens behind the table', () => {
    // The bar rises in with `both`: a filled animation of transform or opacity makes it a stacking
    // context for good, and the menu's own z-index counts only inside it. The felt, the match score
    // and the colour card once lay over the menu, and "Games" could not be pressed.
    const levels = [...sheet('ocho.css').matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(([, rule = '', body = '']) => {
      const level = /(?:^|[\s;])z-index: (-?\d+);/.exec(body)?.[1];
      return level === undefined ? [] : [{ rule: rule.trim(), level: Number(level) }];
    });
    const bar = levels.find(({ rule }) => rule === '.oc-top')?.level ?? 0;
    // Inside the bar.
    const others = levels.filter(({ rule }) => rule !== '.oc-top' && rule !== '.oc-menu');
    expect(others.map(({ rule }) => rule)).toEqual(expect.arrayContaining(['.oc-fx', '.oc-namer']));
    expect(others.filter(({ level }) => level >= bar)).toEqual([]);
  });
});

describe("the line that says what Ocho's page waits for", () => {
  it('is lime on the dark table alone: the match score is a light page in the light theme', () => {
    // The match score has the same line under its rows, and it was lime on almost white there: 1.21 to 1.
    const rules = loaded.flatMap((name) =>
      [...sheet(name).matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(([, rule = '', body = '']) =>
        /(?:^|[\s;])color: var\(--lime\);/.test(body) ? rule.split(',').map((one) => one.trim()) : [],
      ),
    );
    expect(rules.filter((rule) => styles(rule, 'oc-status'))).toEqual(['#gameon .oc-table-page .oc-status']);
  });
});

/** The stylesheets a source file loads, by their file names. */
const loadedBy = (file: string): string[] =>
  [...readFileSync(new URL(file, import.meta.url), 'utf8').matchAll(/^import '\.\.?\/styles\/([\w-]+\.css)'/gm)].map(
    (m) => m[1] ?? '',
  );
/** What every visitor has, and what comes with the castle game. */
const first = loadedBy('../main.tsx'),
  later = loadedBy('../castle/pages.ts');
/** Every stylesheet the page can have. */
const loaded = [...first, ...later];

describe("the castle game's stylesheets", () => {
  it('come with the game, but for the one that is needed until it is here', () => {
    expect(later).toEqual([
      'castle.css',
      'castle-home.css',
      'castle-table.css',
      'castle-count.css',
      'castle-win.css',
      'castle-rules.css',
    ]);
    expect(first.filter((name) => name.startsWith('castle'))).toEqual(['castle-loading.css']);
  });
});

describe("the class names of the castle's cards", () => {
  it('all begin with `ca-`, and no other stylesheet styles one', () => {
    const castle = sheet('castle.css').replace(/url\([^)]*\)/g, '');
    const names = [...castle.matchAll(/\.([a-z][\w-]*)/gi)].map((m) => m[1] ?? '');
    expect(names.length).toBeGreaterThan(30);
    expect(names.filter((name) => !name.startsWith('ca-'))).toEqual([]);
    expect(loaded).toContain('castle.css');
    expect(loaded.length).toBeGreaterThan(5);
    for (const other of loaded.filter((name) => name !== 'castle.css'))
      expect(styles(sheet(other), 'ca-[a-z-]+'), other).toBe(false);
  });

  it('each have a rule: the arrow in "10 → 6" once lost its own and was a black smudge', () => {
    const castle = sheet('castle.css');
    for (const file of ['cards.tsx', 'signs.tsx']) {
      const source = readFileSync(new URL(`../castle/${file}`, import.meta.url), 'utf8').replace(
        /\/\*[\s\S]*?\*\//g,
        '',
      );
      // A name that is put together, as `ca-${deck}`, ends in its dash.
      const names = [...new Set([...source.matchAll(/(?<![\w-])ca-[a-z][a-z-]*/g)].map(([name]) => name))];
      expect(names.length).toBeGreaterThan(10);
      expect(names.filter((name) => !name.endsWith('-') && !styles(castle, name))).toEqual([]);
    }
  });

  it('take every colour from tokens.css', () => {
    const castle = sheet('castle.css');
    expect(castle.match(/#[0-9a-f]{3,8}\b|\b(?:rgb|hsl)a?\(/gi)).toBeNull();
    const tokens = sheet('tokens.css'),
      used = new Set([...castle.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1] ?? '')),
      // What castle.css sets, or a card's own style, is no token: its width, the letters of its name and
      // the colours of its up to three shields, which are tokens themselves. The page rings a key it can use.
      own = new Set([...castle.matchAll(/(--[\w-]+):/g)].map((m) => m[1] ?? ''));
    const unknown = [...used].filter((name) => !own.has(name) && !tokens.includes(`${name}:`));
    expect(unknown.sort()).toEqual(['--ca-ring', '--letters', '--one', '--three', '--two', '--w']);
  });
});

/* The castle game's screens were built side by side, each with a stylesheet and a prefix of its own.
   A sheet may have nothing in it yet. */
const SCREENS = [
  { file: 'castle-home.css', prefix: 'ch-' },
  { file: 'castle-table.css', prefix: 'ct-' },
  { file: 'castle-count.css', prefix: 'cc-' },
  { file: 'castle-win.css', prefix: 'cw-' },
  { file: 'castle-rules.css', prefix: 'cr-' },
  { file: 'castle-loading.css', prefix: 'cl-' },
];

/** With the home that the three games share. It is everybody's, and has a prefix of its own too. */
const PREFIXED = [...SCREENS, { file: 'game-home.css', prefix: 'gh-' }];

/** The selectors of a stylesheet, one by one. A step of an animation is none. */
const selectors = (css: string): string[] =>
  [...css.matchAll(/([^{};]+)\{/g)]
    .map((m) => (m[1] ?? '').trim())
    .filter((rule) => !rule.startsWith('@') && !/^(from|to|[\d.]+%)/.test(rule))
    .flatMap((rule) => rule.split(/,(?![^(]*\))/).map((one) => one.trim()));

describe("the class names of the castle game's screens and of the games' home", () => {
  it('reads the selectors of a stylesheet', () => {
    const css =
      '@media (min-width: 9px) { .a .b, .c:is(.d, .e) { top: 0; } } @keyframes z { from { top: 0; } 50% { top: 1px; } }';
    expect(selectors(css)).toEqual(['.a .b', '.c:is(.d, .e)']);
  });

  it.each(PREFIXED)('stand in every selector of $file as `$prefix`, and in no other stylesheet', ({ file, prefix }) => {
    expect(loaded).toContain(file);
    // So nothing in it reaches a page that has none of its classes.
    expect(selectors(sheet(file)).filter((one) => !one.includes(`.${prefix}`))).toEqual([]);
    for (const other of loaded.filter((name) => name !== file))
      expect(styles(sheet(other), `${prefix}[a-z-]+`), other).toBe(false);
  });

  it.each(PREFIXED)('name the animations of $file too', ({ file, prefix }) => {
    const names = [...sheet(file).matchAll(/@keyframes\s+([\w-]+)/g)].map((m) => m[1] ?? '');
    expect(names.filter((name) => !name.startsWith(prefix))).toEqual([]);
  });

  it.each(PREFIXED)('go with colours from tokens.css in $file', ({ file }) => {
    expect(sheet(file).match(/#[0-9a-f]{3,8}\b|\b(?:rgb|hsl)a?\(/gi)).toBeNull();
  });
});

describe("the word before a guest's number at the castle game", () => {
  it('has a class that only a name without room for it styles, so that both are of one size', () => {
    const name = readFileSync(new URL('../castle/Name.tsx', import.meta.url), 'utf8'),
      [, word = 'none'] = /<span className="([\w-]+)">\{guest\}/.exec(name) ?? [];
    const rules = PREFIXED.flatMap(({ file }) => selectors(sheet(file))).filter((one) => styles(one, word));
    expect(rules).toEqual([`.ct-cut > .${word}`]);
  });
});

describe('the picked half of a switch', () => {
  /** The rules that say what is picked looks like. */
  const picked = (name: string): { selector: string; body: string }[] =>
    [...sheet(name).matchAll(/([^{}]*(?:aria-pressed='true'\]|\.oc-on)[^{}]*)\{([^{}]*)\}/g)].map(
      ([, selector = '', body = '']) => ({ selector: selector.trim(), body }),
    );
  const GREEN = /background: var\(--green\);\s*color: var\(--ink\);/;

  it("is green with a dark label in both themes on a game's home, and dark on the green Solo card", () => {
    const onSolo = picked('game-home.css').filter((rule) => rule.selector.includes('.gh-solo')),
      elsewhere = picked('game-home.css').filter((rule) => !rule.selector.includes('.gh-solo'));
    expect(elsewhere.some((rule) => rule.selector.includes('.gh-numbers'))).toBe(true);
    expect(elsewhere.some((rule) => /\.gh-part\b.*\.oc-on/s.test(rule.selector))).toBe(true);
    for (const rule of elsewhere) expect(rule.body).toMatch(GREEN);
    // The second one is for forced colours, where the system picks them.
    expect(onSolo.map((rule) => rule.body.match(/(?<=: )[^;]+/g))).toEqual([
      ['var(--ink)', 'var(--white)'],
      ['Highlight', 'HighlightText'],
    ]);
  });

  it("is the same green in the castle game's waiting room", () => {
    const rules = picked('castle-home.css');
    expect(rules.some((rule) => /\.ch-waiting\b.*\.oc-on/s.test(rule.selector))).toBe(true);
    for (const rule of rules) expect(rule.body).toMatch(GREEN);
  });
});

describe('what has the ground of another place behind it', () => {
  /** What the rules whose selector is, or ends in, `selector` say of `property`. */
  const says = (name: string, selector: string, property: string): string[] =>
    [...sheet(name).matchAll(/([^{}]*)\{([^{}]*)\}/g)].flatMap(([, selectors = '', body = '']) =>
      selectors.split(',').some((one) => one.trim() === selector || one.trim().endsWith(` ${selector}`))
        ? (body.match(new RegExp(`(?<=(?:^|[\\s;])${property}: )[^;]+`, 'g')) ?? [])
        : [],
    );

  it('is drawn with the pen of its ground when it is a sign without a card under it', () => {
    // The list of signs lies on a dark ground in the dark theme, where --ink is not seen.
    expect(says('castle.css', '.ca-round', 'stroke')).toEqual(['var(--ca-pen)']);
    expect(says('castle.css', '.ca-round-head', 'fill')).toEqual(['var(--ca-pen)']);
    expect(says('castle.css', '.ca-person', 'fill')).toEqual(['var(--ca-pen)']);
  });

  it('has the colours of its card when it is a choice on the home, green or not', () => {
    // The first one is for the green Solo card, whose letters are dark in both themes.
    expect(says('game-home.css', '.gh-part .gh-pick', 'color')).toEqual(['var(--fg)']);
    expect(says('game-home.css', '.gh-part .gh-pick small', 'color')).toEqual(['var(--muted)']);
  });
});
