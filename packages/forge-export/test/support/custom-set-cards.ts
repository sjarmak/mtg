import type { Card } from '@mtg/dsl';
import { parseCard } from '@mtg/dsl';

export const SHARED_SPARK = parseCard({
  kind: 'sorcery',
  id: 'cstm-shared-spark',
  name: 'Shared Spark',
  rarity: 'common',
  set: { code: 'CSTM', collectorNumber: 1 },
  manaCost: { generic: 1, R: 1 },
  colors: ['R'],
  effects: [{ kind: 'loseLife', amount: 1, players: 'eachOpponent', target: { kind: 'noTarget' } }],
});

/** Every custom set a Forge test installs, by set code. The gate transpiles these to decide whether a script changed. */
export const CUSTOM_SET_CARDS: Readonly<Record<string, readonly Card[]>> = { CSTM: [SHARED_SPARK] };
