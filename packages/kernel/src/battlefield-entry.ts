/** Choice collection and APNAP commit ordering for simultaneous battlefield entries. */
import { markRebuiltBattlefield } from './battlefield-summary';
import {
  COLORS,
  isAuraCard,
  mana,
  printedCardTypes,
  printedEntryReplacement,
  type Card,
  type BasicLandType,
  type Color,
  type EntryCharacteristicMode,
  type LandCard,
} from '@mtg/dsl';
import { isLegalAuraEntryHost } from './attach';
import { opponentOf, type ObjectId, type PlayerId } from './ids';
import { abilitiesOf, controllerOf, copiableValuesOf, hasCardType, isCreatureObject } from './layers';
import { staticPlayerRuleApplies } from './player-rules';
import { printedCardSubtypes } from './characteristics';
import type { ReplacementEffect } from './replacement-effects';
import {
  apnapOrder,
  copiableCardOf,
  NOTHING_TALLIED,
  type GameObject,
  type GameState,
  type EntryCounterKind,
  type PendingBattlefieldEntry,
  type PendingBattlefieldEntryBatch,
} from './state';
import type { Trace } from './trace';
import { withState } from './trace';
import { lookupObject } from './object-table';
import { devourAbilityOf, devourEligiblePermanents } from './families/pareto26d-commander-keywords';
import { satisfiesTargetFilter } from './target-filter';

export interface ResolvedEntryChoices {
  readonly modalLandFace?: LandCard;
  readonly copiedCard?: Card | null;
  readonly counterPermanent?: ObjectId;
  readonly chosenPlayer?: PlayerId;
  readonly chosenCardName?: string;
  readonly chosenCreatureType?: string;
  readonly chosenBasicLandType?: BasicLandType;
  readonly chosenColors?: readonly Color[];
  readonly characteristicsMode?: EntryCharacteristicMode;
  readonly auraHost?: ObjectId | null;
  readonly auraHostPlayer?: PlayerId;
  /** Present, including null, once an optional entry-counter choice is answered. */
  readonly optionalCounter?: { readonly counter: EntryCounterKind; readonly count: number } | null;
  /** CR 702.104: present once an opponent has decided whether to pay tribute on entry. */
  readonly tributePaid?: boolean;
  readonly tributeCounters?: number;
  /** Present once a pay-life-or-enter-tapped replacement has been answered. */
  readonly paidEntryLife?: boolean;
  readonly paidEntryLands?: boolean;
  /** Present once a reveal-subtype-or-enter-tapped replacement has been answered. */
  readonly revealedEntryCard?: boolean;
  /** CR 702.82a: present once Devour entry sacrifices have been chosen. */
  readonly devouredCount?: number;
  readonly devouredSubtypes?: readonly (readonly string[])[];
}

export type EntryChoiceRequest =
  | { readonly kind: 'copy'; readonly creatures: readonly ObjectId[] }
  | { readonly kind: 'counter'; readonly permanents: readonly ObjectId[] }
  | { readonly kind: 'characteristics'; readonly modes: readonly EntryCharacteristicMode[] }
  | {
      readonly kind: 'optionalCounter';
      readonly counter: EntryCounterKind;
      readonly count: number;
      readonly chooser?: PlayerId;
      readonly tribute?: true;
    }
  | { readonly kind: 'payLife'; readonly life: number }
  | { readonly kind: 'revealSubtype'; readonly subtype: string }
  | { readonly kind: 'landSacrifice' }
  | { readonly kind: 'player'; readonly opponentOnly?: true }
  | { readonly kind: 'cardName' }
  | { readonly kind: 'creatureType' }
  | { readonly kind: 'basicLandType' }
  | { readonly kind: 'colors'; readonly pairs: readonly (readonly [Color, Color])[] }
  | { readonly kind: 'aura'; readonly permanents: readonly ObjectId[] }
  | { readonly kind: 'auraUnavailable' }
  | {
      readonly kind: 'devour';
      readonly count: number | 'X';
      readonly quality?: 'artifact' | 'Food' | 'land';
      readonly candidates: readonly ObjectId[];
    };

export type CommitBattlefieldEntry = (
  trace: Trace,
  entry: PendingBattlefieldEntry,
  batch: PendingBattlefieldEntryBatch,
) => Trace;

function objectAt(state: GameState, oid: ObjectId): GameObject {
  const object = lookupObject(state.objects, oid);
  if (object === undefined) throw new Error(`unknown game object: ${oid}`);
  return object;
}

/** Materializes one replacement choice as layer-1 copiable card values. */
export function cardWithEntryCharacteristics(card: Card, mode: EntryCharacteristicMode): Card {
  if (card.kind !== 'creature') {
    throw new Error('cardWithEntryCharacteristics: only a creature can choose creature characteristics');
  }
  return {
    ...card,
    power: mode.power,
    toughness: mode.toughness,
    subtypes: [...new Set([...card.subtypes, ...(mode.addSubtypes ?? [])])],
    keywords: [...new Set([...card.keywords, ...(mode.addKeywords ?? [])])],
    keywordAbilities: [...(card.keywordAbilities ?? []), ...(mode.addKeywordAbilities ?? [])],
  };
}

export function cardWithCopyException(copied: Card, entering: Card, enteringObject?: GameObject): Card {
  const replacement = printedEntryReplacement(entering);
  if (
    replacement?.kind === 'entersAsCopyOfCreature' &&
    replacement.embalmCopyException === true &&
    enteringObject?.token === true
  ) {
    return {
      ...copied,
      ...(copied.kind !== 'land' ? { manaCost: mana({}) } : {}),
      colors: ['W'],
      subtypes: [...new Set([...copied.subtypes, 'Zombie'])],
    };
  }
  const except = replacement?.kind === 'entersAsCopyOfCreature' ? replacement.except : undefined;
  if (except === undefined) return copied;
  return {
    ...copied,
    ...(except.overridePowerToughness !== undefined && copied.kind === 'creature'
      ? {
          power: except.overridePowerToughness.power,
          toughness: except.overridePowerToughness.toughness,
        }
      : {}),
    ...(except.addArtifactType === true && copied.kind === 'creature' ? { artifact: true } : {}),
    subtypes: [...new Set([...copied.subtypes, ...(except.addSubtypes ?? [])])],
    abilities: [
      ...copied.abilities,
      ...(except.addTriggeredAbilities ?? []),
      ...(except.addActivatedAbilities ?? []),
    ],
  };
}

function copiedCardWasChosen(resolved: ResolvedEntryChoices): boolean {
  return Object.prototype.hasOwnProperty.call(resolved, 'copiedCard');
}

export function entryCardOf(object: GameObject, resolved: ResolvedEntryChoices): Card {
  const copied = resolved.copiedCard ?? resolved.modalLandFace ?? copiableCardOf(object);
  return resolved.characteristicsMode === undefined
    ? copied
    : cardWithEntryCharacteristics(copied, resolved.characteristicsMode);
}

/** Returns true when an external effect already forces `entry` to enter tapped regardless of life payment. */
export function isEntryForcedTapped(state: GameState, entry: PendingBattlefieldEntry): boolean {
  if (entry.tapped) return true;
  if (state.turn.permanentsEnterTappedThisTurn === true) return true;
  const obj = lookupObject(state.objects, entry.oid);
  if (obj === undefined) return false;
  const enteringCard = entry.copiedCard ?? entry.modalLandFace ?? copiableCardOf(obj);
  const gatesUntapped =
    enteringCard.subtypes.includes('Gate') &&
    state.battlefield.some((candidate) => {
      if (controllerOf(state, candidate) !== entry.controller) return false;
      const c = copiableCardOf(objectAt(state, candidate));
      return c.kind === 'land' && c.gatesEnterUntapped === true;
    });
  if (gatesUntapped) return false;
  const enteringTypes = printedCardTypes(enteringCard);
  if (
    enteringTypes.some((type) => type === 'artifact' || type === 'creature' || type === 'land') &&
    staticPlayerRuleApplies(state, entry.controller, 'artifactsCreaturesAndLandsOpponentsControlEnterTapped')
  ) {
    return true;
  }
  if (
    (enteringTypes.includes('artifact') || enteringTypes.includes('creature')) &&
    staticPlayerRuleApplies(state, entry.controller, 'artifactsAndCreaturesEnterTapped')
  ) {
    return true;
  }
  if (
    enteringTypes.includes('creature') &&
    (staticPlayerRuleApplies(state, entry.controller, 'creaturesEnterTapped') ||
      staticPlayerRuleApplies(state, entry.controller, 'creaturesOpponentsControlEnterTapped') ||
      state.battlefield.some((sourceOid) => {
        const sourceObj = lookupObject(state.objects, sourceOid);
        if (sourceObj === undefined || sourceObj.zone !== 'battlefield') return false;
        if (controllerOf(state, sourceOid) === entry.controller) return false;
        return abilitiesOf(state, sourceOid).some(
          (ability) =>
            ability.kind === 'static' && ability.modification.kind === 'opponentsCreaturesEnterTapped',
        );
      }))
  ) {
    return true;
  }
  return (
    enteringTypes.includes('artifact') &&
    staticPlayerRuleApplies(state, entry.controller, 'opponentArtifactsEnterTapped')
  );
}

/** The next as-entry decision, read without moving the object. */
export function entryChoiceFor(
  state: GameState,
  oid: ObjectId,
  controller: PlayerId,
  resolved: ResolvedEntryChoices,
): EntryChoiceRequest | null {
  const object = objectAt(state, oid);
  const face = resolved.modalLandFace ?? copiableCardOf(object);
  const entryReplacement = printedEntryReplacement(face);
  if (
    !copiedCardWasChosen(resolved) &&
    !object.token &&
    (face.kind === 'creature' || ('types' in face && Array.isArray(face.types)))
  ) {
    for (const candidate of state.battlefield) {
      const auraObj = lookupObject(state.objects, candidate);
      if (auraObj?.zone !== 'battlefield' || auraObj.attachedTo === undefined) continue;
      if (controllerOf(state, candidate) !== controller) continue;
      const auraCard = copiableValuesOf(state, candidate);
      if (
        auraCard.kind === 'enchantment' &&
        auraCard.aura?.modifications.some(
          (mod) => mod.kind === 'nontokenControlledCreaturesEnterAsCopyOfHost',
        )
      ) {
        const host = lookupObject(state.objects, auraObj.attachedTo);
        if (host?.zone === 'battlefield') {
          return { kind: 'copy', creatures: [host.oid] };
        }
      }
    }
  }
  if (!copiedCardWasChosen(resolved) && entryReplacement?.kind === 'entersAsCopyOfCreature') {
    const copyFilter = entryReplacement.filter;
    const copyController = entryReplacement.controller;
    const includeArtifacts =
      entryReplacement.artifactOrCreature === true || entryReplacement.artifactOnly === true;
    return {
      kind: 'copy',
      creatures: state.battlefield.filter(
        (candidate) =>
          (entryReplacement.enchantmentOnly === true
            ? hasCardType(state, candidate, 'enchantment')
            : entryReplacement.artifactOnly === true
              ? hasCardType(state, candidate, 'artifact')
              : (isCreatureObject(state, candidate) ||
                  (includeArtifacts && hasCardType(state, candidate, 'artifact'))) &&
                (entryReplacement.anyNonlandPermanent === true
                  ? !hasCardType(state, candidate, 'land')
                  : entryReplacement.artifactOrCreature === true
                    ? isCreatureObject(state, candidate) || hasCardType(state, candidate, 'artifact')
                    : isCreatureObject(state, candidate))) &&
          (copyController === undefined ||
            (copyController === 'you'
              ? controllerOf(state, candidate) === controller
              : controllerOf(state, candidate) !== controller)) &&
          (copyFilter === undefined || satisfiesTargetFilter(state, candidate, copyFilter)),
      ),
    };
  }
  const current = printedEntryReplacement(resolved.copiedCard ?? face);
  if (resolved.paidEntryLife === undefined && current?.kind === 'payLifeOrEntersTapped') {
    return { kind: 'payLife', life: current.life };
  }
  if (resolved.revealedEntryCard === undefined && current?.kind === 'entersTappedUnlessRevealFromHand') {
    if (
      current.orControlsSubtype === true &&
      state.battlefield.some(
        (candidate) =>
          controllerOf(state, candidate) === controller &&
          printedCardSubtypes(lookupObject(state.objects, candidate)?.card ?? face, true).includes(
            current.subtype,
          ),
      )
    ) {
      return null;
    }
    const hasMatch = state.players[controller].hand.some((cardOid) => {
      const candidate = lookupObject(state.objects, cardOid);
      if (candidate === undefined) return false;
      const subtypes = printedCardSubtypes(candidate.card, true);
      return (
        subtypes.includes(current.subtype) ||
        (current.secondSubtype !== undefined && subtypes.includes(current.secondSubtype))
      );
    });
    const label =
      current.secondSubtype === undefined
        ? current.subtype
        : `${current.subtype} or ${current.secondSubtype}`;
    return hasMatch ? { kind: 'revealSubtype', subtype: label } : null;
  }
  if (resolved.paidEntryLands === undefined && current?.kind === 'sacrificeTwoUntappedLandsOrGraveyard') {
    return { kind: 'landSacrifice' };
  }
  if (resolved.characteristicsMode === undefined && current?.kind === 'entersAsCharacteristicChoice') {
    return { kind: 'characteristics', modes: current.modes };
  }
  if (resolved.counterPermanent === undefined && current?.kind === 'putCounterOnControlledPermanent') {
    const permanents = state.battlefield.filter(
      (candidate) =>
        controllerOf(state, candidate) === controller && hasCardType(state, candidate, current.permanentType),
    );
    return permanents.length === 0 ? null : { kind: 'counter', permanents };
  }
  if (resolved.chosenPlayer === undefined && current?.kind === 'choosePlayer') {
    return {
      kind: 'player',
      ...(current.opponentOnly === true ? { opponentOnly: true as const } : {}),
    };
  }
  if (
    resolved.chosenCardName === undefined &&
    (current?.kind === 'chooseCardName' || current?.kind === 'revealOpponentHandChooseNonlandName')
  ) {
    return { kind: 'cardName' };
  }
  if (
    resolved.chosenCreatureType === undefined &&
    (current?.kind === 'chooseCreatureType' || current?.kind === 'chooseSubtypeFromList')
  ) {
    return { kind: 'creatureType' };
  }
  if (
    resolved.chosenColors === undefined &&
    (current?.kind === 'entersTappedChooseColor' ||
      (current?.kind === 'entersTappedUnlessRevealFromHand' && current.chooseColor === true))
  ) {
    const exceptColor = current.kind === 'entersTappedChooseColor' ? current.exceptColor : undefined;
    const allowed = COLORS.filter((color) => color !== exceptColor);
    return {
      kind: 'colors',
      pairs: allowed.map((color) => [color, color] as const),
    };
  }
  if (resolved.chosenColors === undefined && current?.kind === 'chooseColor') {
    return {
      kind: 'colors',
      pairs: COLORS.map((color) => [color, color] as const),
    };
  }
  if (resolved.chosenColors === undefined && current?.kind === 'chooseTwoColors') {
    return {
      kind: 'colors',
      pairs: COLORS.flatMap((left, index) => COLORS.slice(index + 1).map((right) => [left, right] as const)),
    };
  }
  const entryCard = entryCardOf(object, resolved);
  if (
    resolved.chosenColors === undefined &&
    (current?.kind === 'chooseColor' ||
      (isAuraCard(entryCard) && entryCard.aura.asEntersChooseColor === true))
  ) {
    return {
      kind: 'colors',
      pairs: COLORS.map((color) => [color, color] as const),
    };
  }
  if (
    resolved.chosenBasicLandType === undefined &&
    ((isAuraCard(entryCard) && entryCard.aura.asEntersChooseBasicLandType === true) ||
      current?.kind === 'chooseBasicLandTypeAndPayLifeOrEntersTapped' ||
      current?.kind === 'entersTappedUnlessAndChooseBasicLandType')
  ) {
    return { kind: 'basicLandType' };
  }
  if (
    resolved.optionalCounter === undefined &&
    entryCard.keywordAbilities?.some((ability) => ability.kind === 'unleash') === true
  ) {
    return { kind: 'optionalCounter', counter: 'plusOnePlusOne', count: 1 };
  }
  const tribute = entryCard.keywordAbilities?.find((ability) => ability.kind === 'tribute');
  if (resolved.tributePaid === undefined && tribute !== undefined) {
    return {
      kind: 'optionalCounter',
      counter: 'plusOnePlusOne',
      count: tribute.count,
      chooser: opponentOf(controller),
      tribute: true,
    };
  }
  const devour = devourAbilityOf(entryCard);
  if (resolved.devouredCount === undefined && devour !== undefined) {
    const candidates = devourEligiblePermanents(state, controller, oid, devour.quality);
    if (candidates.length > 0) {
      return {
        kind: 'devour',
        count: devour.count,
        ...(devour.quality === undefined ? {} : { quality: devour.quality }),
        candidates,
      };
    }
  }
  if (resolved.auraHost === undefined && isAuraCard(entryCard)) {
    if (entryCard.aura.enchant === 'player' || entryCard.aura.enchant === 'opponent') {
      return resolved.auraHostPlayer === undefined ? { kind: 'auraUnavailable' } : null;
    }
    const permanents = state.battlefield.filter((host) =>
      isLegalAuraEntryHost(state, entryCard, host, controller),
    );
    return permanents.length === 0 ? { kind: 'auraUnavailable' } : { kind: 'aura', permanents };
  }
  return null;
}

export function awaitEntryChoice(
  trace: Trace,
  item: PendingBattlefieldEntry,
  choice: Exclude<EntryChoiceRequest, { readonly kind: 'auraUnavailable' }>,
): Trace {
  const common = {
    player: item.controller,
    oid: item.oid,
    controller: item.controller,
    tapped: item.tapped,
  } as const;
  const waiting = {
    ...trace.state.turn,
    priority: null,
    awaitingPlayer: item.controller,
  };
  switch (choice.kind) {
    case 'copy':
      return withState(trace, {
        ...trace.state,
        turn: { ...waiting, awaiting: 'entryCopy' },
        pendingEntryCopy: { ...common, creatures: choice.creatures },
      });
    case 'counter':
      return withState(trace, {
        ...trace.state,
        turn: { ...waiting, awaiting: 'entryCounter' },
        pendingEntryCounterChoice: {
          ...common,
          permanents: choice.permanents,
          copiedCard: item.copiedCard ?? null,
        },
      });
    case 'characteristics':
      return withState(trace, {
        ...trace.state,
        turn: { ...waiting, awaiting: 'entryCharacteristics' },
        pendingEntryCharacteristicsChoice: {
          ...common,
          modes: choice.modes,
          copiedCard: item.copiedCard ?? null,
        },
      });
    case 'optionalCounter': {
      const chooser = choice.chooser ?? item.controller;
      return withState(trace, {
        ...trace.state,
        turn: { ...waiting, awaiting: 'entryOptionalCounter', awaitingPlayer: chooser },
        pendingEntryOptionalCounterChoice: {
          player: chooser,
          entry: item,
          counter: choice.counter,
          count: choice.count,
          ...(choice.tribute === true ? { tribute: true as const } : {}),
        },
      });
    }
    case 'payLife':
      return withState(trace, {
        ...trace.state,
        turn: { ...waiting, awaiting: 'entryPayLife' },
        pendingEntryPayLifeChoice: {
          player: item.controller,
          entry: item,
          life: choice.life,
          ...(isEntryForcedTapped(trace.state, item) ? { forcedTapped: true as const } : {}),
        },
      });
    case 'revealSubtype':
      return withState(trace, {
        ...trace.state,
        turn: { ...waiting, awaiting: 'entryRevealSubtype' },
        pendingEntryRevealSubtypeChoice: {
          player: item.controller,
          entry: item,
          subtype: choice.subtype,
        },
      });
    case 'landSacrifice':
      return withState(trace, {
        ...trace.state,
        turn: { ...waiting, awaiting: 'entryLandSacrifice' },
        pendingEntryLandSacrificeChoice: { player: item.controller, entry: item },
      });
    case 'devour':
      return withState(trace, {
        ...trace.state,
        turn: { ...waiting, awaiting: 'resolutionChoice', awaitingPlayer: item.controller },
        pendingResolutionChoice: {
          sourceOid: item.oid,
          controller: item.controller,
          remaining: [],
          x: null,
          objectToGraveyard: null,
          tally: NOTHING_TALLIED,
          deferredTriggers: [],
          player: item.controller,
          prompt: 'Devour: choose a permanent to sacrifice or finish',
          options: ['done', ...choice.candidates.map((id) => `sac:${id}`)],
          payload: {
            kind: 'devourEntry',
            entry: item,
            count: choice.count,
            ...(choice.quality === undefined ? {} : { quality: choice.quality }),
            sacrificedCount: 0,
            sacrificedSubtypes: [],
          },
        },
      });
    case 'player':
      return withState(trace, {
        ...trace.state,
        turn: { ...waiting, awaiting: 'entryPlayer' },
        pendingEntryPlayerChoice: {
          ...common,
          copiedCard: item.copiedCard ?? null,
          ...(choice.opponentOnly === true ? { opponentOnly: true as const } : {}),
        },
      });
    case 'creatureType':
      return withState(trace, {
        ...trace.state,
        turn: { ...waiting, awaiting: 'entryCreatureType' },
        pendingEntryCreatureTypeChoice: {
          ...common,
          copiedCard: item.copiedCard ?? null,
        },
      });
    case 'basicLandType':
      return withState(trace, {
        ...trace.state,
        turn: { ...waiting, awaiting: 'entryBasicLandType' },
        pendingEntryBasicLandTypeChoice: {
          ...common,
          copiedCard: item.copiedCard ?? null,
          ...(item.auraHost === undefined ? {} : { auraHost: item.auraHost }),
        },
      });
    case 'cardName':
      return withState(trace, {
        ...trace.state,
        turn: { ...waiting, awaiting: 'cardName' },
        pendingEntryCardNameChoice: {
          ...common,
          copiedCard: item.copiedCard ?? null,
        },
      });
    case 'colors':
      return withState(trace, {
        ...trace.state,
        turn: { ...waiting, awaiting: 'entryColors' },
        pendingEntryColorsChoice: {
          ...common,
          copiedCard: item.copiedCard ?? null,
          ...(item.auraHost === undefined ? {} : { auraHost: item.auraHost }),
          pairs: choice.pairs,
        },
      });
    case 'aura':
      return withState(trace, {
        ...trace.state,
        turn: { ...waiting, awaiting: 'entryAura' },
        pendingEntryAuraChoice: {
          player: item.controller,
          entry: item,
          permanents: choice.permanents,
        },
      });
  }
}

/** A view in which none of this simultaneous cohort has entered yet. */
export function entryBatchEvaluationState(state: GameState, batch: PendingBattlefieldEntryBatch): GameState {
  const baselineContinuous = new Set(batch.baselineContinuousIds);
  const baselineReplacements = new Set(batch.baselineReplacementIds);
  return markRebuiltBattlefield({
    ...state,
    battlefield: batch.baselineBattlefield.filter(
      (oid) => lookupObject(state.objects, oid)?.zone === 'battlefield',
    ),
    continuous: state.continuous.filter((effect) => baselineContinuous.has(effect.id)),
    replacements: state.replacements.filter((effect) => baselineReplacements.has(effect.id)),
  });
}

/** Keeps batch-created records while carrying consumed baseline replacements forward. */
export function mergeEntryBatchReplacements(
  state: GameState,
  evaluated: readonly ReplacementEffect[],
  batch: PendingBattlefieldEntryBatch,
): readonly ReplacementEffect[] {
  const baseline = new Set(batch.baselineReplacementIds);
  return [...evaluated, ...state.replacements.filter((effect) => !baseline.has(effect.id))];
}

/** Gives every cohort-entry trigger the one post-event state CR 603.2 observes. */
export function bindEntryBatchEventsToFinalState(
  trace: Trace,
  from: number,
  cohort: readonly ObjectId[],
): Trace {
  if (trace.eventStates === undefined) return trace;
  const cohortIds = new Set(cohort);
  return {
    ...trace,
    eventStates: trace.eventStates.map((state, index) => {
      if (index < from) return state;
      const event = trace.events[index];
      return event?.type === 'permanentEntered' && cohortIds.has(event.oid) ? trace.state : state;
    }),
  };
}

export function startBattlefieldEntryBatch(
  trace: Trace,
  remaining: readonly PendingBattlefieldEntry[],
  commit: CommitBattlefieldEntry,
): Trace {
  if (remaining.length === 0) return trace;
  const apnapRemaining = apnapOrder(trace.state).flatMap((player) =>
    remaining.filter((entry) => entry.controller === player),
  );
  const batch: PendingBattlefieldEntryBatch = {
    baselineBattlefield: trace.state.battlefield,
    baselineContinuousIds: trace.state.continuous.map((effect) => effect.id),
    baselineReplacementIds: trace.state.replacements.map((effect) => effect.id),
    cohort: apnapRemaining.map((item) => item.oid),
    prepared: [],
    remaining: apnapRemaining,
  };
  return continueBattlefieldEntryBatch(
    withState(trace, { ...trace.state, pendingBattlefieldEntryBatch: batch }),
    commit,
  );
}

export function continueBattlefieldEntryBatch(trace: Trace, commit: CommitBattlefieldEntry): Trace {
  let current = trace;
  for (;;) {
    const batch = current.state.pendingBattlefieldEntryBatch;
    if (batch === undefined) throw new Error('continueBattlefieldEntryBatch: no batch is pending');
    const item = batch.remaining[0];
    if (item !== undefined) {
      const choice = entryChoiceFor(current.state, item.oid, item.controller, item);
      if (choice?.kind === 'auraUnavailable') {
        current = withState(current, {
          ...current.state,
          pendingBattlefieldEntryBatch: {
            ...batch,
            remaining: [{ ...item, auraHost: null }, ...batch.remaining.slice(1)],
          },
        });
        continue;
      }
      if (choice !== null) return awaitEntryChoice(current, item, choice);
      current = withState(current, {
        ...current.state,
        pendingBattlefieldEntryBatch: {
          ...batch,
          prepared: [...batch.prepared, item],
          remaining: batch.remaining.slice(1),
        },
      });
      continue;
    }

    if (batch.timestampGroups === undefined) {
      const timestampGroups = apnapOrder(current.state).map((player) => ({
        player,
        chosen: [],
        remaining: batch.prepared
          .filter(
            (entry) =>
              entry.auraHost !== null && entry.paidEntryLands !== false && entry.controller === player,
          )
          .map((entry) => entry.oid),
      }));
      current = withState(current, {
        ...current.state,
        pendingBattlefieldEntryBatch: { ...batch, timestampGroups },
      });
      continue;
    }

    const normalizedGroups = batch.timestampGroups.map((group) =>
      group.remaining.length === 1
        ? { ...group, chosen: [...group.chosen, group.remaining[0]!], remaining: [] }
        : group,
    );
    const ordering = normalizedGroups.find((group) => group.remaining.length > 1);
    if (ordering !== undefined) {
      return withState(current, {
        ...current.state,
        turn: {
          ...current.state.turn,
          priority: null,
          awaiting: 'entryTimestampOrder',
          awaitingPlayer: ordering.player,
        },
        pendingBattlefieldEntryBatch: { ...batch, timestampGroups: normalizedGroups },
      });
    }

    const { pendingBattlefieldEntryBatch: _completed, ...withoutBatch } = current.state;
    current = withState(current, {
      ...withoutBatch,
      turn: { ...withoutBatch.turn, awaiting: null, awaitingPlayer: null },
    });
    const eventStart = current.events.length;
    const byOid = new Map(batch.prepared.map((entry) => [entry.oid, entry]));
    for (const failed of batch.prepared.filter((entry) => entry.paidEntryLands === false)) {
      current = commit(current, failed, batch);
    }
    for (const oid of normalizedGroups.flatMap((group) => group.chosen)) {
      const prepared = byOid.get(oid);
      if (prepared === undefined) throw new Error(`continueBattlefieldEntryBatch: missing ${oid}`);
      current = commit(current, prepared, batch);
    }
    return bindEntryBatchEventsToFinalState(
      current,
      eventStart,
      batch.prepared.map((entry) => entry.oid),
    );
  }
}

export function answerBattlefieldEntryBatch(
  trace: Trace,
  oid: ObjectId,
  resolved: ResolvedEntryChoices,
  commit: CommitBattlefieldEntry,
): Trace {
  const batch = trace.state.pendingBattlefieldEntryBatch;
  if (batch === undefined) throw new Error('answerBattlefieldEntryBatch: no batch is pending');
  const current = batch.remaining[0];
  if (current?.oid !== oid) throw new Error(`answerBattlefieldEntryBatch: ${oid} is not the current entry`);
  return continueBattlefieldEntryBatch(
    withState(trace, {
      ...trace.state,
      pendingBattlefieldEntryBatch: {
        ...batch,
        remaining: [{ ...current, ...resolved }, ...batch.remaining.slice(1)],
      },
    }),
    commit,
  );
}

/** Banks one next-earliest object in the active CR 613.7m controller group. */
export function answerEntryTimestampNext(trace: Trace, oid: ObjectId, commit: CommitBattlefieldEntry): Trace {
  const batch = trace.state.pendingBattlefieldEntryBatch;
  const groups = batch?.timestampGroups;
  if (batch === undefined || groups === undefined) {
    throw new Error('answerEntryTimestampNext: no entry timestamp order is pending');
  }
  const index = groups.findIndex((group) => group.remaining.length > 1);
  const group = groups[index];
  if (group === undefined || !group.remaining.includes(oid)) {
    throw new Error(`answerEntryTimestampNext: ${oid} is not available`);
  }
  const updated = {
    ...group,
    chosen: [...group.chosen, oid],
    remaining: group.remaining.filter((candidate) => candidate !== oid),
  };
  return continueBattlefieldEntryBatch(
    withState(trace, {
      ...trace.state,
      turn: { ...trace.state.turn, awaiting: null, awaitingPlayer: null },
      pendingBattlefieldEntryBatch: {
        ...batch,
        timestampGroups: groups.map((candidate, position) => (position === index ? updated : candidate)),
      },
    }),
    commit,
  );
}
