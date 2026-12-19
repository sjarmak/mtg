/**
 * Pareto 26D kernel execution and CR 702 keyword helpers:
 * - CR 702.143 Foretell (`foretellAbilityOf`, `isForetold`, `canCastForetold`, `foretellCostError`, `foretellCard`)
 * - CR 702.24 Cumulative upkeep (`cumulativeUpkeepAbilityOf`, `cumulativeUpkeepManaCostForAge`, `applyCumulativeUpkeepNonManaOption`)
 * - CR 702.82 Devour (`devourAbilityOf`, `devourEligiblePermanents`, `devourCountersFor`)
 * - CR 702.110 Exploit (`applyExploitSacrificeOption`)
 * - CR 702.124 Partner with (`applyPartnerWithSearchOption`)
 * - CR 700.2 Conditional modal bonus (`modalBonusConditionHolds`)
 * - Effect execution table for `pareto26dCommanderKeywordsFamily`
 */
import {
  cardManaValue,
  COLORS,
  manaValue,
  ZERO_MANA_COST,
  type Card,
  type KeywordAbility,
  type ManaCost,
  type ModalBonusCondition,
} from '@mtg/dsl';
import type { Action } from '../actions';
import { counterCount, onlyObject, type ContinuousEffect } from '../continuous';
import { placeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import { destroyPermanent, destroyPermanents, sacrificePermanent } from '../destruction';
import type { EffectExecutionTable } from '../effects';
import {
  continuousEffectId,
  objectId,
  opponentOf,
  preventionEffectId,
  type ObjectId,
  type PlayerId,
} from '../ids';
import {
  characteristicsOf,
  controllerOf,
  hasCardType,
  hasSubtype,
  isCreatureObject,
  powerOf,
  toughnessOf,
} from '../layers';
import { loseLife } from '../life';
import { canPay, executePayment, planPayment } from '../mana';
import { lookupObject } from '../object-table';
import type { ReplacementEffect } from '../replacement-effects';
import { nextUint32 } from '../rng';
import type { GameObject, GameState, PendingResolutionChoice, StackEntry } from '../state';
import { emit, putObject, updatePlayer, withState, type Trace } from '../trace';
import {
  battlefieldObjects,
  createToken,
  drawCards,
  getObject,
  moveObject,
  shuffleLibrary,
  tryObject,
} from '../zones';

const FORETELL_EXILE_COST: ManaCost = { ...ZERO_MANA_COST, generic: 2 };

export type ForetellAbility = Extract<KeywordAbility, { readonly kind: 'foretell' }>;
export type CumulativeUpkeepAbility = Extract<KeywordAbility, { readonly kind: 'cumulativeUpkeep' }>;
export type DevourAbility = Extract<KeywordAbility, { readonly kind: 'devour' }>;
export type PartnerAbility = Extract<KeywordAbility, { readonly kind: 'partner' }>;

export function foretellAbilityOf(card: Card): ForetellAbility | undefined {
  const found = card.keywordAbilities?.find((ability) => ability.kind === 'foretell');
  return found?.kind === 'foretell' ? found : undefined;
}

export function isForetold(object: GameObject): boolean {
  return (
    object.zone === 'exile' && object.foretold !== undefined && foretellAbilityOf(object.card) !== undefined
  );
}

export function canCastForetold(state: GameState, player: PlayerId, object: GameObject): boolean {
  return isForetold(object) && object.foretold?.owner === player && object.foretold.turn < state.turn.number;
}

export function foretellCostError(state: GameState, player: PlayerId, oid: ObjectId): string | null {
  if (state.turn.active !== player) return 'you may only foretell cards during your turn';
  const object = tryObject(state, oid);
  if (object === undefined || object.zone !== 'hand' || object.owner !== player) {
    return 'card is not in your hand';
  }
  const ability = foretellAbilityOf(object.card);
  if (ability === undefined) return 'this card has no foretell';
  return canPay(state, player, FORETELL_EXILE_COST) ? null : 'cannot pay {2} to foretell';
}

/** CR 702.143a: special action — pay {2} and exile this card from your hand face down. */
export function foretellCard(
  trace: Trace,
  { player, oid }: Extract<Action, { type: 'foretellCard' }>,
): Trace {
  const error = foretellCostError(trace.state, player, oid);
  if (error !== null) throw new Error(`foretellCard: ${error}`);
  const plan = planPayment(trace.state, player, FORETELL_EXILE_COST);
  if (plan === null) throw new Error('foretellCard: cannot pay {2} to foretell');
  const paid = executePayment(trace, player, FORETELL_EXILE_COST, plan);
  const exiled = moveObject(paid, oid, 'exile');
  const obj = getObject(exiled.state, oid);
  return emit(
    withState(
      exiled,
      putObject(exiled.state, {
        ...obj,
        faceDownInExile: true,
        foretold: { owner: player, turn: exiled.state.turn.number },
      }),
    ),
    { type: 'cardForetold', player, oid },
  );
}

export function cumulativeUpkeepAbilityOf(card: Card): CumulativeUpkeepAbility | undefined {
  const found = card.keywordAbilities?.find((ability) => ability.kind === 'cumulativeUpkeep');
  return found?.kind === 'cumulativeUpkeep' ? found : undefined;
}

export function multiplyManaCost(cost: ManaCost, factor: number): ManaCost {
  const n = Math.max(0, factor);
  return {
    generic: cost.generic * n,
    W: cost.W * n,
    U: cost.U * n,
    B: cost.B * n,
    R: cost.R * n,
    G: cost.G * n,
    hasX: false,
  };
}

export function cumulativeUpkeepManaCostForAge(
  ability: CumulativeUpkeepAbility,
  ageCount: number,
  state?: GameState,
  payer?: PlayerId,
): ManaCost | undefined {
  if (ability.cost !== undefined) return multiplyManaCost(ability.cost, ageCount);
  if (ability.eitherMana !== undefined) {
    const first = multiplyManaCost(ability.eitherMana[0], ageCount);
    const second = multiplyManaCost(ability.eitherMana[1], ageCount);
    if (
      state !== undefined &&
      payer !== undefined &&
      !canPay(state, payer, first) &&
      canPay(state, payer, second)
    ) {
      return second;
    }
    return first;
  }
  return undefined;
}

/** CR 702.24a: executes a cumulative upkeep payment choice or sacrifices the permanent. */
export function applyCumulativeUpkeepNonManaOption(
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
  payload: Extract<PendingResolutionChoice['payload'], { readonly kind: 'cumulativeUpkeepNonMana' }>,
  option: string,
): Trace {
  const src = tryObject(trace.state, sourceOid);
  if (src?.zone !== 'battlefield' || (src.incarnation ?? 0) !== payload.sourceIncarnation) {
    return trace;
  }
  if (option === 'sacrifice') {
    return sacrificePermanent(trace, sourceOid, controller);
  }
  const { ability, ageCount } = payload;
  const manaCost = cumulativeUpkeepManaCostForAge(ability, ageCount, trace.state, controller);
  if (manaCost !== undefined) {
    const plan = planPayment(trace.state, controller, manaCost);
    if (plan === null) return sacrificePermanent(trace, sourceOid, controller);
    return executePayment(trace, controller, manaCost, plan);
  }
  if (ability.payLife !== undefined) {
    return loseLife(trace, controller, ability.payLife * ageCount);
  }
  if (ability.putMinusCounterOnSelf === true) {
    return placeCounters(trace, sourceOid, 'minusOneMinusOne', ageCount);
  }
  if (ability.addMana !== undefined) {
    const added = multiplyManaCost(ability.addMana, ageCount);
    return withState(
      trace,
      updatePlayer(trace.state, controller, (p) => ({
        ...p,
        pool: {
          ...p.pool,
          W: p.pool.W + added.W,
          U: p.pool.U + added.U,
          B: p.pool.B + added.B,
          R: p.pool.R + added.R,
          G: p.pool.G + added.G,
          C: p.pool.C + added.generic,
        },
      })),
    );
  }
  if (ability.drawCard === true) {
    return drawCards(trace, controller, ageCount);
  }
  if (ability.opponentGainsLife !== undefined) {
    return gainLife(trace, opponentOf(controller), ability.opponentGainsLife * ageCount, false);
  }
  if (ability.sacrificeCreature === true) {
    let current = trace;
    const creatures = battlefieldObjects(current.state).filter(
      (obj) =>
        obj.oid !== sourceOid &&
        controllerOf(current.state, obj.oid) === controller &&
        isCreatureObject(current.state, obj.oid),
    );
    if (creatures.length < ageCount) {
      return sacrificePermanent(current, sourceOid, controller);
    }
    for (let i = 0; i < ageCount; i += 1) {
      const target = creatures[i];
      if (target !== undefined && tryObject(current.state, target.oid)?.zone === 'battlefield') {
        current = sacrificePermanent(current, target.oid, controller);
      }
    }
    return current;
  }
  if (ability.putPlusCounterOnOpponentCreature === true) {
    const opp = opponentOf(controller);
    const oppCreatures = battlefieldObjects(trace.state).filter(
      (obj) => controllerOf(trace.state, obj.oid) === opp && isCreatureObject(trace.state, obj.oid),
    );
    if (oppCreatures.length === 0) {
      return sacrificePermanent(trace, sourceOid, controller);
    }
    return placeCounters(trace, oppCreatures[0]!.oid, 'plusOnePlusOne', ageCount);
  }
  return trace;
}

export function devourAbilityOf(card: Card): DevourAbility | undefined {
  const found = card.keywordAbilities?.find((ability) => ability.kind === 'devour');
  return found?.kind === 'devour' ? found : undefined;
}

export function devourEligiblePermanents(
  state: GameState,
  controller: PlayerId,
  enteringOid: ObjectId,
  quality?: 'artifact' | 'Food' | 'land',
): readonly ObjectId[] {
  return state.battlefield.filter((oid) => {
    if (oid === enteringOid) return false;
    if (controllerOf(state, oid) !== controller) return false;
    if (quality === 'artifact') return hasCardType(state, oid, 'artifact');
    if (quality === 'Food') return hasSubtype(state, oid, 'Food');
    if (quality === 'land') return hasCardType(state, oid, 'land');
    return isCreatureObject(state, oid);
  });
}

export function devourCountersFor(count: number | 'X', sacrificedCount: number): number {
  if (sacrificedCount <= 0) return 0;
  return count === 'X' ? sacrificedCount * sacrificedCount : count * sacrificedCount;
}

/** CR 702.110a: executes an Exploit optional sacrifice choice and emits `creatureExploited`. */
export function applyExploitSacrificeOption(
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
  sourceIncarnation: number,
  option: string,
): Trace {
  if (option === 'decline' || !option.startsWith('sac:')) return trace;
  const targetOid = option.slice(4) as ObjectId;
  const targetObj = tryObject(trace.state, targetOid);
  if (
    targetObj?.zone !== 'battlefield' ||
    controllerOf(trace.state, targetOid) !== controller ||
    !isCreatureObject(trace.state, targetOid)
  ) {
    return trace;
  }
  const traits = characteristicsOf(trace.state, targetOid);
  const power = powerOf(trace.state, targetOid);
  const toughness = toughnessOf(trace.state, targetOid);
  const wasToken = targetObj.token === true;
  const subtypes = [...traits.subtypes];
  const sacrificed = sacrificePermanent(trace, targetOid, controller);
  const srcAfter = tryObject(sacrificed.state, sourceOid);
  const withRecord =
    srcAfter !== undefined && (srcAfter.incarnation ?? 0) === sourceIncarnation
      ? withState(
          sacrificed,
          putObject(sacrificed.state, {
            ...srcAfter,
            lastExploited: { wasToken, power, toughness, subtypes },
          }),
        )
      : sacrificed;
  return emit(withRecord, {
    type: 'creatureExploited',
    controller,
    exploiter: sourceOid,
    exploited: targetOid,
    wasToken,
    power,
    toughness,
    subtypes,
  });
}

/** CR 702.124f: executes Partner with [Name] optional library search choice. */
export function applyPartnerWithSearchOption(
  trace: Trace,
  partnerWith: string,
  targetPlayer: PlayerId,
  option: string,
): Trace {
  if (option === 'decline') return trace;
  if (option.startsWith('take:')) {
    const cardOid = option.slice(5) as ObjectId;
    const obj = tryObject(trace.state, cardOid);
    if (obj?.zone === 'library' && obj.owner === targetPlayer && obj.card.name === partnerWith) {
      const moved = moveObject(trace, cardOid, 'hand');
      return shuffleLibrary(moved, targetPlayer);
    }
  }
  return shuffleLibrary(trace, targetPlayer);
}

/** CR 700.2: evaluates whether a `modalBonus` condition holds as a spell is cast. */
export function modalBonusConditionHolds(
  state: GameState,
  player: PlayerId,
  condition: ModalBonusCondition,
  kicked?: number,
): boolean {
  switch (condition.kind) {
    case 'controlCommander': {
      if (state.commander === undefined) return false;
      return state.commander.cards.some((cmdOid) => {
        const obj = tryObject(state, cmdOid);
        return obj?.zone === 'battlefield' && controllerOf(state, cmdOid) === player;
      });
    }
    case 'controlSubtype':
      return battlefieldObjects(state).some(
        (obj) => controllerOf(state, obj.oid) === player && hasSubtype(state, obj.oid, condition.subtype),
      );
    case 'controlArtifactAndEnchantment': {
      const hasArtifact = battlefieldObjects(state).some(
        (obj) => controllerOf(state, obj.oid) === player && hasCardType(state, obj.oid, 'artifact'),
      );
      const hasEnchantment = battlefieldObjects(state).some(
        (obj) => controllerOf(state, obj.oid) === player && hasCardType(state, obj.oid, 'enchantment'),
      );
      return hasArtifact && hasEnchantment;
    }
    case 'kicked':
      return (kicked ?? 0) > 0;
    case 'descendedThisTurn':
      return state.descendedThisTurn?.includes(player) === true;
    case 'opponentGraveyardAtLeast': {
      const opp = opponentOf(player);
      return state.players[opp].graveyard.length >= condition.count;
    }
  }
}

function addIndestructibleUntilEot(
  trace: Trace,
  sourceOid: ObjectId,
  targetOids: readonly ObjectId[],
): Trace {
  let state = trace.state;
  const added: ContinuousEffect[] = [];
  for (const oid of targetOids) {
    const id = continuousEffectId(state.nextId);
    added.push({
      id,
      sourceOid,
      timestamp: state.nextId,
      duration: 'endOfTurn',
      enabledWhile: null,
      affects: onlyObject(oid),
      kind: 'abilityChange',
      layer: '6',
      removeAll: false,
      addKeywords: [],
      removeKeywords: [],
      addKeywordAbilities: [{ kind: 'indestructible' }],
      removeKeywordAbilities: [],
      addAbilities: [],
      prohibitActivation: false,
    });
    state = { ...state, nextId: state.nextId + 1 };
  }
  return withState(trace, { ...state, continuous: [...state.continuous, ...added] });
}

export const pareto26dCommanderKeywordsExecution = {
  devourCountEffect: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const src = lookupObject(ctx.trace.state.objects, ctx.sourceOid);
      const devouredCount = src?.devouredCount ?? 0;
      if (devouredCount <= 0) return ctx.trace;
      switch (effect.mode) {
        case 'drawPerDevoured':
          return drawCards(ctx.trace, ctx.controller, devouredCount);
        case 'targetPlayerDiscardsPerDevoured': {
          const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
          let current = ctx.trace;
          for (let i = 0; i < devouredCount; i += 1) {
            const hand = current.state.players[targetPlayer].hand;
            const first = hand[0];
            if (first === undefined) break;
            current = moveObject(current, first, 'graveyard');
          }
          return current;
        }
        case 'gainLifePerDevoured':
          return gainLife(ctx.trace, ctx.controller, devouredCount * (effect.multiplier ?? 1), false);
        case 'damagePerDevouredSubtype': {
          const sub = effect.subtype ?? 'Goblin';
          const matching = (src?.devouredSubtypes ?? []).filter((list) => list.includes(sub)).length;
          const dmg = matching * (effect.multiplier ?? 1);
          if (dmg <= 0 || ctx.target === null) return ctx.trace;
          const recipient =
            ctx.target.kind === 'player'
              ? ({ kind: 'player', player: ctx.target.player } as const)
              : ctx.target.kind === 'permanent'
                ? ({ kind: 'permanent', oid: ctx.target.oid } as const)
                : null;
          if (recipient === null) return ctx.trace;
          return applyDamage(ctx.trace, [
            {
              sourceOid: ctx.sourceOid,
              sourceIncarnation: src?.incarnation ?? 0,
              controller: ctx.controller,
              recipient,
              amount: dmg,
              deathtouch: false,
              lifelink: false,
              combat: false,
              preventable: true,
            },
          ]);
        }
      }
    },
  },

  conditionalForetellEffect: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const src = lookupObject(ctx.trace.state.objects, ctx.sourceOid);
      const stackEntry = ctx.trace.state.stack.find((e) => e.oid === ctx.sourceOid);
      const foretold = src?.wasForetold === true || stackEntry?.wasForetold === true;
      const fromExile = src?.castFromExile === true || stackEntry?.castFromExile === true || foretold;
      switch (effect.mode) {
        case 'destroyTargetThenIfForetoldScry': {
          let current = ctx.trace;
          if (ctx.target?.kind === 'permanent') {
            current = destroyPermanent(current, ctx.target.oid, 'destroyEffect');
          }
          return current;
        }
        case 'damageEachOpponentAndTheirCreaturesCastFromExile': {
          const amount = fromExile ? (effect.bonusAmount ?? 5) : (effect.baseAmount ?? 2);
          const opp = opponentOf(ctx.controller);
          const oppCreatures = battlefieldObjects(ctx.trace.state).filter(
            (obj) =>
              controllerOf(ctx.trace.state, obj.oid) === opp && isCreatureObject(ctx.trace.state, obj.oid),
          );
          const assignments = [
            {
              sourceOid: ctx.sourceOid,
              sourceIncarnation: src?.incarnation ?? 0,
              controller: ctx.controller,
              recipient: { kind: 'player' as const, player: opp },
              amount,
              deathtouch: false,
              lifelink: false,
              combat: false,
              preventable: true,
            },
            ...oppCreatures.map((obj) => ({
              sourceOid: ctx.sourceOid,
              sourceIncarnation: src?.incarnation ?? 0,
              controller: ctx.controller,
              recipient: { kind: 'permanent' as const, oid: obj.oid },
              amount,
              deathtouch: false,
              lifelink: false,
              combat: false,
              preventable: true,
            })),
          ];
          return applyDamage(ctx.trace, assignments);
        }
        case 'createTokenOrXIfForetold': {
          const tokenSpec = effect.token;
          if (tokenSpec === undefined) return ctx.trace;
          const count = foretold ? Math.max(0, ctx.x ?? 0) : 1;
          let current = ctx.trace;
          for (let i = 0; i < count; i += 1) {
            current = createToken(current, ctx.controller, tokenSpec);
          }
          return current;
        }
        case 'chooseCreatureTypeReturnFromGraveyardIfForetoldAll': {
          const gy = ctx.trace.state.players[ctx.controller].graveyard;
          const typeCounts = new Map<string, ObjectId[]>();
          for (const oid of gy) {
            const card = tryObject(ctx.trace.state, oid)?.card;
            if (card?.kind !== 'creature') continue;
            for (const sub of card.subtypes) {
              const list = typeCounts.get(sub) ?? [];
              list.push(oid);
              typeCounts.set(sub, list);
            }
          }
          let bestList: ObjectId[] = [];
          for (const list of typeCounts.values()) {
            if (list.length > bestList.length) bestList = list;
          }
          const toReturn = foretold ? bestList : bestList.slice(0, effect.baseAmount ?? 2);
          let current = ctx.trace;
          for (const oid of toReturn) {
            if (tryObject(current.state, oid)?.zone === 'graveyard') {
              current = moveObject(current, oid, 'battlefield', { controller: ctx.controller });
            }
          }
          return current;
        }
        case 'returnCreatureFromGraveyardBonusTokensIfSubtype': {
          if (ctx.target?.kind !== 'card') return ctx.trace;
          const cardObj = tryObject(ctx.trace.state, ctx.target.oid);
          if (cardObj?.zone !== 'graveyard' || cardObj.card.kind !== 'creature') return ctx.trace;
          const matchesSubtype = cardObj.card.subtypes.includes(effect.subtype ?? 'Elf');
          let current = moveObject(ctx.trace, ctx.target.oid, 'battlefield', { controller: ctx.controller });
          if (matchesSubtype && effect.token !== undefined) {
            const count = effect.tokenCount ?? 2;
            for (let i = 0; i < count; i += 1) {
              current = createToken(current, ctx.controller, effect.token);
            }
          }
          return current;
        }
        case 'permanentsIndestructibleAndPreventDamageIfCastFromExile': {
          const controlled = battlefieldObjects(ctx.trace.state)
            .filter((obj) => controllerOf(ctx.trace.state, obj.oid) === ctx.controller)
            .map((obj) => obj.oid);
          let current = addIndestructibleUntilEot(ctx.trace, ctx.sourceOid, controlled);
          if (fromExile) {
            const state = current.state;
            const shield: ReplacementEffect = {
              id: preventionEffectId(state.nextId),
              sourceOid: ctx.sourceOid,
              controller: ctx.controller,
              timestamp: state.nextId,
              duration: 'endOfTurn',
              selfReplacement: false,
              trigger: {
                kind: 'damage',
                toPlayer: ctx.controller,
                toPermanent: null,
                toController: null,
                toPermanentCardType: null,
                fromSource: null,
                fromSpellSource: null,
                combatOnly: false,
              },
              modification: { kind: 'preventDamage', amount: 'all' },
            };
            current = withState(current, {
              ...state,
              nextId: state.nextId + 1,
              replacements: [...state.replacements, shield],
            });
          }
          return current;
        }
      }
    },
  },

  returnDiscardedOrMilledCardToHand: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const turn = ctx.trace.state.turn.number;
      const candidates: ObjectId[] = [];
      for (const player of [0, 1] as const) {
        for (const oid of ctx.trace.state.players[player].graveyard) {
          const obj = tryObject(ctx.trace.state, oid);
          if (obj?.putIntoGraveyardFromZoneTurn?.turn === turn) {
            candidates.push(oid);
          }
        }
      }
      const chosen = candidates[0];
      if (chosen === undefined) return ctx.trace;
      return moveObject(ctx.trace, chosen, 'hand');
    },
  },

  krarkFlipReturnOrCopyTriggeringSpell: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const [roll, nextRng] = nextUint32(ctx.trace.state.rng);
      const won = (roll & 1) === 0;
      const rolled = withState(ctx.trace, { ...ctx.trace.state, rng: nextRng });
      const spellIndex = [...rolled.state.stack]
        .reverse()
        .findIndex(
          (entry) =>
            entry.ability === null &&
            entry.controller === ctx.controller &&
            (tryObject(rolled.state, entry.oid)?.card.kind === 'instant' ||
              tryObject(rolled.state, entry.oid)?.card.kind === 'sorcery'),
        );
      if (spellIndex === -1) return rolled;
      const actualIndex = rolled.state.stack.length - 1 - spellIndex;
      const spellEntry = rolled.state.stack[actualIndex];
      if (spellEntry === undefined) return rolled;
      if (!won) {
        const withoutStack = withState(rolled, {
          ...rolled.state,
          stack: rolled.state.stack.filter((_, i) => i !== actualIndex),
        });
        return tryObject(withoutStack.state, spellEntry.oid)?.zone === 'stack'
          ? moveObject(withoutStack, spellEntry.oid, 'hand')
          : withoutStack;
      }
      const spellObj = tryObject(rolled.state, spellEntry.oid);
      const rawCard = spellObj?.faceCard ?? spellObj?.card;
      if (rawCard === undefined || (rawCard.kind !== 'instant' && rawCard.kind !== 'sorcery')) {
        return rolled;
      }
      const copyOid = objectId(rolled.state.nextId);
      const copyEntry: StackEntry = {
        ...spellEntry,
        oid: copyOid,
        copiedSpell: {
          card: rawCard,
          copiedFrom: spellEntry.oid,
          sourceOid: ctx.sourceOid,
        },
      };
      return withState(rolled, {
        ...rolled.state,
        nextId: rolled.state.nextId + 1,
        stack: [...rolled.state.stack, copyEntry],
      });
    },
  },

  returnPermanentFromGraveyardCopyIfCastFromGraveyard: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      if (ctx.target?.kind === 'card') {
        const obj = tryObject(current.state, ctx.target.oid);
        if (
          obj?.zone === 'graveyard' &&
          obj.card.kind !== 'instant' &&
          obj.card.kind !== 'sorcery' &&
          manaValue(obj.card.kind === 'land' ? ZERO_MANA_COST : obj.card.manaCost) <= effect.maxManaValue
        ) {
          current = moveObject(current, ctx.target.oid, 'battlefield', { controller: ctx.controller });
        }
      }
      const src = lookupObject(current.state.objects, ctx.sourceOid);
      if (src?.castFromGraveyard === true) {
        const secondCandidate = current.state.players[ctx.controller].graveyard.find((oid) => {
          if (oid === ctx.sourceOid) return false;
          const obj = tryObject(current.state, oid);
          return (
            obj?.zone === 'graveyard' &&
            obj.card.kind !== 'instant' &&
            obj.card.kind !== 'sorcery' &&
            manaValue(obj.card.kind === 'land' ? ZERO_MANA_COST : obj.card.manaCost) <= effect.maxManaValue
          );
        });
        if (secondCandidate !== undefined) {
          current = moveObject(current, secondCandidate, 'battlefield', { controller: ctx.controller });
        }
      }
      return current;
    },
  },

  scryThenRevealTopLandToBattlefieldOrDraw: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const lib = ctx.trace.state.players[ctx.controller].library;
      const topOid = lib[0];
      if (topOid === undefined) return ctx.trace;
      const topObj = tryObject(ctx.trace.state, topOid);
      if (topObj?.card.kind === 'land') {
        return moveObject(ctx.trace, topOid, 'battlefield', {
          controller: ctx.controller,
          tapped: true,
        });
      }
      return drawCards(ctx.trace, ctx.controller, 1);
    },
  },

  returnOpponentsCreaturesLessToughnessThanExploited: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const src = lookupObject(ctx.trace.state.objects, ctx.sourceOid);
      const exploitedToughness = src?.lastExploited?.toughness;
      if (exploitedToughness === undefined) return ctx.trace;
      const opp = opponentOf(ctx.controller);
      const targets = battlefieldObjects(ctx.trace.state).filter(
        (obj) =>
          controllerOf(ctx.trace.state, obj.oid) === opp &&
          isCreatureObject(ctx.trace.state, obj.oid) &&
          toughnessOf(ctx.trace.state, obj.oid) < exploitedToughness,
      );
      let current = ctx.trace;
      for (const obj of targets) {
        if (tryObject(current.state, obj.oid)?.zone === 'battlefield') {
          current = moveObject(current, obj.oid, 'hand');
        }
      }
      return current;
    },
  },

  exileAllFlashbackFromTargetGraveyard: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
      const toExile = ctx.trace.state.players[targetPlayer].graveyard.filter((oid) => {
        const card = tryObject(ctx.trace.state, oid)?.card;
        return (
          card !== undefined &&
          (card.kind === 'instant' || card.kind === 'sorcery') &&
          card.flashback !== undefined
        );
      });
      let current = ctx.trace;
      for (const oid of toExile) {
        if (tryObject(current.state, oid)?.zone === 'graveyard') {
          current = moveObject(current, oid, 'exile');
        }
      }
      return current;
    },
  },

  createTokensWithNonHandBonusCounters: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const createdOids: ObjectId[] = [];
      for (let i = 0; i < effect.count; i += 1) {
        const before = new Set(current.state.battlefield);
        current = createToken(current, ctx.controller, effect.token);
        for (const oid of current.state.battlefield) {
          if (!before.has(oid)) createdOids.push(oid);
        }
      }
      const src = lookupObject(current.state.objects, ctx.sourceOid);
      const conditionMet =
        effect.conditionMode === 'notCastFromHand'
          ? src?.castFromHand !== true
          : src?.castFromGraveyard === true;
      if (!conditionMet) return current;
      if (effect.bonusTarget === 'thatToken') {
        for (const oid of createdOids) {
          if (tryObject(current.state, oid)?.zone === 'battlefield') {
            current = placeCounters(current, oid, 'plusOnePlusOne', effect.bonusCounters);
          }
        }
        return current;
      }
      const sub = effect.subtype ?? 'Spirit';
      for (const obj of battlefieldObjects(current.state)) {
        if (
          controllerOf(current.state, obj.oid) === ctx.controller &&
          hasSubtype(current.state, obj.oid, sub)
        ) {
          current = placeCounters(current, obj.oid, 'plusOnePlusOne', effect.bonusCounters);
        }
      }
      return current;
    },
  },

  grantTeamLifelinkIndestructibleProtectionFromEachColor: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const creatures = battlefieldObjects(ctx.trace.state).filter(
        (obj) =>
          controllerOf(ctx.trace.state, obj.oid) === ctx.controller &&
          isCreatureObject(ctx.trace.state, obj.oid),
      );
      if (creatures.length === 0) return ctx.trace;
      let state = ctx.trace.state;
      const added: ContinuousEffect[] = [];
      const protections: KeywordAbility[] = [
        { kind: 'indestructible' },
        ...COLORS.map((color) => ({
          kind: 'protection' as const,
          quality: { kind: 'color' as const, color },
        })),
      ];
      for (const creature of creatures) {
        const id = continuousEffectId(state.nextId);
        added.push({
          id,
          sourceOid: ctx.sourceOid,
          timestamp: state.nextId,
          duration: 'endOfTurn',
          enabledWhile: null,
          affects: onlyObject(creature.oid),
          kind: 'abilityChange',
          layer: '6',
          removeAll: false,
          addKeywords: ['lifelink'],
          removeKeywords: [],
          addKeywordAbilities: protections,
          removeKeywordAbilities: [],
          addAbilities: [],
          prohibitActivation: false,
        });
        state = { ...state, nextId: state.nextId + 1 };
      }
      return withState(ctx.trace, { ...state, continuous: [...state.continuous, ...added] });
    },
  },

  blinkNonlegendaryWithControllerBranch: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const oid = ctx.target.oid;
      const before = tryObject(ctx.trace.state, oid);
      if (before?.zone !== 'battlefield') return ctx.trace;
      const owner = before.owner;
      const exiled = moveObject(ctx.trace, oid, 'exile');
      const afterExile = tryObject(exiled.state, oid);
      if (afterExile === undefined || afterExile.zone !== 'exile' || afterExile.token) return exiled;
      const returned = moveObject(exiled, oid, 'battlefield', { controller: owner });
      if (owner === ctx.controller) {
        return placeCounters(returned, oid, 'plusOnePlusOne', 1);
      }
      const afterReturn = tryObject(returned.state, oid);
      if (afterReturn === undefined) return returned;
      return withState(returned, putObject(returned.state, { ...afterReturn, tapped: true }));
    },
  },

  destroyCreaturesWithManaValueEqualToSourceCounters: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const src = tryObject(ctx.trace.state, ctx.sourceOid);
      const count = src !== undefined ? counterCount(src.counters, effect.counter) : 0;
      const requests = battlefieldObjects(ctx.trace.state)
        .filter((obj) => isCreatureObject(ctx.trace.state, obj.oid) && cardManaValue(obj.card) === count)
        .map((obj) => ({
          oid: obj.oid,
          reason: 'destroyEffect' as const,
          ...(effect.cantBeRegenerated === true ? { noRegenerate: true as const } : {}),
        }));
      if (requests.length === 0) return ctx.trace;
      return destroyPermanents(ctx.trace, requests);
    },
  },
} satisfies Partial<EffectExecutionTable>;

/** Helper to check if a permanent card moved into a graveyard should record `descendedThisTurn`. */
export function recordGraveyardEntryMetadata(
  state: GameState,
  oid: ObjectId,
  fromZone: GameObject['zone'],
): GameState {
  const obj = lookupObject(state.objects, oid);
  if (obj === undefined || obj.zone !== 'graveyard') return state;
  let nextState = state;
  if (fromZone === 'hand' || fromZone === 'library') {
    nextState = putObject(nextState, {
      ...obj,
      putIntoGraveyardFromZoneTurn: { turn: state.turn.number, from: fromZone },
    });
  }
  if (!obj.token && isPermanentCardKind(obj.card.kind)) {
    const existing = nextState.descendedThisTurn ?? [];
    if (!existing.includes(obj.owner)) {
      nextState = { ...nextState, descendedThisTurn: [...existing, obj.owner] };
    }
  }
  return nextState;
}

function isPermanentCardKind(kind: Card['kind']): boolean {
  return (
    kind === 'creature' ||
    kind === 'artifact' ||
    kind === 'enchantment' ||
    kind === 'land' ||
    kind === 'planeswalker' ||
    kind === 'battle'
  );
}
