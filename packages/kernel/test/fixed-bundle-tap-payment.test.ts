import { describe, expect, it } from 'vitest';
import type { AbilityInput, Card, ManaCostInput } from '@mtg/dsl';
import { mana, parseCard, TokenSpecSchema, tokenCard } from '@mtg/dsl';
import type { Action, GameState } from '@mtg/kernel';
import {
  availableMana,
  canPay,
  eventsOfType,
  legalActions,
  lookupObject,
  pendingDecision,
  planPayment,
  playerOf,
  producibleColors,
  reduce,
  scenario,
} from '@mtg/kernel';
import { artifact, creature, FOREST, ISLAND, PLAINS, SWAMP } from './cards';
import { oidOf } from './helpers';

function fixedBundleLand(name: string, produces: readonly ('W' | 'U' | 'B' | 'R' | 'G' | 'C')[]): Card {
  return parseCard({
    id: name.toLowerCase().replaceAll(' ', '-'),
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 900 },
    colors: [],
    kind: 'land',
    producesMana: [],
    entryReplacement: { kind: 'entersTapped' },
    abilities: [
      {
        kind: 'activated',
        cost: { mana: { generic: 0 }, tapSelf: true },
        effects: [{ kind: 'addMana', produces: [...produces], amount: 1, distribution: 'fixed' }],
      },
    ],
  });
}

function bounceLand(
  name: string,
  first: 'W' | 'U' | 'B' | 'R' | 'G',
  second: 'W' | 'U' | 'B' | 'R' | 'G',
): Card {
  return fixedBundleLand(name, [first, second]);
}

const SANCTUARY = bounceLand('Test Sanctuary', 'G', 'W');
const AZORIUS_SIGNET = artifact('Test Azorius Signet', { generic: 2 }, [
  {
    kind: 'activated',
    cost: { mana: { generic: 1 }, tapSelf: true },
    effects: [{ kind: 'addMana', produces: ['W', 'U'], amount: 1, distribution: 'fixed' }],
  },
]);
const DIMIR_SIGNET = artifact('Test Rock', { generic: 2 }, [
  {
    kind: 'activated',
    cost: { mana: { generic: 1 }, tapSelf: true },
    effects: [{ kind: 'addMana', produces: ['U', 'B'], amount: 1, distribution: 'fixed' }],
  },
]);
const TWO_COLOR = creature('Test Selesnya Two-Drop', 2, 2, { cost: { G: 1, W: 1 } });
const EMPTY_POOL = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };

type CastAction = Extract<Action, { type: 'castSpell' }>;

function castsOffered(state: GameState): readonly CastAction[] {
  return (pendingDecision(state)?.options ?? []).filter(
    (option): option is CastAction => option.type === 'castSpell',
  );
}

function castSpellWithCost(
  battlefield: readonly { readonly card: Card; readonly controller: 0 | 1; readonly token?: boolean }[],
  cost: ManaCostInput,
): ReturnType<typeof reduce> {
  const spell = creature('Test Selesnya Two-Drop', 2, 2, { cost });
  const start = scenario({
    battlefield: [...battlefield],
    hands: [[spell], []],
  }).state;
  const casts = castsOffered(start);
  expect(casts).toHaveLength(1);
  return reduce(start, casts[0]!);
}

describe('a tap-only fixed bundle is planned as a source (#466)', () => {
  it('pays {G}{W} off one bounce land with one tap, and the cast is offered', () => {
    const start = scenario({
      battlefield: [{ card: SANCTUARY, controller: 0 }],
      hands: [[TWO_COLOR], []],
    }).state;
    const land = oidOf(start, 'Test Sanctuary');

    expect(canPay(start, 0, mana({ G: 1, W: 1 }))).toBe(true);
    expect(availableMana(start, 0)).toBe(2);
    expect(planPayment(start, 0, mana({ G: 1, W: 1 }))?.taps).toEqual([land]);
    const casts = castsOffered(start);
    expect(casts.map((option) => option.oid)).toEqual(playerOf(start, 0).hand);

    const cast = reduce(start, casts[0]!);
    expect(cast.state.stack.map((entry) => entry.oid)).toContain(playerOf(start, 0).hand[0]);
    expect(lookupObject(cast.state.objects, land)?.tapped).toBe(true);
    expect(playerOf(cast.state, 0).pool).toEqual(EMPTY_POOL);
    const produced = eventsOfType(cast.events, 'manaProduced').filter((event) => event.sourceOid === land);
    expect(produced.map((event) => [event.color, event.amount])).toEqual([
      ['G', 1],
      ['W', 1],
    ]);
    expect(eventsOfType(cast.events, 'manaPaid').map((event) => event.cost.generic)).toEqual([0]);
  });

  it('agrees with the explicit mana action about what the land adds', () => {
    const start = scenario({ battlefield: [{ card: SANCTUARY, controller: 0 }] }).state;
    const land = oidOf(start, 'Test Sanctuary');
    const explicit = legalActions(start).filter(
      (action) => action.type === 'activateManaAbility' && action.oid === land,
    );
    expect(explicit).toHaveLength(1);

    const tapped = reduce(start, explicit[0]!);
    expect(playerOf(tapped.state, 0).pool).toEqual({ ...EMPTY_POOL, G: 1, W: 1 });
    expect(canPay(tapped.state, 0, mana({ G: 1, W: 1 }))).toBe(true);
    expect(canPay(start, 0, mana({ G: 1, W: 1 }))).toBe(canPay(tapped.state, 0, mana({ G: 1, W: 1 })));
  });

  it('does not convert the bundle: {G}{G} and a pip it lacks stay unpayable', () => {
    const start = scenario({ battlefield: [{ card: SANCTUARY, controller: 0 }] }).state;

    expect(canPay(start, 0, mana({ G: 2 }))).toBe(false);
    expect(canPay(start, 0, mana({ W: 2 }))).toBe(false);
    expect(canPay(start, 0, mana({ U: 1 }))).toBe(false);
    expect(canPay(start, 0, mana({ generic: 1, U: 1 }))).toBe(false);
    expect(planPayment(start, 0, mana({ G: 2 }))).toBeNull();
  });

  it('charges one tap for two mana, never two: a three-mana cost needs a second source', () => {
    const alone = scenario({ battlefield: [{ card: SANCTUARY, controller: 0 }] }).state;
    expect(canPay(alone, 0, mana({ generic: 1, G: 1, W: 1 }))).toBe(false);

    const withForest = scenario({
      battlefield: [
        { card: SANCTUARY, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
    }).state;
    const plan = planPayment(withForest, 0, mana({ generic: 1, G: 1, W: 1 }));
    expect(plan?.taps).toHaveLength(2);
    expect(new Set(plan?.taps).size).toBe(2);
    expect(canPay(withForest, 0, mana({ G: 2, W: 1 }))).toBe(true);
    expect(canPay(withForest, 0, mana({ G: 1, W: 2 }))).toBe(false);
  });

  it('pays a one-pip cost off the bundle and leaves the excess pip in the pool', () => {
    const start = scenario({
      battlefield: [{ card: SANCTUARY, controller: 0 }],
      hands: [[creature('Test White One-Drop', 1, 1, { cost: { W: 1 } })], []],
    }).state;

    const cast = reduce(start, castsOffered(start)[0]!);
    expect(playerOf(cast.state, 0).pool).toEqual({ ...EMPTY_POOL, G: 1 });
  });

  it('keeps tapping plain lands when they alone pay', () => {
    const start = scenario({
      battlefield: [
        { card: SANCTUARY, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: PLAINS, controller: 0 },
      ],
    }).state;

    const plan = planPayment(start, 0, mana({ G: 1, W: 1 }));
    expect(plan?.taps).not.toContain(oidOf(start, 'Test Sanctuary'));
    expect(plan).not.toHaveProperty('activations');
  });

  it('uses the bundle for a pip no plain land supplies', () => {
    const start = scenario({
      battlefield: [
        { card: SANCTUARY, controller: 0 },
        { card: ISLAND, controller: 0 },
      ],
    }).state;

    const plan = planPayment(start, 0, mana({ G: 1, U: 1 }));
    expect(plan?.taps).toHaveLength(2);
    expect(canPay(start, 0, mana({ G: 1, U: 1 }))).toBe(true);
    expect(canPay(start, 0, mana({ W: 1, U: 1, B: 1 }))).toBe(false);
  });

  it('cannot tap a bounce land that is already tapped', () => {
    const start = scenario({
      battlefield: [{ card: SANCTUARY, controller: 0, tapped: true }],
    }).state;
    expect(canPay(start, 0, mana({ G: 1, W: 1 }))).toBe(false);
    expect(availableMana(start, 0)).toBe(0);
  });

  it('pays {1}{G}, {2}, and {G} (leaving {W} floating), and rejects {G}{W}{U}', () => {
    const start = scenario({ battlefield: [{ card: SANCTUARY, controller: 0 }] }).state;
    const land = oidOf(start, 'Test Sanctuary');

    expect(canPay(start, 0, mana({ generic: 1, G: 1 }))).toBe(true);
    expect(canPay(start, 0, mana({ generic: 2 }))).toBe(true);
    expect(canPay(start, 0, mana({ G: 1 }))).toBe(true);
    expect(canPay(start, 0, mana({ G: 1, W: 1, U: 1 }))).toBe(false);

    expect(planPayment(start, 0, mana({ generic: 1, G: 1 }))?.taps).toEqual([land]);
    const paidGenericGreen = castSpellWithCost([{ card: SANCTUARY, controller: 0 }], { generic: 1, G: 1 });
    expect(playerOf(paidGenericGreen.state, 0).pool).toEqual(EMPTY_POOL);

    expect(planPayment(start, 0, mana({ generic: 2 }))?.taps).toEqual([land]);
    const paidGenericTwo = castSpellWithCost([{ card: SANCTUARY, controller: 0 }], { generic: 2 });
    expect(playerOf(paidGenericTwo.state, 0).pool).toEqual(EMPTY_POOL);

    expect(planPayment(start, 0, mana({ G: 1 }))?.taps).toEqual([land]);
    const paidSingleGreen = castSpellWithCost([{ card: SANCTUARY, controller: 0 }], { G: 1 });
    expect(playerOf(paidSingleGreen.state, 0).pool).toEqual({ ...EMPTY_POOL, W: 1 });
  });

  it('combines a tap-only fixed bundle with choice mana sources and floating mana', () => {
    const dualLand = parseCard({
      id: 'tst-dual-choice',
      name: 'Test Sanctuary',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 901 },
      colors: [],
      kind: 'land',
      producesMana: ['U', 'B'],
    });
    const withChoice = scenario({
      battlefield: [
        { card: SANCTUARY, controller: 0 },
        { card: dualLand, controller: 0 },
      ],
    }).state;

    expect(canPay(withChoice, 0, mana({ G: 1, W: 1, U: 1 }))).toBe(true);
    expect(canPay(withChoice, 0, mana({ G: 1, W: 1, B: 1 }))).toBe(true);
    expect(canPay(withChoice, 0, mana({ G: 1, W: 1, U: 1, B: 1 }))).toBe(false);
    expect(planPayment(withChoice, 0, mana({ G: 1, W: 1, B: 1 }))?.taps).toHaveLength(2);
    const paidChoice = castSpellWithCost(
      [
        { card: SANCTUARY, controller: 0 },
        { card: dualLand, controller: 0 },
      ],
      { G: 1, W: 1, B: 1 },
    );
    expect(playerOf(paidChoice.state, 0).pool).toEqual(EMPTY_POOL);

    const floatingSetup = scenario({
      battlefield: [
        { card: SANCTUARY, controller: 0 },
        { card: ISLAND, controller: 0 },
      ],
      hands: [[creature('Test Selesnya Two-Drop', 2, 2, { cost: { G: 1, W: 1, U: 1 } })], []],
    }).state;
    const withFloating = reduce(floatingSetup, {
      type: 'activateManaAbility',
      player: 0,
      oid: oidOf(floatingSetup, 'Island'),
      color: 'U',
    }).state;
    expect(playerOf(withFloating, 0).pool).toEqual({ ...EMPTY_POOL, U: 1 });
    expect(canPay(withFloating, 0, mana({ G: 1, W: 1, U: 1 }))).toBe(true);
    expect(canPay(withFloating, 0, mana({ generic: 2, U: 1 }))).toBe(true);
    expect(canPay(withFloating, 0, mana({ G: 2, U: 1 }))).toBe(false);
    expect(planPayment(withFloating, 0, mana({ G: 1, W: 1, U: 1 }))?.taps).toEqual([
      oidOf(withFloating, 'Test Sanctuary'),
    ]);
    const paidFloating = reduce(withFloating, castsOffered(withFloating)[0]!);
    expect(playerOf(paidFloating.state, 0).pool).toEqual(EMPTY_POOL);
  });

  it('scales beyond three tap-only fixed bundles without hitting the priced-activation cap', () => {
    const fourSanctuaries = [
      { card: SANCTUARY, controller: 0 as const },
      { card: SANCTUARY, controller: 0 as const },
      { card: SANCTUARY, controller: 0 as const },
      { card: SANCTUARY, controller: 0 as const },
    ];
    const start = scenario({ battlefield: fourSanctuaries }).state;

    expect(availableMana(start, 0)).toBe(8);
    expect(canPay(start, 0, mana({ generic: 7 }))).toBe(true);
    expect(canPay(start, 0, mana({ generic: 8 }))).toBe(true);
    expect(canPay(start, 0, mana({ G: 4, W: 4 }))).toBe(true);
    expect(canPay(start, 0, mana({ generic: 9 }))).toBe(false);
    expect(canPay(start, 0, mana({ G: 5 }))).toBe(false);

    const plan = planPayment(start, 0, mana({ G: 4, W: 4 }));
    expect(plan?.taps).toHaveLength(4);
    expect(new Set(plan?.taps).size).toBe(4);
    const paid = castSpellWithCost(fourSanctuaries, { G: 4, W: 4 });
    expect(playerOf(paid.state, 0).pool).toEqual(EMPTY_POOL);

    // Four bounce lands plus a Signet pay a 9-mana spell (5 total taps).
    const fourAndSignet = [...fourSanctuaries, { card: DIMIR_SIGNET, controller: 0 as const }];
    const nineManaState = scenario({ battlefield: fourAndSignet }).state;
    expect(availableMana(nineManaState, 0)).toBe(9);
    expect(canPay(nineManaState, 0, mana({ generic: 6, G: 1, U: 1, B: 1 }))).toBe(true);
    expect(canPay(nineManaState, 0, mana({ generic: 7, G: 1, U: 1, B: 1 }))).toBe(false);
    const paidNine = castSpellWithCost(fourAndSignet, { generic: 6, G: 1, U: 1, B: 1 });
    expect(playerOf(paidNine.state, 0).pool).toEqual(EMPTY_POOL);
  });

  it('funds a mana-costed Signet from a tap-only fixed bundle in either battlefield order', () => {
    const signetFirstBoard = [
      { card: DIMIR_SIGNET, controller: 0 as const },
      { card: SANCTUARY, controller: 0 as const },
    ];
    const bundleFirstBoard = [
      { card: SANCTUARY, controller: 0 as const },
      { card: DIMIR_SIGNET, controller: 0 as const },
    ];

    for (const board of [signetFirstBoard, bundleFirstBoard]) {
      const start = scenario({ battlefield: board }).state;
      expect(availableMana(start, 0)).toBe(3);
      expect(canPay(start, 0, mana({ G: 1, U: 1, B: 1 }))).toBe(true);
      expect(canPay(start, 0, mana({ U: 1, B: 1 }))).toBe(true);
      expect(canPay(start, 0, mana({ G: 1, W: 1, U: 1, B: 1 }))).toBe(false);
      expect(planPayment(start, 0, mana({ G: 1, U: 1, B: 1 }))?.taps).toHaveLength(2);
      const paid = castSpellWithCost(board, { G: 1, U: 1, B: 1 });
      expect(playerOf(paid.state, 0).pool).toEqual(EMPTY_POOL);
    }

    // Funding Azorius Signet with Sanctuary (spending {W}) keeps Forest for the second {G}.
    const preserveForestBoard = [
      { card: AZORIUS_SIGNET, controller: 0 as const },
      { card: FOREST, controller: 0 as const },
      { card: SANCTUARY, controller: 0 as const },
    ];
    const preserveForest = scenario({ battlefield: preserveForestBoard }).state;
    expect(canPay(preserveForest, 0, mana({ W: 1, U: 1, G: 2 }))).toBe(true);
    expect(planPayment(preserveForest, 0, mana({ W: 1, U: 1, G: 2 }))?.taps).toHaveLength(3);
    const paidPreserved = castSpellWithCost(preserveForestBoard, { W: 1, U: 1, G: 2 });
    expect(playerOf(paidPreserved.state, 0).pool).toEqual(EMPTY_POOL);
  });

  it('supports hybrid costs and multi-pip fixed bundles ({C}{C} and {G}{G}{W})', () => {
    const start = scenario({ battlefield: [{ card: SANCTUARY, controller: 0 }] }).state;
    const hybridCost = mana({ hybrid: { 'G/W': 2 } });
    expect(canPay(start, 0, hybridCost)).toBe(true);
    expect(planPayment(start, 0, hybridCost)?.taps).toEqual([oidOf(start, 'Test Sanctuary')]);
    const paidHybrid = castSpellWithCost([{ card: SANCTUARY, controller: 0 }], { hybrid: { 'G/W': 2 } });
    expect(playerOf(paidHybrid.state, 0).pool).toEqual(EMPTY_POOL);

    const colorlessPair = fixedBundleLand('Test Sanctuary', ['C', 'C']);
    const colorlessStart = scenario({ battlefield: [{ card: colorlessPair, controller: 0 }] }).state;
    expect(availableMana(colorlessStart, 0)).toBe(2);
    expect(producibleColors(colorlessStart, 0)).toEqual([]);
    expect(canPay(colorlessStart, 0, mana({ generic: 2 }))).toBe(true);
    expect(canPay(colorlessStart, 0, mana({ generic: 3 }))).toBe(false);
    expect(canPay(colorlessStart, 0, mana({ G: 1 }))).toBe(false);
    const paidColorless = castSpellWithCost([{ card: colorlessPair, controller: 0 }], { generic: 1 });
    expect(playerOf(paidColorless.state, 0).pool).toEqual({ ...EMPTY_POOL, C: 1 });

    const tripleBundle = fixedBundleLand('Test Sanctuary', ['G', 'G', 'W']);
    const tripleStart = scenario({ battlefield: [{ card: tripleBundle, controller: 0 }] }).state;
    expect(availableMana(tripleStart, 0)).toBe(3);
    expect(producibleColors(tripleStart, 0)).toEqual(['W', 'G']);
    expect(canPay(tripleStart, 0, mana({ G: 2, W: 1 }))).toBe(true);
    expect(canPay(tripleStart, 0, mana({ generic: 2, G: 1 }))).toBe(true);
    expect(canPay(tripleStart, 0, mana({ G: 3 }))).toBe(false);
    expect(canPay(tripleStart, 0, mana({ G: 1, W: 2 }))).toBe(false);
    const paidTriple = castSpellWithCost([{ card: tripleBundle, controller: 0 }], { G: 1, W: 1 });
    expect(playerOf(paidTriple.state, 0).pool).toEqual({ ...EMPTY_POOL, G: 1 });
  });

  it('respects Powerstone spend restrictions alongside a tap-only fixed bundle', () => {
    const powerstone = tokenCard(
      TokenSpecSchema.parse({
        name: 'Powerstone',
        subtypes: ['Powerstone'],
        abilities: [
          {
            kind: 'activated',
            cost: { mana: {}, tapSelf: true },
            effects: [
              { kind: 'addMana', produces: ['C'], amount: 1, spendRestriction: 'notForNonartifactSpells' },
            ],
          },
        ],
      }),
    );
    const nonartifactSpell = creature('Test Green Three-Drop', 3, 3, { cost: { generic: 1, G: 1, W: 1 } });
    const artifactSpell = creature('Test Green Three-Drop', 3, 3, {
      cost: { generic: 1, G: 1, W: 1 },
      artifact: true,
    });
    const colorlessArtifact = artifact('Test Rock', { generic: 3 });
    const start = scenario({
      battlefield: [
        { card: SANCTUARY, controller: 0 },
        { card: powerstone, controller: 0, token: true },
      ],
    }).state;

    expect(canPay(start, 0, mana({ generic: 1, G: 1, W: 1 }), [], nonartifactSpell)).toBe(false);
    expect(canPay(start, 0, mana({ G: 1, W: 1 }), [], nonartifactSpell)).toBe(true);
    expect(canPay(start, 0, mana({ generic: 1, G: 1, W: 1 }), [], artifactSpell)).toBe(true);
    expect(canPay(start, 0, mana({ generic: 3 }), [], colorlessArtifact)).toBe(true);
  });

  it('does not treat non-mana, extra-effect, extra-cost, once-per-turn, or sick activations as free tap bundles', () => {
    const nonMana = artifact('Test Rock', { generic: 1 }, [
      {
        kind: 'activated',
        cost: { mana: {}, tapSelf: true },
        effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
      },
    ]);
    const painLand = parseCard({
      id: 'tst-pain-land',
      name: 'Test Sanctuary',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 903 },
      colors: [],
      kind: 'land',
      producesMana: ['C'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: {}, tapSelf: true },
          effects: [
            { kind: 'addMana', produces: ['G', 'W'], amount: 1 },
            { kind: 'dealDamage', amount: 1, target: { kind: 'noTarget' } },
          ],
        },
      ],
    });
    const lifeTapLand = parseCard({
      id: 'tst-life-tap-land',
      name: 'Test Sanctuary',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 904 },
      colors: [],
      kind: 'land',
      producesMana: ['C'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: {}, tapSelf: true, payLife: 1 },
          effects: [{ kind: 'addMana', produces: ['G'], amount: 1 }],
        },
      ],
    });
    const oncePerTurnBundle = parseCard({
      id: 'tst-once-bundle',
      name: 'Test Sanctuary',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 905 },
      colors: [],
      kind: 'land',
      producesMana: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: {}, tapSelf: true },
          activateOnlyOnceEachTurn: true,
          effects: [{ kind: 'addMana', produces: ['G', 'W'], amount: 1, distribution: 'fixed' }],
        },
      ],
    });
    const bundleAbility: AbilityInput = {
      kind: 'activated',
      cost: { mana: {}, tapSelf: true },
      effects: [{ kind: 'addMana', produces: ['G', 'W'], amount: 1, distribution: 'fixed' }],
    };
    const bundleCreature = creature('Thicket Mystic', 1, 1, { cost: { G: 1 }, abilities: [bundleAbility] });

    const nonManaState = scenario({ battlefield: [{ card: nonMana, controller: 0 }] }).state;
    expect(availableMana(nonManaState, 0)).toBe(0);
    expect(canPay(nonManaState, 0, mana({ generic: 1 }))).toBe(false);

    const painState = scenario({ battlefield: [{ card: painLand, controller: 0 }] }).state;
    expect(canPay(painState, 0, mana({ G: 1 }))).toBe(false);
    expect(canPay(painState, 0, mana({ generic: 1 }))).toBe(true);

    const lifeTapState = scenario({ battlefield: [{ card: lifeTapLand, controller: 0 }] }).state;
    expect(canPay(lifeTapState, 0, mana({ G: 1 }))).toBe(false);
    expect(canPay(lifeTapState, 0, mana({ generic: 1 }))).toBe(true);

    const onceState = scenario({ battlefield: [{ card: oncePerTurnBundle, controller: 0 }] }).state;
    expect(availableMana(onceState, 0)).toBe(0);
    expect(canPay(onceState, 0, mana({ G: 1, W: 1 }))).toBe(false);

    const signetAlone = scenario({ battlefield: [{ card: AZORIUS_SIGNET, controller: 0 }] }).state;
    expect(canPay(signetAlone, 0, mana({ W: 1, U: 1 }))).toBe(false);

    const sickState = scenario({
      battlefield: [{ card: bundleCreature, controller: 0, summoningSick: true }],
    }).state;
    expect(availableMana(sickState, 0)).toBe(0);
    expect(canPay(sickState, 0, mana({ G: 1, W: 1 }))).toBe(false);

    const settledState = scenario({
      battlefield: [{ card: bundleCreature, controller: 0 }],
    }).state;
    expect(availableMana(settledState, 0)).toBe(2);
    expect(canPay(settledState, 0, mana({ G: 1, W: 1 }))).toBe(true);

    // Unused basic import check: combining with Swamp still pays {B}{G}{W}.
    const withSwamp = scenario({
      battlefield: [
        { card: SANCTUARY, controller: 0 },
        { card: SWAMP, controller: 0 },
      ],
    }).state;
    expect(canPay(withSwamp, 0, mana({ B: 1, G: 1, W: 1 }))).toBe(true);
  });
});
