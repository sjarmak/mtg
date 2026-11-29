/** Static, explainable metadata used by the draft advisor. */

export type CardRole =
  | 'build-around'
  | 'payoff'
  | 'enabler'
  | 'core'
  | 'support/glue'
  | 'interaction'
  | 'threat'
  | 'finisher'
  | 'fixing'
  | 'accelerator'
  | 'card-advantage'
  | 'removal'
  | 'land';

export interface ArchetypeNeed {
  readonly tag: string;
  readonly label: string;
  readonly min: number;
  readonly critical: boolean;
}

export interface ArchetypeAssessment {
  readonly archetype: string;
  /** 1 = incidental, 2 = useful, 3 = central to this lane. */
  readonly strength: 1 | 2 | 3;
  readonly roles: readonly string[];
  /** How informative seeing this card is as evidence that the lane is open. */
  readonly signal: number;
}

export interface CardProfile {
  readonly name: string;
  readonly quality: number;
  readonly flexibility: number;
  readonly neutral: boolean;
  readonly roles: readonly string[];
  readonly tags: readonly string[];
  /** Color letters or fixing capabilities (for example ['W', 'U']). */
  readonly fixing: readonly string[];
  /** Drafted single-color sources, distinct from multicolor flexibility. */
  readonly sources?: readonly string[];
  readonly archetypes: readonly ArchetypeAssessment[];
}

export interface Archetype {
  readonly id: string;
  readonly name: string;
  readonly colors: readonly string[];
  readonly description: string;
  readonly needs: readonly ArchetypeNeed[];
  readonly packages: readonly string[];
  readonly fixingRequired: number;
  readonly roles: readonly string[];
  readonly finishers: readonly string[];
  readonly pitfalls: readonly string[];
}

/** Two of your own cards that work against each other: a tagged hazard harms tagged victims. */
export interface ConflictRecipe {
  readonly id: string;
  readonly name: string;
  readonly kind: 'entry-replacement' | 'graveyard-hate' | 'symmetric-restriction';
  readonly hazard: string;
  /** A card with any of these tags is harmed, unless it also carries an `exceptVictims` tag. */
  readonly victims: readonly string[];
  readonly exceptVictims?: readonly string[];
  /** Victims needed before the conflict is worth reporting. */
  readonly threshold: number;
  readonly description: string;
  /** One real hazard and one real victim from the cube, checked by validation. */
  readonly examples: readonly [string, string];
}

/** A companion's deck-building condition, evaluated from structural facts only. */
export interface CompanionRestriction {
  readonly companion: string;
  readonly rule: 'odd-mana-value' | 'twenty-extra-cards';
  readonly description: string;
}

export interface SynergyPackage {
  /** Recipes sharing a group are alternatives, not cumulative requirements. */
  readonly alternativeGroup?: string;
  readonly id: string;
  readonly name: string;
  readonly archetypes: readonly string[];
  readonly needs: readonly ArchetypeNeed[];
  readonly description: string;
  readonly examples: readonly string[];
}
