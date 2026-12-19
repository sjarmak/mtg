import { describe, expect, it } from 'vitest';
import type { Card } from '@mtg/dsl';
import { BASIC_LANDS, parseCard } from '@mtg/dsl';
import type { GameSetup, GameState } from '@mtg/kernel';
import { createGame, observeState, pendingDecision, reduce, updateObject } from '@mtg/kernel';
import { DEFAULT_GREEDY_CONFIG, DEFAULT_STATE_EVAL_CONFIG } from '../src/config';
import { evaluateState } from '../src/evaluate-state';
import { attackContext, holdBackBlockers, lethalSwing } from '../src/policies/attack';
import { chooseBlocks } from '../src/policies/block';
import { chooseLandDrop } from '../src/policies/land';
import { assessRace } from '../src/policies/race';
import { valueFeatures } from '../src/strong-bot';

const mountain = BASIC_LANDS.find((card) => card.name === 'Mountain')!;
const island = BASIC_LANDS.find((card) => card.name === 'Island')!;
const plains = BASIC_LANDS.find((card) => card.name === 'Plains')!;
const forest = BASIC_LANDS.find((card) => card.name === 'Forest')!;

const tappedMountain = parseCard({
  id: 'cmd-test-tapped-mountain',
  name: 'Tapped Red Land',
  kind: 'land',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 10 },
  producesMana: ['R'],
  entryReplacement: { kind: 'entersTapped' },
});

const bigRedCommander = parseCard({
  id: 'cmd-test-big-red',
  name: 'Dragon Warlord',
  kind: 'creature',
  rarity: 'mythic',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { generic: 5, R: 2 },
  colors: ['R'],
  supertypes: ['legendary'],
  power: 7,
  toughness: 7,
});

const izzetCommander = parseCard({
  id: 'cmd-test-izzet',
  name: 'Storm Archmage',
  kind: 'creature',
  rarity: 'mythic',
  set: { code: 'TST', collectorNumber: 2 },
  manaCost: { generic: 3, U: 1, R: 1 },
  colors: ['U', 'R'],
  supertypes: ['legendary'],
  power: 4,
  toughness: 4,
});

const smallBear = parseCard({
  id: 'cmd-test-bear',
  name: 'Grizzly Bear',
  kind: 'creature',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 3 },
  manaCost: { generic: 1, R: 1 },
  colors: ['R'],
  power: 2,
  toughness: 2,
});

function makeCommanderGame(
  commander0: Card = bigRedCommander,
  commander1: Card = bigRedCommander,
): GameState {
  const deck = (name: string, cmd: Card, land: Card) => ({
    name,
    commander: cmd,
    cards: Array.from({ length: 99 }, () => land),
  });
  const setup: GameSetup = {
    decks: [deck('P0', commander0, mountain), deck('P1', commander1, mountain)],
    seed: 'commander-bot-test',
    startingPlayer: 0,
  };
  let state = createGame(setup).state;
  for (let i = 0; i < 4; i += 1) {
    const decision = pendingDecision(state);
    if (decision !== null && decision.kind === 'mulligan') {
      state = reduce(state, { type: 'keepHand', player: decision.player, bottom: [] }).state;
    }
  }
  return state;
}

describe('Commander bot policies', () => {
  it('keeps dropping lands past 6 in Commander to cast an expensive or taxed commander', () => {
    let state = makeCommanderGame(bigRedCommander, bigRedCommander);
    const p0Hand = state.players[0].hand;
    const landOids = p0Hand.slice(0, 6);
    const seventhLand = p0Hand[6]!;
    for (const oid of landOids) {
      state = updateObject(state, oid, (obj) => ({ ...obj, zone: 'battlefield', tapped: false }));
    }
    state = {
      ...state,
      battlefield: [...state.battlefield, ...landOids],
      players: [{ ...state.players[0], hand: [seventhLand] }, state.players[1]],
    };

    const chosen = chooseLandDrop(
      state,
      0,
      [{ type: 'playLand', player: 0, oid: seventhLand }],
      DEFAULT_GREEDY_CONFIG.land,
    );
    expect(chosen).not.toBeNull();
    expect(chosen?.oid).toBe(seventhLand);
  });

  it('prioritizes color-fixing lands needed by a commander in the command zone', () => {
    let state = makeCommanderGame(izzetCommander, bigRedCommander);
    const mOid = state.players[0].hand[0]!;
    const uOid = state.players[0].hand[1]!;
    const bfLand = state.players[0].hand[2]!;
    state = updateObject(state, mOid, (obj) => ({ ...obj, card: mountain }));
    state = updateObject(state, uOid, (obj) => ({ ...obj, card: island }));
    state = updateObject(state, bfLand, (obj) => ({ ...obj, card: mountain, zone: 'battlefield' }));
    state = {
      ...state,
      battlefield: [bfLand],
      players: [{ ...state.players[0], hand: [mOid, uOid] }, state.players[1]],
    };

    const chosen = chooseLandDrop(
      state,
      0,
      [
        { type: 'playLand', player: 0, oid: mOid },
        { type: 'playLand', player: 0, oid: uOid },
      ],
      DEFAULT_GREEDY_CONFIG.land,
    );
    expect(chosen?.oid).toBe(uOid);
  });

  it('plays an untapped land over a tapped land when it unlocks casting the commander this turn', () => {
    let state = makeCommanderGame(bigRedCommander, bigRedCommander);
    const p0Hand = state.players[0].hand;
    const bfLands = p0Hand.slice(0, 6);
    const tappedOid = p0Hand[6]!;
    const untappedOid = state.players[0].library[0]!;
    for (const oid of bfLands) {
      state = updateObject(state, oid, (obj) => ({ ...obj, zone: 'battlefield', tapped: false }));
    }
    state = updateObject(state, tappedOid, (obj) => ({ ...obj, card: tappedMountain, zone: 'hand' }));
    state = updateObject(state, untappedOid, (obj) => ({ ...obj, card: mountain, zone: 'hand' }));
    state = {
      ...state,
      battlefield: bfLands,
      players: [
        {
          ...state.players[0],
          hand: [tappedOid, untappedOid],
          library: state.players[0].library.slice(1),
        },
        state.players[1],
      ],
    };

    const chosen = chooseLandDrop(
      state,
      0,
      [
        { type: 'playLand', player: 0, oid: tappedOid },
        { type: 'playLand', player: 0, oid: untappedOid },
      ],
      { ...DEFAULT_GREEDY_CONFIG.land, sequenceTappedLands: true },
    );
    expect(chosen?.oid).toBe(untappedOid);
  });

  it('tracks commander-damage lethal clock toward 21 in assessRace even at 40 life', () => {
    let state = makeCommanderGame(bigRedCommander, bigRedCommander);
    const cmd0 = state.commander!.cards[0];
    state = updateObject(state, cmd0, (obj) => ({
      ...obj,
      zone: 'battlefield',
      tapped: false,
      summoningSick: false,
    }));
    state = {
      ...state,
      battlefield: [cmd0],
      commander: {
        ...state.commander!,
        damage: [
          [0, 0],
          [14, 0], // P1 has taken 14 commander damage from P0's 7/7 commander -> 1-turn clock
        ],
      },
    };

    const race = assessRace(state, 0, DEFAULT_GREEDY_CONFIG.race);
    expect(race.ourClock).toBe(1);
    expect(race.winning).toBe(true);
  });

  it('recognizes lethal commander-damage swings and holds back blockers against lethal commander damage', () => {
    let state = makeCommanderGame(bigRedCommander, bigRedCommander);
    const cmd0 = state.commander!.cards[0];
    const cmd1 = state.commander!.cards[1];
    const bearOid = state.players[0].hand[0]!;
    state = updateObject(state, cmd0, (obj) => ({
      ...obj,
      zone: 'battlefield',
      tapped: false,
      summoningSick: false,
    }));
    state = updateObject(state, cmd1, (obj) => ({
      ...obj,
      zone: 'battlefield',
      tapped: false,
      summoningSick: false,
    }));
    state = updateObject(state, bearOid, (obj) => ({
      ...obj,
      card: smallBear,
      zone: 'battlefield',
      tapped: false,
      summoningSick: false,
    }));
    state = {
      ...state,
      battlefield: [cmd0, cmd1, bearOid],
      commander: {
        ...state.commander!,
        damage: [
          [0, 15],
          [14, 0],
        ],
      },
    };

    // Without blockers, P0's 7/7 commander is lethal to P1 at 40 life.
    const lethalCtx = attackContext({ ...state, battlefield: [cmd0] }, 0, [cmd0]);
    expect(lethalSwing(lethalCtx)).toBe(true);

    // When P0 is NOT winning the race and P1's 7/7 commander threatens lethal commander damage,
    // P0 holds back a blocker even at 40 life.
    const defensiveState: GameState = {
      ...state,
      battlefield: [cmd1, bearOid],
      commander: {
        ...state.commander!,
        damage: [
          [0, 15],
          [0, 0],
        ],
      },
    };
    const defCtx = attackContext(defensiveState, 0, [bearOid]);
    const kept = holdBackBlockers(defCtx, [bearOid], DEFAULT_GREEDY_CONFIG);
    expect(kept).toEqual([]);
  });

  it('chump-blocks an attacking commander that threatens lethal commander damage at 40 life', () => {
    let state = makeCommanderGame(bigRedCommander, bigRedCommander);
    const cmd1 = state.commander!.cards[1];
    const bearOid = state.players[0].hand[0]!;
    state = updateObject(state, cmd1, (obj) => ({
      ...obj,
      zone: 'battlefield',
      tapped: true,
      summoningSick: false,
    }));
    state = updateObject(state, bearOid, (obj) => ({
      ...obj,
      card: smallBear,
      zone: 'battlefield',
      tapped: false,
      summoningSick: false,
    }));
    state = {
      ...state,
      turn: { ...state.turn, active: 1, step: 'declareBlockers' },
      combat: {
        ...state.combat,
        attacks: [{ oid: cmd1, defender: 0 }],
      },
      battlefield: [cmd1, bearOid],
      commander: {
        ...state.commander!,
        damage: [
          [0, 15], // P0 is at 40 life, but 15 + 7 = 22 commander damage is lethal!
          [0, 0],
        ],
      },
    };

    const blocks = chooseBlocks(state, 0, [cmd1], [bearOid], DEFAULT_GREEDY_CONFIG);
    expect(blocks).toEqual([{ blocker: bearOid, attacker: cmd1 }]);
  });

  it('prices commander damage and command-zone availability in evaluateState and Strong bot valueFeatures', () => {
    const base = makeCommanderGame(bigRedCommander, bigRedCommander);
    const damaged: GameState = {
      ...base,
      commander: {
        ...base.commander!,
        damage: [
          [0, 14], // P0 took 14 commander damage
          [0, 0],
        ],
      },
    };

    const evalClean = evaluateState(
      DEFAULT_GREEDY_CONFIG.cast,
      DEFAULT_STATE_EVAL_CONFIG,
      observeState(base, 0, 'clean'),
      0,
    );
    const evalDamaged = evaluateState(
      DEFAULT_GREEDY_CONFIG.cast,
      DEFAULT_STATE_EVAL_CONFIG,
      observeState(damaged, 0, 'damaged'),
      0,
    );
    expect(evalDamaged).toBeLessThan(evalClean);

    const featClean = valueFeatures(base, 0);
    const featDamaged = valueFeatures(damaged, 0);
    // At 40 life and 0 commander damage, normalized life feature is 1.0 (not 40/20 = 2.0).
    expect(featClean[0]).toBeCloseTo(1.0, 5);
    // At 14 commander damage taken, effective life ratio drops to (21 - 14) / 21 = 1/3.
    expect(featDamaged[0]).toBeCloseTo(7 / 21, 5);
    // Commander in command zone counts as +1 virtual card in hand (7 + 1 = 8 -> 8/7).
    expect(featClean[1]).toBeCloseTo((base.players[0].hand.length + 1) / 7, 5);
  });

  it('keeps 1v1 non-Commander land saturation behavior unchanged', () => {
    const setup: GameSetup = {
      decks: [
        { name: 'P0', cards: Array.from({ length: 40 }, () => plains) },
        { name: 'P1', cards: Array.from({ length: 40 }, () => forest) },
      ],
      seed: 'non-commander-land-test',
      startingPlayer: 0,
    };
    let state = createGame(setup).state;
    for (let i = 0; i < 4; i += 1) {
      const decision = pendingDecision(state);
      if (decision !== null && decision.kind === 'mulligan') {
        state = reduce(state, { type: 'keepHand', player: decision.player, bottom: [] }).state;
      }
    }
    const p0Hand = state.players[0].hand;
    const bfLands = p0Hand.slice(0, 6);
    const seventhLand = p0Hand[6]!;
    for (const oid of bfLands) {
      state = updateObject(state, oid, (obj) => ({ ...obj, zone: 'battlefield' }));
    }
    state = {
      ...state,
      battlefield: bfLands,
      players: [{ ...state.players[0], hand: [seventhLand] }, state.players[1]],
    };
    const chosen = chooseLandDrop(
      state,
      0,
      [{ type: 'playLand', player: 0, oid: seventhLand }],
      DEFAULT_GREEDY_CONFIG.land,
    );
    expect(chosen).toBeNull();
  });
});
