/**
 * Copy and return choices among permanents: which creature a Clone enters as a
 * copy of (CR 707.2), which token a Populate duplicates (CR 701.30), and which
 * permanent a mandatory "return one you control to its owner's hand" sends back.
 *
 * The two copy choices rank by `copiedCreatureValue`, because a copy takes the
 * copiable values and none of the Auras, counters or damage on the original.
 * They used to rank by current power and toughness, which made a small body
 * under a big pump the best thing to copy.
 *
 * The return choice used to take option 0. It now gives up the permanent whose
 * loss costs least: what it is worth where it stands (`standingPermanentValue`,
 * so a creature an Aura has locked down is the one sent back and comes back
 * free), less the card that comes back to hand. A token comes back as nothing
 * (CR 111.7), so it gets no such credit. Ties keep enumeration order so the bot
 * stays deterministic at a seed.
 */
import type { Action, AgentView, Decision, GameState, ObjectId } from '@mtg/kernel';
import { lookupObject } from '@mtg/kernel';
import type { GreedyBotConfig } from '../config';
import { copiedCreatureValue, standingPermanentValue } from '../evaluate';

type EntryCopyAction = Extract<Action, { type: 'chooseEntryCopy' }>;
type PopulateAction = Extract<Action, { type: 'choosePopulateToken' }>;
type ReturnAction = Extract<Action, { type: 'chooseFromBattlefield' }>;

/** The first option with the highest score, or null when none is offered. */
function best<T>(options: readonly T[], score: (option: T) => number): T | null {
  let chosen: T | null = null;
  let chosenValue = Number.NEGATIVE_INFINITY;
  for (const option of options) {
    const value = score(option);
    if (value > chosenValue) {
      chosen = option;
      chosenValue = value;
    }
  }
  return chosen;
}

/** Copies the creature whose copiable values are worth most, or enters normally when none is offered. */
export function chooseEntryCopy(
  view: AgentView,
  config: GreedyBotConfig,
  decision: Extract<Decision, { kind: 'entryCopy' }>,
): EntryCopyAction {
  const copies = decision.options.filter(
    (action): action is EntryCopyAction & { copyOf: ObjectId } =>
      action.type === 'chooseEntryCopy' && action.copyOf !== null,
  );
  return (
    best(copies, (action) => copiedCreatureValue(config.cast, view.state, action.copyOf)) ?? {
      type: 'chooseEntryCopy',
      player: view.player,
      oid: decision.oid,
      copyOf: null,
    }
  );
}

/** Populates the token whose copiable values are worth most. */
export function choosePopulateToken(
  view: AgentView,
  config: GreedyBotConfig,
  decision: Extract<Decision, { kind: 'populate' }>,
): PopulateAction {
  const tokens = decision.options.filter(
    (action): action is PopulateAction => action.type === 'choosePopulateToken',
  );
  const chosen = best(tokens, (action) => copiedCreatureValue(config.cast, view.state, action.token));
  if (chosen === null) throw new Error('greedy bot: Populate offered no legal token');
  return chosen;
}

/** What sending this permanent back to its owner's hand costs. */
function returnCost(config: GreedyBotConfig, state: GameState, oid: ObjectId): number {
  const standing = standingPermanentValue(config.cast, config.target.auraCombatDenialShare, state, oid);
  return lookupObject(state.objects, oid)?.token === true ? standing : standing - config.target.cardDrawValue;
}

/** Returns the permanent whose loss costs least. */
export function choosePermanentToReturn(
  view: AgentView,
  config: GreedyBotConfig,
  decision: Extract<Decision, { kind: 'battlefieldChoice' }>,
): ReturnAction {
  const returns = decision.options.filter(
    (action): action is ReturnAction => action.type === 'chooseFromBattlefield',
  );
  const chosen = best(returns, (action) => -returnCost(config, view.state, action.chosen));
  if (chosen === null) throw new Error('greedy bot: battlefield choice offered no legal option');
  return chosen;
}
