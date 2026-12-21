/**
 * Type-line legality: supertypes, subtypes, creature stats, keyword placement.
 *
 * Keyword legality is the co-design invariant in miniature — the kernel only
 * evaluates evergreen keywords on permanents that can attack or block, so the
 * DSL refuses to express `flying` anywhere else. `card.keywords` is that flat
 * layer-6 vocabulary and it stays creature-only for exactly that reason.
 *
 * `card.keywordAbilities` is a different list and used to be judged by the same
 * sentence, which was wrong for two of its five kinds (`mtg-rji`). The split is
 * now by keyword ability rather than by card type, and the three questions it
 * asks are in `keywordAbilityPlacement` below.
 */
import { CREATURE_TYPES } from '../creature-types';
import { characteristicPowerToughnessAxes } from '../characteristic-values';
import type { Card } from '../card';
import { isAttachingAbility } from '../abilities';
import type { KeywordAbility } from '../keyword-ability';
import { isPermanentCard } from '../card';
import { canonicalJson } from '../canonical-json';
import { manaValue } from '../mana';
import { withArticle } from '../text-util';
import type { Violation } from '../violations';
import { violation } from '../violations';
import { PRINTED_SUBTYPE_PATTERN } from '../vocabulary';

const MIN_POWER = 0;
/**
 * Printed creature stats run well past the old 20 ceiling (a 30-toughness wall, 99/99 Eldrazi-scale
 * bodies); two digits is the widest a printed frame holds.
 */
const MAX_POWER = 99;
const MIN_TOUGHNESS = 1;
const MAX_TOUGHNESS = 99;

function duplicatesOf(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const dupes = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) dupes.add(value);
    seen.add(value);
  }
  return [...dupes];
}

export function checkSupertypes(card: Card): Violation[] {
  const found: Violation[] = [];
  for (const dupe of duplicatesOf(card.supertypes)) {
    found.push(
      violation('DUPLICATE_SUPERTYPE', 'supertypes', `supertype "${dupe}" is listed more than once`),
    );
  }
  const hasBasic = card.supertypes.includes('basic');
  if (card.kind === 'land') {
    const isWastesBasic =
      hasBasic &&
      card.basicLandType === undefined &&
      card.subtypes.length === 0 &&
      card.producesMana.length === 1 &&
      card.producesMana[0] === 'C';
    if (hasBasic !== (card.basicLandType !== undefined) && !isWastesBasic) {
      found.push(
        violation(
          'LAND_BASIC_TYPE_MISMATCH',
          card.basicLandType === undefined ? 'basicLandType' : 'supertypes',
          'a Basic land must name its basic land type, and a nonbasic land must omit `basicLandType`',
        ),
      );
    }
    if (card.basicLandType !== undefined && card.subtypes.length > 0) {
      found.push(
        violation(
          'LAND_BASIC_TYPE_MISMATCH',
          'subtypes',
          'a Basic land derives its one land subtype from `basicLandType`; explicit subtypes are not allowed',
        ),
      );
    }
  }
  if (card.kind !== 'land' && hasBasic) {
    found.push(
      violation(
        'SUPERTYPE_ILLEGAL_ON_CARD_TYPE',
        'supertypes',
        'the "basic" supertype is legal only on lands',
      ),
    );
  }
  if (card.supertypes.includes('legendary') && card.kind === 'instant') {
    found.push(
      violation(
        'SUPERTYPE_ILLEGAL_ON_CARD_TYPE',
        'supertypes',
        '"legendary" is legal on permanents and sorceries, not on instants',
      ),
    );
  }
  return found;
}

export function checkSubtypes(card: Card, adventureFace = false): Violation[] {
  const found: Violation[] = [];
  if (
    (card.kind === 'instant' || card.kind === 'sorcery') &&
    card.subtypes.some(
      (subtype) =>
        adventureFace ||
        (subtype !== 'Arcane' &&
          subtype !== 'Lesson' &&
          subtype !== 'Trap' &&
          !(card.kindred === true && CREATURE_TYPES.includes(subtype))),
    )
  ) {
    found.push(
      violation(
        'SUBTYPE_ILLEGAL_ON_CARD_TYPE',
        'subtypes',
        `instants and sorceries take only Arcane, Lesson, Trap, or a creature type on a Kindred card, not these subtypes`,
      ),
    );
  }
  for (const [index, subtype] of card.subtypes.entries()) {
    if (!PRINTED_SUBTYPE_PATTERN.test(subtype)) {
      found.push(
        violation(
          'INVALID_SUBTYPE',
          `subtypes[${index}]`,
          `subtype "${subtype}" must be a capitalised word such as "Goblin"`,
        ),
      );
    }
  }
  for (const dupe of duplicatesOf(card.subtypes)) {
    found.push(violation('DUPLICATE_SUBTYPE', 'subtypes', `subtype "${dupe}" is listed more than once`));
  }
  if (card.kind === 'enchantment') {
    const hasAuraSubtype = card.subtypes.includes('Aura');
    if (hasAuraSubtype !== (card.aura !== undefined)) {
      found.push(
        violation(
          'AURA_INVALID',
          card.aura === undefined ? 'subtypes' : 'aura',
          'an Aura must carry both the Aura subtype and the structured aura clause, and a blanket enchantment carries neither',
        ),
      );
    }
    if (
      card.aura !== undefined &&
      card.subtypes.some(
        (subtype) =>
          subtype !== 'Aura' &&
          subtype !== 'Curse' &&
          subtype !== 'Cartouche' &&
          subtype !== 'Rune' &&
          subtype !== 'Role' &&
          !(card.kindred === true && CREATURE_TYPES.includes(subtype)),
      )
    ) {
      found.push(
        violation(
          'AURA_INVALID',
          'subtypes',
          'this Aura subset permits only Aura and companion Aura subtypes (Curse, Cartouche, Rune, Role)',
        ),
      );
    }
    if (card.sagaChapters !== undefined && !card.subtypes.includes('Saga')) {
      found.push(
        violation(
          'SUBTYPE_ILLEGAL_ON_CARD_TYPE',
          'sagaChapters',
          'a Saga must carry both the Saga subtype and sagaChapters',
        ),
      );
    }
    if (card.sagaChapters !== undefined && card.aura !== undefined) {
      found.push(violation('AURA_INVALID', 'sagaChapters', 'a Saga cannot also be an Aura'));
    }
    if (card.classLevels !== undefined && !card.subtypes.includes('Class')) {
      found.push(
        violation(
          'SUBTYPE_ILLEGAL_ON_CARD_TYPE',
          'classLevels',
          'a Class must carry both the Class subtype and classLevels',
        ),
      );
    }
    if (card.classLevels !== undefined && (card.aura !== undefined || card.sagaChapters !== undefined)) {
      found.push(violation('AURA_INVALID', 'classLevels', 'a Class cannot also be an Aura or Saga'));
    }
    if (card.backgroundGrant !== undefined && !card.subtypes.includes('Background')) {
      found.push(
        violation(
          'SUBTYPE_ILLEGAL_ON_CARD_TYPE',
          'backgroundGrant',
          'a Background must carry both the Background subtype and backgroundGrant',
        ),
      );
    }
    if (
      card.backgroundGrant !== undefined &&
      (card.aura !== undefined || card.sagaChapters !== undefined || card.classLevels !== undefined)
    ) {
      found.push(
        violation('AURA_INVALID', 'backgroundGrant', 'a Background cannot also be an Aura, Saga, or Class'),
      );
    }
  }
  return found;
}

export function checkCreatureStats(card: Card): Violation[] {
  if (card.kind === 'creature') {
    const found: Violation[] = [];
    const definition = card.characteristicPowerToughness;
    if (definition !== undefined) {
      const { powerStar, toughnessStar } = characteristicPowerToughnessAxes(definition);
      if ((powerStar && card.power !== 0) || (toughnessStar && card.toughness !== 0)) {
        found.push(
          violation(
            'CHARACTERISTIC_POWER_TOUGHNESS_CONFLICT',
            'characteristicPowerToughness',
            powerStar && toughnessStar
              ? 'a characteristic-defining value is authoritative; use canonical 0/0 storage rather than fixed printed stats'
              : 'use canonical zero storage for each characteristic-defining stat',
          ),
        );
      }
      return found;
    }
    const definePt = card.abilities.find(
      (ability) =>
        ability.kind === 'static' && ability.scope === 'self' && ability.modification.kind === 'definePt',
    );
    if (definePt !== undefined && definePt.kind === 'static' && definePt.modification.kind === 'definePt') {
      if (
        card.power === definePt.modification.powerOffset &&
        card.toughness === definePt.modification.toughnessOffset
      ) {
        return found;
      }
    }
    if (card.power < MIN_POWER || card.power > MAX_POWER) {
      found.push(
        violation(
          'CREATURE_STATS_OUT_OF_RANGE',
          'power',
          `power must be between ${MIN_POWER} and ${MAX_POWER}, got ${card.power}`,
        ),
      );
    }
    const hasSelfStatBonusPer = card.abilities.some(
      (ability) =>
        ability.kind === 'static' && ability.scope === 'self' && ability.modification.kind === 'statBonusPer',
    );
    const hasPositiveToughnessStatic = card.abilities.some(
      (ability) =>
        ability.kind === 'static' &&
        ability.modification.kind === 'statBonus' &&
        ability.modification.toughness > 0,
    );
    const hasCounterEntryKeyword = (card.keywordAbilities ?? []).some(
      (keyword) => keyword.kind === 'graft' || keyword.kind === 'tribute' || keyword.kind === 'unleash',
    );
    const allowsZeroToughness =
      card.bestow?.alsoModifiesSelf === true ||
      card.printedZeroToughness === true ||
      card.entryReplacement?.kind === 'entersAsCopyOfCreature' ||
      card.entryReplacement?.kind === 'entersAsCharacteristicChoice' ||
      card.entryReplacement?.kind === 'moltenSentryFlip' ||
      (card.entryReplacement?.kind === 'entersWithCounters' &&
        (card.entryReplacement.counter === 'plusOnePlusOne' || hasSelfStatBonusPer)) ||
      hasCounterEntryKeyword ||
      hasSelfStatBonusPer ||
      hasPositiveToughnessStatic;
    const minToughness = allowsZeroToughness ? 0 : MIN_TOUGHNESS;
    if (card.toughness < minToughness || card.toughness > MAX_TOUGHNESS) {
      found.push(
        violation(
          'CREATURE_STATS_OUT_OF_RANGE',
          'toughness',
          `toughness must be between ${minToughness} and ${MAX_TOUGHNESS}, got ${card.toughness}`,
        ),
      );
    }
    return found;
  }
  const found: Violation[] = [];
  if (card.kind === 'artifact' && (card.power !== undefined || card.toughness !== undefined)) {
    const isVehicleOrSpacecraft = card.subtypes.includes('Vehicle') || card.subtypes.includes('Spacecraft');
    if (!isVehicleOrSpacecraft || card.power === undefined || card.toughness === undefined) {
      found.push(
        violation(
          'CREATURE_STATS_ON_NONCREATURE',
          'power',
          'power and toughness on an artifact are legal only together on a Vehicle or Spacecraft (CR 301.7b)',
        ),
      );
    } else {
      if (card.power < MIN_POWER || card.power > MAX_POWER) {
        found.push(
          violation(
            'CREATURE_STATS_OUT_OF_RANGE',
            'power',
            `power must be between ${MIN_POWER} and ${MAX_POWER}, got ${card.power}`,
          ),
        );
      }
      const minVehicleToughness =
        card.entryReplacement?.kind === 'imprintExileGraveyardCreature' ? 0 : MIN_TOUGHNESS;
      if (card.toughness < minVehicleToughness || card.toughness > MAX_TOUGHNESS) {
        found.push(
          violation(
            'CREATURE_STATS_OUT_OF_RANGE',
            'toughness',
            `toughness must be between ${minVehicleToughness} and ${MAX_TOUGHNESS}, got ${card.toughness}`,
          ),
        );
      }
    }
    if (card.characteristicPowerToughness !== undefined) {
      found.push(
        violation(
          'CREATURE_STATS_ON_NONCREATURE',
          'characteristicPowerToughness',
          'characteristic power and toughness are legal only on creature cards; remove them from this artifact',
        ),
      );
    }
    return found;
  }
  for (const field of ['power', 'toughness'] as const) {
    if (card[field] !== undefined) {
      found.push(
        violation(
          'CREATURE_STATS_ON_NONCREATURE',
          field,
          `${field} is legal only on creature cards; remove it from this ${card.kind}`,
        ),
      );
    }
  }
  if (card.characteristicPowerToughness !== undefined) {
    found.push(
      violation(
        'CREATURE_STATS_ON_NONCREATURE',
        'characteristicPowerToughness',
        `characteristic power and toughness are legal only on creature cards; remove them from this ${card.kind}`,
      ),
    );
  }
  return found;
}

export function checkKeywords(card: Card): Violation[] {
  const found: Violation[] = [];
  const keywordAbilities = card.keywordAbilities ?? [];
  const targetingRestrictions = card.targetingRestrictions ?? [];
  if (
    card.kind !== 'creature' &&
    card.keywords.length > 0 &&
    !(card.kind === 'land' && card.keywords.every((keyword) => keyword === 'vigilance')) &&
    !(card.kind === 'artifact' && (card.subtypes.includes('Vehicle') || card.subtypes.includes('Spacecraft')))
  ) {
    found.push(
      violation(
        'KEYWORD_ILLEGAL_ON_CARD_TYPE',
        'keywords',
        `${withArticle(card.kind)} cannot carry ${card.keywords.join(', ')}`,
      ),
    );
  }
  for (const dupe of duplicatesOf(card.keywords)) {
    found.push(violation('DUPLICATE_KEYWORD', 'keywords', `keyword "${dupe}" is listed more than once`));
  }
  const seen = new Map<string, number>();
  for (const [index, ability] of keywordAbilities.entries()) {
    const identity = keywordAbilityIdentity(ability);
    const earlier = seen.get(identity);
    if (earlier === undefined) seen.set(identity, index);
    else if (
      ability.kind !== 'cascade' &&
      ability.kind !== 'ward' &&
      ability.kind !== 'bushido' &&
      ability.kind !== 'flanking' &&
      ability.kind !== 'toxic'
    ) {
      found.push(
        violation(
          'DUPLICATE_KEYWORD',
          `keywordAbilities[${index}]`,
          `this keyword ability repeats keywordAbilities[${earlier}]`,
        ),
      );
    }
    const misplaced = keywordAbilityPlacement(card, ability);
    if (misplaced !== null) {
      found.push(violation('KEYWORD_ILLEGAL_ON_CARD_TYPE', `keywordAbilities[${index}]`, misplaced));
    }
    if (ability.kind === 'protection' && ability.quality.kind === 'subtype') {
      if (!PRINTED_SUBTYPE_PATTERN.test(ability.quality.subtype)) {
        found.push(
          violation(
            'INVALID_SUBTYPE',
            `keywordAbilities[${index}].quality.subtype`,
            `protected subtype "${ability.quality.subtype}" must be a capitalized word such as "Dragon"`,
          ),
        );
      }
    }
  }
  const seenTargetingRestrictions = new Map<string, number>();
  for (const [index, restriction] of targetingRestrictions.entries()) {
    const identity = canonicalJson(restriction);
    const earlier = seenTargetingRestrictions.get(identity);
    if (earlier === undefined) seenTargetingRestrictions.set(identity, index);
    else {
      found.push(
        violation(
          'DUPLICATE_ABILITY',
          `targetingRestrictions[${index}]`,
          `this targeting restriction repeats targetingRestrictions[${earlier}]`,
        ),
      );
    }
    if (!isPermanentCard(card)) {
      found.push(
        violation(
          'ABILITY_ILLEGAL_ON_CARD_TYPE',
          `targetingRestrictions[${index}]`,
          `a targeting restriction functions on a permanent on the battlefield, and ${withArticle(card.kind)} never reaches the battlefield`,
        ),
      );
    }
  }
  return found;
}

/**
 * The keyword abilities whose rules text is about attacking and blocking, and
 * which therefore have nowhere to land on a permanent that does neither.
 *
 * Defender is a restriction on declaring the permanent as an attacker (CR
 * 702.3b) and landwalk is a restriction on declaring blockers against it (CR
 * 702.13b); a Bronze Monument does not attack and is never blocked, so both
 * words would be printed and unread. Double strike is the same shape one step
 * later: CR 702.4b puts its object in the first-strike combat damage step as
 * well as the regular one, and a permanent that is neither attacking nor
 * blocking deals damage in neither.
 *
 * Protection is the odd one out and is here as a scope decision rather than a
 * rules one. CR 702.16 puts protection on any object, and this kernel already
 * agrees with that rule everywhere it matters — `damage.ts` collects protection
 * replacements over `battlefieldObjects` with no type filter, and
 * `canBeTargetedBy` reads `isProtectedFrom` off any object's characteristics.
 * Widening it is therefore a validator-only change with no kernel work behind
 * it, but it is not `mtg-rji`, and a protection-from-black artifact is not a
 * card anybody has asked for. Narrower than the kernel is the safe direction:
 * containment (CLAUDE.md) is DSL ⊆ engine, and a clause the engine can enforce
 * and the DSL cannot express costs nothing but a card design.
 */
const CREATURE_ONLY_KEYWORD_ABILITY_KINDS: readonly KeywordAbility['kind'][] = [
  'defender',
  'landwalk',
  'protection',
  'doubleStrike',
  'intimidate',
  'fear',
  'unleash',
  'tribute',
  'afflict',
  'persist',
  'undying',
  'bushido',
  'soulshift',
  'flanking',
  'shadow',
  'horsemanship',
  'skulk',
  'mentor',
  'training',
  'devour',
  'exploit',
];

/**
 * Why this keyword ability may not sit on this card, or `null` when it may.
 *
 * Two rules, in this order. **A card that is not a permanent carries none of
 * them**: CR 205.1a names the permanent card types — artifact, creature,
 * enchantment, land, planeswalker — and an instant or a sorcery is not among
 * them, so it never reaches the battlefield for an indestructible or a hexproof
 * to be about. Then **the combat-shaped kinds stay on creatures**, for the
 * reasons `CREATURE_ONLY_KEYWORD_ABILITY_KINDS` gives.
 *
 * What is left is the three this function exists to let through. Indestructible
 * is a static ability of a permanent, not of a creature (CR 702.12a: "a
 * permanent with indestructible can't be destroyed"), and so is hexproof (CR
 * 702.11b: "a permanent with hexproof can't be the target of spells or
 * abilities your opponents control"). The kernel has always read them that way
 * — `destroyPermanent` short-circuits on `hasKeywordAbility(state, oid,
 * 'indestructible')` with no card-type check above it, the CR 704 sweep in
 * `sba.ts` asks the same question, and `canBeTargetedBy` asks its hexproof
 * question of whatever object is being aimed at. Shroud joins them as the same
 * permanent-wide targeting rule without hexproof's controller exception, and
 * `canBeTargetedBy` now enforces that wider denial. Before these placement
 * exceptions, the DSL could not write the flagship set's indestructible
 * legendary artifact ({3}) or Whispersilk Cloak's own permanent-wide Shroud grant.
 *
 * The message names the ability and the card type, because a validator that
 * says "a keyword ability is wrong here" on a card carrying three of them has
 * told the author to go looking.
 */
function keywordAbilityPlacement(card: Card, ability: KeywordAbility): string | null {
  if (ability.kind === 'livingWeapon' || ability.kind === 'forMirrodin' || ability.kind === 'jobSelect') {
    const label =
      ability.kind === 'livingWeapon'
        ? 'living weapon'
        : ability.kind === 'forMirrodin'
          ? 'For Mirrodin!'
          : 'Job select';
    return card.kind === 'artifact' &&
      card.subtypes.includes('Equipment') &&
      card.abilities.some(isAttachingAbility)
      ? null
      : `"${label}" belongs to an Equipment that has an equip ability to attach with`;
  }
  if (ability.kind === 'splitSecond') {
    return card.kind === 'land'
      ? '"split second" applies while a spell is on the stack, and a land is played rather than cast'
      : null;
  }
  if (ability.kind === 'toxic') {
    return card.kind === 'creature' || (card.kind === 'artifact' && card.subtypes.includes('Vehicle'))
      ? null
      : `"toxic" applies to creatures and Vehicles that deal combat damage; ${withArticle(card.kind)} cannot carry it`;
  }
  if (ability.kind === 'cascade') {
    return card.kind === 'land' ? '"cascade" triggers on cast, and a land is played rather than cast' : null;
  }
  if (ability.kind === 'artifactAffinity') {
    if (card.kind === 'land') return 'Affinity changes a spell cost, and a land is played rather than cast';
    return card.manaCost.hasX ? 'Affinity currently requires a casting cost without X' : null;
  }
  if (ability.kind === 'evoke') {
    if (ability.exileColor !== undefined && manaValue(ability.cost) !== 0) {
      return '"evoke" that exiles a card from hand is the whole cost; its mana cost must be empty';
    }
    return card.kind === 'land'
      ? '"evoke" is an alternative cost to cast a permanent spell, and a land is played rather than cast'
      : isPermanentCard(card)
        ? null
        : '"evoke" sacrifices a permanent as it enters, and an instant or sorcery never enters';
  }
  if (ability.kind === 'suspend') {
    return card.kind === 'land'
      ? '"suspend" exiles a card that could be cast, and a land is played rather than cast'
      : null;
  }
  if (ability.kind === 'dredge') {
    return null;
  }
  if (ability.kind === 'flash') {
    return card.kind === 'land'
      ? '"flash" changes spell timing, and a land is played rather than cast'
      : null;
  }
  if (ability.kind === 'haunt') {
    return card.kind === 'land'
      ? '"haunt" is legal only on castable permanent, instant, and sorcery cards'
      : null;
  }
  if (ability.kind === 'crew') {
    return card.kind === 'artifact' && card.subtypes.includes('Vehicle')
      ? null
      : '"crew" is legal only on Vehicle artifacts (CR 702.122)';
  }
  if (ability.kind === 'ninjutsu') {
    return card.kind === 'creature' || card.kind === 'planeswalker'
      ? null
      : '"ninjutsu" is legal only on creature and planeswalker cards (CR 702.49)';
  }
  if (ability.kind === 'ascend') {
    return null;
  }
  if (
    ability.kind === 'afterlife' ||
    ability.kind === 'myriad' ||
    ability.kind === 'mobilize' ||
    ability.kind === 'offspring' ||
    ability.kind === 'squad'
  ) {
    return card.kind === 'creature' ? null : `"${ability.kind}" is legal only on creature cards`;
  }
  if (ability.kind === 'partner') {
    return card.kind === 'creature' || card.kind === 'planeswalker'
      ? null
      : `"partner" is legal only on creature and planeswalker cards (CR 702.124)`;
  }
  if (ability.kind === 'cumulativeUpkeep') {
    if (!isPermanentCard(card)) {
      return `"cumulative upkeep" is a triggered ability of a permanent (CR 702.24a), and ${withArticle(card.kind)} never reaches the battlefield`;
    }
    const hasCost =
      ability.cost !== undefined ||
      ability.eitherMana !== undefined ||
      ability.payLife !== undefined ||
      ability.sacrificeCreature === true ||
      ability.putMinusCounterOnSelf === true ||
      ability.addMana !== undefined ||
      ability.drawCard === true ||
      ability.opponentGainsLife !== undefined ||
      ability.putPlusCounterOnOpponentCreature === true;
    return hasCost ? null : '"cumulative upkeep" must declare a cost';
  }
  if (ability.kind === 'foretell') {
    return card.kind === 'land'
      ? '"foretell" exiles a card to cast on a later turn, and a land is played rather than cast'
      : null;
  }
  if (ability.kind === 'startYourEngines') {
    return isPermanentCard(card)
      ? null
      : `"startYourEngines" is a static ability of a permanent (CR 702.179a), and ${withArticle(card.kind)} never reaches the battlefield`;
  }
  if (ability.kind === 'decayed') {
    return card.kind === 'creature' ? null : '"decayed" is legal only on creature cards (CR 702.147)';
  }
  if (ability.kind === 'madness') {
    return card.kind === 'land'
      ? '"madness" casts a discarded card from exile, and a land is played rather than cast'
      : null;
  }
  if (ability.kind === 'disturb') {
    return card.kind === 'land'
      ? '"disturb" casts a card transformed from your graveyard, and a land is played rather than cast'
      : null;
  }
  if (ability.kind === 'saddle') {
    return card.kind === 'creature' ? null : '"saddle" is legal only on creature cards (CR 702.171)';
  }
  if (ability.kind === 'dash') {
    return card.kind === 'creature' ? null : '"dash" is legal only on creature cards (CR 702.109)';
  }
  if (ability.kind === 'ward') {
    if (!isPermanentCard(card)) {
      return `"ward" is a triggered ability of a permanent (CR 702.21a), and ${withArticle(card.kind)} never reaches the battlefield`;
    }
    if (ability.mana !== undefined && (ability.mana.hasX || manaValue(ability.mana) === 0)) {
      return '"ward" mana cost must be a positive fixed mana cost without X';
    }
    if (
      ability.mana === undefined &&
      ability.payLife === undefined &&
      ability.discardCards === undefined &&
      ability.sacrificePermanent === undefined
    ) {
      return '"ward" must declare at least one cost (mana, payLife, discardCards, or sacrificePermanent)';
    }
    return null;
  }
  if (
    ability.kind === 'changeling' &&
    (card.kind === 'instant' || card.kind === 'sorcery') &&
    card.kindred === true
  ) {
    return null;
  }
  if (!isPermanentCard(card)) {
    return `"${ability.kind}" is a static ability of a permanent (CR 205.1a), and ${withArticle(card.kind)} never reaches the battlefield`;
  }
  if (card.kind !== 'creature' && CREATURE_ONLY_KEYWORD_ABILITY_KINDS.includes(ability.kind)) {
    return `"${ability.kind}" applies to creatures that attack and block; ${withArticle(card.kind)} cannot carry it`;
  }
  return null;
}

function keywordAbilityIdentity(ability: KeywordAbility): string {
  if (ability.kind === 'protection') return `protection:${canonicalJson(ability.quality)}`;
  if (ability.kind === 'landwalk') return `landwalk:${ability.landType}`;
  return ability.kind;
}
