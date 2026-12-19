import { describe, expect, it } from 'vitest';
import { EXAMPLE_CARDS, mana, parseCard, type Card } from '@mtg/dsl';
import {
  actionKey,
  agentView,
  BATTLE_BOX_ALLIED_DUALS,
  BATTLE_BOX_BASIC_LANDS,
  BATTLE_BOX_LANDS,
  BATTLE_BOX_OPENING_HAND_SIZE,
  battleBoxLands,
  botSeat,
  choose,
  createGame,
  createSession,
  hasLandStation,
  indexOfAction,
  lookupObject,
  observeState,
  pendingDecision,
  recordKernelReplay,
  recordKernelReplayChoice,
  reduce,
  replayKernelRecord,
  replaySession,
  scenario,
  simpleAgent,
  stateFingerprint,
  validateAction,
  type DeckList,
  type GameSetup,
  type GameState,
} from '@mtg/kernel';

function spellDeck(name: string): DeckList {
  const spells = EXAMPLE_CARDS.filter((card) => card.kind !== 'land');
  return {
    name,
    cards: [...spells, ...spells, ...spells],
  };
}

function advanceToMain1(initial: GameState): GameState {
  let state = initial;
  for (let guard = 0; guard < 20; guard += 1) {
    const decision = pendingDecision(state);
    if (decision === null) return state;
    if (decision.kind === 'mulligan') {
      state = reduce(state, { type: 'keepHand', player: decision.player, bottom: [] }).state;
      continue;
    }
    if (state.turn.step === 'precombatMain') return state;
    state = reduce(state, { type: 'passPriority', player: decision.player }).state;
  }
  return state;
}

describe('Battle Box / Danger Room kernel support', () => {
  it('ships 5 basics + 5 allied ETB-tapped duals as the standard 10-land station', () => {
    expect(BATTLE_BOX_BASIC_LANDS).toHaveLength(5);
    expect(BATTLE_BOX_ALLIED_DUALS).toHaveLength(5);
    expect(BATTLE_BOX_LANDS).toHaveLength(10);
    expect(battleBoxLands()).toHaveLength(10);
    for (const dual of BATTLE_BOX_ALLIED_DUALS) {
      expect(dual.kind).toBe('land');
      if (dual.kind === 'land') {
        expect(dual.producesMana).toHaveLength(2);
        expect(dual.entryReplacement).toEqual({ kind: 'entersTapped' });
      }
    }
  });

  it('deals 4-card opening hands and populates a 10-land station per seat', () => {
    const setup: GameSetup = {
      seed: 'battle-box-setup-1',
      decks: [spellDeck('A'), spellDeck('B')],
      landStation: battleBoxLands(),
    };
    const { state } = createGame(setup);
    expect(hasLandStation(state)).toBe(true);
    expect(state.config.openingHandSize).toBe(BATTLE_BOX_OPENING_HAND_SIZE);
    expect(state.players[0].hand).toHaveLength(4);
    expect(state.players[1].hand).toHaveLength(4);
    expect(state.players[0].landStation).toHaveLength(10);
    expect(state.players[1].landStation).toHaveLength(10);
    for (const player of [0, 1] as const) {
      for (const oid of state.players[player].landStation!) {
        const obj = lookupObject(state.objects, oid);
        expect(obj?.zone).toBe('landStation');
        expect(obj?.owner).toBe(player);
      }
    }
  });

  it('rejects invalid landStation configurations', () => {
    const nonland = EXAMPLE_CARDS.find((card) => card.kind !== 'land')!;
    expect(() =>
      createGame({
        seed: 'bad-1',
        decks: [spellDeck('A'), spellDeck('B')],
        landStation: [],
      }),
    ).toThrow(/at least one land/i);
    expect(() =>
      createGame({
        seed: 'bad-2',
        decks: [spellDeck('A'), spellDeck('B')],
        landStation: [nonland],
      }),
    ).toThrow(/only land cards/i);
  });

  it('enforces CR 305.2 once-per-turn land plays from landStation and enters tapped duals tapped', () => {
    const setup: GameSetup = {
      seed: 'battle-box-cr305',
      decks: [spellDeck('A'), spellDeck('B')],
      landStation: battleBoxLands(),
      startingPlayer: 0,
    };
    const main = advanceToMain1(createGame(setup).state);
    expect(main.turn.number).toBe(1);
    expect(main.turn.step).toBe('precombatMain');
    expect(main.turn.active).toBe(0);

    const decision = pendingDecision(main);
    expect(decision?.kind).toBe('priority');
    const landPlays = decision!.options.filter((option) => option.type === 'playLand');
    expect(landPlays).toHaveLength(10);

    // Reject playing from the opponent's landStation.
    const opponentLandOid = main.players[1].landStation![0]!;
    expect(validateAction(main, { type: 'playLand', player: 0, oid: opponentLandOid })).not.toBeNull();

    // Play an allied tapped dual (Coastal Tower) from player 0's landStation.
    const coastalOid = main.players[0].landStation!.find(
      (oid) => lookupObject(main.objects, oid)?.card.name === 'Coastal Tower',
    )!;
    const playCoastal = { type: 'playLand', player: 0, oid: coastalOid } as const;
    expect(validateAction(main, playCoastal)).toBeNull();
    expect(indexOfAction(decision!.options, playCoastal)).not.toBeNull();

    const afterDual = reduce(main, playCoastal);
    expect(afterDual.state.players[0].landStation).toHaveLength(9);
    expect(afterDual.state.players[0].landStation).not.toContain(coastalOid);
    expect(afterDual.state.battlefield).toContain(coastalOid);
    expect(lookupObject(afterDual.state.objects, coastalOid)?.zone).toBe('battlefield');
    expect(lookupObject(afterDual.state.objects, coastalOid)?.tapped).toBe(true);
    expect(afterDual.state.turn.landsPlayed).toBe(1);
    expect(
      afterDual.events.some(
        (event) =>
          event.type === 'zoneChanged' &&
          event.oid === coastalOid &&
          event.from === 'landStation' &&
          event.to === 'battlefield',
      ),
    ).toBe(true);

    // Second land drop in the same turn is illegal and no longer offered.
    const plainsOid = afterDual.state.players[0].landStation!.find(
      (oid) => lookupObject(afterDual.state.objects, oid)?.card.name === 'Plains',
    )!;
    expect(validateAction(afterDual.state, { type: 'playLand', player: 0, oid: plainsOid })).toContain(
      'already played a land',
    );
    const nextDecision = pendingDecision(afterDual.state);
    expect(nextDecision!.options.some((option) => option.type === 'playLand')).toBe(false);
  });

  it('plays basic lands from landStation untapped and rejects non-main-phase or non-empty-stack plays', () => {
    const bolt: Card = parseCard({
      kind: 'instant',
      id: 'bbx-test-bolt',
      name: 'Test Bolt',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 1 },
      colors: ['R'],
      manaCost: mana({ R: 1 }),
      effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
    });
    const built = scenario({
      hands: [[bolt], []],
      battlefield: [{ card: BATTLE_BOX_BASIC_LANDS[3]!, controller: 0 }], // Mountain
      landStations: [battleBoxLands(), battleBoxLands()],
      active: 0,
      step: 'precombatMain',
    });

    // Basic Plains enters untapped.
    const plainsOid = built.state.players[0].landStation!.find(
      (oid) => lookupObject(built.state.objects, oid)?.card.name === 'Plains',
    )!;
    const played = reduce(built.state, { type: 'playLand', player: 0, oid: plainsOid }).state;
    expect(lookupObject(played.objects, plainsOid)?.zone).toBe('battlefield');
    expect(lookupObject(played.objects, plainsOid)?.tapped).toBe(false);

    // With a spell on the stack, landStation plays are illegal.
    const boltOid = built.state.players[0].hand[0]!;
    const withStack = reduce(built.state, {
      type: 'castSpell',
      player: 0,
      oid: boltOid,
      targets: [{ kind: 'player', player: 1 }],
    }).state;
    expect(withStack.stack).toHaveLength(1);
    expect(validateAction(withStack, { type: 'playLand', player: 0, oid: plainsOid })).toContain(
      'empty stack',
    );

    // During combat (non-main phase), landStation plays are illegal.
    const inCombat = scenario({
      landStations: [battleBoxLands(), battleBoxLands()],
      active: 0,
      step: 'beginCombat',
    }).state;
    const combatPlains = inCombat.players[0].landStation![0]!;
    expect(validateAction(inCombat, { type: 'playLand', player: 0, oid: combatPlains })).toContain(
      'main phase',
    );
  });

  it('keeps landStation public in observeState / agentView while concealing hidden zones', () => {
    const setup: GameSetup = {
      seed: 'battle-box-visibility',
      decks: [spellDeck('A'), spellDeck('B')],
      landStation: battleBoxLands(),
      startingPlayer: 0,
    };
    const state = advanceToMain1(createGame(setup).state);
    const observed = observeState(state, 0, 'vis-1');
    expect(observed.players[0].landStation).toHaveLength(10);
    expect(observed.players[1].landStation).toHaveLength(10);
    for (const oid of observed.players[1].landStation!) {
      expect(lookupObject(observed.objects, oid)?.zone).toBe('landStation');
    }
    // Opponent hand remains concealed.
    for (const oid of observed.players[1].hand) {
      expect(lookupObject(observed.objects, oid)).toBeUndefined();
    }
    const decision = pendingDecision(state)!;
    const view = agentView(state, 0, decision, 'vis-view');
    expect(view.decision.options.filter((o) => o.type === 'playLand')).toHaveLength(10);
    expect(actionKey(view.decision.options[0]!)).toBe(actionKey(decision.options[0]!));
  });

  it('replays Battle Box games identically via replaySession and portable replay', () => {
    const setup: GameSetup = {
      seed: 'battle-box-replay-1',
      decks: [spellDeck('Box A'), spellDeck('Box B')],
      landStation: battleBoxLands(),
      maximumTurns: 14,
    };
    const seats = [botSeat(simpleAgent('A')), botSeat(simpleAgent('B'))] as const;
    const session = createSession(setup, seats);
    expect(session.result).not.toBeNull();
    const landEvents = session.events.filter(
      (event) => event.type === 'zoneChanged' && event.from === 'landStation' && event.to === 'battlefield',
    );
    expect(landEvents.length).toBeGreaterThan(0);

    const replayed = replaySession(setup, seats, session.choices);
    expect(stateFingerprint(replayed.state)).toBe(stateFingerprint(session.state));

    // Portable replay verifies landStation binding and reaches the same state.
    const rulesSha = 'a'.repeat(64);
    let walk = createSession(setup, [
      { kind: 'human', name: 'A' },
      { kind: 'human', name: 'B' },
    ]);
    const recordedChoices = [];
    for (let i = 0; i < 16 && walk.pending !== null; i += 1) {
      const choice = 0;
      recordedChoices.push(recordKernelReplayChoice(walk, choice));
      walk = choose(walk, choice);
    }
    const record = recordKernelReplay(setup, rulesSha, recordedChoices);
    const portable = replayKernelRecord(setup, rulesSha, record);
    expect(stateFingerprint(portable.state)).toBe(stateFingerprint(walk.state));
    // Changing landStation must fail binding verification.
    expect(() =>
      replayKernelRecord({ ...setup, landStation: BATTLE_BOX_BASIC_LANDS }, rulesSha, record),
    ).toThrow(/binding mismatch/i);
  });
});
