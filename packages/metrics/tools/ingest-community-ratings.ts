/**
 * Fetches and calibrates public community Limited ratings onto Draftmancer's
 * [0.0, 5.0] scale for our staged native Draft/Sealed sets:
 * - Draftsim human-curated Limited set ratings (`draftsim.com/generated/<SET>.js`)
 *   for sets published directly by Draftsim (e.g. AKH, HOU, KLD, AER, DOM, XLN, ORI, KTK).
 * - Limited-calibrated Draftmancer / CubeCobra community Elo
 *   (`Senryoku/Draftmancer` `cubecobra-ratings.json`) combined with
 *   `@mtg/draft-export`'s Limited evaluator, Retail Limited impact calibration,
 *   Cube-presence guard, and explicit unplayability detection for pre-Arena sets
 *   (M10-M15, ISD, DKA, AVR, SOM, MBS, NPH, RTR, GTC, DGM, THS, BNG, JOU,
 *   ZEN, WWK, ROE, RAV, GPT, DIS, LRW).
 *
 * Usage:
 *   npx tsx packages/metrics/tools/ingest-community-ratings.ts
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { evaluateStructuralPrintedCard, rateCard } from '@mtg/draft-export';
import type {
  Card,
  CardInput,
  Color,
  EffectInput,
  Keyword,
  KeywordAbility,
  ManaColor,
  ManaCostInput,
} from '@mtg/dsl';
import { safeParseCard } from '@mtg/dsl';
import type { PrintedCardCatalogEntry } from '@mtg/printed-card';

export interface CatalogFace {
  readonly name: string;
  readonly manaCost?: string | null;
  readonly typeLine: string;
  readonly oracleText?: string | null;
  readonly power?: string | null;
  readonly toughness?: string | null;
  readonly loyalty?: string | null;
  readonly colors?: readonly string[] | null;
}

export interface CatalogCard {
  readonly physicalId?: string;
  readonly position?: number;
  readonly name: string;
  readonly correctedName?: string;
  readonly oracleId: string;
  readonly scryfallId?: string;
  readonly layout?: string;
  readonly manaCost?: string | null;
  readonly manaValue?: number;
  readonly typeLine: string;
  readonly oracleText?: string | null;
  readonly power?: string | null;
  readonly toughness?: string | null;
  readonly loyalty?: string | null;
  readonly colors?: readonly string[];
  readonly colorIdentity?: readonly string[];
  readonly producedMana?: readonly string[] | null;
  readonly faces?: readonly CatalogFace[];
}

interface CatalogDoc {
  readonly cards: readonly CatalogCard[];
}

export interface StagedCommunitySetRatings {
  readonly source: string;
  readonly sourceUrl: string;
  readonly ratings: Readonly<Record<string, number>>;
}

export interface StagedCommunityRatingsFile {
  readonly schemaVersion: 1;
  readonly sets: Readonly<Record<string, StagedCommunitySetRatings>>;
}

export const CALIBRATED_CUBECOBRA_SOURCE = 'Draftmancer / CubeCobra Elo (Limited-calibrated)';
export const DRAFTSIM_SOURCE = 'Draftsim Limited set ratings';

const DATA_DIR = 'packages/data/data';
const PRINTED_FORMATS_PATH = 'packages/data/data/printed-formats-v1.json';
const OUT_PATH = 'packages/metrics/data/community-limited-ratings-v1.json';

const DRAFTSIM_URL = (code: string): string => `https://draftsim.com/generated/${code}.js`;
const CUBECOCBRA_URL =
  'https://raw.githubusercontent.com/Senryoku/Draftmancer/master/data/cubecobra-ratings.json';

const BASIC_NAMES = new Set(['plains', 'island', 'swamp', 'mountain', 'forest', 'wastes']);
const SPECIAL_SET_CODES = new Set(['MP2', 'MPS', 'EXP', 'MOM', 'SCD']);
const VALID_COLORS = new Set<Color>(['W', 'U', 'B', 'R', 'G']);
const VALID_MANA_COLORS = new Set<ManaColor>(['W', 'U', 'B', 'R', 'G', 'C']);

const BASE_KEYWORD_MATCHERS: readonly (readonly [RegExp, Keyword])[] = [
  [/\bflying\b/i, 'flying'],
  [/\bfirst strike\b/i, 'firstStrike'],
  [/\bdeathtouch\b/i, 'deathtouch'],
  [/\blifelink\b/i, 'lifelink'],
  [/\bvigilance\b/i, 'vigilance'],
  [/\btrample\b/i, 'trample'],
  [/\bhaste\b/i, 'haste'],
  [/\breach\b/i, 'reach'],
  [/\bmenace\b/i, 'menace'],
];

const ABILITY_KEYWORD_MATCHERS: readonly (readonly [RegExp, KeywordAbility['kind']])[] = [
  [/\bdouble strike\b/i, 'doubleStrike'],
  [/\bhexproof\b/i, 'hexproof'],
  [/\bindestructible\b/i, 'indestructible'],
  [/\bdefender\b/i, 'defender'],
  [/\bflash\b/i, 'flash'],
  [/\bintimidate\b/i, 'intimidate'],
  [/\bfear\b/i, 'fear'],
  [/\bshroud\b/i, 'shroud'],
];

function normKey(name: string): string {
  return name.trim().toLowerCase();
}

function alphaKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function roundTwo(value: number): number {
  return Math.round(value * 100) / 100;
}

function clampRating(value: number): number {
  return Math.max(0, Math.min(5, value));
}

function faceOf(card: CatalogCard, index = 0): CatalogFace {
  const face = card.faces?.[index];
  if (face !== undefined) return face;
  return {
    name: card.name,
    manaCost: card.manaCost ?? null,
    typeLine: card.typeLine,
    oracleText: card.oracleText ?? null,
    power: card.power ?? null,
    toughness: card.toughness ?? null,
    loyalty: card.loyalty ?? null,
    colors: card.colors ?? [],
  };
}

function parseManaCostString(rawCost: string | null | undefined, fallbackMv = 0): ManaCostInput {
  const cost = { generic: 0, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false };
  if (rawCost === null || rawCost === undefined || rawCost.trim().length === 0) {
    return { ...cost, generic: Math.max(0, Math.round(fallbackMv)) };
  }
  const tokens = rawCost.match(/\{[^{}]+\}/g) ?? [];
  for (const token of tokens) {
    const sym = token.slice(1, -1).toUpperCase();
    if (/^\d+$/.test(sym)) {
      cost.generic += Number.parseInt(sym, 10);
    } else if (sym === 'X') {
      cost.hasX = true;
    } else if (sym === 'W' || sym === 'U' || sym === 'B' || sym === 'R' || sym === 'G') {
      cost[sym] += 1;
    } else if (sym === 'C') {
      cost.generic += 1;
    } else if (sym.includes('/')) {
      const parts = sym.split('/');
      const firstColor = parts.find((p): p is Color => VALID_COLORS.has(p as Color));
      if (parts[0] === '2') {
        cost.generic += 2;
      } else if (firstColor !== undefined) {
        cost[firstColor] += 1;
      } else {
        cost.generic += 1;
      }
    }
  }
  return cost;
}

function parseStatNumber(raw: string | null | undefined, fallback: number): number {
  if (raw === null || raw === undefined) return fallback;
  const trimmed = raw.trim();
  if (/^-?\d+$/.test(trimmed)) return Math.max(0, Number.parseInt(trimmed, 10));
  if (trimmed === '*' || trimmed.includes('*')) return 3;
  return fallback;
}

function stripReminderText(text: string): string {
  return text
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

interface ExtractedKeywords {
  readonly keywords: Keyword[];
  readonly keywordAbilities: KeywordAbility[];
  readonly names: string[];
}

function extractKeywords(text: string): ExtractedKeywords {
  const keywords: Keyword[] = [];
  const keywordAbilities: KeywordAbility[] = [];
  const names: string[] = [];
  for (const rawLine of text.split('\n')) {
    const line = stripReminderText(rawLine);
    if (line.length === 0 || line.includes('.') || line.includes(':')) continue;
    const parts = line.split(',').map((part) => part.trim());
    const baseHits: Keyword[] = [];
    const abilityHits: KeywordAbility['kind'][] = [];
    let allKeywords = parts.length > 0;
    for (const part of parts) {
      const baseHit = BASE_KEYWORD_MATCHERS.find(([pattern]) =>
        new RegExp(`^${pattern.source}$`, 'i').test(part),
      );
      if (baseHit !== undefined) {
        baseHits.push(baseHit[1]);
        continue;
      }
      const abilityHit = ABILITY_KEYWORD_MATCHERS.find(([pattern]) =>
        new RegExp(`^${pattern.source}$`, 'i').test(part),
      );
      if (abilityHit !== undefined) {
        abilityHits.push(abilityHit[1]);
        continue;
      }
      allKeywords = false;
      break;
    }
    if (allKeywords) {
      for (const kw of baseHits) {
        if (!keywords.includes(kw)) keywords.push(kw);
        if (!names.includes(kw)) names.push(kw);
      }
      for (const kind of abilityHits) {
        if (!names.includes(kind)) {
          names.push(kind);
          keywordAbilities.push({ kind } as KeywordAbility);
        }
      }
    }
  }
  return { keywords, keywordAbilities, names };
}

function cardColorsOf(card: CatalogCard, face: CatalogFace): Color[] {
  const raw = face.colors ?? card.colors ?? [];
  return raw.filter((c): c is Color => VALID_COLORS.has(c as Color));
}

function isBasicLandCard(card: CatalogCard): boolean {
  return /^Basic Land\b/i.test(card.typeLine) || BASIC_NAMES.has(normKey(card.name));
}

function parseOracleEffectsForDsl(text: string): EffectInput[] {
  const effects: EffectInput[] = [];
  const clean = stripReminderText(text);
  const lower = clean.toLowerCase();
  if (/\bdestroy all creatures\b|\bexile all creatures\b/.test(lower)) {
    effects.push({
      kind: 'destroyPermanent',
      target: { kind: 'noTarget' },
      scope: 'allPermanents',
      scopeFilter: { cardTypes: ['creature'] },
    });
  } else if (
    /\bdestroy (?:another )?target (?:non\w+ )?creature\b|\bexile (?:another )?target (?:nonland permanent|creature)\b/.test(
      lower,
    )
  ) {
    effects.push({ kind: 'destroyPermanent', target: { kind: 'targetCreature' } });
  }
  const dmgMatch = /deals? (\d+) damage to (?:any target|target creature|each creature)/i.exec(clean);
  if (dmgMatch?.[1] !== undefined) {
    effects.push({
      kind: 'dealDamage',
      amount: Math.min(10, Number.parseInt(dmgMatch[1], 10)),
      target: { kind: 'anyTarget' },
    });
  } else if (/deals? X damage/i.test(clean)) {
    effects.push({ kind: 'dealDamage', amount: 4, target: { kind: 'anyTarget' } });
  }
  if (/\bcounter target (?:noncreature )?spell\b/i.test(lower)) {
    effects.push({ kind: 'counterSpell' });
  }
  const drawMatch = /\bdraw (a|\d+|two|three|four) cards?\b/i.exec(clean);
  if (drawMatch?.[1] !== undefined && !/draw a card\. if you do, discard/i.test(clean)) {
    const word = drawMatch[1].toLowerCase();
    const count =
      word === 'a' ? 1 : word === 'two' ? 2 : word === 'three' ? 3 : word === 'four' ? 4 : Number(word) || 1;
    effects.push({ kind: 'drawCards', count: Math.min(5, count), target: { kind: 'noTarget' } });
  }
  if (/\bcreatures you control get \+(\d+)\/\+(\d+)/i.test(clean)) {
    const m = /\bcreatures you control get \+(\d+)\/\+(\d+)/i.exec(clean)!;
    effects.push({
      kind: 'pumpUntilEndOfTurn',
      power: Number.parseInt(m[1] ?? '2', 10),
      toughness: Number.parseInt(m[2] ?? '2', 10),
      target: { kind: 'noTarget' },
      scope: 'permanentsYouControl',
      scopeFilter: { cardTypes: ['creature'] },
    });
  }
  if (/\bcreate\b.*\bcreature tokens?\b/i.test(clean)) {
    effects.push({
      kind: 'createToken',
      count: /\btwo\b/i.test(clean) ? 2 : /\bthree\b/i.test(clean) ? 3 : 1,
      token: { name: 'Token', power: 2, toughness: 2, colors: [], subtypes: ['Creature'] },
    });
  }
  if (effects.length === 0 && /\bgain \d+ life\b/i.test(clean)) {
    effects.push({ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } });
  }
  return effects;
}

function buildDslCard(card: CatalogCard, face: CatalogFace, setCode: string, index: number): Card | null {
  const typeLine = face.typeLine;
  const text = face.oracleText ?? '';
  const colors = cardColorsOf(card, face);
  const manaCost = parseManaCostString(face.manaCost, card.manaValue ?? 0);
  const id = `${setCode.toLowerCase()}-${String(index)}`;
  const base = {
    id,
    name: face.name,
    rarity: 'uncommon' as const,
    set: { code: setCode, collectorNumber: index + 1 },
  };

  let input: CardInput;
  if (isBasicLandCard(card)) {
    const basicType = BASIC_NAMES.has(normKey(face.name)) ? face.name : 'Plains';
    input = { ...base, kind: 'land', colors: [], basicLandType: basicType as 'Plains' };
  } else if (/\bLand\b/i.test(typeLine)) {
    input = { ...base, kind: 'land', colors: [] };
  } else if (/\bCreature\b/i.test(typeLine)) {
    const extracted = extractKeywords(text);
    input = {
      ...base,
      kind: 'creature',
      manaCost,
      colors,
      subtypes: ['Creature'],
      keywords: extracted.keywords,
      ...(extracted.keywordAbilities.length > 0 ? { keywordAbilities: extracted.keywordAbilities } : {}),
      power: parseStatNumber(face.power, 2),
      toughness: parseStatNumber(face.toughness, 2),
    };
  } else if (/\bPlaneswalker\b/i.test(typeLine)) {
    input = {
      ...base,
      kind: 'planeswalker',
      manaCost,
      colors,
      subtypes: ['Planeswalker'],
      startingLoyalty: parseStatNumber(face.loyalty, 3),
      abilities: [
        {
          kind: 'activated',
          loyaltyCost: 1,
          cost: { mana: {} },
          effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
        },
        {
          kind: 'activated',
          loyaltyCost: -2,
          cost: { mana: {} },
          effects: [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
        },
      ],
    };
  } else if (/\bEnchantment\b/i.test(typeLine) && /\bAura\b/i.test(typeLine)) {
    const isControl = /you control enchanted creature/i.test(text);
    const isPacify = /can't attack or block|doesn't untap/i.test(text);
    const statMatch = /enchanted creature gets \+(\d+)\/\+(\d+)/i.exec(text);
    input = {
      ...base,
      kind: 'enchantment',
      manaCost,
      colors,
      subtypes: ['Aura'],
      aura: {
        enchant: 'creature',
        modifications: isControl
          ? [{ kind: 'gainControl' }]
          : isPacify
            ? [{ kind: 'cantAttack' }, { kind: 'cantBlock' }]
            : statMatch !== null
              ? [
                  {
                    kind: 'statBonus',
                    power: Number.parseInt(statMatch[1] ?? '1', 10),
                    toughness: Number.parseInt(statMatch[2] ?? '1', 10),
                  },
                ]
              : [{ kind: 'statBonus', power: 0, toughness: 0 }],
      },
    };
  } else if (/\bInstant\b/i.test(typeLine)) {
    const effects = parseOracleEffectsForDsl(text);
    input = {
      ...base,
      kind: 'instant',
      manaCost,
      colors,
      effects: effects.length > 0 ? effects : [{ kind: 'scry', count: 1 }],
    };
  } else if (/\bSorcery\b/i.test(typeLine)) {
    const effects = parseOracleEffectsForDsl(text);
    input = {
      ...base,
      kind: 'sorcery',
      manaCost,
      colors,
      effects: effects.length > 0 ? effects : [{ kind: 'scry', count: 1 }],
    };
  } else if (/\bArtifact\b/i.test(typeLine)) {
    input = { ...base, kind: 'artifact', manaCost, colors };
  } else {
    const effects = parseOracleEffectsForDsl(text);
    input = {
      ...base,
      kind: 'enchantment',
      manaCost,
      colors,
      ...(effects.length > 0 ? { abilities: [{ kind: 'triggered', condition: 'selfEnters', effects }] } : {}),
    };
  }

  const parsed = safeParseCard(input);
  return parsed.ok ? parsed.card : null;
}

function structuralFallbackRating(card: CatalogCard): number {
  const filterColors = (raw: readonly string[] | null | undefined): Color[] =>
    (raw ?? []).filter((c): c is Color => VALID_COLORS.has(c as Color));
  const filterMana = (raw: readonly string[] | null | undefined): ManaColor[] | null =>
    raw === null || raw === undefined
      ? null
      : raw.filter((c): c is ManaColor => VALID_MANA_COLORS.has(c as ManaColor));

  const entry: PrintedCardCatalogEntry = {
    physicalId: card.physicalId ?? card.oracleId,
    position: card.position ?? 1,
    sourceName: card.name,
    correctedName: card.correctedName ?? card.name,
    name: card.name,
    oracleId: card.oracleId,
    scryfallId: card.scryfallId ?? card.oracleId,
    forgeScript: '',
    forgeScriptSha256: '0'.repeat(64),
    layout: card.layout ?? 'normal',
    manaCost: card.manaCost ?? null,
    manaValue: card.manaValue ?? 0,
    typeLine: card.typeLine,
    oracleText: card.oracleText ?? null,
    power: card.power ?? null,
    toughness: card.toughness ?? null,
    loyalty: card.loyalty ?? null,
    colors: filterColors(card.colors),
    colorIdentity: filterColors(card.colorIdentity ?? card.colors),
    producedMana: filterMana(card.producedMana),
    faces: (card.faces ?? [faceOf(card)]).map((f) => ({
      name: f.name,
      manaCost: f.manaCost ?? null,
      typeLine: f.typeLine,
      oracleText: f.oracleText ?? null,
      power: f.power ?? null,
      toughness: f.toughness ?? null,
      loyalty: f.loyalty ?? null,
      colors: filterColors(f.colors),
    })),
    art: {
      status: 'missing',
      source: 'scryfall',
      scryfallId: card.scryfallId ?? card.oracleId,
      reason: 'synthetic fallback evaluation',
    },
  };
  const evalCard = evaluateStructuralPrintedCard(entry, entry.physicalId);
  return Math.max(0.5, Math.min(4.5, evalCard.quality));
}

function faceHasLimitedBoardOrCardValue(text: string): boolean {
  const lower = stripReminderText(text).toLowerCase();
  return (
    /\bcreate\b.*\btokens?\b/.test(lower) ||
    /\bdraw (?:a|\d+|two|three|four|x) cards?\b/.test(lower) ||
    /\bdestroy (?:another )?target (?:creature|permanent|planeswalker)\b/.test(lower) ||
    /\bdestroy all creatures\b|\bexile all creatures\b/.test(lower) ||
    /\bexile (?:another )?target (?:creature|nonland permanent|permanent)\b/.test(lower) ||
    /\breturn target .* to (?:its owner's hand|the battlefield)\b/.test(lower) ||
    /\bcounter target\b/.test(lower) ||
    /\bdeals? (?:[2-9]|\d{2}|x) damage\b/.test(lower) ||
    /\bdeals? damage equal to\b|\bfights?\b/.test(lower) ||
    /\bdeals? damage to that\b/.test(lower) ||
    /\btarget creature gets [+-]\d+\/[+-]\d+/.test(lower) ||
    /\b(?:all )?creatures(?: you control)? get [+-]\d+\/[+-]\d+/.test(lower) ||
    /\benchanted creature gets \+[1-9]/.test(lower) ||
    /\bequipped creature gets \+[1-9]/.test(lower) ||
    /\byou control enchanted creature\b/.test(lower) ||
    /\bcan't attack or block\b|\bdoesn't untap\b/.test(lower) ||
    /\bsearch your library for (?:a |up to two )?(?:basic )?land\b/.test(lower) ||
    /\badd \{/.test(lower) ||
    /\bdiscard\b/.test(lower) ||
    /\b\+?1\/\+?1 counter\b/.test(lower) ||
    /\btokens?\b/.test(lower)
  );
}

/**
 * Detects cards that fail Retail Limited playability (narrow single-color
 * lifegain charms, pure lifegain, zero-board-impact narrow hate, +0/+N-only
 * equipment, 0-power passive defenders) and returns a hard rating ceiling <= 1.0.
 */
export function detectLimitedUnplayableCap(card: CatalogCard): number | null {
  if (isBasicLandCard(card)) return 0;
  const faces = card.faces && card.faces.length > 0 ? card.faces : [faceOf(card)];
  const primary = faces[0]!;
  const allText = stripReminderText(faces.map((f) => f.oracleText ?? '').join('\n'));
  const lower = allText.toLowerCase();
  const typeLine = primary.typeLine;
  const isCreature = /\bCreature\b/i.test(typeLine);
  const isPlaneswalker = /\bPlaneswalker\b/i.test(typeLine);
  const isLand = /\bLand\b/i.test(typeLine);

  if (isPlaneswalker) return null;

  // 1. Lucky Charms & Staffs: non-creature artifacts/enchantments triggering 1 life on casting a color spell
  if (
    !isCreature &&
    !isLand &&
    /whenever (?:a player|you) casts? a (?:white|blue|black|red|green|\w+) spell.*gain \d+ life/i.test(
      lower,
    ) &&
    !faceHasLimitedBoardOrCardValue(allText)
  ) {
    return 0.65;
  }

  // 2. Pure lifegain / self-only damage-prevention spells or lifelink-only aura
  if (
    !isCreature &&
    !isLand &&
    (/you gain \d+ life|gain 1 life for each|prevent all damage that would be dealt to you|enchanted creature has lifelink/i.test(
      lower,
    ) ||
      /deals 1 damage to target player.*you gain 1 life/i.test(lower)) &&
    !faceHasLimitedBoardOrCardValue(allText) &&
    !/destroy target (?:artifact|enchantment)/i.test(lower) &&
    !/damage that would be dealt to you and creatures you control/i.test(lower)
  ) {
    return 0.65;
  }

  // 3. Narrow sideboard-only hate, zero-board-impact traps, pure mill-only spells
  if (!isCreature && !isLand && !faceHasLimitedBoardOrCardValue(allText)) {
    if (/activated abilities of artifacts can't be activated/i.test(lower)) return 0.55;
    if (/choose a card name|spells with the chosen name can't be cast/i.test(lower)) return 0.6;
    if (/end the turn/i.test(lower)) return 0.65;
    if (/destroy target enchantment/i.test(lower) && !/scry|draw|choose one/i.test(lower)) return 0.75;
    if (/destroy all enchantments/i.test(lower)) return 0.7;
    if (/destroy target land/i.test(lower)) return 0.75;
    if (/mills? \d+ cards?/i.test(lower) && !/you control|create|draw/i.test(lower)) return 0.8;
    if (/^artifact — equipment$/i.test(typeLine)) {
      if (/equipped creature gets \+0\/\+\d+/i.test(lower)) return 0.65;
      if (/whenever equipped creature blocks or becomes blocked by a vampire/i.test(lower)) return 0.85;
      if (/destroy all permanents other than/i.test(lower)) return 0.65;
    }
    if (
      /reshuffle|shuffles their hand and graveyard|reveal your hand|at the beginning of your upkeep, if you have|search your library for a creature card.*onto the battlefield|for each (?:nonland )?permanent/i.test(
        lower,
      ) &&
      (/scrambleverse|doubling chant|time reversal|rites of flourishing|personal sanctuary|manabarbs|worldslayer|leyline of|stony silence|nevermore|grafdigger|rest in peace|tormod|spellbook|darksteel relic|autumn's veil|index|telepathy/i.test(
        card.name,
      ) ||
        /\b(?:each player|opponents? can't|spells can't be cast|graveyards?|at random)\b/i.test(lower))
    ) {
      return 0.7;
    }
  }

  // 4. 0-power Defenders with no mana, draw, removal, freeze, ping, transform, or token ability
  const backFaceAttacks =
    faces[1] !== undefined &&
    parseStatNumber(faces[1].power, 0) > 0 &&
    !/\bdefender\b/i.test(faces[1].oracleText ?? '');
  if (
    isCreature &&
    !backFaceAttacks &&
    parseStatNumber(primary.power, 2) === 0 &&
    /\bdefender\b/i.test(lower) &&
    !faceHasLimitedBoardOrCardValue(allText) &&
    !/\bdeals? \d+ damage\b|\bmill\b|\btap\b/i.test(lower)
  ) {
    return 0.85;
  }

  return null;
}

/**
 * Evaluates a single face/card for Retail Limited power on [0.5, 4.95],
 * starting from `@mtg/draft-export`'s `rateCard` and applying Retail Limited
 * calibration for bombs, removal, planeswalkers, and Cube-Constructed traps.
 */
function scoreLimitedFace(
  card: CatalogCard,
  face: CatalogFace,
  setCode: string,
  index: number,
): { readonly limitedRating: number; readonly roleCap: number | null; readonly bombFloor: number | null } {
  const dslCard = buildDslCard(card, face, setCode, index);
  const baseEval = dslCard !== null ? rateCard(dslCard).rating : structuralFallbackRating(card);
  const typeLine = face.typeLine;
  const text = stripReminderText(face.oracleText ?? '');
  const lower = text.toLowerCase();
  const mv = card.manaValue ?? 0;
  const isCreature = /\bCreature\b/i.test(typeLine);
  const isPlaneswalker = /\bPlaneswalker\b/i.test(typeLine);
  const isInstantOrSorcery = /\b(?:Instant|Sorcery)\b/i.test(typeLine);
  const isAura = /\bAura\b/i.test(typeLine);
  const isLand = /\bLand\b/i.test(typeLine);

  let rating = baseEval;
  let roleCap: number | null = null;
  let bombFloor: number | null = null;

  // 1. Titans & Enters-or-Attacks Bomb Creatures
  if (isCreature) {
    const power = parseStatNumber(face.power, 2);
    const toughness = parseStatNumber(face.toughness, 2);
    const extracted = extractKeywords(face.oracleText ?? '');
    const isDefender = extracted.names.includes('defender');
    const hasEvasion = extracted.names.some(
      (kw) => kw === 'flying' || kw === 'trample' || kw === 'menace' || kw === 'intimidate',
    );
    const entersOrAttacks =
      /whenever (?:this creature|~|[\w\s,]+) enters(?: the battlefield)? or attacks/i.test(text);
    const entersField = /when (?:this creature|~|[\w\s,]+) enters\b/i.test(text);
    const makesTokens = /\bcreate\b.*\btokens?\b/i.test(lower);
    const hasSymmetricOrSelfDamage =
      /\bdeals? (?:\d+|x) damage to (?:(?:each )?creature[^.]*and each player|each player|you(?![a-z]))/i.test(
        lower,
      );
    const dealsDamage = /\bdeals? (\d+|x) damage\b/i.test(lower) && !hasSymmetricOrSelfDamage;
    const hasCostReduction =
      /\b(?:delve|convoke|affinity|emerge|improvise|evoke|suspend)\b/i.test(lower) ||
      /\bthis spell costs \{[^}]+\} less to cast\b/i.test(lower) ||
      /\brather than pay this spell's mana cost\b/i.test(lower);
    const castableCreatureBomb = mv <= 7 || hasCostReduction;
    const locksPermanent = /\btap target\b.*\bdoesn't untap\b/i.test(lower);
    const reanimates = /\breturn target .* from your graveyard to the battlefield\b/i.test(lower);
    const rampsTwoLands = /\bsearch your library for up to two land cards\b/i.test(lower);
    const isLooting = /draw a card\. if you do, discard/i.test(lower);
    const drawsOrTutorsCards =
      (!isLooting && /\bdraw (?:a|\d+|two|three) cards?\b/i.test(lower)) ||
      /\bput one pile into your hand\b|\bsearch your library for a card, put it into your hand\b/i.test(
        lower,
      );

    if (castableCreatureBomb && entersOrAttacks && (power >= 4 || toughness >= 5)) {
      let titanFloor = 4.35;
      if (makesTokens) titanFloor = 4.85;
      else if (dealsDamage) titanFloor = 4.75;
      else if (reanimates) titanFloor = 4.6;
      else if (locksPermanent) titanFloor = 4.55;
      else if (rampsTwoLands) titanFloor = 4.45;
      else if (drawsOrTutorsCards) titanFloor = 4.65;
      bombFloor = Math.max(bombFloor ?? 0, titanFloor);
      rating = Math.max(rating, titanFloor);
    }

    // Other Limited mythic/rare bombs (big flyers, repeatable removal/theft, Wurmcoil/Sphinx/Olivia/Rune-Scarred)
    if (
      castableCreatureBomb &&
      !isDefender &&
      ((hasEvasion &&
        power >= 4 &&
        (makesTokens ||
          dealsDamage ||
          (drawsOrTutorsCards && entersField) ||
          extracted.names.includes('indestructible') ||
          extracted.names.includes('lifelink') ||
          /other permanent gains indestructible/i.test(lower))) ||
        (hasEvasion &&
          power >= 3 &&
          /deals? \d+ damage to (?:another )?target creature/i.test(lower) &&
          /gain control of target/i.test(lower)) ||
        /\bgain control of target (?:creature|permanent)\b/i.test(lower) ||
        (power >= 4 && /\bwhen .* dies, create two\b/i.test(lower)) ||
        /\bwhenever an opponent draws a card, you may draw two\b/i.test(lower))
    ) {
      bombFloor = Math.max(bombFloor ?? 0, 4.3);
      rating = Math.max(rating, 4.3);
    }

    // Extreme-CMC top-end castability guard (e.g. 8-11+ drop creatures without cost reduction)
    if (!hasCostReduction) {
      if (mv >= 10) {
        rating = Math.max(0.55, rating - 1.4);
        roleCap = Math.min(roleCap ?? 5, 1.8);
      } else if (mv === 9) {
        rating = Math.max(0.55, rating - 1.0);
        roleCap = Math.min(roleCap ?? 5, 2.4);
      } else if (mv === 8) {
        rating = Math.max(0.55, rating - 0.65);
        roleCap = Math.min(roleCap ?? 5, 3.2);
      }
    }

    // Self-harm / coin-flip sacrifice downsides on beaters
    if (/flip a coin\.\s*if you lose the flip,\s*sacrifice this creature/i.test(lower)) {
      rating = Math.max(0.55, rating - 0.45);
      roleCap = Math.min(roleCap ?? 5, 2.8);
    }

    // Creatures with Defender that can shed Defender for combat/evasion (e.g. Manor Gargoyle)
    if (isDefender && /loses defender/i.test(lower) && power >= 3) {
      rating = Math.max(rating, 3.05);
    }

    // Flash / ETB spell recursion 2-for-1 value creatures (e.g. Snapcaster Mage)
    if (entersField && /gains flashback/i.test(lower)) {
      rating = Math.max(rating, 3.95);
    }

    // Pure mana dorks (Cube Constructed bias guard)
    if (
      mv <= 1 &&
      power <= 1 &&
      /\{t\}: add (?:one mana of any color|\{[wubrg]\})/i.test(lower) &&
      !dealsDamage &&
      !drawsOrTutorsCards &&
      !makesTokens
    ) {
      roleCap = power === 0 ? 3.75 : 3.65;
      rating = Math.min(rating, roleCap);
    }
  }

  // 2. Planeswalkers in Retail Limited
  if (isPlaneswalker) {
    const loyalty = parseStatNumber(face.loyalty, 3);
    if (loyalty >= 3) {
      let pwFloor = 4.15;
      if (
        /create .*creature token|destroy target|deals? [3-9] damage|mills? ten cards|draw .* cards/i.test(
          lower,
        )
      ) {
        pwFloor = 4.5;
      }
      if (loyalty >= 5 || /destroy target tapped creature/i.test(lower)) pwFloor = Math.max(pwFloor, 4.65);
      bombFloor = Math.max(bombFloor ?? 0, pwFloor);
      rating = Math.max(rating, pwFloor);
    }
  }

  // 3. Board Wipes, Mind Control, Overrun, Scalable X-Burn, & Premium Removal
  if (/\bdestroy all creatures\b|\bexile all creatures\b|\ball creatures get -[3-9]\/-[3-9]/i.test(lower)) {
    bombFloor = Math.max(bombFloor ?? 0, 4.25);
    rating = Math.max(rating, 4.25);
  }
  if (isAura && /you control enchanted creature/i.test(lower)) {
    bombFloor = Math.max(bombFloor ?? 0, 4.25);
    rating = Math.max(rating, 4.25);
  }
  if (/\bcreatures you control get \+([3-9])\/\+\1\b/i.test(lower)) {
    bombFloor = Math.max(bombFloor ?? 0, 4.05);
    rating = Math.max(rating, 4.05);
  }
  if (isInstantOrSorcery && /\{X\}/.test(face.manaCost ?? '') && /deals? X damage/i.test(text)) {
    bombFloor = Math.max(bombFloor ?? 0, 4.15);
    rating = Math.max(rating, 4.15);
  }
  const hasSacrificeCost = /as an additional cost.*sacrifice/i.test(lower);
  if (!hasSacrificeCost && (isInstantOrSorcery || /\bEnchantment\b/i.test(typeLine)) && mv <= 3) {
    if (/\bexile (?:another )?target nonland permanent\b/i.test(lower)) {
      bombFloor = Math.max(bombFloor ?? 0, 4.05);
      rating = Math.max(rating, 4.05);
    } else if (
      /\bdestroy (?:another )?target (?:non\w+ )?creature\b|\bexile (?:another )?target creature\b/i.test(
        lower,
      )
    ) {
      const removalScore = mv <= 2 ? 4.05 : 3.85;
      bombFloor = Math.max(bombFloor ?? 0, removalScore);
      rating = Math.max(rating, removalScore);
    } else if (/\bdeals? [3-9] damage to (?:any target|target creature)\b/i.test(lower)) {
      const burnScore = mv <= 2 ? 3.65 : 3.45;
      bombFloor = Math.max(bombFloor ?? 0, burnScore);
      rating = Math.max(rating, burnScore);
    }
  }

  // 4. Cube Constructed Bias Guards: pure 1-for-1 counterspells, 1-mana cantrips, pure ramp
  if (
    isInstantOrSorcery &&
    /\bcounter target (?:spell|creature spell|noncreature spell)\b/i.test(lower) &&
    !/\bdraw a card\b|\bcreate\b|\bdeals?\b|\bdestroy\b/i.test(lower)
  ) {
    roleCap = Math.min(roleCap ?? 5, mv <= 2 ? 3.45 : 3.2);
    rating = Math.min(rating, roleCap);
  }
  if (
    isInstantOrSorcery &&
    mv === 1 &&
    /\bdraw a card\b/i.test(lower) &&
    !/\bdeals?\b|\bdestroy\b|\bexile\b|\bcreate\b|\breturn\b/i.test(lower)
  ) {
    roleCap = Math.min(roleCap ?? 5, 3.1);
    rating = Math.min(rating, roleCap);
  }
  if (
    isInstantOrSorcery &&
    /\bsearch your library for (?:a |up to two )?(?:basic )?land cards?\b/i.test(lower) &&
    !/\bcreature\b|\bdestroy\b|\bdeals?\b|\bdraw\b/i.test(lower)
  ) {
    roleCap = Math.min(roleCap ?? 5, mv <= 2 ? 3.0 : 3.2);
    rating = Math.min(rating, roleCap);
  }

  // Nonbasic lands should rarely read as bombs unless they produce creatures/removal
  if (
    isLand &&
    !isBasicLandCard(card) &&
    !/\bcreate\b|\bbecomes a \d+\/\d+|\bdeals? \d+ damage\b/i.test(lower)
  ) {
    roleCap = Math.min(roleCap ?? 5, 3.4);
  }

  return { limitedRating: rating, roleCap, bombFloor };
}

export function evaluateRetailLimitedCard(
  card: CatalogCard,
  ccRaw: number | undefined,
  ccMean: number,
  ccStd: number,
  setCode: string,
  index: number,
): number {
  if (isBasicLandCard(card)) return 0;

  const unplayableCap = detectLimitedUnplayableCap(card);
  const faces = card.faces && card.faces.length > 0 ? card.faces : [faceOf(card)];
  const primaryScore = scoreLimitedFace(card, faces[0]!, setCode, index);
  let limitedRating = primaryScore.limitedRating;
  let roleCap = primaryScore.roleCap;
  let bombFloor = primaryScore.bombFloor;

  if (card.layout === 'split' && faces[1] !== undefined) {
    const second = scoreLimitedFace(card, faces[1], setCode, index);
    limitedRating = Math.max(limitedRating, second.limitedRating) + 0.25;
    if (second.bombFloor !== null) bombFloor = Math.max(bombFloor ?? 0, second.bombFloor);
    if (roleCap !== null && second.roleCap !== null) roleCap = Math.max(roleCap, second.roleCap);
    else roleCap = null;
  } else if (faces[1] !== undefined) {
    // Transform / flip cards gain modest upside from a strong back face (e.g. Delver, Bloodline Keeper, Garruk)
    const back = scoreLimitedFace(card, faces[1], setCode, index);
    if (back.limitedRating > limitedRating) {
      limitedRating = 0.6 * limitedRating + 0.4 * back.limitedRating;
    }
    if (back.bombFloor !== null) bombFloor = Math.max(bombFloor ?? 0, back.bombFloor - 0.15);
  }

  const ccZ = typeof ccRaw === 'number' && Number.isFinite(ccRaw) ? (ccRaw - ccMean) / ccStd : 0;
  const dampedZ = 2.2 * Math.tanh(ccZ / 2.0);
  const ccCalibrated = Math.max(0.6, Math.min(4.4, 2.35 + dampedZ * 0.85));

  if (unplayableCap !== null) {
    const combined =
      0.75 * Math.min(unplayableCap, limitedRating) + 0.25 * Math.min(unplayableCap, ccCalibrated);
    return roundTwo(Math.max(0.5, Math.min(unplayableCap, combined)));
  }

  let combined =
    bombFloor !== null
      ? Math.max(bombFloor, 0.8 * limitedRating + 0.2 * ccCalibrated)
      : 0.65 * limitedRating + 0.35 * ccCalibrated;

  if (roleCap !== null) combined = Math.min(roleCap, combined);
  return roundTwo(Math.max(0.55, Math.min(4.95, combined)));
}

function discoverCatalogs(dataDir: string): ReadonlyMap<string, readonly CatalogCard[]> {
  const result = new Map<string, readonly CatalogCard[]>();
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      const match = /^([a-z0-9]{2,5})-printed-catalog-v1\.json$/i.exec(entry.name);
      if (match?.[1] === undefined) continue;
      const code = match[1].toUpperCase();
      if (SPECIAL_SET_CODES.has(code)) continue;
      const doc = JSON.parse(readFileSync(full, 'utf8')) as CatalogDoc;
      result.set(code, doc.cards);
    }
  };
  walk(dataDir);
  return result;
}

function targetSetCodes(catalogs: ReadonlyMap<string, readonly CatalogCard[]>): readonly string[] {
  const codes = new Set<string>();
  if (existsSync(PRINTED_FORMATS_PATH)) {
    const reg = JSON.parse(readFileSync(PRINTED_FORMATS_PATH, 'utf8')) as {
      readonly formats: readonly {
        readonly id: string;
        readonly catalogs: readonly { readonly file: string }[];
      }[];
    };
    for (const fmt of reg.formats) {
      if (fmt.id === 'commander-precons' || fmt.id === 'momir-basic' || fmt.id === 'scd') continue;
      for (const cat of fmt.catalogs) {
        const m = /^([a-z0-9]{2,5})-printed-catalog-v1\.json$/i.exec(cat.file);
        if (m?.[1] === undefined) continue;
        const upper = m[1].toUpperCase();
        if (catalogs.has(upper)) codes.add(upper);
      }
    }
  }
  return [...codes].sort();
}

function recordCardRating(
  out: Record<string, number>,
  cardName: string,
  frontName: string | undefined,
  rating: number,
): void {
  const rounded = roundTwo(clampRating(rating));
  out[normKey(cardName)] = rounded;
  if (frontName !== undefined && frontName.length > 0 && normKey(frontName) !== normKey(cardName)) {
    out[normKey(frontName)] = rounded;
  }
}

async function fetchDraftsimSet(
  code: string,
  catalogCards: readonly CatalogCard[],
): Promise<StagedCommunitySetRatings | null> {
  const url = DRAFTSIM_URL(code);
  const res = await fetch(url);
  if (!res.ok) return null;
  const text = await res.text();
  if (/just a moment|cf-turnstile|enable javascript and cookies/i.test(text)) return null;
  const matches = [...text.matchAll(/name:"([^"]+)"[^}]*?myrating:"([^"]+)"/g)];
  if (matches.length === 0) return null;

  const catalogByAlpha = new Map<string, CatalogCard>();
  for (const card of catalogCards) {
    catalogByAlpha.set(alphaKey(card.name), card);
    const front = card.faces?.[0]?.name;
    if (front !== undefined) catalogByAlpha.set(alphaKey(front), card);
  }

  const ratings: Record<string, number> = {};
  for (const match of matches) {
    const rawName = match[1]?.replace(/_/g, ' ') ?? '';
    const parsed = Number.parseFloat(match[2] ?? '');
    if (!rawName || !Number.isFinite(parsed)) continue;
    const matched = catalogByAlpha.get(alphaKey(rawName));
    if (BASIC_NAMES.has(normKey(rawName))) {
      ratings[normKey(rawName)] = 0;
    } else if (matched !== undefined) {
      recordCardRating(ratings, matched.name, matched.faces?.[0]?.name, parsed);
    } else {
      ratings[normKey(rawName)] = roundTwo(clampRating(parsed));
    }
  }
  for (const card of catalogCards) {
    if (/^Basic Land\b/.test(card.typeLine)) {
      ratings[normKey(card.name)] = 0;
    }
  }
  return Object.keys(ratings).length >= 50 ? { source: DRAFTSIM_SOURCE, sourceUrl: url, ratings } : null;
}

export function buildCalibratedCubeCobraSet(
  setCode: string,
  catalogCards: readonly CatalogCard[],
  ccRatings: Readonly<Record<string, number>>,
): StagedCommunitySetRatings | null {
  const nonBasics: { readonly card: CatalogCard; readonly raw: number }[] = [];
  for (const card of catalogCards) {
    if (isBasicLandCard(card)) continue;
    const raw = ccRatings[card.oracleId];
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      nonBasics.push({ card, raw });
    }
  }
  if (nonBasics.length < 30) return null;

  const mean = nonBasics.reduce((sum, item) => sum + item.raw, 0) / nonBasics.length;
  const variance =
    nonBasics.reduce((sum, item) => sum + (item.raw - mean) * (item.raw - mean), 0) / nonBasics.length;
  const std = Math.max(0.05, Math.sqrt(variance));

  const ratings: Record<string, number> = {};
  for (let i = 0; i < catalogCards.length; i++) {
    const card = catalogCards[i]!;
    if (isBasicLandCard(card)) {
      ratings[normKey(card.name)] = 0;
      continue;
    }
    const raw = ccRatings[card.oracleId];
    const calibrated = evaluateRetailLimitedCard(card, raw, mean, std, setCode, i);
    recordCardRating(ratings, card.name, card.faces?.[0]?.name, calibrated);
  }
  return {
    source: CALIBRATED_CUBECOBRA_SOURCE,
    sourceUrl: CUBECOCBRA_URL,
    ratings,
  };
}

async function main(): Promise<void> {
  const catalogs = discoverCatalogs(DATA_DIR);
  const codes = targetSetCodes(catalogs);
  const ccRes = await fetch(CUBECOCBRA_URL);
  if (!ccRes.ok) {
    throw new Error(`Failed to fetch CubeCobra community ratings: ${String(ccRes.status)}`);
  }
  const ccRatings = (await ccRes.json()) as Record<string, number>;

  const sets: Record<string, StagedCommunitySetRatings> = {};
  for (const code of codes) {
    const cards = catalogs.get(code) ?? [];
    const fromDraftsim = await fetchDraftsimSet(code, cards);
    if (fromDraftsim !== null) {
      sets[code] = fromDraftsim;
      console.log(
        `${code}: ${String(Object.keys(fromDraftsim.ratings).length)} entries (${fromDraftsim.source})`,
      );
      continue;
    }
    const fromCalibrated = buildCalibratedCubeCobraSet(code, cards, ccRatings);
    if (fromCalibrated !== null) {
      sets[code] = fromCalibrated;
      console.log(
        `${code}: ${String(Object.keys(fromCalibrated.ratings).length)} entries (${fromCalibrated.source})`,
      );
    } else {
      console.warn(`${code}: skipped (insufficient matches)`);
    }
  }

  const out: StagedCommunityRatingsFile = {
    schemaVersion: 1,
    sets,
  };
  writeFileSync(OUT_PATH, `${JSON.stringify(out, null, 2)}\n`, 'utf8');
  console.log(`Wrote ${String(Object.keys(sets).length)} sets to ${OUT_PATH}`);
}

const isMain = process.argv[1]?.endsWith('ingest-community-ratings.ts') === true;
if (isMain) {
  void main();
}
