import type { ForgeEffectMapping } from '../effect-script';
import type { ForgeEffectShape } from '../effect-fields';
import { params } from '../script-text';
export const exileHandsAndGraveyardsForge = {
  fields: {
    exileHandsAndGraveyards: {
      '': 'kind opponentsOnly',
    },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    exileHandsAndGraveyards: {
      api: 'ChangeZoneAll',
      targets: [],
      deckHas: null,
      script: (effect, ctx) => ({
        ok: true,
        value: {
          ability: {
            api: ctx.api,
            params: params(
              ['Origin', 'Hand'],
              ['Destination', 'Exile'],
              ['ChangeType', effect.opponentsOnly === true ? 'Card.OppCtrl' : 'Card'],
            ),
          },
          follow: [
            {
              api: 'ChangeZoneAll',
              params: params(
                ['Origin', 'Graveyard'],
                ['Destination', 'Exile'],
                ['ChangeType', effect.opponentsOnly === true ? 'Card.OppCtrl' : 'Card'],
              ),
            },
          ],
        },
      }),
    },
  } satisfies { readonly exileHandsAndGraveyards: ForgeEffectMapping<'exileHandsAndGraveyards'> },
};
