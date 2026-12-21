/**
 * The validation entry points.
 *
 * `validateCard` takes unknown input (LLM output, JSON on disk, a subprocess
 * response) and returns violations; it never throws for invalid data. Schema
 * failures short-circuit the structural pass because structural checks assume
 * a well-typed record.
 */
import { printedEntryReplacement, type Card, type EntryCharacteristicMode } from '../card';
import { isLinkedBiteBackAbility, isSelfTransformAbility, type Ability } from '../abilities';
import { ActivationCostSchema } from '../ability-shape';
import {
  CardSchema,
  adventureFaceOf,
  prepareSpellFaceOf,
  fusedSplitSpellFaceOf,
  hasTransformBackFace,
  isLandCreature,
  isSpellCard,
  isSplitRoom,
  modalBackFaceOf,
  modalLandFaceOf,
  splitRoomFaceOf,
  splitSpellFaceOf,
  splitSpellManaCost,
  transformedBackFaceOf,
} from '../card';
import { canonicalJson } from '../canonical-json';
import { isSagaCard, chaptersOf } from '../saga';
import { COLORS } from '../vocabulary';
import { hasTarget, isCreatureTokenSpec, isTargetedFight, type TokenSpec } from '../effects';
import { renderOracleText } from '../oracle';
import {
  isCombatStaticModification,
  isLayeredStaticModification,
  isTransformStaticModification,
} from '../static-modification-class';
import { hybridManaReminderText } from '../reminder';
import { mana, manaValue } from '../mana';
import { isMultipleTargetSpec } from '../targets';
import type { Violation } from '../violations';
import { violation } from '../violations';
import { checkAbilities, checkCopyExceptionAbility } from './abilities';
import { checkAura } from './aura';
import { checkColorIdentity, checkCostReduction, checkManaCost, MAX_MANA_VALUE } from './cost';
import { checkEffectParams, checkEffects, checkPermanentFilterLists } from './effects';
import { checkFlavorText } from './flavor';
import { checkManaAbilities } from './mana-ability';
import { checkOverload } from './overload';
import { schemaIssuesToViolations } from './schema-issues';
import { checkCreatureStats, checkKeywords, checkSubtypes, checkSupertypes } from './typeline';

export { HAND_AUTHORED_TARGETS, LEGAL_TARGETS, legalScopesFor, legalTargetsFor } from './effects';
export { staticModificationIdentity } from './abilities';
export { schemaIssuesToViolations } from './schema-issues';
export type { SchemaIssue } from './schema-issues';

/**
 * Structural checks over an already-parsed card. Every check is total and
 * side-effect free; the list is ordered so that the most actionable problems
 * (cost, color, type line) come first.
 */
interface CardValidationContext {
  /** A transformed face's `colors` are a color indicator, not mana-cost-derived. */
  readonly transformedFace?: true;
  /** This record is the back face of a transforming double-faced creature. */
  readonly transformingCreatureFace?: true;
  readonly adventureFace?: true;
}

export function validateCardRecord(card: Card, context: CardValidationContext = {}): Violation[] {
  if (isSpellCard(card) && card.splitSpell !== undefined) return checkSplitSpell(card);
  if (isSplitRoom(card)) return checkSplitRoom(card);
  return [
    ...checkManaCost(card),
    ...checkAdditionalCost(card),
    ...checkAlternativeCost(card),
    ...checkConvoke(card),
    ...checkDelve(card),
    ...checkImprovise(card),
    ...checkXSpendColor(card),
    ...checkConditionalFlash(card),
    ...checkBestow(card),
    ...checkLandCreature(card),
    ...checkOverload(card),
    ...checkKicker(card),
    ...(context.transformedFace === true ? [] : checkColorIdentity(card)),
    ...checkCostReduction(card),
    ...checkEntryReplacement(card),
    ...checkPalisadeDamageRedirection(card),
    ...checkSupertypes(card),
    ...checkSubtypes(card, context.adventureFace),
    ...checkCreatureStats(card),
    ...checkKeywords(card),
    ...checkKeywordLineGroups(card),
    ...checkHybridManaReminder(card),
    ...checkAura(card),
    ...checkEffects(card),
    ...checkAmountPresentation(card),
    ...checkAbilities(card),
    ...checkManaAbilities(card),
    ...checkLevelUp(card),
    ...checkBattle(card),
    ...checkSaga(card),
    ...checkTransformingCreature(card, context),
    ...checkAdventure(card),
    ...checkPrepareSpell(card),
    ...checkModalLand(card),
    ...checkModalBackFace(card),
    ...checkOracleText(card),
    ...checkFlavorText(card),
  ];
}

/** Where each printed form of a filtered count has a sentence of its own (`printedCount` in oracle.ts). */
const AMOUNT_PRESENTATIONS: Readonly<Record<string, readonly [string, readonly string[]]>> = {
  drawCards: ['count', ['forEach', 'X']],
  addMana: ['amount', ['forEach', 'X']],
  dealDamage: ['amount', ['X']],
  gainLife: ['amount', ['forEach', 'X']],
  loseLife: ['amount', ['forEach']],
  millCards: ['count', ['forEach']],
  createToken: ['count', ['forEach', 'X']],
};

/**
 * "Deals X damage to target creature and you gain X life, where X is …": the one sentence that
 * prints a counted amount as X on damage or life gain. Only an adjacent damage-then-life pair of
 * a spell that share one count may say so; anywhere else the field would be ignored.
 */
function damageThenLifePairs(card: Card): ReadonlySet<string> {
  const paths = new Set<string>();
  if (card.kind !== 'instant' && card.kind !== 'sorcery') return paths;
  card.effects.forEach((effect, index) => {
    const next = card.effects[index + 1];
    if (
      effect.kind === 'dealDamage' &&
      next?.kind === 'gainLife' &&
      canonicalJson(effect.amount) === canonicalJson(next.amount)
    ) {
      paths.add(`effects[${index}].amount`);
      paths.add(`effects[${index + 1}].amount`);
    }
  });
  return paths;
}

/** The first source-power family has one direct effect on a battlefield activation. */
function sourcePowerFields(card: Card): ReadonlySet<string> {
  const fields = new Set<string>();
  const checkAbility = (ability: Card['abilities'][number], prefix: string) => {
    if (
      ability.kind !== 'activated' ||
      ability.activationZone !== undefined ||
      ability.modes !== undefined ||
      ability.effects.length !== 1
    )
      return;
    const cost = ability.cost;
    if (
      cost.sacrificeSelf ||
      cost.sacrificeOther !== undefined ||
      cost.sacrificeMatching !== undefined ||
      cost.sacrificeLandSubtypePair !== undefined ||
      cost.exileSelf
    )
      return;
    const effect = ability.effects[0];
    const path = `${prefix}.effects[0]`;
    if (
      effect?.kind === 'dealDamage' &&
      effect.scope === undefined &&
      effect.players === undefined &&
      effect.division === undefined
    ) {
      fields.add(`${path}.amount`);
    } else if (effect?.kind === 'addMana' && cost.tapSelf) {
      fields.add(`${path}.amount`);
    } else if (
      effect?.kind === 'pumpUntilEndOfTurn' &&
      effect.scope === undefined &&
      !isMultipleTargetSpec(effect.target)
    ) {
      fields.add(`${path}.power`);
      fields.add(`${path}.toughness`);
    } else if (
      effect?.kind === 'putCounters' &&
      effect.scope === undefined &&
      effect.timing === undefined &&
      !isMultipleTargetSpec(effect.target)
    ) {
      fields.add(`${path}.count`);
    } else if (
      effect?.kind === 'addMana' &&
      effect.distribution === undefined &&
      Array.isArray(effect.produces) &&
      effect.produces.length === 1
    ) {
      fields.add(`${path}.amount`);
    }
  };
  if (card.kind === 'enchantment' && card.aura?.enchant === 'creature') {
    for (const [index, mod] of card.aura.modifications.entries()) {
      if (mod.kind === 'grantActivatedAbility') {
        checkAbility(mod.ability, `aura.modifications[${index}].ability`);
      }
    }
    return fields;
  }
  if (card.kind !== 'creature') return fields;
  for (const [index, ability] of card.abilities.entries()) {
    if (
      ability.kind === 'triggered' &&
      ability.condition === 'selfEnters' &&
      ability.effects.length === 1 &&
      ability.effects[0]?.kind === 'drawCards'
    ) {
      fields.add(`abilities[${index}].effects[0].count`);
      continue;
    }
    if (isLinkedBiteBackAbility(ability) && ability.kind === 'triggered') {
      fields.add(`abilities[${index}].effects[0].amount`);
      continue;
    }
    if (
      ability.kind === 'triggered' &&
      ability.condition === 'selfEnters' &&
      ability.effects.length === 1 &&
      ability.effects[0]?.kind === 'dealDamage' &&
      ability.effects[0].scope === undefined &&
      ability.effects[0].players === undefined &&
      ability.effects[0].division === undefined
    ) {
      fields.add(`abilities[${index}].effects[0].amount`);
      continue;
    }
    if (
      ability.kind === 'triggered' &&
      ability.effects.length === 1 &&
      ability.effects[0]?.kind === 'loseLife'
    ) {
      fields.add(`abilities[${index}].effects[0].amount`);
      continue;
    }
    if (
      ability.kind === 'triggered' &&
      ability.condition === 'selfAttacks' &&
      ability.effects.length === 1 &&
      ability.effects[0]?.kind === 'pumpUntilEndOfTurn'
    ) {
      fields.add(`abilities[${index}].effects[0].power`);
      fields.add(`abilities[${index}].effects[0].toughness`);
      continue;
    }
    checkAbility(ability, `abilities[${index}]`);
  }
  for (const [index, ability] of card.abilities.entries()) {
    if (ability.kind !== 'triggered' || ability.condition !== 'selfEnters') continue;
    const effect = ability.effects[0];
    const path = `abilities[${index}].effects[0]`;
    if (effect?.kind === 'gainLife') fields.add(`${path}.amount`);
    else if (effect?.kind === 'drawCards') fields.add(`${path}.count`);
    else if (effect?.kind === 'pumpUntilEndOfTurn' && effect.scope === undefined) {
      fields.add(`${path}.power`);
      fields.add(`${path}.toughness`);
    }
  }
  return fields;
}

/**
 * A source's counters are read as the ability resolves, or as last known when the source has left
 * the battlefield (CR 603.10a).
 */
function sourceCounterFields(card: Card): ReadonlyMap<string, string> {
  const fields = new Map<string, string>();
  for (const [index, ability] of card.abilities.entries()) {
    if (ability.kind !== 'triggered') continue;
    for (const [effectIndex, effect] of ability.effects.entries()) {
      if (
        (ability.condition === 'selfDies' || ability.condition === 'beginningOfYourUpkeep') &&
        effect.kind === 'createToken'
      ) {
        fields.set(`abilities[${index}].effects[${effectIndex}].count`, card.kind);
      }
      if (ability.event?.kind === 'phase' && effect.kind === 'drawCards') {
        fields.set(`abilities[${index}].effects[${effectIndex}].count`, card.kind);
      }
      if (effect.kind === 'dealDamage') {
        fields.set(`abilities[${index}].effects[${effectIndex}].amount`, card.kind);
      }
    }
  }
  for (const [index, ability] of card.abilities.entries()) {
    if (ability.kind !== 'activated') continue;
    for (const [effectIndex, effect] of ability.effects.entries()) {
      if (effect.kind === 'addMana') {
        fields.set(`abilities[${index}].effects[${effectIndex}].amount`, card.kind);
      } else if (effect.kind === 'drawCards' || effect.kind === 'millCards') {
        fields.set(`abilities[${index}].effects[${effectIndex}].count`, card.kind);
      } else if (effect.kind === 'gainLife') {
        fields.set(`abilities[${index}].effects[${effectIndex}].amount`, card.kind);
      }
    }
  }
  return fields;
}

function manaPresentationFits(produces: unknown, printed: unknown): boolean {
  const colors = new Set(Array.isArray(produces) ? (produces as string[]) : []);
  const everyColor = COLORS.every((color) => colors.has(color)) && colors.size === COLORS.length;
  return printed === (everyColor ? 'X' : 'forEach') && (everyColor || colors.size === 1);
}

/**
 * A filtered count's `printed` form is legal only where its effect prints that
 * form, so one card keeps one encoding: anywhere else the sentence would ignore
 * the field and two records would print the same text.
 */
function checkAmountPresentation(card: Card): Violation[] {
  const found: Violation[] = [];
  const damageThenLife = damageThenLifePairs(card);
  const sourcePower = sourcePowerFields(card);
  const sourceCounters = sourceCounterFields(card);
  const walk = (
    value: unknown,
    path: string,
    parent: Record<string, unknown> | undefined,
    key: string,
  ): void => {
    if (Array.isArray(value)) return value.forEach((item, i) => walk(item, `${path}[${i}]`, undefined, ''));
    if (value === null || typeof value !== 'object') return;
    const record = value as Record<string, unknown>;
    if (record.kind === 'sourcePower' && !sourcePower.has(path))
      found.push(
        violation(
          'SCHEMA_INVALID',
          path,
          'source power requires one direct damage, pump, or counter effect on a creature battlefield activation without a sacrifice or exile cost',
        ),
      );
    if (record.kind === 'targetPower') {
      const parentTarget =
        parent?.target !== null && typeof parent?.target === 'object'
          ? (parent.target as { kind?: unknown; count?: unknown; anyNumber?: unknown })
          : undefined;
      const validParent =
        parent?.kind === 'pumpUntilEndOfTurn' &&
        parent.scope === undefined &&
        (key === 'power' || key === 'toughness') &&
        parentTarget !== undefined &&
        parentTarget.count === undefined &&
        parentTarget.anyNumber === undefined &&
        (parentTarget.kind === 'targetCreature' ||
          parentTarget.kind === 'targetCreatureYouControl' ||
          parentTarget.kind === 'targetCreatureOpponentControls' ||
          parentTarget.kind === 'thatCreature');
      if (!validParent) {
        found.push(
          violation(
            'SCHEMA_INVALID',
            path,
            'target power is legal only in the power or toughness of an unscoped single-creature pumpUntilEndOfTurn',
          ),
        );
      }
    }
    if (
      record.kind === 'sourceCounterCount' &&
      sourceCounters.get(path) !== record.sourceNoun &&
      parent?.kind !== 'drawCards' &&
      parent?.kind !== 'dealDamage' &&
      parent?.kind !== 'setLife' &&
      !(
        path.startsWith('abilities[') &&
        (record.sourceNoun === 'artifact' ||
          record.sourceNoun === 'creature' ||
          record.sourceNoun === 'enchantment')
      )
    )
      found.push(
        violation(
          'SCHEMA_INVALID',
          path,
          'a source counter count is legal only as the token count of a "when this dies" ability on a card of the named type',
        ),
      );
    if (
      (record.kind === 'filteredCount' || record.kind === 'countMatching') &&
      record.printed !== undefined
    ) {
      const allowed = typeof parent?.kind === 'string' ? AMOUNT_PRESENTATIONS[parent.kind] : undefined;
      const ok =
        (record.kind !== 'countMatching' || parent?.kind === 'addMana' || parent?.kind === 'putCounters') &&
        (record.printed !== 'X' ||
          (parent?.kind !== 'dealDamage' && parent?.kind !== 'gainLife') ||
          damageThenLife.has(path)) &&
        ((allowed !== undefined && allowed[0] === key && allowed[1].includes(String(record.printed))) ||
          (parent?.kind === 'putCounters' && key === 'count' && record.printed === 'forEach')) &&
        (parent?.kind !== 'createToken' || isCreatureTokenSpec(parent.token as TokenSpec)) &&
        (parent?.kind !== 'addMana' || manaPresentationFits(parent.produces, record.printed));
      if (!ok)
        found.push(
          violation(
            'SCHEMA_INVALID',
            `${path}.printed`,
            `this sentence has no "${String(record.printed)}" form for a counted quantity; leave the field out`,
          ),
        );
    }
    for (const [child, item] of Object.entries(record))
      walk(item, path === '' ? child : `${path}.${child}`, record, child);
  };
  walk(card, '', undefined, '');
  return found;
}

function checkSplitSpell(card: Extract<Card, { kind: 'instant' | 'sorcery' }>): Violation[] {
  const front = splitSpellFaceOf(card, 0)!;
  const back = splitSpellFaceOf(card, 1)!;
  const {
    id: _id,
    name,
    kind,
    rarity: _rarity,
    set: _set,
    colors: _colors,
    manaCost,
    splitSpell,
    oracleText: _text,
    flavorText: _flavor,
    ...shell
  } = card;
  const found = Object.entries(shell)
    .filter(
      ([, value]) => value !== undefined && value !== null && !(Array.isArray(value) && value.length === 0),
    )
    .map(([key]) => violation('SCHEMA_INVALID', key, 'split spell rules belong to the individual halves'));
  if (splitSpell?.aftermath === true && splitSpell.fuse === true) {
    found.push(
      violation('SCHEMA_INVALID', 'splitSpell.fuse', 'a split spell cannot have both Aftermath and Fuse'),
    );
  }
  if (kind !== front.kind || name !== `${front.name} // ${back.name}` || front.name === back.name) {
    found.push(
      violation('SCHEMA_INVALID', 'splitSpell.faces', 'split spell identity must match both named halves'),
    );
  }
  if (canonicalJson(manaCost) !== canonicalJson(splitSpellManaCost(front.manaCost, back.manaCost))) {
    found.push(violation('SCHEMA_INVALID', 'manaCost', 'split spell mana cost must combine both halves'));
  }
  const fused = fusedSplitSpellFaceOf(card);
  if (splitSpell?.fuse === true) {
    for (const [index, face] of ([front, back] as const).entries()) {
      if (
        face.modes !== undefined ||
        face.may !== undefined ||
        face.unless !== undefined ||
        face.additionalCost !== undefined ||
        face.alternativeCost !== undefined ||
        face.kicker !== undefined ||
        face.overload !== undefined ||
        face.flashback !== undefined ||
        face.replicate !== undefined ||
        face.rebound === true ||
        face.miracle !== undefined ||
        face.manaCost.hasX
      ) {
        found.push(
          violation(
            'SCHEMA_INVALID',
            `splitSpell.faces[${index}]`,
            'fused split spell halves cannot carry modes, may, unless, X, or alternate casting modifiers',
          ),
        );
      }
    }
    if (fused !== null) {
      found.push(
        ...checkEffects(fused).map((issue) => ({
          ...issue,
          path: `splitSpell.fuse${issue.path === '' ? '' : `.${issue.path}`}`,
        })),
      );
    }
  }
  return [
    ...found,
    ...checkColorIdentity(card),
    ...checkOracleText(card),
    ...checkFlavorText(card),
    ...[front, back].flatMap((face, index) =>
      validateCardRecord(face).map((issue) => ({
        ...issue,
        path: `splitSpell.faces[${index}]${issue.path === '' ? '' : `.${issue.path}`}`,
      })),
    ),
  ];
}

function checkSplitRoom(
  card: Extract<Card, { kind: 'enchantment' }> & {
    readonly splitRoom: NonNullable<Extract<Card, { kind: 'enchantment' }>['splitRoom']>;
  },
): Violation[] {
  const front = splitRoomFaceOf(card, 0)!;
  const back = splitRoomFaceOf(card, 1)!;
  const {
    id: _id,
    name,
    kind: _kind,
    rarity: _rarity,
    set: _set,
    colors: _colors,
    subtypes,
    manaCost,
    splitRoom: _splitRoom,
    oracleText: _text,
    flavorText: _flavor,
    ...shell
  } = card;
  const found = Object.entries(shell)
    .filter(
      ([, value]) => value !== undefined && value !== null && !(Array.isArray(value) && value.length === 0),
    )
    .map(([key]) => violation('SCHEMA_INVALID', key, 'split Room rules belong to the individual doors'));
  if (!subtypes.includes('Room') || !front.subtypes.includes('Room') || !back.subtypes.includes('Room')) {
    found.push(
      violation('SCHEMA_INVALID', 'subtypes', 'split Room cards and both doors must have subtype Room'),
    );
  }
  if (name !== `${front.name} // ${back.name}` || front.name === back.name) {
    found.push(
      violation('SCHEMA_INVALID', 'splitRoom.faces', 'split Room identity must match both named doors'),
    );
  }
  if (canonicalJson(manaCost) !== canonicalJson(splitSpellManaCost(front.manaCost, back.manaCost))) {
    found.push(violation('SCHEMA_INVALID', 'manaCost', 'split Room mana cost must combine both doors'));
  }
  return [
    ...found,
    ...checkColorIdentity(card),
    ...checkOracleText(card),
    ...checkFlavorText(card),
    ...[front, back].flatMap((face, index) =>
      validateCardRecord(face).map((issue) => ({
        ...issue,
        path: `splitRoom.faces[${index}]${issue.path === '' ? '' : `.${issue.path}`}`,
      })),
    ),
  ];
}

/** The card-bound flag and its layer-aware static marker are one atomic rule. */
function checkPalisadeDamageRedirection(card: Card): Violation[] {
  if (card.kind !== 'creature' || card.redirectControllerAndOtherPermanentsDamageToSelf !== true) {
    return [];
  }
  const marker = card.abilities.filter(
    (ability) =>
      ability.kind === 'static' &&
      ability.scope === 'self' &&
      ability.subtype === null &&
      ability.filter === undefined &&
      ability.activeDuring === undefined &&
      ability.enabledWhile === undefined &&
      ability.modification.kind === 'preventCombatDamage',
  );
  if (marker.length === 1 && card.abilities.length === 1) return [];
  return [
    violation(
      'ABILITY_ILLEGAL_ON_CARD_TYPE',
      'redirectControllerAndOtherPermanentsDamageToSelf',
      'the Palisade damage-redirection flag requires exactly one unconditional self-scoped preventCombatDamage marker and no independent abilities',
    ),
  ];
}

/** A printed payment gloss is derived only for one source-attested hybrid pip. */
function checkHybridManaReminder(card: Card): Violation[] {
  if (
    card.kind === 'land' ||
    card.kind === 'battle' ||
    (card.printedHybridManaReminder !== true && card.printedHybridManaReminderRow !== true) ||
    (hybridManaReminderText(card.manaCost) !== null &&
      (card.printedHybridManaReminderRow !== true || card.printedHybridManaReminder === true))
  ) {
    return [];
  }
  return [
    violation(
      'HYBRID_MANA_REMINDER_INVALID',
      'printedHybridManaReminder',
      'a printed hybrid mana reminder requires exactly one hybrid mana symbol, and its row form requires the plain flag',
    ),
  ];
}

function keywordLineItemIdentity(item: NonNullable<Card['keywordLineGroups']>[number][number]): string {
  return typeof item === 'string' ? `keyword:${item}` : `ability:${canonicalJson(item)}`;
}

/** The optional print layout must be an exact permutation of the structured rules vocabulary. */
function checkKeywordLineGroups(card: Card): Violation[] {
  const groups = card.keywordLineGroups;
  if (groups === undefined) return [];
  const expected = [
    ...card.keywords.map((keyword) => `keyword:${keyword}`),
    ...(card.keywordAbilities ?? []).map((ability) => `ability:${canonicalJson(ability)}`),
  ].sort();
  const actual = groups.flat().map(keywordLineItemIdentity).sort();
  if (canonicalJson(actual) === canonicalJson(expected)) return [];
  return [
    violation(
      'KEYWORD_LINE_GROUPS_MISMATCH',
      'keywordLineGroups',
      'keyword line groups must contain every printed keyword and keyword ability exactly once',
    ),
  ];
}

function levelTierAbilityAdmitted(ability: Ability): boolean {
  switch (ability.kind) {
    case 'activated':
      return ability.loyaltyCost === undefined;
    case 'triggered':
      return true;
    case 'static':
      return (
        (ability.enabledWhile ?? null) === null &&
        ability.activeDuring === undefined &&
        (isLayeredStaticModification(ability.modification) ||
          isCombatStaticModification(ability.modification) ||
          isTransformStaticModification(ability.modification) ||
          ability.modification.kind === 'preventDamageToYouAndCreaturesYouControl')
      );
    default:
      return false;
  }
}

function checkLevelUp(card: Card): Violation[] {
  if (card.kind !== 'creature' || card.levelUp === undefined) return [];
  return card.levelUp.tiers.flatMap((tier, index) => {
    const prefix = `levelUp.tiers[${String(index)}]`;
    const face: Card = {
      ...card,
      levelUp: undefined,
      power: tier.power,
      toughness: tier.toughness,
      keywords: tier.keywords,
      keywordAbilities: tier.keywordAbilities,
      keywordLineGroups: tier.keywordLineGroups,
      printedKeywordReminders: tier.printedKeywordReminders,
      abilities: tier.abilities,
    };
    const admitted = tier.abilities.flatMap((ability, at) =>
      levelTierAbilityAdmitted(ability)
        ? []
        : [
            violation(
              'ABILITY_ILLEGAL_ON_CARD_TYPE',
              `${prefix}.abilities[${String(at)}]`,
              'a level band grants an activated, triggered, or layered or combat static ability',
            ),
          ],
    );
    const checked = [
      ...checkCreatureStats(face),
      ...checkKeywords(face),
      ...checkKeywordLineGroups(face),
      ...checkEffects(face),
      ...checkAbilities(face),
      ...checkManaAbilities(face),
    ].map((found) => ({ ...found, path: found.path.length === 0 ? prefix : `${prefix}.${found.path}` }));
    return [...admitted, ...checked];
  });
}

/**
 * CR 714: a Saga is an Enchantment with the Saga subtype and chapter abilities 1..N.
 *
 * The three pieces are one contract: the subtype is what makes the kernel add
 * lore counters and sacrifice at the end, and the chapter abilities are what
 * those counters trigger. A chapter ability on a non-Saga would never fire, and
 * a Saga with no chapters would be sacrificed with nothing to read, so both
 * are refused here rather than left to be a card that quietly does nothing.
 * Chapters are required to be contiguous from I so that every counter crossing
 * (CR 714.2c) has an ability to answer it.
 */
function checkSaga(card: Card): Violation[] {
  const isSaga = isSagaCard(card);
  const numbers = card.abilities.flatMap((ability) => chaptersOf(ability) ?? []);
  if (
    (card.kind === 'enchantment' || (card.kind === 'land' && card.enchantment === true)) &&
    card.sagaChapters !== undefined
  ) {
    const found: Violation[] = [];
    if (!isSaga) {
      found.push(
        violation(
          'SUBTYPE_ILLEGAL_ON_CARD_TYPE',
          'sagaChapters',
          'a Saga must carry both the Saga subtype and sagaChapters',
        ),
      );
    }
    if (card.kind === 'enchantment' && card.aura !== undefined) {
      found.push(violation('SAGA_INVALID', 'aura', 'a Saga is not an Aura'));
    }
    const seen = new Set<number>();
    for (const [index, chapter] of card.sagaChapters.entries()) {
      for (const num of chapter.chapters) {
        if (seen.has(num)) {
          found.push(
            violation(
              'ABILITY_ILLEGAL_ON_CARD_TYPE',
              `sagaChapters[${index}].chapters`,
              `duplicate Saga chapter ${String(num)}`,
            ),
          );
        }
        seen.add(num);
      }
      for (const [effectIndex, effect] of chapter.effects.entries()) {
        const path = `sagaChapters[${index}].effects[${effectIndex}]`;
        found.push(...checkEffectParams(effect, path, card.colors));
      }
    }
    return found;
  }
  if (!isSaga) {
    return numbers.length === 0
      ? []
      : [
          violation(
            'SAGA_INVALID',
            'abilities',
            'a chapter ability is legal only on an Enchantment with subtype Saga',
          ),
        ];
  }
  const found: Violation[] = [];
  if (card.kind === 'enchantment' && card.aura !== undefined) {
    found.push(violation('SAGA_INVALID', 'aura', 'a Saga is not an Aura'));
  }
  if (numbers.length === 0) {
    found.push(violation('SAGA_INVALID', 'abilities', 'a Saga must carry at least one chapter ability'));
    return found;
  }
  const sorted = [...numbers].sort((a, b) => a - b);
  if (sorted.some((chapter, index) => chapter !== index + 1)) {
    found.push(
      violation(
        'SAGA_INVALID',
        'abilities',
        'a Saga prints each chapter number exactly once, counting up from I with no gaps',
      ),
    );
  }
  return found;
}

/** Siege is the transforming Battle subtype; its two pieces are one contract. */
function checkBattle(card: Card): Violation[] {
  if (card.kind !== 'battle') return [];
  const siege = card.subtypes.includes('Siege');
  if (siege && card.backFace === undefined) {
    return [
      violation('BATTLE_INVALID', 'backFace', 'a Siege must carry the transforming back face it may cast'),
    ];
  }
  if (!siege && card.backFace !== undefined) {
    return [
      violation(
        'BATTLE_INVALID',
        'subtypes',
        'a Battle with a transforming back face must have subtype Siege',
      ),
    ];
  }
  const back = transformedBackFaceOf(card);
  if (back === null) return [];
  return validateCardRecord(back, { transformedFace: true }).map((found) => ({
    ...found,
    path: found.path.length === 0 ? 'backFace' : `backFace.${found.path}`,
  }));
}

/**
 * The closed transforming-creature subset (CR 712): a creature front, a
 *
 * Each transform ability is an exact shape rather than a field on a general
 * transforming card does — "transforms into" triggers, another layout on the
 * same card, a front with no way to reach its back — stays refused, so an
 * accepted card is one the kernel plays exactly.
 */
function checkTransformingCreature(card: Card, context: CardValidationContext): Violation[] {
  const found: Violation[] = [];
  const front = hasTransformBackFace(card);
  const face = context.transformingCreatureFace === true;
  for (const [index, ability] of card.abilities.entries()) {
    const path = `abilities[${String(index)}]`;
    if (
      ability.kind === 'triggered' &&
      ability.lastTurnSpells !== undefined &&
      !isSelfTransformAbility(ability)
    )
      found.push(
        violation(
          'TRANSFORM_INVALID',
          `${path}.lastTurnSpells`,
          'lastTurnSpells gates only a werewolf transform trigger',
        ),
      );
    if (!isSelfTransformAbility(ability)) {
      if (
        !front &&
        !face &&
        (ability.kind === 'activated' || ability.kind === 'triggered') &&
        ability.effects.some((effect) => effect.kind === 'transformSelf')
      ) {
        found.push(
          violation(
            'TRANSFORM_INVALID',
            `${path}.effects`,
            'only a transforming double-faced creature can transform itself',
          ),
        );
      }
      continue;
    }
    if (!front && !face) {
      found.push(
        violation(
          'TRANSFORM_INVALID',
          `${path}.transformSelf`,
          'only a transforming double-faced creature can transform itself',
        ),
      );
    } else if (!isClosedSelfTransform(ability)) {
      found.push(
        violation(
          'TRANSFORM_INVALID',
          path,
          'a self-transform ability pays mana only, taps the source and one other untapped Vampire with no mana, discards one card once each turn, draws one then transforms for {2}{B} and another creature once each turn, is an optional own-upkeep transform, or is the each-upkeep werewolf trigger, with nothing else',
        ),
      );
    }
  }
  if (!hasTransformBackFace(card)) return found;
  if (
    ('adventure' in card && card.adventure !== undefined) ||
    (card.kind === 'creature' && card.levelUp !== undefined) ||
    card.modalLand !== undefined ||
    card.modalBackFace !== undefined
  )
    found.push(
      violation('TRANSFORM_INVALID', 'backFace', 'a transforming creature has no other alternate layout'),
    );
  const hasDayboundOrDisturb = (card.keywordAbilities ?? []).some(
    (kw) => kw.kind === 'daybound' || kw.kind === 'disturb',
  );
  if (
    !hasDayboundOrDisturb &&
    !card.abilities.some(
      (ability) =>
        isSelfTransformAbility(ability) ||
        isExileReturnTransformTrigger(ability) ||
        ((ability.kind === 'activated' ||
          ability.kind === 'triggered' ||
          ability.kind === 'stateTriggered') &&
          ability.effects.some(
            (effect) =>
              effect.kind === 'transformSelf' ||
              effect.kind === 'returnSelfTransformedAtNextEndStep' ||
              effect.kind === 'transformSelfAndAttachToTargetCreatureControlledByTriggeringPlayer' ||
              effect.kind === 'putCounterAndIfAtLeastRemoveAndTransform' ||
              effect.kind === 'lookTopMayRevealMatchingTransform' ||
              effect.kind === 'surveilThenMayTransformIfGraveyardAtLeast' ||
              effect.kind === 'putCounterThenTransformIfAtLeast' ||
              effect.kind === 'scheduleExileReturnSelfTransformedAtEndOfCombat' ||
              effect.kind === 'putCounterOnTargetThenTransformIfToughnessAtLeast' ||
              effect.kind === 'returnSelfTransformedFromGraveyard' ||
              effect.kind === 'millAndTransformIfMilledMatches' ||
              (effect.kind === 'pareto42CreatureAndTriggerAction' &&
                effect.mode === 'tamiyoThirdDrawTransform') ||
              (effect.kind === 'wave22LegacyAction' &&
                (effect.mode === 'transformSelfAtBeginningOfNextUpkeep' ||
                  effect.mode === 'removeCounterAndTransformIfZero')) ||
              (effect.kind === 'pareto44bVintageCubeAction' &&
                effect.mode === 'cecilLoseDamageLifeMaybeTransform') ||
              (effect.kind === 'selfTransformOrStatChangeAction' &&
                effect.mode === 'exileAndReturnTransformed') ||
              (effect.kind === 'pareto45bVintageCubeCloseAction' &&
                (effect.mode === 'transformSelfFace' || effect.mode === 'exileAjaniReturnTransformed')) ||
              (effect.kind === 'pareto45dPauperGlobalAction' && effect.mode === 'craftTransform'),
          )),
    )
  )
    found.push(
      violation('TRANSFORM_INVALID', 'backFace', 'the front face must carry the ability that transforms it'),
    );
  const back = transformedBackFaceOf(card);
  if (back === null) return found;
  const omitInPlaceLoyalty =
    back.kind === 'planeswalker' &&
    card.backFace.kind === 'planeswalker' &&
    card.backFace.startingLoyalty === undefined;
  return [
    ...found,
    ...validateCardRecord(back, {
      transformedFace: true,
      transformingCreatureFace: true,
    })
      .filter((v) => !(omitInPlaceLoyalty && v.path === 'startingLoyalty'))
      .map((v) => ({
        ...v,
        path: v.path.length === 0 ? 'backFace' : `backFace.${v.path}`,
      })),
  ];
}

function isExileReturnTransformTrigger(ability: Ability): boolean {
  return (
    (ability.kind === 'triggered' || ability.kind === 'activated') &&
    ability.effects.some((effect) => effect.kind === 'exileAndReturnSelfTransformed')
  );
}

const ACTIVATED_TRANSFORM_KEYS = new Set(['kind', 'cost', 'effects', 'transformSelf', 'activateOnlyIf']);
const TRIGGERED_TRANSFORM_KEYS = new Set(['kind', 'condition', 'effects', 'transformSelf', 'lastTurnSpells']);

function isClosedSelfTransform(ability: Ability): boolean {
  if (ability.kind !== 'activated' && ability.kind !== 'triggered') return false;
  const present = Object.entries(ability)
    .filter(([, value]) => value !== undefined)
    .map(([key]) => key);
  if (ability.effects.length !== 0) {
    return (
      ability.kind === 'activated' &&
      present.every((key) => ACTIVATED_TRANSFORM_KEYS.has(key) || key === 'activateOnlyOnceEachTurn') &&
      ability.activateOnlyOnceEachTurn === true &&
      canonicalJson(ability.effects) ===
        canonicalJson([{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }]) &&
      canonicalJson(ability.cost) ===
        canonicalJson(
          ActivationCostSchema.parse({
            mana: { generic: 2, B: 1 },
            sacrificeMatching: { count: 1, filter: { cardTypes: ['creature'] }, excludeSource: true },
          }),
        )
    );
  }
  if (ability.kind === 'activated') {
    if (ability.activateOnlyOnceEachTurn === true) {
      return (
        present.every((key) => ACTIVATED_TRANSFORM_KEYS.has(key) || key === 'activateOnlyOnceEachTurn') &&
        canonicalJson(ability.cost) === canonicalJson(ActivationCostSchema.parse({ mana: {}, discard: 1 }))
      );
    }
    if (ability.activateOnlyAsSorcery === true) {
      return (
        present.every((key) => ACTIVATED_TRANSFORM_KEYS.has(key) || key === 'activateOnlyAsSorcery') &&
        ((ability.cost.sacrificeMatching?.count === 1 &&
          ability.cost.sacrificeMatching.filter.subtypes?.length === 1 &&
          !ability.cost.tapSelf &&
          !ability.cost.sacrificeSelf) ||
          canonicalJson(ability.cost) ===
            canonicalJson(ActivationCostSchema.parse({ mana: ability.cost.mana })))
      );
    }
    return (
      present.every((key) => ACTIVATED_TRANSFORM_KEYS.has(key)) &&
      (canonicalJson(ability.cost) ===
        canonicalJson(ActivationCostSchema.parse({ mana: ability.cost.mana })) ||
        canonicalJson(ability.cost) ===
          canonicalJson(
            ActivationCostSchema.parse({
              mana: {},
              tapSelf: true,
              tapMatching: { count: 1, filter: { subtypes: ['Vampire'] } },
            }),
          ))
    );
  }
  if (ability.optional === true) {
    return (
      ability.condition === 'beginningOfYourUpkeep' &&
      present.every((key) =>
        ['kind', 'condition', 'effects', 'transformSelf', 'optional', 'optionalControllerPayment'].includes(
          key,
        ),
      ) &&
      (ability.optionalControllerPayment === undefined ||
        canonicalJson(ability.optionalControllerPayment) ===
          canonicalJson({ cost: mana({ generic: 2, B: 2 }) }))
    );
  }
  return (
    ability.kind === 'triggered' &&
    present.every((key) => TRIGGERED_TRANSFORM_KEYS.has(key)) &&
    ability.condition === 'beginningOfEachPlayersUpkeep' &&
    ability.lastTurnSpells !== undefined
  );
}

function checkAdventure(card: Card): Violation[] {
  const face = adventureFaceOf(card);
  if (face === null) return [];
  return validateCardRecord(face, { adventureFace: true }).map((found) => ({
    ...found,
    path: found.path.length === 0 ? 'adventure' : `adventure.${found.path}`,
  }));
}

function checkPrepareSpell(card: Card): Violation[] {
  const face = prepareSpellFaceOf(card);
  if (face === null) return [];
  return validateCardRecord(face, { adventureFace: true }).map((found) => ({
    ...found,
    path: found.path.length === 0 ? 'prepareSpell' : `prepareSpell.${found.path}`,
  }));
}

function checkModalLand(card: Card): Violation[] {
  const face = modalLandFaceOf(card);
  if (face === null) return [];
  if ('adventure' in card && card.adventure !== undefined) {
    return [
      violation('SCHEMA_INVALID', 'modalLand', 'a card cannot have both an Adventure and a modal land'),
    ];
  }
  if ('modalBackFace' in card && card.modalBackFace !== undefined) {
    return [violation('SCHEMA_INVALID', 'modalLand', 'a card cannot have both modalLand and modalBackFace')];
  }
  return validateCardRecord(face).map((found) => ({
    ...found,
    path: found.path.length === 0 ? 'modalLand' : `modalLand.${found.path}`,
  }));
}

function checkModalBackFace(card: Card): Violation[] {
  const face = modalBackFaceOf(card);
  if (face === null) return [];
  if ('adventure' in card && card.adventure !== undefined) {
    return [
      violation(
        'SCHEMA_INVALID',
        'modalBackFace',
        'a card cannot have both an Adventure and a modal back face',
      ),
    ];
  }
  return validateCardRecord(face).map((found) => ({
    ...found,
    path: found.path.length === 0 ? 'modalBackFace' : `modalBackFace.${found.path}`,
  }));
}

/** A chosen entry count can only read an X announced by this permanent spell. */
function checkEntryReplacement(card: Card): Violation[] {
  const found: Violation[] = [];
  if (card.kind === 'creature' && card.entryReplacement?.kind === 'entersAsCopyOfCreature') {
    if (card.entryReplacement.filter !== undefined) {
      found.push(...checkPermanentFilterLists(card.entryReplacement.filter, 'entryReplacement.filter'));
    }
    const except = card.entryReplacement.except;
    if (except !== undefined) {
      for (const [index, ability] of (except.addTriggeredAbilities ?? []).entries()) {
        found.push(
          ...checkCopyExceptionAbility(
            card,
            ability,
            `entryReplacement.except.addTriggeredAbilities[${index}]`,
          ),
        );
      }
      for (const [index, ability] of (except.addActivatedAbilities ?? []).entries()) {
        found.push(
          ...checkCopyExceptionAbility(
            card,
            ability,
            `entryReplacement.except.addActivatedAbilities[${index}]`,
          ),
        );
      }
    }
  }
  if (card.kind === 'creature' && card.entryReplacement?.kind === 'entersAsCharacteristicChoice') {
    const identities = new Set<string>();
    for (const [index, mode] of card.entryReplacement.modes.entries()) {
      const identity = entryCharacteristicIdentity(card, mode);
      if (identities.has(identity)) {
        found.push(
          violation(
            'DUPLICATE_ENTRY_MODE',
            `entryReplacement.modes[${String(index)}]`,
            'each entry choice must produce different copiable characteristics on this creature',
          ),
        );
      }
      identities.add(identity);
    }
  }
  const bloodthirst = printedEntryReplacement(card);
  if (bloodthirst?.kind === 'entersWithCounters' && bloodthirst.onlyIfOpponentDealtDamageThisTurn) {
    const entry = bloodthirst;
    const validBloodthirstCount =
      typeof entry.count === 'number' || entry.count.kind === 'damageDealtToOpponentsThisTurn';
    if (
      card.kind !== 'creature' ||
      entry.counter !== 'plusOnePlusOne' ||
      !validBloodthirstCount ||
      entry.onlyIfPermanentLeftThisTurn !== undefined ||
      entry.onlyIfControllerAttackedThisTurn !== undefined ||
      entry.onlyIfCreatureDiedThisTurn !== undefined ||
      entry.printedAbilityWord !== undefined
    ) {
      found.push(
        violation(
          'SCHEMA_INVALID',
          'entryReplacement.onlyIfOpponentDealtDamageThisTurn',
          'bloodthirst is a creature entering with a fixed or damageDealtToOpponentsThisTurn number of +1/+1 counters',
        ),
      );
    }
  }
  if (
    (card.kind === 'creature' || card.kind === 'artifact' || card.kind === 'enchantment') &&
    card.entryReplacement?.kind === 'entersWithCounters' &&
    typeof card.entryReplacement.count !== 'number' &&
    card.entryReplacement.count.kind === 'chosenX' &&
    !card.manaCost.hasX
  ) {
    found.push(
      violation(
        'CHOSEN_X_WITHOUT_X_COST',
        'entryReplacement.count',
        'a chosen-X entry count is legal only on a permanent whose mana cost contains X',
      ),
    );
  }
  return found;
}

/** Canonical layer-1 result of applying one characteristic package to its printed creature. */
function entryCharacteristicIdentity(
  card: Extract<Card, { kind: 'creature' }>,
  mode: EntryCharacteristicMode,
): string {
  return canonicalJson({
    power: mode.power,
    toughness: mode.toughness,
    subtypes: [...new Set([...card.subtypes, ...(mode.addSubtypes ?? [])])].sort(),
    keywords: [...new Set([...card.keywords, ...(mode.addKeywords ?? [])])].sort(),
    keywordAbilities: [
      ...new Set(
        [...(card.keywordAbilities ?? []), ...(mode.addKeywordAbilities ?? [])].map((ability) =>
          canonicalJson(ability),
        ),
      ),
    ].sort(),
  });
}

/** "Spend only black mana on X" needs an X in the cost to restrict. */
function checkXSpendColor(card: Card): Violation[] {
  if (card.kind === 'land' || card.kind === 'battle' || card.xSpendColor === undefined) return [];
  return card.manaCost.hasX
    ? []
    : [
        violation(
          'CHOSEN_X_WITHOUT_X_COST',
          'xSpendColor',
          'an X spending restriction is legal only on a cost that contains X',
        ),
      ];
}

/** Refuse redundant conditional flash on instants or cards that already print Flash. */
function checkConditionalFlash(card: Card): Violation[] {
  if (card.kind === 'land' || card.kind === 'battle' || card.conditionalFlash === undefined) return [];
  if (card.kind === 'instant') {
    return [
      violation(
        'CASTING_RULE_ILLEGAL_ON_CARD_TYPE',
        'conditionalFlash',
        'an instant already has instant timing and cannot carry conditionalFlash',
      ),
    ];
  }
  if ((card.keywordAbilities ?? []).some((ability) => ability.kind === 'flash')) {
    return [
      violation(
        'CASTING_RULE_ILLEGAL_ON_CARD_TYPE',
        'conditionalFlash',
        'a card with flash already has flash timing and cannot carry conditionalFlash',
      ),
    ];
  }
  return [];
}

/** Refuse spell-only casting modifiers and multi-face fields on a land creature (CR 305.9). */
function checkLandCreature(card: Card): Violation[] {
  if (!isLandCreature(card)) return [];
  const forbidden: readonly [string, boolean][] = [
    ['devoid', card.devoid === true],
    ['bestow', card.bestow !== undefined],
    ['adventure', card.adventure !== undefined],
    ['modalLand', card.modalLand !== undefined],
    ['modalBackFace', card.modalBackFace !== undefined],
    ['backFace', card.backFace !== undefined],
    ['kicker', card.kicker !== undefined],
    ['alternativeCost', card.alternativeCost !== undefined],
    ['castingRestriction', card.castingRestriction !== undefined],
    ['convoke', card.convoke === true],
    ['delve', card.delve === true],
    ['improvise', card.improvise === true],
    ['selfCostReduction', card.selfCostReduction !== undefined],
    ['conditionalFlash', card.conditionalFlash !== undefined],
    ['additionalCost', card.additionalCost !== undefined],
    ['castFromGraveyard', card.castFromGraveyard !== undefined],
    ['xSpendColor', card.xSpendColor !== undefined],
    ['cannotBeCountered', card.cannotBeCountered === true],
    ['printedHybridManaReminder', card.printedHybridManaReminder === true],
    ['printedHybridManaReminderRow', card.printedHybridManaReminderRow === true],
  ];
  return forbidden.flatMap(([field, present]) =>
    present
      ? [
          violation(
            'CASTING_RULE_ILLEGAL_ON_CARD_TYPE',
            field,
            `a land creature is played as a land, not cast, and cannot carry ${field}`,
          ),
        ]
      : [],
  );
}

/** Refuse Bestow combinations outside the stat-and-keyword family. */
function checkBestow(card: Card): Violation[] {
  if (card.kind !== 'creature' || card.bestow === undefined) return [];
  if (
    card.enchantment === true &&
    !card.artifact &&
    card.abilities.every(
      (ability) => ability.kind === 'triggered' || ability.kind === 'activated' || ability.kind === 'static',
    ) &&
    (card.keywordAbilities ?? []).every(
      (ability) =>
        ability.kind === 'flash' || ability.kind === 'intimidate' || ability.kind === 'doubleStrike',
    ) &&
    !card.manaCost.hasX &&
    card.adventure === undefined &&
    card.backFace === undefined &&
    card.levelUp === undefined &&
    card.modalLand === undefined &&
    card.modalBackFace === undefined &&
    card.entryReplacement === undefined &&
    card.alternativeCost === undefined &&
    card.convoke !== true &&
    card.characteristicPowerToughness === undefined
  )
    return [
      ...checkManaCost({ ...card, manaCost: card.bestow.manaCost }),
      ...checkAura({
        ...card,
        kind: 'enchantment',
        subtypes: ['Aura'],
        abilities: [],
        aura: { enchant: 'creature', modifications: card.bestow.modifications },
      } as unknown as Card),
    ];
  return [
    violation(
      'CASTING_RULE_ILLEGAL_ON_CARD_TYPE',
      'bestow',
      'Bestow currently requires a plain enchantment creature with only stat and keyword grants',
    ),
  ];
}

function checkKicker(card: Card): Violation[] {
  if (card.kind === 'land') return [];
  const entry = 'entryReplacement' in card ? card.entryReplacement : undefined;
  if (
    entry?.kind === 'entersWithCounters' &&
    typeof entry.count !== 'number' &&
    entry.count.kind === 'timesKicked' &&
    card.kicker === undefined
  ) {
    return [violation('EFFECT_ILLEGAL_ON_CARD_TYPE', 'entryReplacement', 'counting kicks needs a kicker')];
  }
  if (card.kicker !== undefined && card.kicker.multi === true && card.convoke === true) {
    return [
      violation('CASTING_RULE_ILLEGAL_ON_CARD_TYPE', 'kicker', 'multikicker cannot combine with Convoke'),
    ];
  }
  if (isSpellCard(card) && card.kickedInstead !== undefined) {
    if (
      card.kicker === undefined ||
      card.kickedEffects !== undefined ||
      card.modes !== undefined ||
      card.kickedInstead.length < card.effects.length
    ) {
      return [
        violation(
          'EFFECT_ILLEGAL_ON_CARD_TYPE',
          'kickedInstead',
          'a kicked replacement needs a kicker, one effect per ordinary effect, and no modes or added kicked effects',
        ),
      ];
    }
    return checkEffects({ ...card, effects: card.kickedInstead, kickedInstead: undefined } as Card);
  }
  if (!isSpellCard(card) || card.kickedEffects === undefined) return [];
  if (card.kicker === undefined) {
    return [violation('EFFECT_ILLEGAL_ON_CARD_TYPE', 'kickedEffects', 'kicked-only effects need a kicker')];
  }
  const ordinary = card.effects.length;
  const kicked = checkEffects({
    ...card,
    effects: [...card.effects, ...card.kickedEffects],
    kickedEffects: undefined,
    modes: undefined,
  } as Card).flatMap((found) => {
    const match = /^effects\[(\d+)\]/u.exec(found.path);
    const index = match ? Number(match[1]) : -1;
    return index < ordinary
      ? []
      : [
          {
            ...found,
            path: found.path.replace(/^effects\[\d+\]/u, `kickedEffects[${String(index - ordinary)}]`),
          },
        ];
  });
  return kicked;
}

/** Convoke pays mana costs including X and multi-target spells in one cast action. */
function checkConvoke(card: Card): Violation[] {
  if (card.kind === 'land' || card.convoke !== true) return [];
  if (
    (card.manaCost.hybrid === undefined || (card.kind === 'creature' && card.cantSpendManaToCast === true)) &&
    card.alternativeCost === undefined &&
    card.additionalCost === undefined &&
    (!isSpellCard(card) ||
      (card.overload === undefined &&
        [...card.effects, ...(card.modes ?? []).flatMap((mode) => mode.effects)].every(
          (effect) =>
            !isTargetedFight(effect) && effect.kind !== 'shuffleTargetCardsFromGraveyardIntoLibrary',
        )))
  )
    return [];
  return [
    violation(
      'CASTING_RULE_ILLEGAL_ON_CARD_TYPE',
      'convoke',
      'Convoke requires a fixed ordinary mana cost and no staged targeting',
    ),
  ];
}

function checkAdditionalCost(card: Card): Violation[] {
  if (card.kind === 'land' || card.additionalCost === undefined) return [];
  if ('exileFromGraveyard' in card.additionalCost) {
    const filter = card.additionalCost.exileFromGraveyard.filter;
    if (filter !== undefined && Object.values(filter).every((value) => value === undefined)) {
      return [
        violation(
          'CASTING_RULE_ILLEGAL_ON_CARD_TYPE',
          'additionalCost.exileFromGraveyard.filter',
          'omit an empty filter to exile any card from your graveyard',
        ),
      ];
    }
  }
  return [];
}

/** Delve pays generic mana of a casting cost in one cast action (CR 702.66). */
function checkDelve(card: Card): Violation[] {
  if (card.kind === 'land' || card.delve !== true) return [];
  if (
    !isSpellCard(card) ||
    (card.overload === undefined &&
      card.targetCostIncrease === undefined &&
      [...card.effects, ...(card.modes ?? []).flatMap((mode) => mode.effects)].every(
        (effect) =>
          !(hasTarget(effect) && isMultipleTargetSpec(effect.target)) &&
          !isTargetedFight(effect) &&
          effect.kind !== 'shuffleTargetCardsFromGraveyardIntoLibrary',
      ))
  )
    return [];
  return [
    violation(
      'CASTING_RULE_ILLEGAL_ON_CARD_TYPE',
      'delve',
      'Delve currently does not combine with Overload, target cost increases, or staged targeting',
    ),
  ];
}

/** Improvise pays generic mana of a casting cost by tapping untapped artifacts (CR 702.126). */
function checkImprovise(card: Card): Violation[] {
  if (card.kind === 'land' || card.improvise !== true) return [];
  if (
    !isSpellCard(card) ||
    (card.overload === undefined &&
      card.targetCostIncrease === undefined &&
      [...card.effects, ...(card.modes ?? []).flatMap((mode) => mode.effects)].every(
        (effect) =>
          !(hasTarget(effect) && isMultipleTargetSpec(effect.target)) &&
          !isTargetedFight(effect) &&
          effect.kind !== 'shuffleTargetCardsFromGraveyardIntoLibrary',
      ))
  )
    return [];
  return [
    violation(
      'CASTING_RULE_ILLEGAL_ON_CARD_TYPE',
      'improvise',
      'Improvise currently does not combine with Overload, target cost increases, or staged targeting',
    ),
  ];
}

/** Keeps the supported CR 118.9 alternative costs well-typed and consistent with X. */
function checkAlternativeCost(card: Card): Violation[] {
  if (card.kind === 'land' || card.alternativeCost === undefined) return [];
  const violations: Violation[] = [];
  const alternativeBindsX =
    'kind' in card.alternativeCost &&
    card.alternativeCost.kind === 'exileFromHand' &&
    card.alternativeCost.manaValueEqualsX === true;
  if (card.manaCost.hasX && !alternativeBindsX) {
    violations.push(
      violation(
        'CASTING_RULE_ILLEGAL_ON_CARD_TYPE',
        'alternativeCost',
        'this alternative cost contains no X term and cannot be combined with a variable printed cost',
      ),
    );
  }
  if (!card.manaCost.hasX && alternativeBindsX) {
    violations.push(
      violation(
        'CASTING_RULE_ILLEGAL_ON_CARD_TYPE',
        'alternativeCost',
        'an alternative cost that defines X requires {X} in the spell mana cost',
      ),
    );
  }
  if ('kind' in card.alternativeCost && card.alternativeCost.kind === 'conditionalMana') {
    if (card.alternativeCost.mana.hasX) {
      violations.push(
        violation(
          'CASTING_RULE_ILLEGAL_ON_CARD_TYPE',
          'alternativeCost.mana',
          'a conditional alternative mana cost cannot contain X',
        ),
      );
    }
    if (manaValue(card.alternativeCost.mana) > MAX_MANA_VALUE) {
      violations.push(
        violation(
          'CASTING_RULE_ILLEGAL_ON_CARD_TYPE',
          'alternativeCost.mana',
          `alternative mana cost exceeds the slice ceiling of ${MAX_MANA_VALUE}`,
        ),
      );
    }
  }
  if (card.additionalCost !== undefined) {
    violations.push(
      violation(
        'CASTING_RULE_ILLEGAL_ON_CARD_TYPE',
        'alternativeCost',
        'the supported alternative and a separate additional cost cannot share one spell payment',
      ),
    );
  }
  return violations;
}

/** `oracleText`, when cached on the record, must equal the rendered text. */
function checkOracleText(card: Card): Violation[] {
  if (card.oracleText === undefined) return [];
  const rendered = renderOracleText(card);
  if (card.oracleText === rendered) return [];
  return [
    violation(
      'ORACLE_TEXT_MISMATCH',
      'oracleText',
      `oracle text is rendered from the structured card, not authored; expected ${JSON.stringify(rendered)}`,
    ),
  ];
}

/** Validates unknown input: schema first, then structural checks. */
export function validateCard(input: unknown): Violation[] {
  const parsed = CardSchema.safeParse(input);
  if (!parsed.success) return schemaIssuesToViolations(parsed.error.issues);
  return validateCardRecord(parsed.data);
}

/** True when `input` is a legal DSL card. */
export function isValidCard(input: unknown): input is Card {
  return validateCard(input).length === 0;
}
