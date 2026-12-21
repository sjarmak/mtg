import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  buildCalibratedCubeCobraSet,
  CALIBRATED_CUBECOBRA_SOURCE,
  detectLimitedUnplayableCap,
  evaluateRetailLimitedCard,
  type CatalogCard,
} from '../tools/ingest-community-ratings';

interface M12Catalog {
  readonly cards: readonly CatalogCard[];
}

const M12_CARDS = (
  JSON.parse(readFileSync('packages/data/data/m12/m12-printed-catalog-v1.json', 'utf8')) as M12Catalog
).cards;

const RTR_CARDS = (
  JSON.parse(readFileSync('packages/data/data/rtr/rtr-printed-catalog-v1.json', 'utf8')) as M12Catalog
).cards;

function m12Card(name: string): CatalogCard {
  const found = M12_CARDS.find((card) => card.name === name);
  if (found === undefined) throw new Error(`Missing M12 catalog card: ${name}`);
  return found;
}

function rtrCard(name: string): CatalogCard {
  const found = RTR_CARDS.find((card) => card.name === name);
  if (found === undefined) throw new Error(`Missing RTR catalog card: ${name}`);
  return found;
}

describe('Limited Evaluator & Cube-Presence Guard', () => {
  it('flags Lucky Charms, pure lifegain, and narrow zero-board-impact hate <= 1.0 even with inflated CubeCobra Elo', () => {
    for (const name of [
      "Kraken's Eye",
      "Angel's Feather",
      "Demon's Horn",
      "Dragon's Claw",
      "Wurm's Tooth",
      "Angel's Mercy",
      'Personal Sanctuary',
      'Sundial of the Infinite',
    ]) {
      const card = m12Card(name);
      const cap = detectLimitedUnplayableCap(card);
      expect(cap, name).not.toBeNull();
      expect(cap!, name).toBeLessThanOrEqual(1.0);
      const score = evaluateRetailLimitedCard(card, 1.8, 1.06, 0.32, 'M12', 0);
      expect(score, name).toBeGreaterThanOrEqual(0.5);
      expect(score, name).toBeLessThanOrEqual(1.0);
    }
  });

  it('keeps M12 Titans and bombs >= 4.2 while capping Cube-inflated Mana Leak and Ponder', () => {
    const manaLeak = evaluateRetailLimitedCard(m12Card('Mana Leak'), 2.5, 1.06, 0.32, 'M12', 0);
    const ponder = evaluateRetailLimitedCard(m12Card('Ponder'), 2.15, 1.06, 0.32, 'M12', 1);
    expect(manaLeak).toBeLessThanOrEqual(3.8);
    expect(ponder).toBeLessThanOrEqual(3.5);

    for (const titan of ['Inferno Titan', 'Frost Titan', 'Grave Titan', 'Sun Titan', 'Primeval Titan']) {
      const score = evaluateRetailLimitedCard(m12Card(titan), 1.15, 1.06, 0.32, 'M12', 2);
      expect(score, titan).toBeGreaterThanOrEqual(4.2);
      expect(score, titan).toBeGreaterThan(manaLeak);
    }
  });

  it('builds a calibrated set entry with basic lands at 0 and non-empty source metadata', () => {
    const fakeCc: Record<string, number> = {};
    for (const card of M12_CARDS) fakeCc[card.oracleId] = 1.05;
    const result = buildCalibratedCubeCobraSet('M12', M12_CARDS, fakeCc);
    expect(result).not.toBeNull();
    expect(result?.source).toBe(CALIBRATED_CUBECOBRA_SOURCE);
    expect(result?.ratings['plains']).toBe(0);
    expect(result?.ratings['grave titan']).toBeGreaterThanOrEqual(4.2);
    expect(result?.ratings["kraken's eye"]).toBeLessThanOrEqual(0.8);
  });

  it('caps uncastable high-CMC creatures and symmetric/self-harming triggers in RTR while preserving real bombs', () => {
    // Worldspine Wurm (mv=11, no cost reduction) must not receive the 4.3 bombFloor even with high Cube Elo.
    const worldspine = evaluateRetailLimitedCard(rtrCard('Worldspine Wurm'), 1.5, 1.06, 0.32, 'RTR', 0);
    expect(worldspine).toBeLessThanOrEqual(1.8);

    // Utvara Hellkite (mv=8, no cost reduction) drops out of 4.3 bomb tier.
    const hellkite = evaluateRetailLimitedCard(rtrCard('Utvara Hellkite'), 1.35, 1.06, 0.32, 'RTR', 1);
    expect(hellkite).toBeLessThanOrEqual(3.2);

    // Volatile Rig (symmetric board wipe + coin-flip sacrifice) drops out of 4.3 bomb tier.
    const rig = evaluateRetailLimitedCard(rtrCard('Volatile Rig'), 1.25, 1.06, 0.32, 'RTR', 2);
    expect(rig).toBeLessThanOrEqual(2.8);

    // Real castable RTR bombs stay high.
    expect(
      evaluateRetailLimitedCard(rtrCard('Armada Wurm'), 1.2, 1.06, 0.32, 'RTR', 3),
    ).toBeGreaterThanOrEqual(4.2);
    expect(
      evaluateRetailLimitedCard(rtrCard('Vraska the Unseen'), 1.2, 1.06, 0.32, 'RTR', 4),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      evaluateRetailLimitedCard(rtrCard('Jace, Architect of Thought'), 1.4, 1.06, 0.32, 'RTR', 5),
    ).toBeGreaterThanOrEqual(4.3);
    expect(
      evaluateRetailLimitedCard(rtrCard('Niv-Mizzet, Dracogenius'), 1.2, 1.06, 0.32, 'RTR', 6),
    ).toBeGreaterThanOrEqual(4.2);
    expect(
      evaluateRetailLimitedCard(rtrCard('Supreme Verdict'), 1.4, 1.06, 0.32, 'RTR', 7),
    ).toBeGreaterThanOrEqual(4.2);
  });
});
