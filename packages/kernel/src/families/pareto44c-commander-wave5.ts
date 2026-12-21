/**
 * General CR-faithful kernel executions, interactive resolution pauses,
 * and rules helpers for Wave 5 Commander Precon mechanics
 * (`eldrazi-unbound` & `vampiric-bloodlust`).
 */
import { cardManaValue, isPermanentCard, type Card, type EffectOf } from '@mtg/dsl';
import { printedCardSubtypes } from '../characteristics';
import type { ContinuousEffect } from '../continuous';
import { onlyObject } from '../continuous';
import { placeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import { destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { continuousEffectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import {
  abilitiesOf,
  characteristicsOf,
  controllerOf,
  hasSubtype,
  isCreatureObject,
  powerOf,
} from '../layers';
import { withObjects } from '../object-table';
import type { GameState, PendingResolutionChoice } from '../state';
import { emit, playerOf, putObject, updatePlayer, withState, type Trace } from '../trace';
import { createToken, departTogether, drawCards, moveObject, tryObject } from '../zones';
import type { ResolutionPause } from './pause';
import { pauseWithChoice } from './wave18h-resolution-choices';

function isColorlessCard(card: Card): boolean {
  if ('devoid' in card && card.devoid === true) return true;
  return card.colors.length === 0;
}

function cardMatchesChosenSubtype(card: Card, subtype: string): boolean {
  if (card.keywordAbilities?.some((k) => k.kind === 'changeling') === true) return true;
  return printedCardSubtypes(card, true).includes(subtype);
}

function addTemporaryPtMod(
  trace: Trace,
  sourceOid: ObjectId,
  targetOid: ObjectId,
  power: number,
  toughness: number,
): Trace {
  if (power === 0 && toughness === 0) return trace;
  if (tryObject(trace.state, targetOid)?.zone !== 'battlefield') return trace;
  const ts = trace.state.nextId;
  const record: ContinuousEffect & { readonly kind: 'ptMod' } = {
    id: continuousEffectId(ts),
    timestamp: ts,
    sourceOid,
    duration: 'endOfTurn',
    affects: onlyObject(targetOid),
    enabledWhile: null,
    kind: 'ptMod',
    layer: '7c',
    power,
    toughness,
  };
  return emit(
    withState(trace, {
      ...trace.state,
      nextId: ts + 1,
      continuous: [...trace.state.continuous, record],
    }),
    {
      type: 'continuousEffectAdded',
      id: record.id,
      targetOid,
      power,
      toughness,
      layer: '7c',
    },
  );
}

function addPermanentControlChange(
  trace: Trace,
  sourceOid: ObjectId,
  targetOid: ObjectId,
  newController: PlayerId,
): Trace {
  if (tryObject(trace.state, targetOid)?.zone !== 'battlefield') return trace;
  const ts = trace.state.nextId;
  const record: ContinuousEffect = {
    id: continuousEffectId(ts),
    timestamp: ts,
    sourceOid,
    duration: 'permanent',
    affects: onlyObject(targetOid),
    enabledWhile: null,
    kind: 'control',
    layer: '2',
    controller: newController,
  };
  return withState(trace, {
    ...trace.state,
    nextId: ts + 1,
    continuous: [...trace.state.continuous, record],
  });
}

function manifestTopCards(trace: Trace, player: PlayerId, count: number): Trace {
  let current = trace;
  for (let i = 0; i < count; i += 1) {
    const top = playerOf(current.state, player).library[0];
    if (top === undefined) break;
    current = moveObject(current, top, 'battlefield', {
      controller: player,
      faceDown: true,
    });
  }
  return current;
}

function totalCountersOnObject(state: GameState, oid: ObjectId): number {
  const obj = tryObject(state, oid);
  if (obj === undefined) return 0;
  const bag = obj.zone === 'battlefield' ? obj.counters : (obj.lastKnownCounters ?? {});
  let total = 0;
  for (const value of Object.values(bag)) {
    if (typeof value === 'number' && value > 0) total += value;
  }
  return total;
}

function exileCardLinkedToSource(
  trace: Trace,
  sourceOid: ObjectId,
  cardOid: ObjectId,
  faceDown: boolean,
): Trace {
  const afterExile = moveObject(trace, cardOid, 'exile', { ...(faceDown ? { faceDown: true } : {}) });
  const exiledObj = tryObject(afterExile.state, cardOid);
  const sourceObj = tryObject(afterExile.state, sourceOid);
  if (exiledObj?.zone !== 'exile' || sourceObj === undefined) return afterExile;
  const linkId = afterExile.state.nextId;
  return withState(afterExile, {
    ...afterExile.state,
    nextId: linkId + 1,
    objects: withObjects(afterExile.state.objects, {
      [cardOid]: { ...exiledObj, linkedExileId: linkId },
      [sourceOid]: {
        ...sourceObj,
        linkedExile: [...(sourceObj.linkedExile ?? []), { oid: cardOid, linkId }],
      },
    }),
  });
}

function oddMvGraveyardPermanents(state: GameState, player: PlayerId): readonly ObjectId[] {
  return playerOf(state, player).graveyard.filter((oid) => {
    const obj = tryObject(state, oid);
    if (obj === undefined || !isPermanentCard(obj.card)) return false;
    return cardManaValue(obj.card) % 2 === 1;
  });
}

function exiledOpponentLands(state: GameState, targetPlayer: PlayerId): readonly ObjectId[] {
  return state.exile.filter((oid) => {
    const obj = tryObject(state, oid);
    return (
      obj !== undefined &&
      obj.zone === 'exile' &&
      obj.owner === targetPlayer &&
      obj.faceDown !== true &&
      obj.card.kind === 'land'
    );
  });
}

function applySubtypeReplacement(
  trace: Trace,
  sourceOid: ObjectId,
  targetOid: ObjectId,
  fromSubtype: string,
  toSubtype: string,
): Trace {
  const targetObj = tryObject(trace.state, targetOid);
  if (targetObj?.zone !== 'battlefield') return trace;
  const ts = trace.state.nextId;
  const record: ContinuousEffect = {
    id: continuousEffectId(ts),
    timestamp: ts,
    sourceOid,
    duration: 'permanent',
    affects: onlyObject(targetOid),
    enabledWhile: null,
    kind: 'textChange',
    layer: '3',
    fromSubtype,
    toSubtype,
  };
  return withState(trace, {
    ...trace.state,
    nextId: ts + 1,
    continuous: [...trace.state.continuous, record],
  });
}

function applyDesecrateExileStep(
  trace: Trace,
  multiTarget: readonly ({ readonly kind: string; readonly oid?: ObjectId } | null)[] | undefined,
  singleTarget: { readonly kind: string; readonly oid?: ObjectId } | null,
): Trace {
  const members = multiTarget !== undefined ? multiTarget : singleTarget !== null ? [singleTarget] : [];
  let current = trace;
  for (const member of members) {
    if (member?.kind !== 'permanent' || member.oid === undefined) continue;
    const obj = tryObject(current.state, member.oid);
    if (obj?.zone !== 'battlefield') continue;
    if (cardManaValue(obj.card) % 2 !== 0) continue;
    current = moveObject(current, member.oid, 'exile');
  }
  return current;
}

function hasAdamantColorless(state: GameState, sourceOid: ObjectId): boolean {
  const src = tryObject(state, sourceOid);
  return (src?.colorlessManaSpent ?? 0) >= 3;
}

export const pareto44cCommanderWave5Execution = {
  pareto44cCommanderWave5Action: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'pareto44cCommanderWave5Action'>, ctx) => {
      switch (effect.mode) {
        case 'defendingPlayerExilesControlledPermanents': {
          const defender = opponentOf(ctx.controller);
          const count = effect.count ?? 2;
          const controlled = ctx.trace.state.battlefield.filter(
            (oid) => controllerOf(ctx.trace.state, oid) === defender,
          );
          let current = ctx.trace;
          for (const oid of controlled.slice(0, count)) {
            current = moveObject(current, oid, 'exile');
          }
          return current;
        }

        case 'desecrateRealityExileAndAdamant': {
          let current = applyDesecrateExileStep(ctx.trace, ctx.multiTarget, ctx.target);
          if (hasAdamantColorless(current.state, ctx.sourceOid)) {
            const candidates = oddMvGraveyardPermanents(current.state, ctx.controller);
            if (candidates[0] !== undefined) {
              current = moveObject(current, candidates[0], 'battlefield', { controller: ctx.controller });
            }
          }
          return current;
        }

        case 'sacrificeSelfAndCreateConstructTokensEqualToPower': {
          const src = tryObject(ctx.trace.state, ctx.sourceOid);
          const power =
            src?.zone === 'battlefield'
              ? Math.max(0, powerOf(ctx.trace.state, ctx.sourceOid))
              : Math.max(0, src?.card.kind === 'creature' ? (src.card.power ?? 0) : 0);
          let current =
            src?.zone === 'battlefield'
              ? sacrificePermanent(ctx.trace, ctx.sourceOid, ctx.controller)
              : ctx.trace;
          for (let i = 0; i < power; i += 1) {
            current = createToken(current, ctx.controller, {
              name: 'Construct',
              power: 1,
              toughness: 1,
              colors: [],
              subtypes: ['Construct'],
              keywords: [],
              artifact: true,
            });
          }
          return current;
        }

        case 'exileTopCardOfLibrary': {
          const top = playerOf(ctx.trace.state, ctx.controller).library[0];
          return top === undefined ? ctx.trace : moveObject(ctx.trace, top, 'exile');
        }

        case 'targetOpponentExilesTopAndPutAnyOwnedLandsFromExile': {
          if (ctx.target?.kind !== 'player') return ctx.trace;
          const targetPlayer = ctx.target.player;
          const count = effect.count ?? 4;
          let current = ctx.trace;
          for (let i = 0; i < count; i += 1) {
            const top = playerOf(current.state, targetPlayer).library[0];
            if (top === undefined) break;
            current = moveObject(current, top, 'exile');
          }
          for (const landOid of exiledOpponentLands(current.state, targetPlayer)) {
            current = moveObject(current, landOid, 'battlefield', { controller: ctx.controller });
          }
          return current;
        }

        case 'mayPutPlusOneCounterOnSelf': {
          if (tryObject(ctx.trace.state, ctx.sourceOid)?.zone !== 'battlefield') return ctx.trace;
          return placeCounters(ctx.trace, ctx.sourceOid, 'plusOnePlusOne', 1, ctx.controller);
        }

        case 'manifestEqualToCountersOnSelf': {
          const total = totalCountersOnObject(ctx.trace.state, ctx.sourceOid);
          return total > 0 ? manifestTopCards(ctx.trace, ctx.controller, total) : ctx.trace;
        }

        case 'selfGainsTrampleAndPumpByTriggeringSpellMvUntilEot': {
          if (tryObject(ctx.trace.state, ctx.sourceOid)?.zone !== 'battlefield') return ctx.trace;
          const spellOid = ctx.referentOid ?? ctx.triggeringStackOid;
          const spellObj = spellOid === undefined ? undefined : tryObject(ctx.trace.state, spellOid);
          const mv = spellObj === undefined ? 0 : cardManaValue(spellObj.faceCard ?? spellObj.card);
          const ts = ctx.trace.state.nextId;
          const trampleGrant: ContinuousEffect = {
            id: continuousEffectId(ts),
            timestamp: ts,
            sourceOid: ctx.sourceOid,
            duration: 'endOfTurn',
            affects: onlyObject(ctx.sourceOid),
            enabledWhile: null,
            kind: 'abilityChange',
            layer: '6',
            addKeywords: ['trample'],
            addKeywordAbilities: [],
            removeKeywords: [],
            removeKeywordAbilities: [],
            addAbilities: [],
            prohibitActivation: false,
            removeAll: false,
          };
          const withTrample = withState(ctx.trace, {
            ...ctx.trace.state,
            nextId: ts + 1,
            continuous: [...ctx.trace.state.continuous, trampleGrant],
          });
          return addTemporaryPtMod(withTrample, ctx.sourceOid, ctx.sourceOid, mv, mv);
        }

        case 'uginExileTopFaceDownCreateSpiritLinkedToHand': {
          let current = ctx.trace;
          const top = playerOf(current.state, ctx.controller).library[0];
          let exiledOid: ObjectId | undefined;
          let exiledIncarnation = 0;
          if (top !== undefined) {
            current = moveObject(current, top, 'exile', { faceDown: true });
            const exiledObj = tryObject(current.state, top);
            if (exiledObj?.zone === 'exile') {
              exiledOid = top;
              exiledIncarnation = exiledObj.incarnation ?? 0;
            }
          }
          const beforeIds = new Set(current.state.battlefield);
          current = createToken(current, ctx.controller, {
            name: 'Spirit',
            power: 2,
            toughness: 2,
            colors: [],
            subtypes: ['Spirit'],
            keywords: [],
          });
          const tokenOid = current.state.battlefield.find((oid) => !beforeIds.has(oid));
          if (tokenOid !== undefined && exiledOid !== undefined) {
            const tokenObj = tryObject(current.state, tokenOid);
            const existing = current.state.delayedReturnExiledCardOnTokenLeave ?? [];
            current = withState(current, {
              ...current.state,
              delayedReturnExiledCardOnTokenLeave: [
                ...existing,
                {
                  tokenOid,
                  tokenIncarnation: tokenObj?.incarnation ?? 0,
                  exiledOid,
                  exiledIncarnation,
                  controller: ctx.controller,
                },
              ],
            });
          }
          return current;
        }

        case 'destroyTargetColoredPermanent': {
          if (ctx.target?.kind !== 'permanent') return ctx.trace;
          const targetOid = ctx.target.oid;
          if (tryObject(ctx.trace.state, targetOid)?.zone !== 'battlefield') return ctx.trace;
          if (characteristicsOf(ctx.trace.state, targetOid).colors.length === 0) return ctx.trace;
          return destroyPermanent(ctx.trace, targetOid, 'destroyEffect');
        }

        case 'gainControlAndBecomesSubtypeInAddition': {
          if (ctx.target?.kind !== 'permanent') return ctx.trace;
          const targetOid = ctx.target.oid;
          if (tryObject(ctx.trace.state, targetOid)?.zone !== 'battlefield') return ctx.trace;
          const controlled = addPermanentControlChange(ctx.trace, ctx.sourceOid, targetOid, ctx.controller);
          const ts = controlled.state.nextId;
          const subtypeEffect: ContinuousEffect = {
            id: continuousEffectId(ts),
            timestamp: ts,
            sourceOid: ctx.sourceOid,
            duration: 'permanent',
            affects: onlyObject(targetOid),
            enabledWhile: null,
            kind: 'typeChange',
            layer: '4',
            addTypes: [],
            removeTypes: [],
            addSubtypes: [effect.subtype ?? 'Vampire'],
            removeAllSubtypes: false,
          };
          return withState(controlled, {
            ...controlled.state,
            nextId: ts + 1,
            continuous: [...controlled.state.continuous, subtypeEffect],
          });
        }

        case 'goadAllCreaturesYouDontControl': {
          let current = ctx.trace;
          for (const oid of current.state.battlefield) {
            if (controllerOf(current.state, oid) === ctx.controller) continue;
            if (!isCreatureObject(current.state, oid)) continue;
            const obj = tryObject(current.state, oid);
            if (obj === undefined) continue;
            current = withState(
              current,
              putObject(current.state, { ...obj, goadedUntilNextTurnBy: ctx.controller }),
            );
          }
          return current;
        }

        case 'destroyAllCreaturesWithPowerGreaterThanTarget': {
          if (ctx.target?.kind !== 'permanent') return ctx.trace;
          const targetOid = ctx.target.oid;
          if (tryObject(ctx.trace.state, targetOid)?.zone !== 'battlefield') return ctx.trace;
          const threshold = powerOf(ctx.trace.state, targetOid);
          const doomed = ctx.trace.state.battlefield.filter(
            (oid) => isCreatureObject(ctx.trace.state, oid) && powerOf(ctx.trace.state, oid) > threshold,
          );
          if (doomed.length === 0) return ctx.trace;
          return departTogether(ctx.trace, (start) =>
            doomed.reduce((cur, oid) => destroyPermanent(cur, oid, 'destroyEffect'), start),
          );
        }

        case 'damagedPlayerExilesCardFromHandFaceDownLinked': {
          const damagedPlayer = ctx.triggeringPlayer ?? opponentOf(ctx.controller);
          const first = playerOf(ctx.trace.state, damagedPlayer).hand[0];
          if (first === undefined) return ctx.trace;
          return exileCardLinkedToSource(ctx.trace, ctx.sourceOid, first, true);
        }

        case 'putDivinityCounterOnTargetControlledChosenType': {
          if (ctx.target?.kind !== 'permanent') return ctx.trace;
          const targetOid = ctx.target.oid;
          const src = tryObject(ctx.trace.state, ctx.sourceOid);
          const targetObj = tryObject(ctx.trace.state, targetOid);
          if (targetObj?.zone !== 'battlefield') return ctx.trace;
          const chosenType = src?.chosenCreatureType;
          if (
            chosenType === undefined ||
            controllerOf(ctx.trace.state, targetOid) !== ctx.controller ||
            !hasSubtype(ctx.trace.state, targetOid, chosenType)
          ) {
            return ctx.trace;
          }
          return placeCounters(ctx.trace, targetOid, 'divinity', 1, ctx.controller);
        }

        case 'putBountyCounterAndGrantDeathDrawGainLife': {
          if (ctx.target?.kind !== 'permanent') return ctx.trace;
          const targetOid = ctx.target.oid;
          if (tryObject(ctx.trace.state, targetOid)?.zone !== 'battlefield') return ctx.trace;
          const withCounter = placeCounters(ctx.trace, targetOid, 'bounty', 1, ctx.controller);
          const ts = withCounter.state.nextId;
          const grant: ContinuousEffect = {
            id: continuousEffectId(ts),
            timestamp: ts,
            // CR 611.2a: Mathas's effect persists even if Mathas leaves the battlefield,
            // for as long as the targeted creature has a bounty counter on it.
            sourceOid: targetOid,
            duration: 'permanent',
            affects: onlyObject(targetOid),
            enabledWhile: { kind: 'selfHasCounter', counter: 'bounty' },
            kind: 'abilityChange',
            layer: '6',
            addKeywords: [],
            addKeywordAbilities: [],
            removeKeywords: [],
            removeKeywordAbilities: [],
            addAbilities: [
              {
                kind: 'triggered',
                condition: 'selfDies',
                printedSourceReference: 'thisCreature',
                effects: [
                  {
                    kind: 'pareto44cCommanderWave5Action',
                    mode: 'eachOpponentDrawsAndGainsLife',
                    count: effect.count ?? 2,
                    target: { kind: 'noTarget' },
                  },
                ],
              },
            ],
            prohibitActivation: false,
            removeAll: false,
          };
          return withState(withCounter, {
            ...withCounter.state,
            nextId: ts + 1,
            continuous: [...withCounter.state.continuous, grant],
          });
        }

        case 'eachOpponentDrawsAndGainsLife': {
          const opp = opponentOf(ctx.controller);
          const drawn = drawCards(ctx.trace, opp, 1);
          return gainLife(drawn, opp, effect.count ?? 2, false);
        }

        case 'gainControlAndReplaceOneCreatureTypeWithSubtype': {
          if (ctx.target?.kind !== 'permanent') return ctx.trace;
          const targetOid = ctx.target.oid;
          if (tryObject(ctx.trace.state, targetOid)?.zone !== 'battlefield') return ctx.trace;
          const controlled = addPermanentControlChange(ctx.trace, ctx.sourceOid, targetOid, ctx.controller);
          const toSubtype = effect.subtype ?? 'Vampire';
          const subtypes = characteristicsOf(controlled.state, targetOid).subtypes;
          const fromSubtype = subtypes.find((s) => s !== toSubtype);
          if (fromSubtype === undefined) return controlled;
          return applySubtypeReplacement(controlled, ctx.sourceOid, targetOid, fromSubtype, toSubtype);
        }

        case 'exileTriggeringCardAndPutCountersOnControlledSubtype': {
          let current = ctx.trace;
          if (ctx.referentOid !== undefined) {
            const dying = tryObject(current.state, ctx.referentOid);
            if (dying?.zone === 'graveyard' && !dying.token) {
              current = moveObject(current, ctx.referentOid, 'exile');
            }
          }
          const sub = effect.subtype ?? 'Vampire';
          for (const oid of current.state.battlefield) {
            if (controllerOf(current.state, oid) !== ctx.controller) continue;
            if (!hasSubtype(current.state, oid, sub)) continue;
            current = placeCounters(current, oid, 'plusOnePlusOne', 1, ctx.controller);
          }
          return current;
        }

        case 'drawXCardsAndLoseXLife': {
          const x = Math.max(0, ctx.x ?? 0);
          if (x <= 0) return ctx.trace;
          const drawn = drawCards(ctx.trace, ctx.controller, x);
          if (hasTeferisProtection(drawn.state, ctx.controller)) return drawn;
          const nextState = updatePlayer(drawn.state, ctx.controller, (seat) => ({
            ...seat,
            life: seat.life - x,
          }));
          return emit(withState(drawn, nextState), {
            type: 'lifeChanged',
            player: ctx.controller,
            delta: -x,
            life: nextState.players[ctx.controller].life,
            reason: 'lifeLoss',
          });
        }

        case 'teferisProtection': {
          const controlled = ctx.trace.state.battlefield.filter(
            (oid) => controllerOf(ctx.trace.state, oid) === ctx.controller,
          );
          const controlledSet = new Set(controlled);
          const remainingBattlefield = ctx.trace.state.battlefield.filter((oid) => !controlledSet.has(oid));
          const existingPhased = ctx.trace.state.phasedOutPermanents ?? [];
          const addedPhased = controlled.map((oid) => ({ oid, controller: ctx.controller }));
          const existingProtected = ctx.trace.state.teferisProtectionUntilNextTurn ?? [];
          const nextProtected = existingProtected.includes(ctx.controller)
            ? existingProtected
            : [...existingProtected, ctx.controller];
          let current = withState(ctx.trace, {
            ...ctx.trace.state,
            battlefield: remainingBattlefield,
            phasedOutPermanents: [...existingPhased, ...addedPhased],
            teferisProtectionUntilNextTurn: nextProtected,
          });
          if (tryObject(current.state, ctx.sourceOid)?.zone === 'stack') {
            current = moveObject(current, ctx.sourceOid, 'exile');
          }
          return current;
        }

        case 'fightEachOtherByPower': {
          if (ctx.target?.kind !== 'permanent') return ctx.trace;
          const targetOid = ctx.target.oid;
          if (
            tryObject(ctx.trace.state, ctx.sourceOid)?.zone !== 'battlefield' ||
            tryObject(ctx.trace.state, targetOid)?.zone !== 'battlefield' ||
            !isCreatureObject(ctx.trace.state, ctx.sourceOid) ||
            !isCreatureObject(ctx.trace.state, targetOid)
          ) {
            return ctx.trace;
          }
          const myPower = Math.max(0, powerOf(ctx.trace.state, ctx.sourceOid));
          const theirPower = Math.max(0, powerOf(ctx.trace.state, targetOid));
          const events = [
            ...(myPower > 0
              ? [
                  {
                    sourceOid: ctx.sourceOid,
                    controller: ctx.controller,
                    recipient: { kind: 'permanent' as const, oid: targetOid },
                    amount: myPower,
                    deathtouch: characteristicsOf(ctx.trace.state, ctx.sourceOid).keywords.includes(
                      'deathtouch',
                    ),
                    lifelink: characteristicsOf(ctx.trace.state, ctx.sourceOid).keywords.includes('lifelink'),
                    combat: false,
                    preventable: true,
                  },
                ]
              : []),
            ...(theirPower > 0
              ? [
                  {
                    sourceOid: targetOid,
                    controller: controllerOf(ctx.trace.state, targetOid),
                    recipient: { kind: 'permanent' as const, oid: ctx.sourceOid },
                    amount: theirPower,
                    deathtouch: characteristicsOf(ctx.trace.state, targetOid).keywords.includes('deathtouch'),
                    lifelink: characteristicsOf(ctx.trace.state, targetOid).keywords.includes('lifelink'),
                    combat: false,
                    preventable: true,
                  },
                ]
              : []),
          ];
          return events.length > 0 ? applyDamage(ctx.trace, events) : ctx.trace;
        }
      }
    },
  } satisfies EffectExecution<'pareto44cCommanderWave5Action'>,
} as const;

export const pareto44cCommanderWave5Pause = {
  pareto44cCommanderWave5Action: (ctx) => {
    const effect = ctx.step.effect;
    if (effect.kind !== 'pareto44cCommanderWave5Action') return 'continue';

    if (effect.mode === 'defendingPlayerExilesControlledPermanents') {
      const defender = opponentOf(ctx.controller);
      const count = effect.count ?? 2;
      const controlled = ctx.current.state.battlefield.filter(
        (oid) => controllerOf(ctx.current.state, oid) === defender,
      );
      if (controlled.length <= count) {
        let next = ctx.current;
        for (const oid of controlled) {
          next = moveObject(next, oid, 'exile');
        }
        return next;
      }
      return pauseWithChoice(
        ctx,
        defender,
        `Choose a permanent you control to exile (${String(count)} remaining).`,
        controlled.map((oid) => `exile:${oid}`),
        { kind: 'wave5Choice', subkind: 'defendingPlayerExile', player: defender, remaining: count },
      );
    }

    if (effect.mode === 'desecrateRealityExileAndAdamant') {
      const afterExile = applyDesecrateExileStep(ctx.current, ctx.step.multiTarget, ctx.step.target);
      if (!hasAdamantColorless(afterExile.state, ctx.sourceOid)) return afterExile;
      const candidates = oddMvGraveyardPermanents(afterExile.state, ctx.controller);
      if (candidates.length === 0) return afterExile;
      if (candidates.length === 1) {
        return moveObject(afterExile, candidates[0]!, 'battlefield', { controller: ctx.controller });
      }
      return pauseWithChoice(
        { ...ctx, current: afterExile },
        ctx.controller,
        'Choose a permanent card with an odd mana value from your graveyard to return to the battlefield.',
        candidates.map((oid) => `return:${oid}`),
        { kind: 'wave5Choice', subkind: 'desecrateRealityReturn', controller: ctx.controller },
      );
    }

    if (effect.mode === 'targetOpponentExilesTopAndPutAnyOwnedLandsFromExile') {
      if (ctx.step.target?.kind !== 'player') return 'continue';
      const targetPlayer = ctx.step.target.player;
      const count = effect.count ?? 4;
      let afterExile = ctx.current;
      for (let i = 0; i < count; i += 1) {
        const top = playerOf(afterExile.state, targetPlayer).library[0];
        if (top === undefined) break;
        afterExile = moveObject(afterExile, top, 'exile');
      }
      const lands = exiledOpponentLands(afterExile.state, targetPlayer);
      if (lands.length === 0) return afterExile;
      return pauseWithChoice(
        { ...ctx, current: afterExile },
        ctx.controller,
        'Choose an exiled land card owned by that opponent to put onto the battlefield, or finish.',
        [...lands.map((oid) => `land:${oid}`), 'done'],
        {
          kind: 'wave5Choice',
          subkind: 'oblivionSowerExileLand',
          controller: ctx.controller,
          targetPlayer,
        },
      );
    }

    if (effect.mode === 'mayPutPlusOneCounterOnSelf') {
      if (tryObject(ctx.current.state, ctx.sourceOid)?.zone !== 'battlefield') return 'continue';
      return pauseWithChoice(
        ctx,
        ctx.controller,
        'Put a +1/+1 counter on Omarthis, Ghostfire Initiate?',
        ['putCounter', 'decline'],
        {
          kind: 'wave5Choice',
          subkind: 'omarthisMayCounter',
          sourceOid: ctx.sourceOid,
          controller: ctx.controller,
        },
      );
    }

    if (effect.mode === 'damagedPlayerExilesCardFromHandFaceDownLinked') {
      const damagedPlayer = ctx.step.triggeringPlayer ?? opponentOf(ctx.controller);
      const hand = playerOf(ctx.current.state, damagedPlayer).hand;
      if (hand.length === 0) return 'continue';
      if (hand.length === 1) {
        return exileCardLinkedToSource(ctx.current, ctx.sourceOid, hand[0]!, true);
      }
      return pauseWithChoice(
        ctx,
        damagedPlayer,
        'Choose a card from your hand to exile face down.',
        hand.map((oid) => `exile:${oid}`),
        { kind: 'wave5Choice', subkind: 'kheruHandExile', sourceOid: ctx.sourceOid, player: damagedPlayer },
      );
    }

    if (effect.mode === 'gainControlAndReplaceOneCreatureTypeWithSubtype') {
      if (ctx.step.target?.kind !== 'permanent') return 'continue';
      const targetOid = ctx.step.target.oid;
      if (tryObject(ctx.current.state, targetOid)?.zone !== 'battlefield') return 'continue';
      const controlled = addPermanentControlChange(ctx.current, ctx.sourceOid, targetOid, ctx.controller);
      const toSubtype = effect.subtype ?? 'Vampire';
      const otherSubtypes = [
        ...new Set(characteristicsOf(controlled.state, targetOid).subtypes.filter((s) => s !== toSubtype)),
      ];
      if (otherSubtypes.length === 0) return controlled;
      if (otherSubtypes.length === 1) {
        return applySubtypeReplacement(controlled, ctx.sourceOid, targetOid, otherSubtypes[0]!, toSubtype);
      }
      return pauseWithChoice(
        { ...ctx, current: controlled },
        ctx.controller,
        `Choose a creature type on that creature to replace with ${toSubtype}.`,
        otherSubtypes.map((s) => `subtype:${s}`),
        {
          kind: 'wave5Choice',
          subkind: 'newBloodReplaceSubtype',
          sourceOid: ctx.sourceOid,
          targetOid,
          toSubtype,
        },
      );
    }

    return 'apply';
  },
} satisfies { readonly pareto44cCommanderWave5Action: ResolutionPause };

export type Wave5ChoicePayload = Extract<
  PendingResolutionChoice['payload'],
  { readonly kind: 'wave5Choice' }
>;

export function handleWave5Choice(
  base: Trace,
  pending: PendingResolutionChoice,
  payload: Wave5ChoicePayload,
  option: string,
  rePause: (
    trace: Trace,
    pending: PendingResolutionChoice,
    player: PlayerId,
    prompt: string,
    options: readonly string[],
    payload: PendingResolutionChoice['payload'],
  ) => Trace,
  resume: (trace: Trace, pending: PendingResolutionChoice) => Trace,
): Trace {
  switch (payload.subkind) {
    case 'defendingPlayerExile': {
      const oid = option.replace(/^exile:/u, '') as ObjectId;
      const afterOne =
        tryObject(base.state, oid)?.zone === 'battlefield' ? moveObject(base, oid, 'exile') : base;
      const left = payload.remaining - 1;
      if (left <= 0) return resume(afterOne, pending);
      const controlled = afterOne.state.battlefield.filter(
        (permOid) => controllerOf(afterOne.state, permOid) === payload.player,
      );
      if (controlled.length <= left) {
        let final = afterOne;
        for (const permOid of controlled) {
          final = moveObject(final, permOid, 'exile');
        }
        return resume(final, pending);
      }
      return rePause(
        afterOne,
        pending,
        payload.player,
        `Choose a permanent you control to exile (${String(left)} remaining).`,
        controlled.map((permOid) => `exile:${permOid}`),
        { ...payload, remaining: left },
      );
    }

    case 'desecrateRealityReturn': {
      const oid = option.replace(/^return:/u, '') as ObjectId;
      const obj = tryObject(base.state, oid);
      const next =
        obj?.zone === 'graveyard' && isPermanentCard(obj.card) && cardManaValue(obj.card) % 2 === 1
          ? moveObject(base, oid, 'battlefield', { controller: payload.controller })
          : base;
      return resume(next, pending);
    }

    case 'oblivionSowerExileLand': {
      if (option === 'done') return resume(base, pending);
      const oid = option.replace(/^land:/u, '') as ObjectId;
      const obj = tryObject(base.state, oid);
      const afterOne =
        obj?.zone === 'exile' && obj.owner === payload.targetPlayer && obj.card.kind === 'land'
          ? moveObject(base, oid, 'battlefield', { controller: payload.controller })
          : base;
      const remainingLands = exiledOpponentLands(afterOne.state, payload.targetPlayer);
      if (remainingLands.length === 0) return resume(afterOne, pending);
      return rePause(
        afterOne,
        pending,
        payload.controller,
        pending.prompt,
        [...remainingLands.map((landOid) => `land:${landOid}`), 'done'],
        payload,
      );
    }

    case 'omarthisMayCounter': {
      const next =
        option === 'putCounter' && tryObject(base.state, payload.sourceOid)?.zone === 'battlefield'
          ? placeCounters(base, payload.sourceOid, 'plusOnePlusOne', 1, payload.controller)
          : base;
      return resume(next, pending);
    }

    case 'kheruHandExile': {
      const oid = option.replace(/^exile:/u, '') as ObjectId;
      const obj = tryObject(base.state, oid);
      const next =
        obj?.zone === 'hand' && obj.owner === payload.player
          ? exileCardLinkedToSource(base, payload.sourceOid, oid, true)
          : base;
      return resume(next, pending);
    }

    case 'newBloodReplaceSubtype': {
      const fromSubtype = option.replace(/^subtype:/u, '');
      const next = applySubtypeReplacement(
        base,
        payload.sourceOid,
        payload.targetOid,
        fromSubtype,
        payload.toSubtype,
      );
      return resume(next, pending);
    }
  }
}

/** CR 601.2f / Ugin, the Ineffable: colorless spells you cast cost {2} less to cast. */
export function wave5SpellCostReduction(state: GameState, player: PlayerId, card: Card): number {
  if (!isColorlessCard(card)) return 0;
  let reduction = 0;
  for (const oid of state.battlefield) {
    if (controllerOf(state, oid) !== player) continue;
    for (const ability of abilitiesOf(state, oid)) {
      if (ability.kind === 'staticPlayerRule' && ability.rule === 'colorlessSpellsYouCastCostTwoLess') {
        reduction += 2;
      }
    }
  }
  return reduction;
}

/** CR 702.16j / CR 119.8 / Teferi's Protection: whether `player` is protected until their next turn. */
export function hasTeferisProtection(state: GameState, player: PlayerId): boolean {
  return state.teferisProtectionUntilNextTurn?.includes(player) === true;
}

/** CR 702.26a: phase in permanents for `active` and expire Teferi's Protection before untapping. */
export function phaseInAndExpireTeferisProtection(trace: Trace, active: PlayerId): Trace {
  const phased = trace.state.phasedOutPermanents ?? [];
  const toPhaseIn = phased.filter((entry) => entry.controller === active).map((entry) => entry.oid);
  const remainingPhased = phased.filter((entry) => entry.controller !== active);
  const protectedPlayers = trace.state.teferisProtectionUntilNextTurn ?? [];
  const remainingProtected = protectedPlayers.filter((p) => p !== active);
  if (toPhaseIn.length === 0 && remainingProtected.length === protectedPlayers.length) {
    return trace;
  }
  const existingSet = new Set(trace.state.battlefield);
  const restored = toPhaseIn.filter(
    (oid) => !existingSet.has(oid) && tryObject(trace.state, oid) !== undefined,
  );
  const {
    phasedOutPermanents: _prevPhased,
    teferisProtectionUntilNextTurn: _prevProtected,
    ...baseState
  } = trace.state;
  const nextState: GameState = {
    ...baseState,
    battlefield: [...trace.state.battlefield, ...restored],
    ...(remainingPhased.length > 0 ? { phasedOutPermanents: remainingPhased } : {}),
    ...(remainingProtected.length > 0 ? { teferisProtectionUntilNextTurn: remainingProtected } : {}),
  };
  return withState(trace, nextState);
}

/** Ugin, the Ineffable: when a linked Spirit token leaves the battlefield, put the exiled card into its controller's hand. */
export function processUginTokenLeftBattlefield(
  trace: Trace,
  leftOid: ObjectId,
  leftIncarnation: number,
): Trace {
  const entries = trace.state.delayedReturnExiledCardOnTokenLeave ?? [];
  if (entries.length === 0) return trace;
  const matching = entries.filter(
    (entry) => entry.tokenOid === leftOid && entry.tokenIncarnation === leftIncarnation,
  );
  if (matching.length === 0) return trace;
  const remaining = entries.filter(
    (entry) => !(entry.tokenOid === leftOid && entry.tokenIncarnation === leftIncarnation),
  );
  let current = withState(trace, {
    ...trace.state,
    delayedReturnExiledCardOnTokenLeave: remaining,
  });
  for (const entry of matching) {
    const exiled = tryObject(current.state, entry.exiledOid);
    if (exiled?.zone === 'exile' && (exiled.incarnation ?? 0) === entry.exiledIncarnation) {
      current = moveObject(current, entry.exiledOid, 'hand');
    }
  }
  return current;
}

/** Helper for Endless Atlas: whether `player` controls at least `count` lands sharing the same name. */
export function controlsSameNameLandsAtLeast(state: GameState, player: PlayerId, count: number): boolean {
  const counts = new Map<string, number>();
  for (const oid of state.battlefield) {
    if (controllerOf(state, oid) !== player) continue;
    const ch = characteristicsOf(state, oid);
    if (!ch.cardTypes.includes('land')) continue;
    const next = (counts.get(ch.name) ?? 0) + 1;
    if (next >= count) return true;
    counts.set(ch.name, next);
  }
  return false;
}

/** Helper for Kindred Boon target legality: checks whether `targetOid` matches source's chosen creature type. */
export function matchesSourceChosenCreatureType(
  state: GameState,
  sourceOid: ObjectId,
  targetOid: ObjectId,
): boolean {
  const chosenType = tryObject(state, sourceOid)?.chosenCreatureType;
  if (chosenType === undefined) return false;
  return (
    hasSubtype(state, targetOid, chosenType) ||
    cardMatchesChosenSubtype(tryObject(state, targetOid)!.card, chosenType)
  );
}
