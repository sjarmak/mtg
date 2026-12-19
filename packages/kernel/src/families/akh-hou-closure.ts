/**
 * CR-faithful kernel executions for Amonkhet / Hour of Devastation (`akh-hou`,
 * including Amonkhet Invocations and Planeswalker Deck exclusives) general mechanics.
 */
import { cardManaValue, type EffectOf, type InstantCard, type SorceryCard } from '@mtg/dsl';
import { counterCount, onlyObject, type ContinuousEffect } from '../continuous';
import { applyDamage, gainLife } from '../damage';
import type { DamageInstance } from '../damage-types';
import { destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { canPlayerWinGame } from '../game-rules';
import { continuousEffectId, copiedSpellObjectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import { controllerOf } from '../layers';
import { executePayment, planPayment } from '../mana';
import { staticPlayerRuleApplies } from '../player-rules';
import { endGameWith } from '../sba';
import type { StackEntry } from '../state';
import { emit, playerOf, putObject, updatePlayer, withState, type Trace } from '../trace';
import { cardMatchesCardFilter } from '../zone-filter';
import { getObject, moveObject, tapObject, tryObject } from '../zones';

function noncombatDamage(
  sourceOid: ObjectId,
  controller: PlayerId,
  recipient: DamageInstance['recipient'],
  amount: number,
): DamageInstance {
  return {
    sourceOid,
    controller,
    recipient,
    amount,
    deathtouch: false,
    lifelink: false,
    combat: false,
    preventable: true,
  };
}

function counterStackEntry(trace: Trace, stackOid: ObjectId, by: ObjectId): Trace {
  const index = trace.state.stack.findIndex((entry) => entry.oid === stackOid);
  if (index < 0) return trace;
  const entry = trace.state.stack[index]!;
  if (entry.ability === null) {
    const spellObj = tryObject(trace.state, entry.oid);
    const spellCard = entry.copiedSpell?.card ?? spellObj?.faceCard ?? spellObj?.card;
    const uncounterable =
      entry.cannotBeCountered === true ||
      spellObj?.cantBeCountered === true ||
      spellCard?.cannotBeCountered === true ||
      staticPlayerRuleApplies(trace.state, entry.controller, 'spellsCantBeCountered');
    if (uncounterable) return trace;
    const nextStack = trace.state.stack.filter((_, i) => i !== index);
    let current = emit(withState(trace, { ...trace.state, stack: nextStack }), {
      type: 'spellCountered',
      oid: entry.oid,
      by,
    });
    if (entry.copiedSpell === undefined && tryObject(current.state, entry.oid)?.zone === 'stack') {
      current = moveObject(current, entry.oid, 'graveyard');
    }
    return current;
  }
  const nextStack = trace.state.stack.filter((_, i) => i !== index);
  return emit(withState(trace, { ...trace.state, stack: nextStack }), {
    type: 'spellCountered',
    oid: entry.oid,
    by,
  });
}

export const akhHouClosureExecution = {
  // 1. Approach of the Second Sun: cast-from-hand game-history win, else tuck Nth from top and gain life.
  winIfCastFromHandAndCastSameNameBeforeElseTuckAndGainLife: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'winIfCastFromHandAndCastSameNameBeforeElseTuckAndGainLife'>, ctx) => {
      const sourceObj = tryObject(ctx.trace.state, ctx.sourceOid);
      const spellName = sourceObj?.card.name ?? ctx.sourceCard?.name;
      const castFromHand = sourceObj?.castFromHand === true;
      const castNames = ctx.trace.state.spellNamesCastThisGame?.[ctx.controller] ?? [];
      const sameNameCount =
        spellName === undefined ? 0 : castNames.filter((name) => name === spellName).length;
      // This spell's own cast is already recorded in spellNamesCastThisGame, so >= 2 means
      // another spell with the same name was cast earlier this game.
      if (castFromHand && sameNameCount >= 2) {
        return canPlayerWinGame(ctx.trace.state, ctx.controller)
          ? endGameWith(ctx.trace, ctx.controller, opponentOf(ctx.controller), 'spellOrAbility')
          : ctx.trace;
      }
      let current = ctx.trace;
      if (sourceObj !== undefined && sourceObj.zone === 'stack') {
        const owner = sourceObj.owner;
        current = moveObject(current, ctx.sourceOid, 'library');
        const lib = playerOf(current.state, owner).library;
        const withoutSelf = lib.filter((id) => id !== ctx.sourceOid);
        const insertAt = Math.min(effect.libraryPositionFromTop - 1, withoutSelf.length);
        const reordered = [...withoutSelf.slice(0, insertAt), ctx.sourceOid, ...withoutSelf.slice(insertAt)];
        current = withState(
          current,
          updatePlayer(current.state, owner, (seat) => ({ ...seat, library: reordered })),
        );
      }
      return gainLife(current, ctx.controller, effect.lifeGain, false);
    },
  } satisfies EffectExecution<'winIfCastFromHandAndCastSameNameBeforeElseTuckAndGainLife'>,

  // 2. Gideon of the Trials +1: until your next turn, prevent all damage target permanent would deal.
  preventAllDamageFromTargetPermanentUntilNextTurn: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'preventAllDamageFromTargetPermanentUntilNextTurn'>, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const targetObj = tryObject(ctx.trace.state, ctx.target.oid);
      if (targetObj?.zone !== 'battlefield') return ctx.trace;
      const existing = ctx.trace.state.preventAllDamageFromSourcesUntilNextTurn ?? [];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        preventAllDamageFromSourcesUntilNextTurn: [
          ...existing,
          {
            sourceOid: targetObj.oid,
            sourceIncarnation: targetObj.incarnation ?? 0,
            controller: ctx.controller,
          },
        ],
      });
    },
  } satisfies EffectExecution<'preventAllDamageFromTargetPermanentUntilNextTurn'>,

  // 3. Glyph Keeper: counter the spell or ability that triggered this ability.
  counterTriggeringSpellOrAbility: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'counterTriggeringSpellOrAbility'>, ctx) => {
      if (ctx.triggeringStackOid === undefined) return ctx.trace;
      return counterStackEntry(ctx.trace, ctx.triggeringStackOid, ctx.sourceOid);
    },
  } satisfies EffectExecution<'counterTriggeringSpellOrAbility'>,

  // 4. Liliana, Death's Majesty -3: return target creature from graveyard as a <color> <Subtype> in addition.
  returnTargetCreatureFromGraveyardAsColorSubtype: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'returnTargetCreatureFromGraveyardAsColorSubtype'>, ctx) => {
      if (ctx.target?.kind !== 'card') return ctx.trace;
      const cardObj = tryObject(ctx.trace.state, ctx.target.oid);
      if (cardObj?.zone !== 'graveyard') return ctx.trace;
      const current = moveObject(ctx.trace, ctx.target.oid, 'battlefield', { controller: ctx.controller });
      if (tryObject(current.state, ctx.target.oid)?.zone !== 'battlefield') return current;
      const baseId = current.state.nextId + 1;
      const typeEffect: ContinuousEffect = {
        id: continuousEffectId(baseId),
        sourceOid: ctx.sourceOid,
        duration: 'permanent',
        timestamp: baseId,
        affects: onlyObject(ctx.target.oid),
        enabledWhile: null,
        kind: 'typeChange',
        layer: '4',
        addTypes: [],
        removeTypes: [],
        addSubtypes: [effect.subtype],
        removeAllSubtypes: false,
      };
      const colorEffect: ContinuousEffect = {
        id: continuousEffectId(baseId + 1),
        sourceOid: ctx.sourceOid,
        duration: 'permanent',
        timestamp: baseId + 1,
        affects: onlyObject(ctx.target.oid),
        enabledWhile: null,
        kind: 'colorChange',
        layer: '5',
        setColors: null,
        addColors: [effect.color],
      };
      return withState(current, {
        ...current.state,
        nextId: baseId + 1,
        continuous: [...current.state.continuous, typeEffect, colorEffect],
      });
    },
  } satisfies EffectExecution<'returnTargetCreatureFromGraveyardAsColorSubtype'>,

  // 5. Nissa, Steward of Elements 0: look at top card; if land or creature with MV <= source counters, put onto battlefield.
  lookTopPutLandOrCreatureWithinSourceCounters: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'lookTopPutLandOrCreatureWithinSourceCounters'>, ctx) => {
      const topOid = playerOf(ctx.trace.state, ctx.controller).library[0];
      if (topOid === undefined) return ctx.trace;
      const topObj = getObject(ctx.trace.state, topOid);
      const sourceObj = tryObject(ctx.trace.state, ctx.sourceOid);
      const counters =
        sourceObj?.zone === 'battlefield' ? counterCount(sourceObj.counters, effect.counter) : 0;
      const isLand = topObj.card.kind === 'land';
      const isEligibleCreature = topObj.card.kind === 'creature' && cardManaValue(topObj.card) <= counters;
      if (!isLand && !isEligibleCreature) return ctx.trace;
      return moveObject(ctx.trace, topOid, 'battlefield', { controller: ctx.controller });
    },
  } satisfies EffectExecution<'lookTopPutLandOrCreatureWithinSourceCounters'>,

  // 6. Apocalypse Demon: tap this creature unless you sacrifice [another] matching permanent.
  tapSelfUnlessSacrificeMatching: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'tapSelfUnlessSacrificeMatching'>, ctx) => {
      const candidates = ctx.trace.state.battlefield
        .filter((oid) => {
          if (effect.other === true && oid === ctx.sourceOid) return false;
          if (controllerOf(ctx.trace.state, oid) !== ctx.controller) return false;
          const obj = tryObject(ctx.trace.state, oid);
          return obj !== undefined && cardMatchesCardFilter(obj.card, ctx.controller, effect.filter);
        })
        .sort(
          (a, b) =>
            cardManaValue(getObject(ctx.trace.state, a).card) -
            cardManaValue(getObject(ctx.trace.state, b).card),
        );
      const fodder = candidates[0];
      if (fodder !== undefined) {
        return sacrificePermanent(ctx.trace, fodder, ctx.controller);
      }
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (source?.zone === 'battlefield') {
        return tapObject(ctx.trace, ctx.sourceOid);
      }
      return ctx.trace;
    },
  } satisfies EffectExecution<'tapSelfUnlessSacrificeMatching'>,

  // 7. Nicol Bolas, God-Pharaoh +2: target opponent exiles until nonland; you may cast it free until EOT.
  opponentExilesTopUntilNonlandCastFreeUntilEndOfTurn: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'opponentExilesTopUntilNonlandCastFreeUntilEndOfTurn'>, ctx) => {
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
      let current = ctx.trace;
      while (playerOf(current.state, targetPlayer).library.length > 0) {
        const topOid = playerOf(current.state, targetPlayer).library[0]!;
        const topCard = getObject(current.state, topOid).card;
        current = moveObject(current, topOid, 'exile');
        if (topCard.kind !== 'land') {
          const exiled = tryObject(current.state, topOid);
          if (exiled?.zone === 'exile') {
            current = withState(
              current,
              putObject(current.state, {
                ...exiled,
                exileCastPermission: { player: ctx.controller, turn: current.state.turn.number },
              }),
            );
          }
          break;
        }
      }
      return current;
    },
  } satisfies EffectExecution<'opponentExilesTopUntilNonlandCastFreeUntilEndOfTurn'>,

  // 8. Nicol Bolas, God-Pharaoh +1: each opponent exiles N cards from their hand.
  eachOpponentExilesFromHand: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'eachOpponentExilesFromHand'>, ctx) => {
      let current = ctx.trace;
      for (const seat of current.state.players) {
        if (seat.id === ctx.controller || seat.lost) continue;
        const hand = [...playerOf(current.state, seat.id).hand].sort(
          (a, b) =>
            cardManaValue(getObject(current.state, a).card) - cardManaValue(getObject(current.state, b).card),
        );
        const toExile = hand.slice(0, effect.count);
        for (const oid of toExile) {
          current = moveObject(current, oid, 'exile');
        }
      }
      return current;
    },
  } satisfies EffectExecution<'eachOpponentExilesFromHand'>,

  // 9. Nicol Bolas, God-Pharaoh -4: deal N damage to target opponent, opponent's creature, or opponent's planeswalker.
  dealDamageToOpponentOrOpponentsCreatureOrPlaneswalker: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'dealDamageToOpponentOrOpponentsCreatureOrPlaneswalker'>, ctx) => {
      if (ctx.target === null) return ctx.trace;
      const recipient: DamageInstance['recipient'] | null =
        ctx.target.kind === 'player'
          ? { kind: 'player', player: ctx.target.player }
          : ctx.target.kind === 'permanent'
            ? { kind: 'permanent', oid: ctx.target.oid }
            : null;
      if (recipient === null) return ctx.trace;
      return applyDamage(ctx.trace, [
        noncombatDamage(ctx.sourceOid, ctx.controller, recipient, effect.amount),
      ]);
    },
  } satisfies EffectExecution<'dealDamageToOpponentOrOpponentsCreatureOrPlaneswalker'>,

  // 10. Counterbalance: reveal top card of library; counter triggering spell if same MV.
  revealTopAndCounterTriggeringSpellIfSameManaValue: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'revealTopAndCounterTriggeringSpellIfSameManaValue'>, ctx) => {
      const topOid = playerOf(ctx.trace.state, ctx.controller).library[0];
      if (topOid === undefined) return ctx.trace;
      const current = emit(ctx.trace, {
        type: 'libraryCardsRevealed',
        player: ctx.controller,
        oids: [topOid],
      });
      if (ctx.triggeringStackOid === undefined) return current;
      const entry = current.state.stack.find(
        (candidate) => candidate.oid === ctx.triggeringStackOid && candidate.ability === null,
      );
      if (entry === undefined) return current;
      const spellObj = tryObject(current.state, entry.oid);
      const spellCard = entry.copiedSpell?.card ?? spellObj?.faceCard ?? spellObj?.card;
      if (spellCard === undefined) return current;
      const xAdd =
        spellCard.kind !== 'land' && spellCard.manaCost.hasX
          ? (spellCard.manaCost.xSymbols ?? 1) * (entry.x ?? 0)
          : 0;
      const spellMv = cardManaValue(spellCard) + xAdd;
      const revealedMv = cardManaValue(getObject(current.state, topOid).card);
      if (revealedMv !== spellMv) return current;
      return counterStackEntry(current, entry.oid, ctx.sourceOid);
    },
  } satisfies EffectExecution<'revealTopAndCounterTriggeringSpellIfSameManaValue'>,

  // 11. Chain Lightning: deal N damage; recipient or controller may pay cost to copy and retarget.
  dealDamageTargetMayPayToCopySpell: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'dealDamageTargetMayPayToCopySpell'>, ctx) => {
      if (ctx.target === null) return ctx.trace;
      const recipient: DamageInstance['recipient'] | null =
        ctx.target.kind === 'player'
          ? { kind: 'player', player: ctx.target.player }
          : ctx.target.kind === 'permanent'
            ? { kind: 'permanent', oid: ctx.target.oid }
            : null;
      if (recipient === null) return ctx.trace;
      const recipientController =
        ctx.target.kind === 'player' ? ctx.target.player : controllerOf(ctx.trace.state, ctx.target.oid);
      let current = applyDamage(ctx.trace, [
        noncombatDamage(ctx.sourceOid, ctx.controller, recipient, effect.amount),
      ]);
      // Only offer copy when the damaged player/controller is an opponent of the spell's controller
      // and can pay the copy cost, targeting back at the original controller.
      if (recipientController !== ctx.controller) {
        const payment = planPayment(current.state, recipientController, effect.copyCost);
        const spellCard = ctx.sourceCard ?? tryObject(current.state, ctx.sourceOid)?.card;
        if (
          payment !== null &&
          spellCard !== undefined &&
          (spellCard.kind === 'instant' || spellCard.kind === 'sorcery')
        ) {
          current = executePayment(current, recipientController, effect.copyCost, payment);
          const copyOid = copiedSpellObjectId(current.state.nextId);
          const copyTarget = { kind: 'player' as const, player: opponentOf(recipientController) };
          const copyEntry: StackEntry = {
            oid: copyOid,
            controller: recipientController,
            targets: [copyTarget],
            targetIncarnations: [null],
            ability: null,
            mode: null,
            triggerContext: null,
            x: null,
            sourceCharacteristics: null,
            copiedSpell: {
              card: spellCard as InstantCard | SorceryCard,
              copiedFrom: ctx.sourceOid,
              sourceOid: ctx.sourceOid,
            },
          };
          current = emit(
            withState(current, {
              ...current.state,
              nextId: current.state.nextId + 1,
              stack: [...current.state.stack, copyEntry],
            }),
            {
              type: 'spellCopied',
              player: recipientController,
              oid: copyOid,
              copiedFrom: ctx.sourceOid,
              targets: [copyTarget],
              chosenX: null,
            },
          );
        }
      }
      return current;
    },
  } satisfies EffectExecution<'dealDamageTargetMayPayToCopySpell'>,

  // 12. Desolation Angel: destroy all matching permanents you control; if kicked, destroy all matching permanents instead.
  destroyAllYourMatchingOrAllIfKicked: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'destroyAllYourMatchingOrAllIfKicked'>, ctx) => {
      const sourceObj = tryObject(ctx.trace.state, ctx.sourceOid);
      const isKicked = (sourceObj?.kicked ?? 0) > 0;
      const targets = ctx.trace.state.battlefield.filter((oid) => {
        if (!isKicked && controllerOf(ctx.trace.state, oid) !== ctx.controller) return false;
        const obj = tryObject(ctx.trace.state, oid);
        return obj !== undefined && cardMatchesCardFilter(obj.card, ctx.controller, effect.filter);
      });
      return targets.reduce((current, oid) => destroyPermanent(current, oid, 'destroyEffect'), ctx.trace);
    },
  } satisfies EffectExecution<'destroyAllYourMatchingOrAllIfKicked'>,
} as const;
