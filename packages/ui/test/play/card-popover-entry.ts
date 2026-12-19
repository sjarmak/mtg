import { createElement as h } from 'react';
import { exampleCard } from '@mtg/dsl';
import type { Decision, GameSession, ObjectId, PlayerId } from '@mtg/kernel';
import { botSeat, DEFAULT_AUTO_PASS, humanSeat, scenario, simpleAgent } from '@mtg/kernel';
import { Shell } from '../../src/app/Shell';
import { mount } from '../../src/mount';
import { PlayView } from '../../src/routes/play/PlayView';
import { CardPopover, inlineCastControls } from '../../src/routes/play/cast-panel';
import { pickerPanel } from '../../src/routes/play/picker';

const RAIDER = exampleCard('slc-emberflow-raider');
const GUARDIAN = exampleCard('slc-thornhide-guardian');
const PLAINS = exampleCard('slc-plains');
const ISLAND = exampleCard('slc-island');

const search = (globalThis as { readonly location?: { readonly search?: string } }).location?.search ?? '';
const params = new URLSearchParams(search);
const mode = params.get('mode') ?? 'mulligan';
const edge = params.get('edge') ?? 'right';

function mulliganSession(): GameSession {
  const state = scenario({
    seed: 'ui/card-popover-mulligan',
    hands: [[PLAINS, ISLAND, PLAINS, RAIDER, GUARDIAN, RAIDER], []],
    step: 'precombatMain',
    active: 0,
  }).state;
  const hand = state.players[0].hand as readonly ObjectId[];
  const decision: Decision = {
    kind: 'mulligan',
    player: 0 as PlayerId,
    mulligans: 1,
    count: 1,
    hand,
    complete: true,
    options: [
      ...hand.map((oid) => ({ type: 'keepHand' as const, player: 0 as PlayerId, bottom: [oid] })),
      { type: 'mulligan' as const, player: 0 as PlayerId },
    ],
  };
  return {
    seats: [humanSeat('You'), botSeat(simpleAgent('Bot'))],
    state,
    events: [],
    result: null,
    pending: decision,
    choices: [],
    decisions: 0,
    beat: null,
    committed: null,
  };
}

function edgeFixture(kind: 'activate' | 'cast', side: string) {
  const anchorStyle =
    side === 'left'
      ? { position: 'fixed' as const, left: '62px', top: '80px', width: '60px', height: '84px' }
      : { position: 'fixed' as const, right: '62px', top: '80px', width: '60px', height: '84px' };
  const content =
    kind === 'activate'
      ? pickerPanel(
          'Evolving Wilds',
          [
            {
              index: 0,
              label:
                'Activate {T}, Sacrifice this land: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.',
              detail: 'Evolving Wilds',
              kind: 'other',
              oids: [],
            },
          ],
          () => undefined,
          () => undefined,
          'edge-card',
        )
      : inlineCastControls(
          'Emberflow Raider',
          () => undefined,
          () => undefined,
          () => undefined,
          undefined,
          'edge-card',
        );
  return h(Shell, {
    mode: 'play',
    onSelectMode: () => undefined,
    children: h(
      'div',
      { className: 'mtg-play', 'data-phone-play': 'true' },
      h(
        'div',
        { 'data-permanent-key': 'edge-card', style: anchorStyle },
        h(
          'button',
          { type: 'button', className: 'mtg-card', style: { width: '100%', height: '100%' } },
          'Card',
        ),
      ),
      h(CardPopover, { anchorKey: 'edge-card' }, content),
    ),
  });
}

mount(
  'root',
  mode === 'mulligan'
    ? h(Shell, {
        mode: 'play',
        onSelectMode: () => undefined,
        children: h(PlayView, {
          session: mulliganSession(),
          viewer: 0 as PlayerId,
          names: ['You', 'Bot'],
          onChoose: () => undefined,
          autoPass: DEFAULT_AUTO_PASS,
          onAutoPass: () => undefined,
          onYield: () => undefined,
          onUndo: () => undefined,
          canUndo: false,
        }),
      })
    : edgeFixture(mode === 'cast' ? 'cast' : 'activate', edge),
);
