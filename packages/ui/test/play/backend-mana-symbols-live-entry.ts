import { createElement } from 'react';
import type { EngineEvent, ObjectView, ObservedBackend, ObservedSession, SessionSpec } from '@mtg/engine';
import { scriptBackend } from '@mtg/engine';
import { mount } from '../../src/mount';
import { BackendGame } from '../../src/routes/play/BackendGame';

/**
 * A Forge-shaped payment for Brainstorm with Botanical Sanctum on the table.
 *
 * Every string is spelled the way the Forge bridge spells it: the two choices
 * come from `proactiveManaChoices`' `"Activate " + name + " for " + symbol`,
 * and the prompt and the log line carry brace tokens the same way. Nothing
 * here is automatic, so the payment is drawn as a question.
 */
const TABLE: SessionSpec = {
  content: { kind: 'printed', format: 'legacy' },
  seats: [
    { name: 'You', controller: 'local', deck: { name: 'you', cards: [] } },
    { name: 'Bot', controller: 'engine', deck: { name: 'bot', cards: [] } },
  ],
  seed: 'ui/backend-mana-symbols-browser',
  maximumTurns: null,
};

const SANCTUM: ObjectView = {
  oid: 'browser:sanctum:41',
  name: 'Botanical Sanctum',
  typeLine: 'Land',
  power: null,
  toughness: null,
  tapped: false,
  attacking: false,
  damage: 0,
  controller: 0,
  counters: {},
};

const LOG: readonly EngineEvent[] = [
  { seq: 0, type: 'mana', text: 'You tapped Botanical Sanctum for {G}.', detail: null, reveals: [] },
];

async function main(): Promise<void> {
  const opened = await scriptBackend({ clock: 3 }).open(TABLE);
  if (!opened.ok) throw new Error(opened.error.message);
  const base = opened.session;
  const payment: ObservedSession = {
    ...base,
    events: LOG,
    decision: {
      seat: 0,
      kind: 'mana-payment',
      prompt: 'Pay {U} for Brainstorm.',
      options: [
        { id: 'mana-source-41-0-U', text: 'Activate Botanical Sanctum for {U}', targets: [] },
        { id: 'mana-source-41-0-G', text: 'Activate Botanical Sanctum for {G}', targets: [] },
      ],
      complete: true,
    },
    view: {
      ...base.view,
      seats: [{ ...base.view.seats[0], hand: [], handSize: 0, battlefield: [SANCTUM] }, base.view.seats[1]],
    },
    play: {
      turnStep: 'precombatMain',
      passPriority: null,
      concede: null,
      objectActions: [
        { oid: SANCTUM.oid, move: 'mana-source-41-0-U', category: 'mana', manaOutput: 'U' },
        { oid: SANCTUM.oid, move: 'mana-source-41-0-G', category: 'mana', manaOutput: 'G' },
      ],
    },
    submit: () => Promise.resolve({ ok: true, session: payment }),
  };
  const backend: ObservedBackend = {
    id: 'browser-mana-symbols-backend',
    determinism: 'observed',
    capabilities: { undo: false, fork: false, perSeatProjection: true, engineSeats: true },
    supports: () => Promise.resolve([]),
    open: () => Promise.resolve({ ok: true, session: payment }),
  };
  mount('root', createElement(BackendGame, { backend, table: TABLE }));
}

void main();
