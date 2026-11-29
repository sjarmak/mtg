/** Real-card fixtures for candidate decks: exact sources, fetch reach, conditional mana, faces. */
import { expect, it } from 'vitest';
import catalog from '../../data/data/legacy-cube-2021-card-catalog-v1.json';
import { LEGACY_CUBE_ADVISOR_MODEL as model } from '../src/advisor/legacy';
import { planDecks } from '../src/advisor/deck-plan';
import type { DeckPlan } from '../src/advisor/deck-plan';
import { parseCost, requirement } from '../src/advisor/mana-sources';

const card = (name: string) => {
  const found = catalog.cards.find((c) => c.correctedName === name);
  if (found === undefined) throw new Error(`not in the cube: ${name}`);
  return found;
};
const id = (name: string) => card(name).physicalId;
const plan = (names: readonly string[], colors: string): DeckPlan => {
  const found = planDecks(names.map(card), model, 50).find((p) => p.colors.join('') === colors);
  if (found === undefined) throw new Error(`no ${colors} plan`);
  return found;
};
const sources = (p: DeckPlan, color: string) => p.sources.find((s) => s.color === color)!;

const azorius = [
  'Swords to Plowshares',
  'Path to Exile',
  'Thraben Inspector',
  'Wall of Omens',
  'Blade Splicer',
  'Restoration Angel',
  'Counterspell',
  'Mana Leak',
  'Brainstorm',
  'Ponder',
  'Opt',
  'Mulldrifter',
];

it('reads hybrid and Phyrexian pips as the printed grammar says', () => {
  expect(parseCost('{1}{B/P}{B/P}')).toEqual({ fixed: {}, hybrid: [] });
  expect(parseCost('{5}{B/G}{B/G}')).toEqual({
    fixed: {},
    hybrid: [
      ['B', 'G'],
      ['B', 'G'],
    ],
  });
  expect(requirement('{5}{B/G}{B/G}', ['G'])).toEqual({ G: 2 });
  expect(requirement('{5}{B/G}{B/G}', ['W', 'U'])).toBeNull();
  expect(requirement('{1}{B/P}{B/P}', ['R'])).toEqual({});
});

it('counts a fetch only for the colors it can actually find in this deck', () => {
  // Flooded Strand finds Plains or Island; in W/U it is a source of both, in W/B only of white.
  const wu = plan([...azorius, 'Flooded Strand'], 'WU');
  expect(sources(wu, 'W').cards).toContain(id('Flooded Strand'));
  expect(sources(wu, 'U').cards).toContain(id('Flooded Strand'));
  const reach = wu.manaSources.find((s) => s.physicalId === id('Flooded Strand'))!;
  expect(reach.via).toEqual(expect.arrayContaining(['Plains', 'Island']));
  const wb = plan(['Swords to Plowshares', 'Doom Blade', 'Go for the Throat', 'Flooded Strand'], 'WB');
  expect(sources(wb, 'W').cards).toContain(id('Flooded Strand'));
  expect(sources(wb, 'B').cards).not.toContain(id('Flooded Strand'));
});

it('lets a fetch reach a drafted dual of the right basic type', () => {
  // Misty Rainforest finds Forest or Island, so Volcanic Island (Island Mountain) gives it red.
  const p = plan(['Lightning Bolt', 'Counterspell', 'Misty Rainforest', 'Volcanic Island'], 'UR');
  const misty = p.manaSources.find((s) => s.physicalId === id('Misty Rainforest'))!;
  expect(misty.via).toContain('Volcanic Island');
  expect(sources(p, 'R').cards).toContain(id('Misty Rainforest'));
  // Without that dual it has no route to red.
  const bare = plan(['Lightning Bolt', 'Counterspell', 'Misty Rainforest'], 'UR');
  expect(sources(bare, 'R').cards).not.toContain(id('Misty Rainforest'));
});

it('counts every drafted land and basic exactly once, and fills to the land count', () => {
  const p = plan([...azorius, 'Tundra', 'Glacial Fortress'], 'WU');
  expect(p.lands.map((l) => l.physicalId)).toEqual(
    expect.arrayContaining([id('Tundra'), id('Glacial Fortress')]),
  );
  const basics = Object.values(p.basics).reduce((a, b) => a + b, 0);
  expect(basics + p.lands.length).toBe(p.landCount);
  expect(sources(p, 'W').unconditional).toBe(p.basics.W + 2);
  expect(sources(p, 'U').unconditional).toBe(p.basics.U + 2);
  expect(p.spells.length + p.openSlots + p.landCount).toBe(40);
});

it('lists conditional mana without counting it as a firm source', () => {
  const p = plan(['Llanowar Elves', 'Thragtusk', 'Eternal Witness', "Gaea's Cradle"], 'G');
  const g = sources(p, 'G');
  expect(g.conditionalCards).toContain(id("Gaea's Cradle"));
  expect(g.cards).not.toContain(id("Gaea's Cradle"));
  expect(p.reasons.some((r) => r.code === 'conditional-mana' && r.cards.includes(id("Gaea's Cradle")))).toBe(
    true,
  );
});

it('treats a modal land face as backup mana, not one of the lands', () => {
  const p = plan([...azorius, "Emeria's Call"], 'WU');
  expect(p.spells.map((c) => c.physicalId)).toContain(id("Emeria's Call"));
  expect(p.lands.map((c) => c.physicalId)).not.toContain(id("Emeria's Call"));
  expect(sources(p, 'W').conditionalCards).toContain(id("Emeria's Call"));
  expect(p.reasons.find((r) => r.code === 'alternate-face-land')?.cards).toEqual([id("Emeria's Call")]);
});

it('names an alternate face whose cost falls outside the plan', () => {
  // Valki's front is {1}{B}; Tibalt, its back face, needs red as well.
  const p = plan(['Valki, God of Lies', 'Doom Blade', 'Go for the Throat', 'Swords to Plowshares'], 'WB');
  expect(p.reasons.find((r) => r.code === 'alternate-face-off-plan')?.cards).toEqual([
    id('Valki, God of Lies'),
  ]);
  const br = plan(['Valki, God of Lies', 'Doom Blade', 'Lightning Bolt'], 'BR');
  expect(br.reasons.some((r) => r.code === 'alternate-face-off-plan')).toBe(false);
});

it('rates a heavy splash as harder to cast on curve than the same card in a main color', () => {
  const pool = [...azorius, 'Doom Blade', 'Hymn to Tourach'];
  const splash = plan(pool, 'WUB').castability.find((c) => c.physicalId === id('Hymn to Tourach'))!;
  const main = plan(['Hymn to Tourach', 'Doom Blade', 'Duress', 'Thoughtseize'], 'B').castability.find(
    (c) => c.physicalId === id('Hymn to Tourach'),
  )!;
  expect(splash.needs).toEqual({ B: 2 });
  expect(splash.onCurve).toBeLessThan(main.onCurve);
  expect(main.onCurve).toBeGreaterThan(0.6);
});

it('puts companion and conflict findings on the candidate deck', () => {
  const p = plan(['Obosh, the Preypiercer', 'Lightning Bolt', 'Fiery Confluence', 'Badlands'], 'BR');
  expect(p.companions[0]).toMatchObject({ legal: false, offenders: [id('Fiery Confluence')] });
  const q = plan([...azorius, 'Containment Priest'], 'WU');
  expect(q.reasons.some((r) => r.conflict === 'containment-priest')).toBe(true);
});

it('ranks candidate decks and never invents a card the pool does not hold', () => {
  const pool = [...azorius, 'Lightning Bolt', 'Tundra'].map(card);
  const decks = planDecks(pool, model);
  // A one-card red splash fills a slot W/U leaves open; mono-color plans strand half the pool.
  expect(decks.map((d) => d.colors.join(''))).toEqual(expect.arrayContaining(['WU', 'WUR']));
  expect(decks.every((d) => d.colors.length > 1)).toBe(true);
  const held = new Set(pool.map((c) => c.physicalId));
  for (const deck of decks)
    for (const c of [...deck.spells, ...deck.lands]) expect(held.has(c.physicalId)).toBe(true);
});
