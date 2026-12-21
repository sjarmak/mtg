import {
  mana,
  parseCard,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type InstantCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  characteristicsOf,
  counterCount,
  legalActions,
  lookupObject,
  pendingDecision,
  powerOf,
  scenario,
  toughnessOf,
  withObjects,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { emptyManaPools } from '../src/mana';
import { cleanupDiscardCount } from '../src/player-rules';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, SWAMP, creature } from './cards';
import { apply, oidOf } from './helpers';

const SET = { code: 'P40', collectorNumber: 3 };

function setupBoard(spec: {
  readonly battlefield?: readonly { readonly card: Card; readonly controller: 0 | 1 }[];
  readonly hands?: readonly [readonly Card[], readonly Card[]];
  readonly libraries?: readonly [readonly Card[], readonly Card[]];
  readonly life?: readonly [number, number];
  readonly greenPool?: number;
  readonly active?: 0 | 1;
  readonly step?: GameState['turn']['step'];
}): ReduceResult {
  const res = scenario({
    seed: 'pareto40c-set-closure',
    active: spec.active ?? 0,
    step: spec.step ?? 'precombatMain',
    battlefield: [...(spec.battlefield ?? [])],
    hands: [[...(spec.hands?.[0] ?? [])], [...(spec.hands?.[1] ?? [])]],
    libraries: [
      [...(spec.libraries?.[0] ?? [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND])],
      [...(spec.libraries?.[1] ?? [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND])],
    ],
  });
  let state = res.state;
  if (spec.life !== undefined || spec.greenPool !== undefined) {
    state = {
      ...state,
      players: [
        {
          ...state.players[0],
          life: spec.life?.[0] ?? state.players[0].life,
          pool:
            spec.greenPool !== undefined
              ? { ...state.players[0].pool, G: spec.greenPool }
              : state.players[0].pool,
        },
        {
          ...state.players[1],
          life: spec.life?.[1] ?? state.players[1].life,
        },
      ],
    };
  }
  return { ...res, state };
}

function resolveAll(cur: ReduceResult, preferTargetName?: string): ReduceResult {
  let current = cur;
  for (let i = 0; i < 30; i += 1) {
    const actions = legalActions(current.state);
    const acceptOpt = actions.find(
      (a) => (a.type === 'answerOptionalTrigger' || a.type === 'answerMay') && a.accept,
    );
    if (acceptOpt) {
      current = apply(current, acceptOpt);
      continue;
    }
    const trigTargets = actions.filter((a) => a.type === 'chooseTriggerTargets');
    if (trigTargets.length > 0) {
      const matched =
        preferTargetName !== undefined
          ? trigTargets.find((a) =>
              a.targets.some(
                (t) =>
                  t !== null &&
                  t.kind !== 'player' &&
                  lookupObject(current.state.objects, t.oid)?.card.name === preferTargetName,
              ),
            )
          : trigTargets[0];
      current = apply(current, matched ?? trigTargets[0]!);
      continue;
    }
    if (current.state.stack.length === 0) break;
    const pass = actions.find((a) => a.type === 'passPriority');
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

describe('Pareto 40C kernel execution: set closure & live statics', () => {
  it('dynamicSelfStatBonus subtracts controller life for minusControllerLife and keeps green pool', () => {
    const wraith = parseCard({
      id: 'p40c-wraith',
      name: 'Shadow Wraith',
      kind: 'creature',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      supertypes: [],
      subtypes: ['Avatar'],
      power: 13,
      toughness: 13,
      keywords: [],
      effects: [],
      costReduction: null,
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'dynamicSelfStatBonus', basis: 'minusControllerLife' },
        },
      ],
    }) as CreatureCard;

    const greenAvatar = parseCard({
      id: 'p40c-green-avatar',
      name: 'Mana Avatar',
      kind: 'creature',
      rarity: 'mythic',
      set: SET,
      manaCost: mana({ generic: 2, G: 1 }),
      colors: ['G'],
      supertypes: [],
      subtypes: ['Elemental'],
      power: 1,
      toughness: 1,
      keywords: [],
      effects: [],
      costReduction: null,
      abilities: [
        { kind: 'staticPlayerRule', players: 'controller', rule: 'unspentGreenManaDoesntEmpty' },
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'dynamicSelfStatBonus', basis: 'unspentGreenMana' },
        },
      ],
    }) as CreatureCard;

    let res = setupBoard({
      battlefield: [
        { card: greenAvatar, controller: 0 },
        { card: SWAMP, controller: 0 },
      ],
      hands: [[wraith], []],
      life: [7, 20],
      greenPool: 4,
    });
    const castWraith = legalActions(res.state).find((a) => a.type === 'castSpell');
    expect(castWraith).toBeDefined();
    res = resolveAll(apply(res, castWraith!));
    expect(powerOf(res.state, oidOf(res.state, 'Shadow Wraith'))).toBe(6);
    expect(toughnessOf(res.state, oidOf(res.state, 'Shadow Wraith'))).toBe(6);
    expect(powerOf(res.state, oidOf(res.state, 'Mana Avatar'))).toBe(5);
    const emptied = emptyManaPools(res);
    expect(emptied.state.players[0].pool.G).toBe(4);
  });

  it('midnightOilMaxHandSize caps maximum hand size to hour counters', () => {
    const ledger = parseCard({
      id: 'p40c-ledger',
      name: 'Time Ledger',
      kind: 'enchantment',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ generic: 2, B: 2 }),
      colors: ['B'],
      supertypes: [],
      subtypes: [],
      entryReplacement: { kind: 'entersWithCounters', counter: 'hour', count: 7 },
      abilities: [{ kind: 'staticPlayerRule', players: 'controller', rule: 'midnightOilMaxHandSize' }],
    }) as EnchantmentCard;

    const cards = Array.from({ length: 5 }, (_, i) => creature(`Hand Card ${i}`, 1, 1));
    const res = setupBoard({
      battlefield: [{ card: ledger, controller: 0 }],
      hands: [cards, []],
    });
    const oid = oidOf(res.state, 'Time Ledger');
    const obj = lookupObject(res.state.objects, oid)!;
    const withTwoHours: GameState = {
      ...res.state,
      objects: withObjects(res.state.objects, {
        [oid]: { ...obj, counters: { ...obj.counters, hour: 2 } },
      }),
    };
    expect(cleanupDiscardCount(withTwoHours, 0)).toBe(3);
  });

  it('revealUntilNonlandPutAllInHand puts all revealed lands and first nonland into hand', () => {
    const huntSpell = parseCard({
      id: 'p40c-hunt',
      name: 'Treasure Seek',
      kind: 'sorcery',
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ generic: 1, U: 1 }),
      colors: ['U'],
      supertypes: [],
      subtypes: [],
      effects: [{ kind: 'pareto40cSpellAndTriggerActions', mode: 'revealUntilNonlandPutAllInHand' }],
    }) as SorceryCard;

    const prize = creature('First Nonland', 2, 2);
    let res = setupBoard({
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
      ],
      hands: [[huntSpell], []],
      libraries: [[ISLAND, FOREST, prize, SWAMP], [ISLAND]],
    });
    const cast = legalActions(res.state).find((a) => a.type === 'castSpell');
    expect(cast).toBeDefined();
    res = resolveAll(apply(res, cast!));
    expect(res.state.players[0].hand.length).toBe(3);
    expect(res.state.players[0].library.length).toBe(1);
  });

  it('putCounterAndForceOtherTargetBlock places counter and populates forcedBlockerPairs', () => {
    const duelSpell = parseCard({
      id: 'p40c-duel',
      name: 'Forced Duel',
      kind: 'sorcery',
      rarity: 'common',
      set: SET,
      manaCost: mana({ generic: 1, G: 1 }),
      colors: ['G'],
      supertypes: [],
      subtypes: [],
      effects: [
        {
          kind: 'putCounters',
          counter: 'plusOnePlusOne',
          count: 1,
          target: { kind: 'targetCreatureYouControl' },
        },
        {
          kind: 'pareto40cSpellAndTriggerActions',
          mode: 'putCounterAndForceOtherTargetBlock',
          target: { kind: 'targetCreature' },
        },
      ],
    }) as SorceryCard;

    const mine = creature('My Attacker', 3, 3);
    const theirs = creature('Opp Blocker', 2, 2);
    let res = setupBoard({
      battlefield: [
        { card: mine, controller: 0 },
        { card: theirs, controller: 1 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      hands: [[duelSpell], []],
    });
    const mineOid = oidOf(res.state, 'My Attacker');
    const theirsOid = oidOf(res.state, 'Opp Blocker');
    const cast = legalActions(res.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === mineOid &&
        a.targets[1]?.kind === 'permanent' &&
        a.targets[1].oid === theirsOid,
    );
    expect(cast).toBeDefined();
    res = resolveAll(apply(res, cast!));
    expect(counterCount(lookupObject(res.state.objects, mineOid)!.counters, 'plusOnePlusOne')).toBe(1);
    expect(res.state.turn.forcedBlockerPairs).toEqual([{ blocker: theirsOid, attacker: mineOid }]);
  });

  it('debuffAndTapAnySubtypesForCounters shrinks target and taps Tribal creatures for counters', () => {
    const feedSpell = parseCard({
      id: 'p40c-feed',
      name: 'Tribal Feast',
      kind: 'instant',
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      supertypes: [],
      subtypes: [],
      effects: [
        {
          kind: 'pareto40cSpellAndTriggerActions',
          mode: 'debuffAndTapAnySubtypesForCounters',
          target: { kind: 'targetCreature' },
          powerDelta: -3,
          toughnessDelta: -3,
          subtype: 'Vampire',
        },
      ],
    }) as InstantCard;

    const vamp = creature('Night Ally', 2, 2, { subtypes: ['Vampire'] });
    const prey = creature('Target Prey', 4, 4);
    let res = setupBoard({
      battlefield: [
        { card: vamp, controller: 0 },
        { card: prey, controller: 1 },
        { card: SWAMP, controller: 0 },
      ],
      hands: [[feedSpell], []],
    });
    const vampOid = oidOf(res.state, 'Night Ally');
    const preyOid = oidOf(res.state, 'Target Prey');
    const cast = legalActions(res.state).find(
      (a) => a.type === 'castSpell' && a.targets[0]?.kind === 'permanent' && a.targets[0].oid === preyOid,
    );
    expect(cast).toBeDefined();
    res = resolveAll(apply(res, cast!));
    expect(powerOf(res.state, preyOid)).toBe(1);
    expect(lookupObject(res.state.objects, vampOid)?.tapped).toBe(true);
    expect(counterCount(lookupObject(res.state.objects, vampOid)!.counters, 'plusOnePlusOne')).toBe(1);
  });

  it('chosenTypeOtherControlledEntersPlusCounter adds a +1/+1 counter to matching entering creatures', () => {
    const mimic = parseCard({
      id: 'p40c-mimic',
      name: 'Type Shifter',
      kind: 'creature',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ generic: 2 }),
      colors: [],
      supertypes: [],
      subtypes: ['Shapeshifter'],
      power: 2,
      toughness: 1,
      keywords: [],
      effects: [],
      costReduction: null,
      entryReplacement: { kind: 'chooseCreatureType' },
      abilities: [
        { kind: 'static', scope: 'self', subtype: null, modification: { kind: 'addChosenCreatureType' } },
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'chosenTypeOtherControlledEntersPlusCounter',
        },
      ],
    }) as CreatureCard;

    const elf = creature('Woodland Scout', 1, 1, {
      subtypes: ['Elf'],
      cost: mana({ G: 1 }),
    });
    let res = setupBoard({
      battlefield: [
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      hands: [[mimic, elf], []],
    });
    const castMimic = legalActions(res.state).find(
      (a) => a.type === 'castSpell' && lookupObject(res.state.objects, a.oid)?.card.name === 'Type Shifter',
    );
    expect(castMimic).toBeDefined();
    res = resolveAll(apply(res, castMimic!));
    expect(res.state.turn.awaiting).toBe('entryCreatureType');
    const dec = pendingDecision(res.state)!;
    const elfChoice = dec.options.find((a) => 'creatureType' in a && a.creatureType === 'Elf');
    expect(elfChoice, `options length=${dec.options.length}`).toBeDefined();
    res = resolveAll(apply(res, elfChoice!));
    const mimicOid = oidOf(res.state, 'Type Shifter');
    expect(lookupObject(res.state.objects, mimicOid)?.chosenCreatureType).toBe('Elf');
    expect(characteristicsOf(res.state, mimicOid).subtypes).toContain('Elf');
    const cast = legalActions(res.state).find(
      (a) => a.type === 'castSpell' && lookupObject(res.state.objects, a.oid)?.card.name === 'Woodland Scout',
    );
    expect(cast).toBeDefined();
    res = resolveAll(apply(res, cast!));
    const elfOid = oidOf(res.state, 'Woodland Scout');
    expect(counterCount(lookupObject(res.state.objects, elfOid)!.counters, 'plusOnePlusOne')).toBe(1);
  });
});
