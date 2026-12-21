import { cardManaValue, printedCardTypes, type CardKind } from '@mtg/dsl';
import { placeCounters, removeCounters } from '../counters';
import { counterCount, onlyObject } from '../continuous';
import { applyDamage, gainLife } from '../damage';
import { destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { continuousEffectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import {
  controllerOf,
  copiableValuesOf,
  hasSubtype,
  isCreatureObject,
  powerOf,
  toughnessOf,
} from '../layers';
import { loseLife } from '../life';
import { lookupObject } from '../object-table';
import { nextBelow } from '../rng';
import { emit, playerOf, withState } from '../trace';
import { transformSourceOf } from '../transform';
import { cardMatchesCardFilter, selectPrintedByCardFilter } from '../zone-filter';
import { createToken, moveObject, shuffleLibrary, tryObject } from '../zones';

const PERMANENT_TYPES: readonly CardKind[] = ['artifact', 'creature', 'enchantment', 'land', 'planeswalker'];

function permanentTargetOid(target: unknown): ObjectId | null {
  return typeof target === 'object' &&
    target !== null &&
    'kind' in target &&
    target.kind === 'permanent' &&
    'oid' in target &&
    typeof target.oid === 'string'
    ? target.oid
    : null;
}

function playerTargetId(target: unknown): PlayerId | null {
  return typeof target === 'object' &&
    target !== null &&
    'kind' in target &&
    target.kind === 'player' &&
    'player' in target &&
    (target.player === 0 || target.player === 1)
    ? target.player
    : null;
}

/**
 * General, CR-faithful kernel executions for Wave 20H (Innistrad Limited) effects.
 */
export const wave20hIsdLimitedExecution = {
  returnRandomFromGraveyard: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      if (effect.exileSelfFirst === true) {
        const selfObj = tryObject(current.state, ctx.sourceOid);
        if (selfObj?.zone === 'graveyard') {
          current = moveObject(current, ctx.sourceOid, 'exile');
        }
      }
      const gy = [...playerOf(current.state, ctx.controller).graveyard];
      const pool =
        effect.filter === undefined ? gy : [...selectPrintedByCardFilter(current.state, gy, effect.filter)];
      const chosen: ObjectId[] = [];
      for (let i = 0; i < effect.count && pool.length > 0; i += 1) {
        const [pickIdx, rng] = nextBelow(current.state.rng, pool.length);
        current = withState(current, { ...current.state, rng });
        chosen.push(pool.splice(pickIdx, 1)[0]!);
      }
      for (const oid of chosen) {
        if (tryObject(current.state, oid)?.zone === 'graveyard') {
          current = moveObject(
            current,
            oid,
            effect.destination === 'battlefield' ? 'battlefield' : 'hand',
            effect.destination === 'battlefield' ? { controller: ctx.controller } : undefined,
          );
        }
      }
      return current;
    },
  } satisfies EffectExecution<'returnRandomFromGraveyard'>,

  putCounterAndIfAtLeastRemoveAndTransform: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (source?.zone !== 'battlefield') return ctx.trace;
      let current = placeCounters(ctx.trace, ctx.sourceOid, effect.counter, 1);
      const updated = tryObject(current.state, ctx.sourceOid);
      if (updated?.zone !== 'battlefield') return current;
      const count = counterCount(updated.counters, effect.counter);
      if (count >= effect.atLeast) {
        current = removeCounters(current, ctx.sourceOid, effect.counter, count).trace;
        current = transformSourceOf(
          current,
          {
            ...(ctx.sourceIncarnationAtStackCreation === undefined
              ? {}
              : { sourceIncarnationAtStackCreation: ctx.sourceIncarnationAtStackCreation }),
            ...(ctx.sourceCard === undefined ? {} : { sourceCard: ctx.sourceCard }),
          },
          ctx.sourceOid,
        );
      }
      return current;
    },
  } satisfies EffectExecution<'putCounterAndIfAtLeastRemoveAndTransform'>,

  lookTopMayRevealMatchingTransform: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const topOid = playerOf(ctx.trace.state, ctx.controller).library[0];
      if (topOid === undefined) return ctx.trace;
      const topObj = tryObject(ctx.trace.state, topOid);
      if (topObj === undefined || !cardMatchesCardFilter(topObj.card, ctx.controller, effect.filter)) {
        return ctx.trace;
      }
      const revealed = emit(ctx.trace, { type: 'handRevealed', player: ctx.controller, oids: [topOid] });
      return transformSourceOf(
        revealed,
        {
          ...(ctx.sourceIncarnationAtStackCreation === undefined
            ? {}
            : { sourceIncarnationAtStackCreation: ctx.sourceIncarnationAtStackCreation }),
          ...(ctx.sourceCard === undefined ? {} : { sourceCard: ctx.sourceCard }),
        },
        ctx.sourceOid,
      );
    },
  } satisfies EffectExecution<'lookTopMayRevealMatchingTransform'>,

  dealTriggeringDamageToDamagedPlayersCreatures: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const amount = ctx.triggeringDamageAmount ?? 0;
      if (amount <= 0) return ctx.trace;
      const damagedPlayer = ctx.referentPlayer ?? opponentOf(ctx.controller);
      const creatures = ctx.trace.state.battlefield.filter(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === damagedPlayer && isCreatureObject(ctx.trace.state, oid),
      );
      if (creatures.length === 0) return ctx.trace;
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      return applyDamage(
        ctx.trace,
        creatures.map((oid) => ({
          sourceOid: ctx.sourceOid,
          sourceIncarnation: source?.incarnation ?? 0,
          controller: ctx.controller,
          recipient: { kind: 'permanent' as const, oid },
          amount,
          combat: false,
          deathtouch: false,
          lifelink: false,
          preventable: true,
        })),
      );
    },
  } satisfies EffectExecution<'dealTriggeringDamageToDamagedPlayersCreatures'>,

  eachPlayerChoosesCreatureDestroyRest: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const kept = new Set<ObjectId>();
      for (const seat of [0, 1] as const) {
        const creatures = ctx.trace.state.battlefield.filter(
          (oid) => controllerOf(ctx.trace.state, oid) === seat && isCreatureObject(ctx.trace.state, oid),
        );
        if (creatures.length === 0) continue;
        // Deterministic best-creature retention: highest power+toughness, tie-broken by battlefield order.
        let best = creatures[0]!;
        let bestScore = powerOf(ctx.trace.state, best) + toughnessOf(ctx.trace.state, best);
        for (const oid of creatures.slice(1)) {
          const score = powerOf(ctx.trace.state, oid) + toughnessOf(ctx.trace.state, oid);
          if (score > bestScore) {
            best = oid;
            bestScore = score;
          }
        }
        kept.add(best);
      }
      const toDestroy = ctx.trace.state.battlefield.filter(
        (oid) => isCreatureObject(ctx.trace.state, oid) && !kept.has(oid),
      );
      let current = ctx.trace;
      for (const oid of toDestroy) {
        if (tryObject(current.state, oid)?.zone === 'battlefield') {
          current = destroyPermanent(current, oid, 'destroyEffect');
        }
      }
      return current;
    },
  } satisfies EffectExecution<'eachPlayerChoosesCreatureDestroyRest'>,

  choosePermanentTypeReturnFromGraveyard: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const gy = playerOf(ctx.trace.state, ctx.controller).graveyard;
      let bestType: CardKind = 'creature';
      let bestMatches: ObjectId[] = [];
      for (const kind of PERMANENT_TYPES) {
        const matches = gy.filter((oid) => {
          const obj = lookupObject(ctx.trace.state.objects, oid);
          return obj !== undefined && printedCardTypes(obj.card).includes(kind);
        });
        if (matches.length > bestMatches.length) {
          bestType = kind;
          bestMatches = matches;
        }
      }
      void bestType;
      let current = ctx.trace;
      for (const oid of bestMatches) {
        if (tryObject(current.state, oid)?.zone === 'graveyard') {
          current = moveObject(current, oid, 'hand');
        }
      }
      return current;
    },
  } satisfies EffectExecution<'choosePermanentTypeReturnFromGraveyard'>,

  millAndDealGreatestManaValueDamage: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      let maxMv = 0;
      for (let i = 0; i < effect.count; i += 1) {
        const topOid = playerOf(current.state, ctx.controller).library[0];
        if (topOid === undefined) break;
        const obj = tryObject(current.state, topOid);
        if (obj !== undefined) {
          maxMv = Math.max(maxMv, cardManaValue(obj.card));
        }
        current = moveObject(current, topOid, 'graveyard');
      }
      if (maxMv <= 0 || ctx.target === null) return current;
      const source = tryObject(current.state, ctx.sourceOid);
      if (ctx.target.kind === 'player') {
        return applyDamage(current, [
          {
            sourceOid: ctx.sourceOid,
            sourceIncarnation: source?.incarnation ?? 0,
            controller: ctx.controller,
            recipient: { kind: 'player', player: ctx.target.player },
            amount: maxMv,
            combat: false,
            deathtouch: false,
            lifelink: false,
            preventable: true,
          },
        ]);
      }
      if (
        ctx.target.kind === 'permanent' &&
        tryObject(current.state, ctx.target.oid)?.zone === 'battlefield'
      ) {
        return applyDamage(current, [
          {
            sourceOid: ctx.sourceOid,
            sourceIncarnation: source?.incarnation ?? 0,
            controller: ctx.controller,
            recipient: { kind: 'permanent', oid: ctx.target.oid },
            amount: maxMv,
            combat: false,
            deathtouch: false,
            lifelink: false,
            preventable: true,
          },
        ]);
      }
      return current;
    },
  } satisfies EffectExecution<'millAndDealGreatestManaValueDamage'>,

  shuffleSelfRevealSameNameToBattlefieldMillRest: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (source?.zone !== 'battlefield') return ctx.trace;
      const owner = source.owner;
      const targetName = copiableValuesOf(ctx.trace.state, ctx.sourceOid).name;
      let current = moveObject(ctx.trace, ctx.sourceOid, 'library');
      if (tryObject(current.state, ctx.sourceOid)?.zone !== 'library') return current;
      current = shuffleLibrary(current, owner);
      const library = [...playerOf(current.state, owner).library];
      const revealed: ObjectId[] = [];
      let found: ObjectId | undefined;
      for (const oid of library) {
        revealed.push(oid);
        const obj = tryObject(current.state, oid);
        if (obj !== undefined && obj.card.name === targetName) {
          found = oid;
          break;
        }
      }
      if (revealed.length > 0) {
        current = emit(current, { type: 'handRevealed', player: owner, oids: revealed });
      }
      if (found !== undefined) {
        current = moveObject(current, found, 'battlefield', { controller: owner });
      }
      for (const oid of revealed) {
        if (oid !== found && tryObject(current.state, oid)?.zone === 'library') {
          current = moveObject(current, oid, 'graveyard');
        }
      }
      return current;
    },
  } satisfies EffectExecution<'shuffleSelfRevealSameNameToBattlefieldMillRest'>,

  exchangeLifeWithSourceToughness: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (source?.zone !== 'battlefield' || !isCreatureObject(ctx.trace.state, ctx.sourceOid)) {
        return ctx.trace;
      }
      const oldLife = playerOf(ctx.trace.state, ctx.controller).life;
      const oldToughness = toughnessOf(ctx.trace.state, ctx.sourceOid);
      let current = ctx.trace;
      if (oldToughness > oldLife) {
        current = gainLife(current, ctx.controller, oldToughness - oldLife, false);
      } else if (oldToughness < oldLife) {
        current = loseLife(current, ctx.controller, oldLife - oldToughness);
      }
      const timestamp = current.state.nextId;
      return withState(current, {
        ...current.state,
        nextId: timestamp + 1,
        continuous: [
          ...current.state.continuous,
          {
            id: continuousEffectId(timestamp),
            sourceOid: ctx.sourceOid,
            kind: 'ptSet',
            layer: '7b',
            timestamp,
            duration: 'whileOnBattlefield',
            affects: onlyObject(ctx.sourceOid),
            enabledWhile: null,
            power: 0,
            toughness: oldLife,
            preservePower: true,
          },
        ],
      });
    },
  } satisfies EffectExecution<'exchangeLifeWithSourceToughness'>,

  millBottomIfCreatureCreateToken: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const player = playerTargetId(ctx.target);
      if (player === null) return ctx.trace;
      const library = playerOf(ctx.trace.state, player).library;
      const bottomOid = library[library.length - 1];
      if (bottomOid === undefined) return ctx.trace;
      const isCreatureCard = printedCardTypes(tryObject(ctx.trace.state, bottomOid)!.card).includes(
        'creature',
      );
      let current = moveObject(ctx.trace, bottomOid, 'graveyard');
      if (isCreatureCard) {
        current = createToken(current, ctx.controller, {
          name: effect.tokenName,
          power: effect.power,
          toughness: effect.toughness,
          colors: [effect.color],
          subtypes: [effect.subtype],
          keywords: [],
        });
      }
      return current;
    },
  } satisfies EffectExecution<'millBottomIfCreatureCreateToken'>,

  exileGraveyardCardIfCreatureGainLife: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const player = playerTargetId(ctx.target);
      if (player === null) return ctx.trace;
      const gy = playerOf(ctx.trace.state, player).graveyard;
      if (gy.length === 0) return ctx.trace;
      // Target player chooses a card to exile: if self, prefer creature card; if opponent, prefer noncreature card.
      const preferred =
        player === ctx.controller
          ? gy.find((oid) => printedCardTypes(tryObject(ctx.trace.state, oid)!.card).includes('creature'))
          : gy.find((oid) => !printedCardTypes(tryObject(ctx.trace.state, oid)!.card).includes('creature'));
      const chosen = preferred ?? gy[0]!;
      const isCreatureCard = printedCardTypes(tryObject(ctx.trace.state, chosen)!.card).includes('creature');
      let current = moveObject(ctx.trace, chosen, 'exile');
      if (isCreatureCard) {
        current = gainLife(current, ctx.controller, effect.amount, false);
      }
      return current;
    },
  } satisfies EffectExecution<'exileGraveyardCardIfCreatureGainLife'>,

  returnAllCreaturesFromAllGraveyardsAsBlackZombies: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const creatureOids: ObjectId[] = [];
      for (const seat of [0, 1] as const) {
        for (const oid of playerOf(ctx.trace.state, seat).graveyard) {
          const obj = tryObject(ctx.trace.state, oid);
          if (obj !== undefined && printedCardTypes(obj.card).includes('creature')) {
            creatureOids.push(oid);
          }
        }
      }
      let current = ctx.trace;
      for (const oid of creatureOids) {
        if (tryObject(current.state, oid)?.zone !== 'graveyard') continue;
        current = moveObject(current, oid, 'battlefield', { controller: ctx.controller });
        if (tryObject(current.state, oid)?.zone !== 'battlefield') continue;
        const ts1 = current.state.nextId;
        const ts2 = ts1 + 1;
        current = withState(current, {
          ...current.state,
          nextId: ts2 + 1,
          continuous: [
            ...current.state.continuous,
            {
              id: continuousEffectId(ts1),
              sourceOid: ctx.sourceOid,
              kind: 'typeChange',
              layer: '4',
              timestamp: ts1,
              duration: 'whileOnBattlefield',
              affects: onlyObject(oid),
              enabledWhile: null,
              addTypes: [],
              removeTypes: [],
              addSubtypes: ['Zombie'],
              removeAllSubtypes: false,
            },
            {
              id: continuousEffectId(ts2),
              sourceOid: ctx.sourceOid,
              kind: 'colorChange',
              layer: '5',
              timestamp: ts2,
              duration: 'whileOnBattlefield',
              affects: onlyObject(oid),
              enabledWhile: null,
              setColors: null,
              addColors: ['B'],
            },
          ],
        });
      }
      return current;
    },
  } satisfies EffectExecution<'returnAllCreaturesFromAllGraveyardsAsBlackZombies'>,

  putCounterAndCreateLinkedCounterToken: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (source?.zone !== 'battlefield') return ctx.trace;
      const sourceIncarnation = source.incarnation ?? 0;
      let current = placeCounters(ctx.trace, ctx.sourceOid, effect.counter, 1);
      const beforeIds = new Set(current.state.battlefield);
      current = createToken(current, ctx.controller, {
        name: effect.tokenSubtype,
        power: 0,
        toughness: 1,
        colors: [effect.tokenColor],
        subtypes: [effect.tokenSubtype],
        keywords: [],
      });
      const createdOid = current.state.battlefield.find((oid) => !beforeIds.has(oid));
      if (createdOid === undefined) return current;
      const timestamp = current.state.nextId;
      return withState(current, {
        ...current.state,
        nextId: timestamp + 1,
        continuous: [
          ...current.state.continuous,
          {
            id: continuousEffectId(timestamp),
            sourceOid: createdOid,
            kind: 'ptDefine',
            layer: '7a',
            timestamp,
            duration: 'whileOnBattlefield',
            affects: onlyObject(createdOid),
            enabledWhile: null,
            countOf: {
              kind: 'linkedSourceCounters',
              sourceOid: ctx.sourceOid,
              sourceIncarnation,
              counter: effect.counter,
            },
            powerOffset: 0,
            toughnessOffset: 0,
          },
        ],
      });
    },
  } satisfies EffectExecution<'putCounterAndCreateLinkedCounterToken'>,

  defendingPlayerRevealUntilLandMillAndPump: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const defender = opponentOf(ctx.controller);
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      const equippedOid = source?.attachedTo;
      const library = [...playerOf(ctx.trace.state, defender).library];
      const revealed: ObjectId[] = [];
      for (const oid of library) {
        revealed.push(oid);
        const obj = tryObject(ctx.trace.state, oid);
        if (obj !== undefined && printedCardTypes(obj.card).includes('land')) {
          break;
        }
      }
      let current = ctx.trace;
      if (revealed.length > 0) {
        current = emit(current, { type: 'handRevealed', player: defender, oids: revealed });
      }
      if (
        equippedOid !== undefined &&
        tryObject(current.state, equippedOid)?.zone === 'battlefield' &&
        revealed.length > 0
      ) {
        const timestamp = current.state.nextId;
        current = withState(current, {
          ...current.state,
          nextId: timestamp + 1,
          continuous: [
            ...current.state.continuous,
            {
              id: continuousEffectId(timestamp),
              sourceOid: ctx.sourceOid,
              kind: 'ptMod',
              layer: '7c',
              timestamp,
              duration: 'endOfTurn',
              affects: onlyObject(equippedOid),
              enabledWhile: null,
              power: revealed.length,
              toughness: 0,
            },
          ],
        });
      }
      for (const oid of revealed) {
        if (tryObject(current.state, oid)?.zone === 'library') {
          current = moveObject(current, oid, 'graveyard');
        }
      }
      return current;
    },
  } satisfies EffectExecution<'defendingPlayerRevealUntilLandMillAndPump'>,

  destroyAllAttachedToController: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const attached = ctx.trace.state.battlefield.filter((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        return obj?.attachedToPlayer === ctx.controller && hasSubtype(ctx.trace.state, oid, effect.subtype);
      });
      let current = ctx.trace;
      for (const oid of attached) {
        if (tryObject(current.state, oid)?.zone === 'battlefield') {
          current = destroyPermanent(current, oid, 'destroyEffect');
        }
      }
      return current;
    },
  } satisfies EffectExecution<'destroyAllAttachedToController'>,

  dealDamageAndTargetDealsPowerToSource: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const targetOid = permanentTargetOid(ctx.target);
      if (targetOid === null || tryObject(ctx.trace.state, targetOid)?.zone !== 'battlefield') {
        return ctx.trace;
      }
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      const targetObj = tryObject(ctx.trace.state, targetOid)!;
      const targetPower = Math.max(0, powerOf(ctx.trace.state, targetOid));
      const instances = [
        {
          sourceOid: ctx.sourceOid,
          sourceIncarnation: source?.incarnation ?? 0,
          controller: ctx.controller,
          recipient: { kind: 'permanent' as const, oid: targetOid },
          amount: effect.amount,
          combat: false,
          deathtouch: false,
          lifelink: false,
          preventable: true,
        },
        ...(source?.zone === 'battlefield' && targetPower > 0
          ? [
              {
                sourceOid: targetOid,
                sourceIncarnation: targetObj.incarnation ?? 0,
                controller: controllerOf(ctx.trace.state, targetOid),
                recipient: { kind: 'permanent' as const, oid: ctx.sourceOid },
                amount: targetPower,
                combat: false,
                deathtouch: false,
                lifelink: false,
                preventable: true,
              },
            ]
          : []),
      ];
      return applyDamage(ctx.trace, instances);
    },
  } satisfies EffectExecution<'dealDamageAndTargetDealsPowerToSource'>,

  sacrificeCreatureThenSearchCreatureToHand: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const creatures = ctx.trace.state.battlefield.filter(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === ctx.controller && isCreatureObject(ctx.trace.state, oid),
      );
      if (creatures.length === 0) return ctx.trace;
      // Sacrifice lowest power+toughness creature.
      let weakest = creatures[0]!;
      let weakestScore = powerOf(ctx.trace.state, weakest) + toughnessOf(ctx.trace.state, weakest);
      for (const oid of creatures.slice(1)) {
        const score = powerOf(ctx.trace.state, oid) + toughnessOf(ctx.trace.state, oid);
        if (score < weakestScore) {
          weakest = oid;
          weakestScore = score;
        }
      }
      let current = sacrificePermanent(ctx.trace, weakest, ctx.controller);
      const library = playerOf(current.state, ctx.controller).library;
      const found = library.find((oid) => {
        const obj = tryObject(current.state, oid);
        return obj !== undefined && printedCardTypes(obj.card).includes('creature');
      });
      if (found !== undefined) {
        current = emit(current, { type: 'handRevealed', player: ctx.controller, oids: [found] });
        current = moveObject(current, found, 'hand');
      }
      return shuffleLibrary(current, ctx.controller);
    },
  } satisfies EffectExecution<'sacrificeCreatureThenSearchCreatureToHand'>,

  exileTriggeringCardAndCreateToken: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      if (ctx.referentOid !== undefined && tryObject(current.state, ctx.referentOid)?.zone === 'graveyard') {
        current = moveObject(current, ctx.referentOid, 'exile');
      }
      return createToken(current, ctx.controller, {
        name: effect.tokenName,
        power: effect.power,
        toughness: effect.toughness,
        colors: [effect.color],
        subtypes: [effect.subtype],
        keywords: [],
      });
    },
  } satisfies EffectExecution<'exileTriggeringCardAndCreateToken'>,

  exileFromGraveyardCount: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const player = playerTargetId(ctx.target) ?? ctx.referentPlayer;
      if (player === null || player === undefined) return ctx.trace;
      const toExile = playerOf(ctx.trace.state, player).graveyard.slice(0, effect.count);
      let current = ctx.trace;
      for (const oid of toExile) {
        if (tryObject(current.state, oid)?.zone === 'graveyard') {
          current = moveObject(current, oid, 'exile');
        }
      }
      return current;
    },
  } satisfies EffectExecution<'exileFromGraveyardCount'>,

  dealDamageToEnchantedPlayerOrPlaneswalker: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      const enchantedPlayer = source?.attachedToPlayer ?? ctx.referentPlayer;
      if (enchantedPlayer === undefined) return ctx.trace;
      return applyDamage(ctx.trace, [
        {
          sourceOid: ctx.sourceOid,
          sourceIncarnation: source?.incarnation ?? 0,
          controller: ctx.controller,
          recipient: { kind: 'player', player: enchantedPlayer },
          amount: effect.amount,
          combat: false,
          deathtouch: false,
          lifelink: false,
          preventable: true,
        },
      ]);
    },
  } satisfies EffectExecution<'dealDamageToEnchantedPlayerOrPlaneswalker'>,

  grantProtectionFromNonSubtypeCreaturesUntilEndOfTurn: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const creatures = ctx.trace.state.battlefield.filter(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === ctx.controller && isCreatureObject(ctx.trace.state, oid),
      );
      if (creatures.length === 0) return ctx.trace;
      let current = ctx.trace;
      const added = [];
      let nextId = current.state.nextId;
      for (const oid of creatures) {
        added.push({
          id: continuousEffectId(nextId),
          sourceOid: ctx.sourceOid,
          kind: 'abilityChange' as const,
          layer: '6' as const,
          timestamp: nextId,
          duration: 'endOfTurn' as const,
          affects: onlyObject(oid),
          enabledWhile: null,
          addKeywords: [],
          removeKeywords: [],
          addKeywordAbilities: [],
          removeKeywordAbilities: [],
          addAbilities: [],
          prohibitActivation: false,
          removeAll: false,
          protectionFromNonSubtypeCreatures: [effect.subtype],
        });
        nextId += 1;
      }
      current = withState(current, {
        ...current.state,
        nextId,
        continuous: [...current.state.continuous, ...added],
      });
      return current;
    },
  } satisfies EffectExecution<'grantProtectionFromNonSubtypeCreaturesUntilEndOfTurn'>,

  searchLibraryForAuraSubtypeAttachToTargetPlayer: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const targetPlayer = playerTargetId(ctx.target);
      if (targetPlayer === null) return ctx.trace;
      const library = playerOf(ctx.trace.state, ctx.controller).library;
      const found = library.find((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        return obj !== undefined && obj.card.subtypes.includes(effect.subtype);
      });
      let current = ctx.trace;
      if (found !== undefined) {
        current = moveObject(current, found, 'battlefield', {
          controller: ctx.controller,
          auraHostPlayer: targetPlayer,
        });
      }
      return shuffleLibrary(current, ctx.controller);
    },
  } satisfies EffectExecution<'searchLibraryForAuraSubtypeAttachToTargetPlayer'>,
} as const;
