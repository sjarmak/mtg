/** Validation shared by every typed modification an Aura applies. */
import type { AuraModification, Card } from '../card';
import { canonicalJson } from '../canonical-json';
import type { Violation } from '../violations';
import { violation } from '../violations';
import { CREATURE_TYPES } from '../creature-types';
import { assertNever } from '../vocabulary';
import {
  checkGrantedActivatedAbility,
  checkGrantedCreatureTriggeredAbility,
  checkStaticModificationRecord,
  staticModificationIdentity,
} from './abilities';

const MIXED_HOST_AURAS: ReadonlySet<string> = new Set([
  'artifactOrCreature',
  'nonlandPermanent',
  'permanent',
  'creatureOrLand',
  'creatureOrVehicle',
]);

function auraModificationIdentity(modification: AuraModification): string {
  switch (modification.kind) {
    case 'statBonus':
    case 'grantKeyword':
    case 'statBonusPer':
      // Defers to the one owner of what a static modification *is* rather than
      // restating the answer here. `statBonusPer`'s identity is keyed by the
      // tally it counts, so an Aura granting a rate per Plains and a rate per
      // Swamp prints two clauses that stack, and one written twice is still one.
      return staticModificationIdentity(modification);
    case 'cantAttack':
    case 'cantAttackAuraControllerOrPlaneswalkers':
    case 'cantBlock':
    case 'cantBeBlocked':
    case 'grantLandwalk':
    case 'attacksEachCombatIfAble':
    case 'gainControl':
    case 'doesNotUntap':
    case 'cantActivateAbilities':
      return modification.kind;
    case 'addCreatureType':
      return `addCreatureType:${modification.subtype}`;
    case 'addSupertype':
      return `addSupertype:${modification.supertype}`;
    case 'setBaseCharacteristics':
      return `setBaseCharacteristics:${canonicalJson(modification)}`;
    case 'hostSubtypeBonusOrNoCombat':
      return `hostSubtypeBonusOrNoCombat:${modification.subtype}`;
    case 'cantBeBlockedExceptBySubtype':
      return `cantBeBlockedExceptBySubtype:${modification.subtype}`;
    case 'becomesCreature':
    case 'protectionFromEachColorKeepingAuras':
    case 'mustBeBlockedByAll':
    case 'setChosenBasicLandType':
    case 'everyBasicLandType':
    case 'setCreatureCharacteristics':
      return modification.kind;
    case 'becomesBasicLandType':
      return `becomesBasicLandType:${modification.landType}`;
    case 'setBasePt':
      return `setBasePt:${modification.power}/${modification.toughness}`;
    case 'definePt':
      return `definePt:${modification.countOf}:${modification.powerOffset}/${modification.toughnessOffset}`;
    case 'preventCombatDamage':
    case 'enchantedPlayerCreaturesAttackEachCombat':
      return modification.kind;
    case 'enchantedPlayerCreaturesStatBonus':
      return `enchantedPlayerCreaturesStatBonus:${modification.power}/${modification.toughness}`;
    case 'cantBeBlockedByMoreThanOne':
      return modification.kind;
    case 'cantBeBlockedWhileControlsSubtype':
      return `cantBeBlockedWhileControlsSubtype:${modification.subtype}`;
    case 'statBonusPerHostControllerGraveyard':
      return `statBonusPerHostControllerGraveyard:${modification.cardType}`;
    case 'cantAttackOrBlockAlone':
      return modification.kind;
    case 'blockOnlyCreaturesWithKeyword':
      return `blockOnlyCreaturesWithKeyword:${modification.keyword}`;
    case 'grantKeywordAbilities':
      return staticModificationIdentity(modification);
    case 'grantTriggeredAbility':
    case 'grantActivatedAbility':
      return `${modification.kind}:${canonicalJson(modification.ability)}`;
    case 'addColorsAndCreatureType':
      return `addColorsAndCreatureType:${modification.colors.join(',')}:${modification.subtype}`;
    case 'loseKeyword':
      return `loseKeyword:${modification.keyword}`;
    case 'grantKeywordIfHostControllerAlone':
      return `grantKeywordIfHostControllerAlone:${modification.keyword}`;
    case 'preventAllDamageByHost':
    case 'nontokenControlledCreaturesEnterAsCopyOfHost':
      return modification.kind;
    case 'grantAnnihilator':
      return `grantAnnihilator:${String(modification.count)}`;
    case 'grantDefender':
      return 'grantDefender';
    case 'enchantedPlayerCreaturesLoseAbilitiesAndBasePt':
    case 'cantAttackOrBlockUnlessPay':
    case 'activatedAbilitiesCostMore':
    case 'cantBeBlockedExceptByFlyingOrReach':
    case 'cantBlockCreaturesYouControl':
    case 'goaded':
    case 'preventAllCombatDamageToAndByHost':
    case 'hostEnchantmentConditional':
    case 'protectionFromChosenColorKeepingSelf':
    case 'statBonusPerHostColors':
    case 'statBonusPerAttachedToHost':
    case 'asLongAsHostIsCreature':
    case 'becomesColorlessForest':
    case 'becomesBasicLandTypes':
    case 'becomesDarksteelInsect':
    case 'enchantedCreaturesYouControlBonus':
    case 'hellbentStatBonus':
    case 'domainStatBonus':
    case 'redirectControllerDamageToHost':
    case 'loseAllAbilities':
    case 'assignCombatDamageByToughness':
    case 'assignCombatDamageAsThoughUnblocked':
    case 'conditionalUmbraOrPacifism':
    case 'protectionFromCreatures':
    case 'canBlockAnyNumber':
    case 'cantBeBlockedByFlying':
    case 'preventAllDamageToHost':
    case 'redirectHostDamageToHostController':
    case 'allCreatureTypes':
    case 'becomesEnchantmentOnly':
    case 'grantOutlawManaAbility':
    case 'cantBeTargetOfSpells':
    case 'statBonusPerCreaturesAndAurasYouControl':
    case 'blocksEachCombatIfAble':
    case 'sacrificeWhenTargeted':
      return modification.kind;
    case 'protectionFromColors':
      return `protectionFromColors:${modification.colors.join(',')}`;
    case 'conditionalHostBonusOrPenalty':
      return `conditionalHostBonusOrPenalty:${modification.condition}`;
    case 'runemarkKeyword':
      return `runemarkKeyword:${modification.colors.join(',')}:${modification.keyword}`;
    case 'runePermanentGrant':
      return `runePermanentGrant:${modification.keyword}`;
    case 'canBlockAdditional':
      return `canBlockAdditional:${String(modification.count)}`;
    case 'cantBeBlockedBySubtypes':
      return `cantBeBlockedBySubtypes:${modification.subtypes.join(',')}`;
    case 'cantBeBlockedExceptByArtifactOrColor':
      return `cantBeBlockedExceptByArtifactOrColor:${modification.color}`;
    case 'cantAttackUnlessPay':
      return `cantAttackUnlessPay:${String(modification.generic)}`;
    case 'setCreatureTypeOnly':
      return `setCreatureTypeOnly:${modification.subtype}`;
    case 'statBonusPerBoardCount':
      return `statBonusPerBoardCount:${modification.countKind}`;
    case 'setColor':
      return `setColor:${modification.color}`;
    case 'asLongAsHostIsCreatureLoseFlying':
      return `asLongAsHostIsCreatureLoseFlying:${String(modification.power)}:${String(modification.toughness)}`;
    default:
      return assertNever(modification, 'auraModificationIdentity');
  }
}

/** Applies static ranges and one identity rule across the complete Aura list. */
export function checkAura(card: Card): Violation[] {
  if (card.kind !== 'enchantment' || card.aura === undefined) return [];
  const at = 'aura.modifications';
  const found: Violation[] =
    card.aura.modifications.length === 0 &&
    card.abilities.length === 0 &&
    card.aura.untapsDuringEachOtherPlayersUntapStep !== true &&
    card.aura.umbraArmor !== true &&
    card.aura.doubleDamageToEnchantedPlayer !== true &&
    card.aura.enchantedPlayerOneSpellPerTurn !== true &&
    card.aura.enchantedPlayerCantActivateNonManaNonLoyalty !== true &&
    card.aura.doesNotUntapUnlessMonarch !== true
      ? [
          violation(
            'AURA_INVALID',
            at,
            'an Aura with no static modifications must carry at least one ability',
          ),
        ]
      : [];
  if (card.aura.untapsDuringEachOtherPlayersUntapStep === true) {
    if (card.aura.enchant !== 'land') {
      found.push(
        violation(
          'AURA_INVALID',
          'aura.untapsDuringEachOtherPlayersUntapStep',
          'the other-player untap permission is source-attested only for an enchanted land',
        ),
      );
    }
    if (card.aura.modifications.length > 0) {
      found.push(
        violation(
          'AURA_INVALID',
          'aura.modifications',
          'the other-player untap permission has no source-attested Forge composition with another Aura clause',
        ),
      );
    }
  }
  const firstSeen = new Map<string, number>();
  const activatedGrants = card.aura.modifications.filter(
    (modification) => modification.kind === 'grantActivatedAbility',
  );
  if (activatedGrants.length > 1) {
    found.push(
      violation(
        'AURA_INVALID',
        at,
        'an Aura may grant one activated ability; multiple AddAbility grants have no source-proven Forge composition',
      ),
    );
  }

  for (const [index, modification] of card.aura.modifications.entries()) {
    if (
      card.aura.enchant === 'land' &&
      modification.kind !== 'grantActivatedAbility' &&
      modification.kind !== 'setChosenBasicLandType' &&
      modification.kind !== 'everyBasicLandType' &&
      modification.kind !== 'becomesBasicLandType' &&
      modification.kind !== 'becomesBasicLandTypes' &&
      modification.kind !== 'becomesCreature' &&
      modification.kind !== 'gainControl' &&
      modification.kind !== 'grantOutlawManaAbility' &&
      modification.kind !== 'grantTriggeredAbility' &&
      modification.kind !== 'grantKeyword'
    ) {
      found.push(
        violation(
          'AURA_INVALID',
          `${at}[${index}]`,
          'a land Aura currently supports only a granted activated ability or basic land type change; creature characteristics and combat restrictions do not apply to a land host',
        ),
      );
    } else if (modification.kind === 'becomesBasicLandType' && card.aura.enchant !== 'land') {
      found.push(
        violation(
          'AURA_INVALID',
          `${at}[${index}]`,
          'becomesBasicLandType is legal only on an enchant land Aura',
        ),
      );
    } else if (card.aura.enchant === 'mountain' && modification.kind !== 'becomesCreature') {
      found.push(
        violation(
          'AURA_INVALID',
          `${at}[${index}]`,
          'a Mountain Aura currently supports only a becomesCreature animation modification',
        ),
      );
    } else if (card.aura.enchant === 'equipment' && modification.kind !== 'gainControl') {
      found.push(
        violation(
          'AURA_INVALID',
          `${at}[${index}]`,
          'an Equipment Aura currently supports only triggered abilities',
        ),
      );
    } else if (
      modification.kind === 'cantAttackAuraControllerOrPlaneswalkers' &&
      card.aura.enchant !== 'creature'
    ) {
      found.push(
        violation(
          'AURA_INVALID',
          `${at}[${index}]`,
          'this defender restriction has a source-proven Forge spelling only for enchant creature',
        ),
      );
    }
    if (
      MIXED_HOST_AURAS.has(card.aura.enchant) &&
      modification.kind === 'grantActivatedAbility' &&
      !modification.ability.effects.every((effect) => effect.kind === 'addMana')
    ) {
      found.push(
        violation(
          'AURA_INVALID',
          `${at}[${index}]`,
          'an activated-ability grant needs one fixed host kind; artifact-or-creature cannot validate source-relative creature effects for both hosts',
        ),
      );
    }
    if (
      modification.kind === 'statBonus' ||
      modification.kind === 'grantKeyword' ||
      modification.kind === 'statBonusPer' ||
      modification.kind === 'grantKeywordAbilities'
    ) {
      found.push(...checkStaticModificationRecord(modification, `${at}[${index}]`));
    }
    if (
      (modification.kind === 'addCreatureType' ||
        modification.kind === 'hostSubtypeBonusOrNoCombat' ||
        modification.kind === 'cantBeBlockedExceptBySubtype') &&
      !CREATURE_TYPES.includes(modification.subtype)
    ) {
      found.push(
        violation(
          'AURA_INVALID',
          `${at}[${index}].subtype`,
          `${modification.subtype} is not a creature type`,
        ),
      );
    }
    if (modification.kind === 'grantTriggeredAbility') {
      found.push(
        ...checkGrantedCreatureTriggeredAbility(card.colors, modification.ability, `${at}[${index}].ability`),
      );
    }
    if (modification.kind === 'grantActivatedAbility') {
      found.push(...checkGrantedActivatedAbility(card, modification.ability, `${at}[${index}].ability`));
    }
    const key = auraModificationIdentity(modification);
    const earlier = firstSeen.get(key);
    if (earlier === undefined) {
      firstSeen.set(key, index);
      continue;
    }
    found.push(
      violation(
        'DUPLICATE_MODIFICATION',
        `${at}[${index}]`,
        `this ${modification.kind} says what ${at}[${earlier}] already says; express the intent as one modification`,
      ),
    );
  }
  return found;
}
