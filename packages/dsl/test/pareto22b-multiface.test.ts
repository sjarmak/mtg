import { describe, expect, it } from 'vitest';
import {
  FUSE_ORACLE_LINE,
  adventureFaceOf,
  adventureReminderFor,
  cardColorIdentity,
  cardManaValue,
  cardShapes,
  fusedSplitSpellFaceOf,
  modalBackFaceOf,
  modalLandFaceOf,
  parseCard,
  renderOracleText,
  safeParseCard,
} from '@mtg/dsl';

const baseSet = { code: 'TST', collectorNumber: 1 };

describe('pareto22b multiface DSL shells', () => {
  it('supports Fuse split spells with combined cost, fused face, and dual reminder lines', () => {
    const wearTear = parseCard({
      id: 'tst-wear-tear',
      name: 'Wear // Tear',
      kind: 'instant',
      rarity: 'uncommon',
      set: baseSet,
      colors: ['W', 'R'],
      manaCost: { generic: 1, R: 1, W: 1 },
      splitSpell: {
        fuse: true,
        faces: [
          {
            name: 'Wear',
            kind: 'instant',
            colors: ['R'],
            manaCost: { generic: 1, R: 1 },
            effects: [
              {
                kind: 'destroyPermanent',
                target: { kind: 'targetPermanent', filter: { cardTypes: ['artifact'] } },
              },
            ],
          },
          {
            name: 'Tear',
            kind: 'instant',
            colors: ['W'],
            manaCost: { W: 1 },
            effects: [
              {
                kind: 'destroyPermanent',
                target: { kind: 'targetPermanent', filter: { cardTypes: ['enchantment'] } },
              },
            ],
          },
        ],
      },
    });
    expect(cardManaValue(wearTear)).toBe(3);
    const fused = fusedSplitSpellFaceOf(wearTear);
    expect(fused).not.toBeNull();
    expect(fused?.name).toBe('Wear // Tear');
    expect(fused?.kind).toBe('instant');
    expect(fused?.colors).toEqual(['W', 'R']);
    expect(fused?.effects).toHaveLength(2);
    expect(cardManaValue(fused!)).toBe(3);
    expect(renderOracleText(wearTear)).toBe(
      `Destroy target artifact.\n${FUSE_ORACLE_LINE}\n//\nDestroy target enchantment.\n${FUSE_ORACLE_LINE}`,
    );

    // Rejects Aftermath + Fuse together.
    if (wearTear.kind !== 'instant' || wearTear.splitSpell === undefined) {
      throw new Error('expected instant split spell');
    }
    const both = safeParseCard({
      ...wearTear,
      splitSpell: { ...wearTear.splitSpell, aftermath: true },
    });
    expect(both.ok).toBe(false);
  });

  it('supports non-creature Adventures (Artifact, Enchantment, Land) with kind-specific reminders', () => {
    const landAdv = parseCard({
      id: 'tst-land-adv',
      name: 'Haven Town',
      kind: 'land',
      rarity: 'uncommon',
      set: baseSet,
      producesMana: ['U'],
      entryReplacement: { kind: 'entersTapped' },
      printedEntryReference: 'thisLand',
      adventure: {
        name: 'Quick Study',
        kind: 'instant',
        colors: ['U'],
        manaCost: { generic: 1, U: 1 },
        effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
        printedAdventureReminder: true,
      },
    });
    expect(adventureFaceOf(landAdv)?.name).toBe('Quick Study');
    expect(cardColorIdentity(landAdv)).toEqual(['U']);
    expect(adventureReminderFor('land')).toBe(
      '(Then exile this card. You may play the land later from exile.)',
    );
    expect(renderOracleText(landAdv)).toBe(
      `This land enters tapped.\n{T}: Add {U}.\n//\nDraw a card. ${adventureReminderFor('land')}`,
    );

    const enchAdv = parseCard({
      id: 'tst-ench-adv',
      name: 'Virtue Test',
      kind: 'enchantment',
      rarity: 'rare',
      set: baseSet,
      colors: ['B'],
      manaCost: { generic: 3, B: 2 },
      abilities: [
        {
          kind: 'triggered',
          condition: 'beginningOfYourUpkeep',
          effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
        },
      ],
      adventure: {
        name: 'Dark Scorn',
        kind: 'sorcery',
        colors: ['B'],
        manaCost: { generic: 1, B: 1 },
        effects: [
          { kind: 'pumpUntilEndOfTurn', power: -3, toughness: -3, target: { kind: 'targetCreature' } },
        ],
        printedAdventureReminder: true,
      },
    });
    expect(renderOracleText(enchAdv)).toContain(adventureReminderFor('enchantment'));
  });

  it('supports Modal DFC castable back faces and enchantment modalLand shells', () => {
    const mdfc = parseCard({
      id: 'tst-mdfc-creatures',
      name: 'Valorous Dean',
      kind: 'creature',
      rarity: 'rare',
      set: baseSet,
      colors: ['W'],
      manaCost: { generic: 1, W: 1 },
      subtypes: ['Human', 'Cleric'],
      power: 2,
      toughness: 2,
      keywords: ['vigilance'],
      modalBackFace: {
        name: 'Cunning Dean',
        kind: 'creature',
        colors: ['U'],
        manaCost: { generic: 2, U: 1 },
        subtypes: ['Human', 'Wizard'],
        power: 2,
        toughness: 3,
        keywords: ['flying'],
      },
    });
    expect(cardManaValue(mdfc)).toBe(2);
    expect(modalBackFaceOf(mdfc)?.name).toBe('Cunning Dean');
    expect(cardColorIdentity(mdfc)).toEqual(['W', 'U']);
    expect(cardShapes(mdfc)).toContain('doubleFaced');
    expect(renderOracleText(mdfc)).toBe('Vigilance\n//\nFlying');

    // Rejects modalLand + modalBackFace simultaneously.
    expect(
      safeParseCard({
        ...mdfc,
        modalLand: { name: 'Extra Land', kind: 'land', colors: [], producesMana: ['W'] },
      }).ok,
    ).toBe(false);

    // Supports Enchantment // Land modal DFC.
    const enchMdfc = parseCard({
      id: 'tst-ench-land',
      name: 'Radiant Blessing',
      kind: 'enchantment',
      rarity: 'uncommon',
      set: baseSet,
      colors: ['W'],
      manaCost: { generic: 2, W: 1 },
      subtypes: ['Aura'],
      aura: { enchant: 'creature', modifications: [{ kind: 'statBonus', power: 2, toughness: 2 }] },
      modalLand: {
        name: 'Blessed Chapel',
        kind: 'land',
        colors: [],
        producesMana: ['W'],
        entryReplacement: { kind: 'entersTapped' },
      },
    });
    expect(modalLandFaceOf(enchMdfc)?.name).toBe('Blessed Chapel');
    expect(cardShapes(enchMdfc)).toContain('doubleFaced');
  });
});
