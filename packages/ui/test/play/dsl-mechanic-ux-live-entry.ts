import { createElement as h, useState } from 'react';
import { basicLand, mana, parseCard } from '@mtg/dsl';
import { choose, humanSeat, pendingDecision, scenario } from '@mtg/kernel';
import type { Choice, GameSession } from '@mtg/kernel';
import { Shell } from '../../src/app/Shell';
import { mount } from '../../src/mount';
import { FullCardView } from '../../src/routes/play/full-view';
import { PlayView } from '../../src/routes/play/PlayView';

const NAMES = ['You', 'Bot'] as const;

const splitFuse = parseCard({
  kind: 'instant',
  id: 'ux-live-split-fuse',
  name: 'Spark // Surge',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 10 },
  manaCost: mana({ generic: 1, R: 1, U: 1 }),
  colors: ['U', 'R'],
  splitSpell: {
    fuse: true,
    faces: [
      {
        kind: 'instant',
        name: 'Spark',
        manaCost: mana({ generic: 1, R: 1 }),
        colors: ['R'],
        effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'targetCreature' } }],
      },
      {
        kind: 'instant',
        name: 'Surge',
        manaCost: mana({ U: 1 }),
        colors: ['U'],
        effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
      },
    ],
  },
});

const aftermath = parseCard({
  kind: 'sorcery',
  id: 'ux-live-aftermath',
  name: 'Cinder // Ash',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 11 },
  manaCost: mana({ generic: 2, R: 1, B: 1 }),
  colors: ['B', 'R'],
  splitSpell: {
    aftermath: true,
    faces: [
      {
        kind: 'sorcery',
        name: 'Cinder',
        manaCost: mana({ generic: 1, R: 1 }),
        colors: ['R'],
        effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'targetPlayer' } }],
      },
      {
        kind: 'sorcery',
        name: 'Ash',
        manaCost: mana({ generic: 1, B: 1 }),
        colors: ['B'],
        effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
      },
    ],
  },
});

const roomCard = parseCard({
  kind: 'enchantment',
  id: 'ux-live-room',
  name: 'Sunlit Study // Moonlit Parlor',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 12 },
  manaCost: mana({ generic: 3, W: 1, U: 1 }),
  colors: ['W', 'U'],
  subtypes: ['Room'],
  splitRoom: {
    faces: [
      {
        kind: 'enchantment',
        name: 'Sunlit Study',
        manaCost: mana({ generic: 1, W: 1 }),
        colors: ['W'],
        subtypes: ['Room'],
        abilities: [
          {
            kind: 'triggered',
            condition: 'selfEnters',
            effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
          },
        ],
      },
      {
        kind: 'enchantment',
        name: 'Moonlit Parlor',
        manaCost: mana({ generic: 2, U: 1 }),
        colors: ['U'],
        subtypes: ['Room'],
        abilities: [
          {
            kind: 'triggered',
            condition: 'selfEnters',
            effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
          },
        ],
      },
    ],
  },
});

const dfcEnchantment = parseCard({
  kind: 'enchantment',
  id: 'ux-live-dfc-ench',
  name: 'Lantern Oath',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 20 },
  manaCost: mana({ generic: 1, W: 1 }),
  colors: ['W'],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: mana({ generic: 2 }) },
      effects: [{ kind: 'transformSelf', printedSourceReference: 'thisEnchantment' }],
    },
  ],
  backFace: {
    kind: 'creature',
    name: 'Lantern Avatar',
    colors: ['W'],
    subtypes: ['Spirit'],
    power: 4,
    toughness: 4,
    keywords: ['flying'],
  },
});

const adventurer = parseCard({
  kind: 'creature',
  id: 'ux-live-adv',
  name: 'Tidewalker Scholar',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 22 },
  manaCost: mana({ generic: 2, U: 1 }),
  colors: ['U'],
  subtypes: ['Merfolk', 'Wizard'],
  power: 2,
  toughness: 3,
  adventure: {
    name: 'Chart the Shallows',
    kind: 'instant',
    manaCost: mana({ generic: 1, U: 1 }),
    colors: ['U'],
    effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
  },
});

const entwineCard = parseCard({
  kind: 'sorcery',
  id: 'ux-live-entwine',
  name: 'Dual Verdict',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 30 },
  manaCost: mana({ generic: 1, W: 1 }),
  colors: ['W'],
  modes: [
    { effects: [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }] },
    { effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }] },
  ],
  entwine: { cost: mana({ generic: 2 }) },
});

const phyrexianSpell = parseCard({
  kind: 'sorcery',
  id: 'ux-live-phyrexian',
  name: 'Iron Tithe',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 37 },
  manaCost: mana({ generic: 1, C: 1, phyrexian: { W: 1, B: 1 } }),
  colors: ['W', 'B'],
  effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
});

const sagaCard = parseCard({
  kind: 'enchantment',
  id: 'ux-live-saga',
  name: 'Ballad of the Tide',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 40 },
  manaCost: mana({ generic: 1, U: 1 }),
  colors: ['U'],
  subtypes: ['Saga'],
  abilities: [
    {
      kind: 'triggered',
      condition: 'structured',
      event: { kind: 'chapter', chapters: [1] },
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    },
    {
      kind: 'triggered',
      condition: 'structured',
      event: { kind: 'chapter', chapters: [2] },
      effects: [{ kind: 'scry', count: 2 }],
    },
    {
      kind: 'triggered',
      condition: 'structured',
      event: { kind: 'chapter', chapters: [3] },
      effects: [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }],
    },
  ],
});

const oppBear = parseCard({
  kind: 'creature',
  id: 'ux-live-bear',
  name: 'Briarhorn Charger',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 2 },
  manaCost: mana({ generic: 1, G: 1 }),
  colors: ['G'],
  subtypes: ['Beast'],
  power: 2,
  toughness: 2,
});

const colorlessLand = parseCard({
  kind: 'land',
  id: 'ux-live-wastes',
  name: 'Cinder Wastes',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 5 },
  producesMana: ['C'],
});

function buildSession(): GameSession {
  const built = scenario({
    seed: 'ux/dsl-mechanic-parity',
    battlefield: [
      { card: sagaCard, controller: 0, lore: 2 },
      { card: dfcEnchantment, controller: 0 },
      { card: oppBear, controller: 1 },
      { card: basicLand('Plains', 'TST', 1), controller: 0 },
      { card: basicLand('Plains', 'TST', 1), controller: 0 },
      { card: basicLand('Island', 'TST', 2), controller: 0 },
      { card: basicLand('Island', 'TST', 2), controller: 0 },
      { card: basicLand('Mountain', 'TST', 3), controller: 0 },
      { card: basicLand('Swamp', 'TST', 4), controller: 0 },
      { card: colorlessLand, controller: 0 },
    ],
    hands: [[splitFuse, roomCard, adventurer, entwineCard, phyrexianSpell], []],
    graveyards: [[aftermath], []],
    active: 0,
    turn: 3,
  });
  const pending = pendingDecision(built.state);
  return {
    seats: [humanSeat('You'), humanSeat('Bot')],
    state: built.state,
    events: built.events,
    result: null,
    pending,
    choices: [],
    decisions: 0,
    beat: null,
    committed: null,
  };
}

function LiveTable() {
  const [session, setSession] = useState<GameSession>(buildSession);
  return h(Shell, {
    mode: 'play',
    sub: 'battle-box',
    onSelectMode: () => undefined,
    title: 'MTG Lab',
    children: h(PlayView, {
      session,
      viewer: 0,
      names: NAMES,
      onChoose: (choice: Choice) => {
        setSession((prev) => choose(prev, choice));
      },
    }),
  });
}

function LiveFullView(props: { readonly phone: boolean }) {
  const inspectedCards = [
    { key: 'fv-dfc', card: dfcEnchantment, art: null },
    { key: 'fv-split', card: splitFuse, art: null },
    { key: 'fv-room', card: roomCard, art: null },
    { key: 'fv-adv', card: adventurer, art: null },
    { key: 'fv-saga', card: sagaCard, art: null, lore: 2 },
    { key: 'fv-phy', card: phyrexianSpell, art: null },
  ];
  return h(
    'div',
    { className: 'mtg-ux-fullview-harness' },
    ...inspectedCards.map((card) =>
      h(FullCardView, {
        key: card.key,
        card,
        onClose: () => undefined,
        phone: props.phone,
      }),
    ),
  );
}

const params = new URLSearchParams(
  (globalThis as { readonly location?: { readonly search?: string } }).location?.search ?? '',
);
const view = params.get('view') ?? 'table';
const phone = params.get('phone') === '1';

mount('root', view === 'fullview' ? h(LiveFullView, { phone }) : h(LiveTable));
