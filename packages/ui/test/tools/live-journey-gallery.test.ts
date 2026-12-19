// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { PAGED_GALLERY_READY, PRINTED_GALLERY_READY } from '../../tools/live-journey-gallery';

function readiness(html: string, expression = PRINTED_GALLERY_READY): unknown {
  const document = (globalThis as unknown as { document: { body: { innerHTML: string } } }).document;
  document.body.innerHTML = html;
  try {
    return Function(`return ${expression}`)();
  } finally {
    document.body.innerHTML = '';
  }
}

describe('printed gallery readiness', () => {
  it.each(['20342 of 20342 shown', '0 of 20342 shown'])(
    'finds %s after an unrelated Shell status',
    (count) => {
      expect(
        readiness(
          `<p role="status">Selected: Momir Basic</p><input aria-label="Search cards"><p role="status">${count}</p>`,
        ),
      ).toBe(count);
    },
  );

  it.each([
    '',
    '<p role="status">Selected: Momir Basic</p><input aria-label="Search cards">',
    '<p role="status">20342 of 20342 shown</p>',
    '<p role="status">Loading 20342 of 20342 shown</p><input aria-label="Search cards">',
  ])('waits while the gallery is not ready: %s', (html) => {
    expect(readiness(html)).toBeNull();
  });

  it.each([
    ['2 of 2 shown', '<div data-physical-id="a"></div><div data-physical-id="b"></div>', null],
    ['10 of 10 shown', '', null],
    ['10 of 10 shown', '<div data-physical-id="a"></div>', '10 of 10 shown'],
  ])('waits for a partial page: %s', (count, cards, expected) => {
    expect(
      readiness(
        `<span role="status">Selected: Momir Basic</span><input aria-label="Search cards"><p role="status">${count}</p>${cards}`,
        PAGED_GALLERY_READY,
      ),
    ).toBe(expected);
  });
});
