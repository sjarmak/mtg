import { readFileSync } from 'node:fs';
import type { PrintedCardCatalogEntry } from '@mtg/printed-card';
import { describe, expect, it } from 'vitest';
import {
  evaluateStructuralPrintedCard,
  planStructuralPrintedPool,
  structuralPrintedFacts,
  structuralPrintedPickValue,
  structuralPrintedScore,
  STRUCTURAL_PRINTED_EVALUATION_POLICY,
} from '../src/limited-evaluation/structural-printed';

const catalog = JSON.parse(
  readFileSync('packages/data/data/akh-hou/akh-printed-catalog-v1.json', 'utf8'),
) as { readonly cards: readonly PrintedCardCatalogEntry[] };
const template = catalog.cards[0]!;

function printing(
  name: string,
  colors: PrintedCardCatalogEntry['colors'],
  manaCost: string,
  typeLine = 'Creature — Test',
): PrintedCardCatalogEntry {
  return {
    ...template,
    correctedName: name,
    physicalId: `held-out:${name}`,
    colors,
    manaCost,
    manaValue: 2,
    typeLine,
    oracleText: '',
    faces: [{ ...template.faces[0]!, name, colors, manaCost, typeLine, oracleText: '' }],
  };
}

describe('general structural printed evaluation', () => {
  it('maps a held-out card without an authored set profile', () => {
    const card = printing('Unpublished Adept', ['R'], '{1}{R}');
    expect(evaluateStructuralPrintedCard(card, 'copy-1')).toMatchObject({
      id: 'copy-1',
      colors: ['R'],
      manaValue: 2,
      type: 'creature',
      pips: { R: 1 },
      roles: [],
      tags: [],
      payoffs: [],
    });
    expect(structuralPrintedFacts(card)).toMatchObject({
      name: 'Unpublished Adept',
      colors: ['R'],
      manaValue: 2,
      type: 'creature',
    });
    expect(STRUCTURAL_PRINTED_EVALUATION_POLICY).toMatch(/structural/);
  });

  it('projects flexible printed mana symbols without rejecting real cards', () => {
    const hybrid = printing('Hybrid Adept', ['R', 'W'], '{W}{R/W}{W/P}{2/U}');
    const evaluated = evaluateStructuralPrintedCard(hybrid, 'hybrid-copy');
    expect(evaluated.pips).toEqual({
      W: 1,
    });
    expect(evaluated.hybridPips).toEqual([['W', 'R']]);
  });

  it('classifies spell-front MDFCs by front face and tags defender creatures', () => {
    const mdfc: PrintedCardCatalogEntry = {
      ...printing('Glasspool Mimic // Glasspool Shore', ['U'], '{2}{U}', 'Creature — Shapeshifter // Land'),
      faces: [
        {
          ...template.faces[0]!,
          name: 'Glasspool Mimic',
          colors: ['U'],
          manaCost: '{2}{U}',
          typeLine: 'Creature — Shapeshifter',
          power: '0',
          toughness: '0',
          oracleText: 'You may have Glasspool Mimic enter as a copy of a creature you control.',
        },
        {
          ...template.faces[0]!,
          name: 'Glasspool Shore',
          colors: [],
          manaCost: '',
          typeLine: 'Land',
          oracleText: '{T}: Add {U}.',
        },
      ],
    };
    const evaluated = evaluateStructuralPrintedCard(mdfc, 'mdfc-copy');
    expect(evaluated.type).toBe('creature');
    expect(evaluated.tags).toContain('defender');
    expect(structuralPrintedFacts(mdfc).type).toBe('creature');
  });

  it('maps lands, spells, sources, and unsupported printed cost grammar explicitly', () => {
    const land = {
      ...printing('Test Dual', [], '', 'Land'),
      producedMana: ['U', 'R'],
    } satisfies PrintedCardCatalogEntry;
    expect(evaluateStructuralPrintedCard(land, 'land-copy')).toMatchObject({
      type: 'nonbasic-land',
      pips: {},
      sources: ['U', 'R'],
    });
    expect(structuralPrintedScore(land)).toBeGreaterThan(0);
    expect(structuralPrintedFacts(printing('Test Spell', ['B'], '{1}{B}', 'Sorcery')).type).toBe(
      'noncreature-spell',
    );
    expect(() => evaluateStructuralPrintedCard(printing('Broken', [], '{Q}'), 'broken')).toThrow(
      /mana symbol/,
    );
    expect(() => evaluateStructuralPrintedCard(printing('Broken', ['W'], '{W}junk'), 'broken')).toThrow(
      /mana cost/,
    );
  });

  it('builds a physical-id deck plan through the shared Limited model', () => {
    const cards = Array.from({ length: 23 }, (_, index) =>
      evaluateStructuralPrintedCard(
        printing(`Red ${String(index)}`, ['R'], '{1}{R}'),
        `red-${String(index)}`,
      ),
    );
    expect(planStructuralPrintedPool(cards).selectedIds).toHaveLength(23);
  });

  it('values a card by its marginal contribution to the observed pool', () => {
    const red = evaluateStructuralPrintedCard(printing('Red Two', ['R'], '{1}{R}'), 'red');
    const blue = evaluateStructuralPrintedCard(printing('Blue Two', ['U'], '{1}{U}'), 'blue');
    const picked = Array.from({ length: 8 }, (_, index) => ({ ...red, id: `picked-${String(index)}` }));
    expect(structuralPrintedPickValue(red, picked)).toBeGreaterThan(structuralPrintedPickValue(blue, picked));
  });

  it('scores planeswalkers, efficient interaction, and fixing/fetch lands above generic filler', () => {
    const fillerCreature: PrintedCardCatalogEntry = {
      ...printing('Generic Three', ['G'], '{2}{G}', 'Creature — Beast'),
      manaValue: 3,
    };
    const planeswalker: PrintedCardCatalogEntry = {
      ...printing('Jace, Architect of Thought', ['U'], '{2}{U}{U}', 'Legendary Planeswalker — Jace'),
      manaValue: 4,
    };
    const removal: PrintedCardCatalogEntry = {
      ...printing('Doom Blade', ['B'], '{1}{B}', 'Instant'),
      manaValue: 2,
      oracleText: 'Destroy target nonblack creature.',
      faces: [
        {
          ...template.faces[0]!,
          name: 'Doom Blade',
          colors: ['B'],
          manaCost: '{1}{B}',
          typeLine: 'Instant',
          oracleText: 'Destroy target nonblack creature.',
        },
      ],
    };
    const fetchLand: PrintedCardCatalogEntry = {
      ...printing('Prismatic Vista', [], '', 'Land'),
      manaValue: 0,
      oracleText: '{T}, Pay 1 life, Sacrifice Prismatic Vista: Search your library for a basic land card.',
      faces: [
        {
          ...template.faces[0]!,
          name: 'Prismatic Vista',
          colors: [],
          manaCost: '',
          typeLine: 'Land',
          oracleText:
            '{T}, Pay 1 life, Sacrifice Prismatic Vista: Search your library for a basic land card.',
        },
      ],
    };
    const dualLand: PrintedCardCatalogEntry = {
      ...printing('Steam Vents', [], '', 'Land — Island Mountain'),
      manaValue: 0,
      producedMana: ['U', 'R'],
    };

    expect(structuralPrintedScore(planeswalker)).toBeGreaterThan(structuralPrintedScore(fillerCreature));
    expect(structuralPrintedScore(planeswalker)).toBeLessThanOrEqual(100);
    expect(structuralPrintedScore(removal)).toBeGreaterThan(
      structuralPrintedScore({
        ...removal,
        oracleText: '',
        faces: [{ ...removal.faces[0]!, oracleText: '' }],
      }),
    );
    expect(evaluateStructuralPrintedCard(removal, 'removal-1').roles).toContain('interaction');
    expect(structuralPrintedScore(fetchLand)).toBe(84);
    expect(structuralPrintedScore(dualLand)).toBe(78);
    expect(evaluateStructuralPrintedCard(fetchLand, 'fetch-1').landValue).toBe(0.45);
    expect(evaluateStructuralPrintedCard(dualLand, 'dual-1').landValue).toBe(0.45);

    const evalFiller = evaluateStructuralPrintedCard(fillerCreature, 'filler');
    const evalWalker = evaluateStructuralPrintedCard(planeswalker, 'walker');
    const evalFetch = evaluateStructuralPrintedCard(fetchLand, 'fetch');
    expect(structuralPrintedPickValue(evalWalker, [])).toBeGreaterThan(
      structuralPrintedPickValue(evalFiller, []),
    );
    expect(structuralPrintedPickValue(evalFetch, [evalFiller])).toBeGreaterThan(1.5);
  });
});
