/* The page that teaches the game (`Castle-Rules`, `Castle-Phone-Rules` and `Castle-Phone-Rules-Cards`
   in design/web.quill): the rules in short beside real cards, every sign, and all the cards. On a wide
   window the rules stay in place while the signs and the cards scroll beside them.

   It says what the cards' data and this file say, so it needs neither a connection nor a session: it
   opens while the game's server is down. */
import { useRef } from 'react';
import type { ReactNode, RefObject } from 'react';
import { useTitle } from '../gameon/Frame';
import { Icon } from '../gameon/icons';
import type { Me } from '../protocol/generated';
import { CARDS } from '../protocol/generated/castle';
import type { CardInfo, Placed } from '../protocol/generated/castle';
import { LegacyIcon, Player } from '../skullking/parts';
import { Sound } from '../sound/sound';
import { prefs } from '../tableview/state';
import { AllCards, FOUR } from './AllCards';
import { cardName } from './cardNames';
import { CardBack, CardFront, CastleCard, SmallCastle } from './cards';
import { Legend } from './Legend';
import { DECK_NAME, GAME, MESSENGER } from './names';
import { KeySign } from './signs';
import { useSize } from './width';

function card(slug: string): CardInfo {
  const found = CARDS.find((c) => c.slug === slug);
  if (!found) throw new Error(`No card is called ${slug}`);
  return found;
}
/** The card the turn is explained with, the one that takes 1 gold off, the one with a purse, and with a padlock. */
const TURN = card('monk'),
  LESS = card('princess'),
  PURSE = card('vicar'),
  LOCK = card('relic-guard');
/** The nine of the sample game, as they lie at its end. */
const FINISHED = 'professor vicar philosopher queen-mother princess jester monk farmer shepherd'
  .split(' ')
  .map((slug, i): Placed => ({ row: Math.floor(i / 3), col: i % 3, card: card(slug).id, purse: null, key: false }));

const STEPS = [
  `Take one of the three cards in the ${MESSENGER}’s row, and pay its price.`,
  'Set it on a spot beside one of your cards. No row or column grows past three.',
  'What stands under the picture happens at once. The scroll with the red seal scores at the end. A card counts itself too.',
];

interface Topic {
  title: string;
  says: string;
  /** What stands beside it, for a picture this many px wide. */
  picture: (width: number) => ReactNode;
}
const TOPICS: Topic[] = [
  {
    title: 'Any card, face down',
    says: 'Free, and you gain 6 gold and 2 keys. None of its signs count, so it scores 0.',
    picture: (width) => <CardBack width={width} />,
  },
  {
    title: `The ${MESSENGER}`,
    says: 'You take a card from the row he stands at. A card with his hat sends him to the other row.',
    picture: () => <img className="cr-round" src="/cards/castle/messenger-head.jpg" alt="" draggable={false} />,
  },
  {
    title: 'Keys',
    says: `Before you take a card you can spend one: move the ${MESSENGER}, or swap the three cards in his row.`,
    picture: () => (
      <span className="cr-round cr-key">
        <KeySign />
      </span>
    ),
  },
  {
    title: 'Discounts',
    says: `With the ${cardName(LESS.id)}, ${DECK_NAME.castle} cards cost you 1\u00a0gold less. A small −1 marks the price.`,
    picture: (width) => <CardFront card={LESS} width={width} />,
  },
  {
    title: 'Purses',
    says: 'Only gold on a purse scores, 2 points each, and it stays there. Here 5 gold make\u00a010.',
    picture: (width) => <CastleCard card={PURSE} width={width} points={10} purse={5} />,
  },
  {
    title: 'Padlocks',
    says: 'Only extra cards have one, with a key of its own on it. It works once, on any of your turns, before you take a card or after. One a turn. A key you never use is yours at the end.',
    picture: (width) => <CastleCard card={LOCK} width={width} points={5} purse={null} locked />,
  },
  {
    title: 'The end',
    says: 'After nine turns you can put the gold you have left on your purses. Each card scores, and each key is 1\u00a0point. A tie goes to the most gold left over.',
    // Two gaps of 2 px between its three cards.
    picture: (width) => (
      <span className="cr-finished">
        <SmallCastle castle={FINISHED} width={(width - 4) / 3} pictured />
      </span>
    ),
  },
];

/** From this room on the rules stand in two columns, with larger cards. */
const ROOMY = 560;

/** To a heading further down, which takes the keyboard: reading goes on from there. */
function goTo(heading: RefObject<HTMLHeadingElement | null>): void {
  heading.current?.scrollIntoView();
  heading.current?.focus({ preventScroll: true });
}

export interface RulesProps {
  /** Back to where the page was opened. */
  onBack: () => void;
  /** The player, in the corner. Without a session there is none, and the page is the same. */
  me?: Me | null;
}

export function Rules({ onBack, me }: RulesProps) {
  const title = useTitle(`GameOn · ${GAME.name} · How to play`);
  const signs = useRef<HTMLHeadingElement>(null),
    cards = useRef<HTMLHeadingElement>(null);
  const [rules, { width: rulesRoom, height: rulesHeight }] = useSize<HTMLDivElement>(600);
  const [look, { width: lookRoom }] = useSize<HTMLDivElement>(624);
  const roomy = rulesRoom >= ROOMY,
    spacious = lookRoom >= FOUR;
  return (
    <div className="gh-page cr-page">
      <header className="cr-bar">
        <button
          type="button"
          className="cr-back"
          onClick={() => {
            Sound.play('back');
            onBack();
          }}
        >
          <Icon name="chevronLeft" />
          Back
        </button>
        <div className="cr-corner">
          {/* The sound settings are one of the renderer's sheets: `data-act` is how it is asked for one. */}
          <button type="button" className="icon-btn" data-act="soundSheet" aria-label="Sound settings">
            <LegacyIcon icon={prefs.muted ? 'mute' : 'sound'} />
          </button>
          {me && <Player me={me} />}
        </div>
      </header>
      <main className="cr-main">
        <div
          className={roomy ? 'cr-rules cr-roomy' : 'cr-rules'}
          ref={rules}
          // On a wide window they stay in place, or, when they are higher than it, at their last line.
          style={{ top: `min(var(--cr-bar), calc(100dvh - ${rulesHeight}px))` }}
        >
          <div className="cr-head">
            <h1 tabIndex={-1} ref={title}>
              How to play
            </h1>
            <div className="cr-jumps">
              <button type="button" onClick={() => goTo(signs)}>
                Signs
              </button>
              <button type="button" onClick={() => goTo(cards)}>
                Cards
              </button>
            </div>
          </div>
          <p className="cr-goal">Build a castle of nine cards. The most points win.</p>
          <p className="cr-start">You start with 15 gold and 2 keys.</p>
          <div className="cr-turn">
            {/* An example for the eye: the steps beside it say what to do with any card. */}
            <div aria-hidden="true">
              <CardFront card={TURN} width={roomy ? 170 : 117} />
            </div>
            <ol>
              {STEPS.map((step, i) => (
                <li key={step}>
                  <span className="cr-step" aria-hidden="true">
                    {i + 1}
                  </span>
                  <p>{step}</p>
                </li>
              ))}
            </ol>
          </div>
          <div className="cr-topics">
            {TOPICS.map(({ title: heading, says, picture }) => (
              <section key={heading} className="cr-topic">
                <span className="cr-picture" aria-hidden="true">
                  {picture(roomy ? 76 : 48)}
                </span>
                <div>
                  <h2>{heading}</h2>
                  <p>{says}</p>
                </div>
              </section>
            ))}
          </div>
        </div>
        <div className="cr-look">
          <div ref={look} className={spacious ? 'cr-spacious' : undefined}>
            <h2 className="cr-heading" tabIndex={-1} ref={signs}>
              The signs
            </h2>
            <Legend columns={spacious ? 3 : 2} />
            <div className="cr-all">
              <h2 className="cr-heading" tabIndex={-1} ref={cards}>
                All the cards
              </h2>
              <p>Pick one to read it in words</p>
              <AllCards />
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
