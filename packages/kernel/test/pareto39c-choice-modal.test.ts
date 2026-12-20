/**
 * Pareto 39C kernel tests: CR-faithful runtime behavior for generalized
 * `choice.modal` and `attachment.equipment` effects:
 * - `pareto39cModalChoiceSpell`: Erebos's Intervention (-X/-X + gain X life),
 *   Pick Your Poison (budgeted 4-point Snake tokens), Officious Interrogation
 *   (investigate per opponent creature), Avatar's Wrath (airbend all other
 *   creatures), and Teamwork graveyard reanimation.
 * - `pareto39cModalPermanentAndTrigger`: Sigarda's Vanguard (double strike for
 *   distinct powers) and Glissa Herald of Predation (Incubate 2 twice).
 * - `pareto39cEquipmentAction`: Job select Hero token + attach (Astrologian's
 *   Planisphere), Rakdos Riteknife (sacrifice creature for blood counter),
 *   and Sword of the Paruns (tap/untap host).
 */
import { mana, parseCard, ZERO_MANA_COST, type Card } from '@mtg/dsl';
import {
  attachmentOf,
  controllerOf,
  counterCount,
  hasKeywordAbility,
  isCreatureObject,
  legalActions,
  lookupObject,
  pendingDecision,
  powerOf,
  scenario,
  toughnessOf,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const SET = { code: 'P39', collectorNumber: 1 };

interface SeatSpec {
  readonly battlefield?: readonly Card[];
  readonly hand?: readonly Card[];
  readonly graveyard?: readonly Card[];
  readonly library?: readonly Card[];
}

function setupBoard(spec: {
  readonly players: readonly [SeatSpec, SeatSpec];
  readonly step?: GameState['turn']['step'];
  readonly active?: 0 | 1;
}): ReduceResult {
  const [p0, p1] = spec.players;
  return scenario({
    seed: 'pareto39c-choice-modal',
    active: spec.active ?? 0,
    step: spec.step ?? 'precombatMain',
    battlefield: [
      ...(p0.battlefield ?? []).map((card) => ({ card, controller: 0 as const })),
      ...(p1.battlefield ?? []).map((card) => ({ card, controller: 1 as const })),
    ],
    hands: [[...(p0.hand ?? [])], [...(p1.hand ?? [])]],
    graveyards: [[...(p0.graveyard ?? [])], [...(p1.graveyard ?? [])]],
    libraries: [
      [...(p0.library ?? [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND])],
      [...(p1.library ?? [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND])],
    ],
  });
}

function passUntilEmpty(cur: ReduceResult): ReduceResult {
  let current = cur;
  for (let i = 0; i < 40; i += 1) {
    const decision = pendingDecision(current.state);
    if (current.state.stack.length === 0 && (decision === null || decision.kind === 'priority')) {
      break;
    }
    const actions = legalActions(current.state);
    const acceptOptional = actions.find(
      (a) => (a.type === 'answerOptionalTrigger' || a.type === 'answerMay') && a.accept === true,
    );
    if (acceptOptional !== undefined) {
      current = apply(current, acceptOptional);
      continue;
    }
    const pass = actions.find((a) => a.type === 'passPriority');
    if (pass !== undefined) {
      current = apply(current, pass);
      continue;
    }
    if (actions.length > 0) {
      current = apply(current, actions[0]!);
    } else {
      break;
    }
  }
  return current;
}

describe('Pareto 39C kernel: choice.modal & attachment.equipment', () => {
  it('applies -X/-X to target creature and gains X life (Erebos Intervention mode)', () => {
    const giant = creature('Hill Giant', 4, 4, { cost: { generic: 3, R: 1 } });
    const spell = parseCard({
      id: 'p39c-erebos-test',
      name: 'Erebos Intervention Test',
      set: SET,
      rarity: 'rare',
      kind: 'instant',
      manaCost: { generic: 0, W: 0, U: 0, B: 1, R: 0, G: 0, hasX: true },
      colors: ['B'],
      effects: [
        {
          kind: 'pareto39cModalChoiceSpell',
          mode: 'pumpMinusXAndGainXLife',
          countFrom: 'chosenX',
          target: { kind: 'targetCreature' },
        },
      ],
    });
    let r = setupBoard({
      players: [{ battlefield: [SWAMP, SWAMP, SWAMP, SWAMP], hand: [spell] }, { battlefield: [giant] }],
    });
    const giantOid = oidOf(r.state, 'Hill Giant');
    const spellOid = handOidOf(r.state, 0, 'Erebos Intervention Test');
    r = passUntilEmpty(
      apply(r, {
        type: 'castSpell',
        player: 0,
        oid: spellOid,
        x: 3,
        targets: [{ kind: 'permanent', oid: giantOid }],
      }),
    );
    expect(powerOf(r.state, giantOid)).toBe(1);
    expect(toughnessOf(r.state, giantOid)).toBe(1);
    expect(r.state.players[0].life).toBe(23);
  });

  it('creates budgeted Snake tokens on Pick Your Poison and investigates per opponent creature on Officious Interrogation', () => {
    const poison = parseCard({
      id: 'p39c-poison-test',
      name: 'Pick Your Poison Test',
      set: SET,
      rarity: 'uncommon',
      kind: 'sorcery',
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      effects: [
        {
          kind: 'pareto39cModalChoiceSpell',
          mode: 'budgetedRepeatableModal',
          subOp: 'pickYourPoison4',
          budget: 4,
        },
      ],
    });
    const interrogation = parseCard({
      id: 'p39c-interrogation-test',
      name: 'Officious Interrogation Test',
      set: SET,
      rarity: 'rare',
      kind: 'instant',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      effects: [
        {
          kind: 'pareto39cModalChoiceSpell',
          mode: 'escalatingTargetPlayersInvestigate',
          target: { kind: 'targetPlayer' },
        },
      ],
    });
    const ally = creature('Ally Bear', 2, 2);
    const bearA = creature('Bear A', 2, 2);
    const bearB = creature('Bear B', 2, 2);
    let r = setupBoard({
      players: [
        { battlefield: [SWAMP, ISLAND, ally], hand: [poison, interrogation] },
        { battlefield: [bearA, bearB] },
      ],
    });
    const poisonOid = handOidOf(r.state, 0, 'Pick Your Poison Test');
    const castPoison = legalActions(r.state).find((a) => a.type === 'castSpell' && a.oid === poisonOid);
    expect(castPoison).toBeDefined();
    r = passUntilEmpty(apply(r, castPoison!));
    const snakes = r.state.battlefield.filter(
      (id) => lookupObject(r.state.objects, id)?.card.name === 'Snake',
    );
    expect(snakes.length).toBe(2);

    const interrOid = handOidOf(r.state, 0, 'Officious Interrogation Test');
    const castInterr = legalActions(r.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === interrOid &&
        a.targets[0]?.kind === 'player' &&
        a.targets[0].player === 1,
    );
    expect(castInterr).toBeDefined();
    r = passUntilEmpty(apply(r, castInterr!));
    const clues = r.state.battlefield.filter((id) => lookupObject(r.state.objects, id)?.card.name === 'Clue');
    expect(clues.length).toBe(2);
  });

  it('airbends all other creatures on Avatar Wrath and reanimates via Teamwork', () => {
    const keeper = creature('Keeper', 2, 2);
    const foe = creature('Foe', 3, 3);
    const fallen = creature('Fallen', 3, 2, { cost: { generic: 2, B: 1 } });
    const wrath = parseCard({
      id: 'p39c-wrath-test',
      name: 'Avatar Wrath Test',
      set: SET,
      rarity: 'rare',
      kind: 'sorcery',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      effects: [
        {
          kind: 'pareto39cModalChoiceSpell',
          mode: 'airbendOtherCreaturesAndSilenceNonHand',
          target: { kind: 'targetCreature' },
        },
      ],
    });
    const reanimate = parseCard({
      id: 'p39c-reanimate-test',
      name: 'Teamwork Reanimate Test',
      set: SET,
      rarity: 'uncommon',
      kind: 'sorcery',
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      effects: [
        {
          kind: 'pareto39cModalChoiceSpell',
          mode: 'teamworkReanimateCreature',
          teamworkPower: 4,
          threshold: 4,
          target: { kind: 'targetCardInYourGraveyard' },
        },
      ],
    });
    let r = setupBoard({
      players: [
        { battlefield: [PLAINS, SWAMP, keeper], hand: [wrath, reanimate], graveyard: [fallen] },
        { battlefield: [foe] },
      ],
    });
    const keeperOid = oidOf(r.state, 'Keeper');
    const wrathOid = handOidOf(r.state, 0, 'Avatar Wrath Test');
    r = passUntilEmpty(
      apply(r, {
        type: 'castSpell',
        player: 0,
        oid: wrathOid,
        targets: [{ kind: 'permanent', oid: keeperOid }],
      }),
    );
    expect(r.state.battlefield.some((id) => lookupObject(r.state.objects, id)?.card.name === 'Keeper')).toBe(
      true,
    );
    expect(r.state.exile.some((id) => lookupObject(r.state.objects, id)?.card.name === 'Foe')).toBe(true);

    const fallenOid = r.state.players[0].graveyard[0]!;
    const reanOid = handOidOf(r.state, 0, 'Teamwork Reanimate Test');
    r = passUntilEmpty(
      apply(r, {
        type: 'castSpell',
        player: 0,
        oid: reanOid,
        targets: [{ kind: 'card', oid: fallenOid }],
      }),
    );
    expect(r.state.battlefield.some((id) => lookupObject(r.state.objects, id)?.card.name === 'Fallen')).toBe(
      true,
    );
  });

  it('grants double strike to distinct-power creatures on Sigarda Vanguard ETB', () => {
    const bear2 = creature('Bear Two', 2, 2);
    const knight3 = creature('Knight Three', 3, 3);
    const bearDup = creature('Bear Dup', 2, 2);
    const vanguard = parseCard({
      id: 'p39c-vanguard-test',
      name: 'Vanguard Test',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      power: 3,
      toughness: 3,
      subtypes: ['Angel'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [{ kind: 'pareto39cModalPermanentAndTrigger', mode: 'sigardasVanguardDoubleStrike' }],
        },
      ],
    });
    let r = setupBoard({
      players: [{ battlefield: [PLAINS, bear2, knight3, bearDup], hand: [vanguard] }, { battlefield: [] }],
    });
    const vanOid = handOidOf(r.state, 0, 'Vanguard Test');
    const castVan = legalActions(r.state).find((a) => a.type === 'castSpell' && a.oid === vanOid);
    expect(castVan).toBeDefined();
    r = passUntilEmpty(apply(r, castVan!));
    const doubleStrikers = r.state.battlefield.filter(
      (id) => isCreatureObject(r.state, id) && hasKeywordAbility(r.state, id, 'doubleStrike'),
    );
    expect(doubleStrikers.length).toBe(2);
  });

  it('executes Job select + noncreature counter trigger (Astrologian Planisphere)', () => {
    const planisphere = parseCard({
      id: 'p39c-planisphere-test',
      name: 'Planisphere Test',
      set: SET,
      rarity: 'rare',
      kind: 'artifact',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      subtypes: ['Equipment'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 2 }), tapSelf: false, sacrificeSelf: false },
          effects: [],
          attach: { modifications: [{ kind: 'addCreatureType', subtype: 'Wizard' }] },
        },
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [{ kind: 'pareto39cEquipmentAction', mode: 'jobSelectHeroAttach' }],
        },
        {
          kind: 'triggered',
          condition: 'youCastNoncreatureSpell',
          effects: [{ kind: 'pareto39cEquipmentAction', mode: 'astrologianPlanisphereCounterTrigger' }],
        },
      ],
    });
    const cantrip = parseCard({
      id: 'p39c-cantrip-test',
      name: 'Opt Test',
      set: SET,
      rarity: 'common',
      kind: 'instant',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    });
    let r = setupBoard({
      players: [{ battlefield: [ISLAND, ISLAND], hand: [planisphere, cantrip] }, { battlefield: [] }],
    });
    const planOid = handOidOf(r.state, 0, 'Planisphere Test');
    const castPlan = legalActions(r.state).find((a) => a.type === 'castSpell' && a.oid === planOid);
    expect(castPlan).toBeDefined();
    r = passUntilEmpty(apply(r, castPlan!));
    const heroOid = oidOf(r.state, 'Hero');
    const equipOid = oidOf(r.state, 'Planisphere Test');
    expect(attachmentOf(r.state, equipOid)).toBe(heroOid);

    const optOid = handOidOf(r.state, 0, 'Opt Test');
    const castOpt = legalActions(r.state).find((a) => a.type === 'castSpell' && a.oid === optOid);
    expect(castOpt).toBeDefined();
    r = passUntilEmpty(apply(r, castOpt!));
    expect(counterCount(lookupObject(r.state.objects, heroOid)!.counters, 'plusOnePlusOne')).toBe(1);
  });

  it('executes Rakdos Riteknife blood counter loop and Sword of the Paruns tap/untap', () => {
    const fodder = creature('Goblin Fodder', 1, 1);
    const holder = creature('Holder', 2, 2);
    const oppCreature = creature('Opp Creature', 2, 2);
    const riteknife = parseCard({
      id: 'p39c-riteknife-test',
      name: 'Riteknife Test',
      set: SET,
      rarity: 'rare',
      kind: 'artifact',
      manaCost: mana({ generic: 2 }),
      colors: [],
      subtypes: ['Equipment'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 2 }), tapSelf: false, sacrificeSelf: false },
          effects: [],
          attach: {
            modifications: [{ kind: 'statBonusPerSelfCounter', power: 1, toughness: 0, counter: 'blood' }],
          },
        },
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'pareto39cEquipmentAction', mode: 'rakdosRiteknifeAddBloodCounter' }],
        },
        {
          kind: 'activated',
          cost: { mana: mana({ B: 1, R: 1 }), tapSelf: false, sacrificeSelf: true },
          effects: [
            {
              kind: 'pareto39cEquipmentAction',
              mode: 'rakdosRiteknifeSacrificeEdict',
              target: { kind: 'targetPlayer' },
            },
          ],
        },
      ],
    });
    const paruns = parseCard({
      id: 'p39c-paruns-test',
      name: 'Paruns Test',
      set: SET,
      rarity: 'rare',
      kind: 'artifact',
      manaCost: mana({ generic: 4 }),
      colors: [],
      subtypes: ['Equipment'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [],
          attach: { modifications: [] },
        },
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [{ kind: 'pareto39cEquipmentAction', mode: 'swordOfParunsTapOrUntapHost' }],
        },
      ],
    });
    let r = setupBoard({
      players: [
        { battlefield: [SWAMP, MOUNTAIN, FOREST, FOREST, fodder, holder, riteknife, paruns] },
        { battlefield: [oppCreature] },
      ],
    });
    const knifeOid = oidOf(r.state, 'Riteknife Test');
    const addBlood = legalActions(r.state).find(
      (a) => a.type === 'activateAbility' && a.oid === knifeOid && a.abilityIndex === 1,
    );
    expect(addBlood).toBeDefined();
    r = passUntilEmpty(apply(r, addBlood!));
    expect(counterCount(lookupObject(r.state.objects, knifeOid)!.counters, 'blood')).toBe(1);

    const parunsOid = oidOf(r.state, 'Paruns Test');
    const holderOid = oidOf(r.state, 'Holder');
    const equipParuns = legalActions(r.state).find(
      (a) =>
        a.type === 'activateAbility' &&
        a.oid === parunsOid &&
        a.abilityIndex === 0 &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === holderOid,
    );
    expect(equipParuns).toBeDefined();
    r = passUntilEmpty(apply(r, equipParuns!));
    expect(lookupObject(r.state.objects, holderOid)?.tapped).toBe(false);

    const toggleTap = legalActions(r.state).find(
      (a) => a.type === 'activateAbility' && a.oid === parunsOid && a.abilityIndex === 1,
    );
    expect(toggleTap).toBeDefined();
    r = passUntilEmpty(apply(r, toggleTap!));
    expect(lookupObject(r.state.objects, holderOid)?.tapped).toBe(true);
    expect(controllerOf(r.state, holderOid)).toBe(0);
  });
});
