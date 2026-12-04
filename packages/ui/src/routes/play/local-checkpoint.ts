import { objectRecord, objectTable, STEPS } from '@mtg/kernel';
import type { AutoPassSettings, BeatSet, GameSession, PlayerId } from '@mtg/kernel';
import { z } from 'zod';
import { readStored, writeStored } from '../deck/local-store';

type SessionSnapshot = Omit<GameSession, 'seats' | 'state'> & {
  readonly state: Omit<GameSession['state'], 'objects'> & {
    readonly objects: ReturnType<typeof objectRecord>;
  };
};

// The snapshot is private to this browser and this version of the kernel state.
// Keep the exact pending decision or beat: choices alone cannot recover a pause
// that happened while the bot was still moving, or distinguish it from Continue.
const checkpoint = z.object({
  viewer: z.union([z.literal(0), z.literal(1)]),
  rolled: z.boolean(),
  strong: z.boolean(),
  autoPass: z.object({
    enabled: z.boolean(),
    passUnstopped: z.boolean(),
    yourTurn: z.array(z.enum(STEPS)),
    theirTurn: z.array(z.enum(STEPS)),
  }),
  watchBeats: z.array(z.enum(['attackers', 'blockers', 'damage', 'death', 'departure', 'stack'])),
  session: z.looseObject({
    state: z.looseObject({
      config: z.looseObject({ seed: z.string() }),
      objects: z.record(z.string(), z.object({ oid: z.string() }).loose()),
      players: z.tuple([z.object({ life: z.number() }).loose(), z.object({ life: z.number() }).loose()]),
    }),
    events: z.array(z.unknown()),
    choices: z.array(z.unknown()),
    decisions: z.number().int().nonnegative(),
  }),
});

export interface LocalCheckpoint {
  readonly viewer: PlayerId;
  readonly rolled: boolean;
  readonly strong: boolean;
  readonly autoPass: AutoPassSettings;
  readonly watchBeats: BeatSet;
  readonly session: Omit<GameSession, 'seats'>;
}

export function localCheckpointKey(set: string, deck: string, against: string, seed: string): string {
  return `mtg.play.checkpoint.v1:${JSON.stringify([set, deck, against, seed])}`;
}

export function readCheckpoint(key: string, seed: string): LocalCheckpoint | null {
  const raw = readStored(key);
  if (raw === null) return null;
  try {
    const saved = checkpoint.parse(JSON.parse(raw));
    if (saved.session.state.config.seed !== seed) return null;
    const { yourTurn, theirTurn, ...settings } = saved.autoPass;
    // Use the original kernel payload after checking the envelope, so the
    // checkpoint does not strip optional fields introduced by game mechanics.
    const session = saved.session as unknown as SessionSnapshot;
    return {
      ...saved,
      autoPass: { ...settings, stops: { yourTurn: new Set(yourTurn), theirTurn: new Set(theirTurn) } },
      watchBeats: new Set(saved.watchBeats),
      session: { ...session, state: { ...session.state, objects: objectTable(session.state.objects) } },
    };
  } catch {
    return null;
  }
}

export function saveCheckpoint(key: string, saved: LocalCheckpoint): boolean {
  const { stops, ...settings } = saved.autoPass;
  const { state, ...game } = saved.session;
  // The live session's agent functions are attached by the dealer, never saved.
  return writeStored(
    key,
    JSON.stringify({
      ...saved,
      autoPass: { ...settings, yourTurn: [...stops.yourTurn], theirTurn: [...stops.theirTurn] },
      watchBeats: [...saved.watchBeats],
      session: { ...game, state: { ...state, objects: objectRecord(state.objects) } },
    }),
  );
}
