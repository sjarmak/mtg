// @vitest-environment jsdom
import { createElement as h } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { LEGACY_CUBE_FORMAT } from '../../src/routes/legacy-cube/model';
import { SOURCE_CHOICE_LABEL, SourceChoice } from '../../src/routes/play/SourceChoice';
import type { PlaySource } from '../../src/routes/play/sources';

const sources: readonly PlaySource[] = [
  { kind: 'kernel', stem: 'xmp', name: 'the flagship set', origin: 'custom' },
  { kind: 'printed', stem: 'printed:akh-hou', name: 'Amonkhet / Hour of Devastation' },
  { kind: 'cube', stem: LEGACY_CUBE_FORMAT, name: 'MTGO Legacy Cube' },
];

function attr(node: unknown, name: string): string | null {
  return (node as { getAttribute(name: string): string | null }).getAttribute(name);
}

function text(node: unknown): string | null {
  return (node as { textContent: string | null }).textContent;
}

afterEach(cleanup);

it('offers every source in Custom, DSL, and Forge groups with native selected state, not pills', () => {
  render(h(SourceChoice, { sources, selected: 'printed:akh-hou', onSource: vi.fn() }));
  const picker = screen.getByRole('combobox', { name: SOURCE_CHOICE_LABEL });
  expect((picker as unknown as { value: string }).value).toBe('printed:akh-hou');
  expect(within(screen.getByRole('group', { name: 'Custom' })).getAllByRole('option')).toHaveLength(1);
  expect(within(screen.getByRole('group', { name: /^Forge$/ })).getAllByRole('option')).toHaveLength(2);
  expect(screen.queryByRole('button')).toBeNull();
});

it('keeps the single-source and empty-section behavior', () => {
  const { container, rerender } = render(
    h(SourceChoice, { sources: sources.slice(0, 1), selected: 'xmp', onSource: vi.fn() }),
  );
  expect(text(container)).toBe('');
  rerender(h(SourceChoice, { sources: [], selected: null, onSource: vi.fn() }));
  expect(text(container)).toBe('');
});

it('searches case-insensitively without changing selection and returns the chosen stem', () => {
  const onSource = vi.fn();
  const { rerender } = render(h(SourceChoice, { sources, selected: 'xmp', onSource }));
  const search = screen.getByRole('combobox', { name: 'Search formats' });
  fireEvent.change(search, { target: { value: '  LEGACY  ' } });
  expect(screen.queryByRole('option', { name: 'the flagship set (DSL)' })).toBeNull();
  expect(text(screen.getByRole('status'))).toContain('Selected: the flagship set (DSL)');
  expect(onSource).not.toHaveBeenCalled();
  fireEvent.click(
    within(screen.getByRole('listbox')).getByRole('option', { name: 'MTGO Legacy Cube (Forge)' }),
  );
  expect(onSource).toHaveBeenCalledExactlyOnceWith(LEGACY_CUBE_FORMAT);
  rerender(h(SourceChoice, { sources, selected: LEGACY_CUBE_FORMAT, onSource }));
  fireEvent.change(search, { target: { value: '' } });
  const list = within(screen.getByRole('listbox'));
  expect(list.getByRole('option', { name: 'MTGO Legacy Cube (Forge)', selected: true })).toBeTruthy();
  expect(list.getAllByRole('option')).toHaveLength(3);
});

it('announces an empty search and restores all options on clear without changing format', () => {
  const onSource = vi.fn();
  render(h(SourceChoice, { sources, selected: 'printed:akh-hou', onSource }));
  const search = screen.getByRole('combobox', { name: 'Search formats' });
  fireEvent.change(search, { target: { value: 'no such format' } });
  expect(attr(screen.getByRole('combobox', { name: SOURCE_CHOICE_LABEL }), 'disabled')).not.toBeNull();
  expect(within(screen.getByRole('listbox')).getByText('No matching formats')).toBeTruthy();
  expect(text(screen.getByRole('status'))).toContain('0 matching formats');
  expect(onSource).not.toHaveBeenCalled();
  fireEvent.change(search, { target: { value: '' } });
  expect(
    within(screen.getByRole('listbox')).getByRole('option', {
      name: 'Amonkhet / Hour of Devastation (Forge)',
      selected: true,
    }),
  ).toBeTruthy();
});

it('retains and explains unavailable formats without letting search select one', () => {
  const onSource = vi.fn();
  render(
    h(SourceChoice, {
      sources: [
        {
          kind: 'printed',
          stem: 'printed:no-draft',
          name: 'Unavailable format',
          unavailableReason: 'Draft is not available.',
        },
      ],
      selected: null,
      onSource,
    }),
  );
  const option = screen.getByRole('option', { name: /Unavailable format \(Forge\)/u });
  expect(attr(option, 'disabled')).not.toBeNull();
  fireEvent.change(screen.getByRole('combobox', { name: SOURCE_CHOICE_LABEL }), {
    target: { value: 'printed:no-draft' },
  });
  expect(onSource).not.toHaveBeenCalled();
});

it('opens grouped suggestions immediately, navigates enabled matches and commits only an explicit choice', () => {
  const onSource = vi.fn();
  render(
    h(SourceChoice, {
      sources: [
        sources[0]!,
        {
          kind: 'printed',
          stem: 'printed:closed',
          name: 'Unavailable format',
          unavailableReason: 'Draft is unavailable.',
        },
        sources[1]!,
        sources[2]!,
      ],
      selected: 'xmp',
      onSource,
    }),
  );
  const input = screen.getByRole('combobox', { name: 'Search formats' });
  fireEvent.focus(input);
  expect(attr(input, 'aria-expanded')).toBe('true');
  const list = screen.getByRole('listbox');
  expect(attr(input, 'aria-controls')).toBe(attr(list, 'id'));
  expect(within(list).getByRole('group', { name: 'Custom' })).toBeTruthy();
  expect(within(list).getByRole('group', { name: /^Forge$/ })).toBeTruthy();
  fireEvent.click(within(list).getByRole('option', { name: /Unavailable format \(Forge\)/u }));
  expect(onSource).not.toHaveBeenCalled();
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(onSource).not.toHaveBeenCalled();
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  const match = within(list).getByRole('option', { name: 'Amonkhet / Hour of Devastation (Forge)' });
  expect(attr(input, 'aria-activedescendant')).toBe(attr(match, 'id'));
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(onSource).toHaveBeenCalledExactlyOnceWith('printed:akh-hou');
  expect(screen.queryByRole('listbox')).toBeNull();
});

it('dismisses an uncommitted query on Escape or outside focus and clears without selecting', () => {
  const onSource = vi.fn();
  render(h(SourceChoice, { sources, selected: 'xmp', onSource }));
  const input = screen.getByRole('combobox', { name: 'Search formats' });
  fireEvent.change(input, { target: { value: 'legacy' } });
  fireEvent.keyDown(input, { key: 'ArrowUp' });
  fireEvent.keyDown(input, { key: 'Escape' });
  expect(attr(input, 'aria-expanded')).toBe('false');
  expect(attr(input, 'aria-activedescendant')).toBeNull();
  expect((input as unknown as { value: string }).value).toBe('the flagship set (DSL)');
  expect(onSource).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: 'none found' } });
  fireEvent.click(screen.getByRole('button', { name: 'Clear format search' }));
  expect(within(screen.getByRole('listbox')).getAllByRole('option')).toHaveLength(3);
  fireEvent.blur(input, { relatedTarget: null });
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(onSource).not.toHaveBeenCalled();
});

it('distinguishes official DSL and Forge entries sharing a set name and lets players filter by engine', () => {
  const onSource = vi.fn();
  const collided: readonly PlaySource[] = [
    sources[0]!,
    { kind: 'kernel', stem: 'm11', name: 'Magic 2011', origin: 'official' },
    { kind: 'printed', stem: 'printed:rtr', name: 'Return to Ravnica', nativeEngine: true },
    { kind: 'printed', stem: 'printed:m11', name: 'Magic 2011' },
    sources[1]!,
  ];
  render(h(SourceChoice, { sources: collided, selected: 'm11', onSource }));
  const custom = within(screen.getByRole('group', { name: 'Custom' }));
  const dsl = within(screen.getByRole('group', { name: 'DSL' }));
  const forge = within(screen.getByRole('group', { name: /^Forge$/ }));
  expect(custom.getByRole('option', { name: 'the flagship set (DSL)' })).toBeTruthy();
  expect(dsl.getByRole('option', { name: 'Magic 2011 (DSL)' })).toBeTruthy();
  expect(dsl.getByRole('option', { name: 'Return to Ravnica (DSL)' })).toBeTruthy();
  expect(forge.getByRole('option', { name: 'Magic 2011 (Forge)' })).toBeTruthy();
  const input = screen.getByRole('combobox', { name: 'Search formats' });
  expect((input as unknown as { value: string }).value).toBe('Magic 2011 (DSL)');
  fireEvent.change(input, { target: { value: 'DSL' } });
  const list = within(screen.getByRole('listbox'));
  expect(list.getByRole('option', { name: 'the flagship set (DSL)' })).toBeTruthy();
  expect(list.getByRole('option', { name: 'Magic 2011 (DSL)' })).toBeTruthy();
  expect(list.queryByRole('option', { name: /Forge/u })).toBeNull();
  fireEvent.change(input, { target: { value: 'forge' } });
  expect(list.getByRole('option', { name: 'Magic 2011 (Forge)' })).toBeTruthy();
  expect(list.queryByRole('option', { name: /DSL/u })).toBeNull();
  fireEvent.click(list.getByRole('option', { name: 'Magic 2011 (Forge)' }));
  expect(onSource).toHaveBeenCalledExactlyOnceWith('printed:m11');
});

it('omits (DSL) and Forge labels when only native sources are present', () => {
  const onSource = vi.fn();
  const nativeOnly: readonly PlaySource[] = [
    sources[0]!,
    { kind: 'kernel', stem: 'isd', name: 'Innistrad', origin: 'official' },
    { kind: 'printed', stem: 'printed:rtr', name: 'Return to Ravnica', nativeEngine: true },
  ];
  render(h(SourceChoice, { sources: nativeOnly, selected: 'isd', onSource }));
  const custom = within(screen.getByRole('group', { name: 'Custom' }));
  const official = within(screen.getByRole('group', { name: 'Official' }));
  expect(custom.getByRole('option', { name: 'the flagship set' })).toBeTruthy();
  expect(official.getByRole('option', { name: 'Innistrad' })).toBeTruthy();
  expect(official.getByRole('option', { name: 'Return to Ravnica' })).toBeTruthy();
  expect(screen.queryByText(/\(DSL\)/u)).toBeNull();
  expect(screen.queryByRole('group', { name: /^DSL$/ })).toBeNull();
  expect(screen.queryByRole('group', { name: /^Forge$/ })).toBeNull();
  const input = screen.getByRole('combobox', { name: 'Search formats' });
  expect((input as unknown as { value: string }).value).toBe('Innistrad');
});

function query(node: unknown, selector: string): HTMLElement | null {
  return (node as { querySelector(sel: string): HTMLElement | null }).querySelector(selector);
}

it('opens the format sheet from the dropdown arrow without focusing the text input and closes via Done or backdrop', () => {
  const onSource = vi.fn();
  const nativeOnly: readonly PlaySource[] = [
    sources[0]!,
    { kind: 'kernel', stem: 'isd', name: 'Innistrad', origin: 'official' },
  ];
  const { container } = render(h(SourceChoice, { sources: nativeOnly, selected: 'isd', onSource }));
  const input = screen.getByRole('combobox', { name: 'Search formats' });
  const hit = query(container, '.mtg-sheet-select__hit');
  expect(hit).toBeTruthy();
  fireEvent.click(hit!);
  const active = (globalThis as unknown as { document?: { activeElement?: unknown } }).document
    ?.activeElement;
  expect(active).not.toBe(input);
  const listbox = screen.getByRole('listbox', { name: 'Matching formats' });
  expect(within(listbox).getByRole('option', { name: 'the flagship set' })).toBeTruthy();
  expect(within(listbox).getByRole('option', { name: 'Innistrad' })).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  expect(screen.queryByRole('listbox')).toBeNull();

  fireEvent.click(hit!);
  expect(screen.getByRole('listbox', { name: 'Matching formats' })).toBeTruthy();
  const backdrop = query(container, '.mtg-format-select__backdrop');
  expect(backdrop).toBeTruthy();
  fireEvent.click(backdrop!);
  expect(screen.queryByRole('listbox')).toBeNull();
});

it('keeps selection working when iOS touch blurs the combobox input before option click', () => {
  const onSource = vi.fn();
  const nativeOnly: readonly PlaySource[] = [
    sources[0]!,
    { kind: 'kernel', stem: 'isd', name: 'Innistrad', origin: 'official' },
  ];
  render(h(SourceChoice, { sources: nativeOnly, selected: 'xmp', onSource }));
  const input = screen.getByRole('combobox', { name: 'Search formats' });
  fireEvent.focus(input);
  const option = within(screen.getByRole('listbox')).getByRole('option', { name: 'Innistrad' });
  fireEvent.pointerDown(option);
  fireEvent.blur(input, { relatedTarget: null });
  expect(screen.queryByRole('listbox')).toBeTruthy();
  fireEvent.click(option);
  expect(onSource).toHaveBeenCalledExactlyOnceWith('isd');
  expect(screen.queryByRole('listbox')).toBeNull();
});
