import { createElement as h, Fragment, useState } from 'react';
import { scriptBackend } from '@mtg/engine';
import type { ObservedBackend, ObservedSession, SessionSpec } from '@mtg/engine';
import { mount } from '../../src/mount';
import { BackendGame } from '../../src/routes/play/BackendGame';
import { OpeningRollBeat } from '../../src/routes/play/OpeningRoll';

const table: SessionSpec = {
  content: { kind: 'printed', format: 'legacy-cube-2021-08' },
  seats: [
    { name: 'You', controller: 'local', deck: { name: 'you', cards: [] } },
    { name: 'Bot', controller: 'engine', deck: { name: 'bot', cards: [] } },
  ],
  seed: 'ui/opening-touch',
  maximumTurns: null,
};

async function main(): Promise<void> {
  const script = scriptBackend();
  const opened = await script.open(table);
  if (!opened.ok) throw new Error(opened.error.message);
  const base = opened.session;
  const submitted: string[] = [];
  let firstPlayer: 0 | 1 = 0;
  Object.assign(globalThis, { submitted });

  const play = { turnStep: null, passPriority: null, concede: null, objectActions: [] } as const;
  const mulligan: ObservedSession = {
    ...base,
    submitted: 1,
    play: { ...play, promptRole: 'opening-hand', automatic: null },
    decision: {
      seat: 0,
      kind: 'opening-hand',
      prompt: 'Keep these seven cards or draw a new seven.',
      options: [
        { id: 'keep', text: 'Keep this hand', targets: [] },
        { id: 'mulligan', text: 'Mulligan', targets: [] },
      ],
      complete: true,
    },
    submit: (move) => {
      submitted.push(move);
      return Promise.resolve({
        ok: true,
        session: {
          ...base,
          submitted: 2,
          decision: null,
          view: { ...base.view, turn: { ...base.view.turn, number: 1, active: firstPlayer } },
          play: { ...play, turnStep: 'upkeep' },
        },
      });
    },
  };
  const start: ObservedSession = {
    ...base,
    play: { ...play, promptRole: null, automatic: { move: 'play', reason: 'local-starts' } },
    decision: {
      seat: 0,
      kind: 'choose-start',
      prompt: 'Choose who plays first.',
      options: [
        { id: 'play', text: 'Play first', targets: [] },
        { id: 'draw', text: 'Play second', targets: [] },
      ],
      complete: true,
    },
    submit: (move) => {
      submitted.push(move);
      firstPlayer = move === 'draw' ? 1 : 0;
      return Promise.resolve({ ok: true, session: mulligan });
    },
  };
  const backend: ObservedBackend = { ...script, open: () => Promise.resolve({ ok: true, session: start }) };
  function OpeningTable(): ReturnType<typeof h> {
    const [rolling, setRolling] = useState(true);
    return h(
      Fragment,
      null,
      rolling
        ? h(OpeningRollBeat, {
            roll: { rounds: [[11, 9]], winner: 0 },
            names: ['You', 'Opponent with a long name'],
            viewer: 0,
            onDone: () => setRolling(false),
          })
        : h(BackendGame, { backend, table }),
    );
  }
  function Entry(): ReturnType<typeof h> {
    const [dealt, setDealt] = useState(false);
    return h(
      'main',
      { className: 'mtg-shell__main', style: { height: '100dvh', overflow: 'auto' } },
      h(
        'div',
        { className: 'mtg-play-route', style: { minHeight: '200dvh' } },
        dealt ? h(OpeningTable) : h('button', { onClick: () => setDealt(true) }, 'Start test game'),
      ),
    );
  }
  mount('root', h(Entry));
}

void main();
