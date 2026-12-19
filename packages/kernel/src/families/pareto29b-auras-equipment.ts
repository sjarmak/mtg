/**
 * Pareto 29B kernel execution for remaining Auras & Equipment:
 * One with the Kami, Dragon Fangs cycle, Junk Jet, Atomic Microsizer,
 * Umbra armor Auras, Reconfigure Equipment, Living weapon, For Mirrodin!,
 * Job select, attach-on-ETB Equipment, and general Aura/Equipment patterns.
 */
import {
  cardManaValue,
  isAuraCard,
  isGrantableKeywordAbilityKind,
  printedCardTypes,
  STANDARD_CLUE_TOKEN,
  STANDARD_FOOD_TOKEN,
  STANDARD_TREASURE_TOKEN,
  type Color,
  type GrantableKeyword,
  type Keyword,
  type TokenSpec,
} from '@mtg/dsl';
import {
  attachAuraTo,
  attachEquipmentByEffect,
  attachedSources,
  isLegalAuraEntryHost,
  isModifiedPermanent,
  unattach,
} from '../attach';
import {
  onlyObject,
  type AbilityChangeEffect,
  type CopyEffect,
  type PtModEffect,
  type PtSetEffect,
} from '../continuous';
import { placeCounters } from '../counters';
import { applyDamage, gainLife, type DamageInstance, type DamageRecipient } from '../damage';
import { createRegenerationShield, destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { continuousEffectId, opponentOf, preventionEffectId, type ObjectId, type PlayerId } from '../ids';
import {
  characteristicsOf,
  controllerOf,
  copiableValuesOf,
  hasCardType,
  hasKeyword,
  hasKeywordAbility,
  hasSubtype,
  isCreatureObject,
  powerOf,
  toughnessOf,
} from '../layers';
import { loseLife } from '../life';
import { addManaToPool } from '../mana';
import { lookupObject } from '../object-table';
import { givePlayerCounters } from '../player-counters';
import type { ReplacementEffect } from '../replacement-effects';
import { discardFromHand } from '../scry';
import type { GameState } from '../state';
import { putAttackingTokens } from '../token-attacking';
import { playerOf, putObject, withState } from '../trace';
import {
  createCopiedToken,
  createToken,
  drawCards,
  moveObject,
  tapObject,
  tryObject,
  untapObject,
} from '../zones';

const SPIRIT_11_TOKEN: TokenSpec = {
  name: 'Spirit',
  colors: [],
  subtypes: ['Spirit'],
  power: 1,
  toughness: 1,
  keywords: [],
};

function makeToken29b(spec: {
  readonly power: number;
  readonly toughness: number;
  readonly colors: readonly Color[];
  readonly subtypes: readonly string[];
  readonly keywords: readonly Keyword[];
  readonly artifact?: true | undefined;
}): TokenSpec {
  return {
    name: spec.subtypes.join(' '),
    colors: [...spec.colors],
    subtypes: [...spec.subtypes],
    power: spec.power,
    toughness: spec.toughness,
    keywords: [...spec.keywords],
    ...(spec.artifact === true ? { artifact: true as const } : {}),
  };
}

function makeDamageInstance29b(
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
    ...(onField && hasKeywordAbility(state, sourceOid, 'wither') ? { wither: true as const } : {}),
    combat: false,
    preventable: true,
  };
}

function resolveHostOid(
  state: GameState,
  sourceOid: ObjectId,
  triggeringCreature?: ObjectId,
): ObjectId | undefined {
  const src = tryObject(state, sourceOid);
  if (src?.attachedTo !== undefined) return src.attachedTo;
  return triggeringCreature;
}

function proliferateSimple(
  trace: Parameters<EffectExecution<'tapAndModifyEnchantedHost'>['apply']>[1]['trace'],
  controller: PlayerId,
) {
  let current = trace;
  for (const oid of current.state.battlefield) {
    const obj = lookupObject(current.state.objects, oid);
    if (obj === undefined || obj.counters === undefined) continue;
    const isOurs = controllerOf(current.state, oid) === controller;
    for (const [kind, count] of Object.entries(obj.counters)) {
      if ((count ?? 0) <= 0) continue;
      if (isOurs && kind === 'plusOnePlusOne') {
        current = placeCounters(current, oid, 'plusOnePlusOne', 1, controller);
      } else if (!isOurs && (kind === 'minusOneMinusOne' || kind === 'stun')) {
        current = placeCounters(current, oid, kind, 1, controller);
      }
    }
  }
  return current;
}

function addEndOfTurnPtMod(
  state: GameState,
  sourceOid: ObjectId,
  targetOid: ObjectId,
  power: number,
  toughness: number,
): GameState {
  const eff: PtModEffect = {
    id: continuousEffectId(state.nextId),
    timestamp: state.nextId,
    sourceOid,
    duration: 'endOfTurn',
    affects: onlyObject(targetOid),
    enabledWhile: null,
    kind: 'ptMod',
    layer: '7c',
    power,
    toughness,
  };
  return { ...state, nextId: state.nextId + 1, continuous: [...state.continuous, eff] };
}

function addEndOfTurnKeywords(
  state: GameState,
  sourceOid: ObjectId,
  targetOid: ObjectId,
  keywords: readonly GrantableKeyword[],
  grantWither = false,
): GameState {
  const evergreen: Keyword[] = [];
  const kwAb: AbilityChangeEffect['addKeywordAbilities'][number][] = [];
  for (const kw of keywords) {
    if (isGrantableKeywordAbilityKind(kw)) {
      kwAb.push({ kind: kw });
    } else {
      evergreen.push(kw);
    }
  }
  if (grantWither) kwAb.push({ kind: 'wither' });
  const eff: AbilityChangeEffect = {
    id: continuousEffectId(state.nextId),
    timestamp: state.nextId,
    sourceOid,
    duration: 'endOfTurn',
    affects: onlyObject(targetOid),
    enabledWhile: null,
    kind: 'abilityChange',
    layer: '6',
    addKeywords: evergreen,
    addKeywordAbilities: kwAb,
    removeKeywords: [],
    removeKeywordAbilities: [],
    addAbilities: [],
    prohibitActivation: false,
    removeAll: false,
  };
  return { ...state, nextId: state.nextId + 1, continuous: [...state.continuous, eff] };
}

export const pareto29bAurasEquipmentKernel = {
  createSpiritTokensForDyingCreaturePower: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      let count = 0;
      try {
        count = Math.max(0, ctx.number({ kind: 'triggeringCreaturePower' }));
      } catch {
        const dyingOid = ctx.triggeringCreature;
        count = Math.max(0, dyingOid !== undefined ? (powerOf(ctx.trace.state, dyingOid) ?? 0) : 0);
      }
      let current = ctx.trace;
      for (let i = 0; i < count; i += 1) {
        current = createToken(current, ctx.controller, SPIRIT_11_TOKEN);
      }
      return current;
    },
  } satisfies EffectExecution<'createSpiritTokensForDyingCreaturePower'>,

  returnSelfFromGraveyardAttachedToTriggeringCreature: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const selfObj = tryObject(ctx.trace.state, ctx.sourceOid);
      const host = ctx.triggeringCreature;
      if (selfObj === undefined || selfObj.zone !== 'graveyard') return ctx.trace;
      if (host === undefined || !ctx.trace.state.battlefield.includes(host)) return ctx.trace;
      if (!isAuraCard(selfObj.card)) return ctx.trace;
      if (!isLegalAuraEntryHost(ctx.trace.state, selfObj.card, host, ctx.controller)) return ctx.trace;
      return moveObject(ctx.trace, ctx.sourceOid, 'battlefield', {
        controller: ctx.controller,
        auraHost: host,
      });
    },
  } satisfies EffectExecution<'returnSelfFromGraveyardAttachedToTriggeringCreature'>,

  returnSelfFromGraveyardAttachedToTarget: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const selfObj = tryObject(ctx.trace.state, ctx.sourceOid);
      if (selfObj === undefined || selfObj.zone !== 'graveyard' || !isAuraCard(selfObj.card)) {
        return ctx.trace;
      }
      let host: ObjectId | undefined;
      if (ctx.target !== null && ctx.target.kind === 'permanent') {
        host = ctx.target.oid;
      } else if (effect.shareSubtypeWithTriggering === true) {
        const dying =
          ctx.triggeringCreature !== undefined
            ? tryObject(ctx.trace.state, ctx.triggeringCreature)
            : undefined;
        const dyingSubtypes = new Set(dying?.card.subtypes ?? []);
        host = ctx.trace.state.battlefield.find(
          (oid) =>
            isCreatureObject(ctx.trace.state, oid) &&
            characteristicsOf(ctx.trace.state, oid).subtypes.some((s) => dyingSubtypes.has(s)) &&
            isLegalAuraEntryHost(ctx.trace.state, selfObj.card, oid, ctx.controller),
        );
      }
      if (host === undefined || !ctx.trace.state.battlefield.includes(host)) return ctx.trace;
      if (!isLegalAuraEntryHost(ctx.trace.state, selfObj.card, host, ctx.controller)) return ctx.trace;
      return moveObject(ctx.trace, ctx.sourceOid, 'battlefield', {
        controller: ctx.controller,
        auraHost: host,
      });
    },
  } satisfies EffectExecution<'returnSelfFromGraveyardAttachedToTarget'>,

  doubleEquippedCreaturePowerUntilEndOfTurn: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const host = resolveHostOid(ctx.trace.state, ctx.sourceOid);
      if (host === undefined || !ctx.trace.state.battlefield.includes(host)) return ctx.trace;
      const currentPower = powerOf(ctx.trace.state, host);
      if (currentPower === undefined || currentPower === 0) return ctx.trace;
      return withState(ctx.trace, addEndOfTurnPtMod(ctx.trace.state, ctx.sourceOid, host, currentPower, 0));
    },
  } satisfies EffectExecution<'doubleEquippedCreaturePowerUntilEndOfTurn'>,

  microsizerUnblockableAndBasePtUntilEndOfTurn: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target === null || ctx.target.kind !== 'permanent') return ctx.trace;
      const targetOid = ctx.target.oid;
      if (!ctx.trace.state.battlefield.includes(targetOid)) return ctx.trace;
      const state = ctx.trace.state;
      const ptSet: PtSetEffect = {
        id: continuousEffectId(state.nextId),
        timestamp: state.nextId,
        sourceOid: ctx.sourceOid,
        duration: 'endOfTurn',
        affects: onlyObject(targetOid),
        enabledWhile: null,
        kind: 'ptSet',
        layer: '7b',
        power: effect.power,
        toughness: effect.toughness,
      };
      return withState(ctx.trace, {
        ...state,
        nextId: state.nextId + 1,
        continuous: [...state.continuous, ptSet],
        turnCombatRules: [
          ...state.turnCombatRules,
          { rule: 'cantBeBlockedThisTurn', sourceOid: ctx.sourceOid, subject: targetOid },
        ],
      });
    },
  } satisfies EffectExecution<'microsizerUnblockableAndBasePtUntilEndOfTurn'>,

  attachEquipmentAndBonus: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      let host: ObjectId | undefined;
      if (ctx.target !== null && ctx.target.kind === 'permanent') {
        host = ctx.target.oid;
      } else if (
        ctx.target !== null &&
        ctx.target.kind === 'card' &&
        effect.reanimateFromGraveyard === true
      ) {
        const cardOid = ctx.target.oid;
        const cardObj = tryObject(current.state, cardOid);
        if (cardObj !== undefined && cardObj.zone === 'graveyard') {
          current = moveObject(current, cardOid, 'battlefield', { controller: ctx.controller });
          host = cardOid;
        }
      }
      if (host !== undefined && current.state.battlefield.includes(host)) {
        current = attachEquipmentByEffect(current, ctx.sourceOid, host);
        if (
          (effect.grantKeywordsUntilEot !== undefined && effect.grantKeywordsUntilEot.length > 0) ||
          effect.grantWitherUntilEot === true
        ) {
          current = withState(
            current,
            addEndOfTurnKeywords(
              current.state,
              ctx.sourceOid,
              host,
              effect.grantKeywordsUntilEot ?? [],
              effect.grantWitherUntilEot === true,
            ),
          );
        }
        if (
          effect.ifSubtypeGrantDeathtouch !== undefined &&
          hasSubtype(current.state, host, effect.ifSubtypeGrantDeathtouch)
        ) {
          current = withState(
            current,
            addEndOfTurnKeywords(current.state, ctx.sourceOid, host, ['deathtouch'], false),
          );
        }
        if (effect.mustBeBlockedUntilEot === true) {
          current = withState(current, {
            ...current.state,
            turnCombatRules: [
              ...current.state.turnCombatRules,
              { rule: 'mustBeBlockedThisTurnIfAble', sourceOid: ctx.sourceOid, subject: host },
            ],
          });
        }
      }
      if (effect.secondaryAction !== undefined) {
        const opp = opponentOf(ctx.controller);
        if (effect.secondaryAction === 'tapAllOpponentCreatures') {
          for (const oid of current.state.battlefield) {
            if (controllerOf(current.state, oid) === opp && isCreatureObject(current.state, oid)) {
              current = tapObject(current, oid);
            }
          }
        } else if (effect.secondaryAction === 'destroyOtherCreature') {
          const victim = current.state.battlefield.find(
            (oid) =>
              oid !== host &&
              controllerOf(current.state, oid) === opp &&
              isCreatureObject(current.state, oid),
          );
          if (victim !== undefined) current = destroyPermanent(current, victim, 'destroyEffect');
        } else if (
          host !== undefined &&
          current.state.battlefield.includes(host) &&
          (effect.secondaryAction === 'fightOpponentCreature' ||
            effect.secondaryAction === 'dealPowerDamageToOpponentCreature')
        ) {
          const foe = current.state.battlefield.find(
            (oid) => controllerOf(current.state, oid) === opp && isCreatureObject(current.state, oid),
          );
          if (foe !== undefined) {
            const hp = powerOf(current.state, host) ?? 0;
            const fp = powerOf(current.state, foe) ?? 0;
            const instances: DamageInstance[] = [];
            if (hp > 0) {
              instances.push(makeDamageInstance29b(current.state, host, { kind: 'permanent', oid: foe }, hp));
            }
            if (effect.secondaryAction === 'fightOpponentCreature' && fp > 0) {
              instances.push(makeDamageInstance29b(current.state, foe, { kind: 'permanent', oid: host }, fp));
            }
            if (instances.length > 0) current = applyDamage(current, instances);
          }
        }
      }
      return current;
    },
  } satisfies EffectExecution<'attachEquipmentAndBonus'>,

  manifestDreadAndAttachSelf: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const library = ctx.trace.state.players[ctx.controller].library;
      if (library.length === 0) return ctx.trace;
      const topTwo = library.slice(0, 2);
      const chosen =
        topTwo.find((oid) =>
          printedCardTypes(lookupObject(ctx.trace.state.objects, oid)!.card).includes('creature'),
        ) ?? topTwo[0]!;
      const rest = topTwo.filter((oid) => oid !== chosen);
      let current = moveObject(ctx.trace, chosen, 'battlefield', {
        controller: ctx.controller,
        faceDown: true,
      });
      for (const other of rest) {
        current = moveObject(current, other, 'graveyard');
      }
      if (current.state.battlefield.includes(chosen)) {
        current = attachEquipmentByEffect(current, ctx.sourceOid, chosen);
      }
      return current;
    },
  } satisfies EffectExecution<'manifestDreadAndAttachSelf'>,

  createArtifactAndCreatureTokenAndAttachSelf: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      if (effect.predefinedArtifactToken === 'food') {
        current = createToken(current, ctx.controller, STANDARD_FOOD_TOKEN);
      } else if (effect.predefinedArtifactToken === 'treasure') {
        current = createToken(current, ctx.controller, STANDARD_TREASURE_TOKEN);
      } else if (effect.predefinedArtifactToken === 'clue') {
        current = createToken(current, ctx.controller, STANDARD_CLUE_TOKEN);
      }
      const before = new Set(current.state.battlefield);
      current = createToken(current, ctx.controller, makeToken29b(effect.token));
      const created = current.state.battlefield.find((oid) => !before.has(oid));
      if (created !== undefined) {
        current = attachEquipmentByEffect(current, ctx.sourceOid, created);
      }
      return current;
    },
  } satisfies EffectExecution<'createArtifactAndCreatureTokenAndAttachSelf'>,

  attachAuraToTargetCreature: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target === null || ctx.target.kind !== 'permanent') return ctx.trace;
      const host = ctx.target.oid;
      const auraObj = tryObject(ctx.trace.state, ctx.sourceOid);
      if (auraObj === undefined || auraObj.zone !== 'battlefield') return ctx.trace;
      if (effect.excludeCurrentHost === true && auraObj.attachedTo === host) return ctx.trace;
      if (!isAuraCard(auraObj.card)) return ctx.trace;
      if (!isLegalAuraEntryHost(ctx.trace.state, auraObj.card, host, ctx.controller)) return ctx.trace;
      return attachAuraTo(ctx.trace, ctx.sourceOid, host);
    },
  } satisfies EffectExecution<'attachAuraToTargetCreature'>,

  createModifiedTokenCopyOfEnchantedCreature: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const host = resolveHostOid(ctx.trace.state, ctx.sourceOid, ctx.triggeringCreature);
      if (host === undefined) return ctx.trace;
      const hostObj = tryObject(ctx.trace.state, host);
      if (hostObj === undefined) return ctx.trace;
      const base = copiableValuesOf(ctx.trace.state, host);
      const modifiedCard =
        effect.overrideColor !== undefined
          ? { ...base, colors: [effect.overrideColor] }
          : effect.overrideBasePt !== undefined && base.kind === 'creature'
            ? { ...base, power: effect.overrideBasePt.power, toughness: effect.overrideBasePt.toughness }
            : base;
      return createCopiedToken(ctx.trace, ctx.controller, modifiedCard);
    },
  } satisfies EffectExecution<'createModifiedTokenCopyOfEnchantedCreature'>,

  attachmentHostDealsPowerDamageOrFights: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const host =
        effect.hostKind === 'selfOrEquippedCreature'
          ? (tryObject(ctx.trace.state, ctx.sourceOid)?.attachedTo ?? ctx.sourceOid)
          : resolveHostOid(ctx.trace.state, ctx.sourceOid, ctx.triggeringCreature);
      if (host === undefined || !ctx.trace.state.battlefield.includes(host)) return ctx.trace;
      const amount =
        effect.amountKind === 'hostPower'
          ? (powerOf(ctx.trace.state, host) ?? 0)
          : effect.amountKind === 'triggeringDamage'
            ? (ctx.triggeringDamageAmount ?? 0)
            : (effect.fixedAmount ?? 1);
      if (amount <= 0) return ctx.trace;

      if (effect.fight === true) {
        if (ctx.target === null || ctx.target.kind !== 'permanent') return ctx.trace;
        const foe = ctx.target.oid;
        if (!ctx.trace.state.battlefield.includes(foe)) return ctx.trace;
        const foePow = powerOf(ctx.trace.state, foe) ?? 0;
        const instances: DamageInstance[] = [
          makeDamageInstance29b(ctx.trace.state, host, { kind: 'permanent', oid: foe }, amount),
        ];
        if (foePow > 0) {
          instances.push(
            makeDamageInstance29b(ctx.trace.state, foe, { kind: 'permanent', oid: host }, foePow),
          );
        }
        return applyDamage(ctx.trace, instances);
      }

      if (effect.recipient === 'enchantedCreatureSelf') {
        return applyDamage(ctx.trace, [
          makeDamageInstance29b(ctx.trace.state, ctx.sourceOid, { kind: 'permanent', oid: host }, amount),
        ]);
      }
      if (effect.recipient === 'defendingPlayer' || effect.recipient === 'eachOpponent') {
        const opp = opponentOf(ctx.controller);
        return applyDamage(ctx.trace, [
          makeDamageInstance29b(ctx.trace.state, host, { kind: 'player', player: opp }, amount),
        ]);
      }
      if (effect.recipient === 'eachBlockingCreature') {
        const blockers = ctx.trace.state.combat.blocks
          .filter((b) => b.attacker === host)
          .flatMap((b) => b.blockers);
        if (blockers.length === 0) return ctx.trace;
        return applyDamage(
          ctx.trace,
          blockers.map((b) =>
            makeDamageInstance29b(ctx.trace.state, host, { kind: 'permanent', oid: b }, amount),
          ),
        );
      }
      if (ctx.target === null) return ctx.trace;
      const recipient: DamageRecipient | undefined =
        ctx.target.kind === 'player'
          ? { kind: 'player', player: ctx.target.player }
          : ctx.target.kind === 'permanent'
            ? { kind: 'permanent', oid: ctx.target.oid }
            : undefined;
      if (recipient === undefined) return ctx.trace;
      return applyDamage(ctx.trace, [makeDamageInstance29b(ctx.trace.state, host, recipient, amount)]);
    },
  } satisfies EffectExecution<'attachmentHostDealsPowerDamageOrFights'>,

  gainLifeEqualToTriggeringDamage: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const amt = ctx.triggeringDamageAmount ?? 0;
      return amt > 0 ? gainLife(ctx.trace, ctx.controller, amt, false) : ctx.trace;
    },
  } satisfies EffectExecution<'gainLifeEqualToTriggeringDamage'>,

  putCountersEqualToTriggeringDamageOnHost: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const amt = ctx.triggeringDamageAmount ?? 0;
      if (amt <= 0) return ctx.trace;
      const target =
        effect.onSelf === true
          ? ctx.sourceOid
          : resolveHostOid(ctx.trace.state, ctx.sourceOid, ctx.triggeringCreature);
      if (target === undefined || !ctx.trace.state.battlefield.includes(target)) return ctx.trace;
      return placeCounters(ctx.trace, target, 'plusOnePlusOne', amt, ctx.controller);
    },
  } satisfies EffectExecution<'putCountersEqualToTriggeringDamageOnHost'>,

  hostControllerLosesTriggeringDamageLife: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const amt = ctx.triggeringDamageAmount ?? 0;
      if (amt <= 0) return ctx.trace;
      const host = resolveHostOid(ctx.trace.state, ctx.sourceOid, ctx.triggeringCreature);
      if (host === undefined) return ctx.trace;
      const hostCtrl = ctx.trace.state.battlefield.includes(host)
        ? controllerOf(ctx.trace.state, host)
        : (tryObject(ctx.trace.state, host)?.lastKnownController ?? opponentOf(ctx.controller));
      return loseLife(ctx.trace, hostCtrl, amt);
    },
  } satisfies EffectExecution<'hostControllerLosesTriggeringDamageLife'>,

  drawCardsEqualToTriggeringDamage: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const amt = ctx.triggeringDamageAmount ?? 0;
      return amt > 0 ? drawCards(ctx.trace, ctx.controller, amt) : ctx.trace;
    },
  } satisfies EffectExecution<'drawCardsEqualToTriggeringDamage'>,

  gainLifeAndDrawEqualToHostToughness: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      let amt = 0;
      try {
        amt = Math.max(0, ctx.number({ kind: 'triggeringCreatureToughness' }));
      } catch {
        const host = resolveHostOid(ctx.trace.state, ctx.sourceOid, ctx.triggeringCreature);
        amt = Math.max(0, host !== undefined ? (toughnessOf(ctx.trace.state, host) ?? 0) : 0);
      }
      if (amt <= 0) return ctx.trace;
      return drawCards(gainLife(ctx.trace, ctx.controller, amt, false), ctx.controller, amt);
    },
  } satisfies EffectExecution<'gainLifeAndDrawEqualToHostToughness'>,

  drawForEachModifiedOrEquipmentYouControl: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const count = ctx.trace.state.battlefield.filter((oid) => {
        if (controllerOf(ctx.trace.state, oid) !== ctx.controller) return false;
        if (effect.countKind === 'equipment') return hasSubtype(ctx.trace.state, oid, 'Equipment');
        return isCreatureObject(ctx.trace.state, oid) && isModifiedPermanent(ctx.trace.state, oid);
      }).length;
      return count > 0 ? drawCards(ctx.trace, ctx.controller, count) : ctx.trace;
    },
  } satisfies EffectExecution<'drawForEachModifiedOrEquipmentYouControl'>,

  enchantedCreatureAndSharedTypeBonusUntilEndOfTurn: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const host = resolveHostOid(ctx.trace.state, ctx.sourceOid, ctx.triggeringCreature);
      if (host === undefined || !ctx.trace.state.battlefield.includes(host)) return ctx.trace;
      const hostSubs = new Set(characteristicsOf(ctx.trace.state, host).subtypes);
      const recipients = ctx.trace.state.battlefield.filter(
        (oid) =>
          oid === host ||
          (isCreatureObject(ctx.trace.state, oid) &&
            characteristicsOf(ctx.trace.state, oid).subtypes.some((s) => hostSubs.has(s))),
      );
      let state = ctx.trace.state;
      for (const oid of recipients) {
        if (effect.power !== undefined && effect.toughness !== undefined) {
          state = addEndOfTurnPtMod(state, ctx.sourceOid, oid, effect.power, effect.toughness);
        }
        if (effect.keyword !== undefined) {
          state = addEndOfTurnKeywords(state, ctx.sourceOid, oid, [effect.keyword], false);
        }
        if (effect.protectionColors !== undefined && effect.protectionColors.length > 0) {
          const protEff: AbilityChangeEffect = {
            id: continuousEffectId(state.nextId),
            timestamp: state.nextId,
            sourceOid: ctx.sourceOid,
            duration: 'endOfTurn',
            affects: onlyObject(oid),
            enabledWhile: null,
            kind: 'abilityChange',
            layer: '6',
            addKeywords: [],
            addKeywordAbilities: effect.protectionColors.map((color) => ({
              kind: 'protection' as const,
              quality: { kind: 'color' as const, color },
            })),
            removeKeywords: [],
            removeKeywordAbilities: [],
            addAbilities: [],
            prohibitActivation: false,
            removeAll: false,
          };
          state = { ...state, nextId: state.nextId + 1, continuous: [...state.continuous, protEff] };
        }
      }
      return withState(ctx.trace, state);
    },
  } satisfies EffectExecution<'enchantedCreatureAndSharedTypeBonusUntilEndOfTurn'>,

  destroyAttachmentRelatedCreatures: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      if (effect.mode === 'enchantedHost') {
        const host = resolveHostOid(current.state, ctx.sourceOid);
        if (host !== undefined && current.state.battlefield.includes(host)) {
          current = destroyPermanent(current, host, 'destroyEffect');
        }
        return current;
      }
      if (effect.mode === 'unattachedHost' || effect.mode === 'triggeringCreature') {
        const victim = ctx.triggeringCreature;
        if (victim !== undefined && current.state.battlefield.includes(victim)) {
          current = destroyPermanent(current, victim, 'destroyEffect');
        }
        return current;
      }
      if (effect.mode === 'bothEquippedAndTriggering') {
        const host = resolveHostOid(current.state, ctx.sourceOid);
        const other = ctx.triggeringCreature;
        if (host !== undefined && current.state.battlefield.includes(host)) {
          current = destroyPermanent(current, host, 'destroyEffect');
        }
        if (other !== undefined && other !== host && current.state.battlefield.includes(other)) {
          current = destroyPermanent(current, other, 'destroyEffect');
        }
        return current;
      }
      // nonWallBlockingEnchanted
      const host = resolveHostOid(current.state, ctx.sourceOid);
      if (host === undefined) return current;
      const blockers = current.state.combat.blocks
        .filter((b) => b.attacker === host)
        .flatMap((b) => b.blockers);
      for (const b of blockers) {
        if (current.state.battlefield.includes(b) && !hasSubtype(current.state, b, 'Wall')) {
          current = destroyPermanent(current, b, 'destroyEffect');
        }
      }
      return current;
    },
  } satisfies EffectExecution<'destroyAttachmentRelatedCreatures'>,

  unattachAttachmentAndEffect: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      if (effect.action === 'unattachEnchantedEquipment') {
        const host = resolveHostOid(current.state, ctx.sourceOid);
        return host !== undefined ? unattach(current, host) : current;
      }
      // For abilities granted to equipped creature, find the Equipment attached to ctx.sourceOid
      const equipOid = attachedSources(current.state, ctx.sourceOid).find((oid) =>
        hasSubtype(current.state, oid, 'Equipment'),
      );
      if (effect.action !== 'tapTargetAndReturnSelfEquipmentToHand' && equipOid !== undefined) {
        current = unattach(current, equipOid);
      }
      if (
        effect.action === 'tapTargetCreature' ||
        effect.action === 'tapTargetAndReturnSelfEquipmentToHand'
      ) {
        if (
          ctx.target !== null &&
          ctx.target.kind === 'permanent' &&
          current.state.battlefield.includes(ctx.target.oid)
        ) {
          current = tapObject(current, ctx.target.oid);
        }
        if (effect.action === 'tapTargetAndReturnSelfEquipmentToHand' && equipOid !== undefined) {
          current = moveObject(current, equipOid, 'hand');
        }
        return current;
      }
      if (effect.action === 'destroyTargetCreature') {
        if (
          ctx.target !== null &&
          ctx.target.kind === 'permanent' &&
          current.state.battlefield.includes(ctx.target.oid)
        ) {
          current = destroyPermanent(current, ctx.target.oid, 'destroyEffect');
        }
        return current;
      }
      if (effect.action === 'dealOneAndReturnToHand') {
        if (ctx.target !== null) {
          const recipient: DamageRecipient | undefined =
            ctx.target.kind === 'player'
              ? { kind: 'player', player: ctx.target.player }
              : ctx.target.kind === 'permanent'
                ? { kind: 'permanent', oid: ctx.target.oid }
                : undefined;
          if (recipient !== undefined) {
            current = applyDamage(current, [
              makeDamageInstance29b(current.state, equipOid ?? ctx.sourceOid, recipient, 1),
            ]);
          }
        }
        if (equipOid !== undefined && current.state.battlefield.includes(equipOid)) {
          current = moveObject(current, equipOid, 'hand');
        }
        return current;
      }
      // preventCombatDamageToSelf
      const state = current.state;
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
          toPermanent: ctx.sourceOid,
          toController: null,
          toPermanentCardType: null,
          fromSource: null,
          fromSpellSource: null,
          combatOnly: true,
        },
        modification: { kind: 'preventDamage', amount: 'all' },
      };
      return withState(current, {
        ...state,
        nextId: state.nextId + 1,
        replacements: [...state.replacements, shield],
      });
    },
  } satisfies EffectExecution<'unattachAttachmentAndEffect'>,

  tapAndModifyEnchantedHost: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const host = resolveHostOid(ctx.trace.state, ctx.sourceOid);
      if (host === undefined || !ctx.trace.state.battlefield.includes(host)) return ctx.trace;
      let current = tapObject(ctx.trace, host);
      if (effect.removeAllCounters === true) {
        const obj = tryObject(current.state, host);
        if (obj !== undefined) {
          current = withState(
            current,
            putObject(current.state, {
              ...obj,
              counters: { plusOnePlusOne: 0, minusOneMinusOne: 0 },
            }),
          );
        }
      }
      if (effect.stunCounters !== undefined) {
        current = placeCounters(current, host, 'stun', effect.stunCounters, ctx.controller);
      }
      if (effect.proliferate === true) {
        current = proliferateSimple(current, ctx.controller);
      }
      if (effect.loseLifeEqualToHostPower === true) {
        const amt = Math.max(0, powerOf(current.state, host) ?? 0);
        if (amt > 0) current = loseLife(current, ctx.controller, amt);
      }
      return current;
    },
  } satisfies EffectExecution<'tapAndModifyEnchantedHost'>,

  addManaEqualToTriggeringCreaturePower: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const actor = ctx.triggeringCreature ?? resolveHostOid(ctx.trace.state, ctx.sourceOid) ?? ctx.sourceOid;
      const amt = Math.max(0, powerOf(ctx.trace.state, actor) ?? 0);
      if (amt <= 0) return ctx.trace;
      return addManaToPool(ctx.trace, ctx.controller, ctx.sourceOid, effect.color, amt);
    },
  } satisfies EffectExecution<'addManaEqualToTriggeringCreaturePower'>,

  goadAllCreaturesDefendingPlayerControls: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const targetPlayer = ctx.triggeringPlayer ?? opponentOf(ctx.controller);
      let current = ctx.trace;
      for (const oid of current.state.battlefield) {
        if (controllerOf(current.state, oid) !== targetPlayer) continue;
        if (!isCreatureObject(current.state, oid)) continue;
        const obj = lookupObject(current.state.objects, oid);
        if (obj !== undefined) {
          current = withState(
            current,
            putObject(current.state, { ...obj, goadedUntilNextTurnBy: ctx.controller }),
          );
        }
      }
      return current;
    },
  } satisfies EffectExecution<'goadAllCreaturesDefendingPlayerControls'>,

  sacrificeAttachmentOrHostForCardDraw: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      if (effect.mode === 'sacrificeSelfEquipmentDrawThree') {
        if (!current.state.battlefield.includes(ctx.sourceOid)) return current;
        current = sacrificePermanent(current, ctx.sourceOid, ctx.controller);
        return drawCards(current, ctx.controller, 3);
      }
      const victim = ctx.triggeringCreature ?? resolveHostOid(current.state, ctx.sourceOid) ?? ctx.sourceOid;
      if (!current.state.battlefield.includes(victim)) return current;
      const pow = Math.max(0, powerOf(current.state, victim) ?? 0);
      current = sacrificePermanent(current, victim, ctx.controller);
      if (effect.mode === 'discardHandDrawThree') {
        const hand = [...playerOf(current.state, ctx.controller).hand];
        if (hand.length > 0) current = discardFromHand(current, ctx.controller, hand, null);
        return drawCards(current, ctx.controller, 3);
      }
      return pow > 0 ? drawCards(current, ctx.controller, pow) : current;
    },
  } satisfies EffectExecution<'sacrificeAttachmentOrHostForCardDraw'>,

  becomeCopyOfTargetWhileAttached: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      if (ctx.target === null || ctx.target.kind !== 'permanent') return ctx.trace;
      const host = resolveHostOid(ctx.trace.state, ctx.sourceOid);
      if (host === undefined || !ctx.trace.state.battlefield.includes(host)) return ctx.trace;
      if (!ctx.trace.state.battlefield.includes(ctx.target.oid)) return ctx.trace;
      const state = ctx.trace.state;
      const copyEff: CopyEffect = {
        id: continuousEffectId(state.nextId),
        timestamp: state.nextId,
        sourceOid: ctx.sourceOid,
        duration: 'whileAttached',
        affects: onlyObject(host),
        enabledWhile: null,
        kind: 'copy',
        layer: '1',
        copyOf: ctx.target.oid,
      };
      return withState(ctx.trace, {
        ...state,
        nextId: state.nextId + 1,
        continuous: [...state.continuous, copyEff],
      });
    },
  } satisfies EffectExecution<'becomeCopyOfTargetWhileAttached'>,

  enchantedHostAction: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const host = resolveHostOid(ctx.trace.state, ctx.sourceOid);
      if (effect.action === 'tapAllDefendingLands') {
        const opp = opponentOf(ctx.controller);
        let current = ctx.trace;
        for (const oid of current.state.battlefield) {
          if (controllerOf(current.state, oid) === opp && hasCardType(current.state, oid, 'land')) {
            current = tapObject(current, oid);
          }
        }
        return current;
      }
      if (host === undefined || !ctx.trace.state.battlefield.includes(host)) return ctx.trace;
      switch (effect.action) {
        case 'tapHost':
          return tapObject(ctx.trace, host);
        case 'untapHost':
          return untapObject(ctx.trace, host);
        case 'returnHostToHand':
          return moveObject(ctx.trace, host, 'hand');
        case 'regenerateHost':
          return createRegenerationShield(ctx.trace, host, controllerOf(ctx.trace.state, host));
        case 'exileHost':
          return moveObject(ctx.trace, host, 'exile');
        case 'hostControllerSacrificesHost':
          return sacrificePermanent(ctx.trace, host, controllerOf(ctx.trace.state, host));
        case 'returnHostAndAuraToHand': {
          let current = moveObject(ctx.trace, host, 'hand');
          if (current.state.battlefield.includes(ctx.sourceOid)) {
            current = moveObject(current, ctx.sourceOid, 'hand');
          }
          return current;
        }
        case 'pumpHostUntilEot':
          return withState(
            ctx.trace,
            addEndOfTurnPtMod(ctx.trace.state, ctx.sourceOid, host, effect.power ?? 0, effect.toughness ?? 0),
          );
      }
    },
  } satisfies EffectExecution<'enchantedHostAction'>,

  attachmentHostDoesNotUntapNextTurn: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const target =
        effect.subject === 'triggeringCreature'
          ? ctx.triggeringCreature
          : resolveHostOid(ctx.trace.state, ctx.sourceOid);
      if (target === undefined || !ctx.trace.state.battlefield.includes(target)) return ctx.trace;
      const obj = tryObject(ctx.trace.state, target);
      if (obj === undefined) return ctx.trace;
      return withState(ctx.trace, putObject(ctx.trace.state, { ...obj, skipsNextUntap: true }));
    },
  } satisfies EffectExecution<'attachmentHostDoesNotUntapNextTurn'>,

  exileGraveyardCardAndGrowSelf: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      if (ctx.target === null || ctx.target.kind !== 'card') return ctx.trace;
      const cardOid = ctx.target.oid;
      const cardObj = tryObject(ctx.trace.state, cardOid);
      if (cardObj === undefined || cardObj.zone !== 'graveyard') return ctx.trace;
      const isPermanentCard = printedCardTypes(cardObj.card).some(
        (t) =>
          t === 'artifact' || t === 'creature' || t === 'enchantment' || t === 'land' || t === 'planeswalker',
      );
      let current = moveObject(ctx.trace, cardOid, 'exile');
      if (isPermanentCard && current.state.battlefield.includes(ctx.sourceOid)) {
        current = placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', 1, ctx.controller);
      }
      return current;
    },
  } satisfies EffectExecution<'exileGraveyardCardAndGrowSelf'>,

  delayedNextUpkeepDraw: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const state = ctx.trace.state;
      return withState(ctx.trace, {
        ...state,
        delayedUpkeepDraws: [...(state.delayedUpkeepDraws ?? []), { player: ctx.controller, count: 1 }],
      });
    },
  } satisfies EffectExecution<'delayedNextUpkeepDraw'>,

  optionalReturnLandToPumpEquipped: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const land = ctx.trace.state.battlefield.find(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === ctx.controller && hasCardType(ctx.trace.state, oid, 'land'),
      );
      const host = resolveHostOid(ctx.trace.state, ctx.sourceOid);
      if (land === undefined || host === undefined || !ctx.trace.state.battlefield.includes(host)) {
        return ctx.trace;
      }
      const bounced = moveObject(ctx.trace, land, 'hand');
      return withState(
        bounced,
        addEndOfTurnPtMod(bounced.state, ctx.sourceOid, host, effect.power, effect.toughness),
      );
    },
  } satisfies EffectExecution<'optionalReturnLandToPumpEquipped'>,

  tapDefendingCreatureWithEquipmentBonus: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const host = resolveHostOid(current.state, ctx.sourceOid);
      if (
        effect.putPlusCounterOnEquipped === true &&
        host !== undefined &&
        current.state.battlefield.includes(host)
      ) {
        current = placeCounters(current, host, 'plusOnePlusOne', 1, ctx.controller);
      }
      if (
        ctx.target !== null &&
        ctx.target.kind === 'permanent' &&
        current.state.battlefield.includes(ctx.target.oid)
      ) {
        current = tapObject(current, ctx.target.oid);
        if (effect.putStunCounter === true) {
          current = placeCounters(current, ctx.target.oid, 'stun', 1, ctx.controller);
        }
      }
      if (effect.damageEachOpponentPerTappedCreature === true) {
        const opp = opponentOf(ctx.controller);
        const tappedCount = current.state.battlefield.filter(
          (oid) =>
            controllerOf(current.state, oid) === opp &&
            isCreatureObject(current.state, oid) &&
            tryObject(current.state, oid)?.tapped === true,
        ).length;
        if (tappedCount > 0) {
          current = applyDamage(current, [
            makeDamageInstance29b(current.state, ctx.sourceOid, { kind: 'player', player: opp }, tappedCount),
          ]);
        }
      }
      return current;
    },
  } satisfies EffectExecution<'tapDefendingCreatureWithEquipmentBonus'>,

  drawDiscardAndOpponentLosesDiscardedMvLife: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      let current = drawCards(ctx.trace, ctx.controller, 1);
      const hand = playerOf(current.state, ctx.controller).hand;
      if (hand.length === 0) return current;
      const discarded = hand[0]!;
      const discardedObj = tryObject(current.state, discarded);
      const mv = discardedObj !== undefined ? cardManaValue(discardedObj.card) : 0;
      current = discardFromHand(current, ctx.controller, [discarded], null);
      const opp = ctx.triggeringPlayer ?? opponentOf(ctx.controller);
      return mv > 0 ? loseLife(current, opp, mv) : current;
    },
  } satisfies EffectExecution<'drawDiscardAndOpponentLosesDiscardedMvLife'>,

  reconfigureOrEquipmentPump: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const target =
        effect.mode === 'fixedTriggeringCreature' || effect.mode === 'energyGainAndPump'
          ? (ctx.triggeringCreature ?? resolveHostOid(current.state, ctx.sourceOid) ?? ctx.sourceOid)
          : resolveHostOid(current.state, ctx.sourceOid);
      if (target === undefined || !current.state.battlefield.includes(target)) return current;
      if (effect.mode === 'fixedTriggeringCreature') {
        return withState(
          current,
          addEndOfTurnPtMod(current.state, ctx.sourceOid, target, effect.power ?? 0, effect.toughness ?? 0),
        );
      }
      if (effect.mode === 'energyGainAndPump') {
        current = givePlayerCounters(current, ctx.controller, 'energy', 1, ctx.sourceOid);
        const energy = playerOf(current.state, ctx.controller).energy ?? 0;
        return energy > 0
          ? withState(current, addEndOfTurnPtMod(current.state, ctx.sourceOid, target, energy, energy))
          : current;
      }
      if (effect.mode === 'chosenXPower') {
        let x = 0;
        try {
          x = ctx.number({ kind: 'chosenX' });
        } catch {
          x = 0;
        }
        return x > 0
          ? withState(current, addEndOfTurnPtMod(current.state, ctx.sourceOid, target, x, 0))
          : current;
      }
      // resolutionsThisTurn (Bronze Cudgels): count prior EOT ptMods from this source this turn + 1
      const prior = current.state.continuous.filter(
        (e) => e.sourceOid === ctx.sourceOid && e.duration === 'endOfTurn' && e.kind === 'ptMod',
      ).length;
      return withState(current, addEndOfTurnPtMod(current.state, ctx.sourceOid, target, prior + 1, 0));
    },
  } satisfies EffectExecution<'reconfigureOrEquipmentPump'>,

  putSoulCounterPerLifeLossPlayer: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const lifeLost = ctx.trace.state.turn.lifeLostThisTurn;
      const count = ([0, 1] as const).filter((p) => lifeLost[p] > 0).length;
      if (count <= 0 || !ctx.trace.state.battlefield.includes(ctx.sourceOid)) return ctx.trace;
      return placeCounters(ctx.trace, ctx.sourceOid, 'soul', count, ctx.controller);
    },
  } satisfies EffectExecution<'putSoulCounterPerLifeLossPlayer'>,

  createAttackingTokenOnEquippedAttack: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      if (effect.onlyIfAttackingMostLife === true) {
        const opp = opponentOf(ctx.controller);
        if (playerOf(ctx.trace.state, opp).life < playerOf(ctx.trace.state, ctx.controller).life) {
          return ctx.trace;
        }
      }
      const before = new Set(ctx.trace.state.battlefield);
      const spec: TokenSpec = { ...makeToken29b(effect.token), entersTapped: true };
      const created = createToken(ctx.trace, ctx.controller, spec);
      const added = created.state.battlefield.filter((oid) => !before.has(oid));
      const host = resolveHostOid(created.state, ctx.sourceOid) ?? ctx.sourceOid;
      return putAttackingTokens(created, host, ctx.controller, added);
    },
  } satisfies EffectExecution<'createAttackingTokenOnEquippedAttack'>,

  triggeringPlayerSacrificesLand: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const player = ctx.triggeringPlayer ?? opponentOf(ctx.controller);
      const land = ctx.trace.state.battlefield.find(
        (oid) => controllerOf(ctx.trace.state, oid) === player && hasCardType(ctx.trace.state, oid, 'land'),
      );
      return land !== undefined ? sacrificePermanent(ctx.trace, land, player) : ctx.trace;
    },
  } satisfies EffectExecution<'triggeringPlayerSacrificesLand'>,

  sacrificeAttachmentOrHostUnlessCondition: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      if (effect.condition === 'didntAttackThisTurn') {
        const attacked = (ctx.trace.state.turn.attackedThisTurn?.length ?? 0) > 0;
        if (attacked || !ctx.trace.state.battlefield.includes(ctx.sourceOid)) return ctx.trace;
        return sacrificePermanent(ctx.trace, ctx.sourceOid, ctx.controller);
      }
      // equippedDidntDealCombatDamageToCreature
      const host = resolveHostOid(ctx.trace.state, ctx.sourceOid);
      if (host === undefined || !ctx.trace.state.battlefield.includes(host)) return ctx.trace;
      return sacrificePermanent(ctx.trace, host, controllerOf(ctx.trace.state, host));
    },
  } satisfies EffectExecution<'sacrificeAttachmentOrHostUnlessCondition'>,

  sacrificeSelfEquipmentToDealDamage: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const equipOid = attachedSources(ctx.trace.state, ctx.sourceOid).find((oid) =>
        hasSubtype(ctx.trace.state, oid, 'Equipment'),
      );
      if (equipOid === undefined || !ctx.trace.state.battlefield.includes(equipOid)) return ctx.trace;
      const current = sacrificePermanent(ctx.trace, equipOid, ctx.controller);
      if (ctx.target === null) return current;
      const recipient: DamageRecipient | undefined =
        ctx.target.kind === 'player'
          ? { kind: 'player', player: ctx.target.player }
          : ctx.target.kind === 'permanent'
            ? { kind: 'permanent', oid: ctx.target.oid }
            : undefined;
      if (recipient === undefined) return current;
      return applyDamage(current, [
        makeDamageInstance29b(current.state, ctx.sourceOid, recipient, effect.amount),
      ]);
    },
  } satisfies EffectExecution<'sacrificeSelfEquipmentToDealDamage'>,

  drawIfThreeOrMoreAttackers: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const count = ctx.trace.state.combat.attacks.filter(
        (a) => controllerOf(ctx.trace.state, a.oid) === ctx.controller,
      ).length;
      return count >= 3 ? drawCards(ctx.trace, ctx.controller, 1) : ctx.trace;
    },
  } satisfies EffectExecution<'drawIfThreeOrMoreAttackers'>,
};
