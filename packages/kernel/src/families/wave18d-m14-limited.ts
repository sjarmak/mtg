import { cardManaValue, isAuraCard, printedCardTypes, type TokenSpec } from '@mtg/dsl';
import { attachAuraTo, isLegalAuraEntryHost } from '../attach';
import { counterCount, onlyObject, type ContinuousEffect } from '../continuous';
import { placeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import { destroyPermanent, destroyPermanents } from '../destruction';
import type { EffectExecution } from '../effects';
import { continuousEffectId, objectId, opponentOf } from '../ids';
import { abilitiesOf, controllerOf, copiableValuesOf, hasCardType } from '../layers';
import { linkExileToSource } from '../source-linked-exile';
import { copySpellOnStack } from '../stack-spell-targets';
import { putObject, withState } from '../trace';
import { createToken, moveObject, tapObject, tryObject } from '../zones';

function toTokenSpec(token: {
  readonly name: string;
  readonly power: number;
  readonly toughness: number;
  readonly colors: readonly ('W' | 'U' | 'B' | 'R' | 'G')[];
  readonly subtypes: readonly string[];
  readonly keywords: readonly ('flying' | 'vigilance' | 'haste' | 'trample' | 'deathtouch' | 'lifelink' | 'menace' | 'reach' | 'firstStrike')[];
  readonly entersTapped?: true | undefined;
}): TokenSpec {
  return {
    name: token.name,
    power: token.power,
    toughness: token.toughness,
    colors: [...token.colors],
    subtypes: [...token.subtypes],
    keywords: [...token.keywords],
    ...(token.entersTapped === true ? { entersTapped: true as const } : {}),
  };
}

/** Execution rows for the Wave 18D M14 Limited effect family. */
export const wave18dM14LimitedExecution = {
  doublePlusOnePlusOneCountersOnEachControlledCreature: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      let current = ctx.trace;
      for (const oid of [...current.state.battlefield]) {
        const obj = tryObject(current.state, oid);
        if (obj?.zone !== 'battlefield') continue;
        if (controllerOf(current.state, oid) !== ctx.controller) continue;
        if (!hasCardType(current.state, oid, 'creature')) continue;
        const count = counterCount(obj.counters, 'plusOnePlusOne');
        if (count > 0) {
          current = placeCounters(current, oid, 'plusOnePlusOne', count, ctx.controller);
        }
      }
      return current;
    },
  },

  destroyNonlandPermanentsManaValueSourceChargeCounters: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      const chargeCount =
        source?.zone === 'battlefield'
          ? counterCount(source.counters, 'charge')
          : (source?.lastKnownChargeCounters ?? 0);
      const doomed = ctx.trace.state.battlefield.filter((oid) => {
        if (hasCardType(ctx.trace.state, oid, 'land')) return false;
        return cardManaValue(copiableValuesOf(ctx.trace.state, oid)) === chargeCount;
      });
      return doomed.length === 0
        ? ctx.trace
        : destroyPermanents(
            ctx.trace,
            doomed.map((oid) => ({ oid, reason: 'destroyEffect' as const })),
          );
    },
  },

  returnResolvingSpellToOwnerHand: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (source?.zone !== 'stack' || source.token) return ctx.trace;
      const entry = ctx.trace.state.stack.find((item) => item.oid === source.oid);
      if (entry?.copiedSpell !== undefined) return ctx.trace;
      return moveObject(ctx.trace, source.oid, 'hand');
    },
  },

  redirectAndCopyInstantOrSorcerySpell: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const state = ctx.trace.state;
      const candidates = [...state.stack]
        .reverse()
        .filter((entry) => entry.ability === null && entry.oid !== ctx.sourceOid)
        .filter((entry) => {
          const obj = tryObject(state, entry.oid);
          if (obj === undefined) return false;
          const types = printedCardTypes(copiableValuesOf(state, entry.oid));
          return types.includes('instant') || types.includes('sorcery');
        });
      const chosen = candidates[0];
      if (chosen === undefined) return ctx.trace;
      return copySpellOnStack(ctx.trace, chosen.oid, {
        controller: ctx.controller,
        targets: chosen.targets,
      });
    },
  },

  loseDefenderAndGainTrample: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (source?.zone !== 'battlefield') return ctx.trace;
      const timestamp = ctx.trace.state.nextId;
      const removeDef: ContinuousEffect = {
        id: continuousEffectId(timestamp),
        timestamp,
        sourceOid: ctx.sourceOid,
        duration: 'permanent',
        affects: onlyObject(ctx.sourceOid),
        enabledWhile: null,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: ['trample'],
        addKeywordAbilities: [],
        removeKeywords: [],
        removeKeywordAbilities: [{ kind: 'defender' }],
        addAbilities: [],
        removeAll: false,
        prohibitActivation: false,
      };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: timestamp + 1,
        continuous: [...ctx.trace.state.continuous, removeDef],
      });
    },
  },

  damageTargetAndControlledCreatureCantBlock: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const opponent = opponentOf(ctx.controller);
      const targetPlayer =
        ctx.target?.kind === 'player' ? ctx.target.player : opponent;
      const targetPermanent =
        ctx.target?.kind === 'permanent' ? ctx.target.oid : undefined;
      let current = ctx.trace;
      const firstRecipient =
        targetPermanent !== undefined
          ? ({ kind: 'permanent', oid: targetPermanent } as const)
          : ({ kind: 'player', player: targetPlayer } as const);
      const creatureOwner =
        targetPermanent !== undefined
          ? controllerOf(current.state, targetPermanent)
          : targetPlayer;
      const creatureOid = current.state.battlefield.find(
        (oid) =>
          controllerOf(current.state, oid) === creatureOwner &&
          hasCardType(current.state, oid, 'creature'),
      );
      const instances = [
        {
          sourceOid: ctx.sourceOid,
          controller: ctx.controller,
          recipient: firstRecipient,
          amount: effect.amount,
          combat: false,
          deathtouch: false,
          lifelink: false,
          preventable: true,
        },
        ...(creatureOid === undefined
          ? []
          : [
              {
                sourceOid: ctx.sourceOid,
                controller: ctx.controller,
                recipient: { kind: 'permanent' as const, oid: creatureOid },
                amount: effect.amount,
                combat: false,
                deathtouch: false,
                lifelink: false,
                preventable: true,
              },
            ]),
      ];
      current = applyDamage(current, instances);
      if (creatureOid !== undefined) {
        current = withState(current, {
          ...current.state,
          turnCombatRules: [
            ...current.state.turnCombatRules,
            { rule: 'cantBlockThisTurn', subject: creatureOid, sourceOid: ctx.sourceOid },
          ],
        });
      }
      return current;
    },
  },

  exileTopChooseInstantOrSorceryCopyAndCast: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const exiled: ReturnType<typeof objectId>[] = [];
      for (let i = 0; i < effect.count; i += 1) {
        const top = current.state.players[ctx.controller].library[0];
        if (top === undefined) break;
        current = moveObject(current, top, 'exile');
        exiled.push(top);
      }
      const chosen = exiled.find((oid) => {
        const obj = tryObject(current.state, oid);
        if (obj === undefined) return false;
        const types = printedCardTypes(obj.card);
        return types.includes('instant') || types.includes('sorcery');
      });
      if (chosen === undefined) return current;
      const chosenCard = tryObject(current.state, chosen)?.card;
      if (chosenCard === undefined || (chosenCard.kind !== 'instant' && chosenCard.kind !== 'sorcery')) {
        return current;
      }
      for (let copy = 0; copy < effect.copies; copy += 1) {
        const nextId = current.state.nextId;
        const copyOid = objectId(nextId);
        current = withState(current, {
          ...putObject(current.state, {
            oid: copyOid,
            card: chosenCard,
            owner: ctx.controller,
            controller: ctx.controller,
            zone: 'stack',
            tapped: false,
            damage: 0,
            deathtouched: false,
            counters: { plusOnePlusOne: 0, minusOneMinusOne: 0 },
            summoningSick: false,
            token: true,
          }),
          nextId: nextId + 1,
          stack: [
            ...current.state.stack,
            {
              oid: copyOid,
              controller: ctx.controller,
              targets: [],
              mode: null,
              x: null,
              ability: null,
              triggerContext: null,
              sourceCharacteristics: null,
              copiedSpell: {
                card: chosenCard,
                copiedFrom: chosen,
                sourceOid: ctx.sourceOid,
              },
            },
          ],
        });
      }
      return current;
    },
  },

  preventAllDamageFromChosenSourceThisTurn: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const opponent = opponentOf(ctx.controller);
      const stackSource = [...ctx.trace.state.stack]
        .reverse()
        .find((entry) => entry.controller === opponent)?.oid;
      const battlefieldSource = ctx.trace.state.battlefield.find(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === opponent &&
          hasCardType(ctx.trace.state, oid, 'creature'),
      );
      const chosenSource = stackSource ?? battlefieldSource;
      if (chosenSource === undefined) return ctx.trace;
      const idNum = ctx.trace.state.nextId;
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: idNum + 1,
        replacements: [
          ...ctx.trace.state.replacements,
          {
            id: `prevent-source:${idNum}`,
            sourceOid: ctx.sourceOid,
            controller: ctx.controller,
            timestamp: idNum,
            duration: 'endOfTurn',
            selfReplacement: false,
            trigger: {
              kind: 'damage',
              toPlayer: null,
              toPermanent: null,
              toController: null,
              toPermanentCardType: null,
              fromSource: chosenSource,
              fromSpellSource: null,
              combatOnly: false,
            },
            modification: { kind: 'preventDamage', amount: 'all' },
          },
        ],
      });
    },
  },

  lookAtTopMayPutLandOntoBattlefield: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const top = ctx.trace.state.players[ctx.controller].library[0];
      if (top === undefined) return ctx.trace;
      const obj = tryObject(ctx.trace.state, top);
      if (obj === undefined || !printedCardTypes(obj.card).includes('land')) return ctx.trace;
      return moveObject(ctx.trace, top, 'battlefield', { controller: ctx.controller });
    },
  },

  exileGraveyardCardIfCreatureCounterAndGainLife: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'card') return ctx.trace;
      const cardObj = tryObject(ctx.trace.state, ctx.target.oid);
      if (cardObj?.zone !== 'graveyard') return ctx.trace;
      const wasCreature = printedCardTypes(cardObj.card).includes('creature');
      let current = moveObject(ctx.trace, ctx.target.oid, 'exile');
      if (wasCreature) {
        const source = tryObject(current.state, ctx.sourceOid);
        if (
          source?.zone === 'battlefield' &&
          (ctx.sourceBattlefieldIncarnation === undefined ||
            (source.incarnation ?? 0) === ctx.sourceBattlefieldIncarnation)
        ) {
          current = placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', 1, ctx.controller);
        }
        current = gainLife(current, ctx.controller, effect.life, false);
      }
      return current;
    },
  },

  millAndMayCastInstantOrSorceryWithoutPaying: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
      let current = ctx.trace;
      const milled: ReturnType<typeof objectId>[] = [];
      for (let i = 0; i < effect.count; i += 1) {
        const top = current.state.players[targetPlayer].library[0];
        if (top === undefined) break;
        current = moveObject(current, top, 'graveyard');
        milled.push(top);
      }
      const castable = milled.find((oid) => {
        const obj = tryObject(current.state, oid);
        if (obj?.zone !== 'graveyard') return false;
        const types = printedCardTypes(obj.card);
        return types.includes('instant') || types.includes('sorcery');
      });
      if (castable === undefined) return current;
      current = moveObject(current, castable, 'stack');
      return withState(current, {
        ...current.state,
        stack: [
          ...current.state.stack,
          {
            oid: castable,
            controller: ctx.controller,
            targets: [],
            mode: null,
            x: null,
            ability: null,
            triggerContext: null,
            sourceCharacteristics: null,
          },
        ],
      });
    },
  },

  tapAnyNumberCreaturesCreateTokens: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const untapped = current.state.battlefield.filter((oid) => {
        const obj = tryObject(current.state, oid);
        return (
          obj?.zone === 'battlefield' &&
          !obj.tapped &&
          controllerOf(current.state, oid) === ctx.controller &&
          hasCardType(current.state, oid, 'creature')
        );
      });
      for (const oid of untapped) {
        current = tapObject(current, oid);
      }
      const spec = toTokenSpec(effect.token);
      for (let i = 0; i < untapped.length; i += 1) {
        current = createToken(current, ctx.controller, spec);
      }
      return current;
    },
  },

  createTokenWithOptionalAuraAttach: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const before = new Set(ctx.trace.state.battlefield);
      let current = createToken(ctx.trace, ctx.controller, toTokenSpec(effect.token));
      const newToken = current.state.battlefield.find((oid) => !before.has(oid));
      const enteredOid = ctx.referentOid;
      if (newToken !== undefined && enteredOid !== undefined) {
        const entered = tryObject(current.state, enteredOid);
        if (
          entered?.zone === 'battlefield' &&
          isAuraCard(entered.card) &&
          isLegalAuraEntryHost(current.state, entered.card, newToken, controllerOf(current.state, enteredOid))
        ) {
          current = attachAuraTo(current, enteredOid, newToken);
        }
      }
      return current;
    },
  },

  nextCreatureSpellFlashUncounterableCounter: {
    recheck: 'untargeted',
    apply: (_effect, ctx) =>
      withState(ctx.trace, {
        ...ctx.trace.state,
        turn: {
          ...ctx.trace.state.turn,
          nextCreatureSpellModifiers: [
            ...(ctx.trace.state.turn.nextCreatureSpellModifiers ?? []),
            ctx.controller,
          ],
        },
      }),
  },

  exileInstantFromHandLinked: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const hand = ctx.trace.state.players[ctx.controller].hand;
      const instantOid = hand.find((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        return obj !== undefined && obj.card.kind === 'instant';
      });
      if (instantOid === undefined) return ctx.trace;
      const moved = moveObject(ctx.trace, instantOid, 'exile');
      return linkExileToSource(moved, ctx.sourceOid, ctx.sourceBattlefieldIncarnation, [instantOid]);
    },
  },

  copyAndCastLinkedExiledCard: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      const ref = source?.linkedExile?.[0];
      if (ref === undefined) return ctx.trace;
      const exiled = tryObject(ctx.trace.state, ref.oid);
      if (
        exiled?.zone !== 'exile' ||
        exiled.linkedExileId !== ref.linkId ||
        (exiled.card.kind !== 'instant' && exiled.card.kind !== 'sorcery')
      ) {
        return ctx.trace;
      }
      const nextId = ctx.trace.state.nextId;
      const copyOid = objectId(nextId);
      return withState(ctx.trace, {
        ...putObject(ctx.trace.state, {
          oid: copyOid,
          card: exiled.card,
          owner: ctx.controller,
          controller: ctx.controller,
          zone: 'stack',
          tapped: false,
          damage: 0,
          deathtouched: false,
          counters: { plusOnePlusOne: 0, minusOneMinusOne: 0 },
          summoningSick: false,
          token: true,
        }),
        nextId: nextId + 1,
        stack: [
          ...ctx.trace.state.stack,
          {
            oid: copyOid,
            controller: ctx.controller,
            targets: [],
            mode: null,
            x: null,
            ability: null,
            triggerContext: null,
            sourceCharacteristics: null,
            copiedSpell: {
              card: exiled.card,
              copiedFrom: exiled.oid,
              sourceOid: ctx.sourceOid,
            },
          },
        ],
      });
    },
  },

  copyTargetTriggeredAbility: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const state = ctx.trace.state;
      const entry = [...state.stack]
        .reverse()
        .find(
          (item) =>
            item.controller === ctx.controller &&
            item.ability !== null &&
            abilitiesOf(state, item.ability.sourceOid)[item.ability.index]?.kind === 'triggered',
        );
      if (entry === undefined) return ctx.trace;
      const srcObj = tryObject(state, entry.oid);
      if (srcObj === undefined) return ctx.trace;
      const nextId = state.nextId;
      const copyOid = objectId(nextId);
      return withState(ctx.trace, {
        ...putObject(state, {
          oid: copyOid,
          card: srcObj.card,
          owner: ctx.controller,
          controller: ctx.controller,
          zone: 'stack',
          tapped: false,
          damage: 0,
          deathtouched: false,
          counters: { plusOnePlusOne: 0, minusOneMinusOne: 0 },
          summoningSick: false,
          token: true,
        }),
        nextId: nextId + 1,
        stack: [
          ...state.stack,
          {
            ...entry,
            oid: copyOid,
          },
        ],
      });
    },
  },

  distributeLastKnownCounters: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      const total =
        source?.zone === 'battlefield'
          ? counterCount(source.counters, 'plusOnePlusOne')
          : (source?.lastKnownPlusOnePlusOneCounters ?? 0);
      if (total <= 0) return ctx.trace;
      const targets = ctx.trace.state.battlefield.filter(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === ctx.controller &&
          hasCardType(ctx.trace.state, oid, 'creature'),
      );
      if (targets.length === 0) return ctx.trace;
      let current = ctx.trace;
      for (let i = 0; i < total; i += 1) {
        current = placeCounters(current, targets[i % targets.length]!, 'plusOnePlusOne', 1, ctx.controller);
      }
      return current;
    },
  },

  destroyAttachedEquipmentCreature: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const aura = tryObject(ctx.trace.state, ctx.sourceOid);
      const equipOid = aura?.attachedTo;
      if (equipOid === undefined || equipOid === null) return ctx.trace;
      const equip = tryObject(ctx.trace.state, equipOid);
      const hostOid = equip?.attachedTo;
      if (equip?.zone !== 'battlefield' || hostOid === undefined || hostOid === null) return ctx.trace;
      if (!hasCardType(ctx.trace.state, hostOid, 'creature')) return ctx.trace;
      return destroyPermanent(ctx.trace, hostOid, 'destroyEffect');
    },
  },

  returnDepartedSourceToOwnerBattlefieldTapped: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (source?.zone !== 'graveyard' || source.token) return ctx.trace;
      return moveObject(ctx.trace, source.oid, 'battlefield', {
        controller: source.owner,
        tapped: true,
      });
    },
  },

  grantColorCreaturesProtectionFromChosenColorUntilEndOfTurn: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const opponent = opponentOf(ctx.controller);
      const colors = ['W', 'U', 'B', 'R', 'G'] as const;
      const chosen = colors
        .map((c) => ({
          color: c,
          score: ctx.trace.state.battlefield.filter(
            (oid) =>
              controllerOf(ctx.trace.state, oid) === opponent &&
              hasCardType(ctx.trace.state, oid, 'creature') &&
              copiableValuesOf(ctx.trace.state, oid).colors.includes(c),
          ).length,
        }))
        .sort((a, b) => b.score - a.score)[0]!.color;
      let current = ctx.trace;
      for (const oid of current.state.battlefield) {
        if (controllerOf(current.state, oid) !== ctx.controller) continue;
        if (!hasCardType(current.state, oid, 'creature')) continue;
        if (!copiableValuesOf(current.state, oid).colors.includes(effect.color)) continue;
        const ts = current.state.nextId;
        current = withState(current, {
          ...current.state,
          nextId: ts + 1,
          continuous: [
            ...current.state.continuous,
            {
              id: continuousEffectId(ts),
              timestamp: ts,
              sourceOid: ctx.sourceOid,
              duration: 'endOfTurn',
              affects: onlyObject(oid),
              enabledWhile: null,
              kind: 'abilityChange',
              layer: '6',
              addKeywords: [],
              addKeywordAbilities: [{ kind: 'protection', quality: { kind: 'color', color: chosen } }],
              removeKeywords: [],
              removeKeywordAbilities: [],
              addAbilities: [],
              removeAll: false,
              prohibitActivation: false,
            },
          ],
        });
      }
      return current;
    },
  },

  allCreaturesAttackThisTurnIfAble: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const rules = ctx.trace.state.battlefield
        .filter((oid) => hasCardType(ctx.trace.state, oid, 'creature'))
        .map((oid) => ({
          rule: 'attacksThisTurnIfAble' as const,
          subject: oid,
          sourceOid: ctx.sourceOid,
        }));
      return withState(ctx.trace, {
        ...ctx.trace.state,
        turnCombatRules: [...ctx.trace.state.turnCombatRules, ...rules],
      });
    },
  },

  returnCreatureCardDiedThisTurnFromGraveyard: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'card') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (obj?.zone !== 'graveyard') return ctx.trace;
      if (!printedCardTypes(obj.card).includes('creature')) return ctx.trace;
      return moveObject(ctx.trace, ctx.target.oid, 'battlefield', { controller: ctx.controller });
    },
  },
} satisfies {
  readonly doublePlusOnePlusOneCountersOnEachControlledCreature: EffectExecution<'doublePlusOnePlusOneCountersOnEachControlledCreature'>;
  readonly destroyNonlandPermanentsManaValueSourceChargeCounters: EffectExecution<'destroyNonlandPermanentsManaValueSourceChargeCounters'>;
  readonly returnResolvingSpellToOwnerHand: EffectExecution<'returnResolvingSpellToOwnerHand'>;
  readonly redirectAndCopyInstantOrSorcerySpell: EffectExecution<'redirectAndCopyInstantOrSorcerySpell'>;
  readonly loseDefenderAndGainTrample: EffectExecution<'loseDefenderAndGainTrample'>;
  readonly damageTargetAndControlledCreatureCantBlock: EffectExecution<'damageTargetAndControlledCreatureCantBlock'>;
  readonly exileTopChooseInstantOrSorceryCopyAndCast: EffectExecution<'exileTopChooseInstantOrSorceryCopyAndCast'>;
  readonly preventAllDamageFromChosenSourceThisTurn: EffectExecution<'preventAllDamageFromChosenSourceThisTurn'>;
  readonly lookAtTopMayPutLandOntoBattlefield: EffectExecution<'lookAtTopMayPutLandOntoBattlefield'>;
  readonly exileGraveyardCardIfCreatureCounterAndGainLife: EffectExecution<'exileGraveyardCardIfCreatureCounterAndGainLife'>;
  readonly millAndMayCastInstantOrSorceryWithoutPaying: EffectExecution<'millAndMayCastInstantOrSorceryWithoutPaying'>;
  readonly tapAnyNumberCreaturesCreateTokens: EffectExecution<'tapAnyNumberCreaturesCreateTokens'>;
  readonly createTokenWithOptionalAuraAttach: EffectExecution<'createTokenWithOptionalAuraAttach'>;
  readonly nextCreatureSpellFlashUncounterableCounter: EffectExecution<'nextCreatureSpellFlashUncounterableCounter'>;
  readonly exileInstantFromHandLinked: EffectExecution<'exileInstantFromHandLinked'>;
  readonly copyAndCastLinkedExiledCard: EffectExecution<'copyAndCastLinkedExiledCard'>;
  readonly copyTargetTriggeredAbility: EffectExecution<'copyTargetTriggeredAbility'>;
  readonly distributeLastKnownCounters: EffectExecution<'distributeLastKnownCounters'>;
  readonly destroyAttachedEquipmentCreature: EffectExecution<'destroyAttachedEquipmentCreature'>;
  readonly returnDepartedSourceToOwnerBattlefieldTapped: EffectExecution<'returnDepartedSourceToOwnerBattlefieldTapped'>;
  readonly grantColorCreaturesProtectionFromChosenColorUntilEndOfTurn: EffectExecution<'grantColorCreaturesProtectionFromChosenColorUntilEndOfTurn'>;
  readonly allCreaturesAttackThisTurnIfAble: EffectExecution<'allCreaturesAttackThisTurnIfAble'>;
  readonly returnCreatureCardDiedThisTurnFromGraveyard: EffectExecution<'returnCreatureCardDiedThisTurnFromGraveyard'>;
};
