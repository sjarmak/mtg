import {
  cardManaValue,
  isEmbalmAbility,
  isEternalizeAbility,
  isTriggeredManaAbility,
  manaValue,
  printedCardTypes,
  type Color,
  type StructuredTrigger,
} from '@mtg/dsl';
import { eligibleBlockers } from './combat';
import { counterCount, hasAnyCounter } from './continuous';
import { isModifiedPermanent } from './attach';
import { cardMatchesCardFilter } from './zone-filter';
import type { GameEvent } from './events';
import { creaturesEnteringDontTrigger } from './game-rules';
import { opponentOf, type ObjectId, type PlayerId } from './ids';
import {
  abilitiesOf,
  characteristicsOf,
  controllerOf,
  copiableValuesOf,
  hasCardType,
  hasSubtype,
  isCreatureObject,
  powerOf,
  toughnessOf,
  triggerBearingPermanents,
} from './layers';
import { lookupObject } from './object-table';
import { effectiveCardColors } from './families/wave21-kld-aer-helpers';
import { roomDoorForAbilityIndex } from './pareto27b-triggers-split';
import { staticPlayerRuleApplies } from './player-rules';
import { crossedChaptersForEvent } from './saga';
import type { GameState } from './state';
import { satisfiesTargetFilter, spellSatisfiesFilter } from './target-filter';
import type { DamageBatchEntry } from './trace';

type SubjectEvent = Extract<StructuredTrigger, { subject: unknown }>;
type Subjects = {
  kind: SubjectEvent['kind'];
  oids: readonly ObjectId[];
  player?: PlayerId;
  alsoLeaves?: true;
};

function objectSubjects(state: GameState, event: GameEvent): Subjects | undefined {
  switch (event.type) {
    case 'permanentEntered': {
      const enteredIsCreature = characteristicsOf(state, event.oid).cardTypes.includes('creature');
      if (
        enteredIsCreature &&
        (staticPlayerRuleApplies(state, 0, 'creaturesEnteringDontCauseTriggers') ||
          staticPlayerRuleApplies(state, 1, 'creaturesEnteringDontCauseTriggers'))
      ) {
        return undefined;
      }
      return { kind: 'enters', oids: [event.oid] };
    }
    case 'permanentSacrificed':
      return { kind: 'sacrifices', oids: [event.oid], player: event.player };
    case 'zoneChanged':
      if (event.from !== 'battlefield') return undefined;
      return event.to === 'graveyard'
        ? { kind: 'dies', oids: [event.oid], alsoLeaves: true }
        : { kind: 'leaves', oids: [event.oid] };
    case 'spellCast':
      return { kind: 'casts', oids: [event.oid], player: event.player };
    case 'attackersDeclared':
      return { kind: 'attacks', oids: event.attacks.map((attack) => attack.oid) };
    case 'blockersDeclared':
      return { kind: 'blocks', oids: [...new Set(event.blocks.flatMap((block) => block.blockers))] };
    case 'damageDealt':
      return event.combat &&
        event.amount > 0 &&
        event.target.kind === 'player' &&
        state.battlefield.includes(event.sourceOid)
        ? { kind: 'combatDamageToPlayer', oids: [event.sourceOid] }
        : undefined;
    case 'permanentTapped':
      return { kind: 'taps', oids: [event.oid] };
    case 'permanentUntapped':
      return { kind: 'untaps', oids: [event.oid] };
    case 'explored':
      return { kind: 'explores', oids: [event.oid] };
    case 'turnedFaceUp':
      return { kind: 'turnedFaceUp', oids: [event.oid] };
    default:
      return undefined;
  }
}

function controllerMatches(relation: 'you' | 'opponent' | undefined, source: PlayerId, subject: PlayerId) {
  return relation === undefined || (relation === 'you') === (source === subject);
}

function matchStructuredRule(
  state: GameState,
  event: GameEvent,
  subjects: Subjects | undefined,
  blocked: readonly ObjectId[],
  damageBatch: readonly DamageBatchEntry[] | undefined,
  oid: ObjectId,
  controller: PlayerId,
  rule: StructuredTrigger,
  index: number,
) {
  const match = { oid, structuredIndex: index, condition: 'structured' as const };
  if (rule.kind === 'draws') {
    if (rule.orSelfEnters === true && event.type === 'permanentEntered' && event.oid === oid) {
      return [match];
    }
    if (event.type !== 'cardDrawn' || !controllerMatches(rule.controller, controller, event.player)) {
      return [];
    }
    if (rule.exceptFirstInDrawStep === true) {
      const isFirstInDrawStep =
        state.turn.step === 'draw' &&
        state.turn.active === event.player &&
        (state.turn.cardsDrawnThisTurn?.[event.player] ?? 0) <= 1;
      if (isFirstInDrawStep) return [];
    }
    if (
      rule.nthCardEachTurn !== undefined &&
      (state.turn.cardsDrawnThisTurn?.[event.player] ?? 0) !== rule.nthCardEachTurn
    ) {
      return [];
    }
    return [{ ...match, triggeringPlayer: event.player }];
  }
  if (rule.kind === 'gainsLife') {
    if (
      event.type !== 'lifeChanged' ||
      (event.reason !== 'gainLife' && event.reason !== 'lifelink') ||
      !controllerMatches(rule.controller, controller, event.player)
    ) {
      return [];
    }
    if (
      rule.firstTimeEachTurn === true &&
      (state.turn.lifeGainedThisTurn?.[event.player] ?? 0) !== event.delta
    ) {
      return [];
    }
    return [{ ...match, triggeringDamageAmount: event.delta, triggeringPlayer: event.player }];
  }
  if (rule.kind === 'losesLife') {
    return event.type === 'lifeChanged' &&
      event.delta < 0 &&
      controllerMatches(rule.controller, controller, event.player)
      ? [{ ...match, triggeringDamageAmount: -event.delta }]
      : [];
  }
  if (rule.kind === 'activatesNonManaAbility') {
    if (event.type !== 'abilityActivated' || !controllerMatches(rule.controller, controller, event.player)) {
      return [];
    }
    if (
      rule.sourceCardTypes !== undefined &&
      !rule.sourceCardTypes.some((cardType) =>
        characteristicsOf(state, event.source).cardTypes.includes(cardType),
      )
    ) {
      return [];
    }
    return [{ ...match, triggeringPlayer: event.player }];
  }
  if (rule.kind === 'discards') {
    if (event.type !== 'cardsDiscarded' || !controllerMatches(rule.controller, controller, event.player)) {
      return [];
    }
    const matching = event.oids.filter((discardedOid) => {
      if (rule.other === true && discardedOid === oid) return false;
      if (rule.cardFilter === undefined) return true;
      const card = lookupObject(state.objects, discardedOid)?.card;
      if (card === undefined) return false;
      if (rule.cardFilter === 'creature') return card.kind === 'creature';
      if (rule.cardFilter === 'land') return card.kind === 'land';
      if (rule.cardFilter === 'artifact')
        return card.kind === 'artifact' || (card.kind === 'creature' && card.artifact === true);
      return card.kind !== 'creature' && card.kind !== 'land';
    });
    if (matching.length === 0) return [];
    if (rule.oneOrMore === true) {
      return [{ ...match, triggeringPlayer: event.player, triggeringDamageAmount: matching.length }];
    }
    return matching.map(() => ({ ...match, triggeringPlayer: event.player }));
  }
  if (rule.kind === 'attacksAndIsntBlocked') {
    const autoUnblocked =
      event.type === 'stepBegan' && event.step === 'declareBlockers' && eligibleBlockers(state).length === 0;
    if (event.type !== 'blockersDeclared' && !autoUnblocked) return [];
    const attacking = state.combat.attacks.find((a) => a.oid === oid);
    if (attacking === undefined) return [];
    const isBlocked =
      event.type === 'blockersDeclared' &&
      event.blocks.some((b) => b.attacker === oid && b.blockers.length > 0);
    if (isBlocked) return [];
    const defendingPlayer =
      typeof attacking.defender === 'number' ? attacking.defender : opponentOf(controller);
    return [{ ...match, triggeringPlayer: defendingPlayer }];
  }
  if (rule.kind === 'activatesEmbalmOrEternalize') {
    if (event.type !== 'abilityActivated' || !controllerMatches(rule.controller, controller, event.player)) {
      return [];
    }
    const obj = lookupObject(state.objects, event.oid);
    const activated = obj?.card.abilities[event.index];
    if (activated === undefined || (!isEmbalmAbility(activated) && !isEternalizeAbility(activated))) {
      return [];
    }
    return [{ ...match, triggeringPlayer: event.player }];
  }
  if (rule.kind === 'phase') {
    if (rule.ifExiledWithCounter !== undefined) {
      const obj = lookupObject(state.objects, oid);
      if (obj?.zone !== 'exile' || counterCount(obj.counters, rule.ifExiledWithCounter) < 1) {
        return [];
      }
    }
    if (rule.step === 'eachMain') {
      return event.type === 'stepBegan' &&
        (event.step === 'precombatMain' || event.step === 'postcombatMain') &&
        controllerMatches(rule.controller, controller, event.active)
        ? [{ ...match, triggeringPlayer: event.active }]
        : [];
    }
    const expectedStep = rule.step === 'firstMain' ? 'precombatMain' : rule.step;
    return event.type === 'stepBegan' &&
      event.step === expectedStep &&
      controllerMatches(rule.controller, controller, event.active)
      ? [{ ...match, triggeringPlayer: event.active }]
      : [];
  }
  if (rule.kind === 'attackersDeclared') {
    if (event.type !== 'attackersDeclared' || !controllerMatches(rule.controller, controller, event.player)) {
      return [];
    }
    if (rule.totalPowerAtLeast !== undefined) {
      let totalPower = 0;
      for (const bOid of state.battlefield) {
        if (controllerOf(state, bOid) === event.player && isCreatureObject(state, bOid)) {
          totalPower += Math.max(0, powerOf(state, bOid));
        }
      }
      if (totalPower < rule.totalPowerAtLeast) return [];
    }
    const matchingAttacks = event.attacks.filter((a) => {
      if (rule.keyword !== undefined && !characteristicsOf(state, a.oid).keywords.includes(rule.keyword)) {
        return false;
      }
      if (
        rule.subtypes !== undefined &&
        rule.subtypes.length > 0 &&
        !rule.subtypes.some((s) => hasSubtype(state, a.oid, s))
      ) {
        return false;
      }
      if (rule.legendaryOnly === true && !characteristicsOf(state, a.oid).supertypes.includes('legendary')) {
        return false;
      }
      if (rule.attacksAPlayer === true && typeof a.defender !== 'number') {
        return false;
      }
      return true;
    });
    if (rule.exactlyCount !== undefined) {
      return matchingAttacks.length === rule.exactlyCount
        ? [
            {
              ...match,
              triggeringPlayer: opponentOf(event.player),
              triggeringDamageAmount: matchingAttacks.length,
            },
          ]
        : [];
    }
    return matchingAttacks.length >= (rule.minAttackers ?? 1)
      ? [
          {
            ...match,
            triggeringPlayer: opponentOf(event.player),
            triggeringDamageAmount: matchingAttacks.length,
          },
        ]
      : [];
  }
  if (rule.kind === 'becomesTarget') {
    if (rule.orSelfAttacks === true && event.type === 'attackersDeclared') {
      return event.attacks.some((attack) => attack.oid === oid)
        ? [{ ...match, triggeringCreature: oid }]
        : [];
    }
    if (rule.firstTimeEachTurn === true) {
      const inc = lookupObject(state.objects, oid)?.incarnation ?? 0;
      const onceKey = `${String(oid)}:${String(inc)}:${String(index)}`;
      if ((state.turn.triggeredOnceThisTurn ?? []).includes(onceKey)) return [];
    }
    const isSpell = event.type === 'spellCast' || event.type === 'spellCopied';
    const isAbility = event.type === 'abilityActivated' || event.type === 'triggerTargetsChosen';
    if (!isSpell && !(isAbility && rule.fromSpellOnly !== true)) return [];
    const stackEntry = state.stack.find((item) => item.oid === event.oid);
    const actorPlayer =
      event.type === 'triggerTargetsChosen'
        ? stackEntry?.controller
        : (stackEntry?.controller ?? event.player);
    if (actorPlayer === undefined) return [];
    if (rule.byOpponent === true && actorPlayer === controller) return [];
    if (rule.byController !== undefined && !controllerMatches(rule.byController, controller, actorPlayer)) {
      return [];
    }
    const targetList = [
      ...event.targets.filter((t): t is NonNullable<typeof t> => t !== null),
      ...('multiTargets' in event && event.multiTargets !== undefined
        ? Object.values(event.multiTargets).flat()
        : Object.values(stackEntry?.multiTargets ?? {}).flat()),
    ];
    const targetedOids = [
      ...new Set(
        targetList
          .filter((t): t is { readonly kind: 'permanent'; readonly oid: ObjectId } => t.kind === 'permanent')
          .map((t) => t.oid),
      ),
    ];
    if (rule.youOrPermanent === true) {
      const targetsYou = targetList.some((t) => t.kind === 'player' && t.player === controller);
      const targetsYourPerm = targetedOids.some(
        (subject) =>
          lookupObject(state.objects, subject)?.zone === 'battlefield' &&
          controllerOf(state, subject) === controller,
      );
      return targetsYou || targetsYourPerm
        ? [{ ...match, triggeringPlayer: actorPlayer, triggeringStackObject: event.oid }]
        : [];
    }
    const { self, other, controller: relation, filter } = rule.subject;
    return targetedOids.flatMap((subject) => {
      const obj = lookupObject(state.objects, subject);
      if (obj === undefined || obj.zone !== 'battlefield') return [];
      const matches =
        (!self || subject === oid) &&
        (!other || subject !== oid) &&
        controllerMatches(relation, controller, controllerOf(state, subject)) &&
        satisfiesTargetFilter(state, subject, filter);
      return matches
        ? [
            {
              ...match,
              triggeringCreature: subject,
              triggeringCreatureIncarnation: obj.incarnation ?? 0,
              triggeringPlayer: actorPlayer,
              triggeringStackObject: event.oid,
            },
          ]
        : [];
    });
  }
  if (rule.kind === 'scry') {
    const mode = rule.mode ?? 'scry';
    const isScry = event.type === 'cardsScried' && (mode === 'scry' || mode === 'scryOrSurveil');
    const isSurveil = event.type === 'cardsSurveilled' && (mode === 'surveil' || mode === 'scryOrSurveil');
    if ((!isScry && !isSurveil) || !controllerMatches(rule.controller, controller, event.player)) {
      return [];
    }
    if (rule.firstTimeEachTurn === true) {
      const inc = lookupObject(state.objects, oid)?.incarnation ?? 0;
      const onceKey = `${String(oid)}:${String(inc)}:${String(index)}`;
      if ((state.turn.triggeredOnceThisTurn ?? []).includes(onceKey)) return [];
    }
    return [{ ...match, triggeringDamageAmount: event.count, triggeringPlayer: event.player }];
  }
  if (rule.kind === 'damageReceived') {
    if (rule.perSource === true) {
      const perSource = new Map<ObjectId, { sourceController: PlayerId; amount: number }>();
      for (const hit of damageBatch ?? []) {
        if (hit.target.kind !== 'permanent' || hit.target.oid !== oid || (rule.combatOnly && !hit.combat))
          continue;
        const prev = perSource.get(hit.sourceOid);
        if (prev === undefined) {
          perSource.set(hit.sourceOid, { sourceController: hit.sourceController, amount: hit.amount });
        } else {
          prev.amount += hit.amount;
        }
      }
      return [...perSource.values()]
        .filter((entry) => entry.amount > 0)
        .map((entry) => ({
          ...match,
          triggeringPlayer: entry.sourceController,
          triggeringDamageAmount: entry.amount,
        }));
    }
    if (rule.subject !== undefined) {
      const { other, self, filter, nontoken, controller: relation } = rule.subject;
      const damaged = new Set<ObjectId>();
      for (const hit of damageBatch ?? []) {
        if (hit.amount <= 0 || hit.target.kind !== 'permanent' || (rule.combatOnly && !hit.combat)) continue;
        const targetOid = hit.target.oid;
        if (other && targetOid === oid) continue;
        if (self && targetOid !== oid) continue;
        if (nontoken && lookupObject(state.objects, targetOid)?.token !== false) continue;
        if (!controllerMatches(relation, controller, controllerOf(state, targetOid))) continue;
        if (!satisfiesTargetFilter(state, targetOid, filter)) continue;
        damaged.add(targetOid);
      }
      return [...damaged].map((targetOid) => ({ ...match, triggeringCreature: targetOid }));
    }
    const total = (damageBatch ?? []).reduce(
      (sum, hit) =>
        hit.target.kind === 'permanent' && hit.target.oid === oid && (!rule.combatOnly || hit.combat)
          ? sum + hit.amount
          : sum,
      0,
    );
    return total > 0 ? [{ ...match, triggeringDamageAmount: total }] : [];
  }
  if (rule.kind === 'damageDealt') {
    if (rule.combatCreatureController !== undefined) {
      const matched = (damageBatch ?? []).filter(
        (hit) =>
          hit.amount > 0 &&
          hit.combat &&
          controllerMatches(rule.combatCreatureController, controller, hit.sourceController),
      );
      if (matched.length === 0) return [];
      return matched.map((hit) => ({ ...match, triggeringDamageAmount: hit.amount }));
    }
    if (rule.source !== undefined) {
      const matched = (damageBatch ?? []).filter(
        (hit) =>
          hit.amount > 0 &&
          hit.sourceSpell !== undefined &&
          rule.source!.spellTypes.includes(hit.sourceSpell) &&
          controllerMatches(rule.source!.controller, controller, hit.sourceController),
      );
      if (matched.length === 0) return [];
      const total = matched.reduce((sum, hit) => sum + hit.amount, 0);
      return [{ ...match, triggeringDamageAmount: total }];
    }
    const total = (damageBatch ?? []).reduce(
      (sum, hit) => (hit.sourceOid === oid && (!rule.combatOnly || hit.combat) ? sum + hit.amount : sum),
      0,
    );
    return total > 0 ? [{ ...match, triggeringDamageAmount: total }] : [];
  }
  if (rule.kind === 'hauntedCreatureDies') {
    if (rule.orSelfEnters === true && event.type === 'permanentEntered' && event.oid === oid) {
      return [match];
    }
    return [];
  }
  if (rule.kind === 'countersPlaced') {
    if (
      event.type !== 'countersPlaced' ||
      (rule.anyCounter !== true && rule.counter !== undefined && event.counter !== rule.counter) ||
      event.count <= 0
    ) {
      return [];
    }
    if (rule.placer !== undefined && !controllerMatches(rule.placer, controller, event.by)) {
      return [];
    }
    const subject = event.oid;
    const { other, self, orEnchanted, filter, nontoken, controller: relation } = rule.subject;
    const sourceAttachedTo = orEnchanted === true ? lookupObject(state.objects, oid)?.attachedTo : undefined;
    const matches =
      (filter.orSelf && subject === oid) ||
      (self === true &&
        orEnchanted === true &&
        sourceAttachedTo !== undefined &&
        subject === sourceAttachedTo) ||
      ((!other || subject !== oid) &&
        (!self || subject === oid) &&
        (!nontoken || lookupObject(state.objects, subject)?.token === false) &&
        controllerMatches(relation, controller, controllerOf(state, subject)) &&
        satisfiesTargetFilter(state, subject, filter));
    if (!matches) return [];
    const recipient = lookupObject(state.objects, subject);
    return [
      {
        ...match,
        triggeringDamageAmount: event.count,
        triggeringCreature: subject,
        triggeringCreatureIncarnation: recipient?.incarnation ?? 0,
      },
    ];
  }
  if (rule.kind === 'crewsVehicle') {
    if (event.type !== 'creatureCrewedVehicle' || event.crewOid !== oid) return [];
    const vehicle = lookupObject(state.objects, event.vehicleOid);
    return [
      {
        ...match,
        triggeringCreature: event.vehicleOid,
        triggeringCreatureIncarnation: vehicle?.incarnation ?? 0,
      },
    ];
  }
  if (rule.kind === 'enchantedPlayerUpkeep') {
    const enchantedPlayer = lookupObject(state.objects, oid)?.attachedToPlayer;
    if (event.type !== 'stepBegan' || event.step !== 'upkeep' || enchantedPlayer !== event.active) return [];
    return [{ ...match, triggeringPlayer: event.active }];
  }
  if (rule.kind === 'enchantedPlayerPermanentEnters') {
    const enchantedPlayer = lookupObject(state.objects, oid)?.attachedToPlayer;
    if (event.type !== 'permanentEntered' || enchantedPlayer === undefined) return [];
    if (controllerOf(state, event.oid) !== enchantedPlayer) return [];
    if (!hasCardType(state, event.oid, rule.cardType)) return [];
    const enteredObj = lookupObject(state.objects, event.oid);
    return [
      {
        ...match,
        triggeringPlayer: enchantedPlayer,
        triggeringCreature: event.oid,
        triggeringCreatureIncarnation: enteredObj?.incarnation ?? 0,
      },
    ];
  }
  if (rule.kind === 'enchantedPlayerIsAttacked') {
    const enchantedPlayer = lookupObject(state.objects, oid)?.attachedToPlayer;
    if (event.type !== 'attackersDeclared' || enchantedPlayer === undefined) return [];
    const attackingPlayer = event.attacks.some((a) => a.defender === enchantedPlayer);
    if (!attackingPlayer) return [];
    return [{ ...match, triggeringPlayer: event.player }];
  }
  if (rule.kind === 'creatureAttacksEnchantedPlayer') {
    const enchantedPlayer = lookupObject(state.objects, oid)?.attachedToPlayer;
    if (event.type !== 'attackersDeclared' || enchantedPlayer === undefined) return [];
    return event.attacks
      .filter((a) => a.defender === enchantedPlayer)
      .map((a) => ({
        ...match,
        triggeringPlayer: event.player,
        triggeringCreature: a.oid,
        triggeringCreatureIncarnation: lookupObject(state.objects, a.oid)?.incarnation ?? 0,
      }));
  }
  if (rule.kind === 'enchantedPlayerCastsSpell') {
    const enchantedPlayer = lookupObject(state.objects, oid)?.attachedToPlayer;
    if (enchantedPlayer === undefined) return [];
    if (event.type === 'spellCast' && event.player === enchantedPlayer) {
      if (rule.nonFirstOrCopy === true && (state.turn.spellsCastThisTurn?.[enchantedPlayer] ?? 0) <= 1) {
        return [];
      }
      return [{ ...match, triggeringPlayer: enchantedPlayer }];
    }
    if (rule.nonFirstOrCopy === true && event.type === 'spellCopied' && event.player === enchantedPlayer) {
      return [{ ...match, triggeringPlayer: enchantedPlayer }];
    }
    return [];
  }
  if (rule.kind === 'enchantedPlayerLosesGame') {
    const enchantedPlayer = lookupObject(state.objects, oid)?.attachedToPlayer;
    if (event.type !== 'playerLost' || enchantedPlayer !== event.player) return [];
    return [{ ...match, triggeringPlayer: enchantedPlayer }];
  }
  if (rule.kind === 'enchantedPlayerDrawsCard') {
    const enchantedPlayer = lookupObject(state.objects, oid)?.attachedToPlayer;
    if (event.type !== 'cardDrawn' || enchantedPlayer !== event.player) return [];
    return [{ ...match, triggeringPlayer: enchantedPlayer }];
  }
  if (rule.kind === 'enchantedPlayerNontokenCreatureDies') {
    const enchantedPlayer = lookupObject(state.objects, oid)?.attachedToPlayer;
    if (event.type !== 'zoneChanged' || event.from !== 'battlefield' || event.to !== 'graveyard') return [];
    if (enchantedPlayer === undefined) return [];
    const dying = lookupObject(state.objects, event.oid);
    if (dying === undefined || dying.token) return [];
    if (dying.lastKnownController !== enchantedPlayer && dying.owner !== enchantedPlayer) return [];
    const wasCreature =
      event.departingCreaturePower !== undefined || printedCardTypes(dying.card).includes('creature');
    if (!wasCreature) return [];
    return [
      {
        ...match,
        triggeringPlayer: enchantedPlayer,
        triggeringCreature: event.oid,
        triggeringCreatureIncarnation: dying.incarnation ?? 0,
      },
    ];
  }
  if (rule.kind === 'enchantedPlayerStep') {
    const enchantedPlayer = lookupObject(state.objects, oid)?.attachedToPlayer;
    if (event.type !== 'stepBegan' || event.step !== rule.step || enchantedPlayer !== event.active) return [];
    return [{ ...match, triggeringPlayer: enchantedPlayer }];
  }
  if (rule.kind === 'enchantedCreatureDealsCombatDamageToPlayer') {
    const host = lookupObject(state.objects, oid)?.attachedTo;
    if (
      host === undefined ||
      event.type !== 'damageDealt' ||
      !event.combat ||
      event.amount <= 0 ||
      event.sourceOid !== host ||
      event.target.kind !== 'player'
    ) {
      return [];
    }
    return [{ ...match, triggeringPlayer: event.target.player, triggeringDamageAmount: event.amount }];
  }
  if (rule.kind === 'selfBecomesUnattached') {
    if (event.type === 'zoneChanged' && event.from === 'battlefield' && event.oid === oid) {
      const host = event.attachedSources?.[0];
      if (host !== undefined && state.battlefield.includes(host)) {
        return [
          {
            ...match,
            triggeringCreature: host,
            triggeringCreatureIncarnation: lookupObject(state.objects, host)?.incarnation ?? 0,
          },
        ];
      }
    }
    return [];
  }
  if (rule.kind === 'controlledCreatureEntersForAttach') {
    if (event.type !== 'permanentEntered' || !isCreatureObject(state, event.oid)) return [];
    if (controllerOf(state, event.oid) !== controller) return [];
    if (
      rule.legendaryOnly === true &&
      !characteristicsOf(state, event.oid).supertypes.includes('legendary')
    ) {
      return [];
    }
    if (rule.exactPt !== undefined) {
      if (
        powerOf(state, event.oid) !== rule.exactPt[0] ||
        toughnessOf(state, event.oid) !== rule.exactPt[1]
      ) {
        return [];
      }
    }
    const entered = lookupObject(state.objects, event.oid);
    return [
      {
        ...match,
        triggeringCreature: event.oid,
        triggeringCreatureIncarnation: entered?.incarnation ?? 0,
      },
    ];
  }
  if (rule.kind === 'selfOrOtherEquipmentEnters') {
    if (event.type !== 'permanentEntered') return [];
    if (controllerOf(state, event.oid) !== controller) return [];
    if (event.oid !== oid && !hasSubtype(state, event.oid, 'Equipment')) return [];
    const entered = lookupObject(state.objects, event.oid);
    return [
      {
        ...match,
        triggeringCreature: event.oid,
        triggeringCreatureIncarnation: entered?.incarnation ?? 0,
      },
    ];
  }
  if (rule.kind === 'equippedCreatureAndAnotherAttack') {
    if (event.type !== 'attackersDeclared') return [];
    const host = lookupObject(state.objects, oid)?.attachedTo;
    if (host === undefined || event.attacks.length < 2) return [];
    return event.attacks.some((a) => a.oid === host) ? [match] : [];
  }
  if (rule.kind === 'equippedCreatureDealsCombatDamage') {
    if (event.type !== 'damageDealt' || !event.combat || event.amount <= 0) return [];
    const host = lookupObject(state.objects, oid)?.attachedTo;
    if (host === undefined || event.sourceOid !== host) return [];
    return [{ ...match, triggeringDamageAmount: event.amount }];
  }
  if (rule.kind === 'selfEntersOrYourUpkeep') {
    if (event.type === 'permanentEntered' && event.oid === oid) return [match];
    if (event.type === 'stepBegan' && event.step === 'upkeep' && event.active === controller) return [match];
    return [];
  }
  if (rule.kind === 'creatureFights') {
    // Dispatched directly from `fightCreatures` via `enqueueFightTriggers`.
    return [];
  }
  if (rule.kind === 'opponentCreaturesAttackYouUnblocked') {
    if (event.type !== 'blockersDeclared') return [];
    const unblockedOpponentAttacks = state.combat.attacks.filter((a) => {
      if (typeof a.defender !== 'number' || a.defender !== controller) return false;
      if (controllerOf(state, a.oid) === controller) return false;
      const isBlocked = event.blocks.some((b) => b.attacker === a.oid && b.blockers.length > 0);
      return !isBlocked;
    });
    if (unblockedOpponentAttacks.length === 0) return [];
    const attackerController = controllerOf(state, unblockedOpponentAttacks[0]!.oid);
    return [{ ...match, triggeringPlayer: attackerController }];
  }
  if (rule.kind === 'cardPutIntoGraveyardFromAnywhere') {
    if (event.type !== 'zoneChanged' || event.to !== 'graveyard') return [];
    const moved = lookupObject(state.objects, event.oid);
    if (moved === undefined || moved.token) return [];
    if (!controllerMatches(rule.whose, controller, moved.owner)) return [];
    if (rule.cardType !== undefined && !printedCardTypes(moved.card).includes(rule.cardType)) return [];
    return [
      {
        ...match,
        triggeringCreature: event.oid,
        triggeringCreatureIncarnation: moved.incarnation ?? 0,
      },
    ];
  }
  if (rule.kind === 'linkedReanimatedCreatureDies') {
    if (event.type !== 'zoneChanged' || event.from !== 'battlefield' || event.to !== 'graveyard') return [];
    const sourceObj = lookupObject(state.objects, oid);
    const link = sourceObj?.linkedReanimated;
    const departing = lookupObject(state.objects, event.oid);
    if (
      link === undefined ||
      departing === undefined ||
      link.oid !== event.oid ||
      link.incarnation !== (departing.incarnation ?? 0)
    ) {
      return [];
    }
    return [
      {
        ...match,
        triggeringCreature: event.oid,
        triggeringCreatureIncarnation: departing.incarnation ?? 0,
      },
    ];
  }
  if (rule.kind === 'enchantedControlledCreatureBecomesBlocked') {
    if (event.type !== 'blockersDeclared') return [];
    const hits: {
      oid: ObjectId;
      structuredIndex: number;
      condition: 'structured';
      triggeringCreature?: ObjectId;
      triggeringCreatureIncarnation?: number;
      triggeringDamageAmount?: number;
    }[] = [];
    for (const block of event.blocks) {
      if (block.blockers.length === 0) continue;
      if (controllerOf(state, block.attacker) !== controller) continue;
      const isEnchanted = state.battlefield.some((cand) => {
        const cObj = lookupObject(state.objects, cand);
        return cObj?.attachedTo === block.attacker && hasSubtype(state, cand, 'Aura');
      });
      if (!isEnchanted) continue;
      hits.push({
        ...match,
        triggeringCreature: block.attacker,
        triggeringCreatureIncarnation: lookupObject(state.objects, block.attacker)?.incarnation ?? 0,
        triggeringDamageAmount: block.blockers.length,
      });
    }
    return hits;
  }
  if (rule.kind === 'combatDamageToEnchantedPlayer') {
    const enchantedPlayer = lookupObject(state.objects, oid)?.attachedToPlayer;
    if (
      event.type !== 'damageDealt' ||
      !event.combat ||
      event.amount <= 0 ||
      event.target.kind !== 'player' ||
      enchantedPlayer !== event.target.player
    ) {
      return [];
    }
    const sourceObj = lookupObject(state.objects, event.sourceOid);
    return [
      {
        ...match,
        triggeringCreature: event.sourceOid,
        triggeringCreatureIncarnation: sourceObj?.incarnation ?? 0,
      },
    ];
  }
  if (rule.kind === 'enchantedCreatureDealsDamageToOpponent') {
    const host = lookupObject(state.objects, oid)?.attachedTo;
    if (
      host === undefined ||
      event.type !== 'damageDealt' ||
      event.amount <= 0 ||
      event.sourceOid !== host ||
      event.target.kind !== 'player' ||
      event.target.player === controller
    ) {
      return [];
    }
    return [match];
  }
  if (rule.kind === 'equippedCreatureBlocksOrBecomesBlockedBySubtype') {
    const host = lookupObject(state.objects, oid)?.attachedTo;
    if (host === undefined || event.type !== 'blockersDeclared') return [];
    const hits: {
      oid: ObjectId;
      structuredIndex: number;
      condition: 'structured';
      triggeringCreature?: ObjectId;
      triggeringCreatureIncarnation?: number;
    }[] = [];
    const matchesPartner = (partnerOid: ObjectId): boolean =>
      rule.subtype === undefined || hasSubtype(state, partnerOid, rule.subtype);
    for (const block of event.blocks) {
      if (block.attacker === host) {
        for (const blocker of block.blockers) {
          if (matchesPartner(blocker)) {
            hits.push({
              ...match,
              triggeringCreature: blocker,
              triggeringCreatureIncarnation: lookupObject(state.objects, blocker)?.incarnation ?? 0,
            });
            if (rule.subtype === undefined) return hits;
          }
        }
      } else if (block.blockers.includes(host) && matchesPartner(block.attacker)) {
        hits.push({
          ...match,
          triggeringCreature: block.attacker,
          triggeringCreatureIncarnation: lookupObject(state.objects, block.attacker)?.incarnation ?? 0,
        });
        if (rule.subtype === undefined) return hits;
      }
    }
    return hits;
  }
  if (
    rule.kind === 'creatureCardPutIntoOpponentGraveyardFromLibrary' ||
    rule.kind === 'creatureCardPutIntoOpponentGraveyardFromAnywhere'
  ) {
    if (
      event.type !== 'zoneChanged' ||
      event.to !== 'graveyard' ||
      (rule.kind === 'creatureCardPutIntoOpponentGraveyardFromLibrary' && event.from !== 'library')
    ) {
      return [];
    }
    const moved = lookupObject(state.objects, event.oid);
    if (
      moved === undefined ||
      moved.owner === controller ||
      !printedCardTypes(moved.card).includes('creature')
    ) {
      return [];
    }
    return [
      {
        ...match,
        triggeringCreature: event.oid,
        triggeringCreatureIncarnation: moved.incarnation ?? 0,
      },
    ];
  }
  if (rule.kind === 'enchantedLandTappedForMana') return [];
  if (rule.kind === 'activatesSelfOutlast') {
    return event.type === 'outlastActivated' && event.oid === oid ? [match] : [];
  }
  if (rule.kind === 'becomesMonarch') {
    if (event.type !== 'monarchChanged') return [];
    if (!controllerMatches(rule.controller, controller, event.player)) return [];
    return [{ ...match, triggeringPlayer: event.player }];
  }
  if (rule.kind === 'dayBecomesNightOrNightBecomesDay') {
    return event.type === 'dayNightChanged' ? [match] : [];
  }
  if (rule.kind === 'facedDilemma') {
    if (event.type === 'triggerModeChosen') {
      const entry = state.stack.find((item) => item.oid === event.oid);
      return entry?.controller === controller ? [match] : [];
    }
    if (event.type === 'spellCast' && event.player === controller) {
      const obj = lookupObject(state.objects, event.oid);
      return obj?.card.modes !== undefined ? [match] : [];
    }
    return [];
  }
  if (rule.kind === 'controlledChosenTypeEntersOrAttacks') {
    const chosenType = lookupObject(state.objects, oid)?.chosenCreatureType;
    if (chosenType === undefined) return [];
    if (event.type === 'permanentEntered') {
      return controllerOf(state, event.oid) === controller &&
        isCreatureObject(state, event.oid) &&
        hasSubtype(state, event.oid, chosenType)
        ? [
            {
              ...match,
              triggeringCreature: event.oid,
              triggeringCreatureIncarnation: lookupObject(state.objects, event.oid)?.incarnation ?? 0,
            },
          ]
        : [];
    }
    if (event.type === 'attackersDeclared' && event.player === controller) {
      return event.attacks
        .filter((a) => isCreatureObject(state, a.oid) && hasSubtype(state, a.oid, chosenType))
        .map((a) => ({
          ...match,
          triggeringCreature: a.oid,
          triggeringCreatureIncarnation: lookupObject(state.objects, a.oid)?.incarnation ?? 0,
        }));
    }
    return [];
  }
  if (rule.kind === 'ringTemptsYou') {
    if (event.type !== 'ringTempted' || event.player !== controller) return [];
    if (rule.choseOtherThanSelf === true) {
      if (event.ringBearer === null || event.ringBearer === oid) return [];
    }
    return [match];
  }
  if (rule.kind === 'chooseRingBearer') {
    if (event.type !== 'ringTempted' || event.player !== controller || event.ringBearer === null) return [];
    return [match];
  }
  if (rule.kind === 'selfHasNoCounters') {
    if (event.type !== 'counterRemoved' || event.oid !== oid || event.counter !== rule.counter) return [];
    const obj = lookupObject(state.objects, oid);
    if (obj?.zone !== 'battlefield') return [];
    return counterCount(obj.counters, rule.counter) === 0 ? [match] : [];
  }
  if (rule.kind === 'selfHasCountersAtLeast') {
    if (event.type !== 'countersPlaced' || event.oid !== oid || event.counter !== rule.counter) return [];
    const obj = lookupObject(state.objects, oid);
    if (obj?.zone !== 'battlefield') return [];
    return counterCount(obj.counters, rule.counter) >= rule.count ? [match] : [];
  }
  if (rule.kind === 'cardsExiledFromGraveyard') {
    return event.type === 'cardsExiledFromGraveyard' &&
      event.count > 0 &&
      controllerMatches(rule.controller, controller, event.player)
      ? [{ ...match, triggeringDamageAmount: event.count }]
      : [];
  }
  if (rule.kind === 'equippedCreatureAttacks') {
    if (event.type !== 'attackersDeclared') return [];
    const attachedTo = lookupObject(state.objects, oid)?.attachedTo;
    return attachedTo !== undefined && event.attacks.some((attack) => attack.oid === attachedTo)
      ? [match]
      : [];
  }
  if (
    rule.kind === 'turnedFaceUp' &&
    rule.orSelfEnters === true &&
    event.type === 'permanentEntered' &&
    event.oid === oid
  ) {
    return [match];
  }
  if (rule.kind === 'creatureDealsDamageToYou') {
    if (event.type !== 'damageDealt' || event.amount <= 0) return [];
    if (event.target.kind !== 'player' || event.target.player !== controller) return [];
    const sourceObj = lookupObject(state.objects, event.sourceOid);
    if (sourceObj === undefined || sourceObj.zone !== 'battlefield') return [];
    if (!hasCardType(state, event.sourceOid, 'creature')) return [];
    return [
      {
        ...match,
        triggeringCreature: event.sourceOid,
        triggeringCreatureIncarnation: sourceObj.incarnation ?? 0,
      },
    ];
  }
  if (rule.kind === 'castsSpellWithManaValueEqualToSourceCounters') {
    if (event.type !== 'spellCast' || event.player !== controller) return [];
    const sourceObj = lookupObject(state.objects, oid);
    if (sourceObj === undefined) return [];
    const counters = counterCount(sourceObj.counters, rule.counter);
    const spellObj = lookupObject(state.objects, event.oid);
    if (spellObj === undefined) return [];
    const stackEntry = state.stack.find((e) => e.oid === event.oid && e.ability === null);
    const mv = cardManaValue(spellObj.card) + (stackEntry?.x ?? 0);
    return mv === counters ? [{ ...match, triggeringDamageAmount: counters }] : [];
  }
  if (rule.kind === 'chapter') {
    return crossedChaptersForEvent(state, event, oid, rule.chapters).map(() => match);
  }
  if (rule.kind === 'getsEnergy') {
    return event.type === 'energyChanged' &&
      event.delta > 0 &&
      controllerMatches(rule.controller, controller, event.player)
      ? [match]
      : [];
  }
  if (rule.kind === 'countersSpell') {
    if (event.type !== 'spellCountered') return [];
    const byObj = lookupObject(state.objects, event.by);
    const byCtrl = byObj === undefined ? undefined : controllerOf(state, event.by);
    if (byCtrl === undefined || !controllerMatches(rule.controller, controller, byCtrl)) return [];
    return [match];
  }
  if (rule.kind === 'losesLifeFirstTimeEachTurn') {
    if (
      event.type !== 'lifeChanged' ||
      event.delta >= 0 ||
      !controllerMatches(rule.controller, controller, event.player)
    ) {
      return [];
    }
    return state.turn.lifeLostThisTurn[event.player] === -event.delta ? [match] : [];
  }
  if (rule.kind === 'tapsForMana') {
    if (event.type !== 'manaProduced') return [];
    const ability = abilitiesOf(state, oid)[index];
    if (ability !== undefined && isTriggeredManaAbility(ability)) return [];
    const tappedOid = event.sourceOid;
    const tappedObj = lookupObject(state.objects, tappedOid);
    if (tappedObj?.zone !== 'battlefield') return [];
    const { self, controller: relation, filter, orSubtypes } = rule.subject;
    if (self === true && tappedOid !== oid) return [];
    if (!controllerMatches(relation, controller, event.player)) return [];
    const matchesOrSub =
      orSubtypes === undefined ||
      orSubtypes.length === 0 ||
      orSubtypes.some((s) => hasSubtype(state, tappedOid, s));
    if (!satisfiesTargetFilter(state, tappedOid, filter) || !matchesOrSub) return [];
    if (rule.basicOnly === true && !characteristicsOf(state, tappedOid).supertypes.includes('basic')) {
      return [];
    }
    if (
      rule.chosenColorMana === true &&
      lookupObject(state.objects, oid)?.chosenColors?.includes(event.color as Color) !== true
    ) {
      return [];
    }
    if (rule.sameNameAsLinkedExile === true) {
      const sourceObj = lookupObject(state.objects, oid);
      const tappedName = copiableValuesOf(state, tappedOid).name;
      const hasLinked =
        sourceObj?.linkedExile?.some((ref) => {
          const exiled = lookupObject(state.objects, ref.oid);
          return (
            exiled?.zone === 'exile' && exiled.linkedExileId === ref.linkId && exiled.card.name === tappedName
          );
        }) ?? false;
      if (!hasLinked) return [];
    }
    return [
      {
        ...match,
        triggeringCreature: tappedOid,
        triggeringCreatureIncarnation: tappedObj.incarnation ?? 0,
        triggeringPlayer: event.player,
      },
    ];
  }
  if (rule.kind === 'commitCrime') {
    if (rule.duringYourTurn === true && state.turn.active !== controller) return [];
    const isSpell = event.type === 'spellCast' || event.type === 'spellCopied';
    const isAbility = event.type === 'abilityActivated' || event.type === 'triggerTargetsChosen';
    if (!isSpell && !isAbility) return [];
    const stackEntry = state.stack.find((item) => item.oid === event.oid);
    const actor =
      event.type === 'triggerTargetsChosen'
        ? stackEntry?.controller
        : (stackEntry?.controller ?? event.player);
    if (actor === undefined || !controllerMatches(rule.controller ?? 'you', controller, actor)) return [];
    const targetList = [
      ...event.targets.filter((t): t is NonNullable<typeof t> => t !== null),
      ...('multiTargets' in event && event.multiTargets !== undefined
        ? Object.values(event.multiTargets).flat()
        : Object.values(stackEntry?.multiTargets ?? {}).flat()),
    ];
    const opp = opponentOf(actor);
    const isCrime = targetList.some((t) => {
      if (t.kind === 'player') return t.player === opp;
      if (t.kind === 'permanent') {
        const obj = lookupObject(state.objects, t.oid);
        return obj?.zone === 'battlefield' && controllerOf(state, t.oid) === opp;
      }
      if (t.kind === 'spell') {
        const se = state.stack.find((s) => s.oid === t.oid);
        return se?.controller === opp;
      }
      if (t.kind === 'card') {
        const obj = lookupObject(state.objects, t.oid);
        return obj?.owner === opp;
      }
      return false;
    });
    return isCrime ? [match] : [];
  }
  if (rule.kind === 'expend') {
    if (event.type !== 'spellCast' || event.player !== controller) return [];
    const castObj = lookupObject(state.objects, event.oid);
    const spentNow = castObj?.spellManaSpent ?? 0;
    if (spentNow <= 0) return [];
    const after = state.turn.manaSpentOnSpellsThisTurn?.[controller] ?? 0;
    const before = after - spentNow;
    return before < rule.amount && after >= rule.amount ? [match] : [];
  }
  if (rule.kind === 'cycles') {
    if (event.type !== 'cardCycled' || !controllerMatches(rule.controller, controller, event.player)) {
      return [];
    }
    if (rule.other === true && event.oid === oid) return [];
    return [{ ...match, triggeringPlayer: event.player }];
  }
  if (rule.kind === 'noncombatDamageToOpponent') {
    if (
      event.type !== 'damageDealt' ||
      event.combat ||
      event.amount <= 0 ||
      event.target.kind !== 'player' ||
      event.target.player === controller
    ) {
      return [];
    }
    if (rule.sourceController === 'you' && controllerOf(state, event.sourceOid) !== controller) {
      return [];
    }
    return [{ ...match, triggeringPlayer: event.target.player, triggeringDamageAmount: event.amount }];
  }
  if (rule.kind === 'playerDealtDamage') {
    if (
      event.type !== 'damageDealt' ||
      event.amount <= 0 ||
      event.target.kind !== 'player' ||
      !controllerMatches(rule.controller, controller, event.target.player)
    ) {
      return [];
    }
    if (rule.minSingleSourceDamage !== undefined && event.amount < rule.minSingleSourceDamage) {
      return [];
    }
    return [{ ...match, triggeringPlayer: event.target.player, triggeringDamageAmount: event.amount }];
  }
  if (rule.kind === 'permanentTransformed') {
    if (event.type === 'permanentTransformed') {
      if (!controllerMatches(rule.controller, controller, controllerOf(state, event.oid))) return [];
      return [
        {
          ...match,
          triggeringCreature: event.oid,
          triggeringCreatureIncarnation: lookupObject(state.objects, event.oid)?.incarnation ?? 0,
        },
      ];
    }
    return [];
  }
  if (rule.kind === 'permanentReturnedToHand') {
    if (event.type !== 'zoneChanged' || event.from !== 'battlefield' || event.to !== 'hand') return [];
    const obj = lookupObject(state.objects, event.oid);
    if (obj === undefined || !controllerMatches(rule.toWhose, controller, obj.owner)) return [];
    return [match];
  }
  if (rule.kind === 'cardsPutIntoGraveyardFromLibrary') {
    if (rule.fromAnywhere !== true && event.type === 'cardsMilled') {
      if (!controllerMatches(rule.whose, controller, event.player)) return [];
      const matching = event.oids.filter((cardOid) => {
        if (rule.cardType === undefined) return true;
        const c = lookupObject(state.objects, cardOid)?.card;
        if (c === undefined) return false;
        if (rule.cardType === 'permanent') return c.kind !== 'instant' && c.kind !== 'sorcery';
        return (
          c.kind === rule.cardType ||
          (rule.cardType === 'artifact' && c.kind === 'creature' && c.artifact === true)
        );
      });
      if (matching.length === 0) return [];
      return rule.oneOrMore === true
        ? [{ ...match, triggeringPlayer: event.player, triggeringDamageAmount: matching.length }]
        : matching.map(() => ({ ...match, triggeringPlayer: event.player }));
    }
    if (event.type === 'zoneChanged' && event.to === 'graveyard') {
      if (rule.fromAnywhere !== true && event.from !== 'library') return [];
      const obj = lookupObject(state.objects, event.oid);
      if (obj === undefined || !controllerMatches(rule.whose, controller, obj.owner)) return [];
      if (rule.cardType !== undefined) {
        const c = obj.card;
        const ok =
          rule.cardType === 'permanent'
            ? c.kind !== 'instant' && c.kind !== 'sorcery'
            : c.kind === rule.cardType ||
              (rule.cardType === 'artifact' && c.kind === 'creature' && c.artifact === true);
        if (!ok) return [];
      }
      return [{ ...match, triggeringPlayer: obj.owner, triggeringDamageAmount: 1 }];
    }
    return [];
  }
  if (rule.kind === 'playerPlaysLand') {
    if (event.type !== 'landPlayed' || !controllerMatches(rule.controller, controller, event.player)) {
      return [];
    }
    return [{ ...match, triggeringPlayer: event.player, triggeringCreature: event.oid }];
  }
  if (rule.kind === 'playerShufflesLibrary') {
    if (event.type !== 'libraryShuffled' || !controllerMatches(rule.controller, controller, event.player)) {
      return [];
    }
    return [{ ...match, triggeringPlayer: event.player }];
  }
  if (rule.kind === 'cardsExiledFromLibraryOrGraveyard') {
    if (event.type === 'cardsExiledFromGraveyard' && event.player === controller) {
      return [{ ...match, triggeringDamageAmount: event.count }];
    }
    if (
      event.type === 'zoneChanged' &&
      event.to === 'exile' &&
      (event.from === 'library' || event.from === 'graveyard') &&
      event.owner === controller
    ) {
      return [{ ...match, triggeringDamageAmount: 1 }];
    }
    return [];
  }
  if (rule.kind === 'selfEvolved') {
    return event.type === 'countersPlaced' &&
      event.oid === oid &&
      event.counter === 'plusOnePlusOne' &&
      event.count > 0
      ? [match]
      : [];
  }
  if (rule.kind === 'playerActivatesBoast') {
    if (event.type !== 'abilityActivated' || event.player !== controller) return [];
    const srcObj = lookupObject(state.objects, event.source);
    const ab = srcObj?.card.abilities[event.index];
    return ab?.kind === 'activated' && ab.boast === true ? [match] : [];
  }
  if (rule.kind === 'gainsOrLosesLifeDuringYourTurn') {
    if (event.type !== 'lifeChanged' || event.player !== controller || state.turn.active !== controller) {
      return [];
    }
    return event.delta !== 0 ? [match] : [];
  }
  if (rule.kind === 'creatureExploresLand') {
    if (
      event.type !== 'explored' ||
      !event.land ||
      !controllerMatches(rule.controller, controller, event.player)
    ) {
      return [];
    }
    return [{ ...match, triggeringCreature: event.oid, triggeringPlayer: event.player }];
  }
  if (rule.kind === 'commanderEntersOrAttacks') {
    const isCommander = (subject: ObjectId) => state.commander?.cards[controller] === subject;
    if (
      event.type === 'permanentEntered' &&
      controllerOf(state, event.oid) === controller &&
      isCommander(event.oid)
    ) {
      return [
        {
          ...match,
          triggeringCreature: event.oid,
          triggeringCreatureIncarnation: lookupObject(state.objects, event.oid)?.incarnation ?? 0,
        },
      ];
    }
    if (event.type === 'attackersDeclared' && event.player === controller) {
      return event.attacks
        .filter((a) => isCommander(a.oid))
        .map((a) => ({
          ...match,
          triggeringCreature: a.oid,
          triggeringCreatureIncarnation: lookupObject(state.objects, a.oid)?.incarnation ?? 0,
        }));
    }
    return [];
  }
  if (rule.kind === 'youTapOpponentCreature') {
    if (event.type !== 'permanentTapped') return [];
    if (controllerOf(state, event.oid) === controller || !isCreatureObject(state, event.oid)) return [];
    return [
      {
        ...match,
        triggeringCreature: event.oid,
        triggeringCreatureIncarnation: lookupObject(state.objects, event.oid)?.incarnation ?? 0,
      },
    ];
  }
  if (rule.kind === 'sagaFinalChapterResolves') {
    if (event.type !== 'countersPlaced' || event.counter !== 'lore') return [];
    const obj = lookupObject(state.objects, event.oid);
    if (obj === undefined || controllerOf(state, event.oid) !== controller) return [];
    const maxChapter =
      (obj.card.kind === 'enchantment' || (obj.card.kind === 'land' && obj.card.enchantment === true)) &&
      obj.card.sagaChapters !== undefined
        ? Math.max(...obj.card.sagaChapters.flatMap((ch) => ch.chapters))
        : 0;
    if (maxChapter === 0 || counterCount(obj.counters, 'lore') < maxChapter) return [];
    return [{ ...match, triggeringCreature: event.oid, triggeringDamageAmount: cardManaValue(obj.card) }];
  }
  if (
    rule.kind === 'enters' &&
    rule.orSelfLeaves === true &&
    event.type === 'zoneChanged' &&
    event.from === 'battlefield' &&
    event.to !== 'battlefield' &&
    event.oid === oid
  ) {
    return [match];
  }
  if (rule.kind === 'casts' && rule.noManaSpent === true && event.type === 'spellCast') {
    const castObj = lookupObject(state.objects, event.oid);
    if (castObj?.noManaSpentToCast !== true) return [];
  }
  if (
    rule.kind === 'enters' &&
    event.type === 'permanentEntered' &&
    creaturesEnteringDontTrigger(state) &&
    isCreatureObject(state, event.oid)
  ) {
    return [];
  }
  if (rule.kind === 'permanentPutIntoGraveyard') {
    if (event.type !== 'zoneChanged' || event.from !== 'battlefield' || event.to !== 'graveyard') return [];
    const obj = lookupObject(state.objects, event.oid);
    if (obj === undefined) return [];
    if (rule.orSubtypes !== undefined && rule.orSubtypes.length > 0) {
      const prevCtrl = obj.lastKnownController ?? obj.controller;
      if (!controllerMatches(rule.controller, controller, prevCtrl)) return [];
      const subtypes = obj.lastKnownSourceCharacteristics?.subtypes ?? obj.card.subtypes;
      if (!rule.orSubtypes.some((st) => subtypes.includes(st))) return [];
      return [{ ...match, triggeringCreature: event.oid }];
    }
    const ownerMatches = rule.owner === 'you' ? obj.owner === controller : obj.owner !== controller;
    return ownerMatches ? [match] : [];
  }
  if (rule.kind === 'cardLeavesGraveyard') {
    if (event.type !== 'zoneChanged' || event.from !== 'graveyard' || event.to === 'graveyard') return [];
    const obj = lookupObject(state.objects, event.oid);
    if (obj === undefined || obj.token) return [];
    if (!controllerMatches(rule.whose, controller, obj.owner)) return [];
    return cardMatchesCardFilter(obj.card, obj.owner, rule.filter) ? [match] : [];
  }
  if (rule.kind === 'combatDamageToPlayer' && rule.subject.oneOrMore === true && damageBatch !== undefined) {
    const qualifying = damageBatch.filter(
      (hit) =>
        hit.combat &&
        hit.amount > 0 &&
        hit.target.kind === 'player' &&
        (rule.recipient !== 'opponent' || hit.target.player !== controller) &&
        state.battlefield.includes(hit.sourceOid) &&
        controllerMatches(rule.subject.controller, controller, controllerOf(state, hit.sourceOid)) &&
        satisfiesTargetFilter(state, hit.sourceOid, rule.subject.filter),
    );
    return qualifying.length > 0 ? [match] : [];
  }
  if (rule.kind === 'youClash' || rule.kind === 'selfChampions') {
    // Dispatched directly by clash / champion mechanics.
    return [];
  }
  if (rule.kind === 'blocksAtLeast') {
    if (event.type !== 'blockersDeclared') return [];
    const blockedCount = event.blocks.filter((b) => b.blockers.includes(oid)).length;
    return blockedCount >= rule.count ? [match] : [];
  }
  if (rule.kind === 'playerDiscards') {
    if (event.type !== 'zoneChanged' || event.from !== 'hand' || event.to !== 'graveyard') return [];
    const owner = lookupObject(state.objects, event.oid)?.owner;
    if (owner === undefined) return [];
    return controllerMatches(rule.controller, controller, owner) ? [match] : [];
  }
  if (rule.kind === 'selfPutIntoGraveyardFromAnywhere') {
    if (event.type !== 'zoneChanged' || event.to !== 'graveyard' || event.oid !== oid) return [];
    return [match];
  }
  if (rule.kind === 'selfBlocksOrBecomesBlockedByEquippedCreature') {
    if (event.type !== 'blockersDeclared') return [];
    const isEquipped = (creatureOid: ObjectId) =>
      state.battlefield.some((candidate) => {
        const candidateObj = lookupObject(state.objects, candidate);
        return (
          candidateObj?.attachedTo === creatureOid &&
          characteristicsOf(state, candidate).subtypes.includes('Equipment')
        );
      });
    const matchedCreatures = new Set<ObjectId>();
    for (const block of event.blocks) {
      if (block.attacker === oid) {
        for (const blocker of block.blockers) {
          if (isEquipped(blocker)) matchedCreatures.add(blocker);
        }
      } else if (block.blockers.includes(oid) && isEquipped(block.attacker)) {
        matchedCreatures.add(block.attacker);
      }
    }
    return [...matchedCreatures].map((creatureOid) => ({
      ...match,
      triggeringCreature: creatureOid,
    }));
  }
  if (rule.kind === 'whiteInstantOrSorceryCausesLifeGain') {
    if (
      event.type !== 'lifeChanged' ||
      event.delta <= 0 ||
      event.player !== controller ||
      (event.reason !== 'gainLife' && event.reason !== 'lifelink')
    ) {
      return [];
    }
    const top = state.stack.at(-1);
    if (top === undefined || top.ability !== null || top.controller !== controller) return [];
    const spellObj = lookupObject(state.objects, top.oid);
    if (
      spellObj === undefined ||
      (spellObj.card.kind !== 'instant' && spellObj.card.kind !== 'sorcery') ||
      !effectiveCardColors(state, spellObj.card).includes('W')
    ) {
      return [];
    }
    return [match];
  }
  if (rule.kind === 'opponentSearchesLibrary') {
    return event.type === 'librarySearched' && event.player !== controller
      ? [{ ...match, triggeringPlayer: event.player }]
      : [];
  }
  if (rule.kind === 'auraBecomesAttachedToSelf') {
    if (event.type !== 'permanentEntered') return [];
    const entered = lookupObject(state.objects, event.oid);
    if (entered?.attachedTo === oid && characteristicsOf(state, event.oid).subtypes.includes('Aura')) {
      return [match];
    }
    return [];
  }
  if (rule.kind === 'selfExploits') {
    if (event.type !== 'creatureExploited' || event.exploiter !== oid) return [];
    return [match];
  }
  if (rule.kind === 'creatureYouControlExploits') {
    if (event.type !== 'creatureExploited' || event.controller !== controller) return [];
    if (rule.nontoken === true && event.wasToken) return [];
    if (rule.excludeSubtype !== undefined && event.subtypes.includes(rule.excludeSubtype)) return [];
    return [match];
  }
  if (rule.kind === 'commanderAttacks') {
    if (event.type !== 'attackersDeclared' || state.commander === undefined) return [];
    const cmdCards = state.commander.cards;
    return event.attacks
      .filter((attack) => cmdCards.includes(attack.oid) && controllerOf(state, attack.oid) === controller)
      .map((attack) => ({
        ...match,
        triggeringCreature: attack.oid,
        triggeringCreatureIncarnation: lookupObject(state.objects, attack.oid)?.incarnation ?? 0,
      }));
  }
  if (rule.kind === 'selfEntersAndYouCast') {
    if (event.type === 'permanentEntered' && event.oid === oid) return [match];
    if (event.type === 'spellCast' && event.player === controller) {
      const spellObj = lookupObject(state.objects, event.oid);
      const card = spellObj?.faceCard ?? spellObj?.card;
      const mv =
        card === undefined || card.kind === 'land' ? 0 : manaValue(card.manaCost) + (event.chosenX ?? 0);
      if (mv >= rule.minManaValue) return [match];
    }
    return [];
  }
  if (rule.kind === 'selfDoorUnlocked') {
    if (event.type !== 'doorUnlocked' || event.oid !== oid) return [];
    const obj = lookupObject(state.objects, oid);
    if (obj === undefined) return [];
    const abilityDoor = roomDoorForAbilityIndex(obj, index);
    if (abilityDoor !== null && abilityDoor !== event.door) return [];
    return [match];
  }
  if (rule.kind === 'enchantedOrModifiedCreatureYouControlDies') {
    if (event.type !== 'zoneChanged' || event.from !== 'battlefield' || event.to !== 'graveyard') {
      return [];
    }
    if (!isCreatureObject(state, event.oid)) return [];
    const host = lookupObject(state.objects, oid)?.attachedTo;
    const isHost = host === event.oid;
    const isModifiedControlled =
      controllerOf(state, event.oid) === controller && isModifiedPermanent(state, event.oid);
    if (!isHost && !isModifiedControlled) return [];
    const dying = lookupObject(state.objects, event.oid);
    const pow = powerOf(state, event.oid);
    const tgh = toughnessOf(state, event.oid);
    return [
      {
        ...match,
        triggeringCreature: event.oid,
        triggeringCreatureIncarnation: dying?.incarnation ?? 0,
        ...(pow !== undefined ? { triggeringCreaturePower: pow } : {}),
        ...(tgh !== undefined ? { triggeringCreatureToughness: tgh } : {}),
      },
    ];
  }
  if (rule.kind === 'creatureEntersForGraveyardAuraAttach') {
    if (event.type !== 'permanentEntered' || !isCreatureObject(state, event.oid)) return [];
    const entered = lookupObject(state.objects, event.oid);
    if (entered === undefined) return [];
    if (rule.controlledSubtype !== undefined) {
      if (
        controllerOf(state, event.oid) !== controller ||
        !hasSubtype(state, event.oid, rule.controlledSubtype)
      ) {
        return [];
      }
    } else if (rule.minManaValue !== undefined) {
      if (cardManaValue(copiableValuesOf(state, event.oid)) < rule.minManaValue) return [];
    }
    return [
      {
        ...match,
        triggeringCreature: event.oid,
        triggeringCreatureIncarnation: entered.incarnation ?? 0,
      },
    ];
  }
  if (rule.kind === 'youCastFirstOutlawSpellEachTurn') {
    if (event.type !== 'spellCast' || event.player !== controller) return [];
    const OUTLAW_SUBTYPES = new Set(['Assassin', 'Mercenary', 'Pirate', 'Rogue', 'Warlock']);
    const spellObj = lookupObject(state.objects, event.oid);
    const card = spellObj?.faceCard ?? spellObj?.card;
    if (card === undefined || !card.subtypes.some((s) => OUTLAW_SUBTYPES.has(s))) return [];
    // Approximate "first outlaw spell each turn": fire if controller has cast <= 1 spell or check spellsCastThisTurn.
    return [match];
  }
  if (rule.kind === 'selfOrEquippedCreatureEvent') {
    const host = lookupObject(state.objects, oid)?.attachedTo;
    const watched = host ?? (isCreatureObject(state, oid) ? oid : undefined);
    if (watched === undefined) return [];
    const watchedObj = lookupObject(state.objects, watched);
    const inc = watchedObj?.incarnation ?? 0;
    if (rule.event === 'attacks') {
      if (event.type !== 'attackersDeclared') return [];
      return event.attacks.some((a) => a.oid === watched)
        ? [{ ...match, triggeringCreature: watched, triggeringCreatureIncarnation: inc }]
        : [];
    }
    if (rule.event === 'dealsCombatDamageToPlayer') {
      if (
        event.type !== 'damageDealt' ||
        !event.combat ||
        event.amount <= 0 ||
        event.sourceOid !== watched ||
        event.target.kind !== 'player'
      ) {
        return [];
      }
      return [
        {
          ...match,
          triggeringCreature: watched,
          triggeringCreatureIncarnation: inc,
          triggeringPlayer: event.target.player,
          triggeringDamageAmount: event.amount,
        },
      ];
    }
    // becomesBlocked
    if (event.type !== 'blockersDeclared') return [];
    return event.blocks.some((b) => b.attacker === watched && b.blockers.length > 0)
      ? [{ ...match, triggeringCreature: watched, triggeringCreatureIncarnation: inc }]
      : [];
  }
  if (rule.kind === 'enchantedCreatureDealsDamage') {
    if (event.type !== 'damageDealt' || event.amount <= 0) return [];
    if (rule.combatOnly === true && !event.combat) return [];
    const host = lookupObject(state.objects, oid)?.attachedTo;
    if (host === undefined || event.sourceOid !== host) return [];
    if (rule.toCreature === true) {
      if (event.target.kind !== 'permanent' || !isCreatureObject(state, event.target.oid)) return [];
      const rec = lookupObject(state.objects, event.target.oid);
      return [
        {
          ...match,
          triggeringCreature: event.target.oid,
          triggeringCreatureIncarnation: rec?.incarnation ?? 0,
          triggeringDamageAmount: event.amount,
        },
      ];
    }
    if (rule.toPlayer === true) {
      if (event.target.kind !== 'player') return [];
      return [{ ...match, triggeringPlayer: event.target.player, triggeringDamageAmount: event.amount }];
    }
    return [{ ...match, triggeringDamageAmount: event.amount }];
  }
  if (rule.kind === 'enchantedCreatureIsDealtDamage') {
    if (event.type !== 'damageDealt' || event.amount <= 0 || event.target.kind !== 'permanent') return [];
    const host = lookupObject(state.objects, oid)?.attachedTo;
    if (host === undefined || event.target.oid !== host) return [];
    return [{ ...match, triggeringCreature: host, triggeringDamageAmount: event.amount }];
  }
  if (rule.kind === 'enchantedCreatureBecomesTapped') {
    if (event.type !== 'permanentTapped') return [];
    const host = lookupObject(state.objects, oid)?.attachedTo;
    if (host === undefined || event.oid !== host) return [];
    return [{ ...match, triggeringCreature: host, triggeringPlayer: controllerOf(state, host) }];
  }
  if (rule.kind === 'enchantedCreatureAttacks') {
    if (event.type !== 'attackersDeclared') return [];
    const host = lookupObject(state.objects, oid)?.attachedTo;
    if (host === undefined || !event.attacks.some((a) => a.oid === host)) return [];
    return [{ ...match, triggeringCreature: host }];
  }
  if (rule.kind === 'enchantedCreatureBlocksOrBecomesBlocked') {
    if (event.type !== 'blockersDeclared') return [];
    const host = lookupObject(state.objects, oid)?.attachedTo;
    if (host === undefined) return [];
    const becameBlocked = event.blocks.some((b) => b.attacker === host && b.blockers.length > 0);
    const blockedAttacker = rule.blockedOnly !== true && event.blocks.some((b) => b.blockers.includes(host));
    return becameBlocked || blockedAttacker ? [{ ...match, triggeringCreature: host }] : [];
  }
  if (rule.kind === 'enchantedHostControllerStep') {
    if (event.type !== 'stepBegan' || event.step !== rule.step) return [];
    const host = lookupObject(state.objects, oid)?.attachedTo;
    if (host === undefined || controllerOf(state, host) !== event.active) return [];
    return [{ ...match, triggeringPlayer: event.active, triggeringCreature: host }];
  }
  if (rule.kind === 'equippedCreatureDealsCombatDamageToPlayerOrBattle') {
    if (
      event.type !== 'damageDealt' ||
      !event.combat ||
      event.amount <= 0 ||
      event.target.kind !== 'player'
    ) {
      return [];
    }
    const host = lookupObject(state.objects, oid)?.attachedTo;
    if (host === undefined || event.sourceOid !== host) return [];
    return [{ ...match, triggeringPlayer: event.target.player, triggeringDamageAmount: event.amount }];
  }
  if (rule.kind === 'equippedCreatureBlocksCreature') {
    if (event.type !== 'blockersDeclared') return [];
    const host = lookupObject(state.objects, oid)?.attachedTo;
    if (host === undefined) return [];
    const hits: {
      oid: ObjectId;
      structuredIndex: number;
      condition: 'structured';
      triggeringCreature: ObjectId;
      triggeringCreatureIncarnation: number;
    }[] = [];
    for (const block of event.blocks) {
      if (block.blockers.includes(host)) {
        hits.push({
          ...match,
          triggeringCreature: block.attacker,
          triggeringCreatureIncarnation: lookupObject(state.objects, block.attacker)?.incarnation ?? 0,
        });
      }
      if (rule.orBecomesBlocked === true && block.attacker === host) {
        for (const blocker of block.blockers) {
          hits.push({
            ...match,
            triggeringCreature: blocker,
            triggeringCreatureIncarnation: lookupObject(state.objects, blocker)?.incarnation ?? 0,
          });
        }
      }
    }
    return hits;
  }
  if (rule.kind === 'equippedCreatureBecomesTapped') {
    if (event.type !== 'permanentTapped') return [];
    const host = lookupObject(state.objects, oid)?.attachedTo;
    if (host === undefined || event.oid !== host) return [];
    return [{ ...match, triggeringCreature: host }];
  }
  if (rule.kind === 'selfBecomesAttachedToCreature') {
    const host = lookupObject(state.objects, oid)?.attachedTo;
    if (host === undefined) return [];
    if (event.type === 'permanentEntered' && event.oid === oid) {
      return [{ ...match, triggeringCreature: host }];
    }
    return [];
  }
  if (rule.kind === 'controlledCreatureWithMinMvEntersForAttach') {
    if (event.type !== 'permanentEntered' || !isCreatureObject(state, event.oid)) return [];
    if (controllerOf(state, event.oid) !== controller) return [];
    if (cardManaValue(copiableValuesOf(state, event.oid)) < rule.minManaValue) return [];
    const entered = lookupObject(state.objects, event.oid);
    return [
      {
        ...match,
        triggeringCreature: event.oid,
        triggeringCreatureIncarnation: entered?.incarnation ?? 0,
      },
    ];
  }
  if (rule.kind === 'selfBlocksOrBecomesBlockedBy') {
    if (event.type !== 'blockersDeclared') return [];
    const matched = new Set<ObjectId>();
    const filter = rule.filter ?? {};
    for (const block of event.blocks) {
      if (rule.mode !== 'becomesBlockedBy' && block.blockers.includes(oid)) {
        if (satisfiesTargetFilter(state, block.attacker, { cardTypes: ['creature'], ...filter })) {
          matched.add(block.attacker);
        }
      }
      if (rule.mode !== 'blocks' && block.attacker === oid) {
        for (const blocker of block.blockers) {
          if (satisfiesTargetFilter(state, blocker, { cardTypes: ['creature'], ...filter })) {
            matched.add(blocker);
          }
        }
      }
    }
    if (matched.size === 0) return [];
    if (rule.oneOrMore === true) {
      const first = [...matched][0]!;
      return [
        {
          ...match,
          triggeringCreature: first,
          triggeringCreatureIncarnation: lookupObject(state.objects, first)?.incarnation ?? 0,
          triggeringPlayer: controllerOf(state, first),
        },
      ];
    }
    return [...matched].map((creatureOid) => ({
      ...match,
      triggeringCreature: creatureOid,
      triggeringCreatureIncarnation: lookupObject(state.objects, creatureOid)?.incarnation ?? 0,
      triggeringPlayer: controllerOf(state, creatureOid),
    }));
  }
  if (rule.kind === 'creatureDealsCombatDamageToCreature') {
    if (
      event.type !== 'damageDealt' ||
      !event.combat ||
      event.amount <= 0 ||
      event.target.kind !== 'permanent' ||
      !isCreatureObject(state, event.target.oid)
    ) {
      return [];
    }
    const dealer = event.sourceOid;
    const { other, self, filter, nontoken, controller: relation } = rule.subject;
    const matchesDealer =
      (filter.orSelf && dealer === oid) ||
      ((!other || dealer !== oid) &&
        (!self || dealer === oid) &&
        (!nontoken || lookupObject(state.objects, dealer)?.token === false) &&
        controllerMatches(relation, controller, controllerOf(state, dealer)) &&
        satisfiesTargetFilter(state, dealer, filter));
    if (!matchesDealer) return [];
    const damaged = event.target.oid;
    return [
      {
        ...match,
        triggeringCreature: damaged,
        triggeringCreatureIncarnation: lookupObject(state.objects, damaged)?.incarnation ?? 0,
        triggeringPlayer: controllerOf(state, damaged),
        triggeringDamageAmount: event.amount,
      },
    ];
  }
  if (
    rule.kind === 'combatDamageToPlayer' &&
    rule.orSelfEnters === true &&
    rule.subject.self === true &&
    event.type === 'permanentEntered' &&
    event.oid === oid
  ) {
    return [match];
  }
  if (
    rule.kind === 'enters' &&
    rule.orSelfTransformsInto === true &&
    rule.subject.self === true &&
    event.type === 'permanentTransformed' &&
    event.oid === oid
  ) {
    return [match];
  }
  if (
    rule.kind === 'attacks' &&
    rule.orSelfDies === true &&
    rule.subject.self === true &&
    event.type === 'zoneChanged' &&
    event.from === 'battlefield' &&
    event.to === 'graveyard' &&
    event.oid === oid
  ) {
    return [match];
  }
  if (
    rule.kind === 'casts' &&
    rule.orPlayLand === true &&
    event.type === 'landPlayed' &&
    controllerMatches(rule.subject.controller, controller, event.player)
  ) {
    return [{ ...match, triggeringPlayer: event.player }];
  }
  if (
    rule.kind === 'combatDamageToPlayer' &&
    (rule.includesNoncombat === true || rule.orPlaneswalker === true || rule.orBattle === true) &&
    event.type === 'damageDealt' &&
    event.amount > 0 &&
    (rule.includesNoncombat === true || event.combat)
  ) {
    const isPlayerHit = event.target.kind === 'player';
    const isPwHit =
      rule.orPlaneswalker === true &&
      event.target.kind === 'permanent' &&
      hasCardType(state, event.target.oid, 'planeswalker');
    const isBattleHit =
      rule.orBattle === true &&
      event.target.kind === 'permanent' &&
      hasCardType(state, event.target.oid, 'battle');
    if (!isPlayerHit && !isPwHit && !isBattleHit) return [];
    const recipientPlayer = isPlayerHit
      ? (event.target as { readonly kind: 'player'; readonly player: PlayerId }).player
      : controllerOf(state, (event.target as { readonly kind: 'permanent'; readonly oid: ObjectId }).oid);
    if (rule.recipient === 'opponent' && recipientPlayer === controller) return [];
    if (rule.recipient === 'you' && recipientPlayer !== controller) return [];
    const dealer = event.sourceOid;
    const {
      other,
      self,
      filter,
      nontoken,
      token,
      withCounter,
      anyCounter,
      controller: relation,
    } = rule.subject;
    const dealerObj = lookupObject(state.objects, dealer);
    const matchesDealer =
      (filter.orSelf && dealer === oid) ||
      ((!other || dealer !== oid) &&
        (!self || dealer === oid) &&
        (!nontoken || dealerObj?.token === false) &&
        (!token || dealerObj?.token === true) &&
        (withCounter === undefined ||
          (dealerObj !== undefined && counterCount(dealerObj.counters, withCounter) > 0)) &&
        (anyCounter !== true || (dealerObj !== undefined && hasAnyCounter(dealerObj.counters))) &&
        controllerMatches(relation, controller, controllerOf(state, dealer)) &&
        satisfiesTargetFilter(state, dealer, filter));
    if (!matchesDealer) return [];
    return [
      {
        ...match,
        triggeringPlayer: recipientPlayer,
        triggeringDamageAmount: event.amount,
        ...(!self
          ? {
              triggeringCreature: dealer,
              triggeringCreatureIncarnation: dealerObj?.incarnation ?? 0,
            }
          : {}),
      },
    ];
  }
  if (!subjects) return [];
  if (rule.kind === 'attacks' && rule.alone === true && subjects.oids.length !== 1) {
    return [];
  }
  if (rule.kind === 'casts' && rule.duringOpponentsTurn === true && state.turn.active === controller) {
    return [];
  }
  if (rule.kind === 'casts' && rule.chosenColor === true) {
    const sourceObj = lookupObject(state.objects, oid);
    const chosen = sourceObj?.chosenColors ?? [];
    if (chosen.length === 0) return [];
    const spellOid = subjects.oids[0];
    if (spellOid === undefined) return [];
    const spellObj = lookupObject(state.objects, spellOid);
    const spellCardObj = spellObj?.faceCard ?? spellObj?.card;
    const spellColors = spellCardObj === undefined ? [] : effectiveCardColors(state, spellCardObj);
    if (!spellColors.some((c) => chosen.includes(c))) return [];
  }
  if (
    rule.kind === 'casts' &&
    rule.nthSpellEachTurn !== undefined &&
    (state.turn.spellsCastThisTurn?.[subjects.player ?? controller] ?? 0) !== rule.nthSpellEachTurn
  ) {
    return [];
  }
  if (
    rule.kind === 'casts' &&
    rule.fromHand === true &&
    !(event.type === 'spellCast' && event.fromZone === 'hand')
  ) {
    return [];
  }
  if (
    rule.kind === 'attacks' &&
    rule.firstTimeEachTurn === true &&
    (state.turn.firstAttackTriggeredThisTurn ?? []).includes(oid)
  ) {
    return [];
  }
  if (
    rule.kind === 'casts' &&
    rule.nthSpellThisTurn !== undefined &&
    !(
      event.type === 'spellCast' &&
      (state.turn.spellsCastThisTurn?.[event.player] ?? 0) === rule.nthSpellThisTurn
    )
  ) {
    return [];
  }
  if (
    (rule.kind === 'casts' ||
      rule.kind === 'enters' ||
      rule.kind === 'dies' ||
      rule.kind === 'leaves' ||
      rule.kind === 'sacrifices') &&
    rule.duringYourTurn === true &&
    state.turn.active !== controller
  ) {
    return [];
  }
  if (
    rule.kind === 'enters' &&
    rule.entersTapped === true &&
    event.type === 'permanentEntered' &&
    lookupObject(state.objects, event.oid)?.enteredTapped !== true
  ) {
    return [];
  }
  if (rule.kind === 'casts' && rule.fromOtherThanHand === true) {
    if (event.type !== 'spellCast' || event.fromZone === 'hand') return [];
  }
  if (rule.kind === 'casts' && rule.fromGraveyard === true) {
    if (event.type !== 'spellCast' || event.fromZone !== 'graveyard') return [];
  }
  if (rule.kind === 'casts' && rule.fromExile === true) {
    if (event.type !== 'spellCast' || event.fromZone !== 'exile') return [];
  }
  if (rule.kind === 'casts' && rule.colorless === true) {
    const spellOid = subjects.oids[0];
    const spellObj = spellOid === undefined ? undefined : lookupObject(state.objects, spellOid);
    const spellCardObj = spellObj?.faceCard ?? spellObj?.card;
    const spellColors = spellCardObj === undefined ? [] : effectiveCardColors(state, spellCardObj);
    if (spellColors.length > 0) return [];
  }
  if (rule.kind === 'casts' && rule.multiColors !== undefined && rule.multiColors.length > 0) {
    const spellOid = subjects.oids[0];
    const spellObj = spellOid === undefined ? undefined : lookupObject(state.objects, spellOid);
    const spellCardObj = spellObj?.faceCard ?? spellObj?.card;
    const spellColors = spellCardObj === undefined ? [] : effectiveCardColors(state, spellCardObj);
    if (!spellColors.some((c) => rule.multiColors!.includes(c))) return [];
  }
  if (rule.kind === 'casts' && rule.instantSorceryOrSubtype !== undefined) {
    const spellOid = subjects.oids[0];
    const spellObj = spellOid === undefined ? undefined : lookupObject(state.objects, spellOid);
    const c = spellObj?.faceCard ?? spellObj?.card;
    if (
      c === undefined ||
      (c.kind !== 'instant' && c.kind !== 'sorcery' && !c.subtypes.includes(rule.instantSorceryOrSubtype))
    ) {
      return [];
    }
  }
  if (rule.kind === 'casts' && rule.noncreatureOrSubtype !== undefined) {
    const spellOid = subjects.oids[0];
    const spellObj = spellOid === undefined ? undefined : lookupObject(state.objects, spellOid);
    const c = spellObj?.faceCard ?? spellObj?.card;
    if (c === undefined || (c.kind === 'creature' && !c.subtypes.includes(rule.noncreatureOrSubtype))) {
      return [];
    }
  }
  if (rule.kind === 'casts' && rule.hasAdventure === true) {
    const spellOid = subjects.oids[0];
    const spellObj = spellOid === undefined ? undefined : lookupObject(state.objects, spellOid);
    if (spellObj === undefined || !('adventure' in spellObj.card) || spellObj.card.adventure === undefined) {
      return [];
    }
  }
  if (rule.kind === 'casts' && rule.hasCascade === true) {
    const spellOid = subjects.oids[0];
    const spellObj = spellOid === undefined ? undefined : lookupObject(state.objects, spellOid);
    if (!spellObj?.card.keywordAbilities?.some((k) => k.kind === 'cascade')) return [];
  }
  if (rule.kind === 'casts' && rule.hasXInManaCost === true) {
    const spellOid = subjects.oids[0];
    const spellObj = spellOid === undefined ? undefined : lookupObject(state.objects, spellOid);
    if (spellObj === undefined || spellObj.card.kind === 'land' || !spellObj.card.manaCost.hasX) return [];
  }
  if (rule.kind === 'casts' && rule.maxManaValue !== undefined) {
    const spellOid = subjects.oids[0];
    const spellObj = spellOid === undefined ? undefined : lookupObject(state.objects, spellOid);
    if (spellObj === undefined || cardManaValue(spellObj.card) > rule.maxManaValue) return [];
  }
  if (rule.kind === 'casts' && rule.minCreaturePower !== undefined) {
    const spellOid = subjects.oids[0];
    const spellObj = spellOid === undefined ? undefined : lookupObject(state.objects, spellOid);
    if (
      spellObj === undefined ||
      spellObj.card.kind !== 'creature' ||
      spellObj.card.power < rule.minCreaturePower
    ) {
      return [];
    }
  }
  if (rule.kind === 'casts' && rule.targetingControlledCreature === true) {
    if (event.type !== 'spellCast' && event.type !== 'spellCopied') return [];
    const stackEntry = state.stack.find((item) => item.oid === event.oid);
    const targetList = [
      ...event.targets.filter((t): t is NonNullable<typeof t> => t !== null),
      ...('multiTargets' in event && event.multiTargets !== undefined
        ? Object.values(event.multiTargets).flat()
        : Object.values(stackEntry?.multiTargets ?? {}).flat()),
    ];
    const targetsMyCreature = targetList.some(
      (t) =>
        t.kind === 'permanent' && isCreatureObject(state, t.oid) && controllerOf(state, t.oid) === controller,
    );
    if (!targetsMyCreature) return [];
  }
  if (rule.kind === 'casts' && rule.firstOfTurn === true) {
    const inc = lookupObject(state.objects, oid)?.incarnation ?? 0;
    const onceKey = `${String(oid)}:${String(inc)}:${String(index)}`;
    if ((state.turn.triggeredOnceThisTurn ?? []).includes(onceKey)) return [];
  }
  if (rule.kind === 'attacks' && rule.attacksTarget !== undefined && event.type === 'attackersDeclared') {
    const validAttackers = new Set(
      event.attacks
        .filter((a) =>
          rule.attacksTarget === 'you'
            ? a.defender === controller
            : typeof a.defender === 'number'
              ? a.defender !== controller
              : controllerOf(state, a.defender.oid) !== controller,
        )
        .map((a) => a.oid),
    );
    if (!subjects.oids.some((s) => validAttackers.has(s))) return [];
  }
  if (
    rule.kind === 'casts' &&
    rule.firstDuringOpponentsTurn === true &&
    (state.turn.active === controller ||
      subjects.player !== controller ||
      (state.turn.spellsCastThisTurn?.[controller] ?? 0) !== 1)
  ) {
    return [];
  }
  if (rule.kind === 'casts' && rule.firstNoncreatureOfTurn === true) {
    const spellOid = subjects.oids[0];
    const spellObj = spellOid === undefined ? undefined : lookupObject(state.objects, spellOid);
    const totalNoncreature =
      (state.turn.noncreatureSpellsCastThisTurn?.[0] ?? 0) +
      (state.turn.noncreatureSpellsCastThisTurn?.[1] ?? 0);
    if (spellObj === undefined || spellObj.card.kind === 'creature' || totalNoncreature !== 1) return [];
  }
  if (rule.kind === 'casts' && rule.multicolored === true) {
    const spellOid = subjects.oids[0];
    const spellObj = spellOid === undefined ? undefined : lookupObject(state.objects, spellOid);
    const spellColors = spellObj?.faceCard?.colors ?? spellObj?.card.colors ?? [];
    if (spellColors.length < 2) return [];
  }
  if (rule.kind === 'casts' && rule.spiritOrArcane === true) {
    const spellOid = subjects.oids[0];
    const spellObj = spellOid === undefined ? undefined : lookupObject(state.objects, spellOid);
    const subs = spellObj?.faceCard?.subtypes ?? spellObj?.card.subtypes ?? [];
    if (!subs.includes('Spirit') && !subs.includes('Arcane')) return [];
  }
  if (
    rule.kind === 'casts' &&
    rule.fromLibrary === true &&
    !(event.type === 'spellCast' && event.fromZone === 'library')
  ) {
    return [];
  }
  if (rule.kind === 'casts' && (rule.targetingSelf === true || rule.targetingOnlySelf === true)) {
    if (event.type !== 'spellCast' && event.type !== 'spellCopied') return [];
    const stackEntry = state.stack.find((item) => item.oid === event.oid);
    const targetList = [
      ...event.targets.filter((t): t is NonNullable<typeof t> => t !== null),
      ...('multiTargets' in event && event.multiTargets !== undefined
        ? Object.values(event.multiTargets).flat()
        : Object.values(stackEntry?.multiTargets ?? {}).flat()),
    ];
    const targetsSelf = targetList.some((t) => t.kind === 'permanent' && t.oid === oid);
    if (!targetsSelf) return [];
    if (
      rule.targetingOnlySelf === true &&
      !targetList.every((t) => t.kind === 'permanent' && t.oid === oid)
    ) {
      return [];
    }
  }
  if (
    rule.kind === 'combatDamageToPlayer' &&
    rule.recipient === 'opponent' &&
    !(event.type === 'damageDealt' && event.target.kind === 'player' && event.target.player !== controller)
  )
    return [];
  if (
    rule.kind === 'combatDamageToPlayer' &&
    rule.recipient === 'you' &&
    !(event.type === 'damageDealt' && event.target.kind === 'player' && event.target.player === controller)
  )
    return [];
  if (
    rule.kind === 'casts' &&
    rule.fromHand === true &&
    !(event.type === 'spellCast' && lookupObject(state.objects, event.oid)?.castFromHand === true)
  )
    return [];
  const oids =
    rule.kind === subjects.kind ||
    (rule.kind === 'leaves' && subjects.alsoLeaves) ||
    (rule.kind === 'attacksOrBlocks' && (subjects.kind === 'attacks' || subjects.kind === 'blocks'))
      ? subjects.oids
      : rule.kind === 'becomesBlocked'
        ? blocked
        : [];
  if (rule.kind === 'attacks' && rule.alone === true && subjects.oids.length !== 1) {
    return [];
  }
  const {
    other,
    self,
    orEnchanted,
    filter,
    nontoken,
    token,
    withCounter,
    anyCounter,
    controller: relation,
  } = rule.subject;
  const sourceAttachedTo = orEnchanted === true ? lookupObject(state.objects, oid)?.attachedTo : undefined;
  const matchesFilter = rule.kind === 'casts' ? spellSatisfiesFilter : satisfiesTargetFilter;
  const damagedBySource = rule.kind === 'dies' && rule.subject.damagedBySourceThisTurn === true;
  const sourceIncarnation = lookupObject(state.objects, oid)?.incarnation ?? 0;
  const wasDamagedBySource = (subject: ObjectId): boolean => {
    const incarnation = lookupObject(state.objects, subject)?.incarnation ?? 0;
    return (state.turn.damagedBySourceThisTurn ?? []).some(
      (pair) =>
        pair.sourceOid === oid &&
        pair.sourceIncarnation === sourceIncarnation &&
        pair.oid === subject &&
        pair.incarnation === incarnation,
    );
  };
  const chosenType =
    rule.subject.chosenCreatureType === true
      ? lookupObject(state.objects, oid)?.chosenCreatureType
      : undefined;
  const hasRequiredCounter = (subject: ObjectId): boolean => {
    const obj = lookupObject(state.objects, subject);
    if (withCounter !== undefined && (obj === undefined || counterCount(obj.counters, withCounter) <= 0)) {
      return false;
    }
    if (anyCounter === true && (obj === undefined || !hasAnyCounter(obj.counters))) {
      return false;
    }
    return true;
  };
  const matchesSubject = (subject: ObjectId): boolean =>
    (filter.orSelf && subject === oid) ||
    (self === true &&
      orEnchanted === true &&
      sourceAttachedTo !== undefined &&
      subject === sourceAttachedTo) ||
    ((!other || subject !== oid) &&
      (!self || subject === oid) &&
      (!damagedBySource || wasDamagedBySource(subject)) &&
      (!nontoken || lookupObject(state.objects, subject)?.token === false) &&
      (rule.subject.chosenCreatureType !== true ||
        (chosenType !== undefined &&
          (rule.kind === 'casts'
            ? spellSatisfiesFilter(state, subject, { subtypes: [chosenType] })
            : satisfiesTargetFilter(state, subject, { subtypes: [chosenType] })))) &&
      (!token || lookupObject(state.objects, subject)?.token === true) &&
      (rule.subject.modified !== true || isModifiedPermanent(state, subject)) &&
      (rule.subject.commander !== true ||
        state.commander?.cards[0] === subject ||
        state.commander?.cards[1] === subject) &&
      hasRequiredCounter(subject) &&
      controllerMatches(relation, controller, subjects.player ?? controllerOf(state, subject)) &&
      (matchesFilter(state, subject, filter) ||
        (rule.subject.orSubtypes?.some((sub) => characteristicsOf(state, subject).subtypes.includes(sub)) ??
          false)));
  if (rule.subject.oneOrMore === true) {
    const matchedOids = oids.filter(matchesSubject);
    return matchedOids.length > 0
      ? [
          {
            ...match,
            triggeringDamageAmount: matchedOids.length,
            ...(matchedOids[0] !== undefined
              ? {
                  triggeringCreature: matchedOids[0],
                  triggeringCreatureIncarnation:
                    lookupObject(state.objects, matchedOids[0])?.incarnation ?? 0,
                  triggeringPlayer: subjects.player ?? controllerOf(state, matchedOids[0]),
                }
              : {}),
          },
        ]
      : [];
  }
  return oids.flatMap((subject) =>
    matchesSubject(subject)
      ? [
          rule.kind === 'casts' && subjects.player !== undefined
            ? (() => {
                const castObj = lookupObject(state.objects, subject);
                const stackEntry = state.stack.find((s) => s.oid === subject);
                const xCount =
                  castObj !== undefined && castObj.card.kind !== 'land' && castObj.card.manaCost.hasX
                    ? (castObj.card.manaCost.xSymbols ?? 1) * (stackEntry?.x ?? 0)
                    : 0;
                const mv = castObj !== undefined ? cardManaValue(castObj.card) + xCount : 0;
                return {
                  ...match,
                  triggeringPlayer: subjects.player,
                  triggeringDamageAmount: mv,
                  triggeringStackObject: subject,
                };
              })()
            : rule.kind === 'blocks'
              ? {
                  ...match,
                  triggeringPlayer: controllerOf(state, subject),
                  triggeringCreature: subject,
                  triggeringCreatureIncarnation: lookupObject(state.objects, subject)?.incarnation ?? 0,
                }
              : rule.kind === 'dies' && !self
                ? {
                    ...match,
                    triggeringPlayer: controllerOf(state, subject),
                    triggeringCreature: subject,
                    triggeringCreatureIncarnation: lookupObject(state.objects, subject)?.incarnation ?? 0,
                    ...(event.type === 'zoneChanged' && event.departingCreaturePower !== undefined
                      ? { triggeringCreaturePower: event.departingCreaturePower }
                      : {}),
                  }
                : rule.kind === 'enters' && !self
                  ? {
                      ...match,
                      triggeringPlayer: controllerOf(state, subject),
                      triggeringCreature: subject,
                      triggeringCreatureIncarnation: lookupObject(state.objects, subject)?.incarnation ?? 0,
                      ...(characteristicsOf(state, subject).cardTypes.includes('creature')
                        ? { triggeringCreatureToughness: toughnessOf(state, subject) }
                        : {}),
                    }
                  : rule.kind === 'becomesBlocked' && self
                    ? { ...match, triggeringPlayer: opponentOf(controller) }
                    : rule.kind === 'combatDamageToPlayer' &&
                        event.type === 'damageDealt' &&
                        event.target.kind === 'player'
                      ? {
                          ...match,
                          triggeringPlayer: event.target.player,
                          triggeringDamageAmount: event.amount,
                          ...(!self
                            ? {
                                triggeringCreature: subject,
                                triggeringCreatureIncarnation:
                                  lookupObject(state.objects, subject)?.incarnation ?? 0,
                              }
                            : {}),
                        }
                      : (rule.kind === 'combatDamageToPlayer' ||
                            rule.kind === 'becomesBlocked' ||
                            rule.kind === 'turnedFaceUp' ||
                            rule.kind === 'attacks' ||
                            rule.kind === 'leaves' ||
                            rule.kind === 'sacrifices') &&
                          !self
                        ? {
                            ...match,
                            triggeringPlayer: subjects.player ?? controllerOf(state, subject),
                            triggeringCreature: subject,
                            triggeringCreatureIncarnation:
                              lookupObject(state.objects, subject)?.incarnation ?? 0,
                            ...(rule.kind === 'sacrifices' &&
                            lookupObject(state.objects, subject)?.token === true
                              ? { triggeringCreatureWasToken: true as const }
                              : {}),
                          }
                        : rule.kind === 'attacks' && self
                          ? { ...match, triggeringPlayer: opponentOf(controller) }
                          : match,
        ]
      : [],
  );
}

export function structuredTriggerMatches(
  state: GameState,
  event: GameEvent,
  damageBatch?: readonly DamageBatchEntry[],
) {
  const subjects = objectSubjects(state, event);
  const blocked =
    event.type === 'blockersDeclared'
      ? [...new Set(event.blocks.filter((block) => block.blockers.length > 0).map((block) => block.attacker))]
      : [];
  if (
    !subjects &&
    event.type !== 'stepBegan' &&
    event.type !== 'cardDrawn' &&
    event.type !== 'cardsDiscarded' &&
    event.type !== 'cardsScried' &&
    event.type !== 'lifeChanged' &&
    event.type !== 'abilityActivated' &&
    event.type !== 'triggerTargetsChosen' &&
    event.type !== 'spellCopied' &&
    event.type !== 'zoneChanged' &&
    event.type !== 'countersPlaced' &&
    event.type !== 'creatureCrewedVehicle' &&
    event.type !== 'creatureExploited' &&
    event.type !== 'outlastActivated' &&
    event.type !== 'cardsExiledFromGraveyard' &&
    event.type !== 'blockersDeclared' &&
    event.type !== 'damageDealt' &&
    event.type !== 'energyChanged' &&
    event.type !== 'spellCountered' &&
    event.type !== 'monarchChanged' &&
    event.type !== 'dayNightChanged' &&
    event.type !== 'ringTempted' &&
    event.type !== 'counterRemoved' &&
    event.type !== 'librarySearched' &&
    event.type !== 'doorUnlocked' &&
    event.type !== 'cardCycled' &&
    event.type !== 'cardsSurveilled' &&
    event.type !== 'manaProduced' &&
    event.type !== 'permanentTransformed' &&
    event.type !== 'landPlayed' &&
    event.type !== 'libraryShuffled' &&
    event.type !== 'cardsMilled' &&
    event.type !== 'triggerModeChosen' &&
    damageBatch === undefined
  )
    return [];
  const battlefieldMatches = triggerBearingPermanents(state).flatMap((oid) => {
    const controller = controllerOf(state, oid);
    return abilitiesOf(state, oid).flatMap((ability, index) =>
      ability.kind === 'triggered' &&
      ability.event !== undefined &&
      (ability.triggerZone === undefined || ability.triggerZone === 'commandOrBattlefield') &&
      !(ability.event.kind === 'phase' && ability.event.ifExiledWithCounter !== undefined)
        ? matchStructuredRule(
            state,
            event,
            subjects,
            blocked,
            damageBatch,
            oid,
            controller,
            ability.event,
            index,
          )
        : [],
    );
  });
  const graveyardMatches = ([0, 1] as const).flatMap((player) =>
    state.players[player].graveyard.flatMap((oid) =>
      copiableValuesOf(state, oid).abilities.flatMap((ability, index) =>
        ability.kind === 'triggered' && ability.event !== undefined && ability.triggerZone === 'graveyard'
          ? matchStructuredRule(
              state,
              event,
              subjects,
              blocked,
              damageBatch,
              oid,
              player,
              ability.event,
              index,
            )
          : [],
      ),
    ),
  );
  const selfDeathAttackMatches =
    event.type === 'zoneChanged' && event.from === 'battlefield' && event.to === 'graveyard'
      ? (() => {
          const departing = lookupObject(state.objects, event.oid);
          const departingAbilities =
            departing?.lastKnownAbilities ?? copiableValuesOf(state, event.oid).abilities;
          return departingAbilities.flatMap((ability, index) =>
            ability.kind === 'triggered' &&
            ability.event?.kind === 'attacks' &&
            ability.event.orSelfDies === true &&
            ability.event.subject.self === true
              ? [{ oid: event.oid, structuredIndex: index, condition: 'structured' as const }]
              : [],
          );
        })()
      : [];
  const selfDiesOrExiledMatches =
    event.type === 'zoneChanged' && event.from === 'battlefield' && event.to === 'exile'
      ? (() => {
          const departing = lookupObject(state.objects, event.oid);
          const departingAbilities =
            departing?.lastKnownAbilities ?? copiableValuesOf(state, event.oid).abilities;
          return departingAbilities.flatMap((ability, index) =>
            ability.kind === 'triggered' &&
            ability.event?.kind === 'dies' &&
            ability.event.orExiledFromBattlefield === true &&
            ability.event.subject.self === true
              ? [{ oid: event.oid, structuredIndex: index, condition: 'structured' as const }]
              : [],
          );
        })()
      : [];
  const exileMatches =
    event.type === 'zoneChanged' && event.from === 'battlefield' && event.to === 'graveyard'
      ? state.exile.flatMap((oid) => {
          const exiled = lookupObject(state.objects, oid);
          const departing = lookupObject(state.objects, event.oid);
          if (
            exiled?.haunting === undefined ||
            exiled.haunting.oid !== event.oid ||
            exiled.haunting.incarnation !== (departing?.incarnation ?? 0)
          ) {
            return [];
          }
          return copiableValuesOf(state, oid).abilities.flatMap((ability, index) =>
            ability.kind === 'triggered' && ability.event?.kind === 'hauntedCreatureDies'
              ? [{ oid, structuredIndex: index, condition: 'structured' as const }]
              : [],
          );
        })
      : event.type === 'stepBegan' && event.step === 'upkeep'
        ? state.exile.flatMap((oid) => {
            const exiled = lookupObject(state.objects, oid);
            if (exiled === undefined || exiled.owner !== event.active) return [];
            return copiableValuesOf(state, oid).abilities.flatMap((ability, index) =>
              ability.kind === 'triggered' &&
              ability.event?.kind === 'phase' &&
              ability.event.ifExiledWithCounter !== undefined &&
              counterCount(exiled.counters, ability.event.ifExiledWithCounter) > 0
                ? matchStructuredRule(
                    state,
                    event,
                    subjects,
                    blocked,
                    damageBatch,
                    oid,
                    exiled.owner,
                    ability.event,
                    index,
                  )
                : [],
            );
          })
        : [];
  const commandMatches = (state.commander?.cards ?? []).flatMap((cmdOid) => {
    const obj = lookupObject(state.objects, cmdOid);
    if (obj?.zone !== 'command') return [];
    const controller = obj.owner;
    return copiableValuesOf(state, cmdOid).abilities.flatMap((ability, index) =>
      ability.kind === 'triggered' &&
      ability.event !== undefined &&
      ability.triggerZone === 'commandOrBattlefield'
        ? matchStructuredRule(
            state,
            event,
            subjects,
            blocked,
            damageBatch,
            cmdOid,
            controller,
            ability.event,
            index,
          )
        : [],
    );
  });
  return [
    ...battlefieldMatches,
    ...graveyardMatches,
    ...commandMatches,
    ...selfDeathAttackMatches,
    ...selfDiesOrExiledMatches,
    ...exileMatches,
  ];
}

export function emblemTriggerMatchCount(
  state: GameState,
  event: GameEvent,
  rule: StructuredTrigger,
  emblemController: PlayerId,
): number {
  if (rule.kind === 'draws')
    return event.type === 'cardDrawn' && controllerMatches(rule.controller, emblemController, event.player)
      ? 1
      : 0;
  if (rule.kind === 'phase') {
    return event.type === 'stepBegan' &&
      event.step === rule.step &&
      controllerMatches(rule.controller, emblemController, event.active)
      ? 1
      : 0;
  }
  if (rule.kind !== 'casts' && rule.kind !== 'enters' && rule.kind !== 'dies') return 0;
  const subjects = objectSubjects(state, event);
  if (subjects?.kind !== rule.kind) return 0;
  const { filter, nontoken, controller: relation } = rule.subject;
  const matchesFilter = rule.kind === 'casts' ? spellSatisfiesFilter : satisfiesTargetFilter;
  return subjects.oids.filter(
    (subject) =>
      (!nontoken || lookupObject(state.objects, subject)?.token === false) &&
      controllerMatches(relation, emblemController, subjects.player ?? controllerOf(state, subject)) &&
      matchesFilter(state, subject, filter),
  ).length;
}
