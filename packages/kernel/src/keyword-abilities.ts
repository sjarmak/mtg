import { assertNever, type Color, type KeywordAbility, type TargetingRestriction } from '@mtg/dsl';
import { opponentsHexproofIgnoredBy } from './game-rules';
import type { ObjectId, PlayerId } from './ids';
import { characteristicsOf, controllerOf, keywordAbilitiesOf } from './layers';
import { staticPlayerRuleApplies, staticPlayerRuleInstances } from './player-rules';
import { rulesSourceQualities, type RulesSource } from './rules-source';
import { lookupObject } from './object-table';
import type { GameState } from './state';

export type ProtectionSource = RulesSource;

/** Whether an effect controlled by `sourceController` may target `target`. */
export function canPlayerBeTargetedBy(
  state: GameState,
  target: PlayerId,
  sourceController: PlayerId,
  source?: ProtectionSource,
): boolean {
  if (source !== undefined && isPlayerProtectedFrom(state, target, source)) return false;
  return (
    target === sourceController ||
    (!staticPlayerRuleApplies(state, target, 'hasHexproof') &&
      state.turn.hexproofPlayersThisTurn?.includes(target) !== true)
  );
}

/** CR 702.16j: whether a granted protection from a color shields `player` from `source`. */
export function isPlayerProtectedFrom(state: GameState, player: PlayerId, source: ProtectionSource): boolean {
  if (state.teferisProtectionUntilNextTurn?.includes(player) === true) return true;
  const qualities = rulesSourceQualities(state, source);
  if (qualities === null) return false;
  if (
    staticPlayerRuleInstances(
      state,
      player,
      'youAndCreaturesYouControlHaveProtectionFromChosenCardType',
    ).some((instance) => {
      const chosen = lookupObject(state.objects, instance.sourceOid)?.chosenCardType;
      return chosen !== undefined && qualities.cardTypes.includes(chosen);
    })
  ) {
    return true;
  }
  return state.turnPlayerRules.some(
    (rule) =>
      rule.rule === 'playerProtectionFromColor' &&
      rule.player === player &&
      qualities.colors.includes(rule.color),
  );
}

function sourceRestrictionDenies(
  restriction: TargetingRestriction,
  sourceKind: 'spell' | 'ability' | 'permanent' | undefined,
  sourceColors: readonly Color[],
  sourceController: PlayerId,
  targetController: PlayerId,
  fromOpponent: boolean,
): boolean {
  switch (restriction.kind) {
    case 'sourceLacksColor':
      return !sourceColors.includes(restriction.color);
    case 'sourceMatchesColorsAndOpponentController':
      return (
        sourceKind === 'spell' &&
        sourceController !== targetController &&
        restriction.colors.some((color) => sourceColors.includes(color))
      );
    case 'opponentsAbilities':
      return fromOpponent && sourceKind === 'ability';
    default:
      return assertNever(restriction, 'sourceRestrictionDenies');
  }
}

export function isProtectedFrom(state: GameState, protectedOid: ObjectId, source: ProtectionSource): boolean {
  const qualities = rulesSourceQualities(state, source);
  if (qualities === null) return false;
  const nonSubtype = characteristicsOf(state, protectedOid).protectionFromNonSubtypeCreatures;
  if (
    nonSubtype !== undefined &&
    nonSubtype.length > 0 &&
    qualities.cardTypes.includes('creature') &&
    nonSubtype.some((subtype) => !qualities.subtypes.includes(subtype))
  ) {
    return true;
  }
  const protectedController = controllerOf(state, protectedOid);
  if (
    characteristicsOf(state, protectedOid).cardTypes.includes('creature') &&
    staticPlayerRuleInstances(
      state,
      protectedController,
      'youAndCreaturesYouControlHaveProtectionFromChosenCardType',
    ).some((instance) => {
      const chosen = lookupObject(state.objects, instance.sourceOid)?.chosenCardType;
      return chosen !== undefined && qualities.cardTypes.includes(chosen);
    })
  ) {
    return true;
  }
  return keywordAbilitiesOf(state, protectedOid).some((ability) => {
    if (ability.kind !== 'protection') return false;
    switch (ability.quality.kind) {
      case 'color':
        return qualities.colors.includes(ability.quality.color);
      case 'subtype':
        return qualities.subtypes.includes(ability.quality.subtype);
      case 'chosenCreatureType':
        return false;
      case 'coloredSpells':
        return qualities.colors.length > 0 && qualities.kind === 'spell';
      case 'multicolored':
        return qualities.colors.length >= 2;
      case 'monocolored':
        return qualities.colors.length === 1;
      case 'colorless':
        return qualities.colors.length === 0;
      case 'cardType':
        return qualities.cardTypes.includes(ability.quality.cardType);
      case 'everything':
        return true;
    }
  });
}

export function canBeTargetedBy(
  state: GameState,
  targetOid: ObjectId,
  source: ProtectionSource,
  chooser: PlayerId,
): boolean {
  const current = characteristicsOf(state, targetOid);
  const abilities: readonly KeywordAbility[] = current.keywordAbilities;
  if (abilities.some((ability) => ability.kind === 'shroud')) return false;
  const targetController = controllerOf(state, targetOid);
  const fromOpponent = targetController !== chooser;
  if (
    abilities.some((ability) => ability.kind === 'hexproof') &&
    fromOpponent &&
    !(current.cardTypes.includes('creature') && opponentsHexproofIgnoredBy(state, chooser))
  ) {
    return false;
  }
  if (
    current.cardTypes.includes('planeswalker') &&
    fromOpponent &&
    staticPlayerRuleApplies(state, targetController, 'planeswalkersYouControlHaveHexproof')
  ) {
    return false;
  }
  const targetIncarnation = lookupObject(state.objects, targetOid)?.incarnation ?? 0;
  if (
    (state.turn.opponentHexproofUntilEndOfTurn ?? []).some(
      (shield) =>
        shield.oid === targetOid &&
        shield.incarnation === targetIncarnation &&
        shield.protectedFromPlayer === chooser,
    )
  ) {
    return false;
  }
  const qualities = rulesSourceQualities(state, source);
  if (
    qualities !== null &&
    fromOpponent &&
    abilities.some(
      (ability) =>
        ability.kind === 'hexproofFrom' &&
        (ability.color === 'eachColor'
          ? qualities.colors.length > 0
          : qualities.colors.includes(ability.color)),
    )
  ) {
    return false;
  }
  if (
    qualities !== null &&
    current.targetingRestrictions.some((restriction) =>
      sourceRestrictionDenies(
        restriction,
        qualities.kind,
        qualities.colors,
        chooser,
        controllerOf(state, targetOid),
        fromOpponent,
      ),
    )
  ) {
    return false;
  }
  if (
    qualities !== null &&
    qualities.kind === 'spell' &&
    state.turnPlayerRules.some(
      (rule) =>
        rule.rule === 'creaturesCantBeTargetedBySpellColors' &&
        rule.player === controllerOf(state, targetOid) &&
        current.cardTypes.includes('creature') &&
        qualities.colors.some((color) => rule.colors.includes(color)),
    )
  ) {
    return false;
  }
  return !isProtectedFrom(state, targetOid, source);
}
