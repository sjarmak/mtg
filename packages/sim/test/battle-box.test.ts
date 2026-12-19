import { describe, expect, it } from 'vitest';
import { COLORS, EXAMPLE_CARDS, mana, parseCard, type Card, type Color } from '@mtg/dsl';
import {
  BATTLE_BOX_ALLIED_DUALS,
  BATTLE_BOX_BASIC_LANDS,
  BATTLE_BOX_LANDS,
  battleBoxLands,
  botSeat,
  createGame,
  createSession,
  lookupObject,
  pendingDecision,
  replaySession,
  scenario,
  stateFingerprint,
  type Action,
  type DeckList,
  type GameSetup,
} from '@mtg/kernel';
import { DEFAULT_GREEDY_CONFIG, STRONG_BOT_CONFIG, greedyBot, strongBot } from '@mtg/sim';
import { chooseLandDrop } from '../src/policies/land';
import { keepsHand } from '../src/policies/mulligan';

type PlayLandAction = Extract<Action, { type: 'playLand' }>;

function playLandOptions(state: ReturnType<typeof scenario>['state']): readonly PlayLandAction[] {
  const decision = pendingDecision(state);
  if (decision === null) return [];
  const lands: PlayLandAction[] = [];
  for (const option of decision.options) {
    if (option.type === 'playLand') lands.push(option);
  }
  return lands;
}

function spellCard(id: string, name: string, cost: Parameters<typeof mana>[0]): Card {
  const manaCost = mana(cost);
  const colors: Color[] = COLORS.filter((color) => manaCost[color] > 0);
  return parseCard({
    kind: 'creature',
    id,
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    colors,
    manaCost,
    power: 2,
    toughness: 2,
  });
}

describe('Battle Box sim bots', () => {
  it('keeps 4-card spell-only opening hands in Battle Box', () => {
    const spells = EXAMPLE_CARDS.filter((card) => card.kind !== 'land');
    const deck: DeckList = { name: 'Box', cards: [...spells, ...spells] };
    const { state } = createGame({
      seed: 'bbx-mull-1',
      decks: [deck, deck],
      landStation: battleBoxLands(),
    });
    expect(state.players[0].hand).toHaveLength(4);
    expect(keepsHand(state, state.players[0].hand, DEFAULT_GREEDY_CONFIG.mulligan)).toBe(true);
  });

  it('plays an allied tapped dual on Turn 1 when no 1-drop is castable and it fixes two stranded colors', () => {
    const wuTwoDrop = spellCard('wu-2', 'Azorius Bear', { W: 1, U: 1 });
    const gFourDrop = spellCard('g-4', 'Green Four', { generic: 3, G: 1 });
    const built = scenario({
      hands: [[wuTwoDrop, gFourDrop], []],
      landStations: [battleBoxLands(), battleBoxLands()],
      active: 0,
      step: 'precombatMain',
    });
    const chosen = chooseLandDrop(built.state, 0, playLandOptions(built.state), DEFAULT_GREEDY_CONFIG.land);
    expect(chosen).not.toBeNull();
    expect(lookupObject(built.state.objects, chosen!.oid)?.card.name).toBe('Coastal Tower');
  });

  it('plays an untapped basic on Turn 1 when it lets the hand cast a 1-drop immediately', () => {
    const redOneDrop = spellCard('r-1', 'Goblin Guide Test', { R: 1 });
    const ubThreeDrop = spellCard('ub-3', 'Dimir Three', { generic: 1, U: 1, B: 1 });
    const built = scenario({
      hands: [[redOneDrop, ubThreeDrop], []],
      landStations: [battleBoxLands(), battleBoxLands()],
      active: 0,
      step: 'precombatMain',
    });
    const chosen = chooseLandDrop(built.state, 0, playLandOptions(built.state), DEFAULT_GREEDY_CONFIG.land);
    expect(chosen).not.toBeNull();
    expect(lookupObject(built.state.objects, chosen!.oid)?.card.name).toBe('Mountain');
  });

  it('fixes a double-pip stranded color from landStation when already holding one source', () => {
    const bbThreeDrop = spellCard('bb-3', 'Nighthawk Test', { generic: 1, B: 2 });
    const swamp = BATTLE_BOX_BASIC_LANDS.find((c) => c.name === 'Swamp')!;
    const coastal = BATTLE_BOX_ALLIED_DUALS.find((c) => c.name === 'Coastal Tower')!;
    const remainingStation = BATTLE_BOX_LANDS.filter(
      (c) => c.name !== 'Swamp' && c.name !== 'Coastal Tower',
    );
    const built = scenario({
      hands: [[bbThreeDrop], []],
      battlefield: [
        { card: swamp, controller: 0 },
        { card: coastal, controller: 0 },
      ],
      landStations: [remainingStation, battleBoxLands()],
      active: 0,
      step: 'precombatMain',
    });
    const chosen = chooseLandDrop(built.state, 0, playLandOptions(built.state), DEFAULT_GREEDY_CONFIG.land);
    expect(chosen).not.toBeNull();
    const chosenName = lookupObject(built.state.objects, chosen!.oid)?.card.name;
    expect(['Salt Marsh', 'Urborg Volcano']).toContain(chosenName);
  });

  it('plays complete seeded greedyBot and strongBot Battle Box games deterministically', () => {
    const spells = EXAMPLE_CARDS.filter((card) => card.kind !== 'land');
    const deckA: DeckList = { name: 'Box A', cards: [...spells, ...spells] };
    const deckB: DeckList = { name: 'Box B', cards: [...spells, ...spells] };
    const setup: GameSetup = {
      seed: 'bbx-sim-greedy-1',
      decks: [deckA, deckB],
      landStation: battleBoxLands(),
      maximumTurns: 18,
    };
    const greedySeats = [botSeat(greedyBot('A')), botSeat(greedyBot('B'))] as const;
    const greedyGame = createSession(setup, greedySeats);
    expect(greedyGame.result).not.toBeNull();
    expect(greedyGame.events.some((e) => e.type === 'landPlayed')).toBe(true);
    expect(greedyGame.events.some((e) => e.type === 'spellCast')).toBe(true);
    expect(stateFingerprint(replaySession(setup, greedySeats, greedyGame.choices).state)).toBe(
      stateFingerprint(greedyGame.state),
    );

    const strongSeats = [
      botSeat(
        strongBot(
          'Strong A',
          { ownDeck: deckA.cards, opponentPool: deckB.cards },
          { ...STRONG_BOT_CONFIG, worlds: 2, decisionBudget: 1500 },
        ),
      ),
      botSeat(greedyBot('Greedy B')),
    ] as const;
    const strongSetup: GameSetup = { ...setup, seed: 'bbx-sim-strong-1', maximumTurns: 8 };
    const strongGame = createSession(strongSetup, strongSeats);
    expect(strongGame.result).not.toBeNull();
    expect(strongGame.events.some((e) => e.type === 'landPlayed')).toBe(true);
    expect(stateFingerprint(replaySession(strongSetup, strongSeats, strongGame.choices).state)).toBe(
      stateFingerprint(strongGame.state),
    );
  }, 20_000);
});
