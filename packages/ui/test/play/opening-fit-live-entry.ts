import { createElement as h } from 'react';
import { EXAMPLE_CARDS } from '@mtg/dsl';
import { createSession, DEFAULT_AUTO_PASS } from '@mtg/kernel';
import type { BeatKind } from '@mtg/kernel';
import { Shell } from '../../src/app/Shell';
import { mount } from '../../src/mount';
import { writeStored } from '../../src/routes/deck/local-store';
import { dealMirrorGame } from '../../src/routes/play/deal';
import { LiveGame } from '../../src/routes/play/LiveGame';

writeStored('mtg.play.ask-column', 'open');

const game = dealMirrorGame(EXAMPLE_CARDS, { youName: 'You', opponentName: 'Bot' });
const { seats: _seats, ...session } = createSession(game.config.setup, game.config.seats, {
  autoPass: DEFAULT_AUTO_PASS,
});

mount(
  'root',
  h(Shell, {
    mode: 'play',
    sub: 'constructed',
    onSelectMode: () => undefined,
    children: h(
      'div',
      { className: 'mtg-play-route' },
      h(LiveGame, {
        config: game.config,
        report: null,
        checkpoint: {
          key: 'opening-fit',
          saved: {
            session,
            viewer: 0,
            rolled: true,
            strong: false,
            autoPass: DEFAULT_AUTO_PASS,
            watchBeats: new Set<BeatKind>(),
          },
        },
      }),
    ),
  }),
);
