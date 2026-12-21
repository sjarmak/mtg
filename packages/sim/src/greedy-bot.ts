/**
 * The tier-1 greedy bot: one dispatcher over the kernel's sixteen decision kinds.
 *
 * It holds no rules knowledge. Every decision is either picked from the
 * kernel's enumerated options (priority, a trigger's targets, a trigger's "you
 * may", the legend rule) or constructed and handed back for `validateAction` to
 * re-check
 * (attacks, blocks, ordering, discards, the opening hand) — the
 * kernel's documented guarantee that a constructed declaration is checked as
 * hard as an enumerated one is what lets the combat policies ignore the capped
 * enumeration entirely.
 *
 * Shape follows the Forge decomposition (`docs/research/prior-art-mtg-ai.md`
 * §2.1): per-decision policies, shared evaluators, combat solved separately
 * from casting, all tuning in a profile object.
 *
 * One profile reaches the policies: `GreedyBotConfig`, whose `race` section
 * carries the global "who is winning" term the attack, block and removal
 * policies read on top of their local arithmetic. It is a single object on
 * purpose — it is what a `BotSpec` carries across the worker boundary, so a
 * profile a caller sets is the profile every thread plays.
 */
import { counterStatBonus, isCastable, spellEffectsFor } from '@mtg/dsl';
import {
  controllerOf,
  getObject,
  hasCardType,
  playerOf,
  satisfyMustBeBlocked,
  lookupObject,
  tableObjects,
  validateAction,
} from '@mtg/kernel';
import type { Action, AgentView, PlayerAgent } from '@mtg/kernel';
import type { GreedyBotConfig } from './config';
import { DEFAULT_GREEDY_CONFIG } from './config';
import {
  chooseActivation,
  chooseJhoiraActivation,
  chooseMomirActivation,
  shouldPrioritizeJhoiraBeforeMomir,
} from './policies/activate';
import { createFreeEquipGuard } from './policies/free-equip';
import { createTapUntapGuard } from './policies/tap-untap';
import { bestTargetingPerCard, chooseCast } from './policies/cast';
import { chooseLandDrop } from './policies/land';
import { chooseAttackers } from './policies/attack';
import { chooseBlocks } from './policies/block';
import { chooseLegendToKeep } from './policies/legend';
import { chooseAttackerOrder, chooseBlockerOrder, chooseDiscards } from './policies/misc';
import { chooseMulligan } from './policies/mulligan';
import { choosePermanentToSacrifice } from './policies/sacrifice';
import { chooseEntryCopy, choosePermanentToReturn, choosePopulateToken } from './policies/permanent-choice';
import { chooseSpellTargets } from './policies/spell-targets';
import { chooseSearchLibrary, chooseScry, createSearchExhaustionGuard } from './policies/library';
import { answerMay, answerOptionalTrigger, answerUnless, chooseTriggerTargets } from './policies/trigger';
import { boardCreatureValue, handToBattlefieldCardValue, standingPermanentValue } from './evaluate';

type PlayLandAction = Extract<Action, { type: 'playLand' }>;

function exchangeControlChoice(view: AgentView, config: GreedyBotConfig): Action | null {
  if (view.decision.kind !== 'pluralTargets') return null;
  const pending = view.state.pendingPluralTargets;
  if (pending?.origin !== 'cast') return null;
  const physical = getObject(view.state, pending.oid);
  const free = pending.castingCost === 'withoutMana' ? view.state.pendingFreeCast : undefined;
  const card = free?.oid === pending.oid ? (free.card ?? physical.card) : physical.card;
  if (!isCastable(card)) return null;
  const effect = spellEffectsFor(card, pending.mode ?? null, 'ordinary')[view.decision.effectIndex];
  if (effect?.kind !== 'exchangeControl') return null;

  const candidates = view.decision.options.filter(
    (
      action,
    ): action is Extract<Action, { type: 'choosePluralTarget' }> & {
      readonly target: { readonly kind: 'permanent'; readonly oid: string };
    } => action.type === 'choosePluralTarget' && action.target?.kind === 'permanent',
  );
  const first = view.decision.selected[0];
  const wantMine = first?.kind === 'permanent' ? controllerOf(view.state, first.oid) !== view.player : true;
  const useful = candidates.filter(
    (action) => (controllerOf(view.state, action.target.oid) === view.player) === wantMine,
  );
  if (useful.length === 0) return null;
  return useful.reduce((best, action) => {
    const value = boardCreatureValue(config.cast, view.state, action.target.oid);
    const bestValue = boardCreatureValue(config.cast, view.state, best.target.oid);
    return wantMine ? (value < bestValue ? action : best) : value > bestValue ? action : best;
  });
}

function choosePluralTarget(view: AgentView, config: GreedyBotConfig): Action {
  const exchange = exchangeControlChoice(view, config);
  if (exchange !== null) return exchange;
  const finish = view.decision.options.find(
    (action) => action.type === 'choosePluralTarget' && action.target === null,
  );
  if (view.decision.kind === 'pluralTargets' && view.decision.selected.length > 0 && finish !== undefined) {
    return finish;
  }
  const useful = view.decision.options.find((action) => {
    if (action.type !== 'choosePluralTarget' || action.target === null) return false;
    if (action.target.kind === 'player') return action.target.player !== view.player;
    if (action.target.kind === 'spell') return true;
    return controllerOf(view.state, action.target.oid) !== view.player;
  });
  const chosen = useful ?? finish ?? view.decision.options[0];
  if (chosen === undefined) throw new Error('greedy bot: plural target choice offered no option');
  return chosen;
}

function decidePriority(view: AgentView, config: GreedyBotConfig): Action {
  const lands: PlayLandAction[] = [];
  for (const option of view.decision.options) {
    if (option.type === 'playLand') lands.push(option);
  }
  const land = chooseLandDrop(view.state, view.player, lands, config.land);
  if (land !== null) return land;

  const cast = chooseCast(view, config);
  if (cast !== null) return cast;

  // In Momir / MoJho / MoJhoSto, prioritize avatar activations before generic
  // mana-sink abilities so creature abilities do not steal mana from them.
  if (view.state.momir !== undefined) {
    if (shouldPrioritizeJhoiraBeforeMomir(view)) {
      const jhoiraFirst = chooseJhoiraActivation(view);
      if (jhoiraFirst !== null) return jhoiraFirst;
    }
    const momir = chooseMomirActivation(view);
    if (momir !== null) return momir;
    const jhoira = chooseJhoiraActivation(view);
    if (jhoira !== null) return jhoira;
  }

  // After casting, never instead of it: the mana an activation spends is mana
  // `chooseCast` has already declined to use this window.
  const activation = chooseActivation(view, config);
  if (activation !== null) return activation;

  const suspend = view.decision.options.find((option) => option.type === 'suspendCard');
  if (suspend !== undefined) return suspend;

  const turnFaceUp = view.decision.options.find((option) => option.type === 'turnFaceUp');
  if (turnFaceUp !== undefined) return turnFaceUp;

  const morph = view.decision.options.find((option) => option.type === 'castMorph');
  if (morph !== undefined) return morph;

  return { type: 'passPriority', player: view.player };
}

/**
 * The block declaration, kept legal when the kernel is asking for one in stages.
 *
 * `chooseBlocks` and `satisfyMustBeBlocked` construct a whole declaration out of
 * the board, which is the documented way to answer this decision: the kernel
 * validates a constructed declaration as hard as an enumerated one, so the
 * capped enumeration can be ignored. That holds only while the declaration is
 * one question. When the option product does not fit under the cap the kernel
 * asks the same declaration one blocker at a time (`blockerDecision`), records
 * the answered prefix in `combat.blocksSettled`, and from then on refuses any
 * answer that drops a block already standing -- "o11 is already blocking and
 * cannot be taken back". A freshly constructed declaration knows nothing about
 * that prefix, so mid-sequence it is illegal whenever the policy changes its
 * mind about an answered blocker, and the game dies.
 *
 * So the constructed declaration is the answer only off-sequence. Mid-sequence
 * the offered options already carry the standing prefix and are legal by
 * construction, and this picks the one nearest what the policy wanted: most of
 * the intended pairs, then fewest pairs it did not intend, then the kernel's own
 * order, which keeps the choice deterministic.
 *
 * Found by the exploring agent rather than reasoned about: greedy self-play
 * reaches these staged positions too, but greedy answers them consistently, so
 * the disagreement needs a deviation to show. Game
 * `native-action-q/train/outcome-v1:241` is the one that failed.
 */
function decideBlocks(view: AgentView, config: GreedyBotConfig): Action {
  const me = view.player;
  const state = view.state;
  if (view.decision.kind !== 'declareBlockers') throw new Error('greedy bot: not a block declaration');
  const intended =
    state.combat.blockDeclarationAuthority === me
      ? satisfyMustBeBlocked(state, [])
      : chooseBlocks(state, me, view.decision.attackers, view.decision.eligible, config);
  if (state.combat.blocksSettled === undefined) {
    return { type: 'declareBlockers', player: me, blocks: intended };
  }
  const wanted = new Set(intended.map((block) => `${block.blocker}>${block.attacker}`));
  let best: Action | null = null;
  let bestScore = -Infinity;
  for (const option of view.decision.options) {
    if (option.type !== 'declareBlockers') continue;
    let kept = 0;
    for (const block of option.blocks) {
      if (wanted.has(`${block.blocker}>${block.attacker}`)) kept += 1;
    }
    const score = kept * 2 - option.blocks.length;
    if (score > bestScore) {
      bestScore = score;
      best = option;
    }
  }
  if (best === null) throw new Error('greedy bot: a staged block declaration offered no legal option');
  return best;
}

/**
 * The attack declaration, kept legal when the kernel is asking for one in stages.
 *
 * The same staging as `decideBlocks` above, one creature at a time with the
 * answered prefix in `combat.attacksSettled`, and the same failure: a freshly
 * constructed declaration that leaves out an attacker already declared is
 * refused with "o21 is already attacking and cannot be taken back". Greedy in
 * both seats answers every stage the same way and never shows it; the first
 * combat-only rollout pilot on the flagship set died on it within twenty
 * games, because a rollout that departed from greedy at one stage handed the
 * next stage back to greedy.
 *
 * Off-sequence the constructed declaration is still the answer. Mid-sequence
 * this picks the offered option nearest the intended one: most intended
 * attacker-defender pairs, then fewest unintended ones, then kernel order.
 */
function decideAttacks(view: AgentView, config: GreedyBotConfig): Action {
  const me = view.player;
  const state = view.state;
  if (view.decision.kind !== 'declareAttackers') throw new Error('greedy bot: not an attack declaration');
  const intended = chooseAttackers(state, me, view.decision.eligible, config, view.decision.defenders);
  if (state.combat.attacksSettled === undefined) {
    const action: Action = { type: 'declareAttackers', player: me, attackers: intended };
    if (validateAction(state, action) === null) return action;
  }
  const wanted = new Set(intended.map((attack) => `${attack.oid}>${JSON.stringify(attack.defender)}`));
  let best: Action | null = null;
  let bestScore = -Infinity;
  for (const option of view.decision.options) {
    if (option.type !== 'declareAttackers') continue;
    let kept = 0;
    for (const attack of option.attackers) {
      if (wanted.has(`${attack.oid}>${JSON.stringify(attack.defender)}`)) kept += 1;
    }
    const score = kept * 2 - option.attackers.length;
    if (score > bestScore) {
      bestScore = score;
      best = option;
    }
  }
  if (best === null) throw new Error('greedy bot: a staged attack declaration offered no legal option');
  return best;
}

/**
 * Dispatches one decision. Mana abilities are never activated on their own: the
 * kernel auto-taps for a cast, so activating them by hand can only strand mana.
 */
export function decideGreedy(view: AgentView, config: GreedyBotConfig): Action {
  const state = view.state;
  const me = view.player;
  switch (view.decision.kind) {
    case 'resolutionChoice': {
      if (state.pendingResolutionChoice?.payload.kind === 'putHandCardOntoBattlefield') {
        let best = view.decision.options[0]!;
        let bestScore = Number.NEGATIVE_INFINITY;
        for (const option of view.decision.options) {
          if (option.type !== 'answerResolutionChoice') continue;
          let score = 0;
          if (option.option.startsWith('put:')) {
            const obj = lookupObject(state.objects, option.option.slice(4));
            score = obj === undefined ? 0 : handToBattlefieldCardValue(config.cast, obj.card);
          }
          if (score > bestScore) {
            bestScore = score;
            best = option;
          }
        }
        return best;
      }
      return view.decision.options[0]!;
    }
    case 'cardName': {
      const name = tableObjects(state.objects)
        .filter((object) => object.owner === me && !object.token)
        .map((object) => object.card.name)
        .sort((left, right) => left.localeCompare(right))
        .find(
          (candidate) =>
            validateAction(state, { type: 'chooseCardName', player: me, name: candidate }) === null,
        );
      return { type: 'chooseCardName', player: me, name: name ?? 'Black Lotus' };
    }
    case 'namedZoneExile': {
      const chosen = view.decision.options[0];
      if (chosen === undefined) throw new Error('greedy bot: named-zone exile offered no legal option');
      return chosen;
    }
    case 'priority':
      return decidePriority(view, config);
    case 'tapOrUntap':
    case 'damageSource':
    case 'protectionColor':
    case 'basicLandType':
    case 'grantKeyword':
    case 'dredge':
    case 'manaColor': {
      const chosen = view.decision.options[0];
      if (chosen === undefined) throw new Error(`greedy bot: ${view.decision.kind} offered no option`);
      return chosen;
    }
    case 'adjustCounterKind': {
      const own = controllerOf(view.state, view.decision.oid) === me;
      const bonus = counterStatBonus(view.decision.counter);
      const goodCounter = bonus.power + bonus.toughness >= 0;
      const preferredDirection = own === goodCounter ? 'add' : 'remove';
      const chosen =
        view.decision.options.find(
          (option) => option.type === 'adjustCounterKind' && option.direction === preferredDirection,
        ) ?? view.decision.options[0];
      if (chosen === undefined) throw new Error('greedy bot: adjustCounterKind offered no option');
      return chosen;
    }
    case 'payEnergy': {
      const chosen = view.decision.options[view.decision.options.length - 1];
      if (chosen === undefined) throw new Error('greedy bot: payEnergy offered no option');
      return chosen;
    }
    case 'payXReveal': {
      const chosen = view.decision.options[view.decision.options.length - 1];
      if (chosen === undefined) throw new Error('greedy bot: payXReveal offered no option');
      return chosen;
    }
    case 'linkedExileCreature': {
      const chosen = view.decision.options[0];
      if (chosen === undefined) throw new Error('greedy bot: linkedExileCreature offered no option');
      return chosen;
    }
    case 'freeCast': {
      const candidates = bestTargetingPerCard(view, config);
      const chosen = candidates.reduce(
        (best, candidate) => (best === null || candidate.value > best.value ? candidate : best),
        null as (typeof candidates)[number] | null,
      );
      const decline = view.decision.options.find((option) => option.type === 'declineFreeCast');
      if (chosen !== null && (decline === undefined || chosen.value > 0)) return chosen.action;
      const fallback = decline ?? view.decision.options[0];
      if (fallback === undefined) throw new Error('greedy bot: free cast offered no legal option');
      return fallback;
    }
    case 'revealedHandChoice': {
      const chosen =
        view.decision.options.find(
          (action) => action.type === 'chooseFromRevealedHand' && action.chosen !== null,
        ) ?? view.decision.options[0];
      if (chosen === undefined) throw new Error('greedy bot: revealed-hand choice offered no legal option');
      return chosen;
    }
    case 'spellTargets':
      return chooseSpellTargets(view, config, view.decision);
    case 'damagePrevention': {
      // A redirect slot (Harm's Way) is offered biggest damage first, and moving more of it is
      // always better for the shield's owner; a prevention allocation takes the first legal share.
      const options = view.decision.options;
      const chosen = view.decision.source.recipient === undefined ? options[0] : options[options.length - 1];
      if (chosen === undefined) throw new Error('greedy bot: prevention allocation offered no legal option');
      return chosen;
    }
    case 'declareAttackers':
      return decideAttacks(view, config);
    case 'declareBlockers':
      return decideBlocks(view, config);
    case 'orderBlockers':
      return {
        type: 'orderBlockers',
        player: me,
        orders: chooseBlockerOrder(state, view.decision.blocks, config.cast),
      };
    case 'orderAttackers':
      return {
        type: 'orderAttackers',
        player: me,
        orders: chooseAttackerOrder(state, view.decision.blocks, config.cast),
      };
    case 'discard':
      return {
        type: 'discard',
        player: me,
        oids: chooseDiscards(state, me, view.decision.hand, view.decision.count, config.discard),
      };
    case 'mulligan':
      return chooseMulligan(state, view.decision, config);
    case 'openingHandAction': {
      const chosen = view.decision.options.find(
        (action) => action.type === 'chooseOpeningHandAction' && action.oid !== null,
      );
      return chosen ?? { type: 'chooseOpeningHandAction', player: me, oid: null };
    }
    case 'triggerMode': {
      // The first legal printed mode: deterministic, so a seeded game replays.
      const chosen = view.decision.options[0];
      if (chosen === undefined) throw new Error('greedy bot: trigger mode offered no option');
      return chosen;
    }
    case 'triggerTargets':
      return chooseTriggerTargets(view, config, view.decision);
    case 'pluralTargets':
      return choosePluralTarget(view, config);
    case 'damageAllocation': {
      const chosen = view.decision.options.at(-1);
      if (chosen === undefined) throw new Error('greedy bot: damage allocation offered no option');
      return chosen;
    }
    case 'miracleReveal': {
      // A revealed card is cast when a legal miracle cast exists and is otherwise
      // left for later, so revealing is free for a seat that can pay the cost.
      const chosen = view.decision.options.find(
        (action) => action.type === 'answerMiracleReveal' && action.reveal,
      );
      if (chosen === undefined) throw new Error('greedy bot: miracle reveal offered no option');
      return chosen;
    }
    case 'optionalTrigger':
      return answerOptionalTrigger(view, config, view.decision);
    case 'may':
      return answerMay(view, config, view.decision);
    case 'unless':
      return answerUnless(view, config, view.decision);
    case 'legendRule':
      return chooseLegendToKeep(view, config, view.decision);
    case 'commanderReturn':
      return { type: 'chooseCommanderReturn', player: view.player, returnToCommand: true };
    case 'exertChoice': {
      const attacker = lookupObject(view.state.objects, view.decision.oid);
      const hasPayoff =
        attacker?.card.abilities.some(
          (ability) => ability.kind === 'exertOnAttack' && ability.effects.length > 0,
        ) === true ||
        view.state.battlefield.some((oid) => {
          const obj = lookupObject(view.state.objects, oid);
          return (
            obj?.controller === view.player &&
            obj.card.abilities.some(
              (ability) => ability.kind === 'triggered' && ability.condition === 'youExertACreature',
            )
          );
        });
      return { type: 'chooseExert', player: view.player, exert: hasPayoff };
    }
    case 'entryCopy':
      return chooseEntryCopy(view, config, view.decision);
    case 'entryCounter': {
      const chosen = view.decision.options[0];
      if (chosen === undefined) throw new Error('greedy bot: entry counter choice offered no legal option');
      return chosen;
    }
    case 'entryOptionalCounter': {
      const preferAccept = view.state.pendingEntryOptionalCounterChoice?.tribute !== true;
      const preferred = view.decision.options.find(
        (action) => action.type === 'chooseEntryOptionalCounter' && action.accept === preferAccept,
      );
      if (preferred === undefined) {
        throw new Error('greedy bot: optional entry counter offered no preferred option');
      }
      return preferred;
    }
    case 'entryRevealSubtype': {
      const reveal = view.decision.options.find(
        (action) => action.type === 'answerEntryRevealSubtype' && action.reveal,
      );
      return reveal ?? view.decision.options[0]!;
    }
    case 'entryPayLife': {
      const alreadyTapped = view.state.pendingEntryPayLifeChoice?.entry.tapped === true;
      const paid = view.decision.options.find(
        (action) =>
          action.type === 'chooseEntryPayLife' &&
          action.pay &&
          !alreadyTapped &&
          playerOf(view.state, view.player).life > action.life,
      );
      const declined = view.decision.options.find(
        (action) => action.type === 'chooseEntryPayLife' && !action.pay,
      );
      const chosen = paid ?? declined;
      if (chosen === undefined) throw new Error('greedy bot: entry life payment offered no option');
      return chosen;
    }
    case 'entryLandSacrifice':
    case 'entryAura':
    case 'triggerOrder':
    case 'entryTimestampOrder': {
      const chosen = view.decision.options[0];
      if (chosen === undefined) throw new Error('greedy bot: entry choice offered no legal option');
      return chosen;
    }
    case 'entryPlayer': {
      const opponent = view.decision.options.find(
        (action) => action.type === 'chooseEntryPlayer' && action.chosen !== me,
      );
      if (opponent === undefined) throw new Error('greedy bot: entry player choice offered no opponent');
      return opponent;
    }
    case 'entryCreatureType': {
      const chosen = view.decision.options[0];
      if (chosen === undefined) throw new Error('greedy bot: entry creature type choice offered no option');
      return chosen;
    }
    case 'entryBasicLandType': {
      const chosen = view.decision.options[0];
      if (chosen === undefined) throw new Error('greedy bot: entry basic land type choice offered no option');
      return chosen;
    }
    case 'entryColors': {
      const chosen = view.decision.options[0];
      if (chosen === undefined) throw new Error('greedy bot: entry color choice offered no option');
      return chosen;
    }
    case 'entryCharacteristics': {
      const modes = view.decision.modes;
      const chosen = [...view.decision.options].sort((left, right) => {
        if (left.type !== 'chooseEntryCharacteristics' || right.type !== 'chooseEntryCharacteristics')
          return 0;
        const leftMode = modes[left.mode];
        const rightMode = modes[right.mode];
        const value = (mode: (typeof modes)[number] | undefined): number =>
          mode === undefined
            ? 0
            : mode.power +
              mode.toughness +
              (mode.addKeywords?.length ?? 0) +
              (mode.addKeywordAbilities?.length ?? 0) +
              (mode.addSubtypes?.length ?? 0);
        return value(rightMode) - value(leftMode);
      })[0];
      if (chosen === undefined) throw new Error('greedy bot: entry characteristic choice offered no option');
      return chosen;
    }
    case 'surveil':
    case 'scry': {
      return chooseScry(view, config);
    }
    case 'searchLibrary': {
      return chooseSearchLibrary(view, config);
    }
    case 'searchDestination': {
      const chosen = view.decision.options[0];
      if (chosen === undefined) throw new Error('greedy bot: search destination offered no legal option');
      return chosen;
    }
    case 'graveyardChoice': {
      // The search arm's policy, for the search arm's reason: a bot that took
      // nothing would measure every recursion spell in a set as a blank. The
      // ranking question is the same one and has the same answer — which card
      // is worth taking back is card quality, and that judgment lives in
      // `@mtg/deckbuild` rather than in a simulation driver.
      const taken = view.decision.options.find(
        (action) => action.type === 'chooseFromGraveyard' && action.chosen !== null,
      );
      const fallback = view.decision.options[0];
      const chosen = taken ?? fallback;
      if (chosen === undefined) throw new Error('greedy bot: graveyard choice offered no legal option');
      return chosen;
    }
    case 'battlefieldChoice':
      return choosePermanentToReturn(view, config, view.decision);
    case 'soulbondPair': {
      // Every soulbond card gives its pair a bonus and costs nothing, so pair
      // whenever the kernel offers it; the first pairing option is the first
      // eligible partner, and declining is always the last option.
      const pair = view.decision.options.find(
        (action) => action.type === 'chooseSoulbondPair' && action.partner !== null,
      );
      const chosen = pair ?? view.decision.options[0];
      if (chosen === undefined) throw new Error('greedy bot: soulbond pairing offered no legal option');
      return chosen;
    }
    case 'populate':
      return choosePopulateToken(view, config, view.decision);
    case 'handDiscard': {
      const decision = view.decision;
      // One ranking, read from both ends. `chooseDiscards` over the whole hand
      // is the keep-value order ascending, so the cheapest cards are at the
      // front and the best at the back: pitching its own hand this bot takes
      // the front, choosing an opponent's it takes the back. Same policy, same
      // config, opposite end — which is the honest way to say that "which card
      // do I least want" and "which card do they most want" are one question
      // asked from two seats.
      //
      // The valuation is run as `decision.owner` rather than as this seat, so
      // an opponent's hand is judged against the mana *they* can reach. Scoring
      // their cards against this bot's board would price a card they cannot
      // cast as one they can.
      const ranked = chooseDiscards(
        state,
        decision.owner,
        decision.hand,
        decision.hand.length,
        config.discard,
      );
      const picked = new Set(
        decision.owner === me ? ranked.slice(0, decision.count) : ranked.slice(-decision.count),
      );
      // Named back in hand order, which is not cosmetic: `selectionAnswers`
      // enumerates each combination in hand order and `canonicalAction` does
      // not sort this action, so a set spelled in ranking order would have no
      // index in the decision and `chooseAction` would refuse it.
      return {
        type: 'chooseDiscards',
        player: me,
        oids: decision.hand.filter((oid) => picked.has(oid)),
      };
    }
    case 'permanentSacrifice':
      return choosePermanentToSacrifice(view, config, view.decision);
    case 'optionalSacrifice': {
      const choices = view.decision.options.filter((action) => action.type === 'chooseOptionalSacrifice');
      const decline = choices.find((action) => action.oid === null);
      if (decline === undefined) throw new Error('greedy bot: optional sacrifice offered no decline');
      if (
        !state.battlefield.some(
          (oid) =>
            controllerOf(state, oid) !== me &&
            (hasCardType(state, oid, 'creature') || hasCardType(state, oid, 'planeswalker')),
        )
      )
        return decline;
      let best = decline;
      let lowest = Number.POSITIVE_INFINITY;
      for (const choice of choices) {
        if (choice.oid === null) continue;
        const value = standingPermanentValue(
          config.cast,
          config.target.auraCombatDenialShare,
          state,
          choice.oid,
        );
        if (value < lowest) {
          best = choice;
          lowest = value;
        }
      }
      return best;
    }
    case 'permanentPiles': {
      const decision = view.decision;
      const valueOf = (oid: string): number =>
        standingPermanentValue(config.cast, config.target.auraCombatDenialShare, state, oid);
      const total = (oids: readonly string[]): number => oids.reduce((sum, oid) => sum + valueOf(oid), 0);
      const [pileA, pileB] = decision.piles;
      const totals = [total(pileA), total(pileB)] as const;
      const choice = totals[0] <= totals[1] ? 0 : 1;
      const pick = decision.options.find(
        (option) =>
          (option.type === 'assignPermanentToPile' || option.type === 'chooseSacrificePile') &&
          option.pile === choice,
      );
      if (pick === undefined) throw new Error('greedy bot: pile decision offered no matching option');
      return pick;
    }
    case 'permanentToKeep': {
      let best: Action | null = null;
      let bestValue = Number.NEGATIVE_INFINITY;
      for (const action of view.decision.options) {
        if (action.type !== 'choosePermanentToKeep') continue;
        const value = standingPermanentValue(
          config.cast,
          config.target.auraCombatDenialShare,
          state,
          action.oid,
        );
        if (value > bestValue) {
          best = action;
          bestValue = value;
        }
      }
      if (best === null) throw new Error('greedy bot: permanent keep offered no legal option');
      return best;
    }
    case 'permanentUntap': {
      const useful = view.decision.options.find(
        (action) =>
          action.type === 'choosePermanentToUntap' &&
          action.oid !== null &&
          controllerOf(state, action.oid) === me &&
          lookupObject(state.objects, action.oid)?.tapped === true,
      );
      const finish = view.decision.options.find(
        (action) => action.type === 'choosePermanentToUntap' && action.oid === null,
      );
      const chosen = useful ?? finish;
      if (chosen === undefined) throw new Error('greedy bot: permanent untap offered no legal option');
      return chosen;
    }
    case 'proliferate': {
      const choices = view.decision.options.filter((action) => action.type === 'chooseProliferate');
      const poison = choices.find(
        (action) => action.choice?.kind === 'player' && action.choice.player !== me,
      );
      return poison ?? choices.find((action) => action.choice === null)!;
    }
    case 'topLibraryOrder':
    case 'topLibraryShuffle':
    case 'topLibrarySelect':
    case 'topLibraryPartition':
    case 'topLibraryPile': {
      const chosen = view.decision.options[0];
      if (chosen === undefined) throw new Error('greedy bot: top-library decision offered no legal option');
      return chosen;
    }
  }
}

/** A tier-1 greedy bot bound to a heuristic profile. */
export function greedyBot(name: string, config: GreedyBotConfig = DEFAULT_GREEDY_CONFIG): PlayerAgent {
  const freeEquipGuard = createFreeEquipGuard();
  const searchExhaustionGuard = createSearchExhaustionGuard();
  const tapUntapGuard = createTapUntapGuard();
  return {
    name,
    decide(view: AgentView): Action {
      const action = decideGreedy(
        tapUntapGuard.filterView(searchExhaustionGuard.filterView(freeEquipGuard.filterView(view))),
        config,
      );
      freeEquipGuard.record(view.state, action);
      searchExhaustionGuard.record(view.state, action);
      tapUntapGuard.record(view.state, action);
      return action;
    },
  };
}

/**
 * The block policy's trample arithmetic, re-exported for the play surface's
 * damage totals (`@mtg/ui`'s `routes/play/combat-totals.ts`) through the one
 * subpath a browser may import, so the bot and the table read one copy.
 */
export { damageThrough } from './policies/combat';

/**
 * The mulligan policy's castability reading and the turn it reads at,
 * re-exported for the deck builders' sample hand (`@mtg/ui`'s
 * `routes/deck/sample-hand.ts`) through the same subpath, so a hand the
 * builder calls castable is a hand the bot would call castable.
 */
export { costPayable, landSourcesOf, readCastability } from './policies/castability';
export type { CastabilityReading, LandSources } from './policies/castability';
export { landsWantedFor } from './policies/mulligan';
export { DEFAULT_GREEDY_CONFIG } from './config';
