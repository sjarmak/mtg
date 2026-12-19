/** Strict identity checks for explicit non-card replay source metadata. */
import { describe, expect, it } from 'vitest';
import { readEventLog } from '../../src/routes/replay/read-log';
import { writeEventLog } from '../../tools/record-replay';
import { EMBLEM, emblemReplay } from './emblem-fixture';

function textOf(mutate: (recorded: ReturnType<typeof emblemReplay>) => void = () => {}) {
  const recorded = structuredClone(emblemReplay());
  mutate(recorded);
  return writeEventLog('emblem.test.ts', [recorded]);
}

describe('explicit emblem replay sources', () => {
  it('reads a non-card ability without adding a card-backed object', () => {
    const game = readEventLog(textOf()).games[0]!;
    expect(game.objects.has(EMBLEM.id)).toBe(false);
    expect(game.steps[0]!.state.stack[0]!.sourceEmblem).toEqual({
      id: EMBLEM.id,
      name: EMBLEM.spec.name,
      controller: 0,
    });
  });

  it('does not admit an unknown source without explicit emblem metadata', () => {
    expect(() =>
      readEventLog(
        textOf((recorded) => {
          delete recorded.steps[0]!.state!.stack[0]!.sourceEmblem;
        }),
      ),
    ).toThrow(/unknown object em-ui/);
  });

  it.each(['hand', 'graveyard', 'exile', 'battlefield', 'attachment'] as const)(
    'rejects an emblem in card zone %s',
    (zone) => {
      const text = textOf((recorded) => {
        const state = recorded.steps[0]!.state!;
        if (zone === 'hand' || zone === 'graveyard') state.seats[0][zone].push(EMBLEM.id);
        else if (zone === 'exile') state.exile.push(EMBLEM.id);
        else if (zone === 'battlefield') state.battlefield[0]!.oid = EMBLEM.id;
        else state.battlefield[0]!.attachedTo = EMBLEM.id;
      });
      expect(() => readEventLog(text)).toThrow(/unknown object em-ui/);
    },
  );

  it.each([
    { source: null },
    { card: 'missing-card' },
    { oid: EMBLEM.id },
    { controller: 1 },
    { copiedFrom: 'copy-source' },
    { abilityIndex: undefined },
    { castingCost: 'mana' },
    { sourceEmblem: { id: EMBLEM.id, name: '', controller: 0 } },
    { sourceEmblem: { id: EMBLEM.id, name: EMBLEM.spec.name, controller: 0, card: {} } },
  ])('rejects inconsistent emblem identity %j', (patch) => {
    expect(() =>
      readEventLog(textOf((recorded) => Object.assign(recorded.steps[0]!.state!.stack[0]!, patch))),
    ).toThrow(/invalid step|emblem/);
  });

  it('rejects an emblem/card identity collision', () => {
    expect(() =>
      readEventLog(
        textOf((recorded) => {
          recorded.game.objects[EMBLEM.id] = Object.values(recorded.game.objects)[0]!;
        }),
      ),
    ).toThrow(/emblem/);
  });

  it('rejects card presentation metadata on an emblem', () => {
    expect(() =>
      readEventLog(
        textOf((recorded) => {
          recorded.steps[0]!.state!.stack[0]!.sourceCard = Object.values(recorded.game.cards)[0]!;
        }),
      ),
    ).toThrow(/invalid step|emblem/);
  });

  it('rejects explicit emblem sources in pre-/10 logs', () => {
    expect(() => readEventLog(textOf().replace('event-log/10', 'event-log/9'))).toThrow(
      /cannot contain \/10 emblem/,
    );
  });
});
