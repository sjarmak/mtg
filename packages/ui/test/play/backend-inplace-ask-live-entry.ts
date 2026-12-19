import { createElement } from 'react';
import type { MoveOption, ObjectView, ObservedBackend, ObservedSession, SessionSpec } from '@mtg/engine';
import { scriptBackend } from '@mtg/engine';
import { Shell } from '../../src/app/Shell';
import { mount } from '../../src/mount';
import { BackendGame } from '../../src/routes/play/BackendGame';

/**
 * Two Forge positions, copied in shape from what installed Forge 2.0.14 sent on
 * origin/main 7aaa5e6726: a shockland's life payment after the land is played,
 * and the payment for a five-mana spell whose only plan runs through a source
 * that adds more than the one mana its option states, for which the adapter
 * declares `mana-payment-cancel`. The page picks one through `mtgScenario`.
 */
const TABLE: SessionSpec = {
  content: { kind: 'printed', format: 'legacy-cube-2021-08' },
  seats: [
    { name: 'You', controller: 'local', deck: { name: 'you', cards: [] } },
    { name: 'Bot', controller: 'engine', deck: { name: 'bot', cards: [] } },
  ],
  seed: 'ui/backend-inplace-ask-browser',
  maximumTurns: null,
};

function object(oid: string, name: string, typeLine: string): ObjectView {
  return {
    oid,
    name,
    typeLine,
    power: null,
    toughness: null,
    tapped: false,
    attacking: false,
    damage: 0,
    controller: 0,
    counters: {},
  };
}

interface Evidence {
  readonly moves: string[];
  before?: readonly number[];
}

interface ElementLike {
  readonly textContent: string | null;
  getBoundingClientRect(): { readonly height: number };
  click(): void;
  scrollIntoView(options: { readonly block: 'center' }): void;
  setAttribute(name: string, value: string): void;
}

interface BrowserLike {
  readonly document: {
    readonly body: ElementLike;
    querySelectorAll(selector: string): ArrayLike<ElementLike>;
  };
  readonly mtgScenario?: string;
  readonly matchMedia: (query: string) => { readonly matches: boolean };
  setTimeout(callback: () => void, delay: number): number;
  setInterval(callback: () => void, delay: number): number;
  clearInterval(handle: number): void;
}

function source(card: ObjectView, move: string, color: string): MoveOption {
  return {
    id: move,
    text: `Activate ${card.name} for {${color}}`,
    targets: [{ oid: card.oid, name: card.name }],
  };
}

async function main(): Promise<void> {
  const browser = (globalThis as typeof globalThis & { readonly window: BrowserLike }).window;
  const scenario = browser.mtgScenario ?? 'shockland';
  const opened = await scriptBackend({ clock: 3 }).open(TABLE);
  if (!opened.ok) throw new Error(opened.error.message);
  const base = opened.session;
  const evidence: Evidence = { moves: [] };
  (globalThis as typeof globalThis & { mtgInplace?: Evidence }).mtgInplace = evidence;

  const rofellos = {
    ...object('browser:rofellos:125', 'Rofellos, Llanowar Emissary', 'Legendary Creature — Elf Druid'),
    power: 2,
    toughness: 1,
  };
  const forestA = object('browser:forest:126', 'Forest', 'Basic Land — Forest');
  const forestB = object('browser:forest:127', 'Forest', 'Basic Land — Forest');
  const island = object('browser:island:128', 'Island', 'Basic Land — Island');
  const pool = object('browser:pool:121', 'Breeding Pool', 'Land — Forest Island');
  const thragtusk = {
    ...object('browser:thragtusk:122', 'Thragtusk', 'Creature — Beast'),
    power: 5,
    toughness: 3,
  };
  const held = scenario === 'shockland' ? pool : thragtusk;
  const battlefield = scenario === 'payment' ? [rofellos, forestA, forestB, island] : [forestA];
  const seat = (hand: readonly ObjectView[]) => ({
    ...base.view.seats[0],
    hand,
    handSize: hand.length,
    battlefield,
  });
  const view = { ...base.view, priority: 0 as const, seats: [seat([held]), base.view.seats[1]] as const };
  const after = { ...base.view, seats: [seat([]), base.view.seats[1]] as const };

  const record = (move: string): Promise<{ readonly ok: true; readonly session: ObservedSession }> => {
    evidence.moves.push(move);
    return Promise.resolve({ ok: true, session: { ...base, submitted: 9, view: after, decision: null } });
  };
  const sources = [
    source(rofellos, 'mana-source-125-0-G', 'G'),
    source(forestA, 'mana-source-126-0-G', 'G'),
    source(forestB, 'mana-source-127-0-G', 'G'),
    source(island, 'mana-source-128-0-U', 'U'),
  ];
  const question: ObservedSession =
    scenario === 'target'
      ? {
          ...base,
          submitted: 1,
          view,
          decision: {
            seat: 0,
            kind: 'target',
            prompt: 'Choose a Forest',
            complete: true,
            options: [
              {
                id: 'choose-forest',
                text: 'Choose Forest',
                targets: [{ oid: forestA.oid, name: forestA.name }],
              },
              { id: 'cancel-target', text: 'Cancel', targets: [] },
            ],
          },
          play: { turnStep: 'precombatMain', passPriority: null, concede: null, objectActions: [] },
          submit: record,
        }
      : scenario === 'payment'
        ? {
            ...base,
            submitted: 1,
            view: after,
            decision: {
              seat: 0,
              kind: 'mana-payment',
              prompt: 'Pay for Thragtusk: {4}{G}',
              options: [...sources, { id: 'mana-payment-cancel', text: 'Cancel mana payment', targets: [] }],
              complete: true,
            },
            play: {
              turnStep: 'precombatMain',
              passPriority: null,
              concede: null,
              objectActions: sources.map((option, index) => ({
                oid: option.targets[0]!.oid,
                move: option.id,
                category: 'mana' as const,
                manaOutput: index === 3 ? ('U' as const) : ('G' as const),
              })),
              automatic: { move: 'mana-payment-cancel', reason: 'mana-payment-cancel' },
            },
            submit: record,
          }
        : {
            ...base,
            submitted: 1,
            view: after,
            decision: {
              seat: 0,
              kind: 'optional-cost',
              prompt: 'As Breeding Pool enters, pay 2 life?',
              options: [
                {
                  id: 'optional-cost-pay-life-2',
                  text: 'Pay 2 life for Breeding Pool to enter untapped',
                  targets: [],
                },
                { id: 'optional-cost-decline', text: 'Have Breeding Pool enter tapped', targets: [] },
              ],
              complete: true,
            },
            play: {
              turnStep: 'precombatMain',
              passPriority: null,
              concede: null,
              objectActions: [],
              automatic: null,
            },
            submit: record,
          };
  const handMove = scenario === 'payment' ? 'ability-122-0' : 'ability-121-0';
  const priority: ObservedSession = {
    ...base,
    decision: {
      seat: 0,
      kind: 'priority',
      prompt: 'You have priority',
      options: [
        { id: 'pass', text: 'Pass priority', targets: [] },
        {
          id: handMove,
          text: scenario === 'shockland' ? 'Play Breeding Pool' : 'Cast Thragtusk',
          targets: [],
        },
        ...(scenario === 'inspection'
          ? [{ id: 'alternate-cast', text: 'Cast Thragtusk with an alternative payment', targets: [] }]
          : []),
      ],
      complete: true,
    },
    view,
    play: {
      turnStep: 'precombatMain',
      passPriority: 'pass',
      concede: null,
      objectActions:
        scenario === 'inspection'
          ? [
              { oid: held.oid, move: handMove, category: 'cast' },
              { oid: held.oid, move: 'alternate-cast', category: 'cast' },
            ]
          : [{ oid: held.oid, move: handMove, category: scenario === 'shockland' ? 'play' : 'cast' }],
    },
    submit: (move) => {
      evidence.moves.push(move);
      return Promise.resolve({ ok: true, session: question });
    },
  };
  const backend: ObservedBackend = {
    id: 'browser-inplace-ask-backend',
    determinism: 'observed',
    capabilities: { undo: false, fork: false, perSeatProjection: true, engineSeats: true },
    supports: () => Promise.resolve([]),
    open: () => Promise.resolve({ ok: true, session: priority }),
  };

  mount(
    'root',
    createElement(Shell, {
      mode: 'play',
      sub: 'constructed',
      onSelectMode: (): void => undefined,
      children: createElement(BackendGame, { backend, table: TABLE }),
    }),
  );

  const press = browser.setInterval(() => {
    const card = Array.from(browser.document.querySelectorAll('button.mtg-card')).find((candidate) =>
      (candidate.textContent ?? '').includes(held.name),
    );
    if (card === undefined) return;
    card.scrollIntoView({ block: 'center' });
    browser.clearInterval(press);
    if (scenario === 'target') {
      evidence.before = Array.from(
        browser.document.querySelectorAll('.mtg-zone[data-tone="sunken"]'),
        (zone) => zone.getBoundingClientRect().height,
      );
    }
    card.click();
    browser.setTimeout(() => {
      const cast = Array.from(browser.document.querySelectorAll('.mtg-inline-cast button')).find(
        (button) => button.textContent === 'Cast',
      );
      cast?.click();
      browser.setTimeout(() => browser.document.body.setAttribute('data-probe', 'done'), 400);
    }, 0);
  }, 150);
}

void main();
