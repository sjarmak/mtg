import { cardManaValue } from '@mtg/dsl';
import type { EffectExecution } from '../effects';
import { givePlayerCounters, spendEnergy } from '../player-counters';
import { withState } from '../trace';
import { withTurn } from '../turn';
import { moveObject, tryObject } from '../zones';
import type { ResolutionPause } from './pause';

export const payEnergyExecution = {
  payEnergy: {
    recheck: 'untargeted',
    apply: () => {
      throw new Error('payEnergy must be applied through the interruptible resolution runner');
    },
  },
} satisfies { readonly payEnergy: EffectExecution<'payEnergy'> };

export const payEnergyPause = {
  payEnergy: ({
    current,
    step,
    sourceOid,
    controller,
    sourceCard,
    remaining,
    x,
    objectToGraveyard,
    tally,
    bankedTriggers,
  }) => {
    const effect = step.effect;
    if (effect.kind !== 'payEnergy') return 'continue';

    if (effect.mode === 'payOrBounceAndGetEnergy') {
      const cost = effect.cost ?? 2;
      const available = current.state.players[controller].energy ?? 0;
      if (available >= cost) {
        return spendEnergy(current, controller, cost);
      }
      const selfObj = tryObject(current.state, sourceOid);
      const bounced =
        selfObj?.zone === 'battlefield' ? moveObject(current, sourceOid, 'hand') : current;
      return givePlayerCounters(bounced, controller, 'energy', effect.fallbackEnergy ?? 1, sourceOid);
    }

    if (effect.mode === 'anyAmountTargetStat' || effect.mode === 'anyAmountTargetDamage') {
      const granted =
        effect.grantEnergyFirst === undefined
          ? current
          : givePlayerCounters(current, controller, 'energy', effect.grantEnergyFirst, sourceOid);
      const available = granted.state.players[controller].energy ?? 0;
      const targetOid = step.target?.kind === 'permanent' ? step.target.oid : undefined;
      if (targetOid === undefined || available <= 0) return granted;
      const target = tryObject(granted.state, targetOid);
      if (target?.zone !== 'battlefield') return granted;
      return withState(granted, {
        ...withTurn(granted.state, {
          priority: null,
          awaiting: 'payEnergy',
          awaitingPlayer: controller,
        }),
        pendingPayEnergy:
          effect.mode === 'anyAmountTargetStat'
            ? {
                mode: 'anyAmountTargetStat',
                min: 0,
                max: available,
                step: 1,
                targetOid,
                targetIncarnation: target.incarnation ?? 0,
                powerPerEnergy: effect.powerPerEnergy ?? 0,
                toughnessPerEnergy: effect.toughnessPerEnergy ?? 0,
                sourceOid,
                controller,
                remaining,
                x,
                objectToGraveyard,
                tally: tally(),
                deferredTriggers: bankedTriggers(),
                ...(sourceCard === undefined ? {} : { sourceCard }),
              }
            : {
                mode: 'anyAmountTargetDamage',
                min: 0,
                max: available,
                step: 1,
                targetOid,
                targetIncarnation: target.incarnation ?? 0,
                sourceOid,
                controller,
                remaining,
                x,
                objectToGraveyard,
                tally: tally(),
                deferredTriggers: bankedTriggers(),
                ...(sourceCard === undefined ? {} : { sourceCard }),
              },
      });
    }

    if (effect.mode === 'targetManaValueGainControl') {
      const granted =
        effect.grantEnergyFirst === undefined
          ? current
          : givePlayerCounters(current, controller, 'energy', effect.grantEnergyFirst, sourceOid);
      const targetOid = step.target?.kind === 'permanent' ? step.target.oid : undefined;
      if (targetOid === undefined) return granted;
      const target = tryObject(granted.state, targetOid);
      if (target?.zone !== 'battlefield') return granted;
      const mv = cardManaValue(target.card);
      const available = granted.state.players[controller].energy ?? 0;
      if (available < mv) return granted;
      return withState(granted, {
        ...withTurn(granted.state, {
          priority: null,
          awaiting: 'payEnergy',
          awaitingPlayer: controller,
        }),
        pendingPayEnergy: {
          mode: 'targetManaValueGainControl',
          cost: mv,
          targetOid,
          targetIncarnation: target.incarnation ?? 0,
          sourceOid,
          controller,
          remaining,
          x,
          objectToGraveyard,
          tally: tally(),
          deferredTriggers: bankedTriggers(),
          ...(sourceCard === undefined ? {} : { sourceCard }),
        },
      });
    }

    if (effect.mode === 'optional') {
      const granted =
        effect.grantEnergyFirst === undefined
          ? current
          : givePlayerCounters(current, controller, 'energy', effect.grantEnergyFirst, sourceOid);
      const available = granted.state.players[controller].energy ?? 0;
      const cost = effect.cost ?? 1;
      if (available < cost || effect.onPay === undefined) {
        return effect.grantEnergyFirst === undefined ? 'continue' : granted;
      }
      const targetOid = step.target?.kind === 'permanent' ? step.target.oid : undefined;
      const targetIncarnation =
        targetOid === undefined ? undefined : (tryObject(granted.state, targetOid)?.incarnation ?? 0);
      const onPay =
        effect.onPay.kind === 'putCountersOnSelf'
          ? {
              kind: 'putCountersOnSelf' as const,
              counter: effect.onPay.counter,
              count: effect.onPay.count,
              ...(effect.onPay.printedPronoun === undefined
                ? {}
                : { printedPronoun: effect.onPay.printedPronoun }),
            }
          : effect.onPay.kind === 'pumpSelf'
            ? {
                kind: 'pumpSelf' as const,
                power: effect.onPay.power,
                toughness: effect.onPay.toughness,
                ...(effect.onPay.keyword === undefined ? {} : { keyword: effect.onPay.keyword }),
                ...(effect.onPay.printedPronoun === undefined
                  ? {}
                  : { printedPronoun: effect.onPay.printedPronoun }),
              }
            : effect.onPay.kind === 'createToken'
              ? {
                  kind: 'createToken' as const,
                  token: {
                    name: effect.onPay.token.name,
                    power: effect.onPay.token.power,
                    toughness: effect.onPay.token.toughness,
                    colors: effect.onPay.token.colors,
                    subtypes: effect.onPay.token.subtypes,
                    ...(effect.onPay.token.keywords === undefined
                      ? {}
                      : { keywords: effect.onPay.token.keywords }),
                    ...(effect.onPay.token.artifact === undefined
                      ? {}
                      : { artifact: effect.onPay.token.artifact }),
                  },
                }
              : effect.onPay;
      return withState(granted, {
        ...withTurn(granted.state, {
          priority: null,
          awaiting: 'payEnergy',
          awaitingPlayer: controller,
        }),
        pendingPayEnergy: {
          mode: 'optional',
          cost,
          onPay,
          sourceIncarnation: tryObject(granted.state, sourceOid)?.incarnation ?? 0,
          ...(targetOid === undefined ? {} : { targetOid, targetIncarnation: targetIncarnation ?? 0 }),
          sourceOid,
          controller,
          remaining,
          x,
          objectToGraveyard,
          tally: tally(),
          deferredTriggers: bankedTriggers(),
          ...(sourceCard === undefined ? {} : { sourceCard }),
        },
      });
    }

    // mode === 'unlessSacrificeSelf'
    const available = current.state.players[controller].energy ?? 0;
    const cost = effect.cost ?? 1;
    const sourceIncarnation = tryObject(current.state, sourceOid)?.incarnation ?? 0;
    return withState(current, {
      ...withTurn(current.state, {
        priority: null,
        awaiting: 'payEnergy',
        awaitingPlayer: controller,
      }),
      pendingPayEnergy: {
        mode: 'unlessSacrificeSelf',
        cost: available < cost ? 0 : cost,
        autoDecline: available < cost,
        sourceIncarnation,
        sourceOid,
        controller,
        remaining,
        x,
        objectToGraveyard,
        tally: tally(),
        deferredTriggers: bankedTriggers(),
        ...(sourceCard === undefined ? {} : { sourceCard }),
      },
    });
  },
} satisfies { readonly payEnergy: ResolutionPause };
