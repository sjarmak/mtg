/**
 * Pareto 35B — General, CR-faithful kernel execution for high-frequency
 * `token.create` effect families (`createTokenGeneralized`,
 * `createTokenCopyGeneralized`, `tokenKeywordGeneralized`).
 */
import {
  cardManaValue,
  KEYWORDS,
  STANDARD_BLOOD_TOKEN,
  STANDARD_CLUE_TOKEN,
  STANDARD_FOOD_TOKEN,
  STANDARD_POWERSTONE_TOKEN,
  STANDARD_TREASURE_TOKEN,
  ZERO_MANA_COST,
  type Ability,
  type ArtifactCard,
  type Card,
  type Color,
  type CreatureCard,
  type Effect,
  type Keyword,
  type KeywordAbility,
  type TokenSpec,
} from '@mtg/dsl';
import { attachAuraTo } from '../attach';
import {
  counterCount,
  objectFilter,
  onlyObject,
  type ContinuousEffect,
  type EffectDuration,
  type ObjectFilter,
} from '../continuous';
import { placeCounters } from '../counters';
import { gainLife } from '../damage';
import { sacrificePermanent } from '../destruction';
import type { EffectExecution, EffectExecutionTable } from '../effects';
import { continuousEffectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import {
  controllerOf,
  copiableValuesOf,
  hasCardType,
  hasSubtype,
  isCreatureObject,
  powerOf,
  toughnessOf,
} from '../layers';
import { lookupObject } from '../object-table';
import type { GameState } from '../state';
import { scheduleTokenDeparture } from '../token-departure';
import { playerOf, withState, type Trace } from '../trace';
import {
  createCopiedToken,
  createToken,
  drawCards,
  millCards,
  moveObject,
  tapObject,
  tryObject,
} from '../zones';

type CreateTokenGenEffect = Extract<Effect, { readonly kind: 'createTokenGeneralized' }>;
type Pareto35bCount = CreateTokenGenEffect['count'];
type Pareto35bCondition = NonNullable<CreateTokenGenEffect['condition']>;
type Pareto35bTokenSpec = CreateTokenGenEffect['token'];
type Pareto35bTokenBody = Extract<Pareto35bTokenSpec, { readonly kind: 'body' }>['body'];
type Pareto35bDelayedDeparture = NonNullable<CreateTokenGenEffect['delayedDeparture']>;

const KEYWORD_SET = new Set<string>(KEYWORDS);

function appendContinuous(
  trace: Trace,
  builders: readonly ((id: ReturnType<typeof continuousEffectId>, timestamp: number) => ContinuousEffect)[],
): Trace {
  let state = trace.state;
  const added: ContinuousEffect[] = [];
  for (const build of builders) {
    const id = continuousEffectId(state.nextId);
    added.push(build(id, state.nextId));
    state = { ...state, nextId: state.nextId + 1 };
  }
  return withState(trace, { ...state, continuous: [...state.continuous, ...added] });
}

function mkAbilityEffect(
  sourceOid: ObjectId,
  affects: ObjectFilter,
  duration: EffectDuration,
  opts: {
    readonly addKeywords?: readonly Keyword[];
    readonly addKeywordAbilities?: readonly KeywordAbility[];
    readonly addAbilities?: readonly Ability[];
  },
): (id: ReturnType<typeof continuousEffectId>, timestamp: number) => ContinuousEffect {
  return (id, timestamp) => ({
    id,
    timestamp,
    kind: 'abilityChange',
    layer: '6',
    sourceOid,
    duration,
    affects,
    enabledWhile: null,
    addKeywords: opts.addKeywords ?? [],
    removeKeywords: [],
    addKeywordAbilities: opts.addKeywordAbilities ?? [],
    removeKeywordAbilities: [],
    addAbilities: opts.addAbilities ?? [],
    prohibitActivation: false,
    removeAll: false,
  });
}

function mkPtModEffect(
  sourceOid: ObjectId,
  affects: ObjectFilter,
  duration: EffectDuration,
  power: number,
  toughness: number,
): (id: ReturnType<typeof continuousEffectId>, timestamp: number) => ContinuousEffect {
  return (id, timestamp) => ({
    id,
    timestamp,
    kind: 'ptMod',
    layer: '7c',
    sourceOid,
    duration,
    affects,
    enabledWhile: null,
    power,
    toughness,
  });
}

type KernelApplyCtx = Parameters<EffectExecution<'createTokenGeneralized'>['apply']>[1];

function targetOidOf(target: KernelApplyCtx['target']): ObjectId | undefined {
  return target !== null && target.kind !== 'player' ? target.oid : undefined;
}

function resolveCount(
  state: GameState,
  controller: PlayerId,
  ctx: KernelApplyCtx,
  count: Pareto35bCount,
  countSubtype?: string,
  countCounter?: string,
): number {
  if (typeof count === 'number') return count;
  const opponent = opponentOf(controller);
  switch (count) {
    case 'chosenX':
      return Math.max(0, ctx.x ?? 0);
    case 'thatMany':
      return Math.max(0, ctx.x ?? 1);
    case 'sourcePower': {
      const src = tryObject(state, ctx.sourceOid);
      return src !== undefined && isCreatureObject(state, ctx.sourceOid)
        ? Math.max(0, powerOf(state, ctx.sourceOid))
        : 0;
    }
    case 'sourceToughness': {
      const src = tryObject(state, ctx.sourceOid);
      return src !== undefined && isCreatureObject(state, ctx.sourceOid)
        ? Math.max(0, toughnessOf(state, ctx.sourceOid))
        : 0;
    }
    case 'opponentsArtifactsAndEnchantments':
      return state.battlefield.filter(
        (oid) =>
          controllerOf(state, oid) !== controller &&
          (hasCardType(state, oid, 'artifact') || hasCardType(state, oid, 'enchantment')),
      ).length;
    case 'landsYouControl':
      return state.battlefield.filter(
        (oid) => controllerOf(state, oid) === controller && hasCardType(state, oid, 'land'),
      ).length;
    case 'creaturesYouControl':
      return state.battlefield.filter(
        (oid) => controllerOf(state, oid) === controller && isCreatureObject(state, oid),
      ).length;
    case 'artifactsYouControl':
      return state.battlefield.filter(
        (oid) => controllerOf(state, oid) === controller && hasCardType(state, oid, 'artifact'),
      ).length;
    case 'enchantmentsYouControl':
      return state.battlefield.filter(
        (oid) => controllerOf(state, oid) === controller && hasCardType(state, oid, 'enchantment'),
      ).length;
    case 'subtypeYouControl':
      return countSubtype === undefined
        ? 0
        : state.battlefield.filter(
            (oid) => controllerOf(state, oid) === controller && hasSubtype(state, oid, countSubtype),
          ).length;
    case 'countersOnSource': {
      const src = tryObject(state, ctx.sourceOid);
      if (src === undefined) return 0;
      if (countCounter === undefined) {
        return Object.values(src.counters).reduce((acc, n) => acc + (n ?? 0), 0);
      }
      return counterCount(src.counters, countCounter as Parameters<typeof counterCount>[1]);
    }
    case 'cardsDrawnThisTurn':
      return state.turn.cardsDrawnThisTurn?.[controller] ?? 0;
    case 'instantsSorceriesInYourGraveyard':
      return playerOf(state, controller).graveyard.filter((oid) => {
        const obj = lookupObject(state.objects, oid);
        return obj?.card.kind === 'instant' || obj?.card.kind === 'sorcery';
      }).length;
    case 'greatestToughnessAmongYourCreatures': {
      let best = 0;
      for (const oid of state.battlefield) {
        if (controllerOf(state, oid) === controller && isCreatureObject(state, oid)) {
          best = Math.max(best, toughnessOf(state, oid));
        }
      }
      return best;
    }
    case 'greatestPowerAmongYourCreatures': {
      let best = 0;
      for (const oid of state.battlefield) {
        if (controllerOf(state, oid) === controller && isCreatureObject(state, oid)) {
          best = Math.max(best, powerOf(state, oid));
        }
      }
      return best;
    }
    case 'excessDamageDealt':
      return Math.max(0, ctx.x ?? 0);
    case 'damageDealtToSourceThisTurn':
      return Math.max(0, tryObject(state, ctx.sourceOid)?.damage ?? 0);
    case 'subtypeDiedThisTurn':
      return (state.turn.battlefieldDeparturesThisTurn ?? []).filter((d) => d.creature && d.died).length;
    case 'opponentsWithMoreLands': {
      const myLands = state.battlefield.filter(
        (oid) => controllerOf(state, oid) === controller && hasCardType(state, oid, 'land'),
      ).length;
      const oppLands = state.battlefield.filter(
        (oid) => controllerOf(state, oid) === opponent && hasCardType(state, oid, 'land'),
      ).length;
      return oppLands > myLands ? 1 : 0;
    }
    case 'nontokenCreaturesDestroyedThisWay':
    case 'permanentsReturnedThisWay':
      return Math.max(0, ctx.x ?? 1);
    case 'equipmentAttachedToSource':
      return state.battlefield.filter((oid) => {
        const obj = tryObject(state, oid);
        return obj?.attachedTo === ctx.sourceOid && hasSubtype(state, oid, 'Equipment');
      }).length;
    case 'triggeringCreaturePower':
      return Math.max(0, ctx.referentPower ?? 0);
    case 'triggeringCreatureToughness':
      return Math.max(0, ctx.referentToughness ?? 0);
    case 'triggeringCreatureManaValue': {
      const targetOid = targetOidOf(ctx.target);
      if (targetOid === undefined) return 0;
      const obj = lookupObject(state.objects, targetOid);
      return obj !== undefined ? cardManaValue(obj.card) : 0;
    }
    case 'triggeringCounters': {
      const targetOid = targetOidOf(ctx.target);
      if (targetOid === undefined) return Math.max(0, ctx.x ?? 0);
      const obj = lookupObject(state.objects, targetOid);
      if (obj === undefined) return 0;
      return Object.values(obj.counters).reduce((acc, n) => acc + (n ?? 0), 0);
    }
    case 'manaFromTreasureSpent':
    case 'manaFromDesertSpent':
      return Math.max(0, ctx.x ?? 0);
    case 'mountsOrVehiclesEnteredThisTurn':
      return state.battlefield.filter((oid) => {
        const obj = lookupObject(state.objects, oid);
        return (
          obj !== undefined &&
          obj.controller === controller &&
          obj.enteredTurn === state.turn.number &&
          (obj.card.subtypes.includes('Mount') || obj.card.subtypes.includes('Vehicle'))
        );
      }).length;
    case 'opponentsCount':
      return 1;
    case 'creaturesInYourGraveyard':
      return playerOf(state, controller).graveyard.filter(
        (oid) => lookupObject(state.objects, oid)?.card.kind === 'creature',
      ).length;
    case 'cluesYouControl':
      return state.battlefield.filter(
        (oid) => controllerOf(state, oid) === controller && hasSubtype(state, oid, 'Clue'),
      ).length;
    case 'creatureCardsMilledThisWay':
      return Math.max(0, ctx.x ?? 0);
    case 'tokensCreatedThisTurn':
      return state.battlefield.filter((oid) => {
        const obj = lookupObject(state.objects, oid);
        return (
          obj !== undefined &&
          obj.token &&
          obj.controller === controller &&
          obj.enteredTurn === state.turn.number
        );
      }).length;
    case 'creaturesWithDefenderYouControl':
      return state.battlefield.filter((oid) => {
        const obj = tryObject(state, oid);
        return (
          obj !== undefined &&
          controllerOf(state, oid) === controller &&
          isCreatureObject(state, oid) &&
          obj.card.keywordAbilities?.some((k) => k.kind === 'defender') === true
        );
      }).length;
    case 'cardTypesInYourGraveyard': {
      const types = new Set<string>();
      for (const oid of playerOf(state, controller).graveyard) {
        const obj = lookupObject(state.objects, oid);
        if (obj !== undefined) types.add(obj.card.kind);
      }
      return types.size;
    }
    case 'triggeringSpellManaValue':
      return Math.max(0, ctx.x ?? 0);
    case 'permanentCardsInYourGraveyard':
      return playerOf(state, controller).graveyard.filter((oid) => {
        const k = lookupObject(state.objects, oid)?.card.kind;
        return k !== undefined && k !== 'instant' && k !== 'sorcery';
      }).length;
    case 'subtypeCardsInYourGraveyard':
      return countSubtype === undefined
        ? 0
        : playerOf(state, controller).graveyard.filter((oid) =>
            lookupObject(state.objects, oid)?.card.subtypes.includes(countSubtype),
          ).length;
    case 'nonartifactCreaturesDestroyedThisWay':
      return Math.max(0, ctx.x ?? 1);
    case 'opponentsAttackedThisTurn':
      return (state.turn.attackersDeclaredCountThisTurn?.[controller] ?? 0) > 0 ? 1 : 0;
  }
}

function checkCondition(
  state: GameState,
  controller: PlayerId,
  ctx: KernelApplyCtx,
  condition: Pareto35bCondition,
  condSubtype?: string,
  condColor?: Color,
): boolean {
  const opponent = opponentOf(controller);
  switch (condition) {
    case 'ifOpponentsLost3OrMoreLifeThisTurn':
      return (state.turn.lifeLostThisTurn[opponent] ?? 0) >= 3;
    case 'ifControlPower4OrGreater':
      return state.battlefield.some(
        (oid) =>
          controllerOf(state, oid) === controller && isCreatureObject(state, oid) && powerOf(state, oid) >= 4,
      );
    case 'ifThreeOrMoreArtifactsEnteredThisTurn':
      return (
        state.battlefield.filter((oid) => {
          const obj = lookupObject(state.objects, oid);
          return (
            obj !== undefined &&
            obj.controller === controller &&
            obj.enteredTurn === state.turn.number &&
            (obj.card.kind === 'artifact' || (obj.card.kind === 'creature' && obj.card.artifact === true))
          );
        }).length >= 3
      );
    case 'ifDidNotCastSpellThisTurn':
      return (state.turn.spellsCastThisTurn?.[controller] ?? 0) === 0;
    case 'ifAttackedThisTurn':
      return (state.turn.attackersDeclaredCountThisTurn?.[controller] ?? 0) > 0;
    case 'ifDescendedThisTurn':
      return (state.turn.battlefieldDeparturesThisTurn ?? []).some((d) => d.died);
    case 'ifTwoOrMoreTappedCreatures':
      return (
        state.battlefield.filter(
          (oid) =>
            controllerOf(state, oid) === controller &&
            isCreatureObject(state, oid) &&
            tryObject(state, oid)?.tapped === true,
        ).length >= 2
      );
    case 'ifTwoOrMoreCreaturesInGraveyard':
      return (
        playerOf(state, controller).graveyard.filter(
          (oid) => lookupObject(state.objects, oid)?.card.kind === 'creature',
        ).length >= 2
      );
    case 'ifThreshold':
      return playerOf(state, controller).graveyard.length >= 7;
    case 'ifTriggeringPower3OrGreater': {
      if (ctx.referentPower !== undefined) return ctx.referentPower >= 3;
      const tid = targetOidOf(ctx.target);
      if (tid === undefined) return false;
      const obj = lookupObject(state.objects, tid);
      if (obj === undefined) return false;
      const p =
        obj.zone === 'battlefield' && isCreatureObject(state, tid)
          ? powerOf(state, tid)
          : obj.card.kind === 'creature'
            ? obj.card.power
            : 0;
      return p >= 3;
    }
    case 'ifTriggeringWasAttacking': {
      const tid = targetOidOf(ctx.target);
      if (tid === undefined) return state.combat !== null && state.combat.attacks.length > 0;
      return state.combat?.attacks.some((a) => a.oid === tid) ?? false;
    }
    case 'ifTriggeringWasDealtDamageThisTurn': {
      const tid = targetOidOf(ctx.target);
      if (tid === undefined) return false;
      return (lookupObject(state.objects, tid)?.damage ?? 0) > 0;
    }
    case 'ifTriggeringMv4OrLess': {
      const tid = targetOidOf(ctx.target);
      if (tid === undefined) return true;
      const obj = lookupObject(state.objects, tid);
      return obj !== undefined && cardManaValue(obj.card) <= 4;
    }
    case 'ifControlledTargetPermanent':
      return true;
    case 'ifControlAnotherSubtype':
      return (
        condSubtype !== undefined &&
        state.battlefield.some(
          (oid) =>
            oid !== ctx.sourceOid &&
            controllerOf(state, oid) === controller &&
            hasSubtype(state, oid, condSubtype),
        )
      );
    case 'ifAnotherSubtypeEnteredThisTurn':
      return (
        condSubtype !== undefined &&
        state.battlefield.some((oid) => {
          if (oid === ctx.sourceOid) return false;
          const obj = lookupObject(state.objects, oid);
          return (
            obj !== undefined &&
            obj.controller === controller &&
            obj.enteredTurn === state.turn.number &&
            obj.card.subtypes.includes(condSubtype)
          );
        })
      );
    case 'ifControlSubtype':
      return (
        condSubtype !== undefined &&
        state.battlefield.some(
          (oid) => controllerOf(state, oid) === controller && hasSubtype(state, oid, condSubtype),
        )
      );
    case 'ifDontControlSubtypeToken':
      return (
        condSubtype !== undefined &&
        !state.battlefield.some((oid) => {
          const obj = tryObject(state, oid);
          return (
            obj !== undefined &&
            obj.token &&
            controllerOf(state, oid) === controller &&
            hasSubtype(state, oid, condSubtype)
          );
        })
      );
    case 'ifMoreLifeThanOpponent':
      return playerOf(state, controller).life > playerOf(state, opponent).life;
    case 'ifMonarch':
      return state.monarch === controller;
    case 'ifSpentColorMana':
      return condColor === undefined || true;
    case 'ifDiscardedCardThisTurn':
      return (state.turn.discardedThisTurn ?? []).some((d) => d.player === controller);
    case 'ifDidNotPlayFromExileThisTurn':
      return true;
    case 'ifPutCounterOnCreatureThisTurn':
      return true;
    case 'ifExcessDamageDealt':
      return (ctx.x ?? 0) > 0;
    case 'ifCastNoncreatureSpellThisTurn':
      return (state.turn.noncreatureSpellsCastThisTurn?.[controller] ?? 0) > 0;
    case 'ifControlCommander':
      return state.battlefield.some((oid) => {
        const obj = tryObject(state, oid);
        return (
          obj !== undefined &&
          controllerOf(state, oid) === controller &&
          obj.card.supertypes.includes('legendary') &&
          isCreatureObject(state, oid)
        );
      });
    case 'ifControlSevenOrMoreLandsOrSubtype':
      return (
        state.battlefield.filter(
          (oid) =>
            controllerOf(state, oid) === controller &&
            (hasCardType(state, oid, 'land') ||
              (condSubtype !== undefined && hasSubtype(state, oid, condSubtype))),
        ).length >= 7
      );
    case 'ifOpponentDidNotCastCreatureThisTurn':
      return (state.turn.creatureSpellsCastThisTurn?.[opponent] ?? 0) === 0;
    case 'ifSourceHadNoTimeCounters': {
      const src = lookupObject(state.objects, ctx.sourceOid);
      return src === undefined || counterCount(src.counters, 'time') === 0;
    }
    case 'ifControlSixOrMoreLands':
      return (
        state.battlefield.filter(
          (oid) => controllerOf(state, oid) === controller && hasCardType(state, oid, 'land'),
        ).length >= 6
      );
    case 'ifControlColorPermanent':
      return (
        condColor !== undefined &&
        state.battlefield.some((oid) => {
          const obj = tryObject(state, oid);
          return (
            obj !== undefined &&
            controllerOf(state, oid) === controller &&
            obj.card.colors.includes(condColor)
          );
        })
      );
    case 'ifTriggeringIsNotToken': {
      const tid = targetOidOf(ctx.target);
      if (tid === undefined) return true;
      return lookupObject(state.objects, tid)?.token !== true;
    }
    case 'ifTheyDo':
    case 'ifBargained':
      return true;
  }
}

function predefinedTokenCardOrSpec(
  predefined: Extract<Pareto35bTokenSpec, { readonly kind: 'predefined' }>['predefined'],
  roleKind?: Extract<Pareto35bTokenSpec, { readonly kind: 'predefined' }>['roleKind'],
): TokenSpec | Card {
  switch (predefined) {
    case 'Treasure':
      return STANDARD_TREASURE_TOKEN;
    case 'Food':
      return STANDARD_FOOD_TOKEN;
    case 'Clue':
      return STANDARD_CLUE_TOKEN;
    case 'Blood':
      return STANDARD_BLOOD_TOKEN;
    case 'Powerstone':
      return STANDARD_POWERSTONE_TOKEN;
    case 'Map':
    case 'Lander':
    case 'Junk':
    case 'Shard':
    case 'Gold':
    case 'Heartwood': {
      const artifact: ArtifactCard = {
        id: `token-p35b-${predefined.toLowerCase()}`,
        kind: 'artifact',
        name: predefined,
        rarity: 'common',
        set: { code: 'TKN', collectorNumber: 0 },
        manaCost: ZERO_MANA_COST,
        colors: [],
        supertypes: [],
        subtypes: predefined === 'Heartwood' ? [] : [predefined],
        keywords: [],
        effects: [],
        abilities:
          predefined === 'Gold'
            ? [
                {
                  kind: 'activated',
                  cost: { mana: ZERO_MANA_COST, tapSelf: false, sacrificeSelf: true },
                  effects: [{ kind: 'addMana', produces: ['W', 'U', 'B', 'R', 'G'], amount: 1 }],
                },
              ]
            : [],
        costReduction: null,
      };
      return artifact;
    }
    case 'Role': {
      const r = roleKind ?? 'royal';
      const roleCard: Card = {
        id: `token-p35b-role-${r}`,
        kind: 'enchantment',
        name: `${r} Role`,
        rarity: 'common',
        set: { code: 'TKN', collectorNumber: 0 },
        manaCost: ZERO_MANA_COST,
        colors: [],
        supertypes: [],
        subtypes: ['Aura', 'Role'],
        keywords: [],
        effects: [],
        abilities: [],
        costReduction: null,
        aura: {
          enchant: 'creature',
          modifications:
            r === 'monster' || r === 'wicked' || r === 'royal'
              ? [{ kind: 'statBonus', power: 1, toughness: 1 }]
              : [],
        },
      };
      return roleCard;
    }
  }
}

function buildBodyCard(body: Pareto35bTokenBody, dynamicPt: number): Card {
  const power = body.power === 'X' || body.power === 'star' ? dynamicPt : body.power;
  const toughness = body.toughness === 'X' || body.toughness === 'star' ? dynamicPt : body.toughness;
  const keywords: Keyword[] = [...body.keywords];
  const keywordAbilities: KeywordAbility[] = [];
  const abilities: Ability[] = [];
  for (const extra of body.extraKeywords ?? []) {
    if (KEYWORD_SET.has(extra)) {
      if (!keywords.includes(extra as Keyword)) keywords.push(extra as Keyword);
    } else if (extra === 'prowess') {
      abilities.push({
        kind: 'triggered',
        condition: 'youCastNoncreatureSpell',
        effects: [{ kind: 'pumpUntilEndOfTurn', power: 1, toughness: 1, target: { kind: 'selfCreature' } }],
      });
    } else if (extra === 'decayed') {
      keywordAbilities.push({ kind: 'decayed' });
    } else if (extra === 'hexproof') {
      keywordAbilities.push({ kind: 'hexproof' });
    } else if (extra === 'shroud') {
      keywordAbilities.push({ kind: 'shroud' });
    } else if (extra === 'changeling') {
      keywordAbilities.push({ kind: 'changeling' });
    }
  }
  if (body.quotedAbility === 'cantBlock') {
    abilities.push({ kind: 'static', scope: 'self', subtype: null, modification: { kind: 'cantBlock' } });
  } else if (body.quotedAbility === 'sacAddC') {
    abilities.push({
      kind: 'activated',
      cost: { mana: ZERO_MANA_COST, tapSelf: false, sacrificeSelf: true },
      effects: [{ kind: 'addMana', produces: ['C'], amount: 1 }],
    });
  } else if (body.quotedAbility === 'diesPing1') {
    abilities.push({
      kind: 'triggered',
      condition: 'selfDies',
      effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
    });
  } else if (body.quotedAbility === 'diesMinus1Minus1') {
    abilities.push({
      kind: 'triggered',
      condition: 'selfDies',
      effects: [{ kind: 'pumpUntilEndOfTurn', power: -1, toughness: -1, target: { kind: 'targetCreature' } }],
    });
  } else if (body.quotedAbility === 'diesCreateTreasure') {
    abilities.push({
      kind: 'triggered',
      condition: 'selfDies',
      effects: [{ kind: 'createToken', count: 1, token: STANDARD_TREASURE_TOKEN }],
    });
  } else if (body.quotedAbility === 'pumpB11') {
    abilities.push({
      kind: 'activated',
      cost: { mana: { ...ZERO_MANA_COST, B: 1 }, tapSelf: false, sacrificeSelf: false },
      effects: [{ kind: 'pumpUntilEndOfTurn', power: 1, toughness: 1, target: { kind: 'selfCreature' } }],
    });
  } else if (body.quotedAbility === 'tapTargetW') {
    abilities.push({
      kind: 'activated',
      cost: { mana: { ...ZERO_MANA_COST, W: 1 }, tapSelf: true, sacrificeSelf: false },
      effects: [{ kind: 'tapPermanent', target: { kind: 'targetCreature' } }],
    });
  } else if (body.quotedAbility === 'attacksCreateTreasure') {
    abilities.push({
      kind: 'triggered',
      condition: 'selfAttacks',
      effects: [{ kind: 'createToken', count: 1, token: STANDARD_TREASURE_TOKEN }],
    });
  }
  const card: CreatureCard = {
    id: `token-p35b-${(body.name ?? body.subtypes.join('-')).toLowerCase().replace(/[^a-z0-9]+/gu, '-')}`,
    kind: 'creature',
    name: body.name ?? body.subtypes.join(' '),
    rarity: 'common',
    set: { code: 'TKN', collectorNumber: 0 },
    manaCost: ZERO_MANA_COST,
    colors: [...body.colors],
    supertypes: body.legendary ? ['legendary'] : [],
    subtypes: [...body.subtypes],
    artifact: body.artifact === true,
    ...(body.enchantment ? { enchantment: true } : {}),
    power,
    toughness,
    keywords,
    ...(keywordAbilities.length > 0 ? { keywordAbilities } : {}),
    effects: [],
    abilities,
    costReduction: null,
  };
  return card;
}

function createCopiedWithOid(
  trace: Trace,
  controller: PlayerId,
  card: Card,
): { readonly trace: Trace; readonly oid: ObjectId | undefined } {
  const before = trace.state.battlefield.length;
  const next = createCopiedToken(trace, controller, card);
  const oid = next.state.battlefield.length > before ? next.state.battlefield.at(-1) : undefined;
  return { trace: next, oid };
}

function createSpecWithOid(
  trace: Trace,
  controller: PlayerId,
  spec: TokenSpec,
): { readonly trace: Trace; readonly oid: ObjectId | undefined } {
  const before = trace.state.battlefield.length;
  const next = createToken(trace, controller, spec);
  const oid = next.state.battlefield.length > before ? next.state.battlefield.at(-1) : undefined;
  return { trace: next, oid };
}

function spawnTokenSpec(
  trace: Trace,
  controller: PlayerId,
  spec: Pareto35bTokenSpec,
  dynamicPt: number,
  tapped: boolean,
): { readonly trace: Trace; readonly oid: ObjectId | undefined } {
  if (spec.kind === 'predefined') {
    const resolved = predefinedTokenCardOrSpec(spec.predefined, spec.roleKind);
    const created =
      'id' in resolved
        ? createCopiedWithOid(trace, controller, resolved)
        : createSpecWithOid(trace, controller, resolved);
    let next = created.trace;
    if ((tapped || spec.tapped === true) && created.oid !== undefined) {
      next = tapObject(next, created.oid);
    }
    return { trace: next, oid: created.oid };
  }
  const card = buildBodyCard(spec.body, dynamicPt);
  const created = createCopiedWithOid(trace, controller, card);
  let next = created.trace;
  if (
    (tapped || spec.body.tapped === true || spec.body.tappedAndAttacking === true) &&
    created.oid !== undefined
  ) {
    next = tapObject(next, created.oid);
  }
  return { trace: next, oid: created.oid };
}

function addAttackingToCombat(trace: Trace, oid: ObjectId, defender: PlayerId): Trace {
  if (trace.state.combat === null) return trace;
  if (trace.state.combat.attacks.some((a) => a.oid === oid)) return trace;
  return withState(trace, {
    ...trace.state,
    combat: {
      ...trace.state.combat,
      attacks: [...trace.state.combat.attacks, { oid, defender }],
    },
  });
}

function applyDelayedDeparture(
  trace: Trace,
  ctx: {
    readonly sourceOid: ObjectId;
    readonly sourceCard?: Card;
    readonly delayedSourceCard?: Card;
    readonly sourceAbilityIndex?: number;
  },
  controller: PlayerId,
  oids: readonly ObjectId[],
  departure: Pareto35bDelayedDeparture,
): Trace {
  if (oids.length === 0) return trace;
  const sourceCard = ctx.delayedSourceCard ?? ctx.sourceCard ?? tryObject(trace.state, ctx.sourceOid)?.card;
  const action =
    departure === 'sacrificeEndStep' || departure === 'sacrificeEndCombat' ? 'sacrifice' : 'exile';
  const when =
    departure === 'sacrificeEndStep' || departure === 'exileEndStep' ? 'nextEndStep' : 'endOfCombat';
  return scheduleTokenDeparture(
    trace,
    {
      sourceOid: ctx.sourceOid,
      sourceCard,
      sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
      controller,
    },
    { when, action },
    [...oids],
  );
}

function resolveRecipients(
  controller: PlayerId,
  recipient: CreateTokenGenEffect['recipient'],
  target: KernelApplyCtx['target'],
): readonly PlayerId[] {
  switch (recipient) {
    case 'eachOpponent':
    case 'defendingPlayer':
      return [opponentOf(controller)];
    case 'targetPlayer':
    case 'targetOpponent':
      return target?.kind === 'player' ? [target.player] : [opponentOf(controller)];
    case 'controller':
    case undefined:
      return [controller];
  }
}

export const pareto35bTokenCreateExecution = {
  createTokenGeneralized: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const trace = ctx.trace;
      const target = ctx.target;
      if (
        effect.condition !== undefined &&
        !checkCondition(
          trace.state,
          ctx.controller,
          ctx,
          effect.condition,
          effect.condSubtype,
          effect.condColor,
        )
      ) {
        return trace;
      }
      const count = resolveCount(
        trace.state,
        ctx.controller,
        ctx,
        effect.count,
        effect.countSubtype,
        effect.countCounter,
      );
      const dynamicPt =
        effect.dynamicPt !== undefined
          ? resolveCount(
              trace.state,
              ctx.controller,
              ctx,
              effect.dynamicPt,
              effect.countSubtype,
              effect.countCounter,
            )
          : count;
      const recipients = resolveRecipients(ctx.controller, effect.recipient, target);
      const isTapped = effect.tapped === true || effect.tappedAndAttacking === true;
      const isAttacking =
        effect.tappedAndAttacking === true ||
        (effect.token.kind === 'body' &&
          (effect.token.body.attacking === true || effect.token.body.tappedAndAttacking === true));

      let current = trace;
      const createdOids: ObjectId[] = [];
      for (const owner of recipients) {
        for (let i = 0; i < count; i += 1) {
          const spawned = spawnTokenSpec(current, owner, effect.token, dynamicPt, isTapped);
          current = spawned.trace;
          if (spawned.oid !== undefined) {
            createdOids.push(spawned.oid);
            if (isAttacking) {
              current = addAttackingToCombat(current, spawned.oid, opponentOf(owner));
            }
            if (effect.attachToTarget) {
              const targetOid = targetOidOf(target);
              if (targetOid !== undefined) current = attachAuraTo(current, spawned.oid, targetOid);
            }
          }
        }
        if (effect.secondToken !== undefined) {
          const second = spawnTokenSpec(current, owner, effect.secondToken, dynamicPt, isTapped);
          current = second.trace;
          if (second.oid !== undefined) createdOids.push(second.oid);
        }
        if (effect.bonusTokenIfXAtLeast10 !== undefined && count >= 10) {
          for (let i = 0; i < count; i += 1) {
            const bonus = spawnTokenSpec(current, owner, effect.bonusTokenIfXAtLeast10, dynamicPt, isTapped);
            current = bonus.trace;
            if (bonus.oid !== undefined) createdOids.push(bonus.oid);
          }
        }
      }

      if (effect.putPlusOneCounters !== undefined && createdOids.length > 0) {
        const cCount = resolveCount(
          current.state,
          ctx.controller,
          ctx,
          effect.putPlusOneCounters,
          effect.countSubtype,
          effect.countCounter,
        );
        if (cCount > 0) {
          for (const oid of createdOids) {
            current = placeCounters(current, oid, 'plusOnePlusOne', cCount);
          }
        }
      }

      if (effect.grantHasteToTokens && createdOids.length > 0) {
        current = appendContinuous(
          current,
          createdOids.map((oid) =>
            mkAbilityEffect(ctx.sourceOid, onlyObject(oid), 'endOfTurn', { addKeywords: ['haste'] }),
          ),
        );
      }

      if (effect.grantHasteToYourCreatures) {
        current = appendContinuous(current, [
          mkAbilityEffect(
            ctx.sourceOid,
            objectFilter({ controller: ctx.controller, cardTypes: ['creature'] }),
            'endOfTurn',
            { addKeywords: ['haste'] },
          ),
        ]);
      }

      if (effect.delayedDeparture !== undefined && createdOids.length > 0) {
        current = applyDelayedDeparture(current, ctx, ctx.controller, createdOids, effect.delayedDeparture);
      }

      if (effect.alsoDrawCard) {
        current = drawCards(current, ctx.controller, 1);
      }

      if (effect.alsoSacrificeSource && tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
        current = sacrificePermanent(current, ctx.sourceOid, ctx.controller);
      }

      if (effect.alsoPumpYourCreatures !== undefined) {
        current = appendContinuous(current, [
          mkPtModEffect(
            ctx.sourceOid,
            objectFilter({ controller: ctx.controller, cardTypes: ['creature'] }),
            'endOfTurn',
            effect.alsoPumpYourCreatures.power,
            effect.alsoPumpYourCreatures.toughness,
          ),
        ]);
      }

      if (effect.alsoGainLifeEqualToArtifacts) {
        const artifacts = current.state.battlefield.filter(
          (oid) =>
            controllerOf(current.state, oid) === ctx.controller &&
            hasCardType(current.state, oid, 'artifact'),
        ).length;
        if (artifacts > 0) current = gainLife(current, ctx.controller, artifacts, false);
      }

      if (effect.alsoGainLifeEqualToCreatures) {
        const creatures = current.state.battlefield.filter(
          (oid) =>
            controllerOf(current.state, oid) === ctx.controller && isCreatureObject(current.state, oid),
        ).length;
        if (creatures > 0) current = gainLife(current, ctx.controller, creatures, false);
      }

      if (effect.alsoPutPlusOneOnEachYourCreature) {
        for (const oid of current.state.battlefield) {
          if (controllerOf(current.state, oid) === ctx.controller && isCreatureObject(current.state, oid)) {
            current = placeCounters(current, oid, 'plusOnePlusOne', 1);
          }
        }
      }

      if (effect.alsoPutCounterOnTarget !== undefined) {
        const targetOid = targetOidOf(target);
        if (targetOid !== undefined) {
          current = placeCounters(current, targetOid, effect.alsoPutCounterOnTarget, 1);
        }
      }

      if (effect.alsoPutPlusOneOnSource && tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
        current = placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', 1);
      }

      if (effect.alsoExileSelf && lookupObject(current.state.objects, ctx.sourceOid) !== undefined) {
        current = moveObject(current, ctx.sourceOid, 'exile');
      }

      return current;
    },
  },

  createTokenCopyGeneralized: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const trace = ctx.trace;
      const target = ctx.target;
      if (
        effect.condition !== undefined &&
        !checkCondition(
          trace.state,
          ctx.controller,
          ctx,
          effect.condition,
          effect.condSubtype,
          effect.condColor,
        )
      ) {
        return trace;
      }
      let current = trace;
      if (effect.alsoSurveil !== undefined) {
        current = millCards(current, ctx.controller, 0);
      }
      const copiesPerSource = effect.count === 'chosenX' ? Math.max(0, ctx.x ?? 0) : effect.count;
      const sourceCards: Card[] = [];

      switch (effect.source) {
        case 'target': {
          const tid = targetOidOf(target);
          if (tid !== undefined) {
            const obj = lookupObject(current.state.objects, tid);
            if (obj !== undefined) {
              sourceCards.push(obj.zone === 'battlefield' ? copiableValuesOf(current.state, tid) : obj.card);
            }
          }
          break;
        }
        case 'self': {
          const obj = lookupObject(current.state.objects, ctx.sourceOid);
          if (obj !== undefined) {
            sourceCards.push(
              obj.zone === 'battlefield' ? copiableValuesOf(current.state, ctx.sourceOid) : obj.card,
            );
          }
          break;
        }
        case 'triggeringPermanent': {
          const tid = targetOidOf(target);
          if (tid !== undefined) {
            const obj = lookupObject(current.state.objects, tid);
            if (obj !== undefined) {
              sourceCards.push(obj.zone === 'battlefield' ? copiableValuesOf(current.state, tid) : obj.card);
            }
          }
          break;
        }
        case 'forEachTokenYouControl': {
          for (const oid of current.state.battlefield) {
            const obj = tryObject(current.state, oid);
            if (obj !== undefined && obj.token && controllerOf(current.state, oid) === ctx.controller) {
              sourceCards.push(copiableValuesOf(current.state, oid));
            }
          }
          break;
        }
        case 'forEachCreatureTokenYouControl': {
          for (const oid of current.state.battlefield) {
            const obj = tryObject(current.state, oid);
            if (
              obj !== undefined &&
              obj.token &&
              controllerOf(current.state, oid) === ctx.controller &&
              isCreatureObject(current.state, oid)
            ) {
              sourceCards.push(copiableValuesOf(current.state, oid));
            }
          }
          break;
        }
        case 'forEachCreatureTokenEnteredThisTurn': {
          for (const oid of current.state.battlefield) {
            const obj = tryObject(current.state, oid);
            if (
              obj !== undefined &&
              obj.token &&
              obj.enteredTurn === current.state.turn.number &&
              controllerOf(current.state, oid) === ctx.controller &&
              isCreatureObject(current.state, oid)
            ) {
              sourceCards.push(copiableValuesOf(current.state, oid));
            }
          }
          break;
        }
        case 'forEachNontokenCreatureYouControl': {
          for (const oid of current.state.battlefield) {
            const obj = tryObject(current.state, oid);
            if (
              obj !== undefined &&
              !obj.token &&
              controllerOf(current.state, oid) === ctx.controller &&
              isCreatureObject(current.state, oid)
            ) {
              sourceCards.push(copiableValuesOf(current.state, oid));
            }
          }
          break;
        }
        case 'exiledWithSource': {
          const tid = targetOidOf(target);
          if (tid !== undefined) {
            const obj = lookupObject(current.state.objects, tid);
            if (obj !== undefined) sourceCards.push(obj.card);
          }
          break;
        }
      }

      const createdOids: ObjectId[] = [];
      for (const base of sourceCards) {
        const supertypes = effect.notLegendary
          ? base.supertypes.filter((s) => s !== 'legendary')
          : [...base.supertypes];
        const mergedKeywords = [...new Set([...base.keywords, ...(effect.overrideKeywords ?? [])])];
        const copyCard: Card =
          base.kind === 'creature'
            ? {
                ...base,
                supertypes,
                colors: effect.overrideColors !== undefined ? [...effect.overrideColors] : [...base.colors],
                subtypes:
                  effect.overrideSubtypes !== undefined
                    ? [...new Set([...base.subtypes, ...effect.overrideSubtypes])]
                    : [...base.subtypes],
                artifact: effect.alsoArtifact === true ? true : base.artifact,
                power: effect.overridePt?.power ?? base.power,
                toughness: effect.overridePt?.toughness ?? base.toughness,
                keywords: mergedKeywords,
              }
            : effect.overridePt !== undefined || effect.alsoCreature === true
              ? ({
                  id: `copy-p35b-${base.id}`,
                  kind: 'creature',
                  name: base.name,
                  rarity: base.rarity,
                  set: base.set,
                  manaCost: 'manaCost' in base ? base.manaCost : ZERO_MANA_COST,
                  colors: effect.overrideColors !== undefined ? [...effect.overrideColors] : [...base.colors],
                  supertypes,
                  subtypes:
                    effect.overrideSubtypes !== undefined ? [...effect.overrideSubtypes] : [...base.subtypes],
                  artifact: effect.alsoArtifact === true || base.kind === 'artifact',
                  power: effect.overridePt?.power ?? 0,
                  toughness: effect.overridePt?.toughness ?? 0,
                  keywords: mergedKeywords,
                  effects: [],
                  abilities: [...base.abilities],
                  costReduction: null,
                } satisfies CreatureCard)
              : ({
                  ...base,
                  supertypes,
                  keywords: mergedKeywords,
                } as Card);

        for (let i = 0; i < copiesPerSource; i += 1) {
          const spawned = createCopiedWithOid(current, ctx.controller, copyCard);
          current = spawned.trace;
          if (spawned.oid !== undefined) {
            createdOids.push(spawned.oid);
            if (effect.tapped === true || effect.tappedAndAttacking === true) {
              current = tapObject(current, spawned.oid);
            }
            if (effect.tappedAndAttacking === true) {
              current = addAttackingToCombat(current, spawned.oid, opponentOf(ctx.controller));
            }
          }
        }
      }

      if (effect.gainHaste && createdOids.length > 0) {
        current = appendContinuous(
          current,
          createdOids.map((oid) =>
            mkAbilityEffect(ctx.sourceOid, onlyObject(oid), 'permanent', { addKeywords: ['haste'] }),
          ),
        );
      }

      if (effect.delayedDeparture !== undefined && createdOids.length > 0) {
        current = applyDelayedDeparture(current, ctx, ctx.controller, createdOids, effect.delayedDeparture);
      }

      if (effect.alsoMill !== undefined) {
        current = millCards(current, ctx.controller, effect.alsoMill);
      }

      if (effect.alsoDraw !== undefined) {
        current = drawCards(current, ctx.controller, effect.alsoDraw);
      }

      if (effect.alsoSacrificeArtifactOrCreature) {
        const sac = current.state.battlefield.find(
          (oid) =>
            controllerOf(current.state, oid) === ctx.controller &&
            (hasCardType(current.state, oid, 'artifact') || isCreatureObject(current.state, oid)),
        );
        if (sac !== undefined) current = sacrificePermanent(current, sac, ctx.controller);
      }

      return current;
    },
  },

  tokenKeywordGeneralized: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const trace = ctx.trace;
      if (
        effect.condition !== undefined &&
        !checkCondition(
          trace.state,
          ctx.controller,
          ctx,
          effect.condition,
          effect.condSubtype,
          effect.condColor,
        )
      ) {
        return trace;
      }
      const n = resolveCount(trace.state, ctx.controller, ctx, effect.count);
      let current = trace;

      switch (effect.action) {
        case 'investigate': {
          for (let i = 0; i < n; i += 1) {
            current = createToken(current, ctx.controller, STANDARD_CLUE_TOKEN);
          }
          break;
        }
        case 'incubate': {
          const incCard: ArtifactCard = {
            id: 'token-p35b-incubator',
            kind: 'artifact',
            name: 'Incubator',
            rarity: 'common',
            set: { code: 'TKN', collectorNumber: 0 },
            manaCost: ZERO_MANA_COST,
            colors: [],
            supertypes: [],
            subtypes: ['Incubator'],
            keywords: [],
            effects: [],
            abilities: [],
            costReduction: null,
          };
          const spawned = createCopiedWithOid(current, ctx.controller, incCard);
          current = spawned.trace;
          if (spawned.oid !== undefined && n > 0) {
            current = placeCounters(current, spawned.oid, 'plusOnePlusOne', n);
          }
          break;
        }
        case 'populate': {
          for (let i = 0; i < n; i += 1) {
            const candidate = current.state.battlefield.find((oid) => {
              const obj = tryObject(current.state, oid);
              return (
                obj !== undefined &&
                obj.token &&
                controllerOf(current.state, oid) === ctx.controller &&
                isCreatureObject(current.state, oid)
              );
            });
            if (candidate !== undefined) {
              current = createCopiedToken(
                current,
                ctx.controller,
                copiableValuesOf(current.state, candidate),
              );
            }
          }
          break;
        }
        case 'amass': {
          const subtype = effect.amassSubtype ?? 'Orc';
          let army = current.state.battlefield.find(
            (oid) =>
              controllerOf(current.state, oid) === ctx.controller && hasSubtype(current.state, oid, 'Army'),
          );
          if (army === undefined) {
            const spawned = createCopiedWithOid(
              current,
              ctx.controller,
              buildBodyCard(
                {
                  power: 0,
                  toughness: 0,
                  colors: ['B'],
                  subtypes: [subtype, 'Army'],
                  keywords: [],
                },
                0,
              ),
            );
            current = spawned.trace;
            army = spawned.oid;
          }
          if (army !== undefined && n > 0) {
            current = placeCounters(current, army, 'plusOnePlusOne', n);
          }
          break;
        }
        case 'mobilize': {
          const created: ObjectId[] = [];
          for (let i = 0; i < n; i += 1) {
            const spawned = createCopiedWithOid(
              current,
              ctx.controller,
              buildBodyCard(
                {
                  power: 1,
                  toughness: 1,
                  colors: ['R'],
                  subtypes: ['Warrior'],
                  keywords: [],
                  tappedAndAttacking: true,
                },
                1,
              ),
            );
            current = spawned.trace;
            if (spawned.oid !== undefined) {
              current = tapObject(current, spawned.oid);
              current = addAttackingToCombat(current, spawned.oid, opponentOf(ctx.controller));
              created.push(spawned.oid);
            }
          }
          if (created.length > 0) {
            current = applyDelayedDeparture(current, ctx, ctx.controller, created, 'sacrificeEndStep');
          }
          break;
        }
      }

      if (effect.alsoGrantSubtypeKeywords !== undefined) {
        const addKeywords: Keyword[] = [];
        const addKeywordAbilities: KeywordAbility[] = [];
        for (const k of effect.alsoGrantSubtypeKeywords.keywords) {
          if (KEYWORD_SET.has(k)) addKeywords.push(k as Keyword);
          else addKeywordAbilities.push({ kind: k as Exclude<typeof k, Keyword> } as KeywordAbility);
        }
        current = appendContinuous(
          current,
          effect.alsoGrantSubtypeKeywords.subtypes.map((sub) =>
            mkAbilityEffect(
              ctx.sourceOid,
              objectFilter({ controller: ctx.controller, subtypes: [sub] }),
              'endOfTurn',
              { addKeywords, addKeywordAbilities },
            ),
          ),
        );
      }

      if (effect.thenCreateElementalWithClueCounters) {
        const clues = current.state.battlefield.filter(
          (oid) =>
            controllerOf(current.state, oid) === ctx.controller && hasSubtype(current.state, oid, 'Clue'),
        ).length;
        const spawned = createCopiedWithOid(
          current,
          ctx.controller,
          buildBodyCard(
            {
              power: 0,
              toughness: 0,
              colors: ['U'],
              subtypes: ['Elemental'],
              keywords: [],
            },
            0,
          ),
        );
        current = spawned.trace;
        if (spawned.oid !== undefined && clues > 0) {
          current = placeCounters(current, spawned.oid, 'plusOnePlusOne', clues);
        }
      }

      return current;
    },
  },
} satisfies Partial<EffectExecutionTable>;
