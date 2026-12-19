// @vitest-environment jsdom
/** Non-card replay sources stay visible without acquiring card controls. */
import { createElement as h } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { basicLand } from '@mtg/dsl';
import { StackZone, RESOLVE_LABEL } from '../../src/board/StackZone';
import { findInspected } from '../../src/routes/play/inspect';
import { boardPosition, nameOf } from '../../src/routes/play/position';
import { boardFrame } from '../../src/routes/replay/frame';
import { describeEvent, namesFor } from '../../src/routes/replay/narrate';
import { readEventLog } from '../../src/routes/replay/read-log';
import { writeEventLog } from '../../tools/record-replay';
import { EMBLEM, emblemReplay, emblemState } from './emblem-fixture';

afterEach(cleanup);

it('projects explicit emblem replay identity and preserves card inspection and Resolve', () => {
  const game = readEventLog(writeEventLog('emblem-presentation.test.ts', [emblemReplay()])).games[0]!;
  const step = game.steps[0]!;
  const names = namesFor(game, 0);
  const replay = boardFrame(game, step.state, step.active, null, names);
  const live = boardPosition(emblemState(), 0, ['Alpha', 'Beta']);
  expect(replay.stack.entries).toEqual(live.stack.entries);
  const entry = replay.stack.entries[0]!;
  expect(entry).toEqual({
    key: step.state.stack[0]!.oid,
    card: null,
    emblem: { id: EMBLEM.id, name: EMBLEM.spec.name },
    controller: 'Alpha',
    ability: true,
  });
  expect(nameOf(emblemState(), EMBLEM.id)).toBe(EMBLEM.spec.name);
  expect(names.card(EMBLEM.id)).toBe(EMBLEM.spec.name);
  expect(names.card(entry.key)).toBe(`${EMBLEM.spec.name}'s ability`);
  expect(names.target(entry.key)).toBe(`${EMBLEM.spec.name}'s ability`);
  expect(describeEvent(game.steps[1]!.events[0]!, namesFor(game, 1))).toContain(
    `${EMBLEM.spec.name}'s ability`,
  );
  expect(findInspected(replay, entry.key)).toBeNull();
  expect(findInspected(live, entry.key)).toBeNull();

  const land = basicLand('Island', 'TST', 1);
  let resolved = 0;
  render(
    h(StackZone, {
      entries: [{ key: 'card-control', card: land, controller: 'Beta' }, entry],
      onResolve: () => {
        resolved++;
      },
    }),
  );
  const rows = screen.getAllByRole('listitem');
  expect(rows).toHaveLength(2);
  expect(within(rows[0]!).getByText(EMBLEM.spec.name)).toBeTruthy();
  expect(
    (rows[0] as unknown as { getAttribute(name: string): string | null }).getAttribute('data-permanent-key'),
  ).toBeNull();
  expect(within(rows[0]!).queryByRole('button', { name: /View full card/ })).toBeNull();
  expect(screen.getAllByRole('button', { name: /View full card/ })).toHaveLength(1);
  expect(screen.getByRole('button', { name: 'View full card for Island' })).toBeTruthy();
  expect(
    findInspected(
      { ...replay, stack: { entries: [{ key: 'card-control', card: land, controller: 'Beta' }] } },
      'card-control',
    )?.card,
  ).toEqual(land);
  fireEvent.click(screen.getByRole('button', { name: RESOLVE_LABEL }));
  expect(resolved).toBe(1);
  cleanup();
  render(h(StackZone, replay.stack));
  expect(screen.getByText(EMBLEM.spec.name)).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
});
