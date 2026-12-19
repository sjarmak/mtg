import { createElement } from 'react';
import { parseCard } from '@mtg/dsl';
import type { PreconFile } from '@mtg/deckbuild';
import setJson from '../../../setgen/fixtures/sets/tideglass-reach.set.json';
import { LabApp } from '../../src/dev/LabApp';
import { mount } from '../../src/mount';

const cards = setJson.cards.map((card) => parseCard(card));
const spells = cards.filter((card) => card.kind !== 'land').slice(0, 12);
const precons: PreconFile = {
  formatVersion: 1,
  setCode: setJson.set.code,
  decks: ['Reef patrol', 'Storm watch', 'Deep current'].map((name, index) => ({
    id: `journey-${String(index)}`,
    name,
    plan: 'Build a board, answer threats, and attack.',
    payoff: spells[0]!.id,
    spells: spells.map((card) => ({ id: card.id, count: 3 })),
    basics: { W: 12, U: 12 },
    deckSize: 60,
  })),
};
const documentUrl = (value: unknown): string =>
  `data:application/json,${encodeURIComponent(JSON.stringify(value))}`;
const second = {
  ...setJson,
  set: { ...setJson.set, code: 'REF', name: 'Reef reflection' },
  cards: setJson.cards.map((card) => ({
    ...card,
    id: `reflection-${card.id}`,
    set: { ...card.set, code: 'REF' },
  })),
};
const index = {
  formatVersion: 4,
  selected: 'tideglass',
  sets: [setJson, second].map((set, at) => ({
    stem: at === 0 ? 'tideglass' : 'reflection',
    name: set.set.name,
    code: set.set.code,
    what: 'Committed neutral journey fixture',
    cardCount: set.cards.length,
    reduced: false,
    origin: 'custom',
    setUrl: documentUrl(set),
    ...(at === 0 ? { preconUrl: documentUrl(precons) } : {}),
  })),
};

mount(
  'root',
  createElement(LabApp, {
    cards,
    setUrl: documentUrl(setJson),
    preconUrl: documentUrl(precons),
    setIndexUrl: documentUrl(index),
    title: 'MTG Lab',
  }),
);
