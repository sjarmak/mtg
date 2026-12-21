/**
 * The static-ability compiler: a printed CR 113 ability becomes kernel data.
 *
 * A static ability compiles to `ContinuousEffect`s and to nothing else. There is
 * no static-ability subsystem, no second evaluator and no parallel path — the
 * CR 613 layer walk, the 613.8 dependency ordering and the timestamp rules in
 * `layers.ts` / `dependency.ts` resolve these records exactly as they resolve a
 * pump, which is the whole reason this slice is small.
 *
 * ## Why most effects are registered, and the layer-4 exception
 *
 * `computeAll` (`layers.ts`) could read `state.battlefield` and derive a lord's
 * effect on every walk, which would make appearance and disappearance automatic.
 * It was rejected on the hot path: `powerOf`, `toughnessOf`, `hasKeyword`,
 * `isCreatureObject` and `controllerOf` each short-circuit on
 * `state.continuous.length === 0`, and that check is what keeps a game with no
 * continuous effect from walking the board thousands of times per turn.
 * Derivation would replace an array-length test with a battlefield scan at every
 * one of those calls, and CR 613.7 timestamps would still need somewhere to live.
 * Type-changing statics are the deliberate exception: layer 1 can copy the
 * ability onto another permanent, so layer 4 derives those records from the
 * characteristic map and uses each source's persisted battlefield timestamp.
 * The fast path scans only for that exceptional ability class.
 *
 * ## Control changes, and why the filter carries no baked-in `PlayerId`
 *
 * A first version of this file baked `controllerOf(state, oid)` into
 * `ObjectFilter.controller` at registration time, which answered "you" as of
 * the moment the permanent entered and never again — a control-change effect
 * (layer 2) moving the source would leave the filter naming the old
 * controller forever, because nothing re-registered it. `ObjectFilter.controllerIsSource`
 * (`continuous.ts`) replaces that with a live lookup: `staticFilterFor` below
 * sets it instead of a fixed `controller`, and `characteristics.ts`'s
 * `affectedByEffect` resolves it against the source's *current* controller on
 * every layer walk, the same way it already resolves `enabledWhile` live. So
 * a lord whose control changes mid-game correctly starts buffing its new
 * controller's board, and `staticFilterFor`/`continuousEffectsFor`/
 * `staticEffectsFor` no longer take a `controller` parameter at all — there is
 * nothing left for a caller to bake in.
 */
import type {
  Ability,
  ActivatedAbility,
  Card,
  Condition,
  Keyword,
  KeywordAbility,
  LayeredStaticModification,
  StaticAbility,
  StaticBundleAbility,
} from '@mtg/dsl';
import {
  assertNever,
  hasTransformBackFace,
  isGrantableKeywordAbilityKind,
  isLayeredStaticModification,
  ZERO_MANA_COST,
} from '@mtg/dsl';
import type {
  AbilityChangeEffect,
  ContinuousEffect,
  ObjectFilter,
  PtCount,
  PtColorScaledModEffect,
  PtDefiningEffect,
  PtModEffect,
  PtScaledModEffect,
  PtSetEffect,
  PtSharedCreatureTypeScaledModEffect,
  TypeChangeEffect,
} from './continuous';
import { objectFilter, onlyObject } from './continuous';
import type { ObjectId, PlayerId } from './ids';
import { continuousEffectId } from './ids';
import { copiableCardOf, lastKnownCopiableCardOf } from './state';
import type { Emblem, GameState, StackEntry } from './state';
import { targetObjectFilter } from './target-filter';
import type { CharacteristicMap } from './characteristics';
import { lookupObject, withObjects } from './object-table';

/** Which permanents a scope reaches, as the filter the layer walk evaluates. */
function staticFilterFor(ability: StaticAbility, source: ObjectId, chosenType?: string): ObjectFilter {
  const subtypes =
    ability.subtypeChosen === true
      ? [chosenType ?? '']
      : ability.subtype !== null
        ? [ability.subtype]
        : (ability.filter?.subtypes ?? null);
  const characteristics =
    ability.filter === undefined ? objectFilter({}) : targetObjectFilter(ability.filter);
  const token = ability.filter?.token ?? null;
  switch (ability.scope) {
    case 'self':
      return onlyObject(source);
    case 'creaturesYouControl':
      return objectFilter({
        ...characteristics,
        cardTypes: ['creature'],
        controllerIsSource: true,
        subtypes,
        token,
      });
    case 'otherCreaturesYouControl':
      return objectFilter({
        ...characteristics,
        cardTypes: ['creature'],
        controllerIsSource: true,
        subtypes,
        excludeOids: [source],
        ...(ability.filter?.orSelf === true ? { includeOid: source } : {}),
        token,
      });
    case 'landsYouControl':
      return objectFilter({ ...characteristics, cardTypes: ['land'], controllerIsSource: true, subtypes });
    case 'permanentsYouControl':
      return objectFilter({ ...characteristics, controllerIsSource: true, subtypes, token });
    case 'otherPermanentsYouControl':
      return objectFilter({
        ...characteristics,
        controllerIsSource: true,
        excludeOids: [source],
        subtypes,
        token,
      });
    case 'creaturesOpponentsControl':
      return objectFilter({
        ...characteristics,
        cardTypes: ['creature'],
        controllerIsOpponentOfSource: true,
        subtypes,
        token,
      });
    case 'allLands':
      return objectFilter({ ...characteristics, cardTypes: ['land'] });
    case 'allCreatures':
      return objectFilter({ ...characteristics, cardTypes: ['creature'], subtypes, token });
    case 'allPermanents':
      return objectFilter({ ...characteristics, subtypes, token });
    case 'pairedCreatures':
      return objectFilter({ pairedWithSource: true });
    default:
      return assertNever(ability.scope, 'staticFilterFor');
  }
}

/**
 * The bookkeeping every registered effect carries, minus what it does.
 *
 * The duration is narrowed to the two that end when the source leaves the
 * battlefield, because those are the only two anything registers from a printed
 * ability: a static ends when the permanent does, and an attachment ends with
 * the attachment or with the permanent, whichever comes first.
 */
export interface RegisteredEffectCommon {
  readonly id: string;
  readonly timestamp: number;
  readonly sourceOid: ObjectId;
  readonly duration: 'whileOnBattlefield' | 'whileAttached' | 'permanent';
  readonly affects: ObjectFilter;
  /** CR 611.2c: `null` unless the printed ability carries `enabledWhile`. */
  readonly enabledWhile: Condition | null;
  readonly requiresTapped?: true;
  readonly requiresUntapped?: true;
  readonly requiresAttacking?: true;
  readonly requiresPlusOneCounter?: true;
  readonly requiresAnyCounter?: true;
  readonly requiresFaceDown?: true;
  readonly activeDuringOtherTurns?: true;
}

/**
 * One `StaticModification` as the continuous effect that resolves it.
 *
 * The one owner of "a stat bonus is layer 7c and a keyword grant is layer 6".
 * A static ability reaches it through `staticEffectFor` below and an equip
 * clause reaches it through `attachTo` (`attach.ts`), so a weapon and a lord
 * cannot land in different layers for saying the same thing.
 *
 * `LayeredStaticModification` rather than the full union, because the other
 * half of `StaticModification` is CR 614 rather than CR 613 and there is no
 * layer to put it in: a doubler compiles to a `ReplacementEffect` in
 * `static-replacements.ts` instead. Narrowing the parameter is what keeps that
 * a compile-time fact — `attachTo` passes an equip clause's modifications and
 * `AttachSchema` is typed to the same narrow union, so no call site can hand
 * this function something it would have to refuse at run time.
 */
/**
 * A DSL `PermanentTally` as the live `PtCount` the layer walk counts against.
 *
 * `effects.ts`'s `countMatching` makes the same translation for a one-shot
 * amount and cannot be shared, because the two differ in the one field that
 * matters: an amount is handed a resolved `PlayerId`, and a static has to
 * resolve "you" on every walk. So this sets `controllerIsSource` and leaves
 * `controller` null, which `characteristics.ts`'s `affectedByEffect` reads as
 * "whoever controls the source right now".
 *
 * `landsWithSubtype`'s `'each'` is the one case with no side at all, and it is
 * spelled by leaving both fields open rather than by naming a player.
 *
 * A `PtCount` and not an `ObjectFilter`, since `countWithCounter` arrived: two
 * of the three tallies are a filter and nothing else, and the third is a filter
 * plus a question the characteristic map cannot answer. Returning the wider
 * shape puts that difference where the layer walk can see it instead of
 * flattening it into a filter field `matchesFilter` would ignore.
 */
function tallyCount(
  tally: Extract<LayeredStaticModification, { readonly kind: 'statBonusPer' }>['each'],
  source: ObjectId,
): PtCount {
  switch (tally.kind) {
    case 'filteredCount':
      return tally;
    case 'countMatching':
      if ('zone' in tally && tally.zone === 'controllerGraveyard') {
        return {
          kind: 'controllerGraveyardCreatures',
          ...(tally.filter.cardTypes === undefined ? {} : { cardTypes: tally.filter.cardTypes }),
        };
      }
      return {
        kind: 'battlefield',
        filter: objectFilter({
          cardTypes: tally.filter.cardTypes ?? null,
          subtypes: tally.filter.subtypes ?? null,
          names: tally.filter.names ?? null,
          controllerIsSource: tally.whose !== 'each',
          excludeOids: tally.excludeSource === true ? [source] : null,
        }),
      };
    case 'sourceCounters':
      return { kind: 'sourceCounters', counter: tally.counter };
    case 'sourceAttachments':
      return { kind: 'sourceAttachments', attachment: tally.attachment };
    case 'controlledLandsAndGraveyardLands':
      return { kind: 'controlledLandsAndGraveyardLands' };
    case 'playerPoisonCounters':
      return { kind: 'playerPoisonCounters', whose: tally.whose };
    case 'countWithCounter':
      // The narrowing that is not a characteristic travels beside the filter
      // rather than inside it: `matchesFilter` answers an `ObjectFilter` off
      // the characteristic map, and a counter is not on that map by design
      // (`continuous.ts`'s `BattlefieldWithCountersCount`).
      return {
        kind: 'battlefieldWithCounters',
        filter: objectFilter({
          cardTypes: tally.filter.cardTypes ?? null,
          subtypes: tally.filter.subtypes ?? null,
          names: tally.filter.names ?? null,
          controllerIsSource: true,
        }),
        counters: tally.counters,
      };
    case 'landsWithSubtype':
      return {
        kind: 'battlefield',
        filter: objectFilter({
          cardTypes: ['land'],
          subtypes: [tally.subtype],
          controllerIsSource: tally.whose !== 'each',
        }),
      };
    case 'hostManaValue':
      return { kind: 'hostManaValue' };
    default:
      return assertNever(tally, 'tallyCount');
  }
}

export function effectForModification(
  modification: LayeredStaticModification,
  common: RegisteredEffectCommon,
  chosenCreatureType?: string,
): ContinuousEffect {
  switch (modification.kind) {
    case 'statBonus': {
      // CR 613.4c, layer 7c: modified without being set.
      const effect: PtModEffect = {
        ...common,
        kind: 'ptMod',
        layer: '7c',
        power: modification.power,
        toughness: modification.toughness,
      };
      return effect;
    }
    case 'loseAndCantHaveKeyword': {
      const kw = modification.keyword;
      const isKa = isGrantableKeywordAbilityKind(kw);
      const effect: AbilityChangeEffect = {
        ...common,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        addKeywordAbilities: [],
        removeKeywords: isKa ? [] : [kw],
        removeKeywordAbilities: isKa ? [{ kind: kw }] : [],
        ...(isKa ? { prohibitKeywordAbilities: [kw] } : { prohibitKeywords: [kw] }),
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
      };
      return effect;
    }
    case 'grantKeyword':
    case 'grantKeywordAbilities': {
      // CR 613.1f, layer 6: an ability added. The modification names one thing
      // and `Characteristics` keeps two lists, so the split is decided here
      // rather than by the card — `keywords` is the flat evergreen nine,
      // `keywordAbilities` is the seven whose rules consequences are wider, and
      // only the second is what the CR 704 destruction sweep reads. Both halves
      // are one record in one layer, because "have flying" and "have
      // indestructible" are the same CR 613.1f grant.
      const grants =
        modification.kind === 'grantKeyword'
          ? ([{ kind: 'keyword', keyword: modification.keyword }] as const)
          : modification.grants;
      const addKeywords: AbilityChangeEffect['addKeywords'][number][] = [];
      const addKeywordAbilities: AbilityChangeEffect['addKeywordAbilities'][number][] = [];
      for (const grant of grants) {
        if (grant.kind === 'landwalk') {
          addKeywordAbilities.push({ kind: 'landwalk', landType: grant.landType });
        } else if (grant.kind === 'protection') {
          addKeywordAbilities.push({ kind: 'protection', quality: grant.quality });
        } else if (grant.kind === 'defender') {
          addKeywordAbilities.push({ kind: 'defender' });
        } else if (grant.kind === 'ward') {
          addKeywordAbilities.push({ kind: 'ward', mana: grant.mana });
        } else if (isGrantableKeywordAbilityKind(grant.keyword)) {
          addKeywordAbilities.push({ kind: grant.keyword });
        } else {
          addKeywords.push(grant.keyword);
        }
      }
      return {
        ...common,
        kind: 'abilityChange',
        layer: '6',
        addKeywords,
        removeKeywords: [],
        addKeywordAbilities,
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
      };
    }
    case 'grantTriggeredAbility':
    case 'grantActivatedAbility':
    case 'grantManaAbility':
    case 'grantAnyColorManaAbility': {
      const anyColorManaAbility: ActivatedAbility = {
        kind: 'activated',
        cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
        effects: [
          {
            kind: 'addMana',
            produces:
              modification.kind === 'grantManaAbility' ? modification.produces : ['W', 'U', 'B', 'R', 'G'],
            amount: modification.kind === 'grantManaAbility' ? (modification.amount ?? 1) : 1,
          },
        ],
      };
      const addAbilities: readonly Ability[] =
        modification.kind === 'grantTriggeredAbility' || modification.kind === 'grantActivatedAbility'
          ? [modification.ability]
          : [anyColorManaAbility];
      return {
        ...common,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        removeKeywords: [],
        addKeywordAbilities: [],
        removeKeywordAbilities: [],
        addAbilities,
        prohibitActivation: false,
        removeAll: false,
      };
    }
    case 'statBonusPer': {
      // CR 613.4c, layer 7c, with the count left live: the filter carries
      // `controllerIsSource` rather than a resolved `PlayerId`, so a layer-2
      // control change moves whose Mountains the bonus reads. Baking the
      // controller in at registration time is the bug `ObjectFilter`'s own
      // docblock names.
      const effect: PtScaledModEffect = {
        ...common,
        kind: 'ptScaledMod',
        layer: '7c',
        power: modification.power,
        toughness: modification.toughness,
        countOf: tallyCount(modification.each, common.sourceOid),
      };
      return effect;
    }
    case 'statBonusPerColor': {
      const effect: PtColorScaledModEffect = {
        ...common,
        kind: 'ptColorScaledMod',
        layer: '7c',
        power: modification.power,
        toughness: modification.toughness,
      };
      return effect;
    }
    case 'definePt': {
      // CR 613.4a, layer 7a: a characteristic-defining P/T. The DSL's one
      // `PtCountSource` member names the graveyard count Tarmogoyf needs;
      // `vocabulary.ts`'s docblock is where a second member would be added.
      const effect: PtDefiningEffect = {
        ...common,
        kind: 'ptDefine',
        layer: '7a',
        countOf: { kind: 'graveyardCardTypes', whose: 'each' },
        powerOffset: modification.powerOffset,
        toughnessOffset: modification.toughnessOffset,
      };
      return effect;
    }
    case 'becomesArtifactCreature': {
      const effect: TypeChangeEffect = {
        ...common,
        kind: 'typeChange',
        layer: '4',
        addTypes: ['creature'],
        removeTypes: [],
        addSubtypes: [modification.subtype],
        removeAllSubtypes: false,
      };
      return effect;
    }
    case 'notACreature': {
      const effect: TypeChangeEffect = {
        ...common,
        kind: 'typeChange',
        layer: '4',
        addTypes: [],
        removeTypes: ['creature'],
        addSubtypes: [],
        removeAllSubtypes: false,
      };
      return effect;
    }
    case 'addSubtype': {
      const effect: TypeChangeEffect = {
        ...common,
        kind: 'typeChange',
        layer: '4',
        addTypes: [],
        removeTypes: [],
        addSubtypes: [modification.subtype],
        removeAllSubtypes: false,
      };
      return effect;
    }
    case 'addChosenCreatureType': {
      const effect: TypeChangeEffect = {
        ...common,
        kind: 'typeChange',
        layer: '4',
        addTypes: [],
        removeTypes: [],
        addSubtypes: chosenCreatureType === undefined ? [] : [chosenCreatureType],
        removeAllSubtypes: false,
      };
      return effect;
    }
    case 'addColorsAndCreatureType': {
      const effect: TypeChangeEffect = {
        ...common,
        kind: 'typeChange',
        layer: '4',
        addTypes: [],
        removeTypes: [],
        addSubtypes: [modification.subtype],
        removeAllSubtypes: false,
      };
      return effect;
    }
    case 'addChosenBasicLandType': {
      const effect: TypeChangeEffect = {
        ...common,
        kind: 'typeChange',
        layer: '4',
        addTypes: [],
        removeTypes: [],
        addSubtypes: chosenCreatureType === undefined ? [] : [chosenCreatureType],
        removeAllSubtypes: false,
      };
      return effect;
    }
    case 'addCardType': {
      const effect: TypeChangeEffect = {
        ...common,
        kind: 'typeChange',
        layer: '4',
        addTypes: [modification.cardType],
        removeTypes: [],
        addSubtypes: [],
        removeAllSubtypes: false,
      };
      return effect;
    }
    case 'statBonusPerSharedCreatureType': {
      const effect: PtSharedCreatureTypeScaledModEffect = {
        ...common,
        kind: 'ptSharedCreatureTypeScaledMod',
        layer: '7c',
        power: modification.power,
        toughness: modification.toughness,
      };
      return effect;
    }
    case 'gainActivatedAbilitiesOfOtherCreaturesWithCounter':
      throw new Error(
        'gainActivatedAbilitiesOfOtherCreaturesWithCounter is derived in layers.ts after layer 6',
      );
    case 'hasActivatedAbilitiesOfLinkedExile':
    case 'hasActivatedAbilitiesOfExiledCreatureCards': {
      // Handled dynamically in `abilitiesOf` (`layers.ts`) so linked cards stay live across zone updates.
      const effect: AbilityChangeEffect = {
        ...common,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        addKeywordAbilities: [],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
      };
      return effect;
    }
    case 'animateOtherNonAuraEnchantments':
      throw new Error('animateOtherNonAuraEnchantments is derived in layers.ts in layers 4 and 7b');
    case 'grantKeywordToCombatPartners': {
      const effect: AbilityChangeEffect = {
        ...common,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [modification.keyword],
        addKeywordAbilities: [],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
      };
      return effect;
    }
    case 'mayChooseNotToUntap':
    case 'gainsActivatedAbilitiesFromAllGraveyardCreatures':
    case 'landsWithCounterAreCreatures':
      throw new Error(`${modification.kind} is a live static rule, not a registered layer effect`);
    case 'removeKeywordAbility':
    case 'statBonusFromLinkedExile':
    case 'statBonusOfChosenColor':
    case 'eachLegendaryCreatureGetsBonusPerOther':
    case 'protectionFromChosenColor':
    case 'dynamicSelfStatBonus':
    case 'animateSelfDuringYourTurn':
    case 'copyLinkedExileCreatureStatsAndTypesKeepingSubtype':
    case 'eachLandGetsPlusTwoWhileCreature':
    case 'enchantedFlameKinBuff':
    case 'hellbentGobhobblerBuff':
    case 'characteristicAllColors':
      throw new Error(`${modification.kind} is applied directly during characteristic derivation`);
    default:
      return assertNever(modification, 'effectForModification');
  }
}

/**
 * `null` for a static whose modification is a replacement rather than a layer:
 * it registers in `state.replacements` (`static-replacements.ts`) and has
 * nothing to contribute to the layer walk, so a `ContinuousEffect` here would
 * be an empty record the walk would still have to sort and apply.
 */
function staticEffectFor(ability: StaticAbility, common: RegisteredEffectCommon): ContinuousEffect | null {
  const modification = ability.modification;
  if (!isLayeredStaticModification(modification)) return null;
  // A layer-4 static must be derived during the walk from the abilities that
  // exist after layer 1. Registering the printed record here would miss copy
  // effects and would survive a copy effect that replaces the source's text.
  if (
    modification.kind === 'addSubtype' ||
    modification.kind === 'addChosenCreatureType' ||
    modification.kind === 'addColorsAndCreatureType' ||
    modification.kind === 'addChosenBasicLandType' ||
    modification.kind === 'grantKeywordToCombatPartners' ||
    modification.kind === 'removeKeywordAbility' ||
    modification.kind === 'statBonusFromLinkedExile' ||
    modification.kind === 'statBonusOfChosenColor' ||
    modification.kind === 'eachLegendaryCreatureGetsBonusPerOther' ||
    modification.kind === 'protectionFromChosenColor' ||
    modification.kind === 'dynamicSelfStatBonus' ||
    modification.kind === 'animateSelfDuringYourTurn' ||
    modification.kind === 'copyLinkedExileCreatureStatsAndTypesKeepingSubtype' ||
    modification.kind === 'eachLandGetsPlusTwoWhileCreature' ||
    modification.kind === 'enchantedFlameKinBuff' ||
    modification.kind === 'hellbentGobhobblerBuff' ||
    modification.kind === 'characteristicAllColors' ||
    modification.kind === 'becomesArtifactCreature' ||
    modification.kind === 'notACreature' ||
    modification.kind === 'grantTriggeredAbility' ||
    modification.kind === 'grantActivatedAbility' ||
    modification.kind === 'grantManaAbility' ||
    modification.kind === 'grantAnyColorManaAbility' ||
    modification.kind === 'gainActivatedAbilitiesOfOtherCreaturesWithCounter' ||
    modification.kind === 'hasActivatedAbilitiesOfExiledCreatureCards' ||
    modification.kind === 'animateOtherNonAuraEnchantments' ||
    modification.kind === 'mayChooseNotToUntap' ||
    modification.kind === 'gainsActivatedAbilitiesFromAllGraveyardCreatures' ||
    modification.kind === 'landsWithCounterAreCreatures' ||
    (modification.kind === 'grantKeywordAbilities' &&
      modification.grants.some(
        (grant) => grant.kind === 'protection' && grant.quality.kind === 'chosenCreatureType',
      ))
  ) {
    return null;
  }
  return effectForModification(modification, common);
}

export function levelBandStaticEffect(
  ability: StaticAbility,
  source: ObjectId,
  timestamp: number,
  id: string,
): ContinuousEffect | null {
  if (!isLayeredStaticModification(ability.modification)) return null;
  return effectForModification(ability.modification, {
    id,
    timestamp,
    sourceOid: source,
    duration: 'whileOnBattlefield',
    affects: staticFilterFor(ability, source),
    enabledWhile: null,
  });
}

type DerivedStaticLayerAbility = StaticAbility & {
  readonly modification: Extract<
    LayeredStaticModification,
    {
      readonly kind:
        | 'addSubtype'
        | 'addChosenCreatureType'
        | 'addColorsAndCreatureType'
        | 'addChosenBasicLandType'
        | 'grantKeywordToCombatPartners'
        | 'becomesArtifactCreature'
        | 'notACreature'
        | 'grantTriggeredAbility'
        | 'grantActivatedAbility'
        | 'grantAnyColorManaAbility'
        | 'grantManaAbility'
        | 'gainActivatedAbilitiesOfOtherCreaturesWithCounter'
        | 'hasActivatedAbilitiesOfExiledCreatureCards';
    }
  >;
};

function staticBundleFilters(ability: StaticBundleAbility, source: ObjectId): readonly ObjectFilter[] {
  const group = objectFilter({
    cardTypes: ['creature'],
    controllerIsSource: true,
    subtypes: ability.subtype === undefined ? null : [ability.subtype],
    excludeOids: [source],
  });
  return ability.includeSelf === true ? [onlyObject(source), group] : [group];
}

/** The static ability class the layer walk derives instead of registering. */
export function isDerivedStaticLayerAbility(ability: Ability): ability is DerivedStaticLayerAbility {
  return (
    ability.kind === 'static' &&
    (ability.modification.kind === 'addSubtype' ||
      ability.modification.kind === 'addChosenCreatureType' ||
      ability.modification.kind === 'addChosenBasicLandType' ||
      ability.modification.kind === 'addColorsAndCreatureType' ||
      ability.modification.kind === 'becomesArtifactCreature' ||
      ability.modification.kind === 'notACreature' ||
      ability.modification.kind === 'grantTriggeredAbility' ||
      ability.modification.kind === 'grantActivatedAbility' ||
      ability.modification.kind === 'grantManaAbility' ||
      ability.modification.kind === 'grantAnyColorManaAbility' ||
      ability.modification.kind === 'hasActivatedAbilitiesOfExiledCreatureCards')
  );
}

/**
 * Layer effects supplied by abilities that exist at the current point in the
 * walk rather than by the source's printed card.
 *
 * CR 613.6 applies a static type-changing ability in layer 4 even if a later
 * layer removes that ability. Reading `map` here, after layers 1–3 and before
 * layer 4, also makes a copy carry the ability without registering a second
 * stateful record. These effects are derived data: deterministic identifiers
 * make replay inspection stable, while none is written into `GameState`.
 */
export function derivedStaticEffectsForLayer(
  state: GameState,
  map: CharacteristicMap,
  layer: ContinuousEffect['layer'],
): readonly ContinuousEffect[] {
  if (layer !== '4' && layer !== '5' && layer !== '6' && layer !== '7b' && layer !== '7c') return [];
  const effects: ContinuousEffect[] = [];
  for (const source of state.battlefield) {
    const current = map.get(source);
    if (current === undefined) continue;
    const object = lookupObject(state.objects, source);
    if (object?.battlefieldTimestamp === undefined) {
      throw new Error(`${source} is on the battlefield without a CR 613.7 timestamp`);
    }
    if (layer === '4') {
      const card = copiableCardOf(object);
      if (card.kind === 'land' && card.eachLandIsAlsoBasicLandType !== undefined) {
        effects.push({
          id: `derived-urborg:${source}:${String(object.incarnation ?? 0)}`,
          layer: '4',
          kind: 'typeChange',
          sourceOid: source,
          duration: 'whileOnBattlefield',
          timestamp: object.battlefieldTimestamp,
          affects: objectFilter({ cardTypes: ['land'] }),
          addTypes: [],
          removeTypes: [],
          addSubtypes: [card.eachLandIsAlsoBasicLandType],
          removeAllSubtypes: false,
          enabledWhile: null,
        });
      }
      if (
        (card.kind === 'enchantment' || card.kind === 'creature') &&
        card.nonbasicLandsAreBasicLandType !== undefined
      ) {
        effects.push({
          id: `derived-blood-moon:${source}:${String(object.incarnation ?? 0)}`,
          layer: '4',
          kind: 'typeChange',
          sourceOid: source,
          duration: 'whileOnBattlefield',
          timestamp: object.battlefieldTimestamp,
          affects: objectFilter({ cardTypes: ['land'], excludeSupertypes: ['basic'] }),
          addTypes: [],
          removeTypes: [],
          addSubtypes: [],
          removeAllSubtypes: false,
          replaceLandTypesWithBasic: card.nonbasicLandsAreBasicLandType,
          enabledWhile: null,
        });
      }
    }
    if (layer === '6' && object.attachedTo !== undefined) {
      const host = object.attachedTo;
      const hostChars = map.get(host);
      if (hostChars !== undefined) {
        if (current.cardTypes.includes('enchantment') && current.subtypes.includes('Aura')) {
          const auraCard = object.card;
          if (auraCard.kind === 'enchantment' && auraCard.aura !== undefined) {
            for (const [mIdx, mod] of auraCard.aura.modifications.entries()) {
              if (mod.kind !== 'grantKeywordIfHostControllerAlone') continue;
              const otherCount = state.battlefield.filter((candidate) => {
                if (candidate === host) return false;
                const candChars = map.get(candidate);
                return (
                  candChars !== undefined &&
                  candChars.controller === hostChars.controller &&
                  candChars.cardTypes.includes('creature')
                );
              }).length;
              if (otherCount === 0) {
                const isAbility = (
                  [
                    'indestructible',
                    'doubleStrike',
                    'shroud',
                    'hexproof',
                    'intimidate',
                    'infect',
                  ] as readonly string[]
                ).includes(mod.keyword);
                effects.push({
                  id: `derived-aura-alone:${source}:${String(object.incarnation ?? 0)}:${String(mIdx)}`,
                  timestamp: object.battlefieldTimestamp,
                  sourceOid: source,
                  duration: 'whileAttached',
                  affects: onlyObject(host),
                  enabledWhile: null,
                  kind: 'abilityChange',
                  layer: '6',
                  addKeywords: isAbility ? [] : [mod.keyword as Keyword],
                  removeKeywords: [],
                  addKeywordAbilities: isAbility ? [{ kind: mod.keyword } as KeywordAbility] : [],
                  removeKeywordAbilities: [],
                  addAbilities: [],
                  prohibitActivation: false,
                  removeAll: false,
                });
              }
            }
          }
        }
        for (const [aIdx, ab] of current.abilities.entries()) {
          if (ab.kind !== 'activated' || ab.attach === undefined) continue;
          for (const [mIdx, mod] of ab.attach.modifications.entries()) {
            if (mod.kind !== 'grantKeywordIfHostHasSubtype') continue;
            if (!mod.subtypes.some((subtype) => hostChars.subtypes.includes(subtype))) continue;
            const isAbility = (
              [
                'indestructible',
                'doubleStrike',
                'shroud',
                'hexproof',
                'intimidate',
                'infect',
              ] as readonly string[]
            ).includes(mod.keyword);
            effects.push({
              id: `derived-equip-subtype:${source}:${String(object.incarnation ?? 0)}:${String(aIdx)}:${String(mIdx)}`,
              timestamp: object.battlefieldTimestamp,
              sourceOid: source,
              duration: 'whileAttached',
              affects: onlyObject(host),
              enabledWhile: null,
              kind: 'abilityChange',
              layer: '6',
              addKeywords: isAbility ? [] : [mod.keyword as Keyword],
              removeKeywords: [],
              addKeywordAbilities: isAbility ? [{ kind: mod.keyword } as KeywordAbility] : [],
              removeKeywordAbilities: [],
              addAbilities: [],
              prohibitActivation: false,
              removeAll: false,
            });
          }
        }
      }
    }
    for (const [abilityIndex, ability] of current.abilities.entries()) {
      if (
        ability.kind === 'static' &&
        ability.modification.kind === 'addColorsAndCreatureType' &&
        layer === '5'
      ) {
        effects.push({
          id: `derived-static-color:${source}:${String(object.incarnation ?? 0)}:${String(abilityIndex)}`,
          timestamp: object.battlefieldTimestamp,
          sourceOid: source,
          duration: 'whileOnBattlefield',
          affects: staticFilterFor(ability, source),
          enabledWhile: ability.enabledWhile ?? null,
          kind: 'colorChange',
          layer: '5',
          setColors: null,
          addColors: ability.modification.colors,
        });
        continue;
      }
      if (
        ability.kind === 'static' &&
        ability.modification.kind === 'hasActivatedAbilitiesOfExiledCreatureCards' &&
        layer === '6'
      ) {
        const granted: Ability[] = [];
        for (const ref of object.linkedExile ?? []) {
          const exiled = lookupObject(state.objects, ref.oid);
          if (exiled?.zone !== 'exile' || exiled.linkedExileId !== ref.linkId) continue;
          if (exiled.card.kind !== 'creature') continue;
          for (const exiledAbility of exiled.card.abilities) {
            if (exiledAbility.kind === 'activated') granted.push(exiledAbility);
          }
        }
        if (granted.length > 0) {
          effects.push({
            id: `derived-exiled-activated:${source}:${String(object.incarnation ?? 0)}:${String(abilityIndex)}`,
            timestamp: object.battlefieldTimestamp,
            sourceOid: source,
            duration: 'whileOnBattlefield',
            affects: staticFilterFor(ability, source),
            enabledWhile: ability.enabledWhile ?? null,
            kind: 'abilityChange',
            layer: '6',
            addKeywords: [],
            removeKeywords: [],
            addKeywordAbilities: [],
            removeKeywordAbilities: [],
            addAbilities: granted,
            prohibitActivation: false,
            removeAll: false,
          });
        }
        continue;
      }
      if (
        ability.kind === 'static' &&
        ability.modification.kind === 'grantKeywordAbilities' &&
        layer === '6' &&
        ability.modification.grants.some(
          (grant) => grant.kind === 'protection' && grant.quality.kind === 'chosenCreatureType',
        )
      ) {
        const chosen = object.chosenCreatureType;
        if (chosen !== undefined) {
          effects.push({
            id: `derived-chosen-prot:${source}:${String(object.incarnation ?? 0)}:${String(abilityIndex)}`,
            timestamp: object.battlefieldTimestamp,
            sourceOid: source,
            duration: 'whileOnBattlefield',
            affects: staticFilterFor(ability, source),
            enabledWhile: ability.enabledWhile ?? null,
            kind: 'abilityChange',
            layer: '6',
            addKeywords: [],
            removeKeywords: [],
            addKeywordAbilities: ability.modification.grants.map((grant) =>
              grant.kind === 'protection' && grant.quality.kind === 'chosenCreatureType'
                ? { kind: 'protection', quality: { kind: 'subtype', subtype: chosen } }
                : (grant as unknown as KeywordAbility),
            ),
            removeKeywordAbilities: [],
            addAbilities: [],
            prohibitActivation: false,
            removeAll: false,
          });
        }
        continue;
      }
      if (ability.kind === 'staticBundle') {
        for (const [modificationIndex, modification] of ability.modifications.entries()) {
          for (const [subjectIndex, affects] of staticBundleFilters(ability, source).entries()) {
            const effect = effectForModification(modification, {
              id: `derived-static-bundle:${source}:${String(object.incarnation ?? 0)}:${String(abilityIndex)}:${String(modificationIndex)}:${String(subjectIndex)}`,
              timestamp: object.battlefieldTimestamp,
              sourceOid: source,
              duration: 'whileOnBattlefield',
              affects,
              enabledWhile: ability.enabledWhile,
            });
            if (effect.layer === layer) effects.push(effect);
          }
        }
        continue;
      }
      if (layer === '7c') continue;
      if (
        layer === '6' &&
        ability.kind === 'staticGameRule' &&
        ability.rule === 'aurasOnControlledPermanentsHaveUmbraArmor'
      ) {
        const auraOids = state.battlefield.filter((candidate) => {
          const attachedTo = lookupObject(state.objects, candidate)?.attachedTo;
          if (attachedTo === undefined) return false;
          return (
            map.get(candidate)?.subtypes.includes('Aura') === true &&
            map.get(attachedTo)?.controller === current.controller
          );
        });
        if (auraOids.length > 0) {
          effects.push({
            id: `derived-static:${source}:${String(object.incarnation ?? 0)}:${String(abilityIndex)}:umbra-armor`,
            timestamp: object.battlefieldTimestamp,
            sourceOid: source,
            duration: 'whileOnBattlefield',
            affects: objectFilter({ oids: auraOids }),
            enabledWhile: null,
            kind: 'abilityChange',
            layer: '6',
            addKeywords: [],
            removeKeywords: [],
            addKeywordAbilities: [],
            removeKeywordAbilities: [],
            addAbilities: [],
            prohibitActivation: false,
            grantUmbraArmor: true,
            removeAll: false,
          });
        }
        continue;
      }
      if (!isDerivedStaticLayerAbility(ability)) continue;
      if (layer === '7b') {
        if (ability.modification.kind !== 'becomesArtifactCreature') continue;
        const incarnation = object.incarnation ?? 0;
        const base: PtSetEffect = {
          id: `derived-static:${source}:${incarnation}:${abilityIndex}:pt`,
          timestamp: object.battlefieldTimestamp,
          sourceOid: source,
          duration: 'whileOnBattlefield',
          affects: staticFilterFor(ability, source),
          enabledWhile: ability.enabledWhile ?? null,
          kind: 'ptSet',
          layer: '7b',
          power: ability.modification.power,
          toughness: ability.modification.toughness,
        };
        effects.push(base);
        continue;
      }
      if (
        layer === '6' &&
        ability.modification.kind === 'becomesArtifactCreature' &&
        ability.modification.keywords !== undefined &&
        ability.modification.keywords.length > 0
      ) {
        const incarnation = object.incarnation ?? 0;
        const grant: AbilityChangeEffect = {
          id: `derived-static:${source}:${incarnation}:${abilityIndex}:kw`,
          timestamp: object.battlefieldTimestamp,
          sourceOid: source,
          duration: 'whileOnBattlefield',
          affects: staticFilterFor(ability, source),
          enabledWhile: ability.enabledWhile ?? null,
          kind: 'abilityChange',
          layer: '6',
          addKeywords: ability.modification.keywords,
          removeKeywords: [],
          addKeywordAbilities: [],
          removeKeywordAbilities: [],
          addAbilities: [],
          prohibitActivation: false,
          removeAll: false,
        };
        effects.push(grant);
        continue;
      }
      if (
        (layer === '4' &&
          ability.modification.kind !== 'addSubtype' &&
          ability.modification.kind !== 'addChosenCreatureType' &&
          ability.modification.kind !== 'addColorsAndCreatureType' &&
          ability.modification.kind !== 'addChosenBasicLandType' &&
          ability.modification.kind !== 'becomesArtifactCreature' &&
          ability.modification.kind !== 'notACreature') ||
        (layer === '6' &&
          ability.modification.kind !== 'grantTriggeredAbility' &&
          ability.modification.kind !== 'grantActivatedAbility' &&
          ability.modification.kind !== 'grantManaAbility' &&
          ability.modification.kind !== 'grantAnyColorManaAbility' &&
          ability.modification.kind !== 'grantKeywordToCombatPartners')
      ) {
        continue;
      }
      const incarnation = object.incarnation ?? 0;
      if (ability.modification.kind === 'grantKeywordToCombatPartners') {
        const partners = new Set<ObjectId>();
        for (const block of state.combat.blocks) {
          if (block.attacker === source) {
            for (const b of block.blockers) partners.add(b);
          } else if (block.blockers.includes(source)) {
            partners.add(block.attacker);
          }
        }
        if (partners.size === 0) continue;
        effects.push(
          effectForModification(ability.modification, {
            id: `derived-static:${source}:${incarnation}:${abilityIndex}`,
            timestamp: object.battlefieldTimestamp,
            sourceOid: source,
            duration: 'whileOnBattlefield',
            affects: objectFilter({ oids: [...partners] }),
            enabledWhile: ability.enabledWhile ?? null,
          }),
        );
        continue;
      }
      const chosenType =
        ability.modification.kind === 'addChosenBasicLandType'
          ? object.chosenBasicLandType
          : object.chosenCreatureType;
      effects.push(
        effectForModification(
          ability.modification,
          {
            id: `derived-static:${source}:${incarnation}:${abilityIndex}`,
            timestamp: object.battlefieldTimestamp,
            sourceOid: source,
            duration: 'whileOnBattlefield',
            affects: staticFilterFor(ability, source),
            enabledWhile: ability.enabledWhile ?? null,
            ...(ability.filter?.tapped === true ? { requiresTapped: true } : {}),
            ...(ability.filter?.untapped === true ? { requiresUntapped: true } : {}),
            ...(ability.filter?.attacking === true ? { requiresAttacking: true } : {}),
            ...(ability.filter?.plusOneCounter === true ? { requiresPlusOneCounter: true } : {}),
            ...(ability.filter?.anyCounter === true ? { requiresAnyCounter: true } : {}),
            ...(ability.filter?.faceDown === true ? { requiresFaceDown: true } : {}),
            ...(ability.activeDuring === 'turnsOtherThanYours' ? { activeDuringOtherTurns: true } : {}),
          },
          chosenType,
        ),
      );
    }
  }
  return effects;
}

/**
 * The continuous effect one printed ability registers on entry, or `null` for
 * an ability that registers none.
 *
 * Every non-static kind returns `null` here. Triggered, state-triggered, and
 * activated abilities are read when they fire or are paid for, while static
 * player and game rules register through their dedicated rule seams. None is a
 * layer-system continuous effect to register here or expire on departure.
 */
function continuousEffectsFor(
  ability: Ability,
  source: ObjectId,
  counter: number,
  chosenType?: string,
): ContinuousEffect | null {
  switch (ability.kind) {
    case 'static':
      return staticEffectFor(ability, {
        id: continuousEffectId(counter),
        // CR 613.7: the timestamp is the moment the permanent entered, which is
        // what `nextId` is at registration time.
        timestamp: counter,
        sourceOid: source,
        duration: 'whileOnBattlefield',
        affects: staticFilterFor(ability, source, chosenType),
        // `enabledWhile` is optional on `StaticAbility` (`@mtg/dsl` `abilities.ts`
        // explains why); an absent key means the same thing an explicit `null`
        // does, so this is the one place that normalizes it before it reaches a
        // `ContinuousEffect`, where the field is required.
        enabledWhile: ability.enabledWhile ?? null,
        ...(ability.filter?.tapped === true ? { requiresTapped: true } : {}),
        ...(ability.filter?.untapped === true ? { requiresUntapped: true } : {}),
        ...(ability.filter?.attacking === true ? { requiresAttacking: true } : {}),
        ...(ability.filter?.plusOneCounter === true ? { requiresPlusOneCounter: true } : {}),
        ...(ability.filter?.faceDown === true ? { requiresFaceDown: true } : {}),
        ...(ability.activeDuring === 'turnsOtherThanYours' ? { activeDuringOtherTurns: true } : {}),
      });
    case 'triggered':
    case 'activated':
    case 'staticPlayerRule':
    case 'staticGameRule':
    case 'stateTriggered':
    case 'staticBundle':
    case 'staticActivationRule':
    case 'exertOnAttack':
      return null;
    default:
      return assertNever(ability, 'continuousEffectsFor');
  }
}

export interface StaticRegistration {
  readonly effects: readonly ContinuousEffect[];
  /** The state's id counter after minting one id per registered effect. */
  readonly nextId: number;
}

/**
 * Every continuous effect a card's printed abilities register when it enters
 * the battlefield, plus the counter the caller must write back.
 *
 * The one caller that matters is `moveObject`, which is the single choke point
 * for a zone change; `scenario()` calls it too, because a position the builder
 * states must be a position the kernel could have reached (`scenario.ts`).
 */
export function staticEffectsFor(
  card: Card,
  source: ObjectId,
  nextId: number,
  chosenType?: string,
): StaticRegistration {
  if (card.abilities.length === 0) return { effects: [], nextId };
  const effects: ContinuousEffect[] = [];
  let counter = nextId;
  for (const ability of card.abilities) {
    const effect = continuousEffectsFor(ability, source, counter, chosenType);
    if (effect === null) continue;
    effects.push(effect);
    counter += 1;
  }
  return { effects, nextId: counter };
}

export function emblemStaticEffects(emblem: Emblem, timestamp: number): StaticRegistration {
  if (!('abilities' in emblem.spec)) return { effects: [], nextId: timestamp };
  const effects: ContinuousEffect[] = [];
  let counter = timestamp;
  for (const { modifications, ...subject } of emblem.spec.abilities) {
    const scope = staticFilterFor({ ...subject, modification: modifications[0]! }, emblem.id);
    const affects = { ...scope, controller: emblem.controller, controllerIsSource: false };
    for (const modification of modifications) {
      effects.push(
        effectForModification(modification, {
          id: continuousEffectId(counter),
          timestamp,
          sourceOid: emblem.id,
          duration: 'permanent',
          affects,
          enabledWhile: null,
        }),
      );
      counter += 1;
    }
  }
  return { effects, nextId: counter };
}

/** Effects a permanent registered on entry, dropped when it leaves. */
export function effectsRegisteredBy(
  effects: readonly ContinuousEffect[],
  source: ObjectId,
): readonly ContinuousEffect[] {
  return effects.filter(
    (effect) =>
      effect.sourceOid === source &&
      (effect.duration === 'whileOnBattlefield' ||
        effect.duration === 'whileAttached' ||
        effect.duration === 'whileSourceAndSubjectRemain' ||
        effect.duration === 'whileSourceRemainsTapped'),
  );
}

/**
 * Adds one battlefield permanent's static effects to a state.
 *
 * One owner rather than two call sites doing it themselves: `moveObject` is the
 * choke point every real zone change goes through, and `scenario()` writes
 * battlefield objects directly, so both must register the same records or a
 * scenario-built lord does nothing in exactly the tests written to prove
 * statics work. No controller lookup here any more — `staticFilterFor` sets
 * `controllerIsSource` instead of a fixed `PlayerId`, and `affectedByEffect`
 * resolves it live, so a scope's filter is correct however many times control
 * changes after this runs.
 */
export function registerStatics(state: GameState, oid: ObjectId): GameState {
  const object = lookupObject(state.objects, oid);
  if (object === undefined) return state;
  const registration = staticEffectsFor(copiableCardOf(object), oid, state.nextId, object.chosenCreatureType);
  if (registration.effects.length === 0) return state;
  const timestamp = object.battlefieldTimestamp;
  const effects =
    hasTransformBackFace(object.card) && timestamp !== undefined
      ? registration.effects.map((effect) => ({ ...effect, timestamp, registeredFaceStatic: true as const }))
      : registration.effects;
  return {
    ...state,
    continuous: [...state.continuous, ...effects],
    nextId: registration.nextId,
  };
}

export function refreshTransformStatics(state: GameState, oid: ObjectId): GameState {
  const object = lookupObject(state.objects, oid);
  if (object?.zone !== 'battlefield') return state;
  const timestamp = state.nextId;
  return registerStatics(
    {
      ...state,
      objects: withObjects(state.objects, { [oid]: { ...object, battlefieldTimestamp: timestamp } }),
      continuous: state.continuous.filter(
        (effect) => effect.sourceOid !== oid || !effect.registeredFaceStatic,
      ),
      nextId: timestamp + 1,
    },
    oid,
  );
}

/**
 * The printed ability at an index, or `undefined` when the index names none.
 *
 * A total lookup rather than an indexed read with a cast: the index arrives in
 * an `activateAbility` action, which is agent input, and `validateAction` has
 * to be able to say "there is no ability there" rather than crash on it. The
 * source may also have left the battlefield since the action was enumerated,
 * which is why the object lookup is the tolerant one.
 */
export function abilityAt(state: GameState, oid: ObjectId, index: number): Ability | undefined {
  const object = lookupObject(state.objects, oid);
  if (object === undefined) return undefined;
  return lastKnownCopiableCardOf(object).abilities[index];
}

/** The immutable ability incarnation retained by a stack entry. */
export function stackedAbilityAt(state: GameState, entry: StackEntry): Ability | undefined {
  const reference = entry.ability;
  if (reference === null) return undefined;
  if (entry.emblemTrigger !== undefined) return entry.emblemTrigger;
  return entry.sourceCard === undefined
    ? abilityAt(state, reference.sourceOid, reference.index)
    : entry.sourceCard.abilities[reference.index];
}

/** The player whose perspective governs a stack entry's target restrictions. */
export function stackEntryTargetingController(state: GameState, entry: StackEntry): PlayerId {
  const ability = stackedAbilityAt(state, entry);
  if (ability?.kind !== 'triggered' || ability.targetChooser !== 'triggeringPlayer') {
    return entry.controller;
  }
  const context = entry.triggerContext;
  if (context === null || !('triggeringPlayer' in context)) {
    throw new Error('a triggering-player target chooser has no retained player');
  }
  return context.triggeringPlayer;
}

/** The same lookup narrowed to the one kind a player can pay for (CR 602). */
export function activatedAbilityAt(
  state: GameState,
  oid: ObjectId,
  index: number,
): ActivatedAbility | undefined {
  const ability = abilityAt(state, oid, index);
  return ability?.kind === 'activated' ? ability : undefined;
}
