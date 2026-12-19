import { createElement } from 'react';
import { scriptBackend } from '@mtg/engine';
import type { ObjectView, ObservedBackend, ObservedSession, SessionSpec } from '@mtg/engine';
import { Shell } from '../../src/app/Shell';
import { mount } from '../../src/mount';
import { BackendGame } from '../../src/routes/play/BackendGame';

const table: SessionSpec = {
  content: { kind: 'printed', format: 'legacy' },
  seats: [
    { name: 'You', controller: 'local', deck: { name: 'You', cards: [] } },
    { name: 'Bot', controller: 'engine', deck: { name: 'Bot', cards: [] } },
  ],
  seed: 'ui/backend-blocks-browser',
  maximumTurns: null,
};

function creature(oid: string, name: string, controller: 0 | 1, power: number): ObjectView {
  return {
    oid,
    name,
    controller,
    typeLine: 'Creature — Human',
    power,
    toughness: 3,
    tapped: controller === 1,
    attacking: controller === 1,
    counters: {},
    damage: 0,
  };
}

async function main(): Promise<void> {
  const opened = await scriptBackend({ clock: 3 }).open(table);
  if (!opened.ok) throw new Error(opened.error.message);
  const base = opened.session;
  const blocker = creature('guard', 'Guard', 0, 2);
  const first = creature('runner', 'Runner', 1, 3);
  const second = creature('scout', 'Scout', 1, 1);
  const moves: string[] = [];
  Object.assign(globalThis, { mtgBlocks: moves });

  function blocking(at: number, assigned: boolean): ObservedSession {
    const options = assigned
      ? [{ id: 'remove', text: 'Remove block', targets: [blocker, second] }]
      : [
          { id: 'runner', text: `Block ${first.name}`, targets: [blocker, first] },
          { id: 'scout', text: `Block ${second.name}`, targets: [blocker, second] },
        ];
    return {
      ...base,
      submitted: at,
      view: {
        ...base.view,
        priority: null,
        turn: { number: 3, active: 1, phase: 'Combat', step: 'Declare blockers' },
        seats: [
          { ...base.view.seats[0], battlefield: [blocker] },
          {
            ...base.view.seats[1],
            battlefield: [first, { ...second, blockedBy: assigned ? [blocker.oid] : [] }],
          },
        ],
      },
      decision: {
        kind: 'opaque',
        seat: 0,
        prompt: 'Choose an assignment',
        complete: true,
        options: [...options, { id: 'done', text: 'Finish declaring blockers', targets: [] }],
      },
      play: {
        turnStep: 'declareBlockers',
        passPriority: null,
        concede: null,
        blockers: { confirm: 'done' },
        objectActions: options.map(({ id }) => ({ oid: blocker.oid, move: id, category: 'combat' })),
      },
      submit: (move) => {
        moves.push(move);
        return Promise.resolve({
          ok: true,
          session: move === 'done' ? { ...base, decision: null } : blocking(at + 1, move === 'scout'),
        });
      },
    };
  }

  const backend: ObservedBackend = {
    id: 'browser-blockers',
    determinism: 'observed',
    capabilities: { undo: false, fork: false, perSeatProjection: true, engineSeats: true },
    supports: () => Promise.resolve([]),
    open: () => Promise.resolve({ ok: true, session: blocking(1, false) }),
  };
  mount(
    'root',
    createElement(Shell, {
      mode: 'play',
      sub: 'constructed',
      onSelectMode: (): void => {},
      children: createElement(BackendGame, { backend, table }),
    }),
  );
}

void main();
