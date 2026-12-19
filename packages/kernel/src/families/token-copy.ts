import { ZERO_MANA_COST, type Card, type Color, type EffectOf } from '@mtg/dsl';
import { onlyObject, type AbilityChangeEffect, type CopyEffect } from '../continuous';
import type { EffectExecution } from '../effects';
import { continuousEffectId } from '../ids';
import { copiableValuesOf } from '../layers';
import { lookupObject } from '../object-table';
import { scheduleTokenDeparture } from '../token-departure';
import { withState } from '../trace';
import { createCopiedToken, moveObject, tryObject } from '../zones';

function buildCopiedTokenCard(sourceCard: Card, effect: EffectOf<'createTokenCopy'>): Card {
  const existingSubtypes = sourceCard.subtypes ?? [];
  const extraSubtypes = (effect.addSubtypes ?? []).filter((s) => !existingSubtypes.includes(s));
  const mergedSubtypes = [...existingSubtypes, ...extraSubtypes];
  const nextColors: readonly Color[] = effect.colors !== undefined ? [...effect.colors] : sourceCard.colors;

  const nextSupertypes =
    effect.notLegendary === true
      ? sourceCard.supertypes.filter((s) => s !== 'legendary')
      : sourceCard.supertypes;
  const nextKeywords =
    effect.grantHaste === true && !sourceCard.keywords.includes('haste')
      ? [...sourceCard.keywords, 'haste' as const]
      : sourceCard.keywords;

  if (sourceCard.kind === 'creature') {
    const { characteristicPowerToughness: _cpt, ...rest } = sourceCard;
    return {
      ...rest,
      supertypes: [...nextSupertypes],
      keywords: [...nextKeywords],
      colors: [...nextColors],
      subtypes: mergedSubtypes,
      ...(effect.power !== undefined ? { power: effect.power } : {}),
      ...(effect.toughness !== undefined ? { toughness: effect.toughness } : {}),
      ...(effect.power === undefined && effect.toughness === undefined && _cpt !== undefined
        ? { characteristicPowerToughness: _cpt }
        : {}),
      ...(effect.removeManaCost === true ? { manaCost: ZERO_MANA_COST } : {}),
    };
  }
  return {
    ...sourceCard,
    supertypes: [...nextSupertypes],
    keywords: [...nextKeywords],
    colors: [...nextColors],
    subtypes: mergedSubtypes,
    ...(effect.removeManaCost === true && 'manaCost' in sourceCard ? { manaCost: ZERO_MANA_COST } : {}),
  } as Card;
}

function grantHasteUntilEndOfTurn(
  trace: Parameters<EffectExecution<'createTokenCopy'>['apply']>[1]['trace'],
  sourceOid: Parameters<EffectExecution<'createTokenCopy'>['apply']>[1]['sourceOid'],
  tokenOids: readonly Parameters<EffectExecution<'createTokenCopy'>['apply']>[1]['sourceOid'][],
) {
  if (tokenOids.length === 0) return trace;
  let counter = trace.state.nextId;
  const added: AbilityChangeEffect[] = [];
  for (const oid of tokenOids) {
    counter += 1;
    added.push({
      id: continuousEffectId(counter),
      sourceOid,
      duration: 'endOfTurn',
      timestamp: counter,
      affects: onlyObject(oid),
      enabledWhile: null,
      kind: 'abilityChange',
      layer: '6',
      addKeywords: ['haste'],
      removeKeywords: [],
      addKeywordAbilities: [],
      removeKeywordAbilities: [],
      addAbilities: [],
      prohibitActivation: false,
      removeAll: false,
    });
  }
  return withState(trace, {
    ...trace.state,
    nextId: counter,
    continuous: [...trace.state.continuous, ...added],
  });
}

export const tokenCopyExecution = {
  createTokenCopy: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const cardsToCopy: Card[] = [];

      if (effect.fromPaidExile === true) {
        if (ctx.paidExileCard !== undefined) {
          const count = effect.count ?? 1;
          for (let i = 0; i < count; i += 1) {
            cardsToCopy.push(ctx.paidExileCard);
          }
        }
      } else if (effect.source === undefined) {
        if (ctx.target?.kind === 'permanent') {
          const obj = tryObject(current.state, ctx.target.oid);
          if (obj !== undefined && obj.zone === 'battlefield') {
            const copied = copiableValuesOf(current.state, obj.oid);
            const count = effect.count ?? 1;
            for (let i = 0; i < count; i += 1) {
              cardsToCopy.push(copied);
            }
          }
        }
      } else if (effect.source === 'self') {
        const card = ctx.sourceCard ?? tryObject(current.state, ctx.sourceOid)?.card;
        if (card !== undefined) cardsToCopy.push(card);
      } else if (effect.source === 'exileTargetFromGraveyard') {
        const target = ctx.target;
        if (target?.kind === 'permanent') {
          const obj = lookupObject(current.state.objects, target.oid);
          if (obj !== undefined && obj.zone === 'graveyard') {
            cardsToCopy.push(obj.card);
            current = moveObject(current, obj.oid, 'exile');
          }
        }
      } else if (effect.source === 'exileFromYourGraveyard') {
        const gy = current.state.players[ctx.controller].graveyard;
        const candidates = gy
          .map((oid) => lookupObject(current.state.objects, oid))
          .filter((obj): obj is NonNullable<typeof obj> => obj !== undefined && obj.card.kind === 'creature')
          .sort((a, b) => {
            const pa = a.card.kind === 'creature' ? a.card.power : 0;
            const pb = b.card.kind === 'creature' ? b.card.power : 0;
            return pb - pa || (a.oid < b.oid ? -1 : 1);
          });
        const best = candidates[0];
        if (best !== undefined) {
          cardsToCopy.push(best.card);
          current = moveObject(current, best.oid, 'exile');
        }
      } else if (effect.source === 'exileXFromYourGraveyard') {
        const targets = ctx.multiTarget ?? (ctx.target !== null ? [ctx.target] : []);
        for (const t of targets) {
          if (t.kind !== 'permanent') continue;
          const obj = lookupObject(current.state.objects, t.oid);
          if (obj !== undefined && obj.zone === 'graveyard' && obj.owner === ctx.controller) {
            cardsToCopy.push(obj.card);
            current = moveObject(current, obj.oid, 'exile');
          }
        }
      }

      if (cardsToCopy.length === 0) return current;
      const eventStart = current.events.length;
      for (const sourceCard of cardsToCopy) {
        current = createCopiedToken(current, ctx.controller, buildCopiedTokenCard(sourceCard, effect));
      }
      if (effect.hasteUntilEndOfTurn === true) {
        const created = current.events
          .slice(eventStart)
          .flatMap((event) => (event.type === 'tokenCreated' ? [event.oid] : []));
        current = grantHasteUntilEndOfTurn(current, ctx.sourceOid, created);
      }
      if (effect.delayedDeparture !== undefined) {
        const created = current.events
          .slice(eventStart)
          .flatMap((event) => (event.type === 'tokenCreated' ? [event.oid] : []));
        const sourceCard =
          ctx.delayedSourceCard ?? ctx.sourceCard ?? tryObject(current.state, ctx.sourceOid)?.card;
        current = scheduleTokenDeparture(
          current,
          {
            sourceOid: ctx.sourceOid,
            sourceCard,
            sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
            controller: ctx.controller,
          },
          {
            when: 'nextEndStep',
            action: effect.delayedDeparture === 'sacrificeAtNextEndStep' ? 'sacrifice' : 'exile',
          },
          created,
        );
      }
      return current;
    },
  },
  becomeCopyOfTargetUntilEndOfTurn: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      const target = tryObject(ctx.trace.state, ctx.target.oid);
      if (source?.zone !== 'battlefield' || target?.zone !== 'battlefield') return ctx.trace;
      const counter = ctx.trace.state.nextId + 1;
      const copyEffect: CopyEffect = {
        id: continuousEffectId(counter),
        sourceOid: ctx.sourceOid,
        duration: 'endOfTurn',
        timestamp: counter,
        affects: onlyObject(ctx.sourceOid),
        enabledWhile: null,
        kind: 'copy',
        layer: '1',
        copyOf: target.oid,
      };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: counter,
        continuous: [...ctx.trace.state.continuous, copyEffect],
      });
    },
  },
} satisfies {
  readonly createTokenCopy: EffectExecution<'createTokenCopy'>;
  readonly becomeCopyOfTargetUntilEndOfTurn: EffectExecution<'becomeCopyOfTargetUntilEndOfTurn'>;
};
