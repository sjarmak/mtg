import {
  mana,
  parseCard,
  type CreatureCard,
  type EnchantmentCard,
  type InstantCard,
  type PlaneswalkerCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  characteristicsOf,
  counterCount,
  eventsOfType,
  legalActions,
  lookupObject,
  powerOf,
  scenario,
  toughnessOf,
  validateAction,
  type Action,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { artifact, creature, instant, MOUNTAIN, PLAINS, ISLAND, SWAMP, FOREST } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const SET = { code: 'P43', collectorNumber: 1 };

function passUntilEmpty(cur: ReduceResult): ReduceResult {
  let current = cur;
  for (let i = 0; i < 60; i += 1) {
    if (current.state.turn.awaiting !== null) break;
    if (current.state.stack.length === 0) break;
    const pass = legalActions(current.state).find((a) => a.type === 'passPriority');
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

function advanceUntil(
  cur: ReduceResult,
  predicate: (state: ReduceResult['state']) => boolean,
  maxSteps = 120,
): ReduceResult {
  let current = cur;
  for (let i = 0; i < maxSteps; i += 1) {
    if (predicate(current.state)) return current;
    const actions = legalActions(current.state);
    const pass = actions.find((a) => a.type === 'passPriority');
    if (pass) {
      current = apply(current, pass);
      continue;
    }
    const noAttackers = actions.find((a) => a.type === 'declareAttackers' && a.attackers.length === 0);
    if (noAttackers) {
      current = apply(current, noAttackers);
      continue;
    }
    const discard = actions.find((a) => a.type === 'discard');
    if (discard) {
      current = apply(current, discard);
      continue;
    }
    break;
  }
  return current;
}

describe("Pareto 43A: Dragon's Maze Limited & MTGO Legacy Cube 2021 closure mechanics", () => {
  it('Council of the Absolute: enforces noncreature/nonland choice, locks opponent, and discounts controller by {2}', () => {
    const council = parseCard({
      id: 'p43-council',
      name: 'Council of the Absolute',
      set: SET,
      rarity: 'mythic',
      kind: 'creature',
      manaCost: mana({ generic: 2, W: 1, U: 1 }),
      colors: ['W', 'U'],
      subtypes: ['Human', 'Advisor'],
      power: 2,
      toughness: 4,
      entryReplacement: { kind: 'chooseCardName', noncreature: true, nonland: true },
      abilities: [
        { kind: 'staticPlayerRule', players: 'eachOpponent', rule: 'opponentsCantCastChosenName' },
        { kind: 'staticPlayerRule', players: 'controller', rule: 'chosenNameSpellsYouCastCostTwoLess' },
      ],
    }) as CreatureCard;

    const divination = parseCard({
      id: 'p43-divination',
      name: 'Divination',
      set: SET,
      rarity: 'common',
      kind: 'sorcery',
      manaCost: mana({ generic: 2, U: 1 }),
      colors: ['U'],
      effects: [{ kind: 'drawCards', count: 2, target: { kind: 'noTarget' } }],
    }) as SorceryCard;

    const bear = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });

    const base = scenario({
      seed: 'p43-council',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: bear, controller: 0 },
        { card: ISLAND, controller: 1 },
        { card: ISLAND, controller: 1 },
        { card: ISLAND, controller: 1 },
      ],
      hands: [[council, divination], [divination]],
      libraries: [
        [ISLAND, ISLAND, ISLAND],
        [ISLAND, ISLAND, ISLAND],
      ],
    });

    const councilHandOid = handOidOf(base.state, 0, 'Council of the Absolute');
    let res = apply(base, { type: 'castSpell', player: 0, oid: councilHandOid, targets: [] });
    res = passUntilEmpty(res);
    expect(res.state.turn.awaiting).toBe('cardName');

    // Must reject land names and creature names.
    expect(validateAction(res.state, { type: 'chooseCardName', player: 0, name: 'Island' })).not.toBeNull();
    expect(
      validateAction(res.state, { type: 'chooseCardName', player: 0, name: 'Grizzly Bears' }),
    ).not.toBeNull();

    // Accepts noncreature, nonland card name.
    expect(validateAction(res.state, { type: 'chooseCardName', player: 0, name: 'Divination' })).toBeNull();
    res = apply(res, { type: 'chooseCardName', player: 0, name: 'Divination' });

    // Controller has 1 untapped Island left; Divination ({2}{U}) costs only {U} with Council's {2} discount.
    const myDiv = handOidOf(res.state, 0, 'Divination');
    const castMyDiv = legalActions(res.state).find((a) => a.type === 'castSpell' && a.oid === myDiv);
    expect(castMyDiv).toBeDefined();
    res = passUntilEmpty(apply(res, castMyDiv!));
    expect(res.state.players[0].hand.length).toBe(2);

    // Advance to opponent's main phase: opponent cannot cast Divination even with 3 untapped Islands.
    res = advanceUntil(res, (s) => s.turn.active === 1 && s.turn.step === 'precombatMain');
    const oppDiv = handOidOf(res.state, 1, 'Divination');
    const oppCanCast = legalActions(res.state).some((a) => a.type === 'castSpell' && a.oid === oppDiv);
    expect(oppCanCast).toBe(false);
  });

  it('Dragonshift: single target and Overload transform creatures into 4/4 U/R Dragons losing abilities and gaining flying', () => {
    const dragonshift = parseCard({
      id: 'p43-dragonshift',
      name: 'Dragonshift',
      set: SET,
      rarity: 'rare',
      kind: 'instant',
      manaCost: mana({ generic: 1, U: 1, R: 1 }),
      colors: ['U', 'R'],
      effects: [
        {
          kind: 'pareto43aDgmLegacyAction',
          mode: 'dragonshiftTransform',
          target: { kind: 'targetCreatureYouControl' },
        },
      ],
      overload: {
        cost: mana({ generic: 3, U: 2, R: 2 }),
        effects: [
          {
            kind: 'pareto43aDgmLegacyAction',
            mode: 'dragonshiftTransform',
            target: { kind: 'noTarget' },
            scope: 'permanentsYouControl',
            scopeFilter: { cardTypes: ['creature'] },
          },
        ],
      },
      printedOverloadReminder: true,
    }) as InstantCard;

    const elfA = creature('Vigilant Elf', 1, 1, {
      cost: { G: 1 },
      subtypes: ['Elf'],
      keywords: ['vigilance', 'deathtouch'],
    });
    const elfB = creature('Second Elf', 2, 2, {
      cost: { generic: 1, G: 1 },
      subtypes: ['Elf'],
      keywords: ['trample'],
    });
    const oppBear = creature('Opponent Bear', 2, 2, { cost: { generic: 1, G: 1 } });

    // Ordinary single-target cast
    let single = scenario({
      seed: 'p43-dragonshift-single',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: elfA, controller: 0 },
        { card: elfB, controller: 0 },
        { card: oppBear, controller: 1 },
      ],
      hands: [[dragonshift], []],
    });
    const aOid = oidOf(single.state, 'Vigilant Elf');
    const bOid = oidOf(single.state, 'Second Elf');
    const shiftOid = handOidOf(single.state, 0, 'Dragonshift');
    single = passUntilEmpty(
      apply(single, {
        type: 'castSpell',
        player: 0,
        oid: shiftOid,
        castingCost: 'mana',
        targets: [{ kind: 'permanent', oid: aOid }],
      }),
    );

    const aChars = characteristicsOf(single.state, aOid);
    expect(aChars.power).toBe(4);
    expect(aChars.toughness).toBe(4);
    expect(aChars.colors).toEqual(['U', 'R']);
    expect(aChars.subtypes).toEqual(['Dragon']);
    expect(aChars.keywords).toEqual(['flying']);
    expect(characteristicsOf(single.state, bOid).power).toBe(2);

    // Overloaded cast transforms both controlled creatures, not opponent's
    let overloaded = scenario({
      seed: 'p43-dragonshift-overload',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: elfA, controller: 0 },
        { card: elfB, controller: 0 },
        { card: oppBear, controller: 1 },
      ],
      hands: [[dragonshift], []],
    });
    const ovA = oidOf(overloaded.state, 'Vigilant Elf');
    const ovB = oidOf(overloaded.state, 'Second Elf');
    const ovOpp = oidOf(overloaded.state, 'Opponent Bear');
    const ovShift = handOidOf(overloaded.state, 0, 'Dragonshift');
    overloaded = passUntilEmpty(
      apply(overloaded, {
        type: 'castSpell',
        player: 0,
        oid: ovShift,
        castingCost: 'overload',
        targets: [null],
      }),
    );
    expect(characteristicsOf(overloaded.state, ovA).subtypes).toEqual(['Dragon']);
    expect(characteristicsOf(overloaded.state, ovA).keywords).toEqual(['flying']);
    expect(powerOf(overloaded.state, ovA)).toBe(4);
    expect(characteristicsOf(overloaded.state, ovB).subtypes).toEqual(['Dragon']);
    expect(characteristicsOf(overloaded.state, ovB).keywords).toEqual(['flying']);
    expect(powerOf(overloaded.state, ovB)).toBe(4);
    expect(powerOf(overloaded.state, ovOpp)).toBe(2);
  });

  it('Hidden Strings: taps opponent permanent and untaps own tapped permanent across two distinct targets', () => {
    const hiddenStrings = parseCard({
      id: 'p43-hidden-strings',
      name: 'Hidden Strings',
      set: SET,
      rarity: 'common',
      kind: 'sorcery',
      manaCost: mana({ generic: 1, U: 1 }),
      colors: ['U'],
      cipher: true,
      printedKeywordReminders: ['cipher'],
      effects: [
        {
          kind: 'pareto43aDgmLegacyAction',
          mode: 'mayTapOrUntapTwoPermanents',
          target: { kind: 'targetPermanent', count: 2, minimum: 2 },
        },
      ],
    }) as SorceryCard;

    const oppCreature = creature('Hill Giant', 3, 3, { cost: { generic: 3, R: 1 } });

    let res = scenario({
      seed: 'p43-hidden-strings',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: oppCreature, controller: 1 },
      ],
      hands: [[hiddenStrings], []],
    });

    const hsOid = handOidOf(res.state, 0, 'Hidden Strings');
    const myIsland = res.state.battlefield.find(
      (oid) => lookupObject(res.state.objects, oid)?.controller === 0,
    )!;
    const giantOid = oidOf(res.state, 'Hill Giant');

    res = passUntilEmpty(
      apply(res, {
        type: 'castSpell',
        player: 0,
        oid: hsOid,
        targets: [null],
        multiTargets: {
          0: [
            { kind: 'permanent', oid: myIsland },
            { kind: 'permanent', oid: giantOid },
          ],
        },
      }),
    );

    // My Island was tapped to pay for Hidden Strings and got untapped; opponent's Hill Giant got tapped.
    expect(lookupObject(res.state.objects, myIsland)?.tapped).toBe(false);
    expect(lookupObject(res.state.objects, giantOid)?.tapped).toBe(true);
  });

  it("Krasis Incubation: paying {1}{G}{U} and returning Aura to owner's hand puts two +1/+1 counters on enchanted creature (CR 608.2h)", () => {
    const krasis = parseCard({
      id: 'p43-krasis-incubation',
      name: 'Krasis Incubation',
      set: SET,
      rarity: 'uncommon',
      kind: 'enchantment',
      manaCost: mana({ generic: 2, G: 1, U: 1 }),
      colors: ['G', 'U'],
      subtypes: ['Aura'],
      aura: {
        enchant: 'creature',
        modifications: [{ kind: 'cantAttack' }, { kind: 'cantBlock' }, { kind: 'cantActivateAbilities' }],
      },
      abilities: [
        {
          kind: 'activated',
          cost: {
            mana: mana({ generic: 1, G: 1, U: 1 }),
            tapSelf: false,
            sacrificeSelf: false,
            returnSelfToOwnerHand: true,
          },
          printedSourceReference: 'thisAura',
          effects: [
            {
              kind: 'putCounters',
              counter: 'plusOnePlusOne',
              count: 2,
              target: { kind: 'enchantedCreature' },
            },
          ],
        },
      ],
    }) as EnchantmentCard;

    const host = creature('Centaur Courser', 3, 3, { cost: { generic: 2, G: 1 } });

    let res = scenario({
      seed: 'p43-krasis',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: host, controller: 0 },
      ],
      hands: [[krasis], []],
    });

    const hostOid = oidOf(res.state, 'Centaur Courser');
    const krasisHand = handOidOf(res.state, 0, 'Krasis Incubation');
    res = passUntilEmpty(
      apply(res, {
        type: 'castSpell',
        player: 0,
        oid: krasisHand,
        targets: [{ kind: 'permanent', oid: hostOid }],
      }),
    );

    const auraOid = oidOf(res.state, 'Krasis Incubation');
    const activate = legalActions(res.state).find((a) => a.type === 'activateAbility' && a.oid === auraOid);
    expect(activate).toBeDefined();
    res = passUntilEmpty(apply(res, activate!));

    expect(lookupObject(res.state.objects, auraOid)?.zone).toBe('hand');
    expect(counterCount(lookupObject(res.state.objects, hostOid)!.counters, 'plusOnePlusOne')).toBe(2);
    expect(powerOf(res.state, hostOid)).toBe(5);
    expect(toughnessOf(res.state, hostOid)).toBe(5);
  });

  it('Ral Zarek: +1 taps first and untaps second permanent; -7 flips 5 coins and queues extra turns for heads', () => {
    const ral = parseCard({
      id: 'p43-ral-zarek',
      name: 'Ral Zarek',
      set: SET,
      rarity: 'mythic',
      kind: 'planeswalker',
      supertypes: ['legendary'],
      subtypes: ['Ral'],
      manaCost: mana({ generic: 2, U: 1, R: 1 }),
      colors: ['U', 'R'],
      startingLoyalty: 4,
      printedLoyaltyUnbracketed: true,
      abilities: [
        {
          kind: 'activated',
          loyaltyCost: 1,
          cost: { mana: mana({}) },
          effects: [
            {
              kind: 'pareto43aDgmLegacyAction',
              mode: 'tapThenUntapAnotherPermanent',
              target: { kind: 'targetPermanent', count: 2, minimum: 2 },
            },
          ],
        },
        {
          kind: 'activated',
          loyaltyCost: -2,
          cost: { mana: mana({}) },
          effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
        },
        {
          kind: 'activated',
          loyaltyCost: -7,
          cost: { mana: mana({}) },
          effects: [
            {
              kind: 'pareto43aDgmLegacyAction',
              mode: 'flipCoinsExtraTurns',
              count: 5,
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
    }) as PlaneswalkerCard;

    const myTapped = creature('My Tapped Bear', 2, 2, { cost: { generic: 1, G: 1 } });
    const oppUntapped = creature('Opp Untapped Bear', 2, 2, { cost: { generic: 1, G: 1 } });

    let res = scenario({
      seed: 'p43-ral-plus1',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: ral, controller: 0 },
        { card: myTapped, controller: 0, tapped: true },
        { card: oppUntapped, controller: 1 },
      ],
    });

    const ralOid = oidOf(res.state, 'Ral Zarek');
    const myBearOid = oidOf(res.state, 'My Tapped Bear');
    const oppBearOid = oidOf(res.state, 'Opp Untapped Bear');

    res = passUntilEmpty(
      apply(res, {
        type: 'activateAbility',
        player: 0,
        oid: ralOid,
        abilityIndex: 0,
        targets: [null],
        sacrifices: [],
        multiTargets: {
          0: [
            { kind: 'permanent', oid: oppBearOid },
            { kind: 'permanent', oid: myBearOid },
          ],
        },
      }),
    );

    expect(lookupObject(res.state.objects, oppBearOid)?.tapped).toBe(true);
    expect(lookupObject(res.state.objects, myBearOid)?.tapped).toBe(false);
    expect(counterCount(lookupObject(res.state.objects, ralOid)!.counters, 'loyalty')).toBe(5);

    // Ultimate (-7): start Ral at 7 loyalty and activate -7
    const ralUlt = { ...ral, startingLoyalty: 7 };
    const ult = scenario({
      seed: 'p43-ral-ult',
      active: 0,
      step: 'precombatMain',
      battlefield: [{ card: ralUlt, controller: 0 }],
    });
    const ultRalOid = oidOf(ult.state, 'Ral Zarek');
    const ultResult = passUntilEmpty(
      apply(ult, {
        type: 'activateAbility',
        player: 0,
        oid: ultRalOid,
        abilityIndex: 2,
        targets: [null],
        sacrifices: [],
      }),
    );

    const flips = eventsOfType(ultResult.events, 'coinFlipped');
    expect(flips.length).toBe(5);
    const heads = flips.filter((e) => e.result === 'win').length;
    expect(ultResult.state.extraTurnSequence?.queue.length ?? 0).toBe(heads);
    if (heads > 0) {
      expect(ultResult.state.extraTurnSequence?.queue.every((p) => p === 0)).toBe(true);
    }
  });

  it('Trait Doctoring: changes a basic land subtype on target permanent until end of turn', () => {
    const traitDoctoring = parseCard({
      id: 'p43-trait-doctoring',
      name: 'Trait Doctoring',
      set: SET,
      rarity: 'rare',
      kind: 'sorcery',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      cipher: true,
      printedKeywordReminders: ['cipher'],
      effects: [
        {
          kind: 'pareto43aDgmLegacyAction',
          mode: 'changeTextColorOrBasicLandTypeUntilEot',
          target: { kind: 'targetPermanent' },
        },
      ],
    }) as SorceryCard;

    let res = scenario({
      seed: 'p43-trait-doctoring',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: PLAINS, controller: 0 },
      ],
      hands: [[traitDoctoring], []],
    });

    const tdOid = handOidOf(res.state, 0, 'Trait Doctoring');
    const plainsOid = oidOf(res.state, 'Plains');
    expect(characteristicsOf(res.state, plainsOid).subtypes).toContain('Plains');

    res = passUntilEmpty(
      apply(res, {
        type: 'castSpell',
        player: 0,
        oid: tdOid,
        targets: [{ kind: 'permanent', oid: plainsOid }],
      }),
    );

    expect(characteristicsOf(res.state, plainsOid).subtypes).toContain('Island');
    expect(characteristicsOf(res.state, plainsOid).subtypes).not.toContain('Plains');
  });

  it('Emrakul, the Promised End: discounts by distinct graveyard card types and controls opponent next turn + extra turn after', () => {
    const emrakul = parseCard({
      id: 'p43-emrakul',
      name: 'Emrakul, the Promised End',
      set: SET,
      rarity: 'mythic',
      kind: 'creature',
      supertypes: ['legendary'],
      subtypes: ['Eldrazi'],
      manaCost: mana({ generic: 13 }),
      colors: [],
      power: 13,
      toughness: 13,
      selfCostReduction: { amount: 1, forEachCardTypeInYourGraveyard: true },
      keywords: ['flying', 'trample'],
      keywordAbilities: [{ kind: 'protection', quality: { kind: 'cardType', cardType: 'instant' } }],
      abilities: [
        {
          kind: 'triggered',
          condition: 'youCastThisSpell',
          effects: [
            {
              kind: 'pareto43aDgmLegacyAction',
              mode: 'controlOpponentNextTurnThenExtraTurn',
              target: { kind: 'targetOpponent' },
            },
          ],
        },
      ],
    }) as CreatureCard;

    const gyCreature1 = creature('Bear A', 2, 2);
    const gyCreature2 = creature('Bear B', 2, 2);
    const gyArtifact = artifact('Relic');
    const gyInstant = instant('Ping', [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }]);

    // 4 distinct card types in graveyard (land, creature, artifact, instant) -> {13} reduced by {4} to {9}
    let res = scenario({
      seed: 'p43-emrakul',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
      ],
      graveyards: [[PLAINS, gyCreature1, gyCreature2, gyArtifact, gyInstant], []],
      hands: [[emrakul], []],
      libraries: [
        [ISLAND, ISLAND, ISLAND, ISLAND],
        [PLAINS, PLAINS, PLAINS, PLAINS],
      ],
    });

    const emOid = handOidOf(res.state, 0, 'Emrakul, the Promised End');
    const castAction = legalActions(res.state).find((a) => a.type === 'castSpell' && a.oid === emOid);
    expect(castAction).toBeDefined();

    res = apply(res, castAction!);
    const targetOpp = legalActions(res.state).find((a) => a.type === 'chooseTriggerTargets');
    if (targetOpp !== undefined) {
      res = apply(res, targetOpp);
    }
    res = passUntilEmpty(res);
    expect(lookupObject(res.state.objects, emOid)?.zone).toBe('battlefield');
    expect(res.state.pendingTurnControls).toEqual([{ target: 1, controller: 0, extraTurnAfter: true }]);

    // Advance into opponent's next turn: player 0 controls player 1's turn,
    // and player 1's extra turn is queued for right after.
    res = advanceUntil(res, (s) => s.turn.active === 1 && s.turn.step === 'precombatMain');
    expect(res.state.activeTurnControl).toEqual({ controlledPlayer: 1, controller: 0 });
    expect(res.state.extraTurnSequence?.queue[0]).toBe(1);
    const controlledTurnNumber = res.state.turn.number;

    // Advance to the next turn after the controlled turn: opponent takes their extra turn uncontrolled.
    res = advanceUntil(res, (s) => s.turn.number > controlledTurnNumber && s.turn.step === 'precombatMain');
    expect(res.state.turn.active).toBe(1);
    expect(res.state.activeTurnControl).toBeUndefined();
  });

  it('Sawtusk Demolisher: mutates over non-Human creature you own, triggers mutate removal + 3/3 Beast, and falls back to creature on illegal target (CR 702.140)', () => {
    const sawtusk = parseCard({
      id: 'p43-sawtusk-demolisher',
      name: 'Sawtusk Demolisher',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      manaCost: mana({ generic: 4, G: 2 }),
      colors: ['G'],
      subtypes: ['Beast'],
      power: 6,
      toughness: 6,
      keywords: ['trample'],
      keywordAbilities: [{ kind: 'mutate', cost: mana({ generic: 3, G: 1 }), printedReminder: true }],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfMutates',
          printedSourceReference: 'thisCreature',
          effects: [
            {
              kind: 'pareto43aDgmLegacyAction',
              mode: 'destroyNoncreaturePermanentControllerCreatesBeast',
              target: { kind: 'targetPermanent', filter: { excludeCardTypes: ['creature'] } },
            },
          ],
        },
      ],
    }) as CreatureCard;

    const bird = creature('Storm Crow', 1, 2, {
      cost: { generic: 1, U: 1 },
      subtypes: ['Bird'],
      keywords: ['flying'],
    });
    const human = creature('Town Guard', 1, 1, {
      cost: { W: 1 },
      subtypes: ['Human', 'Soldier'],
    });
    const oppArtifact = artifact('Sol Ring');

    let res = scenario({
      seed: 'p43-sawtusk',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: bird, controller: 0 },
        { card: human, controller: 0 },
        { card: oppArtifact, controller: 1 },
      ],
      hands: [[sawtusk], []],
    });

    const sawtuskHand = handOidOf(res.state, 0, 'Sawtusk Demolisher');
    const birdOid = oidOf(res.state, 'Storm Crow');
    const humanOid = oidOf(res.state, 'Town Guard');
    const ringOid = oidOf(res.state, 'Sol Ring');

    // Cannot mutate onto a Human creature
    const badMutate: Action = {
      type: 'castSpell',
      player: 0,
      oid: sawtuskHand,
      castingCost: 'mutate',
      targets: [{ kind: 'permanent', oid: humanOid }],
    };
    expect(validateAction(res.state, badMutate)).not.toBeNull();

    // Can mutate onto non-Human Storm Crow for {3}{G}
    const mutateCast = legalActions(res.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === sawtuskHand &&
        a.castingCost === 'mutate' &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === birdOid,
    );
    expect(mutateCast).toBeDefined();
    res = apply(res, mutateCast!);
    res = passUntilEmpty(res);
    const targetRing = legalActions(res.state).find(
      (a) =>
        a.type === 'chooseTriggerTargets' &&
        a.targets.some((t) => t?.kind === 'permanent' && t.oid === ringOid),
    );
    expect(targetRing).toBeDefined();
    res = apply(res, targetRing!);
    res = passUntilEmpty(res);

    // Merged permanent has Sawtusk Demolisher's 6/6 Beast + trample AND Storm Crow's flying underneath!
    const mergedChars = characteristicsOf(res.state, birdOid);
    expect(mergedChars.power).toBe(6);
    expect(mergedChars.toughness).toBe(6);
    expect(mergedChars.subtypes).toEqual(['Beast']);
    expect(mergedChars.keywords).toContain('trample');
    expect(mergedChars.keywords).toContain('flying');

    // Mutate trigger destroyed Sol Ring and gave opponent a 3/3 green Beast token
    expect(lookupObject(res.state.objects, ringOid)?.zone).toBe('graveyard');
    const oppBeast = res.state.battlefield.find(
      (oid) =>
        lookupObject(res.state.objects, oid)?.controller === 1 &&
        lookupObject(res.state.objects, oid)?.token === true &&
        characteristicsOf(res.state, oid).subtypes.includes('Beast'),
    );
    expect(oppBeast).toBeDefined();
    expect(powerOf(res.state, oppBeast!)).toBe(3);
    expect(toughnessOf(res.state, oppBeast!)).toBe(3);

    // CR 702.140b: if mutate target is destroyed in response, Sawtusk Demolisher still enters as a 6/6 creature
    const killBird = instant(
      'Dark Removal',
      [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
      { B: 1 },
    );
    let fizzleFallback = scenario({
      seed: 'p43-sawtusk-fallback',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: bird, controller: 0 },
        { card: SWAMP, controller: 1 },
      ],
      hands: [[sawtusk], [killBird]],
    });
    const fbBird = oidOf(fizzleFallback.state, 'Storm Crow');
    const fbSawtusk = handOidOf(fizzleFallback.state, 0, 'Sawtusk Demolisher');
    const fbKill = handOidOf(fizzleFallback.state, 1, 'Dark Removal');

    fizzleFallback = apply(fizzleFallback, {
      type: 'castSpell',
      player: 0,
      oid: fbSawtusk,
      castingCost: 'mutate',
      targets: [{ kind: 'permanent', oid: fbBird }],
    });
    fizzleFallback = apply(fizzleFallback, { type: 'passPriority', player: 0 });
    fizzleFallback = apply(fizzleFallback, {
      type: 'castSpell',
      player: 1,
      oid: fbKill,
      targets: [{ kind: 'permanent', oid: fbBird }],
    });
    fizzleFallback = passUntilEmpty(fizzleFallback);

    expect(lookupObject(fizzleFallback.state.objects, fbBird)?.zone).toBe('graveyard');
    expect(lookupObject(fizzleFallback.state.objects, fbSawtusk)?.zone).toBe('battlefield');
    expect(powerOf(fizzleFallback.state, fbSawtusk)).toBe(6);
    expect(toughnessOf(fizzleFallback.state, fbSawtusk)).toBe(6);
  });
});
