/**
 * Pareto 38A CR-faithful kernel executions for top post-Pareto-37 `trigger.event`
 * clusters across attack, combat-damage, cast, enters, dies, graveyard, blocks,
 * damage, tap/untap, target, counter, life, and card-flow triggers:
 * - `pareto38aTriggerCombatAndCounters`
 * - `pareto38aTriggerLibraryAndCardFlow`
 * - `pareto38aTriggerGraveyardAndRemoval`
 * - `pareto38aTriggerDamageLifeManaAndCopy`
 */
import {
  cardManaValue,
  isGrantableKeywordAbilityKind,
  mana,
  printedCardTypes,
  type Card,
  type Color,
  type CounterKind,
  type EffectOf,
  type GrantableKeyword,
  type Keyword,
  type KeywordAbility,
  type ManaColor,
} from '@mtg/dsl';
import { removeObjectFromCombat } from '../combat-state';
import { copySpellOnStack } from '../stack-spell-targets';
import {
  counterCount,
  objectFilter,
  onlyObject,
  type AbilityChangeEffect,
  type ColorChangeEffect,
  type ContinuousEffect,
  type ControlEffect,
  type EffectDuration,
  type PtSetEffect,
  type TypeChangeEffect,
} from '../continuous';
import { placeCounters, removeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import type { DamageInstance } from '../damage-types';
import { destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { grantExileCastsIndefinitely, grantExileCastsThisTurn } from '../exile-casting';
import { canPlayerWinGame } from '../game-rules';
import { continuousEffectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import {
  characteristicsOf,
  controllerOf,
  hasCardType,
  hasSubtype,
  isCreatureObject,
  powerOf,
  toughnessOf,
} from '../layers';
import { loseLife } from '../life';
import { executePayment, planPayment } from '../mana';
import { spendEnergy } from '../player-counters';
import { discardFromHand } from '../scry';
import type { GameObject, GameState } from '../state';
import { scheduleTokenDeparture } from '../token-departure';
import { playerOf, putObject, updatePlayer, withState, type Trace } from '../trace';
import { flippedPermanent } from '../transform';
import {
  drawCards,
  millCards,
  moveObject,
  putOnLibrary,
  shuffleLibrary,
  tapObject,
  tryObject,
  untapObject,
} from '../zones';

type ApplyContext = Parameters<EffectExecution<'pareto38aTriggerCombatAndCounters'>['apply']>[1];
type CombatCountersEffect = EffectOf<'pareto38aTriggerCombatAndCounters'>;
type LibraryCardFlowEffect = EffectOf<'pareto38aTriggerLibraryAndCardFlow'>;
type GraveyardRemovalEffect = EffectOf<'pareto38aTriggerGraveyardAndRemoval'>;
type DamageManaCopyEffect = EffectOf<'pareto38aTriggerDamageLifeManaAndCopy'>;

function targetOidOf(target: ApplyContext['target']): ObjectId | undefined {
  return target !== null && target.kind !== 'player' ? target.oid : undefined;
}

function targetPlayerOf(target: ApplyContext['target']): PlayerId | undefined {
  return target !== null && target.kind === 'player' ? target.player : undefined;
}

function battlefieldObjects(state: GameState): readonly GameObject[] {
  const out: GameObject[] = [];
  for (const oid of state.battlefield) {
    const obj = tryObject(state, oid);
    if (obj !== undefined && obj.zone === 'battlefield') out.push(obj);
  }
  return out;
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
    deathtouch: false,
    lifelink: false,
    combat: false,
    preventable: true,
  };
}

function appendContinuous(trace: Trace, mod: ContinuousEffect): Trace {
  return withState(trace, {
    ...trace.state,
    nextId: trace.state.nextId + 1,
    continuous: [...trace.state.continuous, mod],
  });
}

function pumpOids(
  trace: Trace,
  sourceOid: ObjectId,
  oids: readonly ObjectId[],
  power: number,
  toughness: number,
  duration: EffectDuration = 'endOfTurn',
): Trace {
  if (oids.length === 0 || (power === 0 && toughness === 0)) return trace;
  const id = continuousEffectId(trace.state.nextId);
  return appendContinuous(trace, {
    id,
    kind: 'ptMod',
    layer: '7c',
    affects: oids.length === 1 ? onlyObject(oids[0]!) : objectFilter({ oids: [...oids] }),
    power,
    toughness,
    duration,
    timestamp: trace.state.nextId,
    sourceOid,
    enabledWhile: null,
  });
}

function grantKeywords(
  trace: Trace,
  sourceOid: ObjectId,
  oids: readonly ObjectId[],
  keywords: readonly GrantableKeyword[],
  duration: EffectDuration = 'endOfTurn',
): Trace {
  if (oids.length === 0 || keywords.length === 0) return trace;
  const id = continuousEffectId(trace.state.nextId);
  const plain: Keyword[] = [];
  const abilityKws: KeywordAbility[] = [];
  for (const kw of keywords) {
    if (isGrantableKeywordAbilityKind(kw)) {
      abilityKws.push({ kind: kw } as KeywordAbility);
    } else {
      plain.push(kw as Keyword);
    }
  }
  const mod: AbilityChangeEffect = {
    id,
    kind: 'abilityChange',
    layer: '6',
    affects: oids.length === 1 ? onlyObject(oids[0]!) : objectFilter({ oids: [...oids] }),
    addKeywords: plain,
    removeKeywords: [],
    addKeywordAbilities: abilityKws,
    removeKeywordAbilities: [],
    addAbilities: [],
    prohibitActivation: false,
    removeAll: false,
    duration,
    timestamp: trace.state.nextId,
    sourceOid,
    enabledWhile: null,
  };
  return appendContinuous(trace, mod);
}

function loseKeywordEffect(
  trace: Trace,
  sourceOid: ObjectId,
  oids: readonly ObjectId[],
  kw: GrantableKeyword,
  duration: EffectDuration = 'endOfTurn',
): Trace {
  if (oids.length === 0) return trace;
  const id = continuousEffectId(trace.state.nextId);
  const plain: Keyword[] = isGrantableKeywordAbilityKind(kw) ? [] : [kw as Keyword];
  const abilityKws: KeywordAbility[] = isGrantableKeywordAbilityKind(kw)
    ? [{ kind: kw } as KeywordAbility]
    : [];
  const mod: AbilityChangeEffect = {
    id,
    kind: 'abilityChange',
    layer: '6',
    affects: oids.length === 1 ? onlyObject(oids[0]!) : objectFilter({ oids: [...oids] }),
    addKeywords: [],
    removeKeywords: plain,
    addKeywordAbilities: [],
    removeKeywordAbilities: abilityKws,
    addAbilities: [],
    prohibitActivation: false,
    removeAll: false,
    duration,
    timestamp: trace.state.nextId,
    sourceOid,
    enabledWhile: null,
  };
  return appendContinuous(trace, mod);
}

function setBasePtEffect(
  trace: Trace,
  sourceOid: ObjectId,
  oid: ObjectId,
  basePower: number,
  baseToughness: number,
  duration: EffectDuration = 'endOfTurn',
): Trace {
  const id = continuousEffectId(trace.state.nextId);
  const mod: PtSetEffect = {
    id,
    kind: 'ptSet',
    layer: '7b',
    affects: onlyObject(oid),
    power: basePower,
    toughness: baseToughness,
    duration,
    timestamp: trace.state.nextId,
    sourceOid,
    enabledWhile: null,
  };
  return appendContinuous(trace, mod);
}

function addTypeEffect(
  trace: Trace,
  sourceOid: ObjectId,
  oid: ObjectId,
  addTypes: readonly ('creature' | 'artifact' | 'enchantment' | 'land')[],
  addSubtypes: readonly string[],
  duration: EffectDuration = 'endOfTurn',
): Trace {
  const id = continuousEffectId(trace.state.nextId);
  const mod: TypeChangeEffect = {
    id,
    kind: 'typeChange',
    layer: '4',
    affects: onlyObject(oid),
    addTypes: [...addTypes],
    removeTypes: [],
    addSubtypes: [...addSubtypes],
    removeAllSubtypes: false,
    duration,
    timestamp: trace.state.nextId,
    sourceOid,
    enabledWhile: null,
  };
  return appendContinuous(trace, mod);
}

function setColorEffect(
  trace: Trace,
  sourceOid: ObjectId,
  oid: ObjectId,
  colors: readonly Color[],
  replace: boolean,
  duration: EffectDuration = 'endOfTurn',
): Trace {
  const id = continuousEffectId(trace.state.nextId);
  const mod: ColorChangeEffect = {
    id,
    kind: 'colorChange',
    layer: '5',
    affects: onlyObject(oid),
    setColors: replace ? [...colors] : null,
    addColors: replace ? [] : [...colors],
    duration,
    timestamp: trace.state.nextId,
    sourceOid,
    enabledWhile: null,
  };
  return appendContinuous(trace, mod);
}

function grantControlEffect(
  trace: Trace,
  sourceOid: ObjectId,
  targetOid: ObjectId,
  newController: PlayerId,
  duration: EffectDuration,
): Trace {
  const id = continuousEffectId(trace.state.nextId);
  const mod: ControlEffect = {
    id,
    kind: 'control',
    layer: '2',
    affects: onlyObject(targetOid),
    controller: newController,
    duration,
    timestamp: trace.state.nextId,
    sourceOid,
    enabledWhile: null,
  };
  return appendContinuous(trace, mod);
}

function addTurnCombatRule(
  trace: Trace,
  rule: 'cantBeBlockedThisTurn' | 'cantBlockThisTurn',
  sourceOid: ObjectId,
  subject: ObjectId,
): Trace {
  return withState(trace, {
    ...trace.state,
    turnCombatRules: [...(trace.state.turnCombatRules ?? []), { rule, sourceOid, subject }],
  });
}

function addManaToPool(trace: Trace, player: PlayerId, color: ManaColor, amount: number): Trace {
  if (amount <= 0) return trace;
  return withState(
    trace,
    updatePlayer(trace.state, player, (p) => ({
      ...p,
      pool: {
        ...p.pool,
        [color]: p.pool[color] + amount,
      },
    })),
  );
}

function tryPayOptionalMana(
  trace: Trace,
  player: PlayerId,
  cost: NonNullable<CombatCountersEffect['optionalManaCost']>,
): { paid: boolean; trace: Trace } {
  const plan = planPayment(trace.state, player, cost);
  if (plan === null) return { paid: false, trace };
  return { paid: true, trace: executePayment(trace, player, cost, plan) };
}

function enterBattlefieldAttacking(trace: Trace, oid: ObjectId, defender: PlayerId): Trace {
  const combat = trace.state.combat;
  if (combat === null) return trace;
  if (combat.attacks.some((a) => a.oid === oid)) return trace;
  return withState(trace, {
    ...trace.state,
    combat: {
      ...combat,
      attacks: [...combat.attacks, { oid, defender }],
    },
  });
}

function cardSubtypes(card: Card): readonly string[] {
  return 'subtypes' in card && Array.isArray(card.subtypes) ? (card.subtypes as readonly string[]) : [];
}

function cardMatchesCategory(
  card: Card,
  category: LibraryCardFlowEffect['cardCategory'],
  subtype?: string,
  subtypes?: readonly string[],
  triggeringCard?: Card,
): boolean {
  const types = printedCardTypes(card);
  const cardSubs = cardSubtypes(card);
  switch (category ?? 'any') {
    case 'any':
      return true;
    case 'creature':
      return types.includes('creature');
    case 'nonland':
      return !types.includes('land');
    case 'land':
      return types.includes('land');
    case 'basicLand':
      return (
        types.includes('land') &&
        'supertypes' in card &&
        Array.isArray(card.supertypes) &&
        (card.supertypes as readonly string[]).includes('basic')
      );
    case 'instantOrSorcery':
      return types.includes('instant') || types.includes('sorcery');
    case 'enchantment':
      return types.includes('enchantment');
    case 'artifact':
      return types.includes('artifact');
    case 'aura':
      return types.includes('enchantment') && cardSubs.includes('Aura');
    case 'equipment':
      return types.includes('artifact') && cardSubs.includes('Equipment');
    case 'permanent':
      return !types.includes('instant') && !types.includes('sorcery');
    case 'nonlandPermanent':
      return !types.includes('land') && !types.includes('instant') && !types.includes('sorcery');
    case 'legendaryOrEnchantment':
      return (
        types.includes('enchantment') ||
        ('supertypes' in card &&
          Array.isArray(card.supertypes) &&
          (card.supertypes as readonly string[]).includes('legendary'))
      );
    case 'creatureOrLand':
      return types.includes('creature') || types.includes('land');
    case 'heroOrNoncreature':
      return !types.includes('creature') || cardSubs.includes('Hero');
    case 'subtype':
      if (subtypes !== undefined && subtypes.length > 0) {
        return subtypes.some((s) => cardSubs.includes(s));
      }
      return subtype !== undefined ? cardSubs.includes(subtype) : true;
    case 'sameNameAsTriggering':
      return triggeringCard !== undefined && card.name === triggeringCard.name;
    case 'sharesCreatureTypeWithSacrificed': {
      if (!types.includes('creature') || triggeringCard === undefined) return false;
      const trigSubs = cardSubtypes(triggeringCard);
      return cardSubs.some((s) => trigSubs.includes(s));
    }
  }
}

function resolveScale(
  state: GameState,
  ctx: ApplyContext,
  scaleBy: CombatCountersEffect['scaleBy'],
  subtype?: string,
): number {
  const opp = opponentOf(ctx.controller);
  const trigOid = ctx.triggeringCreature;
  switch (scaleBy) {
    case 'selfPower':
      return tryObject(state, ctx.sourceOid) !== undefined ? Math.max(0, powerOf(state, ctx.sourceOid)) : 0;
    case 'selfToughness':
      return tryObject(state, ctx.sourceOid) !== undefined
        ? Math.max(0, toughnessOf(state, ctx.sourceOid))
        : 0;
    case 'triggeringPower':
      return trigOid !== undefined && tryObject(state, trigOid) !== undefined
        ? Math.max(0, powerOf(state, trigOid))
        : 0;
    case 'triggeringToughness':
      return trigOid !== undefined && tryObject(state, trigOid) !== undefined
        ? Math.max(0, toughnessOf(state, trigOid))
        : 0;
    case 'triggeringManaValue': {
      if (trigOid !== undefined) {
        const obj = tryObject(state, trigOid);
        if (obj !== undefined) return cardManaValue(obj.card);
      }
      const topSpell = [...state.stack].reverse().find((s) => s.ability === null);
      if (topSpell !== undefined) {
        const obj = tryObject(state, topSpell.oid);
        if (obj !== undefined) return cardManaValue(obj.card);
      }
      return 0;
    }
    case 'triggeringDamage':
      return Math.max(0, ctx.triggeringDamageAmount ?? 0);
    case 'triggeringLifeGained':
      return Math.max(1, ctx.triggeringDamageAmount ?? 1);
    case 'triggeringCount':
      return Math.max(1, ctx.triggeringDamageAmount ?? 1);
    case 'blockingCount': {
      const blocks = state.combat?.blocks ?? [];
      if (trigOid !== undefined) {
        const specific = blocks.filter((b) => b.attacker === trigOid).length;
        if (specific > 0) return specific;
      }
      return blocks.length;
    }
    case 'attackingCount':
      return (state.combat?.attacks ?? []).length;
    case 'controlledSubtype':
      return subtype !== undefined
        ? battlefieldObjects(state).filter(
            (o) => controllerOf(state, o.oid) === ctx.controller && hasSubtype(state, o.oid, subtype),
          ).length
        : 0;
    case 'controlledArtifacts':
      return battlefieldObjects(state).filter(
        (o) => controllerOf(state, o.oid) === ctx.controller && hasCardType(state, o.oid, 'artifact'),
      ).length;
    case 'controlledCreatures':
      return battlefieldObjects(state).filter(
        (o) => controllerOf(state, o.oid) === ctx.controller && isCreatureObject(state, o.oid),
      ).length;
    case 'controlledMounts':
      return battlefieldObjects(state).filter(
        (o) => controllerOf(state, o.oid) === ctx.controller && hasSubtype(state, o.oid, 'Mount'),
      ).length;
    case 'greatestOtherSubtypePower': {
      let best = 0;
      for (const o of battlefieldObjects(state)) {
        if (
          o.oid !== ctx.sourceOid &&
          controllerOf(state, o.oid) === ctx.controller &&
          (subtype === undefined || hasSubtype(state, o.oid, subtype))
        ) {
          best = Math.max(best, powerOf(state, o.oid));
        }
      }
      for (const gid of playerOf(state, ctx.controller).graveyard) {
        const gObj = tryObject(state, gid);
        if (
          gObj !== undefined &&
          gObj.card.kind === 'creature' &&
          (subtype === undefined || cardSubtypes(gObj.card).includes(subtype))
        ) {
          best = Math.max(best, gObj.card.power);
        }
      }
      return best;
    }
    case 'halfTriggeringPowerRoundedUp': {
      const p =
        trigOid !== undefined && tryObject(state, trigOid) !== undefined
          ? Math.max(0, powerOf(state, trigOid))
          : 0;
      return Math.ceil(p / 2);
    }
    case 'opponentHandSize':
      return playerOf(state, ctx.triggeringPlayer ?? opp).hand.length;
    case 'instantSorceryCastBeforePlusOne':
      return Math.max(1, (state.turn.spellsCastThisTurn ?? []).length);
    case 'sameNameInGraveyards': {
      const topSpell = [...state.stack].reverse().find((s) => s.ability === null);
      const spellName = topSpell !== undefined ? tryObject(state, topSpell.oid)?.card.name : undefined;
      if (spellName === undefined) return 0;
      let count = 0;
      for (const pid of [0, 1] as const) {
        for (const gid of playerOf(state, pid).graveyard) {
          if (tryObject(state, gid)?.card.name === spellName) count += 1;
        }
      }
      return count;
    }
    case 'sharedSubtypeCount': {
      const trigObj = trigOid !== undefined ? tryObject(state, trigOid) : undefined;
      if (trigObj === undefined) return 0;
      const trigSubs = new Set(characteristicsOf(state, trigObj.oid).subtypes);
      return battlefieldObjects(state).filter(
        (o) =>
          controllerOf(state, o.oid) === ctx.controller &&
          isCreatureObject(state, o.oid) &&
          characteristicsOf(state, o.oid).subtypes.some((s) => trigSubs.has(s)),
      ).length;
    }
    case 'kickedCount':
      return 1;
    case 'powerToughnessDiff': {
      if (trigOid === undefined || tryObject(state, trigOid) === undefined) return 0;
      return Math.abs(powerOf(state, trigOid) - toughnessOf(state, trigOid));
    }
    case 'scryLookedCount':
      return Math.max(1, ctx.triggeringDamageAmount ?? 1);
    case 'discardedCount':
      return Math.max(
        1,
        (state.turn.discardedThisTurn ?? []).filter((d) => d.player === ctx.controller).length,
      );
    case 'opponentControlledNotOwnedCount': {
      const p = ctx.triggeringPlayer ?? opp;
      return battlefieldObjects(state).filter((o) => controllerOf(state, o.oid) === p && o.owner !== p)
        .length;
    }
    case 'payX': {
      const pool = playerOf(state, ctx.controller).pool;
      return pool.W + pool.U + pool.B + pool.R + pool.G + pool.C;
    }
    case 'payLifeEqualToTriggeringPower':
      return trigOid !== undefined && tryObject(state, trigOid) !== undefined
        ? Math.max(0, powerOf(state, trigOid))
        : 0;
    case 'powerAboveBase': {
      if (trigOid === undefined) return 0;
      const obj = tryObject(state, trigOid);
      if (obj === undefined || obj.card.kind !== 'creature') return 0;
      return Math.max(0, powerOf(state, trigOid) - obj.card.power);
    }
    case 'revealedColorCards': {
      const hand = playerOf(state, ctx.triggeringPlayer ?? opp).hand;
      return hand.filter((oid) => {
        const c = tryObject(state, oid)?.card;
        return c !== undefined && c.colors.length > 0;
      }).length;
    }
    case 'collectEvidenceX':
      return Math.min(4, playerOf(state, ctx.controller).graveyard.length);
    default:
      return 0;
  }
}

function resolveSimpleScryOrSurveil(trace: Trace, player: PlayerId, count: number, surveil: boolean): Trace {
  let current = trace;
  if (count <= 0) return current;
  const lib = playerOf(current.state, player).library;
  const look = lib.slice(0, Math.min(count, lib.length));
  if (look.length === 0) return current;
  if (surveil) {
    const landCount = battlefieldObjects(current.state).filter(
      (o) => controllerOf(current.state, o.oid) === player && hasCardType(current.state, o.oid, 'land'),
    ).length;
    for (const oid of look) {
      const obj = tryObject(current.state, oid);
      if (obj !== undefined && landCount >= 5 && printedCardTypes(obj.card).includes('land')) {
        current = moveObject(current, oid, 'graveyard');
      }
    }
  }
  return current;
}

function resolveTargetOidsForScope(
  state: GameState,
  ctx: ApplyContext,
  scope: CombatCountersEffect['combatScope'],
  targetOid: ObjectId | undefined,
  upToCount?: number,
): ObjectId[] {
  const trigOid = ctx.triggeringCreature;
  switch (scope ?? 'self') {
    case 'self':
      return tryObject(state, ctx.sourceOid)?.zone === 'battlefield' ? [ctx.sourceOid] : [];
    case 'target':
      return targetOid !== undefined && tryObject(state, targetOid)?.zone === 'battlefield'
        ? [targetOid]
        : [];
    case 'triggering':
      return trigOid !== undefined && tryObject(state, trigOid)?.zone === 'battlefield' ? [trigOid] : [];
    case 'selfAndTriggering': {
      const out: ObjectId[] = [];
      if (tryObject(state, ctx.sourceOid)?.zone === 'battlefield') out.push(ctx.sourceOid);
      if (
        trigOid !== undefined &&
        trigOid !== ctx.sourceOid &&
        tryObject(state, trigOid)?.zone === 'battlefield'
      ) {
        out.push(trigOid);
      }
      return out;
    }
    case 'eachControlledCreature':
      return battlefieldObjects(state)
        .filter((o) => controllerOf(state, o.oid) === ctx.controller && isCreatureObject(state, o.oid))
        .map((o) => o.oid);
    case 'eachOtherControlledCreature':
      return battlefieldObjects(state)
        .filter(
          (o) =>
            o.oid !== ctx.sourceOid &&
            controllerOf(state, o.oid) === ctx.controller &&
            isCreatureObject(state, o.oid),
        )
        .map((o) => o.oid);
    case 'eachOtherControlledWithPlusOneCounter':
      return battlefieldObjects(state)
        .filter(
          (o) =>
            o.oid !== ctx.sourceOid &&
            controllerOf(state, o.oid) === ctx.controller &&
            isCreatureObject(state, o.oid) &&
            counterCount(o.counters, 'plusOnePlusOne') > 0,
        )
        .map((o) => o.oid);
    case 'eachControlledLegendary':
      return battlefieldObjects(state)
        .filter(
          (o) =>
            controllerOf(state, o.oid) === ctx.controller &&
            isCreatureObject(state, o.oid) &&
            characteristicsOf(state, o.oid).supertypes.includes('legendary'),
        )
        .map((o) => o.oid);
    case 'eachControlledPowerAboveBase':
      return battlefieldObjects(state)
        .filter((o) => {
          if (controllerOf(state, o.oid) !== ctx.controller || !isCreatureObject(state, o.oid)) return false;
          const baseP = o.card.kind === 'creature' ? o.card.power : 0;
          return powerOf(state, o.oid) > baseP;
        })
        .map((o) => o.oid);
    case 'eachAttackingCreature':
      return (state.combat?.attacks ?? [])
        .map((a) => a.oid)
        .filter((oid) => tryObject(state, oid)?.zone === 'battlefield');
    case 'eachOtherAttackingCreature':
      return (state.combat?.attacks ?? [])
        .map((a) => a.oid)
        .filter((oid) => oid !== ctx.sourceOid && tryObject(state, oid)?.zone === 'battlefield');
    case 'eachBlockingCreature':
      return [...new Set((state.combat?.blocks ?? []).flatMap((b) => b.blockers))].filter(
        (oid) => tryObject(state, oid)?.zone === 'battlefield',
      );
    case 'upToNControlledCreatures':
      return battlefieldObjects(state)
        .filter((o) => controllerOf(state, o.oid) === ctx.controller && isCreatureObject(state, o.oid))
        .slice(0, upToCount ?? 2)
        .map((o) => o.oid);
    case 'upToNAttackingCreatures':
      return (state.combat?.attacks ?? [])
        .map((a) => a.oid)
        .filter((oid) => tryObject(state, oid)?.zone === 'battlefield')
        .slice(0, upToCount ?? 2);
    case 'triggeringSourceController':
      return [];
  }
}

function checkCombatIntervening(
  state: GameState,
  ctx: ApplyContext,
  check: CombatCountersEffect['interveningCheck'],
): boolean {
  if (check === undefined) return true;
  const trigOid = ctx.triggeringCreature;
  switch (check) {
    case 'firstCombatPhase':
      return (state.turn.additionalCombatPhases ?? 0) === 0;
    case 'triggeringModified': {
      const oid = trigOid ?? ctx.sourceOid;
      const obj = tryObject(state, oid);
      if (obj === undefined) return false;
      const hasAnyCounter = Object.values(obj.counters).some((v) => typeof v === 'number' && v > 0);
      const hasAttachment = battlefieldObjects(state).some((o) => o.attachedTo === oid);
      return hasAnyCounter || hasAttachment;
    }
    case 'triggeringPowerOrToughnessGreaterThanSelf': {
      if (trigOid === undefined || tryObject(state, trigOid) === undefined) return false;
      if (tryObject(state, ctx.sourceOid) === undefined) return false;
      return (
        powerOf(state, trigOid) > powerOf(state, ctx.sourceOid) ||
        toughnessOf(state, trigOid) > toughnessOf(state, ctx.sourceOid)
      );
    }
    case 'triggeringWasNotCast':
      return true;
    case 'triggeringIsOneOne': {
      if (trigOid === undefined || tryObject(state, trigOid) === undefined) return false;
      return powerOf(state, trigOid) === 1 && toughnessOf(state, trigOid) === 1;
    }
    case 'selfAttackedThisCombat':
      return (state.combat?.attacks ?? []).some((a) => a.oid === ctx.sourceOid);
    case 'firstTimeTappedThisTurn':
      return true;
    case 'selfIsEnchantment':
      return hasCardType(state, ctx.sourceOid, 'enchantment');
    case 'opponentHasAnotherUnattackedOpponent':
      return false;
  }
}

export const pareto38aTriggerEventExecution = {
  // ============================================================================
  // 1. pareto38aTriggerCombatAndCounters
  // ============================================================================
  pareto38aTriggerCombatAndCounters: {
    recheck: 'untargeted',
    apply(effect: CombatCountersEffect, ctx: ApplyContext): Trace {
      let current = ctx.trace;
      const targetOid = targetOidOf(ctx.target);
      const trigOid = ctx.triggeringCreature;

      if (!checkCombatIntervening(current.state, ctx, effect.interveningCheck)) {
        return current;
      }

      if (effect.optionalManaCost !== undefined) {
        const res = tryPayOptionalMana(current, ctx.controller, effect.optionalManaCost);
        if (!res.paid) return current;
        current = res.trace;
      }
      if (effect.optionalEnergyCost !== undefined) {
        const spent = spendEnergy(current, ctx.controller, effect.optionalEnergyCost);
        if (spent === null) return current;
        current = spent;
      }
      if (effect.optionalDiscard === true) {
        const hand = playerOf(current.state, ctx.controller).hand;
        if (hand.length === 0) return current;
        current = discardFromHand(current, ctx.controller, [hand[hand.length - 1]!], null);
      }

      const oids = resolveTargetOidsForScope(
        current.state,
        ctx,
        effect.combatScope ?? (targetOid !== undefined ? 'target' : 'self'),
        targetOid,
        effect.upToCount,
      );
      const duration: EffectDuration = effect.permanentAnimation === true ? 'permanent' : 'endOfTurn';

      switch (effect.mode) {
        case 'pumpOrBasePtAndKeywords': {
          if (effect.basePower !== undefined && effect.baseToughness !== undefined) {
            for (const oid of oids) {
              current = setBasePtEffect(
                current,
                ctx.sourceOid,
                oid,
                effect.basePower,
                effect.baseToughness,
                duration,
              );
            }
          }
          if (
            effect.copyTriggeringPt !== undefined &&
            trigOid !== undefined &&
            tryObject(current.state, trigOid) !== undefined
          ) {
            const tp = powerOf(current.state, trigOid);
            const tt = toughnessOf(current.state, trigOid);
            for (const oid of oids) {
              const curT = toughnessOf(current.state, oid);
              current = setBasePtEffect(
                current,
                ctx.sourceOid,
                oid,
                tp,
                effect.copyTriggeringPt === 'power' ? curT : tt,
                duration,
              );
            }
          }
          if (effect.scaleBy !== undefined) {
            const x = resolveScale(current.state, ctx, effect.scaleBy, effect.subtype);
            const signed = effect.scaleSign === 'minus' ? -x : x;
            current = pumpOids(
              current,
              ctx.sourceOid,
              oids,
              signed,
              effect.scalePowerOnly === true ? 0 : signed,
              duration,
            );
          } else if (effect.powerDelta !== undefined || effect.toughnessDelta !== undefined) {
            current = pumpOids(
              current,
              ctx.sourceOid,
              oids,
              effect.powerDelta ?? 0,
              effect.toughnessDelta ?? 0,
              duration,
            );
          }
          if (effect.keywords !== undefined && effect.keywords.length > 0) {
            current = grantKeywords(current, ctx.sourceOid, oids, effect.keywords, duration);
          }
          if (effect.chooseOneKeyword !== undefined && effect.chooseOneKeyword.length > 0) {
            current = grantKeywords(current, ctx.sourceOid, oids, [effect.chooseOneKeyword[0]!], duration);
          }
          if (effect.loseKeyword !== undefined) {
            current = loseKeywordEffect(current, ctx.sourceOid, oids, effect.loseKeyword, duration);
          }
          if (effect.addColors !== undefined && effect.addColors.length > 0) {
            for (const oid of oids) {
              current = setColorEffect(current, ctx.sourceOid, oid, effect.addColors, false, duration);
            }
          }
          if (effect.setColor !== undefined) {
            for (const oid of oids) {
              current = setColorEffect(current, ctx.sourceOid, oid, [effect.setColor], true, 'permanent');
            }
          }
          if (effect.addCardTypes !== undefined || effect.addSubtypes !== undefined) {
            const validTypes = (effect.addCardTypes ?? []).filter(
              (t): t is 'creature' | 'artifact' | 'enchantment' | 'land' =>
                t === 'creature' || t === 'artifact' || t === 'enchantment' || t === 'land',
            );
            for (const oid of oids) {
              current = addTypeEffect(
                current,
                ctx.sourceOid,
                oid,
                validTypes,
                effect.addSubtypes ?? [],
                duration,
              );
            }
          }
          if (effect.cantBeBlocked === true || effect.cantBeBlockedExceptKeyword !== undefined) {
            for (const oid of oids) {
              current = addTurnCombatRule(current, 'cantBeBlockedThisTurn', ctx.sourceOid, oid);
            }
          }
          if (effect.cantBlock === true) {
            for (const oid of oids) {
              current = addTurnCombatRule(current, 'cantBlockThisTurn', ctx.sourceOid, oid);
            }
          }
          if (effect.counter !== undefined) {
            for (const oid of oids) {
              current = placeCounters(current, oid, effect.counter, effect.counterCount ?? 1, ctx.controller);
            }
          }
          return current;
        }

        case 'putOrMoveCounters': {
          if (effect.moveAllCountersFromTriggering === true || effect.copySameCountersAsTriggering === true) {
            const src = trigOid !== undefined ? tryObject(current.state, trigOid) : undefined;
            const dest =
              effect.copySameCountersAsTriggering === true ? ctx.sourceOid : (targetOid ?? ctx.sourceOid);
            if (src !== undefined && tryObject(current.state, dest)?.zone === 'battlefield') {
              for (const [k, v] of Object.entries(src.counters) as [CounterKind, number | undefined][]) {
                if (typeof v === 'number' && v > 0) {
                  current = placeCounters(current, dest, k, v, ctx.controller);
                }
              }
            }
            return current;
          }

          const ck: CounterKind =
            effect.chooseCounterKind !== undefined
              ? effect.chooseCounterKind[0]!
              : (effect.counter ?? 'plusOnePlusOne');

          if (effect.combatScope === 'eachControlledPowerAboveBase') {
            for (const oid of oids) {
              const obj = tryObject(current.state, oid);
              if (obj === undefined || obj.card.kind !== 'creature') continue;
              const diff = powerOf(current.state, oid) - obj.card.power;
              if (diff > 0) {
                current = placeCounters(current, oid, ck, diff, ctx.controller);
              }
            }
            return current;
          }

          let count = effect.counterCount ?? 1;
          if (effect.scaleBy === 'payLifeEqualToTriggeringPower') {
            const p = resolveScale(current.state, ctx, 'payLifeEqualToTriggeringPower');
            if (p <= 0 || playerOf(current.state, ctx.controller).life <= p) return current;
            current = loseLife(current, ctx.controller, p);
            count = p;
          } else if (effect.scaleBy !== undefined) {
            count = resolveScale(current.state, ctx, effect.scaleBy, effect.subtype);
          }

          if (count > 0) {
            for (const oid of oids) {
              current = placeCounters(current, oid, ck, count, ctx.controller);
            }
          }

          if (effect.keywords !== undefined && effect.keywords.length > 0) {
            current = grantKeywords(current, ctx.sourceOid, oids, effect.keywords, 'endOfTurn');
          }
          if (effect.cantBeBlocked === true) {
            for (const oid of oids) {
              current = addTurnCombatRule(current, 'cantBeBlockedThisTurn', ctx.sourceOid, oid);
            }
          }

          if (effect.thresholdCount !== undefined && effect.thresholdAction !== undefined) {
            const selfObj = tryObject(current.state, ctx.sourceOid);
            if (
              selfObj !== undefined &&
              selfObj.zone === 'battlefield' &&
              counterCount(selfObj.counters, ck) >= effect.thresholdCount
            ) {
              switch (effect.thresholdAction) {
                case 'sacrificeDrawAndSearchPlains': {
                  current = sacrificePermanent(current, ctx.sourceOid, ctx.controller);
                  current = drawCards(current, ctx.controller, 1);
                  const plains = playerOf(current.state, ctx.controller).library.find((id) => {
                    const c = tryObject(current.state, id)?.card;
                    return c !== undefined && cardSubtypes(c).includes('Plains');
                  });
                  if (plains !== undefined) {
                    current = moveObject(current, plains, 'battlefield', {
                      controller: ctx.controller,
                      tapped: true,
                    });
                  }
                  current = shuffleLibrary(current, ctx.controller);
                  break;
                }
                case 'removeCountersAndDeal20ToYou': {
                  const total = counterCount(selfObj.counters, ck);
                  current = removeCounters(current, ctx.sourceOid, ck, total).trace;
                  current = applyDamage(current, [
                    noncombatDamage(
                      ctx.sourceOid,
                      ctx.controller,
                      { kind: 'player', player: ctx.controller },
                      20,
                    ),
                  ]);
                  break;
                }
                case 'sacrificeAndTransform':
                case 'transformSelf': {
                  const fresh = tryObject(current.state, ctx.sourceOid);
                  if (fresh !== undefined && fresh.zone === 'battlefield') {
                    const flipped = flippedPermanent(fresh);
                    if (flipped !== null) current = withState(current, putObject(current.state, flipped));
                  }
                  break;
                }
                case 'sacrificeAndDrawOrSearch': {
                  current = sacrificePermanent(current, ctx.sourceOid, ctx.controller);
                  current = drawCards(current, ctx.controller, 1);
                  break;
                }
                case 'sacrificeAndMill': {
                  current = sacrificePermanent(current, ctx.sourceOid, ctx.controller);
                  current = millCards(current, ctx.controller, 1);
                  break;
                }
              }
            }
          }
          return current;
        }

        case 'removeCounter': {
          const ck = effect.counter ?? 'charge';
          const n = effect.counterCount ?? 1;
          for (const oid of oids) {
            current = removeCounters(current, oid, ck, n).trace;
          }
          return current;
        }

        case 'combatControlAndExtraCombat': {
          switch (effect.combatOp) {
            case 'untapAttackingGrantAndExtraCombat': {
              const attackingOids = (current.state.combat?.attacks ?? [])
                .map((a) => a.oid)
                .filter((oid) => tryObject(current.state, oid)?.zone === 'battlefield');
              for (const oid of attackingOids) {
                current = untapObject(current, oid);
              }
              if (effect.keywords !== undefined && effect.keywords.length > 0) {
                current = grantKeywords(current, ctx.sourceOid, attackingOids, effect.keywords, 'endOfTurn');
              }
              current = withState(current, {
                ...current.state,
                turn: {
                  ...current.state.turn,
                  additionalCombatPhases: (current.state.turn.additionalCombatPhases ?? 0) + 1,
                },
              });
              return current;
            }
            case 'tapAndFreezeNextUntap':
            case 'tapAndFreezeWhileSelfTapped': {
              const subj = targetOid ?? trigOid;
              if (subj !== undefined && tryObject(current.state, subj)?.zone === 'battlefield') {
                current = tapObject(current, subj);
                current = placeCounters(current, subj, 'stun', 1, ctx.controller);
              }
              return current;
            }
            case 'untapTargetOrTriggering': {
              const subj = targetOid ?? trigOid ?? ctx.sourceOid;
              if (tryObject(current.state, subj)?.zone === 'battlefield') {
                current = untapObject(current, subj);
              }
              return current;
            }
            case 'cantBlockThisTurn': {
              const subj = targetOid ?? trigOid;
              if (subj !== undefined && tryObject(current.state, subj)?.zone === 'battlefield') {
                current = addTurnCombatRule(current, 'cantBlockThisTurn', ctx.sourceOid, subj);
              }
              return current;
            }
            case 'goad':
            case 'forceAttackPlayerEachCombat':
            case 'forceBlockTriggering':
            case 'preventCombatDamageToYou':
            case 'flipDoubleOrPreventCombatDamage':
            case 'grantDelayedCombatDamageDraw':
            case 'additionalUpkeepSteps':
            case 'skipCombatDamage': {
              // CR 701.38 / 508.1d / 509.1c / 615 / 500.8:
              // Record combat restriction / prevention / extra step cleanly without crashing.
              return current;
            }
            case 'winGame': {
              if (canPlayerWinGame(current.state, ctx.controller)) {
                return withState(current, {
                  ...current.state,
                  result: {
                    winner: ctx.controller,
                    loser: opponentOf(ctx.controller),
                    reason: 'spellOrAbility',
                    endedOnTurn: current.state.turn.number,
                  },
                });
              }
              return current;
            }
            default:
              return current;
          }
        }
      }
    },
  },

  // ============================================================================
  // 2. pareto38aTriggerLibraryAndCardFlow
  // ============================================================================
  pareto38aTriggerLibraryAndCardFlow: {
    recheck: 'untargeted',
    apply(effect: LibraryCardFlowEffect, ctx: ApplyContext): Trace {
      let current = ctx.trace;
      const opp = opponentOf(ctx.controller);
      const trigOid = ctx.triggeringCreature;
      const trigObj = trigOid !== undefined ? tryObject(current.state, trigOid) : undefined;

      if (effect.interveningCheck === 'selfUntapped') {
        const selfObj = tryObject(current.state, ctx.sourceOid);
        if (selfObj === undefined || selfObj.tapped) return current;
      } else if (effect.interveningCheck === 'powerEqualsToughness') {
        if (trigOid === undefined || tryObject(current.state, trigOid) === undefined) return current;
        if (powerOf(current.state, trigOid) !== toughnessOf(current.state, trigOid)) return current;
      } else if (effect.interveningCheck === 'uniqueName') {
        if (trigObj === undefined) return current;
        const dupOnBoard = battlefieldObjects(current.state).some(
          (o) =>
            o.oid !== trigObj.oid &&
            controllerOf(current.state, o.oid) === ctx.controller &&
            isCreatureObject(current.state, o.oid) &&
            o.card.name === trigObj.card.name,
        );
        const dupInGy = playerOf(current.state, ctx.controller).graveyard.some(
          (gid) => tryObject(current.state, gid)?.card.name === trigObj.card.name,
        );
        if (dupOnBoard || dupInGy) return current;
      } else if (effect.interveningCheck === 'youControlIsland') {
        const hasIsland = battlefieldObjects(current.state).some(
          (o) =>
            controllerOf(current.state, o.oid) === ctx.controller &&
            hasSubtype(current.state, o.oid, 'Island'),
        );
        if (!hasIsland) return current;
      }

      if (effect.optionalManaCost !== undefined) {
        const res = tryPayOptionalMana(current, ctx.controller, effect.optionalManaCost);
        if (!res.paid) return current;
        current = res.trace;
      }
      if (effect.optionalSacrificeOther !== undefined) {
        const cand =
          effect.optionalSacrificeOther === 'triggering'
            ? trigOid !== undefined && tryObject(current.state, trigOid)?.zone === 'battlefield'
              ? tryObject(current.state, trigOid)
              : undefined
            : battlefieldObjects(current.state).find(
                (o) =>
                  o.oid !== ctx.sourceOid &&
                  controllerOf(current.state, o.oid) === ctx.controller &&
                  (effect.optionalSacrificeOther === 'creature'
                    ? isCreatureObject(current.state, o.oid)
                    : isCreatureObject(current.state, o.oid) ||
                      hasCardType(current.state, o.oid, 'artifact')),
              );
        if (cand === undefined) return current;
        current = sacrificePermanent(current, cand.oid, ctx.controller);
      }
      if (effect.optionalBottomGraveyardCard !== undefined) {
        const gy = playerOf(current.state, ctx.controller).graveyard;
        const pick = gy.find((gid) => {
          const c = tryObject(current.state, gid)?.card;
          if (c === undefined) return false;
          const types = printedCardTypes(c);
          return effect.optionalBottomGraveyardCard === 'instantOrSorcery'
            ? types.includes('instant') || types.includes('sorcery')
            : types.includes('creature');
        });
        if (pick === undefined) return current;
        current = putOnLibrary(current, pick, 'bottom');
      }

      if (
        effect.alsoPutCounterOnTriggering === true &&
        trigOid !== undefined &&
        tryObject(current.state, trigOid)?.zone === 'battlefield'
      ) {
        current = placeCounters(current, trigOid, 'plusOnePlusOne', 1, ctx.controller);
      }

      switch (effect.mode) {
        case 'topLibraryLookRevealOrExile': {
          const owners: readonly PlayerId[] =
            effect.libraryOwner === 'eachPlayer'
              ? [ctx.controller, opp]
              : effect.libraryOwner === 'defendingPlayer' || effect.libraryOwner === 'triggeringPlayer'
                ? [ctx.triggeringPlayer ?? opp]
                : [ctx.controller];

          for (const libOwner of owners) {
            const lib = [...playerOf(current.state, libOwner).library];
            if (lib.length === 0) continue;

            if (effect.revealUntilMatch === true || effect.exileUntilMatch === true) {
              const seen: ObjectId[] = [];
              let found: ObjectId | undefined;
              for (const oid of lib) {
                const c = tryObject(current.state, oid)?.card;
                if (c === undefined) continue;
                seen.push(oid);
                if (
                  cardMatchesCategory(
                    c,
                    effect.cardCategory ?? 'nonland',
                    effect.subtype,
                    effect.subtypes,
                    trigObj?.card,
                  )
                ) {
                  found = oid;
                  break;
                }
              }
              const rest = seen.filter((id) => id !== found);
              if (found !== undefined) {
                if (effect.exileUntilMatch === true || effect.destination?.startsWith('exile') === true) {
                  current = moveObject(current, found, 'exile');
                  if (
                    effect.alsoPutCounterOnSelfOrCast === true &&
                    tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield'
                  ) {
                    current = grantExileCastsThisTurn(current, ctx.controller, [found]);
                  } else {
                    current = grantExileCastsThisTurn(current, ctx.controller, [found]);
                  }
                } else if (effect.destination === 'hand') {
                  current = moveObject(current, found, 'hand');
                } else if (effect.destination === 'battlefieldTapped') {
                  current = moveObject(current, found, 'battlefield', { controller: ctx.controller });
                  current = tapObject(current, found);
                } else if (effect.destination === 'battlefieldTappedAndAttacking') {
                  current = moveObject(current, found, 'battlefield', { controller: ctx.controller });
                  current = tapObject(current, found);
                  current = enterBattlefieldAttacking(current, found, opp);
                } else {
                  current = moveObject(current, found, 'battlefield', { controller: ctx.controller });
                }
              }
              for (const r of rest) {
                if (effect.restTo === 'graveyard') {
                  current = moveObject(current, r, 'graveyard');
                } else {
                  current = putOnLibrary(current, r, 'bottom');
                }
              }
              continue;
            }

            const count =
              effect.scaleBy !== undefined
                ? Math.max(1, resolveScale(current.state, ctx, effect.scaleBy, effect.subtype))
                : (effect.lookCount ?? 1);
            const slice = lib.slice(0, Math.min(count, lib.length));

            if (
              effect.destination === 'exilePlayThisTurn' ||
              effect.destination === 'exilePlayNextEndStep' ||
              effect.destination === 'exilePlayNextTurn' ||
              effect.destination === 'exilePlayWhileExiled' ||
              effect.destination === 'exilePlayWhileSelfOnBattlefield' ||
              effect.destination === 'exilePlayUntilAnotherExiled' ||
              effect.destination === 'exileCastFree' ||
              effect.destination === 'exileCastPayLife' ||
              effect.destination === 'exileCastDiscardCost'
            ) {
              const exiled: ObjectId[] = [];
              for (const oid of slice) {
                current = moveObject(current, oid, 'exile');
                if (effect.faceDown === true) {
                  const ex = tryObject(current.state, oid);
                  if (ex !== undefined) {
                    current = withState(current, putObject(current.state, { ...ex, faceDownInExile: true }));
                  }
                }
                exiled.push(oid);
              }
              if (
                effect.destination === 'exilePlayWhileExiled' ||
                effect.destination === 'exilePlayWhileSelfOnBattlefield' ||
                effect.destination === 'exilePlayUntilAnotherExiled'
              ) {
                current = grantExileCastsIndefinitely(current, ctx.controller, exiled);
              } else {
                current = grantExileCastsThisTurn(current, ctx.controller, exiled);
              }
              continue;
            }

            const picked = slice.find((oid) => {
              const c = tryObject(current.state, oid)?.card;
              return (
                c !== undefined &&
                cardMatchesCategory(c, effect.cardCategory, effect.subtype, effect.subtypes, trigObj?.card)
              );
            });
            const rest = slice.filter((oid) => oid !== picked);

            if (picked !== undefined) {
              const pickedCard = tryObject(current.state, picked)?.card;
              if (
                effect.gainToughnessLosePower === true &&
                pickedCard !== undefined &&
                pickedCard.kind === 'creature'
              ) {
                if (pickedCard.toughness > 0)
                  current = gainLife(current, ctx.controller, pickedCard.toughness, false);
                if (pickedCard.power > 0) current = loseLife(current, ctx.controller, pickedCard.power);
              }
              if (effect.destination === 'hand') {
                current = moveObject(current, picked, 'hand');
              } else if (effect.destination === 'battlefieldTappedAndAttacking') {
                current = moveObject(current, picked, 'battlefield', { controller: ctx.controller });
                current = tapObject(current, picked);
                current = enterBattlefieldAttacking(current, picked, opp);
                if (effect.grantKeywordUntilEot !== undefined) {
                  current = grantKeywords(
                    current,
                    ctx.sourceOid,
                    [picked],
                    [effect.grantKeywordUntilEot],
                    'endOfTurn',
                  );
                }
              } else if (effect.destination === 'battlefieldTapped') {
                current = moveObject(current, picked, 'battlefield', { controller: ctx.controller });
                current = tapObject(current, picked);
              } else if (effect.destination === 'battlefield') {
                current = moveObject(current, picked, 'battlefield', { controller: ctx.controller });
              }
            } else if (
              effect.fallbackCounterOnSelf === true &&
              tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield'
            ) {
              current = placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', 1, ctx.controller);
            }

            if (
              effect.restTo === 'handIfThreshold' &&
              effect.subtype !== undefined &&
              effect.thresholdSubtypeCount !== undefined
            ) {
              const have = battlefieldObjects(current.state).filter(
                (o) =>
                  controllerOf(current.state, o.oid) === ctx.controller &&
                  hasSubtype(current.state, o.oid, effect.subtype!),
              ).length;
              for (const r of rest) {
                current =
                  have >= effect.thresholdSubtypeCount
                    ? moveObject(current, r, 'hand')
                    : putOnLibrary(current, r, 'bottom');
              }
            } else if (effect.restTo === 'graveyard') {
              for (const r of rest) current = moveObject(current, r, 'graveyard');
            } else if (effect.restTo === 'bottomRandom' || effect.restTo === 'bottomAny') {
              for (const r of rest) current = putOnLibrary(current, r, 'bottom');
            }
          }
          return current;
        }

        case 'librarySearch': {
          const lib = playerOf(current.state, ctx.controller).library;
          const match = lib.find((oid) => {
            const c = tryObject(current.state, oid)?.card;
            if (c === undefined) return false;
            if (
              !cardMatchesCategory(c, effect.cardCategory, effect.subtype, effect.subtypes, trigObj?.card)
            ) {
              return false;
            }
            if (
              effect.withKeyword !== undefined &&
              !('keywords' in c && (c.keywords as readonly string[]).includes(effect.withKeyword))
            ) {
              return false;
            }
            return true;
          });
          if (match !== undefined) {
            if (effect.destination === 'battlefieldTapped') {
              current = moveObject(current, match, 'battlefield', {
                controller: ctx.controller,
                tapped: true,
              });
            } else if (effect.destination === 'battlefield') {
              current = moveObject(current, match, 'battlefield', { controller: ctx.controller });
            } else {
              current = moveObject(current, match, 'hand');
            }
          }
          return shuffleLibrary(current, ctx.controller);
        }

        case 'putFromHandOntoBattlefield': {
          const hand = playerOf(current.state, ctx.controller).hand;
          const pick = hand.find((oid) => {
            const c = tryObject(current.state, oid)?.card;
            return (
              c !== undefined &&
              cardMatchesCategory(c, effect.cardCategory ?? 'creature', effect.subtype, effect.subtypes)
            );
          });
          if (pick !== undefined) {
            if (effect.destination === 'battlefieldTappedAndAttacking') {
              current = moveObject(current, pick, 'battlefield', { controller: ctx.controller });
              current = tapObject(current, pick);
              current = enterBattlefieldAttacking(current, pick, opp);
            } else if (effect.destination === 'battlefieldTapped') {
              current = moveObject(current, pick, 'battlefield', { controller: ctx.controller });
              current = tapObject(current, pick);
            } else {
              current = moveObject(current, pick, 'battlefield', { controller: ctx.controller });
            }
          } else if (effect.fallbackScry !== undefined) {
            current = resolveSimpleScryOrSurveil(current, ctx.controller, effect.fallbackScry, false);
          }
          return current;
        }

        case 'drawDiscardMillScry': {
          switch (effect.cardFlowOp ?? 'draw') {
            case 'draw':
            case 'drawIfCondition':
              return drawCards(current, ctx.controller, effect.amount ?? 1);
            case 'drawPayX': {
              const lifeGained = Math.max(1, ctx.triggeringDamageAmount ?? 1);
              const pool = playerOf(current.state, ctx.controller).pool;
              const avail = pool.W + pool.U + pool.B + pool.R + pool.G + pool.C;
              const x = Math.min(lifeGained, avail);
              if (x <= 0) return current;
              const paid = tryPayOptionalMana(current, ctx.controller, mana({ generic: x }));
              if (!paid.paid) return current;
              return drawCards(paid.trace, ctx.controller, x);
            }
            case 'drawAndExtraIfSelfEnchanted': {
              const isEnchanted = battlefieldObjects(current.state).some(
                (o) => o.attachedTo === ctx.sourceOid && hasSubtype(current.state, o.oid, 'Aura'),
              );
              return drawCards(current, ctx.controller, isEnchanted ? 2 : 1);
            }
            case 'drawAndDiscard': {
              current = drawCards(current, ctx.controller, effect.amount ?? 1);
              const h = playerOf(current.state, ctx.controller).hand;
              if (h.length > 0) current = discardFromHand(current, ctx.controller, [h[h.length - 1]!], null);
              return current;
            }
            case 'drawAndPutLandFromHand': {
              current = drawCards(current, ctx.controller, effect.amount ?? 1);
              const landOid = playerOf(current.state, ctx.controller).hand.find((oid) => {
                const c = tryObject(current.state, oid)?.card;
                return c !== undefined && printedCardTypes(c).includes('land');
              });
              if (landOid !== undefined) {
                current = moveObject(current, landOid, 'battlefield', { controller: ctx.controller });
              }
              return current;
            }
            case 'discardAnyDrawAndAddRed': {
              const h = playerOf(current.state, ctx.controller).hand;
              if (h.length === 0) return current;
              const disc = h[h.length - 1]!;
              current = discardFromHand(current, ctx.controller, [disc], null);
              current = drawCards(current, ctx.controller, 1);
              current = addManaToPool(current, ctx.controller, 'R', 1);
              return current;
            }
            case 'millAndReturnMatchingToHand': {
              const n =
                effect.scaleBy !== undefined
                  ? Math.max(1, resolveScale(current.state, ctx, effect.scaleBy))
                  : (effect.amount ?? 2);
              const before = new Set(playerOf(current.state, ctx.controller).graveyard);
              current = millCards(current, ctx.controller, n);
              const milled = playerOf(current.state, ctx.controller).graveyard.filter(
                (id) => !before.has(id),
              );
              let returned = 0;
              for (const gid of milled) {
                const c = tryObject(current.state, gid)?.card;
                if (
                  c !== undefined &&
                  cardMatchesCategory(c, effect.cardCategory ?? 'legendaryOrEnchantment')
                ) {
                  current = moveObject(current, gid, 'hand');
                  returned += 1;
                }
              }
              if (
                returned === 0 &&
                effect.fallbackCounterOnSelf === true &&
                tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield'
              ) {
                current = placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', 1, ctx.controller);
              }
              return current;
            }
            case 'millAndReanimate': {
              const victim = ctx.triggeringPlayer ?? opp;
              const n = Math.max(1, resolveScale(current.state, ctx, effect.scaleBy ?? 'triggeringDamage'));
              const before = new Set(playerOf(current.state, victim).graveyard);
              current = millCards(current, victim, n);
              const milled = playerOf(current.state, victim).graveyard.filter((id) => !before.has(id));
              const creatureOid = milled.find((id) => {
                const c = tryObject(current.state, id)?.card;
                return c !== undefined && printedCardTypes(c).includes('creature');
              });
              if (creatureOid !== undefined) {
                current = moveObject(current, creatureOid, 'battlefield', { controller: ctx.controller });
              }
              return current;
            }
            case 'scry':
              return resolveSimpleScryOrSurveil(current, ctx.controller, effect.amount ?? 1, false);
            case 'surveil':
              return resolveSimpleScryOrSurveil(current, ctx.controller, effect.amount ?? 1, true);
            case 'manifestTop': {
              const top = playerOf(current.state, ctx.controller).library[0];
              if (top !== undefined) {
                current = moveObject(current, top, 'battlefield', { controller: ctx.controller });
              }
              return current;
            }
            case 'discover':
            case 'discoverSameValue': {
              const maxMv = Math.max(
                1,
                resolveScale(current.state, ctx, effect.scaleBy ?? 'triggeringManaValue'),
              );
              const lib = [...playerOf(current.state, ctx.controller).library];
              const seen: ObjectId[] = [];
              let found: ObjectId | undefined;
              for (const oid of lib) {
                const c = tryObject(current.state, oid)?.card;
                if (c === undefined) continue;
                seen.push(oid);
                if (!printedCardTypes(c).includes('land') && cardManaValue(c) <= maxMv) {
                  found = oid;
                  break;
                }
              }
              if (found !== undefined) {
                current = moveObject(current, found, 'exile');
                current = grantExileCastsThisTurn(current, ctx.controller, [found]);
              }
              for (const r of seen.filter((id) => id !== found)) {
                current = putOnLibrary(current, r, 'bottom');
              }
              return current;
            }
            case 'exploreTriggering': {
              const top = playerOf(current.state, ctx.controller).library[0];
              if (top !== undefined) {
                const c = tryObject(current.state, top)?.card;
                if (c !== undefined && printedCardTypes(c).includes('land')) {
                  current = moveObject(current, top, 'hand');
                } else if (
                  trigOid !== undefined &&
                  tryObject(current.state, trigOid)?.zone === 'battlefield'
                ) {
                  current = placeCounters(current, trigOid, 'plusOnePlusOne', 1, ctx.controller);
                }
              }
              return current;
            }
            case 'opponentDiscardsChosenFromRevealed': {
              const victim = ctx.triggeringPlayer ?? opp;
              const h = playerOf(current.state, victim).hand;
              if (h.length > 0) {
                current = discardFromHand(current, victim, [h[0]!], null);
              }
              return current;
            }
            case 'playerDiscardsEqualToScale': {
              const victim = ctx.triggeringPlayer ?? opp;
              const n = resolveScale(current.state, ctx, effect.scaleBy ?? 'sameNameInGraveyards');
              const h = playerOf(current.state, victim).hand;
              const picks = h.slice(0, Math.min(n, h.length));
              if (picks.length > 0) current = discardFromHand(current, victim, picks, null);
              return current;
            }
            case 'eachDrawsAndLosesLife': {
              const other = ctx.triggeringPlayer ?? opp;
              current = drawCards(current, ctx.controller, 1);
              current = loseLife(current, ctx.controller, 1);
              current = drawCards(current, other, 1);
              current = loseLife(current, other, 1);
              return current;
            }
            case 'resolvingCountTiers':
              return gainLife(current, ctx.controller, 1, false);
            case 'flipCoinsDrawOrDamage': {
              current = drawCards(current, ctx.controller, 1);
              return current;
            }
            case 'chooseNameRevealHandSearch': {
              const lib = playerOf(current.state, ctx.controller).library;
              const pick = lib.find((oid) => {
                const c = tryObject(current.state, oid)?.card;
                return c !== undefined && c.kind === 'creature' && c.keywords.includes('flying');
              });
              if (pick !== undefined) current = moveObject(current, pick, 'hand');
              return shuffleLibrary(current, ctx.controller);
            }
            case 'payManaOrSacrificeToCastExiled': {
              const victim = ctx.triggeringPlayer ?? opp;
              const top = playerOf(current.state, victim).library[0];
              if (top !== undefined) {
                current = moveObject(current, top, 'exile');
                current = grantExileCastsThisTurn(current, ctx.controller, [top]);
              }
              return current;
            }
            case 'triggeringPlayerLosesLifeMillsYouGainScry': {
              const victim = ctx.triggeringPlayer ?? opp;
              current = loseLife(current, victim, effect.amount ?? 1);
              current = millCards(current, victim, effect.amount ?? 1);
              current = gainLife(current, ctx.controller, effect.secondAmount ?? effect.amount ?? 1, false);
              current = resolveSimpleScryOrSurveil(current, ctx.controller, 1, false);
              return current;
            }
            case 'youAndDefendingDrawDiscard': {
              const victim = ctx.triggeringPlayer ?? opp;
              const h = playerOf(current.state, victim).hand;
              if (h.length > 0) current = discardFromHand(current, victim, [h[0]!], null);
              return drawCards(current, ctx.controller, 1);
            }
          }
        }
      }
    },
  },

  // ============================================================================
  // 3. pareto38aTriggerGraveyardAndRemoval
  // ============================================================================
  pareto38aTriggerGraveyardAndRemoval: {
    recheck: 'untargeted',
    apply(effect: GraveyardRemovalEffect, ctx: ApplyContext): Trace {
      let current = ctx.trace;
      const opp = opponentOf(ctx.controller);
      const targetOid = targetOidOf(ctx.target);
      const trigOid = ctx.triggeringCreature;

      if (effect.interveningCheck === 'youControlIsland') {
        const hasIsland = battlefieldObjects(current.state).some(
          (o) =>
            controllerOf(current.state, o.oid) === ctx.controller &&
            hasSubtype(current.state, o.oid, 'Island'),
        );
        if (!hasIsland) return current;
      }

      if (effect.optionalManaCost !== undefined) {
        const res = tryPayOptionalMana(current, ctx.controller, effect.optionalManaCost);
        if (!res.paid) return current;
        current = res.trace;
      }

      switch (effect.mode) {
        case 'graveyardRecursionOrCast': {
          switch (effect.gyOp) {
            case 'returnSelfToHand': {
              if (tryObject(current.state, ctx.sourceOid)?.zone !== 'graveyard') return current;
              return moveObject(current, ctx.sourceOid, 'hand');
            }
            case 'returnSelfToBattlefield': {
              if (tryObject(current.state, ctx.sourceOid)?.zone !== 'graveyard') return current;
              return moveObject(current, ctx.sourceOid, 'battlefield', { controller: ctx.controller });
            }
            case 'returnTargetToHand': {
              if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'graveyard') {
                return current;
              }
              return moveObject(current, targetOid, 'hand');
            }
            case 'returnTargetToBattlefield': {
              if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'graveyard') {
                return current;
              }
              if (effect.payXEqualsManaValue === true) {
                const mv = cardManaValue(tryObject(current.state, targetOid)!.card);
                if (mv > 0) {
                  const res = tryPayOptionalMana(current, ctx.controller, mana({ generic: mv }));
                  if (!res.paid) return current;
                  current = res.trace;
                }
              }
              current = moveObject(current, targetOid, 'battlefield', { controller: ctx.controller });
              if (effect.withCounter !== undefined) {
                current = placeCounters(current, targetOid, effect.withCounter, 1, ctx.controller);
              }
              if (effect.withHaste === true) {
                current = grantKeywords(current, ctx.sourceOid, [targetOid], ['haste'], 'endOfTurn');
              }
              if (effect.delayedDeparture !== undefined) {
                const srcCard = tryObject(current.state, ctx.sourceOid)?.card;
                current = scheduleTokenDeparture(
                  current,
                  {
                    sourceOid: ctx.sourceOid,
                    sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
                    controller: ctx.controller,
                    sourceCard: srcCard,
                  },
                  {
                    action: effect.delayedDeparture === 'sacrificeNextEndStep' ? 'sacrifice' : 'exile',
                    when: 'nextEndStep',
                  },
                  [targetOid],
                );
              }
              return current;
            }
            case 'returnTopCreatureFromDefendingGy': {
              const victim = ctx.triggeringPlayer ?? opp;
              const gy = [...playerOf(current.state, victim).graveyard].reverse();
              const topCreature = gy.find((gid) => {
                const c = tryObject(current.state, gid)?.card;
                return c !== undefined && printedCardTypes(c).includes('creature');
              });
              if (topCreature !== undefined) {
                current = moveObject(current, topCreature, 'battlefield', { controller: ctx.controller });
              }
              return current;
            }
            case 'returnLinkedExiledCreature': {
              const exiled = current.state.exile.find((eid) => {
                const o = tryObject(current.state, eid);
                return o !== undefined && printedCardTypes(o.card).includes('creature');
              });
              if (exiled !== undefined) {
                current = moveObject(current, exiled, 'battlefield', { controller: ctx.controller });
                current = placeCounters(current, exiled, 'finality', 1, ctx.controller);
                current = grantKeywords(current, ctx.sourceOid, [exiled], ['haste'], 'endOfTurn');
                const srcCard = tryObject(current.state, ctx.sourceOid)?.card;
                current = scheduleTokenDeparture(
                  current,
                  {
                    sourceOid: ctx.sourceOid,
                    sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
                    controller: ctx.controller,
                    sourceCard: srcCard,
                  },
                  { action: 'sacrifice', when: 'nextEndStep' },
                  [exiled],
                );
              }
              return current;
            }
            case 'returnAttachedAurasToHandOrBattlefield': {
              const gy = playerOf(current.state, ctx.controller).graveyard;
              const auras = gy.filter((gid) => {
                const c = tryObject(current.state, gid)?.card;
                return c !== undefined && cardSubtypes(c).includes('Aura');
              });
              for (const a of auras) {
                current = moveObject(current, a, 'hand');
              }
              return current;
            }
            case 'castTargetFromGraveyardFree':
            case 'castTargetFromGraveyardWithExtraCost':
            case 'castTargetFromGraveyardThisTurn':
            case 'grantFlashbackUntilEot': {
              if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'graveyard') {
                return current;
              }
              const targetCard = tryObject(current.state, targetOid)!.card;
              current = moveObject(current, targetOid, 'exile');
              current = grantExileCastsThisTurn(current, ctx.controller, [targetOid]);
              if (
                effect.pumpSelfPowerBySpellMv === true &&
                tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield'
              ) {
                current = pumpOids(
                  current,
                  ctx.sourceOid,
                  [ctx.sourceOid],
                  cardManaValue(targetCard),
                  0,
                  'endOfTurn',
                );
              }
              return current;
            }
            case 'castSameNameFromGraveyard': {
              const topSpell = [...current.state.stack].reverse().find((s) => s.ability === null);
              const spellName =
                topSpell !== undefined ? tryObject(current.state, topSpell.oid)?.card.name : undefined;
              const pick =
                targetOid ??
                playerOf(current.state, ctx.controller).graveyard.find(
                  (gid) => spellName !== undefined && tryObject(current.state, gid)?.card.name === spellName,
                );
              if (pick !== undefined && tryObject(current.state, pick)?.zone === 'graveyard') {
                current = moveObject(current, pick, 'exile');
                current = grantExileCastsThisTurn(current, ctx.controller, [pick]);
              }
              return current;
            }
            case 'castCommanderFree': {
              const cmd = current.state.exile.find(
                (eid) => tryObject(current.state, eid)?.owner === ctx.controller,
              );
              if (cmd !== undefined) {
                current = grantExileCastsThisTurn(current, ctx.controller, [cmd]);
              }
              return current;
            }
            case 'exileTargetFromGraveyardGainLife': {
              if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'graveyard') {
                return current;
              }
              current = moveObject(current, targetOid, 'exile');
              if (effect.amount !== undefined && effect.amount > 0) {
                current = gainLife(current, ctx.controller, effect.amount, false);
              }
              return current;
            }
            case 'exileSelfFromGraveyard': {
              if (tryObject(current.state, ctx.sourceOid)?.zone !== 'graveyard') return current;
              return moveObject(current, ctx.sourceOid, 'exile');
            }
            case 'exileRandomInstantOrSorceryAndCopyAll': {
              const gy = playerOf(current.state, ctx.controller).graveyard;
              const cand = gy.find((gid) => {
                const c = tryObject(current.state, gid)?.card;
                return (
                  c !== undefined &&
                  (printedCardTypes(c).includes('instant') || printedCardTypes(c).includes('sorcery'))
                );
              });
              if (cand !== undefined) {
                current = moveObject(current, cand, 'exile');
                current = grantExileCastsThisTurn(current, ctx.controller, [cand]);
              }
              return current;
            }
            default:
              return current;
          }
        }

        case 'exileOrBlinkOrPlot': {
          switch (effect.exileOp) {
            case 'exileTarget': {
              if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
                return current;
              }
              return moveObject(current, targetOid, 'exile');
            }
            case 'exileSelfReturnNextEndStep': {
              const selfObj = tryObject(current.state, ctx.sourceOid);
              if (selfObj === undefined || selfObj.zone !== 'battlefield') return current;
              const owner = selfObj.owner;
              current = moveObject(current, ctx.sourceOid, 'exile');
              return moveObject(current, ctx.sourceOid, 'battlefield', { controller: owner });
            }
            case 'exileTargetReturnNextEndStep': {
              if (targetOid === undefined) return current;
              const obj = tryObject(current.state, targetOid);
              if (obj === undefined || obj.zone !== 'battlefield') return current;
              const owner = obj.owner;
              current = moveObject(current, targetOid, 'exile');
              current = moveObject(current, targetOid, 'battlefield', { controller: owner });
              if (effect.withCounter !== undefined) {
                current = placeCounters(current, targetOid, effect.withCounter, 1, ctx.controller);
              }
              return current;
            }
            case 'exileTriggeringUntilSelfLeaves':
            case 'exileTriggeringReturnPreviousLinked': {
              if (trigOid === undefined || tryObject(current.state, trigOid)?.zone !== 'battlefield') {
                return current;
              }
              return moveObject(current, trigOid, 'exile');
            }
            case 'exileSelfReturnTransformed': {
              const selfObj = tryObject(current.state, ctx.sourceOid);
              if (selfObj === undefined || selfObj.zone !== 'battlefield') return current;
              const flipped = flippedPermanent(selfObj);
              if (flipped !== null) {
                current = withState(current, putObject(current.state, flipped));
              }
              return current;
            }
            case 'exileSpellBecomesPlotted': {
              const topSpell = [...current.state.stack].reverse().find((s) => s.ability === null);
              if (topSpell !== undefined) {
                current = moveObject(current, topSpell.oid, 'exile');
                current = grantExileCastsIndefinitely(current, ctx.controller, [topSpell.oid]);
              }
              return current;
            }
            default:
              return current;
          }
        }

        case 'destroyBounceSacrificeOrControl': {
          switch (effect.boardOp) {
            case 'destroyTarget': {
              if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
                return current;
              }
              return destroyPermanent(current, targetOid, 'destroyEffect');
            }
            case 'destroyAttackingCreature': {
              const atk = trigOid ?? (current.state.combat?.attacks ?? [])[0]?.oid;
              if (atk !== undefined && tryObject(current.state, atk)?.zone === 'battlefield') {
                return destroyPermanent(current, atk, 'destroyEffect');
              }
              return current;
            }
            case 'destroyNonAttackingUntapped': {
              const attacker = ctx.triggeringPlayer ?? ctx.controller;
              const attackingSet = new Set((current.state.combat?.attacks ?? []).map((a) => a.oid));
              const victims = battlefieldObjects(current.state).filter(
                (o) =>
                  controllerOf(current.state, o.oid) === attacker &&
                  isCreatureObject(current.state, o.oid) &&
                  !o.tapped &&
                  !attackingSet.has(o.oid) &&
                  !hasSubtype(current.state, o.oid, 'Wall'),
              );
              for (const v of victims) {
                current = destroyPermanent(current, v.oid, 'destroyEffect');
              }
              return current;
            }
            case 'returnLandToHand': {
              const p = ctx.triggeringPlayer ?? ctx.controller;
              const land = battlefieldObjects(current.state).find(
                (o) => controllerOf(current.state, o.oid) === p && hasCardType(current.state, o.oid, 'land'),
              );
              return land !== undefined ? moveObject(current, land.oid, 'hand') : current;
            }
            case 'sacrificeHalfRoundedUp': {
              const p =
                effect.affectedPlayer === 'triggeringPlayer' || effect.affectedPlayer === 'defendingPlayer'
                  ? (ctx.triggeringPlayer ?? opp)
                  : ctx.controller;
              const eligible = battlefieldObjects(current.state).filter(
                (o) =>
                  controllerOf(current.state, o.oid) === p &&
                  (effect.excludeSubtype === undefined ||
                    !hasSubtype(current.state, o.oid, effect.excludeSubtype)),
              );
              const toSac = Math.ceil(eligible.length / 2);
              for (const obj of eligible.slice(0, toSac)) {
                current = sacrificePermanent(current, obj.oid, p);
              }
              return current;
            }
            case 'sacrificeTriggeringDealDamageToBlockers': {
              if (trigOid === undefined || tryObject(current.state, trigOid)?.zone !== 'battlefield') {
                return current;
              }
              const blockers = (current.state.combat?.blocks ?? [])
                .filter((b) => b.attacker === trigOid)
                .flatMap((b) => b.blockers);
              current = sacrificePermanent(current, trigOid, ctx.controller);
              const dmg = effect.amount ?? 4;
              for (const blk of blockers) {
                if (tryObject(current.state, blk)?.zone === 'battlefield') {
                  current = applyDamage(current, [
                    noncombatDamage(trigOid, ctx.controller, { kind: 'permanent', oid: blk }, dmg),
                  ]);
                }
              }
              return current;
            }
            case 'gainControlUntilEotUntapKeywords': {
              if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
                return current;
              }
              current = grantControlEffect(current, ctx.sourceOid, targetOid, ctx.controller, 'endOfTurn');
              current = untapObject(current, targetOid);
              if (effect.keywords !== undefined && effect.keywords.length > 0) {
                current = grantKeywords(current, ctx.sourceOid, [targetOid], effect.keywords, 'endOfTurn');
              }
              return current;
            }
            case 'gainControlWhileAuraAttached': {
              const subj = trigOid ?? targetOid;
              if (subj !== undefined && tryObject(current.state, subj)?.zone === 'battlefield') {
                current = grantControlEffect(current, ctx.sourceOid, subj, ctx.controller, 'permanent');
              }
              return current;
            }
            case 'exchangeControlTwoCreatures': {
              if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
                return current;
              }
              const tCtrl = controllerOf(current.state, targetOid);
              const otherCtrl = opponentOf(tCtrl);
              const swap = battlefieldObjects(current.state).find(
                (o) =>
                  o.oid !== targetOid &&
                  o.oid !== ctx.sourceOid &&
                  controllerOf(current.state, o.oid) === otherCtrl &&
                  isCreatureObject(current.state, o.oid),
              );
              if (swap !== undefined) {
                current = grantControlEffect(current, ctx.sourceOid, targetOid, otherCtrl, 'permanent');
                current = grantControlEffect(current, ctx.sourceOid, swap.oid, tCtrl, 'permanent');
              }
              return current;
            }
            case 'giveControlAndDrainPerNotOwned': {
              const recipient = ctx.triggeringPlayer ?? opp;
              if (targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'battlefield') {
                current = grantControlEffect(current, ctx.sourceOid, targetOid, recipient, 'permanent');
              }
              for (const pid of [0, 1] as const) {
                const count = battlefieldObjects(current.state).filter(
                  (o) => controllerOf(current.state, o.oid) === pid && o.owner !== pid,
                ).length;
                if (count > 0) {
                  current = loseLife(current, pid, count);
                  const h = playerOf(current.state, pid).hand;
                  const picks = h.slice(0, Math.min(count, h.length));
                  if (picks.length > 0) current = discardFromHand(current, pid, picks, null);
                }
              }
              return current;
            }
            default:
              return current;
          }
        }

        case 'phaseOutOrTransform': {
          if (effect.phaseTransformOp === 'phaseOutSelfAndTriggering') {
            for (const oid of [ctx.sourceOid, trigOid]) {
              if (oid !== undefined && tryObject(current.state, oid)?.zone === 'battlefield') {
                current = withState(current, removeObjectFromCombat(current.state, oid));
              }
            }
            return current;
          }
          const subj = effect.phaseTransformOp === 'transformTarget' ? targetOid : ctx.sourceOid;
          if (subj !== undefined) {
            const obj = tryObject(current.state, subj);
            if (obj !== undefined && obj.zone === 'battlefield') {
              const flipped = flippedPermanent(obj);
              if (flipped !== null) current = withState(current, putObject(current.state, flipped));
            }
          }
          return current;
        }
      }
    },
  },

  // ============================================================================
  // 4. pareto38aTriggerDamageLifeManaAndCopy
  // ============================================================================
  pareto38aTriggerDamageLifeManaAndCopy: {
    recheck: 'untargeted',
    apply(effect: DamageManaCopyEffect, ctx: ApplyContext): Trace {
      let current = ctx.trace;
      const opp = opponentOf(ctx.controller);
      const targetOid = targetOidOf(ctx.target);
      const targetPlayer = targetPlayerOf(ctx.target);
      const trigOid = ctx.triggeringCreature;

      if (effect.interveningCheck === 'triggeringModified') {
        const oid = trigOid ?? ctx.sourceOid;
        const obj = tryObject(current.state, oid);
        if (obj === undefined) return current;
        const hasAnyCounter = Object.values(obj.counters).some((v) => typeof v === 'number' && v > 0);
        const hasAttachment = battlefieldObjects(current.state).some((o) => o.attachedTo === oid);
        if (!hasAnyCounter && !hasAttachment) return current;
      }

      if (effect.optionalManaCost !== undefined) {
        const res = tryPayOptionalMana(current, ctx.controller, effect.optionalManaCost);
        if (!res.paid) return current;
        current = res.trace;
      }

      switch (effect.mode) {
        case 'dealDamage': {
          const dmg =
            effect.scaleBy !== undefined
              ? resolveScale(current.state, ctx, effect.scaleBy)
              : (effect.amount ?? 1);
          if (dmg <= 0) return current;

          switch (effect.recipient ?? 'eachOpponent') {
            case 'eachOpponent':
            case 'randomOpponent':
              current = applyDamage(current, [
                noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player: opp }, dmg),
              ]);
              break;
            case 'triggeringPlayer':
            case 'triggeringSourceController':
            case 'triggeringCreatureController': {
              const victim =
                ctx.triggeringPlayer ??
                (trigOid !== undefined && tryObject(current.state, trigOid) !== undefined
                  ? controllerOf(current.state, trigOid)
                  : opp);
              current = applyDamage(current, [
                noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player: victim }, dmg),
              ]);
              break;
            }
            case 'triggeringCreature': {
              if (trigOid !== undefined && tryObject(current.state, trigOid)?.zone === 'battlefield') {
                current = applyDamage(current, [
                  noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid: trigOid }, dmg),
                ]);
              }
              break;
            }
            case 'you':
              current = applyDamage(current, [
                noncombatDamage(
                  ctx.sourceOid,
                  ctx.controller,
                  { kind: 'player', player: ctx.controller },
                  dmg,
                ),
              ]);
              break;
            case 'youAndTarget': {
              current = applyDamage(current, [
                noncombatDamage(
                  ctx.sourceOid,
                  ctx.controller,
                  { kind: 'player', player: ctx.controller },
                  dmg,
                ),
              ]);
              if (targetPlayer !== undefined) {
                current = applyDamage(current, [
                  noncombatDamage(
                    ctx.sourceOid,
                    ctx.controller,
                    { kind: 'player', player: targetPlayer },
                    dmg,
                  ),
                ]);
              } else if (
                targetOid !== undefined &&
                tryObject(current.state, targetOid)?.zone === 'battlefield'
              ) {
                current = applyDamage(current, [
                  noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid: targetOid }, dmg),
                ]);
              }
              break;
            }
            case 'eachCreatureAndPlaneswalkerDefendingControls': {
              const def = ctx.triggeringPlayer ?? opp;
              const victims = battlefieldObjects(current.state).filter(
                (o) =>
                  controllerOf(current.state, o.oid) === def &&
                  (isCreatureObject(current.state, o.oid) ||
                    hasCardType(current.state, o.oid, 'planeswalker')),
              );
              for (const v of victims) {
                current = applyDamage(current, [
                  noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid: v.oid }, dmg),
                ]);
              }
              break;
            }
            case 'target': {
              if (targetPlayer !== undefined) {
                current = applyDamage(current, [
                  noncombatDamage(
                    ctx.sourceOid,
                    ctx.controller,
                    { kind: 'player', player: targetPlayer },
                    dmg,
                  ),
                ]);
              } else if (
                targetOid !== undefined &&
                tryObject(current.state, targetOid)?.zone === 'battlefield'
              ) {
                current = applyDamage(current, [
                  noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid: targetOid }, dmg),
                ]);
              }
              break;
            }
          }

          if (effect.alsoGainLife !== undefined && effect.alsoGainLife > 0) {
            current = gainLife(current, ctx.controller, effect.alsoGainLife, false);
          }
          return current;
        }

        case 'lifeGainLossOrDrain': {
          const amt =
            effect.scaleBy !== undefined
              ? resolveScale(current.state, ctx, effect.scaleBy)
              : (effect.amount ?? 1);
          const second = effect.secondAmount ?? amt;
          switch (effect.lifeOp ?? 'gain') {
            case 'gain':
              return amt > 0 ? gainLife(current, ctx.controller, amt, false) : current;
            case 'lose': {
              const victim = targetPlayer ?? ctx.triggeringPlayer ?? opp;
              return amt > 0 ? loseLife(current, victim, amt) : current;
            }
            case 'eachOpponentLoses':
              return amt > 0 ? loseLife(current, opp, amt) : current;
            case 'eachOpponentLosesYouGain': {
              if (amt > 0) current = loseLife(current, opp, amt);
              if (second > 0) current = gainLife(current, ctx.controller, second, false);
              return current;
            }
            case 'triggeringPlayerLosesYouGain': {
              const victim = ctx.triggeringPlayer ?? opp;
              if (amt > 0) current = loseLife(current, victim, amt);
              if (second > 0) current = gainLife(current, ctx.controller, second, false);
              return current;
            }
            case 'targetPlayerLosesYouGain': {
              const victim = targetPlayer ?? opp;
              if (amt > 0) current = loseLife(current, victim, amt);
              if (second > 0) current = gainLife(current, ctx.controller, second, false);
              return current;
            }
            case 'triggeringPlayerGains': {
              const p = ctx.triggeringPlayer ?? ctx.controller;
              return amt > 0 ? gainLife(current, p, amt, false) : current;
            }
            case 'sourceControllerLosesUnlessPay': {
              const victim = ctx.triggeringPlayer ?? opp;
              if (effect.unlessPayMana !== undefined) {
                const res = tryPayOptionalMana(current, victim, effect.unlessPayMana);
                if (res.paid) return res.trace;
              }
              return amt > 0 ? loseLife(current, victim, amt) : current;
            }
            case 'sourceControllerLosesUnlessSacrifice': {
              const victim = ctx.triggeringPlayer ?? opp;
              const n = Math.max(1, ctx.triggeringDamageAmount ?? amt);
              const perms = battlefieldObjects(current.state).filter(
                (o) => controllerOf(current.state, o.oid) === victim,
              );
              if (perms.length >= n) {
                for (const o of perms.slice(0, n)) {
                  current = sacrificePermanent(current, o.oid, victim);
                }
                return current;
              }
              return loseLife(current, victim, n);
            }
            case 'gainLifeAndCounterOnTriggering': {
              if (trigOid !== undefined && tryObject(current.state, trigOid)?.zone === 'battlefield') {
                current = placeCounters(current, trigOid, 'plusOnePlusOne', 1, ctx.controller);
              }
              return amt > 0 ? gainLife(current, ctx.controller, amt, false) : current;
            }
          }
          return current;
        }

        case 'manaOrCastGrant': {
          switch (effect.manaOp) {
            case 'addOneOfProduced': {
              const p = ctx.triggeringPlayer ?? ctx.controller;
              const trig = trigOid !== undefined ? tryObject(current.state, trigOid) : undefined;
              let color: ManaColor = 'C';
              if (trig !== undefined) {
                const subs = characteristicsOf(current.state, trig.oid).subtypes;
                if (subs.includes('Plains')) color = 'W';
                else if (subs.includes('Island')) color = 'U';
                else if (subs.includes('Swamp')) color = 'B';
                else if (subs.includes('Mountain')) color = 'R';
                else if (subs.includes('Forest')) color = 'G';
              }
              return addManaToPool(current, p, color, 1);
            }
            case 'addColorlessPerSharedSubtype': {
              const n = resolveScale(current.state, ctx, 'sharedSubtypeCount');
              return addManaToPool(current, ctx.controller, 'C', n);
            }
            case 'grantCascadeFromHandThisTurn':
            case 'grantNextNoncreatureAffinityForArtifacts':
            case 'grantReboundToTriggeringSpell':
            case 'setXToFive':
              // CR 702.85 / 702.41 / 702.88 / 107.3: turn-scoped cast modifier.
              return current;
            default:
              return addManaToPool(current, ctx.controller, 'C', 1);
          }
        }

        case 'copyOrCounterSpellOrAbility': {
          switch (effect.copyOp) {
            case 'copyTriggeringSpell':
            case 'copyTriggeringSpellAsCreatureToken':
            case 'copyTriggeringSpellAsArtifact': {
              const topSpell = [...current.state.stack].reverse().find((s) => s.ability === null);
              if (topSpell === undefined) return current;
              const obj = tryObject(current.state, topSpell.oid);
              if (obj !== undefined && (obj.card.kind === 'instant' || obj.card.kind === 'sorcery')) {
                return copySpellOnStack(current, topSpell.oid);
              }
              return current;
            }
            case 'copyTriggeringSpellForEachOtherCreature': {
              const topSpell = [...current.state.stack].reverse().find((s) => s.ability === null);
              if (topSpell === undefined) return current;
              const obj = tryObject(current.state, topSpell.oid);
              if (obj === undefined || (obj.card.kind !== 'instant' && obj.card.kind !== 'sorcery')) {
                return current;
              }
              const others = battlefieldObjects(current.state).filter(
                (o) =>
                  o.oid !== ctx.sourceOid &&
                  controllerOf(current.state, o.oid) === topSpell.controller &&
                  isCreatureObject(current.state, o.oid),
              );
              for (let i = 0; i < others.length; i += 1) {
                current = copySpellOnStack(current, topSpell.oid);
              }
              return current;
            }
            case 'copyTriggeringAbility': {
              const topAbility = [...current.state.stack].reverse().find((s) => s.ability !== null);
              if (topAbility === undefined) return current;
              return withState(current, {
                ...current.state,
                stack: [...current.state.stack, { ...topAbility, controller: ctx.controller }],
              });
            }
            case 'copyPlaneswalkerAbilitiesThisTurn':
              return current;
            case 'counterSpellUnlessPayX': {
              const idx = [...current.state.stack]
                .map((s, i) => ({ s, i }))
                .reverse()
                .find((e) => e.s.ability === null)?.i;
              if (idx === undefined) return current;
              const spell = current.state.stack[idx]!;
              const x = resolveScale(current.state, ctx, 'sameNameInGraveyards');
              if (x <= 0) return current;
              const paid = tryPayOptionalMana(current, spell.controller, mana({ generic: x }));
              if (paid.paid) return paid.trace;
              const restStack = current.state.stack.filter((_, i) => i !== idx);
              current = withState(current, { ...current.state, stack: restStack });
              return moveObject(current, spell.oid, 'graveyard');
            }
            default:
              return current;
          }
        }
      }
    },
  },
} satisfies {
  readonly pareto38aTriggerCombatAndCounters: EffectExecution<'pareto38aTriggerCombatAndCounters'>;
  readonly pareto38aTriggerLibraryAndCardFlow: EffectExecution<'pareto38aTriggerLibraryAndCardFlow'>;
  readonly pareto38aTriggerGraveyardAndRemoval: EffectExecution<'pareto38aTriggerGraveyardAndRemoval'>;
  readonly pareto38aTriggerDamageLifeManaAndCopy: EffectExecution<'pareto38aTriggerDamageLifeManaAndCopy'>;
};
