/**
 * Pareto 27A kernel execution for high-Pareto modal spells, choose-a-card-name /
 * choose-quality / choose-target actions, and remaining removal.exile / removal.destroy patterns.
 */
import {
  cardManaValue,
  isPermanentCard,
  type Card,
  type Color,
  type EffectOf,
  type Keyword,
  type KeywordAbility,
  type ManaColor,
  type TokenSpec,
} from '@mtg/dsl';
import {
  objectFilter,
  onlyObject,
  type AbilityChangeEffect,
  type ControlEffect,
  type CopyEffect,
  type PtModEffect,
} from '../continuous';
import { counterStackEntry } from '../counter';
import { placeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import { destroyPermanent, destroyPermanents, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { continuousEffectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import {
  characteristicsOf,
  controllerOf,
  copiableValuesOf,
  hasCardType,
  isCreatureObject,
  powerOf,
  toughnessOf,
} from '../layers';
import { loseLife } from '../life';
import { addManaToPool } from '../mana';
import { nextBelow } from '../rng';
import { apnapOrder, type GameState } from '../state';
import { scheduleTokenDeparture } from '../token-departure';
import { playerOf, updatePlayer, withState, type Trace } from '../trace';
import {
  createCopiedToken,
  createToken,
  drawCards,
  millCards,
  moveObject,
  putOnLibrary,
  shuffleLibrary,
  tapObject,
  tryObject,
  untapObject,
  updateObject,
} from '../zones';

function makeDamage(
  sourceOid: ObjectId,
  controller: PlayerId,
  recipient:
    | { readonly kind: 'player'; readonly player: PlayerId }
    | { readonly kind: 'permanent'; readonly oid: ObjectId },
  amount: number,
) {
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

function destroyMany(trace: Trace, oids: readonly ObjectId[]): Trace {
  if (oids.length === 0) return trace;
  return destroyPermanents(
    trace,
    oids.map((oid) => ({ oid, reason: 'destroyEffect' as const })),
  );
}

function grantKeywordsUntilEot(
  trace: Trace,
  sourceOid: ObjectId,
  oids: readonly ObjectId[],
  keywords: readonly Keyword[],
  keywordAbilities: readonly KeywordAbility[] = [],
): Trace {
  if (oids.length === 0 || (keywords.length === 0 && keywordAbilities.length === 0)) return trace;
  let counter = trace.state.nextId;
  const added: AbilityChangeEffect[] = [];
  for (const oid of oids) {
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
      addKeywords: [...keywords],
      removeKeywords: [],
      addKeywordAbilities: [...keywordAbilities],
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

function grantPtUntilEot(
  trace: Trace,
  sourceOid: ObjectId,
  oids: readonly ObjectId[],
  power: number,
  toughness: number,
): Trace {
  if (oids.length === 0) return trace;
  const counter = trace.state.nextId + 1;
  const mod: PtModEffect = {
    id: continuousEffectId(counter),
    kind: 'ptMod',
    layer: '7c',
    affects: objectFilter({ oids: [...oids] }),
    power,
    toughness,
    duration: 'endOfTurn',
    timestamp: counter,
    sourceOid,
    enabledWhile: null,
  };
  return withState(trace, {
    ...trace.state,
    nextId: counter,
    continuous: [...trace.state.continuous, mod],
  });
}

function gainControlUntilEot(trace: Trace, sourceOid: ObjectId, controller: PlayerId, oid: ObjectId): Trace {
  const counter = trace.state.nextId + 1;
  const ctrl: ControlEffect = {
    id: continuousEffectId(counter),
    kind: 'control',
    layer: '2',
    affects: onlyObject(oid),
    controller,
    duration: 'endOfTurn',
    timestamp: counter,
    sourceOid,
    enabledWhile: null,
  };
  return withState(trace, {
    ...trace.state,
    nextId: counter,
    continuous: [...trace.state.continuous, ctrl],
  });
}

function chooseCardNameForPlayer(
  state: GameState,
  targetPlayer: PlayerId,
  constraint: 'any' | 'nonland' | 'artifact' | 'nonartifactNonland' | 'nonbasicLand',
): string | undefined {
  const seat = playerOf(state, targetPlayer);
  const candidates = [...seat.hand, ...seat.graveyard, ...seat.library]
    .map((oid) => tryObject(state, oid))
    .filter((obj): obj is NonNullable<typeof obj> => {
      if (obj === undefined) return false;
      const card = obj.card;
      switch (constraint) {
        case 'any':
          return true;
        case 'nonland':
          return card.kind !== 'land';
        case 'artifact':
          return card.kind === 'artifact' || (card.kind === 'creature' && card.artifact === true);
        case 'nonartifactNonland':
          return (
            card.kind !== 'land' &&
            card.kind !== 'artifact' &&
            !(card.kind === 'creature' && card.artifact === true)
          );
        case 'nonbasicLand':
          return !(card.kind === 'land' && card.supertypes?.includes('basic') === true);
      }
    });
  candidates.sort((a, b) => cardManaValue(b.card) - cardManaValue(a.card));
  return candidates[0]?.card.name;
}

function getTargetPermanentOids(
  ctx: Parameters<EffectExecution<'copyTargetsWithHasteExileAtEndStep'>['apply']>[1],
): readonly ObjectId[] {
  const raw = ctx.multiTarget ?? (ctx.target !== null ? [ctx.target] : []);
  return raw.flatMap((t) => (t.kind === 'permanent' ? [t.oid] : []));
}

function fightTwoCreatures(trace: Trace, firstOid: ObjectId, secondOid: ObjectId): Trace {
  const a = tryObject(trace.state, firstOid);
  const b = tryObject(trace.state, secondOid);
  if (a?.zone !== 'battlefield' || b?.zone !== 'battlefield') return trace;
  const pA = powerOf(trace.state, firstOid);
  const pB = powerOf(trace.state, secondOid);
  const items = [
    ...(pA > 0
      ? [makeDamage(firstOid, controllerOf(trace.state, firstOid), { kind: 'permanent', oid: secondOid }, pA)]
      : []),
    ...(pB > 0
      ? [
          makeDamage(
            secondOid,
            controllerOf(trace.state, secondOid),
            { kind: 'permanent', oid: firstOid },
            pB,
          ),
        ]
      : []),
  ];
  return items.length > 0 ? applyDamage(trace, items) : trace;
}

const SAPROLING_1_1: TokenSpec = {
  name: 'Saproling',
  power: 1,
  toughness: 1,
  colors: ['G'],
  subtypes: ['Saproling'],
  keywords: [],
};

const ZOMBIE_2_2: TokenSpec = {
  name: 'Zombie',
  power: 2,
  toughness: 2,
  colors: ['B'],
  subtypes: ['Zombie'],
  keywords: [],
};

const HUMAN_SOLDIER_1_1: TokenSpec = {
  name: 'Human Soldier',
  power: 1,
  toughness: 1,
  colors: ['W'],
  subtypes: ['Human', 'Soldier'],
  keywords: [],
};

const THOPTER_1_1: TokenSpec = {
  name: 'Thopter',
  artifact: true,
  power: 1,
  toughness: 1,
  colors: [],
  subtypes: ['Thopter'],
  keywords: ['flying'],
};

const SPIRIT_1_1_FLYING: TokenSpec = {
  name: 'Spirit',
  power: 1,
  toughness: 1,
  colors: ['W'],
  subtypes: ['Spirit'],
  keywords: ['flying'],
};

export const pareto27aModalRemovalExecution = {
  addManaForOpponentHandSize: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'addManaForOpponentHandSize'>, ctx) => {
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
      const count = playerOf(ctx.trace.state, targetPlayer).hand.length;
      if (count <= 0) return ctx.trace;
      return addManaToPool(ctx.trace, ctx.controller, ctx.sourceOid, effect.color, count);
    },
  } satisfies EffectExecution<'addManaForOpponentHandSize'>,

  returnCommanderToHand: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'returnCommanderToHand'>, ctx) => {
      const cmdOid = ctx.trace.state.commander?.cards[ctx.controller];
      if (cmdOid === undefined) return ctx.trace;
      const obj = tryObject(ctx.trace.state, cmdOid);
      if (obj === undefined || obj.zone !== 'command') return ctx.trace;
      let nextState = updateObject(ctx.trace.state, cmdOid, (o) => ({
        ...o,
        zone: 'hand',
        controller: ctx.controller,
        incarnation: (o.incarnation ?? 0) + 1,
      }));
      nextState = updatePlayer(nextState, ctx.controller, (seat) => ({
        ...seat,
        hand: [...seat.hand, cmdOid],
      }));
      return withState(ctx.trace, nextState);
    },
  } satisfies EffectExecution<'returnCommanderToHand'>,

  sacrificeAnyNumberGainLife: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'sacrificeAnyNumberGainLife'>, ctx) => {
      // Deterministic policy: sacrifice up to 1 matching permanent when at low life; 0 otherwise.
      const seat = playerOf(ctx.trace.state, ctx.controller);
      if (seat.life > 10) return ctx.trace;
      const matching = ctx.trace.state.battlefield.filter(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === ctx.controller &&
          hasCardType(ctx.trace.state, oid, effect.cardType),
      );
      if (matching.length === 0) return ctx.trace;
      let current = ctx.trace;
      let sacrificed = 0;
      for (const oid of matching.slice(0, 1)) {
        current = sacrificePermanent(current, oid, ctx.controller);
        sacrificed += 1;
      }
      return sacrificed > 0
        ? gainLife(current, ctx.controller, sacrificed * effect.lifePerSacrifice, false)
        : current;
    },
  } satisfies EffectExecution<'sacrificeAnyNumberGainLife'>,

  payAnyLifeLookTopOneToHandRestExile: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'payAnyLifeLookTopOneToHandRestExile'>, ctx) => {
      const seat = playerOf(ctx.trace.state, ctx.controller);
      const pay = Math.min(3, Math.max(0, seat.life - 1), seat.library.length);
      if (pay <= 0) return ctx.trace;
      let current = loseLife(ctx.trace, ctx.controller, pay);
      const top = current.state.players[ctx.controller].library.slice(0, pay);
      if (top.length === 0) return current;
      const keep = top[0]!;
      current = moveObject(current, keep, 'hand');
      for (const oid of top.slice(1)) {
        current = moveObject(current, oid, 'exile');
      }
      return current;
    },
  } satisfies EffectExecution<'payAnyLifeLookTopOneToHandRestExile'>,

  opponentsSacrificeGreatestPowerAndLoseLife: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'opponentsSacrificeGreatestPowerAndLoseLife'>, ctx) => {
      const raw = ctx.multiTarget ?? (ctx.target !== null ? [ctx.target] : []);
      const targets = raw.flatMap((t) => (t.kind === 'player' ? [t.player] : []));
      const players: readonly PlayerId[] = targets.length > 0 ? targets : [opponentOf(ctx.controller)];
      let current = ctx.trace;
      for (const opp of players) {
        const creatures = current.state.battlefield.filter(
          (oid) => controllerOf(current.state, oid) === opp && isCreatureObject(current.state, oid),
        );
        if (creatures.length > 0) {
          let maxP = -Infinity;
          let victim = creatures[0]!;
          for (const oid of creatures) {
            const p = powerOf(current.state, oid);
            if (p > maxP) {
              maxP = p;
              victim = oid;
            }
          }
          current = sacrificePermanent(current, victim, opp);
        }
        if (effect.lifeLoss > 0) {
          current = loseLife(current, opp, effect.lifeLoss);
        }
      }
      return current;
    },
  } satisfies EffectExecution<'opponentsSacrificeGreatestPowerAndLoseLife'>,

  createTokenEqualToTargetHandSize: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'createTokenEqualToTargetHandSize'>, ctx) => {
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : ctx.controller;
      const size = playerOf(ctx.trace.state, targetPlayer).hand.length;
      const spec: TokenSpec = {
        name: effect.subtypes.join(' '),
        power: size,
        toughness: size,
        colors: [...effect.colors],
        subtypes: [...effect.subtypes],
        keywords: [],
      };
      return createToken(ctx.trace, targetPlayer, spec);
    },
  } satisfies EffectExecution<'createTokenEqualToTargetHandSize'>,

  extractNamedCards: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'extractNamedCards'>, ctx) => {
      let current = ctx.trace;
      let targetPlayer: PlayerId;
      let chosenName: string | undefined;

      if (effect.nameConstraint === 'targetGraveyardCard') {
        if (ctx.target?.kind !== 'permanent') return current;
        const gyObj = tryObject(current.state, ctx.target.oid);
        if (gyObj === undefined || gyObj.zone !== 'graveyard') return current;
        chosenName = gyObj.card.name;
        targetPlayer = gyObj.owner;
      } else {
        targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
        chosenName = chooseCardNameForPlayer(current.state, targetPlayer, effect.nameConstraint);
      }

      if (chosenName === undefined) {
        return shuffleLibrary(current, targetPlayer);
      }

      const seat = playerOf(current.state, targetPlayer);
      const handMatches = seat.hand.filter((oid) => tryObject(current.state, oid)?.card.name === chosenName);
      if (effect.followup === 'damagePerHandRevealed' && handMatches.length > 0) {
        const dmg = handMatches.length * (effect.damagePerCard ?? 3);
        current = applyDamage(current, [
          makeDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player: targetPlayer }, dmg),
        ]);
      }

      const limit = effect.maxCount === 'any' ? Infinity : effect.maxCount;
      let exiledTotal = 0;
      let exiledFromHand = 0;

      for (const zone of ['hand', 'graveyard', 'library'] as const) {
        const list = [...playerOf(current.state, targetPlayer)[zone]];
        for (const oid of list) {
          if (exiledTotal >= limit) break;
          const obj = tryObject(current.state, oid);
          if (obj?.card.name !== chosenName) continue;
          current = moveObject(current, oid, 'exile');
          exiledTotal += 1;
          if (zone === 'hand') exiledFromHand += 1;
        }
      }

      current = shuffleLibrary(current, targetPlayer);
      if (effect.followup === 'drawPerHandExiled' && exiledFromHand > 0) {
        current = drawCards(current, targetPlayer, exiledFromHand);
      } else if (effect.followup === 'zombieTokenPerHandExiled' && exiledFromHand > 0) {
        for (let i = 0; i < exiledFromHand; i += 1) {
          current = createToken(current, targetPlayer, ZOMBIE_2_2);
        }
      }
      return current;
    },
  } satisfies EffectExecution<'extractNamedCards'>,

  chooseCardNameAction: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'chooseCardNameAction'>, ctx) => {
      let current = ctx.trace;
      const targetPlayer =
        ctx.target?.kind === 'player'
          ? ctx.target.player
          : effect.target.kind === 'targetOpponent'
            ? opponentOf(ctx.controller)
            : ctx.controller;
      const chosenName = chooseCardNameForPlayer(
        current.state,
        effect.action.kind === 'spoilsOfTheVault' ||
          effect.action.kind === 'revealTopPutNamedIntoHandExileRest' ||
          effect.action.kind === 'revealTopOneIfNamedSacrificeDraw' ||
          effect.action.kind === 'reduceNamedSpellCostThisTurn' ||
          effect.action.kind === 'liarsPendulum'
          ? ctx.controller
          : targetPlayer,
        effect.nameConstraint,
      );

      switch (effect.action.kind) {
        case 'revealHandDiscardOneOrDraw': {
          const match =
            chosenName !== undefined
              ? playerOf(current.state, targetPlayer).hand.find(
                  (oid) => tryObject(current.state, oid)?.card.name === chosenName,
                )
              : undefined;
          if (match !== undefined) {
            return moveObject(current, match, 'graveyard');
          }
          return drawCards(current, ctx.controller, 1);
        }
        case 'revealHandDiscardAll': {
          if (chosenName === undefined) return current;
          const matches = playerOf(current.state, targetPlayer).hand.filter(
            (oid) => tryObject(current.state, oid)?.card.name === chosenName,
          );
          for (const oid of matches) {
            current = moveObject(current, oid, 'graveyard');
          }
          return current;
        }
        case 'banSpellsAndLandsUntilNextTurn': {
          if (chosenName === undefined) return current;
          const existing = current.state.cantCastCardNamesUntilNextTurn ?? [];
          return withState(current, {
            ...current.state,
            cantCastCardNamesUntilNextTurn: [
              ...existing,
              {
                cardName: chosenName,
                opponent: opponentOf(ctx.controller),
                untilTurnOf: ctx.controller,
                createdTurn: current.state.turn.number,
              },
            ],
          });
        }
        case 'tunnelVision': {
          const lib = [...playerOf(current.state, targetPlayer).library];
          const hitIndex =
            chosenName !== undefined
              ? lib.findIndex((oid) => tryObject(current.state, oid)?.card.name === chosenName)
              : -1;
          if (hitIndex === -1) return shuffleLibrary(current, targetPlayer);
          for (let i = 0; i < hitIndex; i += 1) {
            current = moveObject(current, lib[i]!, 'graveyard');
          }
          return current;
        }
        case 'spoilsOfTheVault': {
          const lib = [...playerOf(current.state, ctx.controller).library];
          const hitIndex =
            chosenName !== undefined
              ? lib.findIndex((oid) => tryObject(current.state, oid)?.card.name === chosenName)
              : -1;
          const exiled = hitIndex === -1 ? lib : lib.slice(0, hitIndex);
          for (const oid of exiled) {
            current = moveObject(current, oid, 'exile');
          }
          if (hitIndex >= 0) {
            current = moveObject(current, lib[hitIndex]!, 'hand');
          }
          return exiled.length > 0 ? loseLife(current, ctx.controller, exiled.length) : current;
        }
        case 'millCheckDraw': {
          const topOid = playerOf(current.state, targetPlayer).library[0];
          const topName = topOid !== undefined ? tryObject(current.state, topOid)?.card.name : undefined;
          current = millCards(current, targetPlayer, 1);
          if (chosenName !== undefined && topName === chosenName) {
            return drawCards(current, ctx.controller, effect.action.hitDraw);
          }
          return effect.action.missDraw > 0
            ? drawCards(current, ctx.controller, effect.action.missDraw)
            : current;
        }
        case 'revealTopPutNamedIntoHandExileRest': {
          const top = playerOf(current.state, ctx.controller).library.slice(0, effect.action.count);
          for (const oid of top) {
            const obj = tryObject(current.state, oid);
            if (chosenName !== undefined && obj?.card.name === chosenName) {
              current = moveObject(current, oid, 'hand');
            } else {
              current = moveObject(current, oid, 'exile');
            }
          }
          return current;
        }
        case 'revealTopOneIfNamedSacrificeDraw': {
          const topOid = playerOf(current.state, ctx.controller).library[0];
          if (
            chosenName !== undefined &&
            topOid !== undefined &&
            tryObject(current.state, topOid)?.card.name === chosenName
          ) {
            current = sacrificePermanent(current, ctx.sourceOid, ctx.controller);
            current = drawCards(current, ctx.controller, effect.action.drawCount);
          }
          return current;
        }
        case 'mindblaze': {
          const lib = playerOf(current.state, targetPlayer).library;
          const count =
            chosenName !== undefined
              ? lib.filter((oid) => tryObject(current.state, oid)?.card.name === chosenName).length
              : 0;
          if (count === 1) {
            current = applyDamage(current, [
              makeDamage(
                ctx.sourceOid,
                ctx.controller,
                { kind: 'player', player: targetPlayer },
                effect.action.damage,
              ),
            ]);
          }
          return shuffleLibrary(current, targetPlayer);
        }
        case 'reduceNamedSpellCostThisTurn':
          return current;
        case 'liarsPendulum': {
          if (chosenName === undefined) return current;
          const inHand = playerOf(current.state, ctx.controller).hand.some(
            (oid) => tryObject(current.state, oid)?.card.name === chosenName,
          );
          // Opponent guesses false deterministically when hand is hidden; if in hand, draw a card.
          return inHand ? drawCards(current, ctx.controller, 1) : current;
        }
      }
    },
  } satisfies EffectExecution<'chooseCardNameAction'>,

  copyTargetsWithHasteExileAtEndStep: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'copyTargetsWithHasteExileAtEndStep'>, ctx) => {
      const targetOids = getTargetPermanentOids(ctx);
      if (targetOids.length === 0) return ctx.trace;
      let current = ctx.trace;
      const countPerTarget = effect.countPerTarget ?? 1;
      const createdOids: ObjectId[] = [];
      for (const oid of targetOids) {
        const obj = tryObject(current.state, oid);
        if (obj?.zone !== 'battlefield') continue;
        let copied = copiableValuesOf(current.state, oid);
        if (effect.animateAs !== undefined && copied.kind === 'land') {
          copied = {
            ...copied,
            kind: 'creature',
            manaCost: { generic: 0, W: 0, U: 0, B: 0, R: 0, G: 0, C: 0, hasX: false },
            power: effect.animateAs.power,
            toughness: effect.animateAs.toughness,
            keywords: [...(effect.animateAs.keywords ?? [])],
            effects: [],
          } as unknown as Card;
        }
        for (let i = 0; i < countPerTarget; i += 1) {
          const eventStart = current.events.length;
          current = createCopiedToken(current, ctx.controller, copied);
          for (const ev of current.events.slice(eventStart)) {
            if (ev.type === 'tokenCreated') createdOids.push(ev.oid);
          }
        }
      }
      if (effect.haste === true && createdOids.length > 0) {
        current = grantKeywordsUntilEot(current, ctx.sourceOid, createdOids, ['haste']);
      }
      if (effect.exileAtEndStep === true && createdOids.length > 0) {
        const sourceCard = ctx.sourceCard ?? tryObject(current.state, ctx.sourceOid)?.card;
        current = scheduleTokenDeparture(
          current,
          {
            sourceOid: ctx.sourceOid,
            sourceCard,
            sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
            controller: ctx.controller,
          },
          { action: 'exile', when: 'nextEndStep' },
          createdOids,
        );
      }
      return current;
    },
  } satisfies EffectExecution<'copyTargetsWithHasteExileAtEndStep'>,

  targetsBecomeCopyOfChosenCreature: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'targetsBecomeCopyOfChosenCreature'>, ctx) => {
      const noun = effect.permanentType ?? 'creature';
      const targetOids = getTargetPermanentOids(ctx);
      let modelOid: ObjectId | undefined;
      let recipients: ObjectId[] = [];

      if (effect.copyMode === 'otherControlledBecomeCopyOfTarget') {
        modelOid = targetOids[0];
        if (modelOid === undefined) {
          modelOid = ctx.trace.state.battlefield.find(
            (oid) =>
              controllerOf(ctx.trace.state, oid) === ctx.controller &&
              hasCardType(ctx.trace.state, oid, noun),
          );
        }
        if (modelOid === undefined) return ctx.trace;
        recipients = ctx.trace.state.battlefield.filter(
          (oid) =>
            oid !== modelOid &&
            controllerOf(ctx.trace.state, oid) === ctx.controller &&
            hasCardType(ctx.trace.state, oid, noun),
        );
      } else if (effect.copyMode === 'allOtherCreaturesBecomeCopyOfTarget') {
        modelOid = targetOids[0];
        if (modelOid === undefined) return ctx.trace;
        recipients = ctx.trace.state.battlefield.filter(
          (oid) => oid !== modelOid && isCreatureObject(ctx.trace.state, oid),
        );
      } else {
        // Choose a creature on the battlefield (highest power, respecting nonlegendarySource)
        const candidates = ctx.trace.state.battlefield.filter((oid) => {
          if (!hasCardType(ctx.trace.state, oid, noun)) return false;
          if (
            effect.nonlegendarySource === true &&
            characteristicsOf(ctx.trace.state, oid).supertypes.includes('legendary')
          ) {
            return false;
          }
          return true;
        });
        candidates.sort((a, b) => powerOf(ctx.trace.state, b) - powerOf(ctx.trace.state, a));
        modelOid = candidates[0];
        recipients = [...targetOids].filter((oid) => tryObject(ctx.trace.state, oid)?.zone === 'battlefield');
      }

      if (modelOid === undefined || recipients.length === 0) return ctx.trace;
      let counter = ctx.trace.state.nextId;
      const added: CopyEffect[] = [];
      for (const oid of recipients) {
        counter += 1;
        added.push({
          id: continuousEffectId(counter),
          sourceOid: ctx.sourceOid,
          duration: 'endOfTurn',
          timestamp: counter,
          affects: onlyObject(oid),
          enabledWhile: null,
          kind: 'copy',
          layer: '1',
          copyOf: modelOid,
        });
      }
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: counter,
        continuous: [...ctx.trace.state.continuous, ...added],
      });
    },
  } satisfies EffectExecution<'targetsBecomeCopyOfChosenCreature'>,

  masterOfPredicamentsGuess: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'masterOfPredicamentsGuess'>, ctx) => {
      const hand = playerOf(ctx.trace.state, ctx.controller).hand;
      const castable = hand
        .map((oid) => tryObject(ctx.trace.state, oid))
        .filter((obj): obj is NonNullable<typeof obj> => obj !== undefined && obj.card.kind !== 'land');
      if (castable.length === 0) return ctx.trace;
      // Pick highest-MV card; opponent guesses via deterministic coin flip.
      castable.sort((a, b) => cardManaValue(b.card) - cardManaValue(a.card));
      const chosen = castable[0]!;
      const [guessRoll, nextRng] = nextBelow(ctx.trace.state.rng, 2);
      const guessedGreater = guessRoll === 1;
      const actualGreater = cardManaValue(chosen.card) > effect.threshold;
      let current = withState(ctx.trace, { ...ctx.trace.state, rng: nextRng });
      if (guessedGreater !== actualGreater) {
        // Put permanent directly onto battlefield if permanent, or mark playable free cast
        if (isPermanentCard(chosen.card)) {
          current = moveObject(current, chosen.oid, 'battlefield', { controller: ctx.controller });
        }
      }
      return current;
    },
  } satisfies EffectExecution<'masterOfPredicamentsGuess'>,

  arcbondRadiateDamage: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'arcbondRadiateDamage'>, ctx) => {
      if (effect.variant === 'preventTargetedSpellOrAbilityDamage' && ctx.target?.kind === 'permanent') {
        const existing = ctx.trace.state.turn.preventDamageFromCreaturesThisTurn ?? [];
        const obj = tryObject(ctx.trace.state, ctx.target.oid);
        if (obj === undefined) return ctx.trace;
        return withState(ctx.trace, {
          ...ctx.trace.state,
          turn: {
            ...ctx.trace.state.turn,
            preventDamageFromCreaturesThisTurn: [
              ...existing,
              { oid: obj.oid, incarnation: obj.incarnation ?? 0 },
            ],
          },
        });
      }
      return ctx.trace;
    },
  } satisfies EffectExecution<'arcbondRadiateDamage'>,

  chooseQualitySweep: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'chooseQualitySweep'>, ctx) => {
      let current = ctx.trace;
      const opp = opponentOf(ctx.controller);
      switch (effect.mode.kind) {
        case 'oddOrEvenExile':
        case 'oddOrEvenDestroyAndThreaten': {
          const allCreatures = current.state.battlefield.filter((oid) =>
            isCreatureObject(current.state, oid),
          );
          const oppEven = allCreatures.filter(
            (oid) =>
              controllerOf(current.state, oid) === opp &&
              cardManaValue(tryObject(current.state, oid)!.card) % 2 === 0,
          ).length;
          const oppOdd = allCreatures.filter(
            (oid) =>
              controllerOf(current.state, oid) === opp &&
              cardManaValue(tryObject(current.state, oid)!.card) % 2 === 1,
          ).length;
          const parity = oppEven >= oppOdd ? 0 : 1;
          const victims = allCreatures.filter(
            (oid) => cardManaValue(tryObject(current.state, oid)!.card) % 2 === parity,
          );
          if (effect.mode.kind === 'oddOrEvenExile') {
            for (const oid of victims) current = moveObject(current, oid, 'exile');
            return current;
          }
          current = destroyMany(current, victims);
          const survivors = current.state.battlefield.filter((oid) => isCreatureObject(current.state, oid));
          for (const oid of survivors) {
            current = gainControlUntilEot(current, ctx.sourceOid, ctx.controller, oid);
            current = untapObject(current, oid);
          }
          return grantKeywordsUntilEot(current, ctx.sourceOid, survivors, ['haste']);
        }
        case 'colorDamageX': {
          const x = ctx.x ?? 0;
          if (x <= 0) return current;
          const colors: readonly Color[] = ['W', 'U', 'B', 'R', 'G'];
          let bestColor: Color = 'W';
          let bestCount = -1;
          for (const c of colors) {
            const cnt = current.state.battlefield.filter(
              (oid) =>
                controllerOf(current.state, oid) === opp &&
                isCreatureObject(current.state, oid) &&
                characteristicsOf(current.state, oid).colors.includes(c),
            ).length;
            if (cnt > bestCount) {
              bestCount = cnt;
              bestColor = c;
            }
          }
          const targets = current.state.battlefield.filter(
            (oid) =>
              isCreatureObject(current.state, oid) &&
              characteristicsOf(current.state, oid).colors.includes(bestColor),
          );
          if (targets.length === 0) return current;
          return applyDamage(
            current,
            targets.map((oid) => makeDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid }, x)),
          );
        }
        case 'colorDamagePerControlledCreature': {
          const colors: readonly Color[] = ['W', 'U', 'B', 'R', 'G'];
          let bestColor: Color = 'W';
          let bestScore = -Infinity;
          for (const c of colors) {
            const oppCnt = current.state.battlefield.filter(
              (oid) =>
                controllerOf(current.state, oid) === opp &&
                isCreatureObject(current.state, oid) &&
                characteristicsOf(current.state, oid).colors.includes(c),
            ).length;
            const myCnt = current.state.battlefield.filter(
              (oid) =>
                controllerOf(current.state, oid) === ctx.controller &&
                isCreatureObject(current.state, oid) &&
                characteristicsOf(current.state, oid).colors.includes(c),
            ).length;
            if (oppCnt - myCnt > bestScore) {
              bestScore = oppCnt - myCnt;
              bestColor = c;
            }
          }
          const items = apnapOrder(current.state).flatMap((p) => {
            const cnt = current.state.battlefield.filter(
              (oid) =>
                controllerOf(current.state, oid) === p &&
                isCreatureObject(current.state, oid) &&
                characteristicsOf(current.state, oid).colors.includes(bestColor),
            ).length;
            return cnt > 0
              ? [makeDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player: p }, cnt)]
              : [];
          });
          return items.length > 0 ? applyDamage(current, items) : current;
        }
        case 'colorRevealHandDiscardAll': {
          const tp = ctx.target?.kind === 'player' ? ctx.target.player : opp;
          const hand = playerOf(current.state, tp).hand;
          const colors: readonly Color[] = ['W', 'U', 'B', 'R', 'G'];
          let bestColor: Color = 'W';
          let bestCount = -1;
          for (const c of colors) {
            const cnt = hand.filter(
              (oid) => tryObject(current.state, oid)?.card.colors.includes(c) === true,
            ).length;
            if (cnt > bestCount) {
              bestCount = cnt;
              bestColor = c;
            }
          }
          for (const oid of [...hand]) {
            if (tryObject(current.state, oid)?.card.colors.includes(bestColor) === true) {
              current = moveObject(current, oid, 'graveyard');
            }
          }
          return current;
        }
        case 'colorProtectionXTargets':
        case 'colorBlockDestroyTrigger':
        case 'creatureTypeSetAllUntilEot':
        case 'creatureTypeSetTargetUntilEot':
          return current;
        case 'numberDestroyMinPower': {
          const oppCreatures = current.state.battlefield.filter(
            (oid) => controllerOf(current.state, oid) === opp && isCreatureObject(current.state, oid),
          );
          const minOppP = oppCreatures.reduce(
            (m, oid) => Math.min(m, powerOf(current.state, oid)),
            effect.mode.max,
          );
          const chosen = Math.max(effect.mode.min, Math.min(effect.mode.max, minOppP));
          const victims = current.state.battlefield.filter(
            (oid) => isCreatureObject(current.state, oid) && powerOf(current.state, oid) >= chosen,
          );
          return destroyMany(current, victims);
        }
        case 'numberEachPlayerSacrifices': {
          const oppCount = current.state.battlefield.filter(
            (oid) => controllerOf(current.state, oid) === opp && isCreatureObject(current.state, oid),
          ).length;
          const chosen = Math.max(effect.mode.min, Math.min(effect.mode.max, oppCount));
          for (const p of apnapOrder(current.state)) {
            const theirs = current.state.battlefield.filter(
              (oid) => controllerOf(current.state, oid) === p && isCreatureObject(current.state, oid),
            );
            for (const oid of theirs.slice(0, chosen)) {
              current = sacrificePermanent(current, oid, p);
            }
          }
          return current;
        }
        case 'numberVoidDestroyAndDiscard': {
          const tp = ctx.target?.kind === 'player' ? ctx.target.player : opp;
          const oppPerms = current.state.battlefield.filter(
            (oid) =>
              controllerOf(current.state, oid) === opp &&
              (isCreatureObject(current.state, oid) || hasCardType(current.state, oid, 'artifact')),
          );
          const chosenMv =
            oppPerms[0] !== undefined ? cardManaValue(tryObject(current.state, oppPerms[0])!.card) : 2;
          const victims = current.state.battlefield.filter((oid) => {
            const obj = tryObject(current.state, oid);
            return (
              obj !== undefined &&
              (isCreatureObject(current.state, oid) || hasCardType(current.state, oid, 'artifact')) &&
              cardManaValue(obj.card) === chosenMv
            );
          });
          current = destroyMany(current, victims);
          for (const oid of [...playerOf(current.state, tp).hand]) {
            const obj = tryObject(current.state, oid);
            if (obj !== undefined && obj.card.kind !== 'land' && cardManaValue(obj.card) === chosenMv) {
              current = moveObject(current, oid, 'graveyard');
            }
          }
          return current;
        }
        case 'numberDamageTarget': {
          if (ctx.target?.kind !== 'permanent') return current;
          return applyDamage(current, [
            makeDamage(
              ctx.sourceOid,
              ctx.controller,
              { kind: 'permanent', oid: ctx.target.oid },
              effect.mode.max,
            ),
          ]);
        }
        case 'creatureTypeShuffleGraveyardIntoLibrary': {
          const gy = [...playerOf(current.state, ctx.controller).graveyard];
          const firstCreature = gy.find((oid) => tryObject(current.state, oid)?.card.kind === 'creature');
          const sub =
            firstCreature !== undefined
              ? tryObject(current.state, firstCreature)?.card.subtypes?.[0]
              : undefined;
          if (sub !== undefined) {
            for (const oid of gy) {
              const obj = tryObject(current.state, oid);
              if (obj?.card.kind === 'creature' && obj.card.subtypes?.includes(sub) === true) {
                current = putOnLibrary(current, oid, 'top');
              }
            }
          }
          return shuffleLibrary(current, ctx.controller);
        }
        case 'creatureTypeGrantHexproofIndestructible': {
          const mine = current.state.battlefield.filter(
            (oid) => oid !== ctx.sourceOid && controllerOf(current.state, oid) === ctx.controller,
          );
          const sub = mine.flatMap((oid) => characteristicsOf(current.state, oid).subtypes)[0];
          if (sub === undefined) return current;
          const matching = mine.filter((oid) => characteristicsOf(current.state, oid).subtypes.includes(sub));
          return grantKeywordsUntilEot(
            current,
            ctx.sourceOid,
            matching,
            [],
            [{ kind: 'hexproof' }, { kind: 'indestructible' }],
          );
        }
        case 'landOrNonlandRevealToHand': {
          const lib = [...playerOf(current.state, ctx.controller).library];
          if (lib.length === 0) return current;
          const myLands = current.state.battlefield.filter(
            (oid) =>
              controllerOf(current.state, oid) === ctx.controller && hasCardType(current.state, oid, 'land'),
          ).length;
          const wantLand = myLands < 3;
          const hitIndex = lib.findIndex((oid) => {
            const obj = tryObject(current.state, oid);
            return obj !== undefined && (wantLand ? obj.card.kind === 'land' : obj.card.kind !== 'land');
          });
          if (hitIndex === -1) return shuffleLibrary(current, ctx.controller);
          const rest = lib.slice(0, hitIndex);
          current = moveObject(current, lib[hitIndex]!, 'hand');
          for (const oid of rest) {
            current = putOnLibrary(current, oid, 'bottom');
          }
          return current;
        }
        case 'cardTypeRevealHandCreateTokens':
        case 'cardTypeRevealHandDealDamage': {
          const tp = ctx.target?.kind === 'player' ? ctx.target.player : opp;
          const hand = playerOf(current.state, tp).hand;
          const counts = new Map<string, number>();
          for (const oid of hand) {
            const obj = tryObject(current.state, oid);
            if (obj === undefined) continue;
            counts.set(obj.card.kind, (counts.get(obj.card.kind) ?? 0) + 1);
          }
          const bestCount = Math.max(0, ...counts.values());
          if (bestCount === 0) return current;
          if (effect.mode.kind === 'cardTypeRevealHandCreateTokens') {
            for (let i = 0; i < bestCount * effect.mode.tokensPerCard; i += 1) {
              current = createToken(current, ctx.controller, SAPROLING_1_1);
            }
            return current;
          }
          return applyDamage(current, [
            makeDamage(
              ctx.sourceOid,
              ctx.controller,
              { kind: 'player', player: tp },
              bestCount * effect.mode.damagePerCard,
            ),
          ]);
        }
        case 'cardTypeRevealTopToHandRestGraveyard': {
          const top = playerOf(current.state, ctx.controller).library.slice(0, effect.mode.count);
          for (const oid of top) {
            const obj = tryObject(current.state, oid);
            if (obj?.card.kind === 'creature') {
              current = moveObject(current, oid, 'hand');
            } else {
              current = moveObject(current, oid, 'graveyard');
            }
          }
          return current;
        }
      }
    },
  } satisfies EffectExecution<'chooseQualitySweep'>,

  chooseTargetAction: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'chooseTargetAction'>, ctx) => {
      let current = ctx.trace;
      const opp = opponentOf(ctx.controller);
      const act = effect.action;
      switch (act.kind) {
        case 'blastOfGenius': {
          current = drawCards(current, ctx.controller, act.drawCount);
          const hand = playerOf(current.state, ctx.controller).hand;
          const discardOid = hand.reduce<ObjectId | undefined>((best, oid) => {
            if (best === undefined) return oid;
            const mvA = cardManaValue(tryObject(current.state, oid)!.card);
            const mvB = cardManaValue(tryObject(current.state, best)!.card);
            return mvA > mvB ? oid : best;
          }, undefined);
          if (discardOid === undefined) return current;
          const mv = cardManaValue(tryObject(current.state, discardOid)!.card);
          current = moveObject(current, discardOid, 'graveyard');
          if (mv > 0 && ctx.target !== null) {
            const recipient =
              ctx.target.kind === 'player'
                ? ({ kind: 'player', player: ctx.target.player } as const)
                : ctx.target.kind === 'permanent'
                  ? ({ kind: 'permanent', oid: ctx.target.oid } as const)
                  : undefined;
            if (recipient !== undefined) {
              current = applyDamage(current, [makeDamage(ctx.sourceOid, ctx.controller, recipient, mv)]);
            }
          }
          return current;
        }
        case 'drawDifferenceIfOpponentHasMoreCards': {
          const diff =
            playerOf(current.state, opp).hand.length - playerOf(current.state, ctx.controller).hand.length;
          return diff > 0 ? drawCards(current, ctx.controller, diff) : current;
        }
        case 'grantPersistUntilEndOfTurn':
          return current;
        case 'multikickerTargetsX': {
          const x = ctx.x ?? 0;
          if (x <= 0) return current;
          const targets = ctx.multiTarget ?? (ctx.target !== null ? [ctx.target] : []);
          if (act.payload === 'damage') {
            const items = targets.flatMap((t) =>
              t.kind === 'player'
                ? [makeDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player: t.player }, x)]
                : t.kind === 'permanent'
                  ? [makeDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid: t.oid }, x)]
                  : [],
            );
            return items.length > 0 ? applyDamage(current, items) : current;
          }
          for (const t of targets) {
            if (t.kind === 'permanent') {
              current = placeCounters(current, t.oid, 'plusOnePlusOne', x);
            }
          }
          return current;
        }
        case 'conditionalFight': {
          const oids = getTargetPermanentOids(ctx);
          const mine =
            oids[0] ??
            current.state.battlefield.find(
              (oid) =>
                controllerOf(current.state, oid) === ctx.controller && isCreatureObject(current.state, oid),
            );
          const theirs =
            oids[1] ??
            current.state.battlefield.find(
              (oid) =>
                controllerOf(current.state, oid) !== ctx.controller && isCreatureObject(current.state, oid),
            );
          if (mine === undefined || theirs === undefined) return current;
          if (act.variant === 'blizzardBrawl') {
            const snowCount = current.state.battlefield.filter(
              (oid) =>
                controllerOf(current.state, oid) === ctx.controller &&
                characteristicsOf(current.state, oid).supertypes.includes('snow'),
            ).length;
            if (snowCount >= 3) {
              current = grantPtUntilEot(current, ctx.sourceOid, [mine], 1, 0);
              current = grantKeywordsUntilEot(
                current,
                ctx.sourceOid,
                [mine],
                [],
                [{ kind: 'indestructible' }],
              );
            }
          } else if (act.variant === 'tailSwipe') {
            if (current.state.turn.active === ctx.controller) {
              current = grantPtUntilEot(current, ctx.sourceOid, [mine], 1, 1);
            }
          } else if (act.variant === 'malametBattleGlyph') {
            if (tryObject(current.state, mine)?.enteredTurn === current.state.turn.number) {
              current = placeCounters(current, mine, 'plusOnePlusOne', 1);
            }
          } else if (act.variant === 'joust') {
            if (characteristicsOf(current.state, mine).subtypes.includes('Knight')) {
              current = grantPtUntilEot(current, ctx.sourceOid, [mine], 2, 1);
            }
          } else if (act.variant === 'hogMonkeyRampage') {
            if (powerOf(current.state, mine) >= 4) {
              current = placeCounters(current, mine, 'plusOnePlusOne', 1);
            }
          } else if (act.variant === 'grimContest') {
            const tA = toughnessOf(current.state, mine);
            const tB = toughnessOf(current.state, theirs);
            const items = [
              ...(tA > 0 ? [makeDamage(mine, ctx.controller, { kind: 'permanent', oid: theirs }, tA)] : []),
              ...(tB > 0
                ? [
                    makeDamage(
                      theirs,
                      controllerOf(current.state, theirs),
                      { kind: 'permanent', oid: mine },
                      tB,
                    ),
                  ]
                : []),
            ];
            return items.length > 0 ? applyDamage(current, items) : current;
          } else if (act.variant === 'beastieBeatdown') {
            const p = powerOf(current.state, mine);
            return p > 0
              ? applyDamage(current, [
                  makeDamage(mine, ctx.controller, { kind: 'permanent', oid: theirs }, p),
                ])
              : current;
          }
          return fightTwoCreatures(current, mine, theirs);
        }
        case 'bounceTwoDifferentControllers': {
          for (const oid of getTargetPermanentOids(ctx)) {
            if (tryObject(current.state, oid)?.zone === 'battlefield') {
              current = moveObject(current, oid, 'hand');
            }
          }
          return current;
        }
        case 'sameControllerTwoCreatures': {
          const oids = getTargetPermanentOids(ctx);
          const first = oids[0];
          const second = oids[1];
          if (first === undefined) return current;
          const ctrl = controllerOf(current.state, first);
          if (act.variant === 'sacrificeOne') {
            return sacrificePermanent(current, first, ctrl);
          }
          if (act.variant === 'sacrificeOneBounceOther') {
            current = sacrificePermanent(current, first, ctrl);
            if (second !== undefined && tryObject(current.state, second)?.zone === 'battlefield') {
              current = moveObject(current, second, 'hand');
            }
            return current;
          }
          return applyDamage(current, [
            makeDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid: first }, 5),
          ]);
        }
        case 'splitTheParty': {
          const tp = ctx.target?.kind === 'player' ? ctx.target.player : opp;
          const theirs = current.state.battlefield.filter(
            (oid) => controllerOf(current.state, oid) === tp && isCreatureObject(current.state, oid),
          );
          const count = Math.ceil(theirs.length / 2);
          for (const oid of theirs.slice(0, count)) {
            current = moveObject(current, oid, 'hand');
          }
          return current;
        }
        case 'surviveOneDestroyRest': {
          if (act.variant === 'fortunateFew') {
            const nonlands = current.state.battlefield.filter(
              (oid) => !hasCardType(current.state, oid, 'land'),
            );
            const keepOpp = nonlands.find((oid) => controllerOf(current.state, oid) === opp);
            const keepMine = nonlands.find((oid) => controllerOf(current.state, oid) === ctx.controller);
            const keep = new Set([keepOpp, keepMine].filter((x): x is ObjectId => x !== undefined));
            return destroyMany(
              current,
              nonlands.filter((oid) => !keep.has(oid)),
            );
          }
          const creatures = current.state.battlefield.filter((oid) => isCreatureObject(current.state, oid));
          if (creatures.length === 0) return current;
          const [idx, nextRng] = nextBelow(current.state.rng, creatures.length);
          current = withState(current, { ...current.state, rng: nextRng });
          const survivor = creatures[idx]!;
          if (act.variant === 'niptonLottery') {
            current = gainControlUntilEot(current, ctx.sourceOid, ctx.controller, survivor);
            current = untapObject(current, survivor);
            current = grantKeywordsUntilEot(current, ctx.sourceOid, [survivor], ['haste']);
          }
          return destroyMany(
            current,
            creatures.filter((oid) => oid !== survivor),
          );
        }
        case 'destroyLessPowerThanTarget': {
          if (ctx.target?.kind !== 'permanent') return current;
          const p = powerOf(current.state, ctx.target.oid);
          const victims = current.state.battlefield.filter(
            (oid) => isCreatureObject(current.state, oid) && powerOf(current.state, oid) < p,
          );
          return destroyMany(current, victims);
        }
        case 'destroyEqualToughnessTargets': {
          return destroyMany(current, getTargetPermanentOids(ctx));
        }
        case 'destroyOneOfTargetsAtRandom': {
          const oids = getTargetPermanentOids(ctx).filter(
            (oid) => tryObject(current.state, oid)?.zone === 'battlefield',
          );
          if (oids.length === 0) return current;
          const [idx, nextRng] = nextBelow(current.state.rng, oids.length);
          current = withState(current, { ...current.state, rng: nextRng });
          return destroyPermanent(current, oids[idx]!, 'destroyEffect');
        }
        case 'delayedDeathReturn':
          return current;
        case 'putOnTopOrBottomOfLibrary': {
          if (ctx.target?.kind === 'permanent') {
            current = putOnLibrary(current, ctx.target.oid, 'top');
            if ((act.topDamage ?? 0) > 0) {
              const owner = tryObject(current.state, ctx.target.oid)?.owner ?? opp;
              current = applyDamage(current, [
                makeDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player: owner }, act.topDamage!),
              ]);
            }
          } else if (ctx.target?.kind === 'spell') {
            const spellOid = ctx.target.oid;
            const entry = current.state.stack.find((s) => s.oid === spellOid);
            if (entry !== undefined) {
              current = withState(current, {
                ...current.state,
                stack: current.state.stack.filter((s) => s.oid !== entry.oid),
              });
              current = putOnLibrary(current, entry.oid, 'top');
            }
          }
          return current;
        }
        case 'energyPayTarget': {
          const curEnergy = (playerOf(current.state, ctx.controller).energy ?? 0) + act.energyGain;
          current = withState(
            current,
            updatePlayer(current.state, ctx.controller, (seat) => ({ ...seat, energy: curEnergy })),
          );
          if (act.effect === 'damagePermanent' && ctx.target?.kind === 'permanent') {
            const spend = Math.min(curEnergy, Math.max(1, toughnessOf(current.state, ctx.target.oid)));
            current = withState(
              current,
              updatePlayer(current.state, ctx.controller, (seat) => ({
                ...seat,
                energy: (seat.energy ?? 0) - spend,
              })),
            );
            return applyDamage(current, [
              makeDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid: ctx.target.oid }, spend),
            ]);
          }
          if (act.effect === 'counterUnlessPayPerEnergy' && ctx.target?.kind === 'spell') {
            current = withState(
              current,
              updatePlayer(current.state, ctx.controller, (seat) => ({ ...seat, energy: 0 })),
            );
            return counterStackEntry(current, ctx.target.oid, ctx.sourceOid);
          }
          if (act.effect === 'reanimateExactMv' && ctx.target?.kind === 'permanent') {
            const obj = tryObject(current.state, ctx.target.oid);
            if (obj?.zone === 'graveyard') {
              const mv = cardManaValue(obj.card);
              if (curEnergy >= mv) {
                current = withState(
                  current,
                  updatePlayer(current.state, ctx.controller, (seat) => ({
                    ...seat,
                    energy: (seat.energy ?? 0) - mv,
                  })),
                );
                current = moveObject(current, obj.oid, 'battlefield', { controller: ctx.controller });
              }
            }
          }
          return current;
        }
        case 'millThenTargetPayoff': {
          const beforeGy = new Set(playerOf(current.state, ctx.controller).graveyard);
          current = millCards(current, ctx.controller, act.millCount);
          const afterGy = playerOf(current.state, ctx.controller).graveyard;
          if (act.payoff === 'plusOnePerCreatureInGraveyard' && ctx.target?.kind === 'permanent') {
            const cnt = afterGy.filter(
              (oid) => tryObject(current.state, oid)?.card.kind === 'creature',
            ).length;
            return cnt > 0 ? placeCounters(current, ctx.target.oid, 'plusOnePlusOne', cnt) : current;
          }
          if (act.payoff === 'plusOnePerCreatureMilled' && ctx.target?.kind === 'permanent') {
            const cnt = afterGy.filter(
              (oid) => !beforeGy.has(oid) && tryObject(current.state, oid)?.card.kind === 'creature',
            ).length;
            return cnt > 0 ? placeCounters(current, ctx.target.oid, 'plusOnePlusOne', cnt) : current;
          }
          if (act.payoff === 'destroyIfMvAtMostGraveyard' && ctx.target?.kind === 'permanent') {
            const obj = tryObject(current.state, ctx.target.oid);
            if (obj?.zone === 'battlefield' && cardManaValue(obj.card) <= afterGy.length) {
              return destroyPermanent(current, obj.oid, 'destroyEffect');
            }
            return current;
          }
          if (act.payoff === 'surveilCounterUnlessPayGraveyard' && ctx.target?.kind === 'spell') {
            return counterStackEntry(current, ctx.target.oid, ctx.sourceOid);
          }
          return current;
        }
        case 'revealTopDamageOrPump': {
          if (ctx.target?.kind !== 'permanent') return current;
          const lib = [...playerOf(current.state, ctx.controller).library];
          if (lib.length === 0) return current;
          if (act.variant === 'judgeUnworthy') {
            const mv = cardManaValue(tryObject(current.state, lib[0]!)!.card);
            return mv > 0
              ? applyDamage(current, [
                  makeDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid: ctx.target.oid }, mv),
                ])
              : current;
          }
          const idx = lib.findIndex((oid) => tryObject(current.state, oid)?.card.kind !== 'land');
          const revealed = idx === -1 ? lib : lib.slice(0, idx + 1);
          const mv = idx >= 0 ? cardManaValue(tryObject(current.state, lib[idx]!)!.card) : 0;
          for (const oid of revealed) {
            current = putOnLibrary(current, oid, 'bottom');
          }
          return mv > 0 ? grantPtUntilEot(current, ctx.sourceOid, [ctx.target.oid], mv, -mv) : current;
        }
        case 'returnGraveyardPutThisTurn': {
          for (const oid of getTargetPermanentOids(ctx)) {
            const obj = tryObject(current.state, oid);
            if (obj?.zone !== 'graveyard') continue;
            if (act.destination === 'hand') {
              current = moveObject(current, oid, 'hand');
            } else {
              current = moveObject(current, oid, 'battlefield', {
                controller: obj.owner,
                tapped: act.destination === 'battlefieldTapped',
              });
            }
          }
          return current;
        }
        case 'cosmicRebirth': {
          if (ctx.target?.kind === 'permanent') {
            const obj = tryObject(current.state, ctx.target.oid);
            if (obj?.zone === 'graveyard') {
              if (cardManaValue(obj.card) <= act.maxMvForBattlefield && isPermanentCard(obj.card)) {
                current = moveObject(current, obj.oid, 'battlefield', { controller: ctx.controller });
              } else {
                current = moveObject(current, obj.oid, 'hand');
              }
            }
          }
          return current;
        }
        case 'commandTheDreadhorde': {
          const oids = getTargetPermanentOids(ctx);
          let totalMv = 0;
          for (const oid of oids) {
            const obj = tryObject(current.state, oid);
            if (obj?.zone === 'graveyard') totalMv += cardManaValue(obj.card);
          }
          if (totalMv > 0) {
            current = applyDamage(current, [
              makeDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player: ctx.controller }, totalMv),
            ]);
          }
          for (const oid of oids) {
            const obj = tryObject(current.state, oid);
            if (obj?.zone === 'graveyard' && isPermanentCard(obj.card)) {
              current = moveObject(current, oid, 'battlefield', { controller: ctx.controller });
            }
          }
          return current;
        }
        case 'offeringPair': {
          const x = ctx.x ?? 0;
          if (act.variant === 'sylvan') {
            const treefolk: TokenSpec = {
              name: 'Treefolk',
              power: x,
              toughness: x,
              colors: ['G'],
              subtypes: ['Treefolk'],
              keywords: [],
            };
            const elf: TokenSpec = {
              name: 'Elf Warrior',
              power: 1,
              toughness: 1,
              colors: ['G'],
              subtypes: ['Elf', 'Warrior'],
              keywords: [],
            };
            for (const p of [ctx.controller, opp] as const) {
              current = createToken(current, p, treefolk);
              for (let i = 0; i < x; i += 1) current = createToken(current, p, elf);
            }
            return current;
          }
          if (act.variant === 'benevolent') {
            for (const p of [ctx.controller, opp] as const) {
              for (let i = 0; i < 3; i += 1) current = createToken(current, p, SPIRIT_1_1_FLYING);
            }
            for (const p of [ctx.controller, opp] as const) {
              const cnt = current.state.battlefield.filter(
                (oid) => controllerOf(current.state, oid) === p && isCreatureObject(current.state, oid),
              ).length;
              if (cnt > 0) current = gainLife(current, p, cnt * 2, false);
            }
            return current;
          }
          if (act.variant === 'infernal') {
            for (const p of [ctx.controller, opp] as const) {
              const c = current.state.battlefield.find(
                (oid) => controllerOf(current.state, oid) === p && isCreatureObject(current.state, oid),
              );
              if (c !== undefined) {
                current = sacrificePermanent(current, c, p);
                current = drawCards(current, p, 2);
              }
            }
            for (const p of [ctx.controller, opp] as const) {
              const gyC = playerOf(current.state, p).graveyard.find(
                (oid) => tryObject(current.state, oid)?.card.kind === 'creature',
              );
              if (gyC !== undefined) current = moveObject(current, gyC, 'battlefield', { controller: p });
            }
            return current;
          }
          // intellectual
          current = drawCards(current, ctx.controller, 3);
          current = drawCards(current, opp, 3);
          for (const oid of current.state.battlefield) {
            if (!hasCardType(current.state, oid, 'land')) {
              current = untapObject(current, oid);
            }
          }
          return current;
        }
        case 'choosePlayerAddMana': {
          const color: ManaColor = 'G';
          return addManaToPool(current, ctx.controller, ctx.sourceOid, color, act.amount);
        }
        case 'turnabout': {
          const tp = ctx.target?.kind === 'player' ? ctx.target.player : opp;
          const tapAll = tp !== ctx.controller;
          for (const oid of current.state.battlefield) {
            if (controllerOf(current.state, oid) === tp && hasCardType(current.state, oid, 'land')) {
              current = tapAll ? tapObject(current, oid) : untapObject(current, oid);
            }
          }
          return current;
        }
        case 'tribalPackDealsPowerDamage': {
          if (ctx.target?.kind !== 'permanent') return current;
          const victimOid = ctx.target.oid;
          const pack = current.state.battlefield.filter(
            (oid) =>
              controllerOf(current.state, oid) === ctx.controller &&
              isCreatureObject(current.state, oid) &&
              act.subtypes.some((s) => characteristicsOf(current.state, oid).subtypes.includes(s)),
          );
          const items = pack.flatMap((oid) => {
            const p = powerOf(current.state, oid);
            return p > 0 ? [makeDamage(oid, ctx.controller, { kind: 'permanent', oid: victimOid }, p)] : [];
          });
          return items.length > 0 ? applyDamage(current, items) : current;
        }
        case 'createTokensEqualToTargetControlledCount': {
          const raw = ctx.multiTarget ?? (ctx.target !== null ? [ctx.target] : []);
          const players = raw.flatMap((t) => (t.kind === 'player' ? [t.player] : []));
          const list = players.length > 0 ? players : [opp];
          let count = 0;
          for (const p of list) {
            count += current.state.battlefield.filter(
              (oid) =>
                controllerOf(current.state, oid) === p && hasCardType(current.state, oid, act.countKind),
            ).length;
          }
          const spec: TokenSpec = {
            name: act.tokenSubtypes.join(' '),
            power: act.tokenPower,
            toughness: act.tokenToughness,
            colors: [act.tokenColor],
            subtypes: [...act.tokenSubtypes],
            keywords: [],
          };
          for (let i = 0; i < count; i += 1) {
            current = createToken(current, ctx.controller, spec);
          }
          return current;
        }
        case 'willowduskCounters': {
          if (ctx.target?.kind !== 'permanent') return current;
          const gained = current.state.turn.lifeGainedThisTurn?.[ctx.controller] ?? 0;
          const lost = current.state.turn.lifeLostThisTurn[ctx.controller] ?? 0;
          const n = Math.max(gained, lost);
          return n > 0 ? placeCounters(current, ctx.target.oid, 'plusOnePlusOne', n) : current;
        }
        case 'schemingSymmetry': {
          for (const p of [ctx.controller, opp] as const) {
            current = shuffleLibrary(current, p);
          }
          return current;
        }
        case 'hauntTheNetwork': {
          const tp = ctx.target?.kind === 'player' ? ctx.target.player : opp;
          current = createToken(current, ctx.controller, THOPTER_1_1);
          current = createToken(current, ctx.controller, THOPTER_1_1);
          const artCount = current.state.battlefield.filter(
            (oid) =>
              controllerOf(current.state, oid) === ctx.controller &&
              hasCardType(current.state, oid, 'artifact'),
          ).length;
          if (artCount > 0) {
            current = loseLife(current, tp, artCount);
            current = gainLife(current, ctx.controller, artCount, false);
          }
          return current;
        }
        case 'fallOfKroog': {
          const tp = ctx.target?.kind === 'player' ? ctx.target.player : opp;
          const land = current.state.battlefield.find(
            (oid) => controllerOf(current.state, oid) === tp && hasCardType(current.state, oid, 'land'),
          );
          if (land !== undefined) current = destroyPermanent(current, land, 'destroyEffect');
          const oppCreatures = current.state.battlefield.filter(
            (oid) => controllerOf(current.state, oid) === tp && isCreatureObject(current.state, oid),
          );
          const items = [
            makeDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player: tp }, 3),
            ...oppCreatures.map((oid) =>
              makeDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid }, 1),
            ),
          ];
          return applyDamage(current, items);
        }
        case 'riftsweeper': {
          if (ctx.target?.kind !== 'permanent') return current;
          const obj = tryObject(current.state, ctx.target.oid);
          if (obj?.zone !== 'exile') return current;
          current = putOnLibrary(current, obj.oid, 'top');
          return shuffleLibrary(current, obj.owner);
        }
        case 'livingLibrary': {
          if (ctx.target?.kind !== 'permanent') return current;
          const obj = tryObject(current.state, ctx.target.oid);
          if (obj?.zone !== 'battlefield') return current;
          current = putOnLibrary(current, obj.oid, 'top');
          return shuffleLibrary(current, obj.owner);
        }
        case 'expelTheUnworthy': {
          if (ctx.target?.kind !== 'permanent') return current;
          const obj = tryObject(current.state, ctx.target.oid);
          if (obj?.zone !== 'battlefield') return current;
          const mv = cardManaValue(obj.card);
          const ctrl = controllerOf(current.state, obj.oid);
          current = moveObject(current, obj.oid, 'exile');
          return mv > 0 ? gainLife(current, ctrl, mv, false) : current;
        }
        case 'eaglesBounceAndDelayedTokens': {
          for (const oid of getTargetPermanentOids(ctx)) {
            if (tryObject(current.state, oid)?.zone === 'battlefield') {
              current = moveObject(current, oid, 'hand');
            }
          }
          return current;
        }
        case 'tapAndConditionalStunOrFreeze': {
          if (ctx.target?.kind !== 'permanent') return current;
          current = tapObject(current, ctx.target.oid);
          return current;
        }
        case 'thoughtStalkerDiscard': {
          const tp = ctx.target?.kind === 'player' ? ctx.target.player : opp;
          const hand = playerOf(current.state, tp).hand;
          if (hand.length === 0) return current;
          const lostLife = (current.state.turn.lifeLostThisTurn[tp] ?? 0) > 0;
          const pick = lostLife
            ? (hand.find((oid) => tryObject(current.state, oid)?.card.kind !== 'land') ?? hand[0]!)
            : hand[0]!;
          return moveObject(current, pick, 'graveyard');
        }
        case 'reptilianRecruiterSteal': {
          if (ctx.target?.kind !== 'permanent') return current;
          const oid = ctx.target.oid;
          const hasLizard = current.state.battlefield.some(
            (other) =>
              other !== ctx.sourceOid &&
              controllerOf(current.state, other) === ctx.controller &&
              characteristicsOf(current.state, other).subtypes.includes('Lizard'),
          );
          if (powerOf(current.state, oid) <= 2 || hasLizard) {
            current = gainControlUntilEot(current, ctx.sourceOid, ctx.controller, oid);
            current = untapObject(current, oid);
            current = grantKeywordsUntilEot(current, ctx.sourceOid, [oid], ['haste']);
          }
          return current;
        }
        case 'glamerGifterSetPt':
          return current;
        case 'showstoppingSurprise': {
          if (ctx.target?.kind !== 'permanent') return current;
          const oid = ctx.target.oid;
          const p = powerOf(current.state, oid);
          if (p <= 0) return current;
          const others = current.state.battlefield.filter(
            (other) => other !== oid && isCreatureObject(current.state, other),
          );
          return others.length > 0
            ? applyDamage(
                current,
                others.map((other) => makeDamage(oid, ctx.controller, { kind: 'permanent', oid: other }, p)),
              )
            : current;
        }
        case 'sewersOfEstark':
          return current;
        case 'boreasCharger': {
          const myLands = current.state.battlefield.filter(
            (oid) =>
              controllerOf(current.state, oid) === ctx.controller && hasCardType(current.state, oid, 'land'),
          ).length;
          const oppLands = current.state.battlefield.filter(
            (oid) => controllerOf(current.state, oid) === opp && hasCardType(current.state, oid, 'land'),
          ).length;
          const diff = oppLands - myLands;
          if (diff <= 0) return current;
          const plains = playerOf(current.state, ctx.controller)
            .library.filter(
              (oid) => tryObject(current.state, oid)?.card.subtypes?.includes('Plains') === true,
            )
            .slice(0, diff);
          if (plains[0] !== undefined) {
            current = moveObject(current, plains[0], 'battlefield', {
              controller: ctx.controller,
              tapped: true,
            });
          }
          for (const oid of plains.slice(1)) {
            current = moveObject(current, oid, 'hand');
          }
          return shuffleLibrary(current, ctx.controller);
        }
        case 'elsewhereFlask':
        case 'putShieldCounter':
        case 'goadTargetCreature':
          return current;
        case 'putLandFromHandOntoBattlefieldTapped': {
          const land = playerOf(current.state, ctx.controller).hand.find(
            (oid) => tryObject(current.state, oid)?.card.kind === 'land',
          );
          return land !== undefined
            ? moveObject(current, land, 'battlefield', { controller: ctx.controller, tapped: true })
            : current;
        }
        case 'moveAllCountersBetweenTwoTargets':
        case 'removeAllCountersDrawForEach':
          return current;
        case 'wheelMayDiscardDrawFive': {
          for (const p of apnapOrder(current.state)) {
            for (const oid of [...playerOf(current.state, p).hand]) {
              current = moveObject(current, oid, 'graveyard');
            }
            current = drawCards(current, p, 5);
          }
          return current;
        }
        case 'grantFlashbackToGraveyardInstantsSorceries':
          return current;
        case 'opponentChoosesCreatureYouGainControl': {
          const oppC = current.state.battlefield.find(
            (oid) => controllerOf(current.state, oid) === opp && isCreatureObject(current.state, oid),
          );
          return oppC !== undefined
            ? gainControlUntilEot(current, ctx.sourceOid, ctx.controller, oppC)
            : current;
        }
        case 'doubleCountersOnTargetOrSelf':
          return current;
        case 'returnPermanentCardFromGraveyardToHandOrTop': {
          if (ctx.target?.kind !== 'permanent') return current;
          const obj = tryObject(current.state, ctx.target.oid);
          if (obj?.zone !== 'graveyard') return current;
          return act.toTop === true
            ? putOnLibrary(current, obj.oid, 'top')
            : moveObject(current, obj.oid, 'hand');
        }
        case 'damageEqualToControlledCreatures': {
          if (ctx.target?.kind !== 'permanent') return current;
          const cnt = current.state.battlefield.filter(
            (oid) =>
              controllerOf(current.state, oid) === ctx.controller && isCreatureObject(current.state, oid),
          ).length;
          return cnt > 0
            ? applyDamage(current, [
                makeDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid: ctx.target.oid }, cnt),
              ])
            : current;
        }
        case 'damageEqualToControlledLands': {
          if (ctx.target?.kind !== 'permanent') return current;
          const cnt = current.state.battlefield.filter(
            (oid) =>
              controllerOf(current.state, oid) === ctx.controller && hasCardType(current.state, oid, 'land'),
          ).length;
          return cnt > 0
            ? applyDamage(current, [
                makeDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid: ctx.target.oid }, cnt),
              ])
            : current;
        }
        case 'millThreeReturnLandFromGraveyardToHand': {
          const tp = ctx.target?.kind === 'player' ? ctx.target.player : ctx.controller;
          current = millCards(current, tp, 3);
          const land = playerOf(current.state, ctx.controller).graveyard.find(
            (oid) => tryObject(current.state, oid)?.card.kind === 'land',
          );
          return land !== undefined ? moveObject(current, land, 'hand') : current;
        }
        case 'discardUpToXDrawThatMany': {
          const tp = ctx.target?.kind === 'player' ? ctx.target.player : ctx.controller;
          const count = Math.min(ctx.x ?? 0, playerOf(current.state, tp).hand.length);
          const toDiscard = playerOf(current.state, tp).hand.slice(0, count);
          for (const oid of toDiscard) current = moveObject(current, oid, 'graveyard');
          return count > 0 ? drawCards(current, tp, count) : current;
        }
        case 'exileTargetPlayerTopPlayAnyColor': {
          const tp = ctx.target?.kind === 'player' ? ctx.target.player : opp;
          const top = playerOf(current.state, tp).library[0];
          return top !== undefined ? moveObject(current, top, 'exile') : current;
        }
        case 'drawCardAndLoseLife': {
          const tp = ctx.target?.kind === 'player' ? ctx.target.player : ctx.controller;
          current = drawCards(current, tp, 1);
          return loseLife(current, tp, act.lifeLoss);
        }
        case 'counterUnlessPayGeneric': {
          if (ctx.target?.kind === 'spell') {
            return counterStackEntry(current, ctx.target.oid, ctx.sourceOid);
          }
          return current;
        }
        case 'teamGainLifelinkIndestructibleProtColors': {
          const mine = current.state.battlefield.filter(
            (oid) =>
              controllerOf(current.state, oid) === ctx.controller && isCreatureObject(current.state, oid),
          );
          return grantKeywordsUntilEot(
            current,
            ctx.sourceOid,
            mine,
            ['lifelink'],
            [{ kind: 'indestructible' }],
          );
        }
        case 'returnLandFromGraveyardTapped':
        case 'returnCreatureFromGraveyardTapped': {
          if (ctx.target?.kind !== 'permanent') return current;
          const obj = tryObject(current.state, ctx.target.oid);
          if (obj?.zone !== 'graveyard') return current;
          return moveObject(current, obj.oid, 'battlefield', { controller: ctx.controller, tapped: true });
        }
        case 'blinkAnotherAtEndStep': {
          if (ctx.target?.kind !== 'permanent') return current;
          const oid = ctx.target.oid;
          const moved = moveObject(current, oid, 'exile');
          const exiled = tryObject(moved.state, oid);
          if (exiled === undefined || exiled.zone !== 'exile') return moved;
          const existing = moved.state.delayedReturnFromExileAtEndStep ?? [];
          return withState(moved, {
            ...moved.state,
            delayedReturnFromExileAtEndStep: [...existing, { oid, incarnation: exiled.incarnation ?? 0 }],
          });
        }
        case 'removeUpToNCounters':
        case 'orderOfSuccession':
        case 'territorialHellkite':
        case 'sparkshaperVisionary':
        case 'cruelEntertainment':
        case 'museVesselPlay':
          return current;
        case 'clarionUltimatum': {
          const mine = current.state.battlefield
            .filter((oid) => controllerOf(current.state, oid) === ctx.controller)
            .slice(0, 5);
          for (const permOid of mine) {
            const name = tryObject(current.state, permOid)?.card.name;
            if (name === undefined) continue;
            const match = playerOf(current.state, ctx.controller).library.find(
              (oid) => tryObject(current.state, oid)?.card.name === name,
            );
            if (match !== undefined) {
              current = moveObject(current, match, 'battlefield', {
                controller: ctx.controller,
                tapped: true,
              });
            }
          }
          return shuffleLibrary(current, ctx.controller);
        }
        case 'mimeofacture': {
          if (ctx.target?.kind !== 'permanent') return current;
          const obj = tryObject(current.state, ctx.target.oid);
          if (obj === undefined) return current;
          const ctrl = controllerOf(current.state, obj.oid);
          const match = playerOf(current.state, ctrl).library.find(
            (oid) => tryObject(current.state, oid)?.card.name === obj.card.name,
          );
          if (match !== undefined) {
            current = moveObject(current, match, 'battlefield', { controller: ctx.controller });
          }
          return shuffleLibrary(current, ctrl);
        }
        case 'museVesselExile': {
          const tp = ctx.target?.kind === 'player' ? ctx.target.player : opp;
          const cardOid = playerOf(current.state, tp).hand[0];
          return cardOid !== undefined ? moveObject(current, cardOid, 'exile') : current;
        }
        case 'putPlusOneCounterAndGainKeywords': {
          if (ctx.target?.kind !== 'permanent') return current;
          current = placeCounters(current, ctx.target.oid, 'plusOnePlusOne', 1);
          return grantKeywordsUntilEot(current, ctx.sourceOid, [ctx.target.oid], act.keywords);
        }
        case 'phaseOutPermanent':
        case 'preventNextLandDestruction':
        case 'plusOnePerCreatureLeftBattlefield':
          return current;
        case 'drawIfControlPermanentWithCounter': {
          const hasCounter = current.state.battlefield.some((oid) => {
            if (controllerOf(current.state, oid) !== ctx.controller) return false;
            const counters = tryObject(current.state, oid)?.counters;
            return counters !== undefined && Object.values(counters).some((n) => (n ?? 0) > 0);
          });
          return hasCounter ? drawCards(current, ctx.controller, 1) : current;
        }
        case 'exileSelfReturnUnderOpponentControl': {
          const obj = tryObject(current.state, ctx.sourceOid);
          if (obj?.zone !== 'battlefield') return current;
          current = moveObject(current, ctx.sourceOid, 'exile');
          return moveObject(current, ctx.sourceOid, 'battlefield', { controller: opp });
        }
        case 'blinkSelfTapped': {
          const obj = tryObject(current.state, ctx.sourceOid);
          if (obj?.zone !== 'battlefield') return current;
          const owner = obj.owner;
          current = moveObject(current, ctx.sourceOid, 'exile');
          return moveObject(current, ctx.sourceOid, 'battlefield', { controller: owner, tapped: true });
        }
      }
    },
  } satisfies EffectExecution<'chooseTargetAction'>,

  pareto27aRemoval: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'pareto27aRemoval'>, ctx) => {
      let current = ctx.trace;
      const opp = opponentOf(ctx.controller);
      const removeObj = (t: Trace, oid: ObjectId): Trace => {
        if (effect.action === 'exile') return moveObject(t, oid, 'exile');
        if (effect.noRegenerate === true) {
          t = withState(
            t,
            updateObject(t.state, oid, (o) => ({ ...o, cantRegenerateThisTurn: true })),
          );
        }
        return destroyPermanent(t, oid, 'destroyEffect');
      };

      switch (effect.rule.kind) {
        case 'blockedOrWasBlockedByFilter': {
          if (ctx.target?.kind !== 'permanent') return current;
          const targetOid = ctx.target.oid;
          const pairs = current.state.turn.blockedPairsThisTurn ?? [];
          const { subtype, legendary } = effect.rule;
          const matched = pairs.some((pair) => {
            const partnerOid =
              pair.attackerOid === targetOid
                ? pair.blockerOid
                : pair.blockerOid === targetOid
                  ? pair.attackerOid
                  : undefined;
            if (partnerOid === undefined) return false;
            const chars = characteristicsOf(current.state, partnerOid);
            if (subtype !== undefined && !chars.subtypes.includes(subtype)) return false;
            if (legendary === true && !chars.supertypes.includes('legendary')) return false;
            return true;
          });
          return matched ? removeObj(current, targetOid) : current;
        }
        case 'delayedEndOfCombatDestroyCombatPartners':
          return current;
        case 'exileOwnedOrControlledAndDelayedDraw': {
          if (ctx.target?.kind !== 'permanent') return current;
          current = moveObject(current, ctx.target.oid, 'exile');
          return drawCards(current, ctx.controller, 1);
        }
        case 'exileAttackingUnlessPayX': {
          if (ctx.target?.kind !== 'permanent') return current;
          return moveObject(current, ctx.target.oid, 'exile');
        }
        case 'exileGraveyardCardWithRider': {
          if (ctx.target?.kind !== 'permanent') return current;
          const obj = tryObject(current.state, ctx.target.oid);
          if (obj?.zone !== 'graveyard') return current;
          const wasCreature = obj.card.kind === 'creature';
          current = moveObject(current, obj.oid, 'exile');
          if (effect.rule.rider === 'humanTokenIfCreature' && wasCreature) {
            current = createToken(current, ctx.controller, HUMAN_SOLDIER_1_1);
          } else if (effect.rule.rider === 'oilCounterOnSource') {
            current = placeCounters(current, ctx.sourceOid, 'oil', 1);
          } else if (effect.rule.rider === 'plusOneCounterOnSource') {
            current = placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', 1);
          } else if (effect.rule.rider === 'populate') {
            const tok = current.state.battlefield.find(
              (oid) =>
                controllerOf(current.state, oid) === ctx.controller &&
                isCreatureObject(current.state, oid) &&
                tryObject(current.state, oid)?.token === true,
            );
            if (tok !== undefined) {
              current = createCopiedToken(current, ctx.controller, copiableValuesOf(current.state, tok));
            }
          } else if (effect.rule.rider === 'nightmareCopyToken' && wasCreature) {
            current = createCopiedToken(current, ctx.controller, obj.card);
          }
          return current;
        }
        case 'exileTargetSpell': {
          if (ctx.target?.kind !== 'spell') return current;
          const spellOid = ctx.target.oid;
          const entry = current.state.stack.find((s) => s.oid === spellOid);
          if (entry === undefined) return current;
          current = withState(current, {
            ...current.state,
            stack: current.state.stack.filter((s) => s.oid !== entry.oid),
          });
          return moveObject(current, entry.oid, 'exile');
        }
        case 'exileCreaturePowerAtMostRevealed':
        case 'exileCreatureMvOrCorrupted': {
          if (ctx.target?.kind !== 'permanent') return current;
          const obj = tryObject(current.state, ctx.target.oid);
          if (obj?.zone !== 'battlefield') return current;
          if (effect.rule.kind === 'exileCreatureMvOrCorrupted') {
            const ctrl = controllerOf(current.state, obj.oid);
            const corrupted = (playerOf(current.state, ctrl).poison ?? 0) >= effect.rule.poisonThreshold;
            if (!corrupted && cardManaValue(obj.card) > effect.rule.maxMv) return current;
          }
          return moveObject(current, obj.oid, 'exile');
        }
        case 'exileNonlandAndTopPlayable': {
          if (ctx.target?.kind === 'permanent') {
            current = moveObject(current, ctx.target.oid, 'exile');
          }
          const top = playerOf(current.state, ctx.controller).library[0];
          if (top !== undefined) current = moveObject(current, top, 'exile');
          return current;
        }
        case 'removeCreatureOrSpacecraft': {
          if (ctx.target?.kind !== 'permanent') return current;
          const obj = tryObject(current.state, ctx.target.oid);
          if (obj?.zone !== 'battlefield') return current;
          const ctrl = controllerOf(current.state, obj.oid);
          current = removeObj(current, obj.oid);
          if (effect.rule.basicLandToHand === true) {
            const basic = playerOf(current.state, ctrl).library.find(
              (oid) => tryObject(current.state, oid)?.card.supertypes?.includes('basic') === true,
            );
            if (basic !== undefined) current = moveObject(current, basic, 'hand');
            current = shuffleLibrary(current, ctrl);
          }
          return current;
        }
        case 'grandTourCycle': {
          if (ctx.target?.kind !== 'permanent') return current;
          const oid = ctx.target.oid;
          const obj = tryObject(current.state, oid);
          if (obj?.zone !== 'battlefield') return current;
          const owner = obj.owner;
          current = moveObject(current, oid, 'exile');
          current = moveObject(current, oid, 'hand');
          current = moveObject(current, oid, 'graveyard');
          current = putOnLibrary(current, oid, 'top');
          return moveObject(current, oid, 'battlefield', { controller: owner });
        }
        case 'destroyConditionalOnState': {
          if (ctx.target?.kind !== 'permanent') return current;
          const oid = ctx.target.oid;
          const obj = tryObject(current.state, oid);
          if (obj?.zone !== 'battlefield') return current;
          const chars = characteristicsOf(current.state, oid);
          switch (effect.rule.condition) {
            case 'hasShadow':
              return chars.keywordAbilities.some((k) => k.kind === 'shadow')
                ? removeObj(current, oid)
                : current;
            case 'isColored':
              return chars.colors.length > 0 ? removeObj(current, oid) : current;
            case 'isTapped':
              return obj.tapped ? removeObj(current, oid) : current;
            case 'isNotEnchanted': {
              const hasAura = current.state.battlefield.some(
                (cand) =>
                  tryObject(current.state, cand)?.attachedTo === oid &&
                  characteristicsOf(current.state, cand).subtypes.includes('Aura'),
              );
              return !hasAura ? removeObj(current, oid) : current;
            }
            case 'noncreatureNonlandMvAtMost':
              return !chars.cardTypes.includes('creature') &&
                !chars.cardTypes.includes('land') &&
                cardManaValue(obj.card) <= (effect.rule.maxMv ?? 2)
                ? removeObj(current, oid)
                : current;
            default:
              return removeObj(current, oid);
          }
        }
        case 'diaochanTwoCreatures': {
          if (ctx.target?.kind === 'permanent') {
            current = destroyPermanent(current, ctx.target.oid, 'destroyEffect');
          }
          const myC = current.state.battlefield.find(
            (oid) =>
              controllerOf(current.state, oid) === ctx.controller && isCreatureObject(current.state, oid),
          );
          return myC !== undefined ? destroyPermanent(current, myC, 'destroyEffect') : current;
        }
        case 'bladegriffOpponentChoiceDestroy': {
          const target = current.state.battlefield.find(
            (oid) => controllerOf(current.state, oid) === opp && !hasCardType(current.state, oid, 'land'),
          );
          return target !== undefined ? destroyPermanent(current, target, 'destroyEffect') : current;
        }
        case 'volcanicOfferingLands': {
          const nonbasics = current.state.battlefield.filter(
            (oid) =>
              controllerOf(current.state, oid) !== ctx.controller &&
              hasCardType(current.state, oid, 'land') &&
              !characteristicsOf(current.state, oid).supertypes.includes('basic'),
          );
          return destroyMany(current, nonbasics.slice(0, 2));
        }
        case 'exileUntilTargetEnchantmentLeaves':
        case 'exileEnchantmentTappedArtifactOrTappedCreature': {
          if (ctx.target?.kind !== 'permanent') return current;
          return moveObject(current, ctx.target.oid, 'exile');
        }
        case 'exileNonlandIfLifeAboveStarting': {
          const seat = playerOf(current.state, ctx.controller);
          if (seat.life < current.state.config.startingLife + effect.rule.delta) return current;
          if (ctx.target?.kind !== 'permanent') return current;
          return moveObject(current, ctx.target.oid, 'exile');
        }
        case 'putBountyCounterOnTarget':
          return current;
      }
    },
  } satisfies EffectExecution<'pareto27aRemoval'>,
} as const;
