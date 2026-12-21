import {
  mana,
  parseCard,
  ZERO_MANA_COST,
  type ArtifactCard,
  type CreatureCard,
  type EnchantmentCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  characteristicsOf,
  counterCount,
  hasKeyword,
  legalActions,
  lookupObject,
  scenario,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature } from './cards';
import { apply, oidOf } from './helpers';

const SET = { code: 'P41', collectorNumber: 1 };

function handOidOf(state: GameState, name: string, player: 0 | 1 = 0): ReturnType<typeof oidOf> {
  const found = state.players[player].hand.find(
    (oid) => lookupObject(state.objects, oid)?.card.name === name,
  );
  if (found === undefined) {
    throw new Error(`handOidOf: "${name}" not found in player ${player} hand`);
  }
  return found;
}

function resolveAll(cur: ReduceResult): ReduceResult {
  let current = cur;
  for (let i = 0; i < 40; i += 1) {
    if (current.state.stack.length === 0) break;
    const pass = legalActions(current.state).find((a) => a.type === 'passPriority');
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

describe('Pareto 41B kernel execution: Dash, Undaunted, Eminence, Leyline, Commander & Cube abilities', () => {
  it('Dash alternative cast grants haste and returns creature to hand at beginning of next end step', () => {
    const dasher = parseCard({
      id: 'p41-zurgo',
      name: 'Zurgo Bellstriker',
      kind: 'creature',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      supertypes: ['legendary'],
      subtypes: ['Orc', 'Warrior'],
      power: 2,
      toughness: 2,
      keywords: [],
      effects: [],
      costReduction: null,
      keywordAbilities: [{ kind: 'dash', cost: mana({ generic: 1, R: 1 }), printedLast: true }],
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          printedSubjectReference: 'cardNameFirstWord',
          modification: { kind: 'cantBlockWithPowerAtMost', maxPower: 2, atLeast: true },
        },
      ],
    }) as CreatureCard;

    let res = scenario({
      seed: 'p41-dash-test',
      active: 0,
      step: 'precombatMain',
      hands: [[dasher], []],
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
    });

    const zurgoOid = handOidOf(res.state, 'Zurgo Bellstriker');
    const altCast = legalActions(res.state).find(
      (a) => a.type === 'castSpell' && a.oid === zurgoOid && a.castingCost === 'alternative',
    );
    expect(altCast).toBeDefined();
    res = resolveAll(apply(res, altCast!));

    expect(lookupObject(res.state.objects, zurgoOid)?.zone).toBe('battlefield');
    expect(hasKeyword(res.state, zurgoOid, 'haste')).toBe(true);

    // Advance until end step return resolves and Zurgo returns to hand.
    for (let i = 0; i < 40; i += 1) {
      if (lookupObject(res.state.objects, zurgoOid)?.zone === 'hand') break;
      const actions = legalActions(res.state);
      const next =
        actions.find((a) => a.type === 'passPriority') ??
        actions.find((a) => a.type === 'declareAttackers' && a.attackers.length === 0) ??
        actions.find((a) => a.type === 'declareBlockers' && a.blocks.length === 0);
      if (!next) break;
      res = apply(res, next);
    }
    expect(lookupObject(res.state.objects, zurgoOid)?.zone).toBe('hand');
  });

  it('Undaunted reduces casting cost by {1} per opponent', () => {
    const sublime = parseCard({
      id: 'p41-sublime',
      name: 'Sublime Exhalation',
      kind: 'sorcery',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ generic: 6, W: 1 }),
      colors: ['W'],
      effects: [
        {
          kind: 'destroyPermanent',
          target: { kind: 'noTarget' },
          scope: 'allPermanents',
          scopeFilter: { cardTypes: ['creature'] },
        },
      ],
      selfCostReduction: { amount: 1, undaunted: true },
    }) as SorceryCard;

    let res = scenario({
      seed: 'p41-undaunted-test',
      active: 0,
      step: 'precombatMain',
      hands: [[sublime], []],
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: creature('Hill Giant', 3, 3), controller: 1 },
      ],
    });

    const spellOid = handOidOf(res.state, 'Sublime Exhalation');
    // With 1 opponent, {6}{W} costs {5}{W} = 6 mana total (payable with 6 Plains).
    const cast = legalActions(res.state).find((a) => a.type === 'castSpell' && a.oid === spellOid);
    expect(cast).toBeDefined();
    res = resolveAll(apply(res, cast!));
    expect(res.state.players[1].graveyard).toHaveLength(1);
  });

  it('Edgar Markov triggers from command zone when you cast another Vampire spell', () => {
    const edgar = parseCard({
      id: 'p41-edgar',
      name: 'Edgar Markov',
      kind: 'creature',
      rarity: 'mythic',
      set: SET,
      manaCost: mana({ generic: 3, R: 1, W: 1, B: 1 }),
      colors: ['W', 'B', 'R'],
      supertypes: ['legendary'],
      subtypes: ['Vampire', 'Knight'],
      power: 4,
      toughness: 4,
      keywords: ['firstStrike', 'haste'],
      effects: [],
      costReduction: null,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: {
            kind: 'casts',
            subject: { controller: 'you', other: true, filter: { subtypes: ['Vampire'] } },
          },
          triggerZone: 'commandOrBattlefield',
          printedAbilityWord: 'Eminence',
          printedSourceReference: 'cardNameFirstWord',
          effects: [
            {
              kind: 'createToken',
              token: {
                name: 'Vampire',
                power: 1,
                toughness: 1,
                colors: ['B'],
                subtypes: ['Vampire'],
                keywords: [],
              },
              count: 1,
            },
          ],
        },
      ],
    }) as CreatureCard;

    const bloodArtist = parseCard({
      id: 'p41-blood-artist',
      name: 'Blood Artist',
      kind: 'creature',
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ generic: 1, B: 1 }),
      colors: ['B'],
      subtypes: ['Vampire'],
      power: 0,
      toughness: 1,
      keywords: [],
      effects: [],
      costReduction: null,
      abilities: [],
    }) as CreatureCard;

    let res = scenario({
      seed: 'p41-edgar-eminence',
      active: 0,
      step: 'precombatMain',
      commanders: [edgar, creature('Hill Giant', 3, 3)],
      hands: [[bloodArtist], []],
      battlefield: [
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
      ],
    });

    const vampireOid = handOidOf(res.state, 'Blood Artist');
    const cast = legalActions(res.state).find((a) => a.type === 'castSpell' && a.oid === vampireOid);
    expect(cast).toBeDefined();
    res = resolveAll(apply(res, cast!));

    const bfNames = res.state.battlefield.map((oid) => lookupObject(res.state.objects, oid)?.card.name);
    expect(bfNames).toContain('Blood Artist');
    expect(bfNames).toContain('Vampire');
  });

  it('Marath enters with counters equal to mana spent and activates modal X abilities', () => {
    const marath = parseCard({
      id: 'p41-marath',
      name: 'Marath, Will of the Wild',
      kind: 'creature',
      rarity: 'mythic',
      set: SET,
      manaCost: mana({ R: 1, G: 1, W: 1 }),
      colors: ['W', 'R', 'G'],
      supertypes: ['legendary'],
      subtypes: ['Elemental', 'Beast'],
      power: 0,
      toughness: 0,
      keywords: [],
      effects: [],
      costReduction: null,
      entryReplacement: {
        kind: 'entersWithCounters',
        counter: 'plusOnePlusOne',
        count: { kind: 'manaSpentToCast' },
      },
      printedEntryReference: 'cardNameBeforeComma',
      abilities: [
        {
          kind: 'activated',
          cost: {
            mana: { ...ZERO_MANA_COST, hasX: true },
            tapSelf: false,
            sacrificeSelf: false,
            removeOneOrMoreCounters: { counter: 'plusOnePlusOne', from: 'self', printedAsX: true },
          },
          printedSourceReference: 'cardNameBeforeComma',
          effects: [],
          modes: [
            {
              effects: [
                {
                  kind: 'pareto41bActivatedAction',
                  mode: 'marathCounters',
                  target: { kind: 'targetCreature' },
                },
              ],
            },
            {
              effects: [
                { kind: 'pareto41bActivatedAction', mode: 'marathDamage', target: { kind: 'anyTarget' } },
              ],
            },
            { effects: [{ kind: 'pareto41bActivatedAction', mode: 'marathToken' }] },
          ],
        },
      ],
    }) as CreatureCard;

    let res = scenario({
      seed: 'p41-marath-test',
      active: 0,
      step: 'precombatMain',
      hands: [[marath], []],
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
      ],
    });

    const marathOid = handOidOf(res.state, 'Marath, Will of the Wild');
    const cast = legalActions(res.state).find((a) => a.type === 'castSpell' && a.oid === marathOid);
    expect(cast).toBeDefined();
    res = resolveAll(apply(res, cast!));
    expect(counterCount(lookupObject(res.state.objects, marathOid)!.counters, 'plusOnePlusOne')).toBe(3);

    // Activate mode 2 (create 2/2 Elemental token) for X=2 using remaining 2 Swamps.
    const act = legalActions(res.state).find(
      (a) => a.type === 'activateAbility' && a.oid === marathOid && a.mode === 2 && a.x === 2,
    );
    expect(act).toBeDefined();
    res = resolveAll(apply(res, act!));
    expect(counterCount(lookupObject(res.state.objects, marathOid)!.counters, 'plusOnePlusOne')).toBe(1);
    const tokenOid = res.state.battlefield.find(
      (oid) => lookupObject(res.state.objects, oid)?.card.name === 'Elemental',
    );
    expect(tokenOid).toBeDefined();
    expect(characteristicsOf(res.state, tokenOid!).power).toBe(2);
  });

  it('Bloodletter Quill draws and loses life equal to blood counters, and Gwafa prevents bribery creatures from combat', () => {
    const quill = parseCard({
      id: 'p41-quill',
      name: 'Bloodletter Quill',
      kind: 'artifact',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ generic: 3 }),
      colors: [],
      supertypes: [],
      subtypes: [],
      keywords: [],
      effects: [],
      costReduction: null,
      abilities: [
        {
          kind: 'activated',
          cost: {
            mana: mana({ generic: 2 }),
            tapSelf: true,
            sacrificeSelf: false,
            putCounterOnSelf: { counter: 'blood', count: 1 },
          },
          printedSourceReference: 'thisArtifact',
          effects: [{ kind: 'pareto41bActivatedAction', mode: 'bloodQuillDrawAndLoseLife' }],
        },
        {
          kind: 'activated',
          cost: { mana: mana({ U: 1, B: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto41bActivatedAction',
              mode: 'removeSelfCounter',
              counter: 'blood',
              sourceNoun: 'artifact',
            },
          ],
        },
      ],
    }) as ArtifactCard;

    const gwafa = parseCard({
      id: 'p41-gwafa',
      name: 'Gwafa Hazid, Profiteer',
      kind: 'creature',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ generic: 1, W: 1, U: 1 }),
      colors: ['W', 'U'],
      supertypes: ['legendary'],
      subtypes: ['Human', 'Rogue'],
      power: 2,
      toughness: 2,
      keywords: [],
      effects: [],
      costReduction: null,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ W: 1, U: 1 }), tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto41bActivatedAction',
              mode: 'gwafaBriberyCounter',
              target: { kind: 'targetCreatureYouDontControl' },
            },
          ],
        },
        { kind: 'staticGameRule', rule: 'briberyCountersCantAttackOrBlock' },
      ],
    }) as CreatureCard;

    const oppBeast = creature('Grizzly Bears', 2, 2);

    let res = scenario({
      seed: 'p41-quill-gwafa',
      active: 0,
      step: 'precombatMain',
      libraries: [
        [ISLAND, ISLAND, ISLAND],
        [ISLAND, ISLAND, ISLAND],
      ],
      battlefield: [
        { card: quill, controller: 0 },
        { card: gwafa, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: oppBeast, controller: 1 },
      ],
    });

    const quillOid = oidOf(res.state, 'Bloodletter Quill');
    const gwafaOid = oidOf(res.state, 'Gwafa Hazid, Profiteer');
    const bearOid = oidOf(res.state, 'Grizzly Bears');

    const drawAct = legalActions(res.state).find(
      (a) => a.type === 'activateAbility' && a.oid === quillOid && a.abilityIndex === 0,
    );
    expect(drawAct).toBeDefined();
    res = resolveAll(apply(res, drawAct!));
    expect(counterCount(lookupObject(res.state.objects, quillOid)!.counters, 'blood')).toBe(1);
    expect(res.state.players[0].life).toBe(19);
    expect(res.state.players[0].hand).toHaveLength(1);

    const gwafaAct = legalActions(res.state).find((a) => a.type === 'activateAbility' && a.oid === gwafaOid);
    expect(gwafaAct).toBeDefined();
    res = resolveAll(apply(res, gwafaAct!));
    expect(counterCount(lookupObject(res.state.objects, bearOid)!.counters, 'bribery')).toBe(1);
    expect(res.state.players[1].hand).toHaveLength(1);

    // Move to opponent turn's declareAttackers and verify Bribed Grizzly Bears cannot attack.
    for (let i = 0; i < 30; i += 1) {
      if (res.state.turn.active === 1 && res.state.turn.step === 'declareAttackers') break;
      const pass = legalActions(res.state).find((a) => a.type === 'passPriority');
      if (!pass) break;
      res = apply(res, pass);
    }
    const attackActions = legalActions(res.state).filter((a) => a.type === 'declareAttackers');
    expect(attackActions.some((a) => a.attackers.some((atk) => atk.oid === bearOid))).toBe(false);
  });

  it('Mazemind Tome exiles itself and gains 4 life on reaching 4 page counters', () => {
    const tome = parseCard({
      id: 'p41-tome',
      name: 'Mazemind Tome',
      kind: 'artifact',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ generic: 2 }),
      colors: [],
      supertypes: [],
      subtypes: ['Book'],
      keywords: [],
      effects: [],
      costReduction: null,
      abilities: [
        {
          kind: 'activated',
          cost: {
            mana: ZERO_MANA_COST,
            tapSelf: true,
            sacrificeSelf: false,
            putCounterOnSelf: { counter: 'page', count: 1 },
          },
          printedSourceReference: 'thisArtifact',
          effects: [{ kind: 'scry', count: 1 }],
        },
        {
          kind: 'activated',
          cost: {
            mana: mana({ generic: 2 }),
            tapSelf: true,
            sacrificeSelf: false,
            putCounterOnSelf: { counter: 'page', count: 1 },
          },
          printedSourceReference: 'thisArtifact',
          effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
        },
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'selfHasCountersAtLeast', counter: 'page', count: 4 },
          printedSourceReference: 'thisArtifact',
          effects: [{ kind: 'pareto41bTokenAndSpellAction', mode: 'mazemindExileAndGainLife' }],
        },
      ],
    }) as ArtifactCard;

    let res = scenario({
      seed: 'p41-mazemind',
      active: 0,
      step: 'precombatMain',
      libraries: [
        [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND],
        [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND],
      ],
      battlefield: [{ card: tome, controller: 0 }],
    });

    const tomeOid = oidOf(res.state, 'Mazemind Tome');
    for (let activation = 1; activation <= 4; activation += 1) {
      const scryAct = legalActions(res.state).find(
        (a) => a.type === 'activateAbility' && a.oid === tomeOid && a.abilityIndex === 0,
      );
      expect(scryAct).toBeDefined();
      res = apply(res, scryAct!);
      for (let i = 0; i < 30; i += 1) {
        const actions = legalActions(res.state);
        const scry = actions.find((a) => a.type === 'scry');
        if (scry) {
          res = apply(res, scry);
          continue;
        }
        if (res.state.stack.length === 0) break;
        const pass = actions.find((a) => a.type === 'passPriority');
        if (!pass) break;
        res = apply(res, pass);
      }
      if (activation < 4) {
        expect(lookupObject(res.state.objects, tomeOid)?.zone).toBe('battlefield');
        // End player 0's turn and advance back to player 0's next precombatMain.
        for (let i = 0; i < 80; i += 1) {
          const actions = legalActions(res.state);
          const next =
            actions.find((a) => a.type === 'passPriority') ??
            actions.find((a) => a.type === 'discard') ??
            actions.find((a) => a.type === 'declareAttackers' && a.attackers.length === 0) ??
            actions.find((a) => a.type === 'declareBlockers' && a.blocks.length === 0);
          if (!next) break;
          res = apply(res, next);
          if (
            res.state.turn.active === 0 &&
            res.state.turn.step === 'precombatMain' &&
            res.state.turn.priority === 0 &&
            !lookupObject(res.state.objects, tomeOid)?.tapped
          ) {
            break;
          }
        }
      }
    }
    expect(lookupObject(res.state.objects, tomeOid)?.zone).toBe('exile');
    expect(res.state.players[0].life).toBe(24);
  });

  it('Leyline of Singularity makes all nonland permanents legendary while lands remain nonlegendary', () => {
    const leyline = parseCard({
      id: 'p41-leyline-singularity',
      name: 'Leyline of Singularity',
      kind: 'enchantment',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ generic: 2, U: 2 }),
      colors: ['U'],
      supertypes: [],
      subtypes: [],
      keywords: [],
      effects: [],
      costReduction: null,
      openingHandAction: { kind: 'beginOnBattlefield', printedSourceReference: 'thisCard' },
      abilities: [{ kind: 'staticGameRule', rule: 'allNonlandPermanentsAreLegendary' }],
    }) as EnchantmentCard;

    const bear = creature('Grizzly Bears', 2, 2);
    const res = scenario({
      seed: 'p41-singularity',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: leyline, controller: 0 },
        { card: bear, controller: 1 },
        { card: ISLAND, controller: 1 },
      ],
    });

    const bearOid = oidOf(res.state, 'Grizzly Bears');
    const islandOid = oidOf(res.state, 'Island');
    expect(characteristicsOf(res.state, bearOid).supertypes).toContain('legendary');
    expect(characteristicsOf(res.state, islandOid).supertypes).not.toContain('legendary');
  });
});
