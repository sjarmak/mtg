import { describe, expect, it } from 'vitest';
import { BASIC_LANDS, mana, parseCard, type Card, type CardInput } from '@mtg/dsl';
import {
  beginTrace,
  chooseAction,
  createSession,
  emit,
  humanSeat,
  scenario,
  validateAction,
  type GameSetup,
} from '../src';
import { copiedSpellObjectId } from '../src/ids';
import { applyEffect } from '../src/effects';
import { collectTriggers } from '../src/triggers';

const SET = { code: 'MJF', collectorNumber: 1 } as const;
const MOMIR_DECK: readonly Card[] = BASIC_LANDS.flatMap((land) => Array.from({ length: 12 }, () => land));

function makeCreature(name: string, mv: number, power = 2, toughness = 2): Card {
  return parseCard({
    kind: 'creature',
    id: `mjf-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    name,
    rarity: 'common',
    set: SET,
    manaCost: mv === 0 ? {} : { generic: mv },
    colors: [],
    power,
    toughness,
  } as CardInput);
}

describe('MoJhoSto fuzz regressions', () => {
  it('resolves triggeringDamageAmount via ApplyContext.number in targetPlayerDiscardsEqualToDamage', () => {
    const plains = BASIC_LANDS[0]!;
    const built = scenario({
      hands: [[], [plains, plains, plains, plains]],
    });
    const sourceOid = built.state.players[0].library[0]!;
    const trace = applyEffect(
      beginTrace(built.state),
      sourceOid,
      0,
      { kind: 'targetPlayerDiscardsEqualToDamage' },
      { kind: 'player', player: 1 },
      0,
      null,
      ...([
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
      ] as const),
      3,
    );
    expect(trace.state.players[1].hand).toHaveLength(1);
    expect(trace.state.players[1].graveyard).toHaveLength(3);
  });

  it('does not treat Stonehewer Avatar triggers as ability 0 of the entering creature and accepts null Torgaar targets', () => {
    const torgaar = parseCard({
      kind: 'creature',
      id: 'mjf-torgaar',
      name: 'Famine Avatar Test',
      rarity: 'mythic',
      set: { ...SET, collectorNumber: 2 },
      manaCost: mana({ generic: 6, B: 2 }),
      colors: ['B'],
      supertypes: ['legendary'],
      subtypes: ['Avatar'],
      power: 7,
      toughness: 6,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [{ kind: 'setTargetPlayerLifeToHalfStarting', target: { kind: 'targetPlayer' } }],
        },
      ],
    } as CardInput);
    const sword = parseCard({
      kind: 'artifact',
      id: 'mjf-sword',
      name: 'Test Blade',
      rarity: 'common',
      set: { ...SET, collectorNumber: 3 },
      manaCost: mana({ generic: 1 }),
      colors: [],
      subtypes: ['Equipment'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [],
          attach: {
            modifications: [{ kind: 'statBonus', power: 1, toughness: 1 }],
          },
        },
      ],
    } as CardInput);

    const setup: GameSetup = {
      seed: 'mjf-stonehewer-torgaar',
      decks: [
        { name: 'A', cards: MOMIR_DECK },
        { name: 'B', cards: MOMIR_DECK },
      ],
      momirPool: [torgaar],
      stonehewerPool: [sword],
      startingPlayer: 0,
    };
    let session = createSession(setup, [humanSeat('A'), humanSeat('B')]);
    for (let i = 0; i < 120 && session.pending?.kind === 'mulligan'; i += 1) {
      const keep = session.pending.options.find((o) => o.type === 'keepHand')!;
      session = chooseAction(session, keep);
    }

    let guard = 0;
    let sawTriggerTargets = false;
    while (guard < 400 && session.pending !== null) {
      guard += 1;
      const decision = session.pending;
      if (decision.kind === 'triggerTargets') {
        sawTriggerTargets = true;
        expect(decision.source).not.toContain('avatar-stonehewer');
        const nullOpt = decision.options.find(
          (o) => o.type === 'chooseTriggerTargets' && o.targets[0] === null,
        );
        expect(nullOpt).toBeDefined();
        expect(validateAction(session.state, nullOpt!)).toBeNull();
        session = chooseAction(session, nullOpt!);
        break;
      }
      const momirOpt = decision.options.find((o) => o.type === 'activateMomir' && o.x === 8);
      if (momirOpt !== undefined) {
        session = chooseAction(session, momirOpt);
        continue;
      }
      const landOpt = decision.options.find((o) => o.type === 'playLand');
      if (landOpt !== undefined) {
        session = chooseAction(session, landOpt);
        continue;
      }
      const passOpt = decision.options.find((o) => o.type === 'passPriority') ?? decision.options[0]!;
      session = chooseAction(session, passOpt);
    }
    expect(sawTriggerTargets).toBe(true);
  });

  it('does not offer unaffordable entwined mode when casting withoutMana in Jhoira freeCast', () => {
    const entwineSpell = parseCard({
      kind: 'instant',
      id: 'mjf-entwine-test',
      name: 'Entwine Pulse Test',
      rarity: 'common',
      set: { ...SET, collectorNumber: 4 },
      manaCost: mana({ generic: 1, R: 1 }),
      colors: ['R'],
      modes: [
        { effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }] },
        { effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }] },
      ],
      entwine: { cost: mana({ generic: 2 }), printedReminder: true },
    } as CardInput);

    const setup: GameSetup = {
      seed: 'mjf-jhoira-entwine-nomana',
      decks: [
        { name: 'A', cards: MOMIR_DECK },
        { name: 'B', cards: MOMIR_DECK },
      ],
      momirPool: [makeCreature('Momir Bear', 2)],
      jhoiraPool: [entwineSpell],
      startingPlayer: 0,
    };
    let session = createSession(setup, [humanSeat('A'), humanSeat('B')]);
    for (let i = 0; i < 10 && session.pending?.kind === 'mulligan'; i += 1) {
      session = chooseAction(
        session,
        session.pending.options.find((o) => o.type === 'keepHand')!,
      );
    }
    // Play lands until turn 3 main (only 3 lands total: paying {3} for Jhoira leaves 0 untapped lands for Entwine {2}).
    for (let guard = 0; guard < 150 && session.pending !== null; guard += 1) {
      const d = session.pending;
      if (d.kind === 'freeCast') {
        const entwined = d.options.filter((o) => o.type === 'castSpell' && o.mode === 2);
        expect(entwined).toHaveLength(0);
        const nonEntwined = d.options.filter((o) => o.type === 'castSpell' && o.mode !== 2);
        expect(nonEntwined.length).toBeGreaterThan(0);
        for (const opt of d.options) {
          expect(validateAction(session.state, opt)).toBeNull();
        }
        return;
      }
      if (d.player === 0 && session.state.turn.active === 0) {
        const jhoiraOpt = d.options.find((o) => o.type === 'activateJhoira');
        if (jhoiraOpt !== undefined) {
          session = chooseAction(session, jhoiraOpt);
          continue;
        }
        const landOpt = d.options.find((o) => o.type === 'playLand');
        if (landOpt !== undefined) {
          session = chooseAction(session, landOpt);
          continue;
        }
      }
      session = chooseAction(session, d.options.find((o) => o.type === 'passPriority') ?? d.options[0]!);
    }
    throw new Error('did not reach Jhoira freeCast decision');
  });

  it('collectTriggers ignores manaProduced from non-existent copy objects', () => {
    const triggerBearer = makeCreature('Mana Watcher Test', 2, 2, 2);
    const built = scenario({
      hands: [[], []],
      battlefield: [{ card: triggerBearer, controller: 0 }],
    });
    const traceWithMana = emit(beginTrace(built.state), {
      type: 'manaProduced',
      player: 0,
      sourceOid: copiedSpellObjectId(99),
      color: 'R',
      amount: 1,
    });
    expect(() => collectTriggers(traceWithMana, 0)).not.toThrow();
  });
});
