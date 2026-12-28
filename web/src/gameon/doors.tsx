/* The live games: what the landing, Games and each game's own home (GameHome.tsx) say of them. It stands
   here once, so a game has one name, one line and one hand of cards wherever it is shown. */
import type { ReactNode } from 'react';
import { GAME } from '../castle/names';
import { AT } from '../router/addresses';
import { CardFan, CastleFan, Mascot, OchoFan, OchoKey } from './art';
import { showsCastle, showsOcho, showsSkullKing } from './catalog';
import type { Shelf } from './catalog';

export type Game = 'sk' | 'ocho' | 'castle';

/** A live game, as the landing, Games and its own home show it: its name, its hand, one line of what it is. */
export interface Door {
  id: string;
  game: Game;
  name: string;
  to: string;
  /** Where its rules are. */
  rules: string;
  line: string;
  /** How many can play it. */
  players: string;
  /** The colour behind its cards (`data-tone` in gameon.css). */
  tone: string;
  /** Whether it is on a shelf of the library. */
  shown: (shelf: Shelf) => boolean;
  /** The game's mark beside its name, if it has one: decoration, the name says it. */
  mark: ReactNode;
  logo: ReactNode;
  fan: ReactNode;
}

/** Each live game by its short name. */
export const DOOR: Record<Game, Door> = {
  sk: {
    id: 'go-door-sk',
    game: 'sk',
    name: 'Skull King',
    to: AT.home,
    rules: AT.howToPlay,
    line: 'The pirate trick-taking game',
    players: '2–8 players',
    tone: 'blue',
    shown: showsSkullKing,
    mark: <Mascot />,
    logo: (
      <>
        Skull <span>King</span>
      </>
    ),
    fan: <CardFan />,
  },
  ocho: {
    id: 'go-door-ocho',
    game: 'ocho',
    name: 'Ocho',
    to: AT.ocho,
    rules: AT.ochoRules,
    line: 'Match the colour or the number',
    players: '2–8 players',
    tone: 'gold',
    shown: showsOcho,
    mark: <OchoKey />,
    logo: 'Ocho',
    fan: <OchoFan />,
  },
  castle: {
    id: 'go-door-castle',
    game: 'castle',
    name: GAME.name,
    to: AT.castle,
    rules: AT.castleRules,
    line: GAME.line,
    players: '2–5 players',
    tone: 'purple',
    shown: showsCastle,
    mark: null,
    logo: (
      <>
        {GAME.first} <span>{GAME.second}</span>
      </>
    ),
    fan: <CastleFan />,
  },
};

/** The live games, in the shelf's order. */
export const DOORS: Door[] = [DOOR.sk, DOOR.ocho, DOOR.castle];
