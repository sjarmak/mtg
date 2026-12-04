// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { ObjectId } from '@mtg/kernel';
import { useEnumeratedSelection } from '../../src/routes/play/selection';
import type { EnumeratedSelection } from '../../src/routes/play/selection';
import type { PlayChoice } from '../../src/routes/play/prompt';

afterEach(cleanup);

function choice(index: number, oid: ObjectId): PlayChoice {
  return { index, label: 'Play', detail: null, kind: 'other', oids: [oid] };
}

function hook(byObject: ReadonlyMap<string, readonly PlayChoice[]>): {
  readonly result: { readonly current: EnumeratedSelection };
  readonly onChoose: ReturnType<typeof vi.fn>;
} {
  const onChoose = vi.fn();
  const rendered = renderHook(() => useEnumeratedSelection({ decisions: 0, byObject, onChoose }));
  return { result: rendered.result, onChoose };
}

describe('a single-choice card', () => {
  it('plays on the first tap without opening a picker', () => {
    const byObject = new Map([['o0', [choice(0, 'o0')]]]);
    const { result, onChoose } = hook(byObject);

    act(() => result.current.select('o0'));
    expect(onChoose).toHaveBeenCalledWith(0);
    expect(result.current.openKey).toBeNull();
  });

  it('does not submit a second move when activation follows the tap', () => {
    const byObject = new Map([['o0', [choice(0, 'o0')]]]);
    const { result, onChoose } = hook(byObject);

    act(() => result.current.select('o0'));
    act(() => result.current.activate('o0'));
    expect(onChoose.mock.calls).toEqual([[0]]);
  });
});

describe('a card with several choices', () => {
  it('opens a menu on the first tap and closes it on the second, neither committing', () => {
    const byObject = new Map([['o0', [choice(0, 'o0'), choice(1, 'o0')]]]);
    const { result, onChoose } = hook(byObject);

    act(() => result.current.select('o0'));
    expect(onChoose).not.toHaveBeenCalled();
    expect(result.current.openKey).toBe('o0');

    act(() => result.current.select('o0'));
    expect(onChoose).not.toHaveBeenCalled();
    expect(result.current.openKey).toBeNull();
  });
});
