import { describe, expect, it } from 'vitest';
import { COLORS, EXAMPLE_CARDS, mana, parseCard, type Card, type Color } from '@mtg/dsl';
import {
  botSeat,
  createSession,
  lookupObject,
  observeState,
  pendingDecision,
  scenario,
  type Action,
  type DeckList,
} from '@mtg/kernel';
import { DEFAULT_GREEDY_CONFIG, greedyBot, strongBot } from '@mtg/sim';
import { chooseCast } from '../src/policies/cast';
import { chooseLandDrop } from '../src/policies/land';
import { keepsHand } from '../src/policies/mulligan';
import { chooseDiscards } from '../src/policies/misc';

function makeCreature(
  id: string,
  name: string,
  cost: Parameters<typeof mana>[0],
  power: number,
  toughness: number,
): Card {
  const manaCost = mana(cost);
  const colors: Color[] = COLORS.filter((c) => manaCost[c] > 0);
  return parseCard({
    kind: 'creature',
    id,
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    colors,
    manaCost,
    power,
    toughness,
  });
}

function makeBasic(name: 'Forest' | 'Mountain' | 'Plains'): Card {
  const basic = EXAMPLE_CARDS.find((c) => c.kind === 'land' && c.name === name);
  if (basic !== undefined) return basic;
  return parseCard({
    kind: 'land',
    id: `basic-${name.toLowerCase()}`,
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    supertypes: ['basic'],
    basicLandType: name,
    producesMana: [name === 'Forest' ? 'G' : name === 'Mountain' ? 'R' : 'W'],
  });
}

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

describe('Quick Format Emblems (@mtg/sim)', () => {
  it('keeps 0-land spell hands and rejects all-land hands under Omniscience mulligan policy', () => {
    const big = makeCreature('big-1', 'Big Worm', { generic: 5, G: 2 }, 7, 7);
    const med = makeCreature('med-1', 'Mid Bear', { generic: 2, R: 1 }, 3, 2);
    const forest = makeBasic('Forest');

    const spellHand = scenario({
      hands: [[big, med, big, med, big, med, big], []],
      quickEmblems: ['omniscience'],
    });
    expect(keepsHand(spellHand.state, spellHand.state.players[0].hand, DEFAULT_GREEDY_CONFIG.mulligan)).toBe(
      true,
    );

    const allLandHand = scenario({
      hands: [[forest, forest, forest, forest, forest, forest, forest], []],
      quickEmblems: ['omniscience'],
    });
    expect(
      keepsHand(allLandHand.state, allLandHand.state.players[0].hand, DEFAULT_GREEDY_CONFIG.mulligan),
    ).toBe(false);
  });

  it('keeps 1-land hands with colored spells under Treasure-per-Upkeep', () => {
    const wuThree = makeCreature('wu-3', 'Sky Guard', { generic: 1, W: 1, U: 1 }, 3, 3);
    const forest = makeBasic('Forest');
    const built = scenario({
      hands: [[forest, wuThree, wuThree, wuThree, wuThree, wuThree, wuThree], []],
      quickEmblems: ['treasure-per-upkeep'],
    });
    expect(keepsHand(built.state, built.state.players[0].hand, DEFAULT_GREEDY_CONFIG.mulligan)).toBe(true);
  });

  it('discards lands instead of expensive spells under Omniscience cleanup', () => {
    const expensive = makeCreature('exp-7', 'Colossus Prime', { generic: 6, G: 1 }, 7, 7);
    const forest = makeBasic('Forest');
    const built = scenario({
      hands: [[forest, expensive], []],
      quickEmblems: ['omniscience'],
    });
    const discards = chooseDiscards(
      built.state,
      0,
      built.state.players[0].hand,
      1,
      DEFAULT_GREEDY_CONFIG.discard,
    );
    expect(discards).toHaveLength(1);
    expect(lookupObject(built.state.objects, discards[0]!)?.card.name).toBe('Forest');
  });

  it('stops dropping surplus lands after 3 lands under Omniscience unless hand overflows', () => {
    const forest = makeBasic('Forest');
    const big = makeCreature('big-5', 'Wurm', { generic: 4, G: 1 }, 5, 5);
    const built = scenario({
      hands: [[forest, big], []],
      battlefield: [
        { card: forest, controller: 0 },
        { card: forest, controller: 0 },
        { card: forest, controller: 0 },
      ],
      active: 0,
      step: 'precombatMain',
      quickEmblems: ['omniscience'],
    });
    expect(
      chooseLandDrop(built.state, 0, playLandOptions(built.state), DEFAULT_GREEDY_CONFIG.land),
    ).toBeNull();
  });

  it('prioritizes casting higher-MV spell first under Cascade emblem when both spells are free', () => {
    const oneDrop = makeCreature('c-1', 'Small Imp', { R: 1 }, 1, 1);
    const fiveDrop = makeCreature('c-5', 'Big Giant', { generic: 4, R: 1 }, 4, 4);
    const built = scenario({
      hands: [[oneDrop, fiveDrop], []],
      active: 0,
      step: 'precombatMain',
      quickEmblems: ['omniscience', 'cascade'],
    });
    const decision = pendingDecision(built.state)!;
    const action = chooseCast(
      {
        player: 0,
        state: observeState(built.state, 0, 'sim-qe-cast'),
        decision,
      },
      DEFAULT_GREEDY_CONFIG,
    );
    expect(action).not.toBeNull();
    expect(lookupObject(built.state.objects, action!.oid)?.card.name).toBe('Big Giant');
  });

  it('completes a full greedyBot game and strongBot decisions cleanly with all three Quick Format Emblems enabled', () => {
    const pool = EXAMPLE_CARDS.slice(0, 12);
    const deck: DeckList = { name: 'Emblem Deck', cards: [...pool, ...pool, ...pool, ...pool].slice(0, 40) };
    const session = createSession(
      {
        seed: 'sim-all-emblems-1',
        decks: [deck, deck],
        maximumTurns: 12,
        quickEmblems: ['omniscience', 'cascade', 'treasure-per-upkeep'],
      },
      [botSeat(greedyBot('Greedy-0')), botSeat(greedyBot('Greedy-1'))],
    );
    expect(session.state.result).not.toBeNull();
    expect(session.state.config.quickEmblems).toEqual(['omniscience', 'cascade', 'treasure-per-upkeep']);

    const fiveDrop = makeCreature('sb-5', 'Strong Giant', { generic: 4, R: 1 }, 5, 5);
    const strongBuilt = scenario({
      hands: [[fiveDrop], []],
      active: 0,
      step: 'precombatMain',
      quickEmblems: ['omniscience', 'cascade', 'treasure-per-upkeep'],
    });
    const strongAgent = strongBot('Strong', { ownDeck: deck.cards, opponentPool: deck.cards });
    const strongAction = strongAgent.decide({
      player: 0,
      state: observeState(strongBuilt.state, 0, 'sim-qe-strong'),
      decision: pendingDecision(strongBuilt.state)!,
    });
    expect(strongAction.type).toBe('castSpell');
  });
});
