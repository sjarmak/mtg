/**
 * Real card stacks; ?emblem=top|bottom substitutes explicit UI boundary data.
 * Emblem mode pops one entry on the UI callback, not through the old engine:
 * this base cannot yet generate or resolve non-card emblem triggers.
 */
import { createElement as h, useState } from 'react';
import type { ReactElement } from 'react';
import { exampleCard, parseCard } from '@mtg/dsl';
import type { Choice, GameSession } from '@mtg/kernel';
import {
  botSeat,
  choose,
  DEFAULT_AUTO_PASS,
  humanSeat,
  legalActions,
  lookupObject,
  pendingDecision,
  reduce,
  scenario,
  simpleAgent,
} from '@mtg/kernel';
import { Shell } from '../../src/app/Shell';
import { mount } from '../../src/mount';
import { PlayView } from '../../src/routes/play/PlayView';

const SOURCE = parseCard({
  ...exampleCard('slc-ironclad-golem'),
  name: 'Ironclad Golem of the Distant Watch',
  abilities: [
    {
      kind: 'activated',
      cost: { mana: {}, tapSelf: true },
      effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
    },
  ],
});
const SPELLS = ['Distant Spark', 'Evening Spark', 'Morning Spark', 'Final Spark'].map((name, index) =>
  parseCard({
    kind: 'instant',
    id: `stack-spark-${String(index)}`,
    name,
    set: { code: 'LAB', collectorNumber: index + 1 },
    rarity: 'common',
    manaCost: {},
    colors: [],
    effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
  }),
);

function initial(): GameSession {
  const { location } = globalThis as unknown as { readonly location: { readonly search: string } };
  const query = new URLSearchParams(location.search);
  const depth = Number(query.get('depth') ?? 5);
  const count = Number(query.get('crowding') ?? 4);
  const combat = query.has('combat');
  const target = query.get('target');
  const source =
    target === null
      ? SOURCE
      : parseCard({
          ...SOURCE,
          power: 3,
          toughness: 3,
          colors: target === 'wide-cost' ? ['W', 'U', 'B', 'R', 'G'] : [],
          manaCost: { generic: 2, ...(target === 'wide-cost' ? { W: 1, U: 1, B: 1, R: 1, G: 1 } : {}) },
        });
  const built = scenario({
    seed: 'ui/stack-thumbnails',
    active: 0,
    turn: 6,
    ...(combat ? { step: 'declareAttackers' as const } : {}),
    battlefield: ([0, 1] as const).flatMap((controller) =>
      Array.from({ length: count }, (_, index) => ({
        card: index === 0 && controller === 0 ? source : exampleCard('slc-skywatch-sentinel'),
        controller,
        summoningSick: false,
        damage: target === 'deep-targets' && index === 0 && controller === 0 ? 1 : 0,
      })),
    ),
    hands: [
      [
        ...Array.from(
          { length: target === 'deep-targets' ? Math.max(3, Math.ceil(depth / SPELLS.length)) : 2 },
          () => SPELLS,
        ).flat(),
        exampleCard('slc-thornhide-guardian'),
      ],
      [],
    ],
  });
  let state = built.state;
  if (combat) {
    const attackers = state.battlefield.filter((oid) => {
      const object = lookupObject(state.objects, oid);
      return object?.controller === 0 && object.card.id !== SOURCE.id;
    });
    state = reduce(state, {
      type: 'declareAttackers',
      player: 0,
      attackers: attackers.map((oid) => ({ oid, defender: 1 })),
    }).state;
  }
  for (let index = 0; index < depth; index += 1) {
    const action = legalActions(state).find((candidate) =>
      index === 0
        ? candidate.type === 'activateAbility'
        : candidate.type === 'castSpell' && candidate.targets.some((target) => target?.kind === 'permanent'),
    );
    if (action === undefined) throw new Error(`No fixture stack action ${String(index)}`);
    state = reduce(state, action).state;
  }
  if (depth > 0 && query.has('emblem')) {
    const entry = state.stack[0]!;
    const { sourceCard: _sourceCard, ...rest } = entry;
    const emblem = { ...rest, ability: { sourceOid: 'em-ui', index: 0 } };
    const cards = state.stack.slice(1);
    state = {
      ...state,
      emblems: [
        {
          id: 'em-ui',
          controller: 0,
          spec: {
            name: 'Trial Emblem of the Distant Watch',
            grantsManaAbility: {
              filter: { cardTypes: ['land'], subtypes: ['Island'] },
              produces: ['U'],
              amount: 1,
            },
          },
        },
      ],
      stack: query.get('emblem') === 'top' ? [...cards, emblem] : [emblem, ...cards],
    };
  }
  return {
    seats: [humanSeat('You'), botSeat(simpleAgent('Bot'))],
    state,
    events: built.events,
    pending: pendingDecision(state),
    result: null,
    choices: [],
    decisions: 0,
    beat: null,
    committed: null,
  };
}

function Table(): ReactElement {
  const [session, setSession] = useState(initial);
  return h(PlayView, {
    session,
    viewer: 0,
    names: ['You', 'Bot'],
    autoPass: DEFAULT_AUTO_PASS,
    onAutoPass: () => undefined,
    onChoose: (choice: Choice): void => {
      setSession((current) => {
        if (current.state.emblems.length > 0) {
          const state = { ...current.state, stack: current.state.stack.slice(0, -1) };
          return { ...current, state, pending: pendingDecision(state) };
        }
        return choose(current, choice, { autoPass: DEFAULT_AUTO_PASS, watchBeats: new Set() });
      });
    },
  });
}

mount(
  'root',
  h(Shell, { mode: 'play', sub: 'constructed', onSelectMode: () => undefined, children: h(Table) }),
);
