/**
 * The page `./rules-fit.browser.test.ts` measures: faces whose rules text the
 * ladder alone clipped, each drawn on the surfaces where it clipped, mounted by
 * React so the measured fit runs the way it does in the lab.
 */
import { createElement as h } from 'react';
import type { ReactElement } from 'react';
import { parseCard } from '@mtg/dsl';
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

mount(
  'root',
  h(
    'div',
    { style: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '24px', padding: '12px' } },
    draft(214),
    draft(244),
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
  ),
);
