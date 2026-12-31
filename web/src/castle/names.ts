/* Every name of the game: its own, the Messenger's, the decks', the shields' and the 90 cards'. They stand here and nowhere
   else in the page, so a change of names is a change of this file (names.test.ts keeps it so).
   A card is found by its slug, which is part of the generated card data and of the pictures' file
   names and stays as it is when a name changes. A name that begins with "His" or "Her" is a title: a
   sentence says it without "the".

   Nothing has to be changed in cardNames.ts beside it: that finds a card's name here by the card's id. It
   is a file of its own because it needs the cards' data. This one is read before anybody opens the game,
   on the shelf and the landing, so it must not bring them along. */
import type { Deck, Shield } from '../protocol/generated/castle';

export const GAME = {
  name: 'Castle Combo',
  first: 'Castle',
  second: 'Combo',
  line: 'Build a castle in nine cards',
};

export const MESSENGER = 'Messenger';

export const DECK_NAME: Record<Deck, string> = { castle: 'Castle', village: 'Village' };
export const SHIELD_NAME: Record<Shield, string> = {
  nobility: 'Nobility',
  faith: 'Faith',
  scholarship: 'Scholarship',
  military: 'Military',
  crafts: 'Crafts',
  peasantry: 'Peasantry',
};

/** The cards', each under its slug. */
export const CARD_NAME: Record<string, string> = {
  // Castle cards
  steward: 'Steward',
  chatelaine: 'Chatelaine',
  apothecary: 'Apothecary',
  baron: 'Baron',
  jester: 'Jester',
  nun: 'Nun',
  princess: 'Princess',
  'queen-mother': 'Queen Mother',
  architect: 'Architect',
  cardinal: 'Cardinal',
  devout: 'Devout',
  goldsmith: 'Goldsmith',
  gravedigger: 'Gravedigger',
  judge: 'Judge',
  pawnbroker: 'Pawnbroker',
  professor: 'Professor',
  'royal-guard': 'Royal Guard',
  scribe: 'Scribe',
  astronomer: 'Astronomer',
  captain: 'Captain',
  chaplain: 'Chaplain',
  duchess: 'Duchess',
  glassblower: 'Glassblower',
  guildmaster: 'Guildmaster',
  knight: 'Knight',
  'mother-superior': 'Mother Superior',
  officer: 'Officer',
  templar: 'Templar',
  alchemist: 'Alchemist',
  chancellor: 'Chancellor',
  'his-majesty': 'His Majesty',
  lookout: 'Lookout',
  pilgrim: 'Pilgrim',
  prince: 'Prince',
  banker: 'Banker',
  general: 'General',
  'her-majesty-the-queen': 'Her Majesty the Queen',
  'his-holiness': 'His Holiness',
  patron: 'Patron',
  // Village cards
  baker: 'Baker',
  beggar: 'Beggar',
  carpenter: 'Carpenter',
  executioner: 'Executioner',
  farmhand: 'Farmhand',
  innkeeper: 'Innkeeper',
  'spice-merchant': 'Spice Merchant',
  squire: 'Squire',
  traveler: 'Traveler',
  vicar: 'Vicar',
  woodcutter: 'Woodcutter',
  barbarian: 'Barbarian',
  beekeeper: 'Beekeeper',
  bombardier: 'Bombardier',
  fisherman: 'Fisherman',
  inventor: 'Inventor',
  'master-at-arms': 'Master-at-Arms',
  militiaman: 'Militiaman',
  'miraculously-cured': 'Miraculously Cured',
  philosopher: 'Philosopher',
  potter: 'Potter',
  winemaker: 'Winemaker',
  armorer: 'Armorer',
  clockmaker: 'Clockmaker',
  sculptor: 'Sculptor',
  stonemason: 'Stonemason',
  locksmith: 'Locksmith',
  monk: 'Monk',
  revolutionary: 'Revolutionary',
  spy: 'Spy',
  'stable-boy': 'Stable Boy',
  witch: 'Witch',
  blacksmith: 'Blacksmith',
  doctor: 'Doctor',
  farmer: 'Farmer',
  shepherd: 'Shepherd',
  usurper: 'Usurper',
  mercenary: 'Mercenary',
  brigand: 'Brigand',
  // The extra cards: six of Castle's and six of Village's
  cartographer: 'Cartographer',
  ambassador: 'Ambassador',
  'relic-guard': 'Relic Guard',
  'bell-ringer': 'Bell Ringer',
  'grand-archivist': 'Grand Archivist',
  'seal-cutter': 'Seal Cutter',
  auctioneer: 'Auctioneer',
  puppeteer: 'Puppeteer',
  'night-watchman': 'Night Watchman',
  'tax-collector': 'Tax Collector',
  matchmaker: 'Matchmaker',
  'village-elder': 'Village Elder',
};

/** The twelve together, as the game settings call them. */
export const EXTRA = {
  name: 'Extra cards',
  line: '12 more, with padlocks',
};
