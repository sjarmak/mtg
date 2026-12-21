import { cardManaValue, printedCardTypes } from '@mtg/dsl';
import { objectFilter, type ContinuousEffect } from '../continuous';
import { applyDamage, gainLife } from '../damage';
import { sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { continuousEffectId } from '../ids';
import { controllerOf, hasCardType, powerOf, toughnessOf } from '../layers';
import { shuffle } from '../rng';
import { emit, updatePlayer, withState } from '../trace';
import {
  creaturesControlledBy,
  createToken,
  drawCards,
  millCards,
  moveObject,
  putOnLibrary,
  tryObject,
  untapObject,
} from '../zones';

/** Rows for `EFFECT_EXECUTION`. */
export const gtcGeneralEffectsExecution = {
  setTeamBasePtUntilEndOfTurn: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const p = Math.max(0, ctx.number(effect.power));
      const t = Math.max(0, ctx.number(effect.toughness));
      const controlled = creaturesControlledBy(ctx.trace.state, ctx.controller).map((c) => c.oid);
      if (controlled.length === 0) return ctx.trace;
      const id = continuousEffectId(ctx.trace.state.nextId);
      const ce: ContinuousEffect = {
        id,
        kind: 'ptSet',
        layer: '7b',
        affects: objectFilter({ oids: controlled }),
        power: p,
        toughness: t,
        duration: 'endOfTurn',
        timestamp: ctx.trace.state.nextId,
        sourceOid: ctx.sourceOid,
        enabledWhile: null,
      };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: ctx.trace.state.nextId + 1,
        continuous: [...ctx.trace.state.continuous, ce],
      });
    },
  },
  returnCreaturesWithManaValue: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const targetMv = Math.max(0, ctx.number(effect.manaValue));
      const gy = [...ctx.trace.state.players[ctx.controller].graveyard];
      let current = ctx.trace;
      for (const oid of gy) {
        const obj = tryObject(current.state, oid);
        if (
          obj?.zone === 'graveyard' &&
          !obj.token &&
          printedCardTypes(obj.card).includes('creature') &&
          cardManaValue(obj.card) === targetMv
        ) {
          current = moveObject(current, oid, 'battlefield', { controller: ctx.controller });
        }
      }
      return current;
    },
  },
  createDynamicPtToken: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let x = 0;
      if (effect.ptSource === 'greatestPowerAmongControlledCreatures') {
        for (const c of creaturesControlledBy(ctx.trace.state, ctx.controller)) {
          x = Math.max(x, powerOf(ctx.trace.state, c.oid));
        }
      } else if (effect.ptSource === 'counteredSpellManaValue') {
        for (let i = ctx.trace.events.length - 1; i >= ctx.since; i -= 1) {
          const ev = ctx.trace.events[i];
          if (ev?.type === 'spellCountered') {
            const obj = tryObject(ctx.trace.state, ev.oid);
            if (obj !== undefined) x = cardManaValue(obj.card);
            break;
          }
        }
      } else if (effect.ptSource === 'paidCountersRemoved') {
        x = Math.max(0, ctx.x ?? 0);
      }
      return createToken(ctx.trace, ctx.controller, {
        name: effect.subtype,
        power: x,
        toughness: x,
        colors: [...effect.colors],
        subtypes: [effect.subtype],
        keywords: [],
      });
    },
  },
  turnLifeAndPreventionLock: {
    recheck: 'untargeted',
    apply: (_effect, ctx) =>
      withState(ctx.trace, {
        ...ctx.trace.state,
        turn: {
          ...ctx.trace.state.turn,
          playersCantGainLifeThisTurn: true,
          damageCantBePreventedThisTurn: true,
        },
      }),
  },
  preventCombatDamageByCreaturesWithoutCounter: {
    recheck: 'untargeted',
    apply: (effect, ctx) =>
      withState(ctx.trace, {
        ...ctx.trace.state,
        turn: {
          ...ctx.trace.state.turn,
          preventCombatDamageWithoutCounterThisTurn: effect.counter,
        },
      }),
  },
  returnPermanentAndOwnerDiscards: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : null;
      if (targetOid === null) return ctx.trace;
      const obj = tryObject(ctx.trace.state, targetOid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const owner = obj.owner;
      let current = moveObject(ctx.trace, targetOid, 'hand');
      const hand = current.state.players[owner].hand;
      if (hand.length > 0) {
        current = moveObject(current, hand[hand.length - 1]!, 'graveyard');
      }
      return current;
    },
  },
  gainLifeEqualToTargetPowerPlusToughness: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : null;
      if (targetOid === null) return ctx.trace;
      const amount = Math.max(
        0,
        powerOf(ctx.trace.state, targetOid) + toughnessOf(ctx.trace.state, targetOid),
      );
      return gainLife(ctx.trace, ctx.controller, amount, false);
    },
  },
  sacrificeMultipleTypesAndDamage: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : null;
      if (targetPlayer === null) return ctx.trace;
      let current = ctx.trace;
      for (const cardType of effect.cardTypes) {
        const candidate = current.state.battlefield.find(
          (oid) =>
            controllerOf(current.state, oid) === targetPlayer && hasCardType(current.state, oid, cardType),
        );
        if (candidate !== undefined) {
          current = sacrificePermanent(current, candidate, targetPlayer);
        }
      }
      return applyDamage(current, [
        {
          sourceOid: ctx.sourceOid,
          controller: ctx.controller,
          recipient: { kind: 'player', player: targetPlayer },
          amount: effect.damage,
          deathtouch: false,
          lifelink: false,
          combat: false,
          preventable: true,
          ...(ctx.sourceCard === undefined ? {} : { sourceCard: ctx.sourceCard }),
        },
      ]);
    },
  },
  millAndDrawPerMatching: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : null;
      if (targetPlayer === null) return ctx.trace;
      const startIndex = ctx.trace.events.length;
      const milled = millCards(ctx.trace, targetPlayer, effect.millCount);
      let matched = 0;
      for (let i = startIndex; i < milled.events.length; i += 1) {
        const ev = milled.events[i];
        if (ev?.type === 'zoneChanged' && ev.to === 'graveyard') {
          const obj = tryObject(milled.state, ev.oid);
          if (obj !== undefined && printedCardTypes(obj.card).includes(effect.matchCardType)) {
            matched += 1;
          }
        }
      }
      return matched > 0 ? drawCards(milled, ctx.controller, matched) : milled;
    },
  },
  forceBlockUntapOthersCantBlock: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : null;
      if (targetOid === null) return ctx.trace;
      const defender = controllerOf(ctx.trace.state, targetOid);
      const untapped = untapObject(ctx.trace, targetOid);
      const otherCreatures = creaturesControlledBy(untapped.state, defender).filter(
        (c) => c.oid !== targetOid,
      );
      const rules = [
        ...untapped.state.turnCombatRules,
        { subject: targetOid, rule: 'blocksThisTurnIfAble' as const, sourceOid: ctx.sourceOid },
        ...otherCreatures.map((c) => ({
          subject: c.oid,
          rule: 'cantBlockThisTurn' as const,
          sourceOid: ctx.sourceOid,
        })),
      ];
      return withState(untapped, { ...untapped.state, turnCombatRules: rules });
    },
  },
  gainControlOfAllPermanentsYouOwn: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const ownedElsewhere = ctx.trace.state.battlefield.filter((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        return obj?.owner === ctx.controller && controllerOf(ctx.trace.state, oid) !== ctx.controller;
      });
      if (ownedElsewhere.length === 0) return ctx.trace;
      let nextId = ctx.trace.state.nextId;
      const added: ContinuousEffect[] = ownedElsewhere.map((oid) => {
        const id = continuousEffectId(nextId);
        const ce: ContinuousEffect = {
          id,
          kind: 'control',
          layer: '2',
          affects: objectFilter({ oids: [oid] }),
          controller: ctx.controller,
          duration: 'permanent',
          timestamp: nextId,
          sourceOid: ctx.sourceOid,
          enabledWhile: null,
        };
        nextId += 1;
        return ce;
      });
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId,
        continuous: [...ctx.trace.state.continuous, ...added],
      });
    },
  },
  exileSelfReturnAtNextUpkeepWithHaste: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const sourceObj = tryObject(ctx.trace.state, ctx.sourceOid);
      if (sourceObj?.zone !== 'battlefield') return ctx.trace;
      const sourceCard = ctx.delayedSourceCard ?? ctx.sourceCard ?? sourceObj.card;
      const moved = moveObject(ctx.trace, ctx.sourceOid, 'exile');
      const exiled = tryObject(moved.state, ctx.sourceOid);
      if (exiled?.zone !== 'exile') return moved;
      const delayed = {
        id: moved.state.nextId,
        sourceOid: ctx.sourceOid,
        sourceCard,
        sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
        controller: ctx.controller,
        targetOid: ctx.sourceOid,
        targetIncarnation: exiled.incarnation ?? 0,
        dueTurn: moved.state.turn.number + 1,
        from: 'exile' as const,
        destination: 'battlefield' as const,
        tapped: false as const,
        under: 'owner' as const,
        when: 'nextControllerUpkeep' as const,
        grantHaste: true as const,
      };
      return emit(
        withState(moved, {
          ...moved.state,
          nextId: moved.state.nextId + 1,
          delayedZoneChanges: [...(moved.state.delayedZoneChanges ?? []), delayed],
        }),
        {
          type: 'delayedZoneChangeScheduled',
          id: delayed.id,
          source: delayed.sourceOid,
          target: delayed.targetOid,
          targetIncarnation: delayed.targetIncarnation,
          dueTurn: delayed.dueTurn,
        },
      );
    },
  },
  shuffleSelfAndTargetGraveyardCards: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const owner = ctx.controller;
      const gyCards = current.state.players[owner].graveyard.slice(0, effect.upTo);
      for (const oid of gyCards) {
        current = putOnLibrary(current, oid, 'bottom');
      }
      const spellObj = tryObject(current.state, ctx.sourceOid);
      if (spellObj !== undefined && !spellObj.token && spellObj.zone === 'stack') {
        current = putOnLibrary(current, ctx.sourceOid, 'bottom');
      }
      const [shuffled, rng] = shuffle(current.state.players[owner].library, current.state.rng);
      return emit(
        withState(
          current,
          updatePlayer({ ...current.state, rng }, owner, (seat) => ({ ...seat, library: shuffled })),
        ),
        { type: 'libraryShuffled', player: owner, cards: shuffled.length },
      );
    },
  },
  pumpSelfPerBlockedCreature: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const sourceObj = tryObject(ctx.trace.state, ctx.sourceOid);
      if (sourceObj?.zone !== 'battlefield') return ctx.trace;
      const blockedCount = ctx.trace.state.combat.blocks.filter((b) =>
        b.blockers.includes(ctx.sourceOid),
      ).length;
      if (blockedCount <= 0) return ctx.trace;
      const id = continuousEffectId(ctx.trace.state.nextId);
      const ce: ContinuousEffect = {
        id,
        kind: 'ptMod',
        layer: '7c',
        affects: objectFilter({ oids: [ctx.sourceOid] }),
        power: effect.powerPer * blockedCount,
        toughness: effect.toughnessPer * blockedCount,
        duration: 'endOfTurn',
        timestamp: ctx.trace.state.nextId,
        sourceOid: ctx.sourceOid,
        enabledWhile: null,
      };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: ctx.trace.state.nextId + 1,
        continuous: [...ctx.trace.state.continuous, ce],
      });
    },
  },
  creaturesYouControlEnterWithAdditionalCounterThisTurn: {
    recheck: 'untargeted',
    apply: (effect, ctx) =>
      withState(ctx.trace, {
        ...ctx.trace.state,
        turn: {
          ...ctx.trace.state.turn,
          additionalEntryCountersThisTurn: [
            ...(ctx.trace.state.turn.additionalEntryCountersThisTurn ?? []),
            { controller: ctx.controller, counter: effect.counter, count: effect.count },
          ],
        },
      }),
  },
} satisfies {
  readonly setTeamBasePtUntilEndOfTurn: EffectExecution<'setTeamBasePtUntilEndOfTurn'>;
  readonly returnCreaturesWithManaValue: EffectExecution<'returnCreaturesWithManaValue'>;
  readonly createDynamicPtToken: EffectExecution<'createDynamicPtToken'>;
  readonly turnLifeAndPreventionLock: EffectExecution<'turnLifeAndPreventionLock'>;
  readonly preventCombatDamageByCreaturesWithoutCounter: EffectExecution<'preventCombatDamageByCreaturesWithoutCounter'>;
  readonly returnPermanentAndOwnerDiscards: EffectExecution<'returnPermanentAndOwnerDiscards'>;
  readonly gainLifeEqualToTargetPowerPlusToughness: EffectExecution<'gainLifeEqualToTargetPowerPlusToughness'>;
  readonly sacrificeMultipleTypesAndDamage: EffectExecution<'sacrificeMultipleTypesAndDamage'>;
  readonly millAndDrawPerMatching: EffectExecution<'millAndDrawPerMatching'>;
  readonly forceBlockUntapOthersCantBlock: EffectExecution<'forceBlockUntapOthersCantBlock'>;
  readonly gainControlOfAllPermanentsYouOwn: EffectExecution<'gainControlOfAllPermanentsYouOwn'>;
  readonly exileSelfReturnAtNextUpkeepWithHaste: EffectExecution<'exileSelfReturnAtNextUpkeepWithHaste'>;
  readonly shuffleSelfAndTargetGraveyardCards: EffectExecution<'shuffleSelfAndTargetGraveyardCards'>;
  readonly pumpSelfPerBlockedCreature: EffectExecution<'pumpSelfPerBlockedCreature'>;
  readonly creaturesYouControlEnterWithAdditionalCounterThisTurn: EffectExecution<'creaturesYouControlEnterWithAdditionalCounterThisTurn'>;
};
