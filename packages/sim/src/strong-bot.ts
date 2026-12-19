/**
 * The strong bot: greedy's play, overruled where looking ahead finds better.
 *
 * At a priority stop, a target choice, an attack or a block, it scores greedy's
 * choice and its alternatives by playing each forward. For every candidate it
 * guesses the hidden cards `worlds` times, plays greedy in both seats to the
 * end of the next turn, and reads the resulting position with a small learned
 * value (`strong-bot-model.ts`). It leaves greedy's choice only when an
 * alternative scores more than `margin` higher. Mulligans and every other
 * decision kind stay greedy's.
 *
 * It is the lab's opt-in opponent and nothing else: greedy stays every
 * sweep's bot and the play surface's default, so no balance number moves.
 *
 * **It sees only its own observation.** The sim driver's rollout bot
 * (`rollout-bot.ts`) guesses hidden cards against the privileged state, which a
 * session handing a lab bot its `AgentView` never offers. So this bot rebuilds a
 * playable position from the observation itself: every concealed slot in its
 * own library and the opponent's hand and library gets a fresh object id and a
 * card drawn from what it may know — its own deck list minus the cards it can
 * see, and the opponent's pool minus the opponent's visible cards.
 *
 * **It is deterministic, because a session is replayed.** Undo, reload and
 * `replaySession` re-run every bot decision from seed plus human choices, so a
 * bot whose answer depended on a clock would replay a different game. Its work
 * is capped by a count of simulated decisions, never by time, and each guess
 * is seeded from a hash of the observation. Answers are also memoized by that
 * hash, so a replay in the same page reuses them rather than searching again.
 */
import { isCastable } from '@mtg/dsl';
import type { Card } from '@mtg/dsl';
import {
  actionKey,
  agentView,
  createRng,
  hasLandStation,
  lookupObject,
  NO_COUNTERS,
  objectId,
  opponentOf,
  pendingDecision,
  powerOf,
  reduce,
  settleAgentAction,
  shuffle,
  tableObjects,
  toughnessOf,
  withObjects,
} from '@mtg/kernel';
import type { Action, AgentView, GameObject, GameState, ObjectId, PlayerAgent, PlayerId } from '@mtg/kernel';
import { DEFAULT_GREEDY_CONFIG } from './config';
import { decideGreedy, greedyBot } from './greedy-bot';
import { createFreeEquipGuard } from './policies/free-equip';
import { stealsMomirMana } from './policies/momir';
import { createTapUntapGuard } from './policies/tap-untap';
import { STRONG_BOT_MODEL } from './strong-bot-model';

export interface ValueModel {
  readonly hidden: number;
  readonly mean: readonly number[];
  readonly std: readonly number[];
  readonly w1: readonly number[];
  readonly b1: readonly number[];
  readonly w2: readonly number[];
  readonly b2: number;
}

/** What the bot may know about hidden cards. */
export interface StrongBotKnowledge {
  /** The bot's own deck list. Its contents, not its order. */
  readonly ownDeck: readonly Card[];
  /** The cards the opponent's hidden cards are guessed from. */
  readonly opponentPool: readonly Card[];
}

export interface StrongBotConfig {
  /** Guesses of the hidden cards per candidate. */
  readonly worlds: number;
  /** Turns played past the current one. */
  readonly turnHorizon: number;
  /** Value gain an alternative needs over greedy's choice. */
  readonly margin: number;
  /** Alternatives scored at an attack or block, nearest to greedy's first. */
  readonly combatCandidates: number;
  /**
   * Simulated decisions one bot decision may spend, across every candidate and
   * guess. A candidate that would cross it is not scored. This is the bot's
   * speed setting, and it is a count so that a replay makes the same choice.
   */
  readonly decisionBudget: number;
  readonly model: ValueModel;
  /**
   * Two-stage world screening: when `alternatives.length > screenTopK` and
   * `worlds > 1`, score all alternatives on world 0 first and run the
   * remaining worlds only on Greedy plus the top `screenTopK` survivors.
   */
  readonly screenTopK?: number;
}

export const STRONG_BOT_CONFIG: StrongBotConfig = {
  worlds: 4,
  turnHorizon: 1,
  margin: 0.02,
  combatCandidates: 12,
  decisionBudget: 6000,
  model: STRONG_BOT_MODEL,
  screenTopK: 2,
};

const SEARCHED = new Set([
  'priority',
  'triggerTargets',
  'pluralTargets',
  'declareAttackers',
  'declareBlockers',
]);
const COMBAT = new Set(['declareAttackers', 'declareBlockers']);
const STEP_INDEX: Readonly<Record<string, number>> = {
  untap: 0,
  upkeep: 1,
  draw: 2,
  precombatMain: 3,
  beginCombat: 4,
  declareAttackers: 5,
  declareBlockers: 6,
  firstStrikeDamage: 7,
  combatDamage: 8,
  endCombat: 9,
  postcombatMain: 10,
  end: 11,
  cleanup: 12,
};

function manaValueOf(card: Card): number {
  if (!isCastable(card)) return 0;
  const m = card.manaCost;
  return m.generic + m.W + m.U + m.B + m.R + m.G;
}

/** Fifteen totals for one side of the board, three more for the viewer's own hand. */
function side(state: GameState, seat: PlayerId, viewer: PlayerId): number[] {
  const player = state.players[seat];
  let lands = 0;
  let untappedLands = 0;
  let creatures = 0;
  let power = 0;
  let toughness = 0;
  let readyPower = 0;
  let flyingPower = 0;
  let maxPower = 0;
  let others = 0;
  let counters = 0;
  let sick = 0;
  for (const oid of state.battlefield) {
    const object = lookupObject(state.objects, oid);
    if (object === undefined || object.controller !== seat) continue;
    const card = object.card;
    if (card.kind === 'land') {
      lands += 1;
      if (!object.tapped) untappedLands += 1;
      continue;
    }
    for (const n of Object.values(object.counters)) counters += Number(n) || 0;
    if (card.kind === 'creature') {
      const p = powerOf(state, oid);
      const t = toughnessOf(state, oid);
      creatures += 1;
      power += p;
      toughness += t - object.damage;
      maxPower = Math.max(maxPower, p);
      if (!object.tapped && !object.summoningSick) readyPower += p;
      if (object.summoningSick) sick += 1;
      if (card.keywords.includes('flying')) flyingPower += p;
    } else others += 1;
  }
  const commander = state.commander;
  const commanderObj =
    commander !== undefined ? lookupObject(state.objects, commander.cards[seat]) : undefined;
  const commanderInCommand = commanderObj?.zone === 'command';
  const lifeFeature =
    commander !== undefined
      ? Math.min(
          player.life / Math.max(1, state.config.startingLife),
          Math.max(0, 21 - commander.damage[seat][opponentOf(seat)]) / 21,
        )
      : player.life / 20;
  const handCount = player.hand.length + (commanderInCommand ? 1 : 0);
  const libraryDivisor = commander !== undefined ? 100 : 40;
  const base = [
    lifeFeature,
    handCount / 7,
    player.library.length / libraryDivisor,
    player.graveyard.length / 20,
    lands / 8,
    untappedLands / 8,
    creatures / 6,
    power / 20,
    toughness / 20,
    readyPower / 20,
    flyingPower / 10,
    maxPower / 8,
    others / 4,
    counters / 8,
    sick / 4,
  ];
  if (seat !== viewer) return base;
  let mv = 0;
  let handCreatures = 0;
  let castable = 0;
  for (const oid of player.hand) {
    const card = lookupObject(state.objects, oid)?.card;
    if (card === undefined) continue;
    const value = manaValueOf(card);
    if (card.kind !== 'land') {
      mv += value;
      if (value <= lands + 1) castable += 1;
    }
    if (card.kind === 'creature') handCreatures += 1;
  }
  if (commander !== undefined && commanderInCommand && commanderObj !== undefined) {
    const card = commanderObj.card;
    const value = manaValueOf(card) + 2 * commander.casts[seat];
    if (card.kind !== 'land') {
      mv += value;
      if (value <= lands + 1) castable += 1;
    }
    if (card.kind === 'creature') handCreatures += 1;
  }
  return [...base, mv / 20, handCreatures / 5, castable / 5];
}

/** The 38 inputs the value model reads, from `viewer`'s side of the table. */
export function valueFeatures(state: GameState, viewer: PlayerId): number[] {
  const turn = state.turn;
  const result = state.result;
  return [
    ...side(state, viewer, viewer),
    ...side(state, opponentOf(viewer), viewer),
    Math.min(turn.number, 40) / 20,
    turn.active === viewer ? 1 : 0,
    (STEP_INDEX[turn.step] ?? 0) / 12,
    state.stack.length / 3,
    result === null ? 0 : result.winner === viewer ? 1 : result.winner === null ? 0 : -1,
  ];
}

/** Win probability for `viewer`; a finished game is scored exactly. */
export function positionValue(model: ValueModel, state: GameState, viewer: PlayerId): number {
  const result = state.result;
  if (result !== null) return result.winner === viewer ? 1 : result.winner === null ? 0.5 : 0;
  const x = valueFeatures(state, viewer);
  let z = model.b2;
  for (let h = 0; h < model.hidden; h += 1) {
    let a = model.b1[h] ?? 0;
    for (let i = 0; i < x.length; i += 1) {
      a += (model.w1[h * x.length + i] ?? 0) * (((x[i] ?? 0) - (model.mean[i] ?? 0)) / (model.std[i] ?? 1));
    }
    z += (model.w2[h] ?? 0) * Math.tanh(a);
  }
  return 1 / (1 + Math.exp(-z));
}

/** FNV-1a over a string, as hex. Seeds and memo keys only; not a security hash. */
function fnv(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x811c9dc5);
  }
  return (h1 >>> 0).toString(16) + (h2 >>> 0).toString(16);
}

function withoutCards(cards: readonly Card[], known: readonly Card[]): Card[] {
  const removed = new Map<string, number>();
  for (const card of known) removed.set(card.id, (removed.get(card.id) ?? 0) + 1);
  return cards.filter((card) => {
    const count = removed.get(card.id) ?? 0;
    if (count === 0) return true;
    removed.set(card.id, count - 1);
    return false;
  });
}

/** Slots in a hand or library whose card this seat may not identify. */
function concealedSlots(state: GameState, ids: readonly ObjectId[]): number[] {
  const slots: number[] = [];
  ids.forEach((oid, index) => {
    if (lookupObject(state.objects, oid) === undefined) slots.push(index);
  });
  return slots;
}

/**
 * One possible full position consistent with the viewer's observation.
 *
 * Each concealed slot gets a fresh `objectId` past `nextId`, so it can collide
 * with nothing in the table, and a card from what the viewer may know. Throws
 * when the viewer's own deck cannot account for its concealed library, which
 * would mean `knowledge.ownDeck` is not the deck this seat is playing.
 */
export function guessHiddenCards(
  observation: GameState,
  viewer: PlayerId,
  knowledge: StrongBotKnowledge,
  seed: string,
): GameState {
  const opponent = opponentOf(viewer);
  const visible = tableObjects(observation.objects).filter((object) => !object.token);
  const mine = withoutCards(
    knowledge.ownDeck,
    visible.filter((object) => object.owner === viewer).map((object) => object.card),
  );
  const theirs = withoutCards(
    knowledge.opponentPool,
    visible.filter((object) => object.owner === opponent).map((object) => object.card),
  );
  const ownSlots = concealedSlots(observation, observation.players[viewer].library);
  if (mine.length < ownSlots.length) {
    throw new Error(
      `strong bot: its deck accounts for ${String(mine.length)} of ${String(ownSlots.length)} hidden library cards`,
    );
  }
  let rng = createRng(`${seed}/hidden`);
  const [ownOrder, afterOwn] = shuffle(mine, rng);
  rng = afterOwn;
  const handSlots = concealedSlots(observation, observation.players[opponent].hand);
  const librarySlots = concealedSlots(observation, observation.players[opponent].library);
  const wanted = handSlots.length + librarySlots.length;
  const guessed: Card[] = [];
  while (guessed.length < wanted) {
    if (theirs.length === 0) throw new Error('strong bot: opponent pool is empty while hidden cards remain');
    const [bag, advanced] = shuffle(theirs, rng);
    rng = advanced;
    guessed.push(...bag.slice(0, wanted - guessed.length));
  }

  let nextId = observation.nextId;
  const added: Record<ObjectId, GameObject> = {};
  const fill = (
    ids: readonly ObjectId[],
    slots: readonly number[],
    owner: PlayerId,
    zone: 'hand' | 'library',
    cards: readonly Card[],
  ): ObjectId[] => {
    const out = [...ids];
    slots.forEach((slot, k) => {
      const card = cards[k];
      if (card === undefined) return;
      const oid = objectId(nextId);
      nextId += 1;
      added[oid] = {
        oid,
        card,
        owner,
        controller: owner,
        zone,
        token: false,
        tapped: false,
        summoningSick: false,
        damage: 0,
        deathtouched: false,
        counters: NO_COUNTERS,
      };
      out[slot] = oid;
    });
    return out;
  };
  const ownLibrary = fill(observation.players[viewer].library, ownSlots, viewer, 'library', ownOrder);
  const opponentHand = fill(observation.players[opponent].hand, handSlots, opponent, 'hand', guessed);
  const opponentLibrary = fill(
    observation.players[opponent].library,
    librarySlots,
    opponent,
    'library',
    guessed.slice(handSlots.length),
  );
  const players = observation.players.map((player) =>
    player.id === viewer
      ? { ...player, library: ownLibrary }
      : { ...player, hand: opponentHand, library: opponentLibrary },
  ) as unknown as GameState['players'];
  return {
    ...observation,
    objects: withObjects(observation.objects, added),
    players,
    nextId,
    rng,
  };
}

const ROLLOUT_AGENTS = [greedyBot('rollout-0'), greedyBot('rollout-1')] as const;

/**
 * Plays `action` and then greedy in both seats until `horizon` turns past the
 * current one end, spending from `budget`. Returns null when the budget runs
 * out first, so a half-played candidate is never compared with whole ones.
 */
function playForward(
  state: GameState,
  action: Action,
  horizon: number,
  budget: { left: number },
): GameState | null {
  const last = state.turn.number + horizon;
  let current = reduce(state, action).state;
  let n = 0;
  while (current.result === null && current.turn.number <= last) {
    const decision = pendingDecision(current);
    if (decision === null) break;
    if (budget.left <= 0) return null;
    budget.left -= 1;
    const at = current;
    const view = agentView(at, decision.player, decision, `strong:${String(n)}`, (candidate) =>
      settleAgentAction(at, candidate),
    );
    current = reduce(current, ROLLOUT_AGENTS[decision.player].decide(view)).state;
    n += 1;
  }
  return current;
}

function declarationEntries(action: Action): Set<string> {
  const list =
    action.type === 'declareAttackers'
      ? action.attackers
      : action.type === 'declareBlockers'
        ? action.blocks
        : [];
  return new Set((list as readonly unknown[]).map((entry) => JSON.stringify(entry)));
}

/** Enumerated declarations other than greedy's, fewest changes from it first. */
function combatAlternatives(options: readonly Action[], greedy: Action, cap: number): Action[] {
  const g = declarationEntries(greedy);
  const key = (entries: Set<string>): string => JSON.stringify([...entries].sort());
  const greedyKey = key(g);
  return options
    .map((option) => {
      const e = declarationEntries(option);
      let distance = 0;
      for (const x of e) if (!g.has(x)) distance += 1;
      for (const x of g) if (!e.has(x)) distance += 1;
      return { option, distance, key: key(e) };
    })
    .filter((entry) => entry.key !== greedyKey)
    .sort((a, b) => a.distance - b.distance)
    .slice(0, cap)
    .map((entry) => entry.option);
}

/** One decision: greedy's, unless a scored alternative beats it by `margin`. */
export function decideStrong(
  view: AgentView,
  knowledge: StrongBotKnowledge,
  config: StrongBotConfig = STRONG_BOT_CONFIG,
): Action {
  return searched(view, knowledge, config, positionKey(view));
}

/** A hash of what the seat is shown and asked, which seeds its guesses and keys its memo. */
function positionKey(view: AgentView): string {
  const state =
    view.state.momir === undefined
      ? view.state
      : {
          ...view.state,
          momir: {
            lastActivationTurn: view.state.momir.lastActivationTurn,
            ...(view.state.momir.jhoiraLastActivationTurn === undefined
              ? {}
              : { jhoiraLastActivationTurn: view.state.momir.jhoiraLastActivationTurn }),
          },
        };
  return fnv(JSON.stringify(state) + JSON.stringify(view.decision));
}

function priorityAlternatives(
  state: GameState,
  player: PlayerId,
  options: readonly Action[],
  greedy: Action,
  greedyKey: string,
): Action[] {
  const momir = state.momir;
  if (
    momir !== undefined &&
    (greedy.type === 'activateMomir' || greedy.type === 'activateJhoira' || greedy.type === 'playLand')
  ) {
    return [];
  }
  const battleBox = hasLandStation(state);
  if (battleBox && greedy.type === 'playLand') {
    return [];
  }
  const out: Action[] = [];
  for (const option of options) {
    if (option.type === 'activateManaAbility' || option.type === 'concede') continue;
    if (actionKey(option) === greedyKey) continue;
    if (
      momir !== undefined &&
      (option.type === 'activateMomir' || option.type === 'activateJhoira' || option.type === 'playLand')
    ) {
      continue;
    }
    if (battleBox && option.type === 'playLand') continue;
    if (momir !== undefined && option.type === 'activateAbility' && stealsMomirMana(state, player, option)) {
      continue;
    }
    out.push(option);
  }
  return out;
}

function searched(
  view: AgentView,
  knowledge: StrongBotKnowledge,
  config: StrongBotConfig,
  seed: string,
): Action {
  const greedy = decideGreedy(view, DEFAULT_GREEDY_CONFIG);
  const decision = view.decision;
  const combat = COMBAT.has(decision.kind);
  if (!SEARCHED.has(decision.kind) || (!combat && !decision.complete) || decision.options.length < 2) {
    return greedy;
  }
  const observation = view.state as unknown as GameState;
  const greedyKey = actionKey(greedy);
  const alternatives = combat
    ? combatAlternatives(decision.options, greedy, config.combatCandidates)
    : priorityAlternatives(observation, view.player, decision.options, greedy, greedyKey);
  if (alternatives.length === 0) return greedy;
  const worlds = Array.from({ length: config.worlds }, (_, w) =>
    guessHiddenCards(observation, view.player, knowledge, `${seed}/${String(w)}`),
  );
  const budget = { left: config.decisionBudget };
  const scoreWorld = (world: GameState, action: Action): number | null => {
    const end = playForward(world, action, config.turnHorizon, budget);
    if (end === null) return null;
    return positionValue(config.model, end, view.player);
  };
  if (config.screenTopK !== undefined && config.worlds > 1 && alternatives.length > config.screenTopK) {
    const w0 = worlds[0]!;
    const baseW0 = scoreWorld(w0, greedy);
    if (baseW0 === null) return greedy;
    const screened: { readonly option: Action; readonly idx: number; readonly w0Score: number }[] = [];
    for (let idx = 0; idx < alternatives.length; idx += 1) {
      const option = alternatives[idx]!;
      const w0Score = scoreWorld(w0, option);
      if (w0Score === null) break;
      screened.push({ option, idx, w0Score });
    }
    if (screened.length === 0) return greedy;
    const survivors = screened
      .sort((a, b) => (b.w0Score !== a.w0Score ? b.w0Score - a.w0Score : a.idx - b.idx))
      .slice(0, config.screenTopK);
    let baseTotal = baseW0;
    for (let w = 1; w < worlds.length; w += 1) {
      const s = scoreWorld(worlds[w]!, greedy);
      if (s === null) return greedy;
      baseTotal += s;
    }
    const base = baseTotal / worlds.length;
    let best = greedy;
    let bestScore = base;
    for (const survivor of survivors) {
      let total = survivor.w0Score;
      let complete = true;
      for (let w = 1; w < worlds.length; w += 1) {
        const s = scoreWorld(worlds[w]!, survivor.option);
        if (s === null) {
          complete = false;
          break;
        }
        total += s;
      }
      if (!complete) break;
      const value = total / worlds.length;
      if (value > bestScore) {
        best = survivor.option;
        bestScore = value;
      }
    }
    return best !== greedy && bestScore > base + config.margin ? best : greedy;
  }
  const score = (action: Action): number | null => {
    let total = 0;
    for (const world of worlds) {
      const s = scoreWorld(world, action);
      if (s === null) return null;
      total += s;
    }
    return total / worlds.length;
  };
  const base = score(greedy);
  if (base === null) return greedy;
  let best = greedy;
  let bestScore = base;
  for (const option of alternatives) {
    const value = score(option);
    if (value === null) break;
    if (value > bestScore) {
      best = option;
      bestScore = value;
    }
  }
  return best !== greedy && bestScore > base + config.margin ? best : greedy;
}

/**
 * A seat for the strong bot. Answers are memoized per position, so replaying a
 * game in the same page (undo, a reload of the session) costs a lookup.
 */
export function strongBot(
  name: string,
  knowledge: StrongBotKnowledge,
  config: StrongBotConfig = STRONG_BOT_CONFIG,
): PlayerAgent {
  const memo = new Map<string, Action>();
  const freeEquipGuard = createFreeEquipGuard();
  const tapUntapGuard = createTapUntapGuard();
  return {
    name,
    decide(view: AgentView): Action {
      const filtered = tapUntapGuard.filterView(freeEquipGuard.filterView(view));
      if (!SEARCHED.has(filtered.decision.kind)) return decideGreedy(filtered, DEFAULT_GREEDY_CONFIG);
      const key = positionKey(filtered);
      const hit = memo.get(key);
      const action = hit ?? searched(filtered, knowledge, config, key);
      if (hit === undefined) memo.set(key, action);
      freeEquipGuard.record(view.state, action);
      tapUntapGuard.record(view.state, action);
      return action;
    },
  };
}
