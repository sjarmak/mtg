/**
 * The validation entry points.
 *
 * `validateCard` takes unknown input (LLM output, JSON on disk, a subprocess
 * response) and returns violations; it never throws for invalid data. Schema
 * failures short-circuit the structural pass because structural checks assume
 * a well-typed record.
 */
import type { Card, EntryCharacteristicMode } from '../card';
import { isSelfTransformAbility, type Ability } from '../abilities';
import { ActivationCostSchema } from '../ability-shape';
import {
  CardSchema,
  adventureFaceOf,
  isSpellCard,
  modalLandFaceOf,
  splitSpellFaceOf,
  splitSpellManaCost,
  transformedBackFaceOf,
} from '../card';
import { canonicalJson } from '../canonical-json';
import { hasTarget, isCreatureTokenSpec, isTargetedFight, type TokenSpec } from '../effects';
import { renderOracleText } from '../oracle';
import { hybridManaReminderText } from '../reminder';
import { isMultipleTargetSpec } from '../targets';
import type { Violation } from '../violations';
import { violation } from '../violations';
import { checkAbilities } from './abilities';
import { checkAura } from './aura';
import { checkColorIdentity, checkCostReduction, checkManaCost } from './cost';
import { checkEffects } from './effects';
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
}

export function validateCardRecord(card: Card, context: CardValidationContext = {}): Violation[] {
  if (isSpellCard(card) && card.splitSpell !== undefined) return checkSplitSpell(card);
  return [
    ...checkManaCost(card),
    ...checkAlternativeCost(card),
    ...checkConvoke(card),
    ...checkOverload(card),
    ...(context.transformedFace === true ? [] : checkColorIdentity(card)),
    ...checkCostReduction(card),
    ...checkEntryReplacement(card),
    ...checkPalisadeDamageRedirection(card),
    ...checkSupertypes(card),
    ...checkSubtypes(card),
    ...checkCreatureStats(card),
    ...checkKeywords(card),
    ...checkKeywordLineGroups(card),
    ...checkHybridManaReminder(card),
    ...checkAura(card),
    ...checkEffects(card),
    ...checkAmountPresentation(card),
    ...checkAbilities(card),
    ...checkManaAbilities(card),
    ...checkBattle(card),
    ...checkTransformingCreature(card, context),
    ...checkAdventure(card),
    ...checkModalLand(card),
    ...checkOracleText(card),
    ...checkFlavorText(card),
  ];
}

/** Where each printed form of a filtered count has a sentence of its own (`printedCount` in oracle.ts). */
const AMOUNT_PRESENTATIONS: Readonly<Record<string, readonly [string, readonly string[]]>> = {
  drawCards: ['count', ['forEach', 'X']],
  gainLife: ['amount', ['forEach']],
  loseLife: ['amount', ['forEach']],
  millCards: ['count', ['forEach']],
  createToken: ['count', ['forEach', 'X']],
};

/** The first source-power family has one direct effect on a battlefield activation. */
function sourcePowerFields(card: Card): ReadonlySet<string> {
  const fields = new Set<string>();
  if (card.kind !== 'creature') return fields;
  for (const [index, ability] of card.abilities.entries()) {
    if (
      ability.kind !== 'activated' ||
      ability.activationZone !== undefined ||
      ability.modes !== undefined ||
      ability.effects.length !== 1
    )
      continue;
    const cost = ability.cost;
    if (
      cost.sacrificeSelf ||
      cost.sacrificeOther !== undefined ||
      cost.sacrificeMatching !== undefined ||
      cost.sacrificeLandSubtypePair !== undefined ||
      cost.exileSelf
    )
      continue;
    const effect = ability.effects[0];
    const path = `abilities[${index}].effects[0]`;
    if (
      effect?.kind === 'dealDamage' &&
      effect.scope === undefined &&
      effect.players === undefined &&
      effect.division === undefined
    ) {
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
    }
  }
  return fields;
}

/**
 * A filtered count's `printed` form is legal only where its effect prints that
 * form, so one card keeps one encoding: anywhere else the sentence would ignore
 * the field and two records would print the same text.
 */
function checkAmountPresentation(card: Card): Violation[] {
  const found: Violation[] = [];
  const sourcePower = sourcePowerFields(card);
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
    if (record.kind === 'filteredCount' && record.printed !== undefined) {
      const allowed = typeof parent?.kind === 'string' ? AMOUNT_PRESENTATIONS[parent.kind] : undefined;
      const ok =
        allowed !== undefined &&
        allowed[0] === key &&
        allowed[1].includes(String(record.printed)) &&
        (parent?.kind !== 'createToken' || isCreatureTokenSpec(parent.token as TokenSpec));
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
    splitSpell: _split,
    oracleText: _text,
    flavorText: _flavor,
    ...shell
  } = card;
  const found = Object.entries(shell)
    .filter(
      ([, value]) => value !== undefined && value !== null && !(Array.isArray(value) && value.length === 0),
    )
    .map(([key]) => violation('SCHEMA_INVALID', key, 'split spell rules belong to the individual halves'));
  if (kind !== front.kind || name !== `${front.name} // ${back.name}` || front.name === back.name) {
    found.push(
      violation('SCHEMA_INVALID', 'splitSpell.faces', 'split spell identity must match both named halves'),
    );
  }
  if (canonicalJson(manaCost) !== canonicalJson(splitSpellManaCost(front.manaCost, back.manaCost))) {
    found.push(violation('SCHEMA_INVALID', 'manaCost', 'split spell mana cost must combine both halves'));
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
    card.printedHybridManaReminder !== true ||
    hybridManaReminderText(card.manaCost) !== null
  ) {
    return [];
  }
  return [
    violation(
      'HYBRID_MANA_REMINDER_INVALID',
      'printedHybridManaReminder',
      'a printed hybrid mana reminder requires exactly one hybrid mana symbol',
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
 * creature back face, and self-transform abilities that are nothing else.
 *
 * Each transform ability is an exact shape rather than a field on a general
 * one: an activated "{cost}: Transform this creature." pays mana only, and a
 * transform trigger is the werewolf each-upkeep pair. Anything else a printed
 * transforming card does — "transforms into" triggers, another layout on the
 * same card, a front with no way to reach its back — stays refused, so an
 * accepted card is one the kernel plays exactly.
 */
function checkTransformingCreature(card: Card, context: CardValidationContext): Violation[] {
  const found: Violation[] = [];
  const front = card.kind === 'creature' && card.backFace !== undefined;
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
    if (!isSelfTransformAbility(ability)) continue;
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
          'a self-transform ability is a mana-only "{cost}: Transform this creature." or the each-upkeep werewolf trigger, with nothing else',
        ),
      );
    }
  }
  if (card.kind !== 'creature' || card.backFace === undefined) return found;
  if (card.adventure !== undefined || card.levelUp !== undefined || card.modalLand !== undefined)
    found.push(
      violation('TRANSFORM_INVALID', 'backFace', 'a transforming creature has no other alternate layout'),
    );
  if (!card.abilities.some(isSelfTransformAbility))
    found.push(
      violation('TRANSFORM_INVALID', 'backFace', 'the front face must carry the ability that transforms it'),
    );
  const back = transformedBackFaceOf(card);
  if (back === null) return found;
  return [
    ...found,
    ...validateCardRecord(back, { transformedFace: true, transformingCreatureFace: true }).map((v) => ({
      ...v,
      path: v.path.length === 0 ? 'backFace' : `backFace.${v.path}`,
    })),
  ];
}

const ACTIVATED_TRANSFORM_KEYS = new Set(['kind', 'cost', 'effects', 'transformSelf']);
const TRIGGERED_TRANSFORM_KEYS = new Set(['kind', 'condition', 'effects', 'transformSelf', 'lastTurnSpells']);

function isClosedSelfTransform(ability: Ability): boolean {
  if ((ability.kind !== 'activated' && ability.kind !== 'triggered') || ability.effects.length !== 0)
    return false;
  const present = Object.entries(ability)
    .filter(([, value]) => value !== undefined)
    .map(([key]) => key);
  if (ability.kind === 'activated') {
    return (
      present.every((key) => ACTIVATED_TRANSFORM_KEYS.has(key)) &&
      canonicalJson(ability.cost) === canonicalJson(ActivationCostSchema.parse({ mana: ability.cost.mana }))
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
  return validateCardRecord(face).map((found) => ({
    ...found,
    path: found.path.length === 0 ? 'adventure' : `adventure.${found.path}`,
  }));
}

function checkModalLand(card: Card): Violation[] {
  const face = modalLandFaceOf(card);
  if (face === null) return [];
  if (card.kind === 'creature' && card.adventure !== undefined) {
    return [
      violation('SCHEMA_INVALID', 'modalLand', 'a card cannot have both an Adventure and a modal land'),
    ];
  }
  return validateCardRecord(face).map((found) => ({
    ...found,
    path: found.path.length === 0 ? 'modalLand' : `modalLand.${found.path}`,
  }));
}

/** A chosen entry count can only read an X announced by this permanent spell. */
function checkEntryReplacement(card: Card): Violation[] {
  const found: Violation[] = [];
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
  if (
    (card.kind === 'creature' || card.kind === 'artifact') &&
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

/** Convoke currently pays a fixed, ordinary mana cost in one cast action. */
function checkConvoke(card: Card): Violation[] {
  if (card.kind === 'land' || card.convoke !== true) return [];
  if (
    !card.manaCost.hasX &&
    card.manaCost.hybrid === undefined &&
    card.alternativeCost === undefined &&
    (!isSpellCard(card) ||
      (card.overload === undefined &&
        card.additionalCost === undefined &&
        [...card.effects, ...(card.modes ?? []).flatMap((mode) => mode.effects)].every(
          (effect) => !(hasTarget(effect) && isMultipleTargetSpec(effect.target)) && !isTargetedFight(effect),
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

/** Keeps the one supported CR 118.9 price from composing into untyped costs. */
function checkAlternativeCost(card: Card): Violation[] {
  if (card.kind === 'land' || card.alternativeCost === undefined) return [];
  const violations: Violation[] = [];
  if (card.manaCost.hasX) {
    violations.push(
      violation(
        'CASTING_RULE_ILLEGAL_ON_CARD_TYPE',
        'alternativeCost',
        'this alternative cost contains no X term and cannot be combined with a variable printed cost',
      ),
    );
  }
  if ((card.kind === 'instant' || card.kind === 'sorcery') && card.additionalCost !== undefined) {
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
