/**
 * Candidate 40-card decks from the drafted pool: one per color plan, with exact colored
 * sources, fetch reach, conditional mana and alternate-face tradeoffs. Observed picks only.
 */
import { drawAtLeast } from '../limited-evaluation/mana';
import type { AdvisorModel, Reason } from './evidence';
import { profileOf, reason } from './evidence';
import type { AdvisorCard } from './state';
import { frontCard } from './state';
import { companionChecks, findConflicts } from './conflicts';
import type { CompanionCheck } from './conflicts';
import type { Basics, Color, ManaSource } from './mana-sources';
import {
  BASIC_TYPES,
  COLORS,
  isLand,
  landReach,
  landSources,
  requirement,
  spellSources,
} from './mana-sources';

export const DECK_SIZE = 40;
const BASE_LANDS = 17;

export interface ColorSources {
  readonly color: Color;
  readonly basics: number;
  /** Basics plus drafted lands that produce this color whenever played. */
  readonly unconditional: number;
  readonly conditional: number;
  readonly cards: readonly string[];
  readonly conditionalCards: readonly string[];
}
export interface Castability {
  readonly physicalId: string;
  readonly name: string;
  readonly needs: Partial<Record<Color, number>>;
  /** Chance of the colored sources and land drops by its mana-value turn, unconditional sources only. */
  readonly onCurve: number;
}
export interface DeckPlan {
  readonly colors: readonly Color[];
  readonly landCount: number;
  readonly spells: readonly AdvisorCard[];
  readonly lands: readonly AdvisorCard[];
  readonly basics: Basics;
  /** Nonland slots this pool cannot fill yet in these colors. */
  readonly openSlots: number;
  readonly sources: readonly ColorSources[];
  readonly manaSources: readonly ManaSource[];
  readonly castability: readonly Castability[];
  readonly companions: readonly CompanionCheck[];
  readonly reasons: readonly Reason[];
  readonly value: number;
}

const COLOR_PLANS: readonly (readonly Color[])[] = COLORS.flatMap((a, i) => [
  [a],
  ...COLORS.slice(i + 1).flatMap((b, j) => [[a, b], ...COLORS.slice(i + j + 2).map((c) => [a, b, c])]),
]);

function allocateBasics(
  spells: readonly AdvisorCard[],
  plan: readonly Color[],
  lands: readonly AdvisorCard[],
  total: number,
): Basics {
  const weight = (c: Color): number =>
    spells.reduce(
      (sum, card) => sum + (requirement(card.manaCost, plan)?.[c] ?? 0) * Math.max(1, 6 - card.manaValue),
      0,
    );
  const existing = (c: Color): number => lands.filter((l) => landReach(l, plan).includes(c)).length;
  const counts: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  for (let i = 0; i < total; i++) {
    const next = [...plan].sort(
      (a, b) =>
        Math.max(weight(b), 0.01) / (counts[b] + existing(b) + 1) ** 2 -
          Math.max(weight(a), 0.01) / (counts[a] + existing(a) + 1) ** 2 ||
        COLORS.indexOf(a) - COLORS.indexOf(b),
    )[0]!;
    counts[next] += 1;
  }
  return counts;
}

function onCurve(
  card: AdvisorCard,
  needs: Partial<Record<Color, number>>,
  landCount: number,
  sources: (c: Color) => number,
): number {
  const draws = Math.min(DECK_SIZE, 7 + Math.max(1, card.manaValue) - 1);
  return COLORS.reduce(
    (p, c) => p * drawAtLeast(DECK_SIZE, Math.min(landCount, sources(c)), draws, needs[c] ?? 0),
    drawAtLeast(DECK_SIZE, landCount, draws, Math.min(card.manaValue, draws)),
  );
}

function faceReasons(spells: readonly AdvisorCard[], plan: readonly Color[]): readonly Reason[] {
  return spells.flatMap((card) => {
    const others = card.faces?.slice(1) ?? [];
    if (card.layout === 'modal_dfc') {
      const land = others.find((f) => f.typeLine.includes('Land'));
      if (land !== undefined)
        return [
          reason(
            'alternate-face-land',
            `${card.correctedName} is counted as a spell; played as ${land.name ?? 'its land face'} it is a land drop instead, so it backs up the mana but is not one of the ${String(BASE_LANDS)} lands.`,
            [card.physicalId],
            'neutral',
          ),
        ];
    }
    if (card.layout !== 'modal_dfc' && card.layout !== 'adventure') return [];
    return others
      .filter((f) => f.manaCost !== null && f.manaCost !== '' && requirement(f.manaCost, plan) === null)
      .map((f) =>
        reason(
          'alternate-face-off-plan',
          `${card.correctedName}: only the front face fits these colors; ${f.name ?? 'the other face'} (${f.manaCost ?? ''}) needs a color outside the plan.`,
          [card.physicalId],
          'negative',
        ),
      );
  });
}

function sourceText(s: ColorSources, plan: readonly Color[], names: ReadonlyMap<string, string>): string {
  const drafted = s.cards.map((id) => names.get(id) ?? id);
  const conditional = s.conditionalCards.map((id) => names.get(id) ?? id);
  return `${s.color}: ${String(s.unconditional)} sources (${[
    s.basics ? `${String(s.basics)} ${BASIC_TYPES[s.color]}` : '',
    ...drafted,
  ]
    .filter(Boolean)
    .join(
      ', ',
    )})${conditional.length ? ` plus ${String(conditional.length)} conditional (${conditional.join(', ')})` : ''}${plan.length > 1 && s.unconditional < 7 ? '; under 7, so this color is a splash' : ''}.`;
}

function planFor(pool: readonly AdvisorCard[], plan: readonly Color[], model: AdvisorModel): DeckPlan {
  const spellsInColors = pool
    .filter((c) => !isLand(c) && requirement(c.manaCost, plan) !== null)
    .sort(
      (a, b) =>
        profileOf(model, b).quality - profileOf(model, a).quality ||
        a.manaValue - b.manaValue ||
        a.physicalId.localeCompare(b.physicalId),
    );
  const accelerators = spellsInColors.filter((c) => profileOf(model, c).tags.includes('accelerator')).length;
  const landCount = BASE_LANDS - (accelerators >= 4 ? 1 : 0);
  const spells = spellsInColors.slice(0, DECK_SIZE - landCount);
  const lands = pool
    .filter((c) => isLand(c) && landReach(c, plan).some((color) => plan.includes(color)))
    .sort(
      (a, b) =>
        landReach(b, plan).filter((c) => plan.includes(c)).length -
          landReach(a, plan).filter((c) => plan.includes(c)).length ||
        a.physicalId.localeCompare(b.physicalId),
    )
    .slice(0, landCount);
  const basics = allocateBasics(spells, plan, lands, landCount - lands.length);
  const accelIds = new Set(
    spells.filter((c) => profileOf(model, c).tags.includes('accelerator')).map((c) => c.physicalId),
  );
  const manaSources = [...landSources(lands, basics), ...spellSources(spells, accelIds)];
  const sources = plan.map((color): ColorSources => {
    const hits = manaSources.filter((s) => s.colors.includes(color));
    const firm = hits.filter((s) => s.condition === null);
    return {
      color,
      basics: basics[color],
      unconditional: basics[color] + firm.length,
      conditional: hits.length - firm.length,
      cards: firm.map((s) => s.physicalId),
      conditionalCards: hits.filter((s) => s.condition !== null).map((s) => s.physicalId),
    };
  });
  const count = (c: Color): number => sources.find((s) => s.color === c)?.unconditional ?? 0;
  const castability = spells.map((card) => {
    const needs = requirement(card.manaCost, plan, count) ?? {};
    return {
      physicalId: card.physicalId,
      name: card.correctedName,
      needs,
      onCurve: onCurve(card, needs, landCount, count),
    };
  });
  const deck = [...spells, ...lands];
  const conflicts = findConflicts(deck, model);
  const companions = companionChecks(pool, deck, DECK_SIZE, model);
  const openSlots = DECK_SIZE - landCount - spells.length;
  const names = new Map(pool.map((c) => [c.physicalId, c.correctedName]));
  const weak = castability.filter((c) => c.onCurve < 0.6);
  const reasons: Reason[] = [
    ...sources.map((s) =>
      reason('colored-sources', sourceText(s, plan, names), [...s.cards, ...s.conditionalCards], 'neutral'),
    ),
    ...manaSources
      .filter((s) => s.via.length)
      .map((s) =>
        reason(
          'fetch-reach',
          `${s.name} can find ${s.via.join(', ')} in this deck.`,
          [s.physicalId],
          'neutral',
        ),
      ),
    ...manaSources
      .filter((s) => s.condition !== null)
      .map((s) =>
        reason(
          'conditional-mana',
          `${s.name} ${s.condition}; not counted as a firm source.`,
          [s.physicalId],
          'neutral',
        ),
      ),
    ...faceReasons(spells, plan),
    ...(weak.length
      ? [
          reason(
            'hard-to-cast',
            `Below 60% to cast on curve: ${weak.map((c) => `${c.name} (${String(Math.round(c.onCurve * 100))}%)`).join(', ')}.`,
            weak.map((c) => c.physicalId),
            'negative',
          ),
        ]
      : []),
    ...(openSlots > 0
      ? [
          reason(
            'open-slots',
            `${String(openSlots)} nonland slots still open in these colors.`,
            [],
            'negative',
          ),
        ]
      : []),
    ...conflicts,
    ...companions.map((c) => c.reason),
  ];
  const value =
    castability.reduce((sum, c, i) => sum + profileOf(model, spells[i]!).quality * c.onCurve, 0) -
    conflicts.length * 2 -
    openSlots * 0.5;
  return {
    colors: plan,
    landCount,
    spells,
    lands,
    basics,
    openSlots,
    sources,
    manaSources,
    castability,
    companions,
    reasons,
    value,
  };
}

/** The best candidate decks across one-, two- and three-color plans the pool can support. */
export function planDecks(
  input: readonly AdvisorCard[],
  model: AdvisorModel,
  limit = 3,
): readonly DeckPlan[] {
  const pool = input.map(frontCard);
  const used = new Set(pool.flatMap((c) => c.colors));
  return COLOR_PLANS.filter((plan) => plan.every((c) => used.has(c)))
    .map((plan) => planFor(pool, plan, model))
    .sort((a, b) => b.value - a.value || a.colors.join('').localeCompare(b.colors.join('')))
    .slice(0, limit);
}
