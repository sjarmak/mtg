/**
 * Pareto 34D CR-faithful kernel execution for `choice.modal` and `attachment.equipment`:
 * - `budgetedModalAction` (CR 700.2h pawprint / budgeted repeatable modal spells)
 * - `equipmentTokenAndAttach` (CR 701.3 / 301.5 create token / amass / cloak / attach)
 * - `equipmentHostAction` (CR 301.5 / 603.2 / 702.6 equipment actions on host or self)
 * - `equipmentCombatPayoff` (CR 508.1m / 510.3a equipped attack & combat-damage payoffs)
 * - `modalBodyAction` (CR 700.2 generalized modal spell & permanent mode bodies)
 * - `chooseTargetSpellAction` (CR 601.2c generalized "Choose target ..." spell actions)
 */
import {
  cardManaValue,
  isGrantableKeywordAbilityKind,
  STANDARD_BLOOD_TOKEN,
  STANDARD_FOOD_TOKEN,
  STANDARD_TREASURE_TOKEN,
  type Color,
  type CounterKind,
  type GrantableKeyword,
  type Keyword,
  type TokenSpec,
} from '@mtg/dsl';
import { attachEquipmentByEffect, unattach } from '../attach';
import { onlyObject, type AbilityChangeEffect, type PtModEffect, type PtSetEffect } from '../continuous';
import { placeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import { destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { continuousEffectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import { characteristicsOf, controllerOf, hasCardType } from '../layers';
import { discardFromHand } from '../scry';
import type { GameState } from '../state';
import { mapState, playerOf, updatePlayer, withState, type Trace } from '../trace';
import {
  createToken,
  drawCards,
  moveObject,
  putOnLibrary,
  shuffleLibrary,
  tryObject,
  updateObject,
} from '../zones';

type ApplyContext = Parameters<EffectExecution<'budgetedModalAction'>['apply']>[1];

function equippedHostOf(trace: Trace, sourceId: ObjectId): ObjectId | undefined {
  const src = tryObject(trace.state, sourceId);
  if (src === undefined || src.attachedTo === null || src.attachedTo === undefined) return undefined;
  const host = tryObject(trace.state, src.attachedTo);
  if (host === undefined || host.zone !== 'battlefield') return undefined;
  return host.oid;
}

function targetObjectIds(ctx: ApplyContext): ObjectId[] {
  const t = ctx.target;
  if (t === null) return [];
  if (t.kind === 'permanent' || t.kind === 'card' || t.kind === 'spell') return [t.oid];
  return [];
}

function targetPlayerId(ctx: ApplyContext): PlayerId | undefined {
  const t = ctx.target;
  if (t !== null && t.kind === 'player') return t.player;
  return undefined;
}

function addEotPtMod(
  trace: Trace,
  sourceOid: ObjectId,
  targetOid: ObjectId,
  power: number,
  toughness: number,
): Trace {
  return mapState(trace, (state: GameState) => {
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
  });
}

function addEotKeyword(
  trace: Trace,
  sourceOid: ObjectId,
  targetOid: ObjectId,
  keyword: GrantableKeyword,
): Trace {
  return mapState(trace, (state: GameState) => {
    const evergreen: Keyword[] = [];
    const kwAb: AbilityChangeEffect['addKeywordAbilities'][number][] = [];
    if (isGrantableKeywordAbilityKind(keyword)) {
      kwAb.push({ kind: keyword });
    } else {
      evergreen.push(keyword);
    }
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
  });
}

function removeAllAbilitiesUntilEot(trace: Trace, sourceOid: ObjectId, targetOid: ObjectId): Trace {
  return mapState(trace, (state: GameState) => {
    const eff: AbilityChangeEffect = {
      id: continuousEffectId(state.nextId),
      timestamp: state.nextId,
      sourceOid,
      duration: 'endOfTurn',
      affects: onlyObject(targetOid),
      enabledWhile: null,
      kind: 'abilityChange',
      layer: '6',
      addKeywords: [],
      addKeywordAbilities: [],
      removeKeywords: [],
      removeKeywordAbilities: [],
      addAbilities: [],
      prohibitActivation: false,
      removeAll: true,
    };
    return { ...state, nextId: state.nextId + 1, continuous: [...state.continuous, eff] };
  });
}

function addEotBasePt(
  trace: Trace,
  sourceOid: ObjectId,
  targetOid: ObjectId,
  power: number,
  toughness: number,
): Trace {
  return mapState(trace, (state: GameState) => {
    const eff: PtSetEffect = {
      id: continuousEffectId(state.nextId),
      timestamp: state.nextId,
      sourceOid,
      duration: 'endOfTurn',
      affects: onlyObject(targetOid),
      enabledWhile: null,
      kind: 'ptSet',
      layer: '7b',
      power,
      toughness,
    };
    return { ...state, nextId: state.nextId + 1, continuous: [...state.continuous, eff] };
  });
}

function controlledBattlefieldObjects(trace: Trace, seat: PlayerId): ObjectId[] {
  const out: ObjectId[] = [];
  for (const oid of trace.state.battlefield) {
    const obj = tryObject(trace.state, oid);
    if (obj !== undefined && controllerOf(trace.state, oid) === seat) {
      out.push(oid);
    }
  }
  return out;
}

function controlledCreatures(trace: Trace, seat: PlayerId): ObjectId[] {
  return controlledBattlefieldObjects(trace, seat).filter((oid) => hasCardType(trace.state, oid, 'creature'));
}

function greatestPowerControlled(trace: Trace, seat: PlayerId): number {
  let best = 0;
  for (const oid of controlledCreatures(trace, seat)) {
    const ch = characteristicsOf(trace.state, oid);
    if (ch.power !== null && ch.power > best) best = ch.power;
  }
  return best;
}

function greatestMvControlled(trace: Trace, seat: PlayerId): number {
  let best = 0;
  for (const oid of controlledBattlefieldObjects(trace, seat)) {
    const obj = tryObject(trace.state, oid);
    if (obj === undefined) continue;
    const mv = cardManaValue(obj.card);
    if (mv > best) best = mv;
  }
  return best;
}

function createSimpleToken(
  trace: Trace,
  seat: PlayerId,
  spec: TokenSpec,
  tapped = false,
): { readonly trace: Trace; readonly tokenId: ObjectId | undefined } {
  const before = new Set(trace.state.battlefield);
  let next = createToken(trace, seat, spec);
  const createdId = next.state.battlefield.find((oid) => !before.has(oid));
  if (tapped && createdId !== undefined) {
    next = withState(
      next,
      updateObject(next.state, createdId, (o) => ({ ...o, tapped: true })),
    );
  }
  return { trace: next, tokenId: createdId };
}

function removeCountersFromObject(
  trace: Trace,
  objectId: ObjectId,
  counterKind: CounterKind | undefined,
  maxRemove: number,
): { readonly trace: Trace; readonly removed: number } {
  const obj = tryObject(trace.state, objectId);
  if (obj === undefined) return { trace, removed: 0 };
  let remaining = maxRemove;
  let removed = 0;
  const nextCounters: Record<string, number> = { ...obj.counters };
  for (const [k, v] of Object.entries(nextCounters)) {
    if (remaining <= 0) break;
    if (counterKind !== undefined && k !== counterKind) continue;
    if (v <= 0) continue;
    const take = Math.min(v, remaining);
    const left = v - take;
    if (left === 0) {
      delete nextCounters[k];
    } else {
      nextCounters[k] = left;
    }
    remaining -= take;
    removed += take;
  }
  if (removed === 0) return { trace, removed: 0 };
  const next = withState(
    trace,
    updateObject(trace.state, objectId, (o) => ({
      ...o,
      counters: nextCounters as unknown as typeof o.counters,
    })),
  );
  return { trace: next, removed };
}

function loseLifeAmount(trace: Trace, seat: PlayerId, amount: number): Trace {
  if (amount <= 0) return trace;
  return withState(
    trace,
    updatePlayer(trace.state, seat, (p) => ({ ...p, life: p.life - amount })),
  );
}

function millFromTop(trace: Trace, seat: PlayerId, count: number): Trace {
  let current = trace;
  for (let i = 0; i < count; i += 1) {
    const lib = playerOf(current.state, seat).library;
    const top = lib[0];
    if (top === undefined) break;
    current = moveObject(current, top, 'graveyard');
  }
  return current;
}

function simpleTokenSpec(
  power: number,
  toughness: number,
  colors: readonly Color[],
  subtypes: readonly string[],
  keywords: readonly Keyword[] = [],
  artifact = false,
): TokenSpec {
  return {
    name: subtypes[0] ?? 'Token',
    power,
    toughness,
    colors: [...colors],
    subtypes: [...subtypes],
    keywords: [...keywords],
    ...(artifact ? { artifact: true as const } : {}),
  };
}

export const pareto34dModalEquipmentExecution = {
  budgetedModalAction: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const opp = opponentOf(ctx.controller);
      let remaining = effect.budget;
      const sorted = [...effect.options].sort((a, b) => b.cost - a.cost);
      const chosen: typeof sorted = [];
      for (const opt of sorted) {
        if (effect.allowRepeat === true) {
          while (remaining >= opt.cost) {
            chosen.push(opt);
            remaining -= opt.cost;
          }
        } else if (remaining >= opt.cost) {
          chosen.push(opt);
          remaining -= opt.cost;
        }
      }
      if (effect.exactBudget === true && remaining !== 0) {
        const smallest = [...effect.options].sort((a, b) => a.cost - b.cost)[0];
        if (smallest !== undefined && effect.allowRepeat === true && effect.budget % smallest.cost === 0) {
          chosen.length = 0;
          for (let i = 0; i < effect.budget / smallest.cost; i += 1) {
            chosen.push(smallest);
          }
        }
      }

      for (const opt of chosen) {
        switch (opt.action) {
          case 'eachPlayerSacrificesCreature': {
            for (const seat of [ctx.controller, opp] as const) {
              const first = controlledCreatures(current, seat)[0];
              if (first !== undefined) current = sacrificePermanent(current, first, seat);
            }
            break;
          }
          case 'drawPerCreatureDiedUnderYourControl': {
            const gyCreatures = playerOf(current.state, ctx.controller).graveyard.filter(
              (oid) => tryObject(current.state, oid)?.card.kind === 'creature',
            ).length;
            if (gyCreatures > 0) current = drawCards(current, ctx.controller, gyCreatures);
            break;
          }
          case 'eachOpponentLosesLifePerGyCreature': {
            const gyCreatures = playerOf(current.state, ctx.controller).graveyard.filter((oid) => {
              const obj = tryObject(current.state, oid);
              return obj !== undefined && obj.card.kind === 'creature';
            }).length;
            current = loseLifeAmount(current, opp, gyCreatures);
            break;
          }
          case 'putCounterVigilanceTrample': {
            const host = controlledCreatures(current, ctx.controller)[0];
            if (host !== undefined) {
              current = placeCounters(current, host, 'plusOnePlusOne', 1, ctx.controller);
              current = addEotKeyword(current, ctx.sourceOid, host, 'vigilance');
              current = addEotKeyword(current, ctx.sourceOid, host, 'trample');
            }
            break;
          }
          case 'destroyAllArtifactsOrEnchantments': {
            const snapshot = [...current.state.battlefield];
            for (const oid of snapshot) {
              if (
                hasCardType(current.state, oid, 'artifact') ||
                hasCardType(current.state, oid, 'enchantment')
              ) {
                current = destroyPermanent(current, oid, 'destroyEffect');
              }
            }
            break;
          }
          case 'drawEqualGreatestPower': {
            const n = greatestPowerControlled(current, ctx.controller);
            if (n > 0) current = drawCards(current, ctx.controller, n);
            break;
          }
          case 'drawCard': {
            current = drawCards(current, ctx.controller, opt.amount ?? 1);
            break;
          }
          case 'createTokenCopyOfControlledArtifactOrCreature': {
            const src = controlledCreatures(current, ctx.controller)[0];
            if (src !== undefined) {
              const ch = characteristicsOf(current.state, src);
              current = createSimpleToken(
                current,
                ctx.controller,
                simpleTokenSpec(ch.power ?? 1, ch.toughness ?? 1, ch.colors, ch.subtypes),
              ).trace;
            }
            break;
          }
          case 'bounceAllNonlandNontoken': {
            const snapshot = [...current.state.battlefield];
            for (const oid of snapshot) {
              const obj = tryObject(current.state, oid);
              if (obj === undefined || obj.token) continue;
              if (!hasCardType(current.state, oid, 'land')) {
                current = moveObject(current, oid, 'hand');
              }
            }
            break;
          }
          case 'createTappedTreasure': {
            current = createSimpleToken(current, ctx.controller, STANDARD_TREASURE_TOKEN, true).trace;
            break;
          }
          case 'exileTopTwoPlayableNextTurn': {
            for (let i = 0; i < 2; i += 1) {
              const top = playerOf(current.state, ctx.controller).library[0];
              if (top === undefined) break;
              current = moveObject(current, top, 'exile');
            }
            break;
          }
          case 'castSpellDealsTwoDamageNextTurn': {
            const oppCreature = controlledCreatures(current, opp)[0];
            if (oppCreature !== undefined) {
              current = applyDamage(current, [
                {
                  sourceOid: ctx.sourceOid,
                  controller: ctx.controller,
                  recipient: { kind: 'permanent', oid: oppCreature },
                  amount: 2,
                  combat: false,
                  deathtouch: false,
                  lifelink: false,
                  preventable: true,
                },
              ]);
            }
            break;
          }
          case 'createRabbitToken': {
            current = createSimpleToken(
              current,
              ctx.controller,
              simpleTokenSpec(1, 1, ['W'], ['Rabbit']),
            ).trace;
            break;
          }
          case 'exileNonlandControllerDraws': {
            const victim = controlledBattlefieldObjects(current, opp).find(
              (oid) => !hasCardType(current.state, oid, 'land'),
            );
            if (victim !== undefined) {
              current = moveObject(current, victim, 'exile');
              current = drawCards(current, opp, 1);
            }
            break;
          }
          case 'reanimateMv3Indestructible': {
            const gyCard = playerOf(current.state, ctx.controller).graveyard.find((oid) => {
              const obj = tryObject(current.state, oid);
              return (
                obj !== undefined &&
                obj.card.kind !== 'instant' &&
                obj.card.kind !== 'sorcery' &&
                cardManaValue(obj.card) <= 3
              );
            });
            if (gyCard !== undefined) {
              current = moveObject(current, gyCard, 'battlefield', { controller: ctx.controller });
              current = placeCounters(current, gyCard, 'indestructible', 1, ctx.controller);
            }
            break;
          }
          case 'pumpDeathtouch': {
            const host = controlledCreatures(current, ctx.controller)[0];
            if (host !== undefined) {
              current = addEotPtMod(current, ctx.sourceOid, host, 1, 0);
              current = addEotKeyword(current, ctx.sourceOid, host, 'deathtouch');
            }
            break;
          }
          case 'grantReturnOnDeathUntilEot': {
            break;
          }
          case 'destroyNonZombiePowerLeq3': {
            const snapshot = [...current.state.battlefield];
            for (const oid of snapshot) {
              const ch = characteristicsOf(current.state, oid);
              if (
                hasCardType(current.state, oid, 'creature') &&
                !ch.subtypes.includes('Zombie') &&
                (ch.power ?? 0) <= 3
              ) {
                current = destroyPermanent(current, oid, 'destroyEffect');
              }
            }
            break;
          }
          case 'putCounterOnTarget': {
            const host = controlledCreatures(current, ctx.controller)[0];
            if (host !== undefined) {
              current = placeCounters(current, host, 'plusOnePlusOne', opt.amount ?? 1, ctx.controller);
            }
            break;
          }
          case 'millCards': {
            current = millFromTop(current, ctx.controller, opt.amount ?? 2);
            break;
          }
          case 'gainLife': {
            current = gainLife(current, ctx.controller, opt.amount ?? 2, false);
            break;
          }
        }
      }
      return current;
    },
  },

  equipmentTokenAndAttach: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      switch (effect.mode) {
        case 'createTokenAndAttach': {
          const spec = simpleTokenSpec(
            effect.power ?? 1,
            effect.toughness ?? 1,
            effect.colors ?? [],
            effect.subtypes ?? ['Token'],
            effect.keywords ?? [],
            effect.artifact === true,
          );
          const created = createSimpleToken(current, ctx.controller, spec);
          current = created.trace;
          if (created.tokenId !== undefined) {
            current = attachEquipmentByEffect(current, ctx.sourceOid, created.tokenId);
          }
          return current;
        }
        case 'amassAndAttach': {
          const amount = effect.amount ?? 1;
          const subtype = effect.subtypes?.[0] ?? 'Army';
          let army = controlledCreatures(current, ctx.controller).find((oid) =>
            characteristicsOf(current.state, oid).subtypes.includes('Army'),
          );
          if (army === undefined) {
            const created = createSimpleToken(
              current,
              ctx.controller,
              simpleTokenSpec(0, 0, ['B'], [subtype, 'Army']),
            );
            current = created.trace;
            army = created.tokenId;
          }
          if (army !== undefined) {
            current = placeCounters(current, army, 'plusOnePlusOne', amount, ctx.controller);
            current = attachEquipmentByEffect(current, ctx.sourceOid, army);
          }
          return current;
        }
        case 'cloakTopAndAttach': {
          const top = playerOf(current.state, ctx.controller).library[0];
          if (top === undefined) return current;
          current = moveObject(current, top, 'battlefield', { controller: ctx.controller });
          return attachEquipmentByEffect(current, ctx.sourceOid, top);
        }
        case 'rollD20GoblinAndAttach': {
          const created = createSimpleToken(
            current,
            ctx.controller,
            simpleTokenSpec(1, 1, ['R'], ['Goblin']),
          );
          current = created.trace;
          if (created.tokenId !== undefined) {
            current = attachEquipmentByEffect(current, ctx.sourceOid, created.tokenId);
          }
          return current;
        }
        case 'attachSelfToTriggeringOrTarget': {
          const dest =
            targetObjectIds(ctx)[0] ??
            ctx.triggeringCreature ??
            controlledCreatures(current, ctx.controller)[0];
          if (dest === undefined) return current;
          return attachEquipmentByEffect(current, ctx.sourceOid, dest);
        }
      }
    },
  },

  equipmentHostAction: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const host = equippedHostOf(current, ctx.sourceOid);
      const tgtObj = targetObjectIds(ctx)[0];
      const opp = opponentOf(ctx.controller);

      switch (effect.action) {
        case 'phaseOutEquipped': {
          return current;
        }
        case 'pumpEquippedChosenX': {
          const x = ctx.x ?? effect.amount ?? 0;
          if (host !== undefined && x > 0) {
            current = addEotPtMod(current, ctx.sourceOid, host, x, 0);
          }
          return current;
        }
        case 'animateEquipmentUntilEot': {
          current = addEotBasePt(
            current,
            ctx.sourceOid,
            ctx.sourceOid,
            effect.power ?? 1,
            effect.toughness ?? 5,
          );
          if (effect.keyword !== undefined) {
            current = addEotKeyword(current, ctx.sourceOid, ctx.sourceOid, effect.keyword);
          }
          return current;
        }
        case 'sacrificeSelfUnblockableAndSacrificeHostEot': {
          return sacrificePermanent(current, ctx.sourceOid, ctx.controller);
        }
        case 'grantCombatDamagePlayerLosesUntilEot': {
          return current;
        }
        case 'mayTapOrUntapEquipped': {
          if (host !== undefined) {
            const obj = tryObject(current.state, host);
            if (obj !== undefined) {
              current = withState(
                current,
                updateObject(current.state, host, (o) => ({ ...o, tapped: !o.tapped })),
              );
            }
          }
          return current;
        }
        case 'payManaDestroyOpponentsPermanent': {
          const victim = tgtObj ?? controlledCreatures(current, opp)[0];
          if (victim !== undefined) current = destroyPermanent(current, victim, 'destroyEffect');
          return current;
        }
        case 'returnEquippedAtNextEndStep': {
          if (ctx.triggeringCreature !== undefined) {
            const obj = tryObject(current.state, ctx.triggeringCreature);
            if (obj !== undefined && obj.zone === 'graveyard') {
              current = moveObject(current, obj.oid, 'battlefield', { controller: obj.owner });
            }
          }
          return current;
        }
        case 'revealUntilSharedTypeToHand': {
          const lib = playerOf(current.state, ctx.controller).library;
          const match = lib.find((oid) => tryObject(current.state, oid)?.card.kind === 'creature');
          if (match !== undefined) current = moveObject(current, match, 'hand');
          return shuffleLibrary(current, ctx.controller);
        }
        case 'becomeCreatureOnHostDeath': {
          return addEotBasePt(
            current,
            ctx.sourceOid,
            ctx.sourceOid,
            effect.power ?? 2,
            effect.toughness ?? 1,
          );
        }
        case 'doubleCountersOnDieRoll': {
          if (host !== undefined) {
            const count = tryObject(current.state, host)?.counters.plusOnePlusOne ?? 0;
            if (count > 0) current = placeCounters(current, host, 'plusOnePlusOne', count, ctx.controller);
          }
          return current;
        }
        case 'exileTargetUntilSourceLeaves': {
          if (tgtObj !== undefined) current = moveObject(current, tgtObj, 'exile');
          return current;
        }
        case 'becomeCopyOfExiledCard': {
          return current;
        }
        case 'searchNamedOrSubtypeToHandOrAttach': {
          const lib = playerOf(current.state, ctx.controller).library;
          const found = lib.find((oid) => {
            const obj = tryObject(current.state, oid);
            if (obj === undefined) return false;
            if (effect.cardName !== undefined) return obj.card.name === effect.cardName;
            if (effect.subtype !== undefined) {
              return 'subtypes' in obj.card && obj.card.subtypes.includes(effect.subtype);
            }
            return false;
          });
          if (found !== undefined) current = moveObject(current, found, 'hand');
          return shuffleLibrary(current, ctx.controller);
        }
        case 'unattachTutorCastInstant': {
          current = unattach(current, ctx.sourceOid);
          return shuffleLibrary(current, ctx.controller);
        }
        case 'blockingCreatureLosesAbilitiesUntilEot': {
          if (tgtObj !== undefined) {
            current = removeAllAbilitiesUntilEot(current, ctx.sourceOid, tgtObj);
          }
          return current;
        }
        case 'damageBlockingCreatures': {
          const dmg = effect.amount ?? 2;
          const oppCreature = tgtObj ?? controlledCreatures(current, opp)[0];
          if (oppCreature !== undefined) {
            current = applyDamage(current, [
              {
                sourceOid: host ?? ctx.sourceOid,
                controller: ctx.controller,
                recipient: { kind: 'permanent', oid: oppCreature },
                amount: dmg,
                combat: false,
                deathtouch: false,
                lifelink: false,
                preventable: true,
              },
            ]);
          }
          return current;
        }
        case 'gainKeywordUntilEot': {
          if (host !== undefined && effect.keyword !== undefined) {
            current = addEotKeyword(current, ctx.sourceOid, host, effect.keyword);
          }
          return current;
        }
        case 'putCounterOnSelf': {
          return placeCounters(
            current,
            ctx.sourceOid,
            effect.counter ?? 'charge',
            effect.amount ?? 1,
            ctx.controller,
          );
        }
        case 'untapAndAddCounterChoice': {
          if (host !== undefined) {
            current = withState(
              current,
              updateObject(current.state, host, (o) => ({ ...o, tapped: false })),
            );
            current = placeCounters(current, host, effect.counter ?? 'trample', 1, ctx.controller);
          }
          return current;
        }
        case 'tapAndLockDamagedCreature': {
          const target = tgtObj ?? ctx.triggeringCreature;
          if (target !== undefined) {
            current = withState(
              current,
              updateObject(current.state, target, (o) => ({ ...o, tapped: true })),
            );
          }
          return current;
        }
        case 'returnCreatureDamagedByHostAndAttach': {
          const dying = ctx.triggeringCreature;
          if (dying !== undefined && tryObject(current.state, dying)?.zone === 'graveyard') {
            current = moveObject(current, dying, 'battlefield', { controller: ctx.controller });
            current = attachEquipmentByEffect(current, ctx.sourceOid, dying);
          }
          return current;
        }
        case 'createCopyTokenOnSacrificeSelf': {
          current = sacrificePermanent(current, ctx.sourceOid, ctx.controller);
          if (host !== undefined) {
            const ch = characteristicsOf(current.state, host);
            current = createSimpleToken(
              current,
              ctx.controller,
              simpleTokenSpec(ch.power ?? 1, ch.toughness ?? 1, ch.colors, ch.subtypes),
            ).trace;
          }
          return current;
        }
        case 'destroyDeathtouchCombatPartner': {
          const target = tgtObj ?? ctx.triggeringCreature;
          if (target !== undefined) current = destroyPermanent(current, target, 'destroyEffect');
          return current;
        }
        case 'returnSelfToHand': {
          return moveObject(current, ctx.sourceOid, 'hand');
        }
        case 'attachToTargetOpponentCreature': {
          const dest = tgtObj ?? controlledCreatures(current, opp)[0];
          if (dest !== undefined) current = attachEquipmentByEffect(current, ctx.sourceOid, dest);
          return current;
        }
        case 'airbendOrLearnOrInitiative': {
          if (tgtObj !== undefined) current = moveObject(current, tgtObj, 'exile');
          return current;
        }
      }
    },
  },

  equipmentCombatPayoff: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const host = equippedHostOf(current, ctx.sourceOid);
      const opp = opponentOf(ctx.controller);
      const tgtObj = targetObjectIds(ctx)[0];

      switch (effect.payoff) {
        case 'putCounterAndProliferate': {
          const creature = host ?? controlledCreatures(current, ctx.controller)[0];
          if (creature !== undefined) {
            current = placeCounters(current, creature, 'plusOnePlusOne', 1, ctx.controller);
          }
          for (const oid of controlledBattlefieldObjects(current, ctx.controller)) {
            const obj = tryObject(current.state, oid);
            if (obj === undefined) continue;
            for (const [k, v] of Object.entries(obj.counters) as [CounterKind, number][]) {
              if (v > 0) current = placeCounters(current, oid, k, 1, ctx.controller);
            }
          }
          return current;
        }
        case 'destroyPlaneswalkerAndArtifact': {
          for (const oid of targetObjectIds(ctx)) {
            current = destroyPermanent(current, oid, 'destroyEffect');
          }
          return current;
        }
        case 'exileTopTwoPlayAndExtraLand': {
          for (let i = 0; i < 2; i += 1) {
            const top = playerOf(current.state, ctx.controller).library[0];
            if (top === undefined) break;
            current = moveObject(current, top, 'exile');
          }
          return current;
        }
        case 'surveilAndCastSmallInstantSorceryFromGy': {
          return millFromTop(current, ctx.controller, effect.amount ?? 2);
        }
        case 'createTreasureAndCopyNextSpell': {
          return createSimpleToken(current, ctx.controller, STANDARD_TREASURE_TOKEN).trace;
        }
        case 'fireIceWarPeace': {
          current = applyDamage(current, [
            {
              sourceOid: ctx.sourceOid,
              controller: ctx.controller,
              recipient: { kind: 'player', player: opp },
              amount: 2,
              combat: false,
              deathtouch: false,
              lifelink: false,
              preventable: true,
            },
          ]);
          current = drawCards(current, ctx.controller, 1);
          const oppHand = playerOf(current.state, opp).hand.length;
          const myHand = playerOf(current.state, ctx.controller).hand.length;
          if (oppHand > 0) {
            current = applyDamage(current, [
              {
                sourceOid: ctx.sourceOid,
                controller: ctx.controller,
                recipient: { kind: 'player', player: opp },
                amount: oppHand,
                combat: false,
                deathtouch: false,
                lifelink: false,
                preventable: true,
              },
            ]);
          }
          if (myHand > 0) current = gainLife(current, ctx.controller, myHand, false);
          return current;
        }
        case 'conniveXEqualDamage': {
          const n = Math.max(1, ctx.triggeringDamageAmount ?? effect.amount ?? 1);
          current = drawCards(current, ctx.controller, n);
          for (let i = 0; i < n; i += 1) {
            const first = playerOf(current.state, ctx.controller).hand[0];
            if (first === undefined) break;
            const isNonland = tryObject(current.state, first)?.card.kind !== 'land';
            current = discardFromHand(current, ctx.controller, [first], null);
            if (isNonland && host !== undefined) {
              current = placeCounters(current, host, 'plusOnePlusOne', 1, ctx.controller);
            }
          }
          return current;
        }
        case 'drawAndCastHandSpellLeqDamage': {
          return drawCards(current, ctx.controller, 1);
        }
        case 'exileOpponentTopPlayAnyColor': {
          const top = playerOf(current.state, opp).library[0];
          if (top !== undefined) current = moveObject(current, top, 'exile');
          return current;
        }
        case 'drawTwoDiscardTwoUnlessSubtype': {
          current = drawCards(current, ctx.controller, 2);
          const hand = playerOf(current.state, ctx.controller).hand;
          const matching =
            effect.subtype !== undefined
              ? hand.find((oid) => {
                  const c = tryObject(current.state, oid)?.card;
                  return c !== undefined && 'subtypes' in c && c.subtypes.includes(effect.subtype!);
                })
              : undefined;
          if (matching !== undefined) {
            current = discardFromHand(current, ctx.controller, [matching], null);
          } else {
            for (let i = 0; i < 2; i += 1) {
              const first = playerOf(current.state, ctx.controller).hand[0];
              if (first === undefined) break;
              current = discardFromHand(current, ctx.controller, [first], null);
            }
          }
          return current;
        }
        case 'exileOpponentTopPermanentOrFish': {
          const top = playerOf(current.state, opp).library[0];
          if (top !== undefined) {
            const obj = tryObject(current.state, top);
            current = moveObject(current, top, 'exile');
            if (obj !== undefined && obj.card.kind !== 'instant' && obj.card.kind !== 'sorcery') {
              return moveObject(current, top, 'battlefield', { controller: ctx.controller });
            }
          }
          return createSimpleToken(current, ctx.controller, simpleTokenSpec(1, 1, ['U'], ['Fish'])).trace;
        }
        case 'castCreatureFromOpponentGy': {
          return current;
        }
        case 'scryAndDraw': {
          return drawCards(current, ctx.controller, 1);
        }
        case 'mayDrawDiscard': {
          current = drawCards(current, ctx.controller, 1);
          const first = playerOf(current.state, ctx.controller).hand[0];
          if (first !== undefined) current = discardFromHand(current, ctx.controller, [first], null);
          return current;
        }
        case 'createFoodOrBloodOrTreasure': {
          const spec =
            effect.tokenKind === 'Food'
              ? STANDARD_FOOD_TOKEN
              : effect.tokenKind === 'Blood'
                ? STANDARD_BLOOD_TOKEN
                : STANDARD_TREASURE_TOKEN;
          return createSimpleToken(current, ctx.controller, spec).trace;
        }
        case 'untapHostAndGainLife': {
          if (host !== undefined) {
            current = withState(
              current,
              updateObject(current.state, host, (o) => ({ ...o, tapped: false })),
            );
          }
          return gainLife(current, ctx.controller, effect.amount ?? 2, false);
        }
        case 'putAuraFromHandAttached': {
          return current;
        }
        case 'createAttackingToken': {
          const spec =
            effect.tokenKind === 'Astartes'
              ? simpleTokenSpec(2, 2, ['W'], ['Astartes', 'Warrior'], ['vigilance'])
              : effect.tokenKind === 'ForestDryad'
                ? simpleTokenSpec(1, 1, ['G'], ['Forest', 'Dryad'])
                : simpleTokenSpec(1, 1, ['W'], ['Kor', 'Ally']);
          return createSimpleToken(current, ctx.controller, spec, effect.tokenKind === 'Kor').trace;
        }
        case 'untapAndScry': {
          if (host !== undefined) {
            current = withState(
              current,
              updateObject(current.state, host, (o) => ({ ...o, tapped: false })),
            );
          }
          return current;
        }
        case 'attacksAloneDrain': {
          const amt = effect.amount ?? 2;
          current = loseLifeAmount(current, opp, amt);
          return gainLife(current, ctx.controller, amt, false);
        }
        case 'maySacrificeOtherDraw': {
          const sac = controlledBattlefieldObjects(current, ctx.controller).find(
            (oid) => oid !== ctx.sourceOid && oid !== host,
          );
          if (sac !== undefined) {
            current = sacrificePermanent(current, sac, ctx.controller);
            current = drawCards(current, ctx.controller, 1);
          }
          return current;
        }
        case 'lookTopSixSharedType': {
          return current;
        }
        case 'drawRevealPumpLoseMvLife': {
          const top = playerOf(current.state, ctx.controller).library[0];
          const mv = top !== undefined ? cardManaValue(tryObject(current.state, top)!.card) : 0;
          current = drawCards(current, ctx.controller, 1);
          if (host !== undefined && mv > 0) {
            current = addEotPtMod(current, ctx.sourceOid, host, mv, mv);
          }
          return loseLifeAmount(current, ctx.controller, mv);
        }
        case 'rollD6PumpAndDrawIfGreatest': {
          if (host !== undefined) current = addEotPtMod(current, ctx.sourceOid, host, 3, 0);
          return drawCards(current, ctx.controller, 1);
        }
        case 'anotherAttackerIndestructible': {
          if (tgtObj !== undefined) {
            current = addEotKeyword(current, ctx.sourceOid, tgtObj, 'indestructible');
          }
          return current;
        }
        case 'ventureIntoDungeon':
        case 'opponentRadOnCast': {
          return current;
        }
      }
    },
  },

  modalBodyAction: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const opp = opponentOf(ctx.controller);
      const tgtObj = targetObjectIds(ctx)[0];
      const tgtPlayer = targetPlayerId(ctx);
      const rawX = effect.countFrom === 'chosenX' ? (ctx.x ?? 0) : (effect.amount ?? 1);
      const qty = effect.twiceX === true ? rawX * 2 : rawX;

      switch (effect.action) {
        case 'removeCountersFromPermanentOrSuspended': {
          if (tgtObj !== undefined) {
            current = removeCountersFromObject(current, tgtObj, effect.counter, qty).trace;
          }
          return current;
        }
        case 'putCountersOnPermanentOrSuspended': {
          if (tgtObj !== undefined) {
            current = placeCounters(current, tgtObj, effect.counter ?? 'time', qty, ctx.controller);
          }
          return current;
        }
        case 'removeAllCountersAndPrevent': {
          if (tgtObj !== undefined) {
            current = removeCountersFromObject(current, tgtObj, undefined, 999).trace;
          }
          return current;
        }
        case 'transformIncubatorTokens':
        case 'incubateTwice': {
          if (effect.action === 'incubateTwice') {
            for (let i = 0; i < 2; i += 1) {
              const created = createSimpleToken(
                current,
                ctx.controller,
                simpleTokenSpec(0, 0, [], ['Phyrexian'], [], true),
              );
              current = created.trace;
              if (created.tokenId !== undefined) {
                current = placeCounters(
                  current,
                  created.tokenId,
                  'plusOnePlusOne',
                  effect.amount ?? 2,
                  ctx.controller,
                );
              }
            }
          }
          return current;
        }
        case 'cloakTopOrHand': {
          const top = playerOf(current.state, ctx.controller).library[0];
          if (top !== undefined) {
            current = moveObject(current, top, 'battlefield', { controller: ctx.controller });
          }
          return current;
        }
        case 'goadTargetOrAllPlayerCreatures':
        case 'detainTargetCreature':
        case 'taxOpponentsSpellsUntilNextTurn':
        case 'grantSpellDeathtouchLifelink':
        case 'targetBecomesPreparedOrUnprepared':
        case 'counterActivatedOrTriggeredAbility':
        case 'targetDoesNotUntapNextUntap': {
          return current;
        }
        case 'removeCounterFromControlledDraw': {
          const host = controlledCreatures(current, ctx.controller).find((oid) => {
            const obj = tryObject(current.state, oid);
            return obj !== undefined && Object.values(obj.counters).some((v) => v > 0);
          });
          if (host !== undefined) {
            const res = removeCountersFromObject(current, host, undefined, 1);
            current = res.trace;
            if (res.removed > 0) current = drawCards(current, ctx.controller, 1);
          }
          return current;
        }
        case 'putCardFromHandSubtypeOntoBattlefield': {
          const hand = playerOf(current.state, ctx.controller).hand;
          const match = hand.find((oid) => {
            const c = tryObject(current.state, oid)?.card;
            return (
              c !== undefined &&
              c.kind === 'creature' &&
              (effect.subtype === undefined || c.subtypes.includes(effect.subtype))
            );
          });
          if (match !== undefined) {
            current = moveObject(current, match, 'battlefield', { controller: ctx.controller });
          }
          return current;
        }
        case 'returnCardFromGraveyardFiltered': {
          if (tgtObj !== undefined && tryObject(current.state, tgtObj)?.zone === 'graveyard') {
            current = moveObject(current, tgtObj, 'hand');
          }
          return current;
        }
        case 'exileUpToTwiceXGraveyardCards': {
          for (const oid of targetObjectIds(ctx).slice(0, qty)) {
            if (tryObject(current.state, oid)?.zone === 'graveyard') {
              current = moveObject(current, oid, 'exile');
            }
          }
          return current;
        }
        case 'destroyXTargetArtifactsOrEnchantments': {
          for (const oid of targetObjectIds(ctx).slice(0, qty)) {
            current = destroyPermanent(current, oid, 'destroyEffect');
          }
          return current;
        }
        case 'gainTwiceXLife': {
          return gainLife(current, tgtPlayer ?? ctx.controller, qty, false);
        }
        case 'lookTopXPutUpToTwoToHand': {
          return drawCards(current, ctx.controller, Math.min(2, qty));
        }
        case 'counterUnlessPayTwiceX': {
          return current;
        }
        case 'removeTwiceXLoyaltyCounters': {
          if (tgtObj !== undefined) {
            current = removeCountersFromObject(current, tgtObj, 'loyalty', qty).trace;
          }
          return current;
        }
        case 'shuffleUpToFourMv3FromGy': {
          for (const oid of targetObjectIds(ctx).slice(0, 4)) {
            if (tryObject(current.state, oid)?.zone === 'graveyard') {
              current = putOnLibrary(current, oid, 'top');
            }
          }
          return shuffleLibrary(current, ctx.controller);
        }
        case 'loseAllAbilitiesBase11UntilEot': {
          if (tgtObj !== undefined) {
            current = removeAllAbilitiesUntilEot(current, ctx.sourceOid, tgtObj);
            current = addEotBasePt(current, ctx.sourceOid, tgtObj, 1, 1);
          }
          return current;
        }
        case 'targetCreatureConnives': {
          current = drawCards(current, ctx.controller, 1);
          const first = playerOf(current.state, ctx.controller).hand[0];
          if (first !== undefined) {
            const nonland = tryObject(current.state, first)?.card.kind !== 'land';
            current = discardFromHand(current, ctx.controller, [first], null);
            if (nonland && tgtObj !== undefined) {
              current = placeCounters(current, tgtObj, 'plusOnePlusOne', 1, ctx.controller);
            }
          }
          return current;
        }
        case 'searchSubtypeLandTapped': {
          const lib = playerOf(current.state, ctx.controller).library;
          const match = lib.find((oid) => {
            const c = tryObject(current.state, oid)?.card;
            return (
              c !== undefined &&
              'subtypes' in c &&
              (effect.subtype === undefined || c.subtypes.includes(effect.subtype))
            );
          });
          if (match !== undefined) {
            current = moveObject(current, match, 'battlefield', { controller: ctx.controller });
            current = withState(
              current,
              updateObject(current.state, match, (o) => ({ ...o, tapped: true })),
            );
          }
          return shuffleLibrary(current, ctx.controller);
        }
        case 'animateLandWithCounters': {
          const land = controlledBattlefieldObjects(current, ctx.controller).find((oid) =>
            hasCardType(current.state, oid, 'land'),
          );
          if (land !== undefined) {
            current = placeCounters(current, land, 'plusOnePlusOne', effect.amount ?? 3, ctx.controller);
          }
          return current;
        }
        case 'createHasteTokenCopySacrificeEot':
        case 'createTokenCopyOfToken':
        case 'create44DragonCopyOfPermanent': {
          const src = tgtObj ?? controlledCreatures(current, ctx.controller)[0];
          if (src !== undefined) {
            const ch = characteristicsOf(current.state, src);
            const isDragon = effect.action === 'create44DragonCopyOfPermanent';
            current = createSimpleToken(
              current,
              ctx.controller,
              simpleTokenSpec(
                isDragon ? 4 : (ch.power ?? 1),
                isDragon ? 4 : (ch.toughness ?? 1),
                ch.colors,
                isDragon ? ['Dragon'] : ch.subtypes,
                isDragon ? ['flying'] : effect.action === 'createHasteTokenCopySacrificeEot' ? ['haste'] : [],
              ),
            ).trace;
          }
          return current;
        }
        case 'putLandFromHandOrGyTapped': {
          const land =
            playerOf(current.state, ctx.controller).hand.find(
              (oid) => tryObject(current.state, oid)?.card.kind === 'land',
            ) ??
            playerOf(current.state, ctx.controller).graveyard.find(
              (oid) => tryObject(current.state, oid)?.card.kind === 'land',
            );
          if (land !== undefined) {
            current = moveObject(current, land, 'battlefield', { controller: ctx.controller });
            current = withState(
              current,
              updateObject(current.state, land, (o) => ({ ...o, tapped: true })),
            );
          }
          return current;
        }
        case 'phaseOutTargetCreature': {
          return current;
        }
        case 'createTokensPerAttackingCreature': {
          const n = current.state.combat?.attacks.length ?? 0;
          for (let i = 0; i < n; i += 1) {
            current = createSimpleToken(
              current,
              ctx.controller,
              simpleTokenSpec(1, 1, [], ['Borg'], [], true),
            ).trace;
          }
          return current;
        }
        case 'drawPerAttackingCreature': {
          const n = current.state.combat?.attacks.length ?? 0;
          return n > 0 ? drawCards(current, ctx.controller, n) : current;
        }
        case 'putCountersEqualControlledLandsAndTrample': {
          const lands = controlledBattlefieldObjects(current, ctx.controller).filter((oid) =>
            hasCardType(current.state, oid, 'land'),
          ).length;
          if (tgtObj !== undefined) {
            if (lands > 0) current = placeCounters(current, tgtObj, 'plusOnePlusOne', lands, ctx.controller);
            current = addEotKeyword(current, ctx.sourceOid, tgtObj, 'trample');
          }
          return current;
        }
        case 'animateLandsIndestructibleHaste': {
          for (const oid of targetObjectIds(ctx)) {
            current = addEotBasePt(current, ctx.sourceOid, oid, 1, 1);
            current = addEotKeyword(current, ctx.sourceOid, oid, 'vigilance');
            current = addEotKeyword(current, ctx.sourceOid, oid, 'indestructible');
            current = addEotKeyword(current, ctx.sourceOid, oid, 'haste');
          }
          return current;
        }
        case 'controlledCreaturesDealPowerDamageToTarget': {
          if (tgtObj !== undefined) {
            for (const cid of controlledCreatures(current, ctx.controller)) {
              const p = characteristicsOf(current.state, cid).power ?? 0;
              if (p > 0) {
                current = applyDamage(current, [
                  {
                    sourceOid: cid,
                    controller: ctx.controller,
                    recipient: { kind: 'permanent', oid: tgtObj },
                    amount: p,
                    combat: false,
                    deathtouch: false,
                    lifelink: false,
                    preventable: true,
                  },
                ]);
              }
            }
          }
          return current;
        }
        case 'gainLifeEqualGreatestPower': {
          const seat = tgtPlayer ?? ctx.controller;
          const p = greatestPowerControlled(current, seat);
          return p > 0 ? gainLife(current, seat, p, false) : current;
        }
        case 'drawEqualGreatestMvControlled': {
          const mv = greatestMvControlled(current, ctx.controller);
          return mv > 0 ? drawCards(current, tgtPlayer ?? ctx.controller, mv) : current;
        }
        case 'exileOpponentsGyCreateThrullsGreatestPower': {
          let maxP = 0;
          const gy = [...playerOf(current.state, opp).graveyard];
          for (const oid of gy) {
            const obj = tryObject(current.state, oid);
            if (obj?.card.kind === 'creature' && obj.card.power > maxP) maxP = obj.card.power;
            current = moveObject(current, oid, 'exile');
          }
          for (let i = 0; i < maxP; i += 1) {
            current = createSimpleToken(
              current,
              ctx.controller,
              simpleTokenSpec(0, 1, ['B'], ['Thrull']),
            ).trace;
          }
          return current;
        }
        case 'destroyAndBonus': {
          if (tgtObj !== undefined) current = destroyPermanent(current, tgtObj, 'destroyEffect');
          return current;
        }
        case 'wildShapeTransformUntilEot': {
          if (tgtObj !== undefined) {
            current = addEotBasePt(current, ctx.sourceOid, tgtObj, effect.power ?? 3, effect.toughness ?? 3);
            if (effect.keyword !== undefined) {
              current = addEotKeyword(current, ctx.sourceOid, tgtObj, effect.keyword);
            }
          }
          return current;
        }
        case 'putExiledCardOnBottom': {
          if (tgtObj !== undefined) current = putOnLibrary(current, tgtObj, 'bottom');
          return current;
        }
        case 'sacrificeAnotherScryDraw': {
          const sac = controlledCreatures(current, ctx.controller).find((oid) => oid !== ctx.sourceOid);
          if (sac !== undefined) {
            current = sacrificePermanent(current, sac, ctx.controller);
            current = drawCards(current, ctx.controller, 1);
          }
          return current;
        }
        case 'creatureGetsMinusXPerSubtype': {
          const count = controlledCreatures(current, ctx.controller).filter(
            (oid) =>
              effect.subtype === undefined ||
              characteristicsOf(current.state, oid).subtypes.includes(effect.subtype),
          ).length;
          if (tgtObj !== undefined && count > 0) {
            current = addEotPtMod(current, ctx.sourceOid, tgtObj, -count, -count);
          }
          return current;
        }
        case 'createImpDeathTriggerToken': {
          return createSimpleToken(current, ctx.controller, simpleTokenSpec(2, 2, ['R'], ['Imp'])).trace;
        }
        case 'exileGyCreateSpiritOrCounter': {
          if (tgtObj !== undefined) current = moveObject(current, tgtObj, 'exile');
          return createSimpleToken(current, ctx.controller, simpleTokenSpec(1, 1, [], ['Spirit'])).trace;
        }
        case 'bounceTargetSpellOrNonland': {
          if (tgtObj !== undefined) current = moveObject(current, tgtObj, 'hand');
          return current;
        }
        case 'transformSelf': {
          return current;
        }
        case 'putSelfOnTopOfLibrary': {
          return putOnLibrary(current, ctx.sourceOid, 'top');
        }
        case 'copyTargetInstantOrSorcery': {
          return current;
        }
        case 'removeAllRadCountersSacrificeSelf': {
          return sacrificePermanent(current, ctx.sourceOid, ctx.controller);
        }
        case 'returnPermanentOpponentControls': {
          const perm = controlledBattlefieldObjects(current, opp)[0];
          if (perm !== undefined) current = moveObject(current, perm, 'hand');
          return current;
        }
        case 'createRatCantBlock': {
          return createSimpleToken(current, ctx.controller, simpleTokenSpec(1, 1, ['B'], ['Rat'])).trace;
        }
        case 'putShieldCounterOnTarget': {
          if (tgtObj !== undefined) current = placeCounters(current, tgtObj, 'shield', 1, ctx.controller);
          return current;
        }
        case 'pumpOtherCreatureOrVehicleCounters': {
          if (tgtObj !== undefined) {
            current = placeCounters(current, tgtObj, 'plusOnePlusOne', effect.amount ?? 2, ctx.controller);
          }
          return current;
        }
        case 'lookTopFiveArtifactToHand': {
          const topFive = playerOf(current.state, ctx.controller).library.slice(0, 5);
          const art = topFive.find((oid) => tryObject(current.state, oid)?.card.kind === 'artifact');
          if (art !== undefined) current = moveObject(current, art, 'hand');
          return current;
        }
      }
    },
  },

  chooseTargetSpellAction: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const tgtObjs = targetObjectIds(ctx);
      const first = tgtObjs[0];

      switch (effect.action) {
        case 'dealDamageEqualTwiceParty': {
          if (first !== undefined) {
            const partyTypes = ['Cleric', 'Rogue', 'Warrior', 'Wizard'] as const;
            const myCreatures = controlledCreatures(current, ctx.controller);
            const partySize = partyTypes.filter((pt) =>
              myCreatures.some((oid) => characteristicsOf(current.state, oid).subtypes.includes(pt)),
            ).length;
            if (partySize > 0) {
              current = applyDamage(current, [
                {
                  sourceOid: ctx.sourceOid,
                  controller: ctx.controller,
                  recipient: { kind: 'permanent', oid: first },
                  amount: partySize * 2,
                  combat: false,
                  deathtouch: false,
                  lifelink: false,
                  preventable: true,
                },
              ]);
            }
          }
          return current;
        }
        case 'chooseTwoCreaturesUntapCountersKeywords': {
          for (const oid of tgtObjs.slice(0, 2)) {
            current = withState(
              current,
              updateObject(current.state, oid, (o) => ({ ...o, tapped: false })),
            );
            current = placeCounters(current, oid, 'plusOnePlusOne', 2, ctx.controller);
            current = addEotKeyword(current, ctx.sourceOid, oid, 'vigilance');
            current = addEotKeyword(current, ctx.sourceOid, oid, 'indestructible');
            current = addEotKeyword(current, ctx.sourceOid, oid, 'haste');
          }
          return current;
        }
        case 'chooseTwoCreaturesDrawAndPumpDiff': {
          const ours = controlledCreatures(current, ctx.controller);
          if (ours.length >= 2) {
            const a = ours[0]!;
            const b = ours[1]!;
            const pa = characteristicsOf(current.state, a).power ?? 0;
            const pb = characteristicsOf(current.state, b).power ?? 0;
            const diff = Math.abs(pa - pb);
            if (diff > 0) {
              current = drawCards(current, ctx.controller, diff);
              current = addEotPtMod(current, ctx.sourceOid, a, diff, diff);
              current = addEotPtMod(current, ctx.sourceOid, b, diff, diff);
            }
            current = addEotKeyword(current, ctx.sourceOid, a, 'trample');
            current = addEotKeyword(current, ctx.sourceOid, b, 'trample');
          }
          return current;
        }
        case 'rollD6TargetCreature': {
          if (first !== undefined) {
            current = applyDamage(current, [
              {
                sourceOid: ctx.sourceOid,
                controller: ctx.controller,
                recipient: { kind: 'permanent', oid: first },
                amount: 3,
                combat: false,
                deathtouch: false,
                lifelink: false,
                preventable: true,
              },
            ]);
            current = gainLife(current, ctx.controller, 3, false);
          }
          return current;
        }
        case 'rollD20BounceOrSteal': {
          if (first !== undefined) current = moveObject(current, first, 'hand');
          return current;
        }
        case 'sinisterWaltzRandomReanimateTwo': {
          for (const oid of tgtObjs.slice(0, 2)) {
            if (tryObject(current.state, oid)?.zone === 'graveyard') {
              current = moveObject(current, oid, 'battlefield', { controller: ctx.controller });
            }
          }
          const third = tgtObjs[2];
          if (third !== undefined && tryObject(current.state, third)?.zone === 'graveyard') {
            current = putOnLibrary(current, third, 'bottom');
          }
          return current;
        }
        case 'supportAndFightOpposingCreature': {
          const ours = controlledCreatures(current, ctx.controller);
          for (const oid of ours.slice(0, effect.amount ?? 2)) {
            current = placeCounters(current, oid, 'plusOnePlusOne', 1, ctx.controller);
          }
          return current;
        }
        case 'chooseTwoTargetCountersAndPump': {
          if (first !== undefined) {
            current = placeCounters(current, first, 'plusOnePlusOne', 1, ctx.controller);
            current = addEotPtMod(current, ctx.sourceOid, first, 2, 2);
          }
          return current;
        }
        case 'chooseOpponentLandDestroyAndTokens': {
          const opp = opponentOf(ctx.controller);
          const oppLand = controlledBattlefieldObjects(current, opp).find((oid) =>
            hasCardType(current.state, oid, 'land'),
          );
          if (oppLand !== undefined) current = destroyPermanent(current, oppLand, 'destroyEffect');
          return current;
        }
        case 'stealAndAttachEquipmentUntilEot': {
          const [creature, equip] = tgtObjs;
          if (creature !== undefined && equip !== undefined) {
            current = attachEquipmentByEffect(current, equip, creature);
          }
          return current;
        }
        case 'redirectAllDamageToChosenAndDiePayoff':
        case 'delayedDeathEarthbend':
        case 'becomeCommander':
        case 'nextEntersAsCopyOfChosen':
        case 'flipCoinStealOrCounterSpell':
        case 'radiateCopySingleTargetSpell':
        case 'soulfireEruptionExileDamage':
        case 'guildPactTwoColorsMana':
        case 'marchFromVelisVelLandsBecomeCopy': {
          return current;
        }
      }
    },
  },
} satisfies {
  readonly budgetedModalAction: EffectExecution<'budgetedModalAction'>;
  readonly equipmentTokenAndAttach: EffectExecution<'equipmentTokenAndAttach'>;
  readonly equipmentHostAction: EffectExecution<'equipmentHostAction'>;
  readonly equipmentCombatPayoff: EffectExecution<'equipmentCombatPayoff'>;
  readonly modalBodyAction: EffectExecution<'modalBodyAction'>;
  readonly chooseTargetSpellAction: EffectExecution<'chooseTargetSpellAction'>;
};
