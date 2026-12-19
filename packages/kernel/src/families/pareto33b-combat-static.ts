/**
 * Pareto 33B CR-faithful kernel executions for combat, static, and replacement patterns.
 */
import type { EffectOf } from '@mtg/dsl';
import { removeObjectFromCombat } from '../combat-state';
import { counterCount, onlyObject, type ContinuousEffect } from '../continuous';
import { placeCounters, removeCounters } from '../counters';
import { applyDamage } from '../damage';
import type { DamageInstance } from '../damage-types';
import { sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { continuousEffectId, type ObjectId, type PlayerId } from '../ids';
import { controllerOf, hasCardType, hasKeyword, isCreatureObject, powerOf, toughnessOf } from '../layers';
import { lookupObject } from '../object-table';
import type { ReplacementEffect } from '../replacement-effects';
import { withState } from '../trace';
import { isOnBattlefield, moveObject, untapObject } from '../zones';

function creatureNoncombatDamage(
  sourceOid: ObjectId,
  controller: PlayerId,
  recipient: DamageInstance['recipient'],
  amount: number,
  deathtouch: boolean,
  lifelink: boolean,
  exileIfDies?: true,
): DamageInstance {
  return {
    sourceOid,
    controller,
    recipient,
    amount,
    deathtouch,
    lifelink,
    combat: false,
    preventable: true,
    ...(exileIfDies === true ? { exileDamagedCreatureIfItWouldDieThisTurn: true as const } : {}),
  };
}

export const pareto33bCombatStaticExecution = {
  // 1. CR 506.4: Untap source and remove it from combat.
  untapAndRemoveSelfFromCombat: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'untapAndRemoveSelfFromCombat'>, ctx) => {
      if (!isOnBattlefield(ctx.trace.state, ctx.sourceOid)) return ctx.trace;
      const untapped = untapObject(ctx.trace, ctx.sourceOid);
      return withState(untapped, removeObjectFromCombat(untapped.state, ctx.sourceOid));
    },
  } satisfies EffectExecution<'untapAndRemoveSelfFromCombat'>,

  // 2. CR 615: Prevent all damage that would be dealt by creatures this turn.
  preventAllDamageByCreaturesThisTurn: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'preventAllDamageByCreaturesThisTurn'>, ctx) => {
      const state = ctx.trace.state;
      const id = `prevent-creature-damage:${String(state.nextId)}`;
      const replacement: ReplacementEffect = {
        id,
        sourceOid: ctx.sourceOid,
        controller: ctx.controller,
        timestamp: state.nextId,
        duration: 'endOfTurn',
        selfReplacement: false,
        trigger: {
          kind: 'damage',
          toPlayer: null,
          toPermanent: null,
          toController: null,
          toPermanentCardType: null,
          fromSource: null,
          fromCreaturesOnly: true,
          fromSpellSource: null,
          combatOnly: false,
        },
        modification: { kind: 'preventDamage', amount: 'all' },
      };
      return withState(ctx.trace, {
        ...state,
        nextId: state.nextId + 1,
        replacements: [...state.replacements, replacement],
      });
    },
  } satisfies EffectExecution<'preventAllDamageByCreaturesThisTurn'>,

  // 3. CR 702.121: Melee attack trigger (+1/+1 until EOT per distinct opponent attacked this combat).
  meleeAttackBonus: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'meleeAttackBonus'>, ctx) => {
      if (!isOnBattlefield(ctx.trace.state, ctx.sourceOid)) return ctx.trace;
      const attackedOpponents = new Set<PlayerId>();
      for (const attack of ctx.trace.state.combat.attacks) {
        if (controllerOf(ctx.trace.state, attack.oid) !== ctx.controller) continue;
        const defendingPlayer =
          typeof attack.defender === 'number'
            ? attack.defender
            : controllerOf(ctx.trace.state, attack.defender.oid);
        if (defendingPlayer !== ctx.controller) attackedOpponents.add(defendingPlayer);
      }
      const bonus = attackedOpponents.size;
      if (bonus <= 0) return ctx.trace;
      const state = ctx.trace.state;
      const continuous: ContinuousEffect = {
        id: continuousEffectId(state.nextId),
        timestamp: state.nextId,
        sourceOid: ctx.sourceOid,
        duration: 'endOfTurn',
        enabledWhile: null,
        kind: 'ptMod',
        layer: '7c',
        affects: onlyObject(ctx.sourceOid),
        power: bonus,
        toughness: bonus,
      };
      return withState(ctx.trace, {
        ...state,
        nextId: state.nextId + 1,
        continuous: [...state.continuous, continuous],
      });
    },
  } satisfies EffectExecution<'meleeAttackBonus'>,

  // 4. CR 702.105: Dethrone attack trigger (+1/+1 counter if attacking player with most life or tied).
  dethroneCounter: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'dethroneCounter'>, ctx) => {
      if (!isOnBattlefield(ctx.trace.state, ctx.sourceOid)) return ctx.trace;
      const attack = ctx.trace.state.combat.attacks.find((entry) => entry.oid === ctx.sourceOid);
      if (attack === undefined || typeof attack.defender !== 'number') return ctx.trace;
      const defenderLife = ctx.trace.state.players[attack.defender].life;
      const maxLife = Math.max(...ctx.trace.state.players.map((p) => p.life));
      if (defenderLife < maxLife) return ctx.trace;
      return placeCounters(ctx.trace, ctx.sourceOid, 'plusOnePlusOne', 1, ctx.controller);
    },
  } satisfies EffectExecution<'dethroneCounter'>,

  // 5. CR 702.115: Ingest (defending player exiles top card of their library).
  ingestExileTop: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'ingestExileTop'>, ctx) => {
      const targetPlayer = ctx.triggeringPlayer;
      if (targetPlayer === undefined) return ctx.trace;
      const top = ctx.trace.state.players[targetPlayer].library[0];
      if (top === undefined) return ctx.trace;
      return moveObject(ctx.trace, top, 'exile');
    },
  } satisfies EffectExecution<'ingestExileTop'>,

  // 6. CR 702.32: Fading upkeep (remove a fade counter; if unable, sacrifice).
  fadingUpkeep: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'fadingUpkeep'>, ctx) => {
      if (!isOnBattlefield(ctx.trace.state, ctx.sourceOid)) return ctx.trace;
      const obj = lookupObject(ctx.trace.state.objects, ctx.sourceOid);
      if (obj === undefined) return ctx.trace;
      if (counterCount(obj.counters, 'fade') > 0) {
        return removeCounters(ctx.trace, ctx.sourceOid, 'fade', 1).trace;
      }
      return sacrificePermanent(ctx.trace, ctx.sourceOid, ctx.controller);
    },
  } satisfies EffectExecution<'fadingUpkeep'>,

  // 7. CR 615: Prevent all combat damage target creature would deal this turn.
  preventCombatDamageByTargetCreature: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'preventCombatDamageByTargetCreature'>, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const oid = ctx.target.oid;
      const state = ctx.trace.state;
      const obj = lookupObject(state.objects, oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const id = `prevent-combat-by:${String(state.nextId)}`;
      const replacement: ReplacementEffect = {
        id,
        sourceOid: ctx.sourceOid,
        controller: ctx.controller,
        timestamp: state.nextId,
        duration: 'endOfTurn',
        selfReplacement: false,
        trigger: {
          kind: 'damage',
          toPlayer: null,
          toPermanent: null,
          toController: null,
          toPermanentCardType: null,
          fromSource: oid,
          fromSourceIncarnation: obj.incarnation ?? 0,
          fromSpellSource: null,
          combatOnly: true,
        },
        modification: { kind: 'preventDamage', amount: 'all' },
      };
      return withState(ctx.trace, {
        ...state,
        nextId: state.nextId + 1,
        replacements: [...state.replacements, replacement],
      });
    },
  } satisfies EffectExecution<'preventCombatDamageByTargetCreature'>,

  // 8. CR 508.1c: Target creature can't attack this turn.
  targetCreatureCantAttackThisTurn: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'targetCreatureCantAttackThisTurn'>, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const subject = ctx.target.oid;
      if (!isOnBattlefield(ctx.trace.state, subject)) return ctx.trace;
      return withState(ctx.trace, {
        ...ctx.trace.state,
        turnCombatRules: [
          ...ctx.trace.state.turnCombatRules,
          { rule: 'cantAttackThisTurn', sourceOid: ctx.sourceOid, subject },
        ],
      });
    },
  } satisfies EffectExecution<'targetCreatureCantAttackThisTurn'>,

  // 9. CR 702.43: Modular death trigger (put source's last-known +1/+1 counters on target artifact creature).
  modularMoveCounters: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'modularMoveCounters'>, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const dest = ctx.target.oid;
      if (!isOnBattlefield(ctx.trace.state, dest)) return ctx.trace;
      const source = lookupObject(ctx.trace.state.objects, ctx.sourceOid);
      const count =
        source?.zone === 'battlefield'
          ? counterCount(source.counters, 'plusOnePlusOne')
          : (source?.lastKnownPlusOnePlusOneCounters ?? 0);
      if (count <= 0) return ctx.trace;
      return placeCounters(ctx.trace, dest, 'plusOnePlusOne', count, ctx.controller);
    },
  } satisfies EffectExecution<'modularMoveCounters'>,

  // 10. CR 701.32: Bolster N (put N +1/+1 counters on a creature you control with least toughness).
  bolster: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'bolster'>, ctx) => {
      const state = ctx.trace.state;
      const controlled = state.battlefield.filter(
        (oid) => controllerOf(state, oid) === ctx.controller && isCreatureObject(state, oid),
      );
      if (controlled.length === 0) return ctx.trace;
      let minToughness = Infinity;
      for (const oid of controlled) {
        const t = toughnessOf(state, oid);
        if (t < minToughness) minToughness = t;
      }
      const candidates = controlled
        .filter((oid) => toughnessOf(state, oid) === minToughness)
        .sort((a, b) => powerOf(state, b) - powerOf(state, a) || a.localeCompare(b));
      const chosen = candidates[0];
      if (chosen === undefined) return ctx.trace;
      return placeCounters(ctx.trace, chosen, 'plusOnePlusOne', effect.amount, ctx.controller);
    },
  } satisfies EffectExecution<'bolster'>,

  // 11. CR 701.35: Support N (put a +1/+1 counter on each chosen target creature).
  support: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'support'>, ctx) => {
      const targets =
        ctx.multiTarget !== undefined
          ? ctx.multiTarget.flatMap((t) => (t.kind === 'permanent' ? [t.oid] : []))
          : ctx.target?.kind === 'permanent'
            ? [ctx.target.oid]
            : [];
      let current = ctx.trace;
      for (const oid of targets) {
        if (effect.excludeSource === true && oid === ctx.sourceOid) continue;
        if (isOnBattlefield(current.state, oid)) {
          current = placeCounters(current, oid, 'plusOnePlusOne', 1, ctx.controller);
        }
      }
      return current;
    },
  } satisfies EffectExecution<'support'>,

  // 12. CR 120.3: Bite damage (one-way power damage, optional trample excess damage to defender's controller).
  biteDamage: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'biteDamage'>, ctx) => {
      const pair = ctx.multiTarget;
      const fighterOid = pair !== undefined ? (pair[0]?.kind === 'permanent' ? pair[0].oid : null) : null;
      const defender = pair !== undefined ? (pair[1] ?? null) : ctx.target;
      if (fighterOid === null || defender === null) return ctx.trace;
      const state = ctx.trace.state;
      if (!isOnBattlefield(state, fighterOid) || !isCreatureObject(state, fighterOid)) return ctx.trace;
      if (defender.kind === 'permanent' && !isOnBattlefield(state, defender.oid)) return ctx.trace;
      const power = powerOf(state, fighterOid);
      if (power <= 0) return ctx.trace;
      const fighterController = controllerOf(state, fighterOid);
      const deathtouch = hasKeyword(state, fighterOid, 'deathtouch');
      const lifelink = hasKeyword(state, fighterOid, 'lifelink');
      const instances: DamageInstance[] = [];

      if (
        effect.trampleExcessToController === true &&
        hasKeyword(state, fighterOid, 'trample') &&
        defender.kind === 'permanent' &&
        isCreatureObject(state, defender.oid)
      ) {
        const defenderObj = lookupObject(state.objects, defender.oid);
        const marked = defenderObj?.damage ?? 0;
        const lethal = deathtouch ? 1 : Math.max(0, toughnessOf(state, defender.oid) - marked);
        const toCreature = Math.min(power, lethal);
        const excess = Math.max(0, power - toCreature);
        if (toCreature > 0) {
          instances.push(
            creatureNoncombatDamage(
              fighterOid,
              fighterController,
              { kind: 'permanent', oid: defender.oid },
              toCreature,
              deathtouch,
              lifelink,
            ),
          );
        }
        if (excess > 0) {
          instances.push(
            creatureNoncombatDamage(
              fighterOid,
              fighterController,
              { kind: 'player', player: controllerOf(state, defender.oid) },
              excess,
              deathtouch,
              lifelink,
            ),
          );
        }
      } else {
        const recipient: DamageInstance['recipient'] =
          defender.kind === 'player'
            ? { kind: 'player', player: defender.player }
            : { kind: 'permanent', oid: defender.oid };
        instances.push(
          creatureNoncombatDamage(fighterOid, fighterController, recipient, power, deathtouch, lifelink),
        );
      }
      return instances.length > 0 ? applyDamage(ctx.trace, instances) : ctx.trace;
    },
  } satisfies EffectExecution<'biteDamage'>,

  // 13. CR 702.23 (Rampage N) & per-blocker pump triggers.
  pumpSelfPerBlockingCreature: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'pumpSelfPerBlockingCreature'>, ctx) => {
      if (!isOnBattlefield(ctx.trace.state, ctx.sourceOid)) return ctx.trace;
      const blockers =
        ctx.trace.state.combat.blocks.find((entry) => entry.attacker === ctx.sourceOid)?.blockers.length ?? 0;
      const count = effect.beyondFirst === true ? Math.max(0, blockers - 1) : blockers;
      if (count <= 0) return ctx.trace;
      const state = ctx.trace.state;
      const continuous: ContinuousEffect = {
        id: continuousEffectId(state.nextId),
        timestamp: state.nextId,
        sourceOid: ctx.sourceOid,
        duration: 'endOfTurn',
        enabledWhile: null,
        kind: 'ptMod',
        layer: '7c',
        affects: onlyObject(ctx.sourceOid),
        power: effect.power * count,
        toughness: effect.toughness * count,
      };
      return withState(ctx.trace, {
        ...state,
        nextId: state.nextId + 1,
        continuous: [...state.continuous, continuous],
      });
    },
  } satisfies EffectExecution<'pumpSelfPerBlockingCreature'>,

  // 14. CR 120.3: Deal N damage to each creature and each planeswalker.
  dealDamageToEachCreatureAndPlaneswalker: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'dealDamageToEachCreatureAndPlaneswalker'>, ctx) => {
      const state = ctx.trace.state;
      const instances: DamageInstance[] = [];
      for (const oid of state.battlefield) {
        if (isCreatureObject(state, oid) || hasCardType(state, oid, 'planeswalker')) {
          instances.push(
            creatureNoncombatDamage(
              ctx.sourceOid,
              ctx.controller,
              { kind: 'permanent', oid },
              effect.amount,
              false,
              false,
              effect.exileIfDiesThisTurn,
            ),
          );
        }
      }
      return instances.length > 0 ? applyDamage(ctx.trace, instances) : ctx.trace;
    },
  } satisfies EffectExecution<'dealDamageToEachCreatureAndPlaneswalker'>,

  // 15. CR 120.3: Deal N damage to each creature and each player (optional main-phase override).
  dealDamageToEachCreatureAndPlayer: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'dealDamageToEachCreatureAndPlayer'>, ctx) => {
      const state = ctx.trace.state;
      const isMainPhase =
        state.turn.active === ctx.controller &&
        (state.turn.step === 'precombatMain' || state.turn.step === 'postcombatMain');
      const amount =
        effect.mainPhaseAmount !== undefined && isMainPhase ? effect.mainPhaseAmount : effect.amount;
      const instances: DamageInstance[] = [];
      for (const oid of state.battlefield) {
        if (isCreatureObject(state, oid)) {
          instances.push(
            creatureNoncombatDamage(
              ctx.sourceOid,
              ctx.controller,
              { kind: 'permanent', oid },
              amount,
              false,
              false,
            ),
          );
        }
      }
      for (const player of state.players) {
        instances.push(
          creatureNoncombatDamage(
            ctx.sourceOid,
            ctx.controller,
            { kind: 'player', player: player.id },
            amount,
            false,
            false,
          ),
        );
      }
      return instances.length > 0 ? applyDamage(ctx.trace, instances) : ctx.trace;
    },
  } satisfies EffectExecution<'dealDamageToEachCreatureAndPlayer'>,
};
