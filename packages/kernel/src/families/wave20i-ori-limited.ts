import { manaValue, printedCardTypes, type Color, type Condition } from '@mtg/dsl';
import { objectFilter } from '../continuous';
import { applyDamage, gainLife, type DamageInstance } from '../damage';
import { createRegenerationShield } from '../destruction';
import type { EffectExecution } from '../effects';
import { addEmblem } from '../emblems';
import { continuousEffectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import {
  controllerOf,
  copySnapshotOf,
  hasCardType,
  hasKeyword,
  hasKeywordAbility,
  hasSubtype,
  powerOf,
} from '../layers';
import { loseLife } from '../life';
import { liveStaticConditionHolds } from '../live-static';
import { addManaToPool } from '../mana';
import { lookupObject } from '../object-table';
import { nextBelow } from '../rng';
import type { DelayedTokenDeparture, DelayedZoneChange, GameState } from '../state';
import { emit, playerOf, putObject, withState } from '../trace';
import { cardMatchesCardFilter } from '../zone-filter';
import {
  createCopiedToken,
  drawCards,
  millCards,
  moveObject,
  putOnLibrary,
  revealTopCards,
  shuffleLibrary,
  tryObject,
  untapObject,
} from '../zones';

function apnapPlayers(active: PlayerId): readonly PlayerId[] {
  return active === 0 ? [0, 1] : [1, 0];
}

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

function playerTargetId(target: unknown, fallback: PlayerId): PlayerId {
  return typeof target === 'object' &&
    target !== null &&
    'kind' in target &&
    target.kind === 'player' &&
    'player' in target &&
    (target.player === 0 || target.player === 1)
    ? target.player
    : fallback;
}

function hasSpellMastery(state: GameState, player: PlayerId): boolean {
  return (
    state.players[player].graveyard.filter((oid) => {
      const card = lookupObject(state.objects, oid)?.card;
      return card !== undefined && (card.kind === 'instant' || card.kind === 'sorcery');
    }).length >= 2
  );
}

function conditionHoldsForController(
  state: GameState,
  sourceOid: ObjectId,
  controller: PlayerId,
  condition: Condition,
): boolean {
  if (condition.kind === 'spellMastery') return hasSpellMastery(state, controller);
  if (tryObject(state, sourceOid)?.zone === 'battlefield') {
    return liveStaticConditionHolds(state, condition, sourceOid);
  }
  if (condition.kind === 'duringYourTurn') return state.turn.active === controller;
  return false;
}

function cardManaValue(card: { readonly manaCost?: Parameters<typeof manaValue>[0] }): number {
  return card.manaCost !== undefined ? manaValue(card.manaCost) : 0;
}

export const wave20iOriLimitedExecution = {
  exileUncastEnteringCreaturesUntilEndOfTurn: {
    recheck: 'untargeted',
    apply: (_effect, ctx) =>
      withState(ctx.trace, {
        ...ctx.trace.state,
        turn: {
          ...ctx.trace.state.turn,
          exileUncastEnteringCreaturesThisTurn: true,
        },
      }),
  } satisfies EffectExecution<'exileUncastEnteringCreaturesUntilEndOfTurn'>,

  millCardsRepeatIfNonlandShareColor: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const targetPlayer = playerTargetId(ctx.target, opponentOf(ctx.controller));
      let current = ctx.trace;
      for (let guard = 0; guard < 200; guard += 1) {
        const beforeLib = playerOf(current.state, targetPlayer).library;
        if (beforeLib.length === 0) break;
        const toMill = beforeLib.slice(0, effect.count);
        current = millCards(current, targetPlayer, effect.count);
        const nonlandColors: readonly (readonly Color[])[] = toMill
          .map((oid) => tryObject(current.state, oid)?.card)
          .filter((card): card is NonNullable<typeof card> => card !== undefined && card.kind !== 'land')
          .map((card) => card.colors);
        let shared = false;
        for (let i = 0; i < nonlandColors.length && !shared; i += 1) {
          for (let j = i + 1; j < nonlandColors.length && !shared; j += 1) {
            if (nonlandColors[i]!.some((c) => nonlandColors[j]!.includes(c))) shared = true;
          }
        }
        if (!shared) break;
      }
      return current;
    },
  } satisfies EffectExecution<'millCardsRepeatIfNonlandShareColor'>,

  revealOpponentTopCastSpellsFree: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const opp = playerTargetId(ctx.target, opponentOf(ctx.controller));
      const oids = playerOf(ctx.trace.state, opp).library.slice(0, effect.count);
      const revealedTrace = revealTopCards(ctx.trace, opp, effect.count);
      if (oids.length === 0) return revealedTrace;
      let current = revealedTrace;
      const maxCasts =
        effect.castCountIfSpellMastery !== undefined && hasSpellMastery(current.state, ctx.controller)
          ? effect.castCountIfSpellMastery
          : effect.castCount;
      const eligible = oids
        .filter((oid) => {
          const card = tryObject(current.state, oid)?.card;
          return (
            card !== undefined &&
            (card.kind === 'instant' || card.kind === 'sorcery') &&
            effect.cardTypes.includes(card.kind)
          );
        })
        .sort(
          (a, b) =>
            cardManaValue(
              tryObject(current.state, b)!.card as { manaCost?: Parameters<typeof manaValue>[0] },
            ) -
            cardManaValue(
              tryObject(current.state, a)!.card as { manaCost?: Parameters<typeof manaValue>[0] },
            ),
        );
      const chosen = new Set<ObjectId>();
      for (const oid of eligible) {
        if (chosen.size >= maxCasts) break;
        const obj = tryObject(current.state, oid);
        if (obj === undefined) continue;
        chosen.add(oid);
        current = moveObject(current, oid, 'exile');
        const exiled = tryObject(current.state, oid);
        if (exiled?.zone === 'exile') {
          current = withState(
            current,
            putObject(current.state, {
              ...exiled,
              exilePlayPermission: {
                player: ctx.controller,
                turn: current.state.turn.number,
                castOnly: true,
              },
            }),
          );
        }
      }
      for (const oid of oids) {
        if (chosen.has(oid)) continue;
        if (tryObject(current.state, oid)?.zone === 'library') {
          current = moveObject(current, oid, 'graveyard');
        }
      }
      return current;
    },
  } satisfies EffectExecution<'revealOpponentTopCastSpellsFree'>,

  revealTopXPutLandsOntoBattlefieldTapped: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const count = ctx.x ?? 0;
      if (count <= 0) return ctx.trace;
      const oids = playerOf(ctx.trace.state, ctx.controller).library.slice(0, count);
      const revealedTrace = revealTopCards(ctx.trace, ctx.controller, count);
      let current = revealedTrace;
      const enteredLands: ObjectId[] = [];
      const rest: ObjectId[] = [];
      for (const oid of oids) {
        const card = tryObject(current.state, oid)?.card;
        if (card !== undefined && printedCardTypes(card).includes('land')) {
          current = moveObject(current, oid, 'battlefield', {
            controller: ctx.controller,
            tapped: true,
          });
          if (tryObject(current.state, oid)?.zone === 'battlefield') {
            enteredLands.push(oid);
          }
        } else {
          rest.push(oid);
        }
      }
      const remaining = [...rest];
      while (remaining.length > 0) {
        const [idx, rng] = nextBelow(current.state.rng, remaining.length);
        current = withState(current, { ...current.state, rng });
        const [picked] = remaining.splice(idx, 1);
        if (picked !== undefined && tryObject(current.state, picked)?.zone === 'library') {
          current = putOnLibrary(current, picked, 'bottom');
        }
      }
      if (effect.untapIfSpellMastery === true && hasSpellMastery(current.state, ctx.controller)) {
        for (const oid of enteredLands) {
          if (tryObject(current.state, oid)?.zone === 'battlefield') {
            current = untapObject(current, oid);
          }
        }
      }
      return current;
    },
  } satisfies EffectExecution<'revealTopXPutLandsOntoBattlefieldTapped'>,

  revealTopToHandRestGraveyard: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const oids = playerOf(ctx.trace.state, ctx.controller).library.slice(0, effect.count);
      const revealedTrace = revealTopCards(ctx.trace, ctx.controller, effect.count);
      if (oids.length === 0) return revealedTrace;
      let current = revealedTrace;
      const limit =
        effect.takeIfSpellMastery !== undefined && hasSpellMastery(current.state, ctx.controller)
          ? effect.takeIfSpellMastery
          : effect.take;
      const matching = oids
        .filter((oid) => {
          const card = tryObject(current.state, oid)?.card;
          return card !== undefined && cardMatchesCardFilter(card, ctx.controller, effect.filter);
        })
        .sort(
          (a, b) =>
            cardManaValue(
              tryObject(current.state, b)!.card as { manaCost?: Parameters<typeof manaValue>[0] },
            ) -
            cardManaValue(
              tryObject(current.state, a)!.card as { manaCost?: Parameters<typeof manaValue>[0] },
            ),
        );
      const taken = new Set(matching.slice(0, limit));
      for (const oid of oids) {
        if (tryObject(current.state, oid)?.zone !== 'library') continue;
        current = moveObject(current, oid, taken.has(oid) ? 'hand' : 'graveyard');
      }
      return current;
    },
  } satisfies EffectExecution<'revealTopToHandRestGraveyard'>,

  revealHandMayChooseCardDiscardElseDiscard: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const opp = playerTargetId(ctx.target, opponentOf(ctx.controller));
      const hand = [...playerOf(ctx.trace.state, opp).hand];
      let current = emit(ctx.trace, { type: 'handRevealed', player: opp, oids: hand });
      const matching = hand.filter((oid) => {
        const card = tryObject(current.state, oid)?.card;
        return card !== undefined && cardMatchesCardFilter(card, opp, effect.filter);
      });
      const shouldChoose =
        matching.length > 0 && (effect.fallbackCount <= 1 || hand.length < effect.fallbackCount);
      if (shouldChoose) {
        const best = [...matching].sort(
          (a, b) =>
            cardManaValue(
              tryObject(current.state, b)!.card as { manaCost?: Parameters<typeof manaValue>[0] },
            ) -
            cardManaValue(
              tryObject(current.state, a)!.card as { manaCost?: Parameters<typeof manaValue>[0] },
            ),
        )[0]!;
        const moved = moveObject(current, best, 'graveyard');
        return emit(moved, { type: 'cardsDiscarded', player: opp, oids: [best] });
      }
      const discarded: ObjectId[] = [];
      for (let i = 0; i < effect.fallbackCount; i += 1) {
        const liveHand = playerOf(current.state, opp).hand;
        if (liveHand.length === 0) break;
        const oid = liveHand[0]!;
        current = moveObject(current, oid, 'graveyard');
        discarded.push(oid);
      }
      return discarded.length === 0
        ? current
        : emit(current, { type: 'cardsDiscarded', player: opp, oids: discarded });
    },
  } satisfies EffectExecution<'revealHandMayChooseCardDiscardElseDiscard'>,

  eachOpponentWithoutSubtypeLosesLife: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const opp = opponentOf(ctx.controller);
      const controlsSubtype = ctx.trace.state.battlefield.some(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === opp && hasSubtype(ctx.trace.state, oid, effect.subtype),
      );
      return controlsSubtype ? ctx.trace : loseLife(ctx.trace, opp, effect.amount);
    },
  } satisfies EffectExecution<'eachOpponentWithoutSubtypeLosesLife'>,

  targetCreatureDealsPowerDamageToEachOtherCreatureAndEachOpponent: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const targetOid = permanentTargetOid(ctx.target);
      if (targetOid === null || tryObject(ctx.trace.state, targetOid)?.zone !== 'battlefield') {
        return ctx.trace;
      }
      const amount = powerOf(ctx.trace.state, targetOid);
      if (amount <= 0) return ctx.trace;
      const sourceObj = tryObject(ctx.trace.state, targetOid)!;
      const deathtouch = hasKeyword(ctx.trace.state, targetOid, 'deathtouch');
      const lifelink = hasKeyword(ctx.trace.state, targetOid, 'lifelink');
      const infect = hasKeywordAbility(ctx.trace.state, targetOid, 'infect');
      const sourceController = controllerOf(ctx.trace.state, targetOid);
      const instances: DamageInstance[] = [];
      for (const oid of ctx.trace.state.battlefield) {
        if (oid === targetOid || !hasCardType(ctx.trace.state, oid, 'creature')) continue;
        instances.push({
          sourceOid: targetOid,
          sourceIncarnation: sourceObj.incarnation ?? 0,
          controller: sourceController,
          recipient: { kind: 'permanent', oid },
          amount,
          deathtouch,
          lifelink,
          ...(infect ? { infect: true } : {}),
          combat: false,
          preventable: true,
        });
      }
      instances.push({
        sourceOid: targetOid,
        sourceIncarnation: sourceObj.incarnation ?? 0,
        controller: sourceController,
        recipient: { kind: 'player', player: opponentOf(ctx.controller) },
        amount,
        deathtouch,
        lifelink,
        ...(infect ? { infect: true } : {}),
        combat: false,
        preventable: true,
      });
      return applyDamage(ctx.trace, instances);
    },
  } satisfies EffectExecution<'targetCreatureDealsPowerDamageToEachOtherCreatureAndEachOpponent'>,

  createTokenCopyOfTriggeringCreatureHasteExileEndStep: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const subjectOid = ctx.triggeringCreature;
      if (subjectOid === undefined) return ctx.trace;
      const subjectObj = tryObject(ctx.trace.state, subjectOid);
      if (subjectObj === undefined) return ctx.trace;
      const snapshot =
        subjectObj.zone === 'battlefield'
          ? copySnapshotOf(ctx.trace.state, subjectOid)
          : (subjectObj.lastKnownCopiableCard ?? subjectObj.card);
      const beforeBf = new Set(ctx.trace.state.battlefield);
      let current = createCopiedToken(ctx.trace, ctx.controller, snapshot);
      const created = current.state.battlefield.filter((oid) => !beforeBf.has(oid));
      if (created.length === 0) return current;
      const tokens = created.map((oid) => ({
        oid,
        incarnation: tryObject(current.state, oid)?.incarnation ?? 0,
      }));
      let nextId = current.state.nextId;
      const hasteEffects = created.map((oid) => {
        const seq = nextId++;
        return {
          id: continuousEffectId(seq),
          sourceOid: ctx.sourceOid,
          timestamp: seq,
          duration: 'permanent' as const,
          enabledWhile: null,
          affects: objectFilter({ oids: [oid] }),
          kind: 'abilityChange' as const,
          layer: '6' as const,
          addKeywords: ['haste' as const],
          addKeywordAbilities: [],
          removeKeywords: [],
          removeKeywordAbilities: [],
          addAbilities: [],
          prohibitActivation: false,
          removeAll: false,
        };
      });
      const { step, number } = current.state.turn;
      const pastWindow = step === 'end' || step === 'cleanup';
      const depId = nextId++;
      const sourceCard =
        ctx.delayedSourceCard ?? ctx.sourceCard ?? tryObject(current.state, ctx.sourceOid)?.card ?? snapshot;
      const record: DelayedTokenDeparture = {
        id: depId,
        sourceOid: ctx.sourceOid,
        sourceCard,
        sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
        controller: ctx.controller,
        tokens,
        when: 'nextEndStep',
        action: 'exile',
        dueTurn: pastWindow ? number + 1 : number,
      };
      current = withState(current, {
        ...current.state,
        nextId,
        continuous: [...current.state.continuous, ...hasteEffects],
        delayedTokenDepartures: [...(current.state.delayedTokenDepartures ?? []), record],
      });
      return current;
    },
  } satisfies EffectExecution<'createTokenCopyOfTriggeringCreatureHasteExileEndStep'>,

  preventCombatDamageByFilterThisTurn: {
    recheck: 'untargeted',
    apply: (effect, ctx) =>
      withState(ctx.trace, {
        ...ctx.trace.state,
        turn: {
          ...ctx.trace.state.turn,
          preventCombatDamageMaxPowerThisTurn: [
            ...(ctx.trace.state.turn.preventCombatDamageMaxPowerThisTurn ?? []),
            effect.maxPower,
          ],
        },
      }),
  } satisfies EffectExecution<'preventCombatDamageByFilterThisTurn'>,

  shuffleHandAndOwnedPermanentsDrawPutLands: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      let current = ctx.trace;
      const order = apnapPlayers(current.state.turn.active);
      const counts = new Map<PlayerId, number>();
      for (const player of order) {
        const hand = [...playerOf(current.state, player).hand];
        const ownedPermanents = current.state.battlefield.filter(
          (oid) => tryObject(current.state, oid)?.owner === player,
        );
        counts.set(player, hand.length + ownedPermanents.length);
        for (const oid of [...hand, ...ownedPermanents]) {
          current = moveObject(current, oid, 'library');
        }
        current = shuffleLibrary(current, player);
      }
      for (const player of order) {
        const drawCount = counts.get(player) ?? 0;
        if (drawCount > 0) current = drawCards(current, player, drawCount);
      }
      for (const player of order) {
        const lands = playerOf(current.state, player).hand.filter((oid) => {
          const card = tryObject(current.state, oid)?.card;
          return card !== undefined && printedCardTypes(card).includes('land');
        });
        for (const oid of lands) {
          if (tryObject(current.state, oid)?.zone === 'hand') {
            current = moveObject(current, oid, 'battlefield', { controller: player });
          }
        }
      }
      return current;
    },
  } satisfies EffectExecution<'shuffleHandAndOwnedPermanentsDrawPutLands'>,

  revealTopIfCreatureDrawPowerGainToughness: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      if (effect.scryCount !== undefined && effect.scryCount > 0) {
        const lib = playerOf(current.state, ctx.controller).library;
        const n = Math.min(effect.scryCount, lib.length);
        if (n > 1) {
          const window = lib.slice(0, n);
          const rest = lib.slice(n);
          // Choose the highest-power creature in the scry window to keep on top; non-creatures go to bottom.
          const creatures = window
            .filter((oid) => tryObject(current.state, oid)?.card.kind === 'creature')
            .sort((a, b) => {
              const ca = tryObject(current.state, a)?.card;
              const cb = tryObject(current.state, b)?.card;
              const pa = ca?.kind === 'creature' ? ca.power : 0;
              const pb = cb?.kind === 'creature' ? cb.power : 0;
              return pb - pa;
            });
          const nonCreatures = window.filter(
            (oid) => tryObject(current.state, oid)?.card.kind !== 'creature',
          );
          const newLib = [...creatures, ...rest, ...nonCreatures];
          const players = [...current.state.players] as [
            (typeof current.state.players)[0],
            (typeof current.state.players)[1],
          ];
          players[ctx.controller] = { ...players[ctx.controller], library: newLib };
          current = withState(current, { ...current.state, players });
        }
      }
      const topOid = playerOf(current.state, ctx.controller).library[0];
      const revealed = revealTopCards(current, ctx.controller, 1);
      if (topOid === undefined) return revealed;
      const topCard = tryObject(revealed.state, topOid)?.card;
      if (topCard?.kind !== 'creature') return revealed;
      let after = revealed;
      if (topCard.power > 0) after = drawCards(after, ctx.controller, topCard.power);
      if (topCard.toughness > 0) after = gainLife(after, ctx.controller, topCard.toughness, false);
      return after;
    },
  } satisfies EffectExecution<'revealTopIfCreatureDrawPowerGainToughness'>,

  returnNonlandPermanentsManaValueChosenXOrLess: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const cap = ctx.x ?? 0;
      const toReturn = ctx.trace.state.battlefield.filter((oid) => {
        if (hasCardType(ctx.trace.state, oid, 'land')) return false;
        const obj = tryObject(ctx.trace.state, oid);
        if (obj === undefined) return false;
        const card = obj.faceCard ?? obj.copiableCard ?? obj.card;
        return cardManaValue(card as { manaCost?: Parameters<typeof manaValue>[0] }) <= cap;
      });
      let current = ctx.trace;
      for (const oid of toReturn) {
        if (tryObject(current.state, oid)?.zone === 'battlefield') {
          current = moveObject(current, oid, 'hand');
        }
      }
      return current;
    },
  } satisfies EffectExecution<'returnNonlandPermanentsManaValueChosenXOrLess'>,

  dealDamageToEachOpponentAndGiveUpkeepDamageEmblem: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const opp = opponentOf(ctx.controller);
      const beforeEvents = ctx.trace.events.length;
      const sourceObj = tryObject(ctx.trace.state, ctx.sourceOid);
      let current = applyDamage(ctx.trace, [
        {
          sourceOid: ctx.sourceOid,
          sourceIncarnation: sourceObj?.incarnation ?? 0,
          controller: ctx.controller,
          recipient: { kind: 'player', player: opp },
          amount: effect.damage,
          deathtouch: false,
          lifelink: false,
          combat: false,
          preventable: true,
          ...(ctx.sourceCard === undefined ? {} : { sourceCard: ctx.sourceCard }),
        },
      ]);
      const dealt = current.events
        .slice(beforeEvents)
        .some(
          (ev) =>
            ev.type === 'damageDealt' &&
            ev.target.kind === 'player' &&
            ev.target.player === opp &&
            ev.amount > 0,
        );
      if (dealt) {
        current = addEmblem(current, opp, {
          name: 'Upkeep Damage Emblem',
          triggers: [
            {
              kind: 'triggered',
              event: { kind: 'phase', step: 'upkeep', controller: 'you' },
              effects: [{ kind: 'dealDamage', amount: effect.emblemDamage, target: { kind: 'noTarget' } }],
            },
          ],
        });
      }
      return current;
    },
  } satisfies EffectExecution<'dealDamageToEachOpponentAndGiveUpkeepDamageEmblem'>,

  returnTriggeringCreatureAtNextEndStep: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const oid = ctx.triggeringCreature;
      if (oid === undefined) return ctx.trace;
      const obj = tryObject(ctx.trace.state, oid);
      if (obj === undefined || obj.zone !== 'graveyard' || obj.token) return ctx.trace;
      const sourceCard = ctx.delayedSourceCard ?? ctx.sourceCard ?? obj.card;
      const { step, number } = ctx.trace.state.turn;
      const pastWindow = step === 'end' || step === 'cleanup';
      const id = ctx.trace.state.nextId;
      const record: DelayedZoneChange = {
        id,
        sourceOid: ctx.sourceOid,
        sourceCard,
        sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
        controller: ctx.controller,
        targetOid: oid,
        targetIncarnation: obj.incarnation ?? 0,
        dueTurn: pastWindow ? number + 1 : number,
        from: 'graveyard',
        destination: 'battlefield',
        tapped: false,
        under: 'controller',
      };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: id + 1,
        delayedZoneChanges: [...(ctx.trace.state.delayedZoneChanges ?? []), record],
      });
    },
  } satisfies EffectExecution<'returnTriggeringCreatureAtNextEndStep'>,

  regenerateAllOtherControlledCreatures: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      if (
        effect.onlyIf !== undefined &&
        !conditionHoldsForController(ctx.trace.state, ctx.sourceOid, ctx.controller, effect.onlyIf.condition)
      ) {
        return ctx.trace;
      }
      const excluded = permanentTargetOid(ctx.target);
      let current = ctx.trace;
      for (const oid of current.state.battlefield) {
        if (oid === excluded) continue;
        if (controllerOf(current.state, oid) !== ctx.controller) continue;
        if (!hasCardType(current.state, oid, 'creature')) continue;
        current = createRegenerationShield(current, oid, ctx.controller);
      }
      return current;
    },
  } satisfies EffectExecution<'regenerateAllOtherControlledCreatures'>,

  pumpTriggeringCreaturePerOtherControlledCreature: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const targetOid = ctx.triggeringCreature;
      if (targetOid === undefined || tryObject(ctx.trace.state, targetOid)?.zone !== 'battlefield') {
        return ctx.trace;
      }
      const count = ctx.trace.state.battlefield.filter(
        (oid) =>
          oid !== targetOid &&
          controllerOf(ctx.trace.state, oid) === ctx.controller &&
          hasCardType(ctx.trace.state, oid, 'creature'),
      ).length;
      if (count <= 0) return ctx.trace;
      const seq = ctx.trace.state.nextId;
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: seq + 1,
        continuous: [
          ...ctx.trace.state.continuous,
          {
            id: continuousEffectId(seq),
            sourceOid: ctx.sourceOid,
            timestamp: seq,
            duration: 'endOfTurn',
            enabledWhile: null,
            affects: objectFilter({ oids: [targetOid] }),
            kind: 'ptMod',
            layer: '7c',
            power: count * effect.powerPer,
            toughness: count * effect.toughnessPer,
          },
        ],
      });
    },
  } satisfies EffectExecution<'pumpTriggeringCreaturePerOtherControlledCreature'>,

  untapTargetIfRenowned: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const targetOid = permanentTargetOid(ctx.target);
      if (targetOid === null) return ctx.trace;
      const obj = tryObject(ctx.trace.state, targetOid);
      if (obj?.zone !== 'battlefield' || obj.renowned !== true) return ctx.trace;
      return untapObject(ctx.trace, targetOid);
    },
  } satisfies EffectExecution<'untapTargetIfRenowned'>,

  addManaPerRemovedCounter: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const amount = ctx.removedCounterCount ?? ctx.x ?? 0;
      if (amount <= 0) return ctx.trace;
      const color = effect.produces[0] ?? 'C';
      return addManaToPool(ctx.trace, ctx.controller, ctx.sourceOid, color, amount);
    },
  } satisfies EffectExecution<'addManaPerRemovedCounter'>,

  watchTargetCreatureDamageDiesControllerLosesLife: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const targetOid = permanentTargetOid(ctx.target);
      if (targetOid === null) return ctx.trace;
      const obj = tryObject(ctx.trace.state, targetOid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      return withState(ctx.trace, {
        ...ctx.trace.state,
        turn: {
          ...ctx.trace.state.turn,
          watchCreatureDamageDiesLifeLoss: [
            ...(ctx.trace.state.turn.watchCreatureDamageDiesLifeLoss ?? []),
            {
              watcherOid: targetOid,
              watcherIncarnation: obj.incarnation ?? 0,
              lifeLoss: effect.lifeLoss,
            },
          ],
        },
      });
    },
  } satisfies EffectExecution<'watchTargetCreatureDamageDiesControllerLosesLife'>,
} as const;
