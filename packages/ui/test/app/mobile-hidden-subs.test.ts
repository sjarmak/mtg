// @vitest-environment jsdom
import { createElement as h } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { EXAMPLE_CARDS } from '@mtg/dsl';
import { hashSource } from '../../src/app/router';
import { LabApp, isMobileNativeApp, resolveMobileHiddenSubs } from '../../src/dev/LabApp';

function setNavigator(userAgent: string, maxTouchPoints = 0): void {
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { userAgent, maxTouchPoints },
  });
}

function setTauri(present: boolean): void {
  const host = globalThis as { __TAURI__?: unknown };
  if (present) {
    host.__TAURI__ = {};
  } else {
    delete host.__TAURI__;
  }
}

const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
const originalTauri = (globalThis as { __TAURI__?: unknown }).__TAURI__;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  if (originalDescriptor !== undefined) {
    Object.defineProperty(globalThis, 'navigator', originalDescriptor);
  }
  setTauri(originalTauri !== undefined);
  hashSource()!.location.hash = '';
});

it('detects mobile native (iOS, iPadOS touch Macintosh, Android) without flagging macOS desktop', () => {
  setTauri(false);
  expect(isMobileNativeApp({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' })).toBe(
    false,
  );

  setTauri(true);
  expect(
    isMobileNativeApp({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15',
      maxTouchPoints: 0,
    }),
  ).toBe(false);
  expect(isMobileNativeApp({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' })).toBe(
    true,
  );
  expect(
    isMobileNativeApp({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15',
      maxTouchPoints: 5,
    }),
  ).toBe(true);
  expect(isMobileNativeApp({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8)' })).toBe(true);
  expect(resolveMobileHiddenSubs(undefined, false)).toBeUndefined();
  expect(resolveMobileHiddenSubs(['commander'], true)).toEqual(['commander', 'sets']);
});

it('hides Customize -> Sets on iOS native and redirects #/customize/sets cleanly to Decks', async () => {
  setTauri(true);
  setNavigator('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5);
  hashSource()!.location.hash = '#/customize/sets';
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404 }));

  render(h(LabApp, { cards: EXAMPLE_CARDS, nativeOnly: true }));

  await waitFor(() => expect(hashSource()!.location.hash).toBe('#/customize/decks'));
  expect(screen.queryByRole('link', { name: 'Sets' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Decks' })).toBeTruthy();
  expect(screen.queryByRole('heading', { name: 'Design a set' })).toBeNull();
});

it('keeps Customize -> Sets available on desktop native builds', async () => {
  setTauri(true);
  setNavigator('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15', 0);
  hashSource()!.location.hash = '#/customize/sets';
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404 }));

  render(h(LabApp, { cards: EXAMPLE_CARDS, nativeOnly: true }));

  await waitFor(() => expect(screen.getByRole('link', { name: 'Sets' })).toBeTruthy());
  expect(hashSource()!.location.hash).toBe('#/customize/sets');
});
