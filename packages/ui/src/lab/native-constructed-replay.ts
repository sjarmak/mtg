import { canonicalJson, type Card } from '@mtg/dsl';
import { replaySession, stateFingerprint, type Choice } from '@mtg/kernel';
import { z } from 'zod';
import { sha256Text } from '../routes/analysis/calibration-read';
import { dealNativeConstructedGame } from '../routes/play/deal';
import { ActionSchema } from '../routes/replay/log-schema';
import {
  NativeConstructedSavedDeckSchema,
  type NativeConstructedDeckSelection,
  type NativeConstructedInventory,
} from './native-constructed';
import { nativeConstructedView } from './native-constructed-interaction';

const DeckSelection = z.union([z.string().min(1), NativeConstructedSavedDeckSchema]);
const ReplayInput = z.strictObject({
  schemaVersion: z.literal(1),
  formatId: z.string().min(1),
  deckIds: z.tuple([DeckSelection, DeckSelection]),
  seed: z.string().min(1),
  /** The human decisions recorded by LiveGame; the same deterministic bot plays the other seat. */
  moves: z.array(z.union([z.number().int().nonnegative(), ActionSchema])).max(200_000),
  setupSha256: z.string().regex(/^[a-f0-9]{64}$/),
  finalStateSha256: z.string().regex(/^[a-f0-9]{64}$/),
});

export type NativeConstructedReplay = z.infer<typeof ReplayInput>;

function setupDigest(setup: ReturnType<typeof dealNativeConstructedGame>['setup']): Promise<string> {
  return sha256Text(canonicalJson(setup));
}

/** Record the same setup and human choices that LiveGame can reopen. */
export async function recordNativeConstructedReplay(
  inventory: NativeConstructedInventory,
  cards: ReadonlyMap<string, Card>,
  selection: Pick<NativeConstructedReplay, 'formatId' | 'seed'> & {
    deckIds: readonly [NativeConstructedDeckSelection, NativeConstructedDeckSelection];
    moves: readonly Choice[];
  },
): Promise<NativeConstructedReplay> {
  const { setup, seats } = dealNativeConstructedGame(
    inventory,
    cards,
    selection.formatId,
    selection.deckIds,
    selection.seed,
  );
  const session = replaySession(setup, seats, selection.moves);
  return ReplayInput.parse({
    ...selection,
    schemaVersion: 1,
    setupSha256: await setupDigest(setup),
    finalStateSha256: stateFingerprint(session.state),
  });
}

export async function openNativeConstructedReplay(
  inventory: NativeConstructedInventory,
  cards: ReadonlyMap<string, Card>,
  input: unknown,
  viewer: 0 | 1,
): Promise<ReturnType<typeof nativeConstructedView>> {
  const record = ReplayInput.parse(input);
  const { setup, seats } = dealNativeConstructedGame(
    inventory,
    cards,
    record.formatId,
    record.deckIds,
    record.seed,
  );
  if ((await setupDigest(setup)) !== record.setupSha256)
    throw new Error('Native Constructed replay setup changed');
  const session = replaySession(setup, seats, record.moves);
  if (stateFingerprint(session.state) !== record.finalStateSha256) {
    throw new Error('Native Constructed replay position changed');
  }
  return nativeConstructedView(session, viewer);
}
