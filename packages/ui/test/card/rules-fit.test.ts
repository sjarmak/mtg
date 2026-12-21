// @vitest-environment jsdom
/**
 * `useRulesFit` schedules layout-mutating style writes on the next animation
 * frame instead of running them synchronously inside `ResizeObserver`.
 */
import { createElement as h } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { useRulesFit } from '../../src/card/rules-fit';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type ObserverCallback = (
  entries: readonly {
    readonly target: unknown;
    readonly contentRect: { readonly width: number; readonly height: number };
  }[],
) => void;

function Probe({ text, size }: { readonly text: string; readonly size: 'full' | 'board' }) {
  const fitRef = useRulesFit(text, size);
  return h('div', { ref: fitRef, 'data-testid': 'box' }, text);
}

describe('useRulesFit ResizeObserver scheduling', () => {
  it('coalesces ResizeObserver notifications into requestAnimationFrame without synchronous style writes', () => {
    const callbacks: ObserverCallback[] = [];
    const rafQueue: (() => void)[] = [];

    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: ObserverCallback) {
          callbacks.push(cb);
        }
        observe(): void {}
        unobserve(): void {}
      },
    );
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.stubGlobal('getComputedStyle', () => ({
      fontSize: '13px',
      lineHeight: '18px',
      getPropertyValue: () => '3',
    }));

    render(h(Probe, { text: 'Long rules text', size: 'full' }));
    const box = screen.getByTestId('box') as unknown as {
      scrollHeight: number;
      clientHeight: number;
      style: { fontSize: string };
      getAttribute: (name: string) => string | null;
    };
    Object.defineProperty(box, 'clientHeight', { configurable: true, get: () => 40 });
    Object.defineProperty(box, 'scrollHeight', {
      configurable: true,
      get: () => {
        const size = Number.parseFloat(box.style.fontSize);
        if (!Number.isFinite(size)) return 80;
        return size <= 8 ? 36 : 80;
      },
    });

    const deliver = callbacks[0];
    expect(deliver).toBeDefined();
    // Deliver two rapid ResizeObserver notifications for the same box.
    deliver?.([{ target: box, contentRect: { width: 160, height: 40 } }]);
    deliver?.([{ target: box, contentRect: { width: 162, height: 40 } }]);

    // Synchronous ResizeObserver delivery must NOT mutate style.fontSize or data-shrunk yet,
    // and both deliveries coalesce into a single queued requestAnimationFrame.
    expect(box.style.fontSize).toBe('');
    expect(box.getAttribute('data-shrunk')).toBeNull();
    expect(rafQueue).toHaveLength(1);

    const flush = rafQueue.shift();
    flush?.();
    expect(box.getAttribute('data-shrunk')).toBe('true');
    expect(Number.parseFloat(box.style.fontSize)).toBeLessThanOrEqual(8);
  });
});
