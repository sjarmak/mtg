/**
 * Pareto 41B — CR-faithful kernel execution for Commander & Cube
 * `token.create`, `ability.activated`, `Replicate`, `Undaunted`, and `Dash`
 * blockers (`pareto41bActivatedAction`, `pareto41bManaAction`,
 * `pareto41bTokenAndSpellAction`).
 */
import { cardManaValue, COLORS, printedCardTypes, type CounterKind, type EffectOf } from '@mtg/dsl';
import { attachedSources, unattach } from '../attach';
import {
  counterCount,
  onlyObject,
  type AbilityChangeEffect,
  type ColorChangeEffect,
  type ContinuousEffect,
  type ControlEffect,
  type PtSetEffect,
  type TypeChangeEffect,
} from '../continuous';
import { placeCounters, removeCounters } from '../counters';
import { applyDamage, gainLife, type DamageInstance } from '../damage';
import type { EffectExecution } from '../effects';
import { continuousEffectId, type ObjectId, type PlayerId } from '../ids';
import { characteristicsOf, controllerOf, hasCardType, hasSubtype, powerOf } from '../layers';
import { loseLife } from '../life';
import { addManaToPool } from '../mana';
import { lookupObject } from '../object-table';
import { linkExileToSource, linkedExileMembers } from '../source-linked-exile';
import { putAttackingTokens } from '../token-attacking';
import { scheduleTokenDeparture } from '../token-departure';
import { playerOf, withState, type Trace } from '../trace';
import {
  createCopiedToken,
  createToken,
  drawCards,
  getObject,
  isOnBattlefield,
  moveObject,
  shuffleLibrary,
  tapObject,
  tryObject,
} from '../zones';

type Activated41b = EffectOf<'pareto41bActivatedAction'>;
type Mana41b = EffectOf<'pareto41bManaAction'>;
type TokenSpell41b = EffectOf<'pareto41bTokenAndSpellAction'>;
type ApplyContext41b = Parameters<EffectExecution<'pareto41bActivatedAction'>['apply']>[1];

function targetOidOf(target: ApplyContext41b['target']): ObjectId | undefined {
  return target !== null && target.kind !== 'player' ? target.oid : undefined;
}

function appendContinuous(trace: Trace, effect: ContinuousEffect): Trace {
  return withState(trace, {
    ...trace.state,
    nextId: trace.state.nextId + 1,
    continuous: [...trace.state.continuous, effect],
  });
}

function noncombatDamage(
  sourceOid: ObjectId,
  controller: PlayerId,
  recipient: DamageInstance['recipient'],
  amount: number,
): DamageInstance {
  return {
    sourceOid,
    controller,
    recipient,
    amount,
    combat: false,
    deathtouch: false,
    lifelink: false,
    preventable: true,
  };
}

function applyActivatedAction(effect: Activated41b, ctx: ApplyContext41b): Trace {
  let current = ctx.trace;
  const ctrl = ctx.controller;
  const tOid = targetOidOf(ctx.target);

  switch (effect.mode) {
    case 'bloodQuillDrawAndLoseLife': {
      current = drawCards(current, ctrl, 1);
      const sourceObj = tryObject(current.state, ctx.sourceOid);
      const count = sourceObj !== undefined ? counterCount(sourceObj.counters, 'blood') : 0;
      return count > 0 ? loseLife(current, ctrl, count) : current;
    }

    case 'removeSelfCounter': {
      const counter: CounterKind = effect.counter ?? 'blood';
      const sourceObj = tryObject(current.state, ctx.sourceOid);
      if (sourceObj === undefined || counterCount(sourceObj.counters, counter) <= 0) {
        return current;
      }
      return removeCounters(current, ctx.sourceOid, counter, 1).trace;
    }

    case 'sistersMustBlock': {
      if (tOid === undefined || !isOnBattlefield(current.state, tOid)) return current;
      const existing = current.state.turn.forcedBlockerPairs ?? [];
      return withState(current, {
        ...current.state,
        turn: {
          ...current.state.turn,
          forcedBlockerPairs: [...existing, { blocker: tOid, attacker: ctx.sourceOid }],
        },
      });
    }

    case 'sistersExileBlocker': {
      if (tOid === undefined || !isOnBattlefield(current.state, tOid)) return current;
      const inCombatWithSource = current.state.combat.blocks.some(
        (block) =>
          (block.attacker === ctx.sourceOid && block.blockers.includes(tOid)) ||
          (block.attacker === tOid && block.blockers.includes(ctx.sourceOid)),
      );
      if (!inCombatWithSource) return current;
      const sourceIncarnation =
        tryObject(current.state, ctx.sourceOid)?.incarnation ??
        ctx.sourceIncarnationAtStackCreation ??
        ctx.sourceBattlefieldIncarnation;
      current = moveObject(current, tOid, 'exile');
      if (tryObject(current.state, tOid)?.zone === 'exile') {
        current = linkExileToSource(current, ctx.sourceOid, sourceIncarnation, [tOid]);
      }
      return current;
    }

    case 'sistersReturnExiled': {
      const exiledIds = linkedExileMembers(current.state, ctx.sourceOid);
      const creatureOid = exiledIds.find((oid) => {
        const obj = lookupObject(current.state.objects, oid);
        return obj?.zone === 'exile' && printedCardTypes(obj.card).includes('creature');
      });
      if (creatureOid === undefined) return current;
      return moveObject(current, creatureOid, 'battlefield', { controller: ctrl });
    }

    case 'akiriUnattachEquipment': {
      for (const hostOid of current.state.battlefield) {
        if (controllerOf(current.state, hostOid) !== ctrl) continue;
        const equipOid = attachedSources(current.state, hostOid).find((src) =>
          hasSubtype(current.state, src, 'Equipment'),
        );
        if (equipOid === undefined) continue;
        current = unattach(current, equipOid);
        if (isOnBattlefield(current.state, hostOid)) {
          current = tapObject(current, hostOid);
          const indEff: AbilityChangeEffect = {
            id: continuousEffectId(current.state.nextId),
            sourceOid: ctx.sourceOid,
            timestamp: current.state.nextId,
            duration: 'endOfTurn',
            affects: onlyObject(hostOid),
            enabledWhile: null,
            kind: 'abilityChange',
            layer: '6',
            addKeywords: [],
            removeKeywords: [],
            addKeywordAbilities: [{ kind: 'indestructible' }],
            removeKeywordAbilities: [],
            addAbilities: [],
            prohibitActivation: false,
            removeAll: false,
          };
          current = appendContinuous(current, indEff);
        }
        break;
      }
      return current;
    }

    case 'gwafaBriberyCounter': {
      if (tOid === undefined || !isOnBattlefield(current.state, tOid)) return current;
      const targetCtrl = controllerOf(current.state, tOid);
      current = placeCounters(current, tOid, 'bribery', 1, ctrl);
      return drawCards(current, targetCtrl, 1);
    }

    case 'chainerReanimateNightmare': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'graveyard') {
        return current;
      }
      current = moveObject(current, tOid, 'battlefield', { controller: ctrl });
      if (!isOnBattlefield(current.state, tOid)) return current;
      const typeEff: TypeChangeEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid: ctx.sourceOid,
        timestamp: current.state.nextId,
        duration: 'whileSubjectRemains',
        affects: onlyObject(tOid),
        enabledWhile: null,
        kind: 'typeChange',
        layer: '4',
        addTypes: [],
        removeTypes: [],
        addSubtypes: ['Nightmare'],
        removeAllSubtypes: false,
      };
      current = appendContinuous(current, typeEff);
      const colorEff: ColorChangeEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid: ctx.sourceOid,
        timestamp: current.state.nextId,
        duration: 'whileSubjectRemains',
        affects: onlyObject(tOid),
        enabledWhile: null,
        kind: 'colorChange',
        layer: '5',
        setColors: ['B'],
        addColors: [],
      };
      return appendContinuous(current, colorEff);
    }

    case 'rubiniaStealCreature': {
      if (tOid === undefined || !isOnBattlefield(current.state, tOid)) return current;
      const src = tryObject(current.state, ctx.sourceOid);
      if (src?.zone !== 'battlefield' || !src.tapped || controllerOf(current.state, ctx.sourceOid) !== ctrl) {
        return current;
      }
      const ctrlEff: ControlEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid: ctx.sourceOid,
        timestamp: current.state.nextId,
        duration: 'whileSourceRemainsTapped',
        affects: onlyObject(tOid),
        enabledWhile: null,
        kind: 'control',
        layer: '2',
        controller: ctrl,
      };
      return appendContinuous(current, ctrlEff);
    }

    case 'marathCounters': {
      const amount = Math.max(0, ctx.x ?? 0);
      if (amount <= 0 || tOid === undefined || !isOnBattlefield(current.state, tOid)) {
        return current;
      }
      return placeCounters(current, tOid, 'plusOnePlusOne', amount, ctrl);
    }

    case 'marathDamage': {
      const amount = Math.max(0, ctx.x ?? 0);
      if (amount <= 0 || ctx.target === null) return current;
      const recipient: DamageInstance['recipient'] =
        ctx.target.kind === 'player'
          ? { kind: 'player', player: ctx.target.player }
          : { kind: 'permanent', oid: ctx.target.oid };
      return applyDamage(current, [noncombatDamage(ctx.sourceOid, ctrl, recipient, amount)]);
    }

    case 'marathToken': {
      const x = Math.max(0, ctx.x ?? 0);
      if (x <= 0) return current;
      return createToken(current, ctrl, {
        name: 'Elemental',
        power: x,
        toughness: x,
        colors: ['G'],
        subtypes: ['Elemental'],
        keywords: [],
      });
    }
  }
}

function applyManaAction(effect: Mana41b, ctx: ApplyContext41b): Trace {
  const current = ctx.trace;
  const ctrl = ctx.controller;
  switch (effect.mode) {
    case 'faeburrowAddMana': {
      const seen = new Set<'W' | 'U' | 'B' | 'R' | 'G'>();
      for (const oid of current.state.battlefield) {
        if (controllerOf(current.state, oid) !== ctrl) continue;
        for (const color of characteristicsOf(current.state, oid).colors) {
          seen.add(color);
        }
      }
      let next = current;
      for (const color of COLORS) {
        if (seen.has(color)) {
          next = addManaToPool(next, ctrl, ctx.sourceOid, color, 1);
        }
      }
      return next;
    }

    case 'selvalaAddMana': {
      const maxPower = current.state.battlefield.reduce((best, oid) => {
        if (controllerOf(current.state, oid) !== ctrl || !hasCardType(current.state, oid, 'creature')) {
          return best;
        }
        return Math.max(best, powerOf(current.state, oid));
      }, 0);
      return maxPower > 0 ? addManaToPool(current, ctrl, ctx.sourceOid, 'G', maxPower) : current;
    }
  }
}

function applyTokenAndSpellAction(effect: TokenSpell41b, ctx: ApplyContext41b): Trace {
  let current = ctx.trace;
  const ctrl = ctx.controller;
  const tOid = targetOidOf(ctx.target);

  switch (effect.mode) {
    case 'thunderheadsWeirdToken': {
      const before = current.events.length;
      current = createToken(current, ctrl, {
        name: 'Weird',
        power: 3,
        toughness: 3,
        colors: ['U'],
        subtypes: ['Weird'],
        keywords: ['flying'],
        keywordAbilities: [{ kind: 'defender' }],
      });
      const createdIds = current.events
        .slice(before)
        .flatMap((ev) => (ev.type === 'tokenCreated' ? [ev.oid] : []));
      return scheduleTokenDeparture(
        current,
        {
          sourceOid: ctx.sourceOid,
          sourceCard: ctx.sourceCard ?? ctx.delayedSourceCard,
          sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
          controller: ctrl,
        },
        { when: 'nextEndStep', action: 'exile' },
        createdIds,
      );
    }

    case 'mimeofactureSearchCopy': {
      if (tOid === undefined || !isOnBattlefield(current.state, tOid)) return current;
      const targetCtrl = controllerOf(current.state, tOid);
      const targetName = getObject(current.state, tOid).card.name;
      const library = playerOf(current.state, targetCtrl).library;
      const foundOid = library.find(
        (oid: ObjectId) => tryObject(current.state, oid)?.card.name === targetName,
      );
      if (foundOid !== undefined) {
        current = moveObject(current, foundOid, 'battlefield', { controller: ctrl });
      }
      return shuffleLibrary(current, targetCtrl);
    }

    case 'siegeOfTowersAnimateMountain': {
      if (tOid === undefined || !isOnBattlefield(current.state, tOid)) return current;
      if (!hasSubtype(current.state, tOid, 'Mountain')) return current;
      const typeEff: TypeChangeEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid: ctx.sourceOid,
        timestamp: current.state.nextId,
        duration: 'whileSubjectRemains',
        affects: onlyObject(tOid),
        enabledWhile: null,
        kind: 'typeChange',
        layer: '4',
        addTypes: ['creature'],
        removeTypes: [],
        addSubtypes: [],
        removeAllSubtypes: false,
      };
      current = appendContinuous(current, typeEff);
      const ptEff: PtSetEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid: ctx.sourceOid,
        timestamp: current.state.nextId,
        duration: 'whileSubjectRemains',
        affects: onlyObject(tOid),
        enabledWhile: null,
        kind: 'ptSet',
        layer: '7b',
        power: 3,
        toughness: 1,
      };
      return appendContinuous(current, ptEff);
    }

    case 'mistsOfLorienBounce': {
      if (tOid === undefined || !isOnBattlefield(current.state, tOid)) return current;
      if (hasCardType(current.state, tOid, 'land')) return current;
      const mv = cardManaValue(getObject(current.state, tOid).card);
      const matching = current.state.battlefield.filter(
        (oid) =>
          !hasCardType(current.state, oid, 'land') &&
          cardManaValue(getObject(current.state, oid).card) === mv,
      );
      for (const oid of matching) {
        if (isOnBattlefield(current.state, oid)) {
          current = moveObject(current, oid, 'hand');
        }
      }
      return current;
    }

    case 'divergentTransformationsExileReveal': {
      const targets = (ctx.multiTarget ?? []).flatMap((target) =>
        target.kind === 'player' ? [] : [target.oid],
      );
      const exiled: { readonly player: PlayerId }[] = [];
      for (const oid of targets) {
        if (!isOnBattlefield(current.state, oid)) continue;
        const player = controllerOf(current.state, oid);
        current = moveObject(current, oid, 'exile');
        if (tryObject(current.state, oid)?.zone === 'exile') {
          exiled.push({ player });
        }
      }
      for (const { player } of exiled) {
        const lib = playerOf(current.state, player).library;
        const matchOid = lib.find((cardOid: ObjectId) => {
          const obj = tryObject(current.state, cardOid);
          return obj !== undefined && printedCardTypes(obj.card).includes('creature');
        });
        if (matchOid !== undefined) {
          current = moveObject(current, matchOid, 'battlefield', { controller: player });
        }
        current = shuffleLibrary(current, player);
      }
      return current;
    }

    case 'flamerushRiderAttackCopy': {
      if (tOid === undefined || tOid === ctx.sourceOid || !isOnBattlefield(current.state, tOid)) {
        return current;
      }
      const isAttacking = current.state.combat.attacks.some((atk) => atk.oid === tOid);
      if (!isAttacking) return current;
      const before = current.events.length;
      current = createCopiedToken(current, ctrl, getObject(current.state, tOid).card);
      const createdIds = current.events
        .slice(before)
        .flatMap((ev) => (ev.type === 'tokenCreated' ? [ev.oid] : []));
      for (const tokenOid of createdIds) {
        if (isOnBattlefield(current.state, tokenOid)) {
          current = tapObject(current, tokenOid);
        }
      }
      current = putAttackingTokens(current, ctx.sourceOid, ctrl, createdIds);
      return scheduleTokenDeparture(
        current,
        {
          sourceOid: ctx.sourceOid,
          sourceCard: ctx.sourceCard ?? ctx.delayedSourceCard,
          sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
          controller: ctrl,
        },
        { when: 'endOfCombat', action: 'exile' },
        createdIds,
      );
    }

    case 'chainerLtbExileNightmares': {
      const nightmares = current.state.battlefield.filter((oid) =>
        hasSubtype(current.state, oid, 'Nightmare'),
      );
      for (const oid of nightmares) {
        if (isOnBattlefield(current.state, oid)) {
          current = moveObject(current, oid, 'exile');
        }
      }
      return current;
    }

    case 'mazemindExileAndGainLife': {
      const src = tryObject(current.state, ctx.sourceOid);
      if (src?.zone !== 'battlefield') return current;
      current = moveObject(current, ctx.sourceOid, 'exile');
      if (tryObject(current.state, ctx.sourceOid)?.zone === 'exile') {
        current = gainLife(current, ctrl, 4, false);
      }
      return current;
    }
  }
}

export const pareto41bTokensAbilitiesExecution = {
  pareto41bActivatedAction: {
    recheck: 'untargeted',
    apply: applyActivatedAction,
  } satisfies EffectExecution<'pareto41bActivatedAction'>,
  pareto41bManaAction: {
    recheck: 'untargeted',
    apply: applyManaAction,
  } satisfies EffectExecution<'pareto41bManaAction'>,
  pareto41bTokenAndSpellAction: {
    recheck: 'untargeted',
    apply: applyTokenAndSpellAction,
  } satisfies EffectExecution<'pareto41bTokenAndSpellAction'>,
} as const;
