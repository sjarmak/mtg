/**
 * Builds the browsable Play Library catalog from staged on-device inventory
 * paired with documented historical Standard & Modern tournament cohorts,
 * 30 Set Theme Constructed formats, 20 qualified Limited sets, Commander,
 * Momir/MoJho/MoJhoSto, Battle Box, and Quick Modes.
 */
import type { Color } from '@mtg/dsl';
import { BEN_STARK_BATTLE_BOX_STEM, TAPROOM_BATTLE_BOX_STEM } from '../../lab/battle-box';
import { COMPILED_MOMIR_STEM } from '../../lab/compiled-momir';
import type { MomirVariant } from '../../lab/compiled-momir';
import {
  historicalDeckDisplayName,
  isHistoricalCohortPlayable,
  isHistoricalDeckPlayable,
  type CompiledHistoricalCohort,
  type CompiledHistoricalDeck,
} from '../../lab/historical-decks';
import type { StagedSetRow } from '../../lab/set-index';
import { listNativeMatches } from '../printed/native-saved-decks';
import { draftResumeNote } from '../draft/DraftChooser';
import { resumeNote } from './SealedChooser';
import {
  cardSlotsFromDslCards,
  type PlayLibraryBoosterSlot,
  type PlayLibraryDeckOption,
  type PlayLibraryDeviceSnapshot,
  type PlayLibraryEntry,
  type PlayLibraryEra,
  type PlayLibraryMissingCardSummary,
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
  readonly formatCode: string;
  readonly primaryDeckId: string;
  readonly opponentDeckId: string;
  readonly eventIdFilter?: string;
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
      'Lee Shi Tian’s Jeskai Ascendancy combo engine tests Ivan Floch’s Pearl Lake Ancient UB Control in the 2014 Pro Tour Top 8.',
    featuredClassic: true,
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
      'Brad Nelson’s Junk Midrange races Valentin Mackl’s Geist of Saint Traft Bant Hexproof in the 2013 ISD–RTR semifinals.',
    featuredClassic: true,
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
    formatCode: 'NPH ST',
    primaryDeckId: 'nph-jun-2011-212694',
    opponentDeckId: 'nph-jun-2011-212699',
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
    lower.includes('fauna')
  ) {
    return 'Combo';
  }
  if (lower.includes('tron') || lower.includes('ramp') || lower.includes('big red')) return 'Ramp';
  if (
    lower.includes('control') ||
    lower.includes('caw') ||
    lower.includes('blade') ||
    lower.includes('tezz') ||
    lower.includes('moon')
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
    lower.includes('eldrazi')
  ) {
    return 'Aggro';
  }
  return 'Midrange';
}

function cohortEra(cohort: CompiledHistoricalCohort): PlayLibraryEra {
  if (cohort.format === 'modern') return 'Modern 2012–2016';
  switch (cohort.id) {
    case 'caw-blade-2011':
      return '2011 Caw-Blade';
    case 'gp-miami-2013':
      return '2013 ISD–RTR';
    case 'pt-ktk-2014':
      return '2014 THS–KTK';
    case 'worlds-xxvi-2020':
      return 'Recent & Upcoming';
    default:
      return '2011–2017 Classics';
  }
}

function cohortFormatCode(cohort: CompiledHistoricalCohort): string {
  switch (cohort.id) {
    case 'caw-blade-2011':
      return '2011 ST';
    case 'gp-miami-2013':
      return 'GP MIA';
    case 'pt-ktk-2014':
      return 'PT KTK';
    case 'worlds-xxvi-2020':
      return 'WC20';
    case 'pt-rtr-2012-modern':
      return 'PT RTR';
    case 'pt-bng-2014-modern':
      return 'PT BNG';
    case 'pt-frf-2015-modern':
      return 'PT FRF';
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
    const styles = [
      ...new Set([inferStyleFromArchetype(primary.archetype), inferStyleFromArchetype(opponent.archetype)]),
    ];
    const colors = [...new Set([...primary.colors, ...opponent.colors])];
    const deckOptions = selectableDecks.map(toHistoricalDeckOption);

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
        rulesNote: `${cohort.banlistNotes} · 60+15 documented lists · Game 1 (Bo1) offline launch`,
        formatLabel: format,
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
        const colors = [...new Set([...first.colors, ...second.colors])];
        entries.push({
          id: `historical-cohort:${cohort.id}`,
          title: cohort.name,
          subtitle: `${String(playableDecks.length)}/${String(cohort.totalDecks)} complete 60+15 tournament lists · ${cohort.eraLabel}`,
          eventLabel: `${cohort.eraLabel} · ${cohort.eventDate}`,
          blurb: `${cohort.banlistNotes} Browse and pit any two qualified ${cohort.name} lists against each other offline.`,
          featuredClassic: !curatedCohortIds.has(cohort.id),
          shelf,
          format,
          styles: styles.length > 0 ? styles : ['Midrange'],
          era,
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
            rulesNote: `${cohort.banlistNotes} · 60+15 lists · Bo1 verified, Bo3 sideboarding pending`,
            formatLabel: format,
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
    const latestMatch = matches[0];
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
        rulesNote: 'Game 1 only; no sideboarding · 60-card Set Theme Constructed · 20 starting life',
        formatLabel: `${spec.name} Set Theme Decks`,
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

function buildLimitedEntries(snapshot: PlayLibraryDeviceSnapshot): readonly PlayLibraryEntry[] {
  const entries: PlayLibraryEntry[] = [];
  const draftSession = snapshot.draftSession ?? null;
  const sealedSession = snapshot.sealedSession ?? null;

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

    const hasDraftResume =
      nativeDraft && draftSession !== null && row !== undefined && draftSession.packIds.length > 0;
    const draftResume =
      hasDraftResume && draftSession !== null
        ? {
            label: 'Resume saved draft',
            detail: draftResumeNote(draftSession.picks.length, 42),
            target: { kind: 'draft-session' as const, sourceStem: draftSourceStem },
          }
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
    const hasSealedResume = nativeSealed && sealedSession !== null && row !== undefined;
    const sealedResume =
      hasSealedResume && sealedSession !== null
        ? {
            label: 'Resume sealed pool',
            detail: resumeNote(
              sealedSession.poolIds.length > 0 ? sealedSession.poolIds.length : 84,
              sealedSession.chosen.length,
            ),
            target: { kind: 'sealed-session' as const, sourceStem: sealedSourceStem },
          }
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

  for (const row of customRows) {
    const code = row.code ?? row.stem.toUpperCase();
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
      launch: { kind: 'sealed', sourceStem: row.stem },
    });
  }

  if (customRows.length === 0 && (snapshot.fallbackCards?.length ?? 0) > 0) {
    const label = snapshot.fallbackSetName ?? 'Staged Set';
    const code = snapshot.fallbackSetCode ?? 'SET';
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
    const altIds = deckA.alternativeCommanders.map((card) => card.id);
    const colors = deckA.commander.colors;
    entries.push({
      id: `commander:local:${deckA.id}`,
      title: `${deckA.name} vs ${deckB.name}`,
      subtitle: `${deckA.commander.name} · 1v1 Commander`,
      blurb: `Pilot ${deckA.commander.name} in 100-card singleton Commander against ${deckB.commander.name}.`,
      featuredClassic: false,
      shelf: 'commander',
      format: 'Commander',
      styles: ['Midrange', 'Ramp'],
      era: 'Commander',
      mode: 'Commander 1v1',
      formatCode: table.setCode,
      colors,
      engine: 'kernel',
      lanSupported: false,
      lanReason: 'On-device 1v1 Commander vs bot.',
      status: statusOf(true, true, true, ''),
      provenance: {
        source: `Local Commander Bundle · ${table.setCode}`,
        rulesNote: '1v1 · 4-player pod pending · 40 starting life · Command zone',
        formatLabel: 'Commander 1v1',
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
      title: 'Local Commander 1v1 Precons',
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
        'Local Commander deck table is not bundled on this device.',
        'qualified-not-bundled',
        'Qualified · Not Bundled',
      ),
      provenance: {
        source: 'Local Commander Table',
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
        reason: 'Local Commander deck table is not bundled on this device.',
      },
    });
  }

  const scd = snapshot.printedFormats.find((row) => row.id === 'scd');
  const scdPlayable =
    !snapshot.nativeOnly && scd !== undefined && scd.availability.play.status !== 'unavailable';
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
    mode: 'Commander 1v1',
    formatCode: 'SCD',
    colors: ['W', 'U', 'B', 'R', 'G'],
    engine: 'forge',
    lanSupported: scdPlayable && snapshot.lanAvailable,
    ...(scdPlayable
      ? snapshot.lanAvailable
        ? {}
        : { lanReason: 'LAN server is not wired on this page.' }
      : { lanReason: 'Requires Forge Commander backend.' }),
    status: scdPlayable
      ? statusOf(true, true, true, '')
      : statusOf(
          false,
          true,
          scd !== undefined,
          snapshot.nativeOnly
            ? 'Starter Commander Decks require the Forge backend (unavailable in native-only mode).'
            : 'Starter Commander Decks are not staged on this device.',
          'qualified-not-bundled',
          'Qualified · Not Bundled',
        ),
    provenance: {
      source: 'Printed Constructed · SCD',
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
      deckOptions: [
        { id: 'first-flight', name: 'First Flight', style: 'Control', colors: ['W', 'U'] },
        { id: 'grave-danger', name: 'Grave Danger', style: 'Midrange', colors: ['U', 'B'] },
        { id: 'chaos-incarnate', name: 'Chaos Incarnate', style: 'Aggro', colors: ['B', 'R'] },
        { id: 'draconic-destruction', name: 'Draconic Destruction', style: 'Ramp', colors: ['R', 'G'] },
        { id: 'token-triumph', name: 'Token Triumph', style: 'Midrange', colors: ['G', 'W'] },
      ],
    },
    launch: scdPlayable
      ? {
          kind: 'printed-commander',
          sourceStem: 'printed:scd',
          deckId: 'first-flight',
          opponentDeckId: 'draconic-destruction',
        }
      : {
          kind: 'unavailable',
          reason: snapshot.nativeOnly
            ? 'Starter Commander Decks require Forge and are unavailable in native-only mode.'
            : 'Starter Commander Decks are not staged on this device.',
        },
  });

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

  // Legacy Cube (tracked / playable when staged and not nativeOnly)
  const cubePlayable = !snapshot.nativeOnly && snapshot.hasLegacyCube;
  entries.push({
    id: 'limited:legacy-cube',
    title: 'MTGO Legacy Cube',
    subtitle: '600-card singleton Legacy Cube draft',
    blurb: 'Iconic Legacy staples, power synergies, and 3-pack cube drafting against Forge bots.',
    featuredClassic: false,
    shelf: 'limited',
    format: 'Limited',
    styles: ['Limited', 'Combo'],
    era: 'Classic',
    mode: 'Draft',
    formatCode: 'CUBE',
    colors: ['W', 'U', 'B', 'R', 'G'],
    engine: 'forge',
    lanSupported: cubePlayable && snapshot.lanAvailable,
    status: cubePlayable
      ? statusOf(true, true, true, '')
      : statusOf(
          false,
          true,
          snapshot.hasLegacyCube,
          snapshot.nativeOnly
            ? 'MTGO Legacy Cube requires Forge and is tracked in native-only builds.'
            : 'MTGO Legacy Cube catalog is not staged on this device.',
          'tracked-preview',
          'Tracked Preview',
        ),
    provenance: {
      source: 'MTGO Legacy Cube (2021)',
      date: '2021-08-01',
      rulesNote: '3 × 15-card cube packs · 600-card singleton pool',
      formatLabel: 'MTGO Legacy Cube',
    },
    contents: {
      kind: 'pool',
      summary: '600-card singleton Legacy Cube across all five colors, multicolor, artifacts, and lands.',
      breakdown: [
        { label: 'Cube size', count: 600 },
        { label: 'Pack size', count: 15 },
      ],
    },
    launch: cubePlayable
      ? { kind: 'cube-draft' }
      : {
          kind: 'unavailable',
          reason: snapshot.nativeOnly
            ? 'MTGO Legacy Cube requires Forge and is unavailable in native-only mode.'
            : 'MTGO Legacy Cube is not staged on this device.',
        },
  });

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

export function buildPlayLibraryCatalog(snapshot: PlayLibraryDeviceSnapshot): readonly PlayLibraryEntry[] {
  const hasHistoricalBundle =
    snapshot.compiledHistoricalDecks !== undefined && snapshot.compiledHistoricalDecks !== null;
  return [
    ...buildHistoricalTournamentEntries(snapshot),
    ...buildLimitedEntries(snapshot),
    ...buildConstructedEntries(snapshot),
    ...buildCustomAndFallbackEntries(snapshot),
    ...buildCommanderEntries(snapshot),
    ...buildQuickModeEntries(snapshot),
    ...buildTrackedModernEntries(hasHistoricalBundle),
  ];
}
