/**
 * "Whenever this creature blocks or becomes blocked by a creature, ..." (CR 509.3c,
 * 509.3d), the trigger Engulfing Slagwurm, Ashmouth Hound and Inferno Elemental print.
 *
 * It fires once for each creature on the far side of a pairing, whatever its size,
 * and that creature is retained without being targeted (CR 115). Every expectation is
 * worked out from the printed text and those rules: given this combat and these
 * blocks, these are the triggers on the stack, the life totals and the damage.
 */
import { describe, expect, it } from 'vitest';
import type { Action, ObjectId, ReduceResult } from '@mtg/kernel';
import { eventsOfType, lookupObject, pendingDecision, scenario } from '@mtg/kernel';
import { creature, instant, MOUNTAIN } from './cards';
import { apply, damageOn, inGraveyard, oidOf } from './helpers';

const PAIRED = 'selfBlocksOrIsBlockedByCreature' as const;
const THAT = { kind: 'triggeringCreature' } as const;

const SLAGWURM = creature('Test Slagwurm', 7, 7, {
  abilities: [
    {
      kind: 'triggered',
      condition: PAIRED,
      printedSourceReference: 'thisCreature',
      effects: [
        { kind: 'destroyPermanent', target: THAT },
        { kind: 'gainLife', amount: { kind: 'triggeringCreatureToughness' }, target: { kind: 'noTarget' } },
      ],
    },
  ],
});
const HOUND = creature('Test Hound', 2, 1, {
  abilities: [
    {
      kind: 'triggered',
      condition: PAIRED,
      printedSourceReference: 'thisCreature',
      effects: [{ kind: 'dealDamage', amount: 1, target: THAT }],
    },
  ],
});
const BEAR = creature('Paired Bear', 2, 3);
const OX = creature('Paired Ox', 4, 4);
const GLASS = creature('Glass Raider', 3, 1);
const STONE = creature('Stone Raider', 1, 4, { keywordAbilities: [{ kind: 'indestructible' }] });
const FORTIFY = instant(
  'Paired Fortify',
  [{ kind: 'pumpUntilEndOfTurn', power: 0, toughness: 3, target: { kind: 'targetCreature' } }],
  { generic: 1 },
);

/** Player 0 attacks with the named creatures, player 1 holds the rest; stops at the block decision. */
function toBlocks(
  battlefield: Parameters<typeof scenario>[0],
  attackerNames: readonly string[],
): ReduceResult {
  const start = scenario({ ...battlefield, active: 0, turn: 2, step: 'declareAttackers' });
  let current = apply(start, {
    type: 'declareAttackers',
    player: 0,
    attackers: attackerNames.map((name) => ({ oid: oidOf(start.state, name), defender: 1 as const })),
  });
  for (let guard = 0; guard < 20 && pendingDecision(current.state)?.kind !== 'declareBlockers'; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority') throw new Error('combat did not reach blockers');
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

function block(current: ReduceResult, pairs: readonly (readonly [string, string])[]): ReduceResult {
  return apply(current, {
    type: 'declareBlockers',
    player: 1,
    blocks: pairs.map(([blocker, attacker]) => ({
      blocker: oidOf(current.state, blocker),
      attacker: oidOf(current.state, attacker),
    })),
  });
}

/** Resolves everything on the stack and stops before combat damage. */
function resolveStack(from: ReduceResult): ReduceResult {
  let current = from;
  for (let guard = 0; guard < 40 && current.state.stack.length > 0; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind === 'orderBlockers') {
      // CR 509.2: the attacking player orders a double block; any order serves here.
      current = apply(current, {
        type: 'orderBlockers',
        player: decision.player,
        orders: decision.blocks.map((entry) => ({ attacker: entry.attacker, blockers: entry.blockers })),
      });
      continue;
    }
    if (decision?.kind !== 'priority') throw new Error(`unexpected ${String(decision?.kind)}`);
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

function triggers(result: ReduceResult, source: ObjectId): number {
  return eventsOfType(result.events, 'abilityTriggered').filter(
    (event) => event.source === source && event.condition === PAIRED,
  ).length;
}

describe('a creature that blocks or becomes blocked by a creature', () => {
  it('retains the attacker it blocked and destroys it, then gains its toughness', () => {
    const blocked = block(
      toBlocks(
        {
          battlefield: [
            { card: BEAR, controller: 0 },
            { card: SLAGWURM, controller: 1 },
          ],
        },
        [BEAR.name],
      ),
      [[SLAGWURM.name, BEAR.name]],
    );
    const wurm = oidOf(blocked.state, SLAGWURM.name);
    const bear = oidOf(blocked.state, BEAR.name);
    const entry = blocked.state.stack.find((candidate) => candidate.ability !== null);

    expect(triggers(blocked, wurm)).toBe(1);
    expect(entry?.triggerContext).toMatchObject({
      kind: PAIRED,
      triggeringCreature: bear,
      triggeringCreaturePower: 2,
      triggeringCreatureToughness: 3,
    });
    expect(entry?.targets).toEqual([]);

    const done = resolveStack(blocked);
    expect(inGraveyard(done.state, bear)).toBe(true);
    expect(done.state.players[1].life).toBe(blocked.state.players[1].life + 3);
    expect(done.state.players[0].life).toBe(blocked.state.players[0].life);
  });

  it('triggers when it is the blocked creature, for its own controller', () => {
    const blocked = block(
      toBlocks(
        {
          battlefield: [
            { card: SLAGWURM, controller: 0 },
            { card: OX, controller: 1 },
          ],
        },
        [SLAGWURM.name],
      ),
      [[OX.name, SLAGWURM.name]],
    );
    const done = resolveStack(blocked);

    expect(triggers(blocked, oidOf(blocked.state, SLAGWURM.name))).toBe(1);
    expect(inGraveyard(done.state, oidOf(blocked.state, OX.name))).toBe(true);
    expect(done.state.players[0].life).toBe(blocked.state.players[0].life + 4);
  });

  it('fires once for each creature blocking it, whatever their sizes', () => {
    const blocked = block(
      toBlocks(
        {
          battlefield: [
            { card: SLAGWURM, controller: 0 },
            { card: BEAR, controller: 1 },
            { card: OX, controller: 1 },
          ],
        },
        [SLAGWURM.name],
      ),
      [
        [BEAR.name, SLAGWURM.name],
        [OX.name, SLAGWURM.name],
      ],
    );
    const done = resolveStack(blocked);

    expect(triggers(blocked, oidOf(blocked.state, SLAGWURM.name))).toBe(2);
    expect(done.state.players[0].life).toBe(blocked.state.players[0].life + 3 + 4);
    expect(inGraveyard(done.state, oidOf(blocked.state, BEAR.name))).toBe(true);
    expect(inGraveyard(done.state, oidOf(blocked.state, OX.name))).toBe(true);
  });

  it('does not trigger for an attacker nobody blocks', () => {
    const blocked = block(
      toBlocks(
        {
          battlefield: [
            { card: SLAGWURM, controller: 0 },
            { card: BEAR, controller: 1 },
          ],
        },
        [SLAGWURM.name],
      ),
      [],
    );
    expect(triggers(blocked, oidOf(blocked.state, SLAGWURM.name))).toBe(0);
    expect(blocked.state.stack).toEqual([]);
  });

  it('still gains the life when the destroy does nothing to an indestructible creature', () => {
    const blocked = block(
      toBlocks(
        {
          battlefield: [
            { card: STONE, controller: 0 },
            { card: SLAGWURM, controller: 1 },
          ],
        },
        [STONE.name],
      ),
      [[SLAGWURM.name, STONE.name]],
    );
    const done = resolveStack(blocked);

    expect(lookupObject(done.state.objects, oidOf(blocked.state, STONE.name))?.zone).toBe('battlefield');
    expect(done.state.players[1].life).toBe(blocked.state.players[1].life + 4);
  });

  it('gains the toughness the creature has when the trigger resolves, not when it was declared', () => {
    const blocked = block(
      toBlocks(
        {
          battlefield: [
            { card: SLAGWURM, controller: 0 },
            { card: BEAR, controller: 1 },
            { card: MOUNTAIN, controller: 1 },
            { card: MOUNTAIN, controller: 1 },
          ],
          hands: [[], [FORTIFY]],
        },
        [SLAGWURM.name],
      ),
      [[BEAR.name, SLAGWURM.name]],
    );
    const bear = oidOf(blocked.state, BEAR.name);
    const fortify = blocked.state.players[1].hand[0];
    if (fortify === undefined) throw new Error('missing Paired Fortify');
    // Player 0's trigger is on the stack; player 0 passes, then player 1 responds.
    let current = apply(blocked, { type: 'passPriority', player: 0 });
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority' || decision.player !== 1) throw new Error('player 1 has no priority');
    current = apply(current, {
      type: 'castSpell',
      player: 1,
      oid: fortify,
      targets: [{ kind: 'permanent', oid: bear }],
    } satisfies Action);
    const done = resolveStack(current);

    // 3 printed + 3 from Fortify when the destroy resolves.
    expect(inGraveyard(done.state, bear)).toBe(true);
    expect(done.state.players[0].life).toBe(blocked.state.players[0].life + 6);
  });
});

describe('a creature that deals damage to the creature it is paired with', () => {
  it('kills a one-toughness attacker before combat damage, so the blocker takes none', () => {
    const blocked = block(
      toBlocks(
        {
          battlefield: [
            { card: GLASS, controller: 0 },
            { card: HOUND, controller: 1 },
          ],
        },
        [GLASS.name],
      ),
      [[HOUND.name, GLASS.name]],
    );
    const hound = oidOf(blocked.state, HOUND.name);
    const done = resolveStack(blocked);

    expect(inGraveyard(done.state, oidOf(blocked.state, GLASS.name))).toBe(true);
    expect(damageOn(done.state, hound)).toBe(0);
    expect(lookupObject(done.state.objects, hound)?.zone).toBe('battlefield');
  });

  it('only marks damage on a sturdier creature that blocks it', () => {
    const blocked = block(
      toBlocks(
        {
          battlefield: [
            { card: HOUND, controller: 0 },
            { card: OX, controller: 1 },
          ],
        },
        [HOUND.name],
      ),
      [[OX.name, HOUND.name]],
    );
    const ox = oidOf(blocked.state, OX.name);
    const done = resolveStack(blocked);

    expect(damageOn(done.state, ox)).toBe(1);
    expect(lookupObject(done.state.objects, ox)?.zone).toBe('battlefield');
  });
});
