/**
 * Pareto 40B — CR-faithful kernel execution for high-leverage `ability.activated`
 * and `token.create` clusters (`pareto40bActivatedAndBoardControl`,
 * `pareto40bTokenAndSpecialActions`).
 */
import {
  COUNTER_KINDS,
  mana,
  printedCardTypes,
  ZERO_MANA_COST,
  type Ability,
  type CounterKind,
  type CreatureCard,
  type EffectOf,
  type EnchantmentCard,
  type TriggeredAbility,
} from '@mtg/dsl';
import { attachAuraTo } from '../attach';
import {
  objectFilter,
  onlyObject,
  type AbilityChangeEffect,
  type ContinuousEffect,
  type ControlEffect,
  type PtModEffect,
  type TypeChangeEffect,
} from '../continuous';
import { placeCounters } from '../counters';
import type { EffectExecution } from '../effects';
import { continuousEffectId, type ObjectId, type PlayerId } from '../ids';
import { controllerOf, isCreatureObject } from '../layers';
import { putObject, withState, type Trace } from '../trace';
import { createCopiedToken, moveObject, tryObject } from '../zones';

type BoardControlEffect = EffectOf<'pareto40bActivatedAndBoardControl'>;
type TokenSpecialEffect = EffectOf<'pareto40bTokenAndSpecialActions'>;
type ApplyContext40b = Parameters<EffectExecution<'pareto40bActivatedAndBoardControl'>['apply']>[1];

const KNOWN_COUNTER_KINDS = new Set<string>(COUNTER_KINDS);

function resolveCounterKind(name: string | undefined, fallback: CounterKind = 'charge'): CounterKind {
  if (name !== undefined && KNOWN_COUNTER_KINDS.has(name)) {
    return name as CounterKind;
  }
  return fallback;
}

function targetOidOf(target: ApplyContext40b['target']): ObjectId | undefined {
  return target !== null && target.kind !== 'player' ? target.oid : undefined;
}

function appendContinuous(trace: Trace, effect: ContinuousEffect): Trace {
  return withState(trace, {
    ...trace.state,
    nextId: trace.state.nextId + 1,
    continuous: [...trace.state.continuous, effect],
  });
}

function licidBonusEffects(
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
  hostOid: ObjectId,
  bonus: EffectOf<'pareto40bActivatedAndBoardControl'>['licidBonus'],
): Trace {
  if (bonus === undefined) return trace;
  let current = trace;

  const grantAbilities = (
    abilities: readonly Ability[],
    keywords: readonly ('firstStrike' | 'haste' | 'flying')[] = [],
    hasFear = false,
  ): Trace => {
    const eff: AbilityChangeEffect = {
      id: continuousEffectId(current.state.nextId),
      sourceOid,
      timestamp: current.state.nextId,
      duration: 'whileAttached',
      affects: onlyObject(hostOid),
      enabledWhile: null,
      kind: 'abilityChange',
      layer: '6',
      addKeywords: keywords,
      removeKeywords: [],
      addKeywordAbilities: hasFear ? [{ kind: 'fear' }] : [],
      removeKeywordAbilities: [],
      addAbilities: [...abilities],
      prohibitActivation: false,
      removeAll: false,
    };
    return appendContinuous(current, eff);
  };

  switch (bonus) {
    case 'firstStrike':
      return grantAbilities([], ['firstStrike']);
    case 'haste':
      return grantAbilities([], ['haste']);
    case 'flying':
      return grantAbilities([], ['flying']);
    case 'fear':
      return grantAbilities([], [], true);
    case 'cantBlock':
      return grantAbilities([
        { kind: 'static', scope: 'self', subtype: null, modification: { kind: 'cantBlock' } },
      ]);
    case 'cantAttack':
      return grantAbilities([
        { kind: 'static', scope: 'self', subtype: null, modification: { kind: 'cantAttack' } },
      ]);
    case 'mustBeBlockedByAll':
      return grantAbilities([
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'mustBeBlockedByAllSelfOrEnchanted' },
        },
      ]);
    case 'plusOnePlusOneArtifact': {
      const typeEff: TypeChangeEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid,
        timestamp: current.state.nextId,
        duration: 'whileAttached',
        affects: onlyObject(hostOid),
        enabledWhile: null,
        kind: 'typeChange',
        layer: '4',
        addTypes: ['artifact'],
        removeTypes: [],
        addSubtypes: [],
        removeAllSubtypes: false,
      };
      current = appendContinuous(current, typeEff);
      const ptEff: PtModEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid,
        timestamp: current.state.nextId,
        duration: 'whileAttached',
        affects: onlyObject(hostOid),
        enabledWhile: null,
        kind: 'ptMod',
        layer: '7c',
        power: 1,
        toughness: 1,
      };
      return appendContinuous(current, ptEff);
    }
    case 'regenerateG':
      return grantAbilities([
        {
          kind: 'activated',
          cost: { mana: mana({ G: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [{ kind: 'regeneratePermanent', target: { kind: 'selfPermanent' } }],
        },
      ]);
    case 'control': {
      const ctrlEff: ControlEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid,
        timestamp: current.state.nextId,
        duration: 'whileAttached',
        affects: onlyObject(hostOid),
        enabledWhile: null,
        kind: 'control',
        layer: '2',
        controller,
      };
      return appendContinuous(current, ctrlEff);
    }
    case 'upkeep1Damage':
    case 'tap2Damage': {
      const trig: TriggeredAbility =
        bonus === 'upkeep1Damage'
          ? {
              kind: 'triggered',
              condition: 'structured',
              event: { kind: 'phase', step: 'upkeep', controller: 'opponent' },
              effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'triggeringPlayer' } }],
            }
          : {
              kind: 'triggered',
              condition: 'structured',
              event: { kind: 'enchantedCreatureBecomesTapped' },
              effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'triggeringPlayer' } }],
            };
      const eff: AbilityChangeEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid,
        timestamp: current.state.nextId,
        duration: 'whileAttached',
        affects: onlyObject(sourceOid),
        enabledWhile: null,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        removeKeywords: [],
        addKeywordAbilities: [],
        removeKeywordAbilities: [],
        addAbilities: [trig],
        prohibitActivation: false,
        removeAll: false,
      };
      return appendContinuous(current, eff);
    }
    default:
      return current;
  }
}

function applyBoardControl(effect: BoardControlEffect, ctx: ApplyContext40b): Trace {
  let current = ctx.trace;
  const { sourceOid, controller } = ctx;
  const tOid = targetOidOf(ctx.target);

  switch (effect.mode) {
    case 'licidBecomeAura': {
      if (tOid === undefined || !isCreatureObject(current.state, tOid)) return current;
      const sourceObj = tryObject(current.state, sourceOid);
      if (sourceObj === undefined || sourceObj.zone !== 'battlefield') return current;
      const typeEff: TypeChangeEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid,
        timestamp: current.state.nextId,
        duration: 'whileAttached',
        affects: onlyObject(sourceOid),
        enabledWhile: null,
        kind: 'typeChange',
        layer: '4',
        addTypes: ['enchantment'],
        removeTypes: ['creature'],
        addSubtypes: ['Aura'],
        removeAllSubtypes: true,
      };
      current = appendContinuous(current, typeEff);
      const loseEff: AbilityChangeEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid,
        timestamp: current.state.nextId,
        duration: 'whileAttached',
        affects: onlyObject(sourceOid),
        enabledWhile: null,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        removeKeywords: [],
        addKeywordAbilities: [],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: true,
      };
      current = appendContinuous(current, loseEff);
      const latestSource = tryObject(current.state, sourceOid);
      if (latestSource !== undefined) {
        current = withState(current, putObject(current.state, { ...latestSource, attachedTo: tOid }));
      }
      return licidBonusEffects(current, sourceOid, controller, tOid, effect.licidBonus);
    }

    case 'opponentsLoseHexproofAndIndestructibleUntilEot': {
      const oppTargets = current.state.battlefield.filter((oid) => {
        if (controllerOf(current.state, oid) === controller) return false;
        return effect.scopeKind === 'creatures' ? isCreatureObject(current.state, oid) : true;
      });
      if (oppTargets.length === 0) return current;
      const eff: AbilityChangeEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid,
        timestamp: current.state.nextId,
        duration: 'endOfTurn',
        affects: objectFilter({ oids: oppTargets }),
        enabledWhile: null,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        removeKeywords: [],
        addKeywordAbilities: [],
        removeKeywordAbilities: [{ kind: 'hexproof' }, { kind: 'indestructible' }],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
      };
      return appendContinuous(current, eff);
    }

    case 'selfCantRegenerateOpponentsActivate': {
      const obj = tryObject(current.state, sourceOid);
      if (obj === undefined || obj.zone !== 'battlefield') return current;
      const withoutShields = current.state.replacements.filter(
        (r) =>
          !(
            r.trigger.kind === 'destroy' &&
            r.trigger.oid === sourceOid &&
            r.modification.kind === 'regenerate'
          ),
      );
      return withState(
        current,
        putObject(
          { ...current.state, replacements: withoutShields },
          { ...obj, cantRegenerateThisTurn: true },
        ),
      );
    }

    case 'selfLosePreventDamageAnyPlayerActivate': {
      const obj = tryObject(current.state, sourceOid);
      if (obj === undefined || obj.zone !== 'battlefield') return current;
      const withoutDamagePrevention = current.state.continuous.filter((eff) =>
        eff.sourceOid === sourceOid && eff.layer === '6' ? false : true,
      );
      return withState(current, { ...current.state, continuous: withoutDamagePrevention });
    }

    case 'putNamedCounterOnSelf':
      return placeCounters(
        current,
        sourceOid,
        resolveCounterKind(effect.counterName, 'charge'),
        1,
        controller,
      );
  }
}

function applyTokenAndSpecial(effect: TokenSpecialEffect, ctx: ApplyContext40b): Trace {
  let current = ctx.trace;
  const { controller } = ctx;
  const tOid = targetOidOf(ctx.target);

  switch (effect.mode) {
    case 'lazotepQuarryEternalizeDesert': {
      if (tOid === undefined) return current;
      const obj = tryObject(current.state, tOid);
      if (obj === undefined || obj.zone !== 'graveyard' || obj.owner !== controller) return current;
      if (!printedCardTypes(obj.card).includes('creature')) return current;
      current = moveObject(current, tOid, 'exile');
      const orig = obj.card;
      const eternalToken: CreatureCard = {
        id: `token:eternalize:${String(current.state.nextId)}`,
        name: orig.name,
        kind: 'creature',
        rarity: orig.rarity,
        set: orig.set,
        manaCost: ZERO_MANA_COST,
        colors: ['B'],
        supertypes: orig.supertypes,
        subtypes: ['Zombie'],
        artifact: orig.kind === 'artifact',
        power: 4,
        toughness: 4,
        keywords: orig.kind === 'creature' ? orig.keywords : [],
        ...(orig.kind === 'creature' && orig.keywordAbilities !== undefined
          ? { keywordAbilities: orig.keywordAbilities }
          : {}),
        abilities: 'abilities' in orig ? orig.abilities : [],
        effects: [],
        costReduction: null,
      };
      return createCopiedToken(current, controller, eternalToken);
    }

    case 'createCopyOfNamedCardAttached': {
      if (tOid === undefined || !isCreatureObject(current.state, tOid)) return current;
      const auraCard: EnchantmentCard = {
        id: `token:aura-copy:${String(current.state.nextId)}`,
        name: effect.cardName ?? 'Armadillo Cloak',
        kind: 'enchantment',
        rarity: 'common',
        set: { code: 'TKN', collectorNumber: 1 },
        manaCost: mana({ generic: 1, W: 1, G: 1 }),
        colors: ['W', 'G'],
        supertypes: [],
        subtypes: ['Aura'],
        keywords: [],
        effects: [],
        costReduction: null,
        abilities: [
          {
            kind: 'triggered',
            condition: 'structured',
            event: { kind: 'enchantedCreatureDealsDamage' },
            effects: [
              {
                kind: 'gainLife',
                amount: { kind: 'triggeringDamageAmount' },
                target: { kind: 'noTarget' },
              },
            ],
          },
        ],
        aura: {
          enchant: 'creature',
          modifications: [
            { kind: 'statBonus', power: 2, toughness: 2 },
            { kind: 'grantKeyword', keyword: 'trample' },
          ],
        },
      };
      const beforeEvents = current.events.length;
      current = createCopiedToken(current, controller, auraCard);
      const createdIds = current.events
        .slice(beforeEvents)
        .flatMap((ev) => (ev.type === 'tokenCreated' ? [ev.oid] : []));
      for (const auraOid of createdIds) {
        if (
          tryObject(current.state, auraOid)?.zone === 'battlefield' &&
          isCreatureObject(current.state, tOid)
        ) {
          current = attachAuraTo(current, auraOid, tOid);
        }
      }
      return current;
    }
  }
}

export const pareto40bActivatedAndTokensExecution = {
  pareto40bActivatedAndBoardControl: {
    recheck: 'untargeted',
    apply: applyBoardControl,
  } satisfies EffectExecution<'pareto40bActivatedAndBoardControl'>,
  pareto40bTokenAndSpecialActions: {
    recheck: 'untargeted',
    apply: applyTokenAndSpecial,
  } satisfies EffectExecution<'pareto40bTokenAndSpecialActions'>,
} as const;
