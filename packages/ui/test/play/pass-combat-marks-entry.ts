/**
 * The browser entry for `./pass-combat-marks.browser.test.ts`: the three marks
 * that issue 325 adds, each on a real mounted table.
 *
 * `globalThis.mtgCase` picks the table before this module runs:
 *
 *  - `floating`: a main phase with two mana in the viewer's pool and an empty
 *    stack, so the pass would end the step and empty the pool. The view records
 *    what the pass submits rather than advancing.
 *  - `attack`: the viewer declaring attackers with a double striker and a
 *    trampler, nothing on the other side.
 *  - `blocks`: the opponent attacking with the same two; the viewer holds one
 *    2/1 that can chump the trampler.
 *  - `skip`: two Mountains, one of them tapped, with Lightning Lash and a
 *    Mountain in hand and stops on Begin combat and Main 2, so the pass reads
 *    its longest label, `Go to Main 2 · skips Begin combat`, worked out by the
 *    same `passStopOf` the session hook calls.
 *  - `live`: a whole dealt game through `LiveGame`, the component the lab
 *    mounts, so the pass label comes from the same hook that spends the press.
 *    The opponent passes and declares nothing. That is the label's own
 *    contract (it names where play stops if nobody else acts), and it is what
 *    makes the comparison deterministic.
 *
 * Built through `packages/ui/vite.config.ts` by `../support/live-page.ts`, like
 * the other live entries, so an import that would break the page breaks the
 * build instead.
 */
import { createElement as h } from 'react';
import { EXAMPLE_CARDS, exampleCard, parseCard } from '@mtg/dsl';
import type { Action, Choice, GameSession, GameState, ObjectId, PlayerId, Step } from '@mtg/kernel';
import {
  advance,
  botSeat,
  choose,
  DEFAULT_AUTO_PASS,
  humanSeat,
  lookupObject,
  passIndex,
  pendingDecision,
  reduce,
  scenario,
  scoringAgent,
} from '@mtg/kernel';
import { Shell } from '../../src/app/Shell';
import { mount } from '../../src/mount';
import { dealMirrorGame } from '../../src/routes/play/deal';
import { LiveGame } from '../../src/routes/play/LiveGame';
import { passStopLabel, passStopOf } from '../../src/routes/play/pass-stop';
import { PlayView } from '../../src/routes/play/PlayView';

const GUARDIAN = exampleCard('slc-thornhide-guardian'); // 3/5 reach, trample
const SENTINEL = exampleCard('slc-skywatch-sentinel'); // 2/1 flying, vigilance
const MOUNTAIN = exampleCard('slc-mountain');
const RAIDER = exampleCard('slc-emberflow-raider');
/** A 2/1 with double strike, invented here because the example set prints none. */
const TWINBLADE = parseCard({
  ...RAIDER,
  id: 'test-twinblade-duelist',
  name: 'Twinblade Duelist',
  keywords: [],
  keywordAbilities: [{ kind: 'doubleStrike' }],
});

/** Passes, declares nothing, and otherwise takes the first option. */
const passive = scoringAgent('Bot', (action: Action): number => {
  if (action.type === 'passPriority') return 2;
  if (action.type === 'declareAttackers' && action.attackers.length === 0) return 2;
  if (action.type === 'declareBlockers' && action.blocks.length === 0) return 2;
  return action.type === 'concede' ? -1 : 0;
});

function sessionOn(state: GameState): GameSession {
  return {
    seats: [humanSeat('You'), botSeat(passive)],
    state,
    events: [],
    result: null,
    pending: pendingDecision(state),
    choices: [],
    decisions: 0,
    beat: null,
    committed: null,
  };
}

function floating(): GameSession {
  const built = scenario({
    seed: 'ui/pass-floating',
    battlefield: [{ card: MOUNTAIN, controller: 0 }],
    hands: [[RAIDER], []],
    active: 0,
    turn: 3,
  }).state;
  const seat = built.players[0];
  const state: GameState = {
    ...built,
    players: [{ ...seat, pool: { ...seat.pool, R: 2 } }, built.players[1]],
  };
  return sessionOn(state);
}

const SKIP_STOPS = {
  ...DEFAULT_AUTO_PASS,
  stops: {
    ...DEFAULT_AUTO_PASS.stops,
    yourTurn: new Set<Step>(['precombatMain', 'beginCombat', 'postcombatMain']),
  },
};

function skipping(): GameSession {
  const state = scenario({
    seed: 'ui/pass-skip',
    battlefield: [
      { card: MOUNTAIN, controller: 0 },
      { card: MOUNTAIN, controller: 0 },
    ],
    hands: [[exampleCard('slc-lightning-lash'), MOUNTAIN], []],
    active: 0,
    turn: 3,
  }).state;
  const opened = sessionOn(state);
  const tap = opened.pending?.options.findIndex((option) => option.type === 'activateManaAbility') ?? -1;
  return choose(opened, tap, { autoPass: SKIP_STOPS });
}

const COMBATANTS = [GUARDIAN, TWINBLADE] as const;

function attack(count: number = COMBATANTS.length): GameSession {
  return sessionOn(
    scenario({
      seed: 'ui/pass-attack',
      battlefield: Array.from({ length: count }, (_, index) => ({
        card: { ...COMBATANTS[index % COMBATANTS.length]!, id: `test-combatant-${index}` },
        controller: 0 as PlayerId,
        summoningSick: false,
      })),
      step: 'declareAttackers',
      active: 0,
      turn: 5,
    }).state,
  );
}

function blocks(): GameSession {
  const built = scenario({
    seed: 'ui/pass-blocks',
    battlefield: [
      ...COMBATANTS.map((card) => ({ card, controller: 1 as PlayerId, summoningSick: false })),
      { card: SENTINEL, controller: 0 as PlayerId, summoningSick: false },
    ],
    step: 'declareAttackers',
    active: 1,
    turn: 6,
  }).state;
  const attackers: readonly ObjectId[] = built.battlefield.filter(
    (oid) => lookupObject(built.objects, oid)?.controller === 1,
  );
  const declared = reduce(built, {
    type: 'declareAttackers',
    player: 1,
    attackers: attackers.map((oid) => ({ oid, defender: 0 })),
  }).state;
  return advance({ ...sessionOn(declared), pending: null }, { autoPass: DEFAULT_AUTO_PASS });
}

export interface PassMarksPage {
  mtgCase?: string;
  /** What the view submitted, for the static cases. */
  mtgChosen?: Choice[];
  /** The pass index the kernel enumerated, for the floating case. */
  mtgPassAt?: number | null;
}

const page = globalThis as unknown as PassMarksPage;

function labelFor(
  session: GameSession,
  autoPass: typeof DEFAULT_AUTO_PASS,
): ReturnType<typeof passStopLabel> | null {
  const stop = passStopOf(session, 0, { autoPass }, (moved) => moved);
  return stop === null ? null : passStopLabel(stop);
}

function staticTable(session: GameSession, autoPass = DEFAULT_AUTO_PASS): ReturnType<typeof h> {
  const chosen: Choice[] = [];
  page.mtgChosen = chosen;
  page.mtgPassAt = session.pending === null ? null : passIndex(session.pending);
  return h(PlayView, {
    session,
    viewer: 0,
    names: ['You', 'Bot'],
    onChoose: (choice: Choice): void => {
      chosen.push(choice);
    },
    autoPass,
    onAutoPass: () => undefined,
    onYield: () => undefined,
    ...(autoPass === DEFAULT_AUTO_PASS ? {} : { passStop: labelFor(session, autoPass) }),
  });
}

function table(which: string | undefined): ReturnType<typeof h> {
  if (which === 'floating') return staticTable(floating());
  if (which === 'attack') return staticTable(attack());
  if (which === 'edge-attack') return staticTable(attack(12));
  if (which === 'blocks') return staticTable(blocks());
  if (which === 'skip') return staticTable(skipping(), SKIP_STOPS);
  const game = dealMirrorGame(EXAMPLE_CARDS, { seed: 'ui/pass-stop-live' });
  const seats = game.config.seats.map((seat) => (seat.kind === 'bot' ? botSeat(passive) : seat)) as [
    (typeof game.config.seats)[0],
    (typeof game.config.seats)[1],
  ];
  // No opening roll: its beat is a timed animation, and the rig plays by buttons.
  return h(LiveGame, { config: { ...game.config, seats, openingRoll: undefined }, report: null });
}

mount('root', h(Shell, { mode: 'play', onSelectMode: () => undefined, children: table(page.mtgCase) }));
