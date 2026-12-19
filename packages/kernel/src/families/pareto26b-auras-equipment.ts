/**
 * Pareto 26B kernel execution for Auras, Equipment, and Enchant-Player Curses.
 */
import { STANDARD_GOLD_TOKEN, type CardKind, type TokenSpec } from '@mtg/dsl';
import { attachAuraTo, attachEquipmentByEffect, isLegalAuraEntryHost } from '../attach';
import { counterCount, onlyObject, type AbilityChangeEffect, type ControlEffect } from '../continuous';
import { placeCounters } from '../counters';
import { applyDamage, gainLife, type DamageInstance, type DamageRecipient } from '../damage';
import { sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { continuousEffectId, opponentOf, preventionEffectId, type ObjectId, type PlayerId } from '../ids';
import {
  controllerOf,
  copiableValuesOf,
  hasCardType,
  hasKeyword,
  hasKeywordAbility,
  powerOf,
} from '../layers';
import { loseLife } from '../life';
import { canPay, executePayment, planPayment } from '../mana';
import { lookupObject } from '../object-table';
import type { ReplacementEffect } from '../replacement-effects';
import { discardFromHand } from '../scry';
import type { DelayedZoneChange, GameState } from '../state';
import { playerOf, withState } from '../trace';
import {
  createCopiedToken,
  createToken,
  drawCards,
  millCards,
  moveObject,
  tapObject,
  tryObject,
  untapObject,
} from '../zones';

const ZOMBIE_22_TOKEN: TokenSpec = {
  name: 'Zombie',
  colors: ['B'],
  subtypes: ['Zombie'],
  power: 2,
  toughness: 2,
  keywords: [],
};

const TAPPED_ZOMBIE_22_TOKEN: TokenSpec = {
  ...ZOMBIE_22_TOKEN,
  entersTapped: true,
};

/** CR 702.147a: Decayed — can't block; when it attacks, sacrifice it at end of combat. */
const DECAYED_ZOMBIE_22_TOKEN: TokenSpec = {
  name: 'Zombie',
  colors: ['B'],
  subtypes: ['Zombie'],
  power: 2,
  toughness: 2,
  keywords: [],
  abilities: [
    { kind: 'static', scope: 'self', subtype: null, modification: { kind: 'cantBlock' } },
    {
      kind: 'triggered',
      condition: 'selfAttacks',
      effects: [{ kind: 'sacrificeSelf', target: { kind: 'selfPermanent' } }],
    },
  ],
};

function makeProfileTokenSpec(profile: {
  readonly power: number;
  readonly toughness: number;
  readonly colors: readonly ('W' | 'U' | 'B' | 'R' | 'G')[];
  readonly subtypes: readonly string[];
  readonly keywords: readonly (
    | 'flying'
    | 'firstStrike'
    | 'deathtouch'
    | 'trample'
    | 'vigilance'
    | 'lifelink'
    | 'reach'
    | 'haste'
    | 'menace'
  )[];
  readonly changeling?: true | undefined;
}): TokenSpec {
  return {
    name: profile.subtypes.join(' '),
    colors: [...profile.colors],
    subtypes: [...profile.subtypes],
    power: profile.power,
    toughness: profile.toughness,
    keywords: [...profile.keywords],
    ...(profile.changeling === true ? { keywordAbilities: [{ kind: 'changeling' as const }] } : {}),
  };
}

function chooseSmallestMatchingPermanent(
  state: GameState,
  player: PlayerId,
  cardTypes: readonly CardKind[],
  excludeLands = false,
): ObjectId | undefined {
  const candidates = state.battlefield.filter((oid) => {
    if (controllerOf(state, oid) !== player) return false;
    if (excludeLands && hasCardType(state, oid, 'land')) return false;
    if (cardTypes.length === 0) return true;
    return cardTypes.some((t) => hasCardType(state, oid, t));
  });
  if (candidates.length === 0) return undefined;
  return candidates.sort((a, b) => {
    const pa = powerOf(state, a) ?? 0;
    const pb = powerOf(state, b) ?? 0;
    return pa - pb || a.localeCompare(b);
  })[0];
}

function addDelayedReturn(state: GameState, record: DelayedZoneChange): GameState {
  return {
    ...state,
    nextId: state.nextId + 1,
    delayedZoneChanges: [...(state.delayedZoneChanges ?? []), record],
  };
}

function makeDamageInstance(
  state: GameState,
  sourceOid: ObjectId,
  recipient: DamageRecipient,
  amount: number,
): DamageInstance {
  const source = tryObject(state, sourceOid);
  const onField = source?.zone === 'battlefield';
  return {
    sourceOid,
    ...(source === undefined ? {} : { sourceIncarnation: source.incarnation ?? 0 }),
    controller: onField
      ? controllerOf(state, sourceOid)
      : (source?.lastKnownController ?? source?.controller ?? 0),
    recipient,
    amount,
    deathtouch: onField ? hasKeyword(state, sourceOid, 'deathtouch') : false,
    lifelink: onField ? hasKeyword(state, sourceOid, 'lifelink') : false,
    ...(onField && hasKeywordAbility(state, sourceOid, 'infect') ? { infect: true as const } : {}),
    combat: false,
    preventable: true,
  };
}

export const pareto26bAurasEquipmentKernel = {
  redirectControllerAndPermanentsDamageToEnchantedThisTurn: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const aura = tryObject(ctx.trace.state, ctx.sourceOid);
      const host = aura?.attachedTo;
      if (host === undefined || !ctx.trace.state.battlefield.includes(host)) return ctx.trace;
      const state = ctx.trace.state;
      const shield: ReplacementEffect = {
        id: preventionEffectId(state.nextId),
        sourceOid: ctx.sourceOid,
        controller: ctx.controller,
        timestamp: state.nextId,
        duration: 'endOfTurn',
        selfReplacement: false,
        trigger: {
          kind: 'damage',
          toPlayer: null,
          toPermanent: null,
          toController: ctx.controller,
          toPermanentCardType: null,
          fromSource: null,
          fromSpellSource: null,
          combatOnly: false,
        },
        modification: { kind: 'redirectDamage', to: { kind: 'permanent', oid: host } },
      };
      return withState(ctx.trace, {
        ...state,
        nextId: state.nextId + 1,
        replacements: [...state.replacements, shield],
      });
    },
  },

  putCountersEqualToLifeGainedOnSelf: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const amount = ctx.triggeringDamageAmount ?? 0;
      if (amount <= 0) return ctx.trace;
      const self = tryObject(ctx.trace.state, ctx.sourceOid);
      if (self === undefined || self.zone !== 'battlefield') return ctx.trace;
      return placeCounters(ctx.trace, ctx.sourceOid, 'plusOnePlusOne', amount, ctx.controller);
    },
  },

  createTokenAndAttachSelf: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      if (effect.payMana !== undefined) {
        if (!canPay(current.state, ctx.controller, effect.payMana)) return current;
        const plan = planPayment(current.state, ctx.controller, effect.payMana);
        if (plan === null) return current;
        current = executePayment(current, ctx.controller, effect.payMana, plan);
      }
      const before = new Set(current.state.battlefield);
      current = createToken(current, ctx.controller, makeProfileTokenSpec(effect.token));
      const created = current.state.battlefield.find((oid) => !before.has(oid));
      if (created === undefined) return current;
      return attachEquipmentByEffect(current, ctx.sourceOid, created);
    },
  },

  attachSelfToTriggeringCreature: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const creatureOid = ctx.triggeringCreature;
      if (creatureOid === undefined || !ctx.trace.state.battlefield.includes(creatureOid)) {
        return ctx.trace;
      }
      let current = ctx.trace;
      if (effect.fromGraveyard === true) {
        const selfObj = tryObject(current.state, ctx.sourceOid);
        if (selfObj === undefined || selfObj.zone !== 'graveyard') return current;
        current = moveObject(current, ctx.sourceOid, 'battlefield', { controller: ctx.controller });
      }
      return attachEquipmentByEffect(current, ctx.sourceOid, creatureOid);
    },
  },

  attachTriggeringEquipmentToTargetCreature: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      if (ctx.target === null || ctx.target.kind !== 'permanent') return ctx.trace;
      const equipOid = ctx.triggeringCreature ?? ctx.sourceOid;
      return attachEquipmentByEffect(ctx.trace, equipOid, ctx.target.oid);
    },
  },

  sacrificeUnattachedHost: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const host = ctx.triggeringCreature;
      if (host === undefined || !ctx.trace.state.battlefield.includes(host)) return ctx.trace;
      return sacrificePermanent(ctx.trace, host, controllerOf(ctx.trace.state, host));
    },
  },

  enchantedPlayerSacrificeOrLoseLife: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const aura = tryObject(ctx.trace.state, ctx.sourceOid);
      const enchantedPlayer = aura?.attachedToPlayer ?? ctx.triggeringPlayer;
      if (enchantedPlayer === undefined) return ctx.trace;
      const victim = chooseSmallestMatchingPermanent(ctx.trace.state, enchantedPlayer, effect.cardTypes);
      if (victim !== undefined) {
        return sacrificePermanent(ctx.trace, victim, enchantedPlayer);
      }
      return loseLife(ctx.trace, enchantedPlayer, effect.lifeLoss);
    },
  },

  enchantedPlayerTorment: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const aura = tryObject(ctx.trace.state, ctx.sourceOid);
      const enchantedPlayer = aura?.attachedToPlayer ?? ctx.triggeringPlayer;
      if (enchantedPlayer === undefined) return ctx.trace;
      const player = playerOf(ctx.trace.state, enchantedPlayer);
      // Heuristic: if life is comfortably above loss, pay life unless hand has extra cards;
      // if low on life, discard a card or sacrifice a nonland permanent.
      if (player.life <= effect.lifeLoss + 3) {
        if (player.hand.length > 0) {
          return discardFromHand(ctx.trace, enchantedPlayer, [player.hand[0]!], null);
        }
        const nonland = chooseSmallestMatchingPermanent(ctx.trace.state, enchantedPlayer, [], true);
        if (nonland !== undefined) {
          return sacrificePermanent(ctx.trace, nonland, enchantedPlayer);
        }
      }
      return loseLife(ctx.trace, enchantedPlayer, effect.lifeLoss);
    },
  },

  millEnchantedPlayerForGraveyardThisTurn: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const aura = tryObject(ctx.trace.state, ctx.sourceOid);
      const enchantedPlayer = aura?.attachedToPlayer;
      if (enchantedPlayer === undefined) return ctx.trace;
      const count = ctx.trace.state.turn.cardsPutIntoGraveyardThisTurn?.[enchantedPlayer] ?? 0;
      if (count <= 0) return ctx.trace;
      return millCards(ctx.trace, enchantedPlayer, count);
    },
  },

  enchantedPlayerRevealUntilCreatureToYourBattlefield: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const aura = tryObject(ctx.trace.state, ctx.sourceOid);
      const enchantedPlayer = aura?.attachedToPlayer ?? ctx.triggeringPlayer;
      if (enchantedPlayer === undefined) return ctx.trace;
      const library = [...playerOf(ctx.trace.state, enchantedPlayer).library];
      let current = ctx.trace;
      let foundCreature: ObjectId | undefined;
      const rest: ObjectId[] = [];
      for (const oid of library) {
        const obj = tryObject(current.state, oid);
        if (obj !== undefined && obj.card.kind === 'creature') {
          foundCreature = oid;
          break;
        }
        rest.push(oid);
      }
      if (foundCreature !== undefined) {
        current = moveObject(current, foundCreature, 'battlefield', { controller: ctx.controller });
      }
      for (const oid of rest) {
        current = moveObject(current, oid, 'graveyard');
      }
      return current;
    },
  },

  curseAttackedSharedReward: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const attacker = ctx.triggeringPlayer;
      const beneficiaries: PlayerId[] = [ctx.controller];
      if (attacker !== undefined && attacker !== ctx.controller) {
        beneficiaries.push(attacker);
      }
      let current = ctx.trace;
      for (const p of beneficiaries) {
        switch (effect.reward) {
          case 'zombie22':
            current = createToken(current, p, ZOMBIE_22_TOKEN);
            break;
          case 'untapNonlands':
            for (const oid of current.state.battlefield) {
              if (controllerOf(current.state, oid) === p && !hasCardType(current.state, oid, 'land')) {
                current = untapObject(current, oid);
              }
            }
            break;
          case 'gainLife2':
            current = gainLife(current, p, 2, false);
            break;
          case 'draw1':
            current = drawCards(current, p, 1);
            break;
          case 'gold':
            current = createToken(current, p, STANDARD_GOLD_TOKEN);
            break;
        }
      }
      return current;
    },
  },

  curseAttackingPlayerMayAction: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const attacker = ctx.triggeringPlayer ?? ctx.controller;
      switch (effect.action) {
        case 'tappedZombie22':
          return createToken(ctx.trace, attacker, TAPPED_ZOMBIE_22_TOKEN);
        case 'discardToDraw': {
          const hand = playerOf(ctx.trace.state, attacker).hand;
          if (hand.length === 0) return ctx.trace;
          const afterDiscard = discardFromHand(ctx.trace, attacker, [hand[0]!], null);
          return drawCards(afterDiscard, attacker, 1);
        }
        case 'tapOrUntapTarget': {
          if (ctx.target === null || ctx.target.kind !== 'permanent') return ctx.trace;
          const obj = tryObject(ctx.trace.state, ctx.target.oid);
          if (obj === undefined || obj.zone !== 'battlefield') return ctx.trace;
          return obj.tapped ? untapObject(ctx.trace, ctx.target.oid) : tapObject(ctx.trace, ctx.target.oid);
        }
      }
    },
  },

  curseCreatureAttackedReward: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const creatureOid = ctx.triggeringCreature;
      if (creatureOid === undefined || !ctx.trace.state.battlefield.includes(creatureOid)) {
        return ctx.trace;
      }
      if (effect.reward === 'gainLife1') {
        return gainLife(ctx.trace, controllerOf(ctx.trace.state, creatureOid), 1, false);
      }
      return placeCounters(ctx.trace, creatureOid, 'plusOnePlusOne', 1, ctx.controller);
    },
  },

  cursePlayerLosesReward: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const obj = tryObject(ctx.trace.state, ctx.sourceOid);
      const count = obj === undefined ? 0 : counterCount(obj.counters, 'spite');
      if (count <= 0) return ctx.trace;
      const afterLife = gainLife(ctx.trace, ctx.controller, count, false);
      return drawCards(afterLife, ctx.controller, count);
    },
  },

  curseCreateDecayedZombie: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => createToken(ctx.trace, ctx.controller, DECAYED_ZOMBIE_22_TOKEN),
  },

  enchantedPlayerLosesLifeAndYouGainLife: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const aura = tryObject(ctx.trace.state, ctx.sourceOid);
      const enchantedPlayer = aura?.attachedToPlayer ?? ctx.triggeringPlayer;
      if (enchantedPlayer === undefined) return ctx.trace;
      const afterLoss = loseLife(ctx.trace, enchantedPlayer, effect.amount);
      return gainLife(afterLoss, ctx.controller, effect.amount, false);
    },
  },

  returnEnchantedCreatureToBattlefieldUnderYourControl: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const ref = ctx.enchantedGraveyardCard;
      if (ref === undefined) return ctx.trace;
      const obj = tryObject(ctx.trace.state, ref.oid);
      if (obj === undefined || obj.zone !== 'graveyard' || obj.incarnation !== ref.incarnation) {
        return ctx.trace;
      }
      return moveObject(ctx.trace, ref.oid, 'battlefield', { controller: ctx.controller });
    },
  },

  enchantedControllerLosesLifeEqualToHostToughness: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const toughness = ctx.referentToughness ?? 0;
      if (toughness <= 0) return ctx.trace;
      const victim = ctx.triggeringPlayer ?? opponentOf(ctx.controller);
      return loseLife(ctx.trace, victim, toughness);
    },
  },

  returnEnchantedCreatureAndAurasToHand: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const aura = tryObject(ctx.trace.state, ctx.sourceOid);
      const host = aura?.attachedTo;
      let current = ctx.trace;
      const aurasToBounce: ObjectId[] = [];
      if (host !== undefined) {
        if (effect.allAuras === true) {
          for (const oid of current.state.battlefield) {
            const o = lookupObject(current.state.objects, oid);
            if (o?.attachedTo === host && hasCardType(current.state, oid, 'enchantment')) {
              aurasToBounce.push(oid);
            }
          }
        } else if (current.state.battlefield.includes(ctx.sourceOid)) {
          aurasToBounce.push(ctx.sourceOid);
        }
        if (current.state.battlefield.includes(host)) {
          current = moveObject(current, host, 'hand');
        }
      }
      for (const oid of aurasToBounce) {
        if (current.state.battlefield.includes(oid)) {
          current = moveObject(current, oid, 'hand');
        }
      }
      return current;
    },
  },

  createTokenCopyOfAttachmentOrHost: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      const subjectOid = effect.subject === 'selfEquipment' ? ctx.sourceOid : source?.attachedTo;
      if (subjectOid === undefined || !ctx.trace.state.battlefield.includes(subjectOid)) {
        return ctx.trace;
      }
      const card = copiableValuesOf(ctx.trace.state, subjectOid);
      return createCopiedToken(ctx.trace, ctx.controller, card);
    },
  },

  createTokensEqualToCombatDamage: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const count = ctx.triggeringDamageAmount ?? 0;
      if (count <= 0) return ctx.trace;
      const spec = makeProfileTokenSpec(effect.token);
      let current = ctx.trace;
      for (let i = 0; i < count; i += 1) {
        current = createToken(current, ctx.controller, spec);
      }
      return current;
    },
  },

  equippedCreatureDealsPowerDamageToTarget: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      if (ctx.target === null) return ctx.trace;
      const eq = tryObject(ctx.trace.state, ctx.sourceOid);
      const host = eq?.attachedTo;
      if (host === undefined || !ctx.trace.state.battlefield.includes(host)) return ctx.trace;
      const amount = powerOf(ctx.trace.state, host) ?? 0;
      if (amount <= 0) return ctx.trace;
      const recipient: DamageRecipient =
        ctx.target.kind === 'player'
          ? { kind: 'player', player: ctx.target.player }
          : { kind: 'permanent', oid: ctx.target.oid };
      return applyDamage(ctx.trace, [makeDamageInstance(ctx.trace.state, host, recipient, amount)]);
    },
  },

  exileHostAndAurasUntilEndStep: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const aura = tryObject(ctx.trace.state, ctx.sourceOid);
      const host = aura?.attachedTo;
      if (host === undefined || !ctx.trace.state.battlefield.includes(host)) return ctx.trace;
      const attachedAuras = ctx.trace.state.battlefield.filter((oid) => {
        const obj = lookupObject(ctx.trace.state.objects, oid);
        return obj?.attachedTo === host && hasCardType(ctx.trace.state, oid, 'enchantment');
      });
      const sourceCard = ctx.delayedSourceCard ?? copiableValuesOf(ctx.trace.state, ctx.sourceOid);
      let current = moveObject(ctx.trace, host, 'exile');
      const hostAfter = tryObject(current.state, host);
      if (hostAfter !== undefined && hostAfter.zone === 'exile') {
        current = withState(
          current,
          addDelayedReturn(current.state, {
            id: current.state.nextId,
            sourceOid: ctx.sourceOid,
            sourceCard,
            sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
            controller: hostAfter.owner,
            targetOid: host,
            targetIncarnation: hostAfter.incarnation ?? 0,
            dueTurn: current.state.turn.number,
            from: 'exile',
            destination: 'battlefield',
            tapped: false,
            under: 'owner',
          }),
        );
      }
      for (const aOid of attachedAuras) {
        if (!current.state.battlefield.includes(aOid)) continue;
        current = moveObject(current, aOid, 'exile');
        const aAfter = tryObject(current.state, aOid);
        if (aAfter !== undefined && aAfter.zone === 'exile') {
          current = withState(
            current,
            addDelayedReturn(current.state, {
              id: current.state.nextId,
              sourceOid: ctx.sourceOid,
              sourceCard,
              sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
              controller: aAfter.owner,
              targetOid: aOid,
              targetIncarnation: aAfter.incarnation ?? 0,
              dueTurn: current.state.turn.number,
              from: 'exile',
              destination: 'battlefield',
              tapped: false,
              under: 'owner',
            }),
          );
        }
      }
      return current;
    },
  },

  returnAuraToBattlefieldAtNextEndStep: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const obj = tryObject(ctx.trace.state, ctx.sourceOid);
      if (obj === undefined || obj.zone !== 'graveyard') return ctx.trace;
      // Return to battlefield at next end step (attached to a legal host if any).
      const legalHost = ctx.trace.state.battlefield.find((oid) =>
        isLegalAuraEntryHost(ctx.trace.state, obj.card, oid, obj.owner),
      );
      if (legalHost === undefined) return ctx.trace;
      const moved = moveObject(ctx.trace, ctx.sourceOid, 'battlefield', { controller: obj.owner });
      return attachAuraTo(moved, ctx.sourceOid, legalHost);
    },
  },

  sacrificeSelfOrReturnLand: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const land = ctx.trace.state.battlefield.find(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === ctx.controller && hasCardType(ctx.trace.state, oid, 'land'),
      );
      if (land !== undefined) {
        return moveObject(ctx.trace, land, 'hand');
      }
      if (!ctx.trace.state.battlefield.includes(ctx.sourceOid)) return ctx.trace;
      return sacrificePermanent(ctx.trace, ctx.sourceOid, ctx.controller);
    },
  },

  enchantedCreatureAttacksThisTurnIfAble: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const host = tryObject(ctx.trace.state, ctx.sourceOid)?.attachedTo;
      if (host === undefined || !ctx.trace.state.battlefield.includes(host)) return ctx.trace;
      return withState(ctx.trace, {
        ...ctx.trace.state,
        turnCombatRules: [
          ...ctx.trace.state.turnCombatRules,
          { rule: 'attacksThisTurnIfAble', sourceOid: ctx.sourceOid, subject: host },
        ],
      });
    },
  },

  gainControlAndUntapEnchantedUntilEndOfTurn: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const host = tryObject(ctx.trace.state, ctx.sourceOid)?.attachedTo;
      if (host === undefined || !ctx.trace.state.battlefield.includes(host)) return ctx.trace;
      let counter = ctx.trace.state.nextId;
      const controlEffect: ControlEffect = {
        id: continuousEffectId(counter),
        timestamp: counter,
        sourceOid: ctx.sourceOid,
        duration: 'endOfTurn',
        affects: onlyObject(host),
        enabledWhile: null,
        kind: 'control',
        layer: '2',
        controller: ctx.controller,
      };
      counter += 1;
      const hasteEffect: AbilityChangeEffect = {
        id: continuousEffectId(counter),
        timestamp: counter,
        sourceOid: ctx.sourceOid,
        duration: 'endOfTurn',
        affects: onlyObject(host),
        enabledWhile: null,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: ['haste'],
        addKeywordAbilities: [],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
      };
      counter += 1;
      const withEffects = withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: counter,
        continuous: [...ctx.trace.state.continuous, controlEffect, hasteEffect],
      });
      return untapObject(withEffects, host);
    },
  },

  enchantedPlayerDrawsAdditionalCards: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const aura = tryObject(ctx.trace.state, ctx.sourceOid);
      const enchantedPlayer = aura?.attachedToPlayer ?? ctx.triggeringPlayer;
      if (enchantedPlayer === undefined) return ctx.trace;
      return drawCards(ctx.trace, enchantedPlayer, effect.count);
    },
  },

  enchantedPlayerDiscardsHand: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const aura = tryObject(ctx.trace.state, ctx.sourceOid);
      const enchantedPlayer = aura?.attachedToPlayer ?? ctx.triggeringPlayer;
      if (enchantedPlayer === undefined) return ctx.trace;
      const hand = [...playerOf(ctx.trace.state, enchantedPlayer).hand];
      if (hand.length === 0) return ctx.trace;
      return discardFromHand(ctx.trace, enchantedPlayer, hand, null);
    },
  },

  exileDyingHostAndCreateToken: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const dying = ctx.triggeringCreature;
      if (dying !== undefined) {
        const obj = tryObject(current.state, dying);
        if (obj !== undefined && obj.zone === 'graveyard') {
          current = moveObject(current, dying, 'exile');
        }
      }
      return createToken(current, ctx.controller, makeProfileTokenSpec(effect.token));
    },
  },

  dealDamageToEnchantedPlayer: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const aura = tryObject(ctx.trace.state, ctx.sourceOid);
      const enchantedPlayer = aura?.attachedToPlayer ?? ctx.triggeringPlayer;
      if (enchantedPlayer === undefined) return ctx.trace;
      return applyDamage(ctx.trace, [
        makeDamageInstance(
          ctx.trace.state,
          ctx.sourceOid,
          { kind: 'player', player: enchantedPlayer },
          effect.amount,
        ),
      ]);
    },
  },
} satisfies {
  readonly redirectControllerAndPermanentsDamageToEnchantedThisTurn: EffectExecution<'redirectControllerAndPermanentsDamageToEnchantedThisTurn'>;
  readonly putCountersEqualToLifeGainedOnSelf: EffectExecution<'putCountersEqualToLifeGainedOnSelf'>;
  readonly createTokenAndAttachSelf: EffectExecution<'createTokenAndAttachSelf'>;
  readonly attachSelfToTriggeringCreature: EffectExecution<'attachSelfToTriggeringCreature'>;
  readonly attachTriggeringEquipmentToTargetCreature: EffectExecution<'attachTriggeringEquipmentToTargetCreature'>;
  readonly sacrificeUnattachedHost: EffectExecution<'sacrificeUnattachedHost'>;
  readonly enchantedPlayerSacrificeOrLoseLife: EffectExecution<'enchantedPlayerSacrificeOrLoseLife'>;
  readonly enchantedPlayerTorment: EffectExecution<'enchantedPlayerTorment'>;
  readonly millEnchantedPlayerForGraveyardThisTurn: EffectExecution<'millEnchantedPlayerForGraveyardThisTurn'>;
  readonly enchantedPlayerRevealUntilCreatureToYourBattlefield: EffectExecution<'enchantedPlayerRevealUntilCreatureToYourBattlefield'>;
  readonly curseAttackedSharedReward: EffectExecution<'curseAttackedSharedReward'>;
  readonly curseAttackingPlayerMayAction: EffectExecution<'curseAttackingPlayerMayAction'>;
  readonly curseCreatureAttackedReward: EffectExecution<'curseCreatureAttackedReward'>;
  readonly cursePlayerLosesReward: EffectExecution<'cursePlayerLosesReward'>;
  readonly curseCreateDecayedZombie: EffectExecution<'curseCreateDecayedZombie'>;
  readonly enchantedPlayerLosesLifeAndYouGainLife: EffectExecution<'enchantedPlayerLosesLifeAndYouGainLife'>;
  readonly returnEnchantedCreatureToBattlefieldUnderYourControl: EffectExecution<'returnEnchantedCreatureToBattlefieldUnderYourControl'>;
  readonly enchantedControllerLosesLifeEqualToHostToughness: EffectExecution<'enchantedControllerLosesLifeEqualToHostToughness'>;
  readonly returnEnchantedCreatureAndAurasToHand: EffectExecution<'returnEnchantedCreatureAndAurasToHand'>;
  readonly createTokenCopyOfAttachmentOrHost: EffectExecution<'createTokenCopyOfAttachmentOrHost'>;
  readonly createTokensEqualToCombatDamage: EffectExecution<'createTokensEqualToCombatDamage'>;
  readonly equippedCreatureDealsPowerDamageToTarget: EffectExecution<'equippedCreatureDealsPowerDamageToTarget'>;
  readonly exileHostAndAurasUntilEndStep: EffectExecution<'exileHostAndAurasUntilEndStep'>;
  readonly returnAuraToBattlefieldAtNextEndStep: EffectExecution<'returnAuraToBattlefieldAtNextEndStep'>;
  readonly sacrificeSelfOrReturnLand: EffectExecution<'sacrificeSelfOrReturnLand'>;
  readonly enchantedCreatureAttacksThisTurnIfAble: EffectExecution<'enchantedCreatureAttacksThisTurnIfAble'>;
  readonly gainControlAndUntapEnchantedUntilEndOfTurn: EffectExecution<'gainControlAndUntapEnchantedUntilEndOfTurn'>;
  readonly enchantedPlayerDrawsAdditionalCards: EffectExecution<'enchantedPlayerDrawsAdditionalCards'>;
  readonly enchantedPlayerDiscardsHand: EffectExecution<'enchantedPlayerDiscardsHand'>;
  readonly exileDyingHostAndCreateToken: EffectExecution<'exileDyingHostAndCreateToken'>;
  readonly dealDamageToEnchantedPlayer: EffectExecution<'dealDamageToEnchantedPlayer'>;
};
