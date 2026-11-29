/** Your own cards working against each other, and companion deck conditions. Authored, not parsed. */
import type { AdvisorModel, Reason } from './evidence';
import { profileOf } from './evidence';
import type { AdvisorCard } from './state';
import type { CompanionRestriction, ConflictRecipe } from './types';

export const CONFLICT_RECIPES: readonly ConflictRecipe[] = [
  {
    id: 'containment-priest',
    name: 'Entry replacement against your own creatures',
    kind: 'entry-replacement',
    hazard: 'entry-hate',
    victims: ['noncast-entry'],
    threshold: 1,
    description:
      'Containment Priest exiles every nontoken creature that enters without being cast, including your own reanimated, cheated, blinked or tutored-in creatures.',
    examples: ['Containment Priest', 'Reanimate'],
  },
  {
    id: 'relic-graveyard',
    name: 'Graveyard hate against your own graveyard',
    kind: 'graveyard-hate',
    hazard: 'graveyard-hate',
    victims: ['reanimation', 'graveyard-payoff', 'land-recursion', 'gifts'],
    threshold: 2,
    description:
      'Relic of Progenitus can exile all graveyards, yours included; a deck that wins from its graveyard should keep it for sideboarding or use only the targeted mode.',
    examples: ['Relic of Progenitus', 'Bloodghast'],
  },
  {
    id: 'vortex-lifegain',
    name: 'Symmetric life-gain lock',
    kind: 'symmetric-restriction',
    hazard: 'lifegain-lock',
    victims: ['lifegain'],
    threshold: 2,
    description: "Sulfuric Vortex stops your own life gain as well as the opponent's.",
    examples: ['Sulfuric Vortex', 'Kitchen Finks'],
  },
  {
    id: 'thalia-spells',
    name: 'Symmetric noncreature tax',
    kind: 'symmetric-restriction',
    hazard: 'noncreature-tax',
    victims: ['cheap-spell'],
    exceptVictims: ['creature'],
    threshold: 6,
    description:
      'Thalia taxes every noncreature spell, yours included; a cheap-spell density deck pays that tax on most of its turns.',
    examples: ['Thalia, Guardian of Thraben', 'Ponder'],
  },
];

export const COMPANION_RESTRICTIONS: readonly CompanionRestriction[] = [
  {
    companion: 'Obosh, the Preypiercer',
    rule: 'odd-mana-value',
    description: 'As a companion, every nonland card in the starting deck must have an odd mana value.',
  },
  {
    companion: 'Yorion, Sky Nomad',
    rule: 'twenty-extra-cards',
    description:
      'As a companion, the starting deck needs twenty cards over the minimum: 60 in a 40-card draft deck. Play it in the main deck instead.',
  },
];

const tagged = (card: AdvisorCard, model: AdvisorModel, tags: readonly string[]): boolean =>
  profileOf(model, card).tags.some((t) => tags.includes(t));

export function isVictim(card: AdvisorCard, model: AdvisorModel, recipe: ConflictRecipe): boolean {
  return (
    tagged(card, model, recipe.victims) &&
    !tagged(card, model, recipe.exceptVictims ?? []) &&
    !tagged(card, model, [recipe.hazard])
  );
}

/** Every recipe whose hazard and enough victims are both among `cards`. */
export function findConflicts(cards: readonly AdvisorCard[], model: AdvisorModel): readonly Reason[] {
  return (model.conflicts ?? []).flatMap((recipe) => {
    const hazards = cards.filter((c) => tagged(c, model, [recipe.hazard]));
    const victims = cards.filter((c) => isVictim(c, model, recipe));
    if (hazards.length === 0 || victims.length < recipe.threshold) return [];
    return [
      {
        code: 'conflict',
        text: `${recipe.name}: ${hazards.map((c) => c.name).join(', ')} works against ${victims
          .map((c) => c.name)
          .join(', ')}. ${recipe.description}`,
        cards: [...hazards, ...victims].map((c) => c.physicalId),
        polarity: 'negative' as const,
        conflict: recipe.id,
      },
    ];
  });
}

/** Conflicts this card would add to the pool, not ones the pool already has. */
export function conflictsAdded(
  card: AdvisorCard,
  pool: readonly AdvisorCard[],
  model: AdvisorModel,
): readonly Reason[] {
  const before = new Set(findConflicts(pool, model).map((r) => r.conflict));
  return findConflicts([...pool, card], model).filter(
    (r) => !before.has(r.conflict) && r.cards.includes(card.physicalId),
  );
}

export interface CompanionCheck {
  readonly companion: string;
  readonly physicalId: string;
  readonly legal: boolean;
  readonly offenders: readonly string[];
  readonly reason: Reason;
}

/** Check each drafted companion against a candidate starting deck (the companion itself excluded). */
export function companionChecks(
  pool: readonly AdvisorCard[],
  deck: readonly AdvisorCard[],
  deckSize: number,
  model: AdvisorModel,
): readonly CompanionCheck[] {
  return (model.companions ?? []).flatMap((restriction) => {
    const companion = pool.find((c) => c.correctedName === restriction.companion);
    if (companion === undefined) return [];
    const others = deck.filter((c) => c.physicalId !== companion.physicalId);
    const offenders =
      restriction.rule === 'odd-mana-value'
        ? others.filter((c) => !c.typeLine.includes('Land') && c.manaValue % 2 === 0)
        : others;
    const legal = restriction.rule === 'odd-mana-value' ? offenders.length === 0 : deckSize >= 60;
    const detail =
      restriction.rule === 'odd-mana-value'
        ? legal
          ? 'every nonland card has an odd mana value, so it can be your companion.'
          : `${String(offenders.length)} nonland cards have even mana values (${offenders
              .slice(0, 4)
              .map((c) => c.name)
              .join(', ')}${offenders.length > 4 ? ', …' : ''}).`
        : legal
          ? 'the deck is large enough.'
          : `this plan is ${String(deckSize)} cards, not 60.`;
    return [
      {
        companion: restriction.companion,
        physicalId: companion.physicalId,
        legal,
        offenders: restriction.rule === 'odd-mana-value' ? offenders.map((c) => c.physicalId) : [],
        reason: {
          code: legal ? 'companion-legal' : 'companion-restriction',
          text: `${companion.name} as companion: ${detail} ${restriction.description}`,
          cards: [companion.physicalId, ...offenders.map((c) => c.physicalId)],
          polarity: legal ? 'positive' : 'negative',
        },
      },
    ];
  });
}
