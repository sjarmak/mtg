/**
 * Pareto 34B kernel execution for generalized `attachment.aura` effects:
 * ETB tap + secondary actions, host-trigger actions, Breath of Fury,
 * Shifting Shadow, Elemental Resonance, Krasis Incubation, Enchant Player /
 * Opponent triggers, combat/utility Aura actions, two-mode Aura triggers,
 * and graveyard/zone return actions.
 */
import {
  cardManaValue,
  isAuraCard,
  STANDARD_CLUE_TOKEN,
  STANDARD_FOOD_TOKEN,
  type Color,
  type CounterKind,
  type Keyword,
  type ManaColor,
  type TokenSpec,
} from '@mtg/dsl';
import { attachAuraTo, isLegalAuraEntryHost, unattach } from '../attach';
import {
  onlyObject,
  type AbilityChangeEffect,
  type ControlEffect,
  type PtModEffect,
  type PtSetEffect,
  type TypeChangeEffect,
} from '../continuous';
import { placeCounters } from '../counters';
import { applyDamage, gainLife, type DamageInstance, type DamageRecipient } from '../damage';
import { createRegenerationShield, destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { continuousEffectId, opponentOf, preventionEffectId, type ObjectId, type PlayerId } from '../ids';
import {
  characteristicsOf,
  controllerOf,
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
import type { ReplacementEffect } from '../replacement-effects';
import type { GameState } from '../state';
import { playerOf, putObject, withState } from '../trace';
import {
  createCopiedToken,
  createToken,
  drawCards,
  moveObject,
  shuffleLibrary,
  tapObject,
  tryObject,
  untapObject,
} from '../zones';

const SPIRIT_11_FLYING_TOKEN: TokenSpec = {
  name: 'Spirit',
  colors: ['W'],
  subtypes: ['Spirit'],
  power: 1,
  toughness: 1,
  keywords: ['flying'],
};

const JUNK_TOKEN: TokenSpec = {
  name: 'Junk',
  colors: [],
  subtypes: ['Junk'],
  artifact: true,
  keywords: [],
};

function makeToken34b(spec: {
  readonly power: number;
  readonly toughness: number;
  readonly colors: readonly Color[];
  readonly subtypes: readonly string[];
  readonly keywords?: readonly Keyword[] | undefined;
  readonly name?: string | undefined;
}): TokenSpec {
  return {
    name: spec.name ?? spec.subtypes.join(' '),
    colors: [...spec.colors],
    subtypes: [...spec.subtypes],
    power: spec.power,
    toughness: spec.toughness,
    keywords: [...(spec.keywords ?? [])],
  };
}

function makeNoncombatDamage(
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

function resolveEnchantedPlayer(state: GameState, sourceOid: ObjectId, controller: PlayerId): PlayerId {
  const src = tryObject(state, sourceOid);
  if (src?.attachedToPlayer !== undefined) return src.attachedToPlayer;
  return opponentOf(controller);
}

function removeFromCombatState(state: GameState, oid: ObjectId): GameState {
  if (state.combat === null) return state;
  return {
    ...state,
    combat: {
      ...state.combat,
      attacks: state.combat.attacks.filter((a) => a.oid !== oid),
      blocks: state.combat.blocks
        .filter((b) => b.attacker !== oid)
        .map((b) => ({ ...b, blockers: b.blockers.filter((blk) => blk !== oid) }))
        .filter((b) => b.blockers.length > 0),
    },
  };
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

function addEndOfTurnAbilityChange(
  state: GameState,
  sourceOid: ObjectId,
  targetOid: ObjectId,
  opts: {
    readonly addKeywords?: readonly Keyword[];
    readonly addKeywordAbilities?: AbilityChangeEffect['addKeywordAbilities'];
    readonly cantBeBlocked?: true;
  },
): GameState {
  const eff: AbilityChangeEffect = {
    id: continuousEffectId(state.nextId),
    timestamp: state.nextId,
    sourceOid,
    duration: 'endOfTurn',
    affects: onlyObject(targetOid),
    enabledWhile: null,
    kind: 'abilityChange',
    layer: '6',
    addKeywords: [...(opts.addKeywords ?? [])],
    removeKeywords: [],
    addKeywordAbilities: [...(opts.addKeywordAbilities ?? [])],
    removeKeywordAbilities: [],
    addAbilities: [],
    prohibitActivation: false,
    removeAll: false,
  };
  return { ...state, nextId: state.nextId + 1, continuous: [...state.continuous, eff] };
}

function addEndOfTurnControl(
  state: GameState,
  sourceOid: ObjectId,
  targetOid: ObjectId,
  newController: PlayerId,
): GameState {
  const eff: ControlEffect = {
    id: continuousEffectId(state.nextId),
    timestamp: state.nextId,
    sourceOid,
    duration: 'endOfTurn',
    affects: onlyObject(targetOid),
    enabledWhile: null,
    kind: 'control',
    layer: '2',
    controller: newController,
  };
  return { ...state, nextId: state.nextId + 1, continuous: [...state.continuous, eff] };
}

function addManaCounts(
  trace: Parameters<EffectExecution<'auraAddManaEqualToHostManaCost'>['apply']>[1]['trace'],
  player: PlayerId,
  sourceOid: ObjectId,
  entries: readonly (readonly [ManaColor, number])[],
) {
  let current = trace;
  for (const [color, amount] of entries) {
    if (amount > 0) {
      current = addManaToPool(current, player, sourceOid, color, amount);
    }
  }
  return current;
}

const auraTapHostAndSecondary: EffectExecution<'auraTapHostAndSecondary'> = {
  recheck: 'untargeted',
  apply(effect, ctx) {
    const hostOid = resolveHostOid(ctx.trace.state, ctx.sourceOid, ctx.triggeringCreature);
    if (hostOid === undefined) return ctx.trace;
    const host = tryObject(ctx.trace.state, hostOid);
    if (host === undefined || host.zone !== 'battlefield') return ctx.trace;

    if (effect.onlyIfHostColor !== undefined) {
      const colors = characteristicsOf(ctx.trace.state, hostOid).colors;
      if (!colors.includes(effect.onlyIfHostColor)) return ctx.trace;
    }

    if (effect.onlyIfControlToken === true) {
      const hasToken = ctx.trace.state.battlefield.some((oid) => {
        const obj = lookupObject(ctx.trace.state.objects, oid);
        return (
          obj !== undefined && obj.token === true && controllerOf(ctx.trace.state, oid) === ctx.controller
        );
      });
      if (!hasToken) return ctx.trace;
    }

    let current = ctx.trace;

    if (effect.drawPerTappedHostControllerCreature === true) {
      const hostController = controllerOf(current.state, hostOid);
      current = withState(current, removeFromCombatState(current.state, hostOid));
      let tappedCount = 0;
      for (const oid of current.state.battlefield) {
        const obj = lookupObject(current.state.objects, oid);
        if (
          obj !== undefined &&
          obj.tapped &&
          controllerOf(current.state, oid) === hostController &&
          isCreatureObject(current.state, oid)
        ) {
          tappedCount += 1;
        }
      }
      if (tappedCount > 0) current = drawCards(current, ctx.controller, tappedCount);
      return current;
    }

    current = tapObject(current, hostOid);

    if (effect.removeFromCombat === true) {
      current = withState(current, removeFromCombatState(current.state, hostOid));
    }

    if (effect.removeAllCounters === true) {
      const curHost = tryObject(current.state, hostOid);
      if (curHost !== undefined) {
        current = withState(
          current,
          putObject(current.state, { ...curHost, counters: { plusOnePlusOne: 0, minusOneMinusOne: 0 } }),
        );
      }
    }

    if (effect.unattachIfEquipment === true && hasSubtype(current.state, hostOid, 'Equipment')) {
      current = unattach(current, hostOid);
    }

    if (effect.investigate === true) {
      current = createToken(current, ctx.controller, STANDARD_CLUE_TOKEN);
    }

    if (effect.createToken !== undefined) {
      current = createToken(current, ctx.controller, makeToken34b(effect.createToken));
    }

    return current;
  },
};

const auraHostTriggerAction: EffectExecution<'auraHostTriggerAction'> = {
  recheck: 'untargeted',
  apply(effect, ctx) {
    let current = ctx.trace;
    const hostOid = resolveHostOid(current.state, ctx.sourceOid, ctx.triggeringCreature);

    switch (effect.action) {
      case 'destroyHost': {
        if (hostOid === undefined) return current;
        const host = tryObject(current.state, hostOid);
        if (host === undefined || host.zone !== 'battlefield') return current;
        return destroyPermanent(
          current,
          hostOid,
          'destroyEffect',
          effect.cantRegenerate === true ? true : undefined,
        );
      }

      case 'exileHost': {
        if (hostOid === undefined) return current;
        const host = tryObject(current.state, hostOid);
        if (host === undefined || host.zone !== 'battlefield') return current;
        return moveObject(current, hostOid, 'exile');
      }

      case 'shuffleHostIntoLibrary': {
        if (hostOid === undefined) return current;
        const host = tryObject(current.state, hostOid);
        if (host === undefined || host.zone !== 'battlefield') return current;
        const owner = host.owner;
        current = moveObject(current, hostOid, 'library');
        return shuffleLibrary(current, owner);
      }

      case 'sacrificeSelf': {
        const src = tryObject(current.state, ctx.sourceOid);
        if (src === undefined || src.zone !== 'battlefield') return current;
        return sacrificePermanent(current, ctx.sourceOid, ctx.controller);
      }

      case 'sacrificeSelfIfNoSubtype': {
        const subtypes = effect.subtypes ?? ['Demon'];
        const controlsAny = current.state.battlefield.some((oid) => {
          if (controllerOf(current.state, oid) !== ctx.controller) return false;
          return subtypes.some((st) => hasSubtype(current.state, oid, st));
        });
        if (!controlsAny) {
          const src = tryObject(current.state, ctx.sourceOid);
          if (src !== undefined && src.zone === 'battlefield') {
            return sacrificePermanent(current, ctx.sourceOid, ctx.controller);
          }
        }
        return current;
      }

      case 'sacrificeHostUnlessPay': {
        if (hostOid === undefined) return current;
        const host = tryObject(current.state, hostOid);
        if (host === undefined || host.zone !== 'battlefield') return current;
        if (
          effect.unlessKind === 'attackedThisTurn' &&
          (current.state.turn.attackedThisTurn ?? []).some((a) => a.oid === hostOid)
        ) {
          return current;
        }
        const hostController = controllerOf(current.state, hostOid);
        if (effect.unlessKind === 'discardCard') {
          const hand = playerOf(current.state, hostController).hand;
          if (hand.length > 0) {
            return moveObject(current, hand[0]!, 'graveyard');
          }
        }
        return sacrificePermanent(current, hostOid, hostController);
      }

      case 'damageHostController': {
        const host = hostOid !== undefined ? tryObject(current.state, hostOid) : undefined;
        if (
          effect.unlessKind === 'attackedThisTurn' &&
          hostOid !== undefined &&
          (current.state.turn.attackedThisTurn ?? []).some((a) => a.oid === hostOid)
        ) {
          return current;
        }
        const recipient: PlayerId =
          host !== undefined
            ? host.zone === 'battlefield'
              ? controllerOf(current.state, host.oid)
              : (host.lastKnownController ?? host.controller)
            : opponentOf(ctx.controller);
        let amount = effect.amount ?? 0;
        if (effect.amountSource === 'hostPower' && host !== undefined) {
          amount = Math.max(
            0,
            host.zone === 'battlefield'
              ? powerOf(current.state, host.oid)
              : host.card.kind === 'creature'
                ? host.card.power
                : 0,
          );
        } else if (effect.amountSource === 'hostToughness' && host !== undefined) {
          amount = Math.max(
            0,
            host.zone === 'battlefield'
              ? toughnessOf(current.state, host.oid)
              : host.card.kind === 'creature'
                ? host.card.toughness
                : 0,
          );
        } else if (effect.amountSource === 'triggeringDamage') {
          amount = Math.max(0, ctx.triggeringDamageAmount ?? effect.amount ?? 0);
        } else if (effect.amountSource === 'auraCounters') {
          const src = tryObject(current.state, ctx.sourceOid);
          const ckind = (effect.counterName ?? 'charge') as CounterKind;
          amount = Math.max(0, src?.counters[ckind] ?? 0);
        }
        if (amount <= 0) return current;
        return applyDamage(current, [
          makeNoncombatDamage(current.state, ctx.sourceOid, { kind: 'player', player: recipient }, amount),
        ]);
      }

      case 'hostControllerLosesLife': {
        const host = hostOid !== undefined ? tryObject(current.state, hostOid) : undefined;
        const recipient: PlayerId =
          host !== undefined
            ? host.zone === 'battlefield'
              ? controllerOf(current.state, host.oid)
              : (host.lastKnownController ?? host.controller)
            : opponentOf(ctx.controller);
        let amount = effect.amount ?? 1;
        if (effect.amountSource === 'hostPower' && host !== undefined) {
          amount = Math.max(
            0,
            host.zone === 'battlefield'
              ? powerOf(current.state, host.oid)
              : host.card.kind === 'creature'
                ? host.card.power
                : 0,
          );
        } else if (effect.amountSource === 'triggeringDamage') {
          amount = Math.max(0, ctx.triggeringDamageAmount ?? 0);
        }
        if (amount > 0) current = loseLife(current, recipient, amount);
        if (effect.gainHostToughnessLife === true && host !== undefined) {
          const tough = Math.max(
            0,
            host.zone === 'battlefield'
              ? toughnessOf(current.state, host.oid)
              : host.card.kind === 'creature'
                ? host.card.toughness
                : 0,
          );
          if (tough > 0) current = gainLife(current, ctx.controller, tough, false);
        }
        return current;
      }

      case 'doubleHostPlusCounters': {
        if (hostOid === undefined) return current;
        const host = tryObject(current.state, hostOid);
        if (host === undefined || host.zone !== 'battlefield') return current;
        const existing = host.counters.plusOnePlusOne ?? 0;
        if (existing > 0) {
          current = placeCounters(current, hostOid, 'plusOnePlusOne', existing, ctx.controller);
        }
        if (
          effect.drawIfPowerAtLeast !== undefined &&
          powerOf(current.state, hostOid) >= effect.drawIfPowerAtLeast
        ) {
          current = drawCards(current, ctx.controller, 1);
        }
        return current;
      }

      case 'returnHostToBattlefieldTapped': {
        if (hostOid === undefined) return current;
        const host = tryObject(current.state, hostOid);
        if (host === undefined || host.zone !== 'graveyard') return current;
        current = moveObject(current, hostOid, 'battlefield', { controller: host.owner });
        return tapObject(current, hostOid);
      }

      case 'returnHostToOwnerHand': {
        if (hostOid === undefined) return current;
        const host = tryObject(current.state, hostOid);
        if (host === undefined || host.zone !== 'graveyard') return current;
        return moveObject(current, hostOid, 'hand');
      }

      case 'manifestTopCard': {
        const lib = playerOf(current.state, ctx.controller).library;
        if (lib.length === 0) return current;
        const topOid = lib[0]!;
        current = moveObject(current, topOid, 'battlefield', { controller: ctx.controller });
        const moved = tryObject(current.state, topOid);
        if (moved !== undefined) {
          current = withState(current, putObject(current.state, { ...moved, faceDown: true }));
        }
        return current;
      }

      case 'suspectHost': {
        if (hostOid === undefined) return current;
        const host = tryObject(current.state, hostOid);
        if (host === undefined || host.zone !== 'battlefield') return current;
        return withState(current, putObject(current.state, { ...host, suspected: true }));
      }

      case 'untapHostIfSubtype': {
        if (hostOid === undefined) return current;
        const host = tryObject(current.state, hostOid);
        if (host === undefined || host.zone !== 'battlefield') return current;
        const subtypes = effect.subtypes ?? [];
        if (subtypes.some((st) => hasSubtype(current.state, hostOid, st))) {
          return untapObject(current, hostOid);
        }
        return current;
      }

      case 'hostCantBeBlockedThisTurn': {
        if (hostOid === undefined) return current;
        const host = tryObject(current.state, hostOid);
        if (host === undefined || host.zone !== 'battlefield') return current;
        if (effect.maxPower !== undefined && powerOf(current.state, hostOid) > effect.maxPower) {
          return current;
        }
        return withState(
          current,
          addEndOfTurnAbilityChange(current.state, ctx.sourceOid, hostOid, { cantBeBlocked: true }),
        );
      }

      case 'putAuraCounter': {
        const src = tryObject(current.state, ctx.sourceOid);
        if (src === undefined || src.zone !== 'battlefield') return current;
        const amount =
          effect.amountSource === 'triggeringDamage'
            ? Math.max(0, ctx.triggeringDamageAmount ?? 0)
            : (effect.amount ?? 1);
        if (amount <= 0) return current;
        return placeCounters(
          current,
          ctx.sourceOid,
          (effect.counterName ?? 'charge') as CounterKind,
          amount,
          ctx.controller,
        );
      }

      case 'removeAuraCounterGainLife': {
        const src = tryObject(current.state, ctx.sourceOid);
        if (src === undefined || src.zone !== 'battlefield') return current;
        const ckind = (effect.counterName ?? 'charge') as CounterKind;
        const curCount = src.counters[ckind] ?? 0;
        if (curCount <= 0) return current;
        const nextCounters = { ...src.counters, [ckind]: curCount - 1 };
        current = withState(current, putObject(current.state, { ...src, counters: nextCounters }));
        return gainLife(current, ctx.controller, effect.amount ?? 1, false);
      }

      case 'discover': {
        const maxMv = effect.amount ?? 3;
        const lib = [...playerOf(current.state, ctx.controller).library];
        for (const oid of lib) {
          const obj = lookupObject(current.state.objects, oid);
          if (obj === undefined || obj.card.kind === 'land') continue;
          if (cardManaValue(obj.card) <= maxMv) {
            return moveObject(current, oid, 'hand');
          }
        }
        return current;
      }

      case 'bounceTargetOpponentCreature': {
        const target = ctx.target;
        if (target?.kind === 'permanent') {
          const obj = tryObject(current.state, target.oid);
          if (obj !== undefined && obj.zone === 'battlefield') {
            return moveObject(current, target.oid, 'hand');
          }
        }
        return current;
      }

      case 'destroyTargetOpponentArtifact': {
        const target = ctx.target;
        if (target?.kind === 'permanent') {
          const obj = tryObject(current.state, target.oid);
          if (obj !== undefined && obj.zone === 'battlefield') {
            return destroyPermanent(current, target.oid, 'destroyEffect');
          }
        }
        return current;
      }

      case 'searchBasicLandToBattlefieldTapped': {
        const lib = playerOf(current.state, ctx.controller).library;
        const found = lib.find((oid) => {
          const obj = lookupObject(current.state.objects, oid);
          return obj !== undefined && obj.card.kind === 'land' && obj.card.supertypes.includes('basic');
        });
        if (found !== undefined) {
          current = moveObject(current, found, 'battlefield', { controller: ctx.controller });
          current = tapObject(current, found);
        }
        return shuffleLibrary(current, ctx.controller);
      }

      case 'searchCreatureToBattlefield': {
        const host = hostOid !== undefined ? tryObject(current.state, hostOid) : undefined;
        const searcher = host !== undefined ? (host.lastKnownController ?? host.controller) : ctx.controller;
        const lib = playerOf(current.state, searcher).library;
        const found = lib.find((oid) => lookupObject(current.state.objects, oid)?.card.kind === 'creature');
        if (found !== undefined) {
          current = moveObject(current, found, 'battlefield', { controller: searcher });
        }
        return shuffleLibrary(current, searcher);
      }

      case 'gainLifeEqualToTriggeringDamage': {
        const dmg = Math.max(0, ctx.triggeringDamageAmount ?? 0);
        return dmg > 0 ? gainLife(current, ctx.controller, dmg, false) : current;
      }

      case 'putMinusCounterOnHost': {
        if (hostOid === undefined) return current;
        const host = tryObject(current.state, hostOid);
        if (host === undefined || host.zone !== 'battlefield') return current;
        return placeCounters(current, hostOid, 'minusOneMinusOne', effect.amount ?? 1, ctx.controller);
      }
    }
  },
};

const auraBreathOfFury: EffectExecution<'auraBreathOfFury'> = {
  recheck: 'untargeted',
  apply(_effect, ctx) {
    let current = ctx.trace;
    const src = tryObject(current.state, ctx.sourceOid);
    if (src === undefined || !isAuraCard(src.card)) return current;
    const hostOid = resolveHostOid(current.state, ctx.sourceOid, ctx.triggeringCreature);
    if (hostOid === undefined) return current;
    const host = tryObject(current.state, hostOid);
    if (host === undefined || host.zone !== 'battlefield') return current;

    const nextHost = current.state.battlefield.find((oid) => {
      if (oid === hostOid) return false;
      return (
        controllerOf(current.state, oid) === ctx.controller &&
        isCreatureObject(current.state, oid) &&
        isLegalAuraEntryHost(current.state, src.card, oid, ctx.controller)
      );
    });

    current = sacrificePermanent(current, hostOid, controllerOf(current.state, hostOid));
    if (nextHost === undefined) return current;

    const srcAfter = tryObject(current.state, ctx.sourceOid);
    if (srcAfter === undefined || srcAfter.zone !== 'battlefield') return current;
    current = attachAuraTo(current, ctx.sourceOid, nextHost);

    for (const oid of current.state.battlefield) {
      if (controllerOf(current.state, oid) === ctx.controller && isCreatureObject(current.state, oid)) {
        current = untapObject(current, oid);
      }
    }
    return withState(current, {
      ...current.state,
      turn: {
        ...current.state.turn,
        additionalCombatPhases: (current.state.turn.additionalCombatPhases ?? 0) + 1,
      },
    });
  },
};

const auraShiftingShadow: EffectExecution<'auraShiftingShadow'> = {
  recheck: 'untargeted',
  apply(_effect, ctx) {
    let current = ctx.trace;
    const hostOid = resolveHostOid(current.state, ctx.sourceOid, ctx.triggeringCreature);
    if (hostOid === undefined) return current;
    const host = tryObject(current.state, hostOid);
    if (host === undefined || host.zone !== 'battlefield') return current;
    const hostController = controllerOf(current.state, hostOid);

    current = destroyPermanent(current, hostOid, 'destroyEffect');
    const lib = [...playerOf(current.state, hostController).library];
    const found = lib.find((oid) => lookupObject(current.state.objects, oid)?.card.kind === 'creature');
    if (found !== undefined) {
      current = moveObject(current, found, 'battlefield', { controller: hostController });
      const src = tryObject(current.state, ctx.sourceOid);
      if (src !== undefined && src.zone === 'battlefield') {
        current = attachAuraTo(current, ctx.sourceOid, found);
      }
    }
    return shuffleLibrary(current, hostController);
  },
};

const auraAddManaEqualToHostManaCost: EffectExecution<'auraAddManaEqualToHostManaCost'> = {
  recheck: 'untargeted',
  apply(_effect, ctx) {
    const hostOid = resolveHostOid(ctx.trace.state, ctx.sourceOid, ctx.triggeringCreature);
    if (hostOid === undefined) return ctx.trace;
    const host = tryObject(ctx.trace.state, hostOid);
    if (host === undefined || host.zone !== 'battlefield' || !('manaCost' in host.card)) return ctx.trace;
    const mc = host.card.manaCost;
    return addManaCounts(ctx.trace, ctx.controller, ctx.sourceOid, [
      ['C', mc.generic + (mc.C ?? 0)],
      ['W', mc.W],
      ['U', mc.U],
      ['B', mc.B],
      ['R', mc.R],
      ['G', mc.G],
    ]);
  },
};

const auraReturnSelfAndPutCountersOnHost: EffectExecution<'auraReturnSelfAndPutCountersOnHost'> = {
  recheck: 'untargeted',
  apply(effect, ctx) {
    let current = ctx.trace;
    const hostOid =
      ctx.target?.kind === 'permanent'
        ? ctx.target.oid
        : resolveHostOid(current.state, ctx.sourceOid, ctx.triggeringCreature);
    if (hostOid === undefined) return current;
    const host = tryObject(current.state, hostOid);
    if (host === undefined || host.zone !== 'battlefield') return current;
    current = placeCounters(current, hostOid, 'plusOnePlusOne', effect.count, ctx.controller);
    const src = tryObject(current.state, ctx.sourceOid);
    if (src !== undefined && src.zone === 'battlefield') {
      current = moveObject(current, ctx.sourceOid, 'hand');
    }
    return current;
  },
};

const auraEnchantedPlayerAction: EffectExecution<'auraEnchantedPlayerAction'> = {
  recheck: 'untargeted',
  apply(effect, ctx) {
    let current = ctx.trace;
    const enchantedPlayer = resolveEnchantedPlayer(current.state, ctx.sourceOid, ctx.controller);

    switch (effect.action) {
      case 'loseHalfLifeRoundedUp': {
        const life = playerOf(current.state, enchantedPlayer).life;
        const loss = Math.ceil(Math.max(0, life) / 2);
        return loss > 0 ? loseLife(current, enchantedPlayer, loss) : current;
      }

      case 'opponentLosesLifeDrawAndGain': {
        const amt = effect.amount ?? 2;
        current = loseLife(current, enchantedPlayer, amt);
        current = drawCards(current, ctx.controller, 1);
        return gainLife(current, ctx.controller, amt, false);
      }

      case 'bothDrawCard': {
        current = drawCards(current, ctx.controller, 1);
        return drawCards(current, enchantedPlayer, 1);
      }

      case 'attachSelfToAttackingPlayer': {
        const src = tryObject(current.state, ctx.sourceOid);
        if (src === undefined || src.zone !== 'battlefield') return current;
        const attacker = current.state.turn.active;
        if (attacker === ctx.controller) return current;
        return withState(current, putObject(current.state, { ...src, attachedToPlayer: attacker }));
      }

      case 'additionalUpkeep':
      case 'additionalBeginningPhase': {
        return current;
      }

      case 'createClueFoodJunk': {
        current = createToken(current, enchantedPlayer, STANDARD_CLUE_TOKEN);
        current = createToken(current, enchantedPlayer, STANDARD_FOOD_TOKEN);
        current = createToken(current, enchantedPlayer, JUNK_TOKEN);
        return current;
      }
    }
  },
};

const auraHostCombatOrUtilityAction: EffectExecution<'auraHostCombatOrUtilityAction'> = {
  recheck: 'untargeted',
  apply(effect, ctx) {
    let current = ctx.trace;
    const hostOid = resolveHostOid(current.state, ctx.sourceOid, ctx.triggeringCreature);

    switch (effect.action) {
      case 'attachToEnteringCreature': {
        const entering = ctx.triggeringCreature;
        if (entering === undefined) return current;
        const src = tryObject(current.state, ctx.sourceOid);
        if (src === undefined || src.zone !== 'battlefield' || !isAuraCard(src.card)) return current;
        if (effect.opponentsOnly === true && controllerOf(current.state, entering) === ctx.controller) {
          return current;
        }
        if (!isLegalAuraEntryHost(current.state, src.card, entering, ctx.controller)) return current;
        return attachAuraTo(current, ctx.sourceOid, entering);
      }

      case 'pumpHostUntilEot': {
        if (hostOid === undefined) return current;
        const host = tryObject(current.state, hostOid);
        if (host === undefined || host.zone !== 'battlefield') return current;
        let mult = 1;
        if (effect.perCountKind === 'attackingCreatures') {
          mult = current.state.combat?.attacks.length ?? 0;
        } else if (effect.perCountKind === 'controlledCreatures') {
          mult = current.state.battlefield.filter(
            (oid) =>
              controllerOf(current.state, oid) === ctx.controller && isCreatureObject(current.state, oid),
          ).length;
        } else if (effect.perCountKind === 'blockers') {
          mult = (current.state.combat?.blocks ?? []).filter((b) => b.attacker === hostOid).length;
        }
        const p = (effect.power ?? 0) * mult;
        const t = (effect.toughness ?? 0) * mult;
        if (p !== 0 || t !== 0) {
          current = withState(current, addEndOfTurnPtMod(current.state, ctx.sourceOid, hostOid, p, t));
        }
        if (effect.keyword !== undefined) {
          current = withState(
            current,
            addEndOfTurnAbilityChange(current.state, ctx.sourceOid, hostOid, {
              addKeywords: [effect.keyword as Keyword],
            }),
          );
        }
        return current;
      }

      case 'allNonSubtypeGetStatsUntilEot': {
        const st = effect.subtype ?? 'Demon';
        const p = effect.power ?? -2;
        const t = effect.toughness ?? -2;
        for (const oid of current.state.battlefield) {
          if (isCreatureObject(current.state, oid) && !hasSubtype(current.state, oid, st)) {
            current = withState(current, addEndOfTurnPtMod(current.state, ctx.sourceOid, oid, p, t));
          }
        }
        return current;
      }

      case 'createToken': {
        const spec = effect.token !== undefined ? makeToken34b(effect.token) : SPIRIT_11_FLYING_TOKEN;
        return createToken(current, ctx.controller, spec);
      }

      case 'createCopyTokenExileAtEoc': {
        if (hostOid === undefined) return current;
        const host = tryObject(current.state, hostOid);
        if (host === undefined || host.zone !== 'battlefield') return current;
        return createCopiedToken(current, ctx.controller, host.card);
      }

      case 'hostDealsPowerDamageToTargetNoCombat': {
        if (hostOid === undefined) return current;
        const target = ctx.target;
        if (target?.kind !== 'permanent') return current;
        const p = Math.max(0, powerOf(current.state, hostOid));
        if (p > 0) {
          current = applyDamage(current, [
            makeNoncombatDamage(current.state, hostOid, { kind: 'permanent', oid: target.oid }, p),
          ]);
        }
        return current;
      }

      case 'hostDealsPowerDamageToEachCreature': {
        const host = hostOid !== undefined ? tryObject(current.state, hostOid) : undefined;
        const p = Math.max(
          0,
          hostOid !== undefined && host?.zone === 'battlefield'
            ? powerOf(current.state, hostOid)
            : host?.card.kind === 'creature'
              ? host.card.power
              : 0,
        );
        if (p <= 0) return current;
        const instances: DamageInstance[] = [];
        for (const oid of current.state.battlefield) {
          if (isCreatureObject(current.state, oid)) {
            instances.push(makeNoncombatDamage(current.state, ctx.sourceOid, { kind: 'permanent', oid }, p));
          }
        }
        return instances.length > 0 ? applyDamage(current, instances) : current;
      }

      case 'addAdditionalLandMana': {
        const color: ManaColor = effect.color ?? 'G';
        const host = hostOid !== undefined ? tryObject(current.state, hostOid) : undefined;
        const recipient =
          host !== undefined && host.zone === 'battlefield'
            ? controllerOf(current.state, hostOid!)
            : ctx.controller;
        let amount = 1;
        if (effect.subtype !== undefined) {
          amount = current.state.battlefield.filter((oid) =>
            hasSubtype(current.state, oid, effect.subtype!),
          ).length;
        }
        if (amount <= 0) return current;
        return addManaToPool(current, recipient, ctx.sourceOid, color, amount);
      }

      case 'grantProtectionFromChosenColorUntilEot': {
        const src = tryObject(current.state, ctx.sourceOid);
        const chosen = src?.chosenColors?.[0];
        const target = ctx.target;
        if (chosen === undefined || target?.kind !== 'permanent') return current;
        return withState(
          current,
          addEndOfTurnAbilityChange(current.state, ctx.sourceOid, target.oid, {
            addKeywordAbilities: [{ kind: 'protection', quality: { kind: 'color', color: chosen } }],
          }),
        );
      }

      case 'preventNextDamageRedirectToTarget':
      case 'preventNextDamageFromSource': {
        if (hostOid === undefined) return current;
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
            toPermanent: hostOid,
            toController: null,
            toPermanentCardType: null,
            fromSource: null,
            fromSpellSource: null,
            combatOnly: false,
          },
          modification: {
            kind: 'preventDamage',
            amount: effect.action === 'preventNextDamageRedirectToTarget' ? 1 : 'all',
          },
        };
        return withState(current, {
          ...state,
          nextId: state.nextId + 1,
          replacements: [...state.replacements, shield],
        });
      }

      case 'regenerateHost': {
        if (hostOid === undefined) return current;
        const host = tryObject(current.state, hostOid);
        if (host === undefined || host.zone !== 'battlefield') return current;
        return createRegenerationShield(current, hostOid, ctx.controller);
      }

      case 'gainControlOfHostUntilEot': {
        if (hostOid === undefined) return current;
        const host = tryObject(current.state, hostOid);
        if (host === undefined || host.zone !== 'battlefield') return current;
        if (effect.untap === true) current = untapObject(current, hostOid);
        return withState(current, addEndOfTurnControl(current.state, ctx.sourceOid, hostOid, ctx.controller));
      }

      case 'animateHostLandUntilEot': {
        if (hostOid === undefined) return current;
        const host = tryObject(current.state, hostOid);
        if (host === undefined || host.zone !== 'battlefield') return current;
        const typeEff: TypeChangeEffect = {
          id: continuousEffectId(current.state.nextId),
          timestamp: current.state.nextId,
          sourceOid: ctx.sourceOid,
          duration: 'endOfTurn',
          affects: onlyObject(hostOid),
          enabledWhile: null,
          kind: 'typeChange',
          layer: '4',
          addTypes: ['creature'],
          removeTypes: [],
          addSubtypes: effect.subtype !== undefined ? [effect.subtype] : [],
          removeAllSubtypes: false,
        };
        const ptEff: PtSetEffect = {
          id: continuousEffectId(current.state.nextId + 1),
          timestamp: current.state.nextId + 1,
          sourceOid: ctx.sourceOid,
          duration: 'endOfTurn',
          affects: onlyObject(hostOid),
          enabledWhile: null,
          kind: 'ptSet',
          layer: '7b',
          power: effect.power ?? 2,
          toughness: effect.toughness ?? 5,
        };
        return withState(current, {
          ...current.state,
          nextId: current.state.nextId + 2,
          continuous: [...current.state.continuous, typeEff, ptEff],
        });
      }
    }
  },
};

const auraModalHostAction: EffectExecution<'auraModalHostAction'> = {
  recheck: 'untargeted',
  apply(effect, ctx) {
    const current = ctx.trace;
    if (effect.variant === 'destroyHostOrGainLife') {
      const hostOid = resolveHostOid(current.state, ctx.sourceOid, ctx.triggeringCreature);
      if (hostOid !== undefined) {
        const host = tryObject(current.state, hostOid);
        if (
          host !== undefined &&
          host.zone === 'battlefield' &&
          controllerOf(current.state, hostOid) !== ctx.controller
        ) {
          return destroyPermanent(current, hostOid, 'destroyEffect');
        }
      }
      return gainLife(current, ctx.controller, effect.amount, false);
    }
    const target = ctx.target;
    if (target?.kind === 'player') {
      if (target.player !== ctx.controller) {
        return applyDamage(current, [
          makeNoncombatDamage(
            current.state,
            ctx.sourceOid,
            { kind: 'player', player: target.player },
            effect.amount,
          ),
        ]);
      }
      return gainLife(current, target.player, effect.amount, false);
    }
    return gainLife(current, ctx.controller, effect.amount, false);
  },
};

const auraGraveyardOrZoneReturnAction: EffectExecution<'auraGraveyardOrZoneReturnAction'> = {
  recheck: 'untargeted',
  apply(effect, ctx) {
    let current = ctx.trace;
    const src = tryObject(current.state, ctx.sourceOid);
    if (src !== undefined && src.zone === 'graveyard') {
      if (effect.destination === 'hand') {
        current = moveObject(current, ctx.sourceOid, 'hand');
      } else if (isAuraCard(src.card)) {
        const legalHost = current.state.battlefield.find((oid) =>
          isLegalAuraEntryHost(current.state, src.card, oid, ctx.controller),
        );
        if (legalHost !== undefined) {
          current = moveObject(current, ctx.sourceOid, 'battlefield', {
            controller: ctx.controller,
            auraHost: legalHost,
          });
        }
      }
    }
    if (effect.createToken !== undefined) {
      current = createToken(current, ctx.controller, makeToken34b(effect.createToken));
    }
    return current;
  },
};

export const pareto34bAttachmentAuraExecution = {
  auraTapHostAndSecondary,
  auraHostTriggerAction,
  auraBreathOfFury,
  auraShiftingShadow,
  auraAddManaEqualToHostManaCost,
  auraReturnSelfAndPutCountersOnHost,
  auraEnchantedPlayerAction,
  auraHostCombatOrUtilityAction,
  auraModalHostAction,
  auraGraveyardOrZoneReturnAction,
} as const;
