import { describe, expect, it } from 'vitest';
import type { Action, GameState, ObjectId, PlayerId } from '@mtg/kernel';
import { lookupObject, pendingDecision, reduce, scenario, tableEntries, validateAction } from '@mtg/kernel';
import { DEFAULT_GREEDY_CONFIG, attackContext, attackValue, chooseAttackers, chooseBlocks } from '@mtg/sim';
import { doubleBlockValue } from '../src/policies/block';
import { resolveDoubleBlock } from '../src/policies/combat';
import { creature } from './cards';

const config = DEFAULT_GREEDY_CONFIG;

interface Position {
  readonly state: GameState;
  readonly byName: ReadonlyMap<string, ObjectId>;
}

function boardPosition(
  attacker: PlayerId,
  attackers: readonly { card: ReturnType<typeof creature>; tapped?: boolean }[],
  defenders: readonly { card: ReturnType<typeof creature>; tapped?: boolean }[],
  life: readonly [number, number] = [20, 20],
): Position {
  const defender: PlayerId = attacker === 0 ? 1 : 0;
  const built = scenario({
    active: attacker,
    step: 'declareAttackers',
    life,
    battlefield: [
      ...attackers.map((entry) => ({
        card: entry.card,
        controller: attacker,
        tapped: entry.tapped ?? false,
      })),
      ...defenders.map((entry) => ({
        card: entry.card,
        controller: defender,
        tapped: entry.tapped ?? false,
      })),
    ],
  });
  const byName = new Map<string, ObjectId>();
  for (const [oid, object] of tableEntries(built.state.objects)) {
    if (object.zone === 'battlefield') byName.set(object.card.name, oid);
  }
  return { state: built.state, byName };
}

function attackingPosition(
  attacker: PlayerId,
  attackers: readonly { card: ReturnType<typeof creature>; tapped?: boolean }[],
  defenders: readonly { card: ReturnType<typeof creature>; tapped?: boolean }[],
  life: readonly [number, number] = [20, 20],
): Position {
  const defender: PlayerId = attacker === 0 ? 1 : 0;
  const pos = boardPosition(attacker, attackers, defenders, life);
  const declaration: Action = {
    type: 'declareAttackers',
    player: attacker,
    attackers: attackers.map((entry) => ({
      oid: pos.byName.get(entry.card.name) ?? '',
      defender,
    })),
  };
  let state = reduce(pos.state, declaration).state;
  for (let guard = 0; guard < 16; guard += 1) {
    const decision = pendingDecision(state, 1);
    if (decision === null || decision.kind !== 'priority') break;
    state = reduce(state, { type: 'passPriority', player: decision.player }).state;
  }
  return { state, byName: pos.byName };
}

function blocksFor(position: Position, me: PlayerId): readonly { blocker: string; attacker: string }[] {
  const decision = pendingDecision(position.state, 1);
  if (decision === null || decision.kind !== 'declareBlockers') {
    throw new Error(`expected a block decision, got ${decision?.kind ?? 'none'}`);
  }
  const blocks = chooseBlocks(position.state, me, decision.attackers, decision.eligible, config);
  const reason = validateAction(position.state, { type: 'declareBlockers', player: me, blocks });
  expect(reason).toBeNull();
  const nameOf = (oid: ObjectId): string => lookupObject(position.state.objects, oid)?.card.name ?? '?';
  return blocks.map((block) => ({ blocker: nameOf(block.blocker), attacker: nameOf(block.attacker) }));
}

function oid(pos: Position, name: string): ObjectId {
  const id = pos.byName.get(name);
  if (id === undefined) throw new Error(`missing ${name}`);
  return id;
}

describe('resolveDoubleBlock', () => {
  it('4/4 blocked by 2/3 + 2/2 kills the higher-value 2/3 and dies', () => {
    const pos = boardPosition(
      0,
      [{ card: creature('Beast', 4, 4) }],
      [{ card: creature('Bear', 2, 2) }, { card: creature('Guard', 2, 3) }],
    );
    const res = resolveDoubleBlock(
      pos.state,
      oid(pos, 'Beast'),
      oid(pos, 'Bear'),
      oid(pos, 'Guard'),
      config.cast,
    );
    expect(res).toEqual({ attackerDies: true, blockerADies: false, blockerBDies: true });
  });

  it('first-strike blocker kills 3/2 attacker before regular damage', () => {
    const pos = boardPosition(
      0,
      [{ card: creature('Raider', 3, 2) }],
      [{ card: creature('Knight', 2, 2, ['firstStrike']) }, { card: creature('Bear', 2, 2) }],
    );
    const res = resolveDoubleBlock(
      pos.state,
      oid(pos, 'Raider'),
      oid(pos, 'Knight'),
      oid(pos, 'Bear'),
      config.cast,
    );
    expect(res).toEqual({ attackerDies: true, blockerADies: false, blockerBDies: false });
  });

  it('first-strike attacker kills one 2/2 before regular damage and survives', () => {
    const pos = boardPosition(
      0,
      [{ card: creature('Lancer', 3, 3, ['firstStrike']) }],
      [{ card: creature('BearA', 2, 2) }, { card: creature('BearB', 2, 2) }],
    );
    const res = resolveDoubleBlock(
      pos.state,
      oid(pos, 'Lancer'),
      oid(pos, 'BearA'),
      oid(pos, 'BearB'),
      config.cast,
    );
    expect(res).toEqual({ attackerDies: false, blockerADies: true, blockerBDies: false });
  });

  it('deathtouch attacker kills both blockers with 2+ power', () => {
    const pos = boardPosition(
      0,
      [{ card: creature('Viper', 2, 2, ['deathtouch']) }],
      [{ card: creature('GuardA', 2, 3) }, { card: creature('GuardB', 2, 3) }],
    );
    const res = resolveDoubleBlock(
      pos.state,
      oid(pos, 'Viper'),
      oid(pos, 'GuardA'),
      oid(pos, 'GuardB'),
      config.cast,
    );
    expect(res).toEqual({ attackerDies: true, blockerADies: true, blockerBDies: true });
  });

  it('skips indestructible blocker and kills mortal blocker instead', () => {
    const pos = boardPosition(
      0,
      [{ card: creature('Beast', 4, 4) }],
      [
        {
          card: {
            ...creature('Statue', 3, 3),
            keywordAbilities: [{ kind: 'indestructible' }],
          },
        },
        { card: creature('Bear', 2, 2) },
      ],
    );
    const res = resolveDoubleBlock(
      pos.state,
      oid(pos, 'Beast'),
      oid(pos, 'Statue'),
      oid(pos, 'Bear'),
      config.cast,
    );
    expect(res).toEqual({ attackerDies: true, blockerADies: false, blockerBDies: true });
  });

  it('indestructible attacker survives lethal combined blocker power', () => {
    const pos = boardPosition(
      0,
      [
        {
          card: {
            ...creature('Golem', 4, 4),
            keywordAbilities: [{ kind: 'indestructible' }],
          },
        },
      ],
      [{ card: creature('Guard', 2, 3) }, { card: creature('Bear', 2, 2) }],
    );
    const res = resolveDoubleBlock(
      pos.state,
      oid(pos, 'Golem'),
      oid(pos, 'Guard'),
      oid(pos, 'Bear'),
      config.cast,
    );
    expect(res).toEqual({ attackerDies: false, blockerADies: true, blockerBDies: false });
  });
});

describe('voluntary double-blocking', () => {
  it('double-blocks a 4/4 with a 2/3 and a 2/2', () => {
    const pos = attackingPosition(
      0,
      [{ card: creature('Beast', 4, 4) }],
      [{ card: creature('Guard', 2, 3) }, { card: creature('Bear', 2, 2) }],
    );
    const blocks = blocksFor(pos, 1);
    expect(blocks).toHaveLength(2);
    expect(blocks.map((b) => b.blocker).sort()).toEqual(['Bear', 'Guard']);
    expect(blocks.every((b) => b.attacker === 'Beast')).toBe(true);
  });

  it('double-blocks a 5/5 trample with a 3/3 and a 2/3', () => {
    const pos = attackingPosition(
      0,
      [{ card: creature('Wurm', 5, 5, ['trample']) }],
      [{ card: creature('Centaur', 3, 3) }, { card: creature('Guard', 2, 3) }],
    );
    const blocks = blocksFor(pos, 1);
    expect(blocks).toHaveLength(2);
    expect(blocks.map((b) => b.blocker).sort()).toEqual(['Centaur', 'Guard']);
  });

  it('double-blocks a 4/4 menace with a 2/3 and a 2/2 using exact doubleBlockValue', () => {
    const pos = attackingPosition(
      0,
      [{ card: creature('Menacer', 4, 4, ['menace']) }],
      [{ card: creature('Guard', 2, 3) }, { card: creature('Bear', 2, 2) }],
    );
    const val = doubleBlockValue(
      pos.state,
      oid(pos, 'Menacer'),
      oid(pos, 'Guard'),
      oid(pos, 'Bear'),
      config.cast,
      config.block,
    );
    expect(val).toBeGreaterThan(0);
    const blocks = blocksFor(pos, 1);
    expect(blocks).toHaveLength(2);
    expect(blocks.map((b) => b.blocker).sort()).toEqual(['Bear', 'Guard']);
  });
});

describe('double-block-aware attacking', () => {
  it('5/5 holds back against 3/3 + 2/3 defenders', () => {
    const pos = boardPosition(
      0,
      [{ card: creature('Wurm', 5, 5) }],
      [{ card: creature('Centaur', 3, 3) }, { card: creature('Guard', 2, 3) }],
    );
    const wurm = oid(pos, 'Wurm');
    const ctx = attackContext(pos.state, 0, [wurm]);
    expect(attackValue(ctx, wurm, config)).toBeLessThan(-config.attack.acceptableTradeLoss);
    const declared = chooseAttackers(pos.state, 0, [wurm], config);
    expect(declared).toHaveLength(0);
  });

  it('3/3 sees 2/3 + 1/1 double-block and values the attack negatively', () => {
    const pos = boardPosition(
      0,
      [{ card: creature('Centaur', 3, 3) }],
      [{ card: creature('Guard', 2, 3) }, { card: creature('Goblin', 1, 1) }],
    );
    const centaur = oid(pos, 'Centaur');
    const ctx = attackContext(pos.state, 0, [centaur]);
    // Defender can double-block with 2/3 + 1/1: 3/3 kills 2/3, 1/1 survives, 3/3 dies -> bad trade for attacker.
    expect(attackValue(ctx, centaur, config)).toBeLessThan(0);
  });
});
