import { mana, parseCard, type ArtifactCard, type Card, type CreatureCard, type LandCard } from '@mtg/dsl';
import {
  characteristicsOf,
  counterCount,
  legalActions,
  lookupObject,
  scenario,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, creature } from './cards';
import { apply, oidOf } from './helpers';

const SET = { code: 'P40', collectorNumber: 2 };

function setupBoard(spec: {
  readonly battlefield?: readonly { readonly card: Card; readonly controller: 0 | 1 }[];
  readonly graveyards?: readonly [readonly Card[], readonly Card[]];
  readonly life?: readonly [number, number];
  readonly step?: GameState['turn']['step'];
}): ReduceResult {
  return scenario({
    seed: 'pareto40b-activated-tokens',
    active: 0,
    step: spec.step ?? 'precombatMain',
    battlefield: [...(spec.battlefield ?? [])],
    graveyards: [[...(spec.graveyards?.[0] ?? [])], [...(spec.graveyards?.[1] ?? [])]],
    libraries: [
      [ISLAND, ISLAND, ISLAND, ISLAND],
      [ISLAND, ISLAND, ISLAND, ISLAND],
    ],
  });
}

function resolveAll(cur: ReduceResult, preferTargetName?: string): ReduceResult {
  let current = cur;
  for (let i = 0; i < 30; i += 1) {
    const actions = legalActions(current.state);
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

describe('Pareto 40B kernel execution: activated & token abilities', () => {
  it('morphing Aura-creature transforms into Enchantment Aura and buffs attached host', () => {
    const auraShifter = parseCard({
      id: 'p40b-aura-shifter',
      name: 'Morphing Watcher',
      kind: 'creature',
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ generic: 1, U: 1 }),
      colors: ['U'],
      supertypes: [],
      subtypes: ['Shapeshifter'],
      power: 1,
      toughness: 1,
      keywords: [],
      effects: [],
      costReduction: null,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ U: 1 }), tapSelf: true },
          effects: [
            {
              kind: 'pareto40bActivatedAndBoardControl',
              mode: 'licidBecomeAura',
              target: { kind: 'targetCreature' },
              endCost: mana({ U: 1 }),
              licidBonus: 'flying',
            },
          ],
        },
      ],
    }) as CreatureCard;

    const host = creature('Ground Ally', 3, 3);
    let res = setupBoard({
      battlefield: [
        { card: auraShifter, controller: 0 },
        { card: host, controller: 0 },
        { card: ISLAND, controller: 0 },
      ],
    });
    const shifterOid = oidOf(res.state, 'Morphing Watcher');
    const hostOid = oidOf(res.state, 'Ground Ally');
    const act = legalActions(res.state).find(
      (a) =>
        a.type === 'activateAbility' &&
        a.targets.some((t) => t !== null && t.kind !== 'player' && t.oid === hostOid),
    );
    expect(act).toBeDefined();
    res = resolveAll(apply(res, act!));
    const shifterTraits = characteristicsOf(res.state, shifterOid);
    expect(shifterTraits.cardTypes).toEqual(['enchantment']);
    expect(shifterTraits.subtypes).toEqual(['Aura']);
    expect(lookupObject(res.state.objects, shifterOid)?.attachedTo).toBe(hostOid);
    expect(characteristicsOf(res.state, hostOid).keywords).toContain('flying');
  });

  it('opponentsLoseHexproofAndIndestructibleUntilEot strips hexproof and indestructible', () => {
    const relic = parseCard({
      id: 'p40b-strip-relic',
      name: 'Breaker Relic',
      kind: 'artifact',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ generic: 1 }),
      colors: [],
      supertypes: [],
      subtypes: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1 }) },
          effects: [
            {
              kind: 'pareto40bActivatedAndBoardControl',
              mode: 'opponentsLoseHexproofAndIndestructibleUntilEot',
              scopeKind: 'permanents',
            },
          ],
        },
      ],
    }) as ArtifactCard;

    const guarded = parseCard({
      id: 'p40b-guarded',
      name: 'Shielded Guard',
      kind: 'creature',
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ generic: 2, G: 1 }),
      colors: ['G'],
      supertypes: [],
      subtypes: ['Beast'],
      power: 3,
      toughness: 3,
      keywords: [],
      keywordAbilities: [{ kind: 'hexproof' }, { kind: 'indestructible' }],
      abilities: [],
      effects: [],
      costReduction: null,
    }) as CreatureCard;

    let res = setupBoard({
      battlefield: [
        { card: relic, controller: 0 },
        { card: guarded, controller: 1 },
        { card: FOREST, controller: 0 },
      ],
    });
    const guardOid = oidOf(res.state, 'Shielded Guard');
    expect(characteristicsOf(res.state, guardOid).keywordAbilities.some((kw) => kw.kind === 'hexproof')).toBe(
      true,
    );
    const act = legalActions(res.state).find((a) => a.type === 'activateAbility');
    expect(act).toBeDefined();
    res = resolveAll(apply(res, act!));
    const afterTraits = characteristicsOf(res.state, guardOid);
    expect(afterTraits.keywordAbilities.some((kw) => kw.kind === 'hexproof')).toBe(false);
    expect(afterTraits.keywordAbilities.some((kw) => kw.kind === 'indestructible')).toBe(false);
  });

  it('lazotepQuarryEternalizeDesert creates a 4/4 black Zombie token copy of exiled creature', () => {
    const eternalLand = parseCard({
      id: 'p40b-eternal-land',
      name: 'Sunken Tomb',
      kind: 'land',
      rarity: 'rare',
      set: SET,
      subtypes: ['Desert'],
      producesMana: ['C'],
      abilities: [
        {
          kind: 'activated',
          cost: {
            mana: mana({ generic: 2, hasX: true }),
            tapSelf: true,
            sacrificeMatching: { count: 1, filter: { subtypes: ['Desert'] } },
          },
          activateOnlyAsSorcery: true,
          effects: [
            {
              kind: 'pareto40bTokenAndSpecialActions',
              mode: 'lazotepQuarryEternalizeDesert',
              target: {
                kind: 'targetCardInYourGraveyard',
                filter: { cardTypes: ['creature'], manaValueEqualsChosenX: true },
              },
            },
          ],
        },
      ],
    }) as LandCard;

    const fallen = creature('Fallen Angel', 2, 1, { keywords: ['flying'], cost: mana({ W: 1 }) });
    let res = setupBoard({
      battlefield: [
        { card: eternalLand, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      graveyards: [[fallen], []],
    });
    const act = legalActions(res.state).find((a) => a.type === 'activateAbility' && a.x === 1);
    expect(act).toBeDefined();
    res = resolveAll(apply(res, act!));
    const tokenOid = res.state.battlefield.find(
      (oid) => lookupObject(res.state.objects, oid)?.card.name === 'Fallen Angel',
    );
    expect(tokenOid).toBeDefined();
    const traits = characteristicsOf(res.state, tokenOid!);
    expect(traits.power).toBe(4);
    expect(traits.toughness).toBe(4);
    expect(traits.colors).toEqual(['B']);
    expect(traits.subtypes).toEqual(['Zombie']);
    expect(traits.keywords).toContain('flying');
  });

  it('putNamedCounterOnSelf places named counter onto source', () => {
    const charger = parseCard({
      id: 'p40b-charger',
      name: 'Battery Core',
      kind: 'artifact',
      rarity: 'common',
      set: SET,
      manaCost: mana({ generic: 1 }),
      colors: [],
      supertypes: [],
      subtypes: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1 }), tapSelf: true },
          effects: [
            {
              kind: 'pareto40bActivatedAndBoardControl',
              mode: 'putNamedCounterOnSelf',
              counterName: 'charge',
            },
          ],
        },
      ],
    }) as ArtifactCard;

    let res = setupBoard({
      battlefield: [
        { card: charger, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
    });
    const oid = oidOf(res.state, 'Battery Core');
    const act = legalActions(res.state).find((a) => a.type === 'activateAbility');
    expect(act).toBeDefined();
    res = resolveAll(apply(res, act!));
    expect(counterCount(lookupObject(res.state.objects, oid)!.counters, 'charge')).toBe(1);
  });
});
