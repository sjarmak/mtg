import { createElement } from 'react';
import { scriptBackend } from '@mtg/engine';
import type { ObservedBackend, ObservedSession, SessionSpec } from '@mtg/engine';
import { Shell } from '../../src/app/Shell';
import { mount } from '../../src/mount';
import { BackendGame } from '../../src/routes/play/BackendGame';

const table: SessionSpec = {
  content: { kind: 'printed', format: 'ori' },
  seats: [
    { name: 'You', controller: 'local', deck: { name: 'you', cards: [] } },
    { name: 'Bot', controller: 'engine', deck: { name: 'bot', cards: [] } },
  ],
  seed: 'ui/backend-opening',
  maximumTurns: null,
};

async function main(): Promise<void> {
  const result = await scriptBackend({ clock: 3 }).open(table);
  if (!result.ok) throw new Error(result.error.message);
  const base = result.session;
  const browser = globalThis as typeof globalThis & { commander?: boolean };
  const cards = Array.from({ length: 7 }, (_unused, index) => ({
    oid: `held-${String(index)}`,
    name: 'Plains',
    typeLine: 'Basic Land — Plains',
    power: null,
    toughness: null,
    tapped: false,
    attacking: false,
    damage: 0,
    controller: 0 as const,
    counters: {},
  }));
  const seat = (index: 0 | 1) => ({
    ...base.view.seats[index],
    hand: index === 0 ? cards : null,
    handSize: 7,
    librarySize: 53,
    ...(browser.commander === true ? { commandZone: [cards[index]!] } : {}),
  });
  const view = { ...base.view, seats: [seat(0), seat(1)] as const };
  const turn: ObservedSession = {
    ...base,
    view,
    decision: {
      seat: 0,
      kind: 'priority',
      prompt: 'You have priority',
      options: [{ id: 'pass', text: 'Pass priority', targets: [] }],
      complete: true,
    },
    play: { turnStep: 'precombatMain', passPriority: 'pass', concede: null, objectActions: [] },
  };
  const opening: ObservedSession = {
    ...base,
    view,
    decision: {
      seat: 0,
      kind: 'mulligan',
      prompt: 'Opening hand',
      options: [
        { id: 'keep', text: 'Keep this hand', targets: [] },
        { id: 'mulligan', text: 'Take a mulligan', targets: [] },
      ],
      complete: true,
    },
    play: {
      turnStep: 'precombatMain',
      promptRole: 'opening-hand',
      passPriority: null,
      concede: null,
      objectActions: [],
    },
    submit: () => Promise.resolve({ ok: true, session: turn }),
  };
  const backend: ObservedBackend = {
    id: 'browser-opening',
    determinism: 'observed',
    capabilities: { undo: false, fork: false, perSeatProjection: true, engineSeats: true },
    supports: () => Promise.resolve([]),
    open: () => Promise.resolve({ ok: true, session: opening }),
  };
  mount(
    'root',
    createElement(Shell, {
      mode: 'play',
      onSelectMode: () => undefined,
      children: createElement(BackendGame, { backend, table }),
    }),
  );
}

void main();
