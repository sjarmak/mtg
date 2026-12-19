import { describe, expect, it } from 'vitest';
import { BASIC_LANDS, parseCard, type Card, type CardInput } from '@mtg/dsl';
import {
  agentView,
  attachmentOf,
  chooseAction,
  createGame,
  createSession,
  humanSeat,
  jhoiraAvatarId,
  lookupObject,
  momirAvatarId,
  pendingDecision,
  powerOf,
  recordKernelReplay,
  recordKernelReplayChoice,
  replayKernelRecord,
  replaySession,
  seatState,
  simpleAgent,
  stateFingerprint,
  stonehewerAvatarId,
  toughnessOf,
  validateAction,
  type Action,
  type GameSession,
  type GameSetup,
} from '../src';

const MOMIR_DECK: readonly Card[] = BASIC_LANDS.flatMap((land) =>
  Array.from({ length: 12 }, () => land),
);

function makeCreature(name: string, mv: number, power = 2, toughness = 2): Card {
  return parseCard({
    kind: 'creature',
    id: `test-creature-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: mv + 1 },
    manaCost: mv === 0 ? {} : { generic: mv },
    colors: [],
    power,
    toughness,
  } as CardInput);
}

const BEAR_2 = makeCreature('Test Bear', 2, 2, 2);
const BEAST_4 = makeCreature('Test Beast', 4, 4, 4);
const DRYAD_0 = parseCard({
  kind: 'creature',
  id: 'test-dryad-0',
  name: 'Dryad Arbor',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 90 },
  land: true,
  colors: ['G'],
  manaCost: {},
  supertypes: [],
  subtypes: ['Forest', 'Dryad'],
  power: 1,
  toughness: 1,
} as CardInput);

const BOLT = parseCard({
  kind: 'instant',
  id: 'test-bolt',
  name: 'Test Bolt',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 10 },
  manaCost: { R: 1 },
  colors: ['R'],
  effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
} as CardInput);

const SHATTER = parseCard({
  kind: 'instant',
  id: 'test-shatter',
  name: 'Test Shatter',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 11 },
  manaCost: { generic: 1, R: 1 },
  colors: ['R'],
  effects: [{ kind: 'destroyPermanent', target: { kind: 'targetArtifactOrEnchantment' } }],
} as CardInput);

const OPT_DRAW = parseCard({
  kind: 'instant',
  id: 'test-draw-instant',
  name: 'Test Quick Draw',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 12 },
  manaCost: { U: 1 },
  colors: ['U'],
  effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
} as CardInput);

const GAIN_INSTANT = parseCard({
  kind: 'instant',
  id: 'test-gain-instant',
  name: 'Test Salve',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 13 },
  manaCost: { W: 1 },
  colors: ['W'],
  effects: [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }],
} as CardInput);

const DIVINATION = parseCard({
  kind: 'sorcery',
  id: 'test-divination',
  name: 'Test Divination',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 20 },
  manaCost: { generic: 2, U: 1 },
  colors: ['U'],
  effects: [{ kind: 'drawCards', count: 2, target: { kind: 'noTarget' } }],
} as CardInput);

const RAISE_TOKENS = parseCard({
  kind: 'sorcery',
  id: 'test-raise-tokens',
  name: 'Test Token Sorcery',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 21 },
  manaCost: { generic: 1, W: 1 },
  colors: ['W'],
  effects: [
    {
      kind: 'createToken',
      count: 1,
      token: {
        name: 'Soldier',
        colors: ['W'],
        subtypes: ['Soldier'],
        power: 1,
        toughness: 1,
        keywords: [],
      },
    },
  ],
} as CardInput);

const SORCERY_BURN = parseCard({
  kind: 'sorcery',
  id: 'test-lava-spike',
  name: 'Test Lava Spike',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 22 },
  manaCost: { R: 1 },
  colors: ['R'],
  effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'targetPlayer' } }],
} as CardInput);

const SHORT_SWORD_1 = parseCard({
  kind: 'artifact',
  id: 'test-short-sword',
  name: 'Test Short Sword',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 30 },
  manaCost: { generic: 1 },
  colors: [],
  subtypes: ['Equipment'],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 1 }, tapSelf: false, sacrificeSelf: false },
      effects: [],
      attach: {
        modifications: [{ kind: 'statBonus', power: 1, toughness: 1 }],
      },
    },
  ],
} as CardInput);

const HEAVY_AXE_4 = parseCard({
  kind: 'artifact',
  id: 'test-heavy-axe',
  name: 'Test Heavy Axe',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 31 },
  manaCost: { generic: 4 },
  colors: [],
  subtypes: ['Equipment'],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 2 }, tapSelf: false, sacrificeSelf: false },
      effects: [],
      attach: {
        modifications: [{ kind: 'statBonus', power: 4, toughness: 0 }],
      },
    },
  ],
} as CardInput);

function decks(): GameSetup['decks'] {
  return [
    { name: 'Alice', cards: MOMIR_DECK },
    { name: 'Bob', cards: MOMIR_DECK },
  ];
}

function advanceToMainWithLands(setup: GameSetup, targetLands: number): GameSession {
  let session = createSession(setup, [humanSeat('Alice'), humanSeat('Bob')]);
  for (let guard = 0; guard < 200; guard += 1) {
    const pending = session.pending;
    if (pending === null) break;
    if (pending.kind === 'mulligan') {
      const keep = pending.options.find((o) => o.type === 'keepHand') ?? pending.options[0]!;
      session = chooseAction(session, keep);
      continue;
    }
    const p0Lands = session.state.battlefield.filter((oid) => {
      const obj = lookupObject(session.state.objects, oid);
      return obj?.controller === 0 && obj.card.kind === 'land';
    }).length;
    if (
      pending.player === 0 &&
      pending.kind === 'priority' &&
      session.state.turn.active === 0 &&
      session.state.turn.step === 'precombatMain' &&
      session.state.stack.length === 0
    ) {
      const playLand = pending.options.find((o) => o.type === 'playLand');
      if (playLand !== undefined) {
        session = chooseAction(session, playLand);
        continue;
      }
      if (p0Lands >= targetLands) break;
    }
    const pass = pending.options.find((o) => o.type === 'passPriority') ?? pending.options[0]!;
    session = chooseAction(session, pass);
  }
  return session;
}

describe('MoJho and MoJhoSto kernel Vanguard presets', () => {
  it('validates Jhoira and Stonehewer setup pools and keeps pure Momir backwards-compatible', () => {
    const pure = createGame({ seed: 'pure-momir', decks: decks(), momirPool: [BEAR_2] });
    expect(pure.state.momir?.jhoiraPool).toBeUndefined();
    expect(pure.state.momir?.stonehewerPool).toBeUndefined();

    expect(() =>
      createGame({ seed: 'bad-1', decks: decks(), jhoiraPool: [BOLT] }),
    ).toThrow(/require a Momir creature pool/);
    expect(() =>
      createGame({ seed: 'bad-2', decks: decks(), momirPool: [BEAR_2], jhoiraPool: [BEAR_2] }),
    ).toThrow(/nonempty instant\/sorcery pool/);
    expect(() =>
      createGame({ seed: 'bad-3', decks: decks(), momirPool: [BEAR_2], stonehewerPool: [BOLT] }),
    ).toThrow(/nonempty Equipment pool/);
  });

  it('activates Jhoira separately from Momir, offers 3 deterministic spells, casts 1 free, and conceals from opponent', () => {
    const setup: GameSetup = {
      seed: 'mojho-test-1',
      decks: decks(),
      momirPool: [BEAR_2],
      jhoiraPool: [BOLT, OPT_DRAW, GAIN_INSTANT, SHATTER, DIVINATION, SORCERY_BURN],
      startingPlayer: 0,
    };

    // With only 2 lands, Jhoira ({3}) is not legal yet.
    const twoLands = advanceToMainWithLands(setup, 2);
    expect(twoLands.pending?.options.some((o) => o.type === 'activateJhoira')).toBe(false);

    // With 5 lands, both Momir and Jhoira are legal on the same turn!
    let session = advanceToMainWithLands(setup, 5);
    const jhoiraInstant = session.pending!.options.find(
      (o): o is Extract<Action, { type: 'activateJhoira' }> =>
        o.type === 'activateJhoira' && o.kind === 'instant',
    );
    expect(jhoiraInstant).toBeDefined();

    // Activate Jhoira (Instant), then pass priority so Jhoira resolves.
    session = chooseAction(session, jhoiraInstant!);
    expect(session.state.stack.some((entry) => entry.jhoiraKind === 'instant')).toBe(true);
    expect(session.state.momir?.jhoiraLastActivationTurn).toBe(session.state.turn.number);

    // Resolve Jhoira off the stack.
    while (session.pending?.kind === 'priority' && session.state.stack.length > 0) {
      session = chooseAction(session, { type: 'passPriority', player: session.pending.player });
    }

    // Now paused on `freeCast` with 3 distinct instant offers!
    expect(session.pending?.kind).toBe('freeCast');
    expect(session.pending?.player).toBe(0);
    const offers = session.state.pendingFreeCast?.jhoira?.offers ?? [];
    expect(offers).toHaveLength(3);
    expect(new Set(offers.map((o) => o.card.name)).size).toBe(3);
    expect(offers.every((o) => o.card.kind === 'instant')).toBe(true);

    // Opponent cannot see pending Jhoira offers in seatState.
    const oppView = seatState(session.state, 1, 'check');
    expect(oppView.pendingFreeCast).toBeUndefined();
    for (const offer of offers) {
      expect(lookupObject(oppView.objects, offer.oid)).toBeUndefined();
    }

    // Cast one offered spell (e.g., Test Bolt targeting opponent or Test Quick Draw / Test Salve).
    const castOpt =
      session.pending!.options.find(
        (o) =>
          o.type === 'castSpell' &&
          o.targets.some((t) => t?.kind === 'player' && t.player === 1),
      ) ?? session.pending!.options.find((o) => o.type === 'castSpell');
    expect(castOpt).toBeDefined();
    const oppLifeBefore = session.state.players[1].life;
    const handBefore = session.state.players[0].hand.length;
    const myLifeBefore = session.state.players[0].life;

    session = chooseAction(session, castOpt!);
    // Only 1 of the 3 is cast — pendingFreeCast is cleared immediately!
    expect(session.state.pendingFreeCast).toBeUndefined();
    expect(session.state.stack.length).toBe(1);

    // Resolve the cast copied spell.
    while (session.pending?.kind === 'priority' && session.state.stack.length > 0) {
      session = chooseAction(session, { type: 'passPriority', player: session.pending.player });
    }
    expect(
      session.state.players[1].life < oppLifeBefore ||
        session.state.players[0].hand.length > handBefore ||
        session.state.players[0].life > myLifeBefore,
    ).toBe(true);

    // Jhoira cannot be activated a second time this turn, but Momir CAN still be activated this turn!
    expect(session.pending?.options.some((o) => o.type === 'activateJhoira')).toBe(false);
    expect(
      validateAction(session.state, {
        type: 'activateJhoira',
        player: 0,
        kind: 'sorcery',
        discard: session.state.players[0].hand[0]!,
      }),
    ).toMatch(/already been activated/);
    const momirOpt = session.pending?.options.find(
      (o) => o.type === 'activateMomir' && o.x === 2,
    );
    expect(momirOpt).toBeDefined();
    session = chooseAction(session, momirOpt!);
    while (session.pending?.kind === 'priority' && session.state.stack.length > 0) {
      session = chooseAction(session, { type: 'passPriority', player: session.pending.player });
    }
    expect(
      session.state.battlefield.some(
        (oid) => lookupObject(session.state.objects, oid)?.card.name === 'Test Bear',
      ),
    ).toBe(true);

    // Replay from seed reaches the exact same fingerprint.
    const replayed = replaySession(setup, [humanSeat('Alice'), humanSeat('Bob')], session.choices);
    expect(stateFingerprint(replayed.state)).toBe(stateFingerprint(session.state));
  });

  it('allows declining Jhoira cleanly even when no offered spell has legal targets', () => {
    const setup: GameSetup = {
      seed: 'mojho-decline-test',
      decks: decks(),
      momirPool: [BEAR_2],
      // Only artifact destruction — no artifacts on board!
      jhoiraPool: [SHATTER],
      startingPlayer: 0,
    };
    let session = advanceToMainWithLands(setup, 3);
    const jhoiraOpt = session.pending!.options.find((o) => o.type === 'activateJhoira')!;
    session = chooseAction(session, jhoiraOpt);
    while (session.pending?.kind === 'priority' && session.state.stack.length > 0) {
      session = chooseAction(session, { type: 'passPriority', player: session.pending.player });
    }
    expect(session.pending?.kind).toBe('freeCast');
    expect(session.pending?.options.filter((o) => o.type !== 'concede').map((o) => o.type)).toEqual([
      'declineFreeCast',
    ]);
    const decline = session.pending!.options.find((o) => o.type === 'declineFreeCast')!;
    session = chooseAction(session, decline);
    expect(session.state.pendingFreeCast).toBeUndefined();
    expect(session.pending?.kind).toBe('priority');
  });

  it('triggers Stonehewer for Momir tokens (attaching MV <= creature MV Equipment) and not for non-Momir tokens', () => {
    const setup: GameSetup = {
      seed: 'mojhosto-stonehewer-test',
      decks: decks(),
      momirPool: [DRYAD_0, BEAR_2, BEAST_4],
      jhoiraPool: [RAISE_TOKENS],
      stonehewerPool: [SHORT_SWORD_1, HEAVY_AXE_4],
      startingPlayer: 0,
    };

    let session = advanceToMainWithLands(setup, 5);
    expect(momirAvatarId(0)).toBe('avatar-0');
    expect(jhoiraAvatarId(0)).toBe('avatar-jhoira-0');
    expect(stonehewerAvatarId(0)).toBe('avatar-stonehewer-0');

    // Activate Momir for X=2 -> creates Test Bear (MV 2).
    // Stonehewer must find ONLY Test Short Sword (MV 1 <= 2), NEVER Test Heavy Axe (MV 4)!
    const momir2 = session.pending!.options.find(
      (o) => o.type === 'activateMomir' && o.x === 2,
    )!;
    session = chooseAction(session, momir2);
    // Resolve Momir trigger -> Bear enters -> Stonehewer trigger goes on stack!
    while (session.pending?.kind === 'priority' && session.state.stack.length > 0) {
      session = chooseAction(session, { type: 'passPriority', player: session.pending.player });
    }

    const bearOid = session.state.battlefield.find(
      (oid) => lookupObject(session.state.objects, oid)?.card.name === 'Test Bear',
    );
    expect(bearOid).toBeDefined();
    const swordOid = session.state.battlefield.find(
      (oid) => lookupObject(session.state.objects, oid)?.card.name === 'Test Short Sword',
    );
    expect(swordOid).toBeDefined();
    expect(attachmentOf(session.state, swordOid!)).toBe(bearOid);
    // +1/+1 bonus from Test Short Sword is live!
    expect(powerOf(session.state, bearOid!)).toBe(3);
    expect(toughnessOf(session.state, bearOid!)).toBe(3);
    expect(
      session.state.battlefield.some(
        (oid) => lookupObject(session.state.objects, oid)?.card.name === 'Test Heavy Axe',
      ),
    ).toBe(false);

    // Now cast a sorcery via Jhoira that creates a non-Momir 1/1 Soldier token.
    // Stonehewer must NOT trigger for a non-Momir token!
    const equipmentCountBefore = session.state.battlefield.filter((oid) =>
      lookupObject(session.state.objects, oid)?.card.subtypes.includes('Equipment'),
    ).length;
    const jhoiraSorcery = session.pending!.options.find(
      (o) => o.type === 'activateJhoira' && o.kind === 'sorcery',
    )!;
    session = chooseAction(session, jhoiraSorcery);
    while (session.pending?.kind === 'priority' && session.state.stack.length > 0) {
      session = chooseAction(session, { type: 'passPriority', player: session.pending.player });
    }
    expect(session.pending?.kind).toBe('freeCast');
    const castTokens = session.pending!.options.find((o) => o.type === 'castSpell')!;
    session = chooseAction(session, castTokens);
    while (session.pending?.kind === 'priority' && session.state.stack.length > 0) {
      session = chooseAction(session, { type: 'passPriority', player: session.pending.player });
    }
    expect(
      session.state.battlefield.some(
        (oid) => lookupObject(session.state.objects, oid)?.card.name === 'Soldier',
      ),
    ).toBe(true);
    const equipmentCountAfter = session.state.battlefield.filter((oid) =>
      lookupObject(session.state.objects, oid)?.card.subtypes.includes('Equipment'),
    ).length;
    expect(equipmentCountAfter).toBe(equipmentCountBefore);
  });

  it('replays a full MoJhoSto bot game deterministically through portable replay', () => {
    const setup: GameSetup = {
      seed: 'mojhosto-portable-replay',
      decks: decks(),
      momirPool: [BEAR_2, BEAST_4],
      jhoiraPool: [BOLT, OPT_DRAW, GAIN_INSTANT, DIVINATION, SORCERY_BURN],
      stonehewerPool: [SHORT_SWORD_1, HEAVY_AXE_4],
    };
    const rulesSha = '0'.repeat(64);
    const agents = [simpleAgent('A'), simpleAgent('B')] as const;
    let rec = createSession(setup, [humanSeat('A'), humanSeat('B')]);
    const recorded = [];
    for (let guard = 0; guard < 5000 && rec.pending !== null; guard += 1) {
      const decision = pendingDecision(rec.state)!;
      const action = agents[decision.player].decide(
        agentView(rec.state, decision.player, decision, `step-${String(guard)}`),
      );
      recorded.push(recordKernelReplayChoice(rec, action));
      rec = chooseAction(rec, action);
    }
    expect(rec.state.result).not.toBeNull();
    expect(recorded.length).toBeGreaterThan(20);
    const record = recordKernelReplay(setup, rulesSha, recorded);
    const replayed = replayKernelRecord(setup, rulesSha, record);
    expect(stateFingerprint(replayed.state)).toBe(stateFingerprint(rec.state));
  });
});
