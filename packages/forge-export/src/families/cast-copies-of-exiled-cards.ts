import type { ForgeEffectMapping } from '../effect-script';
import type { ForgeEffectShape } from '../effect-fields';
import { ok, params } from '../script-text';
export const castCopiesOfCardsExiledForge = {
  fields: {
    castCopiesOfCardsExiledThisResolutionWithoutPayingManaCosts: {
      '': 'kind topXOriginalsProfile',
    },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    castCopiesOfCardsExiledThisResolutionWithoutPayingManaCosts: {
      api: 'Play',
      targets: [],
      deckHas: null,
      script: (effect, ctx) => {
        if (effect.topXOriginalsProfile !== true) {
          return ok(
            ctx.api,
            params(
              ['Defined', 'Remembered'],
              ['Amount', 'All'],
              ['CopyCard', 'True'],
              ['WithoutManaCost', 'True'],
            ),
          );
        }
        return {
          ok: true,
          value: {
            ability: {
              api: 'Dig',
              params: params(
                ['Defined', 'You'],
                ['DigNum', 'X'],
                ['ChangeNum', 'All'],
                ['DestinationZone', 'Exile'],
                ['RememberChanged', 'True'],
              ),
            },
            follow: [
              {
                api: 'Play',
                params: params(
                  ['Valid', 'Card.IsRemembered+YouOwn'],
                  ['ValidZone', 'Exile'],
                  ['ValidSA', 'Instant.cmcLEX,Sorcery.cmcLEX'],
                  ['Controller', 'You'],
                  ['WithoutManaCost', 'True'],
                  ['Optional', 'True'],
                  ['Amount', 'All'],
                ),
              },
              {
                api: 'ChangeZoneAll',
                params: params(
                  ['Origin', 'Exile'],
                  ['Destination', 'Graveyard'],
                  ['ChangeType', 'Card.IsRemembered+YouOwn'],
                ),
              },
              { api: 'Cleanup', params: params(['ClearRemembered', 'True']) },
            ],
            supportingLines: ['SVar:X:Count$xPaid'],
            cleansRemembered: true,
          },
        };
      },
    },
  } satisfies {
    readonly castCopiesOfCardsExiledThisResolutionWithoutPayingManaCosts: ForgeEffectMapping<'castCopiesOfCardsExiledThisResolutionWithoutPayingManaCosts'>;
  },
};
