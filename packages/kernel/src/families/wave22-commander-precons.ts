/**
 * General CR-faithful kernel executions and resolution pauses for Wave 22
 * Commander precon mechanics (Undead Unleashed & Veloci-ramp-tor).
 */
import { cardManaValue, isCastable, printedCardTypes, type EffectOf } from '@mtg/dsl';
import { placeCounters } from '../counters';
import { gainLife } from '../damage';
import { sacrificePermanent } from '../destruction';
import { fightCreatures, type EffectExecution } from '../effects';
import { continuousEffectId, type ObjectId, type PlayerId } from '../ids';
import { onlyObject } from '../continuous';
import { abilitiesOf, controllerOf, hasCardType, hasSubtype, toughnessOf } from '../layers';
import { nextUint32 } from '../rng';
import type { ContinuousEffect } from '../continuous';
import type { PendingFreeCast } from '../state';
import { emit, playerOf, withState } from '../trace';
import { withObjects } from '../object-table';
import { withTurn } from '../turn';
import {
  createToken,
  drawCards,
  millCards,
  moveObject,
  moveObjectsToBattlefieldSimultaneously,
  putOnLibrary,
  tryObject,
} from '../zones';
import type { ResolutionPause } from './pause';
import { pauseWithChoice } from './wave18h-resolution-choices';

type Wave22Effect = EffectOf<'wave22CommanderAction'>;

function putCardsOnBottomRandom(
  trace: Parameters<typeof putOnLibrary>[0],
  oids: readonly ObjectId[],
): Parameters<typeof putOnLibrary>[0] {
  if (oids.length === 0) return trace;
  const out = [...oids];
  let currentRng = trace.state.rng;
  for (let i = out.length - 1; i > 0; i -= 1) {
    const [val, nextRng] = nextUint32(currentRng);
    currentRng = nextRng;
    const j = val % (i + 1);
    const tmp = out[i]!;
    out[i] = out[j]!;
    out[j] = tmp;
  }
  let current = withState(trace, { ...trace.state, rng: currentRng });
  for (const oid of out) {
    if (tryObject(current.state, oid)?.zone === 'library') {
      current = putOnLibrary(current, oid, 'bottom');
    }
  }
  return current;
}

export function resolveLabReveal(
  trace: Parameters<typeof putOnLibrary>[0],
  controller: PlayerId,
  subtype: string,
  sacrificedCount: number,
): Parameters<typeof putOnLibrary>[0] {
  if (sacrificedCount <= 0) return trace;
  const lib = [...playerOf(trace.state, controller).library];
  const hits: ObjectId[] = [];
  const missed: ObjectId[] = [];
  for (const oid of lib) {
    const obj = tryObject(trace.state, oid);
    if (obj === undefined) continue;
    if (obj.card.kind === 'creature' && obj.card.subtypes.includes(subtype)) {
      hits.push(oid);
      if (hits.length >= sacrificedCount) break;
    } else {
      missed.push(oid);
    }
  }
  let current =
    hits.length === 0
      ? trace
      : moveObjectsToBattlefieldSimultaneously(
          trace,
          hits.map((oid) => ({ oid, entry: { controller } })),
        );
  current = putCardsOnBottomRandom(current, missed);
  return current;
}

export function creatureCardsInGraveyard(
  state: Parameters<ResolutionPause>[0]['current']['state'],
  player: PlayerId,
): readonly ObjectId[] {
  return playerOf(state, player).graveyard.filter((oid) => tryObject(state, oid)?.card.kind === 'creature');
}

export function resolveGhoulsNightOut(
  trace: Parameters<typeof moveObjectsToBattlefieldSimultaneously>[0],
  controller: PlayerId,
  sourceOid: ObjectId,
  chosenOids: readonly ObjectId[],
): Parameters<typeof moveObjectsToBattlefieldSimultaneously>[0] {
  const valid = chosenOids.filter((oid) => {
    const obj = tryObject(trace.state, oid);
    return obj !== undefined && obj.zone === 'graveyard' && obj.card.kind === 'creature';
  });
  if (valid.length === 0) return trace;
  let moved = trace;
  for (const oid of valid) {
    moved = moveObject(moved, oid, 'battlefield', { controller });
  }
  let counter = moved.state.nextId;
  const added: ContinuousEffect[] = [];
  for (const oid of valid) {
    const obj = tryObject(moved.state, oid);
    if (obj?.zone !== 'battlefield') continue;
    const affects = onlyObject(oid);
    const common = {
      affects,
      duration: 'whileSubjectRemains' as const,
      sourceOid,
      enabledWhile: null,
    };
    added.push(
      {
        ...common,
        id: continuousEffectId(counter),
        timestamp: counter,
        kind: 'colorChange',
        layer: '5',
        setColors: null,
        addColors: ['B'],
      },
      {
        ...common,
        id: continuousEffectId(counter + 1),
        timestamp: counter + 1,
        kind: 'typeChange',
        layer: '4',
        addTypes: [],
        removeTypes: [],
        addSubtypes: ['Zombie'],
        removeAllSubtypes: false,
      },
      {
        ...common,
        id: continuousEffectId(counter + 2),
        timestamp: counter + 2,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        removeKeywords: [],
        addKeywordAbilities: [{ kind: 'decayed' }],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
      },
    );
    counter += 3;
  }
  if (added.length === 0) return moved;
  let current = withState(moved, {
    ...moved.state,
    nextId: counter,
    continuous: [...moved.state.continuous, ...added],
  });
  for (const record of added) {
    if (record.kind === 'typeChange' && record.affects.oids !== null && record.affects.oids.length === 1) {
      current = emit(current, {
        type: 'subtypeAdded',
        id: record.id,
        targetOid: record.affects.oids[0]!,
        subtype: 'Zombie',
        layer: '4',
      });
    }
  }
  return current;
}

export function resolveShadowKinCopy(
  trace: Parameters<typeof moveObject>[0],
  sourceOid: ObjectId,
  sourceBattlefieldIncarnation: number | undefined,
  exileOid: ObjectId,
): Parameters<typeof moveObject>[0] {
  const targetObj = tryObject(trace.state, exileOid);
  if (targetObj === undefined || targetObj.zone !== 'graveyard' || targetObj.card.kind !== 'creature') {
    return trace;
  }
  const afterExile = moveObject(trace, exileOid, 'exile');
  const source = tryObject(afterExile.state, sourceOid);
  if (
    source?.zone !== 'battlefield' ||
    (sourceBattlefieldIncarnation !== undefined && (source.incarnation ?? 0) !== sourceBattlefieldIncarnation)
  ) {
    return afterExile;
  }
  const selfAbility =
    abilitiesOf(afterExile.state, sourceOid).find(
      (ab) =>
        ab.kind === 'triggered' &&
        ab.effects.some(
          (e) =>
            e.kind === 'wave22CommanderAction' &&
            e.mode === 'eachPlayerMillsMayExileCreatureBecomeCopyExceptSelfAbility',
        ),
    ) ?? source.card.abilities[0];
  const timestamp = afterExile.state.nextId;
  const common = {
    timestamp,
    sourceOid,
    duration: 'permanent' as const,
    affects: onlyObject(sourceOid),
    enabledWhile: null,
  };
  const copyEffect: ContinuousEffect = {
    ...common,
    id: continuousEffectId(timestamp),
    kind: 'copy',
    layer: '1',
    copyOf: exileOid,
  };
  const keepAbilityEffects: ContinuousEffect[] =
    selfAbility === undefined
      ? []
      : [
          {
            ...common,
            id: continuousEffectId(timestamp + 1),
            timestamp: timestamp + 1,
            kind: 'abilityChange',
            layer: '6',
            addKeywords: [],
            addKeywordAbilities: [],
            removeKeywords: [],
            removeKeywordAbilities: [],
            addAbilities: [selfAbility],
            prohibitActivation: false,
            removeAll: false,
          },
        ];
  return withState(afterExile, {
    ...afterExile.state,
    nextId: timestamp + 1 + keepAbilityEffects.length,
    continuous: [...afterExile.state.continuous, copyEffect, ...keepAbilityEffects],
  });
}

function linkExiledCardToSource(
  trace: Parameters<typeof moveObject>[0],
  sourceOid: ObjectId,
  cardOid: ObjectId,
  alsoReturnOnDeparture: boolean,
): Parameters<typeof moveObject>[0] {
  const afterExile = moveObject(trace, cardOid, 'exile');
  const exiled = tryObject(afterExile.state, cardOid);
  const source = tryObject(afterExile.state, sourceOid);
  if (exiled?.zone !== 'exile' || source?.zone !== 'battlefield') return afterExile;
  const linkId = afterExile.state.nextLinkedExileId ?? 0;
  const nextExiled = { ...exiled, linkedExileId: linkId };
  const nextSource = {
    ...source,
    linkedExile: [...(source.linkedExile ?? []), { oid: exiled.oid, linkId }],
    ...(alsoReturnOnDeparture
      ? {
          returnFromExileOnDeparture: [
            ...(source.returnFromExileOnDeparture ?? []),
            { oid: exiled.oid, incarnation: exiled.incarnation ?? 0, destination: 'battlefield' as const },
          ],
        }
      : {}),
  };
  return withState(afterExile, {
    ...afterExile.state,
    nextLinkedExileId: linkId + 1,
    objects: withObjects(afterExile.state.objects, {
      [exiled.oid]: nextExiled,
      [source.oid]: nextSource,
    }),
  });
}

function runDiscover(
  trace: Parameters<typeof moveObject>[0],
  controller: PlayerId,
  sourceOid: ObjectId,
  maxMv: number,
): Parameters<typeof moveObject>[0] {
  let current = trace;
  const lib = [...playerOf(current.state, controller).library];
  let hitOid: ObjectId | undefined;
  const missed: ObjectId[] = [];
  for (const oid of lib) {
    const obj = tryObject(current.state, oid);
    if (obj === undefined) continue;
    current = moveObject(current, oid, 'exile');
    const isLand = printedCardTypes(obj.card).includes('land');
    if (!isLand && cardManaValue(obj.card) <= maxMv) {
      hitOid = oid;
      break;
    }
    missed.push(oid);
  }
  current = putCardsOnBottomRandom(current, missed);
  if (hitOid !== undefined) {
    const hitObj = tryObject(current.state, hitOid);
    if (hitObj?.zone === 'exile' && isCastable(hitObj.card)) {
      const pendingFreeCast: PendingFreeCast = {
        player: controller,
        oid: hitOid,
        from: 'exile',
        optional: true,
        toHandOnDecline: true,
        sourceOid,
        controller,
        remaining: [],
        x: null,
        objectToGraveyard: null,
        tally: { exiled: 0, exiledPermanents: 0, damage: 0, lifeLost: 0 },
        deferredTriggers: [],
      };
      return withState(
        current,
        withTurn({ ...current.state, pendingFreeCast }, { awaiting: 'freeCast', awaitingPlayer: controller }),
      );
    }
    if (hitObj?.zone === 'exile') {
      current = moveObject(current, hitOid, 'hand');
    }
  }
  return current;
}

export const wave22CommanderPreconsExecution = {
  wave22CommanderAction: {
    recheck: 'printedMode',
    apply: (effect: Wave22Effect, ctx) => {
      switch (effect.mode) {
        case 'targetPlayerCreateTokens': {
          const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : ctx.controller;
          const x = Math.max(0, ctx.x ?? 0);
          if (x <= 0) return ctx.trace;
          const tokenSpec = {
            name: (effect.tokenSubtypes ?? ['Zombie'])[0] ?? 'Zombie',
            power: effect.tokenPower ?? 2,
            toughness: effect.tokenToughness ?? 2,
            colors: [effect.tokenColor ?? 'B'],
            subtypes: [...(effect.tokenSubtypes ?? ['Zombie'])],
            keywords: [],
          };
          let current = ctx.trace;
          for (let i = 0; i < x; i += 1) {
            current = createToken(current, targetPlayer, tokenSpec);
          }
          return current;
        }

        case 'pumpCreaturePerReferencedPlayerSubtype': {
          if (ctx.target?.kind !== 'permanent') return ctx.trace;
          const targetOid = ctx.target.oid;
          if (tryObject(ctx.trace.state, targetOid)?.zone !== 'battlefield') return ctx.trace;
          const refPlayer = ctx.referentPlayer ?? ctx.controller;
          const sub = effect.subtype ?? 'Zombie';
          const count = ctx.trace.state.battlefield.filter(
            (oid) =>
              controllerOf(ctx.trace.state, oid) === refPlayer && hasSubtype(ctx.trace.state, oid, sub),
          ).length;
          if (count === 0) return ctx.trace;
          const pd = (effect.powerDelta ?? -1) * count;
          const td = (effect.toughnessDelta ?? -1) * count;
          const timestamp = ctx.trace.state.nextId;
          const record: ContinuousEffect & { readonly kind: 'ptMod' } = {
            id: continuousEffectId(timestamp),
            timestamp,
            sourceOid: ctx.sourceOid,
            duration: 'endOfTurn',
            affects: onlyObject(targetOid),
            enabledWhile: null,
            kind: 'ptMod',
            layer: '7c',
            power: pd,
            toughness: td,
          };
          return emit(
            withState(ctx.trace, {
              ...ctx.trace.state,
              nextId: timestamp + 1,
              continuous: [...ctx.trace.state.continuous, record],
            }),
            {
              type: 'continuousEffectAdded',
              id: record.id,
              targetOid,
              power: record.power,
              toughness: record.toughness,
              layer: record.layer,
            },
          );
        }

        case 'sacrificeSubtypeRevealSubtypeCreatures': {
          const x = Math.max(0, ctx.x ?? 0);
          if (x <= 0) return ctx.trace;
          const sub = effect.subtype ?? 'Zombie';
          const zombies = ctx.trace.state.battlefield
            .filter(
              (oid) =>
                controllerOf(ctx.trace.state, oid) === ctx.controller &&
                hasSubtype(ctx.trace.state, oid, sub),
            )
            .slice(0, x);
          let current = ctx.trace;
          let sacrificed = 0;
          for (const oid of zombies) {
            const beforeZone = tryObject(current.state, oid)?.zone;
            current = sacrificePermanent(current, oid, ctx.controller);
            if (beforeZone === 'battlefield' && tryObject(current.state, oid)?.zone !== 'battlefield') {
              sacrificed += 1;
            }
          }
          return resolveLabReveal(current, ctx.controller, sub, sacrificed);
        }

        case 'forEachPlayerChooseGraveyardCreaturePutUnderYourControlWithDecayed': {
          const p0 = creatureCardsInGraveyard(ctx.trace.state, 0).slice(0, 1);
          const p1 = creatureCardsInGraveyard(ctx.trace.state, 1).slice(0, 1);
          return resolveGhoulsNightOut(ctx.trace, ctx.controller, ctx.sourceOid, [...p0, ...p1]);
        }

        case 'putRandomLinkedExileCardIntoOwnersHand': {
          const source = tryObject(ctx.trace.state, ctx.sourceOid);
          const refs = ctx.sourceLinkedExile ?? source?.linkedExile ?? source?.lastKnownLinkedExile ?? [];
          const eligible = refs.filter((ref) => {
            const obj = tryObject(ctx.trace.state, ref.oid);
            return obj !== undefined && obj.zone === 'exile' && obj.linkedExileId === ref.linkId;
          });
          if (eligible.length === 0) return ctx.trace;
          const [val, nextRng] = nextUint32(ctx.trace.state.rng);
          const picked = eligible[val % eligible.length]!;
          const withRng = withState(ctx.trace, { ...ctx.trace.state, rng: nextRng });
          return moveObject(withRng, picked.oid, 'hand');
        }

        case 'exileSacrificedTriggeringCreatureOrPutCounterIfToken': {
          const trigOid = ctx.triggeringCreature;
          if (trigOid === undefined) return ctx.trace;
          const trigObj = tryObject(ctx.trace.state, trigOid);
          const wasToken = ctx.triggeringCreatureWasToken === true || trigObj?.token === true;
          let current = ctx.trace;
          if (
            !wasToken &&
            trigObj !== undefined &&
            trigObj.zone === 'graveyard' &&
            !trigObj.token &&
            (ctx.triggeringCreatureIncarnation === undefined ||
              trigObj.incarnation === ctx.triggeringCreatureIncarnation + 1)
          ) {
            const src = tryObject(current.state, ctx.sourceOid);
            const sourceStillHere =
              src?.zone === 'battlefield' &&
              (ctx.sourceBattlefieldIncarnation === undefined ||
                (src.incarnation ?? 0) === ctx.sourceBattlefieldIncarnation);
            current = sourceStillHere
              ? linkExiledCardToSource(current, ctx.sourceOid, trigOid, false)
              : moveObject(current, trigOid, 'exile');
          }
          if (wasToken) {
            const src = tryObject(current.state, ctx.sourceOid);
            if (
              src?.zone === 'battlefield' &&
              (ctx.sourceBattlefieldIncarnation === undefined ||
                (src.incarnation ?? 0) === ctx.sourceBattlefieldIncarnation)
            ) {
              current = placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', 1, ctx.controller);
            }
          }
          return current;
        }

        case 'returnLinkedExiledCardsToBattlefieldUnderYourControl': {
          const source = tryObject(ctx.trace.state, ctx.sourceOid);
          const refs = ctx.sourceLinkedExile ?? source?.lastKnownLinkedExile ?? source?.linkedExile ?? [];
          const returns = refs.flatMap((ref) => {
            const obj = tryObject(ctx.trace.state, ref.oid);
            return obj !== undefined && obj.zone === 'exile' && obj.linkedExileId === ref.linkId && !obj.token
              ? [{ oid: ref.oid, entry: { controller: ctx.controller } }]
              : [];
          });
          return returns.length === 0
            ? ctx.trace
            : moveObjectsToBattlefieldSimultaneously(ctx.trace, returns);
        }

        case 'eachPlayerMillsMayExileCreatureBecomeCopyExceptSelfAbility': {
          const n = effect.count ?? 3;
          let current = millCards(ctx.trace, 0, n);
          current = millCards(current, 1, n);
          return current;
        }

        case 'selfFightsUpToOneTargetCreatureYouDontControl': {
          if (ctx.target?.kind !== 'permanent') return ctx.trace;
          const src = tryObject(ctx.trace.state, ctx.sourceOid);
          if (
            src?.zone !== 'battlefield' ||
            (ctx.sourceBattlefieldIncarnation !== undefined &&
              (src.incarnation ?? 0) !== ctx.sourceBattlefieldIncarnation)
          ) {
            return ctx.trace;
          }
          return fightCreatures(ctx.trace, ctx.sourceOid, ctx.target.oid);
        }

        case 'forEachOpponentExileUpToOneNonlandUntilSourceLeaves': {
          if (ctx.target?.kind !== 'permanent') return ctx.trace;
          const src = tryObject(ctx.trace.state, ctx.sourceOid);
          if (
            src?.zone !== 'battlefield' ||
            (ctx.sourceBattlefieldIncarnation !== undefined &&
              (src.incarnation ?? 0) !== ctx.sourceBattlefieldIncarnation)
          ) {
            return ctx.trace;
          }
          const targetObj = tryObject(ctx.trace.state, ctx.target.oid);
          if (targetObj?.zone !== 'battlefield' || targetObj.oid === ctx.sourceOid) return ctx.trace;
          return linkExiledCardToSource(ctx.trace, ctx.sourceOid, targetObj.oid, true);
        }

        case 'putExiledWithSourceMvXIntoGraveyardAndGainLife': {
          if (ctx.target?.kind !== 'card') return ctx.trace;
          const obj = tryObject(ctx.trace.state, ctx.target.oid);
          if (obj === undefined || obj.zone !== 'exile') return ctx.trace;
          let current = moveObject(ctx.trace, obj.oid, 'graveyard');
          const x = Math.max(0, ctx.x ?? 0);
          if (x > 0) current = gainLife(current, ctx.controller, x, false);
          return current;
        }

        case 'mayDiscoverSelfToughness': {
          const obj = tryObject(ctx.trace.state, ctx.sourceOid);
          const t = Math.max(
            0,
            ctx.referentToughness ??
              obj?.lastKnownSourceCharacteristics?.toughness ??
              (ctx.triggeringCreature !== undefined
                ? toughnessOf(ctx.trace.state, ctx.triggeringCreature)
                : undefined) ??
              (obj?.card.kind === 'creature' ? obj.card.toughness : 0),
          );
          return runDiscover(ctx.trace, ctx.controller, ctx.sourceOid, t);
        }

        case 'drawPerOtherControlledSubtype': {
          const sub = effect.subtype ?? 'Dinosaur';
          const count = ctx.trace.state.battlefield.filter(
            (oid) =>
              oid !== ctx.sourceOid &&
              controllerOf(ctx.trace.state, oid) === ctx.controller &&
              hasSubtype(ctx.trace.state, oid, sub),
          ).length;
          return count > 0 ? drawCards(ctx.trace, ctx.controller, count) : ctx.trace;
        }

        case 'nextSpellOfChosenTypeFlashThisTurn': {
          const src = tryObject(ctx.trace.state, ctx.sourceOid);
          const subtype = src?.chosenCreatureType;
          if (subtype === undefined) return ctx.trace;
          const existing = ctx.trace.state.turn.nextChosenTypeFlashPermissions ?? [];
          return withState(
            ctx.trace,
            withTurn(ctx.trace.state, {
              nextChosenTypeFlashPermissions: [...existing, { player: ctx.controller, subtype }],
            }),
          );
        }

        case 'pumpSelfPerControlledLand': {
          const src = tryObject(ctx.trace.state, ctx.sourceOid);
          if (src?.zone !== 'battlefield') return ctx.trace;
          const count = ctx.trace.state.battlefield.filter(
            (oid) =>
              controllerOf(ctx.trace.state, oid) === ctx.controller &&
              hasCardType(ctx.trace.state, oid, 'land'),
          ).length;
          if (count <= 0) return ctx.trace;
          const timestamp = ctx.trace.state.nextId;
          const record: ContinuousEffect & { readonly kind: 'ptMod' } = {
            id: continuousEffectId(timestamp),
            timestamp,
            sourceOid: ctx.sourceOid,
            duration: 'endOfTurn',
            affects: onlyObject(ctx.sourceOid),
            enabledWhile: null,
            kind: 'ptMod',
            layer: '7c',
            power: (effect.powerDelta ?? 1) * count,
            toughness: (effect.toughnessDelta ?? 1) * count,
          };
          return emit(
            withState(ctx.trace, {
              ...ctx.trace.state,
              nextId: timestamp + 1,
              continuous: [...ctx.trace.state.continuous, record],
            }),
            {
              type: 'continuousEffectAdded',
              id: record.id,
              targetOid: ctx.sourceOid,
              power: record.power,
              toughness: record.toughness,
              layer: record.layer,
            },
          );
        }
      }
    },
  } satisfies EffectExecution<'wave22CommanderAction'>,
} as const;

export const wave22CommanderPreconsPause = {
  wave22CommanderAction: (ctx) => {
    const effect = ctx.step.effect;
    if (effect.kind !== 'wave22CommanderAction') return 'continue';

    if (effect.mode === 'sacrificeSubtypeRevealSubtypeCreatures') {
      const x = Math.max(0, ctx.x ?? 0);
      if (x <= 0) return 'continue';
      const sub = effect.subtype ?? 'Zombie';
      const zombies = ctx.current.state.battlefield.filter(
        (oid) =>
          controllerOf(ctx.current.state, oid) === ctx.controller && hasSubtype(ctx.current.state, oid, sub),
      );
      if (zombies.length <= x) return 'apply';
      return pauseWithChoice(
        ctx,
        ctx.controller,
        `Choose a ${sub} to sacrifice (${String(x)} remaining)`,
        zombies.map((oid) => `sac:${oid}`),
        { kind: 'sacZombieForLab', remaining: x, sacrificed: 0, subtype: sub },
      );
    }

    if (effect.mode === 'forEachPlayerChooseGraveyardCreaturePutUnderYourControlWithDecayed') {
      const p0 = creatureCardsInGraveyard(ctx.current.state, 0);
      const p1 = creatureCardsInGraveyard(ctx.current.state, 1);
      if (p0.length <= 1 && p1.length <= 1) return 'apply';
      if (p0.length > 1) {
        return pauseWithChoice(
          ctx,
          ctx.controller,
          "Choose a creature card in Player 1's graveyard",
          p0.map((oid) => `pick:${oid}`),
          { kind: 'ghoulsNightOutPick', seat: 0, chosen: [] },
        );
      }
      return pauseWithChoice(
        ctx,
        ctx.controller,
        "Choose a creature card in Player 2's graveyard",
        p1.map((oid) => `pick:${oid}`),
        { kind: 'ghoulsNightOutPick', seat: 1, chosen: [...p0] },
      );
    }

    if (effect.mode === 'eachPlayerMillsMayExileCreatureBecomeCopyExceptSelfAbility') {
      const n = effect.count ?? 3;
      const top0 = playerOf(ctx.current.state, 0).library.slice(0, n);
      const top1 = playerOf(ctx.current.state, 1).library.slice(0, n);
      const hasCreatureInTop = [...top0, ...top1].some(
        (oid) => tryObject(ctx.current.state, oid)?.card.kind === 'creature',
      );
      if (!hasCreatureInTop) return 'apply';
      const beforeEvents = ctx.current.events.length;
      let afterMill = millCards(ctx.current, 0, n);
      afterMill = millCards(afterMill, 1, n);
      const milledOids = afterMill.events
        .slice(beforeEvents)
        .filter(
          (e): e is Extract<typeof e, { readonly type: 'zoneChanged' }> =>
            e.type === 'zoneChanged' && e.to === 'graveyard',
        )
        .map((e) => e.oid);
      const candidates = milledOids.filter((oid) => {
        const obj = tryObject(afterMill.state, oid);
        return obj !== undefined && obj.zone === 'graveyard' && obj.card.kind === 'creature';
      });
      if (candidates.length === 0) return 'continue';
      return pauseWithChoice(
        { ...ctx, current: afterMill },
        ctx.controller,
        'Exile a milled creature card to become a copy of it?',
        ['decline', ...candidates.map((oid) => `copy:${oid}`)],
        {
          kind: 'shadowKinExileCopy',
          ...(ctx.step.sourceBattlefieldIncarnation === undefined
            ? {}
            : { sourceIncarnation: ctx.step.sourceBattlefieldIncarnation }),
        },
      );
    }

    return 'apply';
  },
} satisfies { readonly wave22CommanderAction: ResolutionPause };
