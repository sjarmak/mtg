/**
 * Live crowded-board entry for Issue #507 performance measurements and regression tests.
 *
 * Builds two deterministic crowded scenarios (~12 permanents per side, ~24 total
 * on the battlefield, defeated piling so every permanent draws its own face):
 *  - `mode=removal` (default): main phase with Lightning Lash in hand ready to
 *    target and destroy an opponent's creature.
 *  - `mode=combat`: declareAttackers step with 8 creatures ready to attack and
 *    8 opponent creatures ready to block.
 */
import { createElement as h, useState } from 'react';
import type { ReactElement } from 'react';
import { exampleCard } from '@mtg/dsl';
import type { Card } from '@mtg/dsl';
import type { Choice, GameEvent, GameSession, PlayerId } from '@mtg/kernel';
import {
  botSeat,
  choose,
  DEFAULT_AUTO_PASS,
  humanSeat,
  pendingDecision,
  scenario,
  simpleAgent,
} from '@mtg/kernel';
import { Shell } from '../../src/app/Shell';
import { mount } from '../../src/mount';
import { PlayView } from '../../src/routes/play/PlayView';

const CREATURES: readonly Card[] = [
  exampleCard('slc-skywatch-sentinel'),
  exampleCard('slc-windrider-drake'),
  exampleCard('slc-lifebound-cleric'),
  exampleCard('slc-emberflow-raider'),
  exampleCard('slc-graveblade-stalker'),
  exampleCard('slc-thornhide-guardian'),
];
const MOUNTAIN = exampleCard('slc-mountain');
const PLAINS = exampleCard('slc-plains');
const ISLAND = exampleCard('slc-island');
const SWAMP = exampleCard('slc-swamp');
const LASH = exampleCard('slc-lightning-lash');
const CHARGE = exampleCard('slc-radiant-charge');

const search = (globalThis as { readonly location?: { readonly search?: string } }).location?.search ?? '';
const params = new URLSearchParams(search);
const mode = params.get('mode') === 'combat' ? 'combat' : 'removal';

function distinctCreature(index: number, side: PlayerId): Card {
  const base = CREATURES[index % CREATURES.length] ?? CREATURES[0]!;
  return {
    ...base,
    id: `${base.id}-s${String(side)}-n${String(index)}`,
    name: `${base.name} ${String(index + 1)}`,
  };
}

function buildCrowdedSession(kind: 'removal' | 'combat'): GameSession {
  const lands = [MOUNTAIN, MOUNTAIN, PLAINS, ISLAND, SWAMP] as const;
  const battlefield = ([0, 1] as const).flatMap((controller) => [
    ...Array.from({ length: 8 }, (_unused, index) => ({
      card: distinctCreature(index, controller as PlayerId),
      controller: controller as PlayerId,
      tapped: kind === 'removal' && index % 4 === 3,
      summoningSick: kind === 'removal' && index === 7,
    })),
    ...Array.from({ length: 4 }, (_unused, index) => ({
      card: lands[index % lands.length]!,
      controller: controller as PlayerId,
      tapped: false,
      summoningSick: false,
    })),
  ]);

  const built = scenario({
    seed: `ui/crowded-board-perf/${kind}`,
    battlefield,
    hands: [
      [LASH, LASH, CHARGE, CREATURES[0]!, PLAINS],
      [CREATURES[1]!, CREATURES[2]!, ISLAND, SWAMP],
    ],
    active: 0,
    turn: 7,
    step: kind === 'combat' ? 'declareAttackers' : 'precombatMain',
  });

  // Pad with realistic earlier-turn log history so GameLog has realistic work.
  const history: GameEvent[] = [];
  for (let turn = 1; turn <= 6; turn += 1) {
    const active = ((turn - 1) % 2) as PlayerId;
    const other = (1 - active) as PlayerId;
    history.push(
      { type: 'turnBegan', turn, active },
      { type: 'stepBegan', turn, step: 'untap', active },
      { type: 'stepBegan', turn, step: 'upkeep', active },
      { type: 'stepBegan', turn, step: 'draw', active },
      { type: 'stepBegan', turn, step: 'precombatMain', active },
      { type: 'priorityGained', player: active },
      { type: 'priorityPassed', player: active },
      { type: 'priorityGained', player: other },
      { type: 'priorityPassed', player: other },
      { type: 'stepBegan', turn, step: 'beginCombat', active },
      { type: 'stepBegan', turn, step: 'declareAttackers', active },
      { type: 'lifeChanged', player: other, delta: -2, life: 20 - turn * 2, reason: 'damage' },
      { type: 'stepBegan', turn, step: 'postcombatMain', active },
      { type: 'stepBegan', turn, step: 'end', active },
    );
  }
  const events: readonly GameEvent[] = [...history, ...built.events];
  const pending = pendingDecision(built.state);
  if (pending === null) throw new Error(`Crowded ${kind} scenario left no pending decision`);

  return {
    seats: [humanSeat('You'), botSeat(simpleAgent('Bot'))],
    state: built.state,
    events,
    result: null,
    pending,
    choices: [],
    decisions: 0,
    beat: null,
    committed: null,
  };
}

interface PerfHook {
  lastEngineMs: number;
  engineCalls: number;
  playViewRenders: number;
}

const perfHook: PerfHook = {
  lastEngineMs: 0,
  engineCalls: 0,
  playViewRenders: 0,
};
(globalThis as unknown as { __mtgPerf: PerfHook }).__mtgPerf = perfHook;

const initial = buildCrowdedSession(mode);

function CrowdedLive(): ReactElement {
  const [session, setSession] = useState(initial);
  perfHook.playViewRenders += 1;
  return h(PlayView, {
    session,
    viewer: 0 as PlayerId,
    names: ['You', 'Bot'],
    autoPass: DEFAULT_AUTO_PASS,
    onAutoPass: () => undefined,
    onYield: () => undefined,
    onChoose: (choice: Choice): void => {
      const start = performance.now();
      const next = choose(session, choice);
      perfHook.lastEngineMs = performance.now() - start;
      perfHook.engineCalls += 1;
      setSession(next);
    },
  });
}

mount(
  'root',
  h(Shell, {
    mode: 'play',
    onSelectMode: () => undefined,
    children: h(CrowdedLive),
  }),
);
