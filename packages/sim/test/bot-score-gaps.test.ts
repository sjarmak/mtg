/**
 * Three effect kinds whose capability rows point at a scoring arm that did not
 * know them, from the seeded sweep's newly compiled content: the werewolves
 * deck's `dealDamageToTargetAndControlledCreature`, AVR's
 * `preventNextDamageToYouAndPermanentsAndRetaliate`, and M10's Capricious
 * Efreet `destroyOneOfTargetsAtRandom`. Each used to throw out of
 * `scoreTargets`; scored here through the exported entry point.
 */
import { describe, expect, it } from 'vitest';
import { mana, parseCard, type Effect } from '@mtg/dsl';
import type { GameState, ObjectId } from '@mtg/kernel';
import { lookupObject, scenario } from '@mtg/kernel';
import { DEFAULT_GREEDY_CONFIG } from '@mtg/sim';
import { scoreEffectTargets, scoreTargets } from '../src/policies/target';
import { creature, sorcery } from './cards';

const config = DEFAULT_GREEDY_CONFIG;

function board(): { state: GameState; mine: ObjectId; theirs: ObjectId } {
  const state = scenario({
    life: [20, 20],
    battlefield: [
      { card: creature('My Bear', 2, 2), controller: 0 as const },
      { card: creature('Their Bear', 2, 2), controller: 1 as const },
    ],
  }).state;
  const find = (name: string) =>
    state.battlefield.find((oid) => lookupObject(state.objects, oid)?.card.name === name)!;
  return { state, mine: find('My Bear'), theirs: find('Their Bear') };
}

describe('dealDamageToTargetAndControlledCreature scoring', () => {
  const FLARE: Effect = {
    kind: 'dealDamageToTargetAndControlledCreature',
    amount: 3,
    creatureAmount: 1,
    target: { kind: 'targetPlayerOrPlaneswalker' },
    opponentPlayerOrPlaneswalkerOnly: true,
  };

  it('prices the player at amount and the controlled creature at creatureAmount', () => {
    const { state, theirs } = board();
    const card = sorcery('Flare', [FLARE], { generic: 2, R: 1 }, ['R']);
    const face = scoreTargets(
      state,
      0,
      card,
      [{ kind: 'player', player: 1 }],
      config.cast,
      config.target,
      config.race,
    );
    const body = scoreTargets(
      state,
      0,
      card,
      [{ kind: 'permanent', oid: theirs }],
      config.cast,
      config.target,
      config.race,
    );
    expect(face).toBeCloseTo(3 * config.target.faceDamageWeight);
    expect(body).toBeGreaterThan(0);
    expect(face).toBeGreaterThan(body);
  });
});

describe('preventNextDamageToYouAndPermanentsAndRetaliate scoring', () => {
  const DEFLECTION: Effect = {
    kind: 'preventNextDamageToYouAndPermanentsAndRetaliate',
    amount: { kind: 'chosenX' },
    target: { kind: 'anyTarget' },
  };

  it('prices the retaliation damage at the announced X', () => {
    const { state } = board();
    const card = parseCard({
      kind: 'sorcery',
      id: 'tst-deflection',
      name: 'Deflection',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 1 },
      manaCost: mana({ W: 1, hasX: true }),
      colors: ['W'],
      effects: [DEFLECTION],
    } as never);
    expect(
      scoreTargets(
        state,
        0,
        card,
        [{ kind: 'player', player: 1 }],
        config.cast,
        config.target,
        config.race,
        3,
      ),
    ).toBeCloseTo(3 * config.target.faceDamageWeight);
  });
});

describe('destroyOneOfTargetsAtRandom scoring', () => {
  const EFREET: Effect = {
    kind: 'destroyOneOfTargetsAtRandom',
    target: { kind: 'targetPermanentYouControl' },
    secondaryTarget: { kind: 'targetNonlandPermanentYouDontControl', count: 2 },
  };

  it('is the average of destroying each chosen target, so adding their bodies raises it', () => {
    const { state, mine, theirs } = board();
    const card = sorcery('Efreet', [EFREET], { generic: 2, R: 1 }, ['R']);
    const alone = scoreTargets(
      state,
      0,
      card,
      [{ kind: 'permanent', oid: mine }],
      config.cast,
      config.target,
      config.race,
      0,
      null,
      { 0: [{ kind: 'permanent', oid: mine }] },
    );
    const withTheirs = scoreTargets(
      state,
      0,
      card,
      [{ kind: 'permanent', oid: mine }],
      config.cast,
      config.target,
      config.race,
      0,
      null,
      {
        0: [
          { kind: 'permanent', oid: mine },
          { kind: 'permanent', oid: theirs },
        ],
      },
    );
    expect(alone).toBeLessThan(0);
    expect(withTheirs).toBeGreaterThan(alone);
  });
});

describe('damageTargetAndControlledCreatureCantBlock scoring', () => {
  const CHANDRA: Effect = { kind: 'damageTargetAndControlledCreatureCantBlock', amount: 1 };

  it('prices the player and the controlled creature at the same amount', () => {
    const { state, theirs } = board();
    const card = sorcery('Chandra', [CHANDRA], { generic: 3, R: 1 }, ['R']);
    const face = scoreTargets(
      state,
      0,
      card,
      [{ kind: 'player', player: 1 }],
      config.cast,
      config.target,
      config.race,
    );
    const body = scoreTargets(
      state,
      0,
      card,
      [{ kind: 'permanent', oid: theirs }],
      config.cast,
      config.target,
      config.race,
    );
    expect(face).toBeCloseTo(config.target.faceDamageWeight);
    expect(body).toBeGreaterThan(0);
  });
});

describe('grantColorCreaturesProtectionFromChosenColorUntilEndOfTurn scoring', () => {
  const BRAVE: Effect = {
    kind: 'grantColorCreaturesProtectionFromChosenColorUntilEndOfTurn',
    color: 'W',
  };

  it('prices the seat own creatures of the named color and not the others', () => {
    const white = creature('White Bear', 2, 2, [], { W: 1 }, ['W']);
    const red = creature('Red Bear', 2, 2, [], { R: 1 }, ['R']);
    const state = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: white, controller: 0 as const, summoningSick: false },
        { card: red, controller: 0 as const, summoningSick: false },
      ],
    }).state;
    const card = sorcery('Brave the Elements', [BRAVE], { W: 1 }, ['W']);
    const both = scoreTargets(state, 0, card, [], config.cast, config.target, config.race);
    const onlyWhite = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [{ card: white, controller: 0 as const, summoningSick: false }],
    }).state;
    const one = scoreTargets(onlyWhite, 0, card, [], config.cast, config.target, config.race);
    expect(one).toBeGreaterThan(0);
    expect(both).toBeCloseTo(one);
  });
});

describe('lookAtTopXPutOneHandRestBottom scoring', () => {
  const DIG: Effect = { kind: 'lookAtTopXPutOneHandRestBottom', counter: 'charge' };

  it('scores cardDrawValue when the source has charge counters and a non-empty library, else zero', () => {
    const libraryCard = creature('Library Bear', 2, 2);
    const artifact = parseCard({
      kind: 'artifact',
      id: 'tst-shrine',
      name: 'Test Shrine',
      rarity: 'uncommon',
      set: { code: 'TST', collectorNumber: 2 },
      manaCost: mana({ generic: 2 }),
      colors: [],
    } as never);
    const withCounters = scenario({
      life: [20, 20],
      libraries: [[libraryCard], []],
      battlefield: [{ card: artifact, controller: 0 as const, charge: 2 }],
    }).state;
    const sourceWithCounters = withCounters.battlefield[0]!;
    expect(
      scoreEffectTargets(
        withCounters,
        0,
        [DIG],
        [null],
        config.cast,
        config.target,
        config.race,
        0,
        sourceWithCounters,
      ),
    ).toBeCloseTo(config.target.cardDrawValue);

    const withoutCounters = scenario({
      life: [20, 20],
      libraries: [[libraryCard], []],
      battlefield: [{ card: artifact, controller: 0 as const }],
    }).state;
    const sourceWithoutCounters = withoutCounters.battlefield[0]!;
    expect(
      scoreEffectTargets(
        withoutCounters,
        0,
        [DIG],
        [null],
        config.cast,
        config.target,
        config.race,
        0,
        sourceWithoutCounters,
      ),
    ).toBe(0);

    const emptyLibrary = scenario({
      life: [20, 20],
      libraries: [[], []],
      battlefield: [{ card: artifact, controller: 0 as const, charge: 2 }],
    }).state;
    expect(
      scoreEffectTargets(
        emptyLibrary,
        0,
        [DIG],
        [null],
        config.cast,
        config.target,
        config.race,
        0,
        emptyLibrary.battlefield[0]!,
      ),
    ).toBe(0);
  });
});

describe('exileMatchingNameFromOwnerZones scoring', () => {
  const EXTRACT: Effect = {
    kind: 'exileMatchingNameFromOwnerZones',
    target: { kind: 'targetCardInAGraveyard' },
  };

  it('rewards targeting an opponent graveyard card and penalizes targeting own graveyard', () => {
    const myDead = creature('My Dead Bear', 2, 2);
    const theirDead = creature('Their Dead Bear', 2, 2);
    const state = scenario({
      life: [20, 20],
      graveyards: [[myDead], [theirDead]],
    }).state;
    const card = sorcery('Extraction', [EXTRACT], { B: 1 }, ['B']);
    const mine = state.players[0].graveyard[0]!;
    const theirs = state.players[1].graveyard[0]!;

    const hitOpponent = scoreTargets(
      state,
      0,
      card,
      [{ kind: 'card', oid: theirs }],
      config.cast,
      config.target,
      config.race,
    );
    const hitSelf = scoreTargets(
      state,
      0,
      card,
      [{ kind: 'card', oid: mine }],
      config.cast,
      config.target,
      config.race,
    );
    expect(hitOpponent).toBeCloseTo(config.target.cardDrawValue);
    expect(hitSelf).toBeCloseTo(-config.target.ownGoalPenalty);
  });
});
