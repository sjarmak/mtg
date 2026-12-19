/**
 * Live LabApp entry for Customize > Decks pool-scope and tap-timing tests (#538, #537).
 *
 * Stages three sets matching the real multi-set scale:
 * - m11 (249 cards with inline art) — selected by default
 * - rtr (1,662 cards with inline art)
 * - npf (4,868 promotion-pool cards with no art manifest)
 * Total across all staged sets = 6,779 cards.
 *
 * Pass `?single=1` to stage only m11 (249 cards) for single-set timing comparison.
 */
import { createElement } from 'react';
import { parseCard } from '@mtg/dsl';
import setJson from '../../../setgen/fixtures/sets/tideglass-reach.set.json';
import { LabApp } from '../../src/dev/LabApp';
import { mount } from '../../src/mount';

const SVG_ART = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="180"><rect width="240" height="180" fill="#2b5b84"/></svg>',
)}`;

const templates = (setJson as { readonly cards: readonly Record<string, unknown>[] }).cards.filter(
  (card) =>
    !(card['kind'] === 'land' && Array.isArray(card['supertypes']) && card['supertypes'].includes('basic')),
);

function buildSet(code: string, name: string, count: number, withArt: boolean) {
  const cards: Record<string, unknown>[] = [];
  const art: Record<string, readonly { readonly href: string; readonly alt: string }[]> = {};
  for (let index = 0; index < count; index += 1) {
    const template = templates[index % templates.length]!;
    const id = `${code.toLowerCase()}-${String(index + 1)}`;
    const baseName = String(template['name']);
    const cardName = `${baseName} ${code.toLowerCase()}-${String(index + 1)}`;
    const oracleText =
      typeof template['oracleText'] === 'string'
        ? template['oracleText'].replaceAll(baseName, cardName)
        : template['oracleText'];
    cards.push({
      ...template,
      id,
      name: cardName,
      ...(oracleText === undefined ? {} : { oracleText }),
      set: { code, collectorNumber: index + 1 },
    });
    if (withArt) {
      art[id] = [{ href: SVG_ART, alt: `${cardName} illustration` }];
    }
  }
  return {
    doc: { set: { ...setJson.set, code, name, origin: 'official' as const }, cards },
    manifest: withArt ? { formatVersion: 2, art } : null,
  };
}

const hostLocation = (globalThis as unknown as { readonly location?: { readonly search?: string } }).location;
const params = new URLSearchParams(typeof hostLocation?.search === 'string' ? hostLocation.search : '');
const singleOnly = params.get('single') === '1';

const m11 = buildSet('M11', 'Magic 2011', 249, true);
const rtr = singleOnly ? null : buildSet('RTR', 'Return to Ravnica', 1662, true);
const npf = singleOnly ? null : buildSet('NPF', 'native promotion pool', 4868, false);

const index = {
  formatVersion: 4,
  selected: 'm11',
  sets: singleOnly
    ? [
        {
          stem: 'm11',
          name: 'Magic 2011',
          code: 'M11',
          what: 'pool-scope test fixture',
          cardCount: 249,
          reduced: true,
          origin: 'official',
          setUrl: 'sets/m11/set.json',
          artUrl: 'sets/m11/art.json',
        },
      ]
    : [
        {
          stem: 'm11',
          name: 'Magic 2011',
          code: 'M11',
          what: 'pool-scope test fixture',
          cardCount: 249,
          reduced: true,
          origin: 'official',
          setUrl: 'sets/m11/set.json',
          artUrl: 'sets/m11/art.json',
        },
        {
          stem: 'rtr',
          name: 'Return to Ravnica',
          code: 'RTR',
          what: 'pool-scope test fixture',
          cardCount: 1662,
          reduced: true,
          origin: 'official',
          setUrl: 'sets/rtr/set.json',
          artUrl: 'sets/rtr/art.json',
        },
        {
          stem: 'npf',
          name: 'native promotion pool',
          code: 'NPF',
          what: 'pool-scope test fixture',
          cardCount: 4868,
          reduced: true,
          origin: 'official',
          setUrl: 'sets/npf/set.json',
        },
      ],
};

const routes: Readonly<Record<string, unknown>> = {
  'sets/index.json': index,
  'sets/m11/set.json': m11.doc,
  'sets/m11/art.json': m11.manifest,
  ...(rtr === null ? {} : { 'sets/rtr/set.json': rtr.doc, 'sets/rtr/art.json': rtr.manifest }),
  ...(npf === null ? {} : { 'sets/npf/set.json': npf.doc }),
};

const fetchedUrls: string[] = [];
(globalThis as { __fetchedUrls?: string[] }).__fetchedUrls = fetchedUrls;

const nativeFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = ((input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  fetchedUrls.push(url);
  if (url in routes) {
    const payload = routes[url];
    return Promise.resolve({
      ok: true,
      status: 200,
      headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? 'application/json' : null) },
      json: () => Promise.resolve(payload),
      text: () => Promise.resolve(JSON.stringify(payload)),
    } as unknown as Response);
  }
  if (url.startsWith('/deck-api/') || url.startsWith('/api/')) {
    return Promise.resolve({
      ok: false,
      status: 404,
      headers: { get: () => null },
      json: () => Promise.resolve(null),
      text: () => Promise.resolve(''),
    } as unknown as Response);
  }
  return nativeFetch(input, init);
}) as typeof globalThis.fetch;

mount(
  'root',
  createElement(LabApp, {
    cards: m11.doc.cards.slice(0, 10).map((card) => parseCard(card)),
    setIndexUrl: 'sets/index.json',
    title: 'MTG Lab',
  }),
);
