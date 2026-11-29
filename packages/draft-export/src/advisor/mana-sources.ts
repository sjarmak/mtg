/**
 * Exact colored sources for a candidate deck, read from printed structure: mana-cost
 * grammar, type lines, catalog `producedMana`, and two authored tables (fetch reach
 * and conditional lands). No Oracle text is interpreted.
 */
import type { AdvisorCard } from './state';

export type Color = 'W' | 'U' | 'B' | 'R' | 'G';
export const COLORS: readonly Color[] = ['W', 'U', 'B', 'R', 'G'];
export const BASIC_TYPES: Readonly<Record<Color, string>> = {
  W: 'Plains',
  U: 'Island',
  B: 'Swamp',
  R: 'Mountain',
  G: 'Forest',
};
export type Basics = Readonly<Record<Color, number>>;
const isColor = (value: string): value is Color => (COLORS as readonly string[]).includes(value);

export interface ParsedCost {
  readonly fixed: Partial<Record<Color, number>>;
  /** Each entry is one pip payable by any of its colors. */
  readonly hybrid: readonly (readonly Color[])[];
}

/** Colored pips only. Phyrexian and two-or-colored pips impose no colored requirement. */
export function parseCost(cost: string | null | undefined): ParsedCost {
  const fixed: Partial<Record<Color, number>> = {};
  const hybrid: Color[][] = [];
  if (cost === null || cost === undefined || cost === '') return { fixed, hybrid };
  const tokens = cost.match(/\{[^{}]+\}/gu) ?? [];
  if (tokens.join('') !== cost) throw new Error(`Unsupported mana cost: ${cost}`);
  for (const token of tokens) {
    const parts = token.slice(1, -1).split('/');
    if (parts.length === 1) {
      const symbol = parts[0]!;
      if (isColor(symbol)) fixed[symbol] = (fixed[symbol] ?? 0) + 1;
      else if (!/^(?:[0-9]+|X|C|S)$/u.test(symbol)) throw new Error(`Unsupported mana symbol: ${token}`);
    } else if (parts.includes('P') || parts.some((p) => /^[0-9]+$/u.test(p))) {
      if (!parts.every((p) => p === 'P' || /^[0-9]+$/u.test(p) || isColor(p)))
        throw new Error(`Unsupported mana symbol: ${token}`);
    } else if (parts.every(isColor)) hybrid.push(parts);
    else throw new Error(`Unsupported mana symbol: ${token}`);
  }
  return { fixed, hybrid };
}

/**
 * Colored pips this cost needs in a plan, resolving each hybrid pip to the plan color
 * with the most sources. Null when some pip has no color in the plan.
 */
export function requirement(
  cost: string | null | undefined,
  plan: readonly Color[],
  preference: (color: Color) => number = () => 0,
): Partial<Record<Color, number>> | null {
  const parsed = parseCost(cost);
  const needs: Partial<Record<Color, number>> = { ...parsed.fixed };
  if (Object.keys(needs).some((c) => !plan.includes(c as Color))) return null;
  for (const options of parsed.hybrid) {
    const choice = options
      .filter((c) => plan.includes(c))
      .sort((a, b) => preference(b) - preference(a) || COLORS.indexOf(a) - COLORS.indexOf(b))[0];
    if (choice === undefined) return null;
    needs[choice] = (needs[choice] ?? 0) + 1;
  }
  return needs;
}

/** Basic land types each fetch may search for; `basic` finds only a basic land. */
export const FETCH_REACH: ReadonlyMap<string, readonly string[] | 'basic'> = new Map<
  string,
  readonly string[] | 'basic'
>([
  ['Flooded Strand', ['Plains', 'Island']],
  ['Polluted Delta', ['Island', 'Swamp']],
  ['Bloodstained Mire', ['Swamp', 'Mountain']],
  ['Wooded Foothills', ['Mountain', 'Forest']],
  ['Windswept Heath', ['Forest', 'Plains']],
  ['Marsh Flats', ['Plains', 'Swamp']],
  ['Scalding Tarn', ['Island', 'Mountain']],
  ['Verdant Catacombs', ['Swamp', 'Forest']],
  ['Arid Mesa', ['Mountain', 'Plains']],
  ['Misty Rainforest', ['Forest', 'Island']],
  ['Prismatic Vista', 'basic'],
  ['Fabled Passage', 'basic'],
]);

/** Lands whose colored mana depends on something beyond being played. */
export const CONDITIONAL_LANDS: ReadonlyMap<string, string> = new Map([
  ["Gaea's Cradle", 'adds G only for creatures you control'],
  ['Nykthos, Shrine to Nyx', 'adds colored mana only from devotion'],
  ['Ash Barrens', 'finds a basic only by basic landcycling'],
]);

export interface ManaSource {
  readonly physicalId: string;
  readonly name: string;
  readonly colors: readonly Color[];
  /** Null for a land that produces these colors whenever it is played. */
  readonly condition: string | null;
  /** For a fetch, the lands in this deck it can find. */
  readonly via: readonly string[];
}

export const isLand = (card: AdvisorCard): boolean => card.typeLine.includes('Land');
const produced = (card: AdvisorCard): readonly Color[] => (card.producedMana ?? []).filter(isColor);
const landTypes = (card: AdvisorCard): readonly string[] =>
  (card.typeLine.split('—')[1] ?? '').trim().split(/\s+/u);

function fetchable(
  reach: readonly string[] | 'basic',
  lands: readonly AdvisorCard[],
  basics: Basics,
): readonly { readonly name: string; readonly colors: readonly Color[] }[] {
  const basicTargets = COLORS.filter(
    (c) => basics[c] > 0 && (reach === 'basic' || reach.includes(BASIC_TYPES[c])),
  ).map((c) => ({ name: BASIC_TYPES[c], colors: [c] }));
  if (reach === 'basic') return basicTargets;
  const duals = lands
    .filter((land) => landTypes(land).some((t) => reach.includes(t)))
    .map((land) => ({ name: land.correctedName, colors: produced(land) }));
  return [...duals, ...basicTargets];
}

/** Every drafted land's colors in this deck. Basics are added by the caller as counts. */
export function landSources(lands: readonly AdvisorCard[], basics: Basics): readonly ManaSource[] {
  return lands.map((land) => {
    const base = { physicalId: land.physicalId, name: land.correctedName };
    const reach = FETCH_REACH.get(land.correctedName);
    if (reach !== undefined) {
      const targets = fetchable(reach, lands, basics);
      return {
        ...base,
        colors: COLORS.filter((c) => targets.some((t) => t.colors.includes(c))),
        condition: null,
        via: targets.map((t) => t.name),
      };
    }
    const condition = CONDITIONAL_LANDS.get(land.correctedName) ?? null;
    if (land.correctedName === 'Ash Barrens') {
      const targets = fetchable('basic', [], basics);
      return {
        ...base,
        colors: targets.flatMap((t) => t.colors),
        condition,
        via: targets.map((t) => t.name),
      };
    }
    return { ...base, colors: produced(land), condition, via: [] };
  });
}

/** Colors a land could ever reach in some deck, for choosing which drafted lands to consider. */
export function landReach(land: AdvisorCard, plan: readonly Color[]): readonly Color[] {
  const reach = FETCH_REACH.get(land.correctedName);
  if (reach === 'basic' || land.correctedName === 'Ash Barrens') return plan;
  if (reach !== undefined) return COLORS.filter((c) => reach.includes(BASIC_TYPES[c]));
  return produced(land);
}

/** A nonland card's own mana: a dork, a rock, or an alternate face that is a land. */
export function spellSources(
  spells: readonly AdvisorCard[],
  accelerators: ReadonlySet<string>,
): readonly ManaSource[] {
  return spells.flatMap((card) => {
    const landFace =
      card.layout === 'modal_dfc' ? card.faces?.slice(1).find((f) => f.typeLine.includes('Land')) : undefined;
    const colors = produced(card);
    if (colors.length === 0) return [];
    if (landFace !== undefined)
      return [
        {
          physicalId: card.physicalId,
          name: card.correctedName,
          colors,
          condition: `only if played as ${landFace.name ?? 'its land face'} instead of cast`,
          via: [],
        },
      ];
    return accelerators.has(card.physicalId)
      ? [
          {
            physicalId: card.physicalId,
            name: card.correctedName,
            colors,
            condition: 'a spell that must resolve and survive',
            via: [],
          },
        ]
      : [];
  });
}
