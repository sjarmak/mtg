/**
 * The page `./rules-fit.browser.test.ts` measures: faces whose rules text the
 * ladder alone clipped, each drawn on the surfaces where it clipped, mounted by
 * React so the measured fit runs the way it does in the lab.
 */
import { createElement as h } from 'react';
import type { ReactElement } from 'react';
import { exampleCard, parseCard } from '@mtg/dsl';
import { parsePrintedCardCatalog } from '@mtg/printed-card';
import type { PrintedCardPresentation } from '@mtg/printed-card';
import c13 from '../../../data/data/commander-precons/c13-printed-catalog-v1.json';
import cmm from '../../../data/data/commander-precons/cmm-printed-catalog-v1.json';
import akh from '../../../data/data/akh-hou/akh-printed-catalog-v1.json';
import m14 from '../../../data/data/m14/m14-printed-catalog-v1.json';
import roe from '../../../data/data/roe/roe-printed-catalog-v1.json';
import aer from '../../../data/data/kld-aer/aer-printed-catalog-v1.json';
import { Card } from '../../src/card/Card';
import { PrintedCardFace } from '../../src/card/PrintedCardFace';
import { artResolver } from '../../src/lab/art-manifest';
import { mount } from '../../src/mount';

const catalogs = [c13, cmm, akh, m14, roe, aer].map((json) => parsePrintedCardCatalog(json).cards);

function printed(name: string): PrintedCardPresentation {
  const card = catalogs.flat().find((candidate) => candidate.name === name);
  if (card === undefined) throw new Error(`no committed catalog holds ${name}`);
  // A catalog row carries no presentation metadata; none of it moves the rules
  // box, and the art is left out as every browser rig leaves it out.
  return {
    ...card,
    art: {
      status: 'missing',
      source: 'scryfall',
      scryfallId: card.scryfallId,
      reason: 'no art in a browser rig',
    },
    observedNames: [card.name],
    setCode: 'FIX',
    rarity: 'rare',
  };
}

/**
 * An invented generated creature built the way the wordiest card of a generated
 * set is: a keyword, an attack trigger, and an intervening-if trigger that
 * makes a token with an activated ability. At 244px it ran 4px past its box at
 * the ladder's floor, and 41px at 214px.
 */
const generated = parseCard({
  id: 'fixture-quarry-warden',
  name: 'Quarry Warden',
  rarity: 'rare',
  set: { code: 'FIX', collectorNumber: 1 },
  colors: ['W'],
  supertypes: ['legendary'],
  subtypes: ['Human', 'Warrior'],
  keywords: ['vigilance'],
  effects: [],
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfAttacks',
      effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'targetCreatureDefendingPlayerControls' } }],
    },
    {
      kind: 'triggered',
      condition: 'selfAndThreeOthersAttack',
      interveningIf: { kind: 'selfCounterCountBelow', counter: 'charge', fewerThan: 1 },
      effects: [
        { kind: 'putCounters', counter: 'charge', count: 1, target: { kind: 'selfPermanent' } },
        {
          kind: 'createToken',
          count: 1,
          token: {
            name: 'Iron Coffer',
            colors: [],
            subtypes: ['Box'],
            keywords: [],
            abilities: [
              {
                kind: 'activated',
                cost: {
                  mana: { generic: 2, W: 0, U: 0, B: 0, R: 0, G: 0 },
                  tapSelf: true,
                  sacrificeSelf: true,
                },
                effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
              },
            ],
          },
        },
      ],
    },
  ],
  kind: 'creature',
  manaCost: { generic: 2, W: 2, U: 0, B: 0, R: 0, G: 0 },
  power: 3,
  toughness: 4,
});

/** A face that fits at its ladder size, which the fit must leave alone. */
const SHORT = printed('Shock');

const LONG = [
  printed('Echo Mage'),
  printed('Hedron-Field Purists'),
  printed('Chandra, Pyromaster'),
  printed('Vronos, Masked Inquisitor'),
  printed('Glorious End'),
  printed('Gideon of the Trials'),
];

function faces(): readonly ReactElement[] {
  return [
    h(Card, { key: 'generated', card: generated, art: null }),
    ...[SHORT, ...LONG].map((card) => h(PrintedCardFace, { key: card.physicalId, card, size: 'full' })),
  ];
}

function draft(width: number): ReactElement {
  return h(
    'main',
    { className: 'mtg-draft', 'data-surface': `draft-${String(width)}`, style: { overflowX: 'auto' } },
    h(
      'div',
      { className: 'mtg-work__scroll' },
      h(
        'div',
        {
          className: 'mtg-thumbs',
          style: {
            '--thumb-w': `${String(width)}px`,
            '--thumb-max': `${String(width)}px`,
            gridTemplateColumns: `repeat(8, ${String(width)}px)`,
          },
        },
        ...faces(),
      ),
    ),
  );
}

function wrapped(surface: string, className: string, width?: string, inner?: string): ReactElement {
  return h(
    'section',
    { 'data-surface': surface, style: { display: 'flex', flexWrap: 'wrap', gap: '12px', minWidth: 0 } },
    ...faces().map((face, index) =>
      h(
        'div',
        {
          key: String(index),
          className,
          style: { display: 'block', position: 'static', ...(width === undefined ? {} : { width }) },
        },
        inner === undefined ? face : h('div', { className: inner }, face),
      ),
    ),
  );
}

function nativeArt(width: number, height: number): { readonly src: string; readonly alt: string } {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${String(width)}" height="${String(height)}"><rect width="100%" height="100%" fill="#56858b"/><path d="M0 0h20v20H0zM${String(width - 20)} 0h20v20h-20zM0 ${String(height - 20)}h20v20H0zM${String(width - 20)} ${String(height - 20)}h20v20h-20z" fill="#e66"/><text x="50%" y="50%" text-anchor="middle" fill="white" font-size="24">${String(width)} × ${String(height)}</text></svg>`;
  return { src: `data:image/svg+xml,${encodeURIComponent(svg)}`, alt: 'Native art geometry probe' };
}

function miniature(width: number): ReactElement {
  return h(
    'div',
    {
      key: String(width),
      className: 'mtg-slot',
      'data-miniature': String(width),
      style: { width: `${String(width)}px`, height: `${String((width * 88) / 63)}px` },
    },
    h(Card, {
      card: width === 48 ? { ...generated, name: 'Quarry Warden of the Deep Shelf' } : generated,
      size: 'board',
      art: nativeArt(626, 457),
    }),
  );
}

function nativeProbe(size: 'full' | 'board' | 'art' | 'rail', width: number, height: number): ReactElement {
  if (size === 'rail') {
    return h(
      'div',
      { key: `rail-${String(width)}`, 'data-native-art': size },
      h(
        'div',
        {
          className: 'mtg-rail__body',
          style: {
            width: '269px',
            height: 'max(226px, calc(100vh - 164px))',
            padding: 0,
            scrollbarWidth: 'none',
          },
        },
        h(Card, {
          card: { ...generated, name: 'Quarry Warden of the Unbroken Mountains Beyond the Quiet Gate' },
          size: 'full',
          art: nativeArt(width, height),
        }),
      ),
    );
  }
  const faceWidth = size === 'full' ? 244 : 124;
  return h(
    'div',
    {
      key: `${size}-${String(width)}`,
      'data-native-art': size,
      className: size === 'art' ? 'mtg-lands' : '',
    },
    h(
      'div',
      {
        className: 'mtg-slot',
        'data-slot': 'play',
        style:
          size === 'art'
            ? {}
            : { width: `${String(faceWidth)}px`, height: `${String((faceWidth * 88) / 63)}px` },
      },
      h(Card, {
        card: { ...generated, name: 'Quarry Warden of the Unbroken Mountains Beyond the Quiet Gate' },
        size,
        art: nativeArt(width, height),
      }),
    ),
  );
}

function battlefieldFrames(): ReactElement {
  const cards = [
    exampleCard('slc-windrider-drake'),
    { ...generated, name: 'Quarry Warden of the Deep Shelf' },
  ];
  return h(
    'section',
    { 'data-battlefield-frames': true, style: { display: 'flex', flexWrap: 'wrap', gap: '12px' } },
    ...[false, true].flatMap((attacking) =>
      [0, 90, -90].flatMap((angle) =>
        cards.map((card) =>
          h(
            'div',
            {
              key: `${String(attacking)}-${String(angle)}-${card.id}`,
              className: attacking ? 'mtg-combat__entry' : '',
            },
            h(
              'div',
              {
                className: 'mtg-slot',
                'data-slot': 'play',
                'data-tapped': angle !== 0,
                'data-frame-angle': angle,
                style: {
                  width: `${String(angle === 0 ? (card.id === generated.id ? 36 : 88) : card.id === generated.id ? 50 : 123)}px`,
                  height: card.id === generated.id ? '50px' : '123px',
                },
              },
              h(Card, { card, size: 'board', art: nativeArt(626, 490) }),
            ),
          ),
        ),
      ),
    ),
    h('style', null, '.mtg-slot[data-frame-angle="-90"] > .mtg-card { rotate: -90deg; }'),
  );
}

/** The same executable walker with two declared origins, not two guessed set codes. */
const originWalker = parseCard({
  id: 'fixture-origin-walker',
  name: 'Warden of the Quiet Gate',
  set: { code: 'FIX', collectorNumber: 2 },
  kind: 'planeswalker',
  rarity: 'mythic',
  colors: ['W'],
  manaCost: { generic: 2, W: 1 },
  startingLoyalty: 4,
  abilities: [1, -2, -7].map((loyaltyCost) => ({
    kind: 'activated',
    cost: { mana: {} },
    loyaltyCost,
    effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
  })),
});

function originProbe(origin: 'official' | 'custom', pending: boolean): ReactElement {
  const illustration = nativeArt(627, 490);
  const resolve = artResolver(
    pending
      ? null
      : { formatVersion: 2, art: { [originWalker.id]: [{ href: illustration.src, alt: illustration.alt }] } },
    origin,
  );
  return h(
    'div',
    { 'data-origin-probe': `${origin}-${String(pending)}` },
    h(Card, { card: originWalker, art: resolve(originWalker) }),
  );
}

mount(
  'root',
  h(
    'div',
    { style: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '24px', padding: '12px' } },
    draft(214),
    draft(244),
    wrapped('narrow', 'mtg-thumbs', '119px'),
    // The Cards gallery under the shell's own scope, so a phone gets the
    // one-column gallery `../../src/styles/cards-mobile.ts` draws there.
    h(
      'div',
      { 'data-mtg-mode': 'cards', 'data-mtg-sub': 'gallery' },
      h(
        'main',
        { className: 'mtg-gallery', 'data-surface': 'gallery' },
        ...faces().map((face, index) => h('div', { key: String(index) }, face)),
      ),
    ),
    wrapped('rail', 'mtg-rail', '17rem', 'mtg-rail__body'),
    wrapped('zoom', 'mtg-zoom'),
    wrapped('viewer', 'mtg-cardpeek'),
    h('section', { style: { display: 'flex', gap: '12px' } }, ...[48, 88, 124].map(miniature)),
    battlefieldFrames(),
    h(
      'section',
      { className: 'mtg-shell', 'data-mtg-mode': 'play', 'data-hand-rules-probe': true },
      ...[exampleCard('slc-plains'), { ...generated, name: 'Quarry Warden of the Deep Shelf' }].map((card) =>
        h(
          'div',
          {
            key: card.id,
            className: 'mtg-slot',
            'data-slot': 'hand',
            style: { width: '124px', height: 'auto', aspectRatio: '63 / 88' },
          },
          h(Card, { card, size: 'board', art: nativeArt(626, 457) }),
        ),
      ),
    ),
    h(
      'section',
      { style: { display: 'flex', gap: '12px' } },
      originProbe('official', false),
      originProbe('official', true),
      originProbe('custom', false),
    ),
    h(
      'section',
      { style: { display: 'flex', flexWrap: 'wrap', gap: '12px' } },
      ...(['full', 'board', 'art', 'rail'] as const).flatMap((size) =>
        (
          [
            [1536, 1024],
            [626, 457],
            [800, 400],
          ] as const
        ).map(([width, height]) => nativeProbe(size, width, height)),
      ),
    ),
  ),
);
