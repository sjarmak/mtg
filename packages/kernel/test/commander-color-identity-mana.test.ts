import { describe, expect, it } from 'vitest';
import type { Card, ManaColor } from '@mtg/dsl';
import { BASIC_LANDS, mana, parseCard } from '@mtg/dsl';
import { COMMANDER_RULES } from '@mtg/engine';
import type { SessionSpec } from '@mtg/engine';
import type { Action, GameSetup, GameState, ObjectId, ReduceResult, ZoneId } from '@mtg/kernel';
import {
  availableMana,
  beginTrace,
  canPay,
  commanderColorIdentityOf,
  createGame,
  kernelBackend,
  legalActions,
  lookupObject,
  manaSourceColorsOf,
  onlyObject,
  planPayment,
  playerOf,
  playGame,
  producibleColors,
  reduce,
  scenario,
  seatState,
  simpleAgent,
  validateAction,
} from '@mtg/kernel';
import { applyEffect } from '../src/effects';
import { activateManaSource } from '../src/mana-ability';
import { moveObject } from '../src/zones';
import { controlledBy, withContinuous } from './continuous-helpers';

const plains = BASIC_LANDS.find((card) => card.name === 'Plains')!;
const mountain = BASIC_LANDS.find((card) => card.name === 'Mountain')!;
function colorlessLand(index: number): Card {
  return parseCard({
    kind: 'land',
    id: `test-wastes-${String(index)}`,
    name: `Stone Field ${String(index)}`,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 100 + index },
    producesMana: ['C'],
  });
}

const wastes = colorlessLand(0);

const COMMANDER_MANA = {
  kind: 'activated',
  cost: { mana: {}, tapSelf: true, sacrificeSelf: false },
  effects: [{ kind: 'addMana', produces: { kind: 'commanderColorIdentity' }, amount: 1 }],
} as const;

const commandTower = parseCard({
  kind: 'land',
  id: 'test-command-tower',
  name: 'Command Tower',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 1 },
  producesMana: [],
  abilities: [COMMANDER_MANA],
});

const arcaneSignet = parseCard({
  kind: 'artifact',
  id: 'test-arcane-signet',
  name: 'Arcane Signet',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 2 },
  manaCost: { generic: 2 },
  colors: [],
  abilities: [COMMANDER_MANA],
});

const manaCreature = parseCard({
  kind: 'creature',
  id: 'test-mana-creature',
  name: 'Stone Elf',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 3 },
  manaCost: { generic: 2 },
  colors: [],
  keywords: ['haste'],
  power: 1,
  toughness: 1,
  abilities: [COMMANDER_MANA],
});

const bantCommander = parseCard({
  kind: 'creature',
  id: 'test-bant-commander',
  name: 'Bant Captain',
  rarity: 'mythic',
  set: { code: 'TST', collectorNumber: 10 },
  manaCost: { W: 1, G: 1 },
  colors: ['W', 'G'],
  supertypes: ['legendary'],
  power: 3,
  toughness: 3,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { U: 1 }, tapSelf: true, sacrificeSelf: false },
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    },
  ],
});

const monoRedCommander = parseCard({
  kind: 'creature',
  id: 'test-red-commander',
  name: 'Mountain Chief',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 11 },
  manaCost: { R: 1 },
  colors: ['R'],
  supertypes: ['legendary'],
  power: 4,
  toughness: 3,
});

const monoBlackCommander = parseCard({
  kind: 'creature',
  id: 'test-black-commander',
  name: 'Swamp Lord',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 12 },
  manaCost: { B: 1 },
  colors: ['B'],
  supertypes: ['legendary'],
  power: 3,
  toughness: 3,
});

const colorlessCommander = parseCard({
  kind: 'creature',
  id: 'test-colorless-commander',
  name: 'Iron Golem',
  rarity: 'mythic',
  set: { code: 'TST', collectorNumber: 13 },
  manaCost: { generic: 4 },
  colors: [],
  supertypes: ['legendary'],
  artifact: true,
  power: 4,
  toughness: 4,
});

const blueSpell = parseCard({
  kind: 'instant',
  id: 'test-blue-draw',
  name: 'Blue Draw',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 20 },
  manaCost: { U: 1 },
  colors: ['U'],
  effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
});

const blackSpell = parseCard({
  kind: 'instant',
  id: 'test-black-draw',
  name: 'Black Draw',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 21 },
  manaCost: { B: 1 },
  colors: ['B'],
  effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
});

const redSpell = parseCard({
  kind: 'instant',
  id: 'test-red-bolt',
  name: 'One Damage',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 22 },
  manaCost: { R: 1 },
  colors: ['R'],
  effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
});

const stealCreature = parseCard({
  kind: 'sorcery',
  id: 'test-steal-creature',
  name: 'Take Creature',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 23 },
  manaCost: { generic: 0 },
  colors: [],
  effects: [
    {
      kind: 'gainControl',
      target: { kind: 'targetCreature' },
    },
  ],
});

const triggerManaCard = parseCard({
  kind: 'artifact',
  id: 'test-trigger-mana',
  name: 'Mana Relic',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 24 },
  manaCost: { generic: 0 },
  colors: [],
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      effects: [{ kind: 'addMana', produces: { kind: 'commanderColorIdentity' }, amount: 1 }],
    },
  ],
});

const ALL_MANA: readonly ManaColor[] = ['W', 'U', 'B', 'R', 'G', 'C'];

function oidNamed(state: GameState, name: string): ObjectId {
  const found = state.battlefield.find((oid) => lookupObject(state.objects, oid)?.card.name === name);
  if (found === undefined) throw new Error(`No permanent named ${name} on battlefield`);
  return found;
}

function manaColorsOffered(state: GameState, oid: ObjectId): readonly ManaColor[] {
  return legalActions(state)
    .filter(
      (action): action is Extract<Action, { type: 'activateManaAbility' }> =>
        action.type === 'activateManaAbility' && action.oid === oid,
    )
    .map((action) => action.color);
}

function take(game: ReduceResult, predicate: (action: Action) => boolean): ReduceResult {
  const action = legalActions(game.state).find(predicate);
  if (!action) throw new Error('Expected action was not offered');
  return reduce(game.state, action);
}

function passUntil(game: ReduceResult, predicate: (game: ReduceResult) => boolean): ReduceResult {
  for (let i = 0; i < 120; i++) {
    if (predicate(game)) return game;
    game = take(
      game,
      (action) =>
        action.type === 'keepHand' ||
        action.type === 'passPriority' ||
        (action.type === 'declareAttackers' && action.attackers.length === 0) ||
        (action.type === 'declareBlockers' && action.blocks.length === 0) ||
        action.type === 'discard',
    );
  }
  throw new Error('Position did not become reachable');
}

describe('commander color identity mana resolution', () => {
  it('offers multicolor identity choices across sources, rejects off-color, and auto-pays spells', () => {
    for (const sourceCard of [commandTower, arcaneSignet, manaCreature]) {
      const { state } = scenario({
        commanders: [bantCommander, monoBlackCommander],
        battlefield: [{ card: sourceCard, controller: 0, summoningSick: false }],
        hands: [[blueSpell, blackSpell], []],
      });
      const sourceOid = oidNamed(state, sourceCard.name);

      expect(commanderColorIdentityOf(state, 0)).toEqual(['W', 'U', 'G']);
      expect(manaSourceColorsOf(state, sourceOid)).toEqual(['W', 'U', 'G']);
      expect(manaColorsOffered(state, sourceOid)).toEqual(['W', 'U', 'G']);
      expect(producibleColors(state, 0)).toEqual(['W', 'U', 'G']);
      expect(availableMana(state, 0)).toBe(1);

      // Off-color & colorless choices are rejected by validation and direct activation.
      for (const illegal of ['B', 'R', 'C'] as const) {
        expect(
          validateAction(state, {
            type: 'activateManaAbility',
            player: 0,
            oid: sourceOid,
            color: illegal,
          }),
        ).toContain(`source cannot produce ${illegal}`);
        expect(() => activateManaSource(beginTrace(state), 0, sourceOid, illegal)).toThrow();
      }

      // Explicit activation for each color in identity succeeds and adds exactly that color.
      for (const color of ['W', 'U', 'G'] as const) {
        const after = reduce(state, {
          type: 'activateManaAbility',
          player: 0,
          oid: sourceOid,
          color,
        });
        expect(playerOf(after.state, 0).pool[color]).toBe(1);
        expect(lookupObject(after.state.objects, sourceOid)?.tapped).toBe(true);
      }

      // Automatic payment agrees with explicit choices.
      expect(canPay(state, 0, mana({ W: 1 }))).toBe(true);
      expect(canPay(state, 0, mana({ U: 1 }))).toBe(true);
      expect(canPay(state, 0, mana({ G: 1 }))).toBe(true);
      expect(canPay(state, 0, mana({ generic: 1 }))).toBe(true);
      expect(canPay(state, 0, mana({ B: 1 }))).toBe(false);
      expect(canPay(state, 0, mana({ R: 1 }))).toBe(false);

      const plan = planPayment(state, 0, mana({ U: 1 }));
      expect(plan).toEqual({ taps: [sourceOid], produces: ['U'], amounts: [1] });

      // Casting the blue spell auto-taps the source; the black spell is uncastable.
      const castableNames = legalActions(state)
        .filter((a): a is Extract<Action, { type: 'castSpell' }> => a.type === 'castSpell')
        .map((a) => lookupObject(state.objects, a.oid)?.card.name);
      expect(castableNames).toContain('Blue Draw');
      expect(castableNames).not.toContain('Black Draw');

      const afterCast = take(
        { state, events: [] },
        (a) => a.type === 'castSpell' && lookupObject(state.objects, a.oid)?.card.name === 'Blue Draw',
      );
      expect(lookupObject(afterCast.state.objects, sourceOid)?.tapped).toBe(true);
      expect(afterCast.events.some((e) => e.type === 'manaProduced' && e.color === 'U')).toBe(true);
    }
  });

  it('produces only the single color for a mono-color commander', () => {
    const { state } = scenario({
      commanders: [monoRedCommander, bantCommander],
      battlefield: [{ card: commandTower, controller: 0 }],
      hands: [[redSpell, blueSpell], []],
    });
    const tower = oidNamed(state, 'Command Tower');

    expect(manaColorsOffered(state, tower)).toEqual(['R']);
    expect(canPay(state, 0, mana({ R: 1 }))).toBe(true);
    expect(canPay(state, 0, mana({ U: 1 }))).toBe(false);
    expect(planPayment(state, 0, mana({ R: 1 }))).toEqual({ taps: [tower], produces: ['R'], amounts: [1] });
    for (const illegal of ['W', 'U', 'B', 'G', 'C'] as const) {
      expect(
        validateAction(state, { type: 'activateManaAbility', player: 0, oid: tower, color: illegal }),
      ).toContain(`source cannot produce ${illegal}`);
    }
  });

  it('produces no mana for a colorless commander or non-Commander game, never C or WUBRG fallback', () => {
    const cases = [
      scenario({
        commanders: [colorlessCommander, bantCommander],
        battlefield: [
          { card: commandTower, controller: 0 },
          { card: arcaneSignet, controller: 0 },
        ],
      }),
      scenario({
        battlefield: [
          { card: commandTower, controller: 0 },
          { card: arcaneSignet, controller: 0 },
        ],
      }),
    ];

    for (const { state } of cases) {
      const tower = oidNamed(state, 'Command Tower');
      const signet = oidNamed(state, 'Arcane Signet');

      expect(commanderColorIdentityOf(state, 0)).toEqual([]);
      expect(manaSourceColorsOf(state, tower)).toEqual([]);
      expect(manaSourceColorsOf(state, signet)).toEqual([]);
      expect(manaColorsOffered(state, tower)).toEqual([]);
      expect(manaColorsOffered(state, signet)).toEqual([]);
      expect(availableMana(state, 0)).toBe(0);
      expect(producibleColors(state, 0)).toEqual([]);
      expect(canPay(state, 0, mana({ generic: 1 }))).toBe(false);
      expect(planPayment(state, 0, mana({ generic: 1 }))).toBeNull();

      for (const color of ALL_MANA) {
        expect(
          validateAction(state, { type: 'activateManaAbility', player: 0, oid: tower, color }),
        ).toContain(`source cannot produce ${color}`);
        expect(() => activateManaSource(beginTrace(state), 0, tower, color)).toThrow();
      }

      // Direct effect resolution produces 0 mana and no manaProduced event.
      const resolved = applyEffect(
        beginTrace(state),
        tower,
        0,
        { kind: 'addMana', produces: { kind: 'commanderColorIdentity' }, amount: 1 },
        null,
        0,
      );
      expect(resolved.events.filter((e) => e.type === 'manaProduced')).toEqual([]);
      expect(playerOf(resolved.state, 0).pool).toEqual({ W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 });
    }
  });

  it('handles stack-resolving commander mana triggers for empty, mono, and multicolor identities', () => {
    // Empty identity: resolves without pausing and produces 0 mana.
    let emptyGame = scenario({
      commanders: [colorlessCommander, bantCommander],
      hands: [[triggerManaCard], []],
    });
    emptyGame = take(emptyGame, (a) => a.type === 'castSpell');
    emptyGame = passUntil(emptyGame, (g) => g.state.stack.length === 0 && g.state.turn.awaiting === null);
    expect(playerOf(emptyGame.state, 0).pool).toEqual({ W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 });

    // Mono-color identity: resolves directly adding {R}.
    let monoGame = scenario({
      commanders: [monoRedCommander, bantCommander],
      hands: [[triggerManaCard], []],
    });
    monoGame = take(monoGame, (a) => a.type === 'castSpell');
    monoGame = passUntil(monoGame, (g) => g.state.stack.length === 0 && g.state.turn.awaiting === null);
    expect(playerOf(monoGame.state, 0).pool.R).toBe(1);

    // Multicolor identity: pauses on manaColor offering only W, U, G.
    let multiGame = scenario({
      commanders: [bantCommander, monoRedCommander],
      hands: [[triggerManaCard], []],
    });
    multiGame = take(multiGame, (a) => a.type === 'castSpell');
    multiGame = passUntil(multiGame, (g) => g.state.turn.awaiting === 'manaColor');
    const choices = legalActions(multiGame.state)
      .filter((a): a is Extract<Action, { type: 'chooseManaColor' }> => a.type === 'chooseManaColor')
      .map((a) => a.color);
    expect(choices).toEqual(['W', 'U', 'G']);
    multiGame = take(multiGame, (a) => a.type === 'chooseManaColor' && a.color === 'G');
    expect(playerOf(multiGame.state, 0).pool.G).toBe(1);
  });

  it('reads the current controller commander identity after control change, not the owner', () => {
    // 1. Spell-driven gainControl of Seat 0's mana creature by Seat 1 (mono-Black commander).
    let game = scenario({
      commanders: [bantCommander, monoBlackCommander],
      battlefield: [{ card: manaCreature, controller: 0, summoningSick: false }],
      hands: [[], [stealCreature, blackSpell]],
      active: 1,
    });
    const dork = oidNamed(game.state, manaCreature.name);
    expect(manaSourceColorsOf(game.state, dork)).toEqual(['W', 'U', 'G']);

    game = take(
      game,
      (a) =>
        a.type === 'castSpell' &&
        a.player === 1 &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === dork,
    );
    game = passUntil(game, (g) => g.state.stack.length === 0 && g.state.turn.priority === 1);

    expect(lookupObject(game.state.objects, dork)?.owner).toBe(0);
    expect(manaSourceColorsOf(game.state, dork)).toEqual(['B']);
    expect(manaColorsOffered(game.state, dork)).toEqual(['B']);
    expect(canPay(game.state, 1, mana({ B: 1 }))).toBe(true);
    expect(canPay(game.state, 1, mana({ W: 1 }))).toBe(false);
    expect(
      validateAction(game.state, { type: 'activateManaAbility', player: 1, oid: dork, color: 'W' }),
    ).toContain('source cannot produce W');

    const tapped = reduce(game.state, { type: 'activateManaAbility', player: 1, oid: dork, color: 'B' });
    expect(playerOf(tapped.state, 1).pool.B).toBe(1);

    // 2. Layer-2 control change of Seat 0's Command Tower & Arcane Signet to Seat 1 (mono-Black & colorless).
    const towerBase = scenario({
      commanders: [bantCommander, monoBlackCommander],
      battlefield: [
        { card: commandTower, controller: 0 },
        { card: arcaneSignet, controller: 0 },
      ],
      active: 1,
    });
    const tower = oidNamed(towerBase.state, 'Command Tower');
    const signet = oidNamed(towerBase.state, 'Arcane Signet');
    const borrowed = withContinuous(towerBase.state, [
      controlledBy(onlyObject(tower), 1),
      controlledBy(onlyObject(signet), 1),
    ]);
    expect(lookupObject(borrowed.objects, tower)?.owner).toBe(0);
    expect(manaSourceColorsOf(borrowed, tower)).toEqual(['B']);
    expect(manaColorsOffered(borrowed, tower)).toEqual(['B']);
    expect(manaColorsOffered(borrowed, signet)).toEqual(['B']);
    expect(canPay(borrowed, 1, mana({ B: 2 }))).toBe(true);
    expect(canPay(borrowed, 1, mana({ W: 1 }))).toBe(false);

    // Control change into a colorless-commander controller yields no mana.
    const colorlessBase = scenario({
      commanders: [bantCommander, colorlessCommander],
      battlefield: [{ card: arcaneSignet, controller: 0 }],
      active: 1,
    });
    const stolenSignet = oidNamed(colorlessBase.state, 'Arcane Signet');
    const stolenState = withContinuous(colorlessBase.state, [controlledBy(onlyObject(stolenSignet), 1)]);
    expect(manaColorsOffered(stolenState, stolenSignet)).toEqual([]);
    expect(canPay(stolenState, 1, mana({ generic: 1 }))).toBe(false);
    expect(availableMana(stolenState, 1)).toBe(0);
  });

  it('reads commander color identity regardless of commander zone, including concealed library', () => {
    const base = scenario({
      commanders: [bantCommander, monoRedCommander],
      battlefield: [{ card: commandTower, controller: 0 }],
    });
    const commanderOid = base.state.commander!.cards[0];
    const tower = oidNamed(base.state, 'Command Tower');
    const zones: readonly ZoneId[] = ['command', 'battlefield', 'graveyard', 'exile', 'hand', 'library'];

    for (const zone of zones) {
      const moved =
        zone === 'command'
          ? base.state
          : moveObject({ ...beginTrace(base.state), commanderRedirectAnswers: [false] }, commanderOid, zone)
              .state;
      expect(lookupObject(moved.objects, commanderOid)?.zone).toBe(zone);
      expect(commanderColorIdentityOf(moved, 0)).toEqual(['W', 'U', 'G']);
      expect(manaSourceColorsOf(moved, tower)).toEqual(['W', 'U', 'G']);
      expect(manaColorsOffered(moved, tower)).toEqual(['W', 'U', 'G']);
      expect(canPay(moved, 0, mana({ U: 1 }))).toBe(true);
      expect(planPayment(moved, 0, mana({ G: 1 }))).toEqual({
        taps: [tower],
        produces: ['G'],
        amounts: [1],
      });

      // Even under seat visibility redaction (commander concealed in library/hand), identity persists.
      const redacted = seatState(moved, 0, `test-${zone}`);
      expect(commanderColorIdentityOf(redacted, 0)).toEqual(['W', 'U', 'G']);
      expect(manaSourceColorsOf(redacted, tower)).toEqual(['W', 'U', 'G']);
    }
  });

  it('replays deterministically through kernelBackend and runs greedy bot without crashing when empty', async () => {
    const colorlessDeck = (prefix: readonly Card[]): readonly Card[] => [
      ...prefix,
      ...Array.from({ length: 99 - prefix.length }, (_, index) => colorlessLand(index + 1)),
    ];
    const gameSetup: GameSetup = {
      seed: 'commander-mana-replay',
      decks: [
        { name: 'Bant', commander: bantCommander, cards: [commandTower, ...Array<Card>(98).fill(plains)] },
        { name: 'Colorless', commander: colorlessCommander, cards: colorlessDeck([commandTower]) },
      ],
    };

    // 1. Deterministic replay via kernelBackend.
    const spec: SessionSpec = {
      content: { kind: 'dsl-set', setCode: 'TST' },
      rules: COMMANDER_RULES,
      seats: [
        {
          name: 'Bant',
          controller: 'local' as const,
          deck: {
            name: 'Bant',
            cards: [
              { name: commandTower.name, count: 1 },
              { name: plains.name, count: 98 },
            ],
            commanders: [{ name: bantCommander.name, count: 1 }],
          },
        },
        {
          name: 'Colorless',
          controller: 'local' as const,
          deck: {
            name: 'Colorless',
            cards: [
              { name: commandTower.name, count: 1 },
              ...Array.from({ length: 98 }, (_, index) => ({
                name: `Stone Field ${String(index + 1)}`,
                count: 1,
              })),
            ],
            commanders: [{ name: colorlessCommander.name, count: 1 }],
          },
        },
      ],
      seed: 'commander-mana-replay',
      maximumTurns: null,
    };
    const backend = kernelBackend({
      content: {
        resolve: (_ref, _decks, seed) => ({ ok: true, setup: { ...gameSetup, seed } }),
      },
    });
    const opened = await backend.open(spec);
    if (!opened.ok) throw new Error(opened.error.message);
    let session = opened.session;
    for (let step = 0; step < 6 && session.decision !== null; step += 1) {
      const choice =
        session.decision.options.find((opt) => opt.text === 'Keep hand') ??
        session.decision.options.find((opt) => opt.text.startsWith('Play ')) ??
        session.decision.options[0]!;
      const next = await session.submit(choice.id);
      if (!next.ok) throw new Error(next.error.message);
      session = next.session;
    }
    const replayed = await backend.reopen(session.record);
    if (!replayed.ok) throw new Error(replayed.error.message);
    expect(replayed.session.fingerprint).toBe(session.fingerprint);

    // 2. Greedy bot runs smoothly with colorless commander + Command Tower & Arcane Signet on board.
    const botSetup: GameSetup = {
      seed: 'commander-bot-empty-identity',
      maximumTurns: 6,
      decks: [
        {
          name: 'Colorless',
          commander: colorlessCommander,
          cards: colorlessDeck([commandTower, arcaneSignet]),
        },
        {
          name: 'Red',
          commander: monoRedCommander,
          cards: [commandTower, arcaneSignet, ...Array<Card>(97).fill(mountain)],
        },
      ],
    };
    const finished = playGame(botSetup, [simpleAgent('Colorless'), simpleAgent('Red')]);
    expect(finished.state.result).not.toBeNull();
    expect(createGame(botSetup).state.commander!.colorIdentities).toEqual([[], ['R']]);

    // 3. Static producers remain unaffected in Commander games.
    const staticCheck = scenario({
      commanders: [colorlessCommander, monoRedCommander],
      battlefield: [
        { card: plains, controller: 0 },
        { card: wastes, controller: 0 },
      ],
    });
    const plainsOid = oidNamed(staticCheck.state, 'Plains');
    const wastesOid = oidNamed(staticCheck.state, wastes.name);
    expect(manaColorsOffered(staticCheck.state, plainsOid)).toEqual(['W']);
    expect(manaColorsOffered(staticCheck.state, wastesOid)).toEqual(['C']);
    expect(availableMana(staticCheck.state, 0)).toBe(2);
  });
});
