/**
 * Minimal Play Library contract: the boundary between content inventory,
 * qualification/bundling readiness, and the Play UI routes.
 */
import { z } from 'zod';
import type { HashTarget } from '../app/router';
import {
  BEN_STARK_BATTLE_BOX_STEM,
  TAPROOM_BATTLE_BOX_STEM,
  type BattleBoxPreset,
  type BattleBoxPresetId,
} from './battle-box';
import { COMPILED_MOMIR_STEM, type MomirVariant } from './compiled-momir';
import { commanderTableName, type CommanderTable } from './commander-table';
import {
  HISTORICAL_SOURCE_PREFIX,
  isHistoricalCohortPlayable,
  isHistoricalDeckPlayable,
  type CompiledHistoricalCohort,
} from './historical-decks';
import { NATIVE_CONSTRUCTED_FORMATS } from './native-constructed';
import type { NativeLimitedMode } from './native-limited-qualification';
import type { StagedSetRow } from './set-index';

export const PLAY_LIBRARY_ROUTES = [
  'constructed',
  'draft',
  'sealed',
  'commander',
  'momir',
  'battle-box',
] as const;
export type PlayLibraryRoute = (typeof PLAY_LIBRARY_ROUTES)[number];
export const PlayLibraryRouteSchema = z.enum(PLAY_LIBRARY_ROUTES);

export const PROVENANCE_ESTABLISHES = ['list', 'rules', 'collation', 'results'] as const;
export type ProvenanceEstablishes = (typeof PROVENANCE_ESTABLISHES)[number];
export const ProvenanceEstablishesSchema = z.enum(PROVENANCE_ESTABLISHES);

export const PlayLibraryProvenanceSchema = z.strictObject({
  sourceUrl: z.string().min(1),
  eventDate: z.string().min(1),
  establishes: z.array(ProvenanceEstablishesSchema).min(1).readonly(),
  rulesNotes: z.string().min(1).optional(),
  crossEra: z.boolean().optional(),
  variantOf: z.string().min(1).optional(),
});
export type PlayLibraryProvenance = Readonly<z.infer<typeof PlayLibraryProvenanceSchema>>;

export const PLAY_LIBRARY_MODES = ['1v1', 'pod-4p', 'bo1', 'bo3', 'bot', 'lan'] as const;
export type PlayLibraryMode = (typeof PLAY_LIBRARY_MODES)[number];
export const PlayLibraryModeSchema = z.enum(PLAY_LIBRARY_MODES);

export const PLAY_LIBRARY_BLOCKING_CODES = [
  'not-compiled',
  'unqualified',
  'not-bundled',
  'unplayable-route',
  'unsupported-on-device',
  'unverified-pod-4p',
  'unverified-bo3',
  'missing-input',
  'forge-only',
] as const;
export type PlayLibraryBlockingCode = (typeof PLAY_LIBRARY_BLOCKING_CODES)[number];
export const PlayLibraryBlockingCodeSchema = z.enum(PLAY_LIBRARY_BLOCKING_CODES);

export const PlayLibraryBlockingReasonSchema = z.strictObject({
  code: PlayLibraryBlockingCodeSchema,
  message: z.string().min(1),
});
export type PlayLibraryBlockingReason = Readonly<z.infer<typeof PlayLibraryBlockingReasonSchema>>;

export const PlayLibraryModeVerificationSchema = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('verified') }),
  z.strictObject({
    status: z.literal('pending'),
    blockingCode: PlayLibraryBlockingCodeSchema,
    reason: z.string().min(1),
  }),
]);
export type PlayLibraryModeVerification = Readonly<z.infer<typeof PlayLibraryModeVerificationSchema>>;

export const PlayLibraryModeSupportSchema = z.strictObject({
  modes: z.array(PlayLibraryModeSchema).min(1).readonly(),
  verifiedModes: z.array(PlayLibraryModeSchema).readonly(),
  pendingModes: z.array(PlayLibraryModeSchema).readonly(),
  modeStatus: z
    .strictObject({
      '1v1': PlayLibraryModeVerificationSchema.optional(),
      'pod-4p': PlayLibraryModeVerificationSchema.optional(),
      bo1: PlayLibraryModeVerificationSchema.optional(),
      bo3: PlayLibraryModeVerificationSchema.optional(),
      bot: PlayLibraryModeVerificationSchema.optional(),
      lan: PlayLibraryModeVerificationSchema.optional(),
    })
    .readonly(),
  seatCounts: z.array(z.number().int().positive()).min(1).readonly(),
});
export type PlayLibraryModeSupport = Readonly<z.infer<typeof PlayLibraryModeSupportSchema>>;

export const PlayLibraryInputIdsSchema = z.strictObject({
  formatId: z.string().min(1).optional(),
  deckId: z.string().min(1).optional(),
  opposingDeckId: z.string().min(1).optional(),
  commanderId: z.string().min(1).optional(),
  tableStem: z.string().min(1).optional(),
  presetId: z.string().min(1).optional(),
  packRecipe: z.string().min(1).optional(),
  packs: z
    .tuple([z.string().min(1), z.string().min(1), z.string().min(1)])
    .readonly()
    .optional(),
  jumpstartPacks: z
    .tuple([z.string().min(1), z.string().min(1)])
    .readonly()
    .optional(),
  mode: z.enum(['standard', 'chaos', 'supreme', 'pack-wars', 'jumpstart']).optional(),
  variant: z.enum(['momir', 'mojho', 'mojhosto']).optional(),
});
export type PlayLibraryInputIds = Readonly<z.infer<typeof PlayLibraryInputIdsSchema>>;

export const PlayLibraryRouteTargetSchema = z.strictObject({
  route: PlayLibraryRouteSchema,
  inputIds: PlayLibraryInputIdsSchema,
});
export type PlayLibraryRouteTarget = Readonly<z.infer<typeof PlayLibraryRouteTargetSchema>>;

export const PlayLibraryReadinessSchema = z.strictObject({
  compiled: z.boolean(),
  qualified: z.boolean(),
  bundled: z.boolean(),
  playableOnDevice: z.boolean(),
  blockingReason: PlayLibraryBlockingReasonSchema.nullable(),
});
export type PlayLibraryReadiness = Readonly<z.infer<typeof PlayLibraryReadinessSchema>>;

export type PlayLibraryCategory =
  'constructed' | 'limited' | 'commander' | 'battle-box' | 'momir' | 'quick-play';

export const PlayLibraryEntrySchema = z.strictObject({
  collectionId: z.string().min(1),
  title: z.string().min(1),
  subtitle: z.string().min(1).optional(),
  category: z.enum(['constructed', 'limited', 'commander', 'battle-box', 'momir', 'quick-play']),
  target: PlayLibraryRouteTargetSchema,
  provenance: PlayLibraryProvenanceSchema,
  modeSupport: PlayLibraryModeSupportSchema,
  readiness: PlayLibraryReadinessSchema,
});
export type PlayLibraryEntry = Readonly<z.infer<typeof PlayLibraryEntrySchema>>;

/**
 * Returns true only when provenance establishes a canonical list rather than a modified variant.
 */
export function isOfficialProvenanceList(provenance: PlayLibraryProvenance): boolean {
  return provenance.variantOf === undefined && provenance.establishes.includes('list');
}

export interface ModeSupportInput {
  readonly modes: readonly PlayLibraryMode[];
  /** Modes verified end-to-end. `'pod-4p'` and `'bo3'` are never verified unless explicitly listed here. */
  readonly verifiedModes?: readonly PlayLibraryMode[];
  readonly pendingReasons?: Readonly<Partial<Record<PlayLibraryMode, PlayLibraryBlockingReason>>>;
  readonly seatCounts?: readonly number[];
}

function defaultPendingReason(mode: PlayLibraryMode): PlayLibraryBlockingReason {
  if (mode === 'pod-4p') {
    return {
      code: 'unverified-pod-4p',
      message: '4-player Commander pods remain gated until multiplayer pod turns are verified.',
    };
  }
  if (mode === 'bo3') {
    return {
      code: 'unverified-bo3',
      message: 'Best-of-3 sideboarding remains gated until sideboard transitions are verified.',
    };
  }
  if (mode === 'lan') {
    return {
      code: 'forge-only',
      message: 'LAN play for this collection is not verified on-device.',
    };
  }
  return {
    code: 'unsupported-on-device',
    message: `Mode "${mode}" is pending verification for this collection.`,
  };
}

/**
 * Builds explicit verified vs pending mode status so gated modes (`pod-4p`, `bo3`) cannot be
 * mistaken for verified launch targets.
 */
export function createPlayLibraryModeSupport(input: ModeSupportInput): PlayLibraryModeSupport {
  const uniqueModes = [...new Set(input.modes)];
  const explicitVerified = new Set(input.verifiedModes ?? []);
  const verifiedModes: PlayLibraryMode[] = [];
  const pendingModes: PlayLibraryMode[] = [];
  const modeStatus: Partial<Record<PlayLibraryMode, PlayLibraryModeVerification>> = {};

  for (const mode of uniqueModes) {
    const gatedByDefault = mode === 'pod-4p' || mode === 'bo3';
    const isVerified = input.verifiedModes === undefined ? !gatedByDefault : explicitVerified.has(mode);
    if (isVerified) {
      verifiedModes.push(mode);
      modeStatus[mode] = { status: 'verified' };
    } else {
      pendingModes.push(mode);
      const custom = input.pendingReasons?.[mode];
      const fallback = defaultPendingReason(mode);
      modeStatus[mode] = {
        status: 'pending',
        blockingCode: custom?.code ?? fallback.code,
        reason: custom?.message ?? fallback.message,
      };
    }
  }

  const inferredSeats = input.seatCounts ?? [
    ...(uniqueModes.includes('1v1') || uniqueModes.includes('bot') ? [2] : []),
    ...(uniqueModes.includes('pod-4p') ? [4] : []),
  ];

  return {
    modes: uniqueModes,
    verifiedModes,
    pendingModes,
    modeStatus,
    seatCounts: inferredSeats.length > 0 ? [...new Set(inferredSeats)] : [2],
  };
}

export interface PlayLibraryReadinessInput {
  readonly compiled: boolean;
  readonly qualified: boolean;
  readonly bundled: boolean;
  readonly routeSupportedOnDevice?: boolean;
  readonly forgeOnly?: boolean;
  readonly missingInputReason?: string;
  readonly blockingReasonOverride?: PlayLibraryBlockingReason;
  readonly modeSupport?: PlayLibraryModeSupport;
  readonly requestedMode?: PlayLibraryMode;
}

function hasVerifiedOnDeviceMode(modeSupport: PlayLibraryModeSupport): boolean {
  return modeSupport.verifiedModes.some((mode) => mode === 'bot' || mode === '1v1' || mode === 'bo1');
}

/**
 * Derives 4-stage readiness while keeping `compiled`, `qualified`, `bundled`, and
 * `playableOnDevice` strictly distinct.
 */
export function derivePlayLibraryReadiness(input: PlayLibraryReadinessInput): PlayLibraryReadiness {
  const compiled = input.compiled;
  const qualified = input.qualified;
  const bundled = input.bundled;
  const routeSupported = input.routeSupportedOnDevice ?? true;
  const forgeOnly = input.forgeOnly ?? false;
  const modeSupport = input.modeSupport;

  let blockingReason: PlayLibraryBlockingReason | null = null;
  if (!compiled) {
    blockingReason = {
      code: 'not-compiled',
      message: 'Collection contains cards that do not compile natively yet.',
    };
  } else if (!qualified) {
    blockingReason = {
      code: 'unqualified',
      message: 'Collection compiled, but has not passed native play qualification.',
    };
  } else if (!bundled) {
    blockingReason = {
      code: 'not-bundled',
      message: 'Collection is qualified, but its runtime assets are not bundled on this device.',
    };
  } else if (forgeOnly) {
    blockingReason = {
      code: 'forge-only',
      message: 'Collection requires the Forge backend and cannot play natively on-device.',
    };
  } else if (!routeSupported) {
    blockingReason = {
      code: 'unplayable-route',
      message: 'Target route does not support on-device native play yet.',
    };
  } else if (input.missingInputReason !== undefined) {
    blockingReason = {
      code: 'missing-input',
      message: input.missingInputReason,
    };
  } else if (input.requestedMode !== undefined && modeSupport !== undefined) {
    const verification = modeSupport.modeStatus[input.requestedMode];
    if (verification === undefined) {
      blockingReason = {
        code: 'unsupported-on-device',
        message: `Mode "${input.requestedMode}" is not supported by this collection.`,
      };
    } else if (verification.status === 'pending') {
      blockingReason = {
        code: verification.blockingCode,
        message: verification.reason,
      };
    }
  } else if (modeSupport !== undefined && !hasVerifiedOnDeviceMode(modeSupport)) {
    const firstPending = modeSupport.pendingModes[0];
    const pendingInfo = firstPending === undefined ? undefined : modeSupport.modeStatus[firstPending];
    blockingReason =
      pendingInfo?.status === 'pending'
        ? { code: pendingInfo.blockingCode, message: pendingInfo.reason }
        : {
            code: 'unsupported-on-device',
            message: 'No on-device mode has been verified for this collection.',
          };
  }

  if (blockingReason !== null && input.blockingReasonOverride !== undefined) {
    blockingReason = input.blockingReasonOverride;
  }

  const playableOnDevice =
    compiled &&
    qualified &&
    bundled &&
    routeSupported &&
    !forgeOnly &&
    input.missingInputReason === undefined &&
    blockingReason === null;

  return {
    compiled,
    qualified,
    bundled,
    playableOnDevice,
    blockingReason,
  };
}

function validateRouteInputIds(target: PlayLibraryRouteTarget): PlayLibraryBlockingReason | null {
  const { route, inputIds } = target;
  switch (route) {
    case 'constructed':
      if (inputIds.mode === 'jumpstart') {
        return inputIds.jumpstartPacks === undefined && inputIds.formatId === undefined
          ? { code: 'missing-input', message: 'Jumpstart launch requires jumpstartPacks or formatId.' }
          : null;
      }
      return inputIds.formatId === undefined
        ? { code: 'missing-input', message: 'Constructed launch requires formatId.' }
        : null;
    case 'draft':
      if (inputIds.mode === 'chaos') {
        return inputIds.packs === undefined && inputIds.packRecipe === undefined
          ? { code: 'missing-input', message: 'Chaos draft launch requires packs or packRecipe.' }
          : null;
      }
      return inputIds.tableStem === undefined && inputIds.formatId === undefined
        ? { code: 'missing-input', message: 'Draft launch requires tableStem or formatId.' }
        : null;
    case 'sealed':
      return inputIds.tableStem === undefined && inputIds.formatId === undefined
        ? { code: 'missing-input', message: 'Sealed launch requires tableStem or formatId.' }
        : null;
    case 'commander':
      return inputIds.formatId === undefined && inputIds.tableStem === undefined
        ? { code: 'missing-input', message: 'Commander launch requires formatId or tableStem.' }
        : null;
    case 'momir':
      return inputIds.presetId === undefined && inputIds.variant === undefined
        ? { code: 'missing-input', message: 'Momir launch requires presetId or variant.' }
        : null;
    case 'battle-box':
      return inputIds.presetId === undefined
        ? { code: 'missing-input', message: 'Battle Box launch requires presetId.' }
        : null;
  }
}

function launchRefusalReason(
  entry: PlayLibraryEntry,
  mode?: PlayLibraryMode,
): PlayLibraryBlockingReason | null {
  if (!PLAY_LIBRARY_ROUTES.includes(entry.target.route)) {
    return {
      code: 'unplayable-route',
      message: `Unsupported Play route "${String(entry.target.route)}".`,
    };
  }
  const inputProblem = validateRouteInputIds(entry.target);
  if (inputProblem !== null) return inputProblem;

  if (!entry.readiness.compiled) {
    return (
      entry.readiness.blockingReason ?? {
        code: 'not-compiled',
        message: `${entry.collectionId} is not fully compiled.`,
      }
    );
  }
  if (!entry.readiness.qualified) {
    return (
      entry.readiness.blockingReason ?? {
        code: 'unqualified',
        message: `${entry.collectionId} is not qualified for native play.`,
      }
    );
  }
  if (!entry.readiness.bundled) {
    return (
      entry.readiness.blockingReason ?? {
        code: 'not-bundled',
        message: `${entry.collectionId} is not bundled on this device.`,
      }
    );
  }
  if (!entry.readiness.playableOnDevice || entry.readiness.blockingReason !== null) {
    return (
      entry.readiness.blockingReason ?? {
        code: 'unsupported-on-device',
        message: `${entry.collectionId} is not playable on-device.`,
      }
    );
  }

  if (mode !== undefined) {
    const verification = entry.modeSupport.modeStatus[mode];
    if (verification === undefined) {
      return {
        code: 'unsupported-on-device',
        message: `${entry.collectionId} does not support mode "${mode}".`,
      };
    }
    if (verification.status === 'pending') {
      return {
        code: verification.blockingCode,
        message: verification.reason,
      };
    }
  } else if (!hasVerifiedOnDeviceMode(entry.modeSupport)) {
    return {
      code: 'unsupported-on-device',
      message: `${entry.collectionId} has no verified on-device mode.`,
    };
  }

  return null;
}

/**
 * Returns true if `entry` has passed all 4 readiness stages, targets a supported route with
 * valid input IDs, and has the requested mode (or at least one on-device mode) verified.
 */
export function canLaunchLibraryEntry(entry: PlayLibraryEntry, mode?: PlayLibraryMode): boolean {
  return launchRefusalReason(entry, mode) === null;
}

/**
 * Asserts that a library entry can be launched, throwing a structured error naming the
 * machine-readable blocking code and human-readable reason when refused.
 */
export function assertLaunchableLibraryEntry(
  entry: PlayLibraryEntry,
  mode?: PlayLibraryMode,
): PlayLibraryEntry {
  const reason = launchRefusalReason(entry, mode);
  if (reason !== null) {
    throw new Error(`Cannot launch ${entry.collectionId} (${reason.code}): ${reason.message}`);
  }
  return entry;
}

/** Maps a Play Library target descriptor to a hash route target for the existing Play UI. */
export function playLibraryHashTarget(target: PlayLibraryRouteTarget): HashTarget {
  const params: Record<string, string> = {};
  const { inputIds } = target;
  if (target.route === 'constructed' && inputIds.mode === 'jumpstart') {
    params['view'] = 'jumpstart';
    if (inputIds.jumpstartPacks !== undefined) {
      params['pack1'] = inputIds.jumpstartPacks[0];
      params['pack2'] = inputIds.jumpstartPacks[1];
    }
    return { mode: 'play', sub: 'library', params };
  }
  if (inputIds.tableStem !== undefined) params['source'] = inputIds.tableStem;
  else if (
    inputIds.formatId !== undefined &&
    (target.route === 'constructed' || target.route === 'commander')
  )
    params['source'] = `printed:${inputIds.formatId}`;
  if (inputIds.deckId !== undefined) params['deck'] = inputIds.deckId;
  if (inputIds.opposingDeckId !== undefined) params['against'] = inputIds.opposingDeckId;
  if (inputIds.commanderId !== undefined) params['commander'] = inputIds.commanderId;
  if (inputIds.mode !== undefined && inputIds.mode !== 'standard') params['mode'] = inputIds.mode;
  if (inputIds.packs !== undefined) params['packs'] = inputIds.packs.join(',');
  else if (inputIds.packRecipe !== undefined) params['packs'] = inputIds.packRecipe;
  if (inputIds.presetId !== undefined && target.route === 'battle-box') params['source'] = inputIds.presetId;
  return { mode: 'play', sub: target.route, ...(Object.keys(params).length > 0 ? { params } : {}) };
}

// ---------------------------------------------------------------------------
// Starter adapters & builders for already-qualified native inventory
// ---------------------------------------------------------------------------

export interface NativeCommanderFormatSpec {
  readonly id: string;
  readonly name: string;
  readonly kind: 'precon' | 'table';
  readonly deckIds: readonly string[];
  readonly provenance: PlayLibraryProvenance;
}

/**
 * Already-compiled/qualified native Commander format descriptors.
 * 1v1 vs bot is supported; 4-player pods remain gated behind `unverified-pod-4p`.
 */
export const NATIVE_COMMANDER_FORMATS: readonly NativeCommanderFormatSpec[] = [
  {
    id: 'scd',
    name: 'Starter Commander Decks 2022',
    kind: 'precon',
    deckIds: ['first-flight', 'token-triumph', 'grave-danger', 'chaos-incarnate', 'draconic-destruction'],
    provenance: {
      sourceUrl: 'https://mtgjson.com/api/v5/SCD.json',
      eventDate: '2022-12-02',
      establishes: ['list', 'rules'],
      rulesNotes: '100-card Commander precon decks (5/5 compiled natively; 1v1 verified, 4p pod pending).',
    },
  },
  {
    id: 'commander-precons',
    name: 'Commander Preconstructed Decks',
    kind: 'precon',
    deckIds: [
      'elven-empire',
      'plunder-the-graves',
      'invent-superiority',
      'mardu-surge',
      'undead-unleashed',
      'veloci-ramp-tor',
      'draconic-domination',
      'dance-of-the-elements',
      'eldrazi-unbound',
      'vampiric-bloodlust',
      'heavenly-inferno',
      'world-shaper',
      'explorers-of-the-deep',
    ],
    provenance: {
      sourceUrl: 'https://mtgjson.com/api/v5/KHC.json',
      eventDate: '2021-02-05',
      establishes: ['list', 'rules'],
      rulesNotes: '100-card Commander precons compiled natively; 4p pod remains pending.',
    },
  },
];

export interface ConstructedPinAdapterInput {
  /** Format map shaped like `PRODUCED_PINS.formats` (defaults to `NATIVE_CONSTRUCTED_FORMATS`). */
  readonly formats?: Readonly<Record<string, { readonly decks?: readonly string[] }>>;
  readonly bundledFormats?: ReadonlySet<string>;
  readonly formatDates?: Readonly<Record<string, string>>;
}

/** Builds Constructed starter entries for already-qualified native formats/pins. */
export function adaptConstructedFormatEntries(
  input: ConstructedPinAdapterInput = {},
): readonly PlayLibraryEntry[] {
  const formatEntries: [string, readonly string[] | undefined][] =
    input.formats !== undefined
      ? Object.entries(input.formats).map(([id, entry]) => [id, entry.decks])
      : [...NATIVE_CONSTRUCTED_FORMATS].sort().map((id) => [id, undefined]);

  const modeSupport = createPlayLibraryModeSupport({
    modes: ['1v1', 'bo1', 'bo3', 'bot'],
    verifiedModes: ['1v1', 'bo1', 'bot'],
  });

  return formatEntries.map(([formatId, decks]) => {
    const bundled = input.bundledFormats === undefined ? true : input.bundledFormats.has(formatId);
    const defaultDeck = decks?.[0];
    const opposingDeck = decks?.[1] ?? defaultDeck;
    const target: PlayLibraryRouteTarget = {
      route: 'constructed',
      inputIds: {
        formatId,
        ...(defaultDeck === undefined ? {} : { deckId: defaultDeck }),
        ...(opposingDeck === undefined ? {} : { opposingDeckId: opposingDeck }),
      },
    };
    return {
      collectionId: `native-constructed:${formatId}`,
      title: `${formatId.toUpperCase()} Constructed`,
      subtitle: decks === undefined ? 'Native Constructed format' : `${String(decks.length)} qualified decks`,
      category: 'constructed',
      target,
      provenance: {
        sourceUrl: `packages/data/data/${formatId}/${formatId}-constructed-format-v1.json`,
        eventDate: input.formatDates?.[formatId] ?? '2026-01-01',
        establishes: ['list', 'rules'],
        rulesNotes: '60-card Constructed; Bo1 verified, Bo3 sideboarding pending.',
      },
      modeSupport,
      readiness: derivePlayLibraryReadiness({
        compiled: true,
        qualified: true,
        bundled,
        modeSupport,
      }),
    };
  });
}

export interface NativeLimitedPinsLike {
  readonly version: 1;
  readonly formats: Readonly<
    Record<
      string,
      {
        readonly modes: readonly NativeLimitedMode[];
      }
    >
  >;
}

export interface LimitedAdapterInput {
  readonly pins?: NativeLimitedPinsLike;
  readonly stagedSets?: readonly Pick<StagedSetRow, 'stem' | 'name' | 'code' | 'nativeLimitedModes'>[];
  readonly bundledFormats?: ReadonlySet<string>;
}

/** Builds Draft & Sealed starter entries from `native-limited-pins-v1.json`-shaped pins and staged sets. */
export function adaptLimitedFormatEntries(input: LimitedAdapterInput = {}): readonly PlayLibraryEntry[] {
  const modeSupport = createPlayLibraryModeSupport({
    modes: ['1v1', 'bo1', 'bot'],
    verifiedModes: ['1v1', 'bo1', 'bot'],
  });
  const entries: PlayLibraryEntry[] = [];
  const seen = new Set<string>();

  if (input.pins !== undefined) {
    for (const [formatId, entry] of Object.entries(input.pins.formats).sort(([a], [b]) =>
      a.localeCompare(b),
    )) {
      const bundled = input.bundledFormats === undefined ? true : input.bundledFormats.has(formatId);
      for (const mode of entry.modes) {
        const collectionId = `native-limited:${formatId}:${mode}`;
        seen.add(collectionId);
        entries.push({
          collectionId,
          title: `${formatId.toUpperCase()} ${mode === 'draft' ? 'Draft' : 'Sealed'}`,
          category: 'limited',
          target: {
            route: mode,
            inputIds: { formatId, tableStem: formatId, mode: 'standard' },
          },
          provenance: {
            sourceUrl: `packages/data/data/${formatId}/${formatId}-limited-format-v1.json`,
            eventDate: '2026-01-01',
            establishes: ['list', 'collation', 'rules'],
          },
          modeSupport,
          readiness: derivePlayLibraryReadiness({
            compiled: true,
            qualified: true,
            bundled,
            modeSupport,
          }),
        });
      }
    }
  }

  for (const row of input.stagedSets ?? []) {
    const formatId = (row.code ?? row.stem).toLowerCase();
    for (const mode of row.nativeLimitedModes ?? []) {
      const collectionId = `native-limited:${formatId}:${mode}`;
      if (seen.has(collectionId)) continue;
      seen.add(collectionId);
      entries.push({
        collectionId,
        title: `${row.name} ${mode === 'draft' ? 'Draft' : 'Sealed'}`,
        category: 'limited',
        target: {
          route: mode,
          inputIds: { formatId, tableStem: row.stem, mode: 'standard' },
        },
        provenance: {
          sourceUrl: `sets/${row.stem}/set.json`,
          eventDate: '2026-01-01',
          establishes: ['list', 'collation', 'rules'],
        },
        modeSupport,
        readiness: derivePlayLibraryReadiness({
          compiled: true,
          qualified: true,
          bundled: true,
          modeSupport,
        }),
      });
    }
  }

  return entries;
}

export interface CommanderAdapterInput {
  readonly formats?: readonly NativeCommanderFormatSpec[];
  readonly commanderTable?: CommanderTable | null;
  readonly qualifiedFormats?: ReadonlySet<string>;
  readonly bundledFormats?: ReadonlySet<string>;
}

/**
 * Builds Commander starter entries for `NATIVE_COMMANDER_FORMATS` and an optional staged
 * `CommanderTable`. 4-player Commander pods stay explicitly gated (`unverified-pod-4p`).
 */
export function adaptCommanderEntries(input: CommanderAdapterInput = {}): readonly PlayLibraryEntry[] {
  const modeSupport = createPlayLibraryModeSupport({
    modes: ['1v1', 'pod-4p', 'bo1', 'bot'],
    verifiedModes: ['1v1', 'bo1', 'bot'],
  });

  const formats = input.formats ?? NATIVE_COMMANDER_FORMATS;
  const entries: PlayLibraryEntry[] = formats.map((format) => {
    const qualified = input.qualifiedFormats?.has(format.id) ?? false;
    const bundled = input.bundledFormats?.has(format.id) ?? false;
    return {
      collectionId: `native-commander:${format.id}`,
      title: format.name,
      subtitle: `${String(format.deckIds.length)} compiled Commander decks`,
      category: 'commander',
      target: {
        route: 'commander',
        inputIds: {
          formatId: format.id,
          ...(format.deckIds[0] === undefined ? {} : { deckId: format.deckIds[0] }),
          ...(format.deckIds[1] === undefined ? {} : { opposingDeckId: format.deckIds[1] }),
        },
      },
      provenance: format.provenance,
      modeSupport,
      readiness: derivePlayLibraryReadiness({
        compiled: true,
        qualified,
        bundled,
        modeSupport,
      }),
    };
  });

  const [first, second] = input.commanderTable?.decks ?? [];
  if (
    input.commanderTable !== undefined &&
    input.commanderTable !== null &&
    first !== undefined &&
    second !== undefined
  ) {
    entries.unshift({
      collectionId: 'native-commander:local-commander',
      title: commanderTableName(input.commanderTable),
      subtitle: `${first.name} vs ${second.name}`,
      category: 'commander',
      target: {
        route: 'commander',
        inputIds: {
          tableStem: 'local-commander',
          deckId: first.id,
          commanderId: first.commander.id,
          opposingDeckId: second.id,
        },
      },
      provenance: {
        sourceUrl: 'local://commander-table.json',
        eventDate: '2026-01-01',
        establishes: ['list', 'rules'],
        rulesNotes: 'On-device 1v1 Commander table; 4-player pods gated.',
      },
      modeSupport,
      readiness: derivePlayLibraryReadiness({
        compiled: true,
        qualified: true,
        bundled: true,
        modeSupport,
      }),
    });
  }

  return entries;
}

export interface BattleBoxAdapterInput {
  readonly presets?: readonly Pick<
    BattleBoxPreset,
    'id' | 'name' | 'subtitle' | 'compiledCount' | 'totalCount'
  >[];
  readonly bundledPresets?: ReadonlySet<BattleBoxPresetId>;
}

const DEFAULT_BATTLE_BOX_SPECS: readonly {
  readonly id: BattleBoxPresetId;
  readonly name: string;
  readonly subtitle: string;
  readonly provenance: PlayLibraryProvenance;
}[] = [
  {
    id: TAPROOM_BATTLE_BOX_STEM,
    name: 'Taproom Battle Box',
    subtitle: 'Curated compiled native spell pool with 10-land station',
    provenance: {
      sourceUrl: 'packages/ui/src/lab/battle-box.ts',
      eventDate: '2026-01-01',
      establishes: ['list', 'rules'],
      crossEra: true,
      rulesNotes: '4-card opening hands, spell-only shared pool, 10 outside-the-game lands.',
    },
  },
  {
    id: BEN_STARK_BATTLE_BOX_STEM,
    name: 'Ben Stark Battle Box',
    subtitle: 'Stark Reality Danger Room (June 2014)',
    provenance: {
      sourceUrl: 'https://articles.starcitygames.com/articles/stark-reality-battle-box/',
      eventDate: '2014-06-06',
      establishes: ['list', 'rules'],
      crossEra: true,
      rulesNotes: 'Compiled native subset of the 239-card Danger Room list with 10-land station.',
    },
  },
];

/** Builds Battle Box starter entries (`taproom-battle-box`, `ben-stark-battle-box`). */
export function adaptBattleBoxEntries(input: BattleBoxAdapterInput = {}): readonly PlayLibraryEntry[] {
  const modeSupport = createPlayLibraryModeSupport({
    modes: ['1v1', 'bo1', 'bot'],
    verifiedModes: ['1v1', 'bo1', 'bot'],
  });
  const byId = new Map(DEFAULT_BATTLE_BOX_SPECS.map((spec) => [spec.id, spec]));
  const ids: readonly BattleBoxPresetId[] =
    input.presets !== undefined && input.presets.length > 0
      ? input.presets.map((preset) => preset.id)
      : DEFAULT_BATTLE_BOX_SPECS.map((spec) => spec.id);

  return ids.map((id) => {
    const preset = input.presets?.find((candidate) => candidate.id === id);
    const spec = byId.get(id)!;
    const bundled = input.bundledPresets === undefined ? true : input.bundledPresets.has(id);
    const compiled = preset === undefined ? true : preset.compiledCount > 0;
    return {
      collectionId: `battle-box:${id}`,
      title: preset?.name ?? spec.name,
      subtitle: preset?.subtitle ?? spec.subtitle,
      category: 'battle-box',
      target: {
        route: 'battle-box',
        inputIds: { presetId: id },
      },
      provenance: spec.provenance,
      modeSupport,
      readiness: derivePlayLibraryReadiness({
        compiled,
        qualified: compiled,
        bundled,
        modeSupport,
      }),
    };
  });
}

export interface MomirAdapterInput {
  readonly hasJhoira?: boolean;
  readonly hasStonehewer?: boolean;
  readonly bundled?: boolean;
}

const MOMIR_VARIANT_TITLES: Readonly<
  Record<MomirVariant, { readonly title: string; readonly subtitle: string }>
> = {
  momir: {
    title: 'Momir Basic',
    subtitle: 'Momir Vig avatar creating random creatures from compiled pool',
  },
  mojho: {
    title: 'MoJho',
    subtitle: 'Momir Vig + Jhoira of the Ghitu instant/sorcery vanguard',
  },
  mojhosto: {
    title: 'MoJhoSto',
    subtitle: 'Momir + Jhoira + Stonehewer Giant auto-equipped vanguard',
  },
};

/** Builds Momir / MoJho / MoJhoSto starter entries. */
export function adaptMomirEntries(input: MomirAdapterInput = {}): readonly PlayLibraryEntry[] {
  const modeSupport = createPlayLibraryModeSupport({
    modes: ['1v1', 'bo1', 'bot'],
    verifiedModes: ['1v1', 'bo1', 'bot'],
  });
  const bundled = input.bundled ?? true;
  const hasJhoira = input.hasJhoira ?? true;
  const hasStonehewer = hasJhoira && (input.hasStonehewer ?? true);

  return (['momir', 'mojho', 'mojhosto'] as const).map((variant) => {
    const enabled = variant === 'momir' || (variant === 'mojho' ? hasJhoira : hasStonehewer);
    const meta = MOMIR_VARIANT_TITLES[variant];
    return {
      collectionId: `momir:${variant}`,
      title: meta.title,
      subtitle: meta.subtitle,
      category: 'momir',
      target: {
        route: 'momir',
        inputIds: { presetId: COMPILED_MOMIR_STEM, variant },
      },
      provenance: {
        sourceUrl: 'packages/ui/src/lab/compiled-momir.ts',
        eventDate: '2026-01-01',
        establishes: ['list', 'rules'],
        crossEra: true,
        ...(variant === 'momir' ? {} : { variantOf: 'momir:momir' }),
      },
      modeSupport,
      readiness: derivePlayLibraryReadiness({
        compiled: true,
        qualified: true,
        bundled: bundled && enabled,
        ...(enabled ? {} : { missingInputReason: `Pool for ${meta.title} is not staged.` }),
        modeSupport,
      }),
    };
  });
}

export interface QuickPlayLimitedInput {
  readonly tableStem?: string;
  readonly chaosPacks?: readonly [string, string, string];
  readonly bundled?: boolean;
}

/** Builds Chaos Draft, Supreme Draft, and Pack Wars starter entries. */
export function adaptQuickPlayLimitedEntries(input: QuickPlayLimitedInput = {}): readonly PlayLibraryEntry[] {
  const modeSupport = createPlayLibraryModeSupport({
    modes: ['1v1', 'bo1', 'bot'],
    verifiedModes: ['1v1', 'bo1', 'bot'],
  });
  const bundled = input.bundled ?? true;
  const stem = input.tableStem ?? 'dom';
  const chaosPacks = input.chaosPacks ?? ([stem, stem, stem] as const);

  return [
    {
      collectionId: 'quick-play:chaos-draft',
      title: 'Chaos Draft',
      subtitle: `3-pack mixed draft (${chaosPacks.join(', ')})`,
      category: 'quick-play',
      target: {
        route: 'draft',
        inputIds: {
          mode: 'chaos',
          packs: chaosPacks,
          packRecipe: chaosPacks.join(','),
        },
      },
      provenance: {
        sourceUrl: 'packages/ui/src/routes/DraftRoute.ts',
        eventDate: '2026-01-01',
        establishes: ['collation', 'rules'],
        crossEra: true,
      },
      modeSupport,
      readiness: derivePlayLibraryReadiness({
        compiled: true,
        qualified: true,
        bundled,
        modeSupport,
      }),
    },
    {
      collectionId: `quick-play:supreme-draft:${stem}`,
      title: 'Supreme Draft',
      subtitle: '18 fresh packs x 2 picks solo draft',
      category: 'quick-play',
      target: {
        route: 'draft',
        inputIds: {
          mode: 'supreme',
          tableStem: stem,
          formatId: stem,
        },
      },
      provenance: {
        sourceUrl: 'packages/ui/src/routes/DraftRoute.ts',
        eventDate: '2026-01-01',
        establishes: ['collation', 'rules'],
        variantOf: `native-limited:${stem}:draft`,
      },
      modeSupport,
      readiness: derivePlayLibraryReadiness({
        compiled: true,
        qualified: true,
        bundled,
        modeSupport,
      }),
    },
    {
      collectionId: `quick-play:pack-wars:${stem}`,
      title: 'Pack Wars (Mini-Master)',
      subtitle: '1 booster + 3 of each basic land into 1-tap game',
      category: 'quick-play',
      target: {
        route: 'sealed',
        inputIds: {
          mode: 'pack-wars',
          tableStem: stem,
          formatId: stem,
        },
      },
      provenance: {
        sourceUrl: 'packages/ui/src/routes/play/PackWarsGame.ts',
        eventDate: '2026-01-01',
        establishes: ['collation', 'rules'],
        variantOf: `native-limited:${stem}:sealed`,
      },
      modeSupport,
      readiness: derivePlayLibraryReadiness({
        compiled: true,
        qualified: true,
        bundled,
        modeSupport,
      }),
    },
  ];
}

export interface JumpstartAdapterInput {
  readonly packs?: readonly [string, string];
  readonly bundled?: boolean;
}

/** Builds Jumpstart Two-Pack Mashup starter entries. */
export function adaptJumpstartEntries(input: JumpstartAdapterInput = {}): readonly PlayLibraryEntry[] {
  const modeSupport = createPlayLibraryModeSupport({
    modes: ['1v1', 'bo1', 'bot'],
    verifiedModes: ['1v1', 'bo1', 'bot'],
  });
  const bundled = input.bundled ?? true;
  const packs = input.packs ?? (['angels', 'wizards'] as const);
  return [
    {
      collectionId: 'quick-play:jumpstart',
      title: 'Jumpstart (Two-Pack Mashup)',
      subtitle: 'Pick 2 of 12 themed 20-card packs (40-card deck)',
      category: 'quick-play',
      target: {
        route: 'constructed',
        inputIds: {
          mode: 'jumpstart',
          formatId: 'jumpstart',
          jumpstartPacks: packs,
        },
      },
      provenance: {
        sourceUrl: 'packages/ui/src/routes/play/JumpstartRoute.ts',
        eventDate: '2026-01-01',
        establishes: ['list', 'rules'],
        crossEra: true,
        rulesNotes: 'Two 20-card themed half-decks shuffled into 40 cards · Bo1 vs Strong Bot.',
      },
      modeSupport,
      readiness: derivePlayLibraryReadiness({
        compiled: true,
        qualified: true,
        bundled,
        modeSupport,
      }),
    },
    {
      collectionId: 'quick-play:jumpstart-random',
      title: 'Random Jumpstart Mashup',
      subtitle: 'Shuffle 2 random 20-card packs vs Strong Bot',
      category: 'quick-play',
      target: {
        route: 'constructed',
        inputIds: {
          mode: 'jumpstart',
          formatId: 'jumpstart-random',
          jumpstartPacks: packs,
        },
      },
      provenance: {
        sourceUrl: 'packages/ui/src/routes/play/JumpstartRoute.ts',
        eventDate: '2026-01-01',
        establishes: ['list', 'rules'],
        crossEra: true,
        variantOf: 'quick-play:jumpstart',
        rulesNotes: 'Randomized 2-pack mashup · 40-card deck · Bo1 vs Strong Bot.',
      },
      modeSupport,
      readiness: derivePlayLibraryReadiness({
        compiled: true,
        qualified: true,
        bundled,
        modeSupport,
      }),
    },
  ];
}

export interface HistoricalCohortAdapterInput {
  readonly cohorts?: readonly CompiledHistoricalCohort[];
  readonly bundled?: boolean;
}

/**
 * Builds Play Library contract entries for documented historical Standard and Modern
 * tournament cohorts, keeping partial/incomplete archives explicitly unlaunchable.
 */
export function adaptHistoricalCohortEntries(
  input: HistoricalCohortAdapterInput = {},
): readonly PlayLibraryEntry[] {
  const modeSupport = createPlayLibraryModeSupport({
    modes: ['1v1', 'bo1', 'bo3', 'bot'],
    verifiedModes: ['1v1', 'bo1', 'bot'],
  });
  const bundledBundle = input.bundled ?? true;

  return (input.cohorts ?? []).map((cohort) => {
    const playableDecks = cohort.decks.filter(isHistoricalDeckPlayable);
    const hasMatchup = isHistoricalCohortPlayable(cohort);
    const first = playableDecks[0] ?? cohort.decks[0];
    const second = playableDecks[1] ?? cohort.decks[1] ?? first;
    const formatTitle = cohort.format === 'modern' ? 'Modern Classics' : 'Standard (Historical)';
    const topMissing = cohort.topMissingCards
      .slice(0, 3)
      .map((card) => `${card.name} (${String(card.decksBlocked)}d)`)
      .join(', ');

    const missingReason = !hasMatchup
      ? `${cohort.name}: ${String(cohort.completeFullDecks)}/${String(cohort.totalDecks)} complete 60+15 lists compiled natively${topMissing.length > 0 ? `; top blockers: ${topMissing}` : ''}.`
      : !bundledBundle
        ? `${cohort.name} is compiled, but its offline historical deck bundle is not staged on this device.`
        : undefined;

    return {
      collectionId: `historical-${cohort.format}:${cohort.id}`,
      title: cohort.name,
      subtitle: `${formatTitle} · ${cohort.eraLabel} · ${String(cohort.completeFullDecks)}/${String(cohort.totalDecks)} complete`,
      category: 'constructed',
      target: {
        route: 'constructed',
        inputIds: {
          formatId: cohort.id,
          tableStem: `${HISTORICAL_SOURCE_PREFIX}${cohort.id}`,
          ...(first === undefined ? {} : { deckId: first.id }),
          ...(second === undefined ? {} : { opposingDeckId: second.id }),
        },
      },
      provenance: {
        sourceUrl: cohort.sourceUrl,
        eventDate: cohort.eventDate,
        establishes: ['list', 'results'],
        rulesNotes: `${cohort.banlistNotes} Bo1 verified; Bo3 sideboarding pending.`,
      },
      modeSupport,
      readiness: derivePlayLibraryReadiness({
        compiled: hasMatchup,
        qualified: hasMatchup,
        bundled: bundledBundle && hasMatchup,
        modeSupport,
        ...(missingReason === undefined
          ? {}
          : {
              blockingReasonOverride: {
                code: hasMatchup ? 'not-bundled' : 'not-compiled',
                message: missingReason,
              },
            }),
      }),
    };
  });
}

export interface StarterPlayLibraryInput {
  readonly historicalCohorts?: HistoricalCohortAdapterInput;
  readonly constructed?: ConstructedPinAdapterInput;
  readonly limited?: LimitedAdapterInput;
  readonly commander?: CommanderAdapterInput;
  readonly battleBox?: BattleBoxAdapterInput;
  readonly momir?: MomirAdapterInput;
  readonly quickPlay?: QuickPlayLimitedInput;
  readonly jumpstart?: JumpstartAdapterInput;
}

/**
 * Builds the combined starter Play Library catalog across Historical Tournament Cohorts,
 * Constructed, Limited, Commander, Battle Box, Momir/MoJho/MoJhoSto, Jumpstart, and Chaos/Supreme/Pack Wars.
 */
export function buildStarterPlayLibrary(input: StarterPlayLibraryInput = {}): readonly PlayLibraryEntry[] {
  return [
    ...(input.historicalCohorts === undefined ? [] : adaptHistoricalCohortEntries(input.historicalCohorts)),
    ...adaptConstructedFormatEntries(input.constructed),
    ...adaptLimitedFormatEntries(input.limited),
    ...adaptCommanderEntries(input.commander),
    ...adaptBattleBoxEntries(input.battleBox),
    ...adaptMomirEntries(input.momir),
    ...adaptQuickPlayLimitedEntries(input.quickPlay),
    ...adaptJumpstartEntries(input.jumpstart),
  ];
}
