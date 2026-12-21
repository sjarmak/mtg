/**
 * The strong bot (`strong-bot.ts`): every answer it gives is legal in the real
 * position, a game against greedy plays to the end, the same deal replays the
 * same game (undo and reload depend on it), and its guess at the hidden cards
 * draws only on what the seat may know.
 *
 * Its strength is not asserted here. That is a head-to-head over hundreds of
 * paired games, recorded in the stronger-bots design record, and a suite case
 * small enough to run here would measure noise.
 */
import { describe, expect, it } from 'vitest';
import { BASIC_LAND_TYPES, basicLand, EXAMPLE_CARDS, mana, parseCard } from '@mtg/dsl';
import type { CardInput, CreatureCard, InstantCard } from '@mtg/dsl';
import type { GameEvent, GameSetup, GameState, PlayerAgent } from '@mtg/kernel';
import {
  agentView,
  createGame,
  lookupObject,
  observeState,
  pendingDecision,
  reduce,
  scenario,
  settleAgentAction,
  stateFingerprint,
  validateAction,
} from '@mtg/kernel';
import {
  FIXTURE_DECK_RW,
  FIXTURE_DECK_UB,
  STRONG_BOT_CONFIG,
  greedyBot,
  guessHiddenCards,
  strongBot,
} from '@mtg/sim';

// Six turns: enough for attacks, blocks and spells to be searched, and short
// enough for two searched games to fit well inside a unit budget.
const SETUP: GameSetup = {
  seed: 'strong-bot/v0',
  decks: [FIXTURE_DECK_RW, FIXTURE_DECK_UB],
  startingPlayer: 0,
  maximumTurns: 6,
};
const KNOWLEDGE = { ownDeck: FIXTURE_DECK_RW.cards, opponentPool: FIXTURE_DECK_UB.cards };

/** Plays to the end, or to `untilTurn`, checking every answer against the real state. */
function play(
  agents: readonly [PlayerAgent, PlayerAgent],
  untilTurn = Infinity,
  setup: GameSetup = SETUP,
): {
  readonly state: GameState;
  readonly illegal: readonly string[];
  readonly actions: readonly { readonly player: 0 | 1; readonly type: string }[];
} {
  let state = createGame(setup).state;
  const illegal: string[] = [];
  const actions: { readonly player: 0 | 1; readonly type: string }[] = [];
  for (let n = 0; state.result === null && state.turn.number < untilTurn; n += 1) {
    if (n > 20_000) throw new Error('the game did not end');
    const decision = pendingDecision(state);
    if (decision === null) throw new Error('no decision in an unfinished game');
    const at = state;
    const action = agents[decision.player].decide(
      agentView(at, decision.player, decision, `t:${String(n)}`, (candidate) =>
        settleAgentAction(at, candidate),
      ),
    );
    actions.push({ player: decision.player, type: action.type });
    const refused = validateAction(state, action);
    if (refused !== null) illegal.push(`${action.type}: ${refused}`);
    state = reduce(state, action).state;
  }
  return { state, illegal, actions };
}

describe('strong bot', { timeout: 120_000 }, () => {
  it('plays a capped game against greedy to its end with only legal answers, and replays it exactly', () => {
    const first = play([strongBot('strong', KNOWLEDGE), greedyBot('greedy')]);
    expect(first.illegal).toEqual([]);
    expect(first.state.result).not.toBeNull();
    const again = play([strongBot('strong', KNOWLEDGE), greedyBot('greedy')]);
    expect(stateFingerprint(again.state)).toBe(stateFingerprint(first.state));
  });

  it("guesses the opponent's hidden cards from its pool and keeps every zone its size", () => {
    const real = play([greedyBot('a'), greedyBot('b')], 3).state;
    const observation = observeState(real, 0, 'test') as unknown as GameState;
    const guess = guessHiddenCards(observation, 0, KNOWLEDGE, 'seed');
    const pool = new Set(FIXTURE_DECK_UB.cards.map((card) => card.id));
    const own = new Set(FIXTURE_DECK_RW.cards.map((card) => card.id));
    for (const seat of [0, 1] as const) {
      expect(guess.players[seat].hand).toHaveLength(real.players[seat].hand.length);
      expect(guess.players[seat].library).toHaveLength(real.players[seat].library.length);
    }
    const hidden = [...guess.players[1].hand, ...guess.players[1].library];
    expect(hidden.length).toBeGreaterThan(0);
    for (const oid of hidden) {
      const object = lookupObject(guess.objects, oid);
      expect(object).toBeDefined();
      expect(pool.has(object?.card.id ?? '')).toBe(true);
    }
    for (const oid of guess.players[0].library) {
      expect(own.has(lookupObject(guess.objects, oid)?.card.id ?? '')).toBe(true);
    }
    // A guess is a position the kernel can play on.
    expect(pendingDecision(guess)).not.toBeNull();
  });

  it('keeps opening hands and activates the Momir avatar cleanly with exact replay', () => {
    const momirCards = BASIC_LAND_TYPES.map((type, index) => basicLand(type, 'MOM', index + 1)).flatMap(
      (card) => Array.from({ length: 12 }, () => card),
    );
    const momirSetup: GameSetup = {
      seed: 'strong-bot/momir-v0',
      decks: [
        { name: 'Momir A', cards: momirCards },
        { name: 'Momir B', cards: momirCards },
      ],
      momirPool: EXAMPLE_CARDS.filter((card) => card.kind === 'creature'),
      startingPlayer: 0,
      maximumTurns: 6,
    };
    const knowledge = { ownDeck: momirCards, opponentPool: momirCards };
    const first = play([strongBot('strong', knowledge), greedyBot('greedy')], Infinity, momirSetup);
    expect(first.illegal).toEqual([]);
    expect(first.state.players[0].mulligans).toBe(0);
    expect(first.state.players[1].mulligans).toBe(0);
    expect(first.actions.some((entry) => entry.player === 0 && entry.type === 'activateMomir')).toBe(true);
    expect(first.actions.some((entry) => entry.player === 1 && entry.type === 'activateMomir')).toBe(true);
    const again = play([strongBot('strong', knowledge), greedyBot('greedy')], Infinity, momirSetup);
    expect(stateFingerprint(again.state)).toBe(stateFingerprint(first.state));
  });

  it('casts and attacks with Goblin Guide on Turn 1–2 against an empty board, logs its reveal, and avoids suicide blocks', () => {
    const mountain = basicLand('Mountain', 'ZEN', 1);
    const island = basicLand('Island', 'ZEN', 2);
    const plains = basicLand('Plains', 'ZEN', 3);
    const bolt = parseCard({
      id: 'sb-bolt',
      set: { code: 'ZEN', collectorNumber: 4 },
      rarity: 'common',
      kind: 'instant',
      name: 'Lightning Bolt',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
    } satisfies CardInput) as InstantCard;
    const counterspell = parseCard({
      id: 'sb-counter',
      set: { code: 'ZEN', collectorNumber: 5 },
      rarity: 'common',
      kind: 'instant',
      name: 'Counterspell',
      manaCost: mana({ U: 2 }),
      colors: ['U'],
      effects: [{ kind: 'counterSpell' }],
    } satisfies CardInput) as InstantCard;
    const goblinGuide = parseCard({
      id: 'sb-goblin-guide',
      set: { code: 'ZEN', collectorNumber: 126 },
      rarity: 'rare',
      kind: 'creature',
      name: 'Goblin Guide',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      subtypes: ['Goblin', 'Scout'],
      power: 2,
      toughness: 2,
      keywords: ['haste'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfAttacks',
          effects: [{ kind: 'defendingPlayerRevealsTopIfLandToHand' }],
        },
      ],
    } satisfies CardInput) as CreatureCard;
    const wall = parseCard({
      id: 'sb-wall',
      set: { code: 'ZEN', collectorNumber: 6 },
      rarity: 'common',
      kind: 'creature',
      name: 'Hill Giant',
      manaCost: mana({ generic: 3, R: 1 }),
      colors: ['R'],
      subtypes: ['Giant'],
      power: 3,
      toughness: 3,
    } satisfies CardInput) as CreatureCard;

    // 45% land density in opponent pool mimics Caw-Go control where sampled worlds frequently reveal lands.
    const borosDeck = [
      ...Array.from({ length: 24 }, () => mountain),
      ...Array.from({ length: 16 }, () => goblinGuide),
      ...Array.from({ length: 20 }, () => bolt),
    ];
    const controlDeck = [
      ...Array.from({ length: 14 }, () => island),
      ...Array.from({ length: 13 }, () => plains),
      ...Array.from({ length: 33 }, () => counterspell),
    ];
    const ggKnowledge = { ownDeck: borosDeck, opponentPool: controlDeck };

    for (const seed of ['gg-t1-a', 'gg-t1-b', 'gg-t2-c']) {
      // Turn 1 precombat cast + attack with Goblin Guide into empty board.
      const pre = scenario({
        active: 0,
        turn: 1,
        step: 'precombatMain',
        battlefield: [{ card: mountain, controller: 0 }],
        hands: [
          [goblinGuide, bolt, mountain, mountain, bolt],
          [island, plains, counterspell, counterspell, island, plains, counterspell],
        ],
        libraries: [borosDeck.slice(0, 50), controlDeck.slice(0, 50)],
      });
      const events: GameEvent[] = [];
      let state = pre.state;
      const gBot = greedyBot('greedy');
      const sBot = strongBot('strong', ggKnowledge);
      const agents = [sBot, gBot] as const;
      for (let step = 0; step < 40 && state.result === null && state.turn.number === 1; step += 1) {
        const decision = pendingDecision(state);
        if (decision === null) break;
        const at = state;
        const view = agentView(at, decision.player, decision, `${seed}:${String(step)}`, (c) =>
          settleAgentAction(at, c),
        );
        const action = agents[decision.player].decide(view);
        const res = reduce(state, action);
        state = res.state;
        events.push(...res.events);
      }
      expect(
        events.some(
          (event) => event.type === 'attackersDeclared' && event.player === 0 && event.attacks.length === 1,
        ),
        `${seed}: strongBot should cast precombat and attack with Goblin Guide`,
      ).toBe(true);
      expect(
        events.some((event) => event.type === 'libraryTopRevealed' && event.player === 1),
        `${seed}: Goblin Guide attack trigger should emit libraryTopRevealed`,
      ).toBe(true);
      expect(state.players[1].life).toBeLessThanOrEqual(18);
    }

    // Both greedyBot and strongBot also attack directly at declareAttackers on Turn 1–2 against an empty board.
    const atk = scenario({
      active: 0,
      turn: 2,
      step: 'declareAttackers',
      battlefield: [
        { card: goblinGuide, controller: 0 },
        { card: mountain, controller: 0, tapped: true },
        { card: island, controller: 1, tapped: true },
      ],
      hands: [
        [bolt, mountain],
        [island, plains, counterspell, counterspell, island, plains],
      ],
      libraries: [borosDeck.slice(0, 50), controlDeck.slice(0, 50)],
    });
    const atkDecision = pendingDecision(atk.state)!;
    const atkView = agentView(atk.state, 0, atkDecision, 'gg-atk', (c) => settleAgentAction(atk.state, c));
    expect(greedyBot('greedy').decide(atkView)).toMatchObject({
      type: 'declareAttackers',
      attackers: [{ defender: 1 }],
    });
    expect(strongBot('strong', ggKnowledge).decide(atkView)).toMatchObject({
      type: 'declareAttackers',
      attackers: [{ defender: 1 }],
    });

    // Neither bot suicides Goblin Guide into a 3/3 blocker.
    const blocked = scenario({
      active: 0,
      turn: 2,
      step: 'declareAttackers',
      battlefield: [
        { card: goblinGuide, controller: 0 },
        { card: wall, controller: 1 },
      ],
      hands: [[bolt], [island]],
      libraries: [borosDeck.slice(0, 50), controlDeck.slice(0, 50)],
    });
    const blkDecision = pendingDecision(blocked.state)!;
    const blkView = agentView(blocked.state, 0, blkDecision, 'gg-blk', (c) =>
      settleAgentAction(blocked.state, c),
    );
    expect(greedyBot('greedy').decide(blkView)).toMatchObject({ type: 'declareAttackers', attackers: [] });
    expect(strongBot('strong', ggKnowledge).decide(blkView)).toMatchObject({
      type: 'declareAttackers',
      attackers: [],
    });
  });

  it('deduplicates symmetric wide-board targets while keeping player-target lines under priorityCandidates cap', () => {
    const mountain = basicLand('Mountain', 'ZEN', 1);
    const bolt = parseCard({
      id: 'sb-wide-bolt',
      set: { code: 'ZEN', collectorNumber: 4 },
      rarity: 'common',
      kind: 'instant',
      name: 'Lightning Bolt',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
    } satisfies CardInput) as InstantCard;
    const giant = parseCard({
      id: 'sb-wide-giant',
      set: { code: 'ZEN', collectorNumber: 6 },
      rarity: 'common',
      kind: 'creature',
      name: 'Hill Giant',
      manaCost: mana({ generic: 3, R: 1 }),
      colors: ['R'],
      subtypes: ['Giant'],
      power: 3,
      toughness: 3,
    } satisfies CardInput) as CreatureCard;
    const deck = [
      ...Array.from({ length: 20 }, () => mountain),
      ...Array.from({ length: 12 }, () => giant),
      ...Array.from({ length: 8 }, () => bolt),
    ];
    const wide = scenario({
      active: 0,
      turn: 8,
      step: 'precombatMain',
      life: [20, 3],
      battlefield: [
        { card: mountain, controller: 0 },
        ...Array.from({ length: 6 }, () => ({ card: giant, controller: 0 as const })),
        ...Array.from({ length: 6 }, () => ({ card: giant, controller: 1 as const })),
      ],
      hands: [[bolt, bolt], []],
      libraries: [deck.slice(0, 20), deck.slice(0, 20)],
    });
    const decision = pendingDecision(wide.state)!;
    const view = agentView(wide.state, 0, decision, 'wide-dedup', (c) => settleAgentAction(wide.state, c));
    const chosen = strongBot(
      'strong-wide',
      { ownDeck: deck, opponentPool: deck },
      { ...STRONG_BOT_CONFIG, priorityCandidates: 4 },
    ).decide(view);
    expect(chosen).toMatchObject({
      type: 'castSpell',
      player: 0,
      targets: [{ kind: 'player', player: 1 }],
    });
    expect(validateAction(wide.state, chosen)).toBeNull();
  });
});
