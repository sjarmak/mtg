/**
 * The browser entry for `./stack-hold.browser.test.ts` (issue 359): the other
 * seat casts a spell, and the table has to show it on the stack before it
 * resolves.
 *
 * `?table=kernel` mounts a kernel table on a real position: the bot holds
 * Lightning Lash and two Mountains, the viewer holds nothing, and the settle
 * loop is run with the default beats exactly as `use-session.ts` runs it.
 * `?table=forge` mounts `BackendGame` on an observed session that gives the
 * viewer priority with the bot's spell on the stack and only a pass to offer,
 * which is the window `ForgeBridge` hands the client after a bot cast.
 *
 * `&beat=combat` stands either table at a combat pause instead: the bot
 * attacks with a hasty Emberflow Raider on the kernel table, which halts on the
 * attackers beat, and the Forge table is handed priority in the combat damage
 * step with the bot's creature attacking, which is the damage beat; the
 * declare-attackers step is a default stop on the other seat's turn, so a Forge
 * table asks there rather than pausing (issue 362, `./pause-fit.browser.test.ts`).
 *
 * Both tables are mounted inside the app's `Shell` on the Play route, because
 * every rule that sizes a table is scoped to `[data-mtg-mode='play']`; without
 * it the left column is an unstyled 88px and the page measures a layout no
 * player sees.
 *
 * Either way `globalThis.mtgStackHold` counts what the table did on its own:
 * `continued` for a kernel resume, `moves` for a backend submission.
 */
import { createElement as h, useState } from 'react';
import type { ReactElement } from 'react';
import { exampleCard } from '@mtg/dsl';
import type { ObjectView, ObservedBackend, ObservedSession, SessionSpec, SubmitResult } from '@mtg/engine';
import { scriptBackend } from '@mtg/engine';
import type { BeatSet, Choice, GameSession } from '@mtg/kernel';
import {
  advance,
  botSeat,
  choose,
  DEFAULT_AUTO_PASS,
  DEFAULT_BEATS,
  humanSeat,
  scenario,
  simpleAgent,
} from '@mtg/kernel';
import { Shell } from '../../src/app/Shell';
import { mount } from '../../src/mount';
import { BackendGame } from '../../src/routes/play/BackendGame';
import { PlayView } from '../../src/routes/play/PlayView';

interface StackHoldEvidence {
  readonly moves: string[];
  continued: number;
}

const evidence: StackHoldEvidence = { moves: [], continued: 0 };
(globalThis as unknown as { mtgStackHold: StackHoldEvidence }).mtgStackHold = evidence;

const MOUNTAIN = exampleCard('slc-mountain');
const RAIDER = exampleCard('slc-emberflow-raider');
const LASH = exampleCard('slc-lightning-lash');

const query = new URLSearchParams(
  (globalThis as typeof globalThis & { readonly location: { readonly search: string } }).location.search,
);
const combat = query.get('beat') === 'combat';
const polish = query.get('polish') === 'true';

function KernelTable(): ReactElement {
  const beats: BeatSet = DEFAULT_BEATS;
  const [session, setSession] = useState<GameSession>(() => {
    const state = combat
      ? scenario({
          seed: 'ui/stack-hold-combat',
          battlefield: [{ card: RAIDER, controller: 1 }],
          hands: [[], []],
          graveyards: polish ? [[MOUNTAIN, LASH, RAIDER], []] : [[], []],
          active: 1,
          step: 'beginCombat',
        }).state
      : scenario({
          seed: 'ui/stack-hold',
          battlefield: [
            { card: RAIDER, controller: 0 },
            { card: MOUNTAIN, controller: 1 },
            { card: MOUNTAIN, controller: 1 },
          ],
          hands: [[], [LASH]],
          step: 'precombatMain',
        }).state;
    const dealt: GameSession = {
      seats: [humanSeat('You'), botSeat(simpleAgent('Bot'))],
      state,
      events: [],
      result: null,
      pending: null,
      beat: null,
      choices: [],
      decisions: 0,
      committed: null,
    };
    return advance(dealt, { autoPass: DEFAULT_AUTO_PASS, watchBeats: DEFAULT_BEATS });
  });
  const options = { autoPass: DEFAULT_AUTO_PASS, watchBeats: beats };
  return h(PlayView, {
    session,
    viewer: 0,
    names: ['You', 'Bot'],
    beat: session.beat,
    onContinue: (): void => {
      evidence.continued += 1;
      setSession((current) => advance(current, options));
    },
    onChoose: (choice: Choice): void => {
      setSession((current) => choose(current, choice, options));
    },
    autoPass: DEFAULT_AUTO_PASS,
    onAutoPass: () => undefined,
    ...(polish ? { canUndo: true, onUndo: (): void => undefined } : {}),
    beats,
  });
}

const TABLE: SessionSpec = {
  content: { kind: 'printed', format: 'legacy' },
  seats: [
    { name: 'You', controller: 'local', deck: { name: 'you', cards: [] } },
    { name: 'Forge bot', controller: 'engine', deck: { name: 'bot', cards: [] } },
  ],
  seed: 'ui/stack-hold-forge',
  maximumTurns: null,
};

const ATTACKER: ObjectView = {
  oid: 'foreign:battlefield:raider:7',
  name: 'Emberflow Raider',
  typeLine: 'Creature — Goblin Warrior',
  power: 2,
  toughness: 1,
  tapped: true,
  attacking: true,
  damage: 0,
  controller: 1,
  counters: {},
};

const SPELL: ObjectView = {
  oid: 'foreign:stack:bolt:12',
  name: 'Lightning Bolt',
  typeLine: 'Instant',
  power: null,
  toughness: null,
  tapped: false,
  attacking: false,
  damage: 0,
  controller: 1,
  counters: {},
};

async function forgeTable(): Promise<void> {
  const opened = await scriptBackend({ clock: 3 }).open(TABLE);
  if (!opened.ok) throw new Error(opened.error.message);
  const base = opened.session;
  const turn = { number: 4, active: 1 as const, phase: 'opaque main', step: 'opaque main one' };
  // After the pass the spell has resolved and the game stands at the bot's end
  // step, a default stop, so nothing passes on from there by itself.
  const resolved: ObservedSession = {
    ...base,
    submitted: 1,
    view: { ...base.view, turn: { ...turn, step: 'opaque end' }, priority: 0, stack: [] },
    decision: {
      seat: 0,
      kind: 'opaque priority',
      prompt: 'opaque prompt',
      options: [{ id: 'opaque-pass', text: 'opaque pass', targets: [] }],
      complete: true,
    },
    play: { turnStep: 'end', passPriority: 'opaque-pass', concede: null, objectActions: [] },
  };
  const attacking: ObservedSession['view'] = {
    ...resolved.view,
    turn: { ...turn, phase: 'opaque combat', step: 'opaque damage' },
    seats: [resolved.view.seats[0], { ...resolved.view.seats[1], battlefield: [ATTACKER] }],
  };
  const held: ObservedSession = {
    ...resolved,
    submitted: 0,
    view: combat ? attacking : { ...resolved.view, turn, stack: [SPELL] },
    play: { ...resolved.play!, turnStep: combat ? 'combatDamage' : 'precombatMain' },
    submit: (move: string): Promise<SubmitResult<ObservedSession>> => {
      evidence.moves.push(move);
      return Promise.resolve({ ok: true, session: resolved });
    },
  };
  const backend: ObservedBackend = {
    id: 'stack-hold-browser-fixture',
    determinism: 'observed',
    capabilities: { undo: false, fork: false, perSeatProjection: true, engineSeats: true },
    supports: () => Promise.resolve([]),
    open: () => Promise.resolve({ ok: true, session: held }),
  };
  mount('root', played(h(BackendGame, { backend, table: TABLE })));
}

function played(table: ReactElement): ReactElement {
  return h(PlayableShell, { table });
}

function PlayableShell(props: { readonly table: ReactElement }): ReactElement {
  const [exited, setExited] = useState(false);
  return h(Shell, {
    mode: 'play',
    sub: 'constructed',
    onSelectMode: (): void => setExited(true),
    children: exited ? h('p', { role: 'status' }, 'Returned to main') : props.table,
  });
}

if (query.get('table') === 'forge') {
  void forgeTable();
} else {
  mount('root', played(h(KernelTable)));
}
