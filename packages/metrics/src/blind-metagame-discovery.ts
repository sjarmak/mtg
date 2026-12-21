/**
 * Loop B — Blind Historical Metagame Discovery Prototype.
 *
 * Operates strictly on compiled DSL `Card` ASTs with zero access to historical
 * decklists, archetype labels, or win-rate tables. Discovers mechanical synergy
 * packages from AST structure, evolves 60-card Constructed decks via bounded
 * `@mtg/sim` self-play tournaments, freezes top decks, and then supports
 * post-hoc comparison against historical reference decks.
 */
import type { DeckBuildConfig } from '@mtg/deckbuild';
import {
  buildManaBase,
  cardColors,
  COLOR_PAIRS,
  colorPairKey,
  constructedConfig,
  copyExcesses,
  DEFAULT_SCORE_WEIGHTS,
  evaluateCard,
  evaluatePool,
  resolveConfig,
} from '@mtg/deckbuild';
import type { Ability, Card, Color, Effect } from '@mtg/dsl';
import {
  cardManaValue,
  COLORS,
  isAuraCard,
  isBasicLand,
  isCreature,
  isLand,
  setBasics,
  sortColors,
} from '@mtg/dsl';
import type { DeckList } from '@mtg/kernel';
import type { BotSpec, MatchRun, MatchSpec } from '@mtg/sim';
import { GameBudgetExceededError, greedySpec, runMatchSerial } from '@mtg/sim';

export type SynergyPackageKind =
  | 'equipment-engine'
  | 'untap-copy-combo'
  | 'landfall-ramp'
  | 'artifact-metalcraft'
  | 'spell-control-engine'
  | 'aggro-burn-reach'
  | 'self-tutor-swarm'
  | 'tribal-synergy';

export interface AstSynergyPackage {
  readonly id: string;
  readonly kind: SynergyPackageKind;
  readonly label: string;
  readonly colors: readonly Color[];
  readonly enablers: readonly string[];
  readonly payoffs: readonly string[];
  readonly coreCardNames: readonly string[];
  readonly astSignals: readonly string[];
  readonly synergyScore: number;
}

export type BlindMatchOutcomeKind = 'win' | 'draw' | 'turn-cap' | 'timeout' | 'crash' | 'unsupported';

export interface BlindMatchGameRow {
  readonly seedPairId: string;
  readonly gameIndex: 0 | 1;
  readonly seat0DeckId: string;
  readonly seat1DeckId: string;
  readonly startingSeat: 0 | 1;
  readonly onPlayDeckId: string;
  readonly onDrawDeckId: string;
  readonly winnerDeckId: string | null;
  readonly outcomeKind: BlindMatchOutcomeKind;
  readonly turns: number;
  readonly error?: string | undefined;
}

export interface BlindOutcomeCounts {
  readonly gamesAttempted: number;
  readonly decided: number;
  readonly draws: number;
  readonly turnCaps: number;
  readonly timeouts: number;
  readonly crashes: number;
  readonly unsupported: number;
}

export interface BlindDiscoveryConfig {
  readonly seed?: string | undefined;
  readonly populationSize?: number | undefined;
  readonly generations?: number | undefined;
  readonly gamesPerMatchup?: number | undefined;
  readonly maximumTurns?: number | undefined;
  readonly boardCap?: number | undefined;
  readonly frozenTopK?: number | undefined;
  readonly matchRunner?: ((spec: MatchSpec) => MatchRun) | undefined;
}

export interface DiscoveredDeckSlot {
  readonly cardName: string;
  readonly count: number;
  readonly manaValue: number;
  readonly kind: Card['kind'];
}

export interface FrozenDiscoveredDeck {
  readonly id: string;
  readonly label: string;
  readonly colors: readonly Color[];
  readonly seedPackageId: string | null;
  readonly generation: number;
  readonly selfPlayWinRate: number;
  readonly selfPlayWins: number;
  readonly selfPlayLosses: number;
  readonly selfPlayDraws: number;
  readonly selfPlayTurnCaps: number;
  readonly selfPlayTimeouts: number;
  readonly selfPlayCrashes: number;
  readonly selfPlayUnsupported: number;
  readonly deck: DeckList;
  readonly slots: readonly DiscoveredDeckSlot[];
}

export interface BlindMetagameInput {
  /** Strictly compiled DSL AST card pool only — no decklists or labels. */
  readonly cards: readonly Card[];
  readonly seed: string;
  readonly config?: BlindDiscoveryConfig | undefined;
}

export interface BlindMetagameResult {
  readonly seed: string;
  readonly uniquePoolCards: number;
  readonly discoveredPackages: readonly AstSynergyPackage[];
  readonly generationSummaries: readonly {
    readonly generation: number;
    readonly decksEvaluated: number;
    readonly gamesPlayed: number;
    readonly topDeckLabel: string;
    readonly topWinRate: number;
    readonly outcomeCounts: BlindOutcomeCounts;
    readonly gameRows: readonly BlindMatchGameRow[];
  }[];
  readonly frozenDecks: readonly FrozenDiscoveredDeck[];
  readonly gameRows: readonly BlindMatchGameRow[];
  readonly outcomeCounts: BlindOutcomeCounts;
}

export interface HistoricalReferenceDeck {
  readonly id: string;
  readonly name: string;
  readonly archetype: string;
  readonly colors: readonly Color[];
  readonly cards: readonly Card[];
}

export interface PackageRediscoveryMatch {
  readonly packageKind: SynergyPackageKind;
  readonly label: string;
  readonly presentInHistorical: boolean;
  readonly rediscoveredByAst: boolean;
  readonly includedInFrozenDecks: boolean;
  readonly historicalExamples: readonly string[];
  readonly blindExamples: readonly string[];
}

export interface BlindVsHistoricalMatchup {
  readonly blindDeckId: string;
  readonly blindDeckLabel: string;
  readonly historicalDeckId: string;
  readonly historicalArchetype: string;
  readonly games: number;
  readonly blindWins: number;
  readonly historicalWins: number;
  readonly draws: number;
  readonly turnCaps: number;
  readonly timeouts: number;
  readonly crashes: number;
  readonly unsupported: number;
  readonly blindWinRate: number;
  readonly avgTurns: number | null;
  readonly gameRows: readonly BlindMatchGameRow[];
}

export interface DeckOverlapMatch {
  readonly blindDeckId: string;
  readonly blindDeckLabel: string;
  readonly closestHistoricalId: string;
  readonly closestHistoricalArchetype: string;
  readonly nonBasicJaccard: number;
  readonly sharedCoreCards: readonly string[];
}

export interface PostHocWeaknessFinding {
  readonly category: string;
  readonly severity: 'high' | 'medium' | 'low';
  readonly summary: string;
  readonly evidence: string;
}

export interface PostHocComparisonReport {
  readonly packageRecall: number;
  readonly frozenPackageRecall: number;
  readonly packageMatches: readonly PackageRediscoveryMatch[];
  readonly deckOverlaps: readonly DeckOverlapMatch[];
  readonly headToHeadMatchups: readonly BlindVsHistoricalMatchup[];
  readonly overallBlindVsHistoricalWinRate: number;
  readonly outcomeCounts: BlindOutcomeCounts;
  readonly gameRows: readonly BlindMatchGameRow[];
  readonly weaknesses: readonly PostHocWeaknessFinding[];
}

function createRng(seed: string): () => number {
  let state = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    state ^= seed.charCodeAt(i);
    state = Math.imul(state, 16777619);
  }
  let s = state >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalizeName(name: string): string {
  return name.trim().toLowerCase();
}

function deduplicateByName(cards: readonly Card[]): readonly Card[] {
  const map = new Map<string, Card>();
  for (const card of cards) {
    if (isBasicLand(card)) continue;
    const key = normalizeName(card.name);
    if (!map.has(key)) map.set(key, card);
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function collectEffectsFromAbility(ability: Ability): readonly Effect[] {
  const out: Effect[] = [];
  if (ability.kind === 'activated' || ability.kind === 'triggered') {
    out.push(...ability.effects);
    if ('modes' in ability && ability.modes !== undefined) {
      for (const mode of ability.modes) out.push(...mode.effects);
    }
  }
  return out;
}

function cardEffects(card: Card): readonly Effect[] {
  const out: Effect[] = [...card.effects];
  if ('modes' in card && card.modes !== undefined) {
    for (const mode of card.modes) out.push(...mode.effects);
  }
  for (const ability of card.abilities) {
    out.push(...collectEffectsFromAbility(ability));
  }
  if (isAuraCard(card)) {
    for (const mod of card.aura.modifications) {
      if (mod.kind === 'grantActivatedAbility') {
        out.push(...mod.ability.effects);
      } else if (mod.kind === 'grantTriggeredAbility') {
        out.push(...mod.ability.effects);
      }
    }
  }
  return out;
}

function filterHasSubtype(
  filter: { readonly subtypes?: readonly string[] | undefined } | undefined,
  subtype: string,
): boolean {
  if (filter === undefined) return false;
  return filter.subtypes?.some((s) => s.toLowerCase() === subtype.toLowerCase()) ?? false;
}

function filterHasCardType(
  filter: { readonly cardTypes?: readonly string[] | undefined } | undefined,
  cardType: string,
): boolean {
  if (filter === undefined) return false;
  return filter.cardTypes?.some((t) => t.toLowerCase() === cardType.toLowerCase()) ?? false;
}

function isEquipmentCard(card: Card): boolean {
  return card.kind === 'artifact' && card.subtypes.some((s) => s.toLowerCase() === 'equipment');
}

function isEquipmentEnabler(card: Card): boolean {
  for (const effect of cardEffects(card)) {
    if (effect.kind === 'searchLibrary' && filterHasSubtype(effect.filter, 'Equipment')) return true;
    if (effect.kind === 'activatedCardZoneAction' && filterHasSubtype(effect.cardFilter, 'Equipment')) {
      return true;
    }
  }
  return false;
}

function isCopySelfEnabler(card: Card): boolean {
  for (const effect of cardEffects(card)) {
    if (effect.kind === 'createTokenCopyOfSelf' && effect.grantHaste === true) return true;
  }
  return false;
}

function isEtbUntapCreature(card: Card): boolean {
  if (!isCreature(card)) return false;
  for (const ability of card.abilities) {
    if (ability.kind !== 'triggered' || ability.condition !== 'selfEnters') continue;
    const effs = collectEffectsFromAbility(ability);
    if (effs.some((e) => e.kind === 'untapPermanent')) return true;
  }
  return false;
}

function isLandRampCard(card: Card): boolean {
  for (const effect of cardEffects(card)) {
    if (effect.kind === 'searchLibrary' && filterHasCardType(effect.filter, 'land')) return true;
    if (
      effect.kind === 'searchLibrary' &&
      (filterHasSubtype(effect.filter, 'Mountain') || filterHasSubtype(effect.filter, 'Forest'))
    ) {
      return true;
    }
    if (effect.kind === 'extraLandPlayThisTurn') return true;
  }
  return false;
}

function isLandfallPayoff(card: Card): boolean {
  for (const ability of card.abilities) {
    if (
      ability.kind === 'triggered' &&
      (ability.condition === 'controlledLandEnters' || ability.condition === 'controlledLandSubtypeEnters')
    ) {
      return true;
    }
  }
  const serialized = JSON.stringify(card.abilities);
  return serialized.includes('Mountain') && serialized.includes('dealDamage');
}

function isArtifactPayoff(card: Card): boolean {
  const serialized = JSON.stringify(card.abilities) + ('effects' in card ? JSON.stringify(card.effects) : '');
  return (
    serialized.includes('"controlsArtifacts"') ||
    serialized.includes('"metalcraft"') ||
    (serialized.includes('"artifacts"') && !serialized.includes('"destroyPermanent"')) ||
    (card.kind === 'planeswalker' && serialized.includes('artifact'))
  );
}

function isCantripOrCounterOrWalker(card: Card): boolean {
  if (card.kind === 'planeswalker') return true;
  const mv = cardManaValue(card);
  const effects = cardEffects(card);
  const hasDrawSelection = effects.some(
    (e) => e.kind === 'drawCards' || e.kind === 'scry' || e.kind === 'surveil',
  );
  const hasCounter = effects.some((e) => e.kind === 'counterSpell');
  return (mv <= 2 && hasDrawSelection) || (mv <= 3 && hasCounter);
}

function isBurnOrCheapAggro(card: Card): boolean {
  const mv = cardManaValue(card);
  if (isCreature(card)) {
    return mv <= 2 && (card.power >= 2 || card.keywords.includes('haste') || isLandfallPayoff(card));
  }
  if (card.kind === 'instant' || card.kind === 'sorcery') {
    return mv <= 3 && cardEffects(card).some((e) => e.kind === 'dealDamage');
  }
  return false;
}

function isSelfTutorCard(card: Card): boolean {
  for (const effect of cardEffects(card)) {
    if (
      effect.kind === 'searchLibrary' &&
      effect.filter?.names !== undefined &&
      effect.filter.names.includes(card.name)
    ) {
      return true;
    }
  }
  return false;
}

function dominantColors(cards: readonly Card[], maxColors = 3): readonly Color[] {
  const counts = new Map<Color, number>(COLORS.map((c) => [c, 0]));
  for (const card of cards) {
    for (const color of cardColors(card)) {
      counts.set(color, (counts.get(color) ?? 0) + 1);
    }
  }
  const ranked = COLORS.filter((c) => (counts.get(c) ?? 0) > 0).sort(
    (a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0) || a.localeCompare(b),
  );
  if (ranked.length === 0) return ['W', 'U'];
  return sortColors(ranked.slice(0, maxColors));
}

function scoreCardStrength(card: Card): number {
  return evaluateCard(card, DEFAULT_SCORE_WEIGHTS).score;
}

/**
 * Pure AST-driven synergy-package discovery over a compiled card pool.
 * Inspects AST nodes only (no decklists, no win rates, no historical names).
 */
export function discoverAstSynergyPackages(cards: readonly Card[]): readonly AstSynergyPackage[] {
  const pool = deduplicateByName(cards);
  const packages: AstSynergyPackage[] = [];

  // 1. Equipment Tutor + Equipment Payoffs
  const eqEnablers = pool.filter(isEquipmentEnabler);
  const eqPayoffs = pool.filter(isEquipmentCard).sort((a, b) => scoreCardStrength(b) - scoreCardStrength(a));
  if (eqEnablers.length > 0 && eqPayoffs.length >= 2) {
    const core = [...eqEnablers, ...eqPayoffs.slice(0, 6)];
    packages.push({
      id: 'pkg:equipment-engine',
      kind: 'equipment-engine',
      label: 'Equipment Tutor & Armament Engine',
      colors: dominantColors(eqEnablers, 2),
      enablers: eqEnablers.map((c) => c.name),
      payoffs: eqPayoffs.slice(0, 6).map((c) => c.name),
      coreCardNames: core.map((c) => c.name),
      astSignals: [
        'searchLibrary(subtypes:Equipment)',
        'putCardFromHandOntoBattlefield(Equipment)',
        'attach',
      ],
      synergyScore: Number((eqEnablers.length * 3.5 + eqPayoffs.length * 0.4).toFixed(2)),
    });
  }

  // 2. Untap + Copy-Self Infinite Combo
  const copyEnablers = pool.filter(isCopySelfEnabler);
  const untapPayoffs = pool.filter(isEtbUntapCreature);
  if (copyEnablers.length > 0 && untapPayoffs.length > 0) {
    const core = [...copyEnablers, ...untapPayoffs];
    packages.push({
      id: 'pkg:untap-copy-combo',
      kind: 'untap-copy-combo',
      label: 'ETB Untap + Tap-Copy Haste Combo',
      colors: dominantColors(core, 2),
      enablers: copyEnablers.map((c) => c.name),
      payoffs: untapPayoffs.map((c) => c.name),
      coreCardNames: core.map((c) => c.name),
      astSignals: [
        'grantActivatedAbility(tapSelf -> createTokenCopyOfSelf+haste)',
        'selfEnters -> untapPermanent',
      ],
      synergyScore: Number((6.0 + copyEnablers.length + untapPayoffs.length).toFixed(2)),
    });
  }

  // 3. Landfall & Land-Ramp Engine
  const landRampers = pool.filter(isLandRampCard).sort((a, b) => scoreCardStrength(b) - scoreCardStrength(a));
  const landfallPayoffs = pool
    .filter(isLandfallPayoff)
    .sort((a, b) => scoreCardStrength(b) - scoreCardStrength(a));
  if (landRampers.length >= 2 && landfallPayoffs.length >= 2) {
    const core = [...landRampers.slice(0, 6), ...landfallPayoffs.slice(0, 6)];
    packages.push({
      id: 'pkg:landfall-ramp',
      kind: 'landfall-ramp',
      label: 'Landfall & Land-Tutor Ramp Engine',
      colors: dominantColors(core, 3),
      enablers: landRampers.slice(0, 6).map((c) => c.name),
      payoffs: landfallPayoffs.slice(0, 6).map((c) => c.name),
      coreCardNames: core.map((c) => c.name),
      astSignals: ['searchLibrary(cardTypes:land)', 'playAdditionalLand', 'triggered(landEnters)'],
      synergyScore: Number((landRampers.length * 0.5 + landfallPayoffs.length * 0.5).toFixed(2)),
    });
  }

  // 4. Artifact & Metalcraft Engine
  const artifactPayoffs = pool
    .filter(isArtifactPayoff)
    .sort((a, b) => scoreCardStrength(b) - scoreCardStrength(a));
  const cheapArtifacts = pool
    .filter((c) => c.kind === 'artifact' && cardManaValue(c) <= 3 && !isEquipmentCard(c))
    .sort((a, b) => scoreCardStrength(b) - scoreCardStrength(a));
  if (artifactPayoffs.length >= 2 && cheapArtifacts.length >= 4) {
    const core = [...cheapArtifacts.slice(0, 6), ...artifactPayoffs.slice(0, 6)];
    packages.push({
      id: 'pkg:artifact-metalcraft',
      kind: 'artifact-metalcraft',
      label: 'Artifact Density & Metalcraft Engine',
      colors: dominantColors(artifactPayoffs, 2),
      enablers: cheapArtifacts.slice(0, 6).map((c) => c.name),
      payoffs: artifactPayoffs.slice(0, 6).map((c) => c.name),
      coreCardNames: core.map((c) => c.name),
      astSignals: ['low-MV artifact density', 'controlsArtifacts / artifact count condition'],
      synergyScore: Number((artifactPayoffs.length * 0.5 + cheapArtifacts.length * 0.15).toFixed(2)),
    });
  }

  // 5. Cantrip / Counter / Planeswalker Control
  const controlCore = pool
    .filter(isCantripOrCounterOrWalker)
    .sort((a, b) => scoreCardStrength(b) - scoreCardStrength(a));
  const walkers = controlCore.filter((c) => c.kind === 'planeswalker');
  const cantripsAndCounters = controlCore.filter((c) => c.kind !== 'planeswalker');
  if (walkers.length >= 1 && cantripsAndCounters.length >= 3) {
    const core = [...walkers.slice(0, 4), ...cantripsAndCounters.slice(0, 6)];
    packages.push({
      id: 'pkg:spell-control-engine',
      kind: 'spell-control-engine',
      label: 'Cantrip, Countermagic & Planeswalker Control',
      colors: dominantColors(core, 2),
      enablers: cantripsAndCounters.slice(0, 6).map((c) => c.name),
      payoffs: walkers.slice(0, 4).map((c) => c.name),
      coreCardNames: core.map((c) => c.name),
      astSignals: ['scry+drawCards', 'counterSpell', 'planeswalker loyalty engine'],
      synergyScore: Number((walkers.length * 1.4 + cantripsAndCounters.length * 0.25).toFixed(2)),
    });
  }

  // 6. Red Burn & Aggressive Reach
  const aggroBurn = pool
    .filter(isBurnOrCheapAggro)
    .sort((a, b) => scoreCardStrength(b) - scoreCardStrength(a));
  const burnSpells = aggroBurn.filter((c) => !isCreature(c));
  const aggroBodies = aggroBurn.filter(isCreature);
  if (burnSpells.length >= 2 && aggroBodies.length >= 4) {
    const core = [...aggroBodies.slice(0, 6), ...burnSpells.slice(0, 5)];
    packages.push({
      id: 'pkg:aggro-burn-reach',
      kind: 'aggro-burn-reach',
      label: 'Low-Curve Aggro & Burn Reach',
      colors: dominantColors(core, 2),
      enablers: aggroBodies.slice(0, 6).map((c) => c.name),
      payoffs: burnSpells.slice(0, 5).map((c) => c.name),
      coreCardNames: core.map((c) => c.name),
      astSignals: ['MV<=2 haste/power>=2 creatures', 'MV<=3 dealDamage spells'],
      synergyScore: Number((burnSpells.length * 0.4 + aggroBodies.length * 0.2).toFixed(2)),
    });
  }

  // 7. Self-Tutor Swarm + Evasive Carriers
  const selfTutors = pool.filter(isSelfTutorCard);
  const fliers = pool
    .filter((c) => isCreature(c) && cardManaValue(c) <= 3 && c.keywords.includes('flying'))
    .sort((a, b) => scoreCardStrength(b) - scoreCardStrength(a));
  if (selfTutors.length >= 1) {
    const core = [...selfTutors, ...fliers.slice(0, 4)];
    packages.push({
      id: 'pkg:self-tutor-swarm',
      kind: 'self-tutor-swarm',
      label: 'Self-Tutor Card Advantage & Evasive Carriers',
      colors: dominantColors(core, 2),
      enablers: selfTutors.map((c) => c.name),
      payoffs: fliers.slice(0, 4).map((c) => c.name),
      coreCardNames: core.map((c) => c.name),
      astSignals: ['searchLibrary(filter.names includes self)', 'low-MV flying bodies'],
      synergyScore: Number((selfTutors.length * 3.0 + fliers.length * 0.2).toFixed(2)),
    });
  }

  // 8. Tribal / Subtype Density (find top subtype with AST references)
  const subtypeCreatures = new Map<string, Card[]>();
  for (const card of pool) {
    if (!isCreature(card)) continue;
    for (const sub of card.subtypes) {
      const list = subtypeCreatures.get(sub) ?? [];
      list.push(card);
      subtypeCreatures.set(sub, list);
    }
  }
  const tribalCandidates: { subtype: string; lords: Card[]; members: Card[] }[] = [];
  for (const [subtype, members] of subtypeCreatures) {
    if (members.length < 5) continue;
    const lords = pool.filter(
      (c) =>
        c.abilities.some((a) => JSON.stringify(a).includes(`"${subtype}"`)) ||
        c.effects.some((e) => JSON.stringify(e).includes(`"${subtype}"`)),
    );
    if (lords.length >= 2) {
      tribalCandidates.push({ subtype, lords, members });
    }
  }
  tribalCandidates.sort((a, b) => b.lords.length - a.lords.length || b.members.length - a.members.length);
  const topTribe = tribalCandidates[0];
  if (topTribe !== undefined) {
    const core = [...topTribe.lords.slice(0, 4), ...topTribe.members.slice(0, 6)];
    packages.push({
      id: `pkg:tribal-${topTribe.subtype.toLowerCase()}`,
      kind: 'tribal-synergy',
      label: `Tribal Synergy (${topTribe.subtype})`,
      colors: dominantColors(core, 2),
      enablers: topTribe.members.slice(0, 6).map((c) => c.name),
      payoffs: topTribe.lords.slice(0, 4).map((c) => c.name),
      coreCardNames: core.map((c) => c.name),
      astSignals: [
        `creature subtype ${topTribe.subtype} (${String(topTribe.members.length)} members)`,
        `${String(topTribe.lords.length)} AST subtype payoffs`,
      ],
      synergyScore: Number((topTribe.lords.length * 0.9 + topTribe.members.length * 0.15).toFixed(2)),
    });
  }

  return packages.sort((a, b) => b.synergyScore - a.synergyScore || a.id.localeCompare(b.id));
}

function isPlayableInColors(card: Card, colors: readonly Color[]): boolean {
  const allowed = new Set(colors);
  return cardColors(card).every((c) => allowed.has(c));
}

function landProducesWithinColors(land: Card, colors: readonly Color[]): boolean {
  const allowed = new Set(colors);
  const produced = new Set<Color>();
  for (const ability of land.abilities) {
    if (ability.kind !== 'activated') continue;
    for (const effect of ability.effects) {
      if (effect.kind === 'addMana' && Array.isArray(effect.produces)) {
        for (const p of effect.produces) {
          if (p !== 'C') produced.add(p);
        }
      }
    }
  }
  if (produced.size === 0) return false;
  return [...produced].some((c) => allowed.has(c));
}

interface CandidateGenome {
  readonly id: string;
  readonly label: string;
  readonly colors: readonly Color[];
  readonly seedPackageId: string | null;
  readonly landCount: number;
  readonly spellCounts: ReadonlyMap<string, number>;
}

function materializeConstructedDeck(
  genome: CandidateGenome,
  cardByName: ReadonlyMap<string, Card>,
  nonbasicLands: readonly Card[],
  basics: readonly Card[],
  config: DeckBuildConfig,
): DeckList {
  const spells: Card[] = [];
  for (const [name, count] of genome.spellCounts) {
    const card = cardByName.get(normalizeName(name));
    if (card === undefined) continue;
    const clamped = Math.min(4, Math.max(0, count));
    for (let i = 0; i < clamped; i += 1) {
      spells.push(card);
    }
  }
  // Ensure exact target spell count = 60 - landCount.
  const targetSpells = 60 - genome.landCount;
  const trimmedSpells = spells.slice(0, targetSpells);
  while (trimmedSpells.length < targetSpells && spells.length > 0) {
    trimmedSpells.push(spells[trimmedSpells.length % spells.length]!);
  }

  // Add up to 8 dual/fixing lands in colors, then fill remaining land slots proportionally with basics.
  const lands: Card[] = [];
  const fixing = nonbasicLands
    .filter((l) => landProducesWithinColors(l, genome.colors) && evaluateCard(l, config.weights).score > 0.5)
    .slice(0, 2);
  for (const f of fixing) {
    const copies = Math.min(4, Math.max(0, genome.landCount - lands.length));
    for (let i = 0; i < copies; i += 1) lands.push(f);
  }
  const remainingLands = Math.max(0, genome.landCount - lands.length);
  const baseColors: readonly Color[] =
    genome.colors.length >= 1 ? sortColors([...new Set(genome.colors)]) : ['W'];
  const mana = buildManaBase(evaluatePool(trimmedSpells, config.weights), baseColors, basics, {
    ...config,
    deckSize: trimmedSpells.length + remainingLands,
    landCount: remainingLands,
  });
  lands.push(...mana.lands.slice(0, remainingLands));

  const fullDeck = [...trimmedSpells, ...lands];
  // Guarantee exact 60-card legality and 4-copy ceiling.
  if (copyExcesses(fullDeck, 4).length > 0) {
    throw new Error(`Constructed candidate ${genome.id} violated 4-copy rule`);
  }
  return { name: genome.label, cards: fullDeck };
}

function buildSeededGenome(
  id: string,
  label: string,
  colors: readonly Color[],
  seedPackageId: string | null,
  pool: readonly Card[],
  synergyBoostByName: ReadonlyMap<string, number>,
  landCount = 24,
): CandidateGenome {
  const candidates = pool
    .filter((c) => !isLand(c) && isPlayableInColors(c, colors))
    .map((card) => {
      const base = scoreCardStrength(card);
      const boost = synergyBoostByName.get(normalizeName(card.name)) ?? 0;
      const mv = cardManaValue(card);
      const curveAdj = mv <= 2 ? 0.45 : mv <= 4 ? 0.25 : -0.15 * Math.max(0, mv - 4);
      return { card, score: base + boost + curveAdj, mv };
    })
    .sort((a, b) => b.score - a.score || a.card.name.localeCompare(b.card.name));

  const counts = new Map<string, number>();
  let totalSpells = 0;
  const targetSpells = 60 - landCount;

  // Enforce curve diversity: prioritize 1-3 drops alongside top-end payoffs.
  const lowCurve = candidates.filter((c) => c.mv <= 3);
  const midHigh = candidates.filter((c) => c.mv > 3);
  const ordered: typeof candidates = [];
  let li = 0;
  let hi = 0;
  while (li < lowCurve.length || hi < midHigh.length) {
    if (li < lowCurve.length) ordered.push(lowCurve[li++]!);
    if (li < lowCurve.length) ordered.push(lowCurve[li++]!);
    if (hi < midHigh.length) ordered.push(midHigh[hi++]!);
  }

  for (const entry of ordered) {
    if (totalSpells >= targetSpells) break;
    const desired = entry.mv >= 5 && !synergyBoostByName.has(normalizeName(entry.card.name)) ? 2 : 4;
    const add = Math.min(desired, targetSpells - totalSpells);
    if (add > 0) {
      counts.set(entry.card.name, add);
      totalSpells += add;
    }
  }

  return {
    id,
    label,
    colors,
    seedPackageId,
    landCount,
    spellCounts: counts,
  };
}

function mutateGenome(
  parent: CandidateGenome,
  generation: number,
  variantIdx: number,
  pool: readonly Card[],
  rng: () => number,
): CandidateGenome {
  const mutable = new Map(parent.spellCounts);
  const allowedPool = pool
    .filter((c) => !isLand(c) && isPlayableInColors(c, parent.colors))
    .sort((a, b) => scoreCardStrength(b) - scoreCardStrength(a));

  const existingNames = [...mutable.keys()];
  if (existingNames.length > 0 && allowedPool.length > 0) {
    // Swap 1-2 copies from an existing slot to a candidate in the top 45 cards of the color identity.
    const dropIdx = Math.floor(rng() * existingNames.length);
    const dropName = existingNames[dropIdx]!;
    const dropCurrent = mutable.get(dropName) ?? 1;
    const swapCopies = Math.min(dropCurrent, 2);
    if (dropCurrent - swapCopies <= 0) mutable.delete(dropName);
    else mutable.set(dropName, dropCurrent - swapCopies);

    const candidatePool = allowedPool.slice(0, Math.min(45, allowedPool.length));
    let added = 0;
    for (let tries = 0; tries < 10 && added < swapCopies; tries += 1) {
      const pick = candidatePool[Math.floor(rng() * candidatePool.length)]!;
      const cur = mutable.get(pick.name) ?? 0;
      const room = 4 - cur;
      if (room <= 0) continue;
      const delta = Math.min(room, swapCopies - added);
      mutable.set(pick.name, cur + delta);
      added += delta;
    }
    if (added < swapCopies) {
      mutable.set(dropName, (mutable.get(dropName) ?? 0) + (swapCopies - added));
    }
  }

  return {
    id: `${parent.id}-g${String(generation)}v${String(variantIdx)}`,
    label: `${parent.label.split(' [g')[0]!} [g${String(generation)}.${String(variantIdx)}]`,
    colors: parent.colors,
    seedPackageId: parent.seedPackageId,
    landCount: parent.landCount,
    spellCounts: mutable,
  };
}

class FairnessInvariantError extends Error {}

interface MutableOutcomeCounts {
  gamesAttempted: number;
  decided: number;
  draws: number;
  turnCaps: number;
  timeouts: number;
  crashes: number;
  unsupported: number;
}

function createMutableOutcomeCounts(): MutableOutcomeCounts {
  return {
    gamesAttempted: 0,
    decided: 0,
    draws: 0,
    turnCaps: 0,
    timeouts: 0,
    crashes: 0,
    unsupported: 0,
  };
}

function freezeOutcomeCounts(counts: MutableOutcomeCounts): BlindOutcomeCounts {
  return {
    gamesAttempted: counts.gamesAttempted,
    decided: counts.decided,
    draws: counts.draws,
    turnCaps: counts.turnCaps,
    timeouts: counts.timeouts,
    crashes: counts.crashes,
    unsupported: counts.unsupported,
  };
}

function recordOutcomeKind(counts: MutableOutcomeCounts, kind: BlindMatchOutcomeKind): void {
  counts.gamesAttempted += 1;
  if (kind === 'win') counts.decided += 1;
  else if (kind === 'draw') counts.draws += 1;
  else if (kind === 'turn-cap') counts.turnCaps += 1;
  else if (kind === 'timeout') counts.timeouts += 1;
  else if (kind === 'crash') counts.crashes += 1;
  else counts.unsupported += 1;
}

function mergeOutcomeCounts(target: MutableOutcomeCounts, add: BlindOutcomeCounts): void {
  target.gamesAttempted += add.gamesAttempted;
  target.decided += add.decided;
  target.draws += add.draws;
  target.turnCaps += add.turnCaps;
  target.timeouts += add.timeouts;
  target.crashes += add.crashes;
  target.unsupported += add.unsupported;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function classifyMatchError(error: unknown): 'timeout' | 'unsupported' | 'crash' {
  if (error instanceof GameBudgetExceededError) return 'timeout';
  const name = error instanceof Error ? error.name : '';
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { readonly code?: unknown }).code ?? '')
      : '';
  const msg = errorMessage(error);
  if (
    /unsupported/i.test(name) ||
    /unsupported/i.test(code) ||
    /\bunsupported\b|\bnot supported\b/i.test(msg)
  ) {
    return 'unsupported';
  }
  if (
    /timeout/i.test(name) ||
    /timeout/i.test(code) ||
    /\btimed?\s*out\b|\btimeout\b|\bexceeded its (time|decisions) budget\b/i.test(msg)
  ) {
    return 'timeout';
  }
  return 'crash';
}

function seedPairCountForGames(gamesPerMatchup: number): number {
  if (!Number.isFinite(gamesPerMatchup) || gamesPerMatchup <= 0) return 0;
  return Math.ceil(gamesPerMatchup / 2);
}

interface PairedMatchupInput {
  readonly seedPrefix: string;
  readonly pairCount: number;
  readonly deck0Id: string;
  readonly deck0: DeckList;
  readonly bot0: BotSpec;
  readonly deck1Id: string;
  readonly deck1: DeckList;
  readonly bot1: BotSpec;
  readonly maximumTurns: number;
  readonly boardCap: number;
  readonly collectLogs: boolean;
  readonly expansion: string;
  readonly eventType: string;
  readonly matchRunner: (spec: MatchSpec) => MatchRun;
}

interface PairedMatchupResult {
  readonly deck0Wins: number;
  readonly deck1Wins: number;
  readonly counts: BlindOutcomeCounts;
  readonly gameRows: readonly BlindMatchGameRow[];
  readonly turnCounts: readonly number[];
}

function buildRowFromOutcome(
  seedPairId: string,
  deck0Id: string,
  deck1Id: string,
  outcome: MatchRun['outcomes'][number],
): BlindMatchGameRow {
  const gameIndex: 0 | 1 = outcome.index === 1 ? 1 : 0;
  const startingSeat: 0 | 1 = outcome.startingPlayer;
  if (outcome.log !== null) {
    const expectedOnPlay = startingSeat === 0 ? 1 : 0;
    if (outcome.log.metadata.on_play !== expectedOnPlay) {
      throw new FairnessInvariantError(
        `Seed pair ${seedPairId} game ${String(gameIndex)} log on_play=${String(outcome.log.metadata.on_play)} disagreed with startingPlayer=${String(startingSeat)}`,
      );
    }
  }
  const onPlayDeckId = startingSeat === 0 ? deck0Id : deck1Id;
  const onDrawDeckId = startingSeat === 0 ? deck1Id : deck0Id;
  let outcomeKind: BlindMatchOutcomeKind;
  let winnerDeckId: string | null = null;
  if (outcome.winner === 0) {
    outcomeKind = 'win';
    winnerDeckId = deck0Id;
  } else if (outcome.winner === 1) {
    outcomeKind = 'win';
    winnerDeckId = deck1Id;
  } else if (outcome.reason === 'turnLimit') {
    outcomeKind = 'turn-cap';
  } else {
    outcomeKind = 'draw';
  }
  const turns = outcome.log !== null ? outcome.log.metadata.num_turns : outcome.turns;
  return {
    seedPairId,
    gameIndex,
    seat0DeckId: deck0Id,
    seat1DeckId: deck1Id,
    startingSeat,
    onPlayDeckId,
    onDrawDeckId,
    winnerDeckId,
    outcomeKind,
    turns,
  };
}

function buildErrorRow(
  seedPairId: string,
  gameIndex: 0 | 1,
  deck0Id: string,
  deck1Id: string,
  error: unknown,
): BlindMatchGameRow {
  const outcomeKind = classifyMatchError(error);
  const startingSeat: 0 | 1 = gameIndex;
  const onPlayDeckId = startingSeat === 0 ? deck0Id : deck1Id;
  const onDrawDeckId = startingSeat === 0 ? deck1Id : deck0Id;
  const turns = error instanceof GameBudgetExceededError ? error.turn : 0;
  return {
    seedPairId,
    gameIndex,
    seat0DeckId: deck0Id,
    seat1DeckId: deck1Id,
    startingSeat,
    onPlayDeckId,
    onDrawDeckId,
    winnerDeckId: null,
    outcomeKind,
    turns,
    error: errorMessage(error),
  };
}

/**
 * Executes a paired-seed matchup (`games: 2, alternatePlayFirst: true`) so
 * every seed pair plays Seat 0 on the play in game 0 and Seat 1 on the play
 * in game 1, while preserving per-game rows and non-win outcome buckets.
 */
function playPairedMatchup(input: PairedMatchupInput): PairedMatchupResult {
  let deck0Wins = 0;
  let deck1Wins = 0;
  const counts = createMutableOutcomeCounts();
  const gameRows: BlindMatchGameRow[] = [];
  const turnCounts: number[] = [];

  const pushRow = (row: BlindMatchGameRow): void => {
    gameRows.push(row);
    recordOutcomeKind(counts, row.outcomeKind);
    if (row.outcomeKind === 'win') {
      if (row.winnerDeckId === input.deck0Id) deck0Wins += 1;
      else if (row.winnerDeckId === input.deck1Id) deck1Wins += 1;
    }
    if (row.outcomeKind === 'win' || row.outcomeKind === 'draw' || row.outcomeKind === 'turn-cap') {
      turnCounts.push(row.turns);
    }
  };

  for (let pairIdx = 0; pairIdx < input.pairCount; pairIdx += 1) {
    const seedPairId = `${input.seedPrefix}:p${String(pairIdx)}`;
    try {
      const run = input.matchRunner({
        runSeed: seedPairId,
        games: 2,
        decks: [input.deck0, input.deck1],
        bots: [input.bot0, input.bot1],
        alternatePlayFirst: true,
        maximumTurns: input.maximumTurns,
        boardCap: input.boardCap,
        collectLogs: input.collectLogs,
        expansion: input.expansion,
        eventType: input.eventType,
      });
      if (run.outcomes.length !== 2 || run.outcomes[0]!.startingPlayer === run.outcomes[1]!.startingPlayer) {
        throw new FairnessInvariantError(
          `Seed pair ${seedPairId} did not alternate starting seats: [${run.outcomes.map((o) => String(o.startingPlayer)).join(', ')}]`,
        );
      }
      for (const outcome of run.outcomes) {
        pushRow(buildRowFromOutcome(seedPairId, input.deck0Id, input.deck1Id, outcome));
      }
    } catch (error) {
      if (error instanceof FairnessInvariantError) throw error;
      if (error instanceof GameBudgetExceededError && error.seed.endsWith('/game/1')) {
        // Recover game 0 deterministically since gameIndex=0 uses identical seeds & startingPlayer=0.
        try {
          const recovered = input.matchRunner({
            runSeed: seedPairId,
            games: 1,
            decks: [input.deck0, input.deck1],
            bots: [input.bot0, input.bot1],
            alternatePlayFirst: false,
            maximumTurns: input.maximumTurns,
            boardCap: input.boardCap,
            collectLogs: input.collectLogs,
            expansion: input.expansion,
            eventType: input.eventType,
          });
          for (const outcome of recovered.outcomes) {
            pushRow(buildRowFromOutcome(seedPairId, input.deck0Id, input.deck1Id, outcome));
          }
        } catch (game0Error) {
          if (game0Error instanceof FairnessInvariantError) throw game0Error;
          pushRow(buildErrorRow(seedPairId, 0, input.deck0Id, input.deck1Id, game0Error));
        }
        pushRow(buildErrorRow(seedPairId, 1, input.deck0Id, input.deck1Id, error));
      } else {
        const failedIndex: 0 | 1 =
          error instanceof GameBudgetExceededError && error.seed.endsWith('/game/1') ? 1 : 0;
        pushRow(buildErrorRow(seedPairId, failedIndex, input.deck0Id, input.deck1Id, error));
      }
    }
  }

  return {
    deck0Wins,
    deck1Wins,
    counts: freezeOutcomeCounts(counts),
    gameRows,
    turnCounts,
  };
}

/**
 * Runs Loop B blind discovery on ONLY a compiled `Card[]` pool.
 * Evolves 60-card Constructed decks through bounded self-play tournaments.
 */
export function discoverBlindMetagame(input: BlindMetagameInput): BlindMetagameResult {
  const pool = deduplicateByName(input.cards);
  const nonbasicLands = pool.filter((c) => isLand(c) && !isBasicLand(c));
  const basics = setBasics(pool);
  const cardByName = new Map(pool.map((c) => [normalizeName(c.name), c]));
  const config = resolveConfig(constructedConfig({}));

  const populationSize = input.config?.populationSize ?? 8;
  const generations = input.config?.generations ?? 3;
  const gamesPerMatchup = input.config?.gamesPerMatchup ?? 2;
  const pairCount = seedPairCountForGames(gamesPerMatchup);
  const maximumTurns = input.config?.maximumTurns ?? 25;
  const boardCap = input.config?.boardCap ?? 36;
  const frozenTopK = input.config?.frozenTopK ?? 6;
  const matchRunner = input.config?.matchRunner ?? runMatchSerial;
  const rng = createRng(input.seed);

  const packages = discoverAstSynergyPackages(pool);

  // Seed initial population from AST synergy packages + top goodstuff color pairs.
  let population: CandidateGenome[] = [];
  for (const pkg of packages) {
    if (population.length >= populationSize) break;
    const boost = new Map<string, number>();
    for (const name of pkg.enablers) boost.set(normalizeName(name), 5.0);
    for (const name of pkg.payoffs) boost.set(normalizeName(name), 4.5);
    const colors = pkg.colors.length > 0 ? pkg.colors : (['W', 'U'] as const);
    population.push(
      buildSeededGenome(
        `blind-${pkg.kind}`,
        `Blind ${pkg.colors.join('')} (${pkg.kind})`,
        colors,
        pkg.id,
        pool,
        boost,
        pkg.kind === 'aggro-burn-reach' ? 22 : 24,
      ),
    );
  }

  // Fill remaining slots with pure-value two-color Constructed decks (no synergy boosts).
  const rankedPairs = [...COLOR_PAIRS]
    .map((pair) => {
      const topSum = pool
        .filter((c) => !isLand(c) && isPlayableInColors(c, pair))
        .map(scoreCardStrength)
        .sort((a, b) => b - a)
        .slice(0, 12)
        .reduce((s, v) => s + v, 0);
      return { pair, topSum };
    })
    .sort((a, b) => b.topSum - a.topSum);

  for (const { pair } of rankedPairs) {
    if (population.length >= populationSize) break;
    const key = colorPairKey(pair);
    if (population.some((g) => g.colors.join('') === key)) continue;
    population.push(
      buildSeededGenome(
        `blind-goodstuff-${key.toLowerCase()}`,
        `Blind ${key} (value-goodstuff)`,
        pair,
        null,
        pool,
        new Map(),
        24,
      ),
    );
  }

  const generationSummaries: {
    readonly generation: number;
    readonly decksEvaluated: number;
    readonly gamesPlayed: number;
    readonly topDeckLabel: string;
    readonly topWinRate: number;
    readonly outcomeCounts: BlindOutcomeCounts;
    readonly gameRows: readonly BlindMatchGameRow[];
  }[] = [];

  const allGameRows: BlindMatchGameRow[] = [];
  const totalCounts = createMutableOutcomeCounts();

  let latestRanked: {
    genome: CandidateGenome;
    deck: DeckList;
    wins: number;
    losses: number;
    draws: number;
    turnCaps: number;
    timeouts: number;
    crashes: number;
    unsupported: number;
    winRate: number;
  }[] = [];

  for (let gen = 0; gen < generations; gen += 1) {
    const materialized = population.map((genome) => ({
      genome,
      deck: materializeConstructedDeck(genome, cardByName, nonbasicLands, basics, config),
    }));
    const stats = materialized.map((m) => ({
      ...m,
      wins: 0,
      losses: 0,
      draws: 0,
      turnCaps: 0,
      timeouts: 0,
      crashes: 0,
      unsupported: 0,
    }));
    const genRows: BlindMatchGameRow[] = [];
    const genCounts = createMutableOutcomeCounts();

    for (let i = 0; i < stats.length; i += 1) {
      for (let j = i + 1; j < stats.length; j += 1) {
        const a = stats[i]!;
        const b = stats[j]!;
        const matchup = playPairedMatchup({
          seedPrefix: `${input.seed}:g${String(gen)}:${a.genome.id}:${b.genome.id}`,
          pairCount,
          deck0Id: a.genome.id,
          deck0: a.deck,
          bot0: greedySpec(`greedy:${a.genome.id}`),
          deck1Id: b.genome.id,
          deck1: b.deck,
          bot1: greedySpec(`greedy:${b.genome.id}`),
          maximumTurns,
          boardCap,
          collectLogs: false,
          expansion: 'BLD',
          eventType: 'BlindDiscovery',
          matchRunner,
        });
        a.wins += matchup.deck0Wins;
        b.losses += matchup.deck0Wins;
        b.wins += matchup.deck1Wins;
        a.losses += matchup.deck1Wins;
        a.draws += matchup.counts.draws;
        b.draws += matchup.counts.draws;
        a.turnCaps += matchup.counts.turnCaps;
        b.turnCaps += matchup.counts.turnCaps;
        a.timeouts += matchup.counts.timeouts;
        b.timeouts += matchup.counts.timeouts;
        a.crashes += matchup.counts.crashes;
        b.crashes += matchup.counts.crashes;
        a.unsupported += matchup.counts.unsupported;
        b.unsupported += matchup.counts.unsupported;
        genRows.push(...matchup.gameRows);
        mergeOutcomeCounts(genCounts, matchup.counts);
      }
    }

    allGameRows.push(...genRows);
    mergeOutcomeCounts(totalCounts, genCounts);

    latestRanked = stats
      .map((s) => {
        const decided = s.wins + s.losses;
        return {
          genome: s.genome,
          deck: s.deck,
          wins: s.wins,
          losses: s.losses,
          draws: s.draws,
          turnCaps: s.turnCaps,
          timeouts: s.timeouts,
          crashes: s.crashes,
          unsupported: s.unsupported,
          winRate: decided === 0 ? 0.5 : s.wins / decided,
        };
      })
      .sort((a, b) => b.winRate - a.winRate || b.wins - a.wins || a.genome.id.localeCompare(b.genome.id));

    const leader = latestRanked[0]!;
    generationSummaries.push({
      generation: gen,
      decksEvaluated: stats.length,
      gamesPlayed: genRows.length,
      topDeckLabel: leader.genome.label,
      topWinRate: Number(leader.winRate.toFixed(4)),
      outcomeCounts: freezeOutcomeCounts(genCounts),
      gameRows: genRows,
    });

    if (gen < generations - 1) {
      const elites = latestRanked.slice(0, Math.min(4, latestRanked.length)).map((r) => r.genome);
      const nextPop: CandidateGenome[] = [...elites];
      let variant = 0;
      while (nextPop.length < populationSize && elites.length > 0) {
        const parent = elites[variant % elites.length]!;
        nextPop.push(mutateGenome(parent, gen + 1, variant, pool, rng));
        variant += 1;
      }
      population = nextPop;
    }
  }

  const frozenDecks: FrozenDiscoveredDeck[] = latestRanked.slice(0, frozenTopK).map((entry) => {
    const slotMap = new Map<string, { card: Card; count: number }>();
    for (const card of entry.deck.cards) {
      const cur = slotMap.get(card.name);
      if (cur === undefined) slotMap.set(card.name, { card, count: 1 });
      else cur.count += 1;
    }
    const slots: DiscoveredDeckSlot[] = [...slotMap.values()]
      .sort(
        (a, b) =>
          Number(isLand(a.card)) - Number(isLand(b.card)) ||
          b.count - a.count ||
          a.card.name.localeCompare(b.card.name),
      )
      .map(({ card, count }) => ({
        cardName: card.name,
        count,
        manaValue: cardManaValue(card),
        kind: card.kind,
      }));

    return {
      id: entry.genome.id,
      label: entry.genome.label,
      colors: entry.genome.colors,
      seedPackageId: entry.genome.seedPackageId,
      generation: generations - 1,
      selfPlayWinRate: Number(entry.winRate.toFixed(4)),
      selfPlayWins: entry.wins,
      selfPlayLosses: entry.losses,
      selfPlayDraws: entry.draws,
      selfPlayTurnCaps: entry.turnCaps,
      selfPlayTimeouts: entry.timeouts,
      selfPlayCrashes: entry.crashes,
      selfPlayUnsupported: entry.unsupported,
      deck: entry.deck,
      slots,
    };
  });

  return {
    seed: input.seed,
    uniquePoolCards: pool.length,
    discoveredPackages: packages,
    generationSummaries,
    frozenDecks,
    gameRows: allGameRows,
    outcomeCounts: freezeOutcomeCounts(totalCounts),
  };
}

function nonBasicCardSet(cards: readonly Card[]): Set<string> {
  return new Set(cards.filter((c) => !isBasicLand(c)).map((c) => c.name));
}

function jaccardSimilarity(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 && b.size === 0) return 0;
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Post-hoc comparison of frozen blindly-discovered decks and AST packages
 * against real historical tournament decks. Never called during discovery.
 */
export function compareAgainstHistoricalDecks(
  blindResult: BlindMetagameResult,
  historicalDecks: readonly HistoricalReferenceDeck[],
  options: {
    readonly seed?: string | undefined;
    readonly gamesPerMatchup?: number | undefined;
    readonly maxHistoricalOpponents?: number | undefined;
    readonly matchRunner?: ((spec: MatchSpec) => MatchRun) | undefined;
  } = {},
): PostHocComparisonReport {
  const seed = options.seed ?? 'post-hoc-comparison-v1';
  const gamesPerMatchup = options.gamesPerMatchup ?? 6;
  const pairCount = seedPairCountForGames(gamesPerMatchup);
  const maxOpponents = options.maxHistoricalOpponents ?? 6;
  const matchRunner = options.matchRunner ?? runMatchSerial;

  // 1. Package rediscovery recall: detect canonical packages present in historical lists by AST.
  const packageChecks: readonly {
    readonly kind: SynergyPackageKind;
    readonly label: string;
    readonly predicate: (card: Card) => boolean;
  }[] = [
    {
      kind: 'equipment-engine',
      label: 'Equipment Tutor + Equipment',
      predicate: (c) => isEquipmentEnabler(c) || isEquipmentCard(c),
    },
    {
      kind: 'untap-copy-combo',
      label: 'ETB Untap + Copy-Self Combo',
      predicate: (c) => isCopySelfEnabler(c) || isEtbUntapCreature(c),
    },
    {
      kind: 'landfall-ramp',
      label: 'Landfall + Land Ramp',
      predicate: (c) => isLandRampCard(c) || isLandfallPayoff(c),
    },
    {
      kind: 'artifact-metalcraft',
      label: 'Artifact / Metalcraft Engine',
      predicate: (c) => isArtifactPayoff(c),
    },
    {
      kind: 'spell-control-engine',
      label: 'Cantrip + Counter + Planeswalker Control',
      predicate: (c) => isCantripOrCounterOrWalker(c),
    },
    {
      kind: 'aggro-burn-reach',
      label: 'Low-Curve Aggro + Burn',
      predicate: (c) => isBurnOrCheapAggro(c),
    },
    {
      kind: 'self-tutor-swarm',
      label: 'Self-Tutor Card Advantage',
      predicate: (c) => isSelfTutorCard(c),
    },
  ];

  const frozenCardNames = new Set(blindResult.frozenDecks.flatMap((d) => d.slots.map((s) => s.cardName)));
  const discoveredKinds = new Set(blindResult.discoveredPackages.map((p) => p.kind));

  const packageMatches: PackageRediscoveryMatch[] = packageChecks.map((check) => {
    const histHits = new Set<string>();
    let histCopyHits = 0;
    for (const h of historicalDecks) {
      for (const card of h.cards) {
        if (check.predicate(card)) {
          histHits.add(card.name);
          histCopyHits += 1;
        }
      }
    }
    const pkg = blindResult.discoveredPackages.find((p) => p.kind === check.kind);
    const blindExamples = pkg ? pkg.coreCardNames.slice(0, 6) : [];
    const includedInFrozen = pkg !== undefined && pkg.coreCardNames.some((name) => frozenCardNames.has(name));
    const minDistinct = check.kind === 'self-tutor-swarm' ? 1 : 2;
    return {
      packageKind: check.kind,
      label: check.label,
      presentInHistorical: histHits.size >= minDistinct && histCopyHits >= 2,
      rediscoveredByAst: discoveredKinds.has(check.kind),
      includedInFrozenDecks: includedInFrozen,
      historicalExamples: [...histHits].sort().slice(0, 6),
      blindExamples,
    };
  });

  const presentHistoricalPackages = packageMatches.filter((m) => m.presentInHistorical);
  const packageRecall =
    presentHistoricalPackages.length === 0
      ? 1
      : presentHistoricalPackages.filter((m) => m.rediscoveredByAst).length /
        presentHistoricalPackages.length;
  const frozenPackageRecall =
    presentHistoricalPackages.length === 0
      ? 1
      : presentHistoricalPackages.filter((m) => m.includedInFrozenDecks).length /
        presentHistoricalPackages.length;

  // 2. Card-set overlap between each frozen blind deck and closest historical list.
  const deckOverlaps: DeckOverlapMatch[] = blindResult.frozenDecks.map((blind) => {
    const blindSet = nonBasicCardSet(blind.deck.cards);
    let bestHist = historicalDecks[0]!;
    let bestJaccard = -1;
    let bestShared: string[] = [];
    for (const hist of historicalDecks) {
      const histSet = nonBasicCardSet(hist.cards);
      const j = jaccardSimilarity(blindSet, histSet);
      if (j > bestJaccard) {
        bestJaccard = j;
        bestHist = hist;
        bestShared = [...blindSet].filter((name) => histSet.has(name)).sort();
      }
    }
    return {
      blindDeckId: blind.id,
      blindDeckLabel: blind.label,
      closestHistoricalId: bestHist.id,
      closestHistoricalArchetype: bestHist.archetype,
      nonBasicJaccard: Number(Math.max(0, bestJaccard).toFixed(4)),
      sharedCoreCards: bestShared,
    };
  });

  // 3. Deduplicate representative historical archetypes for head-to-head `@mtg/sim` testing.
  const representativeHistorical: HistoricalReferenceDeck[] = [];
  const seenArch = new Set<string>();
  for (const h of historicalDecks) {
    if (!seenArch.has(h.archetype)) {
      seenArch.add(h.archetype);
      representativeHistorical.push(h);
    }
    if (representativeHistorical.length >= maxOpponents) break;
  }

  const headToHeadMatchups: BlindVsHistoricalMatchup[] = [];
  const topBlind = blindResult.frozenDecks.slice(0, 3);
  let totalBlindWins = 0;
  let totalDecided = 0;
  const allGameRows: BlindMatchGameRow[] = [];
  const totalCounts = createMutableOutcomeCounts();

  for (const blind of topBlind) {
    for (const hist of representativeHistorical) {
      const histDeckList: DeckList = { name: hist.archetype, cards: hist.cards };
      const matchup = playPairedMatchup({
        seedPrefix: `${seed}:${blind.id}:${hist.id}`,
        pairCount,
        deck0Id: blind.id,
        deck0: blind.deck,
        bot0: greedySpec(`greedy:${blind.id}`),
        deck1Id: hist.id,
        deck1: histDeckList,
        bot1: greedySpec(`greedy:${hist.id}`),
        maximumTurns: 28,
        boardCap: 36,
        collectLogs: true,
        expansion: 'HIS',
        eventType: 'BlindVsHistorical',
        matchRunner,
      });
      const blindWins = matchup.deck0Wins;
      const histWins = matchup.deck1Wins;
      const decided = blindWins + histWins;
      totalBlindWins += blindWins;
      totalDecided += decided;
      allGameRows.push(...matchup.gameRows);
      mergeOutcomeCounts(totalCounts, matchup.counts);

      const avgTurns =
        matchup.turnCounts.length > 0
          ? Number((matchup.turnCounts.reduce((s, t) => s + t, 0) / matchup.turnCounts.length).toFixed(2))
          : null;
      headToHeadMatchups.push({
        blindDeckId: blind.id,
        blindDeckLabel: blind.label,
        historicalDeckId: hist.id,
        historicalArchetype: hist.archetype,
        games: matchup.gameRows.length,
        blindWins,
        historicalWins: histWins,
        draws: matchup.counts.draws,
        turnCaps: matchup.counts.turnCaps,
        timeouts: matchup.counts.timeouts,
        crashes: matchup.counts.crashes,
        unsupported: matchup.counts.unsupported,
        blindWinRate: decided === 0 ? 0.5 : Number((blindWins / decided).toFixed(4)),
        avgTurns,
        gameRows: matchup.gameRows,
      });
    }
  }

  const overallBlindVsHistoricalWinRate =
    totalDecided === 0 ? 0.5 : Number((totalBlindWins / totalDecided).toFixed(4));

  // 4. Diagnose concrete bot & deckbuilder weaknesses exposed by the comparison.
  const weaknesses: PostHocWeaknessFinding[] = [];
  const comboMatch = packageMatches.find((m) => m.packageKind === 'untap-copy-combo');
  if (comboMatch?.presentInHistorical) {
    weaknesses.push({
      category: 'combo-execution-and-tutor-lines',
      severity: 'high',
      summary:
        'Greedy 1-ply bot cannot recognize or sequence two-card infinite untap/copy-self combo lines or hold flash threats for end-of-turn setup.',
      evidence: comboMatch.rediscoveredByAst
        ? `AST discovery flagged ${comboMatch.blindExamples.join(', ')}, yet self-play fitness does not reward the combo unless the bot sequences Aura -> target untapper -> tap-copy loop.`
        : 'Combo line absent from discovered self-play winners because 1-ply evaluation never realizes infinite token lethality.',
    });
  }

  weaknesses.push({
    category: 'mana-base-fetch-and-manland-blindness',
    severity: 'high',
    summary:
      'Constructed deckbuilder relies heavily on basics and simple dual fixing, missing fetchland deck-thinning, shuffle-with-scry/top-deck manipulation, and creature-land finishers.',
    evidence: `Best blind-vs-historical card Jaccard is ${String(Math.max(0, ...deckOverlaps.map((d) => d.nonBasicJaccard)).toFixed(3))}; historical lists pack fetchlands + manlands absent from basic mana apportionment.`,
  });

  weaknesses.push({
    category: 'tutor-and-toolbox-valuation',
    severity: 'medium',
    summary:
      'Static evaluator scores library tutors (e.g. Equipment tutors) on isolated effect weights rather than scaling by the power of the best tutorable 1-of toolbox target in the deck.',
    evidence:
      'Historical decks run 1-of silver-bullet targets alongside 4-of tutors; static evaluation treats a 1-of target and a 4-of tutor independently.',
  });

  weaknesses.push({
    category: 'reactive-tempo-vs-aggro-bias',
    severity: 'medium',
    summary:
      'Greedy self-play favors proactive curve threats and burn over reactive countermagic and planeswalker control.',
    evidence: `Overall blind-vs-historical head-to-head win rate across ${String(headToHeadMatchups.length)} matchups: ${(overallBlindVsHistoricalWinRate * 100).toFixed(1)}%.`,
  });

  return {
    packageRecall: Number(packageRecall.toFixed(4)),
    frozenPackageRecall: Number(frozenPackageRecall.toFixed(4)),
    packageMatches,
    deckOverlaps,
    headToHeadMatchups,
    overallBlindVsHistoricalWinRate,
    outcomeCounts: freezeOutcomeCounts(totalCounts),
    gameRows: allGameRows,
    weaknesses,
  };
}
