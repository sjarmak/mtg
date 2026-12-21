import { describe, expect, it } from 'vitest';
import { BASIC_LANDS, parseCard, type Card, type CardInput } from '@mtg/dsl';
import {
  agentView,
  botSeat,
  chooseAction,
  createSession,
  humanSeat,
  lookupObject,
  pendingDecision,
  replaySession,
  stateFingerprint,
  type GameSetup,
} from '@mtg/kernel';
import { greedyBot, STRONG_BOT_CONFIG, strongBot } from '../src';
import type { Action } from '@mtg/kernel';

const MOMIR_DECK: readonly Card[] = BASIC_LANDS.flatMap((land) => Array.from({ length: 12 }, () => land));

function makeCreature(name: string, mv: number, power: number, toughness: number): Card {
  return parseCard({
    kind: 'creature',
    id: `sim-creature-${mv}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    name,
    rarity: 'common',
    set: { code: 'SIM', collectorNumber: mv + 1 },
    manaCost: { generic: mv },
    colors: [],
    power,
    toughness,
  } as CardInput);
}

const POOL_CREATURES: readonly Card[] = [
  makeCreature('Vanguard Hound', 2, 2, 2),
  makeCreature('Hill Golem', 3, 3, 3),
  makeCreature('Iron Colossus', 4, 4, 4),
  makeCreature('Elder Leviathan', 6, 6, 6),
];

const BOLT = parseCard({
  kind: 'instant',
  id: 'sim-jhoira-bolt',
  name: 'Sim Bolt',
  rarity: 'common',
  set: { code: 'SIM', collectorNumber: 50 },
  manaCost: { R: 1 },
  colors: ['R'],
  effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
} as CardInput);

const DIVINATION = parseCard({
  kind: 'sorcery',
  id: 'sim-jhoira-divination',
  name: 'Sim Divination',
  rarity: 'common',
  set: { code: 'SIM', collectorNumber: 51 },
  manaCost: { generic: 2, U: 1 },
  colors: ['U'],
  effects: [{ kind: 'drawCards', count: 2, target: { kind: 'noTarget' } }],
} as CardInput);

const SALVE = parseCard({
  kind: 'instant',
  id: 'sim-jhoira-salve',
  name: 'Sim Salve',
  rarity: 'common',
  set: { code: 'SIM', collectorNumber: 52 },
  manaCost: { W: 1 },
  colors: ['W'],
  effects: [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }],
} as CardInput);

const SHATTER = parseCard({
  kind: 'instant',
  id: 'sim-jhoira-shatter',
  name: 'Sim Shatter',
  rarity: 'common',
  set: { code: 'SIM', collectorNumber: 53 },
  manaCost: { generic: 1, R: 1 },
  colors: ['R'],
  effects: [{ kind: 'destroyPermanent', target: { kind: 'targetArtifactOrEnchantment' } }],
} as CardInput);

const LAVA_AXE = parseCard({
  kind: 'sorcery',
  id: 'sim-jhoira-lava-axe',
  name: 'Sim Lava Axe',
  rarity: 'common',
  set: { code: 'SIM', collectorNumber: 54 },
  manaCost: { generic: 4, R: 1 },
  colors: ['R'],
  effects: [{ kind: 'dealDamage', amount: 5, target: { kind: 'targetPlayer' } }],
} as CardInput);

const SWORD_1 = parseCard({
  kind: 'artifact',
  id: 'sim-sto-sword',
  name: 'Sim Blade',
  rarity: 'common',
  set: { code: 'SIM', collectorNumber: 60 },
  manaCost: { generic: 1 },
  colors: [],
  subtypes: ['Equipment'],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 1 }, tapSelf: false, sacrificeSelf: false },
      effects: [],
      attach: {
        modifications: [{ kind: 'statBonus', power: 2, toughness: 1 }],
      },
    },
  ],
} as CardInput);

const SHIELD_2 = parseCard({
  kind: 'artifact',
  id: 'sim-sto-shield',
  name: 'Sim Buckler',
  rarity: 'common',
  set: { code: 'SIM', collectorNumber: 61 },
  manaCost: { generic: 2 },
  colors: [],
  subtypes: ['Equipment'],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 1 }, tapSelf: false, sacrificeSelf: false },
      effects: [],
      attach: {
        modifications: [{ kind: 'statBonus', power: 0, toughness: 3 }],
      },
    },
  ],
} as CardInput);

function decks(): GameSetup['decks'] {
  return [
    { name: 'Bot A', cards: MOMIR_DECK },
    { name: 'Bot B', cards: MOMIR_DECK },
  ];
}

describe('MoJho and MoJhoSto bot policies', () => {
  it('greedy-bot activates both Momir and Jhoira and casts offered spells in MoJhoSto games', () => {
    const setup: GameSetup = {
      seed: 'sim-mojhosto-greedy-1',
      decks: decks(),
      momirPool: POOL_CREATURES,
      jhoiraPool: [BOLT, SALVE, SHATTER, DIVINATION, LAVA_AXE],
      stonehewerPool: [SWORD_1, SHIELD_2],
    };
    const actions: Action[] = [];
    const agents = [greedyBot('Greedy A'), greedyBot('Greedy B')] as const;
    let session = createSession(setup, [humanSeat('Greedy A'), humanSeat('Greedy B')]);
    for (let guard = 0; guard < 2000 && session.pending !== null; guard += 1) {
      const decision = pendingDecision(session.state)!;
      const action = agents[decision.player].decide(
        agentView(session.state, decision.player, decision, `step-${String(guard)}`),
      );
      actions.push(action);
      session = chooseAction(session, action);
    }
    expect(session.state.result).not.toBeNull();
    expect(actions.some((action) => action.type === 'activateMomir')).toBe(true);
    expect(actions.some((action) => action.type === 'activateJhoira')).toBe(true);
    expect(
      actions.some((action) => action.type === 'castSpell' && action.castingCost === 'withoutMana'),
    ).toBe(true);
  });

  it('greedy-bot picks the highest-value offered spell from Jhoira freeCast (burn/draw over uncastable/weak)', () => {
    const setup: GameSetup = {
      seed: 'sim-jhoira-pick-best',
      decks: decks(),
      momirPool: POOL_CREATURES,
      jhoiraPool: [BOLT, SALVE, SHATTER],
      startingPlayer: 0,
    };
    let session = createSession(setup, [humanSeat('A'), humanSeat('B')]);
    // Advance until player 0 has 3 lands in main phase.
    for (let guard = 0; guard < 150; guard += 1) {
      const pending = session.pending!;
      if (pending.kind === 'mulligan') {
        session = chooseAction(
          session,
          pending.options.find((o) => o.type === 'keepHand')!,
        );
        continue;
      }
      const p0Lands = session.state.battlefield.filter(
        (oid) => lookupObject(session.state.objects, oid)?.controller === 0,
      ).length;
      if (pending.player === 0 && pending.kind === 'priority' && session.state.turn.active === 0) {
        const land = pending.options.find((o) => o.type === 'playLand');
        if (land !== undefined) {
          session = chooseAction(session, land);
          continue;
        }
        if (p0Lands >= 3 && session.state.turn.step === 'precombatMain') break;
      }
      session = chooseAction(
        session,
        pending.options.find((o) => o.type === 'passPriority') ?? pending.options[0]!,
      );
    }
    const jhoiraOpt = session.pending!.options.find((o) => o.type === 'activateJhoira')!;
    session = chooseAction(session, jhoiraOpt);
    while (session.pending?.kind === 'priority' && session.state.stack.length > 0) {
      session = chooseAction(session, { type: 'passPriority', player: session.pending.player });
    }
    expect(session.pending?.kind).toBe('freeCast');

    const bot = greedyBot('Evaluator');
    const decision = pendingDecision(session.state)!;
    const chosen = bot.decide(agentView(session.state, decision.player, decision, 'eval'));
    expect(chosen.type).toBe('castSpell');
    if (chosen.type === 'castSpell') {
      const card = lookupObject(session.state.objects, chosen.oid)?.card;
      // Bolt aimed at opponent beats Salve (+3 life) and uncastable Shatter.
      expect(card?.name).toBe('Sim Bolt');
      expect(chosen.targets[0]).toEqual({ kind: 'player', player: 1 });
    }
  });

  it('strong-bot completes a MoJhoSto game cleanly and replays deterministically', () => {
    const setup: GameSetup = {
      seed: 'sim-mojhosto-strong-1',
      decks: decks(),
      momirPool: POOL_CREATURES,
      jhoiraPool: [BOLT, SALVE, DIVINATION, LAVA_AXE],
      stonehewerPool: [SWORD_1, SHIELD_2],
    };
    const strong = strongBot(
      'Strong',
      { ownDeck: MOMIR_DECK, opponentPool: MOMIR_DECK },
      { ...STRONG_BOT_CONFIG, worlds: 2, turnHorizon: 1, decisionBudget: 40 },
    );
    const seats = [botSeat(strong), botSeat(greedyBot('Greedy'))] as const;
    const game = createSession(setup, seats);
    expect(game.state.result).not.toBeNull();
    expect(game.events.some((event) => event.type === 'tokenCreated')).toBe(true);

    const replayed = replaySession(setup, seats, game.choices);
    expect(stateFingerprint(replayed.state)).toBe(stateFingerprint(game.state));
  }, 60_000);
});
