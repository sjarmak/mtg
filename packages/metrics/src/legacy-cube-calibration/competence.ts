import { LEGACY_CUBE_ADVISOR_MODEL } from '@mtg/draft-export';
import type { PrintedCardCatalogEntry } from '@mtg/printed-card';

export interface BotCompetenceEvidence {
  readonly interaction: string;
  /** Exact implementation + configuration + binary digest, not a marketing name. */
  readonly bot: string;
  readonly status: 'passed' | 'failed' | 'unproven';
  readonly artifact: string;
  readonly seeds: readonly string[];
  /** Cards exercised together by this probe, not all cards in the interaction family. */
  readonly coverage?: readonly string[];
}

/** Trigger on the distinctive piece, not on generic ETBs, spells, or creatures. */
const PACKAGE_TRIGGERS: Readonly<Record<string, readonly string[]>> = {
  reanimate: ['reanimation'],
  'cheat-threat': ['cheat'],
  'blink-etb': ['blink'],
  'artifact-engine': ['artifact-payoff'],
  'spells-density': ['spells-payoff'],
  'sacrifice-loop': ['sacrifice-outlet', 'sacrifice-payoff'],
  // The ramp itself is the distinctive piece; the big threats it casts are ordinary deck contents.
  'mana-ramp': ['accelerator'],
  'graveyard-value': ['graveyard-payoff'],
  'tokens-wide': ['go-wide-payoff'],
  'opposition-tokens': ['tap-payoff'],
  equipment: ['equipment'],
  'natural-order': ['natural-order'],
  'creature-toolbox': ['creature-density-payoff'],
  'twin-combo': ['twin-copy'],
  'kiki-combo': ['kiki-copy'],
  'land-recursion': ['land-recursion'],
  'upheaval-mana': ['mana-reset'],
  'lark-value': ['lark'],
  'gifts-rites': ['gifts'],
  'cobra-fetch': ['landfall-mana'],
};

/**
 * Cards that carry a trigger tag but belong to another plan. Craterhoof finishes a
 * Natural Order or ramp deck and Garruk Wildspeaker is ramp first, so neither makes
 * a deck a go-wide deck; the fundamentals probe carries them there.
 */
const NOT_DISTINCTIVE: Readonly<Record<string, readonly string[]>> = {
  'tokens-wide': ['Craterhoof Behemoth', 'Garruk Wildspeaker'],
};

function distinctiveFor(id: string, profile: { readonly name: string; readonly tags: readonly string[] }) {
  return (
    (PACKAGE_TRIGGERS[id] ?? []).some((tag) => profile.tags.includes(tag)) &&
    !(NOT_DISTINCTIVE[id] ?? []).includes(profile.name)
  );
}

export function competenceForDeck(
  cards: readonly PrintedCardCatalogEntry[],
  evidence: readonly BotCompetenceEvidence[],
  bot: string,
) {
  const profiles = cards.map((card) => {
    const profile = LEGACY_CUBE_ADVISOR_MODEL.profilesByName?.get(card.correctedName);
    if (!profile) throw new Error(`Missing competence metadata for ${card.correctedName}`);
    return profile;
  });
  for (const recipe of LEGACY_CUBE_ADVISOR_MODEL.packages) {
    if (!PACKAGE_TRIGGERS[recipe.id]) throw new Error(`Missing competence gate for ${recipe.id}`);
  }
  const required = [
    'fundamentals',
    ...Object.keys(PACKAGE_TRIGGERS).filter((id) => profiles.some((p) => distinctiveFor(id, p))),
  ];
  const checks = required.map((id) => {
    const reports = evidence.filter((e) => e.interaction === id && e.bot === bot);
    // Only the distinctive pieces that put the package in the deck need a probe naming them;
    // fodder, generic mana and other support roles are carried by the fundamentals probe.
    const relevant = profiles.filter((p) => distinctiveFor(id, p)).map((p) => p.name);
    const invalid =
      reports.length === 0 ||
      reports.some(
        (e) =>
          e.status !== 'passed' || !e.artifact.trim() || new Set(e.seeds.filter((s) => s.trim())).size < 2,
      );
    // Do not manufacture a tested combination by unioning unrelated fixtures.
    const covered =
      id === 'fundamentals' ||
      reports.some((e) => relevant.length > 0 && relevant.every((name) => e.coverage?.includes(name)));
    return { interaction: id, cards: relevant, missing: invalid || !covered };
  });
  const missing = checks.filter((c) => c.missing).map((c) => c.interaction);
  const uncovered = checks.filter((c) => c.missing).map(({ interaction, cards }) => ({ interaction, cards }));
  return { required, missing, uncovered, eligible: missing.length === 0 };
}
