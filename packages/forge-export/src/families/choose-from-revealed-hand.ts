import type { ForgeEffectMapping } from '../effect-script';
import type { ForgeEffectShape } from '../effect-fields';
import { params } from '../script-text';
import { rejection } from '../rejection';
import { FORGE_CARD_TYPES } from '../vocabulary-map';
export const chooseFromRevealedHandForge = {
  fields: {
    chooseFromRevealedHand: {
      '': 'filter kind outcome target',
      filter:
        'anyOf cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
      'filter.anyOf[]':
        'cardTypes colorless colors excludeCardTypes historic keywords levelUp manaValue maxManaValue maxPower minManaValue names subtypes supertypes',
      outcome: 'kind',
      target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
      'target.filter':
        'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
      'target.restriction': 'counter keyword kind power printedThatHas toughness',
    },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    /**
     * The two linked revealed-hand shapes shipped on Mindclaw Shaman and
     * Shimian Specter. Forge keeps the reveal, choice and use of the chosen
     * object/name in one sub-ability chain, just as the kernel keeps them in one
     * pending record; splitting the link would let a later effect read an
     * unrelated card or leaked name.
     */
    chooseFromRevealedHand: {
      api: 'RevealHand',
      targets: ['targetOpponent', 'triggeringPlayer'],
      deckHas: null,
      script: (effect, ctx) => {
        if (effect.outcome.kind === 'mayCastWithoutPayingManaCost') {
          if (effect.target.kind !== 'targetOpponent') {
            return {
              ok: false,
              rejections: [
                rejection(
                  'UNMAPPED_EFFECT_KIND',
                  ctx.cardId,
                  `${ctx.path}.target`,
                  'Forge revealed-hand free casting is source-attested here only for Mindclaw Shaman targeting an opponent',
                ),
              ],
            };
          }
          const kinds = effect.filter.cardTypes ?? [];
          const unsupported =
            kinds.length !== 2 ||
            !kinds.includes('instant') ||
            !kinds.includes('sorcery') ||
            effect.filter.subtypes !== undefined ||
            effect.filter.supertypes !== undefined ||
            effect.filter.colors !== undefined ||
            effect.filter.colorless !== undefined ||
            effect.filter.historic !== undefined ||
            effect.filter.anyOf !== undefined ||
            effect.filter.keywords !== undefined ||
            effect.filter.maxManaValue !== undefined ||
            effect.filter.minManaValue !== undefined ||
            effect.filter.excludeCardTypes !== undefined ||
            effect.filter.names !== undefined;
          if (unsupported) {
            return {
              ok: false,
              rejections: [
                rejection(
                  'UNMAPPED_EFFECT_KIND',
                  ctx.cardId,
                  `${ctx.path}.filter`,
                  "Forge Play from a revealed hand is source-attested here only for Mindclaw Shaman's instant-or-sorcery ValidSA selector",
                ),
              ],
            };
          }
          return {
            ok: true,
            value: {
              ability: { api: ctx.api, params: ctx.targeting },
              follow: [
                {
                  api: 'Play',
                  params: params(
                    ['Valid', 'Card.TargetedPlayerCtrl'],
                    ['ValidSA', kinds.map((kind) => FORGE_CARD_TYPES[kind]).join(',')],
                    ['ValidZone', 'Hand'],
                    ['WithoutManaCost', 'True'],
                    ['Optional', 'True'],
                  ),
                },
              ],
            },
          };
        }

        if (effect.outcome.kind === 'exileChosen' || effect.outcome.kind === 'exileChosenUntilSourceLeaves') {
          return {
            ok: false,
            rejections: [
              rejection(
                'UNMAPPED_EFFECT_KIND',
                ctx.cardId,
                `${ctx.path}.outcome`,
                'Forge choose-then-exile from a revealed hand has no source-attested mapping yet',
              ),
            ],
          };
        }

        if (effect.target.kind !== 'triggeringPlayer') {
          return {
            ok: false,
            rejections: [
              rejection(
                'UNMAPPED_EFFECT_KIND',
                ctx.cardId,
                `${ctx.path}.target`,
                "Forge remembered-name purging is source-attested here only for Shimian Specter's triggering player",
              ),
            ],
          };
        }

        const excluded = effect.filter.excludeCardTypes ?? [];
        const unsupported =
          excluded.length !== 1 ||
          excluded[0] !== 'land' ||
          effect.filter.cardTypes !== undefined ||
          effect.filter.subtypes !== undefined ||
          effect.filter.supertypes !== undefined ||
          effect.filter.colors !== undefined ||
          effect.filter.colorless !== undefined ||
          effect.filter.historic !== undefined ||
          effect.filter.anyOf !== undefined ||
          effect.filter.keywords !== undefined ||
          effect.filter.maxManaValue !== undefined ||
          effect.filter.minManaValue !== undefined ||
          effect.filter.names !== undefined;
        if (unsupported) {
          return {
            ok: false,
            rejections: [
              rejection(
                'UNMAPPED_EFFECT_KIND',
                ctx.cardId,
                `${ctx.path}.filter`,
                "Forge remembered-name choice is source-attested here only for Shimian Specter's nonland selector",
              ),
            ],
          };
        }
        return {
          ok: true,
          value: {
            ability: { api: ctx.api, params: ctx.targeting },
            follow: [
              {
                api: 'ChooseCard',
                params: params(
                  ['Choices', 'Card.nonLand+OwnedBy TriggeredTarget'],
                  ['ChoiceZone', 'Hand'],
                  ['RememberChosen', 'True'],
                ),
              },
              {
                api: 'ChangeZoneAll',
                params: params(
                  ['Origin', 'Graveyard'],
                  ['Destination', 'Exile'],
                  ['Defined', 'TriggeredTarget'],
                  ['ChangeType', 'Remembered.sameName'],
                ),
              },
              {
                api: 'ChangeZone',
                params: params(
                  ['Origin', 'Hand'],
                  ['Destination', 'Exile'],
                  ['DefinedPlayer', 'TriggeredTarget'],
                  ['ChangeType', 'Remembered.sameName'],
                  ['ChangeNum', 'NumInHand'],
                  ['Chooser', 'You'],
                ),
              },
              {
                api: 'ChangeZone',
                params: params(
                  ['Origin', 'Library'],
                  ['Destination', 'Exile'],
                  ['DefinedPlayer', 'TriggeredTarget'],
                  ['ChangeType', 'Remembered.sameName'],
                  ['ChangeNum', 'NumInLib'],
                  ['Chooser', 'You'],
                  ['Shuffle', 'True'],
                ),
              },
              { api: 'Cleanup', params: params(['ClearRemembered', 'True']) },
            ],
            supportingLines: [
              'SVar:NumInHand:Count$Valid Remembered.sameName+inZoneHand',
              'SVar:NumInLib:Count$Valid Remembered.sameName+inZoneLibrary',
            ],
            cleansRemembered: true,
          },
        };
      },
    },
  } satisfies { readonly chooseFromRevealedHand: ForgeEffectMapping<'chooseFromRevealedHand'> },
};
