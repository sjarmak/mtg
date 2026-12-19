/**
 * The card a token is.
 *
 * CR 111.1: a token is a marker that is not a card but is treated as one on the
 * battlefield. This kernel takes that literally — `createToken` puts a real
 * `GameObject` on the battlefield with a real `Card` in it — and this function
 * is the one place that card is built.
 *
 * One owner, for the reason `isArtifact` has one. The kernel enumerates a
 * token's activated ability off `GameObject.card.abilities`, the renderer prints
 * the token's reminder text off the same record, the Forge transpiler writes its
 * token script from it, and the validators check it before any of them see it.
 * Four readers deriving "what type is this token, and what does it say" from the
 * spec independently is four chances to disagree; here it is decided once.
 *
 * The type rule is that sentence: a token that states a power and a toughness is
 * a creature token, and a token that states neither is an artifact token. A part
 * in the flagship set is the second kind — "an artifact whose only ability is
 * Fuse" — and giving it a body would mean a 0/0 the state-based actions bury on
 * arrival. Stating exactly one of the two is a `TOKEN_STATS_INCOMPLETE`
 * violation (`validate/effects.ts`) rather than a shape decided here.
 */
import type { Card } from './card';
import { canonicalJson } from './canonical-json';
import type { TokenSpec } from './effects';
import { isCreatureTokenSpec, tokenAbilities, TokenSpecSchema } from './effects';
import { ZERO_MANA_COST } from './mana';
import { COLORS } from './vocabulary';

/**
 * The set code of a token whose creating card is unknown, which is Forge's
 * convention too. A token minted by a known card prints that card's set
 * instead, as a real set's tokens carry its symbol.
 */
export const TOKEN_SET_CODE = 'TKN';

/** Every card `tokenCard` mints has an id with this prefix and nothing else does. */
const TOKEN_ID_PREFIX = 'token-';

/**
 * A card minted from a token spec. It has no mana cost (CR 111.4); its
 * `manaCost` is bookkeeping, so a face prints none. A token copy of a card is
 * not one of these: it copies the card's id and mana cost (CR 707.2).
 */
export function isTokenCard(card: Card): boolean {
  return card.id.startsWith(TOKEN_ID_PREFIX);
}

export const STANDARD_TREASURE_TOKEN: TokenSpec = TokenSpecSchema.parse({
  name: 'Treasure',
  subtypes: ['Treasure'],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: {}, tapSelf: true, sacrificeSelf: true },
      effects: [{ kind: 'addMana', produces: COLORS, amount: 1 }],
    },
  ],
});

const standardTreasureKey = canonicalJson(STANDARD_TREASURE_TOKEN);

/** The name alone does not grant standard Treasure rules to a custom token. */
export function isStandardTreasureToken(spec: TokenSpec): boolean {
  return spec.name === 'Treasure' && canonicalJson(spec) === standardTreasureKey;
}

export const STANDARD_GOLD_TOKEN: TokenSpec = TokenSpecSchema.parse({
  name: 'Gold',
  subtypes: ['Gold'],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: {}, sacrificeSelf: true },
      effects: [{ kind: 'addMana', produces: COLORS, amount: 1 }],
    },
  ],
});

const standardGoldKey = canonicalJson(STANDARD_GOLD_TOKEN);

/** CR 111.10g: Gold artifact token with "Sacrifice this token: Add one mana of any color." */
export function isStandardGoldToken(spec: TokenSpec): boolean {
  return spec.name === 'Gold' && canonicalJson(spec) === standardGoldKey;
}

/** CR 111.10b: Food artifact token with "{2}, {T}, Sacrifice this token: You gain 3 life." */
export const STANDARD_FOOD_TOKEN: TokenSpec = TokenSpecSchema.parse({
  name: 'Food',
  subtypes: ['Food'],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 2 }, tapSelf: true, sacrificeSelf: true },
      effects: [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }],
    },
  ],
});

const standardFoodKey = canonicalJson(STANDARD_FOOD_TOKEN);

export function isStandardFoodToken(spec: TokenSpec): boolean {
  if (spec.name !== 'Food') return false;
  const { entersTapped: _, ...plain } = spec;
  return canonicalJson(plain) === standardFoodKey;
}

/** CR 111.10f: Clue artifact token with "{2}, Sacrifice this token: Draw a card." */
export const STANDARD_CLUE_TOKEN: TokenSpec = TokenSpecSchema.parse({
  name: 'Clue',
  subtypes: ['Clue'],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 2 }, sacrificeSelf: true },
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    },
  ],
});

const standardClueKey = canonicalJson(STANDARD_CLUE_TOKEN);

export function isStandardClueToken(spec: TokenSpec): boolean {
  if (spec.name !== 'Clue') return false;
  const { entersTapped: _, ...plain } = spec;
  return canonicalJson(plain) === standardClueKey;
}

/** CR 111.10g: Blood artifact token with "{1}, {T}, Discard a card, Sacrifice this token: Draw a card." */
export const STANDARD_BLOOD_TOKEN: TokenSpec = TokenSpecSchema.parse({
  name: 'Blood',
  subtypes: ['Blood'],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 1 }, tapSelf: true, discard: 1, sacrificeSelf: true },
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    },
  ],
});

const standardBloodKey = canonicalJson(STANDARD_BLOOD_TOKEN);

export function isStandardBloodToken(spec: TokenSpec): boolean {
  if (spec.name !== 'Blood') return false;
  const { entersTapped: _, ...plain } = spec;
  return canonicalJson(plain) === standardBloodKey;
}

/** CR 111.10h: Powerstone artifact token with "{T}: Add {C}. This mana can't be spent to cast a nonartifact spell." */
export const STANDARD_POWERSTONE_TOKEN: TokenSpec = TokenSpecSchema.parse({
  name: 'Powerstone',
  subtypes: ['Powerstone'],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: {}, tapSelf: true },
      effects: [{ kind: 'addMana', produces: ['C'], amount: 1, spendRestriction: 'notForNonartifactSpells' }],
    },
  ],
});

const standardPowerstoneKey = canonicalJson(STANDARD_POWERSTONE_TOKEN);

export function isStandardPowerstoneToken(spec: TokenSpec): boolean {
  if (spec.name !== 'Powerstone') return false;
  const { entersTapped: _, ...plain } = spec;
  return canonicalJson(plain) === standardPowerstoneKey;
}

export function isPredefinedArtifactToken(spec: TokenSpec): boolean {
  return (
    isStandardTreasureToken(spec) ||
    isStandardGoldToken(spec) ||
    isStandardFoodToken(spec) ||
    isStandardClueToken(spec) ||
    isStandardBloodToken(spec) ||
    isStandardPowerstoneToken(spec)
  );
}

function standardEldraziToken(subtype: 'Scion' | 'Spawn', power: number): TokenSpec {
  return TokenSpecSchema.parse({
    name: `Eldrazi ${subtype}`,
    power,
    toughness: 1,
    colors: [],
    subtypes: ['Eldrazi', subtype],
    keywords: [],
    quoteAbilities: true,
    abilities: [
      {
        kind: 'activated',
        cost: { mana: {}, sacrificeSelf: true },
        effects: [{ kind: 'addMana', produces: ['C'], amount: 1 }],
      },
    ],
  });
}

export const STANDARD_ELDRAZI_SCION_TOKEN: TokenSpec = standardEldraziToken('Scion', 1);
export const STANDARD_ELDRAZI_SPAWN_TOKEN: TokenSpec = standardEldraziToken('Spawn', 0);

const standardEldraziScionKey = canonicalJson(STANDARD_ELDRAZI_SCION_TOKEN);
const standardEldraziSpawnKey = canonicalJson(STANDARD_ELDRAZI_SPAWN_TOKEN);

export function isStandardEldraziScionToken(spec: TokenSpec): boolean {
  return spec.name === 'Eldrazi Scion' && canonicalJson(spec) === standardEldraziScionKey;
}

export function isStandardEldraziSpawnToken(spec: TokenSpec): boolean {
  return spec.name === 'Eldrazi Spawn' && canonicalJson(spec) === standardEldraziSpawnKey;
}

/**
 * `Trophy Horn` -> `trophy-horn`; a name with no word characters falls back.
 *
 * Not injective: case folds, and every run of characters outside `[a-z0-9]`
 * collapses to one hyphen, so distinct names admitted by `TOKEN_NAME_PATTERN`
 * can slug to the same string (`"Trophy-Horn Construct"` and `"Trophy Horn
 * Construct"` both land on `trophy-horn-construct`). This function stays
 * many-to-one on purpose — an injective slug is a wider change than a bug fix
 * needs — and `set-tokens.ts`'s `validateTokenSlugCollisions` is what turns a
 * collision into a violation instead of a silently shared id (`mtg-ry1q`).
 */
export function tokenSlug(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug.length > 0 ? slug : 'token';
}

/**
 * The card record for one token spec.
 *
 * A token has no mana cost (CR 111.4 gives it none) and no rarity of its own;
 * `common` and collector number 0 are bookkeeping the `Card` shape requires
 * rather than claims about the token. Its set is the creating card's when the
 * caller knows it, so a set's tokens carry the set's symbol, and `TKN`
 * otherwise. Supertypes are empty unless the spec says `legendary`. The card id
 * normally comes from the printed name; hand-authored `identity` separates same-named token definitions
 * without changing that name.
 */
export function tokenCard(spec: TokenSpec, setCode: string = TOKEN_SET_CODE): Card {
  const shared = {
    id: `${TOKEN_ID_PREFIX}${spec.identity ?? tokenSlug(spec.name)}`,
    rarity: 'common' as const,
    name: spec.name,
    set: { code: setCode, collectorNumber: 0 },
    colors: [...spec.colors],
    supertypes: spec.legendary === true ? ['legendary' as const] : [],
    subtypes: [...spec.subtypes],
    keywords: [...spec.keywords],
    ...(spec.keywordAbilities === undefined ? {} : { keywordAbilities: [...spec.keywordAbilities] }),
    effects: [],
    abilities: [...tokenAbilities(spec)],
    manaCost: ZERO_MANA_COST,
    costReduction: null,
  };
  if (isCreatureTokenSpec(spec)) {
    return {
      ...shared,
      kind: 'creature',
      artifact: spec.artifact === true,
      ...(spec.enchantment === true ? { enchantment: true as const } : {}),
      power: spec.power,
      toughness: spec.toughness,
      ...(spec.characteristicPowerToughness === undefined
        ? {}
        : { characteristicPowerToughness: spec.characteristicPowerToughness }),
    };
  }
  return { ...shared, kind: 'artifact' };
}

/**
 * The name a creating card prints to point at a token.
 *
 * Derived from `tokenCard`, deliberately and not from `spec.name` directly: a
 * creating card that says "named Trophy Horn" is making a claim about the card
 * `tokenCard` builds, and the moment the two derive that name apart the pointer
 * points at nothing. Same reason `tokenCard` owns the id the art manifest and
 * the renderer both key on.
 */
export function tokenReferenceName(spec: TokenSpec): string {
  return tokenCard(spec).name;
}
