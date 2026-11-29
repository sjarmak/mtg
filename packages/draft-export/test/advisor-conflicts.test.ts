/** Real-card fixtures for each conflict, companion and narrow-combination recipe. */
import { expect, it } from 'vitest';
import catalog from '../../data/data/legacy-cube-2021-card-catalog-v1.json';
import { LEGACY_CUBE_ADVISOR_MODEL as model } from '../src/advisor/legacy';
import { companionChecks, findConflicts } from '../src/advisor/conflicts';
import { assessCard } from '../src/advisor/cards';
import { countPieces, poolAssessment } from '../src/advisor/pool';
import type { ObservedDraft } from '../src/advisor/state';

const card = (name: string) => {
  const found = catalog.cards.find((c) => c.correctedName === name);
  if (found === undefined) throw new Error(`not in the cube: ${name}`);
  return found;
};
const cards = (names: readonly string[]) => names.map(card);
const conflicts = (names: readonly string[]) => findConflicts(cards(names), model).map((r) => r.conflict);
const state: ObservedDraft = { seats: 8, packSize: 15, rounds: 3, picks: [], observations: [] };
const path = (id: string, names: readonly string[]) =>
  poolAssessment(
    state,
    cards(names),
    model,
    model.archetypes.find((a) => a.id === id)!,
  );

it('flags Containment Priest against your own reanimation, cheats and blinks, not cast creatures', () => {
  expect(conflicts(['Containment Priest', 'Reanimate', 'Griselbrand'])).toEqual(['containment-priest']);
  expect(conflicts(['Containment Priest', 'Sneak Attack'])).toEqual(['containment-priest']);
  expect(conflicts(['Containment Priest', 'Bloodghast'])).toEqual(['containment-priest']);
  expect(conflicts(['Containment Priest', 'Griselbrand', 'Wall of Omens', 'Lightning Bolt'])).toEqual([]);
  const reason = findConflicts(cards(['Containment Priest', 'Animate Dead']), model)[0]!;
  expect(reason.polarity).toBe('negative');
  expect(reason.cards).toEqual([card('Containment Priest').physicalId, card('Animate Dead').physicalId]);
});

it('costs a pick that turns on a conflict, and only the pick that adds it', () => {
  const reanimator = cards(['Reanimate', 'Entomb', 'Griselbrand']);
  const paths = [path('reanimator', ['Reanimate', 'Entomb', 'Griselbrand'])];
  const priest = assessCard(card('Containment Priest'), reanimator, model, paths);
  const neutral = assessCard(card('Containment Priest'), cards(['Lightning Bolt']), model, paths);
  expect(priest.liabilities.some((r) => r.conflict === 'containment-priest')).toBe(true);
  expect(neutral.liabilities.some((r) => r.conflict !== undefined)).toBe(false);
  expect(priest.archetypeAssessments[0]!.score).toBeLessThan(neutral.archetypeAssessments[0]!.score);
  // The pool already holds the conflict, so another victim is not charged for it again.
  const withPriest = [...reanimator, card('Containment Priest')];
  const animate = assessCard(card('Animate Dead'), withPriest, model, paths);
  expect(animate.liabilities.some((r) => r.conflict === 'containment-priest')).toBe(false);
});

it('flags Relic of Progenitus only against a graveyard plan, at two pieces', () => {
  expect(conflicts(['Relic of Progenitus', 'Bloodghast'])).toEqual([]);
  expect(conflicts(['Relic of Progenitus', 'Bloodghast', 'Gravecrawler'])).toEqual(['relic-graveyard']);
  expect(conflicts(['Relic of Progenitus', 'Crucible of Worlds', 'Gifts Ungiven'])).toEqual([
    'relic-graveyard',
  ]);
  expect(conflicts(['Relic of Progenitus', 'Lightning Bolt', 'Counterspell'])).toEqual([]);
});

it('flags symmetric restrictions: Sulfuric Vortex on life gain, Thalia on a spell-dense deck', () => {
  expect(conflicts(['Sulfuric Vortex', 'Kitchen Finks'])).toEqual([]);
  expect(conflicts(['Sulfuric Vortex', 'Kitchen Finks', 'Lightning Helix'])).toEqual(['vortex-lifegain']);
  const spells = ['Ponder', 'Brainstorm', 'Opt', 'Preordain', 'Lightning Bolt', 'Counterspell'];
  expect(conflicts(['Thalia, Guardian of Thraben', ...spells.slice(0, 5)])).toEqual([]);
  expect(conflicts(['Thalia, Guardian of Thraben', ...spells])).toEqual(['thalia-spells']);
});

it('checks Obosh against odd mana values and ignores lands', () => {
  const pool = cards([
    'Obosh, the Preypiercer',
    'Lightning Bolt',
    'Goblin Guide',
    'Badlands',
    'Glorybringer',
  ]);
  const [legal] = companionChecks(pool, pool, 40, model);
  expect(legal).toMatchObject({ companion: 'Obosh, the Preypiercer', legal: true, offenders: [] });
  const withEven = [...pool, card('Fiery Confluence'), card("Kroxa, Titan of Death's Hunger")];
  const [illegal] = companionChecks(withEven, withEven, 40, model);
  expect(illegal!.legal).toBe(false);
  expect([...illegal!.offenders].sort()).toEqual(
    [card('Fiery Confluence').physicalId, card("Kroxa, Titan of Death's Hunger").physicalId].sort(),
  );
  expect(illegal!.reason.polarity).toBe('negative');
});

it('says Yorion cannot be a 40-card companion, and stays quiet without a companion', () => {
  const pool = cards(['Yorion, Sky Nomad', 'Wall of Omens']);
  expect(companionChecks(pool, pool, 40, model)[0]).toMatchObject({ legal: false });
  expect(companionChecks(pool, pool, 60, model)[0]).toMatchObject({ legal: true });
  expect(companionChecks(cards(['Wall of Omens']), cards(['Wall of Omens']), 40, model)).toEqual([]);
});

/** A standalone package's own needs, counted over a real pool. */
const pieces = (packageId: string, names: readonly string[]) =>
  countPieces(cards(names), model, model.packages.find((p) => p.id === packageId)!.needs);
const missing = (packageId: string, names: readonly string[]) =>
  pieces(packageId, names)
    .filter((p) => p.count < p.min)
    .map((p) => p.tag);

it('completes Reveillark only with small creatures worth returning', () => {
  expect(missing('lark-value', ['Reveillark', 'Wall of Omens', 'Blade Splicer', 'Mulldrifter'])).toEqual([]);
  // Restoration Angel and Baneslayer Angel have power 3 and 5: Reveillark cannot return them.
  expect(
    pieces('lark-value', ['Reveillark', 'Restoration Angel', 'Baneslayer Angel', 'Wall of Omens']).find(
      (p) => p.tag === 'lark-target',
    ),
  ).toMatchObject({ count: 1, min: 3 });
  expect(model.archetypes.find((a) => a.id === 'blink-value')!.packages).toContain('lark-value');
});

it('completes Gifts into flashback reanimation only with a flashback spell and a target', () => {
  expect(missing('gifts-rites', ['Gifts Ungiven', 'Unburial Rites', 'Griselbrand'])).toEqual([]);
  expect(missing('gifts-rites', ['Gifts Ungiven', 'Reanimate', 'Griselbrand'])).toEqual([
    'flashback-reanimation',
  ]);
  const gifts = assessCard(card('Gifts Ungiven'), cards(['Unburial Rites', 'Griselbrand']), model, [
    path('reanimator', ['Unburial Rites', 'Griselbrand']),
  ]);
  expect(gifts.synergies.some((r) => r.package === 'gifts-rites')).toBe(true);
});

it('pairs Lotus Cobra with fetch lands, not with other duals', () => {
  expect(
    missing('cobra-fetch', ['Lotus Cobra', 'Misty Rainforest', 'Verdant Catacombs', 'Windswept Heath']),
  ).toEqual([]);
  expect(
    pieces('cobra-fetch', ['Lotus Cobra', 'Tropical Island', 'Bayou', 'Savannah']).find(
      (p) => p.tag === 'fetch',
    ),
  ).toMatchObject({ count: 0 });
});
