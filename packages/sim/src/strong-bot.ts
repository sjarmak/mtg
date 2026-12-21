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
import { isCastable, spellEffectsFor } from '@mtg/dsl';
import type { Card } from '@mtg/dsl';
import {
  actionKey,
  agentView,
  availableMana,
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
import type {
  Action,
  AgentView,
  GameEvent,
  GameObject,
  GameState,
  ObjectId,
  PlayerAgent,
  PlayerId,
  Target,
} from '@mtg/kernel';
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
  /**
   * Maximum deduplicated priority/target alternatives scored per decision.
   * Prevents wide boards with dozens of symmetric targets from exhausting
   * `decisionBudget` or blowing single-decision latency.
   */
  readonly priorityCandidates?: number;
}

export const STRONG_BOT_CONFIG: StrongBotConfig = {
  worlds: 4,
  turnHorizon: 1,
  margin: 0.02,
  combatCandidates: 12,
  decisionBudget: 6000,
  model: STRONG_BOT_MODEL,
  screenTopK: 2,
  priorityCandidates: 12,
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

/**
 * A land revealed off the top of the opponent's library and put into their hand
 * by an attack trigger (`defendingPlayerRevealsTopIfLandToHand`) is much weaker
 * than a blind drawn card; discounting 0.7 keeps the 1-turn MLP from treating
 * a Turn 1–2 hasty attack as negative EV.
 */
const REVEALED_LAND_HAND_DISCOUNT = 0.7;

/** Fifteen totals for one side of the board, three more for the viewer's own hand. */
function side(state: GameState, seat: PlayerId, viewer: PlayerId, handAdjustment = 0): number[] {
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
  const handCount = Math.max(0, player.hand.length + (commanderInCommand ? 1 : 0) - handAdjustment);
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

function buildValueFeatures(state: GameState, viewer: PlayerId, opponentHandAdjustment = 0): number[] {
  const turn = state.turn;
  const result = state.result;
  return [
    ...side(state, viewer, viewer),
    ...side(state, opponentOf(viewer), viewer, opponentHandAdjustment),
    Math.min(turn.number, 40) / 20,
    turn.active === viewer ? 1 : 0,
    (STEP_INDEX[turn.step] ?? 0) / 12,
    state.stack.length / 3,
    result === null ? 0 : result.winner === viewer ? 1 : result.winner === null ? 0 : -1,
  ];
}

/** The 38 inputs the value model reads, from `viewer`'s side of the table. */
export function valueFeatures(state: GameState, viewer: PlayerId): number[] {
  return buildValueFeatures(state, viewer);
}

function evaluatePosition(
  model: ValueModel,
  state: GameState,
  viewer: PlayerId,
  opponentHandAdjustment: number,
): number {
  const result = state.result;
  if (result !== null) return result.winner === viewer ? 1 : result.winner === null ? 0.5 : 0;
  const x = buildValueFeatures(state, viewer, opponentHandAdjustment);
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

/** Win probability for `viewer`; a finished game is scored exactly. */
export function positionValue(model: ValueModel, state: GameState, viewer: PlayerId): number {
  return evaluatePosition(model, state, viewer, 0);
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

interface PlayForwardResult {
  readonly state: GameState;
  readonly opponentRevealedLands: number;
}

function countOpponentRevealedLands(
  before: GameState,
  events: readonly GameEvent[],
  viewer: PlayerId,
  after: GameState,
): number {
  if (before.turn.active !== viewer || before.turn.step !== 'declareAttackers') return 0;
  const opponent = opponentOf(viewer);
  const revealed = new Set<ObjectId>();
  let count = 0;
  for (const event of events) {
    if (event.type === 'libraryTopRevealed' && event.player === opponent) {
      for (const oid of event.oids) revealed.add(oid);
    } else if (
      event.type === 'zoneChanged' &&
      event.from === 'library' &&
      event.to === 'hand' &&
      event.owner === opponent &&
      revealed.has(event.oid) &&
      lookupObject(after.objects, event.oid)?.card.kind === 'land'
    ) {
      count += 1;
    }
  }
  return count;
}

/**
 * Plays `action` and then greedy in both seats until `horizon` turns past the
 * current one end, spending from `budget`. Returns null when the budget runs
 * out first, so a half-played candidate is never compared with whole ones.
 */
function playForward(
  state: GameState,
  viewer: PlayerId,
  action: Action,
  horizon: number,
  budget: { left: number },
): PlayForwardResult | null {
  const last = state.turn.number + horizon;
  const first = reduce(state, action);
  let current = first.state;
  let opponentRevealedLands = countOpponentRevealedLands(state, first.events, viewer, current);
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
    const step = reduce(current, ROLLOUT_AGENTS[decision.player].decide(view));
    current = step.state;
    opponentRevealedLands += countOpponentRevealedLands(at, step.events, viewer, current);
    n += 1;
  }
  return { state: current, opponentRevealedLands };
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

function buildAttachCounts(state: GameState): ReadonlyMap<ObjectId, number> {
  const counts = new Map<ObjectId, number>();
  for (const oid of state.battlefield) {
    const attachedTo = lookupObject(state.objects, oid)?.attachedTo;
    if (attachedTo !== undefined) counts.set(attachedTo, (counts.get(attachedTo) ?? 0) + 1);
  }
  return counts;
}

function objectEquivalenceSignature(
  state: GameState,
  oid: ObjectId,
  attachCounts: ReadonlyMap<ObjectId, number>,
): string {
  const obj = lookupObject(state.objects, oid);
  if (obj === undefined) return `missing:${oid}`;
  const pt =
    obj.card.kind === 'creature' ? `${String(powerOf(state, oid))}/${String(toughnessOf(state, oid))}` : '';
  const attached = attachCounts.get(oid) ?? 0;
  return (
    `${String(obj.controller)}:${obj.zone}:${obj.card.id}:${pt}:` +
    `${obj.tapped ? '1' : '0'}:${obj.summoningSick ? '1' : '0'}:` +
    `${String(obj.damage)}:${JSON.stringify(obj.counters)}:${String(attached)}`
  );
}

function targetEquivalenceSignature(
  state: GameState,
  target: { readonly kind: string; readonly oid?: ObjectId } | null,
  attachCounts: ReadonlyMap<ObjectId, number>,
): string {
  if (target === null) return 'null';
  if (target.kind === 'permanent' && target.oid !== undefined) {
    return `perm:${objectEquivalenceSignature(state, target.oid, attachCounts)}`;
  }
  return JSON.stringify(target);
}

function oidListSignature(state: GameState, oids: readonly ObjectId[] | undefined): string {
  if (oids === undefined || oids.length === 0) return '';
  return oids
    .map((oid) => lookupObject(state.objects, oid)?.card.id ?? oid)
    .sort()
    .join(',');
}

function multiTargetsSignature(
  state: GameState,
  multiTargets: Readonly<Record<number, readonly Target[]>> | undefined,
  attachCounts: ReadonlyMap<ObjectId, number>,
): string {
  if (multiTargets === undefined) return '';
  return Object.entries(multiTargets)
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(
      ([slot, group]) =>
        `${slot}:${group.map((target) => targetEquivalenceSignature(state, target, attachCounts)).join(';')}`,
    )
    .join('|');
}

function convokeSignature(
  state: GameState,
  convoke: Extract<Action, { type: 'castSpell' }>['convoke'],
): string {
  if (convoke === undefined || convoke.length === 0) return '';
  return convoke
    .map((entry) => `${entry.pip}:${lookupObject(state.objects, entry.oid)?.card.id ?? entry.oid}`)
    .sort()
    .join(',');
}

function actionEquivalenceKey(
  state: GameState,
  action: Action,
  attachCounts: ReadonlyMap<ObjectId, number>,
): string {
  if (action.type === 'playLand') {
    return `playLand:${lookupObject(state.objects, action.oid)?.card.id ?? action.oid}`;
  }
  if (action.type === 'castSpell' || action.type === 'beginCastSpell') {
    const cardId = lookupObject(state.objects, action.oid)?.card.id ?? action.oid;
    const targets = action.targets
      .map((target) => targetEquivalenceSignature(state, target, attachCounts))
      .join(',');
    const delve = action.type === 'castSpell' ? oidListSignature(state, action.delve) : '';
    const convoke = action.type === 'castSpell' ? convokeSignature(state, action.convoke) : '';
    const improvise = action.type === 'castSpell' ? oidListSignature(state, action.improvise) : '';
    const multiTargets =
      action.type === 'castSpell' ? multiTargetsSignature(state, action.multiTargets, attachCounts) : '';
    return (
      `${action.type}:${cardId}:${String(action.mode ?? '')}:${String(action.x ?? '')}:` +
      `${String(action.castingCost ?? '')}:${String(action.adventure ?? '')}:` +
      `${String(action.modalBack ?? '')}:${String(action.splitFace ?? '')}:` +
      `${String(action.kicked ?? '')}:${targets}:${multiTargets}:` +
      `${oidListSignature(state, action.sacrifices)}:${oidListSignature(state, action.discards)}:` +
      `${delve}:${convoke}:${improvise}`
    );
  }
  if (action.type === 'activateAbility') {
    const sourceId = lookupObject(state.objects, action.oid)?.card.id ?? action.oid;
    const targets = action.targets
      .map((target) => targetEquivalenceSignature(state, target, attachCounts))
      .join(',');
    return `activate:${sourceId}:${String(action.abilityIndex)}:${String(action.mode ?? '')}:${String(action.x ?? '')}:${targets}:${oidListSignature(state, action.sacrifices)}`;
  }
  if (action.type === 'chooseTriggerTargets') {
    const targets = action.targets
      .map((target) => targetEquivalenceSignature(state, target, attachCounts))
      .join(',');
    return `chooseTriggerTargets:${targets}:${multiTargetsSignature(state, action.multiTargets, attachCounts)}`;
  }
  if (action.type === 'choosePluralTarget') {
    return `${action.type}:${targetEquivalenceSignature(state, action.target, attachCounts)}`;
  }
  return actionKey(action);
}

function declarationEquivalenceSignature(
  state: GameState,
  action: Action,
  attachCounts: ReadonlyMap<ObjectId, number>,
): string {
  if (action.type === 'declareAttackers') {
    return action.attackers
      .map(
        (atk) =>
          `${objectEquivalenceSignature(state, atk.oid, attachCounts)}->${JSON.stringify(atk.defender)}`,
      )
      .sort()
      .join('|');
  }
  if (action.type === 'declareBlockers') {
    return action.blocks
      .map(
        (blk) =>
          `${objectEquivalenceSignature(state, blk.blocker, attachCounts)}->${objectEquivalenceSignature(state, blk.attacker, attachCounts)}`,
      )
      .sort()
      .join('|');
  }
  return actionKey(action);
}

/**
 * Enumerated declarations other than greedy's, deduplicated over symmetric
 * board bodies and ordered by fewest changes from greedy first.
 */
function combatAlternatives(
  state: GameState,
  options: readonly Action[],
  greedy: Action,
  cap: number,
  attachCounts: ReadonlyMap<ObjectId, number>,
): Action[] {
  const g = declarationEntries(greedy);
  const key = (entries: Set<string>): string => JSON.stringify([...entries].sort());
  const greedyKey = key(g);
  const seenSignatures = new Set<string>([declarationEquivalenceSignature(state, greedy, attachCounts)]);
  const scored: { readonly option: Action; readonly distance: number }[] = [];
  for (const option of options) {
    const e = declarationEntries(option);
    if (key(e) === greedyKey) continue;
    const signature = declarationEquivalenceSignature(state, option, attachCounts);
    if (seenSignatures.has(signature)) continue;
    seenSignatures.add(signature);
    let distance = 0;
    for (const x of e) if (!g.has(x)) distance += 1;
    for (const x of g) if (!e.has(x)) distance += 1;
    scored.push({ option, distance });
  }
  return scored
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

function isHasteCreatureCast(state: GameState, action: Action): boolean {
  if (action.type !== 'castSpell' && action.type !== 'beginCastSpell') return false;
  if (action.adventure === true || action.modalBack === true || action.splitFace !== undefined) return false;
  const card = lookupObject(state.objects, action.oid)?.card;
  return card?.kind === 'creature' && card.keywords.includes('haste');
}

function optionSourceKey(state: GameState, action: Action): string {
  if ('oid' in action && typeof action.oid === 'string') {
    const cardId = lookupObject(state.objects, action.oid)?.card.id ?? action.oid;
    return `${action.type}:${cardId}`;
  }
  return action.type;
}

function hasPermanentTarget(action: Action): boolean {
  if (
    action.type === 'castSpell' ||
    action.type === 'beginCastSpell' ||
    action.type === 'activateAbility' ||
    action.type === 'chooseTriggerTargets'
  ) {
    return action.targets.some((target) => target?.kind === 'permanent');
  }
  if (action.type === 'choosePluralTarget') {
    return action.target?.kind === 'permanent';
  }
  return false;
}

function isChosenXSoftCounter(state: GameState, action: Action): boolean {
  if (action.type !== 'castSpell' && action.type !== 'beginCastSpell') return false;
  if (action.x === undefined) return false;
  const card = lookupObject(state.objects, action.oid)?.card;
  if (card === undefined || !isCastable(card)) return false;
  const effects = spellEffectsFor(card, action.mode ?? null, 'ordinary');
  return (
    effects.length === 1 &&
    effects[0]?.kind === 'counterSpell' &&
    effects[0].unlessCost !== undefined &&
    'kind' in effects[0].unlessCost &&
    effects[0].unlessCost.kind === 'chosenX'
  );
}

function softCounterPriorityRank(state: GameState, option: Action): number {
  if (!isChosenXSoftCounter(state, option)) return 0;
  if (option.type !== 'castSpell' && option.type !== 'beginCastSpell') return 0;
  const x = option.x ?? 0;
  if (x <= 0) return 10_000;
  const target = option.targets[0];
  const entry = target?.kind === 'spell' ? state.stack.find((item) => item.oid === target.oid) : undefined;
  const oppOpenMana = entry === undefined ? 0 : availableMana(state, entry.controller);
  // Lethal X values first, smallest excess (X = oppOpenMana + 1) at index 0.
  if (x > oppOpenMana) return x - oppOpenMana;
  // Sub-lethal X values follow, largest X before smaller X.
  return 1000 + (oppOpenMana - x);
}

/**
 * Interleave deduplicated priority candidates across distinct card/ability
 * sources (with pass and non-permanent targets first in each bucket) so one
 * spell with many creature targets never crowds out other lines under `cap`.
 */
function capPriorityAlternatives(
  state: GameState,
  alternatives: readonly Action[],
  cap: number | undefined,
): Action[] {
  if (cap === undefined || alternatives.length <= cap) return [...alternatives];
  const buckets = new Map<string, Action[]>();
  for (const option of alternatives) {
    const source = optionSourceKey(state, option);
    const list = buckets.get(source);
    if (list === undefined) buckets.set(source, [option]);
    else list.push(option);
  }
  const queues = [...buckets.values()].map((list) => {
    const nonPermanent = list
      .filter((option) => !hasPermanentTarget(option))
      .sort((a, b) => softCounterPriorityRank(state, a) - softCounterPriorityRank(state, b));
    return [...nonPermanent, ...list.filter((option) => hasPermanentTarget(option))];
  });
  const capped: Action[] = [];
  for (let depth = 0; capped.length < cap; depth += 1) {
    let added = false;
    for (const queue of queues) {
      const next = queue[depth];
      if (next === undefined) continue;
      capped.push(next);
      added = true;
      if (capped.length >= cap) break;
    }
    if (!added) break;
  }
  return capped;
}

function priorityAlternatives(
  state: GameState,
  player: PlayerId,
  options: readonly Action[],
  greedy: Action,
  greedyKey: string,
  cap: number | undefined,
  attachCounts: ReadonlyMap<ObjectId, number>,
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
  // Passing precombat when greedy wants to cast a haste creature just delays it
  // into postcombatMain during rollout, throwing away its immediate attack.
  const holdHastePrecombat =
    state.turn.active === player && state.turn.step === 'precombatMain' && isHasteCreatureCast(state, greedy);
  const seenEquiv = new Set<string>([actionEquivalenceKey(state, greedy, attachCounts)]);
  const out: Action[] = [];
  for (const option of options) {
    if (option.type === 'activateManaAbility' || option.type === 'concede') continue;
    if (actionKey(option) === greedyKey) continue;
    if (holdHastePrecombat && option.type === 'passPriority') continue;
    if (
      (option.type === 'castSpell' || option.type === 'beginCastSpell') &&
      option.x === 0 &&
      isChosenXSoftCounter(state, option)
    ) {
      continue;
    }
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
    const equivKey = actionEquivalenceKey(state, option, attachCounts);
    if (seenEquiv.has(equivKey)) continue;
    seenEquiv.add(equivKey);
    out.push(option);
  }
  return capPriorityAlternatives(state, out, cap);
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
  const attachCounts = buildAttachCounts(observation);
  const alternatives = combat
    ? combatAlternatives(observation, decision.options, greedy, config.combatCandidates, attachCounts)
    : priorityAlternatives(
        observation,
        view.player,
        decision.options,
        greedy,
        greedyKey,
        config.priorityCandidates,
        attachCounts,
      );
  if (alternatives.length === 0) return greedy;
  const worlds = Array.from({ length: config.worlds }, (_, w) =>
    guessHiddenCards(observation, view.player, knowledge, `${seed}/${String(w)}`),
  );
  const budget = { left: config.decisionBudget };
  const scoreWorld = (world: GameState, action: Action): number | null => {
    const end = playForward(world, view.player, action, config.turnHorizon, budget);
    if (end === null) return null;
    return evaluatePosition(
      config.model,
      end.state,
      view.player,
      end.opponentRevealedLands * REVEALED_LAND_HAND_DISCOUNT,
    );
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
