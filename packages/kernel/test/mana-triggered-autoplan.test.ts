/**
 * Auto-tap planning for CR 605.1b triggered mana abilities (Card-Forge/forge#13368).
 *
 * Ensures `availableMana`, `producibleColors`, `canPay`, `planPayment`, and
 * `executePayment` account for immediate bonus mana produced when tapping a land
 * enchanted by Wild Growth / Utopia Sprawl or paired with Crypt Ghast.
 */
import { describe, expect, it } from 'vitest';
import type { CreatureCard, EnchantmentCard } from '@mtg/dsl';
import { mana, parseCard } from '@mtg/dsl';
import {
  availableMana,
  canPay,
  legalActions,
  lookupObject,
  planPayment,
  playerOf,
  poolTotal,
  producibleColors,
  reduce,
  scenario,
  type ReduceResult,
} from '@mtg/kernel';
import { creature, FOREST, SWAMP } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const SET = { code: 'TST', collectorNumber: 1 };

function passUntilEmpty(start: ReduceResult): ReduceResult {
  let current = start;
  for (let i = 0; i < 30; i += 1) {
    const actions = legalActions(current.state);
    const choice = actions.find((a) => a.type === 'chooseEntryColors');
    if (choice !== undefined) {
      current = apply(current, choice);
      continue;
    }
    if (current.state.stack.length === 0) break;
    const pass = actions.find((a) => a.type === 'passPriority');
    if (pass === undefined) break;
    current = apply(current, pass);
  }
  return current;
}

const WILD_GROWTH = parseCard({
  kind: 'enchantment',
  id: 'tst-wild-growth',
  name: 'Wild Growth',
  manaCost: mana({ G: 1 }),
  colors: ['G'],
  subtypes: ['Aura'],
  aura: {
    enchant: 'land',
    modifications: [],
  },
  abilities: [
    {
      kind: 'triggered',
      condition: 'structured',
      event: { kind: 'enchantedLandTappedForMana' },
      effects: [{ kind: 'addMana', produces: ['G'], amount: 1 }],
    },
  ],
  rarity: 'common',
  set: SET,
}) as EnchantmentCard;

const UTOPIA_SPRAWL = parseCard({
  kind: 'enchantment',
  id: 'tst-utopia-sprawl',
  name: 'Utopia Sprawl',
  manaCost: mana({ G: 1 }),
  colors: ['G'],
  subtypes: ['Aura'],
  aura: {
    enchant: 'forest',
    asEntersChooseColor: true,
    modifications: [],
  },
  abilities: [
    {
      kind: 'triggered',
      condition: 'structured',
      event: { kind: 'enchantedLandTappedForMana' },
      effects: [{ kind: 'addMana', produces: { kind: 'chosenColor' }, amount: 1 }],
    },
  ],
  rarity: 'common',
  set: SET,
}) as EnchantmentCard;

const CRYPT_GHAST: CreatureCard = {
  id: 'tst-crypt-ghast',
  name: 'Crypt Ghast',
  kind: 'creature',
  artifact: false,
  manaCost: mana({ generic: 3, B: 1 }),
  colors: ['B'],
  supertypes: [],
  subtypes: ['Spirit'],
  power: 2,
  toughness: 2,
  keywords: [],
  abilities: [
    {
      kind: 'triggered',
      condition: 'structured',
      event: { kind: 'tapsForMana', subject: { controller: 'you', filter: { subtypes: ['Swamp'] } } },
      effects: [{ kind: 'addMana', produces: ['B'], amount: 1 }],
    },
  ],
  effects: [],
  costReduction: null,
  rarity: 'rare',
  set: SET,
};

describe('triggered mana auto-payment planning (#13368)', () => {
  it('auto-pays {1}{G} with a single Forest enchanted by Wild Growth and spends plain Forests first', () => {
    const bear = creature('Grizzly Test Bear', 2, 2, { cost: { generic: 1, G: 1 } });
    const dryad = creature('Llanowar Test Sprite', 1, 1, { cost: { G: 1 } });

    // Enchant Forest #1 so casting Wild Growth auto-taps Forest #0 and leaves Forest #1 untapped.
    const setup = scenario({
      battlefield: [
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      hands: [[WILD_GROWTH, bear, dryad], []],
    });
    const targetForest = setup.state.battlefield[1]!;
    const castAura = legalActions(setup.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === handOidOf(setup.state, 0, 'Wild Growth') &&
        a.targets.some((t) => t?.kind === 'permanent' && t.oid === targetForest),
    );
    expect(castAura).toBeDefined();
    const afterAura = passUntilEmpty(apply(setup, castAura!));

    // Only Forest #1 (with Wild Growth, +{G}) is untapped.
    expect(availableMana(afterAura.state, 0)).toBe(2);
    expect(canPay(afterAura.state, 0, mana({ generic: 1, G: 1 }))).toBe(true);
    expect(planPayment(afterAura.state, 0, mana({ generic: 1, G: 1 }))?.taps).toEqual([targetForest]);

    const castBear = reduce(afterAura.state, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(afterAura.state, 0, 'Grizzly Test Bear'),
      targets: [],
    });
    expect(poolTotal(playerOf(castBear.state, 0).pool)).toBe(0);
    expect(lookupObject(castBear.state.objects, targetForest)?.tapped).toBe(true);

    // When another plain Forest is available, {G} spends the plain Forest before the 2-mana enchanted one.
    const bothUntapped = scenario({
      battlefield: [
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      hands: [[WILD_GROWTH, dryad], []],
    });
    const enchantedOid = bothUntapped.state.battlefield[1]!;
    const plainOid = bothUntapped.state.battlefield[2]!;
    const attach = legalActions(bothUntapped.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === handOidOf(bothUntapped.state, 0, 'Wild Growth') &&
        a.targets.some((t) => t?.kind === 'permanent' && t.oid === enchantedOid),
    );
    const attached = passUntilEmpty(apply(bothUntapped, attach!));
    expect(planPayment(attached.state, 0, mana({ G: 1 }))?.taps).toEqual([plainOid]);
  });

  it('auto-pays off-color pips produced by Utopia Sprawl on a single Forest', () => {
    const candidates = (['W', 'U', 'B', 'R', 'G'] as const).map((color) =>
      creature(`Sprawl Test ${color}`, 2, 2, {
        cost: color === 'G' ? { G: 2 } : { G: 1, [color]: 1 },
      }),
    );
    const start = scenario({
      battlefield: [
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      hands: [[UTOPIA_SPRAWL, ...candidates], []],
    });
    const enchantedForest = start.state.battlefield[1]!;
    const castSprawl = legalActions(start.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === handOidOf(start.state, 0, 'Utopia Sprawl') &&
        a.targets.some((t) => t?.kind === 'permanent' && t.oid === enchantedForest),
    );
    expect(castSprawl).toBeDefined();
    const afterSprawl = passUntilEmpty(apply(start, castSprawl!));

    const chosen = lookupObject(afterSprawl.state.objects, oidOf(afterSprawl.state, 'Utopia Sprawl'))
      ?.chosenColors?.[0];
    expect(chosen).toBeDefined();
    expect(producibleColors(afterSprawl.state, 0)).toContain(chosen);

    const dualCost = chosen === 'G' ? mana({ G: 2 }) : mana({ G: 1, [chosen!]: 1 });
    expect(canPay(afterSprawl.state, 0, dualCost)).toBe(true);
    const plan = planPayment(afterSprawl.state, 0, dualCost);
    expect(plan?.taps).toEqual([enchantedForest]);
    expect(plan?.produces).toEqual(['G']);

    const castHybrid = reduce(afterSprawl.state, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(afterSprawl.state, 0, `Sprawl Test ${chosen!}`),
      targets: [],
    });
    expect(poolTotal(playerOf(castHybrid.state, 0).pool)).toBe(0);
  });

  it('auto-pays {2}{B}{B} with only 2 Swamps when Crypt Ghast is on the battlefield', () => {
    const shadeCost = mana({ generic: 2, B: 2 });
    const shade = creature('Nightmare Test Shade', 4, 4, { cost: { generic: 2, B: 2 } });
    const withoutGhast = scenario({
      battlefield: [
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
      ],
      hands: [[shade], []],
    }).state;
    expect(availableMana(withoutGhast, 0)).toBe(2);
    expect(canPay(withoutGhast, 0, shadeCost)).toBe(false);

    const twoSwampsGhast = scenario({
      battlefield: [
        { card: CRYPT_GHAST, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
      ],
      hands: [[shade], []],
    }).state;
    expect(availableMana(twoSwampsGhast, 0)).toBe(4);
    expect(canPay(twoSwampsGhast, 0, shadeCost)).toBe(true);
    expect(planPayment(twoSwampsGhast, 0, shadeCost)?.taps).toHaveLength(2);

    // Forest receives no Crypt Ghast bonus (total 5 = 2*2 + 1) and stays untapped when casting Shade.
    const withForest = scenario({
      battlefield: [
        { card: CRYPT_GHAST, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      hands: [[shade], []],
    }).state;
    expect(availableMana(withForest, 0)).toBe(5);
    const forestOid = oidOf(withForest, 'Forest');

    const cast = reduce(withForest, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(withForest, 0, 'Nightmare Test Shade'),
      targets: [],
    });
    expect(poolTotal(playerOf(cast.state, 0).pool)).toBe(0);
    expect(lookupObject(cast.state.objects, forestOid)?.tapped).toBe(false);
  });
});
