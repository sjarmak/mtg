/**
 * Builds the browsable Play Library catalog from staged on-device inventory
 * paired with documented historical Standard & Modern tournament cohorts,
 * 30 Set Theme Constructed formats, 27 qualified Limited sets, Commander,
 * Momir/MoJho/MoJhoSto, Battle Box, and Quick Modes.
 */
import type { Color } from '@mtg/dsl';
import { BEN_STARK_BATTLE_BOX_STEM, TAPROOM_BATTLE_BOX_STEM } from '../../lab/battle-box';
import { CUBE_CATALOG } from '../../lab/cube-catalog';
import { combineJumpstartPacks, JUMPSTART_PACKS } from '../../lab/jumpstart';
import { COMPILED_MOMIR_STEM } from '../../lab/compiled-momir';
import type { MomirVariant } from '../../lab/compiled-momir';
import { commanderTableName } from '../../lab/commander-table';
import {
  historicalDeckDisplayName,
  isHistoricalCohortPlayable,
  isHistoricalDeckPlayable,
  type CompiledHistoricalCohort,
  type CompiledHistoricalDeck,
} from '../../lab/historical-decks';
import type { StagedSetRow } from '../../lab/set-index';
import { listSavedGameRecords, type SavedGameRecord } from '../../replay/saved-games';
import { listNativeMatches, readNativeMatch } from '../printed/native-saved-decks';
import { draftTotalPicks, isDraftSessionComplete } from '../draft/draft-session';
import { draftResumeNote } from '../draft/DraftChooser';
import { resumeNote } from './SealedChooser';
import { buildClassicLimitedEventEntries } from './classic-limited-events';
import { buildLearnToPlayEntries } from './learn-to-play';
import { computePopularityRank, deriveEntryYear } from './constructed-explorer';
import {
  cardSlotsFromDslCards,
  inferStemFromCardIds,
  type PlayLibraryBoosterSlot,
  type PlayLibraryDeckOption,
  type PlayLibraryDeviceSnapshot,
  type PlayLibraryEntry,
  type PlayLibraryEra,
  type PlayLibraryMissingCardSummary,
  type PlayLibraryProvenanceKind,
  type PlayLibraryResume,
  type PlayLibraryStatus,
  type PlayLibraryStyle,
} from './play-library-model';

interface ConstructedDeckSpec {
  readonly id: string;
  readonly name: string;
  readonly style: PlayLibraryStyle;
  readonly colors: readonly Color[];
}

interface ConstructedFormatCatalogSpec {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly releaseDate: string;
  readonly era: PlayLibraryEra;
  readonly blurb: string;
  readonly styles: readonly PlayLibraryStyle[];
  readonly decks: readonly ConstructedDeckSpec[];
  readonly unqualifiedDecks?: readonly ConstructedDeckSpec[];
}

interface LimitedFormatCatalogSpec {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly releaseDate: string;
  readonly era: PlayLibraryEra;
  readonly featuredClassic?: boolean;
  readonly blurb: string;
  readonly cardsPerPack: number;
  readonly boosterSlots: readonly PlayLibraryBoosterSlot[];
  readonly notes?: string;
}

const STANDARD_15_SLOTS: readonly PlayLibraryBoosterSlot[] = [
  { slot: 'Rare / Mythic', count: 1 },
  { slot: 'Uncommon', count: 3 },
  { slot: 'Common', count: 10 },
  { slot: 'Basic Land', count: 1 },
];

const LORWYN_15_SLOTS: readonly PlayLibraryBoosterSlot[] = [
  { slot: 'Rare', count: 1 },
  { slot: 'Uncommon', count: 3 },
  { slot: 'Common', count: 11 },
];

const CONSTRUCTED_FORMATS: readonly ConstructedFormatCatalogSpec[] = [
  {
    id: 'isd',
    code: 'ISD',
    name: 'Innistrad',
    releaseDate: '2011-09-30',
    era: '2013 ISD–RTR',
    blurb: 'Innistrad set theme decks: graveyard recursion, flashback spells, and Spirits vs Zombies.',
    styles: ['Aggro', 'Control', 'Midrange', 'Combo'],
    decks: [
      { id: 'blue-black-zombies', name: 'Blue-Black Zombies', style: 'Midrange', colors: ['U', 'B'] },
      { id: 'white-blue-spirits', name: 'White-Blue Spirits', style: 'Control', colors: ['W', 'U'] },
      { id: 'black-red-vampires', name: 'Black-Red Vampires', style: 'Aggro', colors: ['B', 'R'] },
      { id: 'red-green-werewolves', name: 'Red-Green Werewolves', style: 'Aggro', colors: ['R', 'G'] },
      { id: 'green-white-humans', name: 'Green-White Humans', style: 'Aggro', colors: ['G', 'W'] },
      { id: 'white-black-reanimator', name: 'White-Black Reanimator', style: 'Combo', colors: ['W', 'B'] },
      { id: 'blue-red-flashback', name: 'Blue-Red Flashback', style: 'Control', colors: ['U', 'R'] },
      { id: 'black-green-graveyard', name: 'Black-Green Graveyard', style: 'Midrange', colors: ['B', 'G'] },
      { id: 'red-white-aggro', name: 'Red-White Aggro', style: 'Aggro', colors: ['R', 'W'] },
      { id: 'green-blue-self-mill', name: 'Green-Blue Self-Mill', style: 'Combo', colors: ['G', 'U'] },
    ],
  },
  {
    id: 'ktk',
    code: 'KTK',
    name: 'Khans of Tarkir',
    releaseDate: '2014-09-26',
    era: '2014 THS–KTK',
    blurb:
      'Khans of Tarkir clan theme decks: Jeskai prowess, Mardu raid, Abzan outlast, Sultai delve, and Temur ferocious.',
    styles: ['Aggro', 'Midrange', 'Control'],
    decks: [
      { id: 'jeskai-prowess', name: 'Jeskai Prowess', style: 'Aggro', colors: ['U', 'R', 'W'] },
      { id: 'mardu-raid', name: 'Mardu Raid', style: 'Aggro', colors: ['R', 'W', 'B'] },
      { id: 'abzan-outlast', name: 'Abzan Outlast', style: 'Midrange', colors: ['W', 'B', 'G'] },
      { id: 'sultai-delve', name: 'Sultai Delve', style: 'Control', colors: ['B', 'G', 'U'] },
      { id: 'temur-ferocious', name: 'Temur Ferocious', style: 'Midrange', colors: ['G', 'U', 'R'] },
    ],
  },
  {
    id: 'roe',
    code: 'ROE',
    name: 'Rise of the Eldrazi',
    releaseDate: '2010-04-23',
    era: 'Classic',
    blurb: 'Big-mana Magic with Eldrazi Spawn ramp, level-up threats, and sweeping late-game spells.',
    styles: ['Ramp', 'Control', 'Midrange'],
    decks: [
      { id: 'red-green-eldrazi-ramp', name: 'Red-Green Eldrazi Ramp', style: 'Ramp', colors: ['R', 'G'] },
      { id: 'blue-black-control', name: 'Blue-Black Control', style: 'Control', colors: ['U', 'B'] },
      { id: 'white-blue-levelers', name: 'White-Blue Levelers', style: 'Midrange', colors: ['W', 'U'] },
      {
        id: 'black-red-spawn-sacrifice',
        name: 'Black-Red Spawn Sacrifice',
        style: 'Midrange',
        colors: ['B', 'R'],
      },
      { id: 'green-white-auras', name: 'Green-White Auras', style: 'Aggro', colors: ['G', 'W'] },
    ],
  },
  {
    id: 'rtr',
    code: 'RTR',
    name: 'Return to Ravnica',
    releaseDate: '2012-10-05',
    era: '2013 ISD–RTR',
    blurb:
      'Return to Ravnica guild theme decks: Rakdos haste aggression tests Selesnya token populate across five guilds.',
    styles: ['Aggro', 'Midrange', 'Control'],
    decks: [
      { id: 'black-red-unleash', name: 'Rakdos Unleash', style: 'Aggro', colors: ['B', 'R'] },
      { id: 'green-white-populate', name: 'Selesnya Populate', style: 'Midrange', colors: ['G', 'W'] },
      { id: 'blue-red-overload', name: 'Blue-Red Overload', style: 'Control', colors: ['U', 'R'] },
      { id: 'white-blue-detain', name: 'White-Blue Detain', style: 'Control', colors: ['W', 'U'] },
      { id: 'black-green-scavenge', name: 'Black-Green Scavenge', style: 'Midrange', colors: ['B', 'G'] },
    ],
  },
  {
    id: 'lrw',
    code: 'LRW',
    name: 'Lorwyn',
    releaseDate: '2007-10-12',
    era: 'Classic',
    blurb: 'Classic tribal synergies: Flash Faeries, Merfolk lords, Evoke Elementals, and durable Treefolk.',
    styles: ['Control', 'Aggro', 'Midrange'],
    decks: [
      { id: 'blue-black-faeries', name: 'Blue-Black Faeries', style: 'Control', colors: ['U', 'B'] },
      { id: 'white-blue-merfolk', name: 'White-Blue Merfolk', style: 'Aggro', colors: ['W', 'U'] },
      {
        id: 'five-color-elementals',
        name: 'Five-Color Elementals',
        style: 'Midrange',
        colors: ['W', 'U', 'B', 'R', 'G'],
      },
      {
        id: 'white-black-green-treefolk',
        name: 'White-Black-Green Treefolk',
        style: 'Midrange',
        colors: ['W', 'B', 'G'],
      },
    ],
  },
  {
    id: 'akh-hou',
    code: 'AKH-HOU',
    name: 'Amonkhet / Hour of Devastation',
    releaseDate: '2017-07-14',
    era: '2011–2017 Classics',
    blurb:
      'Amonkhet block theme decks: aggressive Exert curves test White-Black Zombies, -1/-1 counters, and Blue-Green ramp.',
    styles: ['Aggro', 'Midrange', 'Ramp'],
    decks: [
      { id: 'red-white-exert', name: 'Red-White Exert', style: 'Aggro', colors: ['R', 'W'] },
      { id: 'white-black-zombies', name: 'White-Black Zombies', style: 'Midrange', colors: ['W', 'B'] },
      {
        id: 'black-green-1-1-counters',
        name: 'Black-Green -1/-1 Counters',
        style: 'Midrange',
        colors: ['B', 'G'],
      },
      { id: 'green-blue-ramp', name: 'Green-Blue Ramp', style: 'Ramp', colors: ['G', 'U'] },
    ],
  },
  {
    id: 'kld-aer',
    code: 'KLD-AER',
    name: 'Kaladesh / Aether Revolt',
    releaseDate: '2017-01-20',
    era: '2011–2017 Classics',
    blurb:
      'Kaladesh block theme decks: Energy engines, Vehicles, and Revolt triggers across eight tuned archetypes.',
    styles: ['Aggro', 'Midrange', 'Combo'],
    decks: [
      { id: 'red-white-vehicles', name: 'Red-White Vehicles', style: 'Aggro', colors: ['R', 'W'] },
      { id: 'green-blue-energy', name: 'Green-Blue Energy', style: 'Midrange', colors: ['G', 'U'] },
      { id: 'white-blue-blink', name: 'White-Blue Blink', style: 'Control', colors: ['W', 'U'] },
      { id: 'black-red-artifacts', name: 'Black-Red Artifacts', style: 'Aggro', colors: ['B', 'R'] },
      { id: 'red-green-power', name: 'Red-Green Power', style: 'Midrange', colors: ['R', 'G'] },
      { id: 'green-white-revolt', name: 'Green-White Revolt', style: 'Aggro', colors: ['G', 'W'] },
      { id: 'white-black-revolt', name: 'White-Black Revolt', style: 'Midrange', colors: ['W', 'B'] },
      { id: 'black-green-counters', name: 'Black-Green Counters', style: 'Midrange', colors: ['B', 'G'] },
    ],
  },
  {
    id: 'xln',
    code: 'XLN',
    name: 'Ixalan',
    releaseDate: '2017-09-29',
    era: '2011–2017 Classics',
    blurb: 'Four factions race for treasure and tribal dominance: Pirates, Merfolk, Vampires, and Dinosaurs.',
    styles: ['Aggro', 'Midrange', 'Ramp'],
    decks: [
      { id: 'pirates', name: 'Pirates', style: 'Aggro', colors: ['U', 'B', 'R'] },
      { id: 'merfolk', name: 'Merfolk', style: 'Aggro', colors: ['G', 'U'] },
      { id: 'vampires', name: 'Vampires', style: 'Midrange', colors: ['W', 'B'] },
      { id: 'dinosaurs', name: 'Dinosaurs', style: 'Ramp', colors: ['R', 'G', 'W'] },
    ],
  },
  {
    id: 'ori',
    code: 'ORI',
    name: 'Magic Origins',
    releaseDate: '2015-07-17',
    era: '2011–2017 Classics',
    blurb:
      'All ten color pairs showcase clean core-set fundamentals: Thopter artifacts, Renown, Elves, and Graveyard value.',
    styles: ['Aggro', 'Control', 'Midrange', 'Ramp'],
    decks: [
      { id: 'red-white-aggro', name: 'Red-White Aggro', style: 'Aggro', colors: ['R', 'W'] },
      { id: 'blue-red-artifacts', name: 'Blue-Red Artifacts', style: 'Midrange', colors: ['U', 'R'] },
      { id: 'white-blue-flyers', name: 'White-Blue Flyers', style: 'Aggro', colors: ['W', 'U'] },
      { id: 'blue-black-graveyard', name: 'Blue-Black Graveyard', style: 'Control', colors: ['U', 'B'] },
      { id: 'black-red-sacrifice', name: 'Black-Red Sacrifice', style: 'Midrange', colors: ['B', 'R'] },
      { id: 'red-green-creature-ramp', name: 'Red-Green Creature Ramp', style: 'Ramp', colors: ['R', 'G'] },
      { id: 'green-white-renown', name: 'Green-White Renown', style: 'Aggro', colors: ['G', 'W'] },
      { id: 'white-black-auras', name: 'White-Black Auras', style: 'Midrange', colors: ['W', 'B'] },
      { id: 'black-green-elves', name: 'Black-Green Elves', style: 'Aggro', colors: ['B', 'G'] },
      { id: 'green-blue-tempo', name: 'Green-Blue Tempo', style: 'Midrange', colors: ['G', 'U'] },
    ],
  },
  {
    id: 'ths',
    code: 'THS',
    name: 'Theros',
    releaseDate: '2013-09-27',
    era: '2014 THS–KTK',
    blurb:
      'Theros set theme decks: Heroic enchantment bursts face off against Monstrosity, Minotaurs, and Devotion control.',
    styles: ['Aggro', 'Control', 'Midrange'],
    decks: [
      { id: 'red-white-heroic', name: 'Red-White Heroic', style: 'Aggro', colors: ['R', 'W'] },
      { id: 'blue-black-control', name: 'Blue-Black Control', style: 'Control', colors: ['U', 'B'] },
      { id: 'white-black-lifegain', name: 'White-Black Lifegain', style: 'Midrange', colors: ['W', 'B'] },
      { id: 'white-blue-heroic', name: 'White-Blue Heroic', style: 'Aggro', colors: ['W', 'U'] },
      { id: 'blue-red-spells', name: 'Blue-Red Spells', style: 'Control', colors: ['U', 'R'] },
      { id: 'black-green-graveyard', name: 'Black-Green Graveyard', style: 'Midrange', colors: ['B', 'G'] },
      { id: 'black-red-minotaurs', name: 'Black-Red Minotaurs', style: 'Aggro', colors: ['B', 'R'] },
      { id: 'green-blue-monstrosity', name: 'Green-Blue Monstrosity', style: 'Ramp', colors: ['G', 'U'] },
    ],
  },
  {
    id: 'bng',
    code: 'BNG',
    name: 'Born of the Gods',
    releaseDate: '2014-02-07',
    era: '2014 THS–KTK',
    blurb: 'Inspired untap engines, Minotaur tribal pressure, Tribute monsters, and Green-White Heroic.',
    styles: ['Aggro', 'Midrange'],
    decks: [
      { id: 'green-white-heroic', name: 'Green-White Heroic', style: 'Aggro', colors: ['G', 'W'] },
      { id: 'black-red-minotaurs', name: 'Black-Red Minotaurs', style: 'Aggro', colors: ['B', 'R'] },
      { id: 'blue-black-inspired', name: 'Blue-Black Inspired', style: 'Control', colors: ['U', 'B'] },
      { id: 'red-green-tribute', name: 'Red-Green Tribute', style: 'Midrange', colors: ['R', 'G'] },
    ],
  },
  {
    id: 'jou',
    code: 'JOU',
    name: 'Journey into Nyx',
    releaseDate: '2014-05-02',
    era: '2014 THS–KTK',
    blurb: 'Constellation enchantment engines clash with fast Blue-Red and Red-White Heroic.',
    styles: ['Aggro', 'Midrange'],
    decks: [
      { id: 'blue-red-heroic', name: 'Blue-Red Heroic', style: 'Aggro', colors: ['U', 'R'] },
      {
        id: 'black-green-constellation',
        name: 'Black-Green Constellation',
        style: 'Midrange',
        colors: ['B', 'G'],
      },
      {
        id: 'white-black-constellation',
        name: 'White-Black Constellation',
        style: 'Midrange',
        colors: ['W', 'B'],
      },
      { id: 'red-white-heroic', name: 'Red-White Heroic', style: 'Aggro', colors: ['R', 'W'] },
      { id: 'green-blue-tempo', name: 'Green-Blue Tempo', style: 'Midrange', colors: ['G', 'U'] },
    ],
  },
  {
    id: 'gtc',
    code: 'GTC',
    name: 'Gatecrash',
    releaseDate: '2013-02-01',
    era: '2013 ISD–RTR',
    blurb: 'Relentless Boros Battalion and Gruul Bloodrush test Orzhov Extort and Simic Evolve.',
    styles: ['Aggro', 'Midrange', 'Control'],
    decks: [
      { id: 'boros-battalion', name: 'Boros Battalion', style: 'Aggro', colors: ['R', 'W'] },
      { id: 'orzhov-extort', name: 'Orzhov Extort', style: 'Control', colors: ['W', 'B'] },
      { id: 'gruul-bloodrush', name: 'Gruul Bloodrush', style: 'Aggro', colors: ['R', 'G'] },
      { id: 'simic-evolve', name: 'Simic Evolve', style: 'Midrange', colors: ['G', 'U'] },
    ],
  },
  {
    id: 'dgm',
    code: 'DGM',
    name: "Dragon's Maze / Gatecrash / Return to Ravnica",
    releaseDate: '2013-05-03',
    era: '2013 ISD–RTR',
    blurb: 'Full Ravnica block guild clash across nine tuned guild archetypes.',
    styles: ['Aggro', 'Control', 'Midrange'],
    decks: [
      { id: 'selesnya-tokens', name: 'Selesnya Tokens', style: 'Midrange', colors: ['G', 'W'] },
      { id: 'azorius-flyers', name: 'Azorius Flyers', style: 'Control', colors: ['W', 'U'] },
      { id: 'simic-counters', name: 'Simic Counters', style: 'Midrange', colors: ['G', 'U'] },
      { id: 'boros-tokens', name: 'Boros Tokens', style: 'Aggro', colors: ['R', 'W'] },
      { id: 'rakdos-aggro', name: 'Rakdos Aggro', style: 'Aggro', colors: ['B', 'R'] },
      { id: 'golgari-graveyard', name: 'Golgari Graveyard', style: 'Midrange', colors: ['B', 'G'] },
      { id: 'dimir-control', name: 'Dimir Control', style: 'Control', colors: ['U', 'B'] },
      { id: 'orzhov-sacrifice', name: 'Orzhov Sacrifice', style: 'Midrange', colors: ['W', 'B'] },
      { id: 'gruul-aggro', name: 'Gruul Aggro', style: 'Aggro', colors: ['R', 'G'] },
    ],
  },
  {
    id: 'dka',
    code: 'DKA',
    name: 'Dark Ascension / Innistrad',
    releaseDate: '2012-02-03',
    era: '2013 ISD–RTR',
    blurb: 'Expanded Innistrad block matchups featuring Undying, tribal Lords, and haunting Spirits.',
    styles: ['Aggro', 'Control', 'Midrange'],
    decks: [
      { id: 'white-blue-spirits', name: 'White-Blue Spirits', style: 'Control', colors: ['W', 'U'] },
      { id: 'black-red-vampires', name: 'Black-Red Vampires', style: 'Aggro', colors: ['B', 'R'] },
      { id: 'blue-black-zombies', name: 'Blue-Black Zombies', style: 'Midrange', colors: ['U', 'B'] },
      { id: 'red-green-werewolves', name: 'Red-Green Werewolves', style: 'Aggro', colors: ['R', 'G'] },
      { id: 'green-white-humans', name: 'Green-White Humans', style: 'Aggro', colors: ['G', 'W'] },
    ],
  },
  {
    id: 'avr',
    code: 'AVR',
    name: 'Avacyn Restored',
    releaseDate: '2012-05-04',
    era: '2013 ISD–RTR',
    blurb: 'Soulbond combat math and White-Blue Blink tempo against Black-Red Sacrifice.',
    styles: ['Aggro', 'Control', 'Midrange'],
    decks: [
      { id: 'white-blue-blink', name: 'White-Blue Blink', style: 'Control', colors: ['W', 'U'] },
      { id: 'black-red-sacrifice', name: 'Black-Red Sacrifice', style: 'Midrange', colors: ['B', 'R'] },
      { id: 'red-green-soulbond', name: 'Red-Green Soulbond', style: 'Aggro', colors: ['R', 'G'] },
      { id: 'green-white-humans', name: 'Green-White Humans', style: 'Aggro', colors: ['G', 'W'] },
    ],
  },
  {
    id: 'som',
    code: 'SOM',
    name: 'Scars of Mirrodin',
    releaseDate: '2010-10-01',
    era: '2011 Caw-Blade',
    blurb:
      'Scars of Mirrodin set theme decks: Metalcraft artifact density faces poison counters and Proliferate attrition.',
    styles: ['Aggro', 'Control', 'Combo'],
    decks: [
      { id: 'white-blue-metalcraft', name: 'White-Blue Metalcraft', style: 'Aggro', colors: ['W', 'U'] },
      { id: 'black-green-infect', name: 'Black-Green Infect', style: 'Combo', colors: ['B', 'G'] },
      { id: 'blue-black-proliferate', name: 'Blue-Black Proliferate', style: 'Control', colors: ['U', 'B'] },
      { id: 'red-green-dinosaurs', name: 'Red-Green Dinosaurs', style: 'Midrange', colors: ['R', 'G'] },
    ],
  },
  {
    id: 'mbs',
    code: 'MBS',
    name: 'Mirrodin Besieged',
    releaseDate: '2011-02-04',
    era: '2011 Caw-Blade',
    blurb:
      'Mirrodin Besieged set theme decks: Battle Cry Mirran aggro pushes against Phyrexian Infect and Proliferate.',
    styles: ['Aggro', 'Control', 'Combo'],
    decks: [
      { id: 'red-white-battle-cry', name: 'Red-White Battle Cry', style: 'Aggro', colors: ['R', 'W'] },
      { id: 'black-green-infect', name: 'Black-Green Infect', style: 'Combo', colors: ['B', 'G'] },
      { id: 'blue-black-proliferate', name: 'Blue-Black Proliferate', style: 'Control', colors: ['U', 'B'] },
      { id: 'white-blue-artifacts', name: 'White-Blue Artifacts', style: 'Midrange', colors: ['W', 'U'] },
      { id: 'red-green-dinosaurs', name: 'Red-Green Dinosaurs', style: 'Midrange', colors: ['R', 'G'] },
    ],
  },
  {
    id: 'nph',
    code: 'NPH',
    name: 'New Phyrexia',
    releaseDate: '2011-05-13',
    era: '2011 Caw-Blade',
    blurb:
      'New Phyrexia set theme decks: Phyrexian mana, Splicer golems, and razor-sharp Artifacts vs Infect clashes.',
    styles: ['Aggro', 'Control', 'Combo'],
    decks: [
      { id: 'red-white-artifacts', name: 'Red-White Artifacts', style: 'Aggro', colors: ['R', 'W'] },
      { id: 'blue-black-infect', name: 'Blue-Black Infect', style: 'Combo', colors: ['U', 'B'] },
      { id: 'green-blue-proliferate', name: 'Green-Blue Proliferate', style: 'Midrange', colors: ['G', 'U'] },
      {
        id: 'black-red-infect-control',
        name: 'Black-Red Infect Control',
        style: 'Control',
        colors: ['B', 'R'],
      },
      { id: 'green-white-golems', name: 'Green-White Golems', style: 'Midrange', colors: ['G', 'W'] },
    ],
  },
  {
    id: 'zen',
    code: 'ZEN',
    name: 'Zendikar',
    releaseDate: '2009-10-02',
    era: '2011 Caw-Blade',
    blurb:
      'Zendikar set theme decks: Landfall velocity, Kor equipment synergies, Allies, and Vampire aggression.',
    styles: ['Aggro', 'Midrange', 'Ramp'],
    decks: [
      { id: 'kor-armory', name: 'Kor Armory', style: 'Aggro', colors: ['W'] },
      { id: 'rise-of-the-vampires', name: 'Rise of the Vampires', style: 'Midrange', colors: ['B'] },
      { id: 'pumped-up', name: 'Pumped Up', style: 'Aggro', colors: ['G', 'W'] },
      { id: 'the-adventurers', name: 'The Adventurers', style: 'Midrange', colors: ['R', 'W'] },
      { id: 'unstable-terrain', name: 'Unstable Terrain', style: 'Ramp', colors: ['G', 'U'] },
    ],
  },
  {
    id: 'wwk',
    code: 'WWK',
    name: 'Worldwake / Zendikar',
    releaseDate: '2010-02-05',
    era: '2011 Caw-Blade',
    blurb:
      'Worldwake set theme decks: Landfall blitz and Ally chains meet White-Blue Fliers and Black-Red Aggro.',
    styles: ['Aggro', 'Midrange'],
    decks: [
      { id: 'white-blue-fliers', name: 'White-Blue Fliers', style: 'Aggro', colors: ['W', 'U'] },
      { id: 'black-red-aggro', name: 'Black-Red Aggro', style: 'Aggro', colors: ['B', 'R'] },
      { id: 'blue-black-allies', name: 'Blue-Black Allies', style: 'Midrange', colors: ['U', 'B'] },
      { id: 'red-green-landfall', name: 'Red-Green Landfall', style: 'Aggro', colors: ['R', 'G'] },
    ],
  },
  {
    id: 'rav',
    code: 'RAV',
    name: 'Ravnica: City of Guilds',
    releaseDate: '2005-10-07',
    era: 'Classic',
    blurb: 'The original four guilds: Boros tempo, Dimir control, Golgari dredge, and Selesnya convoke.',
    styles: ['Aggro', 'Control', 'Midrange'],
    decks: [
      { id: 'boros-tempo', name: 'Boros Tempo', style: 'Aggro', colors: ['R', 'W'] },
      { id: 'dimir-control', name: 'Dimir Control', style: 'Control', colors: ['U', 'B'] },
      { id: 'golgari-graveyard', name: 'Golgari Graveyard', style: 'Midrange', colors: ['B', 'G'] },
      { id: 'selesnya-tokens', name: 'Selesnya Tokens', style: 'Midrange', colors: ['G', 'W'] },
    ],
  },
  {
    id: 'gpt',
    code: 'GPT',
    name: 'Guildpact / Ravnica: City of Guilds',
    releaseDate: '2006-02-03',
    era: 'Classic',
    blurb: 'Gruul Bloodthirst and Izzet Replicate spell chains meet Orzhov Haunt attrition.',
    styles: ['Aggro', 'Control', 'Midrange'],
    decks: [
      { id: 'gruul-bloodthirst', name: 'Gruul Bloodthirst', style: 'Aggro', colors: ['R', 'G'] },
      { id: 'izzet-replicate', name: 'Izzet Replicate', style: 'Control', colors: ['U', 'R'] },
      { id: 'orzhov-haunt', name: 'Orzhov Haunt', style: 'Midrange', colors: ['W', 'B'] },
      { id: 'selesnya-convoke', name: 'Selesnya Convoke', style: 'Midrange', colors: ['G', 'W'] },
    ],
  },
  {
    id: 'dis',
    code: 'DIS',
    name: 'Dissension / Guildpact / Ravnica',
    releaseDate: '2006-05-05',
    era: 'Classic',
    blurb: 'Full original Ravnica block guild battles across seven qualified guild decks.',
    styles: ['Aggro', 'Control', 'Midrange'],
    decks: [
      { id: 'orzhov-haunt', name: 'Orzhov Haunt', style: 'Control', colors: ['W', 'B'] },
      { id: 'boros-tempo', name: 'Boros Tempo', style: 'Aggro', colors: ['R', 'W'] },
      { id: 'selesnya-tokens', name: 'Selesnya Tokens', style: 'Midrange', colors: ['G', 'W'] },
      { id: 'dimir-control', name: 'Dimir Control', style: 'Control', colors: ['U', 'B'] },
      { id: 'izzet-replicate', name: 'Izzet Replicate', style: 'Control', colors: ['U', 'R'] },
      { id: 'golgari-graveyard', name: 'Golgari Graveyard', style: 'Midrange', colors: ['B', 'G'] },
      { id: 'gruul-bloodthirst', name: 'Gruul Bloodthirst', style: 'Aggro', colors: ['R', 'G'] },
    ],
    unqualifiedDecks: [{ id: 'simic-graft', name: 'Simic Graft', style: 'Midrange', colors: ['G', 'U'] }],
  },
  {
    id: 'm10',
    code: 'M10',
    name: 'Magic 2010',
    releaseDate: '2009-07-17',
    era: 'Classic',
    blurb: 'Crisp classic core-set fundamentals: Blue-Black Control against Red-Green Ramp and Sacrifice.',
    styles: ['Control', 'Midrange', 'Ramp'],
    decks: [
      { id: 'blue-black-control', name: 'Blue-Black Control', style: 'Control', colors: ['U', 'B'] },
      { id: 'red-green-ramp', name: 'Red-Green Ramp', style: 'Ramp', colors: ['R', 'G'] },
      { id: 'black-red-sacrifice', name: 'Black-Red Sacrifice', style: 'Midrange', colors: ['B', 'R'] },
      { id: 'green-white-creatures', name: 'Green-White Creatures', style: 'Midrange', colors: ['G', 'W'] },
    ],
  },
  {
    id: 'm11',
    code: 'M11',
    name: 'Magic 2011',
    releaseDate: '2010-07-16',
    era: '2011 Caw-Blade',
    blurb: 'Iconic Titans and tight core-set combat across Flyers, Control, Sacrifice, and Ramp.',
    styles: ['Aggro', 'Control', 'Ramp'],
    decks: [
      { id: 'white-blue-flyers', name: 'White-Blue Flyers', style: 'Aggro', colors: ['W', 'U'] },
      { id: 'blue-black-control', name: 'Blue-Black Control', style: 'Control', colors: ['U', 'B'] },
      { id: 'black-red-sacrifice', name: 'Black-Red Sacrifice', style: 'Midrange', colors: ['B', 'R'] },
      { id: 'red-green-ramp', name: 'Red-Green Ramp', style: 'Ramp', colors: ['R', 'G'] },
    ],
  },
  {
    id: 'm12',
    code: 'M12',
    name: 'Magic 2012',
    releaseDate: '2011-07-15',
    era: '2011–2017 Classics',
    blurb: 'Bloodthirst aggro curves test White-Blue Flyers and Green-White Creature midrange.',
    styles: ['Aggro', 'Midrange'],
    decks: [
      { id: 'white-blue-flyers', name: 'White-Blue Flyers', style: 'Aggro', colors: ['W', 'U'] },
      { id: 'black-red-bloodthirst', name: 'Black-Red Bloodthirst', style: 'Aggro', colors: ['B', 'R'] },
      { id: 'red-green-bloodthirst', name: 'Red-Green Bloodthirst', style: 'Aggro', colors: ['R', 'G'] },
      { id: 'green-white-creatures', name: 'Green-White Creatures', style: 'Midrange', colors: ['G', 'W'] },
    ],
  },
  {
    id: 'm13',
    code: 'M13',
    name: 'Magic 2013',
    releaseDate: '2012-07-13',
    era: '2013 ISD–RTR',
    blurb: 'Exalted solo attackers, Red-White tokens, Flyers, and Blue-Black Control.',
    styles: ['Aggro', 'Control', 'Midrange'],
    decks: [
      { id: 'white-blue-flyers', name: 'White-Blue Flyers', style: 'Aggro', colors: ['W', 'U'] },
      { id: 'white-black-exalted', name: 'White-Black Exalted', style: 'Midrange', colors: ['W', 'B'] },
      { id: 'blue-black-control', name: 'Blue-Black Control', style: 'Control', colors: ['U', 'B'] },
      { id: 'red-green-aggro', name: 'Red-Green Aggro', style: 'Aggro', colors: ['R', 'G'] },
      { id: 'red-white-tokens', name: 'Red-White Tokens', style: 'Aggro', colors: ['R', 'W'] },
    ],
  },
  {
    id: 'm14',
    code: 'M14',
    name: 'Magic 2014',
    releaseDate: '2013-07-19',
    era: '2011–2017 Classics',
    blurb: 'Slivers, Black-Red Sacrifice, and classic Blue-Black Control fundamentals.',
    styles: ['Aggro', 'Control', 'Midrange'],
    decks: [
      { id: 'white-blue-flyers', name: 'White-Blue Flyers', style: 'Aggro', colors: ['W', 'U'] },
      { id: 'blue-black-control', name: 'Blue-Black Control', style: 'Control', colors: ['U', 'B'] },
      { id: 'black-red-sacrifice', name: 'Black-Red Sacrifice', style: 'Midrange', colors: ['B', 'R'] },
      { id: 'red-green-creatures', name: 'Red-Green Creatures', style: 'Midrange', colors: ['R', 'G'] },
      { id: 'green-white-slivers', name: 'Green-White Slivers', style: 'Aggro', colors: ['G', 'W'] },
    ],
  },
  {
    id: 'm15',
    code: 'M15',
    name: 'Magic 2015',
    releaseDate: '2014-07-18',
    era: '2014 THS–KTK',
    blurb: 'Convoke swarm boards, Black-Red Attrition, Lifegain synergies, and Red-Green Monsters.',
    styles: ['Aggro', 'Midrange', 'Ramp'],
    decks: [
      { id: 'red-green-monsters', name: 'Red-Green Monsters', style: 'Ramp', colors: ['R', 'G'] },
      { id: 'blue-black-lifegain', name: 'Blue-Black Lifegain', style: 'Control', colors: ['U', 'B'] },
      { id: 'black-red-attrition', name: 'Black-Red Attrition', style: 'Midrange', colors: ['B', 'R'] },
      { id: 'green-white-convoke', name: 'Green-White Convoke', style: 'Aggro', colors: ['G', 'W'] },
    ],
  },
];

const LIMITED_SETS: readonly LimitedFormatCatalogSpec[] = [
  {
    id: 'isd',
    code: 'ISD',
    name: 'Innistrad',
    releaseDate: '2011-09-30',
    era: '2013 ISD–RTR',
    featuredClassic: true,
    blurb: 'All-Time Draft Classic: self-mill Spider Spawning, Burning Vengeance, and double-faced horror.',
    cardsPerPack: 15,
    boosterSlots: [
      { slot: 'Rare / Mythic (SFC)', count: 1 },
      { slot: 'Uncommon (SFC)', count: 3 },
      { slot: 'Common (SFC)', count: 9 },
      { slot: 'Double-Faced Card', count: 1, note: 'Dedicated DFC sheet' },
      { slot: 'Basic Land', count: 1 },
    ],
    notes: '15-card booster with dedicated Double-Faced Card slot.',
  },
  {
    id: 'ktk',
    code: 'KTK',
    name: 'Khans of Tarkir',
    releaseDate: '2014-09-26',
    era: '2014 THS–KTK',
    featuredClassic: true,
    blurb: 'All-Time Draft Classic: Morph mind games, five-color wedge fixing, and Delve payoffs.',
    cardsPerPack: 15,
    boosterSlots: STANDARD_15_SLOTS,
    notes: '3-color wedge format with high-density dual lands and Morph.',
  },
  {
    id: 'roe',
    code: 'ROE',
    name: 'Rise of the Eldrazi',
    releaseDate: '2010-04-23',
    era: 'Classic',
    featuredClassic: true,
    blurb:
      'All-Time Draft Classic: slower big-mana Limited built around Eldrazi Spawn, Levelers, and Defenders.',
    cardsPerPack: 15,
    boosterSlots: STANDARD_15_SLOTS,
  },
  {
    id: 'dom',
    code: 'DOM',
    name: 'Dominaria',
    releaseDate: '2018-04-27',
    era: 'Recent & Upcoming',
    featuredClassic: true,
    blurb:
      'All-Time Draft Classic: Historic matters, Kicker flexibility, Sagas, and a guaranteed Legendary creature per pack.',
    cardsPerPack: 15,
    boosterSlots: [
      { slot: 'Legendary Rare / Mythic or Uncommon', count: 1, note: 'Guaranteed Legendary slot' },
      { slot: 'Uncommon', count: 3 },
      { slot: 'Common', count: 10 },
      { slot: 'Basic Land', count: 1 },
    ],
    notes: 'Includes Dominaria Legendary collation slot in every booster.',
  },
  {
    id: 'rtr',
    code: 'RTR',
    name: 'Return to Ravnica',
    releaseDate: '2012-10-05',
    era: '2013 ISD–RTR',
    featuredClassic: true,
    blurb:
      'All-Time Draft Classic: Five Ravnica guilds (Azorius, Izzet, Rakdos, Golgari, Selesnya) with crisp guildgates.',
    cardsPerPack: 15,
    boosterSlots: STANDARD_15_SLOTS,
  },
  {
    id: 'lrw',
    code: 'LRW',
    name: 'Lorwyn',
    releaseDate: '2007-10-12',
    era: 'Classic',
    featuredClassic: true,
    blurb:
      'All-Time Draft Classic: Deep Changeling bridges across Merfolk, Faeries, Elves, Goblins, and Giants.',
    cardsPerPack: 15,
    boosterSlots: LORWYN_15_SLOTS,
  },
  {
    id: 'akh-hou',
    code: 'AKH-HOU',
    name: 'Amonkhet / Hour of Devastation',
    releaseDate: '2017-07-14',
    era: '2011–2017 Classics',
    blurb:
      'Official HOU–HOU–AKH Draft and 4× HOU + 2× AKH Sealed featuring Exert, Embalm, Eternalize, Afflict, and Cycling.',
    cardsPerPack: 15,
    boosterSlots: STANDARD_15_SLOTS,
    notes:
      'Multi-product Amonkhet block format: HOU–HOU–AKH Draft and 4× HOU + 2× AKH Sealed (with Amonkhet Invocations in the foil slot).',
  },
  {
    id: 'avr',
    code: 'AVR',
    name: 'Avacyn Restored',
    releaseDate: '2012-05-04',
    era: '2013 ISD–RTR',
    blurb: 'Miracles, Soulbond pairs, and Angels in a high-impact solo-set Limited environment.',
    cardsPerPack: 15,
    boosterSlots: STANDARD_15_SLOTS,
  },
  {
    id: 'bng',
    code: 'BNG',
    name: 'Born of the Gods',
    releaseDate: '2014-02-07',
    era: '2014 THS–KTK',
    blurb: 'Inspired untap engines, Tribute monsters, Bestow enchantments, and Heroic payoffs.',
    cardsPerPack: 15,
    boosterSlots: STANDARD_15_SLOTS,
  },
  {
    id: 'dka',
    code: 'DKA',
    name: 'Dark Ascension / Innistrad',
    releaseDate: '2012-02-03',
    era: '2013 ISD–RTR',
    blurb: 'Official DKA–ISD–ISD Draft and 2× DKA + 4× ISD Sealed with dedicated Double-Faced Card slots.',
    cardsPerPack: 15,
    boosterSlots: [
      { slot: 'Rare / Mythic (SFC)', count: 1 },
      { slot: 'Uncommon (SFC)', count: 3 },
      { slot: 'Common (SFC)', count: 9 },
      { slot: 'Double-Faced Card', count: 1, note: 'Dedicated DFC sheet' },
      { slot: 'Basic Land', count: 1 },
    ],
    notes: 'Multi-product Innistrad block format: DKA–ISD–ISD Draft and 2× DKA + 4× ISD Sealed.',
  },
  {
    id: 'gtc',
    code: 'GTC',
    name: 'Gatecrash',
    releaseDate: '2013-02-01',
    era: '2013 ISD–RTR',
    blurb: 'Fast, punchy guild combat featuring Boros, Gruul, Orzhov, Dimir, and Simic.',
    cardsPerPack: 15,
    boosterSlots: STANDARD_15_SLOTS,
  },
  {
    id: 'jou',
    code: 'JOU',
    name: 'Journey into Nyx',
    releaseDate: '2014-05-02',
    era: '2014 THS–KTK',
    blurb: 'Constellation enchantment engines, Strive combat tricks, and Heroic velocity.',
    cardsPerPack: 15,
    boosterSlots: STANDARD_15_SLOTS,
  },
  {
    id: 'kld-aer',
    code: 'KLD-AER',
    name: 'Kaladesh / Aether Revolt',
    releaseDate: '2017-01-20',
    era: '2011–2017 Classics',
    blurb:
      'Official AER–AER–KLD Draft and 4× AER + 2× KLD Sealed featuring Energy, Vehicles, Fabricate, Improvise, and Revolt.',
    cardsPerPack: 15,
    boosterSlots: STANDARD_15_SLOTS,
    notes:
      'Multi-product Kaladesh block format: AER–AER–KLD Draft and 4× AER + 2× KLD Sealed (with Kaladesh Inventions in the foil slot).',
  },
  {
    id: 'm10',
    code: 'M10',
    name: 'Magic 2010',
    releaseDate: '2009-07-17',
    era: 'Classic',
    blurb:
      'Back-to-basics core set draft with iconic Lightning Bolt, Baneslayer Angel, and clean fundamentals.',
    cardsPerPack: 15,
    boosterSlots: STANDARD_15_SLOTS,
  },
  {
    id: 'm11',
    code: 'M11',
    name: 'Magic 2011',
    releaseDate: '2010-07-16',
    era: '2011 Caw-Blade',
    blurb: 'Primeval Titan era core set Limited with Scry and classic two-color bread-and-butter gameplay.',
    cardsPerPack: 15,
    boosterSlots: STANDARD_15_SLOTS,
  },
  {
    id: 'm12',
    code: 'M12',
    name: 'Magic 2012',
    releaseDate: '2011-07-15',
    era: '2011–2017 Classics',
    blurb: 'Aggressive Bloodthirst curves punish slow openings in brisk core-set matches.',
    cardsPerPack: 15,
    boosterSlots: STANDARD_15_SLOTS,
  },
  {
    id: 'm13',
    code: 'M13',
    name: 'Magic 2013',
    releaseDate: '2012-07-13',
    era: '2013 ISD–RTR',
    blurb: 'Beloved core-set Limited format driven by Exalted, Ring equipment, and balanced color pairs.',
    cardsPerPack: 15,
    boosterSlots: STANDARD_15_SLOTS,
  },
  {
    id: 'm14',
    code: 'M14',
    name: 'Magic 2014',
    releaseDate: '2013-07-19',
    era: '2011–2017 Classics',
    blurb: 'Blue Opportunity control, Sliver tribal, and grindy value engines.',
    cardsPerPack: 15,
    boosterSlots: STANDARD_15_SLOTS,
  },
  {
    id: 'm15',
    code: 'M15',
    name: 'Magic 2015',
    releaseDate: '2014-07-18',
    era: '2014 THS–KTK',
    blurb: 'Convoke swarm boards, Soul cycle bombs, and tight core-set fundamentals.',
    cardsPerPack: 15,
    boosterSlots: STANDARD_15_SLOTS,
  },
  {
    id: 'mbs',
    code: 'MBS',
    name: 'Mirrodin Besieged',
    releaseDate: '2011-02-04',
    era: '2011 Caw-Blade',
    blurb: 'Infect poison racing vs Metalcraft artifact synergy in Mirrodin Besieged.',
    cardsPerPack: 15,
    boosterSlots: STANDARD_15_SLOTS,
  },
  {
    id: 'nph',
    code: 'NPH',
    name: 'New Phyrexia',
    releaseDate: '2011-05-13',
    era: '2011 Caw-Blade',
    blurb: 'Phyrexian mana splashes, Golem tokens, and high-tension Infect decks.',
    cardsPerPack: 15,
    boosterSlots: STANDARD_15_SLOTS,
  },
  {
    id: 'ori',
    code: 'ORI',
    name: 'Magic Origins',
    releaseDate: '2015-07-17',
    era: '2011–2017 Classics',
    blurb: 'Tight tempo-driven Limited with Renown, Prowess, and Spell Mastery.',
    cardsPerPack: 15,
    boosterSlots: STANDARD_15_SLOTS,
  },
  {
    id: 'som',
    code: 'SOM',
    name: 'Scars of Mirrodin',
    releaseDate: '2010-10-01',
    era: '2011 Caw-Blade',
    blurb: 'Artifact-dense Limited with Metalcraft payoffs, Myr mana ramp, and Infect.',
    cardsPerPack: 15,
    boosterSlots: STANDARD_15_SLOTS,
  },
  {
    id: 'ths',
    code: 'THS',
    name: 'Theros',
    releaseDate: '2013-09-27',
    era: '2014 THS–KTK',
    blurb: 'Bestow Voltron monsters, Heroic triggers, and Devotion finishers.',
    cardsPerPack: 15,
    boosterSlots: STANDARD_15_SLOTS,
  },
  {
    id: 'wwk',
    code: 'WWK',
    name: 'Worldwake / Zendikar',
    releaseDate: '2010-02-05',
    era: '2011 Caw-Blade',
    blurb:
      'Official WWK–ZEN–ZEN Draft and 2× WWK + 4× ZEN Sealed with aggressive Landfall, Multikicker, and Allies.',
    cardsPerPack: 15,
    boosterSlots: STANDARD_15_SLOTS,
    notes: 'Multi-product Zendikar block format: WWK–ZEN–ZEN Draft and 2× WWK + 4× ZEN Sealed.',
  },
  {
    id: 'xln',
    code: 'XLN',
    name: 'Ixalan',
    releaseDate: '2017-09-29',
    era: '2011–2017 Classics',
    blurb: 'Four tribes — Pirates, Merfolk, Vampires, and Dinosaurs — race with Explore and Raid.',
    cardsPerPack: 15,
    boosterSlots: STANDARD_15_SLOTS,
  },
  {
    id: 'zen',
    code: 'ZEN',
    name: 'Zendikar',
    releaseDate: '2009-10-02',
    era: '2011 Caw-Blade',
    blurb: 'Hyper-aggressive Landfall racing and Ally synergies.',
    cardsPerPack: 15,
    boosterSlots: STANDARD_15_SLOTS,
  },
];

export const LIMITED_SET_IDS: readonly string[] = LIMITED_SETS.map((spec) => spec.id);

export function inferLimitedSetStem(
  cardIds: readonly string[],
  stagedSets: readonly { readonly stem: string; readonly code?: string | null }[],
): string | null {
  return inferStemFromCardIds(cardIds, stagedSets, LIMITED_SET_IDS);
}

function findOfficialSetRow(stagedSets: readonly StagedSetRow[], id: string): StagedSetRow | undefined {
  const lower = id.toLocaleLowerCase();
  return stagedSets.find(
    (row) =>
      row.origin === 'official' &&
      (row.stem.toLocaleLowerCase() === lower || (row.code ?? '').toLocaleLowerCase() === lower),
  );
}

function statusOf(
  compiled: boolean,
  qualified: boolean,
  bundled: boolean,
  missingReason: string,
  overrideKind?: PlayLibraryStatus['kind'],
  overridePill?: string,
): PlayLibraryStatus {
  const playable = compiled && qualified && bundled;
  if (playable) {
    return {
      compiled,
      qualified,
      bundled,
      playable: true,
      kind: 'playable',
      pillLabel: 'Playable on this device',
    };
  }
  if (overrideKind !== undefined && overridePill !== undefined) {
    return {
      compiled,
      qualified,
      bundled,
      playable: false,
      kind: overrideKind,
      pillLabel: overridePill,
      blockingReason: missingReason,
    };
  }
  if (compiled && !qualified) {
    return {
      compiled,
      qualified,
      bundled,
      playable: false,
      kind: 'compiled-unqualified',
      pillLabel: 'Compiled · Unqualified',
      blockingReason: missingReason,
    };
  }
  if (qualified && !bundled) {
    return {
      compiled,
      qualified,
      bundled,
      playable: false,
      kind: 'qualified-not-bundled',
      pillLabel: 'Qualified · Not Bundled',
      blockingReason: missingReason,
    };
  }
  return {
    compiled,
    qualified,
    bundled,
    playable: false,
    kind: 'tracked-preview',
    pillLabel: 'Tracked Preview',
    blockingReason: missingReason,
  };
}

// ---------------------------------------------------------------------------
// Historical Standard & Modern Classics Tournament Entries
// ---------------------------------------------------------------------------

interface CuratedTournamentMatchupSpec {
  readonly id: string;
  readonly cohortId: string;
  readonly title: string;
  readonly eventLabel: string;
  readonly blurb: string;
  readonly featuredClassic: boolean;
  readonly pairingKind: PlayLibraryProvenanceKind;
  readonly formatCode: string;
  readonly primaryDeckId: string;
  readonly opponentDeckId: string;
  readonly eventIdFilter?: string;
  readonly eraGroup?: string;
}

const CURATED_HISTORICAL_MATCHUPS: readonly CuratedTournamentMatchupSpec[] = [
  {
    id: 'historical:pt-ktk-2014:finals',
    cohortId: 'pt-ktk-2014',
    title: 'PT Khans of Tarkir 2014 Finals',
    eventLabel: 'Pro Tour Khans of Tarkir · 2014-10-12',
    blurb:
      'Authentic THS–KTK Standard Top 8 showdown: Ari Lax’s Siege Rhino Abzan Midrange faces Shaun McLaren’s Mantis Rider Jeskai Tempo (all 8 Top 8 60+15 lists included).',
    featuredClassic: true,
    pairingKind: 'documented-pairing',
    formatCode: 'PT KTK',
    primaryDeckId: 'pt-ktk-2014-247645',
    opponentDeckId: 'pt-ktk-2014-247650',
  },
  {
    id: 'historical:pt-ktk-2014:ascendancy-vs-control',
    cohortId: 'pt-ktk-2014',
    title: 'PT KTK 2014 — Ascendancy vs UB Control',
    eventLabel: 'Pro Tour Khans of Tarkir Top 8 · 2014-10-12',
    blurb:
      'Lee Shi Tian’s Jeskai Ascendancy combo engine tests Ivan Floch’s Pearl Lake Ancient UB Control in an app-curated clash from the 2014 Pro Tour Top 8.',
    featuredClassic: true,
    pairingKind: 'app-curated',
    formatCode: 'PT KTK',
    primaryDeckId: 'pt-ktk-2014-247643',
    opponentDeckId: 'pt-ktk-2014-247649',
  },
  {
    id: 'historical:gp-miami-2013:finals',
    cohortId: 'gp-miami-2013',
    title: 'GP Miami 2013 Finals — Jund vs Reanimator',
    eventLabel: 'Grand Prix Miami · 2013-06-30',
    blurb:
      'Peak ISD–RTR Standard: Reid Duke’s Thragtusk & Huntmaster Jund Midrange battles Josh McClain’s Unburial Rites Reanimator (all complete GP Miami Top 8 lists included).',
    featuredClassic: true,
    pairingKind: 'documented-pairing',
    formatCode: 'GP MIA',
    primaryDeckId: 'gp-miami-2013-230045',
    opponentDeckId: 'gp-miami-2013-230039',
  },
  {
    id: 'historical:gp-miami-2013:junk-vs-hexproof',
    cohortId: 'gp-miami-2013',
    title: 'GP Miami 2013 — Junk vs Bant Hexproof',
    eventLabel: 'Grand Prix Miami Top 8 · 2013-06-30',
    blurb:
      'Brad Nelson’s Junk Midrange races Valentin Mackl’s Geist of Saint Traft Bant Hexproof in an app-curated GP Miami Top 8 matchup.',
    featuredClassic: true,
    pairingKind: 'app-curated',
    formatCode: 'GP MIA',
    primaryDeckId: 'gp-miami-2013-230040',
    opponentDeckId: 'gp-miami-2013-230041',
  },
  {
    id: 'historical:caw-blade-2011:pt-paris-finals',
    cohortId: 'caw-blade-2011',
    title: 'PT Paris 2011 Finals — Caw-Blade vs Boros',
    eventLabel: 'Pro Tour Paris · 2011-02-13',
    blurb:
      'Ben Stark’s Hall of Fame Mystic Caw Go (Jace, Stoneforge Mystic, Squadron Hawk) squares off against Paul Rietzl’s Steppe Lynx Boros Landfall.',
    featuredClassic: true,
    pairingKind: 'documented-pairing',
    formatCode: 'PT PAR',
    primaryDeckId: 'pt-paris-2011-209238',
    opponentDeckId: 'pt-paris-2011-209239',
    eventIdFilter: 'pt-paris-2011',
  },
  {
    id: 'historical:caw-blade-2011:gp-dallas-finals',
    cohortId: 'caw-blade-2011',
    title: 'GP Dallas 2011 Finals — Caw-Blade vs RUG',
    eventLabel: 'Grand Prix Dallas–Fort Worth · 2011-04-10',
    blurb:
      'David Shiels’s champion Caw-Blade faces Orrin Beasley’s Lotus Cobra & Inferno Titan RUG Control from the GP Dallas Top 8.',
    featuredClassic: true,
    pairingKind: 'documented-pairing',
    formatCode: 'GP DFW',
    primaryDeckId: 'gp-dallas-2011-211343',
    opponentDeckId: 'gp-dallas-2011-211344',
    eventIdFilter: 'gp-dallas-2011',
  },
  {
    id: 'historical:caw-blade-2011:nph-caw-vs-twin',
    cohortId: 'caw-blade-2011',
    title: '2011 Post-NPH — Caw-Blade vs Splinter Twin',
    eventLabel: 'ZEN–NPH Standard · 2011-06-15',
    blurb:
      'Peak pre-ban New Phyrexia Standard: Paulo Vitor Damo da Rosa’s Batterskull Caw-Blade battles Brendan Hurst’s Deceiver Exarch + Splinter Twin combo.',
    featuredClassic: true,
    pairingKind: 'app-curated',
    formatCode: 'NPH ST',
    primaryDeckId: 'nph-jun-2011-212694',
    opponentDeckId: 'nph-jun-2011-212699',
  },
  {
    id: 'historical:pt-dka-2012:kibler-vs-finkel',
    cohortId: 'pt-dka-2012',
    title: 'PT Dark Ascension 2012 — Kessig Titan vs UWb Delver',
    eventLabel: 'Pro Tour Dark Ascension · 2012-02-12',
    blurb:
      'Hall of Fame semifinal clash in Honolulu: Brian Kibler’s Primeval Titan Wolf Run Ramp battles Jon Finkel’s Lingering Souls UWb Delver.',
    featuredClassic: true,
    pairingKind: 'documented-pairing',
    formatCode: 'PT DKA',
    primaryDeckId: 'pt-dka-2012-216333',
    opponentDeckId: 'pt-dka-2012-216330',
  },
  {
    id: 'historical:scg-atl-2012:finals',
    cohortId: 'scg-atl-2012',
    title: 'SCG Invitational Atlanta 2012 Finals — Delver vs Solar Flare',
    eventLabel: 'SCG Invitational: Atlanta · 2012-09-23',
    blurb:
      'Final weekend of SOM–M13 Standard: Todd Anderson’s champion UW Delver faces Chi Hoi Yim’s Unburial Rites Solar Flare.',
    featuredClassic: true,
    pairingKind: 'documented-pairing',
    formatCode: 'SCG ATL',
    primaryDeckId: 'scg-atl-2012-221004',
    opponentDeckId: 'scg-atl-2012-221005',
  },
  {
    id: 'historical:pt-gtc-2013:finals',
    cohortId: 'pt-gtc-2013',
    title: 'PT Gatecrash 2013 Finals — The Aristocrats vs UWR Midrange',
    eventLabel: 'Pro Tour Gatecrash · 2013-02-17',
    blurb:
      'Montreal Top 8 finale: Tom Martell’s Falkenrath Aristocrat & Reckoner sacrifice deck takes on Joel Larsson’s UWR Flash Midrange.',
    featuredClassic: true,
    pairingKind: 'documented-pairing',
    formatCode: 'PT GTC',
    primaryDeckId: 'pt-gtc-2013-225422',
    opponentDeckId: 'pt-gtc-2013-225421',
  },
  {
    id: 'historical:pt-ths-2013:devotion-clash',
    cohortId: 'pt-ths-2013',
    title: 'PT Theros 2013 — Blue vs Green Devotion',
    eventLabel: 'Pro Tour Theros · 2013-10-13',
    blurb:
      'Birth of the Theros Devotion era: Jérémy Dezani’s champion Master of Waves Devotion to Blue tests Makihito Mihara’s Nykthos Devotion to Green.',
    featuredClassic: true,
    pairingKind: 'documented-pairing',
    formatCode: 'PT THS',
    primaryDeckId: 'pt-ths-2013-233542',
    opponentDeckId: 'pt-ths-2013-233545',
  },
  {
    id: 'historical:scg-atl-2014:finals',
    cohortId: 'scg-atl-2014',
    title: 'SCG Atlanta 2014 Finals — Red Deck Wins vs Jund',
    eventLabel: 'SCG Standard Open: Atlanta · 2014-09-13',
    blurb:
      'Late RTR–M15 Standard showdown: Manuel Orellana’s Rabblemaster Red Deck Wins races Gonzalo Velasquez’s Courser & Planeswalker Jund.',
    featuredClassic: true,
    pairingKind: 'documented-pairing',
    formatCode: 'SCG ATL',
    primaryDeckId: 'scg-atl-2014-247035',
    opponentDeckId: 'scg-atl-2014-247036',
  },
  {
    id: 'historical:pt-xln-2017:finals',
    cohortId: 'pt-xln-2017',
    title: 'PT Ixalan 2017 Finals — Sultai Energy vs God-Pharaoh’s Gift',
    eventLabel: 'Pro Tour Ixalan · 2017-11-04',
    blurb:
      'Albuquerque KLD–XLN Standard finale: Seth Manfield’s Scarab God Sultai Energy faces Pascal Maynard’s Refurbish UW God-Pharaoh’s Gift.',
    featuredClassic: true,
    pairingKind: 'documented-pairing',
    formatCode: 'PT XLN',
    primaryDeckId: 'pt-xln-2017-307655',
    opponentDeckId: 'pt-xln-2017-307654',
  },
  {
    id: 'historical:pt-xln-2017:red-vs-vehicles',
    cohortId: 'pt-xln-2017',
    title: 'PT Ixalan 2017 — Ramunap Red vs Mardu Vehicles',
    eventLabel: 'Pro Tour Ixalan Top 4 · 2017-11-04',
    blurb:
      'Albuquerque semifinal aggro clash: John Rolf’s Hazoret & Rampaging Ferocidon Red Deck Wins races Samuel Ihlenfeldt’s Heart of Kiran & Toolcraft Exemplar Mardu Vehicles.',
    featuredClassic: true,
    pairingKind: 'app-curated',
    formatCode: 'PT XLN',
    primaryDeckId: 'pt-xln-2017-307658',
    opponentDeckId: 'pt-xln-2017-307659',
  },
  {
    id: 'historical:ori-2015:prague-vs-sandiego',
    cohortId: 'ori-2015',
    title: '2015 Magic Origins — UB Control vs Golgari Constellation',
    eventLabel: 'GP Prague & GP San Diego · August 2015',
    blurb:
      'Late THS–ORI Standard clash: Peter Vieren’s GP Prague finalist Languish & Dig Through Time UB Control battles Artur Villela’s GP San Diego finalist Doomwake Giant & Eidolon of Blossoms Golgari Constellation.',
    featuredClassic: true,
    pairingKind: 'app-curated',
    formatCode: 'ORI ST',
    primaryDeckId: 'gp-prague-2015-259503',
    opponentDeckId: 'gp-san-diego-2015-258632',
    eraGroup: '2015 · Magic Origins era',
  },
  {
    id: 'historical:worlds-2017:ramunap-vs-scarab',
    cohortId: 'worlds-2017',
    title: 'Worlds 2017 — Ramunap Red vs Scarab God Control',
    eventLabel: '2017 World Championship (Boston) · 2017-10-08',
    blurb:
      'Amonkhet & Hour of Devastation stars collide: Javier Dominguez’s Hazoret & Ramunap Ruins Red Deck Wins races Kelvin Chew’s Scarab God & Search for Azcanta UB Control.',
    featuredClassic: true,
    pairingKind: 'app-curated',
    formatCode: 'WC17',
    primaryDeckId: 'worlds-2017-305890',
    opponentDeckId: 'worlds-2017-305891',
    eraGroup: '2017 · Amonkhet & Hour of Devastation era',
  },
  {
    id: 'historical:wmc-2017:gift-vs-uw-control',
    cohortId: 'wmc-2017',
    title: 'WMC 2017 — God-Pharaoh’s Gift vs UW Approach',
    eventLabel: '2017 World Magic Cup (Nice) · 2017-12-03',
    blurb:
      'Kenta Harane’s champion Japan Team Refurbish + God-Pharaoh’s Gift engine battles Piotr Głogowski’s Poland Team Drake Haven & Settle the Wreckage UW Control.',
    featuredClassic: true,
    pairingKind: 'app-curated',
    formatCode: 'WMC17',
    primaryDeckId: 'wmc-2017-309953',
    opponentDeckId: 'wmc-2017-309947',
    eraGroup: '2017 · Amonkhet & Hour of Devastation era',
  },
  {
    id: 'historical:worlds-2017:finals',
    cohortId: 'worlds-2017',
    title: 'Worlds 2017 Finals — Temur Energy vs Ramunap Red',
    eventLabel: '2017 World Championship Finals · 2017-10-08',
    blurb:
      'Boston World Championship finale: William Jensen’s Glorybringer & Longtusk Cub Temur Energy faces Javier Dominguez’s Hazoret & Ramunap Ruins Red Deck Wins.',
    featuredClassic: true,
    pairingKind: 'documented-pairing',
    formatCode: 'WC17',
    primaryDeckId: 'worlds-2017-305889',
    opponentDeckId: 'worlds-2017-305890',
    eraGroup: '2017 · Ixalan era',
  },
  {
    id: 'historical:pt-rtr-2012-modern:finals',
    cohortId: 'pt-rtr-2012-modern',
    title: 'PT RTR 2012 Modern Finals — Sunny Side Up vs Jund',
    eventLabel: 'Pro Tour Return to Ravnica (Modern) · 2012-10-21',
    blurb:
      'Stanislav Cifka’s Second Sunrise Eggs combo squares off against Yuuya Watanabe’s Bloodbraid Elf & Deathrite Shaman Jund.',
    featuredClassic: true,
    pairingKind: 'documented-pairing',
    formatCode: 'PT RTR',
    primaryDeckId: 'pt-rtr-2012-221862',
    opponentDeckId: 'pt-rtr-2012-221864',
  },
  {
    id: 'historical:pt-rtr-2012-modern:jund-vs-scapeshift',
    cohortId: 'pt-rtr-2012-modern',
    title: 'PT RTR 2012 Modern — Jund vs Scapeshift',
    eventLabel: 'Pro Tour Return to Ravnica Top 4 (Modern) · 2012-10-21',
    blurb:
      'David Ochoa’s Bloodbraid Elf & Deathrite Shaman Jund tests Shi Tian Lee’s Cryptic Command + Valakut Scapeshift combo.',
    featuredClassic: true,
    pairingKind: 'app-curated',
    formatCode: 'PT RTR',
    primaryDeckId: 'pt-rtr-2012-221859',
    opponentDeckId: 'pt-rtr-2012-221858',
  },
  {
    id: 'historical:pt-rtr-2012-modern:affinity-vs-infect',
    cohortId: 'pt-rtr-2012-modern',
    title: 'PT RTR 2012 Modern — Affinity vs UG Infect',
    eventLabel: 'Pro Tour Return to Ravnica Top 8 (Modern) · 2012-10-21',
    blurb:
      'Breakneck Modern combat race: Pedro Carvalho’s Cranial Plating Affinity faces Kelvin Chew’s Noble Hierarch & Inkmoth Nexus Infect Combo.',
    featuredClassic: true,
    pairingKind: 'app-curated',
    formatCode: 'PT RTR',
    primaryDeckId: 'pt-rtr-2012-221860',
    opponentDeckId: 'pt-rtr-2012-221857',
  },
  {
    id: 'historical:gp-chicago-2012-modern:jund-vs-cawblade',
    cohortId: 'gp-chicago-2012-modern',
    title: 'GP Chicago 2012 Modern — Jund vs UW Caw-Blade',
    eventLabel: 'Grand Prix Chicago Top 4 (Modern) · 2012-11-11',
    blurb:
      'Jacob Wilson’s champion Deathrite Shaman & Lingering Souls Jund meets Edgar Flores’s Geist of Saint Traft & Restoration Angel Modern Caw-Blade.',
    featuredClassic: true,
    pairingKind: 'app-curated',
    formatCode: 'GP CHI',
    primaryDeckId: 'gp-chicago-2012-222386',
    opponentDeckId: 'gp-chicago-2012-222384',
  },
  {
    id: 'historical:gp-antwerp-2013-modern:twin-vs-jund',
    cohortId: 'gp-antwerp-2013-modern',
    title: 'GP Antwerp 2013 Modern — Splinter Twin vs Jund',
    eventLabel: 'Grand Prix Antwerp Top 4 (Modern) · 2013-10-27',
    blurb:
      'Patrick Dickmann’s champion Snapcaster Mage & Splinter Twin tempo-combo deck clashes with Nazar Sotiriadi’s Liliana of the Veil Jund.',
    featuredClassic: true,
    pairingKind: 'app-curated',
    formatCode: 'GP ANT',
    primaryDeckId: 'gp-antwerp-2013-234234',
    opponentDeckId: 'gp-antwerp-2013-234236',
  },
  {
    id: 'historical:pt-bng-2014-modern:finals',
    cohortId: 'pt-bng-2014-modern',
    title: 'PT BNG 2014 Modern Finals — UWr Control vs Melira Pod',
    eventLabel: 'Pro Tour Born of the Gods (Modern) · 2014-02-23',
    blurb:
      'Shaun McLaren’s Geist & Lightning Helix UWr Control battles Jacob Wilson’s Birthing Pod combo in Valencia.',
    featuredClassic: true,
    pairingKind: 'documented-pairing',
    formatCode: 'PT BNG',
    primaryDeckId: 'pt-bng-2014-238473',
    opponentDeckId: 'pt-bng-2014-238469',
  },
  {
    id: 'historical:pt-bng-2014-modern:affinity-vs-storm',
    cohortId: 'pt-bng-2014-modern',
    title: 'PT BNG 2014 Modern — Affinity vs UR Storm',
    eventLabel: 'Pro Tour Born of the Gods Top 8 (Modern) · 2014-02-23',
    blurb:
      'Christian Seibold’s Mox Opal & Etched Champion Affinity races Chris Fennell’s Past in Flames & Grapeshot UR Storm.',
    featuredClassic: true,
    pairingKind: 'app-curated',
    formatCode: 'PT BNG',
    primaryDeckId: 'pt-bng-2014-238470',
    opponentDeckId: 'pt-bng-2014-238471',
  },
  {
    id: 'historical:pt-frf-2015-modern:finals',
    cohortId: 'pt-frf-2015-modern',
    title: 'PT FRF 2015 Modern Finals — Twin Exarch vs Bloom Titan',
    eventLabel: 'Pro Tour Fate Reforged (Modern) · 2015-02-08',
    blurb:
      'Antonio Del Moral León’s Splinter Twin combo faces Justin Cohen’s Amulet of Vigor + Primeval Titan Bloom combo.',
    featuredClassic: true,
    pairingKind: 'documented-pairing',
    formatCode: 'PT FRF',
    primaryDeckId: 'pt-frf-2015-251632',
    opponentDeckId: 'pt-frf-2015-251633',
  },
  {
    id: 'historical:pt-frf-2015-modern:abzan-vs-burn',
    cohortId: 'pt-frf-2015-modern',
    title: 'PT FRF 2015 Modern — Abzan vs Burn',
    eventLabel: 'Pro Tour Fate Reforged Top 8 (Modern) · 2015-02-08',
    blurb:
      'Jesse Hampton’s Siege Rhino & Tarmogoyf Abzan Midrange tries to stabilize against Lee Shi Tian’s Goblin Guide & Eidolon of the Great Revel Burn.',
    featuredClassic: true,
    pairingKind: 'app-curated',
    formatCode: 'PT FRF',
    primaryDeckId: 'pt-frf-2015-251635',
    opponentDeckId: 'pt-frf-2015-251637',
  },
  {
    id: 'historical:gp-pittsburgh-2015-modern:finals',
    cohortId: 'gp-pittsburgh-2015-modern',
    title: 'GP Pittsburgh 2015 Modern Finals — UWR Twin vs Affinity',
    eventLabel: 'Grand Prix Pittsburgh (Modern) · 2015-11-22',
    blurb:
      'Alex Bianchi’s Lightning Helix & Splinter Twin UWR Twin battles Aaron Webster’s Arcbound Ravager & Cranial Plating Affinity.',
    featuredClassic: true,
    pairingKind: 'documented-pairing',
    formatCode: 'GP PIT',
    primaryDeckId: 'gp-pittsburgh-2015-262514',
    opponentDeckId: 'gp-pittsburgh-2015-262513',
  },
  {
    id: 'historical:gp-la-2016-modern:finals',
    cohortId: 'gp-la-2016-modern',
    title: 'GP Los Angeles 2016 Modern Finals — Merfolk vs Affinity',
    eventLabel: 'Grand Prix Los Angeles (Modern) · 2016-05-22',
    blurb:
      'Simon Slutsky’s Master of Waves Merfolk races Ethan Brown’s Cranial Plating & Arcbound Ravager Affinity.',
    featuredClassic: true,
    pairingKind: 'documented-pairing',
    formatCode: 'GP LA',
    primaryDeckId: 'gp-la-2016-271903',
    opponentDeckId: 'gp-la-2016-271919',
  },
  {
    id: 'historical:gp-la-2016-modern:jund-vs-tron',
    cohortId: 'gp-la-2016-modern',
    title: 'GP LA 2016 Modern — Jund vs UrzaTron',
    eventLabel: 'Grand Prix Los Angeles Top 8 (Modern) · 2016-05-22',
    blurb:
      'Javier Dominguez’s Liliana of the Veil & Kolaghan’s Command Jund tries to close before Joe Lossett’s Karn Liberated & Ugin UrzaTron takes over.',
    featuredClassic: true,
    pairingKind: 'app-curated',
    formatCode: 'GP LA',
    primaryDeckId: 'gp-la-2016-271918',
    opponentDeckId: 'gp-la-2016-271916',
  },
];

function inferStyleFromArchetype(archetype: string): PlayLibraryStyle {
  const lower = archetype.toLocaleLowerCase();
  if (
    lower.includes('twin') ||
    lower.includes('ascendancy') ||
    lower.includes('reanimator') ||
    lower.includes('infect') ||
    lower.includes('storm') ||
    lower.includes('scapeshift') ||
    lower.includes('bloom') ||
    lower.includes('sunny') ||
    lower.includes('pod') ||
    lower.includes('quest') ||
    lower.includes('fauna') ||
    lower.includes('gift')
  ) {
    return 'Combo';
  }
  if (
    lower.includes('tron') ||
    lower.includes('ramp') ||
    lower.includes('big red') ||
    lower.includes('kessig') ||
    lower.includes('titan')
  ) {
    return 'Ramp';
  }
  if (
    lower.includes('control') ||
    lower.includes('caw') ||
    lower.includes('blade') ||
    lower.includes('tezz') ||
    lower.includes('moon') ||
    lower.includes('solar flare') ||
    lower.includes('approach')
  ) {
    return 'Control';
  }
  if (
    lower.includes('aggro') ||
    lower.includes('burn') ||
    lower.includes('boros') ||
    lower.includes('affinity') ||
    lower.includes('vampire') ||
    lower.includes('rdw') ||
    lower.includes('red deck') ||
    lower.includes('merfolk') ||
    lower.includes('hexproof') ||
    lower.includes('eldrazi') ||
    lower.includes('vehicles') ||
    lower.includes('devotion to red')
  ) {
    return 'Aggro';
  }
  return 'Midrange';
}

const SET_NAME_BY_CODE: Readonly<Record<string, string>> = {
  '8ED': 'Eighth Edition',
  MRD: 'Mirrodin',
  RAV: 'Ravnica: City of Guilds',
  GPT: 'Guildpact',
  DIS: 'Dissension',
  TSP: 'Time Spiral',
  LRW: 'Lorwyn',
  SHM: 'Shadowmoor',
  ALA: 'Shards of Alara',
  ZEN: 'Zendikar',
  WWK: 'Worldwake',
  ROE: 'Rise of the Eldrazi',
  M10: 'Magic 2010',
  M11: 'Magic 2011',
  SOM: 'Scars of Mirrodin',
  MBS: 'Mirrodin Besieged',
  NPH: 'New Phyrexia',
  M12: 'Magic 2012',
  ISD: 'Innistrad',
  DKA: 'Dark Ascension',
  AVR: 'Avacyn Restored',
  M13: 'Magic 2013',
  RTR: 'Return to Ravnica',
  GTC: 'Gatecrash',
  DGM: "Dragon's Maze",
  M14: 'Magic 2014',
  THS: 'Theros',
  BNG: 'Born of the Gods',
  JOU: 'Journey into Nyx',
  M15: 'Magic 2015',
  KTK: 'Khans of Tarkir',
  FRF: 'Fate Reforged',
  ORI: 'Magic Origins',
  BFZ: 'Battle for Zendikar',
  OGW: 'Oath of the Gatewatch',
  SOI: 'Shadows over Innistrad',
  KLD: 'Kaladesh',
  AER: 'Aether Revolt',
  AKH: 'Amonkhet',
  HOU: 'Hour of Devastation',
  XLN: 'Ixalan',
  DOM: 'Dominaria',
  GRN: 'Guilds of Ravnica',
  RNA: 'Ravnica Allegiance',
  WAR: 'War of the Spark',
  M20: 'Core Set 2020',
  ELD: 'Throne of Eldraine',
  THB: 'Theros Beyond Death',
  INV: 'Invasion',
};

function expandCohortSearchTerms(cohort: CompiledHistoricalCohort, eraGroup: string): readonly string[] {
  const setNames = cohort.sets.flatMap((code) => {
    const full = SET_NAME_BY_CODE[code];
    return full === undefined ? [code] : [code, full];
  });
  return [...setNames, cohort.eraLabel, cohort.banlistNotes, cohort.eventDate, eraGroup];
}

function cohortClassicEraGroup(cohort: CompiledHistoricalCohort): string {
  if (cohort.format === 'modern') return '2012–2016 · Modern Classics';
  switch (cohort.id) {
    case 'caw-blade-2011':
      return '2011 · Caw-Blade / Scars era';
    case 'pt-dka-2012':
    case 'scg-atl-2012':
      return '2012 · Dark Ascension / Innistrad–M13 era';
    case 'pt-gtc-2013':
    case 'gp-miami-2013':
    case 'pt-ths-2013':
      return '2013 · Return to Ravnica / Gatecrash–Theros era';
    case 'scg-atl-2014':
    case 'pt-ktk-2014':
      return '2014 · Khans of Tarkir era';
    case 'ori-2015':
      return '2015 · Magic Origins era';
    case 'worlds-2017':
    case 'wmc-2017':
      return '2017 · Amonkhet & Hour of Devastation era';
    case 'pt-xln-2017':
      return '2017 · Ixalan era';
    default:
      return '2011–2017 · Standard Classics';
  }
}

function pairingBadgeLabel(kind: PlayLibraryProvenanceKind): string {
  return kind === 'documented-pairing' ? 'Documented event pairing' : 'App-curated matchup';
}

function formatDeckCountsSummary(primary: CompiledHistoricalDeck, opponent: CompiledHistoricalDeck): string {
  const p = `${String(primary.totalMain)}+${String(primary.totalSideboard)}`;
  const o = `${String(opponent.totalMain)}+${String(opponent.totalSideboard)}`;
  return p === o ? p : `${p} vs ${o}`;
}

function cohortEra(cohort: CompiledHistoricalCohort): PlayLibraryEra {
  if (cohort.format === 'modern') return 'Modern 2012–2016';
  switch (cohort.id) {
    case 'caw-blade-2011':
      return '2011 Caw-Blade';
    case 'pt-gtc-2013':
    case 'gp-miami-2013':
      return '2013 ISD–RTR';
    case 'pt-ths-2013':
    case 'scg-atl-2014':
    case 'pt-ktk-2014':
      return '2014 THS–KTK';
    case 'worlds-xxvi-2020':
      return 'Recent & Upcoming';
    default:
      return '2011–2017 Classics';
  }
}

export function cohortFormatCode(cohort: CompiledHistoricalCohort): string {
  switch (cohort.id) {
    case 'caw-blade-2011':
      return '2011 ST';
    case 'pt-dka-2012':
      return 'PT DKA';
    case 'scg-atl-2012':
      return 'SCG ATL';
    case 'pt-gtc-2013':
      return 'PT GTC';
    case 'gp-miami-2013':
      return 'GP MIA';
    case 'pt-ths-2013':
      return 'PT THS';
    case 'scg-atl-2014':
      return 'SCG ATL';
    case 'pt-ktk-2014':
      return 'PT KTK';
    case 'ori-2015':
      return 'ORI ST';
    case 'worlds-2017':
      return 'WC17';
    case 'pt-xln-2017':
      return 'PT XLN';
    case 'wmc-2017':
      return 'WMC17';
    case 'worlds-xxvi-2020':
      return 'WC20';
    case 'pt-rtr-2012-modern':
      return 'PT RTR';
    case 'gp-chicago-2012-modern':
      return 'GP CHI';
    case 'gp-antwerp-2013-modern':
      return 'GP ANT';
    case 'pt-bng-2014-modern':
      return 'PT BNG';
    case 'pt-frf-2015-modern':
      return 'PT FRF';
    case 'gp-pittsburgh-2015-modern':
      return 'GP PIT';
    case 'gp-la-2016-modern':
      return 'GP LA';
    default:
      return cohort.format === 'modern' ? 'MOD' : 'STD';
  }
}

function toHistoricalDeckOption(deck: CompiledHistoricalDeck): PlayLibraryDeckOption {
  return {
    id: deck.id,
    name: historicalDeckDisplayName(deck),
    archetype: deck.archetype,
    player: deck.player,
    placement: deck.placement,
    eventDate: deck.eventDate,
    sourceUrl: deck.sourceUrl,
    style: inferStyleFromArchetype(deck.archetype),
    colors: deck.colors,
    main: deck.mainboard.map((slot) => ({ name: slot.name, count: slot.count })),
    sideboard: deck.sideboard.map((slot) => ({ name: slot.name, count: slot.count })),
  };
}

function topMissingSummaryOf(cohort: CompiledHistoricalCohort): readonly PlayLibraryMissingCardSummary[] {
  return cohort.topMissingCards.map((card) => ({
    name: card.name,
    count: card.totalCopies,
    decksBlocked: card.decksBlocked,
    reason: card.reason,
    blockers: card.blockers,
  }));
}

function buildHistoricalTournamentEntries(snapshot: PlayLibraryDeviceSnapshot): readonly PlayLibraryEntry[] {
  const bundle = snapshot.compiledHistoricalDecks;
  if (bundle === undefined || bundle === null) return [];

  const entries: PlayLibraryEntry[] = [];
  const cohortById = new Map(bundle.cohorts.map((cohort) => [cohort.id, cohort]));
  const curatedCohortIds = new Set<string>();

  // 1. Featured curated matchups for qualified cohorts
  for (const spec of CURATED_HISTORICAL_MATCHUPS) {
    const cohort = cohortById.get(spec.cohortId);
    if (cohort === undefined) continue;
    const pool = cohort.decks.filter(
      (deck) =>
        isHistoricalDeckPlayable(deck) &&
        (spec.eventIdFilter === undefined || deck.eventId === spec.eventIdFilter),
    );
    const allPlayable = cohort.decks.filter(isHistoricalDeckPlayable);
    const selectableDecks = pool.length >= 2 ? pool : allPlayable;
    if (selectableDecks.length < 2) continue;

    const primary = selectableDecks.find((deck) => deck.id === spec.primaryDeckId) ?? selectableDecks[0]!;
    const opponent =
      selectableDecks.find((deck) => deck.id === spec.opponentDeckId && deck.id !== primary.id) ??
      selectableDecks.find((deck) => deck.id !== primary.id) ??
      selectableDecks[1]!;

    curatedCohortIds.add(cohort.id);
    const format = cohort.format === 'modern' ? 'Modern Classics' : 'Standard (Historical)';
    const era = cohortEra(cohort);
    const eraGroup = spec.eraGroup ?? cohortClassicEraGroup(cohort);
    const styles = [
      ...new Set([inferStyleFromArchetype(primary.archetype), inferStyleFromArchetype(opponent.archetype)]),
    ];
    const colors = [...new Set([...primary.colors, ...opponent.colors])];
    const deckOptions = selectableDecks.map(toHistoricalDeckOption);
    const countsSummary = formatDeckCountsSummary(primary, opponent);
    const entryYear = deriveEntryYear(primary.eventDate) ?? deriveEntryYear(cohort.eventDate);
    const popularityRank = computePopularityRank({
      sets: cohort.sets,
      format,
      featuredClassic: spec.featuredClassic,
      pairingKind: spec.pairingKind,
      ...(entryYear === undefined ? {} : { year: entryYear }),
    });

    entries.push({
      id: spec.id,
      title: spec.title,
      subtitle: `${primary.player} (${primary.archetype}) vs ${opponent.player} (${opponent.archetype}) · ${String(selectableDecks.length)} tournament lists`,
      eventLabel: spec.eventLabel,
      blurb: spec.blurb,
      featuredClassic: spec.featuredClassic,
      shelf: spec.featuredClassic
        ? 'classic'
        : cohort.format === 'modern'
          ? 'modern-classics'
          : 'standard-historical',
      format,
      styles,
      era,
      classicEraGroup: eraGroup,
      legalSets: cohort.sets,
      ...(entryYear === undefined ? {} : { year: entryYear }),
      tournamentName: cohort.name,
      popularityRank,
      searchTerms: expandCohortSearchTerms(cohort, eraGroup),
      mode: 'Constructed',
      formatCode: spec.formatCode,
      colors: colors.length > 0 ? colors : ['W', 'U', 'B', 'R', 'G'],
      engine: 'kernel',
      lanSupported: false,
      lanReason: 'Historical tournament snapshots play offline against the native bot.',
      status: statusOf(true, true, true, ''),
      provenance: {
        source: `${cohort.name} (${cohort.eraLabel})`,
        sourceUrl: primary.sourceUrl,
        event: spec.eventLabel,
        player: `${primary.player} (#${primary.placement}) vs ${opponent.player} (#${opponent.placement})`,
        placement: `#${primary.placement} vs #${opponent.placement}`,
        date: primary.eventDate,
        rulesNote: `${cohort.banlistNotes} · ${countsSummary} documented lists · Single game · no sideboarding`,
        formatLabel: format,
        pairingKind: spec.pairingKind,
        pairingBadge: pairingBadgeLabel(spec.pairingKind),
      },
      contents: {
        kind: 'decklist',
        deckName: historicalDeckDisplayName(primary),
        main: primary.mainboard.map((slot) => ({ name: slot.name, count: slot.count })),
        sideboard: primary.sideboard.map((slot) => ({ name: slot.name, count: slot.count })),
        opponentDeckName: historicalDeckDisplayName(opponent),
        opponentMain: opponent.mainboard.map((slot) => ({ name: slot.name, count: slot.count })),
        opponentSideboard: opponent.sideboard.map((slot) => ({ name: slot.name, count: slot.count })),
        formatId: cohort.id,
        deckId: primary.id,
        opponentDeckId: opponent.id,
        deckOptions,
      },
      launch: {
        kind: 'historical-match',
        cohortId: cohort.id,
        deckId: primary.id,
        opponentDeckId: opponent.id,
      },
    });
  }

  // 2. Full cohort entries on Standard (Historical) and Modern Classics shelves
  for (const cohort of bundle.cohorts) {
    const playableDecks = cohort.decks.filter(isHistoricalDeckPlayable);
    const incompleteDecks = cohort.decks.filter((deck) => !isHistoricalDeckPlayable(deck));
    const format = cohort.format === 'modern' ? 'Modern Classics' : 'Standard (Historical)';
    const shelf = cohort.format === 'modern' ? 'modern-classics' : 'standard-historical';
    const era = cohortEra(cohort);
    const formatCode = cohortFormatCode(cohort);
    const styles = [...new Set(cohort.decks.map((deck) => inferStyleFromArchetype(deck.archetype)))];

    if (isHistoricalCohortPlayable(cohort)) {
      const [first, second] = playableDecks;
      if (first !== undefined && second !== undefined) {
        const eraGroup = cohortClassicEraGroup(cohort);
        const colors = [...new Set([...first.colors, ...second.colors])];
        const countsSummary = formatDeckCountsSummary(first, second);
        const entryYear = deriveEntryYear(cohort.eventDate);
        const featuredClassic = !curatedCohortIds.has(cohort.id);
        const popularityRank = computePopularityRank({
          sets: cohort.sets,
          format,
          featuredClassic,
          pairingKind: 'app-curated',
          ...(entryYear === undefined ? {} : { year: entryYear }),
        });
        entries.push({
          id: `historical-cohort:${cohort.id}`,
          title: cohort.name,
          subtitle: `${String(playableDecks.length)}/${String(cohort.totalDecks)} complete tournament lists · ${cohort.eraLabel}`,
          eventLabel: `${cohort.eraLabel} · ${cohort.eventDate}`,
          blurb: `${cohort.banlistNotes} Browse and pit any two qualified ${cohort.name} lists against each other offline.`,
          featuredClassic,
          shelf,
          format,
          styles: styles.length > 0 ? styles : ['Midrange'],
          era,
          classicEraGroup: eraGroup,
          legalSets: cohort.sets,
          ...(entryYear === undefined ? {} : { year: entryYear }),
          tournamentName: cohort.name,
          popularityRank,
          searchTerms: expandCohortSearchTerms(cohort, eraGroup),
          mode: 'Constructed',
          formatCode,
          colors: colors.length > 0 ? colors : ['W', 'U', 'B', 'R', 'G'],
          engine: 'kernel',
          lanSupported: false,
          lanReason: 'Historical tournament snapshots play offline against the native bot.',
          status: statusOf(true, true, true, ''),
          provenance: {
            source: `${cohort.name} (MTGTop8 / Official Archive)`,
            sourceUrl: cohort.sourceUrl,
            event: cohort.name,
            player: `${String(playableDecks.length)} Top 8 / Metagame pilots`,
            date: cohort.eventDate,
            rulesNote: `${cohort.banlistNotes} · ${countsSummary} lists · Single game · no sideboarding`,
            formatLabel: format,
            pairingKind: 'app-curated',
            pairingBadge: pairingBadgeLabel('app-curated'),
          },
          ...(incompleteDecks.length > 0
            ? {
                missingSummary: {
                  completeDecks: playableDecks.length,
                  totalDecks: cohort.totalDecks,
                  topMissingCards: topMissingSummaryOf(cohort),
                },
              }
            : {}),
          contents: {
            kind: 'decklist',
            deckName: historicalDeckDisplayName(first),
            main: first.mainboard.map((slot) => ({ name: slot.name, count: slot.count })),
            sideboard: first.sideboard.map((slot) => ({ name: slot.name, count: slot.count })),
            opponentDeckName: historicalDeckDisplayName(second),
            opponentMain: second.mainboard.map((slot) => ({ name: slot.name, count: slot.count })),
            opponentSideboard: second.sideboard.map((slot) => ({ name: slot.name, count: slot.count })),
            formatId: cohort.id,
            deckId: first.id,
            opponentDeckId: second.id,
            deckOptions: playableDecks.map(toHistoricalDeckOption),
          },
          launch: {
            kind: 'historical-match',
            cohortId: cohort.id,
            deckId: first.id,
            opponentDeckId: second.id,
          },
        });
      }
      // If a playable cohort ALSO has incomplete decks, record an honest non-launchable archive note
      if (incompleteDecks.length > 0) {
        const topNames = cohort.topMissingCards
          .slice(0, 3)
          .map((card) => `${card.name} (${String(card.decksBlocked)}d)`)
          .join(', ');
        const incompleteYear = deriveEntryYear(cohort.eventDate);
        entries.push({
          id: `historical-incomplete:${cohort.id}`,
          title: `${cohort.name} — Incomplete Lists`,
          subtitle: `${String(incompleteDecks.length)} of ${String(cohort.totalDecks)} lists awaiting missing cards`,
          eventLabel: `${cohort.eraLabel} · Incomplete Archive`,
          blurb: `Tracked partial lists from ${cohort.name}. Top missing cards: ${topNames || 'see blockers'}.`,
          featuredClassic: false,
          shelf,
          format,
          styles: styles.length > 0 ? styles : ['Midrange'],
          era,
          legalSets: cohort.sets,
          ...(incompleteYear === undefined ? {} : { year: incompleteYear }),
          tournamentName: cohort.name,
          popularityRank:
            computePopularityRank({
              sets: cohort.sets,
              format,
              featuredClassic: false,
              ...(incompleteYear === undefined ? {} : { year: incompleteYear }),
            }) + 100,
          mode: 'Constructed',
          formatCode,
          colors: ['W', 'U', 'B', 'R', 'G'],
          engine: 'kernel',
          lanSupported: false,
          lanReason: 'Incomplete lists cannot be launched until every card compiles natively.',
          status: statusOf(
            false,
            false,
            false,
            `${String(incompleteDecks.length)} deck(s) in ${cohort.name} are missing compiled cards (${topNames || 'see blockers'}). No cards are substituted.`,
            'tracked-preview',
            `Incomplete · ${String(playableDecks.length)}/${String(cohort.totalDecks)} complete`,
          ),
          provenance: {
            source: `${cohort.name} Archive`,
            sourceUrl: cohort.sourceUrl,
            event: cohort.name,
            date: cohort.eventDate,
            rulesNote:
              'Strict zero-substitution archive: partial lists stay unlaunchable until 75/75 compile.',
            formatLabel: format,
          },
          missingSummary: {
            completeDecks: playableDecks.length,
            totalDecks: cohort.totalDecks,
            topMissingCards: topMissingSummaryOf(cohort),
          },
          contents: {
            kind: 'decklist',
            deckName: historicalDeckDisplayName(incompleteDecks[0]!),
            main: incompleteDecks[0]!.mainboard.map((slot) => ({ name: slot.name, count: slot.count })),
            sideboard: incompleteDecks[0]!.sideboard.map((slot) => ({ name: slot.name, count: slot.count })),
            deckId: incompleteDecks[0]!.id,
            deckOptions: incompleteDecks.map(toHistoricalDeckOption),
          },
          launch: {
            kind: 'unavailable',
            reason: `Incomplete archive (${String(playableDecks.length)}/${String(cohort.totalDecks)} complete): missing ${topNames || 'uncompiled cards'}.`,
          },
        });
      }
    } else {
      // Incomplete cohort (< 2 complete decks) — tracked honestly with missing counts & top blockers
      const [first, second] = cohort.decks;
      const topBlockers = cohort.topMissingCards
        .slice(0, 4)
        .map((card) => `${card.name} (${String(card.decksBlocked)}d)`)
        .join(', ');
      const mainNote =
        cohort.completeMainDecks > 0
          ? ` · ${String(cohort.completeMainDecks)}/${String(cohort.totalDecks)} mainboard complete`
          : '';
      const pill =
        cohort.completeFullDecks === 0 && cohort.completeMainDecks === 0
          ? `Tracked · 0/${String(cohort.totalDecks)} complete`
          : `Partial · ${String(cohort.completeFullDecks)}/${String(cohort.totalDecks)} complete`;
      const reason = `${cohort.name}: ${String(cohort.completeFullDecks)}/${String(cohort.totalDecks)} full 60+15 decks compiled natively${mainNote}. Top missing cards: ${topBlockers || 'catalog gaps'}.`;
      const colors = [...new Set(cohort.decks.flatMap((deck) => deck.colors))];

      const archiveYear = deriveEntryYear(cohort.eventDate);
      entries.push({
        id: `historical-archive:${cohort.id}`,
        title: cohort.name,
        subtitle: `${String(cohort.completeFullDecks)}/${String(cohort.totalDecks)} complete${mainNote} · ${String(cohort.topMissingCards.length)} tracked blockers`,
        eventLabel: `${cohort.eraLabel} · ${cohort.eventDate}`,
        blurb: `${cohort.banlistNotes} Tracked honestly with exact 60+15 lists and missing-card blockers; launch unlocks only when 75/75 compile natively.`,
        featuredClassic: false,
        shelf,
        format,
        styles: styles.length > 0 ? styles : ['Midrange'],
        era,
        legalSets: cohort.sets,
        ...(archiveYear === undefined ? {} : { year: archiveYear }),
        tournamentName: cohort.name,
        popularityRank:
          computePopularityRank({
            sets: cohort.sets,
            format,
            featuredClassic: false,
            ...(archiveYear === undefined ? {} : { year: archiveYear }),
          }) + 100,
        searchTerms: expandCohortSearchTerms(cohort, cohortClassicEraGroup(cohort)),
        mode: 'Constructed',
        formatCode,
        colors: colors.length > 0 ? colors : ['W', 'U', 'B', 'R', 'G'],
        engine: 'kernel',
        lanSupported: false,
        lanReason: 'Archive cohort is missing compiled cards and cannot be launched.',
        status: statusOf(false, false, false, reason, 'tracked-preview', pill),
        provenance: {
          source: `${cohort.name} (MTGTop8 Archive)`,
          sourceUrl: cohort.sourceUrl,
          event: cohort.name,
          player:
            first !== undefined && second !== undefined
              ? `${first.player} (#${first.placement}), ${second.player} (#${second.placement}), +${String(Math.max(0, cohort.totalDecks - 2))} more`
              : `${String(cohort.totalDecks)} pilots`,
          date: cohort.eventDate,
          rulesNote: `${cohort.banlistNotes} · Tracked archive — zero silent card substitution`,
          formatLabel: format,
        },
        missingSummary: {
          completeDecks: cohort.completeFullDecks,
          totalDecks: cohort.totalDecks,
          topMissingCards: topMissingSummaryOf(cohort),
        },
        contents:
          first !== undefined
            ? {
                kind: 'decklist',
                deckName: historicalDeckDisplayName(first),
                main: first.mainboard.map((slot) => ({ name: slot.name, count: slot.count })),
                sideboard: first.sideboard.map((slot) => ({ name: slot.name, count: slot.count })),
                ...(second === undefined
                  ? {}
                  : {
                      opponentDeckName: historicalDeckDisplayName(second),
                      opponentMain: second.mainboard.map((slot) => ({ name: slot.name, count: slot.count })),
                      opponentSideboard: second.sideboard.map((slot) => ({
                        name: slot.name,
                        count: slot.count,
                      })),
                      opponentDeckId: second.id,
                    }),
                formatId: cohort.id,
                deckId: first.id,
                deckOptions: cohort.decks.map(toHistoricalDeckOption),
              }
            : {
                kind: 'pool',
                summary: `${cohort.name} tracked tournament archive.`,
                breakdown: [
                  { label: 'Complete 60+15 decks', count: cohort.completeFullDecks },
                  { label: 'Total tracked decks', count: cohort.totalDecks },
                ],
              },
        launch: {
          kind: 'unavailable',
          reason,
        },
      });
    }
  }

  return entries;
}

function buildConstructedEntries(snapshot: PlayLibraryDeviceSnapshot): readonly PlayLibraryEntry[] {
  const entries: PlayLibraryEntry[] = [];
  const readMatches = snapshot.nativeMatches ?? listNativeMatches;

  for (const spec of CONSTRUCTED_FORMATS) {
    const row = findOfficialSetRow(snapshot.stagedSets, spec.id);
    const printedRow = snapshot.printedFormats.find((item) => item.id === spec.id);
    const qualified = snapshot.qualifiedConstructedFormats.has(spec.id);
    const nativeBundled = row?.nativeConstructedInventoryUrl !== undefined;
    const forgePlayable =
      !snapshot.nativeOnly &&
      printedRow?.constructedFormatUrl !== undefined &&
      printedRow.availability.play.status !== 'unavailable';
    const bundled = nativeBundled || forgePlayable;
    const [primaryDeck, secondaryDeck] = spec.decks;
    if (primaryDeck === undefined || secondaryDeck === undefined) continue;

    const matches = nativeBundled ? readMatches(spec.id) : [];
    const savedGamesBySeed = new Map(
      (snapshot.savedGames ?? (snapshot.nativeMatches === undefined ? listSavedGameRecords() : [])).map(
        (record) => [record.seed, record],
      ),
    );
    const latestMatch = matches.find((entry) => {
      const seed =
        entry.seed ??
        (snapshot.nativeMatches === undefined ? readNativeMatch(spec.id, entry.id)?.seed : undefined);
      if (seed === undefined) return true;
      const saved = savedGamesBySeed.get(seed);
      if (saved === undefined) return true;
      return saved.status === 'saved' && saved.result === null && saved.choices.length > 0;
    });
    const resume =
      latestMatch !== undefined
        ? {
            label: 'Resume saved match',
            detail: `${typeof latestMatch.decks[0] === 'string' ? latestMatch.decks[0] : latestMatch.decks[0].name} vs ${typeof latestMatch.decks[1] === 'string' ? latestMatch.decks[1] : latestMatch.decks[1].name}`,
            target: {
              kind: 'native-match' as const,
              formatId: spec.id,
              sourceStem: `printed:${spec.id}`,
              matchId: latestMatch.id,
              deckId: typeof latestMatch.decks[0] === 'string' ? latestMatch.decks[0] : primaryDeck.id,
              opponentDeckId:
                typeof latestMatch.decks[1] === 'string' ? latestMatch.decks[1] : secondaryDeck.id,
            },
          }
        : undefined;

    const deckOptions: readonly PlayLibraryDeckOption[] = spec.decks.map((deck) => ({
      id: deck.id,
      name: deck.name,
      style: deck.style,
      colors: deck.colors,
    }));

    const status = statusOf(
      true,
      qualified,
      bundled,
      !qualified
        ? `${spec.name} is compiled but has not passed native Constructed parity qualification yet.`
        : `${spec.name} Constructed bundle is qualified, but not bundled on this device yet.`,
    );

    const releaseYear = deriveEntryYear(spec.releaseDate);
    const legalSets = [spec.code];
    const popularityRank = computePopularityRank({
      sets: legalSets,
      format: 'Set Theme Decks',
      featuredClassic: false,
      ...(releaseYear === undefined ? {} : { year: releaseYear }),
    });

    entries.push({
      id: `constructed:${spec.id}`,
      title: `${spec.name} (${spec.code})`,
      subtitle: `${primaryDeck.name} vs ${secondaryDeck.name} · ${String(spec.decks.length)} set theme decks`,
      eventLabel: 'Set Theme Decks · Game 1 (Bo1)',
      blurb: spec.blurb,
      featuredClassic: false,
      shelf: 'set-theme',
      format: 'Set Theme Decks',
      styles: spec.styles,
      era: spec.era,
      legalSets,
      ...(releaseYear === undefined ? {} : { year: releaseYear }),
      popularityRank,
      searchTerms: [spec.releaseDate, spec.code, spec.name],
      mode: 'Constructed',
      formatCode: spec.code,
      colors: [...new Set([...primaryDeck.colors, ...secondaryDeck.colors])],
      engine: nativeBundled || !forgePlayable ? 'kernel' : 'forge',
      lanSupported: !snapshot.nativeOnly && snapshot.lanAvailable && printedRow !== undefined,
      ...(snapshot.nativeOnly
        ? { lanReason: 'Offline native build: LAN requires a Forge server.' }
        : !snapshot.lanAvailable
          ? { lanReason: 'LAN server is not wired on this page.' }
          : {}),
      status,
      provenance: {
        source: nativeBundled
          ? `Native Set Theme Decks · ${spec.code}`
          : forgePlayable
            ? `Printed Set Theme Decks · ${spec.code}`
            : `Native Set Theme Catalog · ${spec.code}`,
        date: spec.releaseDate,
        rulesNote: 'Single game · no sideboarding · 60-card Set Theme Constructed · 20 starting life',
        formatLabel: `${spec.name} Set Theme Decks`,
        pairingKind: 'app-curated',
        pairingBadge: pairingBadgeLabel('app-curated'),
      },
      contents: {
        kind: 'decklist',
        deckName: primaryDeck.name,
        main: [],
        sideboard: [],
        opponentDeckName: secondaryDeck.name,
        formatId: spec.id,
        deckId: primaryDeck.id,
        opponentDeckId: secondaryDeck.id,
        ...(row?.nativeConstructedInventoryUrl === undefined
          ? {}
          : { inventoryUrl: row.nativeConstructedInventoryUrl }),
        deckOptions,
      },
      ...(resume === undefined ? {} : { resume }),
      launch: status.playable
        ? {
            kind: 'native-constructed',
            formatId: spec.id,
            sourceStem: `printed:${spec.id}`,
            deckId: primaryDeck.id,
            opponentDeckId: secondaryDeck.id,
          }
        : {
            kind: 'unavailable',
            reason: status.blockingReason ?? 'This Constructed format is not playable on this device.',
          },
    });

    for (const unqualified of spec.unqualifiedDecks ?? []) {
      entries.push({
        id: `constructed:${spec.id}:${unqualified.id}`,
        title: `${spec.name} · ${unqualified.name}`,
        subtitle: `${spec.code} Set Theme Deck · Compiled deck pending parity`,
        blurb: `Compiled card list for ${unqualified.name} in ${spec.name}, awaiting full seeded parity qualification.`,
        featuredClassic: false,
        shelf: 'set-theme',
        format: 'Set Theme Decks',
        styles: [unqualified.style],
        era: spec.era,
        legalSets,
        ...(releaseYear === undefined ? {} : { year: releaseYear }),
        popularityRank: popularityRank + 100,
        mode: 'Constructed',
        formatCode: spec.code,
        colors: unqualified.colors,
        engine: 'kernel',
        lanSupported: false,
        lanReason: 'Unqualified deck cannot seat a match.',
        status: statusOf(
          true,
          false,
          nativeBundled,
          `${unqualified.name} is compiled in ${spec.code} but has not cleared parity qualification.`,
          'compiled-unqualified',
          'Compiled · Unqualified',
        ),
        provenance: {
          source: `Compiled Deck Catalog · ${spec.code}`,
          date: spec.releaseDate,
          rulesNote: 'Compiled · Awaiting parity pin before native play',
          formatLabel: `${spec.name} Set Theme Decks`,
        },
        contents: {
          kind: 'decklist',
          deckName: unqualified.name,
          main: [],
          sideboard: [],
          formatId: spec.id,
          deckId: unqualified.id,
          ...(row?.nativeConstructedInventoryUrl === undefined
            ? {}
            : { inventoryUrl: row.nativeConstructedInventoryUrl }),
        },
        launch: {
          kind: 'unavailable',
          reason: `${unqualified.name} is Compiled · Unqualified and cannot be launched yet.`,
        },
      });
    }
  }
  return entries;
}

function draftResumeForSession(
  draftSession: NonNullable<PlayLibraryDeviceSnapshot['draftSession']>,
  sourceStem: string,
): PlayLibraryResume {
  const totalPicks = draftTotalPicks(draftSession);
  const completed = isDraftSessionComplete(draftSession);
  return completed
    ? {
        label: 'Open draft deck',
        detail: `${draftResumeNote(draftSession.picks.length, totalPicks)} · deck ready`,
        eyebrow: 'Draft Deck',
        actionLabel: 'Open Draft Deck',
        completed: true,
        target: { kind: 'draft-session', sourceStem },
      }
    : {
        label: 'Resume saved draft',
        detail: draftResumeNote(draftSession.picks.length, totalPicks),
        target: { kind: 'draft-session', sourceStem },
      };
}

function sealedResumeForSession(
  sealedSession: NonNullable<PlayLibraryDeviceSnapshot['sealedSession']>,
  sourceStem: string,
): PlayLibraryResume {
  return {
    label: 'Resume saved sealed',
    detail: resumeNote(
      sealedSession.poolIds.length > 0 ? sealedSession.poolIds.length : 84,
      sealedSession.chosen.length,
    ),
    target: { kind: 'sealed-session', sourceStem },
  };
}

function resolveLimitedSessionStems(snapshot: PlayLibraryDeviceSnapshot): {
  readonly draftStem: string | null;
  readonly sealedStem: string | null;
} {
  const draftSession = snapshot.draftSession ?? null;
  const sealedSession = snapshot.sealedSession ?? null;
  const explicitDraft = snapshot.draftSessionSource?.sourceStem;
  const draftStem =
    draftSession !== null && draftSession.packIds.length > 0
      ? explicitDraft !== undefined && explicitDraft.length > 0
        ? explicitDraft
        : inferLimitedSetStem(draftSession.packIds, snapshot.stagedSets)
      : null;
  const explicitSealed = snapshot.sealedSessionSource?.sourceStem;
  const sealedStem =
    sealedSession !== null
      ? explicitSealed !== undefined && explicitSealed.length > 0
        ? explicitSealed
        : inferLimitedSetStem(sealedSession.poolIds, snapshot.stagedSets)
      : null;
  return { draftStem, sealedStem };
}

function stemMatchesSpec(stem: string, specId: string, row: StagedSetRow | undefined): boolean {
  const lower = stem.toLowerCase();
  if (specId.toLowerCase() === lower) return true;
  if (row === undefined) return false;
  return row.stem.toLowerCase() === lower || (row.code ?? '').toLowerCase() === lower;
}

function buildLimitedEntries(snapshot: PlayLibraryDeviceSnapshot): readonly PlayLibraryEntry[] {
  const entries: PlayLibraryEntry[] = [];
  const draftSession = snapshot.draftSession ?? null;
  const sealedSession = snapshot.sealedSession ?? null;
  const { draftStem, sealedStem } = resolveLimitedSessionStems(snapshot);
  let fallbackDraftAttached = false;
  let fallbackSealedAttached = false;

  for (const spec of LIMITED_SETS) {
    const row = findOfficialSetRow(snapshot.stagedSets, spec.id);
    const printedRow = snapshot.printedFormats.find((item) => item.id === spec.id);
    const nativeDraft = row?.nativeLimitedModes?.includes('draft') === true;
    const nativeSealed = row?.nativeLimitedModes?.includes('sealed') === true;
    const forgeDraft =
      !snapshot.nativeOnly &&
      printedRow?.availability.draft === 'available' &&
      printedRow.availability.play.status !== 'unavailable';
    const forgeSealed =
      !snapshot.nativeOnly &&
      printedRow?.availability.sealed === 'available' &&
      printedRow.availability.play.status !== 'unavailable';

    const draftSourceStem = nativeDraft && row !== undefined ? row.stem : `printed:${spec.id}`;
    const draftBundled = nativeDraft || forgeDraft;
    const draftStatus = statusOf(
      true,
      true,
      draftBundled,
      `${spec.name} (${spec.code}) Draft is qualified, but its Limited bundle is not staged on this device.`,
    );

    const canAttachDraft =
      nativeDraft && draftSession !== null && row !== undefined && draftSession.packIds.length > 0;
    const matchesDraftSet =
      canAttachDraft &&
      (draftStem !== null ? stemMatchesSpec(draftStem, spec.id, row) : !fallbackDraftAttached);
    if (matchesDraftSet && draftStem === null) fallbackDraftAttached = true;
    const draftResume =
      matchesDraftSet && draftSession !== null
        ? draftResumeForSession(draftSession, draftSourceStem)
        : undefined;

    entries.push({
      id: `draft:${spec.id}`,
      title: `${spec.name} (${spec.code}) Draft`,
      subtitle: `${spec.featuredClassic === true ? 'All-Time Draft Classic · ' : ''}3-pack pod draft`,
      eventLabel: 'Limited · Draft',
      blurb: spec.blurb,
      featuredClassic: spec.featuredClassic === true,
      shelf: spec.featuredClassic === true ? 'classic' : 'limited',
      format: 'Limited',
      styles: ['Limited'],
      era: spec.era,
      ...(spec.featuredClassic === true ? { classicEraGroup: 'All-Time Draft Classics' } : {}),
      searchTerms: [spec.releaseDate, spec.code, spec.name],
      mode: 'Draft',
      formatCode: spec.code,
      colors: ['W', 'U', 'B', 'R', 'G'],
      engine: nativeDraft || !forgeDraft ? 'kernel' : 'forge',
      lanSupported: draftBundled && snapshot.lanAvailable,
      ...(snapshot.lanAvailable ? {} : { lanReason: 'LAN drafting room is not wired on this page.' }),
      status: draftStatus,
      provenance: {
        source: nativeDraft
          ? `Native Limited Bundle · ${spec.code}`
          : forgeDraft
            ? `Printed Limited · ${spec.code}`
            : `Qualified Limited Catalog · ${spec.code}`,
        date: spec.releaseDate,
        rulesNote: `3 × ${String(spec.cardsPerPack)}-card boosters · 40-card minimum deck · Bo1`,
        formatLabel: `${spec.name} Booster Draft`,
      },
      contents: {
        kind: 'booster',
        packCount: 3,
        cardsPerPack: spec.cardsPerPack,
        slots: spec.boosterSlots,
        ...(spec.notes === undefined ? {} : { notes: spec.notes }),
      },
      ...(draftResume === undefined ? {} : { resume: draftResume }),
      launch: draftStatus.playable
        ? { kind: 'draft', sourceStem: draftSourceStem }
        : { kind: 'unavailable', reason: draftStatus.blockingReason ?? 'Set bundle not staged.' },
    });

    const sealedSourceStem = nativeSealed && row !== undefined ? row.stem : `printed:${spec.id}`;
    const sealedBundled = nativeSealed || forgeSealed;
    const sealedStatus = statusOf(
      true,
      true,
      sealedBundled,
      `${spec.name} (${spec.code}) Sealed is qualified, but its Limited bundle is not staged on this device.`,
    );
    const canAttachSealed = nativeSealed && sealedSession !== null && row !== undefined;
    const matchesSealedSet =
      canAttachSealed &&
      (sealedStem !== null ? stemMatchesSpec(sealedStem, spec.id, row) : !fallbackSealedAttached);
    if (matchesSealedSet && sealedStem === null) fallbackSealedAttached = true;
    const sealedResume =
      matchesSealedSet && sealedSession !== null
        ? sealedResumeForSession(sealedSession, sealedSourceStem)
        : undefined;

    entries.push({
      id: `sealed:${spec.id}`,
      title: `${spec.name} (${spec.code}) Sealed`,
      subtitle: '6-pack sealed pool · 40-card build vs bot',
      blurb: `Open six ${spec.name} boosters, tune your curve and lands, and battle a sealed opponent.`,
      featuredClassic: false,
      shelf: 'limited',
      format: 'Limited',
      styles: ['Limited'],
      era: spec.era,
      mode: 'Sealed',
      formatCode: spec.code,
      colors: ['W', 'U', 'B', 'R', 'G'],
      engine: nativeSealed || !forgeSealed ? 'kernel' : 'forge',
      lanSupported: sealedBundled && snapshot.lanAvailable,
      ...(snapshot.lanAvailable ? {} : { lanReason: 'LAN sealed room is not wired on this page.' }),
      status: sealedStatus,
      provenance: {
        source: nativeSealed
          ? `Native Limited Bundle · ${spec.code}`
          : forgeSealed
            ? `Printed Limited · ${spec.code}`
            : `Qualified Limited Catalog · ${spec.code}`,
        date: spec.releaseDate,
        rulesNote: `6 × ${String(spec.cardsPerPack)}-card boosters · 40-card minimum deck · Bo1`,
        formatLabel: `${spec.name} Sealed`,
      },
      contents: {
        kind: 'booster',
        packCount: 6,
        cardsPerPack: spec.cardsPerPack,
        slots: spec.boosterSlots,
        ...(spec.notes === undefined ? {} : { notes: spec.notes }),
      },
      ...(sealedResume === undefined ? {} : { resume: sealedResume }),
      launch: sealedStatus.playable
        ? { kind: 'sealed', sourceStem: sealedSourceStem }
        : { kind: 'unavailable', reason: sealedStatus.blockingReason ?? 'Set bundle not staged.' },
    });
  }

  return entries;
}

function buildCustomAndFallbackEntries(snapshot: PlayLibraryDeviceSnapshot): readonly PlayLibraryEntry[] {
  const entries: PlayLibraryEntry[] = [];
  const customRows = snapshot.stagedSets.filter((row) => row.origin === 'custom');
  const draftSession = snapshot.draftSession ?? null;
  const sealedSession = snapshot.sealedSession ?? null;
  const { draftStem, sealedStem } = resolveLimitedSessionStems(snapshot);

  for (const row of customRows) {
    const code = row.code ?? row.stem.toUpperCase();
    const customDraftResume =
      draftSession !== null &&
      draftSession.packIds.length > 0 &&
      draftStem !== null &&
      draftStem.toLowerCase() === row.stem.toLowerCase()
        ? draftResumeForSession(draftSession, row.stem)
        : undefined;
    const customSealedResume =
      sealedSession !== null && sealedStem !== null && sealedStem.toLowerCase() === row.stem.toLowerCase()
        ? sealedResumeForSession(sealedSession, row.stem)
        : undefined;
    entries.push({
      id: `custom:draft:${row.stem}`,
      title: `${row.name} Draft`,
      subtitle: 'Custom set · 3-pack pod draft',
      blurb: `Draft ${row.name} (${String(row.cardCount)} cards) offline against 7 bots.`,
      featuredClassic: false,
      shelf: 'limited',
      format: 'Limited',
      styles: ['Limited'],
      era: 'Recent & Upcoming',
      mode: 'Draft',
      formatCode: code,
      colors: ['W', 'U', 'B', 'R', 'G'],
      engine: 'kernel',
      lanSupported: snapshot.lanAvailable,
      ...(snapshot.lanAvailable ? {} : { lanReason: 'LAN drafting room is not wired on this page.' }),
      status: statusOf(true, true, true, ''),
      provenance: {
        source: `Staged Custom Set · ${row.stem}`,
        rulesNote: '3 × 15-card boosters · 40-card minimum · Bo1',
        formatLabel: `${row.name} Draft`,
      },
      contents: {
        kind: 'booster',
        packCount: 3,
        cardsPerPack: 15,
        slots: STANDARD_15_SLOTS,
      },
      ...(customDraftResume === undefined ? {} : { resume: customDraftResume }),
      launch: { kind: 'draft', sourceStem: row.stem },
    });

    entries.push({
      id: `custom:sealed:${row.stem}`,
      title: `${row.name} Sealed`,
      subtitle: 'Custom set · 6-pack sealed pool',
      blurb: `Open six boosters of ${row.name} and build a 40-card deck offline.`,
      featuredClassic: false,
      shelf: 'limited',
      format: 'Limited',
      styles: ['Limited'],
      era: 'Recent & Upcoming',
      mode: 'Sealed',
      formatCode: code,
      colors: ['W', 'U', 'B', 'R', 'G'],
      engine: 'kernel',
      lanSupported: snapshot.lanAvailable,
      ...(snapshot.lanAvailable ? {} : { lanReason: 'LAN sealed room is not wired on this page.' }),
      status: statusOf(true, true, true, ''),
      provenance: {
        source: `Staged Custom Set · ${row.stem}`,
        rulesNote: '6 × 15-card boosters · 40-card minimum · Bo1',
        formatLabel: `${row.name} Sealed`,
      },
      contents: {
        kind: 'booster',
        packCount: 6,
        cardsPerPack: 15,
        slots: STANDARD_15_SLOTS,
      },
      ...(customSealedResume === undefined ? {} : { resume: customSealedResume }),
      launch: { kind: 'sealed', sourceStem: row.stem },
    });
  }

  if (customRows.length === 0 && (snapshot.fallbackCards?.length ?? 0) > 0) {
    const label = snapshot.fallbackSetName ?? 'Staged Set';
    const code = snapshot.fallbackSetCode ?? 'SET';
    const fallbackDraftResume =
      draftSession !== null &&
      draftSession.packIds.length > 0 &&
      (snapshot.draftSessionSource?.sourceStem === '' ||
        (draftStem !== null && draftStem.toLowerCase() === code.toLowerCase()))
        ? draftResumeForSession(draftSession, '')
        : undefined;
    const fallbackSealedResume =
      sealedSession !== null &&
      (snapshot.sealedSessionSource?.sourceStem === '' ||
        (sealedStem !== null && sealedStem.toLowerCase() === code.toLowerCase()))
        ? sealedResumeForSession(sealedSession, '')
        : undefined;
    if (snapshot.fallbackSetReady === true) {
      entries.push({
        id: 'fallback:draft',
        title: `${label} Draft`,
        subtitle: 'Staged set · 3-pack pod draft',
        blurb: `Draft ${label} (${String(snapshot.fallbackCards?.length ?? 0)} cards) offline against 7 bots.`,
        featuredClassic: false,
        shelf: 'limited',
        format: 'Limited',
        styles: ['Limited'],
        era: 'Recent & Upcoming',
        mode: 'Draft',
        formatCode: code,
        colors: ['W', 'U', 'B', 'R', 'G'],
        engine: 'kernel',
        lanSupported: snapshot.lanAvailable,
        status: statusOf(true, true, true, ''),
        provenance: {
          source: 'Staged Set Document',
          rulesNote: '3 × 15-card boosters · 40-card minimum · Bo1',
          formatLabel: `${label} Draft`,
        },
        contents: {
          kind: 'booster',
          packCount: 3,
          cardsPerPack: 15,
          slots: STANDARD_15_SLOTS,
        },
        ...(fallbackDraftResume === undefined ? {} : { resume: fallbackDraftResume }),
        launch: { kind: 'draft', sourceStem: '' },
      });
    }
    entries.push({
      id: 'fallback:sealed',
      title: `${label} Sealed`,
      subtitle:
        snapshot.fallbackSetReady === true ? 'Staged set · 6-pack sealed' : 'Example pool · 6-pack sealed',
      blurb: `Open a 6-pack sealed pool from ${label} and play against the bot.`,
      featuredClassic: false,
      shelf: 'limited',
      format: 'Limited',
      styles: ['Limited'],
      era: 'Recent & Upcoming',
      mode: 'Sealed',
      formatCode: code,
      colors: ['W', 'U', 'B', 'R', 'G'],
      engine: 'kernel',
      lanSupported: snapshot.lanAvailable,
      status: statusOf(true, true, true, ''),
      provenance: {
        source: snapshot.fallbackSetReady === true ? 'Staged Set Document' : 'DSL Example Cards',
        rulesNote: '6 × 15-card boosters · 40-card minimum · Bo1',
        formatLabel: `${label} Sealed`,
      },
      contents: {
        kind: 'booster',
        packCount: 6,
        cardsPerPack: 15,
        slots: STANDARD_15_SLOTS,
      },
      ...(fallbackSealedResume === undefined ? {} : { resume: fallbackSealedResume }),
      launch: { kind: 'sealed', sourceStem: '' },
    });
  }

  if (snapshot.fallbackPrecons !== null && snapshot.fallbackPrecons !== undefined) {
    const file = snapshot.fallbackPrecons;
    const [first, second] = file.decks;
    if (first !== undefined && second !== undefined) {
      const cardsById = new Map((snapshot.fallbackCards ?? []).map((card) => [card.id, card]));
      const toSlots = (deck: typeof first) => [
        ...deck.spells.map((slot) => ({
          name: cardsById.get(slot.id)?.name ?? slot.id,
          count: slot.count,
          category: 'Spell',
        })),
        ...Object.entries(deck.basics)
          .filter(([, count]) => (count ?? 0) > 0)
          .map(([color, count]) => ({
            name:
              color === 'W'
                ? 'Plains'
                : color === 'U'
                  ? 'Island'
                  : color === 'B'
                    ? 'Swamp'
                    : color === 'R'
                      ? 'Mountain'
                      : 'Forest',
            count: count ?? 0,
            category: 'Basic Land',
          })),
      ];
      entries.push({
        id: `precon:${file.setCode}:${first.id}`,
        title: `${file.setCode} · ${first.name} vs ${second.name}`,
        subtitle: `Preconstructed matchup · ${String(file.decks.length)} decks`,
        blurb: first.plan,
        featuredClassic: false,
        shelf: 'set-theme',
        format: 'Set Theme Decks',
        styles: ['Aggro', 'Midrange'],
        era: 'Recent & Upcoming',
        legalSets: [file.setCode],
        popularityRank: computePopularityRank({
          sets: [file.setCode],
          format: 'Set Theme Decks',
        }),
        mode: 'Constructed',
        formatCode: file.setCode,
        colors: ['W', 'U', 'B', 'R', 'G'],
        engine: 'kernel',
        lanSupported: snapshot.lanAvailable,
        status: statusOf(true, true, true, ''),
        provenance: {
          source: `Staged Preconstructed Decks · ${file.setCode}`,
          rulesNote: 'Game 1 Bo1 · 60-card Precon · 20 starting life',
          formatLabel: `${file.setCode} Precons`,
        },
        contents: {
          kind: 'decklist',
          deckName: first.name,
          main: toSlots(first),
          sideboard: [],
          opponentDeckName: second.name,
          opponentMain: toSlots(second),
          deckId: first.id,
          opponentDeckId: second.id,
          deckOptions: file.decks.map((deck) => ({
            id: deck.id,
            name: deck.name,
            main: toSlots(deck),
            sideboard: [],
          })),
        },
        launch: {
          kind: 'precon',
          sourceStem: customRows[0]?.stem ?? '',
          deckId: first.id,
          opponentDeckId: second.id,
        },
      });
    }
  }

  return entries;
}

function buildCommanderEntries(snapshot: PlayLibraryDeviceSnapshot): readonly PlayLibraryEntry[] {
  const entries: PlayLibraryEntry[] = [];
  const table = snapshot.commanderTable;
  const [deckA, deckB] = table?.decks ?? [];
  if (table !== null && deckA !== undefined && deckB !== undefined) {
    const tableName = commanderTableName(table);
    const altIds = deckA.alternativeCommanders.map((card) => card.id);
    const colors = deckA.commander.colors;
    entries.push({
      id: `commander:local:${deckA.id}`,
      title: `${deckA.name} vs ${deckB.name}`,
      subtitle: `${tableName} · ${deckA.commander.name} · 1v1 Commander`,
      blurb: `Pilot ${deckA.commander.name} in 100-card singleton Commander against ${deckB.commander.name}.`,
      featuredClassic: false,
      shelf: 'commander',
      format: 'Commander',
      styles: ['Midrange', 'Ramp'],
      era: 'Commander',
      legalSets: [table.setCode],
      mode: 'Commander 1v1',
      formatCode: table.setCode,
      colors,
      engine: 'kernel',
      lanSupported: false,
      lanReason: 'On-device 1v1 Commander vs bot.',
      status: statusOf(true, true, true, ''),
      provenance: {
        source: `${tableName} · ${table.setCode}`,
        rulesNote: '1v1 · 4-player pod pending · 40 starting life · Command zone',
        formatLabel: tableName,
      },
      contents: {
        kind: 'decklist',
        deckName: deckA.name,
        main: [
          { name: `${deckA.commander.name} (Commander)`, count: 1, category: 'Commander' },
          ...cardSlotsFromDslCards(deckA.cards),
        ],
        sideboard: [],
        opponentDeckName: deckB.name,
        opponentMain: [
          { name: `${deckB.commander.name} (Commander)`, count: 1, category: 'Commander' },
          ...cardSlotsFromDslCards(deckB.cards),
        ],
        deckId: deckA.commander.id,
        opponentDeckId: deckB.commander.id,
      },
      launch: {
        kind: 'commander-1v1',
        commanderId: deckA.commander.id,
        ...(altIds.length > 0 ? { altCommanderIds: altIds } : {}),
      },
    });
  } else {
    entries.push({
      id: 'commander:local:tracked',
      title: 'Commander Table 1v1 Precons',
      subtitle: '100-card singleton · 1v1 vs bot',
      blurb: 'Command zone, commander tax, and 40 life in 1v1 singleton play.',
      featuredClassic: false,
      shelf: 'commander',
      format: 'Commander',
      styles: ['Midrange', 'Ramp'],
      era: 'Commander',
      mode: 'Commander 1v1',
      colors: ['W', 'U', 'B', 'R', 'G'],
      engine: 'kernel',
      lanSupported: false,
      status: statusOf(
        true,
        true,
        false,
        'Commander deck table is not bundled on this device.',
        'qualified-not-bundled',
        'Qualified · Not Bundled',
      ),
      provenance: {
        source: 'Commander Table',
        rulesNote: '1v1 · 4-player pod pending · 40 starting life',
        formatLabel: 'Commander 1v1',
      },
      contents: {
        kind: 'pool',
        summary: '100-card singleton Commander decks with alternative commanders.',
        breakdown: [
          { label: 'Commander + 99', count: 100 },
          { label: 'Starting life', count: 40 },
        ],
      },
      launch: {
        kind: 'unavailable',
        reason: 'Commander deck table is not bundled on this device.',
      },
    });
  }

  const scdStaged = findOfficialSetRow(snapshot.stagedSets, 'scd');
  const scdNative = scdStaged?.commanderTableUrl !== undefined;
  const scd = snapshot.printedFormats.find((row) => row.id === 'scd');
  const scdForgePlayable =
    !snapshot.nativeOnly && scd !== undefined && scd.availability.play.status !== 'unavailable';
  const scdPlayable = scdNative || scdForgePlayable;
  entries.push({
    id: 'commander:scd',
    title: 'Starter Commander Decks (SCD)',
    subtitle: '5 official 100-card Commander precons · 1v1',
    blurb: 'First Flight, Grave Danger, Chaos Incarnate, Draconic Destruction, and Token Triumph.',
    featuredClassic: false,
    shelf: 'commander',
    format: 'Commander',
    styles: ['Aggro', 'Control', 'Midrange'],
    era: 'Commander',
    legalSets: ['SCD'],
    year: 2022,
    mode: 'Commander 1v1',
    formatCode: 'SCD',
    colors: ['W', 'U', 'B', 'R', 'G'],
    engine: scdNative || !scdForgePlayable ? 'kernel' : 'forge',
    lanSupported: scdForgePlayable && snapshot.lanAvailable,
    ...(scdForgePlayable
      ? snapshot.lanAvailable
        ? {}
        : { lanReason: 'LAN server is not wired on this page.' }
      : { lanReason: scdNative ? 'On-device 1v1 Commander vs bot.' : 'Requires Forge Commander backend.' }),
    status: scdPlayable
      ? statusOf(true, true, true, '')
      : statusOf(
          false,
          true,
          scd !== undefined,
          snapshot.nativeOnly
            ? 'Starter Commander Decks are not staged on this device.'
            : 'Starter Commander Decks are not staged on this device.',
          'qualified-not-bundled',
          'Qualified · Not Bundled',
        ),
    provenance: {
      source: scdNative ? 'Native Commander Bundle · SCD' : 'Printed Constructed · SCD',
      date: '2022-12-02',
      rulesNote: '1v1 · 4-player pod pending · 40 starting life',
      formatLabel: 'Starter Commander Decks 2022',
    },
    contents: {
      kind: 'decklist',
      deckName: 'First Flight',
      main: [],
      sideboard: [],
      opponentDeckName: 'Draconic Destruction',
      deckId: 'first-flight',
      opponentDeckId: 'draconic-destruction',
      ...(scdStaged?.commanderTableUrl === undefined
        ? {}
        : { commanderTableUrl: scdStaged.commanderTableUrl }),
      deckOptions: [
        { id: 'first-flight', name: 'First Flight', style: 'Control', colors: ['W', 'U'] },
        { id: 'grave-danger', name: 'Grave Danger', style: 'Midrange', colors: ['U', 'B'] },
        { id: 'chaos-incarnate', name: 'Chaos Incarnate', style: 'Aggro', colors: ['B', 'R'] },
        { id: 'draconic-destruction', name: 'Draconic Destruction', style: 'Ramp', colors: ['R', 'G'] },
        { id: 'token-triumph', name: 'Token Triumph', style: 'Midrange', colors: ['G', 'W'] },
      ],
    },
    launch:
      scdNative && scdStaged !== undefined
        ? {
            kind: 'commander-1v1',
            sourceStem: `commander:${scdStaged.stem}`,
            deckId: 'first-flight',
            opponentDeckId: 'draconic-destruction',
          }
        : scdForgePlayable
          ? {
              kind: 'printed-commander',
              sourceStem: 'printed:scd',
              deckId: 'first-flight',
              opponentDeckId: 'draconic-destruction',
            }
          : {
              kind: 'unavailable',
              reason: 'Starter Commander Decks are not staged on this device.',
            },
  });

  const preconsStaged = findOfficialSetRow(snapshot.stagedSets, 'commander-precons');
  const preconsNative = preconsStaged?.commanderTableUrl !== undefined;
  const preconsPrinted = snapshot.printedFormats.find((row) => row.id === 'commander-precons');
  const preconsForgePlayable =
    !snapshot.nativeOnly &&
    preconsPrinted !== undefined &&
    preconsPrinted.availability.play.status !== 'unavailable';
  const preconsPlayable = preconsNative || preconsForgePlayable;
  entries.push({
    id: 'commander:commander-precons',
    title: 'Commander Preconstructed Decks',
    subtitle:
      'Elven Empire, Plunder the Graves, Invent Superiority, Mardu Surge, Undead Unleashed, Veloci-ramp-tor, Draconic Domination, Dance of the Elements, Eldrazi Unbound, Vampiric Bloodlust, Heavenly Inferno, World Shaper, Explorers of the Deep · 1v1',
    blurb:
      '100-card Commander precons compiled natively: Lathril, Blade of the Elves (Golgari Elves), Meren of Clan Nel Toth (Golgari Graveyard), Breya, Etherium Shaper (4C Artifacts), Zurgo Stormrender (Mardu Tokens), Wilhelt, the Rotcleaver (Dimir Zombies), Pantlaza, Sun-Favored (Naya Dinosaurs), The Ur-Dragon (5C Dragons), Ashling, the Limitless (5C Elementals), Zhulodok, Void Gorger (Colorless Eldrazi), Edgar Markov (Mardu Vampires), Kaalia of the Vast (Mardu Angels/Demons/Dragons), Hearthhull, the Worldseed (Jund Lands Spacecraft), and Hakbal of the Surging Soul (Simic Merfolk).',
    featuredClassic: false,
    shelf: 'commander',
    format: 'Commander',
    styles: ['Midrange', 'Ramp', 'Combo', 'Aggro'],
    era: 'Commander',
    legalSets: ['KHC', 'CMA', 'C16', 'TDC', 'MIC', 'LCC', 'C17', 'ECC', 'CMM', 'CMD', 'EOC'],
    year: 2021,
    mode: 'Commander 1v1',
    formatCode: 'CMD',
    colors: ['W', 'U', 'B', 'R', 'G'],
    engine: preconsNative || !preconsForgePlayable ? 'kernel' : 'forge',
    lanSupported: preconsForgePlayable && snapshot.lanAvailable,
    ...(preconsForgePlayable
      ? snapshot.lanAvailable
        ? {}
        : { lanReason: 'LAN server is not wired on this page.' }
      : {
          lanReason: preconsNative
            ? 'On-device 1v1 Commander vs bot.'
            : 'Requires staged native bundle or Forge Commander backend.',
        }),
    status: preconsPlayable
      ? statusOf(true, true, true, '')
      : statusOf(
          true,
          true,
          false,
          'Commander Preconstructed Decks are not staged on this device.',
          'qualified-not-bundled',
          'Qualified · Not Bundled',
        ),
    provenance: {
      source: preconsNative
        ? 'Native Commander Bundle · KHC / CMA / C16 / TDC / MIC / LCC / C17 / ECC / CMM / CMD / EOC'
        : 'Printed Constructed · Commander Precons',
      date: '2021-02-05',
      rulesNote: '1v1 · 4-player pod pending · 40 starting life · 13 compiled precons',
      formatLabel: 'Commander Preconstructed Decks',
    },
    contents: {
      kind: 'decklist',
      deckName: 'Elven Empire',
      main: [],
      sideboard: [],
      opponentDeckName: 'Plunder the Graves',
      deckId: 'elven-empire',
      opponentDeckId: 'plunder-the-graves',
      ...(preconsStaged?.commanderTableUrl === undefined
        ? {}
        : { commanderTableUrl: preconsStaged.commanderTableUrl }),
      deckOptions: [
        { id: 'elven-empire', name: 'Elven Empire', style: 'Ramp', colors: ['B', 'G'] },
        { id: 'plunder-the-graves', name: 'Plunder the Graves', style: 'Midrange', colors: ['B', 'G'] },
        {
          id: 'invent-superiority',
          name: 'Invent Superiority',
          style: 'Combo',
          colors: ['W', 'U', 'B', 'R'],
        },
        { id: 'mardu-surge', name: 'Mardu Surge', style: 'Aggro', colors: ['W', 'B', 'R'] },
        { id: 'undead-unleashed', name: 'Undead Unleashed', style: 'Midrange', colors: ['U', 'B'] },
        { id: 'veloci-ramp-tor', name: 'Veloci-ramp-tor', style: 'Ramp', colors: ['R', 'G', 'W'] },
        {
          id: 'draconic-domination',
          name: 'Draconic Domination',
          style: 'Ramp',
          colors: ['W', 'U', 'B', 'R', 'G'],
        },
        {
          id: 'dance-of-the-elements',
          name: 'Dance of the Elements',
          style: 'Midrange',
          colors: ['W', 'U', 'B', 'R', 'G'],
        },
        {
          id: 'eldrazi-unbound',
          name: 'Eldrazi Unbound',
          style: 'Ramp',
          colors: [],
        },
        {
          id: 'vampiric-bloodlust',
          name: 'Vampiric Bloodlust',
          style: 'Aggro',
          colors: ['W', 'B', 'R'],
        },
        {
          id: 'heavenly-inferno',
          name: 'Heavenly Inferno',
          style: 'Aggro',
          colors: ['W', 'B', 'R'],
        },
        {
          id: 'world-shaper',
          name: 'World Shaper',
          style: 'Ramp',
          colors: ['B', 'R', 'G'],
        },
        {
          id: 'explorers-of-the-deep',
          name: 'Explorers of the Deep',
          style: 'Midrange',
          colors: ['G', 'U'],
        },
      ],
    },
    launch:
      preconsNative && preconsStaged !== undefined
        ? {
            kind: 'commander-1v1',
            sourceStem: `commander:${preconsStaged.stem}`,
            deckId: 'elven-empire',
            opponentDeckId: 'plunder-the-graves',
          }
        : preconsForgePlayable
          ? {
              kind: 'printed-commander',
              sourceStem: 'printed:commander-precons',
              deckId: 'elven-empire',
              opponentDeckId: 'plunder-the-graves',
            }
          : {
              kind: 'unavailable',
              reason: 'Commander Preconstructed Decks are not staged on this device.',
            },
  });

  // Individual playable Commander Precon entries so users can browse and inspect each deck directly
  if (preconsPlayable) {
    const preconSpecs: readonly {
      readonly id: string;
      readonly name: string;
      readonly commanderName: string;
      readonly setCode: string;
      readonly releaseDate: string;
      readonly theme: string;
      readonly style: PlayLibraryStyle;
      readonly colors: readonly Color[];
      readonly opponentId: string;
      readonly opponentName: string;
    }[] = [
      {
        id: 'elven-empire',
        name: 'Elven Empire',
        commanderName: 'Lathril, Blade of the Elves',
        setCode: 'KHC',
        releaseDate: '2021-02-05',
        theme: 'Golgari Elves & token swarm',
        style: 'Ramp',
        colors: ['B', 'G'],
        opponentId: 'plunder-the-graves',
        opponentName: 'Plunder the Graves',
      },
      {
        id: 'plunder-the-graves',
        name: 'Plunder the Graves',
        commanderName: 'Meren of Clan Nel Toth',
        setCode: 'CMA',
        releaseDate: '2015-11-13',
        theme: 'Golgari graveyard recursion',
        style: 'Midrange',
        colors: ['B', 'G'],
        opponentId: 'elven-empire',
        opponentName: 'Elven Empire',
      },
      {
        id: 'invent-superiority',
        name: 'Invent Superiority',
        commanderName: 'Breya, Etherium Shaper',
        setCode: 'C16',
        releaseDate: '2016-11-11',
        theme: '4-color artifact sacrifice & combo',
        style: 'Combo',
        colors: ['W', 'U', 'B', 'R'],
        opponentId: 'mardu-surge',
        opponentName: 'Mardu Surge',
      },
      {
        id: 'mardu-surge',
        name: 'Mardu Surge',
        commanderName: 'Zurgo Stormrender',
        setCode: 'TDC',
        releaseDate: '2025-04-11',
        theme: 'Mardu mobilize tokens & aggro',
        style: 'Aggro',
        colors: ['W', 'B', 'R'],
        opponentId: 'invent-superiority',
        opponentName: 'Invent Superiority',
      },
      {
        id: 'undead-unleashed',
        name: 'Undead Unleashed',
        commanderName: 'Wilhelt, the Rotcleaver',
        setCode: 'MIC',
        releaseDate: '2021-09-24',
        theme: 'Dimir Zombie decayed aristocracy',
        style: 'Midrange',
        colors: ['U', 'B'],
        opponentId: 'veloci-ramp-tor',
        opponentName: 'Veloci-ramp-tor',
      },
      {
        id: 'veloci-ramp-tor',
        name: 'Veloci-ramp-tor',
        commanderName: 'Pantlaza, Sun-Favored',
        setCode: 'LCC',
        releaseDate: '2023-11-17',
        theme: 'Naya Dinosaur discover ramp',
        style: 'Ramp',
        colors: ['R', 'G', 'W'],
        opponentId: 'undead-unleashed',
        opponentName: 'Undead Unleashed',
      },
      {
        id: 'draconic-domination',
        name: 'Draconic Domination',
        commanderName: 'The Ur-Dragon',
        setCode: 'C17',
        releaseDate: '2017-08-25',
        theme: '5-color Dragon tribal eminence',
        style: 'Ramp',
        colors: ['W', 'U', 'B', 'R', 'G'],
        opponentId: 'dance-of-the-elements',
        opponentName: 'Dance of the Elements',
      },
      {
        id: 'dance-of-the-elements',
        name: 'Dance of the Elements',
        commanderName: 'Ashling, the Limitless',
        setCode: 'ECC',
        releaseDate: '2026-01-23',
        theme: '5-color Elemental evoke value',
        style: 'Midrange',
        colors: ['W', 'U', 'B', 'R', 'G'],
        opponentId: 'draconic-domination',
        opponentName: 'Draconic Domination',
      },
    ];
    const preconDeckOptions: readonly PlayLibraryDeckOption[] = preconSpecs.map((item) => ({
      id: item.id,
      name: item.name,
      style: item.style,
      colors: item.colors,
    }));
    for (const spec of preconSpecs) {
      const yr = deriveEntryYear(spec.releaseDate);
      entries.push({
        id: `commander:commander-precons:${spec.id}`,
        title: spec.name,
        subtitle: `${spec.commanderName} · ${spec.setCode} · 100-card 1v1`,
        blurb: `Pilot ${spec.commanderName} (${spec.theme}) in 100-card singleton Commander 1v1.`,
        featuredClassic: false,
        shelf: 'commander',
        format: 'Commander',
        styles: [spec.style],
        era: 'Commander',
        legalSets: [spec.setCode],
        ...(yr === undefined ? {} : { year: yr }),
        searchTerms: [spec.name, spec.commanderName, spec.setCode, spec.theme, 'commander'],
        mode: 'Commander 1v1',
        formatCode: spec.setCode,
        colors: spec.colors,
        engine: preconsNative || !preconsForgePlayable ? 'kernel' : 'forge',
        lanSupported: preconsForgePlayable && snapshot.lanAvailable,
        ...(preconsForgePlayable
          ? snapshot.lanAvailable
            ? {}
            : { lanReason: 'LAN server is not wired on this page.' }
          : { lanReason: 'On-device 1v1 Commander vs bot.' }),
        status: statusOf(true, true, true, ''),
        provenance: {
          source: preconsNative
            ? `Native Commander Precon · ${spec.setCode}`
            : `Printed Commander Precon · ${spec.setCode}`,
          date: spec.releaseDate,
          rulesNote: '1v1 · 4-player pod pending · 40 starting life · Command zone',
          formatLabel: `${spec.name} (${spec.setCode})`,
        },
        contents: {
          kind: 'decklist',
          deckName: spec.name,
          main: [{ name: `${spec.commanderName} (Commander)`, count: 1, category: 'Commander' }],
          sideboard: [],
          opponentDeckName: spec.opponentName,
          deckId: spec.id,
          opponentDeckId: spec.opponentId,
          ...(preconsStaged?.commanderTableUrl === undefined
            ? {}
            : { commanderTableUrl: preconsStaged.commanderTableUrl }),
          deckOptions: preconDeckOptions,
        },
        launch:
          preconsNative && preconsStaged !== undefined
            ? {
                kind: 'commander-1v1',
                sourceStem: `commander:${preconsStaged.stem}`,
                deckId: spec.id,
                opponentDeckId: spec.opponentId,
              }
            : {
                kind: 'printed-commander',
                sourceStem: 'printed:commander-precons',
                deckId: spec.id,
                opponentDeckId: spec.opponentId,
              },
      });
    }
  }

  if (scdPlayable) {
    const scdSpecs: readonly {
      readonly id: string;
      readonly name: string;
      readonly commanderName: string;
      readonly theme: string;
      readonly style: PlayLibraryStyle;
      readonly colors: readonly Color[];
      readonly opponentId: string;
      readonly opponentName: string;
    }[] = [
      {
        id: 'first-flight',
        name: 'First Flight',
        commanderName: 'Isperia, Supreme Judge',
        theme: 'Azorius Flyers & control',
        style: 'Control',
        colors: ['W', 'U'],
        opponentId: 'draconic-destruction',
        opponentName: 'Draconic Destruction',
      },
      {
        id: 'grave-danger',
        name: 'Grave Danger',
        commanderName: 'Gisa and Geralf',
        theme: 'Dimir Zombies & graveyard',
        style: 'Midrange',
        colors: ['U', 'B'],
        opponentId: 'first-flight',
        opponentName: 'First Flight',
      },
      {
        id: 'chaos-incarnate',
        name: 'Chaos Incarnate',
        commanderName: 'Kardur, Doomscourge',
        theme: 'Rakdos goad & aggro',
        style: 'Aggro',
        colors: ['B', 'R'],
        opponentId: 'token-triumph',
        opponentName: 'Token Triumph',
      },
      {
        id: 'draconic-destruction',
        name: 'Draconic Destruction',
        commanderName: 'Atarka, World Render',
        theme: 'Gruul Dragon ramp',
        style: 'Ramp',
        colors: ['R', 'G'],
        opponentId: 'first-flight',
        opponentName: 'First Flight',
      },
      {
        id: 'token-triumph',
        name: 'Token Triumph',
        commanderName: 'Emmara, Soul of the Accord',
        theme: 'Selesnya token swarm',
        style: 'Midrange',
        colors: ['G', 'W'],
        opponentId: 'chaos-incarnate',
        opponentName: 'Chaos Incarnate',
      },
    ];
    const scdDeckOptions: readonly PlayLibraryDeckOption[] = scdSpecs.map((item) => ({
      id: item.id,
      name: item.name,
      style: item.style,
      colors: item.colors,
    }));
    for (const spec of scdSpecs) {
      entries.push({
        id: `commander:scd:${spec.id}`,
        title: spec.name,
        subtitle: `${spec.commanderName} · SCD · 100-card 1v1`,
        blurb: `Pilot ${spec.commanderName} (${spec.theme}) from Starter Commander Decks in 1v1.`,
        featuredClassic: false,
        shelf: 'commander',
        format: 'Commander',
        styles: [spec.style],
        era: 'Commander',
        legalSets: ['SCD'],
        year: 2022,
        searchTerms: [spec.name, spec.commanderName, 'SCD', spec.theme, 'commander'],
        mode: 'Commander 1v1',
        formatCode: 'SCD',
        colors: spec.colors,
        engine: scdNative || !scdForgePlayable ? 'kernel' : 'forge',
        lanSupported: scdForgePlayable && snapshot.lanAvailable,
        ...(scdForgePlayable
          ? snapshot.lanAvailable
            ? {}
            : { lanReason: 'LAN server is not wired on this page.' }
          : { lanReason: 'On-device 1v1 Commander vs bot.' }),
        status: statusOf(true, true, true, ''),
        provenance: {
          source: scdNative ? 'Native Starter Commander · SCD' : 'Printed Starter Commander · SCD',
          date: '2022-12-02',
          rulesNote: '1v1 · 4-player pod pending · 40 starting life · Command zone',
          formatLabel: `${spec.name} (SCD)`,
        },
        contents: {
          kind: 'decklist',
          deckName: spec.name,
          main: [{ name: `${spec.commanderName} (Commander)`, count: 1, category: 'Commander' }],
          sideboard: [],
          opponentDeckName: spec.opponentName,
          deckId: spec.id,
          opponentDeckId: spec.opponentId,
          ...(scdStaged?.commanderTableUrl === undefined
            ? {}
            : { commanderTableUrl: scdStaged.commanderTableUrl }),
          deckOptions: scdDeckOptions,
        },
        launch:
          scdNative && scdStaged !== undefined
            ? {
                kind: 'commander-1v1',
                sourceStem: `commander:${scdStaged.stem}`,
                deckId: spec.id,
                opponentDeckId: spec.opponentId,
              }
            : {
                kind: 'printed-commander',
                sourceStem: 'printed:scd',
                deckId: spec.id,
                opponentDeckId: spec.opponentId,
              },
      });
    }
  }

  // Explicit 4-player pod tracking entry so 1v1 vs 4P pod stays crystal clear.
  entries.push({
    id: 'commander:4p-pod',
    title: '4-Player Commander Pod',
    subtitle: 'Multiplayer free-for-all table · Upcoming',
    blurb: 'Full 4-seat Commander pod rotation with shared stack priority and multiplayer combat.',
    featuredClassic: false,
    shelf: 'commander',
    format: 'Commander',
    styles: ['Multiplayer'],
    era: 'Commander',
    mode: 'Commander 1v1',
    colors: ['W', 'U', 'B', 'R', 'G'],
    engine: 'kernel',
    lanSupported: false,
    lanReason: '4-player multiplayer pod is pending.',
    status: statusOf(false, false, false, "Four-player play isn't ready.", 'pod-pending', '4P Pod Pending'),
    provenance: {
      source: 'Multiplayer Roadmap',
      rulesNote: '1v1 Commander is playable now.',
      formatLabel: 'Commander 4P Pod',
    },
    contents: {
      kind: 'pool',
      summary: '4-seat multiplayer Commander table (40 life, commander damage per seat).',
      breakdown: [
        { label: 'Pod seats', count: 4 },
        { label: 'Starting life', count: 40 },
      ],
    },
    launch: {
      kind: 'unavailable',
      reason: "Four-player play isn't ready.",
    },
  });

  return entries;
}

function buildQuickModeEntries(snapshot: PlayLibraryDeviceSnapshot): readonly PlayLibraryEntry[] {
  const entries: PlayLibraryEntry[] = [];
  const momir = snapshot.compiledMomir;
  const creaturesCount = momir?.cards.length ?? 0;
  const jhoiraCount = momir?.jhoiraCards?.length ?? 0;
  const stonehewerCount = momir?.stonehewerCards?.length ?? 0;

  const momirVariants: readonly {
    readonly variant: MomirVariant;
    readonly title: string;
    readonly subtitle: string;
    readonly blurb: string;
    readonly bundled: boolean;
    readonly rulesNote: string;
    readonly breakdown: readonly { readonly label: string; readonly count: number }[];
  }[] = [
    {
      variant: 'momir',
      title: 'Momir Basic',
      subtitle:
        creaturesCount > 0
          ? `Vanguard · ${creaturesCount.toLocaleString('en-US')} compiled creatures`
          : 'Vanguard · Random creature token at MV X',
      blurb: 'Pay {X}, discard a land: conjure a random creature token of mana value X onto the battlefield.',
      bundled: creaturesCount > 0,
      rulesNote: '60 basic lands · Momir Vig Vanguard emblem · Bo1',
      breakdown: [{ label: 'Compiled creatures', count: creaturesCount }],
    },
    {
      variant: 'mojho',
      title: 'MoJho',
      subtitle:
        jhoiraCount > 0
          ? `Momir + Jhoira · ${jhoiraCount.toLocaleString('en-US')} instants & sorceries`
          : 'Momir + Jhoira Vanguard',
      blurb:
        'Adds Jhoira of the Ghitu avatar: pay {3} and discard to pick 1 of 3 random instants or sorceries.',
      bundled: creaturesCount > 0 && jhoiraCount > 0,
      rulesNote: 'Momir + Jhoira avatars · Bo1',
      breakdown: [
        { label: 'Compiled creatures', count: creaturesCount },
        { label: 'Instants & sorceries', count: jhoiraCount },
      ],
    },
    {
      variant: 'mojhosto',
      title: 'MoJhoSto',
      subtitle:
        stonehewerCount > 0
          ? `Triple Vanguard · +${stonehewerCount.toLocaleString('en-US')} Equipment`
          : 'Momir + Jhoira + Stonehewer Giant',
      blurb:
        'The full triple-Vanguard classic: random creatures, random spells, and auto-attached Equipment.',
      bundled: creaturesCount > 0 && jhoiraCount > 0 && stonehewerCount > 0,
      rulesNote: 'Momir + Jhoira + Stonehewer Giant avatars · Bo1',
      breakdown: [
        { label: 'Compiled creatures', count: creaturesCount },
        { label: 'Instants & sorceries', count: jhoiraCount },
        { label: 'Equipment', count: stonehewerCount },
      ],
    },
  ];

  for (const item of momirVariants) {
    const status = statusOf(
      item.bundled,
      item.bundled,
      item.bundled,
      `${item.title} pool (${COMPILED_MOMIR_STEM}) is not bundled on this device.`,
      item.bundled ? undefined : 'qualified-not-bundled',
      item.bundled ? undefined : 'Qualified · Not Bundled',
    );
    entries.push({
      id: `momir:${item.variant}`,
      title: item.title,
      subtitle: item.subtitle,
      blurb: item.blurb,
      featuredClassic: item.variant === 'mojhosto',
      shelf: 'quick',
      format: 'Quick Modes',
      styles: ['Vanguard'],
      era: 'Quick Pickup',
      ...(item.variant === 'mojhosto' ? { classicEraGroup: 'Vanguard & Quick Classics' } : {}),
      mode: 'Quick Mode',
      colors: ['W', 'U', 'B', 'R', 'G'],
      engine: 'kernel',
      lanSupported: false,
      lanReason: 'On-device only.',
      status,
      provenance: {
        source: item.bundled ? 'Compiled Vanguard Pool' : 'Vanguard Catalog',
        rulesNote: item.rulesNote,
        formatLabel: item.title,
      },
      contents: {
        kind: 'pool',
        summary: item.blurb,
        breakdown: item.breakdown,
        ...(momir === null ? {} : { sampleCards: momir.cards.slice(0, 12).map((card) => card.name) }),
      },
      launch: status.playable
        ? { kind: 'momir', variant: item.variant }
        : { kind: 'unavailable', reason: status.blockingReason ?? `${item.title} is not bundled.` },
    });
  }

  // Battle Box presets
  const battleBox = snapshot.compiledBattleBox;
  const taproomPreset = battleBox?.presets.find((preset) => preset.id === TAPROOM_BATTLE_BOX_STEM);
  const benStarkPreset = battleBox?.presets.find((preset) => preset.id === BEN_STARK_BATTLE_BOX_STEM);

  const battleBoxEntries: readonly {
    readonly id: typeof TAPROOM_BATTLE_BOX_STEM | typeof BEN_STARK_BATTLE_BOX_STEM;
    readonly title: string;
    readonly preset: typeof taproomPreset;
    readonly fallbackSubtitle: string;
    readonly fallbackDescription: string;
  }[] = [
    {
      id: TAPROOM_BATTLE_BOX_STEM,
      title: taproomPreset?.name ?? 'Taproom Battle Box',
      preset: taproomPreset,
      fallbackSubtitle: 'Shared spell-only library · 10-land station',
      fallbackDescription:
        'High-interaction spells drawn from a shared singleton library with 10 outside-the-game lands.',
    },
    {
      id: BEN_STARK_BATTLE_BOX_STEM,
      title: benStarkPreset?.name ?? 'Ben Stark Battle Box',
      preset: benStarkPreset,
      fallbackSubtitle: 'Classic Battle Box spell pool · 10-land station',
      fallbackDescription:
        'The classic Ben Stark Battle Box adapted for quick 4-card opening hands and outside-the-game lands.',
    },
  ];

  for (const item of battleBoxEntries) {
    const bundled = item.preset !== undefined;
    const status = statusOf(
      bundled,
      bundled,
      bundled,
      `${item.title} preset is not bundled on this device.`,
      bundled ? undefined : 'qualified-not-bundled',
      bundled ? undefined : 'Qualified · Not Bundled',
    );
    const presetCards = item.preset?.cards ?? [];
    entries.push({
      id: `battle-box:${item.id}`,
      title: item.title,
      subtitle:
        item.preset !== undefined
          ? `${item.preset.subtitle} (${String(item.preset.compiledCount)}/${String(item.preset.totalCount)} spells)`
          : item.fallbackSubtitle,
      blurb: item.preset?.description ?? item.fallbackDescription,
      featuredClassic: false,
      shelf: 'quick',
      format: 'Quick Modes',
      styles: ['Midrange', 'Control'],
      era: 'Quick Pickup',
      mode: 'Quick Mode',
      colors: ['W', 'U', 'B', 'R', 'G'],
      engine: 'kernel',
      lanSupported: false,
      lanReason: 'On-device only.',
      status,
      provenance: {
        source: bundled ? 'Compiled Battle Box Bundle' : 'Battle Box Catalog',
        rulesNote: '4-card opening hands · Spell-only library · 10 outside-the-game lands · Bo1',
        formatLabel: item.title,
      },
      contents: bundled
        ? {
            kind: 'decklist',
            deckName: `${item.title} Pool`,
            main: cardSlotsFromDslCards(presetCards),
            sideboard: cardSlotsFromDslCards(battleBox?.lands ?? []),
          }
        : {
            kind: 'pool',
            summary: item.fallbackDescription,
            breakdown: [
              { label: 'Opening hand size', count: 4 },
              { label: 'Land station', count: 10 },
            ],
          },
      launch:
        status.playable && item.preset !== undefined
          ? { kind: 'battle-box', presetId: item.id }
          : { kind: 'unavailable', reason: status.blockingReason ?? `${item.title} is not bundled.` },
    });
  }

  // Chaos Draft, Supreme Draft, Pack Wars
  const limitedCandidates = snapshot.stagedSets.filter(
    (row) => row.origin === 'custom' || row.nativeLimitedModes?.includes('draft') === true,
  );
  const chaosPackStems = snapshot.chaosStems ?? limitedCandidates.map((row) => row.stem);
  const canChaos = chaosPackStems.length >= 1;
  const p1 = chaosPackStems[0] ?? 'isd';
  const p2 = chaosPackStems[1] ?? p1;
  const p3 = chaosPackStems[2] ?? p2;

  entries.push({
    id: 'quick:chaos-draft',
    title: 'Chaos Draft (3 Mixed Sets)',
    subtitle: canChaos
      ? `3 packs across ${String(chaosPackStems.length)} bundled set${chaosPackStems.length === 1 ? '' : 's'}`
      : 'Mix any 3 native Limited boosters',
    blurb: 'Open Pack 1, Pack 2, and Pack 3 from three different sets in one unpredictable pod draft.',
    featuredClassic: false,
    shelf: 'quick',
    format: 'Quick Modes',
    styles: ['Limited'],
    era: 'Quick Pickup',
    mode: 'Quick Mode',
    colors: ['W', 'U', 'B', 'R', 'G'],
    engine: 'kernel',
    lanSupported: false,
    lanReason: 'Chaos Draft runs offline vs 7 bots.',
    status: statusOf(
      canChaos,
      canChaos,
      canChaos,
      'Stage at least one native Limited set bundle to launch Chaos Draft.',
      canChaos ? undefined : 'qualified-not-bundled',
      canChaos ? undefined : 'Qualified · Not Bundled',
    ),
    provenance: {
      source: canChaos ? 'Bundled Native Limited Sets' : 'Chaos Draft Rules',
      rulesNote: '3 mixed boosters · 7 drafting bots · 40-card minimum · Bo1',
      formatLabel: 'Chaos Draft',
    },
    contents: {
      kind: 'booster',
      packCount: 3,
      cardsPerPack: 15,
      slots: [
        { slot: `Pack 1 (${p1.toUpperCase()})`, count: 15 },
        { slot: `Pack 2 (${p2.toUpperCase()})`, count: 15 },
        { slot: `Pack 3 (${p3.toUpperCase()})`, count: 15 },
      ],
      notes: 'You can pick any 3 bundled sets inside the detail sheet before starting.',
    },
    launch: canChaos
      ? { kind: 'chaos-draft', packs: [p1, p2, p3] }
      : { kind: 'unavailable', reason: 'Stage at least one Limited set bundle to launch Chaos Draft.' },
  });

  const supremeStem = limitedCandidates[0]?.stem ?? (snapshot.fallbackSetReady === true ? '' : null);
  const canSupreme = supremeStem !== null;
  entries.push({
    id: 'quick:supreme-draft',
    title: 'Supreme Draft',
    subtitle: '18 fresh packs · pick 2, discard the rest',
    blurb:
      'Solo high-power speed draft: open 18 packs, keep 2 cards from each, and build a 40-card powerhouse.',
    featuredClassic: false,
    shelf: 'quick',
    format: 'Quick Modes',
    styles: ['Limited'],
    era: 'Quick Pickup',
    mode: 'Quick Mode',
    colors: ['W', 'U', 'B', 'R', 'G'],
    engine: 'kernel',
    lanSupported: false,
    lanReason: 'Supreme Draft is a solo offline mode.',
    status: statusOf(
      canSupreme,
      canSupreme,
      canSupreme,
      'Stage a native Limited set bundle to launch Supreme Draft.',
      canSupreme ? undefined : 'qualified-not-bundled',
      canSupreme ? undefined : 'Qualified · Not Bundled',
    ),
    provenance: {
      source: canSupreme
        ? `Active Limited Set · ${(supremeStem || 'SET').toUpperCase()}`
        : 'Supreme Draft Rules',
      rulesNote: '18 packs × 2 picks · 36-card pool + basics · Bo1',
      formatLabel: 'Supreme Draft',
    },
    contents: {
      kind: 'booster',
      packCount: 18,
      cardsPerPack: 15,
      slots: STANDARD_15_SLOTS,
      notes: 'Pick 2 cards from each of 18 packs; the other 13 cards are discarded.',
    },
    launch: canSupreme
      ? { kind: 'supreme-draft', sourceStem: supremeStem }
      : { kind: 'unavailable', reason: 'Stage a Limited set bundle to launch Supreme Draft.' },
  });

  const sealedCandidates = snapshot.stagedSets.filter(
    (row) => row.origin === 'custom' || row.nativeLimitedModes?.includes('sealed') === true,
  );
  const packWarsStem = sealedCandidates[0]?.stem ?? ((snapshot.fallbackCards?.length ?? 0) >= 15 ? '' : null);
  const canPackWars = packWarsStem !== null;
  entries.push({
    id: 'quick:pack-wars',
    title: 'Pack Wars (1-Tap Booster Battle)',
    subtitle: '1 booster + 3 of each basic land (30 cards)',
    blurb:
      'Crack a single booster unseen, shuffle in 15 basic lands, and jump straight into combat in one tap.',
    featuredClassic: false,
    shelf: 'quick',
    format: 'Quick Modes',
    styles: ['Limited'],
    era: 'Quick Pickup',
    mode: 'Quick Mode',
    colors: ['W', 'U', 'B', 'R', 'G'],
    engine: 'kernel',
    lanSupported: false,
    lanReason: 'Pack Wars launches instantly vs Strong Bot.',
    status: statusOf(
      canPackWars,
      canPackWars,
      canPackWars,
      'Stage a Limited set bundle to play Pack Wars.',
      canPackWars ? undefined : 'qualified-not-bundled',
      canPackWars ? undefined : 'Qualified · Not Bundled',
    ),
    provenance: {
      source: canPackWars ? `Booster Set · ${(packWarsStem || 'SET').toUpperCase()}` : 'Pack Wars Rules',
      rulesNote: '1 booster + 3 each W/U/B/R/G basics · 30-card deck · Bo1',
      formatLabel: 'Pack Wars',
    },
    contents: {
      kind: 'booster',
      packCount: 1,
      cardsPerPack: 15,
      slots: [...STANDARD_15_SLOTS, { slot: 'Basic Land Pack (3 of each WUBRG)', count: 15 }],
    },
    launch: canPackWars
      ? { kind: 'pack-wars', sourceStem: packWarsStem }
      : { kind: 'unavailable', reason: 'Stage a Limited set bundle to play Pack Wars.' },
  });

  const defaultJumpstart = combineJumpstartPacks(JUMPSTART_PACKS[0]!, JUMPSTART_PACKS[2]!);
  entries.push({
    id: 'quick:jumpstart',
    title: 'Jumpstart (Two-Pack Mashup)',
    subtitle: `${String(JUMPSTART_PACKS.length)} themed 20-card packs · pick 2 for 40 cards`,
    blurb:
      'Pick any two 20-card themed half-decks across all five colors and archetypes, shuffle into 40 cards, and play immediately vs Strong Bot.',
    featuredClassic: false,
    shelf: 'quick',
    format: 'Quick Modes',
    styles: ['Aggro', 'Midrange', 'Control', 'Ramp'],
    era: 'Quick Pickup',
    mode: 'Quick Mode',
    formatCode: 'JMP',
    colors: ['W', 'U', 'B', 'R', 'G'],
    searchTerms: ['jumpstart', 'mashup', ...JUMPSTART_PACKS.map((pack) => pack.name)],
    engine: 'kernel',
    lanSupported: false,
    lanReason: 'Jumpstart Two-Pack Mashups launch offline vs Strong Bot.',
    status: statusOf(true, true, true, ''),
    provenance: {
      source: 'Curated Native Jumpstart Bundle',
      rulesNote: 'Pick 2 × 20-card packs (40-card deck) · 100% natively compiled · Bo1 vs Strong Bot',
      formatLabel: 'Jumpstart',
    },
    contents: {
      kind: 'decklist',
      deckName: defaultJumpstart.name,
      main: defaultJumpstart.slots.map((slot) => ({
        name: slot.name,
        count: slot.count,
        category: slot.category,
      })),
      sideboard: [],
    },
    launch: {
      kind: 'jumpstart',
      pack1Id: defaultJumpstart.packIds[0],
      pack2Id: defaultJumpstart.packIds[1],
    },
  });

  entries.push({
    id: 'quick:jumpstart-random',
    title: 'Random Jumpstart Mashup',
    subtitle: 'Shuffle 2 random 20-card packs vs Strong Bot',
    blurb:
      'Instant surprise 40-card Jumpstart mashup: deal two random themed packs against a freshly mashed-up Strong Bot.',
    featuredClassic: false,
    shelf: 'quick',
    format: 'Quick Modes',
    styles: ['Aggro', 'Midrange', 'Control', 'Ramp'],
    era: 'Quick Pickup',
    mode: 'Quick Mode',
    formatCode: 'JMP',
    colors: ['W', 'U', 'B', 'R', 'G'],
    searchTerms: ['jumpstart', 'random', 'mashup', ...JUMPSTART_PACKS.map((pack) => pack.name)],
    engine: 'kernel',
    lanSupported: false,
    lanReason: 'Random Jumpstart Mashups launch offline vs Strong Bot.',
    status: statusOf(true, true, true, ''),
    provenance: {
      source: 'Curated Native Jumpstart Bundle',
      rulesNote: '2 random 20-card packs (40-card deck) · Bo1 vs Strong Bot',
      formatLabel: 'Jumpstart (Random)',
    },
    contents: {
      kind: 'pool',
      summary: `${String(JUMPSTART_PACKS.length)} themed 20-card packs across all five colors and Artifacts.`,
      breakdown: [
        { label: 'Curated half-decks', count: JUMPSTART_PACKS.length },
        { label: 'Cards per mashup', count: 40 },
      ],
      sampleCards: JUMPSTART_PACKS.map((pack) => pack.name),
    },
    launch: {
      kind: 'jumpstart',
      pack1Id: JUMPSTART_PACKS[6]!.id,
      pack2Id: JUMPSTART_PACKS[7]!.id,
      randomize: true,
    },
  });

  // Popular Cubes (playable 100%-compiled native cubes + inspectable MTGO & community cubes)
  for (const cube of CUBE_CATALOG) {
    const isLegacy = cube.id === 'legacy-cube-2021-08';
    const cubePlayable = cube.playable;
    const formatCode =
      cube.powerLevel === 'Pauper' ? 'PAUPER' : cube.powerLevel === 'Peasant' ? 'PEASANT' : 'CUBE';
    const entryId = isLegacy ? 'limited:legacy-cube' : `limited:cube:${cube.id}`;
    entries.push({
      id: entryId,
      title: cube.name,
      subtitle: `${cube.powerLevel} · ${cube.origin} · ${String(cube.compiledCount)}/${String(cube.cardCount)} compiled`,
      blurb: cube.blurb,
      featuredClassic: false,
      shelf: 'limited',
      format: 'Limited',
      styles: ['Limited', 'Combo', 'Midrange'],
      era: 'Classic',
      legalSets: cube.setsIncluded,
      searchTerms: [
        'cube',
        cube.powerLevel,
        cube.origin,
        cube.creator,
        ...cube.setsIncluded,
        ...cube.archetypes.flatMap((arch) => [arch.name, arch.colors, ...arch.payoffs]),
      ],
      mode: 'Draft',
      formatCode,
      colors: cube.colors,
      engine: cubePlayable ? 'kernel' : 'forge',
      lanSupported: isLegacy && !snapshot.nativeOnly && snapshot.hasLegacyCube && snapshot.lanAvailable,
      status: cubePlayable
        ? statusOf(true, true, true, '')
        : statusOf(
            false,
            false,
            cube.explorable,
            cube.readinessNote,
            'tracked-preview',
            `${String(cube.compiledCount)}/${String(cube.cardCount)} Compiled`,
          ),
      provenance: {
        source: `${cube.origin} · ${cube.creator}`,
        ...(cube.sourceUrl === undefined ? {} : { sourceUrl: cube.sourceUrl }),
        date: cube.revisionDate,
        rulesNote: `${String(cube.packRules.seats)} seats × ${String(cube.packRules.rounds)}×${String(cube.packRules.packSize)} packs · ${String(cube.cardCount)}-card singleton pool`,
        formatLabel: cube.shortName,
      },
      cubeMeta: {
        cubeId: cube.id,
        powerLevel: cube.powerLevel,
        origin: cube.origin,
        setsIncluded: cube.setsIncluded,
        explorable: cube.explorable,
        expectedBuild: cube.expectedBuild,
        archetypes: cube.archetypes,
      },
      contents: {
        kind: 'pool',
        summary: cube.blurb,
        breakdown: [
          { label: 'Cube size', count: cube.cardCount },
          { label: 'Compiled natively', count: cube.compiledCount },
          { label: 'Pack size', count: cube.packRules.packSize },
        ],
        sampleCards: cube.archetypes.flatMap((arch) => arch.payoffs).slice(0, 8),
      },
      launch: cubePlayable
        ? isLegacy && !snapshot.nativeOnly && snapshot.hasLegacyCube
          ? { kind: 'cube-draft', cubeId: cube.id }
          : { kind: 'native-cube-draft', cubeId: cube.id }
        : {
            kind: 'unavailable',
            reason: cube.readinessNote,
          },
    });
  }

  return entries;
}

export function buildTrackedModernEntries(hasHistoricalBundle = false): readonly PlayLibraryEntry[] {
  const entries: PlayLibraryEntry[] = [
    {
      id: 'tracked:ltr',
      title: 'The Lord of the Rings: Tales of Middle-earth (LTR)',
      subtitle: 'Modern Universes Beyond · Ring-tempts-you Limited & Constructed',
      blurb: 'Tracked upcoming release: Amass Orcs, Food tokens, and The Ring Tempts You mechanics.',
      featuredClassic: false,
      shelf: 'limited',
      format: 'Limited',
      styles: ['Limited', 'Midrange'],
      era: 'Recent & Upcoming',
      mode: 'Draft',
      formatCode: 'LTR',
      colors: ['W', 'U', 'B', 'R', 'G'],
      engine: 'kernel',
      lanSupported: false,
      lanReason: 'Tracked release is not bundled yet.',
      status: statusOf(
        false,
        false,
        false,
        'The Lord of the Rings (LTR) is tracked for upcoming release and is not bundled on this device.',
        'tracked-preview',
        'Tracked · Not Bundled',
      ),
      provenance: {
        source: 'Tracked Upcoming Catalog · LTR',
        date: '2023-06-23',
        rulesNote: 'Tracked preview · Not yet compiled or bundled on device',
        formatLabel: 'The Lord of the Rings: Tales of Middle-earth',
      },
      contents: {
        kind: 'booster',
        packCount: 3,
        cardsPerPack: 15,
        slots: STANDARD_15_SLOTS,
        notes: 'Tracked draft booster recipe; native compilation and qualification pending.',
      },
      launch: {
        kind: 'unavailable',
        reason: 'The Lord of the Rings (LTR) is Tracked · Not Bundled on this device.',
      },
    },
    {
      id: 'tracked:fin',
      title: 'Final Fantasy (FIN)',
      subtitle: 'Universes Beyond · Tracked Limited & Constructed',
      blurb:
        'Tracked upcoming Universes Beyond set bringing iconic summons, job equipment, and saga chapters.',
      featuredClassic: false,
      shelf: 'limited',
      format: 'Limited',
      styles: ['Limited', 'Combo'],
      era: 'Recent & Upcoming',
      mode: 'Draft',
      formatCode: 'FIN',
      colors: ['W', 'U', 'B', 'R', 'G'],
      engine: 'kernel',
      lanSupported: false,
      lanReason: 'Tracked release is not bundled yet.',
      status: statusOf(
        false,
        false,
        false,
        'Final Fantasy (FIN) is tracked for upcoming release and is not bundled on this device.',
        'tracked-preview',
        'Tracked · Not Bundled',
      ),
      provenance: {
        source: 'Tracked Upcoming Catalog · FIN',
        date: '2025-06-13',
        rulesNote: 'Tracked preview · Not yet compiled or bundled on device',
        formatLabel: 'Final Fantasy',
      },
      contents: {
        kind: 'booster',
        packCount: 3,
        cardsPerPack: 14,
        slots: [
          { slot: 'Rare / Mythic', count: 1 },
          { slot: 'Uncommon', count: 3 },
          { slot: 'Common', count: 10 },
        ],
        notes: 'Tracked Play Booster preview; native compilation and bundle pending.',
      },
      launch: {
        kind: 'unavailable',
        reason: 'Final Fantasy (FIN) is Tracked · Not Bundled on this device.',
      },
    },
    {
      id: 'tracked:reality-fracture',
      title: 'Reality Fracture',
      subtitle: 'Upcoming Premier Set · Tracked Preview',
      blurb:
        'Upcoming set tracked in the release pipeline ahead of catalog ingestion and native qualification.',
      featuredClassic: false,
      shelf: 'limited',
      format: 'Limited',
      styles: ['Limited'],
      era: 'Recent & Upcoming',
      mode: 'Draft',
      formatCode: 'RFR',
      colors: ['W', 'U', 'B', 'R', 'G'],
      engine: 'kernel',
      lanSupported: false,
      lanReason: 'Upcoming tracked preview.',
      status: statusOf(
        false,
        false,
        false,
        'Reality Fracture is a tracked upcoming release and is not bundled on this device.',
        'tracked-preview',
        'Tracked · Not Bundled',
      ),
      provenance: {
        source: 'Tracked Upcoming Roadmap',
        rulesNote: 'Tracked preview · Not yet bundled on device',
        formatLabel: 'Reality Fracture',
      },
      contents: {
        kind: 'pool',
        summary: 'Upcoming premier Limited & Constructed release tracked in the catalog.',
        breakdown: [
          { label: 'Booster pack size', count: 14 },
          { label: 'Draft packs', count: 3 },
        ],
      },
      launch: {
        kind: 'unavailable',
        reason: 'Reality Fracture is Tracked · Not Bundled on this device.',
      },
    },
  ];

  if (!hasHistoricalBundle) {
    entries.push({
      id: 'tracked:worlds-xxvi-2020',
      title: 'Worlds XXVI 2020',
      subtitle: 'World Championship Standard Showcase · Tracked Matchups',
      blurb:
        'Historic 2020 World Championship Constructed decks tracked for future native compilation and parity.',
      featuredClassic: false,
      shelf: 'standard-historical',
      format: 'Standard (Historical)',
      styles: ['Aggro', 'Control', 'Combo', 'Ramp'],
      era: 'Recent & Upcoming',
      legalSets: ['GRN', 'RNA', 'WAR', 'M20', 'ELD', 'THB'],
      year: 2020,
      tournamentName: 'Magic World Championship XXVI',
      mode: 'Constructed',
      formatCode: 'WC20',
      colors: ['W', 'U', 'B', 'R', 'G'],
      engine: 'kernel',
      lanSupported: false,
      lanReason: 'Tracked historical championship collection is not bundled yet.',
      status: statusOf(
        false,
        false,
        false,
        'Worlds XXVI 2020 is tracked in the historical collection catalog and is not bundled on this device.',
        'tracked-preview',
        'Tracked · Not Bundled',
      ),
      provenance: {
        source: 'Tracked Championship Collection · Worlds XXVI',
        date: '2020-02-14',
        rulesNote: '60-card Constructed + 15-card sideboard · Tracked preview',
        formatLabel: 'Worlds XXVI 2020 Standard',
      },
      contents: {
        kind: 'pool',
        summary:
          '2020 World Championship Standard gauntlet featuring Mono-Red Aggro, Azorius Control, and Temur Reclamation.',
        breakdown: [
          { label: 'Main deck cards', count: 60 },
          { label: 'Sideboard cards', count: 15 },
        ],
      },
      launch: {
        kind: 'unavailable',
        reason: 'Worlds XXVI 2020 is Tracked · Not Bundled on this device.',
      },
    });
  }

  return entries;
}

function savedGameMatchesEntry(entry: PlayLibraryEntry, record: SavedGameRecord): boolean {
  if (!entry.status.playable || entry.resume !== undefined) return false;
  const deck0 = record.setup.decks[0].name;
  const deck1 = record.setup.decks[1].name;
  switch (entry.launch.kind) {
    case 'historical-match':
      if (record.format !== 'constructed' || !record.seed.startsWith(`historical/${entry.launch.cohortId}`)) {
        return false;
      }
      if (entry.id.startsWith('historical-cohort:')) return true;
      if (entry.contents.kind !== 'decklist') return false;
      return (
        (deck0 === entry.contents.deckName && deck1 === entry.contents.opponentDeckName) ||
        (deck1 === entry.contents.deckName && deck0 === entry.contents.opponentDeckName)
      );
    case 'learn-to-play':
      return (
        record.format === 'constructed' && record.seed.startsWith(`learn-to-play/${entry.launch.levelId}`)
      );
    case 'commander-1v1':
      return (
        record.format === 'commander' &&
        entry.contents.kind === 'decklist' &&
        (deck0 === entry.contents.deckName ||
          deck1 === entry.contents.deckName ||
          (entry.contents.deckOptions?.some((opt) => opt.name === deck0 || opt.name === deck1) ?? false))
      );
    case 'momir': {
      if (record.format !== 'momir') return false;
      const isMojhosto = deck0.toLowerCase().includes('mojhosto') || record.seed.includes('mojhosto');
      const isMojho = !isMojhosto && (deck0.toLowerCase().includes('mojho') || record.seed.includes('mojho'));
      if (entry.launch.variant === 'mojhosto') return isMojhosto;
      if (entry.launch.variant === 'mojho') return isMojho;
      return !isMojhosto && !isMojho;
    }
    case 'battle-box':
      return (
        record.format === 'battle-box' &&
        (deck0.includes(entry.title) || record.seed.includes(entry.launch.presetId))
      );
    case 'jumpstart':
      return record.format === 'jumpstart' && entry.id === 'quick:jumpstart';
    case 'precon':
      return (
        record.format === 'constructed' &&
        entry.contents.kind === 'decklist' &&
        (deck0 === entry.contents.deckName || deck1 === entry.contents.deckName)
      );
    default:
      return false;
  }
}

function attachSavedGameResumes(
  entries: readonly PlayLibraryEntry[],
  unfinishedSaved: readonly SavedGameRecord[],
): readonly PlayLibraryEntry[] {
  if (unfinishedSaved.length === 0) return entries;
  const claimedIds = new Set<string>();
  return entries.map((entry) => {
    const match = unfinishedSaved.find(
      (record) => !claimedIds.has(record.id) && savedGameMatchesEntry(entry, record),
    );
    if (match === undefined) return entry;
    claimedIds.add(match.id);
    return {
      ...entry,
      resume: {
        label: 'Resume saved match',
        detail: `Turn ${String(match.turns)} · ${match.setup.decks[0].name} vs ${match.setup.decks[1].name}`,
        target: { kind: 'saved-game', recordId: match.id },
      },
    };
  });
}

export function buildPlayLibraryCatalog(snapshot: PlayLibraryDeviceSnapshot): readonly PlayLibraryEntry[] {
  const hasHistoricalBundle =
    snapshot.compiledHistoricalDecks !== undefined && snapshot.compiledHistoricalDecks !== null;
  const unfinishedSaved = (snapshot.savedGames ?? listSavedGameRecords()).filter(
    (record) => record.status === 'saved' && record.result === null,
  );
  const raw = [
    ...buildLearnToPlayEntries(),
    ...buildHistoricalTournamentEntries(snapshot),
    ...buildClassicLimitedEventEntries(snapshot),
    ...buildLimitedEntries(snapshot),
    ...buildConstructedEntries(snapshot),
    ...buildCustomAndFallbackEntries(snapshot),
    ...buildCommanderEntries(snapshot),
    ...buildQuickModeEntries(snapshot),
    ...buildTrackedModernEntries(hasHistoricalBundle),
  ];
  return attachSavedGameResumes(raw, unfinishedSaved);
}
