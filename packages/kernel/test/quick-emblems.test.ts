import { describe, expect, it } from 'vitest';
import { BASIC_LANDS, EXAMPLE_CARDS, mana, parseCard } from '@mtg/dsl';
import {
  choose,
  createGame,
  createSession,
  hasQuickEmblem,
  humanSeat,
  legalActions,
  normalizeQuickEmblems,
  pendingDecision,
  quickEmblemsOf,
  recordKernelReplay,
  recordKernelReplayChoice,
  reduce,
  reduceAll,
  replayKernelRecord,
  scenario,
  seatState,
  stateFingerprint,
  validateAction,
  lookupObject,
  type DeckList,
  type GameSetup,
  type GameState,
} from '@mtg/kernel';
import { creature, FOREST, instant, ISLAND, PLAINS } from './cards';
import { handOidOf } from './helpers';

function passBoth(state: GameState): GameState {
  const first = state.turn.priority ?? 0;
  const second = first === 0 ? 1 : 0;
  return reduceAll(state, [
    { type: 'passPriority', player: first },
    { type: 'passPriority', player: second },
  ]).state;
}

describe('Quick Format Emblems (@mtg/kernel)', () => {
  it('validates, deduplicates, and canonically orders quickEmblems without altering baseline fingerprints', () => {
    const cards = EXAMPLE_CARDS.slice(0, 12);
    const deck: DeckList = { name: 'Deck', cards: [...cards, ...cards, ...cards, ...cards] };
    const baseline = createGame({ seed: 'qe-base', decks: [deck, deck] });
    const emptyArr = createGame({ seed: 'qe-base', decks: [deck, deck], quickEmblems: [] });
    expect(stateFingerprint(emptyArr.state)).toBe(stateFingerprint(baseline.state));
    expect(quickEmblemsOf(baseline.state)).toEqual([]);

    const ordered = normalizeQuickEmblems(['treasure-per-upkeep', 'omniscience', 'cascade', 'omniscience']);
    expect(ordered).toEqual(['omniscience', 'cascade', 'treasure-per-upkeep']);

    const withEmblems = createGame({
      seed: 'qe-base',
      decks: [deck, deck],
      quickEmblems: ['treasure-per-upkeep', 'omniscience'],
    });
    expect(withEmblems.state.config.quickEmblems).toEqual(['omniscience', 'treasure-per-upkeep']);
    expect(hasQuickEmblem(withEmblems.state, 'omniscience')).toBe(true);
    expect(hasQuickEmblem(withEmblems.state, 'treasure-per-upkeep')).toBe(true);
    expect(hasQuickEmblem(withEmblems.state, 'cascade')).toBe(false);

    // seatState preserves config.quickEmblems for both viewers while concealing seed.
    const view0 = seatState(withEmblems.state, 0, 'qe-0');
    const view1 = seatState(withEmblems.state, 1, 'qe-1');
    expect(view0.config.quickEmblems).toEqual(['omniscience', 'treasure-per-upkeep']);
    expect(view1.config.quickEmblems).toEqual(['omniscience', 'treasure-per-upkeep']);
    expect(view0.config.seed).toBe('');

    expect(() =>
      createGame({
        seed: 'qe-invalid',
        decks: [deck, deck],
        quickEmblems: ['not-an-emblem' as never],
      }),
    ).toThrow(/unknown quick format emblem/i);
  });

  it('Omniscience emblem lets both players cast spells from hand without paying mana cost', () => {
    const colossus = creature('Test Colossus', 6, 6, { cost: { generic: 4, G: 2 } });
    const bolt = instant('Test Bolt', [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }], {
      R: 1,
    });
    const built = scenario({
      hands: [[colossus], [bolt]],
      active: 0,
      step: 'precombatMain',
      quickEmblems: ['omniscience'],
    });
    const colossusOid = handOidOf(built.state, 0, 'Test Colossus');
    const freeCast = legalActions(built.state).find(
      (action) =>
        action.type === 'castSpell' && action.oid === colossusOid && action.castingCost === 'withoutMana',
    );
    expect(freeCast).toBeDefined();

    // Casting without lands succeeds and resolves the 6/6 creature onto the battlefield.
    const resolved = passBoth(reduce(built.state, freeCast!).state);
    expect(
      resolved.battlefield.some((oid) => lookupObject(resolved.objects, oid)?.card.name === 'Test Colossus'),
    ).toBe(true);

    // Opponent also gets Omniscience for their instant while holding priority.
    const boltOid = handOidOf(resolved, 1, 'Test Bolt');
    const afterActivePass = reduce(resolved, { type: 'passPriority', player: 0 }).state;
    const oppFreeBolt = legalActions(afterActivePass).find(
      (action) =>
        action.type === 'castSpell' &&
        action.oid === boltOid &&
        action.castingCost === 'withoutMana' &&
        action.targets[0]?.kind === 'player' &&
        action.targets[0].player === 0,
    );
    expect(oppFreeBolt).toBeDefined();
    const afterBolt = passBoth(reduce(afterActivePass, oppFreeBolt!).state);
    expect(afterBolt.players[0].life).toBe(17);
  });

  it('Omniscience emblem does not waive mana cost for graveyard flashback casts', () => {
    const flashbackSpell = parseCard({
      id: 'qe-flashback-1',
      name: 'Test Flashback',
      kind: 'sorcery',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 1 },
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      flashback: mana({ generic: 2, W: 1 }),
      effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
    });
    const built = scenario({
      graveyards: [[flashbackSpell], []],
      active: 0,
      step: 'precombatMain',
      quickEmblems: ['omniscience'],
    });
    const gyOid = built.state.players[0].graveyard[0]!;
    expect(
      validateAction(built.state, {
        type: 'castSpell',
        player: 0,
        oid: gyOid,
        targets: [],
        castingCost: 'withoutMana',
      }),
    ).not.toBeNull();
  });

  it('Cascade emblem cascades on the first spell cast each turn and not on the cascaded spell or second spell', () => {
    const fourDrop = creature('Test Four', 4, 4, { cost: { generic: 3, G: 1 } });
    const twoDrop = creature('Test Two', 2, 2, { cost: { generic: 1, G: 1 } });
    const oneDrop = creature('Test One', 1, 1, { cost: { G: 1 } });
    const built = scenario({
      hands: [[fourDrop, oneDrop], []],
      libraries: [
        [FOREST, twoDrop, FOREST, FOREST, FOREST],
        [PLAINS, PLAINS, PLAINS, PLAINS, PLAINS],
      ],
      battlefield: [
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: ISLAND, controller: 0 },
      ],
      active: 0,
      step: 'precombatMain',
      quickEmblems: ['cascade'],
    });
    const fourOid = handOidOf(built.state, 0, 'Test Four');
    const castFour = legalActions(built.state).find(
      (action) => action.type === 'castSpell' && action.oid === fourOid,
    );
    expect(castFour).toBeDefined();
    const onStack = reduce(built.state, castFour!).state;
    // Stack has Test Four + its Cascade trigger.
    expect(onStack.stack.some((entry) => entry.cascadeManaValue === 4)).toBe(true);

    // Resolving the cascade trigger exiles FOREST and hits Test Two (MV 2 < 4), prompting freeCast.
    const atFreeCast = passBoth(onStack);
    const decision = pendingDecision(atFreeCast);
    expect(decision?.kind).toBe('freeCast');
    const castTwo = decision?.options.find((option) => option.type === 'castSpell');
    expect(castTwo).toBeDefined();

    // Casting the cascaded Test Two does NOT trigger Cascade a second time on the same turn.
    const afterCascadeCast = reduce(atFreeCast, castTwo!).state;
    expect(afterCascadeCast.stack.some((entry) => entry.cascadeManaValue !== undefined)).toBe(false);

    // Resolving Test Two and Test Four puts both onto the battlefield, and casting Test One afterward does not cascade.
    const afterTwo = passBoth(afterCascadeCast);
    const afterFour = passBoth(afterTwo);
    expect(
      afterFour.battlefield.filter((oid) => {
        const name = lookupObject(afterFour.objects, oid)?.card.name;
        return name === 'Test Two' || name === 'Test Four';
      }),
    ).toHaveLength(2);

    const oneOid = handOidOf(afterFour, 0, 'Test One');
    const castOne = legalActions(afterFour).find(
      (action) => action.type === 'castSpell' && action.oid === oneOid,
    );
    expect(castOne).toBeDefined();
    const afterOneCast = reduce(afterFour, castOne!).state;
    expect(afterOneCast.stack.some((entry) => entry.cascadeManaValue !== undefined)).toBe(false);
  });

  it('Treasure-per-Upkeep emblem creates a Treasure token at the beginning of each player upkeep', () => {
    const p0 = [...BASIC_LANDS, ...EXAMPLE_CARDS.slice(0, 10), ...EXAMPLE_CARDS.slice(0, 10)];
    const deck: DeckList = { name: 'Test', cards: [...p0, ...p0].slice(0, 40) };
    let state = createGame({
      seed: 'treasure-upkeep-game',
      decks: [deck, deck],
      quickEmblems: ['treasure-per-upkeep'],
    }).state;
    state = reduce(state, { type: 'keepHand', player: 0, bottom: [] }).state;
    state = reduce(state, { type: 'keepHand', player: 1, bottom: [] }).state;

    // Turn 1 upkeep has the Treasure-per-Upkeep trigger on stack for player 0.
    expect(state.turn.number).toBe(1);
    expect(state.turn.step).toBe('upkeep');
    expect(state.stack).toHaveLength(1);
    expect(state.stack[0]?.controller).toBe(0);
    state = passBoth(state);
    expect(
      state.battlefield.filter(
        (oid) =>
          lookupObject(state.objects, oid)?.controller === 0 &&
          lookupObject(state.objects, oid)?.card.name === 'Treasure',
      ),
    ).toHaveLength(1);

    // Walk through Turn 1 to Turn 2 upkeep: player 1 gets a Treasure token too.
    while (state.turn.number === 1) {
      const dec = pendingDecision(state);
      if (dec === null) break;
      const pass = dec.options.find((opt) => opt.type === 'passPriority');
      state = reduce(state, pass ?? dec.options[0]!).state;
    }
    expect(state.turn.number).toBe(2);
    expect(state.turn.active).toBe(1);
    expect(state.turn.step).toBe('upkeep');
    expect(state.stack).toHaveLength(1);
    expect(state.stack[0]?.controller).toBe(1);
    state = passBoth(state);
    expect(
      state.battlefield.filter(
        (oid) =>
          lookupObject(state.objects, oid)?.controller === 1 &&
          lookupObject(state.objects, oid)?.card.name === 'Treasure',
      ),
    ).toHaveLength(1);
  });

  it('portable replay preserves quickEmblems deterministically and detects emblem mismatches', () => {
    const baseCards = [...BASIC_LANDS, ...EXAMPLE_CARDS.slice(0, 10)];
    const deck: DeckList = { name: 'Replay Deck', cards: [...baseCards, ...baseCards].slice(0, 30) };
    const setup: GameSetup = {
      seed: 'qe-portable-replay',
      decks: [deck, deck],
      quickEmblems: ['omniscience', 'cascade', 'treasure-per-upkeep'],
    };
    const rulesSha256 = 'a'.repeat(64);
    let session = createSession(setup, [humanSeat('A'), humanSeat('B')]);
    const recordedChoices = [];
    for (let step = 0; step < 6 && session.pending !== null; step += 1) {
      const choiceIndex = 0;
      recordedChoices.push(recordKernelReplayChoice(session, choiceIndex));
      session = choose(session, choiceIndex);
    }
    const record = recordKernelReplay(setup, rulesSha256, recordedChoices);
    const replayed = replayKernelRecord(setup, rulesSha256, record);
    expect(stateFingerprint(replayed.state)).toBe(stateFingerprint(session.state));

    expect(() =>
      replayKernelRecord({ ...setup, quickEmblems: ['omniscience'] }, rulesSha256, record),
    ).toThrow(/configSha256 binding mismatch/);
  });

  it('Momir uses untapped Treasures to expand max X (while preserving Treasures when lands suffice)', () => {
    const fourDrop = creature('Momir Four', 4, 4, { cost: { generic: 4 } });
    const fiveDrop = creature('Momir Five', 5, 5, { cost: { generic: 5 } });
    const p0 = [...BASIC_LANDS, ...BASIC_LANDS, ...BASIC_LANDS, ...BASIC_LANDS].slice(0, 40);
    const deck: DeckList = { name: 'Momir Deck', cards: p0 };
    const built = scenario({
      hands: [[FOREST, PLAINS], []],
      libraries: [deck.cards, deck.cards],
      battlefield: [
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        {
          card: parseCard({
            id: 'qe-treasure-1',
            name: 'Treasure',
            kind: 'artifact',
            rarity: 'common',
            set: { code: 'TST', collectorNumber: 1 },
            subtypes: ['Treasure'],
            manaCost: {},
            abilities: [
              {
                kind: 'activated',
                cost: { mana: {}, tapSelf: true, sacrificeSelf: true },
                effects: [{ kind: 'addMana', produces: ['W', 'U', 'B', 'R', 'G'], amount: 1 }],
              },
            ],
          }),
          controller: 0,
        },
        {
          card: parseCard({
            id: 'qe-treasure-2',
            name: 'Treasure',
            kind: 'artifact',
            rarity: 'common',
            set: { code: 'TST', collectorNumber: 2 },
            subtypes: ['Treasure'],
            manaCost: {},
            abilities: [
              {
                kind: 'activated',
                cost: { mana: {}, tapSelf: true, sacrificeSelf: true },
                effects: [{ kind: 'addMana', produces: ['W', 'U', 'B', 'R', 'G'], amount: 1 }],
              },
            ],
          }),
          controller: 0,
        },
      ],
      active: 0,
      step: 'precombatMain',
    });
    const momirState: GameState = { ...built.state, momir: { pool: [fourDrop, fiveDrop] } };
    const maxX = Math.max(
      ...legalActions(momirState)
        .filter((a) => a.type === 'activateMomir')
        .map((a) => a.x),
    );
    expect(maxX).toBe(5);

    // Activating X=3 uses lands and preserves both Treasures.
    const x3 = legalActions(momirState).find((a) => a.type === 'activateMomir' && a.x === 3)!;
    const afterX3 = reduce(momirState, x3).state;
    expect(
      afterX3.battlefield.filter((oid) => lookupObject(afterX3.objects, oid)?.card.name === 'Treasure'),
    ).toHaveLength(2);

    // Activating X=5 taps all 3 lands and cracks both Treasures.
    const x5 = legalActions(momirState).find((a) => a.type === 'activateMomir' && a.x === 5)!;
    const resolvedX5 = passBoth(reduce(momirState, x5).state);
    expect(
      resolvedX5.battlefield.filter((oid) => lookupObject(resolvedX5.objects, oid)?.card.name === 'Treasure'),
    ).toHaveLength(0);
    expect(
      resolvedX5.battlefield.some((oid) => lookupObject(resolvedX5.objects, oid)?.card.name === 'Momir Five'),
    ).toBe(true);
  });

  it('Momir with Cascade emblem creates a bonus random creature with mana value X - 1 when X >= 1', () => {
    const zeroDrop = creature('Momir Zero', 0, 1, { cost: {} });
    const threeDrop = creature('Momir Three', 3, 3, { cost: { generic: 3 } });
    const fourDrop = creature('Momir Four', 4, 4, { cost: { generic: 4 } });
    const deckCards = [...BASIC_LANDS, ...BASIC_LANDS, ...BASIC_LANDS, ...BASIC_LANDS].slice(0, 40);
    const built = scenario({
      hands: [[FOREST, PLAINS], []],
      libraries: [deckCards, deckCards],
      battlefield: [
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      active: 0,
      step: 'precombatMain',
      quickEmblems: ['cascade'],
    });
    const momirCascadeState: GameState = {
      ...built.state,
      momir: { pool: [zeroDrop, threeDrop, fourDrop] },
    };
    const x4 = legalActions(momirCascadeState).find((a) => a.type === 'activateMomir' && a.x === 4)!;
    const resolvedX4 = passBoth(reduce(momirCascadeState, x4).state);
    const names = resolvedX4.battlefield.map((oid) => lookupObject(resolvedX4.objects, oid)?.card.name);
    expect(names).toContain('Momir Four');
    expect(names).toContain('Momir Three');
  });
});
