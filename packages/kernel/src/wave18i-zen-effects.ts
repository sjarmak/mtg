/**
 * Wave 18I (Zendikar Limited) effect execution handlers.
 *
 * Each handler is general, CR-faithful, and reuses the kernel's existing zone,
 * life, counter, destruction, attachment, and copy primitives without card-name
 * branches.
 */
import type { Card, CardFilter, EffectOf, TargetSpec } from '@mtg/dsl';
import { cardManaValue, printedCardTypes } from '@mtg/dsl';
import { placeCounters } from './counters';
import { counterCount } from './continuous';
import { applyDamage, gainLife } from './damage';
import { destroyPermanent, sacrificePermanent } from './destruction';
import { opponentOf, type ObjectId, type PlayerId } from './ids';
import { characteristicsOf, controllerOf, hasCardType, powerOf, toughnessOf } from './layers';
import { loseLife, setLife } from './life';
import type { GameState, StackEntry, Target } from './state';
import { emit, withState, type Trace } from './trace';
import { cardMatchesCardFilter } from './zone-filter';
import {
  createToken,
  getObject,
  isOnBattlefield,
  moveObject,
  putObjectsOnOwnersLibrariesThenShuffle,
  revealTopCards,
  tapObject,
  tryObject,
  untapObject,
} from './zones';

export interface Wave18iApplyContext {
  readonly trace: Trace;
  readonly sourceOid: ObjectId;
  readonly controller: PlayerId;
  readonly target: Target | null;
  readonly number: (amount: EffectOf<'revealAndChooseDiscard'>['count']) => number;
}

type Wave18iEffectKind =
  | 'damageCantBePreventedThisTurn'
  | 'grantOpponentHexproofUntilEndOfTurn'
  | 'loseKeywordUntilEndOfTurn'
  | 'chooseCardTypeEachPlayerSacrifices'
  | 'doubleTargetControllerLifeTotal'
  | 'putSelfAndBlockedCreaturesOnOwnersLibrariesThenShuffle'
  | 'sacrificeSelfUnlessReturnLand'
  | 'sacrificeSelfUnlessSacrificeLand'
  | 'revealAndChooseDiscard'
  | 'revealAllMatchingAndDiscard'
  | 'defendingPlayerRevealsTopIfLandToHand'
  | 'untapAllAttackingCreatures'
  | 'putBlazeCounterOnLand'
  | 'putMatchingCardFromHandOntoBattlefield'
  | 'lookAtTopCardsMayPutCreatureOntoBattlefield'
  | 'lookAtTopCardMayPutLandTapped'
  | 'controlTargetPlayerNextTurn'
  | 'castMatchingFromGraveyardWithoutPayingManaCost'
  | 'skipNextTurn'
  | 'loseHalfLifeRoundedUp'
  | 'destroyCreatureAndCreateTokenWithItsStats'
  | 'copyTriggeringSpell'
  | 'doubleDamageFromYourSourcesThisTurn'
  | 'putCountersOnCreaturesEnteredThisTurn'
  | 'exileAnyNumberOfTargetSpells';

export interface Wave18iExecution<K extends Wave18iEffectKind> {
  readonly recheck: Extract<EffectOf<K>, { readonly target: TargetSpec }> extends never
    ? 'untargeted'
    : 'printedMode';
  readonly apply: (effect: EffectOf<K>, ctx: Wave18iApplyContext) => Trace;
}

function compareIds(a: ObjectId, b: ObjectId): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function targetPlayerOf(ctx: Wave18iApplyContext): PlayerId | null {
  if (ctx.target?.kind === 'player') return ctx.target.player;
  return null;
}

function targetPermanentOf(ctx: Wave18iApplyContext): ObjectId | null {
  if (ctx.target?.kind === 'permanent' && isOnBattlefield(ctx.trace.state, ctx.target.oid)) {
    return ctx.target.oid;
  }
  return null;
}

function bestCardValue(card: Card): number {
  const mv = cardManaValue(card);
  const power = card.kind === 'creature' ? card.power : 0;
  return mv * 10 + power;
}

function chooseBestControlledPermanent(
  state: GameState,
  oids: readonly ObjectId[],
  preferWeakest: boolean,
): ObjectId | undefined {
  if (oids.length === 0) return undefined;
  return [...oids].sort((a, b) => {
    const ca = characteristicsOf(state, a);
    const cb = characteristicsOf(state, b);
    const scoreA =
      (ca.cardTypes.includes('creature') ? ca.power + ca.toughness : 2) +
      cardManaValue(getObject(state, a).card);
    const scoreB =
      (cb.cardTypes.includes('creature') ? cb.power + cb.toughness : 2) +
      cardManaValue(getObject(state, b).card);
    return preferWeakest ? scoreA - scoreB || compareIds(a, b) : scoreB - scoreA || compareIds(a, b);
  })[0];
}

function copySpellOnStack(trace: Trace, controller: PlayerId, originalIndex: number): Trace {
  const original = trace.state.stack[originalIndex];
  if (original === undefined || original.ability !== null) return trace;
  const copy: StackEntry = {
    ...original,
    controller,
    isCopy: true,
    sourceCard: original.sourceCard ?? tryObject(trace.state, original.oid)?.card,
  } as StackEntry;
  return withState(trace, {
    ...trace.state,
    stack: [...trace.state.stack, copy],
  });
}

export function wave18iEffectExecution(): { [K in Wave18iEffectKind]: Wave18iExecution<K> } {
  return {
    damageCantBePreventedThisTurn: {
      recheck: 'untargeted',
      apply: (_effect, ctx) =>
        withState(ctx.trace, {
          ...ctx.trace.state,
          turn: { ...ctx.trace.state.turn, damageCantBePreventedThisTurn: true },
        }),
    },
    grantOpponentHexproofUntilEndOfTurn: {
      recheck: 'printedMode',
      apply: (_effect, ctx) => {
        const oid = targetPermanentOf(ctx);
        if (oid === null) return ctx.trace;
        const obj = getObject(ctx.trace.state, oid);
        const existing = ctx.trace.state.turn.opponentHexproofUntilEndOfTurn ?? [];
        const protectedFromPlayer = opponentOf(ctx.controller);
        return withState(ctx.trace, {
          ...ctx.trace.state,
          turn: {
            ...ctx.trace.state.turn,
            opponentHexproofUntilEndOfTurn: [
              ...existing,
              { oid, incarnation: obj.incarnation ?? 0, protectedFromPlayer },
            ],
          },
        });
      },
    },
    loseKeywordUntilEndOfTurn: {
      recheck: 'printedMode',
      apply: (effect, ctx) => {
        const oid = targetPermanentOf(ctx);
        if (oid === null) return ctx.trace;
        const obj = getObject(ctx.trace.state, oid);
        const existing = ctx.trace.state.turn.lostKeywordsUntilEndOfTurn ?? [];
        return withState(ctx.trace, {
          ...ctx.trace.state,
          turn: {
            ...ctx.trace.state.turn,
            lostKeywordsUntilEndOfTurn: [
              ...existing,
              { oid, incarnation: obj.incarnation ?? 0, keyword: effect.keyword },
            ],
          },
        });
      },
    },
    chooseCardTypeEachPlayerSacrifices: {
      recheck: 'untargeted',
      apply: (_effect, ctx) => {
        const opponent = opponentOf(ctx.controller);
        const permanentTypes = ['artifact', 'creature', 'enchantment', 'land', 'planeswalker'] as const;
        const counts = (player: PlayerId, type: (typeof permanentTypes)[number]) =>
          ctx.trace.state.battlefield.filter(
            (oid) => controllerOf(ctx.trace.state, oid) === player && hasCardType(ctx.trace.state, oid, type),
          );
        const bestType = permanentTypes
          .map((type) => ({
            type,
            opp: counts(opponent, type).length,
            self: counts(ctx.controller, type).length,
          }))
          .sort((a, b) => {
            const scoreA = (a.opp > 0 ? 10 : 0) - a.self * 2 + (a.type === 'planeswalker' ? 3 : 0);
            const scoreB = (b.opp > 0 ? 10 : 0) - b.self * 2 + (b.type === 'planeswalker' ? 3 : 0);
            return scoreB - scoreA;
          })[0];
        if (bestType === undefined || (bestType.opp === 0 && bestType.self === 0)) return ctx.trace;
        let current = ctx.trace;
        const order: readonly PlayerId[] = [ctx.controller, opponent];
        for (const player of order) {
          const matching = current.state.battlefield.filter(
            (oid) =>
              controllerOf(current.state, oid) === player && hasCardType(current.state, oid, bestType.type),
          );
          const victim = chooseBestControlledPermanent(current.state, matching, true);
          if (victim !== undefined) {
            current = sacrificePermanent(current, victim, player);
          }
        }
        return current;
      },
    },
    doubleTargetControllerLifeTotal: {
      recheck: 'untargeted',
      apply: (_effect, ctx) => {
        const source = tryObject(ctx.trace.state, ctx.sourceOid);
        const hostOid = source?.zone === 'battlefield' ? source.attachedTo : undefined;
        const beneficiary =
          hostOid !== undefined && isOnBattlefield(ctx.trace.state, hostOid)
            ? controllerOf(ctx.trace.state, hostOid)
            : ctx.controller;
        const currentLife = ctx.trace.state.players[beneficiary].life;
        return setLife(ctx.trace, beneficiary, currentLife * 2);
      },
    },
    putSelfAndBlockedCreaturesOnOwnersLibrariesThenShuffle: {
      recheck: 'untargeted',
      apply: (_effect, ctx) => {
        const targets: ObjectId[] = [];
        if (isOnBattlefield(ctx.trace.state, ctx.sourceOid)) targets.push(ctx.sourceOid);
        for (const block of ctx.trace.state.combat.blocks) {
          if (block.blockers.includes(ctx.sourceOid) && isOnBattlefield(ctx.trace.state, block.attacker)) {
            targets.push(block.attacker);
          }
        }
        if (targets.length === 0) return ctx.trace;
        return putObjectsOnOwnersLibrariesThenShuffle(ctx.trace, targets);
      },
    },
    sacrificeSelfUnlessReturnLand: {
      recheck: 'untargeted',
      apply: (_effect, ctx) => {
        const lands = ctx.trace.state.battlefield.filter(
          (oid) =>
            controllerOf(ctx.trace.state, oid) === ctx.controller &&
            hasCardType(ctx.trace.state, oid, 'land'),
        );
        const chosenLand = chooseBestControlledPermanent(ctx.trace.state, lands, true);
        if (chosenLand !== undefined) {
          return moveObject(ctx.trace, chosenLand, 'hand');
        }
        if (isOnBattlefield(ctx.trace.state, ctx.sourceOid)) {
          return sacrificePermanent(ctx.trace, ctx.sourceOid, ctx.controller);
        }
        return ctx.trace;
      },
    },
    sacrificeSelfUnlessSacrificeLand: {
      recheck: 'untargeted',
      apply: (_effect, ctx) => {
        const lands = ctx.trace.state.battlefield.filter(
          (oid) =>
            controllerOf(ctx.trace.state, oid) === ctx.controller &&
            hasCardType(ctx.trace.state, oid, 'land'),
        );
        const chosenLand = chooseBestControlledPermanent(ctx.trace.state, lands, true);
        if (chosenLand !== undefined) {
          return sacrificePermanent(ctx.trace, chosenLand, ctx.controller);
        }
        if (isOnBattlefield(ctx.trace.state, ctx.sourceOid)) {
          return sacrificePermanent(ctx.trace, ctx.sourceOid, ctx.controller);
        }
        return ctx.trace;
      },
    },
    revealAndChooseDiscard: {
      recheck: 'printedMode',
      apply: (effect, ctx) => {
        const player = targetPlayerOf(ctx);
        if (player === null) return ctx.trace;
        const count = Math.max(0, ctx.number(effect.count));
        const hand = ctx.trace.state.players[player].hand;
        if (count === 0 || hand.length === 0) return ctx.trace;
        const revealed = hand.slice(0, Math.min(count, hand.length));
        const chosen = [...revealed].sort((a, b) => {
          const ca = getObject(ctx.trace.state, a).card;
          const cb = getObject(ctx.trace.state, b).card;
          const nonlandA = ca.kind === 'land' ? 0 : 100;
          const nonlandB = cb.kind === 'land' ? 0 : 100;
          return nonlandB + bestCardValue(cb) - (nonlandA + bestCardValue(ca)) || compareIds(a, b);
        })[0];
        if (chosen === undefined) return ctx.trace;
        let current = moveObject(ctx.trace, chosen, 'graveyard');
        current = emit(current, { type: 'cardsDiscarded', player, oids: [chosen] });
        return current;
      },
    },
    revealAllMatchingAndDiscard: {
      recheck: 'printedMode',
      apply: (effect, ctx) => {
        const player = targetPlayerOf(ctx);
        if (player === null) return ctx.trace;
        const hand = [...ctx.trace.state.players[player].hand];
        const filter: CardFilter = effect.filter;
        const matching = hand.filter((oid) =>
          cardMatchesCardFilter(getObject(ctx.trace.state, oid).card, player, filter),
        );
        if (matching.length === 0) return ctx.trace;
        let current = ctx.trace;
        for (const oid of matching) {
          current = moveObject(current, oid, 'graveyard');
        }
        return emit(current, { type: 'cardsDiscarded', player, oids: matching });
      },
    },
    defendingPlayerRevealsTopIfLandToHand: {
      recheck: 'untargeted',
      apply: (_effect, ctx) => {
        const defending = opponentOf(ctx.controller);
        const top = ctx.trace.state.players[defending].library[0];
        if (top === undefined) return ctx.trace;
        const shown = revealTopCards(ctx.trace, defending, 1);
        const card = getObject(shown.state, top).card;
        if (printedCardTypes(card).includes('land')) {
          return moveObject(shown, top, 'hand');
        }
        return shown;
      },
    },
    untapAllAttackingCreatures: {
      recheck: 'untargeted',
      apply: (_effect, ctx) => {
        let current = ctx.trace;
        for (const attack of current.state.combat.attacks) {
          if (isOnBattlefield(current.state, attack.oid)) {
            current = untapObject(current, attack.oid);
          }
        }
        return current;
      },
    },
    putBlazeCounterOnLand: {
      recheck: 'printedMode',
      apply: (_effect, ctx) => {
        const oid = targetPermanentOf(ctx);
        if (oid === null) return ctx.trace;
        const obj = getObject(ctx.trace.state, oid);
        if (!hasCardType(ctx.trace.state, oid, 'land') || counterCount(obj.counters, 'blaze') > 0) {
          return ctx.trace;
        }
        return placeCounters(ctx.trace, oid, 'blaze', 1);
      },
    },
    putMatchingCardFromHandOntoBattlefield: {
      recheck: 'untargeted',
      apply: (effect, ctx) => {
        const hand = ctx.trace.state.players[ctx.controller].hand;
        const matching = hand.filter((oid) =>
          cardMatchesCardFilter(getObject(ctx.trace.state, oid).card, ctx.controller, effect.filter),
        );
        const chosen = [...matching].sort(
          (a, b) =>
            bestCardValue(getObject(ctx.trace.state, b).card) -
              bestCardValue(getObject(ctx.trace.state, a).card) || compareIds(a, b),
        )[0];
        if (chosen === undefined) return ctx.trace;
        return moveObject(ctx.trace, chosen, 'battlefield');
      },
    },
    lookAtTopCardsMayPutCreatureOntoBattlefield: {
      recheck: 'untargeted',
      apply: (effect, ctx) => {
        const lib = ctx.trace.state.players[ctx.controller].library;
        const looked = lib.slice(0, Math.min(effect.count, lib.length));
        if (looked.length === 0) return ctx.trace;
        const creatures = looked.filter((oid) =>
          printedCardTypes(getObject(ctx.trace.state, oid).card).includes('creature'),
        );
        const chosen = [...creatures].sort(
          (a, b) =>
            bestCardValue(getObject(ctx.trace.state, b).card) -
              bestCardValue(getObject(ctx.trace.state, a).card) || compareIds(a, b),
        )[0];
        const rest = looked.filter((oid) => oid !== chosen);
        let current = ctx.trace;
        if (chosen !== undefined) {
          current = moveObject(current, chosen, 'battlefield');
        }
        for (const oid of rest) {
          const seat = current.state.players[ctx.controller];
          const remaining = seat.library.filter((id) => id !== oid);
          current = withState(current, {
            ...current.state,
            players:
              ctx.controller === 0
                ? [{ ...seat, library: [...remaining, oid] }, current.state.players[1]]
                : [current.state.players[0], { ...seat, library: [...remaining, oid] }],
          });
        }
        return current;
      },
    },
    lookAtTopCardMayPutLandTapped: {
      recheck: 'untargeted',
      apply: (_effect, ctx) => {
        const top = ctx.trace.state.players[ctx.controller].library[0];
        if (top === undefined) return ctx.trace;
        if (!printedCardTypes(getObject(ctx.trace.state, top).card).includes('land')) return ctx.trace;
        const entered = moveObject(ctx.trace, top, 'battlefield');
        return isOnBattlefield(entered.state, top) ? tapObject(entered, top) : entered;
      },
    },
    controlTargetPlayerNextTurn: {
      recheck: 'printedMode',
      apply: (_effect, ctx) => {
        const target = targetPlayerOf(ctx);
        if (target === null) return ctx.trace;
        const queue = ctx.trace.state.pendingTurnControl ?? [];
        return withState(ctx.trace, {
          ...ctx.trace.state,
          pendingTurnControl: [...queue, { target, controller: ctx.controller }],
        });
      },
    },
    castMatchingFromGraveyardWithoutPayingManaCost: {
      recheck: 'untargeted',
      apply: (effect, ctx) => {
        const gy = [...ctx.trace.state.players[ctx.controller].graveyard];
        const matching = gy.filter((oid) =>
          cardMatchesCardFilter(getObject(ctx.trace.state, oid).card, ctx.controller, effect.filter),
        );
        let current = ctx.trace;
        for (const oid of matching) {
          const card = getObject(current.state, oid).card;
          if (card.kind !== 'instant' && card.kind !== 'sorcery') continue;
          current = moveObject(current, oid, 'stack');
          const entry: StackEntry = {
            oid,
            controller: ctx.controller,
            targets: [],
            ability: null,
            mode: null,
            triggerContext: null,
            x: null,
            sourceCharacteristics: null,
          };
          current = withState(current, {
            ...current.state,
            stack: [...current.state.stack, entry],
          });
        }
        return current;
      },
    },
    skipNextTurn: {
      recheck: 'untargeted',
      apply: (_effect, ctx) => {
        const pending = ctx.trace.state.skipNextTurn ?? [];
        return withState(ctx.trace, {
          ...ctx.trace.state,
          skipNextTurn: [...pending, ctx.controller],
        });
      },
    },
    loseHalfLifeRoundedUp: {
      recheck: 'printedMode',
      apply: (effect, ctx) => {
        const player = targetPlayerOf(ctx);
        if (player === null) return ctx.trace;
        const life = ctx.trace.state.players[player].life;
        const loss = Math.ceil(Math.max(0, life) / 2);
        let current = loseLife(ctx.trace, player, loss);
        const source = tryObject(ctx.trace.state, ctx.sourceOid);
        if (effect.gainLifeIfKicked === true && (source?.kicked ?? 0) > 0 && loss > 0) {
          current = gainLife(current, ctx.controller, loss, false);
        }
        return current;
      },
    },
    destroyCreatureAndCreateTokenWithItsStats: {
      recheck: 'printedMode',
      apply: (effect, ctx) => {
        const oid = targetPermanentOf(ctx);
        if (oid === null) return ctx.trace;
        const power = powerOf(ctx.trace.state, oid);
        const toughness = toughnessOf(ctx.trace.state, oid);
        const beforeIncarnation = getObject(ctx.trace.state, oid).incarnation ?? 0;
        const destroyed = destroyPermanent(ctx.trace, oid, 'destroyEffect');
        const after = tryObject(destroyed.state, oid);
        const died =
          after !== undefined && after.zone === 'graveyard' && (after.incarnation ?? 0) !== beforeIncarnation;
        if (!died) return destroyed;
        const name = effect.tokenSubtypes.join(' ');
        return createToken(destroyed, ctx.controller, {
          name,
          colors: [...effect.tokenColors],
          subtypes: [...effect.tokenSubtypes],
          power,
          toughness,
          keywords: [],
          abilities: [],
        });
      },
    },
    copyTriggeringSpell: {
      recheck: 'untargeted',
      apply: (_effect, ctx) => {
        const spellIndex = ctx.trace.state.stack
          .map((entry, idx) => ({ entry, idx }))
          .reverse()
          .find(({ entry }) => entry.ability === null && entry.controller === ctx.controller)?.idx;
        if (spellIndex === undefined) return ctx.trace;
        return copySpellOnStack(ctx.trace, ctx.controller, spellIndex);
      },
    },
    doubleDamageFromYourSourcesThisTurn: {
      recheck: 'untargeted',
      apply: (_effect, ctx) => {
        const existing = ctx.trace.state.turn.doubleDamageFromPlayerThisTurn ?? [];
        return withState(ctx.trace, {
          ...ctx.trace.state,
          turn: {
            ...ctx.trace.state.turn,
            doubleDamageFromPlayerThisTurn: [...existing, ctx.controller],
          },
        });
      },
    },
    putCountersOnCreaturesEnteredThisTurn: {
      recheck: 'untargeted',
      apply: (effect, ctx) => {
        const entered = new Set(
          (ctx.trace.state.turn.permanentsEnteredThisTurn ?? []).map((e) => `${e.oid}:${e.incarnation}`),
        );
        let current = ctx.trace;
        for (const oid of current.state.battlefield) {
          const obj = getObject(current.state, oid);
          if (!entered.has(`${oid}:${obj.incarnation ?? 0}`)) continue;
          const chars = characteristicsOf(current.state, oid);
          if (!chars.cardTypes.includes('creature')) continue;
          if (effect.colors !== undefined && !effect.colors.some((color) => chars.colors.includes(color))) {
            continue;
          }
          current = placeCounters(current, oid, effect.counter, effect.count);
        }
        return current;
      },
    },
    exileAnyNumberOfTargetSpells: {
      recheck: 'untargeted',
      apply: (_effect, ctx) => {
        const opponent = opponentOf(ctx.controller);
        const oppSpells = ctx.trace.state.stack.filter(
          (entry) => entry.ability === null && entry.controller === opponent,
        );
        if (oppSpells.length === 0) return ctx.trace;
        const exileOids = new Set(oppSpells.map((entry) => entry.oid));
        let current = withState(ctx.trace, {
          ...ctx.trace.state,
          stack: ctx.trace.state.stack.filter((entry) => !exileOids.has(entry.oid)),
        });
        for (const entry of oppSpells) {
          if (tryObject(current.state, entry.oid)?.zone === 'stack') {
            current = moveObject(current, entry.oid, 'exile');
          }
        }
        return current;
      },
    },
  };
}

/** Fire upkeep blaze-counter triggers independently of Obsidian Fireheart's presence on the battlefield. */
export function resolveBlazeCounterDamage(trace: Trace, activePlayer: PlayerId): Trace {
  let current = trace;
  for (const oid of [...current.state.battlefield]) {
    if (!isOnBattlefield(current.state, oid)) continue;
    if (controllerOf(current.state, oid) !== activePlayer) continue;
    const obj = getObject(current.state, oid);
    if (!hasCardType(current.state, oid, 'land') || counterCount(obj.counters, 'blaze') <= 0) continue;
    current = applyDamage(current, [
      {
        sourceOid: oid,
        controller: activePlayer,
        recipient: { kind: 'player', player: activePlayer },
        amount: 1,
        combat: false,
        lifelink: false,
        deathtouch: false,
        preventable: true,
      },
    ]);
  }
  return current;
}
