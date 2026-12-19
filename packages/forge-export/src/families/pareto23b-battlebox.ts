import type { AnyEffectKind } from '@mtg/dsl';
import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

function unmappedEffect<K extends AnyEffectKind>(kind: K): ForgeEffectMapping<K> {
  return {
    api: 'Pump',
    targets: [],
    deckHas: null,
    script: (_effect, ctx) => ({
      ok: false,
      rejections: [
        rejection('UNMAPPED_EFFECT_KIND', ctx.cardId, ctx.path, `${kind} has no exact Forge mapping yet`),
      ],
    }),
  } as ForgeEffectMapping<K>;
}

export const pareto23bBattleboxForge = {
  fields: {
    counterSpellIfManaValueEqualsX: { '': 'kind' },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    counterSpellIfManaValueEqualsX: unmappedEffect('counterSpellIfManaValueEqualsX'),
  },
} as const;
