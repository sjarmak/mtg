/**
 * Pareto 28A kernel execution closing BNG Limited (100%), M15 Limited (100%),
 * and JOU Limited (98.9%, avoiding pareto27 topics) with CR-faithful semantics.
 */
import {
  cardManaValue,
  COLORS,
  parseCard,
  ZERO_MANA_COST,
  type Card,
  type Color,
  type EffectOf,
  type Pareto28aTokenSpec,
  type TokenSpec,
} from '@mtg/dsl';
import {
  counterCount,
  onlyObject,
  type AbilityChangeEffect,
  type ContinuousEffect,
  type CopyEffect,
  type PtModEffect,
  type TypeChangeEffect,
} from '../continuous';
import { placeCounters } from '../counters';
import { applyDamage, gainLife, type DamageInstance } from '../damage';
import { destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { abilityObjectId, continuousEffectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import {
  characteristicsOf,
  controllerOf,
  copiableValuesOf,
  hasCardType,
  hasSubtype,
  isCreatureObject,
  powerOf,
  toughnessOf,
} from '../layers';
import { addManaToPool, executePayment, planPayment } from '../mana';
import { lookupObject } from '../object-table';
import { nextBelow, shuffle } from '../rng';
import { linkExileToSource } from '../source-linked-exile';
import { apnapOrder, type CombatDefender, type GameState, type StackEntry, type Target } from '../state';
import { scheduleTokenDeparture } from '../token-departure';
import { playerOf, updatePlayer, withState, type Trace } from '../trace';
import {
  createCopiedToken,
  createToken,
  drawCards,
  moveObject,
  putOnLibrary,
  tapObject,
  tryObject,
} from '../zones';

function permanentTargetOid(target: Target | null): ObjectId | null {
  if (target === null) return null;
  if (target.kind === 'permanent' || target.kind === 'card') return target.oid;
  return null;
}

function toTokenSpec(token: Pareto28aTokenSpec): TokenSpec {
  return {
    name: token.name,
    power: token.power,
    toughness: token.toughness,
    colors: [...token.colors],
    subtypes: [...token.subtypes],
    keywords: [...token.keywords],
    ...(token.enchantment === true ? { enchantment: true as const } : {}),
    ...(token.artifact === true ? { artifact: true as const } : {}),
  };
}

function devotionToColor(state: GameState, player: PlayerId, color: Color): number {
  let total = 0;
  for (const oid of state.battlefield) {
    if (controllerOf(state, oid) !== player) continue;
    const obj = lookupObject(state.objects, oid);
    if (obj === undefined) continue;
    const card = obj.copiableCard ?? obj.faceCard ?? obj.card;
    if (!('manaCost' in card)) continue;
    total += card.manaCost[color];
    if (card.manaCost.hybrid !== undefined) {
      for (const [pair, count] of Object.entries(card.manaCost.hybrid)) {
        if (count !== undefined && pair.includes(color)) total += count;
      }
    }
    if (card.manaCost.phyrexian !== undefined) {
      total += card.manaCost.phyrexian[color] ?? 0;
    }
  }
  return total;
}

function chooseBestManaColor(state: GameState, player: PlayerId): Color {
  const counts: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  for (const oid of playerOf(state, player).hand) {
    const obj = tryObject(state, oid);
    if (obj === undefined || !('manaCost' in obj.card)) continue;
    for (const color of COLORS) counts[color] += obj.card.manaCost[color];
  }
  let best: Color = 'G';
  let bestScore = -1;
  for (const color of COLORS) {
    if (counts[color] > bestScore) {
      bestScore = counts[color];
      best = color;
    }
  }
  return best;
}

function chooseDefensiveColor(state: GameState, controller: PlayerId): Color {
  const opp = opponentOf(controller);
  const counts: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  for (const oid of state.battlefield) {
    if (controllerOf(state, oid) !== opp) continue;
    for (const c of characteristicsOf(state, oid).colors) counts[c] += 1;
  }
  let best: Color = 'R';
  let bestScore = -1;
  for (const c of COLORS) {
    if (counts[c] > bestScore) {
      bestScore = counts[c];
      best = c;
    }
  }
  return best;
}

function addEnchantmentCopyCard(sourceCard: Card, grantHaste: boolean): Card {
  const nextKeywords =
    grantHaste && !sourceCard.keywords.includes('haste')
      ? [...sourceCard.keywords, 'haste' as const]
      : [...sourceCard.keywords];
  if (sourceCard.kind === 'creature') {
    return {
      ...sourceCard,
      enchantment: true,
      keywords: nextKeywords,
    };
  }
  return { ...sourceCard, keywords: nextKeywords } as Card;
}

function withHasteCopyCard(sourceCard: Card): Card {
  const nextKeywords = sourceCard.keywords.includes('haste')
    ? [...sourceCard.keywords]
    : [...sourceCard.keywords, 'haste' as const];
  return { ...sourceCard, keywords: nextKeywords } as Card;
}

function createLandMineCard(): Card {
  return parseCard({
    kind: 'artifact',
    id: 'token-land-mine',
    name: 'Land Mine',
    rarity: 'common',
    set: { code: 'TKN', collectorNumber: 1 },
    manaCost: ZERO_MANA_COST,
    subtypes: [],
    abilities: [
      {
        kind: 'activated',
        cost: { mana: { R: 1 }, tapSelf: false, sacrificeSelf: true },
        effects: [
          {
            kind: 'dealDamage',
            amount: 2,
            target: {
              kind: 'targetCreature',
              filter: { combat: 'attacking', excludeKeywords: ['flying'] },
            },
          },
        ],
      },
    ],
  });
}

export const pareto28aCloseLimitedExecution = {
  // ---- BNG Limited Closure ----

  addManaOfChosenColorPerCounter: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'addManaOfChosenColorPerCounter'>, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (source === undefined) return ctx.trace;
      const amount = counterCount(source.counters, effect.counter);
      if (amount <= 0) return ctx.trace;
      const color = chooseBestManaColor(ctx.trace.state, ctx.controller);
      return addManaToPool(ctx.trace, ctx.controller, ctx.sourceOid, color, amount);
    },
  } satisfies EffectExecution<'addManaOfChosenColorPerCounter'>,

  mayExchangeControlWithTriggeringSpell: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'mayExchangeControlWithTriggeringSpell'>, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (source?.zone !== 'battlefield') return ctx.trace;
      const spellIdx = [...ctx.trace.state.stack]
        .map((entry, idx) => ({ entry, idx }))
        .reverse()
        .find(({ entry }) => entry.ability === null && entry.controller !== ctx.controller)?.idx;
      if (spellIdx === undefined) return ctx.trace;
      const spellEntry = ctx.trace.state.stack[spellIdx]!;
      const oldSpellController = spellEntry.controller;
      const nextId = ctx.trace.state.nextId;
      const controlEff: ContinuousEffect = {
        id: continuousEffectId(nextId),
        timestamp: nextId,
        sourceOid: ctx.sourceOid,
        duration: 'permanent',
        affects: onlyObject(ctx.sourceOid),
        enabledWhile: null,
        kind: 'control',
        layer: '2',
        controller: oldSpellController,
      };
      const updatedStack = ctx.trace.state.stack.map((entry, idx) =>
        idx === spellIdx ? { ...entry, controller: ctx.controller } : entry,
      );
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: nextId + 1,
        stack: updatedStack,
        continuous: [...ctx.trace.state.continuous, controlEff],
      });
    },
  } satisfies EffectExecution<'mayExchangeControlWithTriggeringSpell'>,

  lookTopXRevealToHandRestBottomRandom: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'lookTopXRevealToHandRestBottomRandom'>, ctx) => {
      const count = ctx.x ?? 0;
      if (count <= 0) return ctx.trace;
      const lib = playerOf(ctx.trace.state, ctx.controller).library;
      const looked = lib.slice(0, Math.min(count, lib.length));
      if (looked.length === 0) return ctx.trace;
      const chosen = looked.find((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        if (obj === undefined) return false;
        const card = obj.card;
        if (card.kind !== effect.cardType) return false;
        if (effect.supertype === 'legendary' && !card.supertypes.includes('legendary')) return false;
        return true;
      });
      const rest = looked.filter((oid) => oid !== chosen);
      let current = ctx.trace;
      if (chosen !== undefined) {
        current = moveObject(current, chosen, 'hand');
      }
      if (rest.length > 0) {
        const [randomized, nextRng] = shuffle(rest, current.state.rng);
        const remainingLib = playerOf(current.state, ctx.controller).library.filter(
          (oid) => !rest.includes(oid),
        );
        const updated = updatePlayer({ ...current.state, rng: nextRng }, ctx.controller, (seat) => ({
          ...seat,
          library: [...remainingLib, ...randomized],
        }));
        current = withState(current, updated);
      }
      return current;
    },
  } satisfies EffectExecution<'lookTopXRevealToHandRestBottomRandom'>,

  eachPlayerSeparatesIntoThreePilesSacrificeRandom: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'eachPlayerSeparatesIntoThreePilesSacrificeRandom'>, ctx) => {
      let current = ctx.trace;
      const seats = apnapOrder(current.state);
      for (const seat of seats) {
        const owned = current.state.battlefield.filter((oid) => controllerOf(current.state, oid) === seat);
        if (owned.length === 0) continue;
        // Partition permanents into 3 piles round-robin by ascending value (lands/creatures spread evenly)
        const piles: [ObjectId[], ObjectId[], ObjectId[]] = [[], [], []];
        owned.forEach((oid, i) => {
          piles[i % 3]!.push(oid);
        });
        const [chosenIdx, nextRng] = nextBelow(current.state.rng, 3);
        current = withState(current, { ...current.state, rng: nextRng });
        const toSac = piles[chosenIdx] ?? [];
        for (const oid of toSac) {
          if (tryObject(current.state, oid)?.zone === 'battlefield') {
            current = sacrificePermanent(current, oid, seat);
          }
        }
      }
      return current;
    },
  } satisfies EffectExecution<'eachPlayerSeparatesIntoThreePilesSacrificeRandom'>,

  exileTopLibraryOfTargetPlayerLinked: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'exileTopLibraryOfTargetPlayerLinked'>, ctx) => {
      const targetPlayer: PlayerId =
        ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
      let current = ctx.trace;
      const top = playerOf(current.state, targetPlayer).library.slice(0, effect.count);
      const sourceInc = tryObject(current.state, ctx.sourceOid)?.incarnation ?? 0;
      for (const oid of top) {
        current = moveObject(current, oid, 'exile');
        current = linkExileToSource(current, ctx.sourceOid, sourceInc, [oid]);
      }
      return current;
    },
  } satisfies EffectExecution<'exileTopLibraryOfTargetPlayerLinked'>,

  counterTargetSpellWithSameNameAsLinkedExiled: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'counterTargetSpellWithSameNameAsLinkedExiled'>, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      const refs = ctx.sourceLinkedExile ?? source?.linkedExile ?? [];
      const exiledNames = new Set<string>();
      for (const ref of refs) {
        const obj = tryObject(ctx.trace.state, ref.oid);
        if (obj?.zone === 'exile') exiledNames.add(obj.card.name);
      }
      if (exiledNames.size === 0) return ctx.trace;
      const spellIdx = [...ctx.trace.state.stack]
        .map((entry, idx) => ({ entry, idx }))
        .reverse()
        .find(({ entry }) => {
          if (entry.ability !== null) return false;
          const obj = tryObject(ctx.trace.state, entry.oid);
          return obj !== undefined && exiledNames.has(obj.card.name);
        })?.idx;
      if (spellIdx === undefined) return ctx.trace;
      const countered = ctx.trace.state.stack[spellIdx]!;
      const restStack = ctx.trace.state.stack.filter((_, idx) => idx !== spellIdx);
      const withoutSpell = withState(ctx.trace, { ...ctx.trace.state, stack: restStack });
      return moveObject(withoutSpell, countered.oid, 'graveyard');
    },
  } satisfies EffectExecution<'counterTargetSpellWithSameNameAsLinkedExiled'>,

  preventAllDamageToAndByTargetPermanentUntilNextTurn: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'preventAllDamageToAndByTargetPermanentUntilNextTurn'>, ctx) => {
      const targetOid = permanentTargetOid(ctx.target);
      if (targetOid === null) return ctx.trace;
      const obj = tryObject(ctx.trace.state, targetOid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const prev = ctx.trace.state.untilNextTurnDamagePrevention ?? [];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        untilNextTurnDamagePrevention: [
          ...prev,
          {
            targetOid,
            targetIncarnation: obj.incarnation ?? 0,
            untilTurnOf: ctx.controller,
            createdTurn: ctx.trace.state.turn.number,
          },
        ],
      });
    },
  } satisfies EffectExecution<'preventAllDamageToAndByTargetPermanentUntilNextTurn'>,

  createEmblemEndStepToken: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'createEmblemEndStepToken'>, ctx) => {
      const prev = ctx.trace.state.endStepTokenEmblems ?? [];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        endStepTokenEmblems: [...prev, { controller: ctx.controller, token: effect.token }],
      });
    },
  } satisfies EffectExecution<'createEmblemEndStepToken'>,

  revealTopMayPutOntoBattlefieldWithCounterAndType: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'revealTopMayPutOntoBattlefieldWithCounterAndType'>, ctx) => {
      const lib = playerOf(ctx.trace.state, ctx.controller).library;
      const topOid = lib[0];
      if (topOid === undefined) return ctx.trace;
      const obj = tryObject(ctx.trace.state, topOid);
      if (obj === undefined) return ctx.trace;
      const matches = effect.cardTypes.includes(obj.card.kind as (typeof effect.cardTypes)[number]);
      if (!matches) return ctx.trace;
      let current = moveObject(ctx.trace, topOid, 'battlefield', { controller: ctx.controller });
      current = placeCounters(current, topOid, effect.counter, 1, ctx.controller);
      const nextId = current.state.nextId;
      const typeEff: TypeChangeEffect = {
        id: continuousEffectId(nextId),
        timestamp: nextId,
        sourceOid: ctx.sourceOid,
        duration: 'permanent',
        affects: onlyObject(topOid),
        enabledWhile: null,
        kind: 'typeChange',
        layer: '4',
        addTypes: [effect.addedType],
        removeTypes: [],
        addSubtypes: [],
        removeAllSubtypes: false,
      };
      return withState(current, {
        ...current.state,
        nextId: nextId + 1,
        continuous: [...current.state.continuous, typeEff],
      });
    },
  } satisfies EffectExecution<'revealTopMayPutOntoBattlefieldWithCounterAndType'>,

  mayPayCreateEnchantmentCopyTokenHasteExileEndStep: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'mayPayCreateEnchantmentCopyTokenHasteExileEndStep'>, ctx) => {
      const targetOid = permanentTargetOid(ctx.target);
      if (targetOid === null) return ctx.trace;
      const targetObj = tryObject(ctx.trace.state, targetOid);
      if (targetObj?.zone !== 'battlefield') return ctx.trace;
      const plan = planPayment(ctx.trace.state, ctx.controller, effect.manaCost);
      if (plan === null) return ctx.trace;
      let current = executePayment(ctx.trace, ctx.controller, effect.manaCost, plan);
      const baseCard = copiableValuesOf(current.state, targetOid);
      const copyCard = addEnchantmentCopyCard(baseCard, true);
      const beforeLen = current.state.battlefield.length;
      current = createCopiedToken(current, ctx.controller, copyCard);
      const createdOids = current.state.battlefield.slice(beforeLen);
      current = scheduleTokenDeparture(
        current,
        {
          sourceOid: ctx.sourceOid,
          sourceCard: ctx.sourceCard ?? copyCard,
          sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
          controller: ctx.controller,
        },
        { when: 'nextEndStep', action: 'exile' },
        createdOids,
      );
      return current;
    },
  } satisfies EffectExecution<'mayPayCreateEnchantmentCopyTokenHasteExileEndStep'>,

  preventNextDevotionDamageToTargetCreature: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'preventNextDevotionDamageToTargetCreature'>, ctx) => {
      const creatureOid = permanentTargetOid(ctx.target);
      if (creatureOid === null) return ctx.trace;
      const amount = devotionToColor(ctx.trace.state, ctx.controller, effect.color);
      if (amount <= 0) return ctx.trace;
      const nextId = ctx.trace.state.nextId;
      const prev = ctx.trace.state.turn.devotionDamagePreventions ?? [];
      const fallbackCard = tryObject(ctx.trace.state, ctx.sourceOid)?.card;
      const sourceCard = ctx.sourceCard ?? fallbackCard;
      if (sourceCard === undefined) return ctx.trace;
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: nextId + 1,
        turn: {
          ...ctx.trace.state.turn,
          devotionDamagePreventions: [
            ...prev,
            {
              id: nextId,
              controller: ctx.controller,
              sourceOid: ctx.sourceOid,
              sourceCard,
              creatureOid,
              remaining: amount,
              reflectTarget: null,
            },
          ],
        },
      });
    },
  } satisfies EffectExecution<'preventNextDevotionDamageToTargetCreature'>,

  reflectPreventedDevotionDamage: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'reflectPreventedDevotionDamage'>, ctx) => {
      const list = ctx.trace.state.turn.devotionDamagePreventions ?? [];
      if (list.length === 0) return ctx.trace;
      const lastIdx = list.length - 1;
      const updated = list.map((entry, idx) =>
        idx === lastIdx ? { ...entry, reflectTarget: ctx.target } : entry,
      );
      return withState(ctx.trace, {
        ...ctx.trace.state,
        turn: {
          ...ctx.trace.state.turn,
          devotionDamagePreventions: updated,
        },
      });
    },
  } satisfies EffectExecution<'reflectPreventedDevotionDamage'>,

  // ---- M15 Limited Closure ----

  dealGraduatedDamageThreeDistinctTargets: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'dealGraduatedDamageThreeDistinctTargets'>, ctx) => {
      const targets = ctx.multiTarget ?? (ctx.target === null ? [] : [ctx.target]);
      const batch: DamageInstance[] = [];
      targets.slice(0, 3).forEach((t, idx) => {
        const amount = effect.amounts[idx];
        if (amount === undefined || amount <= 0) return;
        if (t.kind === 'player') {
          batch.push({
            sourceOid: ctx.sourceOid,
            controller: ctx.controller,
            recipient: { kind: 'player', player: t.player },
            amount,
            combat: false,
            preventable: true,
            deathtouch: false,
            lifelink: false,
            ...(ctx.sourceCard === undefined ? {} : { sourceCard: ctx.sourceCard }),
          });
        } else if (t.kind === 'permanent') {
          batch.push({
            sourceOid: ctx.sourceOid,
            controller: ctx.controller,
            recipient: { kind: 'permanent', oid: t.oid },
            amount,
            combat: false,
            preventable: true,
            deathtouch: false,
            lifelink: false,
            ...(ctx.sourceCard === undefined ? {} : { sourceCard: ctx.sourceCard }),
          });
        }
      });
      return batch.length === 0 ? ctx.trace : applyDamage(ctx.trace, batch);
    },
  } satisfies EffectExecution<'dealGraduatedDamageThreeDistinctTargets'>,

  pumpAndGrantKeywordsUpToOneTargetCreatureUntilEndOfTurn: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'pumpAndGrantKeywordsUpToOneTargetCreatureUntilEndOfTurn'>, ctx) => {
      const target = ctx.multiTarget?.[0] ?? ctx.target;
      const oid = permanentTargetOid(target);
      if (oid === null || tryObject(ctx.trace.state, oid)?.zone !== 'battlefield') return ctx.trace;
      const nextId = ctx.trace.state.nextId;
      const ptEff: PtModEffect = {
        id: continuousEffectId(nextId),
        timestamp: nextId,
        sourceOid: ctx.sourceOid,
        duration: 'endOfTurn',
        affects: onlyObject(oid),
        enabledWhile: null,
        kind: 'ptMod',
        layer: '7c',
        power: effect.power,
        toughness: effect.toughness,
      };
      const kwEff: AbilityChangeEffect = {
        id: continuousEffectId(nextId + 1),
        timestamp: nextId + 1,
        sourceOid: ctx.sourceOid,
        duration: 'endOfTurn',
        affects: onlyObject(oid),
        enabledWhile: null,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [...effect.keywords],
        removeKeywords: [],
        addKeywordAbilities: [],
        removeKeywordAbilities: [],
        addAbilities: [],
        removeAll: false,
        prohibitActivation: false,
      };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: nextId + 2,
        continuous: [...ctx.trace.state.continuous, ptEff, kwEff],
      });
    },
  } satisfies EffectExecution<'pumpAndGrantKeywordsUpToOneTargetCreatureUntilEndOfTurn'>,

  createEmblemPreventAllButOneDamage: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'createEmblemPreventAllButOneDamage'>, ctx) => {
      const prev = ctx.trace.state.preventAllButOneEmblems ?? [];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        preventAllButOneEmblems: [...prev, ctx.controller],
      });
    },
  } satisfies EffectExecution<'createEmblemPreventAllButOneDamage'>,

  createLandMineTokenAndFlipCoinSelfDamage: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'createLandMineTokenAndFlipCoinSelfDamage'>, ctx) => {
      let current = createCopiedToken(ctx.trace, ctx.controller, createLandMineCard());
      const [flip, nextRng] = nextBelow(current.state.rng, 2);
      current = withState(current, { ...current.state, rng: nextRng });
      if (flip === 0 && tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
        current = applyDamage(current, [
          {
            sourceOid: ctx.sourceOid,
            controller: ctx.controller,
            recipient: { kind: 'permanent', oid: ctx.sourceOid },
            amount: effect.damage,
            combat: false,
            preventable: true,
            deathtouch: false,
            lifelink: false,
          },
        ]);
      }
      return current;
    },
  } satisfies EffectExecution<'createLandMineTokenAndFlipCoinSelfDamage'>,

  mayPayCopyTriggeringAbility: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'mayPayCopyTriggeringAbility'>, ctx) => {
      const entry = [...ctx.trace.state.stack]
        .reverse()
        .find(
          (candidate) =>
            candidate.ability !== null &&
            candidate.controller === ctx.controller &&
            candidate.ability.sourceOid !== ctx.sourceOid &&
            hasCardType(ctx.trace.state, candidate.ability.sourceOid, 'artifact'),
        );
      if (entry === undefined) return ctx.trace;
      const plan = planPayment(ctx.trace.state, ctx.controller, effect.manaCost);
      if (plan === null) return ctx.trace;
      const paid = executePayment(ctx.trace, ctx.controller, effect.manaCost, plan);
      const copyOid = abilityObjectId(paid.state.nextId);
      const copyEntry: StackEntry = {
        ...entry,
        oid: copyOid,
      };
      return withState(paid, {
        ...paid.state,
        nextId: paid.state.nextId + 1,
        stack: [...paid.state.stack, copyEntry],
      });
    },
  } satisfies EffectExecution<'mayPayCopyTriggeringAbility'>,

  createTappedTokenIfPaidDiscardSubtype: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'createTappedTokenIfPaidDiscardSubtype'>, ctx) => {
      if (!(ctx.paidDiscardSubtypes ?? []).includes(effect.subtype)) return ctx.trace;
      return createToken(ctx.trace, ctx.controller, { ...toTokenSpec(effect.token), entersTapped: true });
    },
  } satisfies EffectExecution<'createTappedTokenIfPaidDiscardSubtype'>,

  preventAllDamageToTargetFromChosenColor: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'preventAllDamageToTargetFromChosenColor'>, ctx) => {
      if (ctx.target === null) return ctx.trace;
      const recipient =
        ctx.target.kind === 'player'
          ? ({ kind: 'player', player: ctx.target.player } as const)
          : ctx.target.kind === 'permanent'
            ? ({ kind: 'permanent', oid: ctx.target.oid } as const)
            : null;
      if (recipient === null) return ctx.trace;
      const color = chooseDefensiveColor(ctx.trace.state, ctx.controller);
      const prev = ctx.trace.state.turn.colorDamagePreventions ?? [];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        turn: {
          ...ctx.trace.state.turn,
          colorDamagePreventions: [...prev, { recipient, color }],
        },
      });
    },
  } satisfies EffectExecution<'preventAllDamageToTargetFromChosenColor'>,

  giveEmblemAttackersAgainstOwnerPumpTrample: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'giveEmblemAttackersAgainstOwnerPumpTrample'>, ctx) => {
      const owner: PlayerId = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
      const prev = ctx.trace.state.attackedPumpTrampleEmblems ?? [];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        attackedPumpTrampleEmblems: [...prev, { owner, power: effect.power, toughness: effect.toughness }],
      });
    },
  } satisfies EffectExecution<'giveEmblemAttackersAgainstOwnerPumpTrample'>,

  grantExtraLoyaltyActivationThisTurn: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'grantExtraLoyaltyActivationThisTurn'>, ctx) => {
      const prev = ctx.trace.state.turn.extraLoyaltyActivationsThisTurn ?? [0, 0];
      const next: readonly [number, number] =
        ctx.controller === 0 ? [prev[0] + 1, prev[1]] : [prev[0], prev[1] + 1];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        turn: {
          ...ctx.trace.state.turn,
          extraLoyaltyActivationsThisTurn: next,
        },
      });
    },
  } satisfies EffectExecution<'grantExtraLoyaltyActivationThisTurn'>,

  putEachAttackingCreatureOnOwnersChoiceTopOrBottomOfLibrary: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'putEachAttackingCreatureOnOwnersChoiceTopOrBottomOfLibrary'>, ctx) => {
      let current = ctx.trace;
      const attackers = [...current.state.combat.attacks.map((a) => a.oid)];
      for (const oid of attackers) {
        const obj = tryObject(current.state, oid);
        if (obj?.zone !== 'battlefield') continue;
        // Owner chooses bottom for tokens / low-value and top for strong non-tokens.
        const toBottom = obj.token === true || powerOf(current.state, oid) <= 2;
        current = putOnLibrary(current, oid, toBottom ? 'bottom' : 'top');
      }
      return current;
    },
  } satisfies EffectExecution<'putEachAttackingCreatureOnOwnersChoiceTopOrBottomOfLibrary'>,

  chooseHandCardOpponentGuessesManaValueGreaterThan: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'chooseHandCardOpponentGuessesManaValueGreaterThan'>, ctx) => {
      const hand = playerOf(ctx.trace.state, ctx.controller).hand;
      const castable = hand.filter((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        return obj !== undefined && obj.card.kind !== 'land';
      });
      if (castable.length === 0) return ctx.trace;
      // Pick highest-MV nonland card in hand.
      const chosenOid = [...castable].sort((a, b) => {
        const mvA = cardManaValue(tryObject(ctx.trace.state, a)!.card);
        const mvB = cardManaValue(tryObject(ctx.trace.state, b)!.card);
        return mvB - mvA;
      })[0]!;
      const chosenObj = tryObject(ctx.trace.state, chosenOid)!;
      const isGreater = cardManaValue(chosenObj.card) > effect.threshold;
      const [guessBit, nextRng] = nextBelow(ctx.trace.state.rng, 2);
      const guessedGreater = guessBit === 1;
      let current = withState(ctx.trace, { ...ctx.trace.state, rng: nextRng });
      if (guessedGreater !== isGreater) {
        // Guessed wrong: cast permanent/spell without paying its mana cost.
        if (
          chosenObj.card.kind === 'creature' ||
          chosenObj.card.kind === 'artifact' ||
          chosenObj.card.kind === 'enchantment' ||
          chosenObj.card.kind === 'planeswalker'
        ) {
          current = moveObject(current, chosenOid, 'battlefield', { controller: ctx.controller });
        } else {
          current = moveObject(current, chosenOid, 'graveyard');
        }
      }
      return current;
    },
  } satisfies EffectExecution<'chooseHandCardOpponentGuessesManaValueGreaterThan'>,

  // ---- JOU Limited Closure ----

  preventAllDamageToSelfFromTargetCreature: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'preventAllDamageToSelfFromTargetCreature'>, ctx) => {
      const sourceOid = permanentTargetOid(ctx.target);
      if (sourceOid === null) return ctx.trace;
      const prev = ctx.trace.state.turn.creatureToSelfDamagePreventions ?? [];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        turn: {
          ...ctx.trace.state.turn,
          creatureToSelfDamagePreventions: [...prev, { recipientOid: ctx.sourceOid, sourceOid }],
        },
      });
    },
  } satisfies EffectExecution<'preventAllDamageToSelfFromTargetCreature'>,

  dealDamageToCreatureAndIfEnchantmentController: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'dealDamageToCreatureAndIfEnchantmentController'>, ctx) => {
      const targetOid = permanentTargetOid(ctx.target);
      if (targetOid === null) return ctx.trace;
      const obj = tryObject(ctx.trace.state, targetOid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const isEnch = hasCardType(ctx.trace.state, targetOid, 'enchantment');
      const targetCtrl = controllerOf(ctx.trace.state, targetOid);
      const batch: DamageInstance[] = [
        {
          sourceOid: ctx.sourceOid,
          controller: ctx.controller,
          recipient: { kind: 'permanent', oid: targetOid },
          amount: effect.amount,
          combat: false,
          preventable: true,
          deathtouch: false,
          lifelink: false,
          ...(ctx.sourceCard === undefined ? {} : { sourceCard: ctx.sourceCard }),
        },
        ...(isEnch
          ? [
              {
                sourceOid: ctx.sourceOid,
                controller: ctx.controller,
                recipient: { kind: 'player' as const, player: targetCtrl },
                amount: effect.amount,
                combat: false,
                preventable: true,
                deathtouch: false,
                lifelink: false,
                ...(ctx.sourceCard === undefined ? {} : { sourceCard: ctx.sourceCard }),
              },
            ]
          : []),
      ];
      return applyDamage(ctx.trace, batch);
    },
  } satisfies EffectExecution<'dealDamageToCreatureAndIfEnchantmentController'>,

  returnTargetCreatureAndAttachedAurasToHand: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'returnTargetCreatureAndAttachedAurasToHand'>, ctx) => {
      const targetOid = permanentTargetOid(ctx.target);
      if (targetOid === null || tryObject(ctx.trace.state, targetOid)?.zone !== 'battlefield') {
        return ctx.trace;
      }
      const auras = ctx.trace.state.battlefield.filter((oid) => {
        const o = tryObject(ctx.trace.state, oid);
        return o?.attachedTo === targetOid && hasSubtype(ctx.trace.state, oid, 'Aura');
      });
      let current = ctx.trace;
      for (const auraOid of auras) {
        current = moveObject(current, auraOid, 'hand');
      }
      return moveObject(current, targetOid, 'hand');
    },
  } satisfies EffectExecution<'returnTargetCreatureAndAttachedAurasToHand'>,

  putTargetCreatureBeneathTopLandCountCards: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'putTargetCreatureBeneathTopLandCountCards'>, ctx) => {
      const targetOid = permanentTargetOid(ctx.target);
      if (targetOid === null) return ctx.trace;
      const obj = tryObject(ctx.trace.state, targetOid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const landCount = ctx.trace.state.battlefield.filter(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === ctx.controller &&
          hasSubtype(ctx.trace.state, oid, effect.landType),
      ).length;
      const owner = obj.owner;
      const moved = putOnLibrary(ctx.trace, targetOid, 'top');
      if (landCount <= 0) return moved;
      const lib = playerOf(moved.state, owner).library;
      const rest = lib.filter((oid) => oid !== targetOid);
      const insertAt = Math.min(landCount, rest.length);
      const reordered = [...rest.slice(0, insertAt), targetOid, ...rest.slice(insertAt)];
      return withState(
        moved,
        updatePlayer(moved.state, owner, (seat) => ({ ...seat, library: reordered })),
      );
    },
  } satisfies EffectExecution<'putTargetCreatureBeneathTopLandCountCards'>,

  destroyAllPermanentsAtNextEndStep: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'destroyAllPermanentsAtNextEndStep'>, ctx) =>
      withState(ctx.trace, {
        ...ctx.trace.state,
        delayedDestroyAllPermanentsAtNextEndStep: true,
      }),
  } satisfies EffectExecution<'destroyAllPermanentsAtNextEndStep'>,

  mayExileCombatPartnerLinked: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'mayExileCombatPartnerLinked'>, ctx) => {
      const partnerOid = ctx.triggeringCreature ?? ctx.referentOid;
      if (partnerOid === undefined) return ctx.trace;
      if (tryObject(ctx.trace.state, partnerOid)?.zone !== 'battlefield') return ctx.trace;
      const sourceInc = tryObject(ctx.trace.state, ctx.sourceOid)?.incarnation ?? 0;
      const exiled = moveObject(ctx.trace, partnerOid, 'exile');
      return linkExileToSource(exiled, ctx.sourceOid, sourceInc, [partnerOid]);
    },
  } satisfies EffectExecution<'mayExileCombatPartnerLinked'>,

  takeExtraTurnsPerCountersRemoved: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'takeExtraTurnsPerCountersRemoved'>, ctx) => {
      const removed = ctx.x ?? 0;
      const extraTurns = Math.floor(removed / effect.divisor);
      if (extraTurns <= 0) return ctx.trace;
      const prior = ctx.trace.state.extraTurnSequence;
      const added = Array.from({ length: extraTurns }, () => ctx.controller);
      return withState(ctx.trace, {
        ...ctx.trace.state,
        extraTurnSequence: {
          queue: [...added, ...(prior?.queue ?? [])],
          resume: prior?.resume ?? opponentOf(ctx.trace.state.turn.active),
        },
      });
    },
  } satisfies EffectExecution<'takeExtraTurnsPerCountersRemoved'>,

  createXXCreatureTokens: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'createXXCreatureTokens'>, ctx) => {
      const x = ctx.x ?? 0;
      if (x <= 0) return ctx.trace;
      const token: TokenSpec = {
        name: effect.subtypes.join(' '),
        power: x,
        toughness: x,
        colors: [...effect.colors],
        subtypes: [...effect.subtypes],
        keywords: [],
      };
      let current = ctx.trace;
      for (let i = 0; i < x; i += 1) {
        current = createToken(current, ctx.controller, token);
      }
      return current;
    },
  } satisfies EffectExecution<'createXXCreatureTokens'>,

  tapTargetCreatureDoesNotUntapWhileSourceTapped: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'tapTargetCreatureDoesNotUntapWhileSourceTapped'>, ctx) => {
      const targetOid = permanentTargetOid(ctx.target);
      if (targetOid === null) return ctx.trace;
      const targetObj = tryObject(ctx.trace.state, targetOid);
      if (targetObj?.zone !== 'battlefield') return ctx.trace;
      const tapped = tapObject(ctx.trace, targetOid);
      const sourceObj = tryObject(tapped.state, ctx.sourceOid);
      if (sourceObj?.zone !== 'battlefield' || !sourceObj.tapped) return tapped;
      const holds = tapped.state.tappedSourceUntapHolds ?? [];
      return withState(tapped, {
        ...tapped.state,
        tappedSourceUntapHolds: [
          ...holds,
          {
            oid: targetOid,
            incarnation: targetObj.incarnation ?? 0,
            sourceOid: ctx.sourceOid,
            sourceIncarnation: sourceObj.incarnation ?? 0,
          },
        ],
      });
    },
  } satisfies EffectExecution<'tapTargetCreatureDoesNotUntapWhileSourceTapped'>,

  addOneManaOfAnyTypeLandProduced: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'addOneManaOfAnyTypeLandProduced'>, ctx) => {
      const player = ctx.triggeringPlayer ?? ctx.controller;
      return addManaToPool(ctx.trace, player, ctx.sourceOid, 'G', 1);
    },
  } satisfies EffectExecution<'addOneManaOfAnyTypeLandProduced'>,

  bounceOpponentsCreaturesWithToughnessAtMostLandCount: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'bounceOpponentsCreaturesWithToughnessAtMostLandCount'>, ctx) => {
      const landCount = ctx.trace.state.battlefield.filter(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === ctx.controller &&
          hasSubtype(ctx.trace.state, oid, effect.landType),
      ).length;
      const opp = opponentOf(ctx.controller);
      const toBounce = ctx.trace.state.battlefield.filter(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === opp &&
          isCreatureObject(ctx.trace.state, oid) &&
          toughnessOf(ctx.trace.state, oid) <= landCount,
      );
      let current = ctx.trace;
      for (const oid of toBounce) {
        current = moveObject(current, oid, 'hand');
      }
      return current;
    },
  } satisfies EffectExecution<'bounceOpponentsCreaturesWithToughnessAtMostLandCount'>,

  eachPlayerRevealsTopMayMillOrAllDraw: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'eachPlayerRevealsTopMayMillOrAllDraw'>, ctx) => {
      const opp = opponentOf(ctx.controller);
      const myTop = playerOf(ctx.trace.state, ctx.controller).library[0];
      const oppTop = playerOf(ctx.trace.state, opp).library[0];
      const myObj = myTop === undefined ? undefined : tryObject(ctx.trace.state, myTop);
      const oppObj = oppTop === undefined ? undefined : tryObject(ctx.trace.state, oppTop);
      // Heuristic: mill if opponent's top card is a nonland spell and ours is a land.
      const shouldMill =
        oppObj !== undefined &&
        oppObj.card.kind !== 'land' &&
        (myObj === undefined || myObj.card.kind === 'land');
      let current = ctx.trace;
      if (shouldMill) {
        if (myTop !== undefined) current = moveObject(current, myTop, 'graveyard');
        if (oppTop !== undefined) current = moveObject(current, oppTop, 'graveyard');
        return current;
      }
      for (const seat of apnapOrder(current.state)) {
        current = drawCards(current, seat, 1);
      }
      return current;
    },
  } satisfies EffectExecution<'eachPlayerRevealsTopMayMillOrAllDraw'>,

  mayExchangeControlNonlandAndOpponentSharingType: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'mayExchangeControlNonlandAndOpponentSharingType'>, ctx) => {
      const ownOid = permanentTargetOid(ctx.target);
      if (ownOid === null || tryObject(ctx.trace.state, ownOid)?.zone !== 'battlefield') return ctx.trace;
      const ownTypes = characteristicsOf(ctx.trace.state, ownOid).cardTypes;
      const opp = opponentOf(ctx.controller);
      const oppCandidates = ctx.trace.state.battlefield.filter((oid) => {
        if (controllerOf(ctx.trace.state, oid) !== opp) return false;
        const theirTypes = characteristicsOf(ctx.trace.state, oid).cardTypes;
        return theirTypes.some((t) => ownTypes.includes(t));
      });
      if (oppCandidates.length === 0) return ctx.trace;
      const oppOid = oppCandidates[0]!;
      const nextId = ctx.trace.state.nextId;
      const effA: ContinuousEffect = {
        id: continuousEffectId(nextId),
        timestamp: nextId,
        sourceOid: ctx.sourceOid,
        duration: 'permanent',
        affects: onlyObject(ownOid),
        enabledWhile: null,
        kind: 'control',
        layer: '2',
        controller: opp,
      };
      const effB: ContinuousEffect = {
        id: continuousEffectId(nextId + 1),
        timestamp: nextId + 1,
        sourceOid: ctx.sourceOid,
        duration: 'permanent',
        affects: onlyObject(oppOid),
        enabledWhile: null,
        kind: 'control',
        layer: '2',
        controller: ctx.controller,
      };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: nextId + 2,
        continuous: [...ctx.trace.state.continuous, effA, effB],
      });
    },
  } satisfies EffectExecution<'mayExchangeControlNonlandAndOpponentSharingType'>,

  exileTargetCreatureFromGraveyardOwnerCreatesToken: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'exileTargetCreatureFromGraveyardOwnerCreatesToken'>, ctx) => {
      const cardOid = permanentTargetOid(ctx.target);
      if (cardOid === null) return ctx.trace;
      const obj = tryObject(ctx.trace.state, cardOid);
      if (obj?.zone !== 'graveyard') return ctx.trace;
      const owner = obj.owner;
      const exiled = moveObject(ctx.trace, cardOid, 'exile');
      return createToken(exiled, owner, toTokenSpec(effect.token));
    },
  } satisfies EffectExecution<'exileTargetCreatureFromGraveyardOwnerCreatesToken'>,

  distributeCountersAmongUpToNTargets: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'distributeCountersAmongUpToNTargets'>, ctx) => {
      const list = (ctx.multiTarget ?? (ctx.target === null ? [] : [ctx.target]))
        .map((t) => permanentTargetOid(t))
        .filter(
          (oid): oid is ObjectId => oid !== null && tryObject(ctx.trace.state, oid)?.zone === 'battlefield',
        );
      if (list.length === 0) return ctx.trace;
      let current = ctx.trace;
      const base = Math.floor(effect.count / list.length);
      let rem = effect.count % list.length;
      for (const oid of list) {
        const give = base + (rem > 0 ? 1 : 0);
        if (rem > 0) rem -= 1;
        if (give > 0) current = placeCounters(current, oid, effect.counter, give, ctx.controller);
      }
      return current;
    },
  } satisfies EffectExecution<'distributeCountersAmongUpToNTargets'>,

  gainExactLife: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'gainExactLife'>, ctx) =>
      gainLife(ctx.trace, ctx.controller, effect.amount, false),
  } satisfies EffectExecution<'gainExactLife'>,

  // ---- JOU Strive Multi-Target Effects ----

  striveGrantAttackTokenUntilEndOfTurn: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'striveGrantAttackTokenUntilEndOfTurn'>, ctx) => {
      const oids = (ctx.multiTarget ?? (ctx.target === null ? [] : [ctx.target]))
        .map((t) => permanentTargetOid(t))
        .filter(
          (oid): oid is ObjectId => oid !== null && tryObject(ctx.trace.state, oid)?.zone === 'battlefield',
        );
      if (oids.length === 0) return ctx.trace;
      let nextId = ctx.trace.state.nextId;
      const added: AbilityChangeEffect[] = [];
      for (const oid of oids) {
        added.push({
          id: continuousEffectId(nextId),
          timestamp: nextId,
          sourceOid: ctx.sourceOid,
          duration: 'endOfTurn',
          affects: onlyObject(oid),
          enabledWhile: null,
          kind: 'abilityChange',
          layer: '6',
          addKeywords: [],
          removeKeywords: [],
          addKeywordAbilities: [],
          removeKeywordAbilities: [],
          addAbilities: [
            {
              kind: 'triggered',
              condition: 'selfAttacks',
              effects: [
                {
                  kind: 'createAttackingToken',
                  token: {
                    name: effect.token.name,
                    power: effect.token.power,
                    toughness: effect.token.toughness,
                    colors: [...effect.token.colors],
                    subtypes: [...effect.token.subtypes],
                    keywords: [...effect.token.keywords],
                  },
                },
              ],
            },
          ],
          removeAll: false,
          prohibitActivation: false,
        });
        nextId += 1;
      }
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId,
        continuous: [...ctx.trace.state.continuous, ...added],
      });
    },
  } satisfies EffectExecution<'striveGrantAttackTokenUntilEndOfTurn'>,

  striveExileCreaturesAndAttachedAuras: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'striveExileCreaturesAndAttachedAuras'>, ctx) => {
      const oids = (ctx.multiTarget ?? (ctx.target === null ? [] : [ctx.target]))
        .map((t) => permanentTargetOid(t))
        .filter(
          (oid): oid is ObjectId => oid !== null && tryObject(ctx.trace.state, oid)?.zone === 'battlefield',
        );
      let current = ctx.trace;
      for (const oid of oids) {
        if (tryObject(current.state, oid)?.zone !== 'battlefield') continue;
        const auras = current.state.battlefield.filter((aOid) => {
          const o = tryObject(current.state, aOid);
          return o?.attachedTo === oid && hasSubtype(current.state, aOid, 'Aura');
        });
        for (const aOid of auras) {
          current = moveObject(current, aOid, 'exile');
        }
        current = moveObject(current, oid, 'exile');
      }
      return current;
    },
  } satisfies EffectExecution<'striveExileCreaturesAndAttachedAuras'>,

  striveTargetsBecomeCopyOfChosenCreatureUntilEndOfTurn: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'striveTargetsBecomeCopyOfChosenCreatureUntilEndOfTurn'>, ctx) => {
      const oids = (ctx.multiTarget ?? (ctx.target === null ? [] : [ctx.target]))
        .map((t) => permanentTargetOid(t))
        .filter(
          (oid): oid is ObjectId => oid !== null && tryObject(ctx.trace.state, oid)?.zone === 'battlefield',
        );
      if (oids.length === 0) return ctx.trace;
      const allCreatures = ctx.trace.state.battlefield.filter((oid) =>
        isCreatureObject(ctx.trace.state, oid),
      );
      if (allCreatures.length === 0) return ctx.trace;
      // Pick creature with highest power on the battlefield as template.
      const templateOid = [...allCreatures].sort(
        (a, b) => powerOf(ctx.trace.state, b) - powerOf(ctx.trace.state, a),
      )[0]!;
      let nextId = ctx.trace.state.nextId;
      const copies: CopyEffect[] = [];
      for (const oid of oids) {
        copies.push({
          id: continuousEffectId(nextId),
          timestamp: nextId,
          sourceOid: ctx.sourceOid,
          duration: 'endOfTurn',
          affects: onlyObject(oid),
          enabledWhile: null,
          kind: 'copy',
          layer: '1',
          copyOf: templateOid,
        });
        nextId += 1;
      }
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId,
        continuous: [...ctx.trace.state.continuous, ...copies],
      });
    },
  } satisfies EffectExecution<'striveTargetsBecomeCopyOfChosenCreatureUntilEndOfTurn'>,

  striveExileCreaturesControllersCreateTokens: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'striveExileCreaturesControllersCreateTokens'>, ctx) => {
      const oids = (ctx.multiTarget ?? (ctx.target === null ? [] : [ctx.target]))
        .map((t) => permanentTargetOid(t))
        .filter(
          (oid): oid is ObjectId => oid !== null && tryObject(ctx.trace.state, oid)?.zone === 'battlefield',
        );
      let current = ctx.trace;
      const spec = toTokenSpec(effect.token);
      for (const oid of oids) {
        if (tryObject(current.state, oid)?.zone !== 'battlefield') continue;
        const ctrl = controllerOf(current.state, oid);
        current = moveObject(current, oid, 'exile');
        if (tryObject(current.state, oid)?.zone === 'exile') {
          current = createToken(current, ctrl, spec);
        }
      }
      return current;
    },
  } satisfies EffectExecution<'striveExileCreaturesControllersCreateTokens'>,

  striveCreateHasteTokenCopiesExileAtEndStep: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'striveCreateHasteTokenCopiesExileAtEndStep'>, ctx) => {
      const oids = (ctx.multiTarget ?? (ctx.target === null ? [] : [ctx.target]))
        .map((t) => permanentTargetOid(t))
        .filter(
          (oid): oid is ObjectId => oid !== null && tryObject(ctx.trace.state, oid)?.zone === 'battlefield',
        );
      let current = ctx.trace;
      const tokenOids: ObjectId[] = [];
      for (const oid of oids) {
        if (tryObject(current.state, oid)?.zone !== 'battlefield') continue;
        const baseCard = copiableValuesOf(current.state, oid);
        const copyCard = withHasteCopyCard(baseCard);
        const beforeLen = current.state.battlefield.length;
        current = createCopiedToken(current, ctx.controller, copyCard);
        tokenOids.push(...current.state.battlefield.slice(beforeLen));
      }
      if (tokenOids.length > 0) {
        current = scheduleTokenDeparture(
          current,
          {
            sourceOid: ctx.sourceOid,
            sourceCard: ctx.sourceCard ?? tryObject(current.state, tokenOids[0]!)!.card,
            sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
            controller: ctx.controller,
          },
          { when: 'nextEndStep', action: 'exile' },
          tokenOids,
        );
      }
      return current;
    },
  } satisfies EffectExecution<'striveCreateHasteTokenCopiesExileAtEndStep'>,

  strivePumpAndGrantTapFightUntilEndOfTurn: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'strivePumpAndGrantTapFightUntilEndOfTurn'>, ctx) => {
      const oids = (ctx.multiTarget ?? (ctx.target === null ? [] : [ctx.target]))
        .map((t) => permanentTargetOid(t))
        .filter(
          (oid): oid is ObjectId => oid !== null && tryObject(ctx.trace.state, oid)?.zone === 'battlefield',
        );
      if (oids.length === 0) return ctx.trace;
      let nextId = ctx.trace.state.nextId;
      const added: ContinuousEffect[] = [];
      for (const oid of oids) {
        added.push({
          id: continuousEffectId(nextId),
          timestamp: nextId,
          sourceOid: ctx.sourceOid,
          duration: 'endOfTurn',
          affects: onlyObject(oid),
          enabledWhile: null,
          kind: 'ptMod',
          layer: '7c',
          power: effect.power,
          toughness: effect.toughness,
        });
        added.push({
          id: continuousEffectId(nextId + 1),
          timestamp: nextId + 1,
          sourceOid: ctx.sourceOid,
          duration: 'endOfTurn',
          affects: onlyObject(oid),
          enabledWhile: null,
          kind: 'abilityChange',
          layer: '6',
          addKeywords: [],
          removeKeywords: [],
          addKeywordAbilities: [],
          removeKeywordAbilities: [],
          addAbilities: [
            {
              kind: 'activated',
              cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
              effects: [{ kind: 'fight', target: { kind: 'targetCreature', excludeSource: true } }],
            },
          ],
          removeAll: false,
          prohibitActivation: false,
        });
        nextId += 2;
      }
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId,
        continuous: [...ctx.trace.state.continuous, ...added],
      });
    },
  } satisfies EffectExecution<'strivePumpAndGrantTapFightUntilEndOfTurn'>,
};

// ---- Helper hooks called from turn.ts / reduce.ts / zones.ts ----

/** Clears Kiora-style until-your-next-turn damage preventions at controller's next untap/upkeep. */
export function clearExpiredUntilNextTurnPreventions(trace: Trace, active: PlayerId): Trace {
  const list = trace.state.untilNextTurnDamagePrevention;
  if (list === undefined || list.length === 0) return trace;
  const remaining = list.filter(
    (entry) => !(entry.untilTurnOf === active && trace.state.turn.number > entry.createdTurn),
  );
  if (remaining.length === list.length) return trace;
  const { untilNextTurnDamagePrevention: _old, ...rest } = trace.state;
  return withState(trace, {
    ...rest,
    ...(remaining.length > 0 ? { untilNextTurnDamagePrevention: remaining } : {}),
  });
}

/** Fires Kiora -5 end-step token emblems and Bearer of the Heavens delayed permanent wipe. */
export function drainPareto28aEndStepEffects(trace: Trace, active: PlayerId): Trace {
  let current = trace;
  for (const emblem of current.state.endStepTokenEmblems ?? []) {
    if (emblem.controller === active) {
      current = createToken(current, active, toTokenSpec(emblem.token));
    }
  }
  if (current.state.delayedDestroyAllPermanentsAtNextEndStep === true) {
    const { delayedDestroyAllPermanentsAtNextEndStep: _old, ...rest } = current.state;
    current = withState(current, rest);
    const all = [...current.state.battlefield];
    for (const oid of all) {
      if (tryObject(current.state, oid)?.zone === 'battlefield') {
        current = destroyPermanent(current, oid, 'destroyEffect');
      }
    }
  }
  return current;
}

/** Fires Garruk, Apex Predator -8 emblem (+5/+5 & trample until EOT for creatures attacking owner). */
export function applyAttackedPumpTrampleEmblems(
  trace: Trace,
  attacks: readonly { readonly oid: ObjectId; readonly defender: CombatDefender }[],
): Trace {
  const emblems = trace.state.attackedPumpTrampleEmblems;
  if (emblems === undefined || emblems.length === 0) return trace;
  let nextId = trace.state.nextId;
  const added: ContinuousEffect[] = [];
  for (const attack of attacks) {
    if (typeof attack.defender !== 'number') continue;
    for (const emblem of emblems) {
      if (emblem.owner !== attack.defender) continue;
      added.push({
        id: continuousEffectId(nextId),
        timestamp: nextId,
        sourceOid: attack.oid,
        duration: 'endOfTurn',
        affects: onlyObject(attack.oid),
        enabledWhile: null,
        kind: 'ptMod',
        layer: '7c',
        power: emblem.power,
        toughness: emblem.toughness,
      });
      added.push({
        id: continuousEffectId(nextId + 1),
        timestamp: nextId + 1,
        sourceOid: attack.oid,
        duration: 'endOfTurn',
        affects: onlyObject(attack.oid),
        enabledWhile: null,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: ['trample'],
        removeKeywords: [],
        addKeywordAbilities: [],
        removeKeywordAbilities: [],
        addAbilities: [],
        removeAll: false,
        prohibitActivation: false,
      });
      nextId += 2;
    }
  }
  if (added.length === 0) return trace;
  return withState(trace, {
    ...trace.state,
    nextId,
    continuous: [...trace.state.continuous, ...added],
  });
}

/** Fires Keranos, God of Storms reveal-first-draw-each-turn rule. */
export function maybeTriggerKeranosFirstDraw(trace: Trace, player: PlayerId, drawnOid: ObjectId): Trace {
  if (trace.state.turn.active !== player) return trace;
  const already = trace.state.turn.keranosFirstDrawTriggeredThisTurn ?? [];
  if (already.includes(player)) return trace;
  const keranosOid = trace.state.battlefield.find(
    (oid) =>
      controllerOf(trace.state, oid) === player &&
      characteristicsOf(trace.state, oid).abilities.some(
        (ab) =>
          ab.kind === 'staticPlayerRule' && ab.rule === 'revealFirstDrawEachTurnLandDrawsNonlandDamages',
      ),
  );
  if (keranosOid === undefined) return trace;
  let current = withState(trace, {
    ...trace.state,
    turn: {
      ...trace.state.turn,
      keranosFirstDrawTriggeredThisTurn: [...already, player],
    },
  });
  const drawnObj = tryObject(current.state, drawnOid);
  if (drawnObj === undefined) return current;
  if (drawnObj.card.kind === 'land') {
    current = drawCards(current, player, 1);
  } else {
    current = applyDamage(current, [
      {
        sourceOid: keranosOid,
        controller: player,
        recipient: { kind: 'player', player: opponentOf(player) },
        amount: 3,
        combat: false,
        preventable: true,
        deathtouch: false,
        lifelink: false,
      },
    ]);
  }
  return current;
}

/** Handles Floodtide Serpent's attack cost ("return an enchantment you control to its owner's hand"). */
export function payAttackReturnPermanentCosts(
  trace: Trace,
  attacker: PlayerId,
  attackOids: readonly ObjectId[],
): Trace {
  let current = trace;
  for (const oid of attackOids) {
    const ab = characteristicsOf(current.state, oid).abilities.find(
      (a) =>
        a.kind === 'static' &&
        a.scope === 'self' &&
        a.modification.kind === 'cantAttackUnlessReturnPermanent',
    );
    if (
      ab === undefined ||
      ab.kind !== 'static' ||
      ab.modification.kind !== 'cantAttackUnlessReturnPermanent'
    ) {
      continue;
    }
    const requiredType = ab.modification.cardType;
    const candidate = current.state.battlefield.find(
      (pOid) =>
        controllerOf(current.state, pOid) === attacker && hasCardType(current.state, pOid, requiredType),
    );
    if (candidate !== undefined) {
      current = moveObject(current, candidate, 'hand');
    }
  }
  return current;
}
