import { parseCard } from '@mtg/dsl';
import {
  eventsOfType,
  lookupObject,
  pendingDecision,
  scenario,
  validateAction,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { creature, FOREST, instant } from './cards';
import { apply, handOidOf } from './helpers';

function resolveNext(current: ReduceResult): ReduceResult {
  for (let i = 0; i < 2; i += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority') throw new Error('expected a response window');
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

describe('Cascade', () => {
  it.each(([0, 1] as const).flatMap((player) => [true, false].map((take) => ({ player, take }))))(
    'offers only the first cheaper nonland and bottoms the rest (seat $player, cast $take)',
    ({ player, take }) => {
      const cascade = parseCard({
        ...creature('Falling Scout', 2, 2, { cost: { generic: 3 } }),
        keywordAbilities: [{ kind: 'cascade' }],
      });
      const equal = creature('Equal Sentinel', 3, 3, { cost: { generic: 3 } });
      const hit = creature('Small Rover', 1, 1, { cost: { U: 1 } });
      const next = creature('Waiting Rover', 1, 1, { cost: { B: 1 } });
      const library = [FOREST, equal, hit, next];
      let current = scenario({
        active: player,
        battlefield: Array.from({ length: 3 }, () => ({ card: FOREST, controller: player })),
        hands: player === 0 ? [[cascade], []] : [[], [cascade]],
        libraries: player === 0 ? [library, [FOREST]] : [[FOREST], library],
      });
      const [landOid, equalOid, hitOid, nextOid] = current.state.players[player].library;
      const sourceOid = handOidOf(current.state, player, cascade.name);
      for (const oid of current.state.battlefield) {
        current = apply(current, { type: 'activateManaAbility', player, oid, color: 'G' });
      }
      current = apply(current, { type: 'castSpell', player, oid: sourceOid, targets: [] });
      expect(current.state.stack).toHaveLength(2);
      expect(current.state.stack[0]?.oid).toBe(sourceOid);
      current = resolveNext(current);
      const decision = pendingDecision(current.state);
      expect(decision?.kind).toBe('freeCast');
      expect(decision?.options.filter((action) => action.type === 'castSpell')).toEqual([
        expect.objectContaining({ oid: hitOid, player, castingCost: 'withoutMana' }),
      ]);
      for (const oid of [landOid, equalOid, hitOid]) {
        if (oid === undefined) throw new Error('missing seeded library object');
        expect(lookupObject(current.state.objects, oid)?.zone).toBe('exile');
      }
      const answer = decision?.options.find(
        (action) => action.type === (take ? 'castSpell' : 'declineFreeCast'),
      );
      if (answer === undefined) throw new Error('Cascade offered no answer');
      current = apply(current, answer);
      const bottom = take ? [landOid, equalOid] : [landOid, equalOid, hitOid];
      expect(current.state.players[player].library[0]).toBe(nextOid);
      expect([...current.state.players[player].library.slice(1)].sort()).toEqual([...bottom].sort());
      expect(
        eventsOfType(current.events, 'zoneChanged')
          .filter(({ from, to }) => from === 'exile' && to === 'library')
          .map(({ oid }) => oid),
      ).toEqual(bottom);
      expect(current.state.stack.map((entry) => entry.oid)).toEqual(take ? [sourceOid, hitOid] : [sourceOid]);
      expect(eventsOfType(current.events, 'spellCast').map((event) => event.oid)).toEqual(
        take ? [sourceOid, hitOid] : [sourceOid],
      );
    },
  );

  it.each([1, 2, 3, 4])('checks both the Adventure card and resulting spell at mana value %i', (cost) => {
    const source = creature('Falling Scout', 2, 2, {
      cost: { generic: 3 },
      keywordAbilities: [{ kind: 'cascade' }],
    });
    const hit = parseCard({
      ...creature('Traveling Scout', 2, 2, { cost: { generic: 2 } }),
      adventure: {
        name: 'Take the Shortcut',
        kind: 'instant',
        colors: [],
        manaCost: { generic: cost },
        effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
      },
    });
    let current = scenario({
      battlefield: Array.from({ length: 3 }, () => ({ card: FOREST, controller: 0 })),
      hands: [[source], []],
      libraries: [[hit, FOREST], [FOREST]],
    });
    const oid = current.state.players[0].library[0]!;
    for (const land of current.state.battlefield) {
      current = apply(current, { type: 'activateManaAbility', player: 0, oid: land, color: 'G' });
    }
    current = resolveNext(
      apply(current, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(current.state, 0, source.name),
        targets: [],
      }),
    );
    const cast = {
      type: 'castSpell',
      player: 0,
      oid,
      adventure: true,
      targets: [null],
      castingCost: 'withoutMana',
    } as const;
    const decision = pendingDecision(current.state);
    expect(decision?.kind).toBe('freeCast');
    expect(decision?.options.some((action) => action.type === 'castSpell' && action.adventure === true)).toBe(
      cost < 3,
    );
    if (cost >= 3) {
      expect(validateAction(current.state, cast)).toMatch(/lesser mana value/);
      return;
    }
    current = resolveNext(apply(current, cast));
    expect(lookupObject(current.state.objects, oid)).toMatchObject({ zone: 'exile', adventureCaster: 0 });
  });

  it('still resolves after the source spell is countered', () => {
    const source = creature('Falling Scout', 2, 2, {
      cost: { generic: 1 },
      keywordAbilities: [{ kind: 'cascade' }],
    });
    const counter = instant('Interrupt', [{ kind: 'counterSpell' }], { generic: 1 });
    const hit = creature('Small Rover', 1, 1, { cost: { generic: 0 } });
    let current = scenario({
      battlefield: [
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 1 },
      ],
      hands: [[source], [counter]],
      libraries: [[hit], [FOREST]],
    });
    const oid = handOidOf(current.state, 0, source.name);
    current = apply(current, { type: 'castSpell', player: 0, oid, targets: [] });
    current = apply(current, { type: 'passPriority', player: 0 });
    const answer = pendingDecision(current.state)?.options.find(
      (action) => action.type === 'castSpell' && action.oid === handOidOf(current.state, 1, counter.name),
    );
    if (answer === undefined) throw new Error('expected a counterspell');
    current = resolveNext(apply(current, answer));
    expect(lookupObject(current.state.objects, oid)?.zone).toBe('graveyard');
    expect(pendingDecision(resolveNext(current).state)?.kind).toBe('freeCast');
  });

  it.each([1, 2])(
    'does not look for another hit when the first cheaper spell has no target (cost %i)',
    (cost) => {
      const source = creature('Falling Scout', 2, 2, {
        cost: { generic: 2 },
        keywordAbilities: [{ kind: 'cascade' }],
      });
      const targetless = instant(
        'Closed Trail',
        [{ kind: 'tapPermanent', target: { kind: 'targetCreature' } }],
        { generic: cost },
      );
      const fallback = creature('Waiting Rover', 1, 1, { cost: { generic: 1 } });
      let current = scenario({
        battlefield: [
          { card: FOREST, controller: 0 },
          { card: FOREST, controller: 0 },
        ],
        hands: [[source], []],
        libraries: [[FOREST, targetless, fallback], [FOREST]],
      });
      const [land, first, next] = current.state.players[0].library;
      current = resolveNext(
        apply(current, {
          type: 'castSpell',
          player: 0,
          oid: handOidOf(current.state, 0, source.name),
          targets: [],
        }),
      );
      expect(
        eventsOfType(current.events, 'zoneChanged')
          .filter(({ to }) => to === 'exile')
          .map(({ oid }) => oid),
      ).toEqual(cost < 2 ? [land, first] : [land, first, next]);
      expect(pendingDecision(current.state)?.kind).toBe(cost < 2 ? 'priority' : 'freeCast');
      if (cost < 2) {
        expect(current.state.players[0].library[0]).toBe(next);
        expect(current.state.exile).toEqual([]);
      }
    },
  );

  it.each([0, 1] as const)(
    'triggers once per instance, each measured against the cast spell (seat %i)',
    (player) => {
      const source = creature('Twin Scout', 2, 2, {
        cost: { generic: 3 },
        keywordAbilities: [{ kind: 'cascade' }, { kind: 'cascade' }],
      });
      const first = creature('First Rover', 1, 1, { cost: { generic: 2 } });
      const second = creature('Second Rover', 1, 1, { cost: { generic: 2 } });
      const third = creature('Third Rover', 1, 1, { cost: { generic: 1 } });
      const library = [FOREST, first, second, third];
      let current = scenario({
        active: player,
        battlefield: Array.from({ length: 3 }, () => ({ card: FOREST, controller: player })),
        hands: player === 0 ? [[source], []] : [[], [source]],
        libraries: player === 0 ? [library, [FOREST]] : [[FOREST], library],
      });
      const [landOid, firstOid, secondOid, thirdOid] = current.state.players[player].library;
      for (const oid of current.state.battlefield) {
        current = apply(current, { type: 'activateManaAbility', player, oid, color: 'G' });
      }
      const sourceOid = handOidOf(current.state, player, source.name);
      current = apply(current, { type: 'castSpell', player, oid: sourceOid, targets: [] });
      expect(current.state.stack).toHaveLength(3);
      expect(current.state.stack[0]?.oid).toBe(sourceOid);

      const offered = () => {
        const decision = pendingDecision(current.state);
        expect(decision?.kind).toBe('freeCast');
        const casts = decision?.options.filter((action) => action.type === 'castSpell') ?? [];
        expect(casts).toHaveLength(1);
        return casts[0]!;
      };
      current = resolveNext(current);
      const firstCast = offered();
      expect(firstCast).toMatchObject({ oid: firstOid, player, castingCost: 'withoutMana' });
      current = apply(current, firstCast);
      expect(current.state.stack.map((entry) => entry.oid)).toEqual([
        sourceOid,
        current.state.stack[1]?.oid,
        firstOid,
      ]);
      expect(current.state.players[player].library).toEqual([secondOid, thirdOid, landOid]);

      current = resolveNext(current);
      expect(lookupObject(current.state.objects, firstOid!)?.zone).toBe('battlefield');
      current = resolveNext(current);
      expect(offered()).toMatchObject({ oid: secondOid, player, castingCost: 'withoutMana' });
    },
  );
});
