import { cardManaValue, printedCardTypes } from '@mtg/dsl';
import { counterCount, objectFilter, type ContinuousEffect } from '../continuous';
import { placeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import { destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { continuousEffectId, opponentOf } from '../ids';
import { controllerOf, hasCardType, powerOf } from '../layers';
import { loseLife } from '../life';
import { addManaToPool } from '../mana';
import { nextBelow, shuffle } from '../rng';
import { linkExileToSource, linkedExileMembers } from '../source-linked-exile';
import { emit, updatePlayer, withState } from '../trace';
import {
  creaturesControlledBy,
  createToken,
  drawCards,
  moveObject,
  putOnLibrary,
  tapObject,
  tryObject,
  untapObject,
} from '../zones';

/** Rows for `EFFECT_EXECUTION`. */
export const gtcRareEffectsExecution = {
  forEachOpponentPrimordial: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const opp = opponentOf(ctx.controller);
      let current = ctx.trace;
      switch (effect.action) {
        case 'castInstantOrSorceryFromGraveyard': {
          const gyCard = current.state.players[opp].graveyard.find((oid) => {
            const obj = tryObject(current.state, oid);
            if (obj === undefined) return false;
            const types = printedCardTypes(obj.card);
            return types.includes('instant') || types.includes('sorcery');
          });
          if (gyCard !== undefined) {
            current = moveObject(current, gyCard, 'exile');
          }
          return current;
        }
        case 'reanimateCreatureFromGraveyard': {
          const gyCreature = current.state.players[opp].graveyard.find((oid) => {
            const obj = tryObject(current.state, oid);
            return obj !== undefined && !obj.token && printedCardTypes(obj.card).includes('creature');
          });
          if (gyCreature !== undefined) {
            current = moveObject(current, gyCreature, 'battlefield', { controller: ctx.controller });
          }
          return current;
        }
        case 'exileCreatureOwnerGainsPowerLife': {
          const oppCreatures = creaturesControlledBy(current.state, opp);
          const target = oppCreatures[0];
          if (target !== undefined) {
            const p = Math.max(0, powerOf(current.state, target.oid));
            current = moveObject(current, target.oid, 'exile');
            if (p > 0) current = gainLife(current, opp, p, false);
          }
          return current;
        }
        case 'threatenCreatureUntapHaste': {
          const oppCreatures = creaturesControlledBy(current.state, opp);
          const target = oppCreatures[0];
          if (target !== undefined) {
            current = untapObject(current, target.oid);
            const id1 = continuousEffectId(current.state.nextId);
            const id2 = continuousEffectId(current.state.nextId + 1);
            const ctrl: ContinuousEffect = {
              id: id1,
              kind: 'control',
              layer: '2',
              affects: objectFilter({ oids: [target.oid] }),
              controller: ctx.controller,
              duration: 'endOfTurn',
              timestamp: current.state.nextId,
              sourceOid: ctx.sourceOid,
              enabledWhile: null,
            };
            const haste: ContinuousEffect = {
              id: id2,
              kind: 'abilityChange',
              layer: '6',
              affects: objectFilter({ oids: [target.oid] }),
              addKeywords: ['haste'],
              addKeywordAbilities: [],
              removeKeywords: [],
              removeKeywordAbilities: [],
              addAbilities: [],
              prohibitActivation: false,
              removeAll: false,
              duration: 'endOfTurn',
              timestamp: current.state.nextId + 1,
              sourceOid: ctx.sourceOid,
              enabledWhile: null,
            };
            current = withState(current, {
              ...current.state,
              nextId: current.state.nextId + 2,
              continuous: [...current.state.continuous, ctrl, haste],
            });
          }
          return current;
        }
        case 'destroyNoncreatureSearchForestTapped': {
          const targetOid = current.state.battlefield.find(
            (oid) => controllerOf(current.state, oid) === opp && !hasCardType(current.state, oid, 'creature'),
          );
          if (targetOid !== undefined) {
            const beforeZone = tryObject(current.state, targetOid)?.zone;
            current = destroyPermanent(current, targetOid, 'destroyEffect');
            const destroyed =
              beforeZone === 'battlefield' && tryObject(current.state, targetOid)?.zone !== 'battlefield';
            if (destroyed) {
              const forestOid = current.state.players[ctx.controller].library.find((oid) => {
                const obj = tryObject(current.state, oid);
                return (
                  obj !== undefined &&
                  obj.card.kind === 'land' &&
                  (obj.card.basicLandType === 'Forest' || obj.card.subtypes.includes('Forest'))
                );
              });
              if (forestOid !== undefined) {
                current = moveObject(current, forestOid, 'battlefield', {
                  controller: ctx.controller,
                  tapped: true,
                });
              }
              const [shuffled, rng] = shuffle(
                current.state.players[ctx.controller].library,
                current.state.rng,
              );
              current = emit(
                withState(
                  current,
                  updatePlayer({ ...current.state, rng }, ctx.controller, (seat) => ({
                    ...seat,
                    library: shuffled,
                  })),
                ),
                { type: 'libraryShuffled', player: ctx.controller, cards: shuffled.length },
              );
            }
          }
          return current;
        }
      }
    },
  },
  becomeCopyOfTargetLandKeepingAbility: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : null;
      const sourceObj = tryObject(ctx.trace.state, ctx.sourceOid);
      if (targetOid === null || sourceObj?.zone !== 'battlefield') return ctx.trace;
      const keepAbility = sourceObj.card.abilities.find(
        (ab) =>
          ab.kind === 'activated' &&
          ab.effects.some((e) => e.kind === 'becomeCopyOfTargetLandKeepingAbility'),
      );
      const id = continuousEffectId(ctx.trace.state.nextId);
      const copy: ContinuousEffect = {
        id,
        kind: 'copy',
        layer: '1',
        copyOf: targetOid,
        ...(keepAbility === undefined ? {} : { exceptAddAbilities: [keepAbility] }),
        affects: objectFilter({ oids: [ctx.sourceOid] }),
        duration: 'permanent',
        timestamp: ctx.trace.state.nextId,
        sourceOid: ctx.sourceOid,
        enabledWhile: null,
      };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: ctx.trace.state.nextId + 1,
        continuous: [...ctx.trace.state.continuous, copy],
      });
    },
  },
  becomeCopyOfTriggeringCreatureCardKeepingTraits: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const copiedOid = ctx.triggeringCreature;
      const sourceObj = tryObject(ctx.trace.state, ctx.sourceOid);
      if (copiedOid === undefined || sourceObj?.zone !== 'battlefield') return ctx.trace;
      const keepAbility = sourceObj.card.abilities.find(
        (ab) =>
          ab.kind === 'triggered' &&
          ab.effects.some((e) => e.kind === 'becomeCopyOfTriggeringCreatureCardKeepingTraits'),
      );
      const id = continuousEffectId(ctx.trace.state.nextId);
      const copy: ContinuousEffect = {
        id,
        kind: 'copy',
        layer: '1',
        copyOf: copiedOid,
        exceptName: sourceObj.card.name,
        exceptAddSupertype: 'legendary',
        exceptAddKeywordAbilities: [{ kind: 'hexproof' }],
        ...(keepAbility === undefined ? {} : { exceptAddAbilities: [keepAbility] }),
        affects: objectFilter({ oids: [ctx.sourceOid] }),
        duration: 'permanent',
        timestamp: ctx.trace.state.nextId,
        sourceOid: ctx.sourceOid,
        enabledWhile: null,
      };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: ctx.trace.state.nextId + 1,
        continuous: [...ctx.trace.state.continuous, copy],
      });
    },
  },
  putLoyaltyPerTargetOpponentCreature: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const opp = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
      const count = creaturesControlledBy(ctx.trace.state, opp).length;
      if (count <= 0) return ctx.trace;
      return placeCounters(ctx.trace, ctx.sourceOid, 'loyalty', count);
    },
  },
  animatePlaneswalkerEqualToLoyalty: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const sourceObj = tryObject(ctx.trace.state, ctx.sourceOid);
      if (sourceObj?.zone !== 'battlefield') return ctx.trace;
      const loyalty = Math.max(0, counterCount(sourceObj.counters, 'loyalty'));
      const baseId = ctx.trace.state.nextId;
      const typeEff: ContinuousEffect = {
        id: continuousEffectId(baseId),
        kind: 'typeChange',
        layer: '4',
        affects: objectFilter({ oids: [ctx.sourceOid] }),
        addTypes: ['creature'],
        removeTypes: [],
        addSubtypes: [...effect.subtypes],
        removeAllSubtypes: false,
        duration: 'endOfTurn',
        timestamp: baseId,
        sourceOid: ctx.sourceOid,
        enabledWhile: null,
      };
      const abilityEff: ContinuousEffect = {
        id: continuousEffectId(baseId + 1),
        kind: 'abilityChange',
        layer: '6',
        affects: objectFilter({ oids: [ctx.sourceOid] }),
        addKeywords: [],
        addKeywordAbilities: [{ kind: 'indestructible' }],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
        duration: 'endOfTurn',
        timestamp: baseId + 1,
        sourceOid: ctx.sourceOid,
        enabledWhile: null,
      };
      const ptEff: ContinuousEffect = {
        id: continuousEffectId(baseId + 2),
        kind: 'ptSet',
        layer: '7b',
        affects: objectFilter({ oids: [ctx.sourceOid] }),
        power: loyalty,
        toughness: loyalty,
        duration: 'endOfTurn',
        timestamp: baseId + 2,
        sourceOid: ctx.sourceOid,
        enabledWhile: null,
      };
      const shield = {
        id: `prevent-all-to-pw:${ctx.sourceOid}:${String(baseId + 3)}`,
        sourceOid: ctx.sourceOid,
        controller: ctx.controller,
        timestamp: baseId + 3,
        duration: 'endOfTurn' as const,
        selfReplacement: false,
        trigger: {
          kind: 'damage' as const,
          toPlayer: null,
          toPermanent: ctx.sourceOid,
          toController: null,
          toPermanentCardType: null,
          fromSource: null,
          fromSpellSource: null,
          combatOnly: false,
        },
        modification: { kind: 'preventDamage' as const, amount: 'all' as const },
      };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: baseId + 4,
        continuous: [...ctx.trace.state.continuous, typeEff, abilityEff, ptEff],
        replacements: [...ctx.trace.state.replacements, shield],
      });
    },
  },
  exileAllOtherPermanents: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const others = ctx.trace.state.battlefield.filter((oid) => oid !== ctx.sourceOid);
      let current = ctx.trace;
      for (const oid of others) {
        if (tryObject(current.state, oid)?.zone === 'battlefield') {
          current = moveObject(current, oid, 'exile');
        }
      }
      return current;
    },
  },
  lookAtTopMayRevealCardTypeToHand: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const topOid = ctx.trace.state.players[ctx.controller].library[0];
      if (topOid === undefined) return ctx.trace;
      const obj = tryObject(ctx.trace.state, topOid);
      if (obj === undefined || !printedCardTypes(obj.card).includes(effect.cardType)) return ctx.trace;
      const revealed = emit(ctx.trace, {
        type: 'libraryTopRevealed',
        player: ctx.controller,
        oids: [topOid],
      });
      return moveObject(revealed, topOid, 'hand');
    },
  },
  counterSpellUnlessPaysGreatestPower: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const topSpell = [...ctx.trace.state.stack]
        .reverse()
        .find((e) => e.ability === null && e.oid !== ctx.sourceOid);
      if (topSpell === undefined) return ctx.trace;
      let maxPower = 0;
      for (const c of creaturesControlledBy(ctx.trace.state, ctx.controller)) {
        maxPower = Math.max(maxPower, powerOf(ctx.trace.state, c.oid));
      }
      if (maxPower <= 0) return ctx.trace;
      const withoutSpell = withState(ctx.trace, {
        ...ctx.trace.state,
        stack: ctx.trace.state.stack.filter((e) => e.oid !== topSpell.oid),
      });
      const countered = emit(withoutSpell, { type: 'spellCountered', oid: topSpell.oid, by: ctx.sourceOid });
      return moveObject(countered, topSpell.oid, 'graveyard');
    },
  },
  chooseCombatKeywordForTeam: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const chosen = effect.keywords[0]!;
      const controlled = creaturesControlledBy(ctx.trace.state, ctx.controller).map((c) => c.oid);
      if (controlled.length === 0) return ctx.trace;
      const id = continuousEffectId(ctx.trace.state.nextId);
      const ce: ContinuousEffect = {
        id,
        kind: 'abilityChange',
        layer: '6',
        affects: objectFilter({ oids: controlled }),
        addKeywords: [chosen],
        addKeywordAbilities: [],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
        duration: 'endOfTurn',
        timestamp: ctx.trace.state.nextId,
        sourceOid: ctx.sourceOid,
        enabledWhile: null,
      };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: ctx.trace.state.nextId + 1,
        continuous: [...ctx.trace.state.continuous, ce],
      });
    },
  },
  drawLibraryPutOneOnTopNoMaxHandSize: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const libSize = ctx.trace.state.players[ctx.controller].library.length;
      let current = libSize > 0 ? drawCards(ctx.trace, ctx.controller, libSize) : ctx.trace;
      const hand = current.state.players[ctx.controller].hand;
      if (hand.length > 0) {
        current = putOnLibrary(current, hand[hand.length - 1]!, 'top');
      }
      const existing = current.state.noMaxHandSizeUntilNextTurn ?? [];
      return withState(current, {
        ...current.state,
        noMaxHandSizeUntilNextTurn: existing.includes(ctx.controller)
          ? existing
          : [...existing, ctx.controller],
      });
    },
  },
  exileTopAndPutCreatureOntoBattlefield: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const player = ctx.triggeringPlayer ?? opponentOf(ctx.controller);
      const top = ctx.trace.state.players[player].library.slice(0, effect.count);
      let current = ctx.trace;
      let chosenCreature: string | undefined;
      for (const oid of top) {
        current = moveObject(current, oid, 'exile');
        const obj = tryObject(current.state, oid);
        if (
          chosenCreature === undefined &&
          obj?.zone === 'exile' &&
          !obj.token &&
          printedCardTypes(obj.card).includes('creature')
        ) {
          chosenCreature = oid;
        }
      }
      if (chosenCreature !== undefined) {
        current = moveObject(current, chosenCreature, 'battlefield', { controller: ctx.controller });
      }
      return current;
    },
  },
  gainControlOfAllArtifactsPlayerControls: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const victim = ctx.triggeringPlayer ?? opponentOf(ctx.controller);
      const artifacts = ctx.trace.state.battlefield.filter(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === victim && hasCardType(ctx.trace.state, oid, 'artifact'),
      );
      if (artifacts.length === 0) return ctx.trace;
      let nextId = ctx.trace.state.nextId;
      const added: ContinuousEffect[] = artifacts.map((oid) => {
        const ce: ContinuousEffect = {
          id: continuousEffectId(nextId),
          kind: 'control',
          layer: '2',
          affects: objectFilter({ oids: [oid] }),
          controller: ctx.controller,
          duration: 'permanent',
          timestamp: nextId,
          sourceOid: ctx.sourceOid,
          enabledWhile: null,
        };
        nextId += 1;
        return ce;
      });
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId,
        continuous: [...ctx.trace.state.continuous, ...added],
      });
    },
  },
  dividedXDamageTapAndLockNoncreature: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const total = Math.max(0, ctx.number(effect.amount));
      if (total <= 0) return ctx.trace;
      const opp = opponentOf(ctx.controller);
      const oppCreatures = creaturesControlledBy(ctx.trace.state, opp);
      let current = ctx.trace;
      if (oppCreatures.length > 0 && total > 1) {
        const target = oppCreatures[0]!;
        current = applyDamage(current, [
          {
            sourceOid: ctx.sourceOid,
            controller: ctx.controller,
            recipient: { kind: 'permanent', oid: target.oid },
            amount: total - 1,
            deathtouch: false,
            lifelink: false,
            combat: false,
            preventable: true,
            ...(ctx.sourceCard === undefined ? {} : { sourceCard: ctx.sourceCard }),
          },
          {
            sourceOid: ctx.sourceOid,
            controller: ctx.controller,
            recipient: { kind: 'player', player: opp },
            amount: 1,
            deathtouch: false,
            lifelink: false,
            combat: false,
            preventable: true,
            ...(ctx.sourceCard === undefined ? {} : { sourceCard: ctx.sourceCard }),
          },
        ]);
        if (tryObject(current.state, target.oid)?.zone === 'battlefield') {
          current = tapObject(current, target.oid);
        }
      } else {
        current = applyDamage(current, [
          {
            sourceOid: ctx.sourceOid,
            controller: ctx.controller,
            recipient: { kind: 'player', player: opp },
            amount: total,
            deathtouch: false,
            lifelink: false,
            combat: false,
            preventable: true,
            ...(ctx.sourceCard === undefined ? {} : { sourceCard: ctx.sourceCard }),
          },
        ]);
      }
      const locked = current.state.turn.playersCantCastNoncreatureSpellsThisTurn ?? [];
      return withState(current, {
        ...current.state,
        turn: {
          ...current.state.turn,
          playersCantCastNoncreatureSpellsThisTurn: locked.includes(opp) ? locked : [...locked, opp],
        },
      });
    },
  },
  drawThenExileFromHandLinked: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      let current = drawCards(ctx.trace, ctx.controller, 1);
      const hand = current.state.players[ctx.controller].hand;
      if (hand.length === 0) return current;
      const cardOid = hand[hand.length - 1]!;
      current = moveObject(current, cardOid, 'exile');
      const exiled = tryObject(current.state, cardOid);
      const src = tryObject(current.state, ctx.sourceOid);
      if (exiled?.zone !== 'exile' || src === undefined) return current;
      return linkExileToSource(current, ctx.sourceOid, src.incarnation ?? 0, [cardOid]);
    },
  },
  returnLinkedExiledToHand: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const exiledOid = linkedExileMembers(ctx.trace.state, ctx.sourceOid)[0];
      if (exiledOid === undefined) return ctx.trace;
      return moveObject(ctx.trace, exiledOid, 'hand');
    },
  },
  revealTopPutMatchingToHandRestGraveyard: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const top = ctx.trace.state.players[ctx.controller].library.slice(0, effect.count);
      let current = ctx.trace;
      if (top.length > 0) {
        current = emit(current, { type: 'libraryTopRevealed', player: ctx.controller, oids: top });
      }
      for (const oid of top) {
        const obj = tryObject(current.state, oid);
        if (obj === undefined) continue;
        if (printedCardTypes(obj.card).includes(effect.cardType)) {
          current = moveObject(current, oid, 'hand');
        } else {
          current = moveObject(current, oid, 'graveyard');
        }
      }
      return current;
    },
  },
  createTokenWithReanimateNamedAbility: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const beforeCount = ctx.trace.state.battlefield.length;
      const created = createToken(ctx.trace, ctx.controller, {
        name: effect.subtype,
        power: effect.power,
        toughness: effect.toughness,
        colors: [...effect.colors],
        subtypes: [effect.subtype],
        keywords: [],
      });
      const tokenOid = created.state.battlefield[beforeCount];
      if (tokenOid === undefined) return created;
      const grant: ContinuousEffect = {
        id: continuousEffectId(created.state.nextId),
        kind: 'abilityChange',
        layer: '6',
        affects: objectFilter({ oids: [tokenOid] }),
        addKeywords: [],
        addKeywordAbilities: [],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [
          {
            kind: 'activated',
            cost: { mana: effect.cost, tapSelf: true, sacrificeSelf: true },
            effects: [
              {
                kind: 'returnFromGraveyard',
                destination: 'battlefield',
                target: { kind: 'targetCardInYourGraveyard', filter: { cardTypes: ['creature'] } },
              },
            ],
          },
        ],
        prohibitActivation: false,
        removeAll: false,
        duration: 'permanent',
        timestamp: created.state.nextId,
        sourceOid: ctx.sourceOid,
        enabledWhile: null,
      };
      return withState(created, {
        ...created.state,
        nextId: created.state.nextId + 1,
        continuous: [...created.state.continuous, grant],
      });
    },
  },
  createDelayedOpponentGraveyardLifeLoss: {
    recheck: 'untargeted',
    apply: (effect, ctx) =>
      withState(ctx.trace, {
        ...ctx.trace.state,
        turn: {
          ...ctx.trace.state.turn,
          opponentGraveyardLifeLossThisTurn: [
            ...(ctx.trace.state.turn.opponentGraveyardLifeLossThisTurn ?? []),
            { controller: ctx.controller, amount: effect.amount },
          ],
        },
      }),
  },
  eachPlayerRevealTopLoseLifeAndDraw: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const order = [ctx.controller, opponentOf(ctx.controller)] as const;
      let current = ctx.trace;
      for (const player of order) {
        const topOid = current.state.players[player].library[0];
        if (topOid === undefined) continue;
        const obj = tryObject(current.state, topOid);
        if (obj === undefined) continue;
        current = emit(current, { type: 'libraryTopRevealed', player, oids: [topOid] });
        const mv = cardManaValue(obj.card);
        if (mv > 0) current = loseLife(current, player, mv);
        current = moveObject(current, topOid, 'hand');
      }
      return current;
    },
  },
  searchDistinctCreaturesRandomToHand: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const lib = ctx.trace.state.players[ctx.controller].library;
      const seenNames = new Set<string>();
      const chosen: string[] = [];
      for (const oid of lib) {
        const obj = tryObject(ctx.trace.state, oid);
        if (obj === undefined || !printedCardTypes(obj.card).includes('creature')) continue;
        if (seenNames.has(obj.card.name)) continue;
        seenNames.add(obj.card.name);
        chosen.push(oid);
        if (chosen.length >= effect.count) break;
      }
      let current = ctx.trace;
      if (chosen.length > 0) {
        current = emit(current, { type: 'libraryCardsRevealed', player: ctx.controller, oids: chosen });
      }
      if (chosen.length === effect.count) {
        const [pickIdx, rng] = nextBelow(current.state.rng, chosen.length);
        current = withState(current, { ...current.state, rng });
        current = moveObject(current, chosen[pickIdx]!, 'hand');
      }
      const [shuffled, rng] = shuffle(current.state.players[ctx.controller].library, current.state.rng);
      return emit(
        withState(
          current,
          updatePlayer({ ...current.state, rng }, ctx.controller, (seat) => ({ ...seat, library: shuffled })),
        ),
        { type: 'libraryShuffled', player: ctx.controller, cards: shuffled.length },
      );
    },
  },
  shuffleRevealTopCastOrPutLandAndBounce: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const [shuffled, rng] = shuffle(ctx.trace.state.players[ctx.controller].library, ctx.trace.state.rng);
      let current = emit(
        withState(
          ctx.trace,
          updatePlayer({ ...ctx.trace.state, rng }, ctx.controller, (seat) => ({
            ...seat,
            library: shuffled,
          })),
        ),
        { type: 'libraryShuffled', player: ctx.controller, cards: shuffled.length },
      );
      const topOid = current.state.players[ctx.controller].library[0];
      if (topOid === undefined) return current;
      const obj = tryObject(current.state, topOid);
      if (obj === undefined) return current;
      current = emit(current, { type: 'libraryTopRevealed', player: ctx.controller, oids: [topOid] });
      if (printedCardTypes(obj.card).includes('land')) {
        current = moveObject(current, topOid, 'battlefield', { controller: ctx.controller });
        const spellObj = tryObject(current.state, ctx.sourceOid);
        if (spellObj !== undefined && !spellObj.token && spellObj.zone === 'stack') {
          current = moveObject(current, ctx.sourceOid, 'hand');
        }
      }
      return current;
    },
  },
  payAnyLifeRevealHandExileOne: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const opp = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
      const oppHand = ctx.trace.state.players[opp].hand;
      const myLife = ctx.trace.state.players[ctx.controller].life;
      if (oppHand.length === 0 || myLife <= 1) return ctx.trace;
      const pay = Math.min(oppHand.length, Math.max(0, myLife - 1), 2);
      if (pay <= 0) return ctx.trace;
      let current = loseLife(ctx.trace, ctx.controller, pay);
      const revealed = oppHand.slice(0, pay);
      if (revealed.length > 0) {
        current = emit(current, { type: 'handRevealed', player: opp, oids: revealed });
        current = moveObject(current, revealed[0]!, 'exile');
      }
      return current;
    },
  },
  defendingPlayerDiscards: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const defender = ctx.triggeringPlayer ?? opponentOf(ctx.controller);
      let current = ctx.trace;
      for (let i = 0; i < effect.count; i += 1) {
        const hand = current.state.players[defender].hand;
        if (hand.length === 0) break;
        current = moveObject(current, hand[hand.length - 1]!, 'graveyard');
      }
      return current;
    },
  },
  destroyArtifactOrEnchantmentDefendingPlayerControls: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const defender = ctx.triggeringPlayer ?? opponentOf(ctx.controller);
      const targetOid = ctx.trace.state.battlefield.find(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === defender &&
          (hasCardType(ctx.trace.state, oid, 'artifact') || hasCardType(ctx.trace.state, oid, 'enchantment')),
      );
      if (targetOid === undefined) return ctx.trace;
      return destroyPermanent(ctx.trace, targetOid, 'destroyEffect');
    },
  },
  controllerSacrificesSourceAndDraws: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const srcObj = tryObject(ctx.trace.state, ctx.sourceOid);
      if (srcObj?.zone !== 'battlefield') return ctx.trace;
      const auraController = controllerOf(ctx.trace.state, ctx.sourceOid);
      const sacrificed = sacrificePermanent(ctx.trace, ctx.sourceOid, auraController);
      return drawCards(sacrificed, auraController, effect.drawCount);
    },
  },
  enchantedLandControllerAddsAnyColorMana: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const recipient = ctx.triggeringPlayer ?? ctx.controller;
      return addManaToPool(ctx.trace, recipient, ctx.sourceOid, 'G', 1);
    },
  },
} satisfies {
  readonly forEachOpponentPrimordial: EffectExecution<'forEachOpponentPrimordial'>;
  readonly becomeCopyOfTargetLandKeepingAbility: EffectExecution<'becomeCopyOfTargetLandKeepingAbility'>;
  readonly becomeCopyOfTriggeringCreatureCardKeepingTraits: EffectExecution<'becomeCopyOfTriggeringCreatureCardKeepingTraits'>;
  readonly putLoyaltyPerTargetOpponentCreature: EffectExecution<'putLoyaltyPerTargetOpponentCreature'>;
  readonly animatePlaneswalkerEqualToLoyalty: EffectExecution<'animatePlaneswalkerEqualToLoyalty'>;
  readonly exileAllOtherPermanents: EffectExecution<'exileAllOtherPermanents'>;
  readonly lookAtTopMayRevealCardTypeToHand: EffectExecution<'lookAtTopMayRevealCardTypeToHand'>;
  readonly counterSpellUnlessPaysGreatestPower: EffectExecution<'counterSpellUnlessPaysGreatestPower'>;
  readonly chooseCombatKeywordForTeam: EffectExecution<'chooseCombatKeywordForTeam'>;
  readonly drawLibraryPutOneOnTopNoMaxHandSize: EffectExecution<'drawLibraryPutOneOnTopNoMaxHandSize'>;
  readonly exileTopAndPutCreatureOntoBattlefield: EffectExecution<'exileTopAndPutCreatureOntoBattlefield'>;
  readonly gainControlOfAllArtifactsPlayerControls: EffectExecution<'gainControlOfAllArtifactsPlayerControls'>;
  readonly dividedXDamageTapAndLockNoncreature: EffectExecution<'dividedXDamageTapAndLockNoncreature'>;
  readonly drawThenExileFromHandLinked: EffectExecution<'drawThenExileFromHandLinked'>;
  readonly returnLinkedExiledToHand: EffectExecution<'returnLinkedExiledToHand'>;
  readonly revealTopPutMatchingToHandRestGraveyard: EffectExecution<'revealTopPutMatchingToHandRestGraveyard'>;
  readonly createTokenWithReanimateNamedAbility: EffectExecution<'createTokenWithReanimateNamedAbility'>;
  readonly createDelayedOpponentGraveyardLifeLoss: EffectExecution<'createDelayedOpponentGraveyardLifeLoss'>;
  readonly eachPlayerRevealTopLoseLifeAndDraw: EffectExecution<'eachPlayerRevealTopLoseLifeAndDraw'>;
  readonly searchDistinctCreaturesRandomToHand: EffectExecution<'searchDistinctCreaturesRandomToHand'>;
  readonly shuffleRevealTopCastOrPutLandAndBounce: EffectExecution<'shuffleRevealTopCastOrPutLandAndBounce'>;
  readonly payAnyLifeRevealHandExileOne: EffectExecution<'payAnyLifeRevealHandExileOne'>;
  readonly defendingPlayerDiscards: EffectExecution<'defendingPlayerDiscards'>;
  readonly destroyArtifactOrEnchantmentDefendingPlayerControls: EffectExecution<'destroyArtifactOrEnchantmentDefendingPlayerControls'>;
  readonly controllerSacrificesSourceAndDraws: EffectExecution<'controllerSacrificesSourceAndDraws'>;
  readonly enchantedLandControllerAddsAnyColorMana: EffectExecution<'enchantedLandControllerAddsAnyColorMana'>;
};
