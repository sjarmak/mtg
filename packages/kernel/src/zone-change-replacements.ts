/** Live battlefield replacement effects for proposed card zone changes. */
import { printedCardTypes } from '@mtg/dsl';
import type { ReplaceableEvent, ReplacementEffect } from './replacement-effects';
import { abilitiesOf, hasCardType } from './layers';
import { staticPlayerRuleInstances } from './player-rules';
import type { GameState } from './state';
import { lookupObject } from './object-table';

type ZoneChangeEvent = Extract<ReplaceableEvent, { readonly kind: 'zoneChange' }>;

/**
 * Derives replacements at the event rather than registering them on entry.
 *
 * That keeps the source controller and its layer-derived abilities live. A
 * control change, copy effect, layer-6 ability removal, or source departure is
 * therefore visible at the same CR 614 choke point as the proposed move.
 */
export function zoneChangeReplacementsFor(
  state: GameState,
  event: ZoneChangeEvent,
): readonly ReplacementEffect[] {
  const object = lookupObject(state.objects, event.oid);
  if (object === undefined) return [];
  const isInstantOrSorceryCard =
    object.token === false && (object.card.kind === 'instant' || object.card.kind === 'sorcery');
  const isNontokenCreatureOrCreatureCard =
    object.token === false &&
    (event.from === 'battlefield'
      ? hasCardType(state, event.oid, 'creature')
      : printedCardTypes(object.card).includes('creature'));
  const rules = [
    ...(object.token === false
      ? staticPlayerRuleInstances(state, event.owner, 'cardsToGraveyardAreExiled')
      : []),
    ...(isNontokenCreatureOrCreatureCard
      ? staticPlayerRuleInstances(state, event.owner, 'creatureCardsToGraveyardAreExiled')
      : []),
    ...staticPlayerRuleInstances(state, event.owner, 'cardsOrTokensToGraveyardAreExiled'),
    ...(isInstantOrSorceryCard
      ? staticPlayerRuleInstances(state, event.owner, 'instantOrSorceryCardsToGraveyardAreExiled')
      : []),
  ];
  const selfShuffle =
    event.destination === 'graveyard' &&
    !object.token &&
    (event.from === 'battlefield' ? abilitiesOf(state, event.oid) : object.card.abilities).some(
      (ability) =>
        ability.kind === 'static' &&
        ability.scope === 'self' &&
        ability.modification.kind === 'shuffleIntoLibraryInsteadOfGraveyard',
    )
      ? [
          {
            id: `self:${event.oid}:${object.incarnation ?? 0}:graveyard-shuffle-into-library`,
            sourceOid: event.oid,
            controller: object.owner,
            timestamp: Number.MAX_SAFE_INTEGER,
            duration: 'whileOnBattlefield' as const,
            selfReplacement: true,
            trigger: {
              kind: 'zoneChange' as const,
              owner: event.owner,
              from: null,
              destination: 'graveyard' as const,
              cardOnly: true,
              onlyOid: event.oid,
            },
            modification: {
              kind: 'moveToZone' as const,
              destination: 'library' as const,
              shuffleIntoLibrary: true as const,
            },
          },
        ]
      : [];
  const selfExileOnDie =
    event.from === 'battlefield' &&
    event.destination === 'graveyard' &&
    abilitiesOf(state, event.oid).some(
      (ability) =>
        ability.kind === 'static' &&
        ability.scope === 'self' &&
        ability.modification.kind === 'exileInsteadOfDying',
    )
      ? [
          {
            id: `self:${event.oid}:${object.incarnation ?? 0}:exile-instead-of-dying`,
            sourceOid: event.oid,
            controller: object.controller,
            timestamp: Number.MAX_SAFE_INTEGER,
            duration: 'whileOnBattlefield' as const,
            selfReplacement: true,
            trigger: {
              kind: 'zoneChange' as const,
              owner: event.owner,
              from: 'battlefield' as const,
              destination: 'graveyard' as const,
              cardOnly: false,
              onlyOid: event.oid,
            },
            modification: {
              kind: 'moveToZone' as const,
              destination: 'exile' as const,
            },
          },
        ]
      : [];
  const uncastCreatureExile =
    event.destination === 'battlefield' &&
    event.from !== 'stack' &&
    state.turn.exileUncastEnteringCreaturesThisTurn === true &&
    printedCardTypes(object.card).includes('creature')
      ? [
          {
            id: `turn:uncast-creature-exile:${event.oid}:${object.incarnation ?? 0}`,
            sourceOid: event.oid,
            controller: event.owner,
            timestamp: Number.MAX_SAFE_INTEGER,
            duration: 'endOfTurn' as const,
            selfReplacement: false,
            trigger: {
              kind: 'zoneChange' as const,
              owner: event.owner,
              from: event.from,
              destination: 'battlefield' as const,
              cardOnly: false,
              onlyOid: event.oid,
            },
            modification: {
              kind: 'moveToZone' as const,
              destination: 'exile' as const,
            },
          },
        ]
      : [];
  const staticReplacements: ReplacementEffect[] = [
    ...selfShuffle,
    ...selfExileOnDie,
    ...uncastCreatureExile,
    ...rules.map(({ sourceOid, sourceController, abilityIndex, timestamp }): ReplacementEffect => {
      const ability = abilitiesOf(state, sourceOid)[abilityIndex];
      const includesTokens =
        ability?.kind === 'staticPlayerRule' && ability.rule === 'cardsOrTokensToGraveyardAreExiled';
      return {
        id: `static:${sourceOid}:${lookupObject(state.objects, sourceOid)?.incarnation ?? 0}:${abilityIndex}:graveyard-exile`,
        sourceOid,
        controller: sourceController,
        timestamp,
        duration: 'whileOnBattlefield',
        selfReplacement: false,
        trigger: {
          kind: 'zoneChange',
          owner: event.owner,
          from: null,
          destination: 'graveyard',
          cardOnly: !includesTokens,
        },
        modification: { kind: 'moveToZone', destination: 'exile' },
      };
    }),
  ];
  const selfDeathExile: ReplacementEffect[] =
    event.destination === 'graveyard'
      ? (event.from === 'battlefield' ? abilitiesOf(state, event.oid) : object.card.abilities).flatMap(
          (ability, abilityIndex) =>
            ability.kind === 'static' &&
            ability.scope === 'self' &&
            ability.modification.kind === 'exileInsteadOfDying' &&
            (event.from === 'battlefield' || ability.modification.fromAnywhere === true)
              ? [
                  {
                    id: `self:${event.oid}:${object.incarnation ?? 0}:${abilityIndex}:exile-instead-of-dying`,
                    sourceOid: event.oid,
                    controller: object.controller,
                    timestamp: object.battlefieldTimestamp ?? 0,
                    duration: 'whileOnBattlefield' as const,
                    selfReplacement: true,
                    trigger: {
                      kind: 'zoneChange' as const,
                      owner: event.owner,
                      from: ability.modification.fromAnywhere === true ? null : ('battlefield' as const),
                      destination: 'graveyard' as const,
                      cardOnly: false,
                    },
                    modification: { kind: 'moveToZone' as const, destination: 'exile' as const },
                  },
                ]
              : [],
        )
      : [];
  const linked =
    event.from === 'battlefield' && event.destination === 'graveyard'
      ? (state.turn.damageLinkedDeathExileThisTurn ?? []).find(
          (entry) => entry.oid === event.oid && entry.incarnation === (object.incarnation ?? 0),
        )
      : undefined;
  if (linked === undefined) return [...staticReplacements, ...selfDeathExile];
  const linkedReplacement: ReplacementEffect = {
    id: `turn:${linked.sourceOid}:${linked.sourceIncarnation}:${linked.oid}:${linked.incarnation}:graveyard-exile`,
    sourceOid: linked.sourceOid,
    controller: linked.controller,
    timestamp: linked.timestamp,
    duration: 'endOfTurn',
    selfReplacement: false,
    trigger: {
      kind: 'zoneChange',
      owner: event.owner,
      from: 'battlefield',
      destination: 'graveyard',
      cardOnly: false,
    },
    modification: { kind: 'moveToZone', destination: 'exile' },
  };
  return [...staticReplacements, ...selfDeathExile, linkedReplacement];
}
