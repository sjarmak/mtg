import { FAMILY_FORGE_FIELDS } from './families';

export type ForgeEffectShape = Readonly<Record<string, string>>;

export const FORGE_EFFECT_FIELDS: Readonly<Record<string, ForgeEffectShape>> = {
  ...FAMILY_FORGE_FIELDS,
  addMana: {
    '': 'amount distribution kind produces spendRestriction spentRider',
    amount:
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'amount.among': 'cardTypes keywordAbilities names subtypes',
    'amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
  },
  addSubtype: {
    '': 'kind subtype target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  animateLandWhileSourceOnBattlefield: {
    '': 'colors kind power subtypes target toughness',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  animateSourceUntilEndOfTurn: {
    '': 'colors keywords kind power printedDurationFirst printedReminder sourceLand subtypes target toughness',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  attacksThisTurnIfAble: {
    '': 'kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  attacksYouThisTurnIfAble: {
    '': 'kind printedOpponentControls target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  blocksThisTurnIfAble: {
    '': 'kind scope scopeFilter target',
    scopeFilter:
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  cantBeRegeneratedThisTurn: {
    '': 'kind onlyIfDealtDamage target',
    target: 'kind',
  },
  cantBeBlockedThisTurn: {
    '': 'allCreatures by byMaxPower kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  cantBlockThisTurn: {
    '': 'alsoCantAttack kind scope scopeFilter target',
    scopeFilter:
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  cantCastSpellsThisTurn: {
    '': 'kind players',
  },
  castSorceriesAsThoughFlashUntilYourNextTurn: {
    '': 'kind',
  },
  changeSpellTargets: {
    '': 'kind spellFilter',
    spellFilter:
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
  },
  changeTargetToSelf: {
    '': 'kind',
  },
  extraLandPlayThisTurn: {
    '': 'count kind',
  },
  chooseBlockersThisCombat: {
    '': 'kind',
  },
  chooseDiscard: {
    '': 'count filter kind target',
    filter:
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'filter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  chooseFromBattlefield: {
    '': 'destination excludeSource filter kind surveilIfAnotherDesertReturned',
    filter:
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
  },
  chooseFromGraveyard: {
    '': 'alsoBecomes control destination filter kind whose',
    alsoBecomes: 'colors subtypes',
    filter:
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'filter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
  },
  chooseFromHand: {
    '': 'cardKind entersTapped kind',
  },
  chooseUpToSevenPermanentsFromHand: {
    '': 'kind',
  },
  copyNextInstantOrSorceryThisTurn: {
    '': 'kind',
  },
  copySpell: {
    '': 'kind spellFilter spellSelection',
    spellFilter:
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
  },
  counterSpell: {
    '': 'controllerLosesLife controllerMills createTreasuresEqualToManaValue dealDamageToControllerEqualToSpellPower destination kind onlyIfControllerPoisoned printedTreasureReminder spellFilter unlessCost',
    spellFilter:
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    unlessCost: 'B G R U W generic hasX hybrid kind xSymbols',
  },
  createEmblem: {
    '': 'emblem kind',
    emblem: 'beginCombatArtifactAnimation grantsManaAbility name',
    'emblem.grantsManaAbility': 'amount filter produces',
    'emblem.grantsManaAbility.filter': 'cardTypes subtypes',
  },
  createToken: {
    '': 'count kind onlyIf printedReminder target token',
    onlyIf: 'abilityWord condition',
    'onlyIf.condition': 'kind',
    count:
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'count.among': 'cardTypes keywordAbilities names subtypes',
    'count.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    token:
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywordAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'token.abilities[]': 'condition cost effects kind modification optional scope subtype',
    'token.abilities[].cost':
      'discard discardFilter discardHand discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana millSelf payEnergy payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'token.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'token.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'token.abilities[].cost.discardMatching': 'count filter relation',
    'token.abilities[].cost.mana': 'B G R U W generic hasX hybrid xSymbols',
    'token.abilities[].cost.removeCounter': 'count counter',
    'token.abilities[].cost.sacrificeMatching': 'count excludeSource filter nontoken',
    'token.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].cost.sacrificeOther': 'count subtype',
    'token.abilities[].cost.tapMatching': 'count filter',
    'token.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target token toughness',
    'token.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'token.abilities[].effects[].amount.among': 'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'token.abilities[].effects[].count': 'among counters excludeSource filter kind subtype whose',
    'token.abilities[].effects[].count.among': 'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].count.filter': 'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].power': 'among counters excludeSource filter kind subtype whose',
    'token.abilities[].effects[].power.among': 'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].power.filter': 'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'token.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].effects[].target.restriction': 'counter keyword kind power printedThatHas toughness',
    'token.abilities[].effects[].token':
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'token.abilities[].effects[].token.abilities[]':
      'condition cost effects kind modification optional scope subtype',
    'token.abilities[].effects[].token.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'token.abilities[].effects[].token.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'token.abilities[].effects[].token.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'token.abilities[].effects[].token.abilities[].cost.discardMatching': 'count filter relation',
    'token.abilities[].effects[].token.abilities[].cost.mana': 'B G R U W generic hasX hybrid xSymbols',
    'token.abilities[].effects[].token.abilities[].cost.removeCounter': 'count counter',
    'token.abilities[].effects[].token.abilities[].cost.sacrificeMatching':
      'count excludeSource filter nontoken',
    'token.abilities[].effects[].token.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].effects[].token.abilities[].cost.sacrificeOther': 'count subtype',
    'token.abilities[].effects[].token.abilities[].cost.tapMatching': 'count filter',
    'token.abilities[].effects[].token.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].effects[].token.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'token.abilities[].effects[].token.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'token.abilities[].effects[].token.abilities[].effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].token.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'token.abilities[].effects[].token.abilities[].effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'token.abilities[].effects[].token.abilities[].effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].token.abilities[].effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].token.abilities[].effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'token.abilities[].effects[].token.abilities[].effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].token.abilities[].effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].token.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].effects[].token.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].effects[].token.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'token.abilities[].effects[].token.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].effects[].token.abilities[].effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'token.abilities[].effects[].token.abilities[].effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'token.abilities[].effects[].token.abilities[].effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].token.abilities[].effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].token.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'token.abilities[].effects[].token.abilities[].modification.ability': 'condition effects kind optional',
    'token.abilities[].effects[].token.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'token.abilities[].effects[].token.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'token.abilities[].effects[].token.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].token.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'token.abilities[].effects[].token.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'token.abilities[].effects[].token.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].token.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].token.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'token.abilities[].effects[].token.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].token.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].token.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].effects[].token.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].effects[].token.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'token.abilities[].effects[].token.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].effects[].token.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'token.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'token.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].token.abilities[].modification.anyOf[]': 'keyword kind landType',
    'token.abilities[].effects[].token.abilities[].modification.blocker':
      'colors excludeColors excludeKeywords keywords',
    'token.abilities[].effects[].token.abilities[].modification.each':
      'counters excludeSource filter kind subtype whose zone',
    'token.abilities[].effects[].token.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'token.abilities[].effects[].token.abilities[].modification.grants[]': 'keyword kind landType quality',
    'token.abilities[].effects[].token.abilities[].modification.grants[].quality': 'color kind subtype',
    'token.abilities[].effects[].token.abilities[].modification.sourceFilter': 'cardTypes colors controller',
    'token.abilities[].effects[].token.characteristicPowerToughness': 'kind subtype',
    'token.abilities[].effects[].token.creationPowerToughness': 'kind',
    'token.abilities[].effects[].toughness': 'among counters excludeSource filter kind subtype whose',
    'token.abilities[].effects[].toughness.among': 'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].toughness.filter': 'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'token.abilities[].modification.ability': 'condition effects kind optional',
    'token.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target token toughness',
    'token.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'token.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'token.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'token.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'token.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'token.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'token.abilities[].modification.ability.effects[].token':
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'token.abilities[].modification.ability.effects[].token.abilities[]':
      'condition cost effects kind modification optional scope subtype',
    'token.abilities[].modification.ability.effects[].token.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'token.abilities[].modification.ability.effects[].token.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'token.abilities[].modification.ability.effects[].token.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'token.abilities[].modification.ability.effects[].token.abilities[].cost.discardMatching':
      'count filter relation',
    'token.abilities[].modification.ability.effects[].token.abilities[].cost.mana':
      'B G R U W generic hasX hybrid xSymbols',
    'token.abilities[].modification.ability.effects[].token.abilities[].cost.removeCounter': 'count counter',
    'token.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeMatching':
      'count excludeSource filter nontoken',
    'token.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeOther': 'count subtype',
    'token.abilities[].modification.ability.effects[].token.abilities[].cost.tapMatching': 'count filter',
    'token.abilities[].modification.ability.effects[].token.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].modification.ability.effects[].token.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'token.abilities[].modification.ability.effects[].token.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'token.abilities[].modification.ability.effects[].token.abilities[].effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].token.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'token.abilities[].modification.ability.effects[].token.abilities[].effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'token.abilities[].modification.ability.effects[].token.abilities[].effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].token.abilities[].effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].token.abilities[].effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'token.abilities[].modification.ability.effects[].token.abilities[].effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].token.abilities[].effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].token.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].modification.ability.effects[].token.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].modification.ability.effects[].token.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'token.abilities[].modification.ability.effects[].token.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].modification.ability.effects[].token.abilities[].effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'token.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'token.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability':
      'condition effects kind optional',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.anyOf[]':
      'keyword kind landType',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.blocker':
      'colors excludeColors excludeKeywords keywords',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.each':
      'counters excludeSource filter kind subtype whose zone',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.grants[]':
      'keyword kind landType quality',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.grants[].quality':
      'color kind subtype',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.sourceFilter':
      'cardTypes colors controller',
    'token.abilities[].modification.ability.effects[].token.characteristicPowerToughness': 'kind subtype',
    'token.abilities[].modification.ability.effects[].token.creationPowerToughness': 'kind',
    'token.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'token.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.anyOf[]': 'keyword kind landType',
    'token.abilities[].modification.blocker': 'colors excludeColors excludeKeywords keywords',
    'token.abilities[].modification.each': 'counters excludeSource filter kind subtype whose zone',
    'token.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'token.abilities[].modification.grants[]': 'keyword kind landType quality',
    'token.abilities[].modification.grants[].quality': 'color kind subtype',
    'token.abilities[].modification.sourceFilter': 'cardTypes colors controller',
    'token.characteristicPowerToughness': 'kind subtype',
    'token.creationPowerToughness': 'kind',
  },
  createTokenCopyOfSelf: {
    '': 'kind',
  },
  createTokenMillRepeat: {
    '': 'kind subtype token',
    token:
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywordAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'token.abilities[]': 'condition cost effects kind modification optional scope subtype',
    'token.abilities[].cost':
      'discard discardFilter discardHand discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana millSelf payEnergy payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'token.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'token.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'token.abilities[].cost.discardMatching': 'count filter relation',
    'token.abilities[].cost.mana': 'B G R U W generic hasX hybrid xSymbols',
    'token.abilities[].cost.removeCounter': 'count counter',
    'token.abilities[].cost.sacrificeMatching': 'count excludeSource filter nontoken',
    'token.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].cost.sacrificeOther': 'count subtype',
    'token.abilities[].cost.tapMatching': 'count filter',
    'token.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target token toughness',
    'token.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'token.abilities[].effects[].amount.among': 'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'token.abilities[].effects[].count': 'among counters excludeSource filter kind subtype whose',
    'token.abilities[].effects[].count.among': 'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].count.filter': 'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].power': 'among counters excludeSource filter kind subtype whose',
    'token.abilities[].effects[].power.among': 'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].power.filter': 'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'token.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].effects[].target.restriction': 'counter keyword kind power printedThatHas toughness',
    'token.abilities[].effects[].token':
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'token.abilities[].effects[].token.abilities[]':
      'condition cost effects kind modification optional scope subtype',
    'token.abilities[].effects[].token.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'token.abilities[].effects[].token.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'token.abilities[].effects[].token.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'token.abilities[].effects[].token.abilities[].cost.discardMatching': 'count filter relation',
    'token.abilities[].effects[].token.abilities[].cost.mana': 'B G R U W generic hasX hybrid xSymbols',
    'token.abilities[].effects[].token.abilities[].cost.removeCounter': 'count counter',
    'token.abilities[].effects[].token.abilities[].cost.sacrificeMatching':
      'count excludeSource filter nontoken',
    'token.abilities[].effects[].token.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].effects[].token.abilities[].cost.sacrificeOther': 'count subtype',
    'token.abilities[].effects[].token.abilities[].cost.tapMatching': 'count filter',
    'token.abilities[].effects[].token.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].effects[].token.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'token.abilities[].effects[].token.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'token.abilities[].effects[].token.abilities[].effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].token.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'token.abilities[].effects[].token.abilities[].effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'token.abilities[].effects[].token.abilities[].effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].token.abilities[].effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].token.abilities[].effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'token.abilities[].effects[].token.abilities[].effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].token.abilities[].effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].token.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].effects[].token.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].effects[].token.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'token.abilities[].effects[].token.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].effects[].token.abilities[].effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'token.abilities[].effects[].token.abilities[].effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'token.abilities[].effects[].token.abilities[].effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].token.abilities[].effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].token.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'token.abilities[].effects[].token.abilities[].modification.ability': 'condition effects kind optional',
    'token.abilities[].effects[].token.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'token.abilities[].effects[].token.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'token.abilities[].effects[].token.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].token.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'token.abilities[].effects[].token.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'token.abilities[].effects[].token.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].token.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].token.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'token.abilities[].effects[].token.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].token.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].token.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].effects[].token.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].effects[].token.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'token.abilities[].effects[].token.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].effects[].token.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'token.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'token.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].token.abilities[].modification.anyOf[]': 'keyword kind landType',
    'token.abilities[].effects[].token.abilities[].modification.blocker':
      'colors excludeColors excludeKeywords keywords',
    'token.abilities[].effects[].token.abilities[].modification.each':
      'counters excludeSource filter kind subtype whose zone',
    'token.abilities[].effects[].token.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'token.abilities[].effects[].token.abilities[].modification.grants[]': 'keyword kind landType quality',
    'token.abilities[].effects[].token.abilities[].modification.grants[].quality': 'color kind subtype',
    'token.abilities[].effects[].token.abilities[].modification.sourceFilter': 'cardTypes colors controller',
    'token.abilities[].effects[].token.characteristicPowerToughness': 'kind subtype',
    'token.abilities[].effects[].token.creationPowerToughness': 'kind',
    'token.abilities[].effects[].toughness': 'among counters excludeSource filter kind subtype whose',
    'token.abilities[].effects[].toughness.among': 'cardTypes keywordAbilities names subtypes',
    'token.abilities[].effects[].toughness.filter': 'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'token.abilities[].modification.ability': 'condition effects kind optional',
    'token.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target token toughness',
    'token.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'token.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'token.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'token.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'token.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'token.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'token.abilities[].modification.ability.effects[].token':
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'token.abilities[].modification.ability.effects[].token.abilities[]':
      'condition cost effects kind modification optional scope subtype',
    'token.abilities[].modification.ability.effects[].token.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'token.abilities[].modification.ability.effects[].token.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'token.abilities[].modification.ability.effects[].token.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'token.abilities[].modification.ability.effects[].token.abilities[].cost.discardMatching':
      'count filter relation',
    'token.abilities[].modification.ability.effects[].token.abilities[].cost.mana':
      'B G R U W generic hasX hybrid xSymbols',
    'token.abilities[].modification.ability.effects[].token.abilities[].cost.removeCounter': 'count counter',
    'token.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeMatching':
      'count excludeSource filter nontoken',
    'token.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeOther': 'count subtype',
    'token.abilities[].modification.ability.effects[].token.abilities[].cost.tapMatching': 'count filter',
    'token.abilities[].modification.ability.effects[].token.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].modification.ability.effects[].token.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'token.abilities[].modification.ability.effects[].token.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'token.abilities[].modification.ability.effects[].token.abilities[].effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].token.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'token.abilities[].modification.ability.effects[].token.abilities[].effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'token.abilities[].modification.ability.effects[].token.abilities[].effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].token.abilities[].effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].token.abilities[].effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'token.abilities[].modification.ability.effects[].token.abilities[].effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].token.abilities[].effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].token.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].modification.ability.effects[].token.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].modification.ability.effects[].token.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'token.abilities[].modification.ability.effects[].token.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].modification.ability.effects[].token.abilities[].effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'token.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'token.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability':
      'condition effects kind optional',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.anyOf[]':
      'keyword kind landType',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.blocker':
      'colors excludeColors excludeKeywords keywords',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.each':
      'counters excludeSource filter kind subtype whose zone',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.grants[]':
      'keyword kind landType quality',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.grants[].quality':
      'color kind subtype',
    'token.abilities[].modification.ability.effects[].token.abilities[].modification.sourceFilter':
      'cardTypes colors controller',
    'token.abilities[].modification.ability.effects[].token.characteristicPowerToughness': 'kind subtype',
    'token.abilities[].modification.ability.effects[].token.creationPowerToughness': 'kind',
    'token.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'token.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'token.abilities[].modification.anyOf[]': 'keyword kind landType',
    'token.abilities[].modification.blocker': 'colors excludeColors excludeKeywords keywords',
    'token.abilities[].modification.each': 'counters excludeSource filter kind subtype whose zone',
    'token.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'token.abilities[].modification.grants[]': 'keyword kind landType quality',
    'token.abilities[].modification.grants[].quality': 'color kind subtype',
    'token.abilities[].modification.sourceFilter': 'cardTypes colors controller',
    'token.characteristicPowerToughness': 'kind subtype',
    'token.creationPowerToughness': 'kind',
  },
  dealDamage: {
    '': 'additionalScopeFilter amount division eachScopedPermanentDealsToItsController excludeSubtypes exileDamagedCreatureIfItWouldDieThisTurn kind opponentPlayerOrPlaneswalkerOnly players preventable scope scopeAmount scopeFilter tapScopeGroup target',
    additionalScopeFilter:
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    amount:
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'amount.among': 'cardTypes keywordAbilities names subtypes',
    'amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    division: 'kind',
    scopeAmount:
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'scopeAmount.among': 'cardTypes keywordAbilities names subtypes',
    'scopeAmount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    scopeFilter:
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  destroyAttachedPermanents: {
    '': 'filter kind target',
    filter:
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  destroyPermanent: {
    '': 'controllerLibraryFollowup excludeSubtypes kind noRegenerate scope scopeFilter target',
    scopeFilter:
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  detainPermanent: {
    '': 'kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  discardCards: {
    '': 'count countFrom kind players printedImperative random target unlessCondition unlessDiscardCardType',
    unlessCondition: 'kind',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  doubleSourceCounters: {
    '': 'counter kind',
  },
  monstrosity: {
    '': 'count kind',
  },
  drawCards: {
    '': 'count kind players target',
    count:
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'count.among': 'cardTypes keywordAbilities names subtypes',
    'count.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  eachPlayerNamesCardThenRevealsTop: {
    '': 'kind',
  },
  exchangeControl: {
    '': 'exchangeSource kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  exileColoredPermanentsManaValueChosenX: {
    '': 'kind',
  },
  exileGraveyard: {
    '': 'kind target whose',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  exileNonbasicGraveyardAndMatchingLibrary: {
    '': 'kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  exileTarget: {
    '': 'creatureBattlefieldOrGraveyard kind linkToSource returnAtNextEndStep returnEachAtNextEndStep returnWhenSourceLeaves sameNameCohort scope scopeFilter target',
    returnAtNextEndStep: 'tapped under',
    sameNameCohort: 'excludedName',
    scopeFilter:
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  exileThisSpell: {
    '': 'kind',
  },
  exileTopWithLinkedSpirit: {
    '': 'kind',
  },
  explore: {
    '': 'kind printedReminder',
  },
  fight: {
    '': 'fighter kind printedReminder printedSourceReference target',
    fighter: 'kind',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  flipCoin: {
    '': 'kind loseEffects winEffects',
    'loseEffects[]':
      'additionalKeywords additionalScopeFilter alsoBecomes amount amountFrom anyNumber bonus bronze cardKind castFoundWithoutManaUntilEndOfTurn colors control controllerLibraryFollowup count countFrom countIfSpellMastery counter creatureBattlefieldOrGraveyard dealDamageToControllerEqualToSpellPower destination distribution division doesNotUntap eachScopedPermanentDealsToItsController emblem entersTapped exchangeSource excludeReferent excludeSource excludeSubtypes exileDamagedCreatureIfItWouldDieThisTurn fighter filter filterQuotas fromBattlefieldThisTurn gold grantFlyingUntilYourNextTurn grislySalvageProfile ifNoneTaken includeSelf keyword keywords kind linkToSource mayShuffle noRegenerate onlyIfLibraryEmpty opponentPlayerOrPlaneswalkerOnly optional outcome players plural position power preventable printedAllCardsFromYourGraveyard printedDurationFirst printedHistoricReminder printedJoinedBeforePump printedJoinedWithPump printedOneCardReminder printedOpponentControls printedProliferateReminder printedReminder printedReminderAtParagraphEnd printedStasisController printedSubject printedSubtypeCreatures printedThatCard printedThen printedThenPut printedVariable produces random recipientCondition removeKeywordAbility rest returnAtNextEndStep returnEachAtNextEndStep returnWhenSourceLeaves reveal revealAll sameNameCohort scope scopeAmount scopeFilter searcher silver sourceLand spellFilter spellSelection spendRestriction spentRider subtype subtypes surveilIfAnotherDesertReturned take tapScopeGroup target timing token topXOriginalsProfile toughness unlessCost upTo whose withoutPlusOneCounter',
    'loseEffects[].additionalScopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].alsoBecomes': 'colors subtypes',
    'loseEffects[].amount':
      'among cardTypes color combat counters each excludeSource filter kind printed printedReminder rate subtype whose zone',
    'loseEffects[].amount.among': 'cardTypes keywordAbilities names subtypes',
    'loseEffects[].amount.each': 'combat counters excludeSource filter kind printed subtype whose zone',
    'loseEffects[].amount.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names subtypes supertypes',
    'loseEffects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].bronze':
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'loseEffects[].bronze.abilities[]': 'condition cost effects kind modification optional scope subtype',
    'loseEffects[].bronze.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'loseEffects[].bronze.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'loseEffects[].bronze.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'loseEffects[].bronze.abilities[].cost.discardMatching': 'count filter relation',
    'loseEffects[].bronze.abilities[].cost.mana': 'B G R U W generic hasX hybrid xSymbols',
    'loseEffects[].bronze.abilities[].cost.removeCounter': 'count counter',
    'loseEffects[].bronze.abilities[].cost.sacrificeMatching': 'count excludeSource filter nontoken',
    'loseEffects[].bronze.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].bronze.abilities[].cost.sacrificeOther': 'count subtype',
    'loseEffects[].bronze.abilities[].cost.tapMatching': 'count filter',
    'loseEffects[].bronze.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].bronze.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target token toughness',
    'loseEffects[].bronze.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'loseEffects[].bronze.abilities[].effects[].amount.among': 'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].bronze.abilities[].effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].bronze.abilities[].effects[].count.among': 'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].effects[].count.filter': 'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].bronze.abilities[].effects[].power.among': 'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].effects[].power.filter': 'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].bronze.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].bronze.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'loseEffects[].bronze.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].bronze.abilities[].effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'loseEffects[].bronze.abilities[].effects[].token':
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[]':
      'condition cost effects kind modification optional scope subtype',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].cost.discardMatching':
      'count filter relation',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].cost.mana':
      'B G R U W generic hasX hybrid xSymbols',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].cost.removeCounter': 'count counter',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].cost.sacrificeMatching':
      'count excludeSource filter nontoken',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].cost.sacrificeOther': 'count subtype',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].cost.tapMatching': 'count filter',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability':
      'condition effects kind optional',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].modification.anyOf[]':
      'keyword kind landType',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].modification.blocker':
      'colors excludeColors excludeKeywords keywords',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].modification.each':
      'counters excludeSource filter kind subtype whose zone',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].modification.grants[]':
      'keyword kind landType quality',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].modification.grants[].quality':
      'color kind subtype',
    'loseEffects[].bronze.abilities[].effects[].token.abilities[].modification.sourceFilter':
      'cardTypes colors controller',
    'loseEffects[].bronze.abilities[].effects[].token.characteristicPowerToughness': 'kind subtype',
    'loseEffects[].bronze.abilities[].effects[].token.creationPowerToughness': 'kind',
    'loseEffects[].bronze.abilities[].effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].bronze.abilities[].effects[].toughness.among': 'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'loseEffects[].bronze.abilities[].modification.ability': 'condition effects kind optional',
    'loseEffects[].bronze.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target token toughness',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token':
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[]':
      'condition cost effects kind modification optional scope subtype',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].cost.discardMatching':
      'count filter relation',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].cost.mana':
      'B G R U W generic hasX hybrid xSymbols',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].cost.removeCounter':
      'count counter',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeMatching':
      'count excludeSource filter nontoken',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeOther':
      'count subtype',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].cost.tapMatching':
      'count filter',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability':
      'condition effects kind optional',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.anyOf[]':
      'keyword kind landType',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.blocker':
      'colors excludeColors excludeKeywords keywords',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.each':
      'counters excludeSource filter kind subtype whose zone',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.grants[]':
      'keyword kind landType quality',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.grants[].quality':
      'color kind subtype',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.sourceFilter':
      'cardTypes colors controller',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.characteristicPowerToughness':
      'kind subtype',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].token.creationPowerToughness': 'kind',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].bronze.abilities[].modification.anyOf[]': 'keyword kind landType',
    'loseEffects[].bronze.abilities[].modification.blocker': 'colors excludeColors excludeKeywords keywords',
    'loseEffects[].bronze.abilities[].modification.each':
      'counters excludeSource filter kind subtype whose zone',
    'loseEffects[].bronze.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].bronze.abilities[].modification.grants[]': 'keyword kind landType quality',
    'loseEffects[].bronze.abilities[].modification.grants[].quality': 'color kind subtype',
    'loseEffects[].bronze.abilities[].modification.sourceFilter': 'cardTypes colors controller',
    'loseEffects[].bronze.characteristicPowerToughness': 'kind subtype',
    'loseEffects[].bronze.creationPowerToughness': 'kind',
    'loseEffects[].count':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'loseEffects[].count.among': 'cardTypes keywordAbilities names subtypes',
    'loseEffects[].count.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].destination': 'kind one rest',
    'loseEffects[].division': 'kind',
    'loseEffects[].emblem': 'beginCombatArtifactAnimation grantsManaAbility name',
    'loseEffects[].emblem.grantsManaAbility': 'amount filter produces',
    'loseEffects[].emblem.grantsManaAbility.filter': 'cardTypes subtypes',
    'loseEffects[].fighter': 'kind',
    'loseEffects[].filter':
      'allCardTypes anyOf cardTypes colorless colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes historic keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored names subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].filter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'loseEffects[].filterQuotas[]': 'count filter',
    'loseEffects[].filterQuotas[].filter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'loseEffects[].filterQuotas[].filter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'loseEffects[].gold':
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'loseEffects[].gold.abilities[]': 'condition cost effects kind modification optional scope subtype',
    'loseEffects[].gold.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'loseEffects[].gold.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'loseEffects[].gold.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'loseEffects[].gold.abilities[].cost.discardMatching': 'count filter relation',
    'loseEffects[].gold.abilities[].cost.mana': 'B G R U W generic hasX hybrid xSymbols',
    'loseEffects[].gold.abilities[].cost.removeCounter': 'count counter',
    'loseEffects[].gold.abilities[].cost.sacrificeMatching': 'count excludeSource filter nontoken',
    'loseEffects[].gold.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].gold.abilities[].cost.sacrificeOther': 'count subtype',
    'loseEffects[].gold.abilities[].cost.tapMatching': 'count filter',
    'loseEffects[].gold.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].gold.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target token toughness',
    'loseEffects[].gold.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'loseEffects[].gold.abilities[].effects[].amount.among': 'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].gold.abilities[].effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].gold.abilities[].effects[].count.among': 'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].effects[].count.filter': 'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].gold.abilities[].effects[].power.among': 'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].effects[].power.filter': 'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].gold.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].gold.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'loseEffects[].gold.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].gold.abilities[].effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'loseEffects[].gold.abilities[].effects[].token':
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'loseEffects[].gold.abilities[].effects[].token.abilities[]':
      'condition cost effects kind modification optional scope subtype',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].cost.discardMatching':
      'count filter relation',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].cost.mana':
      'B G R U W generic hasX hybrid xSymbols',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].cost.removeCounter': 'count counter',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].cost.sacrificeMatching':
      'count excludeSource filter nontoken',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].cost.sacrificeOther': 'count subtype',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].cost.tapMatching': 'count filter',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].modification.ability':
      'condition effects kind optional',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].modification.anyOf[]':
      'keyword kind landType',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].modification.blocker':
      'colors excludeColors excludeKeywords keywords',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].modification.each':
      'counters excludeSource filter kind subtype whose zone',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].modification.grants[]':
      'keyword kind landType quality',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].modification.grants[].quality':
      'color kind subtype',
    'loseEffects[].gold.abilities[].effects[].token.abilities[].modification.sourceFilter':
      'cardTypes colors controller',
    'loseEffects[].gold.abilities[].effects[].token.characteristicPowerToughness': 'kind subtype',
    'loseEffects[].gold.abilities[].effects[].token.creationPowerToughness': 'kind',
    'loseEffects[].gold.abilities[].effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].gold.abilities[].effects[].toughness.among': 'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].effects[].toughness.filter': 'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'loseEffects[].gold.abilities[].modification.ability': 'condition effects kind optional',
    'loseEffects[].gold.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target token toughness',
    'loseEffects[].gold.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'loseEffects[].gold.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].gold.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].gold.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].gold.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].gold.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].gold.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'loseEffects[].gold.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].gold.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token':
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[]':
      'condition cost effects kind modification optional scope subtype',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].cost.discardMatching':
      'count filter relation',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].cost.mana':
      'B G R U W generic hasX hybrid xSymbols',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].cost.removeCounter':
      'count counter',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeMatching':
      'count excludeSource filter nontoken',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeOther':
      'count subtype',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].cost.tapMatching':
      'count filter',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability':
      'condition effects kind optional',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.anyOf[]':
      'keyword kind landType',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.blocker':
      'colors excludeColors excludeKeywords keywords',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.each':
      'counters excludeSource filter kind subtype whose zone',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.grants[]':
      'keyword kind landType quality',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.grants[].quality':
      'color kind subtype',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.sourceFilter':
      'cardTypes colors controller',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.characteristicPowerToughness':
      'kind subtype',
    'loseEffects[].gold.abilities[].modification.ability.effects[].token.creationPowerToughness': 'kind',
    'loseEffects[].gold.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].gold.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].gold.abilities[].modification.anyOf[]': 'keyword kind landType',
    'loseEffects[].gold.abilities[].modification.blocker': 'colors excludeColors excludeKeywords keywords',
    'loseEffects[].gold.abilities[].modification.each':
      'counters excludeSource filter kind subtype whose zone',
    'loseEffects[].gold.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].gold.abilities[].modification.grants[]': 'keyword kind landType quality',
    'loseEffects[].gold.abilities[].modification.grants[].quality': 'color kind subtype',
    'loseEffects[].gold.abilities[].modification.sourceFilter': 'cardTypes colors controller',
    'loseEffects[].gold.characteristicPowerToughness': 'kind subtype',
    'loseEffects[].gold.creationPowerToughness': 'kind',
    'loseEffects[].outcome': 'kind',
    'loseEffects[].power':
      'among cardTypes color combat counters each excludeSource filter kind negative printed printedReminder rate subtype whose zone',
    'loseEffects[].power.among': 'cardTypes keywordAbilities names subtypes',
    'loseEffects[].power.each': 'combat counters excludeSource filter kind printed subtype whose zone',
    'loseEffects[].power.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names subtypes supertypes',
    'loseEffects[].power.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].recipientCondition': 'color kind',
    'loseEffects[].returnAtNextEndStep': 'tapped under',
    'loseEffects[].sameNameCohort': 'excludedName',
    'loseEffects[].scopeAmount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'loseEffects[].scopeAmount.among': 'cardTypes keywordAbilities names subtypes',
    'loseEffects[].scopeAmount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].silver':
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'loseEffects[].silver.abilities[]': 'condition cost effects kind modification optional scope subtype',
    'loseEffects[].silver.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'loseEffects[].silver.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'loseEffects[].silver.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'loseEffects[].silver.abilities[].cost.discardMatching': 'count filter relation',
    'loseEffects[].silver.abilities[].cost.mana': 'B G R U W generic hasX hybrid xSymbols',
    'loseEffects[].silver.abilities[].cost.removeCounter': 'count counter',
    'loseEffects[].silver.abilities[].cost.sacrificeMatching': 'count excludeSource filter nontoken',
    'loseEffects[].silver.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].silver.abilities[].cost.sacrificeOther': 'count subtype',
    'loseEffects[].silver.abilities[].cost.tapMatching': 'count filter',
    'loseEffects[].silver.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].silver.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target token toughness',
    'loseEffects[].silver.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'loseEffects[].silver.abilities[].effects[].amount.among': 'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].silver.abilities[].effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].silver.abilities[].effects[].count.among': 'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].effects[].count.filter': 'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].silver.abilities[].effects[].power.among': 'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].effects[].power.filter': 'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].silver.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].silver.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'loseEffects[].silver.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].silver.abilities[].effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'loseEffects[].silver.abilities[].effects[].token':
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'loseEffects[].silver.abilities[].effects[].token.abilities[]':
      'condition cost effects kind modification optional scope subtype',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].cost.discardMatching':
      'count filter relation',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].cost.mana':
      'B G R U W generic hasX hybrid xSymbols',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].cost.removeCounter': 'count counter',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].cost.sacrificeMatching':
      'count excludeSource filter nontoken',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].cost.sacrificeOther': 'count subtype',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].cost.tapMatching': 'count filter',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].modification.ability':
      'condition effects kind optional',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].modification.anyOf[]':
      'keyword kind landType',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].modification.blocker':
      'colors excludeColors excludeKeywords keywords',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].modification.each':
      'counters excludeSource filter kind subtype whose zone',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].modification.grants[]':
      'keyword kind landType quality',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].modification.grants[].quality':
      'color kind subtype',
    'loseEffects[].silver.abilities[].effects[].token.abilities[].modification.sourceFilter':
      'cardTypes colors controller',
    'loseEffects[].silver.abilities[].effects[].token.characteristicPowerToughness': 'kind subtype',
    'loseEffects[].silver.abilities[].effects[].token.creationPowerToughness': 'kind',
    'loseEffects[].silver.abilities[].effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].silver.abilities[].effects[].toughness.among': 'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'loseEffects[].silver.abilities[].modification.ability': 'condition effects kind optional',
    'loseEffects[].silver.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target token toughness',
    'loseEffects[].silver.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'loseEffects[].silver.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].silver.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].silver.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].silver.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].silver.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].silver.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'loseEffects[].silver.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].silver.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token':
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[]':
      'condition cost effects kind modification optional scope subtype',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].cost.discardMatching':
      'count filter relation',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].cost.mana':
      'B G R U W generic hasX hybrid xSymbols',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].cost.removeCounter':
      'count counter',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeMatching':
      'count excludeSource filter nontoken',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeOther':
      'count subtype',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].cost.tapMatching':
      'count filter',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability':
      'condition effects kind optional',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.anyOf[]':
      'keyword kind landType',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.blocker':
      'colors excludeColors excludeKeywords keywords',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.each':
      'counters excludeSource filter kind subtype whose zone',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.grants[]':
      'keyword kind landType quality',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.grants[].quality':
      'color kind subtype',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.sourceFilter':
      'cardTypes colors controller',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.characteristicPowerToughness':
      'kind subtype',
    'loseEffects[].silver.abilities[].modification.ability.effects[].token.creationPowerToughness': 'kind',
    'loseEffects[].silver.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].silver.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].silver.abilities[].modification.anyOf[]': 'keyword kind landType',
    'loseEffects[].silver.abilities[].modification.blocker': 'colors excludeColors excludeKeywords keywords',
    'loseEffects[].silver.abilities[].modification.each':
      'counters excludeSource filter kind subtype whose zone',
    'loseEffects[].silver.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].silver.abilities[].modification.grants[]': 'keyword kind landType quality',
    'loseEffects[].silver.abilities[].modification.grants[].quality': 'color kind subtype',
    'loseEffects[].silver.abilities[].modification.sourceFilter': 'cardTypes colors controller',
    'loseEffects[].silver.characteristicPowerToughness': 'kind subtype',
    'loseEffects[].silver.creationPowerToughness': 'kind',
    'loseEffects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].target': 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'loseEffects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].target.restriction': 'counter keyword kind power printedThatHas toughness',
    'loseEffects[].token':
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'loseEffects[].token.abilities[]': 'condition cost effects kind modification optional scope subtype',
    'loseEffects[].token.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'loseEffects[].token.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'loseEffects[].token.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'loseEffects[].token.abilities[].cost.discardMatching': 'count filter relation',
    'loseEffects[].token.abilities[].cost.mana': 'B G R U W generic hasX hybrid xSymbols',
    'loseEffects[].token.abilities[].cost.removeCounter': 'count counter',
    'loseEffects[].token.abilities[].cost.sacrificeMatching': 'count excludeSource filter nontoken',
    'loseEffects[].token.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].token.abilities[].cost.sacrificeOther': 'count subtype',
    'loseEffects[].token.abilities[].cost.tapMatching': 'count filter',
    'loseEffects[].token.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].token.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target token toughness',
    'loseEffects[].token.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'loseEffects[].token.abilities[].effects[].amount.among': 'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].token.abilities[].effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].token.abilities[].effects[].count.among': 'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].effects[].count.filter': 'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].token.abilities[].effects[].power.among': 'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].effects[].power.filter': 'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].token.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].token.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'loseEffects[].token.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].token.abilities[].effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'loseEffects[].token.abilities[].effects[].token':
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'loseEffects[].token.abilities[].effects[].token.abilities[]':
      'condition cost effects kind modification optional scope subtype',
    'loseEffects[].token.abilities[].effects[].token.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'loseEffects[].token.abilities[].effects[].token.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'loseEffects[].token.abilities[].effects[].token.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'loseEffects[].token.abilities[].effects[].token.abilities[].cost.discardMatching':
      'count filter relation',
    'loseEffects[].token.abilities[].effects[].token.abilities[].cost.mana':
      'B G R U W generic hasX hybrid xSymbols',
    'loseEffects[].token.abilities[].effects[].token.abilities[].cost.removeCounter': 'count counter',
    'loseEffects[].token.abilities[].effects[].token.abilities[].cost.sacrificeMatching':
      'count excludeSource filter nontoken',
    'loseEffects[].token.abilities[].effects[].token.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].token.abilities[].effects[].token.abilities[].cost.sacrificeOther': 'count subtype',
    'loseEffects[].token.abilities[].effects[].token.abilities[].cost.tapMatching': 'count filter',
    'loseEffects[].token.abilities[].effects[].token.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].token.abilities[].effects[].token.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'loseEffects[].token.abilities[].effects[].token.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'loseEffects[].token.abilities[].effects[].token.abilities[].effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].effects[].token.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].token.abilities[].effects[].token.abilities[].effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].token.abilities[].effects[].token.abilities[].effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].effects[].token.abilities[].effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].effects[].token.abilities[].effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].token.abilities[].effects[].token.abilities[].effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].effects[].token.abilities[].effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].effects[].token.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].token.abilities[].effects[].token.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].token.abilities[].effects[].token.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'loseEffects[].token.abilities[].effects[].token.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].token.abilities[].effects[].token.abilities[].effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'loseEffects[].token.abilities[].effects[].token.abilities[].effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].token.abilities[].effects[].token.abilities[].effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].effects[].token.abilities[].effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].effects[].token.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'loseEffects[].token.abilities[].effects[].token.abilities[].modification.ability':
      'condition effects kind optional',
    'loseEffects[].token.abilities[].effects[].token.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'loseEffects[].token.abilities[].effects[].token.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'loseEffects[].token.abilities[].effects[].token.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].effects[].token.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].token.abilities[].effects[].token.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].token.abilities[].effects[].token.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].effects[].token.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].effects[].token.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].token.abilities[].effects[].token.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].effects[].token.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].effects[].token.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].token.abilities[].effects[].token.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].token.abilities[].effects[].token.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'loseEffects[].token.abilities[].effects[].token.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].token.abilities[].effects[].token.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'loseEffects[].token.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].token.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].effects[].token.abilities[].modification.anyOf[]':
      'keyword kind landType',
    'loseEffects[].token.abilities[].effects[].token.abilities[].modification.blocker':
      'colors excludeColors excludeKeywords keywords',
    'loseEffects[].token.abilities[].effects[].token.abilities[].modification.each':
      'counters excludeSource filter kind subtype whose zone',
    'loseEffects[].token.abilities[].effects[].token.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].token.abilities[].effects[].token.abilities[].modification.grants[]':
      'keyword kind landType quality',
    'loseEffects[].token.abilities[].effects[].token.abilities[].modification.grants[].quality':
      'color kind subtype',
    'loseEffects[].token.abilities[].effects[].token.abilities[].modification.sourceFilter':
      'cardTypes colors controller',
    'loseEffects[].token.abilities[].effects[].token.characteristicPowerToughness': 'kind subtype',
    'loseEffects[].token.abilities[].effects[].token.creationPowerToughness': 'kind',
    'loseEffects[].token.abilities[].effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].token.abilities[].effects[].toughness.among': 'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].effects[].toughness.filter': 'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'loseEffects[].token.abilities[].modification.ability': 'condition effects kind optional',
    'loseEffects[].token.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target token toughness',
    'loseEffects[].token.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'loseEffects[].token.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].token.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].token.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].token.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].token.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].token.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'loseEffects[].token.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].token.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'loseEffects[].token.abilities[].modification.ability.effects[].token':
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[]':
      'condition cost effects kind modification optional scope subtype',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].cost.discardMatching':
      'count filter relation',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].cost.mana':
      'B G R U W generic hasX hybrid xSymbols',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].cost.removeCounter':
      'count counter',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeMatching':
      'count excludeSource filter nontoken',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeOther':
      'count subtype',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].cost.tapMatching':
      'count filter',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability':
      'condition effects kind optional',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.anyOf[]':
      'keyword kind landType',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.blocker':
      'colors excludeColors excludeKeywords keywords',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.each':
      'counters excludeSource filter kind subtype whose zone',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.grants[]':
      'keyword kind landType quality',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.grants[].quality':
      'color kind subtype',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.sourceFilter':
      'cardTypes colors controller',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.characteristicPowerToughness':
      'kind subtype',
    'loseEffects[].token.abilities[].modification.ability.effects[].token.creationPowerToughness': 'kind',
    'loseEffects[].token.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'loseEffects[].token.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'loseEffects[].token.abilities[].modification.anyOf[]': 'keyword kind landType',
    'loseEffects[].token.abilities[].modification.blocker': 'colors excludeColors excludeKeywords keywords',
    'loseEffects[].token.abilities[].modification.each':
      'counters excludeSource filter kind subtype whose zone',
    'loseEffects[].token.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].token.abilities[].modification.grants[]': 'keyword kind landType quality',
    'loseEffects[].token.abilities[].modification.grants[].quality': 'color kind subtype',
    'loseEffects[].token.abilities[].modification.sourceFilter': 'cardTypes colors controller',
    'loseEffects[].token.characteristicPowerToughness': 'kind subtype',
    'loseEffects[].token.creationPowerToughness': 'kind',
    'loseEffects[].toughness':
      'among cardTypes color combat counters each excludeSource filter kind negative printed printedReminder rate subtype whose zone',
    'loseEffects[].toughness.among': 'cardTypes keywordAbilities names subtypes',
    'loseEffects[].toughness.each': 'combat counters excludeSource filter kind printed subtype whose zone',
    'loseEffects[].toughness.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names subtypes supertypes',
    'loseEffects[].toughness.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'loseEffects[].unlessCost': 'B G R U W generic hasX hybrid kind xSymbols',
    'winEffects[]':
      'additionalKeywords additionalScopeFilter alsoBecomes amount amountFrom anyNumber bonus bronze cardKind castFoundWithoutManaUntilEndOfTurn colors control controllerLibraryFollowup count countFrom countIfSpellMastery counter creatureBattlefieldOrGraveyard dealDamageToControllerEqualToSpellPower destination distribution division doesNotUntap eachScopedPermanentDealsToItsController emblem entersTapped exchangeSource excludeReferent excludeSource excludeSubtypes exileDamagedCreatureIfItWouldDieThisTurn fighter filter filterQuotas fromBattlefieldThisTurn gold grantFlyingUntilYourNextTurn grislySalvageProfile ifNoneTaken includeSelf keyword keywords kind linkToSource mayShuffle noRegenerate onlyIfLibraryEmpty opponentPlayerOrPlaneswalkerOnly optional outcome players plural position power preventable printedAllCardsFromYourGraveyard printedDurationFirst printedHistoricReminder printedJoinedBeforePump printedJoinedWithPump printedOneCardReminder printedOpponentControls printedProliferateReminder printedReminder printedReminderAtParagraphEnd printedStasisController printedSubject printedSubtypeCreatures printedThatCard printedThen printedThenPut printedVariable produces random recipientCondition removeKeywordAbility rest returnAtNextEndStep returnEachAtNextEndStep returnWhenSourceLeaves reveal revealAll sameNameCohort scope scopeAmount scopeFilter searcher silver sourceLand spellFilter spellSelection spendRestriction spentRider subtype subtypes surveilIfAnotherDesertReturned take tapScopeGroup target timing token topXOriginalsProfile toughness unlessCost upTo whose withoutPlusOneCounter',
    'winEffects[].additionalScopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].alsoBecomes': 'colors subtypes',
    'winEffects[].amount':
      'among cardTypes color combat counters each excludeSource filter kind printed printedReminder rate subtype whose zone',
    'winEffects[].amount.among': 'cardTypes keywordAbilities names subtypes',
    'winEffects[].amount.each': 'combat counters excludeSource filter kind printed subtype whose zone',
    'winEffects[].amount.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names subtypes supertypes',
    'winEffects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].bronze':
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'winEffects[].bronze.abilities[]': 'condition cost effects kind modification optional scope subtype',
    'winEffects[].bronze.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'winEffects[].bronze.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'winEffects[].bronze.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'winEffects[].bronze.abilities[].cost.discardMatching': 'count filter relation',
    'winEffects[].bronze.abilities[].cost.mana': 'B G R U W generic hasX hybrid xSymbols',
    'winEffects[].bronze.abilities[].cost.removeCounter': 'count counter',
    'winEffects[].bronze.abilities[].cost.sacrificeMatching': 'count excludeSource filter nontoken',
    'winEffects[].bronze.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].bronze.abilities[].cost.sacrificeOther': 'count subtype',
    'winEffects[].bronze.abilities[].cost.tapMatching': 'count filter',
    'winEffects[].bronze.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].bronze.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target token toughness',
    'winEffects[].bronze.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'winEffects[].bronze.abilities[].effects[].amount.among': 'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].bronze.abilities[].effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].bronze.abilities[].effects[].count.among': 'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].effects[].count.filter': 'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].bronze.abilities[].effects[].power.among': 'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].effects[].power.filter': 'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].bronze.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].bronze.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'winEffects[].bronze.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].bronze.abilities[].effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'winEffects[].bronze.abilities[].effects[].token':
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'winEffects[].bronze.abilities[].effects[].token.abilities[]':
      'condition cost effects kind modification optional scope subtype',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].cost.discardMatching':
      'count filter relation',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].cost.mana':
      'B G R U W generic hasX hybrid xSymbols',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].cost.removeCounter': 'count counter',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].cost.sacrificeMatching':
      'count excludeSource filter nontoken',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].cost.sacrificeOther': 'count subtype',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].cost.tapMatching': 'count filter',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability':
      'condition effects kind optional',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].modification.anyOf[]':
      'keyword kind landType',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].modification.blocker':
      'colors excludeColors excludeKeywords keywords',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].modification.each':
      'counters excludeSource filter kind subtype whose zone',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].modification.grants[]':
      'keyword kind landType quality',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].modification.grants[].quality':
      'color kind subtype',
    'winEffects[].bronze.abilities[].effects[].token.abilities[].modification.sourceFilter':
      'cardTypes colors controller',
    'winEffects[].bronze.abilities[].effects[].token.characteristicPowerToughness': 'kind subtype',
    'winEffects[].bronze.abilities[].effects[].token.creationPowerToughness': 'kind',
    'winEffects[].bronze.abilities[].effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].bronze.abilities[].effects[].toughness.among': 'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].effects[].toughness.filter': 'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'winEffects[].bronze.abilities[].modification.ability': 'condition effects kind optional',
    'winEffects[].bronze.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target token toughness',
    'winEffects[].bronze.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'winEffects[].bronze.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].bronze.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].bronze.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].bronze.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].bronze.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].bronze.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'winEffects[].bronze.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].bronze.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token':
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[]':
      'condition cost effects kind modification optional scope subtype',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].cost.discardMatching':
      'count filter relation',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].cost.mana':
      'B G R U W generic hasX hybrid xSymbols',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].cost.removeCounter':
      'count counter',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeMatching':
      'count excludeSource filter nontoken',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeOther':
      'count subtype',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].cost.tapMatching':
      'count filter',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability':
      'condition effects kind optional',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.anyOf[]':
      'keyword kind landType',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.blocker':
      'colors excludeColors excludeKeywords keywords',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.each':
      'counters excludeSource filter kind subtype whose zone',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.grants[]':
      'keyword kind landType quality',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.grants[].quality':
      'color kind subtype',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.abilities[].modification.sourceFilter':
      'cardTypes colors controller',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.characteristicPowerToughness':
      'kind subtype',
    'winEffects[].bronze.abilities[].modification.ability.effects[].token.creationPowerToughness': 'kind',
    'winEffects[].bronze.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].bronze.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].bronze.abilities[].modification.anyOf[]': 'keyword kind landType',
    'winEffects[].bronze.abilities[].modification.blocker': 'colors excludeColors excludeKeywords keywords',
    'winEffects[].bronze.abilities[].modification.each':
      'counters excludeSource filter kind subtype whose zone',
    'winEffects[].bronze.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].bronze.abilities[].modification.grants[]': 'keyword kind landType quality',
    'winEffects[].bronze.abilities[].modification.grants[].quality': 'color kind subtype',
    'winEffects[].bronze.abilities[].modification.sourceFilter': 'cardTypes colors controller',
    'winEffects[].bronze.characteristicPowerToughness': 'kind subtype',
    'winEffects[].bronze.creationPowerToughness': 'kind',
    'winEffects[].count':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'winEffects[].count.among': 'cardTypes keywordAbilities names subtypes',
    'winEffects[].count.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].destination': 'kind one rest',
    'winEffects[].division': 'kind',
    'winEffects[].emblem': 'beginCombatArtifactAnimation grantsManaAbility name',
    'winEffects[].emblem.grantsManaAbility': 'amount filter produces',
    'winEffects[].emblem.grantsManaAbility.filter': 'cardTypes subtypes',
    'winEffects[].fighter': 'kind',
    'winEffects[].filter':
      'allCardTypes anyOf cardTypes colorless colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes historic keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored names subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].filter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'winEffects[].filterQuotas[]': 'count filter',
    'winEffects[].filterQuotas[].filter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'winEffects[].filterQuotas[].filter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'winEffects[].gold':
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'winEffects[].gold.abilities[]': 'condition cost effects kind modification optional scope subtype',
    'winEffects[].gold.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'winEffects[].gold.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'winEffects[].gold.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'winEffects[].gold.abilities[].cost.discardMatching': 'count filter relation',
    'winEffects[].gold.abilities[].cost.mana': 'B G R U W generic hasX hybrid xSymbols',
    'winEffects[].gold.abilities[].cost.removeCounter': 'count counter',
    'winEffects[].gold.abilities[].cost.sacrificeMatching': 'count excludeSource filter nontoken',
    'winEffects[].gold.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].gold.abilities[].cost.sacrificeOther': 'count subtype',
    'winEffects[].gold.abilities[].cost.tapMatching': 'count filter',
    'winEffects[].gold.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].gold.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target token toughness',
    'winEffects[].gold.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'winEffects[].gold.abilities[].effects[].amount.among': 'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].gold.abilities[].effects[].count': 'among counters excludeSource filter kind subtype whose',
    'winEffects[].gold.abilities[].effects[].count.among': 'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].effects[].count.filter': 'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].effects[].power': 'among counters excludeSource filter kind subtype whose',
    'winEffects[].gold.abilities[].effects[].power.among': 'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].effects[].power.filter': 'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].gold.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].gold.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'winEffects[].gold.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].gold.abilities[].effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'winEffects[].gold.abilities[].effects[].token':
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'winEffects[].gold.abilities[].effects[].token.abilities[]':
      'condition cost effects kind modification optional scope subtype',
    'winEffects[].gold.abilities[].effects[].token.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'winEffects[].gold.abilities[].effects[].token.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'winEffects[].gold.abilities[].effects[].token.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'winEffects[].gold.abilities[].effects[].token.abilities[].cost.discardMatching': 'count filter relation',
    'winEffects[].gold.abilities[].effects[].token.abilities[].cost.mana':
      'B G R U W generic hasX hybrid xSymbols',
    'winEffects[].gold.abilities[].effects[].token.abilities[].cost.removeCounter': 'count counter',
    'winEffects[].gold.abilities[].effects[].token.abilities[].cost.sacrificeMatching':
      'count excludeSource filter nontoken',
    'winEffects[].gold.abilities[].effects[].token.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].gold.abilities[].effects[].token.abilities[].cost.sacrificeOther': 'count subtype',
    'winEffects[].gold.abilities[].effects[].token.abilities[].cost.tapMatching': 'count filter',
    'winEffects[].gold.abilities[].effects[].token.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].gold.abilities[].effects[].token.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'winEffects[].gold.abilities[].effects[].token.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'winEffects[].gold.abilities[].effects[].token.abilities[].effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].effects[].token.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].gold.abilities[].effects[].token.abilities[].effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].gold.abilities[].effects[].token.abilities[].effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].effects[].token.abilities[].effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].effects[].token.abilities[].effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].gold.abilities[].effects[].token.abilities[].effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].effects[].token.abilities[].effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].effects[].token.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].gold.abilities[].effects[].token.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].gold.abilities[].effects[].token.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'winEffects[].gold.abilities[].effects[].token.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].gold.abilities[].effects[].token.abilities[].effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'winEffects[].gold.abilities[].effects[].token.abilities[].effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].gold.abilities[].effects[].token.abilities[].effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].effects[].token.abilities[].effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].effects[].token.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'winEffects[].gold.abilities[].effects[].token.abilities[].modification.ability':
      'condition effects kind optional',
    'winEffects[].gold.abilities[].effects[].token.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'winEffects[].gold.abilities[].effects[].token.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'winEffects[].gold.abilities[].effects[].token.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].effects[].token.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].gold.abilities[].effects[].token.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].gold.abilities[].effects[].token.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].effects[].token.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].effects[].token.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].gold.abilities[].effects[].token.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].effects[].token.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].effects[].token.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].gold.abilities[].effects[].token.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].gold.abilities[].effects[].token.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'winEffects[].gold.abilities[].effects[].token.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].gold.abilities[].effects[].token.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'winEffects[].gold.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].gold.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].effects[].token.abilities[].modification.anyOf[]': 'keyword kind landType',
    'winEffects[].gold.abilities[].effects[].token.abilities[].modification.blocker':
      'colors excludeColors excludeKeywords keywords',
    'winEffects[].gold.abilities[].effects[].token.abilities[].modification.each':
      'counters excludeSource filter kind subtype whose zone',
    'winEffects[].gold.abilities[].effects[].token.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].gold.abilities[].effects[].token.abilities[].modification.grants[]':
      'keyword kind landType quality',
    'winEffects[].gold.abilities[].effects[].token.abilities[].modification.grants[].quality':
      'color kind subtype',
    'winEffects[].gold.abilities[].effects[].token.abilities[].modification.sourceFilter':
      'cardTypes colors controller',
    'winEffects[].gold.abilities[].effects[].token.characteristicPowerToughness': 'kind subtype',
    'winEffects[].gold.abilities[].effects[].token.creationPowerToughness': 'kind',
    'winEffects[].gold.abilities[].effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].gold.abilities[].effects[].toughness.among': 'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].effects[].toughness.filter': 'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'winEffects[].gold.abilities[].modification.ability': 'condition effects kind optional',
    'winEffects[].gold.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target token toughness',
    'winEffects[].gold.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'winEffects[].gold.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].gold.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].gold.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].gold.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].gold.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].gold.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'winEffects[].gold.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].gold.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'winEffects[].gold.abilities[].modification.ability.effects[].token':
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[]':
      'condition cost effects kind modification optional scope subtype',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].cost.discardMatching':
      'count filter relation',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].cost.mana':
      'B G R U W generic hasX hybrid xSymbols',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].cost.removeCounter':
      'count counter',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeMatching':
      'count excludeSource filter nontoken',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeOther':
      'count subtype',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].cost.tapMatching':
      'count filter',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability':
      'condition effects kind optional',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.anyOf[]':
      'keyword kind landType',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.blocker':
      'colors excludeColors excludeKeywords keywords',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.each':
      'counters excludeSource filter kind subtype whose zone',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.grants[]':
      'keyword kind landType quality',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.grants[].quality':
      'color kind subtype',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.abilities[].modification.sourceFilter':
      'cardTypes colors controller',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.characteristicPowerToughness':
      'kind subtype',
    'winEffects[].gold.abilities[].modification.ability.effects[].token.creationPowerToughness': 'kind',
    'winEffects[].gold.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].gold.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].gold.abilities[].modification.anyOf[]': 'keyword kind landType',
    'winEffects[].gold.abilities[].modification.blocker': 'colors excludeColors excludeKeywords keywords',
    'winEffects[].gold.abilities[].modification.each':
      'counters excludeSource filter kind subtype whose zone',
    'winEffects[].gold.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].gold.abilities[].modification.grants[]': 'keyword kind landType quality',
    'winEffects[].gold.abilities[].modification.grants[].quality': 'color kind subtype',
    'winEffects[].gold.abilities[].modification.sourceFilter': 'cardTypes colors controller',
    'winEffects[].gold.characteristicPowerToughness': 'kind subtype',
    'winEffects[].gold.creationPowerToughness': 'kind',
    'winEffects[].outcome': 'kind',
    'winEffects[].power':
      'among cardTypes color combat counters each excludeSource filter kind negative printed printedReminder rate subtype whose zone',
    'winEffects[].power.among': 'cardTypes keywordAbilities names subtypes',
    'winEffects[].power.each': 'combat counters excludeSource filter kind printed subtype whose zone',
    'winEffects[].power.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names subtypes supertypes',
    'winEffects[].power.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].recipientCondition': 'color kind',
    'winEffects[].returnAtNextEndStep': 'tapped under',
    'winEffects[].sameNameCohort': 'excludedName',
    'winEffects[].scopeAmount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'winEffects[].scopeAmount.among': 'cardTypes keywordAbilities names subtypes',
    'winEffects[].scopeAmount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].silver':
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'winEffects[].silver.abilities[]': 'condition cost effects kind modification optional scope subtype',
    'winEffects[].silver.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'winEffects[].silver.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'winEffects[].silver.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'winEffects[].silver.abilities[].cost.discardMatching': 'count filter relation',
    'winEffects[].silver.abilities[].cost.mana': 'B G R U W generic hasX hybrid xSymbols',
    'winEffects[].silver.abilities[].cost.removeCounter': 'count counter',
    'winEffects[].silver.abilities[].cost.sacrificeMatching': 'count excludeSource filter nontoken',
    'winEffects[].silver.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].silver.abilities[].cost.sacrificeOther': 'count subtype',
    'winEffects[].silver.abilities[].cost.tapMatching': 'count filter',
    'winEffects[].silver.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].silver.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target token toughness',
    'winEffects[].silver.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'winEffects[].silver.abilities[].effects[].amount.among': 'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].silver.abilities[].effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].silver.abilities[].effects[].count.among': 'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].effects[].count.filter': 'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].silver.abilities[].effects[].power.among': 'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].effects[].power.filter': 'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].silver.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].silver.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'winEffects[].silver.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].silver.abilities[].effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'winEffects[].silver.abilities[].effects[].token':
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'winEffects[].silver.abilities[].effects[].token.abilities[]':
      'condition cost effects kind modification optional scope subtype',
    'winEffects[].silver.abilities[].effects[].token.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'winEffects[].silver.abilities[].effects[].token.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'winEffects[].silver.abilities[].effects[].token.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'winEffects[].silver.abilities[].effects[].token.abilities[].cost.discardMatching':
      'count filter relation',
    'winEffects[].silver.abilities[].effects[].token.abilities[].cost.mana':
      'B G R U W generic hasX hybrid xSymbols',
    'winEffects[].silver.abilities[].effects[].token.abilities[].cost.removeCounter': 'count counter',
    'winEffects[].silver.abilities[].effects[].token.abilities[].cost.sacrificeMatching':
      'count excludeSource filter nontoken',
    'winEffects[].silver.abilities[].effects[].token.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].silver.abilities[].effects[].token.abilities[].cost.sacrificeOther': 'count subtype',
    'winEffects[].silver.abilities[].effects[].token.abilities[].cost.tapMatching': 'count filter',
    'winEffects[].silver.abilities[].effects[].token.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].silver.abilities[].effects[].token.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'winEffects[].silver.abilities[].effects[].token.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'winEffects[].silver.abilities[].effects[].token.abilities[].effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].effects[].token.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].silver.abilities[].effects[].token.abilities[].effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].silver.abilities[].effects[].token.abilities[].effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].effects[].token.abilities[].effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].effects[].token.abilities[].effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].silver.abilities[].effects[].token.abilities[].effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].effects[].token.abilities[].effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].effects[].token.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].silver.abilities[].effects[].token.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].silver.abilities[].effects[].token.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'winEffects[].silver.abilities[].effects[].token.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].silver.abilities[].effects[].token.abilities[].effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'winEffects[].silver.abilities[].effects[].token.abilities[].effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].silver.abilities[].effects[].token.abilities[].effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].effects[].token.abilities[].effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].effects[].token.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'winEffects[].silver.abilities[].effects[].token.abilities[].modification.ability':
      'condition effects kind optional',
    'winEffects[].silver.abilities[].effects[].token.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'winEffects[].silver.abilities[].effects[].token.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'winEffects[].silver.abilities[].effects[].token.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].effects[].token.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].silver.abilities[].effects[].token.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].silver.abilities[].effects[].token.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].effects[].token.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].effects[].token.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].silver.abilities[].effects[].token.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].effects[].token.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].effects[].token.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].silver.abilities[].effects[].token.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].silver.abilities[].effects[].token.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'winEffects[].silver.abilities[].effects[].token.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].silver.abilities[].effects[].token.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'winEffects[].silver.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].silver.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].effects[].token.abilities[].modification.anyOf[]':
      'keyword kind landType',
    'winEffects[].silver.abilities[].effects[].token.abilities[].modification.blocker':
      'colors excludeColors excludeKeywords keywords',
    'winEffects[].silver.abilities[].effects[].token.abilities[].modification.each':
      'counters excludeSource filter kind subtype whose zone',
    'winEffects[].silver.abilities[].effects[].token.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].silver.abilities[].effects[].token.abilities[].modification.grants[]':
      'keyword kind landType quality',
    'winEffects[].silver.abilities[].effects[].token.abilities[].modification.grants[].quality':
      'color kind subtype',
    'winEffects[].silver.abilities[].effects[].token.abilities[].modification.sourceFilter':
      'cardTypes colors controller',
    'winEffects[].silver.abilities[].effects[].token.characteristicPowerToughness': 'kind subtype',
    'winEffects[].silver.abilities[].effects[].token.creationPowerToughness': 'kind',
    'winEffects[].silver.abilities[].effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].silver.abilities[].effects[].toughness.among': 'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].effects[].toughness.filter': 'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'winEffects[].silver.abilities[].modification.ability': 'condition effects kind optional',
    'winEffects[].silver.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target token toughness',
    'winEffects[].silver.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'winEffects[].silver.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].silver.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].silver.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].silver.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].silver.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].silver.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'winEffects[].silver.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].silver.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'winEffects[].silver.abilities[].modification.ability.effects[].token':
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[]':
      'condition cost effects kind modification optional scope subtype',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].cost.discardMatching':
      'count filter relation',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].cost.mana':
      'B G R U W generic hasX hybrid xSymbols',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].cost.removeCounter':
      'count counter',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeMatching':
      'count excludeSource filter nontoken',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeOther':
      'count subtype',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].cost.tapMatching':
      'count filter',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability':
      'condition effects kind optional',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.anyOf[]':
      'keyword kind landType',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.blocker':
      'colors excludeColors excludeKeywords keywords',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.each':
      'counters excludeSource filter kind subtype whose zone',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.grants[]':
      'keyword kind landType quality',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.grants[].quality':
      'color kind subtype',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.abilities[].modification.sourceFilter':
      'cardTypes colors controller',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.characteristicPowerToughness':
      'kind subtype',
    'winEffects[].silver.abilities[].modification.ability.effects[].token.creationPowerToughness': 'kind',
    'winEffects[].silver.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].silver.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].silver.abilities[].modification.anyOf[]': 'keyword kind landType',
    'winEffects[].silver.abilities[].modification.blocker': 'colors excludeColors excludeKeywords keywords',
    'winEffects[].silver.abilities[].modification.each':
      'counters excludeSource filter kind subtype whose zone',
    'winEffects[].silver.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].silver.abilities[].modification.grants[]': 'keyword kind landType quality',
    'winEffects[].silver.abilities[].modification.grants[].quality': 'color kind subtype',
    'winEffects[].silver.abilities[].modification.sourceFilter': 'cardTypes colors controller',
    'winEffects[].silver.characteristicPowerToughness': 'kind subtype',
    'winEffects[].silver.creationPowerToughness': 'kind',
    'winEffects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].target': 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'winEffects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].target.restriction': 'counter keyword kind power printedThatHas toughness',
    'winEffects[].token':
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'winEffects[].token.abilities[]': 'condition cost effects kind modification optional scope subtype',
    'winEffects[].token.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'winEffects[].token.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'winEffects[].token.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'winEffects[].token.abilities[].cost.discardMatching': 'count filter relation',
    'winEffects[].token.abilities[].cost.mana': 'B G R U W generic hasX hybrid xSymbols',
    'winEffects[].token.abilities[].cost.removeCounter': 'count counter',
    'winEffects[].token.abilities[].cost.sacrificeMatching': 'count excludeSource filter nontoken',
    'winEffects[].token.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].token.abilities[].cost.sacrificeOther': 'count subtype',
    'winEffects[].token.abilities[].cost.tapMatching': 'count filter',
    'winEffects[].token.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].token.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target token toughness',
    'winEffects[].token.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'winEffects[].token.abilities[].effects[].amount.among': 'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].token.abilities[].effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].token.abilities[].effects[].count.among': 'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].effects[].count.filter': 'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].token.abilities[].effects[].power.among': 'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].effects[].power.filter': 'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].token.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].token.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'winEffects[].token.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].token.abilities[].effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'winEffects[].token.abilities[].effects[].token':
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'winEffects[].token.abilities[].effects[].token.abilities[]':
      'condition cost effects kind modification optional scope subtype',
    'winEffects[].token.abilities[].effects[].token.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'winEffects[].token.abilities[].effects[].token.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'winEffects[].token.abilities[].effects[].token.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'winEffects[].token.abilities[].effects[].token.abilities[].cost.discardMatching':
      'count filter relation',
    'winEffects[].token.abilities[].effects[].token.abilities[].cost.mana':
      'B G R U W generic hasX hybrid xSymbols',
    'winEffects[].token.abilities[].effects[].token.abilities[].cost.removeCounter': 'count counter',
    'winEffects[].token.abilities[].effects[].token.abilities[].cost.sacrificeMatching':
      'count excludeSource filter nontoken',
    'winEffects[].token.abilities[].effects[].token.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].token.abilities[].effects[].token.abilities[].cost.sacrificeOther': 'count subtype',
    'winEffects[].token.abilities[].effects[].token.abilities[].cost.tapMatching': 'count filter',
    'winEffects[].token.abilities[].effects[].token.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].token.abilities[].effects[].token.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'winEffects[].token.abilities[].effects[].token.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'winEffects[].token.abilities[].effects[].token.abilities[].effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].effects[].token.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].token.abilities[].effects[].token.abilities[].effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].token.abilities[].effects[].token.abilities[].effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].effects[].token.abilities[].effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].effects[].token.abilities[].effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].token.abilities[].effects[].token.abilities[].effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].effects[].token.abilities[].effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].effects[].token.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].token.abilities[].effects[].token.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].token.abilities[].effects[].token.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'winEffects[].token.abilities[].effects[].token.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].token.abilities[].effects[].token.abilities[].effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'winEffects[].token.abilities[].effects[].token.abilities[].effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].token.abilities[].effects[].token.abilities[].effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].effects[].token.abilities[].effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].effects[].token.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'winEffects[].token.abilities[].effects[].token.abilities[].modification.ability':
      'condition effects kind optional',
    'winEffects[].token.abilities[].effects[].token.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'winEffects[].token.abilities[].effects[].token.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'winEffects[].token.abilities[].effects[].token.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].effects[].token.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].token.abilities[].effects[].token.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].token.abilities[].effects[].token.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].effects[].token.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].effects[].token.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].token.abilities[].effects[].token.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].effects[].token.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].effects[].token.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].token.abilities[].effects[].token.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].token.abilities[].effects[].token.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'winEffects[].token.abilities[].effects[].token.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].token.abilities[].effects[].token.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'winEffects[].token.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].token.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].effects[].token.abilities[].modification.anyOf[]':
      'keyword kind landType',
    'winEffects[].token.abilities[].effects[].token.abilities[].modification.blocker':
      'colors excludeColors excludeKeywords keywords',
    'winEffects[].token.abilities[].effects[].token.abilities[].modification.each':
      'counters excludeSource filter kind subtype whose zone',
    'winEffects[].token.abilities[].effects[].token.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].token.abilities[].effects[].token.abilities[].modification.grants[]':
      'keyword kind landType quality',
    'winEffects[].token.abilities[].effects[].token.abilities[].modification.grants[].quality':
      'color kind subtype',
    'winEffects[].token.abilities[].effects[].token.abilities[].modification.sourceFilter':
      'cardTypes colors controller',
    'winEffects[].token.abilities[].effects[].token.characteristicPowerToughness': 'kind subtype',
    'winEffects[].token.abilities[].effects[].token.creationPowerToughness': 'kind',
    'winEffects[].token.abilities[].effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].token.abilities[].effects[].toughness.among': 'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].effects[].toughness.filter': 'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'winEffects[].token.abilities[].modification.ability': 'condition effects kind optional',
    'winEffects[].token.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target token toughness',
    'winEffects[].token.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'winEffects[].token.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].token.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].token.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].token.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].token.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].token.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'winEffects[].token.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].token.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'winEffects[].token.abilities[].modification.ability.effects[].token':
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[]':
      'condition cost effects kind modification optional scope subtype',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].cost.discardMatching':
      'count filter relation',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].cost.mana':
      'B G R U W generic hasX hybrid xSymbols',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].cost.removeCounter':
      'count counter',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeMatching':
      'count excludeSource filter nontoken',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeOther':
      'count subtype',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].cost.tapMatching':
      'count filter',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability':
      'condition effects kind optional',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.anyOf[]':
      'keyword kind landType',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.blocker':
      'colors excludeColors excludeKeywords keywords',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.each':
      'counters excludeSource filter kind subtype whose zone',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.grants[]':
      'keyword kind landType quality',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.grants[].quality':
      'color kind subtype',
    'winEffects[].token.abilities[].modification.ability.effects[].token.abilities[].modification.sourceFilter':
      'cardTypes colors controller',
    'winEffects[].token.abilities[].modification.ability.effects[].token.characteristicPowerToughness':
      'kind subtype',
    'winEffects[].token.abilities[].modification.ability.effects[].token.creationPowerToughness': 'kind',
    'winEffects[].token.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'winEffects[].token.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'winEffects[].token.abilities[].modification.anyOf[]': 'keyword kind landType',
    'winEffects[].token.abilities[].modification.blocker': 'colors excludeColors excludeKeywords keywords',
    'winEffects[].token.abilities[].modification.each':
      'counters excludeSource filter kind subtype whose zone',
    'winEffects[].token.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].token.abilities[].modification.grants[]': 'keyword kind landType quality',
    'winEffects[].token.abilities[].modification.grants[].quality': 'color kind subtype',
    'winEffects[].token.abilities[].modification.sourceFilter': 'cardTypes colors controller',
    'winEffects[].token.characteristicPowerToughness': 'kind subtype',
    'winEffects[].token.creationPowerToughness': 'kind',
    'winEffects[].toughness':
      'among cardTypes color combat counters each excludeSource filter kind negative printed printedReminder rate subtype whose zone',
    'winEffects[].toughness.among': 'cardTypes keywordAbilities names subtypes',
    'winEffects[].toughness.each': 'combat counters excludeSource filter kind printed subtype whose zone',
    'winEffects[].toughness.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names subtypes supertypes',
    'winEffects[].toughness.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'winEffects[].unlessCost': 'B G R U W generic hasX hybrid kind xSymbols',
  },
  gainControl: {
    '': 'duration kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  gainControlUntilEndOfTurn: {
    '': 'kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  gainLife: {
    '': 'amount amountFrom kind onlyIfCounterRemovedThisResolution target',
    amount:
      'among cardTypes color combat counters each excludeSource filter kind printed printedReminder rate subtype whose zone',
    'amount.among': 'cardTypes keywordAbilities names subtypes',
    'amount.each': 'combat counters excludeSource filter kind printed subtype whose zone',
    'amount.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names subtypes supertypes',
    'amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  grantKeywordUntilEndOfTurn: {
    '': 'additionalKeywords duration excludeSource keyword kind onlyIf onlyIfSubtype printedJoinedBeforePump printedJoinedWithPump printedReminder printedReminderAtParagraphEnd printedSubject printedSubtypeCreatures removeKeywordAbility scope scopeFilter target',
    scopeFilter:
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  grantProtectionFromChosenColorUntilEndOfTurn: {
    '': 'fatefulHour kind printedReminder printedSubject target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  grantChosenKeywordUntilEndOfTurn: {
    '': 'keywords kind printedSubject target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  removeAllCounters: {
    '': 'counter kind printedPronoun target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  additionalCombatPhase: {
    '': 'kind',
  },
  transformSelf: {
    '': 'ifCreatureCardDiscardedThisWay kind onlyIf printedSourceReference tapFirst unattachFirst untapAfter untapFirst',
    onlyIf: 'condition',
    'onlyIf.condition': 'kind delta',
  },
  revealTopCardMayPlayOrExile: { '': 'kind' },
  revealTopCardBranchByType: { '': 'creatureToken kind otherGainLife' },
  eachPlayerDiscardsHandDrawsGreatest: { '': 'kind' },
  chooseCardInHandDiscardRest: { '': 'kind target' },
  setCreatureCharacteristicsUntilEndOfTurn: {
    '': 'colors grantKeywords kind loseAllAbilities power subtypes target toughness',
  },
  sacrificeSelfAtEndOfCombat: { '': 'kind target' },
  skipNextCombatPhase: { '': 'kind target' },
  endTheTurn: { '': 'kind' },
  drawCardsWhenCreatureDealsCombatDamageThisTurn: { '': 'kind target' },
  controlPlayerNextTurn: { '': 'kind target' },
  searchZonesForCardAndAttach: { '': 'filter kind target zones' },
  searchLibraryForCopiesOfControlledCreatures: { '': 'kind' },
  scrambleControl: { '': 'filter kind untap' },
  putSourceCardOnTopOfLibrary: { '': 'kind' },
  transformMatching: {
    '': 'filter kind printedReminderAtParagraphEnd',
    filter: 'subtypes',
  },
  preventCombatDamageExceptBySubtypes: {
    '': 'excludedSubtypes kind',
  },
  dealDamageToTargetAndControlledCreature: {
    '': 'amount creatureAmount kind opponentPlayerOrPlaneswalkerOnly target',
    amount:
      'among cardTypes color combat counters each excludeSource filter kind printed printedReminder rate subtype whose zone',
    'amount.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    creatureAmount:
      'among cardTypes color combat counters each excludeSource filter kind printed printedReminder rate subtype whose zone',
    'creatureAmount.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp manaValueEqualsChosenX maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  moveCounter: {
    '': 'counter destination kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'count counter keyword kind power printedThatHas subtype toughness',
  },
  moveAura: {
    '': 'kind sameController target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'count counter keyword kind power printedThatHas subtype toughness',
  },
  revealTopCardLandToBattlefieldOrHand: {
    '': 'kind',
  },
  searchLibraryExileThenOpponentMayReturnOrDraw: {
    '': 'drawCount kind',
  },
  lookAtTopPutMatchingToBattlefield: {
    '': 'count kind',
  },
  lookAtTopRevealToHandRestBottom: {
    '': 'count filter kind reveal take',
    filter:
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
  },
  returnAllFromYourGraveyardToHand: {
    '': 'kind',
  },
  grantNoMaximumHandSizeForRestOfGame: {
    '': 'kind',
  },
  lookAtTopMayCastFree: {
    '': 'filter kind',
    filter:
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
  },
  becomeCopyOfTargetExceptSelfAbility: {
    '': 'kind optional target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp manaValueEqualsChosenX maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  animateTargetArtifact: {
    '': 'kind power target toughness',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp manaValueEqualsChosenX maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  createTokenCopyOfTriggeringObject: {
    '': 'kind mayPay',
  },
  imprintEachPlayerTopCards: {
    '': 'count kind',
  },
  exileTriggeringSpellMayCastOtherLinked: {
    '': 'kind',
  },
  attachTargetEquipmentToTargetCreature: {
    '': 'kind',
  },
  preventCombatDamageToPlayers: { '': 'kind' },
  preventNextCombatDamageToYou: { '': 'amount kind' },
  creaturesAttackThisTurnIfAble: { '': 'kind players' },
  returnCreatureFromGraveyardHasteExile: {
    '': 'kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
  },
  putTargetGraveyardCardsOnBottomOfLibrary: {
    '': 'kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
  },
  addManaDevotionChosenColor: { '': 'kind printedReminder' },
  revealHandDevotionChooseDiscard: {
    '': 'color kind printedReminder target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
  },
  tapBlockedByAtEndOfCombat: {
    '': 'kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
  },
  grantTriggeredAbilityUntilEndOfTurn: {
    '': 'kind target trigger',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
  },
  becomeBasicLandType: {
    '': 'kind landType target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
  },
  becomeCopyOfTargetCreature: {
    '': 'kind optional target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
  },
  dealDamageToEachOpponentEqualToHandSize: { '': 'kind' },
  exileTargetAndControllerDraws: {
    '': 'count kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
  },
  giveControlToOpponent: {
    '': 'kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
  },
  exileTopLibraryFaceDownLinked: { '': 'kind' },
  turnFaceUpPutPermanentsFromLinkedExile: { '': 'kind' },
  putLinkedExiledCreatureOntoBattlefield: { '': 'kind subtype' },
  exileTopAndCastAnyColorGainLife: {
    '': 'kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
  },
  chooseNonlandFromOpponentGraveyardOrHandExileCastAnyColor: {
    '': 'kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
  },
  returnEnchantedAndSelfAtEndStep: { '': 'kind' },
  returnAllCreatureCardsFromEachGraveyardToHand: { '': 'kind' },
  pumpSelfOrEnchantedUntilEndOfTurn: { '': 'kind power printedIt toughness' },
  exileTargetsCreateTokenPerController: {
    '': 'kind target token',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
  },
  counterSpellCreateToken: { '': 'kind spellFilter token' },
  createTokenEachOpponent: { '': 'count kind token' },
  investigate: {
    '': 'count kind printedReminder',
  },
  keepPermanentOfEachTypeThenSacrificeRest: {
    '': 'kind',
  },
  givePoisonCounters: {
    '': 'count kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  blocksSourceThisTurnIfAble: {
    '': 'kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  canBlockAdditionalCreatureThisTurn: {
    '': 'kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  mustBeBlockedThisTurnIfAble: {
    '': 'kind printedJoinedWithPrevious scope scopeFilter target',
    scopeFilter:
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  watchCreatureDiesThisTurn: {
    '': 'delayedEffect kind printedOpponentControls target',
    delayedEffect: 'amount count kind',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  cantBlockSourceThisTurn: {
    '': 'kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  sacrificeSelfIfEnchantedCreatureHasCounters: {
    '': 'atLeast counter kind printedThen target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  loseGame: {
    '': 'kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  loseLife: {
    '': 'amount amountFrom kind players target',
    amount:
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'amount.among': 'cardTypes keywordAbilities names subtypes',
    'amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  millCards: {
    '': 'count kind printedImperative printedOneCardReminder printedReminder printedVariable target',
    count:
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'count.among': 'cardTypes keywordAbilities names subtypes',
    'count.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  moveSourceLinkedExile: {
    '': 'destination kind plural',
  },
  searchLibraryThenOwnerNamesCard: {
    '': 'kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  nameNonlandCardAndExileMatchingOpponentZones: {
    '': 'kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  petrifyCreature: {
    '': 'kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  playRandomHandCardWithoutPayingManaCost: {
    '': 'kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  populate: {
    '': 'kind',
  },
  preventAllDamageToTarget: {
    '': 'kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  preventAllDamageToYouAndCreaturesYouControl: {
    '': 'allCreaturesOnly kind',
  },
  preventCombatDamage: {
    '': 'kind',
  },
  preventCombatDamageToYou: {
    '': 'kind',
  },
  transformCreatureUntilEndOfTurn: {
    '': 'colors kind power scope subtypes target toughness',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  preventNextDamage: {
    '': 'amount kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  redirectNextDamageFromChosenSource: {
    '': 'amount kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  preventNextDamageToYouAndRetaliate: {
    '': 'amount kind target',
    amount:
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'amount.among': 'cardTypes keywordAbilities names subtypes',
    'amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  proliferate: {
    '': 'kind printedReminder printedThen',
  },
  protectSpellsAndCreaturesFromSpellColorsThisTurn: {
    '': 'colors kind',
  },
  pumpUntilEndOfTurn: {
    '': 'additionalKeywords duration excludeReferent excludeSource keyword kind power printedDurationFirst printedReminder printedSubtypeCreatures scope scopeFilter target toughness',
    power:
      'among cardTypes color combat counters each excludeSource filter kind negative printed printedReminder rate subtype whose zone',
    'power.among': 'cardTypes keywordAbilities names subtypes',
    'power.each': 'combat counters excludeSource filter kind printed subtype whose zone',
    'power.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names subtypes supertypes',
    'power.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    scopeFilter:
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
    toughness:
      'among cardTypes color combat counters each excludeSource filter kind negative printed printedReminder rate subtype whose zone',
    'toughness.among': 'cardTypes keywordAbilities names subtypes',
    'toughness.each': 'combat counters excludeSource filter kind printed subtype whose zone',
    'toughness.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names subtypes supertypes',
    'toughness.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
  },
  putCounters: {
    '': 'count counter division grantFlyingUntilYourNextTurn keyword kind recipientCondition scope scopeFilter target timing',
    count:
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    division: 'kind',
    'count.among': 'cardTypes keywordAbilities names subtypes',
    'count.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    recipientCondition: 'color kind',
    scopeFilter:
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  putDepartedSourceOnTopOfOwnerLibrary: {
    '': 'bottom kind',
  },
  putOnLibrary: {
    '': 'kind position target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  putSourceAndTargetOnOwnersLibrariesThenShuffle: {
    '': 'kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  putThreeCountersAndAnimateArtifact: {
    '': 'kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  regeneratePermanent: {
    '': 'kind printedAll printedReminder printedSubtypeCreatures scope scopeFilter target',
    scopeFilter:
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  reorderTopLibrary: {
    '': 'count kind mayShuffle',
  },
  returnDepartedSourceToOwnerHand: {
    '': 'kind',
  },
  returnFromGraveyard: {
    '': 'alsoBecomes control destination entersWithCountersIf fromBattlefieldThisTurn ifManaValueAtMost kind players scope target withSacrificedAtNextUpkeep',
    alsoBecomes: 'colors subtypes',
    entersWithCountersIf: 'abilityWord condition count counter',
    'entersWithCountersIf.condition': 'kind count comparison threshold',
    ifManaValueAtMost:
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'ifManaValueAtMost.among': 'cardTypes keywordAbilities names subtypes',
    'ifManaValueAtMost.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  returnSourceAuraAttached: {
    '': 'kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  returnSourceFromGraveyard: {
    '': 'destination kind',
  },
  returnToHand: {
    '': 'excludeSource excludeSubtypes includeControlledAttachedAuras kind scope scopeFilter target withoutPlusOneCounter',
    scopeFilter:
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  revealHand: {
    '': 'kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  revealRandomCardFromHand: {
    '': 'kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  revealTopCardMayCastSharingType: {
    '': 'kind',
  },
  revealTopCardToHand: {
    '': 'kind',
  },
  revealTopCards: {
    '': 'count kind',
  },
  exileTopCardsMayPlay: {
    '': 'count duration filter kind permission printedIfNonlandThisTurn printedImpulsePhrasing printedMayPlayThisTurn printedReminder withoutPayingManaCost',
    filter:
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'filter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
  },
  exileTopCardsPutOntoBattlefield: {
    '': 'count filter kind',
    filter:
      'allCardTypes cardTypes colors colorless excludeCardTypes historic keywords names subtypes supertypes',
  },
  canAttackThisTurnAsThoughNoDefender: {
    '': 'kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
  },
  revealTopCardsToHandMatching: {
    '': 'count filter kind',
    filter:
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'filter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
  },
  revealUntilCreatureCards: {
    '': 'count kind',
    count:
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'count.among': 'cardTypes keywordAbilities names subtypes',
    'count.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
  },
  rollForLootBox: {
    '': 'bonus bronze gold kind silver',
    bronze:
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'bronze.abilities[]': 'condition cost effects kind modification optional scope subtype',
    'bronze.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'bronze.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'bronze.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'bronze.abilities[].cost.discardMatching': 'count filter relation',
    'bronze.abilities[].cost.mana': 'B G R U W generic hasX hybrid xSymbols',
    'bronze.abilities[].cost.removeCounter': 'count counter',
    'bronze.abilities[].cost.sacrificeMatching': 'count excludeSource filter nontoken',
    'bronze.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'bronze.abilities[].cost.sacrificeOther': 'count subtype',
    'bronze.abilities[].cost.tapMatching': 'count filter',
    'bronze.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'bronze.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target token toughness',
    'bronze.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'bronze.abilities[].effects[].amount.among': 'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'bronze.abilities[].effects[].count': 'among counters excludeSource filter kind subtype whose',
    'bronze.abilities[].effects[].count.among': 'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].effects[].count.filter': 'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].effects[].power': 'among counters excludeSource filter kind subtype whose',
    'bronze.abilities[].effects[].power.among': 'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].effects[].power.filter': 'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'bronze.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'bronze.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'bronze.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'bronze.abilities[].effects[].target.restriction': 'counter keyword kind power printedThatHas toughness',
    'bronze.abilities[].effects[].token':
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'bronze.abilities[].effects[].token.abilities[]':
      'condition cost effects kind modification optional scope subtype',
    'bronze.abilities[].effects[].token.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'bronze.abilities[].effects[].token.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'bronze.abilities[].effects[].token.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'bronze.abilities[].effects[].token.abilities[].cost.discardMatching': 'count filter relation',
    'bronze.abilities[].effects[].token.abilities[].cost.mana': 'B G R U W generic hasX hybrid xSymbols',
    'bronze.abilities[].effects[].token.abilities[].cost.removeCounter': 'count counter',
    'bronze.abilities[].effects[].token.abilities[].cost.sacrificeMatching':
      'count excludeSource filter nontoken',
    'bronze.abilities[].effects[].token.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'bronze.abilities[].effects[].token.abilities[].cost.sacrificeOther': 'count subtype',
    'bronze.abilities[].effects[].token.abilities[].cost.tapMatching': 'count filter',
    'bronze.abilities[].effects[].token.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'bronze.abilities[].effects[].token.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'bronze.abilities[].effects[].token.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'bronze.abilities[].effects[].token.abilities[].effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].effects[].token.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'bronze.abilities[].effects[].token.abilities[].effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'bronze.abilities[].effects[].token.abilities[].effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].effects[].token.abilities[].effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].effects[].token.abilities[].effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'bronze.abilities[].effects[].token.abilities[].effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].effects[].token.abilities[].effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].effects[].token.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'bronze.abilities[].effects[].token.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'bronze.abilities[].effects[].token.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'bronze.abilities[].effects[].token.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'bronze.abilities[].effects[].token.abilities[].effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'bronze.abilities[].effects[].token.abilities[].effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'bronze.abilities[].effects[].token.abilities[].effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].effects[].token.abilities[].effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].effects[].token.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'bronze.abilities[].effects[].token.abilities[].modification.ability': 'condition effects kind optional',
    'bronze.abilities[].effects[].token.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].effects[].token.abilities[].modification.anyOf[]': 'keyword kind landType',
    'bronze.abilities[].effects[].token.abilities[].modification.blocker':
      'colors excludeColors excludeKeywords keywords',
    'bronze.abilities[].effects[].token.abilities[].modification.each':
      'counters excludeSource filter kind subtype whose zone',
    'bronze.abilities[].effects[].token.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'bronze.abilities[].effects[].token.abilities[].modification.grants[]': 'keyword kind landType quality',
    'bronze.abilities[].effects[].token.abilities[].modification.grants[].quality': 'color kind subtype',
    'bronze.abilities[].effects[].token.abilities[].modification.sourceFilter': 'cardTypes colors controller',
    'bronze.abilities[].effects[].token.characteristicPowerToughness': 'kind subtype',
    'bronze.abilities[].effects[].token.creationPowerToughness': 'kind',
    'bronze.abilities[].effects[].toughness': 'among counters excludeSource filter kind subtype whose',
    'bronze.abilities[].effects[].toughness.among': 'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].effects[].toughness.filter': 'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'bronze.abilities[].modification.ability': 'condition effects kind optional',
    'bronze.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target token toughness',
    'bronze.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'bronze.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'bronze.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'bronze.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'bronze.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'bronze.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'bronze.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'bronze.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'bronze.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'bronze.abilities[].modification.ability.effects[].token':
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'bronze.abilities[].modification.ability.effects[].token.abilities[]':
      'condition cost effects kind modification optional scope subtype',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].cost.discardMatching':
      'count filter relation',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].cost.mana':
      'B G R U W generic hasX hybrid xSymbols',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].cost.removeCounter': 'count counter',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeMatching':
      'count excludeSource filter nontoken',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeOther':
      'count subtype',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].cost.tapMatching': 'count filter',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability':
      'condition effects kind optional',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].modification.anyOf[]':
      'keyword kind landType',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].modification.blocker':
      'colors excludeColors excludeKeywords keywords',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].modification.each':
      'counters excludeSource filter kind subtype whose zone',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].modification.grants[]':
      'keyword kind landType quality',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].modification.grants[].quality':
      'color kind subtype',
    'bronze.abilities[].modification.ability.effects[].token.abilities[].modification.sourceFilter':
      'cardTypes colors controller',
    'bronze.abilities[].modification.ability.effects[].token.characteristicPowerToughness': 'kind subtype',
    'bronze.abilities[].modification.ability.effects[].token.creationPowerToughness': 'kind',
    'bronze.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'bronze.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'bronze.abilities[].modification.anyOf[]': 'keyword kind landType',
    'bronze.abilities[].modification.blocker': 'colors excludeColors excludeKeywords keywords',
    'bronze.abilities[].modification.each': 'counters excludeSource filter kind subtype whose zone',
    'bronze.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'bronze.abilities[].modification.grants[]': 'keyword kind landType quality',
    'bronze.abilities[].modification.grants[].quality': 'color kind subtype',
    'bronze.abilities[].modification.sourceFilter': 'cardTypes colors controller',
    'bronze.characteristicPowerToughness': 'kind subtype',
    'bronze.creationPowerToughness': 'kind',
    gold: 'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'gold.abilities[]': 'condition cost effects kind modification optional scope subtype',
    'gold.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'gold.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'gold.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'gold.abilities[].cost.discardMatching': 'count filter relation',
    'gold.abilities[].cost.mana': 'B G R U W generic hasX hybrid xSymbols',
    'gold.abilities[].cost.removeCounter': 'count counter',
    'gold.abilities[].cost.sacrificeMatching': 'count excludeSource filter nontoken',
    'gold.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'gold.abilities[].cost.sacrificeOther': 'count subtype',
    'gold.abilities[].cost.tapMatching': 'count filter',
    'gold.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'gold.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target token toughness',
    'gold.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'gold.abilities[].effects[].amount.among': 'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'gold.abilities[].effects[].count': 'among counters excludeSource filter kind subtype whose',
    'gold.abilities[].effects[].count.among': 'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].effects[].count.filter': 'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].effects[].power': 'among counters excludeSource filter kind subtype whose',
    'gold.abilities[].effects[].power.among': 'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].effects[].power.filter': 'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'gold.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'gold.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'gold.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'gold.abilities[].effects[].target.restriction': 'counter keyword kind power printedThatHas toughness',
    'gold.abilities[].effects[].token':
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'gold.abilities[].effects[].token.abilities[]':
      'condition cost effects kind modification optional scope subtype',
    'gold.abilities[].effects[].token.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'gold.abilities[].effects[].token.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'gold.abilities[].effects[].token.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'gold.abilities[].effects[].token.abilities[].cost.discardMatching': 'count filter relation',
    'gold.abilities[].effects[].token.abilities[].cost.mana': 'B G R U W generic hasX hybrid xSymbols',
    'gold.abilities[].effects[].token.abilities[].cost.removeCounter': 'count counter',
    'gold.abilities[].effects[].token.abilities[].cost.sacrificeMatching':
      'count excludeSource filter nontoken',
    'gold.abilities[].effects[].token.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'gold.abilities[].effects[].token.abilities[].cost.sacrificeOther': 'count subtype',
    'gold.abilities[].effects[].token.abilities[].cost.tapMatching': 'count filter',
    'gold.abilities[].effects[].token.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'gold.abilities[].effects[].token.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'gold.abilities[].effects[].token.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'gold.abilities[].effects[].token.abilities[].effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].effects[].token.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'gold.abilities[].effects[].token.abilities[].effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'gold.abilities[].effects[].token.abilities[].effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].effects[].token.abilities[].effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].effects[].token.abilities[].effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'gold.abilities[].effects[].token.abilities[].effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].effects[].token.abilities[].effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].effects[].token.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'gold.abilities[].effects[].token.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'gold.abilities[].effects[].token.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'gold.abilities[].effects[].token.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'gold.abilities[].effects[].token.abilities[].effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'gold.abilities[].effects[].token.abilities[].effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'gold.abilities[].effects[].token.abilities[].effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].effects[].token.abilities[].effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].effects[].token.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'gold.abilities[].effects[].token.abilities[].modification.ability': 'condition effects kind optional',
    'gold.abilities[].effects[].token.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'gold.abilities[].effects[].token.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'gold.abilities[].effects[].token.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].effects[].token.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'gold.abilities[].effects[].token.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'gold.abilities[].effects[].token.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].effects[].token.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].effects[].token.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'gold.abilities[].effects[].token.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].effects[].token.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].effects[].token.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'gold.abilities[].effects[].token.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'gold.abilities[].effects[].token.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'gold.abilities[].effects[].token.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'gold.abilities[].effects[].token.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'gold.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'gold.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].effects[].token.abilities[].modification.anyOf[]': 'keyword kind landType',
    'gold.abilities[].effects[].token.abilities[].modification.blocker':
      'colors excludeColors excludeKeywords keywords',
    'gold.abilities[].effects[].token.abilities[].modification.each':
      'counters excludeSource filter kind subtype whose zone',
    'gold.abilities[].effects[].token.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'gold.abilities[].effects[].token.abilities[].modification.grants[]': 'keyword kind landType quality',
    'gold.abilities[].effects[].token.abilities[].modification.grants[].quality': 'color kind subtype',
    'gold.abilities[].effects[].token.abilities[].modification.sourceFilter': 'cardTypes colors controller',
    'gold.abilities[].effects[].token.characteristicPowerToughness': 'kind subtype',
    'gold.abilities[].effects[].token.creationPowerToughness': 'kind',
    'gold.abilities[].effects[].toughness': 'among counters excludeSource filter kind subtype whose',
    'gold.abilities[].effects[].toughness.among': 'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].effects[].toughness.filter': 'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'gold.abilities[].modification.ability': 'condition effects kind optional',
    'gold.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target token toughness',
    'gold.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'gold.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'gold.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'gold.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'gold.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'gold.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'gold.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'gold.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'gold.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'gold.abilities[].modification.ability.effects[].token':
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'gold.abilities[].modification.ability.effects[].token.abilities[]':
      'condition cost effects kind modification optional scope subtype',
    'gold.abilities[].modification.ability.effects[].token.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'gold.abilities[].modification.ability.effects[].token.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'gold.abilities[].modification.ability.effects[].token.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'gold.abilities[].modification.ability.effects[].token.abilities[].cost.discardMatching':
      'count filter relation',
    'gold.abilities[].modification.ability.effects[].token.abilities[].cost.mana':
      'B G R U W generic hasX hybrid xSymbols',
    'gold.abilities[].modification.ability.effects[].token.abilities[].cost.removeCounter': 'count counter',
    'gold.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeMatching':
      'count excludeSource filter nontoken',
    'gold.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'gold.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeOther': 'count subtype',
    'gold.abilities[].modification.ability.effects[].token.abilities[].cost.tapMatching': 'count filter',
    'gold.abilities[].modification.ability.effects[].token.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'gold.abilities[].modification.ability.effects[].token.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'gold.abilities[].modification.ability.effects[].token.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'gold.abilities[].modification.ability.effects[].token.abilities[].effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].modification.ability.effects[].token.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'gold.abilities[].modification.ability.effects[].token.abilities[].effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'gold.abilities[].modification.ability.effects[].token.abilities[].effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].modification.ability.effects[].token.abilities[].effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].modification.ability.effects[].token.abilities[].effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'gold.abilities[].modification.ability.effects[].token.abilities[].effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].modification.ability.effects[].token.abilities[].effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].modification.ability.effects[].token.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'gold.abilities[].modification.ability.effects[].token.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'gold.abilities[].modification.ability.effects[].token.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'gold.abilities[].modification.ability.effects[].token.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'gold.abilities[].modification.ability.effects[].token.abilities[].effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'gold.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'gold.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].modification.ability.effects[].token.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability':
      'condition effects kind optional',
    'gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].modification.ability.effects[].token.abilities[].modification.anyOf[]':
      'keyword kind landType',
    'gold.abilities[].modification.ability.effects[].token.abilities[].modification.blocker':
      'colors excludeColors excludeKeywords keywords',
    'gold.abilities[].modification.ability.effects[].token.abilities[].modification.each':
      'counters excludeSource filter kind subtype whose zone',
    'gold.abilities[].modification.ability.effects[].token.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'gold.abilities[].modification.ability.effects[].token.abilities[].modification.grants[]':
      'keyword kind landType quality',
    'gold.abilities[].modification.ability.effects[].token.abilities[].modification.grants[].quality':
      'color kind subtype',
    'gold.abilities[].modification.ability.effects[].token.abilities[].modification.sourceFilter':
      'cardTypes colors controller',
    'gold.abilities[].modification.ability.effects[].token.characteristicPowerToughness': 'kind subtype',
    'gold.abilities[].modification.ability.effects[].token.creationPowerToughness': 'kind',
    'gold.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'gold.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'gold.abilities[].modification.anyOf[]': 'keyword kind landType',
    'gold.abilities[].modification.blocker': 'colors excludeColors excludeKeywords keywords',
    'gold.abilities[].modification.each': 'counters excludeSource filter kind subtype whose zone',
    'gold.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'gold.abilities[].modification.grants[]': 'keyword kind landType quality',
    'gold.abilities[].modification.grants[].quality': 'color kind subtype',
    'gold.abilities[].modification.sourceFilter': 'cardTypes colors controller',
    'gold.characteristicPowerToughness': 'kind subtype',
    'gold.creationPowerToughness': 'kind',
    silver:
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'silver.abilities[]': 'condition cost effects kind modification optional scope subtype',
    'silver.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'silver.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'silver.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'silver.abilities[].cost.discardMatching': 'count filter relation',
    'silver.abilities[].cost.mana': 'B G R U W generic hasX hybrid xSymbols',
    'silver.abilities[].cost.removeCounter': 'count counter',
    'silver.abilities[].cost.sacrificeMatching': 'count excludeSource filter nontoken',
    'silver.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'silver.abilities[].cost.sacrificeOther': 'count subtype',
    'silver.abilities[].cost.tapMatching': 'count filter',
    'silver.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'silver.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target token toughness',
    'silver.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'silver.abilities[].effects[].amount.among': 'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'silver.abilities[].effects[].count': 'among counters excludeSource filter kind subtype whose',
    'silver.abilities[].effects[].count.among': 'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].effects[].count.filter': 'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].effects[].power': 'among counters excludeSource filter kind subtype whose',
    'silver.abilities[].effects[].power.among': 'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].effects[].power.filter': 'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'silver.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'silver.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'silver.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'silver.abilities[].effects[].target.restriction': 'counter keyword kind power printedThatHas toughness',
    'silver.abilities[].effects[].token':
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'silver.abilities[].effects[].token.abilities[]':
      'condition cost effects kind modification optional scope subtype',
    'silver.abilities[].effects[].token.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'silver.abilities[].effects[].token.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'silver.abilities[].effects[].token.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'silver.abilities[].effects[].token.abilities[].cost.discardMatching': 'count filter relation',
    'silver.abilities[].effects[].token.abilities[].cost.mana': 'B G R U W generic hasX hybrid xSymbols',
    'silver.abilities[].effects[].token.abilities[].cost.removeCounter': 'count counter',
    'silver.abilities[].effects[].token.abilities[].cost.sacrificeMatching':
      'count excludeSource filter nontoken',
    'silver.abilities[].effects[].token.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'silver.abilities[].effects[].token.abilities[].cost.sacrificeOther': 'count subtype',
    'silver.abilities[].effects[].token.abilities[].cost.tapMatching': 'count filter',
    'silver.abilities[].effects[].token.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'silver.abilities[].effects[].token.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'silver.abilities[].effects[].token.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'silver.abilities[].effects[].token.abilities[].effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].effects[].token.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'silver.abilities[].effects[].token.abilities[].effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'silver.abilities[].effects[].token.abilities[].effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].effects[].token.abilities[].effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].effects[].token.abilities[].effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'silver.abilities[].effects[].token.abilities[].effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].effects[].token.abilities[].effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].effects[].token.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'silver.abilities[].effects[].token.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'silver.abilities[].effects[].token.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'silver.abilities[].effects[].token.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'silver.abilities[].effects[].token.abilities[].effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'silver.abilities[].effects[].token.abilities[].effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'silver.abilities[].effects[].token.abilities[].effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].effects[].token.abilities[].effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].effects[].token.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'silver.abilities[].effects[].token.abilities[].modification.ability': 'condition effects kind optional',
    'silver.abilities[].effects[].token.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'silver.abilities[].effects[].token.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'silver.abilities[].effects[].token.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].effects[].token.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'silver.abilities[].effects[].token.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'silver.abilities[].effects[].token.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].effects[].token.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].effects[].token.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'silver.abilities[].effects[].token.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].effects[].token.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].effects[].token.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'silver.abilities[].effects[].token.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'silver.abilities[].effects[].token.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'silver.abilities[].effects[].token.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'silver.abilities[].effects[].token.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'silver.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'silver.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].effects[].token.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].effects[].token.abilities[].modification.anyOf[]': 'keyword kind landType',
    'silver.abilities[].effects[].token.abilities[].modification.blocker':
      'colors excludeColors excludeKeywords keywords',
    'silver.abilities[].effects[].token.abilities[].modification.each':
      'counters excludeSource filter kind subtype whose zone',
    'silver.abilities[].effects[].token.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'silver.abilities[].effects[].token.abilities[].modification.grants[]': 'keyword kind landType quality',
    'silver.abilities[].effects[].token.abilities[].modification.grants[].quality': 'color kind subtype',
    'silver.abilities[].effects[].token.abilities[].modification.sourceFilter': 'cardTypes colors controller',
    'silver.abilities[].effects[].token.characteristicPowerToughness': 'kind subtype',
    'silver.abilities[].effects[].token.creationPowerToughness': 'kind',
    'silver.abilities[].effects[].toughness': 'among counters excludeSource filter kind subtype whose',
    'silver.abilities[].effects[].toughness.among': 'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].effects[].toughness.filter': 'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'silver.abilities[].modification.ability': 'condition effects kind optional',
    'silver.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target token toughness',
    'silver.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'silver.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'silver.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'silver.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'silver.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'silver.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'silver.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'silver.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'silver.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'silver.abilities[].modification.ability.effects[].token':
      'abilities artifact characteristicPowerToughness colors creationPowerToughness entersTapped identity inlineQuotedAbilities keywords name power printedKeywordReminder quoteAbilities subtypes toughness',
    'silver.abilities[].modification.ability.effects[].token.abilities[]':
      'condition cost effects kind modification optional scope subtype',
    'silver.abilities[].modification.ability.effects[].token.abilities[].cost':
      'discard discardFilter discardMatching discardSelf exileControlledInstantOrSorcerySpell exileSelf mana payLife printedManaPips removeCounter sacrificeLandSubtypePair sacrificeMatching sacrificeOther sacrificeSelf tapMatching tapSelf',
    'silver.abilities[].modification.ability.effects[].token.abilities[].cost.discardFilter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'silver.abilities[].modification.ability.effects[].token.abilities[].cost.discardFilter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'silver.abilities[].modification.ability.effects[].token.abilities[].cost.discardMatching':
      'count filter relation',
    'silver.abilities[].modification.ability.effects[].token.abilities[].cost.mana':
      'B G R U W generic hasX hybrid xSymbols',
    'silver.abilities[].modification.ability.effects[].token.abilities[].cost.removeCounter': 'count counter',
    'silver.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeMatching':
      'count excludeSource filter nontoken',
    'silver.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'silver.abilities[].modification.ability.effects[].token.abilities[].cost.sacrificeOther':
      'count subtype',
    'silver.abilities[].modification.ability.effects[].token.abilities[].cost.tapMatching': 'count filter',
    'silver.abilities[].modification.ability.effects[].token.abilities[].cost.tapMatching.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'silver.abilities[].modification.ability.effects[].token.abilities[].effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'silver.abilities[].modification.ability.effects[].token.abilities[].effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'silver.abilities[].modification.ability.effects[].token.abilities[].effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].modification.ability.effects[].token.abilities[].effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'silver.abilities[].modification.ability.effects[].token.abilities[].effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'silver.abilities[].modification.ability.effects[].token.abilities[].effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].modification.ability.effects[].token.abilities[].effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].modification.ability.effects[].token.abilities[].effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'silver.abilities[].modification.ability.effects[].token.abilities[].effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].modification.ability.effects[].token.abilities[].effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].modification.ability.effects[].token.abilities[].effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'silver.abilities[].modification.ability.effects[].token.abilities[].effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'silver.abilities[].modification.ability.effects[].token.abilities[].effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'silver.abilities[].modification.ability.effects[].token.abilities[].effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'silver.abilities[].modification.ability.effects[].token.abilities[].effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'silver.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'silver.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].modification.ability.effects[].token.abilities[].effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].modification.ability.effects[].token.abilities[].modification':
      'ability anyOf blocker countOf counter each grants keyword kind minimum onlyDealtTo power powerOffset produces sourceFilter subtype toughness toughnessOffset',
    'silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability':
      'condition effects kind optional',
    'silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[]':
      'amount count counter distribution doesNotUntap kind power produces scope scopeFilter spellFilter spendRestriction spentRider target toughness',
    'silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount':
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount.among':
      'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count':
      'among counters excludeSource filter kind subtype whose',
    'silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count.among':
      'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].count.filter':
      'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power':
      'among counters excludeSource filter kind subtype whose',
    'silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power.among':
      'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].power.filter':
      'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].scopeFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].spellFilter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    'silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target':
      'anyNumber count distinct excludeSource filter kind minimum restriction',
    'silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].target.restriction':
      'counter keyword kind power printedThatHas toughness',
    'silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].modification.ability.effects[].token.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].modification.ability.effects[].token.abilities[].modification.anyOf[]':
      'keyword kind landType',
    'silver.abilities[].modification.ability.effects[].token.abilities[].modification.blocker':
      'colors excludeColors excludeKeywords keywords',
    'silver.abilities[].modification.ability.effects[].token.abilities[].modification.each':
      'counters excludeSource filter kind subtype whose zone',
    'silver.abilities[].modification.ability.effects[].token.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'silver.abilities[].modification.ability.effects[].token.abilities[].modification.grants[]':
      'keyword kind landType quality',
    'silver.abilities[].modification.ability.effects[].token.abilities[].modification.grants[].quality':
      'color kind subtype',
    'silver.abilities[].modification.ability.effects[].token.abilities[].modification.sourceFilter':
      'cardTypes colors controller',
    'silver.abilities[].modification.ability.effects[].token.characteristicPowerToughness': 'kind subtype',
    'silver.abilities[].modification.ability.effects[].token.creationPowerToughness': 'kind',
    'silver.abilities[].modification.ability.effects[].toughness':
      'among counters excludeSource filter kind subtype whose',
    'silver.abilities[].modification.ability.effects[].toughness.among':
      'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].modification.ability.effects[].toughness.filter':
      'cardTypes keywordAbilities names subtypes',
    'silver.abilities[].modification.anyOf[]': 'keyword kind landType',
    'silver.abilities[].modification.blocker': 'colors excludeColors excludeKeywords keywords',
    'silver.abilities[].modification.each': 'counters excludeSource filter kind subtype whose zone',
    'silver.abilities[].modification.each.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    'silver.abilities[].modification.grants[]': 'keyword kind landType quality',
    'silver.abilities[].modification.grants[].quality': 'color kind subtype',
    'silver.abilities[].modification.sourceFilter': 'cardTypes colors controller',
    'silver.characteristicPowerToughness': 'kind subtype',
    'silver.creationPowerToughness': 'kind',
  },
  sacrificeCreatureForReflexiveDestroy: {
    '': 'kind',
  },
  sacrificePermanent: {
    '': 'count excludeSource filter kind players target',
    filter:
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  sacrificeSelf: {
    '': 'kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  scry: {
    '': 'count kind printedReminder',
  },
  searchLibrary: {
    '': 'anyNumber castFoundWithoutManaUntilEndOfTurn count countIfSpellMastery destination filter filterQuotas kind printedRevealSplit printedThatCard reveal searcher',
    count:
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'count.among': 'cardTypes keywordAbilities names subtypes',
    'count.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
    destination: 'kind one rest',
    filter:
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'filter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'filterQuotas[]': 'count filter',
    'filterQuotas[].filter':
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'filterQuotas[].filter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
  },
  selectFromTopLibrary: {
    '': 'count destination filter grislySalvageProfile ifNoneTaken kind optional printedHistoricReminder printedProliferateReminder printedThatCard printedThenPut rest reveal revealAll take',
    filter:
      'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
    'filter.anyOf[]':
      'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
  },
  separateTopLibraryIntoPiles: {
    '': 'count kind separator',
  },
  setBasePtUntilEndOfTurn: {
    '': 'kind power target toughness',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  setColorsUntilEndOfTurn: {
    '': 'colors kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  setLife: {
    '': 'amount kind players',
    amount:
      'among cardTypes color combat counters excludeSource filter kind printed printedReminder subtype whose zone',
    'amount.among': 'cardTypes keywordAbilities names subtypes',
    'amount.filter':
      'cardTypes colors excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywordAbilities keywords maxPower maxToughness minPower minToughness names orSelf subtypes supertypes tapped',
  },
  shuffleGraveyardIntoLibrary: {
    '': 'includeSelf kind printedAllCardsFromYourGraveyard',
  },
  shuffleHandsAndGraveyardsIntoLibraries: {
    '': 'kind',
  },
  shuffleLibrary: {
    '': 'kind',
  },
  shuffleSourceIntoOwnerLibrary: {
    '': 'fromBattlefield kind',
  },
  shuffleTargetCardsFromGraveyardIntoLibrary: {
    '': 'kind target upTo',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  skipNextUntap: {
    '': 'kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  surveil: {
    '': 'count kind printedReminder',
  },
  tapOrUntapPermanent: {
    '': 'kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  tapPermanent: {
    '': 'doesNotUntap doesNotUntapOnlyIf kind printedStasisController scope scopeFilter target',
    scopeFilter:
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  targetPlayerGainsControlOfSelfPermanent: {
    '': 'kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  untapArtifactOrCreatureAndCounterIfArtifactCreature: {
    '': 'kind target',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  untapPermanent: {
    '': 'kind printedSubject scope scopeFilter target',
    scopeFilter:
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
    target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
    'target.filter':
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
    'target.restriction': 'counter keyword kind power printedThatHas toughness',
  },
  untapPermanents: {
    '': 'filter kind upTo youControl',
    filter:
      'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSupertypes keywords levelUp maxManaValue maxPower maxToughness minPower minToughness monocolored subtypes supertypes wasDealtDamageThisTurn',
  },
  winGame: {
    '': 'kind onlyIfLibraryEmpty',
  },
};
