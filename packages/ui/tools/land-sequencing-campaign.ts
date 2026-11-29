/**
 * #326's paired comparison: the greedy bot with and without tapped-land
 * sequencing, on reduced RTR, under #21's paired seat-swapped protocol.
 *
 *   npm run reference:reduced -- --out out/reference --set RTR
 *   npx tsx packages/ui/tools/land-sequencing-campaign.ts --set out/reference/rtr/set.json --out <new-directory>
 *     [--gate-copies 3 --replicas 5 --split holdout|tuning --id text]
 *
 * The two arms differ in `land.sequenceTappedLands` and nothing else, so the
 * plan, its power arithmetic and its verdict are the ones the general native
 * campaign uses (`native-gameplay-plan.ts`, `comparePairedPromotion`). RTR is
 * the format because its guildgates enter tapped and the deckbuilder keeps
 * every one the pool holds (`@mtg/deckbuild`'s `mana-base.ts`); the plan's
 * runtime record names how many each focal deck carries, because a deck without
 * one cannot tell the arms apart and the reader of a verdict needs to know how
 * often the rule could fire.
 *
 * The reduced set lists each guildgate once, so a deck built from it carries at
 * most one, and the first run (`--gate-copies 1`) changed a land pick in 6 of
 * 100 games per arm and no result. So the decks are built from a pool holding
 * `--gate-copies` of each two-color guildgate, the way a sealed pool holds
 * several commons, and the plan's `cardsSha256` is the digest of that pool.
 *
 * The split defaults to `holdout`: nothing here is tuned, so there is no
 * tuning run whose seeds a holdout must avoid, and the learned-model holdout
 * admission does not apply to a configuration flag.
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { botEvidenceSha256 } from '@mtg/bot-evidence';
import { parseCards, printedEntryReplacement, type Card } from '@mtg/dsl';
import type { DeckList, PlayerAgent } from '@mtg/kernel';
import {
  executeNativeBotStrengthCampaign,
  nativeBotPolicyIdentity,
  nativeGameplayFeatureIdentity,
} from '@mtg/metrics';
import {
  chooseLandDrop,
  DEFAULT_BUDGET,
  DEFAULT_GREEDY_CONFIG,
  DEFAULT_MAXIMUM_TURNS,
  greedyConfig,
  greedySpec,
  playSimGame,
  searchSpec,
  type BotSpec,
  type PlayGameOptions,
} from '@mtg/sim';
import { z } from 'zod';
import {
  finalizeBotStrengthCampaignArtifacts,
  openBotStrengthCampaignArtifacts,
} from './bot-strength-artifacts';
import {
  addMatchup,
  builtDeck,
  nativeGameplayRuntimeIdentity,
  type CampaignBuilder,
  type PreparedNativeGameplayCampaign,
} from './native-gameplay-campaign-inputs';
import { buildNativeGameplayPlan } from './native-gameplay-plan';

const FORMAT_ID = 'rtr-reduced';
const DEFAULT_GATE_COPIES = 3;
const BASELINE_NAME = 'land-sequencing-baseline';
const CANDIDATE_NAME = 'land-sequencing-candidate';
/**
 * The five RTR guilds, in `colorPairKey` spelling: Azorius, Izzet, Rakdos,
 * Golgari, Selesnya. Dimir and Gruul are Gatecrash guilds with no gate here.
 */
const GUILDS = ['WU', 'UR', 'BR', 'BG', 'WG'] as const;
/**
 * Ten matchups (each guild against the next under greedy and the one after
 * under search) times five replicas is 50 independent units, the least the
 * plan's power arithmetic accepts at 0.25 SD and a 0.1 effect. `--replicas`
 * raises it when a pilot's realized spread asks for more.
 */
const DEFAULT_REPLICAS_PER_MATCHUP = 5;
const SetDocumentSchema = z.object({ cards: z.array(z.unknown()).min(1) });

export interface LandSequencingCampaignInputs {
  readonly id: string;
  readonly split: 'tuning' | 'holdout';
  readonly runtime: PreparedNativeGameplayCampaign['plan']['runtime'];
  readonly setDocument: unknown;
  /** Copies of each two-color guildgate in the pool the decks are built from. */
  readonly gateCopies: number;
  readonly replicasPerMatchup: number;
}

/** The set's cards, with every two-color tapped land repeated to `copies`. */
export function poolWithGates(cards: readonly Card[], copies: number): readonly Card[] {
  if (!Number.isSafeInteger(copies) || copies < 1)
    throw new Error('--gate-copies must be a positive integer');
  const gates = cards.filter(
    (card) =>
      card.kind === 'land' &&
      card.entryReplacement?.kind === 'entersTapped' &&
      new Set(card.producesMana.filter((mana) => mana !== 'C')).size === 2,
  );
  return [...cards, ...gates.flatMap((gate) => Array.from({ length: copies - 1 }, () => gate))];
}

/** Lands in the deck that enter tapped on some board. */
export function tappedLandCount(deck: DeckList): number {
  return deck.cards.filter((card) => {
    if (card.kind !== 'land') return false;
    const entry = printedEntryReplacement(card);
    return (
      entry?.kind === 'entersTapped' ||
      entry?.kind === 'entersTappedUnless' ||
      entry?.kind === 'entersTappedUnlessControlsLandSubtype'
    );
  }).length;
}

/** Assemble the preregistered population without playing any game. */
export function prepareLandSequencingCampaign(
  inputs: LandSequencingCampaignInputs,
): PreparedNativeGameplayCampaign {
  const cards = poolWithGates(
    parseCards(SetDocumentSchema.parse(inputs.setDocument).cards),
    inputs.gateCopies,
  );
  const baseline = greedySpec(BASELINE_NAME);
  const candidate = greedySpec(CANDIDATE_NAME, greedyConfig({ land: { sequenceTappedLands: true } }));
  const greedy: BotSpec = greedySpec('land-sequencing-frozen-greedy');
  const search: BotSpec = searchSpec('land-sequencing-frozen-search');
  const builder: CampaignBuilder = {
    decks: new Map(),
    opponents: new Map(),
    opponentIdentities: [],
    matchups: [],
  };
  const decks = new Map(GUILDS.map((guild) => [guild, builtDeck(cards, FORMAT_ID, guild)]));
  const deck = (index: number): DeckList => decks.get(GUILDS[index % GUILDS.length]!)!;
  GUILDS.forEach((guild, index) => {
    const nextGuild = GUILDS[(index + 1) % GUILDS.length]!;
    const laterGuild = GUILDS[(index + 2) % GUILDS.length]!;
    addMatchup(
      builder,
      FORMAT_ID,
      deck(index),
      deck(index + 1),
      greedy,
      `${FORMAT_ID}/${guild}-v-${nextGuild}/greedy`,
    );
    addMatchup(
      builder,
      FORMAT_ID,
      deck(index),
      deck(index + 2),
      search,
      `${FORMAT_ID}/${guild}-v-${laterGuild}/search`,
    );
  });
  const features = nativeGameplayFeatureIdentity();
  const plan = buildNativeGameplayPlan({
    id: inputs.id,
    split: inputs.split,
    runtime: inputs.runtime,
    features: { baseline: features, candidate: features },
    policies: { baseline: nativeBotPolicyIdentity(baseline), candidate: nativeBotPolicyIdentity(candidate) },
    formats: [
      {
        id: FORMAT_ID,
        formatSha256: botEvidenceSha256(inputs.setDocument),
        cardsSha256: botEvidenceSha256(cards),
      },
    ],
    opponents: builder.opponentIdentities,
    matchups: builder.matchups,
    replicasPerMatchup: inputs.replicasPerMatchup,
  });
  return { plan, policies: { baseline, candidate }, decks: builder.decks, opponents: builder.opponents };
}

const SEQUENCING_OFF = DEFAULT_GREEDY_CONFIG.land;
const SEQUENCING_ON = { ...DEFAULT_GREEDY_CONFIG.land, sequenceTappedLands: true };

/** Per focal arm: games played, and games where the rule picked a different land at least once. */
export type LandDropExposure = Record<'baseline' | 'candidate', { games: number; changed: number }>;

/**
 * A game runner that counts how often the rule could have mattered, without
 * touching play: each focal decision is delegated unchanged, and beside it the
 * land policy is asked the same question with the flag off and on. Both arms
 * are counted, so the baseline's figure is how often the rule would have
 * fired, and the candidate's is how often it did.
 */
export function exposureCountingRunner(exposure: LandDropExposure) {
  return (options: PlayGameOptions) => {
    let changed = false;
    const watch = (agent: PlayerAgent): PlayerAgent => {
      const arm =
        agent.name === CANDIDATE_NAME ? 'candidate' : agent.name === BASELINE_NAME ? 'baseline' : null;
      if (arm === null) return agent;
      exposure[arm].games += 1;
      return {
        name: agent.name,
        decide(view) {
          const lands = view.decision.options.flatMap((option) =>
            option.type === 'playLand' ? [option] : [],
          );
          if (!changed && lands.length > 1) {
            const off = chooseLandDrop(view.state, view.player, lands, SEQUENCING_OFF);
            const on = chooseLandDrop(view.state, view.player, lands, SEQUENCING_ON);
            if (off?.oid !== on?.oid) {
              changed = true;
              exposure[arm].changed += 1;
            }
          }
          return agent.decide(view);
        },
      };
    };
    return playSimGame({ ...options, agents: [watch(options.agents[0]), watch(options.agents[1])] });
  };
}

interface CliOptions {
  readonly set: string;
  readonly out: string;
  readonly split: 'tuning' | 'holdout';
  readonly id: string;
  readonly gateCopies: number;
  readonly replicasPerMatchup: number;
}

const USAGE =
  '--set <reduced rtr set.json> --out <new-directory> [--gate-copies n --replicas n --split holdout|tuning --id text]';
const FLAGS = ['--set', '--out', '--split', '--id', '--gate-copies', '--replicas'];

export function parseLandSequencingCampaignArgs(args: readonly string[]): CliOptions {
  const values = new Map<string, string>();
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index];
    const value = args[index + 1];
    if (flag === undefined || !FLAGS.includes(flag)) {
      throw new Error(`unknown land sequencing campaign option: ${flag ?? ''}; usage: ${USAGE}`);
    }
    if (value === undefined || value.trim() === '')
      throw new Error(`land sequencing campaign ${flag} requires a value`);
    values.set(flag, value);
  }
  const required = (flag: '--set' | '--out'): string => {
    const value = values.get(flag);
    if (value === undefined) throw new Error(`land sequencing campaign ${flag} is required; usage: ${USAGE}`);
    return value;
  };
  const split = values.get('--split') ?? 'holdout';
  if (split !== 'tuning' && split !== 'holdout') throw new Error('--split must be holdout or tuning');
  const count = (flag: string, fallback: number): number => {
    const value = values.get(flag);
    if (value === undefined) return fallback;
    if (!/^[1-9][0-9]*$/u.test(value))
      throw new Error(`land sequencing campaign ${flag} must be a positive integer`);
    return Number(value);
  };
  const gateCopies = count('--gate-copies', DEFAULT_GATE_COPIES);
  return {
    set: required('--set'),
    out: required('--out'),
    split,
    id: values.get('--id') ?? `land-sequencing-326-gates${String(gateCopies)}-${split}-v2`,
    gateCopies,
    replicasPerMatchup: count('--replicas', DEFAULT_REPLICAS_PER_MATCHUP),
  };
}

function cleanCommit(repoRoot: string): string {
  const status = execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
  if (status.trim() !== '') throw new Error('land sequencing campaign requires a clean tracked worktree');
  return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' }).trim();
}

export async function runLandSequencingCampaign(repoRoot: string, options: CliOptions): Promise<void> {
  const commit = cleanCommit(repoRoot);
  const setPath = resolve(options.set);
  const setDocument = JSON.parse(readFileSync(setPath, 'utf8')) as unknown;
  const prepared = prepareLandSequencingCampaign({
    id: options.id,
    split: options.split,
    runtime: nativeGameplayRuntimeIdentity(commit),
    setDocument,
    gateCopies: options.gateCopies,
    replicasPerMatchup: options.replicasPerMatchup,
  });
  const tappedLands = Object.fromEntries(
    [...prepared.decks.values()].map((deck) => [deck.name, tappedLandCount(deck)]),
  );
  process.stdout.write(
    `${String(prepared.plan.minimumIndependentUnits)} units, ${String(prepared.plan.schedule.length)} seat-swapped trials; tapped lands per focal deck ${JSON.stringify(tappedLands)}\n`,
  );
  const output = resolve(options.out);
  mkdirSync(dirname(output), { recursive: true });
  const recorder = openBotStrengthCampaignArtifacts(output, prepared.plan, {
    version: 'land-sequencing-campaign-runtime/v1',
    gitCommit: commit,
    inputs: {
      setPath,
      gateCopies: options.gateCopies,
      tappedLands,
      formats: prepared.plan.formats,
      opponents: prepared.plan.opponents,
    },
    limits: { maximumTurns: DEFAULT_MAXIMUM_TURNS, budget: DEFAULT_BUDGET },
  });
  const exposure: LandDropExposure = {
    baseline: { games: 0, changed: 0 },
    candidate: { games: 0, changed: 0 },
  };
  try {
    await executeNativeBotStrengthCampaign(
      {
        plan: prepared.plan,
        policies: prepared.policies,
        decks: prepared.decks,
        opponents: prepared.opponents,
        maximumTurns: DEFAULT_MAXIMUM_TURNS,
        budget: DEFAULT_BUDGET,
        onTrial: recorder.checkpoint,
      },
      exposureCountingRunner(exposure),
    );
    recorder.abort();
    process.stdout.write(`land drops changed by the rule, per focal arm: ${JSON.stringify(exposure)}\n`);
    process.stdout.write(`${JSON.stringify(await finalizeBotStrengthCampaignArtifacts(output))}\n`);
  } finally {
    recorder.abort();
  }
}

const invoked =
  process.argv[1] === undefined ? false : resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
  await runLandSequencingCampaign(repoRoot, parseLandSequencingCampaignArgs(process.argv.slice(2)));
}
