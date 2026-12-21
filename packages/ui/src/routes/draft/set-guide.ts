/**
 * Offline Set Guide synthesized honestly from a set's staged cards and ratings.
 *
 * No parallel set database: every archetype, mechanic, and key pull is derived
 * directly from the cards and rating source the app already holds for the set,
 * and every heuristic or sparse-evidence section is labeled explicitly.
 */
import type { Card as DslCard } from '@mtg/dsl';
import { isLand, renderOracleText } from '@mtg/dsl';
import type { PrintedCardCatalogEntry } from '@mtg/printed-card';
import type { PrintedCardPresentation } from '../../card/printed-card-art';
import { cardColors } from '../../card/identity';
import { cardGroupingFacts, cardStripFacts } from '../deck/build';
import type { DraftCardRating } from './DraftPack';
import { BUILD_AROUND_SHOWN_GAP } from './DraftPack';

export interface SetGuideCardInput {
  readonly id: string;
  readonly name: string;
  readonly rarity: string | null;
  readonly colorIdentity: string;
  readonly manaCost: string | null;
  readonly manaValue: number;
  readonly typeLine: string;
  readonly oracleText: string;
  readonly isLand: boolean;
  readonly rating: DraftCardRating | null;
}

export interface SetGuideArchetype {
  readonly colors: string;
  readonly label: string;
  readonly plan: string;
  readonly signposts: readonly string[];
  readonly cardCount: number;
  readonly heuristic: true;
}

export interface SetGuideMechanic {
  readonly name: string;
  readonly count: number;
  readonly summary: string;
  readonly examples: readonly string[];
}

export interface SetGuidePull {
  readonly id: string;
  readonly name: string;
  readonly colorIdentity: string;
  readonly manaCost: string | null;
  readonly rarity: string | null;
  readonly value: number | null;
  readonly buildAround: number | null;
  readonly source: string | null;
  readonly reason: string;
}

export type SetGuideEvidenceKind = 'measured' | 'community' | 'evaluator' | 'unranked';

export interface SetGuideData {
  readonly setName: string;
  readonly setCode: string | null;
  readonly cardCount: number;
  readonly evidenceKind: SetGuideEvidenceKind;
  readonly evidenceBadge: string;
  readonly evidenceNote: string;
  readonly sparse: boolean;
  readonly sparseNote: string | null;
  readonly archetypes: readonly SetGuideArchetype[];
  readonly mechanics: readonly SetGuideMechanic[];
  readonly keyPulls: readonly SetGuidePull[];
}

const COLOR_ORDER = ['W', 'U', 'B', 'R', 'G'] as const;

const PAIR_NAMES: Readonly<Record<string, string>> = {
  WU: 'White-Blue',
  UB: 'Blue-Black',
  BR: 'Black-Red',
  RG: 'Red-Green',
  WG: 'Green-White',
  WB: 'White-Black',
  UR: 'Blue-Red',
  BG: 'Black-Green',
  WR: 'Red-White',
  UG: 'Green-Blue',
  WBG: 'Abzan (White-Black-Green)',
  WUR: 'Jeskai (Blue-Red-White)',
  UBG: 'Sultai (Black-Green-Blue)',
  WBR: 'Mardu (Red-White-Black)',
  URG: 'Temur (Green-Blue-Red)',
  WUB: 'Esper (White-Blue-Black)',
  UBR: 'Grixis (Blue-Black-Red)',
  BRG: 'Jund (Black-Red-Green)',
  WRG: 'Naya (Red-Green-White)',
  WUG: 'Bant (Green-White-Blue)',
};

const EVERGREEN_KEYWORDS = new Set([
  'deathtouch',
  'defender',
  'double strike',
  'enchant',
  'equip',
  'first strike',
  'flash',
  'flying',
  'haste',
  'hexproof',
  'indestructible',
  'lifelink',
  'menace',
  'reach',
  'trample',
  'vigilance',
  'ward',
  'protection',
]);

/** Known non-evergreen Limited mechanics and ability words to detect in oracle text. */
const SET_MECHANICS: readonly {
  readonly name: string;
  readonly pattern: RegExp;
  readonly fallbackSummary: string;
  readonly abilityWord?: true;
}[] = [
  {
    name: 'Morph',
    pattern: /\bmorph\b/i,
    fallbackSummary: 'Cast face down as a 2/2 for {3}, then turn face up.',
  },
  {
    name: 'Prowess',
    pattern: /\bprowess\b/i,
    fallbackSummary: 'Gets +1/+1 until end of turn whenever you cast a noncreature spell.',
  },
  {
    name: 'Delve',
    pattern: /\bdelve\b/i,
    fallbackSummary: 'Exile cards from your graveyard to help pay generic mana.',
  },
  {
    name: 'Outlast',
    pattern: /\boutlast\b/i,
    fallbackSummary: 'Tap at sorcery speed to put a +1/+1 counter on this creature.',
  },
  {
    name: 'Raid',
    pattern: /\braid\s*[—-]/i,
    fallbackSummary: 'Bonus effect if you attacked with a creature this turn.',
    abilityWord: true,
  },
  {
    name: 'Ferocious',
    pattern: /\bferocious\s*[—-]/i,
    fallbackSummary: 'Bonus effect while you control a creature with power 4 or greater.',
    abilityWord: true,
  },
  {
    name: 'Flashback',
    pattern: /\bflashback\b/i,
    fallbackSummary: 'Cast this spell a second time from your graveyard, then exile it.',
  },
  {
    name: 'Morbid',
    pattern: /\bmorbid\s*[—-]/i,
    fallbackSummary: 'Bonus effect if a creature died this turn.',
    abilityWord: true,
  },
  {
    name: 'Transform',
    pattern: /\btransform\b/i,
    fallbackSummary: 'Double-faced card that flips when its condition is met.',
  },
  {
    name: 'Undying',
    pattern: /\bundying\b/i,
    fallbackSummary: 'Returns to the battlefield with a +1/+1 counter when it dies without one.',
  },
  {
    name: 'Infect',
    pattern: /\binfect\b/i,
    fallbackSummary: 'Deals damage to creatures as -1/-1 counters and to players as poison counters.',
  },
  {
    name: 'Metalcraft',
    pattern: /\bmetalcraft\s*[—-]/i,
    fallbackSummary: 'Bonus effect while you control three or more artifacts.',
    abilityWord: true,
  },
  {
    name: 'Proliferate',
    pattern: /\bproliferate\b/i,
    fallbackSummary: 'Add another counter of a kind already on chosen permanents or players.',
  },
  {
    name: 'Living weapon',
    pattern: /\bliving weapon\b/i,
    fallbackSummary: 'Enters with a 0/0 Germ token already attached to it.',
  },
  {
    name: 'Battle cry',
    pattern: /\bbattle cry\b/i,
    fallbackSummary: 'Other attacking creatures get +1/+0 until end of turn.',
  },
  {
    name: 'Level up',
    pattern: /\blevel up\b/i,
    fallbackSummary: 'Spend mana at sorcery speed to add level counters and unlock stats.',
  },
  {
    name: 'Annihilator',
    pattern: /\bannihilator\b/i,
    fallbackSummary: 'Defending player sacrifices permanents whenever this creature attacks.',
  },
  {
    name: 'Rebound',
    pattern: /\brebound\b/i,
    fallbackSummary: 'Exiles itself from hand and casts again for free on your next upkeep.',
  },
  {
    name: 'Totem armor',
    pattern: /\btotem armor\b/i,
    fallbackSummary: 'If enchanted creature would be destroyed, destroy this Aura instead.',
  },
  {
    name: 'Umbra armor',
    pattern: /\bumbra armor\b/i,
    fallbackSummary: 'If enchanted creature would be destroyed, destroy this Aura instead.',
  },
  {
    name: 'Kicker',
    pattern: /\bkicker\b/i,
    fallbackSummary: 'Pay an optional extra cost as you cast this spell for a stronger effect.',
  },
  {
    name: 'Landfall',
    pattern: /\blandfall\s*[—-]/i,
    fallbackSummary: 'Triggers whenever a land enters the battlefield under your control.',
    abilityWord: true,
  },
  {
    name: 'Cycling',
    pattern: /\bcycling\b/i,
    fallbackSummary: 'Discard this card and pay its cycling cost to draw a fresh card.',
  },
  {
    name: 'Exert',
    pattern: /\bexert\b/i,
    fallbackSummary: 'Choose not to untap on your next untap step for an immediate bonus.',
  },
  {
    name: 'Embalm',
    pattern: /\bembalm\b/i,
    fallbackSummary: 'Exile from graveyard to create a white Zombie token copy.',
  },
  {
    name: 'Eternalize',
    pattern: /\beternalize\b/i,
    fallbackSummary: 'Exile from graveyard to create a 4/4 black Zombie token copy.',
  },
  {
    name: 'Aftermath',
    pattern: /\baftermath\b/i,
    fallbackSummary: 'Cast the second half from your graveyard, then exile it.',
  },
  {
    name: 'Afflict',
    pattern: /\bafflict\b/i,
    fallbackSummary: 'Defending player loses life when this creature becomes blocked.',
  },
  {
    name: 'Explore',
    pattern: /\bexplore\b/i,
    fallbackSummary: 'Reveal the top card: draw lands, or add a +1/+1 counter and bin/keep spells.',
  },
  {
    name: 'Enrage',
    pattern: /\benrage\s*[—-]/i,
    fallbackSummary: 'Triggers whenever this creature is dealt damage.',
    abilityWord: true,
  },
  {
    name: 'Convoke',
    pattern: /\bconvoke\b/i,
    fallbackSummary: 'Tap your creatures to help pay this spell’s mana cost.',
  },
  {
    name: 'Detain',
    pattern: /\bdetain\b/i,
    fallbackSummary:
      'Stops a permanent from attacking, blocking, or activating abilities until your next turn.',
  },
  {
    name: 'Overload',
    pattern: /\boverload\b/i,
    fallbackSummary: 'Pay the overload cost to replace "target" with "each".',
  },
  {
    name: 'Populate',
    pattern: /\bpopulate\b/i,
    fallbackSummary: 'Create a copy of a creature token you control.',
  },
  {
    name: 'Scavenge',
    pattern: /\bscavenge\b/i,
    fallbackSummary: 'Exile from graveyard at sorcery speed to put +1/+1 counters on a creature.',
  },
  {
    name: 'Unleash',
    pattern: /\bunleash\b/i,
    fallbackSummary: 'May enter with a +1/+1 counter, but cannot block while it has one.',
  },
  {
    name: 'Devotion',
    pattern: /\bdevotion\b/i,
    fallbackSummary: 'Counts colored mana symbols among permanents you control.',
  },
  {
    name: 'Bestow',
    pattern: /\bbestow\b/i,
    fallbackSummary: 'Cast as an Aura that becomes a creature if the enchanted creature leaves.',
  },
  {
    name: 'Heroic',
    pattern: /\bheroic\s*[—-]/i,
    fallbackSummary: 'Triggers whenever you cast a spell that targets this creature.',
    abilityWord: true,
  },
  {
    name: 'Monstrosity',
    pattern: /\bmonstrosity\b/i,
    fallbackSummary: 'One-time mana sink that adds +1/+1 counters and makes this monstrous.',
  },
  {
    name: 'Scry',
    pattern: /\bscry\s+\d+/i,
    fallbackSummary: 'Look at top cards of your library and put any number on the bottom.',
  },
  {
    name: 'Treasure',
    pattern: /\bTreasure\b/,
    fallbackSummary: 'Artifact tokens that sacrifice for one mana of any color.',
  },
  {
    name: 'Food',
    pattern: /\bFood\b/,
    fallbackSummary: 'Artifact tokens that pay {2} and sacrifice to gain 3 life.',
  },
  {
    name: 'Clue',
    pattern: /\bClue\b/,
    fallbackSummary: 'Artifact tokens that pay {2} and sacrifice to draw a card.',
  },
  {
    name: 'Saga',
    pattern: /\bSaga\b/,
    fallbackSummary: 'Enchantments that trigger chapter abilities across consecutive turns.',
  },
  {
    name: 'Historic',
    pattern: /\bhistoric\b/i,
    fallbackSummary: 'Refers to artifacts, legendaries, and Sagas.',
  },
  {
    name: 'Evoke',
    pattern: /\bevoke\b/i,
    fallbackSummary: 'Cast for a cheaper cost to get the enters effect, then sacrifice it.',
  },
  {
    name: 'Evolve',
    pattern: /\bevolve\b/i,
    fallbackSummary: 'Gets a +1/+1 counter when a larger creature enters under your control.',
  },
  {
    name: 'Bloodthirst',
    pattern: /\bbloodthirst\b/i,
    fallbackSummary: 'Enters with +1/+1 counters if an opponent was dealt damage this turn.',
  },
  {
    name: 'Exalted',
    pattern: /\bexalted\b/i,
    fallbackSummary: 'Whenever a creature you control attacks alone, it gets +1/+1.',
  },
];

const THEME_PATTERNS: readonly { readonly label: string; readonly pattern: RegExp }[] = [
  { label: '+1/+1 counters', pattern: /\+1\/\+1 counter/i },
  { label: 'graveyard value', pattern: /\bgraveyard\b|\bflashback\b|\bdelve\b|\bmill\b/i },
  { label: 'artifacts & metalcraft', pattern: /\bartifact\b|\bmetalcraft\b/i },
  { label: 'noncreature spells', pattern: /\bnoncreature\b|\binstant or sorcery\b|\bprowess\b/i },
  { label: 'sacrifice & attrition', pattern: /\bsacrifice\b|\bdies\b|\bmorbid\b/i },
  { label: 'tokens & go-wide', pattern: /\bcreate\b.*\btoken\b|\bpopulate\b/i },
  { label: 'flyers & skies', pattern: /\bflying\b/i },
  {
    label: 'ramp & big threats',
    pattern: /\bsearch your library for a .*land\b|\badd \{|\bpower 4 or greater\b|\bferocious\b/i,
  },
  { label: 'lifegain & drain', pattern: /\bgain\b.*\blife\b|\blifelink\b/i },
  { label: 'enchantments & auras', pattern: /\benchantment\b|\baura\b/i },
  { label: 'aggressive combat', pattern: /\battacking\b|\bfirst strike\b|\bhaste\b|\braid\b|\bmenace\b/i },
  { label: 'poison & -1/-1 counters', pattern: /\binfect\b|-1\/-1 counter|\bproliferate\b/i },
];

function normalizeColorKey(identity: string): string {
  const letters = new Set<string>();
  for (const ch of identity.toUpperCase()) {
    if ('WUBRG'.includes(ch)) letters.add(ch);
  }
  return COLOR_ORDER.filter((c) => letters.has(c)).join('');
}

function rarityRank(rarity: string | null): number {
  switch (rarity?.toLowerCase()) {
    case 'uncommon':
      return 3;
    case 'rare':
      return 2;
    case 'mythic':
      return 1;
    case 'common':
      return 0;
    default:
      return -1;
  }
}

function pullRarityRank(rarity: string | null): number {
  switch (rarity?.toLowerCase()) {
    case 'mythic':
      return 4;
    case 'rare':
      return 3;
    case 'uncommon':
      return 2;
    case 'common':
      return 1;
    default:
      return 0;
  }
}

function extractReminderText(oracleText: string, mechanicName: string): string | null {
  const escaped = mechanicName.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  const match = new RegExp(`\\b${escaped}[^(.\\n;—]*\\(([^)]{12,150})\\)`, 'i').exec(oracleText);
  if (match?.[1] === undefined) return null;
  const cleaned = match[1].replace(/\s+/gu, ' ').trim();
  return cleaned.length > 0 ? cleaned : null;
}

function detectMechanics(cards: readonly SetGuideCardInput[]): readonly SetGuideMechanic[] {
  const hits: SetGuideMechanic[] = [];
  for (const mechanic of SET_MECHANICS) {
    const matched = cards.filter(
      (card) => mechanic.pattern.test(card.oracleText) || mechanic.pattern.test(card.typeLine),
    );
    if (matched.length < 2) continue;
    let summary = mechanic.fallbackSummary;
    if (mechanic.abilityWord !== true) {
      for (const card of matched) {
        const reminder = extractReminderText(card.oracleText, mechanic.name);
        if (reminder !== null) {
          summary = reminder;
          break;
        }
      }
    }
    hits.push({
      name: mechanic.name,
      count: matched.length,
      summary,
      examples: matched.slice(0, 2).map((card) => card.name),
    });
  }
  hits.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'en'));
  if (hits.length > 0) return hits.slice(0, 7);

  // Fallback for core/minimal sets with no non-evergreen mechanics: surface top recurring keywords
  const evergreenCounts = new Map<string, SetGuideCardInput[]>();
  for (const kw of EVERGREEN_KEYWORDS) {
    const regex = new RegExp(`\\b${kw}\\b`, 'i');
    const matched = cards.filter((card) => regex.test(card.oracleText));
    if (matched.length >= 3) evergreenCounts.set(kw, matched);
  }
  return [...evergreenCounts.entries()]
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], 'en'))
    .slice(0, 5)
    .map(([kw, matched]) => ({
      name: kw.charAt(0).toUpperCase() + kw.slice(1),
      count: matched.length,
      summary: `Recurring evergreen keyword across ${String(matched.length)} cards in this pool.`,
      examples: matched.slice(0, 2).map((card) => card.name),
    }));
}

function inferPairPlan(
  colorKey: string,
  signposts: readonly SetGuideCardInput[],
  mechanics: readonly SetGuideMechanic[],
): string {
  const combinedText = signposts.map((c) => `${c.typeLine} ${c.oracleText}`).join('\n');
  const foundThemes: string[] = [];

  for (const mech of mechanics) {
    if (new RegExp(`\\b${mech.name.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}\\b`, 'i').test(combinedText)) {
      foundThemes.push(mech.name);
      if (foundThemes.length >= 2) break;
    }
  }
  if (foundThemes.length < 2) {
    for (const theme of THEME_PATTERNS) {
      if (
        theme.pattern.test(combinedText) &&
        !foundThemes.some((t) => t.toLowerCase() === theme.label.toLowerCase())
      ) {
        foundThemes.push(theme.label);
        if (foundThemes.length >= 2) break;
      }
    }
  }
  if (foundThemes.length === 0) {
    return `${PAIR_NAMES[colorKey] ?? colorKey} multicolor tempo & curve (inferred from signposts).`;
  }
  return `Lean into ${foundThemes.join(' + ')} (inferred from ${colorKey} signposts).`;
}

function detectArchetypes(
  cards: readonly SetGuideCardInput[],
  mechanics: readonly SetGuideMechanic[],
): readonly SetGuideArchetype[] {
  const byColors = new Map<string, SetGuideCardInput[]>();
  for (const card of cards) {
    if (card.isLand) continue;
    const key = normalizeColorKey(card.colorIdentity);
    if (key.length < 2 || key.length > 3) continue;
    const list = byColors.get(key) ?? [];
    list.push(card);
    byColors.set(key, list);
  }

  const entries: SetGuideArchetype[] = [];
  for (const [colors, group] of byColors) {
    const sorted = [...group].sort(
      (a, b) =>
        rarityRank(b.rarity) - rarityRank(a.rarity) ||
        (b.rating?.value ?? -1) - (a.rating?.value ?? -1) ||
        a.name.localeCompare(b.name, 'en'),
    );
    const signposts = sorted.slice(0, 3);
    entries.push({
      colors,
      label: PAIR_NAMES[colors] ?? colors,
      plan: inferPairPlan(colors, signposts, mechanics),
      signposts: signposts.map((card) => card.name),
      cardCount: group.length,
      heuristic: true,
    });
  }

  entries.sort(
    (a, b) =>
      b.cardCount - a.cardCount ||
      (b.colors.length === 2 ? 1 : 0) - (a.colors.length === 2 ? 1 : 0) ||
      a.colors.localeCompare(b.colors, 'en'),
  );
  return entries.slice(0, 10);
}

function classifyEvidence(cards: readonly SetGuideCardInput[]): {
  readonly kind: SetGuideEvidenceKind;
  readonly source: string | null;
  readonly ratedCount: number;
} {
  let ratedCount = 0;
  let source: string | null = null;
  for (const card of cards) {
    if (card.rating !== null && card.rating.value !== null) {
      ratedCount += 1;
      source ??= card.rating.source;
    } else if (card.rating !== null && source === null) {
      source = card.rating.source;
    }
  }
  if (ratedCount === 0 || source === null) {
    return { kind: 'unranked', source: null, ratedCount: 0 };
  }
  const lower = source.toLowerCase();
  if (lower.includes('17lands') || lower.includes('measured')) {
    return { kind: 'measured', source, ratedCount };
  }
  if (lower.includes('community') || lower.includes('forge limited')) {
    return { kind: 'community', source, ratedCount };
  }
  return { kind: 'evaluator', source, ratedCount };
}

function detectKeyPulls(
  cards: readonly SetGuideCardInput[],
  evidenceSource: string | null,
): readonly SetGuidePull[] {
  const nonLands = cards.filter((card) => !card.isLand);
  const rated = nonLands.filter((card) => card.rating !== null && card.rating.value !== null);

  if (rated.length > 0) {
    const sorted = [...rated].sort((a, b) => {
      const aVal = a.rating?.value ?? -1;
      const bVal = b.rating?.value ?? -1;
      return (
        bVal - aVal ||
        pullRarityRank(b.rarity) - pullRarityRank(a.rarity) ||
        a.name.localeCompare(b.name, 'en')
      );
    });
    return sorted.slice(0, 8).map((card) => {
      const value = card.rating?.value ?? null;
      const buildAround = card.rating?.buildAround ?? null;
      const showBuildAround =
        value !== null && buildAround !== null && buildAround - value >= BUILD_AROUND_SHOWN_GAP;
      const src = card.rating?.source ?? evidenceSource ?? 'format rating';
      const reason = showBuildAround
        ? `${value.toFixed(1)}/5 typical · ${buildAround.toFixed(1)}/5 built around (${src})`
        : `${value !== null ? `${value.toFixed(1)}/5` : 'Unranked'} (${src})`;
      return {
        id: card.id,
        name: card.name,
        colorIdentity: normalizeColorKey(card.colorIdentity),
        manaCost: card.manaCost,
        rarity: card.rarity,
        value,
        buildAround: showBuildAround ? buildAround : null,
        source: card.rating?.source ?? evidenceSource,
        reason,
      };
    });
  }

  // Honest fallback when no ratings exist: list mythic/rare headliners clearly labeled unranked
  const headliners = [...nonLands]
    .filter((card) => card.rarity === 'mythic' || card.rarity === 'rare')
    .sort((a, b) => pullRarityRank(b.rarity) - pullRarityRank(a.rarity) || a.name.localeCompare(b.name, 'en'))
    .slice(0, 6);

  return headliners.map((card) => ({
    id: card.id,
    name: card.name,
    colorIdentity: normalizeColorKey(card.colorIdentity),
    manaCost: card.manaCost,
    rarity: card.rarity,
    value: null,
    buildAround: null,
    source: null,
    reason: 'Unranked · listed by rarity only',
  }));
}

/** Builds a skimmable, honest offline Set Guide from normalized card inputs. */
export function buildSetGuide(
  setName: string,
  setCode: string | null,
  cards: readonly SetGuideCardInput[],
): SetGuideData {
  const evidence = classifyEvidence(cards);
  const mechanics = detectMechanics(cards);
  const archetypes = detectArchetypes(cards, mechanics);
  const keyPulls = detectKeyPulls(cards, evidence.source);

  const nonLandCount = cards.filter((card) => !card.isLand).length;
  const lowCardPool = cards.length < 60;
  const sparseRatings =
    evidence.kind === 'unranked' || (nonLandCount > 0 && evidence.ratedCount < nonLandCount * 0.5);
  const sparse = lowCardPool || sparseRatings || archetypes.length < 3;

  let evidenceBadge: string;
  let evidenceNote: string;
  if (evidence.kind === 'measured') {
    evidenceBadge = `Key pulls: ${evidence.source ?? 'measured play'} · Archetypes: heuristic`;
    evidenceNote = `Key pulls reflect ${evidence.source ?? 'measured play'} (${String(evidence.ratedCount)} ranked cards). Archetypes and mechanics are inferred offline from the set's card pool.`;
  } else if (evidence.kind === 'community') {
    evidenceBadge = `Key pulls: ${evidence.source ?? 'community ratings'} · Archetypes: heuristic`;
    evidenceNote = `Key pulls reflect ${evidence.source ?? 'community ratings'} (${String(evidence.ratedCount)} ranked cards). Archetypes and mechanics are inferred offline from the set's card pool.`;
  } else if (evidence.kind === 'evaluator') {
    evidenceBadge = `Heuristic · ${evidence.source ?? 'our evaluator'}`;
    evidenceNote = `Derived offline from this set's cards and ${evidence.source ?? 'our evaluator'} (no human play data staged).`;
  } else {
    evidenceBadge = 'Heuristic · no format ratings staged';
    evidenceNote =
      'Derived offline from card text and rarities only. No format ratings are staged for this set.';
  }

  const sparseReasons: string[] = [];
  if (lowCardPool) sparseReasons.push(`small card pool (${String(cards.length)} cards)`);
  if (evidence.kind === 'unranked') sparseReasons.push('no staged ratings');
  else if (sparseRatings)
    sparseReasons.push(`only ${String(evidence.ratedCount)} of ${String(nonLandCount)} non-lands ranked`);
  if (archetypes.length < 3) sparseReasons.push('few multicolor signposts');

  return {
    setName,
    setCode,
    cardCount: cards.length,
    evidenceKind: evidence.kind,
    evidenceBadge,
    evidenceNote,
    sparse,
    sparseNote: sparseReasons.length === 0 ? null : `Sparse evidence: ${sparseReasons.join(', ')}.`,
    archetypes,
    mechanics,
    keyPulls,
  };
}

/** Adapter for native DSL sets (`Card[]`). */
export function buildDslSetGuide(
  setName: string,
  cards: readonly DslCard[],
  ratingOf?: (card: DslCard) => DraftCardRating | null,
): SetGuideData {
  const code = cards[0]?.set.code ?? null;
  const inputs: SetGuideCardInput[] = cards.map((card) => {
    const group = cardGroupingFacts(card);
    const strip = cardStripFacts(card, card.id, 1);
    return {
      id: card.id,
      name: card.name,
      rarity: card.rarity,
      colorIdentity: cardColors(card).join(''),
      manaCost: strip.manaCost ?? null,
      manaValue: group.manaValue,
      typeLine: group.typeLine,
      oracleText: renderOracleText(card),
      isLand: isLand(card),
      rating: ratingOf === undefined ? null : ratingOf(card),
    };
  });
  return buildSetGuide(setName, code, inputs);
}

export type PrintedGuideCard = PrintedCardPresentation &
  Pick<PrintedCardCatalogEntry, 'manaCost' | 'manaValue' | 'oracleText' | 'colorIdentity'>;

/** Adapter for printed sets (`PrintedCardPresentation[]`). */
export function buildPrintedSetGuide(
  setName: string,
  setCode: string | null,
  cards: readonly PrintedGuideCard[],
  ratingOf?: (card: PrintedGuideCard) => DraftCardRating | null,
): SetGuideData {
  const inputs: SetGuideCardInput[] = cards.map((card) => ({
    id: card.physicalId,
    name: card.name,
    rarity: card.rarity ?? null,
    colorIdentity: card.colorIdentity.join(''),
    manaCost: card.manaCost,
    manaValue: card.manaValue,
    typeLine: card.typeLine,
    oracleText: [card.oracleText, ...card.faces.map((face) => face.oracleText)].join('\n'),
    isLand: card.typeLine.toLowerCase().includes('land'),
    rating: ratingOf === undefined ? null : ratingOf(card),
  }));
  return buildSetGuide(setName, setCode, inputs);
}
