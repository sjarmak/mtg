/**
 * The CR 613 parity corpus (mtg-lab #178) and the static-scope cases
 * (mtg-lab #174), each written twice: once as the kernel board, once as the
 * Forge construction steps that build the same board.
 *
 * The kernel half states continuous effects as the records the kernel writes
 * (`state.continuous` is plain data by design), with timestamps after every
 * object's own, and the Forge half reaches the same effects through printed
 * Forge cards whose scripts say so. The two halves are independent: neither
 * reads the other, and the expected value is whatever Forge resolves.
 *
 * The static cases are different on purpose. Their Forge half is not
 * hand-written: it is `transpileCard`'s own output for the same DSL card the
 * kernel half registers, so a wrong `FORGE_STATIC_AFFECTED` row shows up as a
 * board that disagrees.
 */
import type { Card, CardKind, Keyword } from '@mtg/dsl';
import { BASIC_LANDS, colorsFromCost, mana, parseCard } from '@mtg/dsl';
import type { ContinuousEffect, GameState, ObjectFilter, ObjectId, PlayerId } from '@mtg/kernel';
import {
  addCounters,
  characteristicsOf,
  controllerOf,
  lookupObject,
  objectFilter,
  onlyObject,
  powerOf,
  scenario,
  toughnessOf,
  withObjects,
} from '@mtg/kernel';
import { transpileCard } from '../../src/transpile';
import type { ForgeParityObject, ForgeParityOp } from '../../src/layer-parity';

export interface KernelBoard {
  readonly state: GameState;
  /** Corpus ref to kernel object, for every subject the case compares. */
  readonly refs: ReadonlyMap<string, ObjectId>;
}

export interface ParityCase {
  readonly id: string;
  /** What CR 613 rule the case exercises, for the failure message. */
  readonly rule: string;
  /** The refs whose characteristics are compared. */
  readonly subjects: readonly string[];
  readonly forge: readonly ForgeParityOp[];
  readonly kernel: () => KernelBoard;
}

let serial = 0;

function creature(
  name: string,
  power: number,
  toughness: number,
  subtypes: readonly string[],
  keywords: readonly Keyword[] = [],
  abilities: readonly unknown[] = [],
): Card {
  serial += 1;
  const cost = mana({ generic: 1 });
  return parseCard({
    kind: 'creature',
    id: `parity-${String(serial)}`,
    name,
    rarity: 'common',
    set: { code: 'PTY', collectorNumber: serial },
    manaCost: cost,
    colors: colorsFromCost(cost),
    subtypes: [...subtypes],
    keywords: [...keywords],
    abilities: [...abilities],
    power,
    toughness,
  });
}

const FOREST = BASIC_LANDS.find((card) => card.name === 'Forest')!;

/** Each kernel subject is a fresh card, so two refs never share a card object. */
const bears = (): Card => creature('Grizzly Bears', 2, 2, ['Bear']);
const crow = (): Card => creature('Storm Crow', 1, 2, ['Bird'], ['flying']);
const wurm = (): Card => creature('Craw Wurm', 6, 4, ['Wurm']);
/** Printed star/star in Forge; the DSL refuses 0/0, and the 7a CDA overrides any printed value. */
const squadron = (): Card => creature('Battle Squadron', 1, 1, ['Goblin'], ['flying']);

interface Placed {
  readonly ref: string;
  readonly card: Card;
  readonly controller: PlayerId;
}

function board(placed: readonly Placed[]): { state: GameState; refs: Map<string, ObjectId> } {
  const { state } = scenario({
    battlefield: placed.map(({ card, controller }) => ({ card, controller })),
  });
  const refs = new Map<string, ObjectId>();
  placed.forEach(({ ref }, index) => {
    const oid = state.battlefield[index];
    if (oid === undefined) throw new Error(`scenario placed no object for ${ref}`);
    refs.set(ref, oid);
  });
  return { state, refs };
}

function oid(refs: ReadonlyMap<string, ObjectId>, ref: string): ObjectId {
  const found = refs.get(ref);
  if (found === undefined) throw new Error(`unknown kernel ref ${ref}`);
  return found;
}

function withPlusCounters(state: GameState, target: ObjectId, count: number): GameState {
  const object = lookupObject(state.objects, target);
  if (object === undefined) throw new Error(`no object ${target}`);
  return {
    ...state,
    objects: withObjects(state.objects, {
      [target]: { ...object, counters: addCounters(object.counters, 'plusOnePlusOne', count) },
    }),
  };
}

/**
 * Effect timestamps start past every scenario object's, which is the order
 * Forge sees: the permanents are put first and each later step takes the next
 * timestamp.
 */
let effectSerial = 0;
function base(affects: ObjectFilter, ts: number) {
  effectSerial += 1;
  return {
    id: `parity-effect-${String(effectSerial)}`,
    timestamp: 1000 + ts,
    sourceOid: 'parity-source',
    duration: 'permanent' as const,
    affects,
    enabledWhile: null,
  };
}

const setPt = (affects: ObjectFilter, power: number, toughness: number, ts: number): ContinuousEffect => ({
  ...base(affects, ts),
  kind: 'ptSet',
  layer: '7b',
  power,
  toughness,
});
const pump = (affects: ObjectFilter, power: number, toughness: number, ts: number): ContinuousEffect => ({
  ...base(affects, ts),
  kind: 'ptMod',
  layer: '7c',
  power,
  toughness,
});
const switchPt = (affects: ObjectFilter, ts: number): ContinuousEffect => ({
  ...base(affects, ts),
  kind: 'ptSwitch',
  layer: '7e',
});
const retype = (
  affects: ObjectFilter,
  change: { addTypes?: readonly CardKind[]; addSubtypes?: readonly string[]; removeAllSubtypes?: boolean },
  ts: number,
): ContinuousEffect => ({
  ...base(affects, ts),
  kind: 'typeChange',
  layer: '4',
  addTypes: change.addTypes ?? [],
  removeTypes: [],
  addSubtypes: change.addSubtypes ?? [],
  removeAllSubtypes: change.removeAllSubtypes ?? false,
});
const keywords = (
  affects: ObjectFilter,
  change: { add?: readonly Keyword[]; removeAll?: boolean },
  ts: number,
): ContinuousEffect => ({
  ...base(affects, ts),
  kind: 'abilityChange',
  layer: '6',
  addKeywords: change.add ?? [],
  addKeywordAbilities: [],
  removeKeywords: [],
  removeKeywordAbilities: [],
  addAbilities: [],
  prohibitActivation: false,
  removeAll: change.removeAll ?? false,
});
const definePt = (affects: ObjectFilter, count: ObjectFilter, ts: number): ContinuousEffect => ({
  ...base(affects, ts),
  kind: 'ptDefine',
  layer: '7a',
  countOf: { kind: 'battlefield', filter: count },
  powerOffset: 0,
  toughnessOffset: 0,
});
const copies = (affects: ObjectFilter, source: ObjectId, ts: number): ContinuousEffect => ({
  ...base(affects, ts),
  kind: 'copy',
  layer: '1',
  copyOf: source,
});
const control = (affects: ObjectFilter, controller: PlayerId, ts: number): ContinuousEffect => ({
  ...base(affects, ts),
  kind: 'control',
  layer: '2',
  controller,
});

function withEffects(state: GameState, effects: readonly ContinuousEffect[]): GameState {
  return { ...state, continuous: [...state.continuous, ...effects] };
}

const creaturesOf = (controller: PlayerId): ObjectFilter =>
  objectFilter({ cardTypes: ['creature'], controller });
const allCreatures = objectFilter({ cardTypes: ['creature'] });
const forests = objectFilter({ subtypes: ['Forest'] });

/** Humility, in the two layers it writes. */
const humility = (ts: number): readonly ContinuousEffect[] => [
  setPt(allCreatures, 1, 1, ts),
  keywords(allCreatures, { removeAll: true }, ts),
];
/** Sudden Spoiling targeting seat 0: its creatures lose all abilities and are 0/2. */
const spoiling = (ts: number): readonly ContinuousEffect[] => [
  setPt(creaturesOf(0), 0, 2, ts),
  keywords(creaturesOf(0), { removeAll: true }, ts),
];
/** Living Lands. */
const livingLands = (ts: number): readonly ContinuousEffect[] => [
  retype(forests, { addTypes: ['creature'] }, ts),
  setPt(forests, 1, 1, ts),
];

/** Hand-written Forge enchantments for the 613.8c loop; no printed pair makes one this plainly. */
const rewrite = (name: string, from: string, to: string): ForgeParityOp => ({
  op: 'script',
  ref: name,
  seat: 0,
  lines: [
    `Name:${name}`,
    'ManaCost:1',
    'Types:Enchantment',
    `S:Mode$ Continuous | Affected$ Creature.${from} | AddType$ ${to} | RemoveCreatureTypes$ True | Description$ Each ${from} creature is a ${to} instead of its other creature types.`,
  ],
});

export const LAYER_CASES: readonly ParityCase[] = [
  {
    id: 'sublayers-7b-7c-7d-7e',
    rule: 'CR 613.4: set, then modify, then counters, then switch, whatever the timestamps',
    subjects: ['bears'],
    forge: [
      { op: 'put', ref: 'bears', seat: 0, card: 'Grizzly Bears' },
      { op: 'put', ref: 'anthem', seat: 0, card: 'Glorious Anthem' },
      { op: 'counter', ref: 'bears', type: 'P1P1', count: 1 },
      { op: 'cast', seat: 0, card: 'About Face', targets: ['bears'] },
      { op: 'cast', seat: 0, card: 'Giant Growth', targets: ['bears'] },
      { op: 'cast', seat: 1, card: 'Sudden Spoiling', targets: ['seat0'] },
    ],
    kernel: () => {
      const { state, refs } = board([{ ref: 'bears', card: bears(), controller: 0 }]);
      const bear = onlyObject(oid(refs, 'bears'));
      return {
        refs,
        state: withEffects(withPlusCounters(state, oid(refs, 'bears'), 1), [
          pump(creaturesOf(0), 1, 1, 1),
          switchPt(bear, 2),
          pump(bear, 3, 3, 3),
          ...spoiling(4),
        ]),
      };
    },
  },
  {
    id: 'timestamp-7b-later-set-wins',
    rule: 'CR 613.7: inside layer 7b the later set wins (Spoiling after Humility)',
    subjects: ['bears', 'crow'],
    forge: [
      { op: 'put', ref: 'bears', seat: 0, card: 'Grizzly Bears' },
      { op: 'put', ref: 'crow', seat: 0, card: 'Storm Crow' },
      { op: 'put', ref: 'humility', seat: 1, card: 'Humility' },
      { op: 'cast', seat: 1, card: 'Sudden Spoiling', targets: ['seat0'] },
    ],
    kernel: () => {
      const { state, refs } = board([
        { ref: 'bears', card: bears(), controller: 0 },
        { ref: 'crow', card: crow(), controller: 0 },
      ]);
      return { refs, state: withEffects(state, [...humility(1), ...spoiling(2)]) };
    },
  },
  {
    id: 'timestamp-7b-reversed',
    rule: 'CR 613.7: the same two sets in the other order (Humility after Spoiling)',
    subjects: ['bears', 'crow'],
    forge: [
      { op: 'put', ref: 'bears', seat: 0, card: 'Grizzly Bears' },
      { op: 'put', ref: 'crow', seat: 0, card: 'Storm Crow' },
      { op: 'cast', seat: 1, card: 'Sudden Spoiling', targets: ['seat0'] },
      { op: 'put', ref: 'humility', seat: 1, card: 'Humility' },
    ],
    kernel: () => {
      const { state, refs } = board([
        { ref: 'bears', card: bears(), controller: 0 },
        { ref: 'crow', card: crow(), controller: 0 },
      ]);
      return { refs, state: withEffects(state, [...spoiling(1), ...humility(2)]) };
    },
  },
  {
    id: 'timestamp-6-grant-then-remove',
    rule: 'CR 613.7 in layer 6: flying granted, then all abilities removed',
    subjects: ['bears'],
    forge: [
      { op: 'put', ref: 'bears', seat: 0, card: 'Grizzly Bears' },
      { op: 'cast', seat: 0, card: 'Jump', targets: ['bears'] },
      { op: 'cast', seat: 1, card: 'Sudden Spoiling', targets: ['seat0'] },
    ],
    kernel: () => {
      const { state, refs } = board([{ ref: 'bears', card: bears(), controller: 0 }]);
      return {
        refs,
        state: withEffects(state, [
          keywords(onlyObject(oid(refs, 'bears')), { add: ['flying'] }, 1),
          ...spoiling(2),
        ]),
      };
    },
  },
  {
    id: 'timestamp-6-remove-then-grant',
    rule: 'CR 613.7 in layer 6: all abilities removed, then flying granted',
    subjects: ['bears'],
    forge: [
      { op: 'put', ref: 'bears', seat: 0, card: 'Grizzly Bears' },
      { op: 'cast', seat: 1, card: 'Sudden Spoiling', targets: ['seat0'] },
      { op: 'cast', seat: 0, card: 'Jump', targets: ['bears'] },
    ],
    kernel: () => {
      const { state, refs } = board([{ ref: 'bears', card: bears(), controller: 0 }]);
      return {
        refs,
        state: withEffects(state, [
          ...spoiling(1),
          keywords(onlyObject(oid(refs, 'bears')), { add: ['flying'] }, 2),
        ]),
      };
    },
  },
  {
    id: 'dependency-613-8-reorders',
    rule: 'CR 613.8: Living Lands applies before the earlier Xenograft, because it changes what Xenograft applies to',
    subjects: ['forest', 'bears'],
    forge: [
      { op: 'put', ref: 'bears', seat: 0, card: 'Grizzly Bears' },
      { op: 'put', ref: 'forest', seat: 0, card: 'Forest' },
      { op: 'put', ref: 'xenograft', seat: 0, card: 'Xenograft' },
      { op: 'choose', ref: 'xenograft', creatureType: 'Zombie' },
      { op: 'put', ref: 'living', seat: 0, card: 'Living Lands' },
    ],
    kernel: () => {
      const { state, refs } = board([
        { ref: 'bears', card: bears(), controller: 0 },
        { ref: 'forest', card: FOREST, controller: 0 },
      ]);
      return {
        refs,
        state: withEffects(state, [
          retype(creaturesOf(0), { addSubtypes: ['Zombie'] }, 1),
          ...livingLands(2),
        ]),
      };
    },
  },
  {
    id: 'dependency-loop-613-8c',
    rule: 'CR 613.8c: a dependency loop is ignored and the loop applies in timestamp order',
    subjects: ['bears', 'crow'],
    forge: [
      { op: 'put', ref: 'bears', seat: 0, card: 'Grizzly Bears' },
      { op: 'put', ref: 'crow', seat: 0, card: 'Storm Crow' },
      rewrite('Parity Bear Rewrite', 'Bear', 'Bird'),
      rewrite('Parity Bird Rewrite', 'Bird', 'Bear'),
    ],
    kernel: () => {
      const { state, refs } = board([
        { ref: 'bears', card: bears(), controller: 0 },
        { ref: 'crow', card: crow(), controller: 0 },
      ]);
      return {
        refs,
        state: withEffects(state, [
          retype(objectFilter({ subtypes: ['Bear'] }), { addSubtypes: ['Bird'], removeAllSubtypes: true }, 1),
          retype(objectFilter({ subtypes: ['Bird'] }), { addSubtypes: ['Bear'], removeAllSubtypes: true }, 2),
        ]),
      };
    },
  },
  {
    id: 'cda-7a-counts-after-layer-4',
    rule: 'CR 613.4a with 613.1d: a CDA counts creatures as they are after layer 4 animated a land',
    subjects: ['squadron', 'forest'],
    forge: [
      { op: 'put', ref: 'squadron', seat: 0, card: 'Battle Squadron' },
      { op: 'put', ref: 'forest', seat: 0, card: 'Forest' },
      { op: 'put', ref: 'living', seat: 0, card: 'Living Lands' },
    ],
    kernel: () => {
      const { state, refs } = board([
        { ref: 'squadron', card: squadron(), controller: 0 },
        { ref: 'forest', card: FOREST, controller: 0 },
      ]);
      return {
        refs,
        state: withEffects(state, [
          definePt(onlyObject(oid(refs, 'squadron')), creaturesOf(0), 0),
          ...livingLands(1),
        ]),
      };
    },
  },
  {
    id: 'cda-7a-under-a-7b-set',
    rule: 'CR 613.4a-b: a later-sublayer set overrides the CDA whatever the timestamps',
    subjects: ['squadron'],
    forge: [
      { op: 'put', ref: 'squadron', seat: 0, card: 'Battle Squadron' },
      { op: 'put', ref: 'bears', seat: 0, card: 'Grizzly Bears' },
      { op: 'cast', seat: 1, card: 'Sudden Spoiling', targets: ['seat0'] },
    ],
    kernel: () => {
      const { state, refs } = board([
        { ref: 'squadron', card: squadron(), controller: 0 },
        { ref: 'bears', card: bears(), controller: 0 },
      ]);
      return {
        refs,
        state: withEffects(state, [
          definePt(onlyObject(oid(refs, 'squadron')), creaturesOf(0), 0),
          ...spoiling(1),
        ]),
      };
    },
  },
  {
    id: 'copy-layer-1-keeps-counters',
    rule: 'CR 613.2 (layer 1) with 613.4c: a copy takes the copied values and keeps its own counters',
    subjects: ['bears', 'wurm'],
    forge: [
      { op: 'put', ref: 'bears', seat: 0, card: 'Grizzly Bears' },
      { op: 'put', ref: 'wurm', seat: 1, card: 'Craw Wurm' },
      { op: 'counter', ref: 'bears', type: 'P1P1', count: 1 },
      { op: 'cast', seat: 0, card: 'Mirrorweave', targets: ['wurm'] },
    ],
    kernel: () => {
      const { state, refs } = board([
        { ref: 'bears', card: bears(), controller: 0 },
        { ref: 'wurm', card: wurm(), controller: 1 },
      ]);
      return {
        refs,
        state: withEffects(withPlusCounters(state, oid(refs, 'bears'), 1), [
          copies(onlyObject(oid(refs, 'bears')), oid(refs, 'wurm'), 1),
        ]),
      };
    },
  },
  {
    id: 'control-layer-2-before-7c',
    rule: 'CR 613.1b before 613.4c: a stolen creature leaves its old controller’s anthem',
    subjects: ['bears'],
    forge: [
      { op: 'put', ref: 'bears', seat: 0, card: 'Grizzly Bears' },
      { op: 'put', ref: 'anthem', seat: 0, card: 'Glorious Anthem' },
      { op: 'cast', seat: 1, card: 'Act of Treason', targets: ['bears'] },
    ],
    kernel: () => {
      const { state, refs } = board([{ ref: 'bears', card: bears(), controller: 0 }]);
      const bear = onlyObject(oid(refs, 'bears'));
      return {
        refs,
        state: withEffects(state, [
          pump(creaturesOf(0), 1, 1, 1),
          control(bear, 1, 2),
          keywords(bear, { add: ['haste'] }, 2),
        ]),
      };
    },
  },
];

/** One generated lord per scope, bare and narrowed to Bears. */
const SCOPES = ['self', 'creaturesYouControl', 'otherCreaturesYouControl'] as const;

function lord(scope: (typeof SCOPES)[number], subtype: string | null): Card {
  return creature(
    `Parity Lord ${scope} ${subtype ?? 'any'}`,
    1,
    1,
    ['Bear', 'Wizard'],
    [],
    [
      { kind: 'static', scope, subtype, modification: { kind: 'statBonus', power: 1, toughness: 2 } },
      { kind: 'static', scope, subtype, modification: { kind: 'grantKeyword', keyword: 'vigilance' } },
    ],
  );
}

function forgeScript(card: Card): readonly string[] {
  const result = transpileCard(card);
  if (!result.ok) throw new Error(`transpile refused ${card.name}: ${JSON.stringify(result.rejections)}`);
  return result.script.text.split('\n').filter((line) => line.trim().length > 0);
}

export const STATIC_CASES: readonly ParityCase[] = SCOPES.flatMap((scope) =>
  ([null, 'Bear'] as const).flatMap((subtype): readonly ParityCase[] => {
    // The DSL refuses a `self` static narrowed by a subtype; it is not a printed shape.
    if (scope === 'self' && subtype !== null) return [];
    const card = lord(scope, subtype);
    return [
      {
        id: `static-${scope}-${subtype ?? 'any'}`,
        rule: `FORGE_STATIC_AFFECTED[${scope}]${subtype === null ? '' : ` narrowed to ${subtype}`}`,
        subjects: ['lord', 'ownBear', 'ownBird', 'theirBear'],
        forge: [
          { op: 'script', ref: 'lord', seat: 0, lines: forgeScript(card) },
          { op: 'put', ref: 'ownBear', seat: 0, card: 'Grizzly Bears' },
          { op: 'put', ref: 'ownBird', seat: 0, card: 'Storm Crow' },
          { op: 'put', ref: 'theirBear', seat: 1, card: 'Grizzly Bears' },
        ],
        kernel: () => {
          const { state, refs } = board([
            { ref: 'lord', card, controller: 0 },
            { ref: 'ownBear', card: bears(), controller: 0 },
            { ref: 'ownBird', card: crow(), controller: 0 },
            { ref: 'theirBear', card: bears(), controller: 1 },
          ]);
          return { state, refs };
        },
      },
    ];
  }),
);

/** What both engines are compared on: the CR 613 characteristics a layer can move. */
export interface Resolved {
  readonly name: string;
  readonly types: readonly string[];
  readonly subtypes: readonly string[];
  readonly power: number | null;
  readonly toughness: number | null;
  readonly controller: 0 | 1;
  readonly keywords: readonly string[];
}

const sorted = (values: Iterable<string>): readonly string[] => [...values].sort();
/** `first strike` and `firstStrike` are one keyword. */
const keyword = (value: string): string => value.toLowerCase().replace(/[\s_-]/gu, '');

export function kernelResolved(state: GameState, target: ObjectId): Resolved {
  const current = characteristicsOf(state, target);
  const isCreature = current.cardTypes.includes('creature');
  return {
    name: current.name,
    types: sorted([...current.supertypes, ...current.cardTypes].map((word) => word.toLowerCase())),
    subtypes: sorted(current.subtypes),
    power: isCreature ? powerOf(state, target) : null,
    toughness: isCreature ? toughnessOf(state, target) : null,
    controller: controllerOf(state, target),
    keywords: sorted(current.keywords.map(keyword)),
  };
}

export function forgeResolved(object: ForgeParityObject): Resolved {
  const [left = '', right = ''] = object.typeLine.split(/\s+[-—]\s+/u);
  return {
    name: object.name,
    types: sorted(
      left
        .split(/\s+/u)
        .filter(Boolean)
        .map((word) => word.toLowerCase()),
    ),
    subtypes: sorted(right.split(/\s+/u).filter(Boolean)),
    power: object.power,
    toughness: object.toughness,
    controller: object.controller,
    keywords: sorted(object.keywords.map(keyword)),
  };
}
