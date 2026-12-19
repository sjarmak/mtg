import {
  cardManaValue,
  isEmbalmAbility,
  isEternalizeAbility,
  manaValue,
  printedCardTypes,
  type StructuredTrigger,
} from '@mtg/dsl';
import { counterCount } from './continuous';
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
    if (event.type !== 'cardDrawn' || !controllerMatches(rule.controller, controller, event.player)) {
      return [];
    }
    if (
      rule.nthCardEachTurn !== undefined &&
      (state.turn.cardsDrawnThisTurn?.[event.player] ?? 0) !== rule.nthCardEachTurn
    ) {
      return [];
    }
    return [match];
  }
  if (rule.kind === 'gainsLife') {
    return event.type === 'lifeChanged' &&
      (event.reason === 'gainLife' || event.reason === 'lifelink') &&
      controllerMatches(rule.controller, controller, event.player)
      ? [{ ...match, triggeringDamageAmount: event.delta }]
      : [];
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
    return event.oids
      .filter((discardedOid) => rule.other !== true || discardedOid !== oid)
      .map(() => ({ ...match, triggeringPlayer: event.player }));
  }
  if (rule.kind === 'attacksAndIsntBlocked') {
    if (event.type !== 'blockersDeclared') return [];
    const attacking = state.combat.attacks.some((a) => a.oid === oid);
    if (!attacking) return [];
    const isBlocked = event.blocks.some((b) => b.attacker === oid && b.blockers.length > 0);
    return isBlocked ? [] : [match];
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
    const expectedStep = rule.step === 'firstMain' ? 'precombatMain' : rule.step;
    return event.type === 'stepBegan' &&
      event.step === expectedStep &&
      controllerMatches(rule.controller, controller, event.active)
      ? [{ ...match, triggeringPlayer: event.active }]
      : [];
  }
  if (rule.kind === 'attackersDeclared') {
    return event.type === 'attackersDeclared' &&
      event.attacks.length >= (rule.minAttackers ?? 1) &&
      controllerMatches(rule.controller, controller, event.player)
      ? [match]
      : [];
  }
  if (rule.kind === 'becomesTarget') {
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
            },
          ]
        : [];
    });
  }
  if (rule.kind === 'scry') {
    return event.type === 'cardsScried' && controllerMatches(rule.controller, controller, event.player)
      ? [match]
      : [];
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
    if (event.type !== 'countersPlaced' || event.counter !== rule.counter || event.count <= 0) {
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
    for (const block of event.blocks) {
      if (block.attacker === host) {
        for (const blocker of block.blockers) {
          if (hasSubtype(state, blocker, rule.subtype)) {
            hits.push({
              ...match,
              triggeringCreature: blocker,
              triggeringCreatureIncarnation: lookupObject(state.objects, blocker)?.incarnation ?? 0,
            });
          }
        }
      } else if (block.blockers.includes(host) && hasSubtype(state, block.attacker, rule.subtype)) {
        hits.push({
          ...match,
          triggeringCreature: block.attacker,
          triggeringCreatureIncarnation: lookupObject(state.objects, block.attacker)?.incarnation ?? 0,
        });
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
  if (rule.kind === 'tapsForMana') return [];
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
      !spellObj.card.colors.includes('W')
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
    const spellColors = spellObj?.faceCard?.colors ?? spellObj?.card.colors ?? [];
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
  if (rule.kind === 'casts' && rule.duringYourTurn === true && state.turn.active !== controller) {
    return [];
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
    if (withCounter === undefined) return true;
    const obj = lookupObject(state.objects, subject);
    return obj !== undefined && counterCount(obj.counters, withCounter) > 0;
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
      hasRequiredCounter(subject) &&
      controllerMatches(relation, controller, subjects.player ?? controllerOf(state, subject)) &&
      (matchesFilter(state, subject, filter) ||
        (rule.subject.orSubtypes?.some((sub) => characteristicsOf(state, subject).subtypes.includes(sub)) ??
          false)));
  if (rule.subject.oneOrMore === true) {
    return oids.some(matchesSubject) ? [match] : [];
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
                return { ...match, triggeringPlayer: subjects.player, triggeringDamageAmount: mv };
              })()
            : rule.kind === 'blocks'
              ? {
                  ...match,
                  triggeringPlayer: controllerOf(state, subject),
                  triggeringCreature: subject,
                  triggeringCreatureIncarnation: lookupObject(state.objects, subject)?.incarnation ?? 0,
                }
              : rule.kind === 'dies' && !self
                ? { ...match, triggeringPlayer: controllerOf(state, subject) }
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
                    : (rule.kind === 'combatDamageToPlayer' ||
                          rule.kind === 'becomesBlocked' ||
                          rule.kind === 'turnedFaceUp') &&
                        !self
                      ? {
                          ...match,
                          triggeringPlayer: controllerOf(state, subject),
                          triggeringCreature: subject,
                          triggeringCreatureIncarnation:
                            lookupObject(state.objects, subject)?.incarnation ?? 0,
                        }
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
    event.type !== 'librarySearched' &&
    event.type !== 'doorUnlocked' &&
    damageBatch === undefined
  )
    return [];
  const battlefieldMatches = triggerBearingPermanents(state).flatMap((oid) => {
    const controller = controllerOf(state, oid);
    return abilitiesOf(state, oid).flatMap((ability, index) =>
      ability.kind === 'triggered' &&
      ability.event !== undefined &&
      ability.triggerZone === undefined &&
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
  return [...battlefieldMatches, ...graveyardMatches, ...exileMatches];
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
