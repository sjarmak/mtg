/** Live queries shared by static rules that do not compile into CR 613 layers. */
import type { Condition, StaticAbility } from '@mtg/dsl';
import { assertNever, isSoulbondAbility, printedCardTypes, type CardKind } from '@mtg/dsl';
import { conditionHolds, printedCardCharacteristics } from './characteristics';
import { devotionForColors } from './amount-evaluation';
import { counterCount, hasPlusOneCounter } from './continuous';
import { isRingBearer, ringBearerOf, ringTemptsCountOf } from './ring';
import { lookupObject } from './object-table';
import type { ObjectId } from './ids';
import { opponentOf } from './ids';
import {
  abilitiesOf,
  characteristicsOf,
  controllerOf,
  derivedCharacteristics,
  hasCardType,
  hasSubtype,
  isCreatureObject,
  powerOf,
} from './layers';
import { partnerOf } from './pairing';
import type { GameState } from './state';
import { satisfiesTargetFilter } from './target-filter';
import { getObject } from './zones';

/** CR 611.2c evaluated through current state rather than a layer-build context. */
export function liveStaticConditionHolds(state: GameState, condition: Condition, source: ObjectId): boolean {
  switch (condition.kind) {
    case 'controlsSubtype': {
      const controller = controllerOf(state, source);
      return (
        state.battlefield.filter(
          (oid) => controllerOf(state, oid) === controller && hasSubtype(state, oid, condition.subtype),
        ).length >= condition.atLeast
      );
    }
    case 'controlsAnotherNontokenSubtype': {
      const controller = controllerOf(state, source);
      return state.battlefield.some(
        (oid) =>
          oid !== source &&
          controllerOf(state, oid) === controller &&
          !getObject(state, oid).token &&
          hasSubtype(state, oid, condition.subtype),
      );
    }
    case 'controlsCreatureWithCounters': {
      const controller = controllerOf(state, source);
      return state.battlefield.some(
        (oid) =>
          controllerOf(state, oid) === controller &&
          isCreatureObject(state, oid) &&
          counterCount(getObject(state, oid).counters, condition.counter) >= condition.atLeast,
      );
    }
    case 'anyCreatureHasCounter':
      return state.battlefield.some(
        (oid) =>
          isCreatureObject(state, oid) && counterCount(getObject(state, oid).counters, condition.counter) > 0,
      );
    case 'controlsCreatureWithCounter':
      return state.battlefield.some(
        (oid) =>
          controllerOf(state, oid) === controllerOf(state, source) &&
          isCreatureObject(state, oid) &&
          counterCount(getObject(state, oid).counters, condition.counter) > 0,
      );
    case 'selfIsMonstrous':
      return getObject(state, source).monstrous === true;
    case 'selfIsRenowned':
      return getObject(state, source).renowned === true;
    case 'selfIsEquipped':
      return state.battlefield.some(
        (oid) => getObject(state, oid).attachedTo === source && hasSubtype(state, oid, 'Equipment'),
      );
    case 'devotionLessThan':
      return devotionForColors(state, controllerOf(state, source), condition.colors) < condition.lessThan;
    case 'opponentGraveyardAtLeast':
      return state.players[opponentOf(controllerOf(state, source))].graveyard.length >= condition.atLeast;
    case 'landEnteredThisTurn':
      return state.turn.playersWhoHadLandEnterThisTurn?.includes(controllerOf(state, source)) === true;
    case 'castHistoricSpellThisTurn':
      return state.turn.playersWhoCastHistoricSpellThisTurn?.includes(controllerOf(state, source)) === true;
    case 'selfBlockedByAtLeast':
      return (
        (state.combat.blocks.find((entry) => entry.attacker === source)?.blockers.length ?? 0) >=
        condition.count
      );
    case 'sourceNotKicked':
      return (getObject(state, source).kicked ?? 0) === 0;
    case 'sourceHasSubtype':
      return hasSubtype(state, source, condition.subtype);
    case 'controlledCreatureEnteredLastTurn': {
      const entered = state.turn.creaturesEnteredLastTurnOids?.[controllerOf(state, source)] ?? [];
      return entered.some((oid) => oid !== source);
    }
    case 'duringYourTurn':
      return state.turn.active === controllerOf(state, source);
    case 'duringOtherPlayersTurns':
      return state.turn.active !== controllerOf(state, source);
    case 'castFromGraveyard':
      return lookupObject(state.objects, source)?.castFromGraveyard === true;
    case 'controllerLifeAtLeastStartingPlus':
      return state.players[controllerOf(state, source)].life >= state.config.startingLife + condition.delta;
    case 'triggeringPermanentIsCreature':
    case 'targetHasCounter':
      return false;
    case 'selfAttacking':
      return state.combat.attacks.some((attack) => attack.oid === source);
    case 'opponentUndamagedThisTurn':
      return !state.turn.playersDealtDamageThisTurn.includes(opponentOf(controllerOf(state, source)));
    case 'isMonarch':
      return state.monarch === controllerOf(state, source);
    case 'opponentIsMonarch':
      return state.monarch !== undefined && state.monarch !== controllerOf(state, source);
    case 'controllerAttackedThisTurn':
    case 'creatureDiedThisTurn':
    case 'controllerPermanentLeftThisTurn':
    case 'lostLifeLastTurn':
    case 'controllerCastSpellThisTurn':
    case 'opponentOwnsCardInExile':
    case 'controllerLifeBelowStarting':
    case 'controlsAllGreatestPowerCreatures':
    case 'didntActivateLoyaltyAbilityThisTurn':
    case 'defendingPlayerControlsNoneOfSubtypes':
      return conditionHolds(
        { state, battlefield: state.battlefield, map: derivedCharacteristics(state) },
        condition,
        source,
      );
    case 'controllerLifeAtLeast':
      return state.players[controllerOf(state, source)].life >= condition.atLeast;
    case 'controllerLifeBelow':
      return state.players[controllerOf(state, source)].life < condition.fewerThan;
    case 'controllerLifeAtMost':
      return state.players[controllerOf(state, source)].life <= condition.atMost;
    case 'opponentLifeAtMost':
      return state.players[opponentOf(controllerOf(state, source))].life <= condition.atMost;
    case 'controllerLibraryAtLeast':
      return state.players[controllerOf(state, source)].library.length >= condition.atLeast;
    case 'controllerTopLibraryHasColor': {
      const top = state.players[controllerOf(state, source)].library[0];
      return top !== undefined && getObject(state, top).card.colors.includes(condition.color);
    }
    case 'countComparison':
    case 'battlefieldCountBelow':
      return conditionHolds(
        { state, battlefield: state.battlefield, map: derivedCharacteristics(state) },
        condition,
        source,
      );
    case 'controlsNoneOfSubtypes':
      return !state.battlefield.some(
        (oid) =>
          controllerOf(state, oid) === controllerOf(state, source) &&
          !(condition.another === true && oid === source) &&
          condition.subtypes.some((subtype) => hasSubtype(state, oid, subtype)),
      );
    case 'selfNotPairedWithSoulbond': {
      const partner = partnerOf(state, source);
      return partner === undefined || !abilitiesOf(state, partner).some(isSoulbondAbility);
    }
    case 'selfCounterCountBelow':
      return counterCount(getObject(state, source).counters, condition.counter) < condition.fewerThan;
    case 'selfCounterCountAtLeast':
      return counterCount(getObject(state, source).counters, condition.counter) >= condition.atLeast;
    case 'sourceKicked':
      return (getObject(state, source).kicked ?? 0) >= (condition.atLeast ?? 1);
    case 'controllerDidntLoseLifeThisTurn':
      return (state.turn.lifeLostThisTurn?.[controllerOf(state, source)] ?? 0) === 0;
    case 'controllerDrewCardsThisTurnAtLeast':
      return (state.turn.cardsDrawnThisTurn?.[controllerOf(state, source)] ?? 0) >= condition.atLeast;
    case 'opponentLostLifeThisTurnAtLeast':
      return (
        (state.turn.lifeLostThisTurn?.[opponentOf(controllerOf(state, source))] ?? 0) >= condition.atLeast
      );
    case 'tributeNotPaid':
      return getObject(state, source).tributePaid === false;
    case 'manaColorSpent':
      return getObject(state, source).manaColorsSpent?.includes(condition.color) === true;
    case 'selfUntapped':
      return !getObject(state, source).tapped;
    case 'selfDidntAttackThisTurn': {
      const incarnation = getObject(state, source).incarnation ?? 0;
      return !(state.turn.attackedThisTurn ?? []).some(
        (entry) => entry.oid === source && entry.incarnation === incarnation,
      );
    }
    case 'selfNotEquipped': {
      return !state.battlefield.some((candidate) => {
        const attachment = getObject(state, candidate);
        return attachment.attachedTo === source && hasSubtype(state, candidate, 'Equipment');
      });
    }
    case 'defendingPlayerIsPoisoned': {
      const controller = controllerOf(state, source);
      const targetDefender = state.combat?.attacks.find((attack) => attack.oid === source)?.defender;
      const defender = typeof targetDefender === 'number' ? targetDefender : opponentOf(controller);
      return (state.players[defender]?.poison ?? 0) > 0;
    }
    case 'enchantedCreatureUntapped': {
      const sourceObject = getObject(state, source);
      const host = sourceObject.zone === 'battlefield' ? sourceObject.attachedTo : undefined;
      return (
        host !== undefined &&
        getObject(state, host).zone === 'battlefield' &&
        isCreatureObject(state, host) &&
        !getObject(state, host).tapped
      );
    }
    case 'enchantedCreaturePowerAtLeast': {
      const sourceObject = getObject(state, source);
      const host = sourceObject.zone === 'battlefield' ? sourceObject.attachedTo : undefined;
      return (
        host !== undefined &&
        getObject(state, host).zone === 'battlefield' &&
        isCreatureObject(state, host) &&
        powerOf(state, host) >= condition.atLeast
      );
    }
    case 'selfIsEnchanted':
      return state.battlefield.some(
        (oid) => getObject(state, oid).attachedTo === source && hasSubtype(state, oid, 'Aura'),
      );
    case 'controlsOrGraveyardHasSubtype': {
      const controller = controllerOf(state, source);
      if (
        state.battlefield.some(
          (oid) => controllerOf(state, oid) === controller && hasSubtype(state, oid, condition.subtype),
        )
      ) {
        return true;
      }
      return state.players[controller].graveyard.some((gyOid) =>
        getObject(state, gyOid).card.subtypes.includes(condition.subtype),
      );
    }
    case 'controllerGainedLifeThisTurn':
      return (state.turn.playersWhoGainedLifeThisTurn ?? []).includes(controllerOf(state, source));
    case 'noCreatureDiedUnderYourControlThisTurn': {
      const controller = controllerOf(state, source);
      return !(state.turn.battlefieldDeparturesThisTurn ?? []).some(
        (d) => d.controller === controller && d.creature && d.died,
      );
    }
    case 'castNoncreatureSpellThisTurn':
      return (state.turn.playersWhoCastNoncreatureSpellThisTurn ?? []).includes(controllerOf(state, source));
    case 'opponentPoisoned':
      return (state.players[opponentOf(controllerOf(state, source))].poison ?? 0) > 0;
    case 'opponentNotPoisoned':
      return (state.players[opponentOf(controllerOf(state, source))].poison ?? 0) === 0;
    case 'selfPowerAtLeast':
      return powerOf(state, source) >= condition.atLeast;
    case 'controlsAnyLandSubtype': {
      const controller = controllerOf(state, source);
      return state.battlefield.some(
        (oid) =>
          controllerOf(state, oid) === controller &&
          condition.landTypes.some((landType) => hasSubtype(state, oid, landType)),
      );
    }
    case 'controlsCreaturePowerAtLeast': {
      const controller = controllerOf(state, source);
      return state.battlefield.some(
        (oid) =>
          controllerOf(state, oid) === controller &&
          isCreatureObject(state, oid) &&
          powerOf(state, oid) >= condition.power,
      );
    }
    case 'handSizeEquals': {
      const controller = controllerOf(state, source);
      return state.players[controller].hand.length === condition.count;
    }
    case 'controlsLegendaryCreature': {
      const controller = controllerOf(state, source);
      return state.battlefield.some(
        (oid) =>
          controllerOf(state, oid) === controller &&
          isCreatureObject(state, oid) &&
          characteristicsOf(state, oid).supertypes.includes('legendary'),
      );
    }
    case 'selfTapped': {
      const obj = lookupObject(state.objects, source);
      return obj?.zone === 'battlefield' && obj.tapped === true;
    }
    case 'controlsDifferentNamedLandsAtLeast': {
      const controller = controllerOf(state, source);
      const names = new Set<string>();
      for (const oid of state.battlefield) {
        if (controllerOf(state, oid) === controller && hasCardType(state, oid, 'land')) {
          names.add(characteristicsOf(state, oid).name);
        }
      }
      return names.size >= condition.count;
    }
    case 'hasCitysBlessing': {
      const controller = controllerOf(state, source);
      const has = state.citysBlessing?.includes(controller) === true;
      return condition.negated === true ? !has : has;
    }
    case 'selfIsCreature':
      return isCreatureObject(state, source);
    case 'defendingPlayerIsYou':
      return state.combat !== null && state.turn.active !== controllerOf(state, source);
    case 'selfEnteredThisTurnOrControlsBasicLand': {
      const obj = lookupObject(state.objects, source);
      if (obj?.zone === 'battlefield' && obj.enteredTurn === state.turn.number) {
        return true;
      }
      const controller = controllerOf(state, source);
      return state.battlefield.some((oid) => {
        if (controllerOf(state, oid) !== controller || !hasCardType(state, oid, 'land')) return false;
        return characteristicsOf(state, oid).supertypes.includes('basic');
      });
    }
    case 'opponentDiscardedThisTurn': {
      const opp = opponentOf(controllerOf(state, source));
      return (state.turn.discardedThisTurn ?? []).some((entry) => entry.player === opp);
    }
    case 'sourceIsSaddled': {
      const obj = lookupObject(state.objects, source);
      return obj?.saddledThisTurn === true;
    }
    case 'beforeAttackersDeclared': {
      const step = state.turn.step;
      return step === 'upkeep' || step === 'draw' || step === 'precombatMain' || step === 'beginCombat';
    }
    case 'combatAfterBlockersDeclared': {
      const step = state.turn.step;
      return (
        state.combat !== null &&
        (step === 'declareBlockers' || step === 'combatDamage' || step === 'endCombat')
      );
    }
    case 'kickedWithBranch': {
      const obj = lookupObject(state.objects, source);
      if (obj === undefined) return false;
      if (condition.branch === 'twice') {
        return obj.kickerBranch === 'both' || (obj.kicked ?? 0) >= 2;
      }
      if (obj.kickerBranch === 'both') return true;
      if (condition.branch === 'first') {
        return obj.kickerBranch === 'first' || (obj.kickerBranch === undefined && (obj.kicked ?? 0) >= 1);
      }
      return obj.kickerBranch === 'second';
    }
    case 'noCreatureDiedThisTurn':
      return (
        !(state.turn.battlefieldDeparturesThisTurn ?? []).some((d) => d.creature && d.died) &&
        (state.turn.creaturesPutIntoGraveyardThisTurn ?? []).length === 0
      );
    case 'noCreatureAttackedThisTurn':
      return state.turn.playersWhoAttackedWithCreatureThisTurn.length === 0;
    case 'sourceWasCast': {
      const obj = lookupObject(state.objects, source);
      return obj?.castFromHand === true || obj?.kicked !== undefined || obj?.manaColorsSpent !== undefined;
    }
    case 'castOrActivatedFromGraveyardThisTurn': {
      const controller = controllerOf(state, source);
      return (
        (state.turn.spellsCastThisTurn?.[controller] ?? 0) > 0 &&
        state.players[controller].graveyard.length > 0
      );
    }
    case 'triggeringPlayerHandAtLeast':
      return state.players[state.turn.active].hand.length >= condition.atLeast;
    case 'twoOrMorePlayersLost':
      return false;
    case 'createdTokenThisTurn': {
      const controller = controllerOf(state, source);
      return state.turn.tokensCreatedThisTurn?.[controller] === true;
    }
    case 'chosenSiegeMode': {
      const obj = lookupObject(state.objects, source);
      return obj?.chosenSiegeMode === condition.mode;
    }
    case 'yourTurnAndOpponentLostLifeThisTurn': {
      const controller = controllerOf(state, source);
      return state.turn.active === controller && state.turn.lifeLostThisTurn[opponentOf(controller)] >= 1;
    }
    case 'selfDealtDamageToOpponentThisTurn': {
      const opp = opponentOf(controllerOf(state, source));
      const inc = lookupObject(state.objects, source)?.incarnation ?? 0;
      return (state.turn.creaturesThatDamagedPlayerThisTurn?.[opp] ?? []).includes(
        `${String(source)}:${String(inc)}`,
      );
    }
    case 'triggeringCreatureEnteredThisTurn':
      return (state.turn.permanentsEnteredThisTurn ?? []).length > 0;
    case 'youCreatedTokenThisTurn':
      return (state.turn.playersWhoCreatedTokenThisTurn ?? []).includes(controllerOf(state, source));
    case 'triggeringPlayerHandAtMost':
      return state.players[state.turn.active].hand.length <= condition.atMost;
    case 'selfHasCounter': {
      const obj = lookupObject(state.objects, source);
      return obj !== undefined && counterCount(obj.counters, condition.counter) > 0;
    }
    case 'hasMaxSpeed':
      return (state.speed?.[controllerOf(state, source)] ?? 0) >= 4;
    case 'castFromNonHand': {
      const obj = lookupObject(state.objects, source);
      return obj !== undefined && obj.castFromHand !== true;
    }
    case 'permanentPutIntoGraveyardFromBattlefieldThisTurn':
      return (state.turn.battlefieldDeparturesThisTurn ?? []).some((d) => d.died);
    case 'controlsOtherEnchantmentsAtLeast': {
      const controller = controllerOf(state, source);
      const count = state.battlefield.filter(
        (oid) =>
          oid !== source && controllerOf(state, oid) === controller && hasCardType(state, oid, 'enchantment'),
      ).length;
      return count >= condition.count;
    }
    case 'notDealtCombatDamageSinceLastTurn': {
      const controller = controllerOf(state, source);
      return !(state.turn.combatDamageCreaturesByPlayerThisTurn ?? []).some(
        (entry) => entry.recipient === controller,
      );
    }
    case 'delirium': {
      const controller = controllerOf(state, source);
      const types = new Set<string>();
      for (const oid of state.players[controller].graveyard) {
        const obj = lookupObject(state.objects, oid);
        if (obj === undefined) continue;
        for (const t of printedCardTypes(obj.card)) types.add(t);
      }
      return types.size >= 4;
    }
    case 'notTriggeringPlayersTurn': {
      const tc = state.stack[state.stack.length - 1]?.triggerContext;
      const tp =
        tc !== null && tc !== undefined && 'triggeringPlayer' in tc
          ? (tc.triggeringPlayer ?? state.turn.active)
          : state.turn.active;
      return state.turn.active !== tp;
    }
    case 'controlsNoUntappedLands': {
      const controller = controllerOf(state, source);
      return !state.battlefield.some(
        (oid) =>
          controllerOf(state, oid) === controller &&
          hasCardType(state, oid, 'land') &&
          lookupObject(state.objects, oid)?.tapped !== true,
      );
    }
    case 'artifactEnteredUnderYourControlThisTurn':
      return state.turn.artifactEnteredThisTurn?.[controllerOf(state, source)] === true;
    case 'cardLeftYourGraveyardThisTurn':
      return state.turn.cardLeftGraveyardThisTurn?.[controllerOf(state, source)] === true;
    case 'triggeringSpellNoColoredManaSpent': {
      const spellEntry = [...state.stack].reverse().find((s) => s.ability === null);
      if (spellEntry === undefined) return false;
      return (lookupObject(state.objects, spellEntry.oid)?.manaColorsSpent?.length ?? 0) === 0;
    }
    case 'triggeringCreatureHadCounters': {
      const tc = state.stack[state.stack.length - 1]?.triggerContext;
      const trigOid =
        tc !== null && tc !== undefined && 'triggeringCreature' in tc ? tc.triggeringCreature : undefined;
      if (trigOid === undefined) return false;
      const obj = lookupObject(state.objects, trigOid);
      if (obj === undefined) return false;
      const bag = obj.zone === 'battlefield' ? obj.counters : obj.lastKnownCounters;
      if (bag === undefined) return false;
      if (condition.counter !== undefined) return (bag[condition.counter] ?? 0) > 0;
      return Object.values(bag).some((v) => (v ?? 0) > 0);
    }
    case 'anyGraveyardAtLeast':
      return (
        state.players[0].graveyard.length >= condition.atLeast ||
        state.players[1].graveyard.length >= condition.atLeast
      );
    case 'lessLifeThanOpponent': {
      const controller = controllerOf(state, source);
      return state.players[controller].life < state.players[opponentOf(controller)].life;
    }
    case 'fewerCreaturesThanOpponent': {
      const controller = controllerOf(state, source);
      const opp = opponentOf(controller);
      const mine = state.battlefield.filter(
        (oid) => controllerOf(state, oid) === controller && isCreatureObject(state, oid),
      ).length;
      const theirs = state.battlefield.filter(
        (oid) => controllerOf(state, oid) === opp && isCreatureObject(state, oid),
      ).length;
      return mine < theirs;
    }
    case 'controlsNamedPermanents': {
      const controller = controllerOf(state, source);
      if (condition.atLeast !== undefined && condition.names.length === 1) {
        const targetName = condition.names[0]!;
        return (
          state.battlefield.filter(
            (oid) =>
              controllerOf(state, oid) === controller &&
              characteristicsOf(state, oid).name === targetName &&
              (condition.cardType === undefined || hasCardType(state, oid, condition.cardType)),
          ).length >= condition.atLeast
        );
      }
      return condition.names.every((name) =>
        state.battlefield.some(
          (oid) =>
            controllerOf(state, oid) === controller &&
            characteristicsOf(state, oid).name === name &&
            (condition.cardType === undefined || hasCardType(state, oid, condition.cardType)),
        ),
      );
    }
    case 'controlsCreatureWithGreatestPower': {
      const controller = controllerOf(state, source);
      let maxPower = -Infinity;
      let youControlMax = false;
      for (const oid of state.battlefield) {
        if (!isCreatureObject(state, oid)) continue;
        const p = powerOf(state, oid);
        const c = controllerOf(state, oid);
        if (p > maxPower) {
          maxPower = p;
          youControlMax = c === controller;
        } else if (p === maxPower && c === controller) {
          youControlMax = true;
        }
      }
      return maxPower > -Infinity && youControlMax;
    }
    case 'sourcePowerAtLeast':
      return characteristicsOf(state, source).power >= condition.atLeast;
    case 'enchantedPermanentTapped': {
      const attached = lookupObject(state.objects, source)?.attachedTo;
      return attached !== undefined && lookupObject(state.objects, attached)?.tapped === true;
    }
    case 'opponentHadAnotherLandEnterThisTurn': {
      const opp = opponentOf(controllerOf(state, source));
      return (state.turn.landsEnteredThisTurnByPlayer?.[opp] ?? 0) >= 2;
    }
    case 'defendingPlayerControlsArtifact': {
      const opp = opponentOf(controllerOf(state, source));
      return state.battlefield.some(
        (oid) => controllerOf(state, oid) === opp && hasCardType(state, oid, 'artifact'),
      );
    }
    case 'notYourTurn':
      return state.turn.active !== controllerOf(state, source);
    case 'moreLifeThanOpponent': {
      const controller = controllerOf(state, source);
      return state.players[controller].life > state.players[opponentOf(controller)].life;
    }
    case 'controllerLifeEquals':
      return state.players[controllerOf(state, source)].life === condition.amount;
    case 'secondCreatureSpellThisTurn': {
      const controller = controllerOf(state, source);
      return (state.turn.creatureSpellsCastThisTurn?.[controller] ?? 0) === 2;
    }
    case 'controlsMoreCreaturesThanSpellController': {
      const controller = controllerOf(state, source);
      const opp = opponentOf(controller);
      const mine = state.battlefield.filter(
        (oid) => controllerOf(state, oid) === controller && hasCardType(state, oid, 'creature'),
      ).length;
      const theirs = state.battlefield.filter(
        (oid) => controllerOf(state, oid) === opp && hasCardType(state, oid, 'creature'),
      ).length;
      return mine > theirs;
    }
    case 'topLibraryCardType': {
      const controller = controllerOf(state, source);
      const topOid = state.players[controller].library[0];
      if (topOid === undefined) return false;
      const topObj = getObject(state, topOid);
      return printedCardCharacteristics(topObj.card, controller).cardTypes.includes(condition.cardType);
    }
    case 'controllerLifeGainedThisTurnAtLeast':
      return (state.turn.lifeGainedThisTurn?.[controllerOf(state, source)] ?? 0) >= condition.atLeast;
    case 'controllerLifeAtLeastStartingLife':
      return state.players[controllerOf(state, source)].life >= state.config.startingLife;
    case 'selfHasKeywordAbility':
      return characteristicsOf(state, source).keywordAbilities.some(
        (ability) => ability.kind === condition.keywordAbility,
      );
    case 'controlsCreatureNamed':
      return state.battlefield.some(
        (oid) =>
          controllerOf(state, oid) === controllerOf(state, source) &&
          isCreatureObject(state, oid) &&
          getObject(state, oid).card.name === condition.name,
      );
    case 'controlsNoCreatureNamed':
      return !state.battlefield.some(
        (oid) =>
          controllerOf(state, oid) === controllerOf(state, source) &&
          isCreatureObject(state, oid) &&
          getObject(state, oid).card.name === condition.name,
      );
    case 'enchantedEquipmentAttachedToCreature': {
      const equipOid = getObject(state, source).attachedTo;
      if (equipOid === undefined || equipOid === null) return false;
      const equipObj = getObject(state, equipOid);
      if (
        equipObj.zone !== 'battlefield' ||
        equipObj.attachedTo === undefined ||
        equipObj.attachedTo === null
      ) {
        return false;
      }
      const hostObj = getObject(state, equipObj.attachedTo);
      return hostObj.zone === 'battlefield' && isCreatureObject(state, equipObj.attachedTo);
    }
    case 'spellMastery': {
      const controller = controllerOf(state, source);
      return (
        state.players[controller].graveyard.filter((oid) => {
          const card = getObject(state, oid).card;
          return card !== undefined && (card.kind === 'instant' || card.kind === 'sorcery');
        }).length >= 2
      );
    }
    case 'opponentControlsMoreLands': {
      const controller = controllerOf(state, source);
      const opp = opponentOf(controller);
      const mine = state.battlefield.filter(
        (oid) => controllerOf(state, oid) === controller && hasCardType(state, oid, 'land'),
      ).length;
      const theirs = state.battlefield.filter(
        (oid) => controllerOf(state, oid) === opp && hasCardType(state, oid, 'land'),
      ).length;
      return theirs > mine;
    }
    case 'controlsAnotherNamedPermanent': {
      const controller = controllerOf(state, source);
      return state.battlefield.some(
        (oid) =>
          oid !== source &&
          controllerOf(state, oid) === controller &&
          characteristicsOf(state, oid).name === condition.name &&
          (condition.cardType === undefined || hasCardType(state, oid, condition.cardType)),
      );
    }
    case 'selfEnteredThisTurn': {
      const obj = getObject(state, source);
      return obj.enteredTurn === state.turn.number;
    }
    case 'selfDealtDamageAtLeastThisTurn': {
      const obj = getObject(state, source);
      const key = `${source}:${String(obj.incarnation ?? 0)}`;
      return (state.turn.sourceDamageDealtThisTurn?.[key] ?? 0) >= condition.atLeast;
    }
    case 'lastTurnSpellsAtLeastByOnePlayer':
      return condition.atLeast <= 2 ? state.turn.previousTurnSpells === 'twoOrMoreByOnePlayer' : false;
    case 'sourceAndOthersAttackedThisCombat': {
      const obj = getObject(state, source);
      const list = state.turn.attackedThisCombat ?? [];
      const selfAttacked = list.some(
        (entry) => entry.oid === source && entry.incarnation === (obj.incarnation ?? 0),
      );
      if (!selfAttacked) return false;
      return list.filter((entry) => entry.oid !== source).length >= condition.atLeastOthers;
    }
    case 'castFromHand':
      return getObject(state, source).castFromHand === true;
    case 'controlsAnotherSubtype': {
      const controller = controllerOf(state, source);
      return state.battlefield.some(
        (oid) =>
          oid !== source &&
          controllerOf(state, oid) === controller &&
          (condition.nontoken !== true || !getObject(state, oid).token) &&
          hasSubtype(state, oid, condition.subtype),
      );
    }
    case 'controlsAnotherSubtypeOrSubtype': {
      const controller = controllerOf(state, source);
      return state.battlefield.some(
        (oid) =>
          controllerOf(state, oid) === controller &&
          ((oid !== source && hasSubtype(state, oid, condition.anotherSubtype)) ||
            hasSubtype(state, oid, condition.orSubtype)),
      );
    }
    case 'controllerGraveyardAtLeast': {
      const controller = controllerOf(state, source);
      return state.players[controller].graveyard.length >= condition.atLeast;
    }
    case 'controlsPlaneswalkerSubtype': {
      const controller = controllerOf(state, source);
      return state.battlefield.some(
        (oid) =>
          controllerOf(state, oid) === controller &&
          hasCardType(state, oid, 'planeswalker') &&
          characteristicsOf(state, oid).subtypes.includes(condition.subtype),
      );
    }
    case 'yourTurnBeforeAttackers': {
      const controller = controllerOf(state, source);
      const { active, step } = state.turn;
      return (
        active === controller &&
        (step === 'untap' ||
          step === 'upkeep' ||
          step === 'draw' ||
          step === 'precombatMain' ||
          step === 'beginCombat')
      );
    }
    case 'eachPlayerHasNoCardsInHand':
      return state.players[0].hand.length === 0 && state.players[1].hand.length === 0;
    case 'controlledCreaturesTotalPowerAtLeast': {
      const controller = controllerOf(state, source);
      const total = state.battlefield.reduce(
        (sum, oid) =>
          controllerOf(state, oid) === controller && isCreatureObject(state, oid)
            ? sum + powerOf(state, oid)
            : sum,
        0,
      );
      return total >= condition.threshold;
    }
    case 'anyLibraryAtMost':
      return (
        state.players[0].library.length <= condition.threshold ||
        state.players[1].library.length <= condition.threshold
      );
    case 'opponentDealtDamageThisTurnAtLeast': {
      const opp = opponentOf(controllerOf(state, source));
      return (state.turn.damageDealtToPlayersThisTurn?.[opp] ?? 0) >= condition.threshold;
    }
    case 'attackedWithCreaturesThisTurnAtLeast': {
      const controller = controllerOf(state, source);
      return (state.turn.attackersDeclaredCountThisTurn?.[controller] ?? 0) >= condition.threshold;
    }
    case 'sourceExiledCardsAtLeast':
      return (getObject(state, source).linkedExile?.length ?? 0) >= condition.threshold;
    case 'wonLastClash':
      return state.turn.lastClashWon === true;
    case 'selfDevouredCreature':
      return (getObject(state, source).devouredCount ?? 0) > 0;
    case 'wasForetold':
      return getObject(state, source).wasForetold === true;
    case 'castFromExile':
      return getObject(state, source).castFromExile === true;
    case 'controlsCommander': {
      const controller = controllerOf(state, source);
      if (state.commander === undefined) return false;
      return state.commander.cards.some((cmdOid) => {
        const obj = lookupObject(state.objects, cmdOid);
        return obj?.zone === 'battlefield' && controllerOf(state, cmdOid) === controller;
      });
    }
    case 'controlSameNameLandsAtLeast': {
      const controller = controllerOf(state, source);
      const counts = new Map<string, number>();
      for (const oid of state.battlefield) {
        if (controllerOf(state, oid) !== controller || !hasCardType(state, oid, 'land')) continue;
        const name = characteristicsOf(state, oid).name;
        const next = (counts.get(name) ?? 0) + 1;
        if (next >= condition.count) return true;
        counts.set(name, next);
      }
      return false;
    }
    case 'descendedThisTurn': {
      const controller = controllerOf(state, source);
      return state.descendedThisTurn?.includes(controller) === true;
    }
    case 'selfNotAttackingOrBlocking': {
      const attacking = state.combat.attacks.some((a) => a.oid === source);
      const blocking = state.combat.blocks.some((b) => b.blockers.includes(source));
      return !attacking && !blocking;
    }
    case 'doesNotControlRingBearer': {
      const controller = controllerOf(state, source);
      return ringBearerOf(state, controller) === null;
    }
    case 'selfIsRingBearer':
      return isRingBearer(state, source);
    case 'ringTemptedAtLeast': {
      const controller = controllerOf(state, source);
      return ringTemptsCountOf(state, controller) >= condition.count;
    }
    case 'playedLandThisTurn': {
      const controller = controllerOf(state, source);
      return state.turn.active === controller && state.turn.landsPlayed > 0;
    }
    case 'opponentHasPoisonCountersAtLeast': {
      const controller = controllerOf(state, source);
      return (state.players[opponentOf(controller)].poison ?? 0) >= condition.atLeast;
    }
    case 'opponentControlsAtLeastMoreLandsThanYou': {
      const controller = controllerOf(state, source);
      const opp = opponentOf(controller);
      const mine = state.battlefield.filter(
        (oid) => controllerOf(state, oid) === controller && hasCardType(state, oid, 'land'),
      ).length;
      const theirs = state.battlefield.filter(
        (oid) => controllerOf(state, oid) === opp && hasCardType(state, oid, 'land'),
      ).length;
      return theirs - mine >= condition.difference;
    }
    case 'controlsCreatureToughnessAtLeast': {
      const controller = controllerOf(state, source);
      return state.battlefield.some((oid) => {
        if (controllerOf(state, oid) !== controller || !isCreatureObject(state, oid)) return false;
        const chars = characteristicsOf(state, oid);
        return chars !== undefined && chars.toughness >= condition.toughness;
      });
    }
    case 'subtypeCreatureEnteredUnderYourControlThisTurn': {
      const controller = controllerOf(state, source);
      const entered = state.turn.creaturesEnteredThisTurnOids?.[controller] ?? [];
      return entered.some((oid) => {
        const obj = lookupObject(state.objects, oid);
        if (obj === undefined) return false;
        if (obj.zone === 'battlefield') return condition.subtypes.some((s) => hasSubtype(state, oid, s));
        return condition.subtypes.some((s) => obj.card.subtypes.includes(s));
      });
    }
    case 'creaturesEnteredUnderYourControlThisTurnAtLeast': {
      const controller = controllerOf(state, source);
      return (state.turn.creaturesEnteredThisTurn?.[controller] ?? 0) >= condition.count;
    }
    case 'cardTypesInYourGraveyardAtLeast': {
      const controller = controllerOf(state, source);
      const types = new Set<CardKind>();
      for (const oid of state.players[controller].graveyard) {
        const obj = lookupObject(state.objects, oid);
        if (obj === undefined) continue;
        for (const t of printedCardTypes(obj.card)) types.add(t);
      }
      return types.size >= condition.count;
    }
    default:
      return assertNever(condition, 'liveStaticConditionHolds');
  }
}

/** Whether one current static ability reaches one current battlefield permanent. */
export function liveStaticAbilityAffects(
  state: GameState,
  ability: StaticAbility,
  source: ObjectId,
  target: ObjectId,
): boolean {
  if (ability.activeDuring === 'turnsOtherThanYours' && state.turn.active === controllerOf(state, source))
    return false;
  const condition = ability.enabledWhile ?? null;
  if (condition !== null && !liveStaticConditionHolds(state, condition, source)) return false;
  if (ability.filter?.orSelf === true && target === source) return true;
  if (ability.subtypeChosen === true) {
    const chosen = getObject(state, source).chosenCreatureType;
    if (chosen === undefined || !hasSubtype(state, target, chosen)) return false;
  }
  if (ability.subtype !== null && !hasSubtype(state, target, ability.subtype)) return false;
  if (ability.filter !== undefined && !satisfiesTargetFilter(state, target, ability.filter)) return false;
  if (ability.filter?.tapped === true && getObject(state, target).tapped !== true) return false;
  if (ability.filter?.untapped === true && getObject(state, target).tapped === true) return false;
  if (ability.filter?.attacking === true && !state.combat.attacks.some((attack) => attack.oid === target)) {
    return false;
  }
  if (ability.filter?.plusOneCounter === true && !hasPlusOneCounter(getObject(state, target).counters)) {
    return false;
  }
  if (ability.filter?.faceDown === true && getObject(state, target).faceDown !== true) {
    return false;
  }
  switch (ability.scope) {
    case 'self':
      return target === source;
    case 'creaturesYouControl':
      return (
        hasCardType(state, target, 'creature') && controllerOf(state, target) === controllerOf(state, source)
      );
    case 'otherCreaturesYouControl':
      return (
        target !== source &&
        hasCardType(state, target, 'creature') &&
        controllerOf(state, target) === controllerOf(state, source)
      );
    case 'landsYouControl':
      return (
        hasCardType(state, target, 'land') && controllerOf(state, target) === controllerOf(state, source)
      );
    case 'permanentsYouControl':
      return (
        controllerOf(state, target) === controllerOf(state, source) &&
        (ability.filter?.cardTypes === undefined ||
          ability.filter.cardTypes.some((kind) => hasCardType(state, target, kind)))
      );
    case 'otherPermanentsYouControl':
      return (
        target !== source &&
        controllerOf(state, target) === controllerOf(state, source) &&
        (ability.filter?.cardTypes === undefined ||
          ability.filter.cardTypes.some((kind) => hasCardType(state, target, kind)))
      );
    case 'creaturesOpponentsControl':
      return (
        hasCardType(state, target, 'creature') && controllerOf(state, target) !== controllerOf(state, source)
      );
    case 'allLands':
      return hasCardType(state, target, 'land');
    case 'allCreatures':
      return hasCardType(state, target, 'creature');
    case 'allPermanents':
      return true;
    case 'pairedCreatures':
      return target === source || partnerOf(state, source) === target;
    default:
      return assertNever(ability.scope, 'liveStaticAbilityAffects');
  }
}
