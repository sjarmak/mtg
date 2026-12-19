/**
 * Exhaustive regression suite proving `scoreEffectTargets` / `scoreTargets` in
 * `policies/target.ts` never throws on any `Effect['kind']` in
 * `EFFECT_CAPABILITIES`, including the three TestFlight Build 62 crashes:
 * - `revealTopPutCreaturesOntoBattlefieldRestGraveyard` (#6)
 * - `lookTopSelect` (#7)
 * - `doubleTargetCreaturePowerUntilEndOfTurn` (#16)
 */
import { describe, expect, it } from 'vitest';
import type { CardFilter, Effect, TargetFilter, TokenSpec } from '@mtg/dsl';
import { basicLand, EFFECT_CAPABILITIES, parseCard } from '@mtg/dsl';
import type { GameState, ObjectId, Target } from '@mtg/kernel';
import { lookupObject, scenario } from '@mtg/kernel';
import { DEFAULT_GREEDY_CONFIG } from '@mtg/sim';
import { scoreEffectTargets, scoreTargets } from '../src/policies/target';
import { creature, instant, sorcery } from './cards';

const config = DEFAULT_GREEDY_CONFIG;

function setupBoard(librarySize = 4): {
  state: GameState;
  mySmall: ObjectId;
  myBig: ObjectId;
  myArtifact: ObjectId;
  theirs: ObjectId;
  myGraveCard: ObjectId;
  theirGraveCard: ObjectId;
} {
  const mySmallCard = creature('My Bear', 2, 2);
  const myBigCard = creature('My Wurm', 5, 5);
  const myArtifactCard = parseCard({
    kind: 'artifact',
    id: 'tst-my-relic',
    name: 'My Relic',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 901 },
    manaCost: { generic: 2 },
    colors: [],
  });
  const theirCard = creature('Their Giant', 3, 3);
  const state = scenario({
    life: [20, 20],
    battlefield: [
      { card: mySmallCard, controller: 0 as const },
      { card: myBigCard, controller: 0 as const },
      { card: myArtifactCard, controller: 0 as const },
      { card: basicLand('Forest', 'TST', 902), controller: 0 as const },
      { card: basicLand('Island', 'TST', 903), controller: 0 as const },
      { card: theirCard, controller: 1 as const },
    ],
    hands: [
      [creature('Hand Grizzly', 2, 2)],
      [
        instant('Oppo Shock', [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }], { R: 1 }, [
          'R',
        ]),
      ],
    ],
    graveyards: [[creature('Dead Elf', 1, 1)], [creature('Dead Zombie', 2, 2)]],
    libraries: [
      Array.from({ length: librarySize }, (_, i) => creature(`Lib Card ${String(i)}`, 2, 2)),
      [creature('Oppo Top', 2, 2)],
    ],
  }).state;

  const find = (name: string): ObjectId =>
    state.battlefield.find((oid) => lookupObject(state.objects, oid)?.card.name === name)!;

  return {
    state,
    mySmall: find('My Bear'),
    myBig: find('My Wurm'),
    myArtifact: find('My Relic'),
    theirs: find('Their Giant'),
    myGraveCard: state.players[0].graveyard[0]!,
    theirGraveCard: state.players[1].graveyard[0]!,
  };
}

describe('TestFlight Build 62 reported scoring regressions', () => {
  it('scores revealTopPutCreaturesOntoBattlefieldRestGraveyard positively with cards in library and 0 when empty', () => {
    const effect: Effect = {
      kind: 'revealTopPutCreaturesOntoBattlefieldRestGraveyard',
      count: 6,
      maxCreatures: 1,
    };
    const full = setupBoard(6).state;
    const empty = setupBoard(0).state;
    const card = sorcery('See the Unwritten Test', [effect], { generic: 4, G: 2 }, ['G']);

    const fullScore = scoreTargets(full, 0, card, [null], config.cast, config.target, config.race);
    const emptyScore = scoreTargets(empty, 0, card, [null], config.cast, config.target, config.race);

    expect(fullScore).toBeGreaterThan(0);
    expect(emptyScore).toBe(0);
  });

  it('scores lookTopSelect positively and favors battlefield over hand', () => {
    const toHand: Effect = {
      kind: 'lookTopSelect',
      count: 4,
      filter: { cardTypes: ['creature'] },
      take: 1,
      destination: 'hand',
      rest: 'bottom',
    };
    const toBattlefield: Effect = {
      ...toHand,
      destination: 'battlefield',
    };
    const full = setupBoard(6).state;
    const empty = setupBoard(0).state;

    const handScore = scoreEffectTargets(full, 0, [toHand], [null], config.cast, config.target, config.race);
    const bfScore = scoreEffectTargets(
      full,
      0,
      [toBattlefield],
      [null],
      config.cast,
      config.target,
      config.race,
    );
    const emptyScore = scoreEffectTargets(
      empty,
      0,
      [toHand],
      [null],
      config.cast,
      config.target,
      config.race,
    );

    expect(handScore).toBeGreaterThan(0);
    expect(bfScore).toBeGreaterThan(handScore);
    expect(emptyScore).toBe(0);
  });

  it('scores doubleTargetCreaturePowerUntilEndOfTurn higher on our larger creature than our smaller one', () => {
    const effect: Effect = {
      kind: 'doubleTargetCreaturePowerUntilEndOfTurn',
      target: { kind: 'targetCreature' },
    };
    const { state, mySmall, myBig, theirs } = setupBoard();
    const card = instant('Double Power Test', [effect], { generic: 2, R: 1 }, ['R']);

    const bigScore = scoreTargets(
      state,
      0,
      card,
      [{ kind: 'permanent', oid: myBig }],
      config.cast,
      config.target,
      config.race,
    );
    const smallScore = scoreTargets(
      state,
      0,
      card,
      [{ kind: 'permanent', oid: mySmall }],
      config.cast,
      config.target,
      config.race,
    );
    const oppoScore = scoreTargets(
      state,
      0,
      card,
      [{ kind: 'permanent', oid: theirs }],
      config.cast,
      config.target,
      config.race,
    );

    expect(bigScore).toBeGreaterThan(smallScore);
    expect(smallScore).toBeGreaterThan(0);
    expect(oppoScore).toBeLessThan(0);
  });
});

describe('previously-unhandled EFFECT_CAPABILITIES variants in target.ts', () => {
  it('scores all unhandled pump, counters, animate, graveyardExile, discard, blink, and libraryDig variants without throwing', () => {
    const { state, mySmall, myBig, myArtifact, theirGraveCard } = setupBoard(5);
    const cardFilter: CardFilter = { cardTypes: ['creature'] };
    const samples: ReadonlyArray<readonly [Effect, Target | null]> = [
      [
        { kind: 'doublePowerAndToughness', target: { kind: 'targetCreature' } },
        { kind: 'permanent', oid: myBig },
      ],
      [
        { kind: 'attachSourceToTarget', target: { kind: 'targetCreatureYouControl' } },
        { kind: 'permanent', oid: mySmall },
      ],
      [
        {
          kind: 'conditionalGrantKeywordIfLegendary',
          keyword: 'lifelink',
          target: { kind: 'targetCreature' },
        },
        { kind: 'permanent', oid: mySmall },
      ],
      [
        {
          kind: 'putCounterThenOnAllControlledWithCounter',
          counter: 'plusOnePlusOne',
          target: { kind: 'targetCreature' },
        },
        { kind: 'permanent', oid: mySmall },
      ],
      [
        { kind: 'pumpTargetByArtifactCountPlusMinus', target: { kind: 'targetCreature' } },
        { kind: 'permanent', oid: mySmall },
      ],
      [
        {
          kind: 'grantDeathReturnTappedUntilEndOfTurn',
          target: { kind: 'targetCreature' },
          power: 2,
          toughness: 0,
        },
        { kind: 'permanent', oid: mySmall },
      ],
      [
        {
          kind: 'pumpHasteAndDelayedSacrifice',
          target: { kind: 'targetCreatureYouControl' },
          power: 2,
          toughness: 0,
        },
        { kind: 'permanent', oid: mySmall },
      ],
      [
        {
          kind: 'untapUpToAndPumpAll',
          target: { kind: 'targetCreature', count: 2 },
          power: 2,
          toughness: 2,
        },
        { kind: 'permanent', oid: mySmall },
      ],
      [
        {
          kind: 'pumpPerBasicLandTypeControlled',
          powerPer: 1,
          toughnessPer: 1,
          target: { kind: 'targetCreature' },
        },
        { kind: 'permanent', oid: mySmall },
      ],
      [
        { kind: 'pumpXAndFightUpToOneOpponentCreature', target: { kind: 'targetCreatureYouControl' } },
        { kind: 'permanent', oid: myBig },
      ],
      [
        {
          kind: 'pumpAndGrantTwoKeywordsUntilEndOfTurn',
          power: 2,
          toughness: 2,
          keywords: ['flying', 'firstStrike'],
          target: { kind: 'targetCreature' },
        },
        { kind: 'permanent', oid: mySmall },
      ],
      [
        {
          kind: 'grantProtectionFromOpponentsCreaturesUntilEndOfTurn',
          target: { kind: 'targetCreatureYouControl' },
        },
        { kind: 'permanent', oid: mySmall },
      ],
      [
        {
          kind: 'pumpGrantTrampleAndCombatDamageDrawUntilEndOfTurn',
          target: { kind: 'targetCreature' },
          power: 3,
          toughness: 3,
        },
        { kind: 'permanent', oid: myBig },
      ],
      [
        { kind: 'createRoleToken', role: 'monster', target: { kind: 'targetCreature' } },
        { kind: 'permanent', oid: mySmall },
      ],
      [
        { kind: 'movePlusOneCountersFromSelfToTarget', target: { kind: 'targetCreature' } },
        { kind: 'permanent', oid: mySmall },
      ],
      [{ kind: 'counterSpellUnlessPaysGreatestPower' }, null],
      [
        {
          kind: 'putCounterOnTargetAndOthersIfCastFromGraveyard',
          target: { kind: 'targetCreatureYouControl' },
          count: 1,
        },
        { kind: 'permanent', oid: mySmall },
      ],
      [
        {
          kind: 'putCounterAndGrantKeywordToCreatureOrVehicle',
          count: 1,
          keyword: 'trample',
          target: { kind: 'targetPermanentYouControl' },
        },
        { kind: 'permanent', oid: mySmall },
      ],
      [
        {
          kind: 'putCounterOnTargetThenTransformIfToughnessAtLeast',
          count: 1,
          minToughness: 4,
          printedSourceReference: 'thisEnchantment',
          target: { kind: 'targetCreatureYouControl' },
        },
        { kind: 'permanent', oid: mySmall },
      ],
      [{ kind: 'putCountersEqualToLifeGainedOnSelf' }, null],
      [
        {
          kind: 'exileGraveyardCardIfCreatureCounterAndGainLife',
          target: { kind: 'targetCardInAGraveyard' },
          life: 2,
        },
        { kind: 'card', oid: theirGraveCard },
      ],
      [
        {
          kind: 'exileGraveyardCreatureBecomeCopyKeepingAbility',
          target: { kind: 'targetCardInAGraveyard' },
        },
        { kind: 'card', oid: theirGraveCard },
      ],
      [
        { kind: 'chooseCardInHandDiscardRest', target: { kind: 'targetOpponent' } },
        { kind: 'player', player: 1 },
      ],
      [
        { kind: 'payAnyLifeRevealHandExileOne', target: { kind: 'targetOpponent' } },
        { kind: 'player', player: 1 },
      ],
      [
        { kind: 'defendingPlayerDiscards', count: 1 },
        { kind: 'player', player: 1 },
      ],
      [
        {
          kind: 'animateTargetArtifact',
          target: { kind: 'targetPermanentYouControl' },
          power: 5,
          toughness: 5,
        },
        { kind: 'permanent', oid: myArtifact },
      ],
      [
        {
          kind: 'grantActivatedAbilityWhileControlled',
          grantKind: 'tapDraw',
          target: { kind: 'targetArtifactYouControl' },
        },
        { kind: 'permanent', oid: myArtifact },
      ],
      [
        {
          kind: 'blinkPermanentWithCounter',
          target: { kind: 'targetCreature' },
          counter: 'plusOnePlusOne',
          count: 1,
        },
        { kind: 'permanent', oid: mySmall },
      ],
      [{ kind: 'lookAtTopMayPutLandOntoBattlefield' }, null],
      [
        {
          kind: 'searchLibraryConstrained',
          filter: cardFilter,
          destination: 'hand',
        },
        null,
      ],
    ];

    for (const [effect, target] of samples) {
      const score = scoreEffectTargets(
        state,
        0,
        [effect],
        [target],
        config.cast,
        config.target,
        config.race,
        2,
        myBig,
      );
      expect(Number.isFinite(score), `expected finite score for ${effect.kind}`).toBe(true);
    }
  });

  it('never throws for any targetScoring fallback arm across all EFFECT_CAPABILITIES entries', () => {
    const { state, mySmall, theirGraveCard } = setupBoard(4);
    const permanentTarget: Target = { kind: 'permanent', oid: mySmall };
    const playerTarget: Target = { kind: 'player', player: 1 };
    const cardTarget: Target = { kind: 'card', oid: theirGraveCard };
    const filter: TargetFilter = { cardTypes: ['creature'] };
    const token: TokenSpec = {
      name: 'Test Token',
      power: 1,
      toughness: 1,
      colors: ['W'],
      subtypes: ['Soldier'],
      keywords: [],
    };

    for (const [kind, cap] of Object.entries(EFFECT_CAPABILITIES)) {
      const stub = {
        kind,
        target: { kind: 'targetCreature' },
        amount: 1,
        creatureAmount: 1,
        count: 1,
        upTo: 1,
        power: 1,
        toughness: 1,
        powerPer: 1,
        toughnessPer: 1,
        life: 1,
        take: 1,
        maxCreatures: 1,
        counter: 'plusOnePlusOne',
        keyword: 'flying',
        keywords: ['flying', 'trample'],
        color: 'R',
        cardTypes: ['creature'],
        filter,
        produces: ['G'],
        distribution: 'fixed',
        destination: 'hand',
        rest: 'bottom',
        token,
        winEffects: [],
        loseEffects: [],
        emblem: { abilities: [] },
      } as unknown as Effect;

      const target =
        cap.targetScoring === 'graveyardExile'
          ? cardTarget
          : cap.targetScoring === 'discard' ||
              cap.targetScoring === 'chooseDiscard' ||
              cap.targetScoring === 'chooseFromRevealedHand' ||
              cap.targetScoring === 'gainLife' ||
              cap.targetScoring === 'draw' ||
              cap.targetScoring === 'loseLife' ||
              cap.targetScoring === 'loseGame' ||
              cap.targetScoring === 'mill' ||
              cap.targetScoring === 'graveyardPurge' ||
              cap.targetScoring === 'sacrifice' ||
              cap.targetScoring === 'setPlayerLife'
            ? playerTarget
            : permanentTarget;

      const score = scoreEffectTargets(
        state,
        0,
        [stub],
        [target],
        config.cast,
        config.target,
        config.race,
        2,
        mySmall,
      );
      expect(Number.isFinite(score), `expected finite score for ${kind} (${cap.targetScoring})`).toBe(true);
    }
  });
});
