import { describe, expect, it } from 'vitest';
import { FUSE_ORACLE_LINE, parseCard } from '@mtg/dsl';
import { transpileCardScript } from '@mtg/forge-export';

const baseSet = { code: 'TST', collectorNumber: 1 };

describe('pareto22b multiface Forge export', () => {
  it('exports Fuse split spells with K:Fuse and dual Fuse reminder lines', () => {
    const card = parseCard({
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
    const res = transpileCardScript(card);
    if (!res.ok) throw new Error(JSON.stringify(res.rejections));
    const sep = res.value.lines.indexOf('ALTERNATE');
    expect(sep).toBeGreaterThan(0);
    const front = res.value.lines.slice(0, sep);
    const back = res.value.lines.slice(sep + 1);
    expect(front).toEqual(expect.arrayContaining(['Name:Wear', 'AlternateMode:Split', 'K:Fuse']));
    expect(front.find((l) => l.startsWith('Oracle:'))).toContain(FUSE_ORACLE_LINE);
    expect(back).toEqual(expect.arrayContaining(['Name:Tear', 'ManaCost:W', 'Types:Instant']));
    expect(back.find((l) => l.startsWith('Oracle:'))).toContain(FUSE_ORACLE_LINE);
  });

  it('exports non-creature Adventure and castable Modal DFC back faces', () => {
    const landAdv = parseCard({
      id: 'tst-land-adv',
      name: 'Haven Town',
      kind: 'land',
      rarity: 'uncommon',
      set: baseSet,
      producesMana: ['U'],
      adventure: {
        name: 'Quick Study',
        kind: 'instant',
        colors: ['U'],
        manaCost: { U: 1 },
        effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
        printedAdventureReminder: true,
      },
    });
    const advRes = transpileCardScript(landAdv);
    if (!advRes.ok) throw new Error(JSON.stringify(advRes.rejections));
    expect(advRes.value.lines).toContain('AlternateMode:Adventure');
    expect(advRes.value.lines).toContain('Types:Instant Adventure');
    expect(advRes.value.lines.find((l) => l.includes('play the land later from exile'))).toBeDefined();

    const mdfc = parseCard({
      id: 'tst-mdfc-pair',
      name: 'Valorous Dean',
      kind: 'creature',
      rarity: 'rare',
      set: baseSet,
      colors: ['W'],
      manaCost: { generic: 1, W: 1 },
      subtypes: ['Human'],
      power: 2,
      toughness: 2,
      modalBackFace: {
        name: 'Cunning Dean',
        kind: 'creature',
        colors: ['U'],
        manaCost: { generic: 2, U: 1 },
        subtypes: ['Human'],
        power: 3,
        toughness: 4,
      },
    });
    const mdfcRes = transpileCardScript(mdfc);
    if (!mdfcRes.ok) throw new Error(JSON.stringify(mdfcRes.rejections));
    const sep = mdfcRes.value.lines.indexOf('ALTERNATE');
    expect(mdfcRes.value.lines.slice(0, sep)).toContain('AlternateMode:Modal');
    expect(mdfcRes.value.lines.slice(sep + 1)).toEqual(
      expect.arrayContaining(['Name:Cunning Dean', 'ManaCost:2 U', 'PT:3/4']),
    );
  });
});
