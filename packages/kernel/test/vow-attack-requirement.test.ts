import { BASIC_LANDS, parseCard, type Card } from '@mtg/dsl';
import {
  pendingDecision,
  reduce,
  scenario,
  validateAction,
  type Action,
  type GameState,
  type PlayerId,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import type { CombatDefender } from '../src/state';
import { creature, planeswalker } from './cards';

const oathbound = creature('Oathbound Raider', 2, 2, {
  abilities: [{ kind: 'static', scope: 'self', modification: { kind: 'attacksEachCombatIfAble' } }],
});
const companion = creature('Unbound Companion', 2, 2);
const walker = planeswalker('Test Guardian', 3, []);
const battle = parseCard({
  kind: 'battle',
  id: 'test-vow-battle',
  name: 'Test Front',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 27 },
  manaCost: { R: 1 },
  colors: ['R'],
  defense: 4,
});
const plains = BASIC_LANDS.find((land) => land.name === 'Plains')!;

function reachAttackDeclaration(state: GameState, active: PlayerId): GameState {
  for (let step = 0; step < 40; step += 1) {
    const decision = pendingDecision(state);
    if (decision?.kind === 'declareAttackers' && decision.player === active) return state;
    const action = decision?.options.find(
      (option) =>
        option.type === 'passPriority' ||
        (option.type === 'declareAttackers' && option.attackers.length === 0),
    );
    if (!action) break;
    state = reduce(state, action).state;
  }
  throw new Error('failed to reach attack declaration');
}

function declareWithVow(
  aura: Card,
  active: PlayerId,
  caster: PlayerId,
  hasBattle: boolean,
  hasWalker: boolean,
  forced: boolean,
) {
  const opponent: PlayerId = active === 0 ? 1 : 0;
  const initial = scenario({
    active: caster,
    hands: caster === 0 ? [[aura], []] : [[], [aura]],
    battlefield: [
      { card: forced ? oathbound : companion, controller: active },
      { card: companion, controller: active },
      { card: plains, controller: caster },
      ...(hasWalker ? [{ card: walker, controller: opponent }] : []),
      ...(hasBattle ? [{ card: battle, controller: active, protector: opponent }] : []),
    ],
  }).state;
  const [bound, unbound] = initial.battlefield;
  const walkerOid = hasWalker ? initial.battlefield[3] : undefined;
  const battleOid = hasBattle ? initial.battlefield[hasWalker ? 4 : 3] : undefined;
  const auraOid = initial.players[caster].hand[0];
  if (!bound || !unbound || !auraOid) throw new Error('incomplete combat fixture');
  const cast = reduce(initial, {
    type: 'castSpell',
    player: caster,
    oid: auraOid,
    targets: [{ kind: 'permanent', oid: bound }],
  });
  return { state: reachAttackDeclaration(cast.state, active), bound, unbound, walkerOid, battleOid };
}

describe('an attached Aura that protects its controller and their planeswalkers', () => {
  const cases = ([0, 1] as const).flatMap((active) =>
    [false, true].flatMap((protectsOpponent) =>
      [false, true].flatMap((hasBattle) =>
        [false, true].flatMap((hasWalker) =>
          [false, true].map((forced) => ({ active, protectsOpponent, hasBattle, hasWalker, forced })),
        ),
      ),
    ),
  );

  it.each(cases)(
    'enumerates and enforces legal defenders: %j',
    ({ active, protectsOpponent, hasBattle, hasWalker, forced }) => {
      const opponent = active === 0 ? 1 : 0;
      const aura = parseCard({
        kind: 'enchantment',
        id: 'test-vow-aura',
        name: 'Test Vow',
        rarity: 'uncommon',
        set: { code: 'TST', collectorNumber: 28 },
        manaCost: { W: 1 },
        colors: ['W'],
        subtypes: ['Aura'],
        aura: { enchant: 'creature', modifications: [{ kind: 'cantAttackAuraControllerOrPlaneswalkers' }] },
      });
      const { state, bound, unbound, walkerOid, battleOid } = declareWithVow(
        aura,
        active,
        protectsOpponent ? opponent : active,
        hasBattle,
        hasWalker,
        forced,
      );
      const targets: CombatDefender[] = [opponent];
      if (walkerOid !== undefined) targets.push({ kind: 'planeswalker', oid: walkerOid });
      if (battleOid !== undefined) targets.push({ kind: 'battle', oid: battleOid });
      const allowed = protectsOpponent
        ? targets.filter((target) => typeof target !== 'number' && target.kind === 'battle')
        : targets;
      const declaration = (target?: CombatDefender): Action => ({
        type: 'declareAttackers',
        player: active,
        attackers: target === undefined ? [] : [{ oid: bound, defender: target }],
      });
      const full = pendingDecision(state);
      const prefix = pendingDecision(state, 1);
      if (full?.kind !== 'declareAttackers' || prefix?.kind !== 'declareAttackers')
        throw new Error('expected attackers');
      expect(full.options).toContainEqual({
        type: 'declareAttackers',
        player: active,
        attackers: [
          ...(allowed[0] === undefined ? [] : [{ oid: bound, defender: allowed[0] }]),
          { oid: unbound, defender: opponent },
        ],
      });
      for (const target of [undefined, ...targets]) {
        const legal = target === undefined ? !forced || allowed.length === 0 : allowed.includes(target);
        const action = declaration(target);
        expect(validateAction(state, action) === null).toBe(legal);
        expect(full.options).toEqual(
          legal ? expect.arrayContaining([action]) : expect.not.arrayContaining([action]),
        );
        if (allowed.length > 0) {
          const answer = { ...action, settled: 1 };
          expect(validateAction(state, answer) === null).toBe(legal);
          expect(prefix.options).toEqual(
            legal ? expect.arrayContaining([answer]) : expect.not.arrayContaining([answer]),
          );
        } else {
          expect(
            prefix.options.every(
              (option) =>
                option.type === 'declareAttackers' &&
                option.attackers.every((attack) => attack.oid !== bound),
            ),
          ).toBe(true);
        }
      }
      const reduced = reduce(state, declaration(allowed[0])).state;
      expect(reduced.combat.attacks.map(({ oid, defender }) => ({ oid, defender }))).toEqual(
        allowed[0] === undefined ? [] : [{ oid: bound, defender: allowed[0] }],
      );
    },
  );
});
