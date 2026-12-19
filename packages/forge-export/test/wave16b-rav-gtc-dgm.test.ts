import { mana, parseCard, type CardInput } from '@mtg/dsl';
import { describe, expect, it } from 'vitest';
import { transpileCard } from '../src/index';

describe('wave 16b forge-export RAV/GTC/DGM', () => {
  it('exports Golgari Grave-Troll graveyard creature etbCounter via SVar Count$ValidGraveyard', () => {
    const troll = parseCard({
      id: 'rav-167-golgari-grave-troll',
      name: 'Golgari Grave-Troll',
      rarity: 'rare',
      set: { code: 'RAV', collectorNumber: 167 },
      colors: ['G'],
      kind: 'creature',
      subtypes: ['Troll', 'Skeleton'],
      manaCost: mana({ generic: 4, G: 1 }),
      power: 0,
      toughness: 0,
      printedEntryReference: 'thisCreature',
      entryReplacement: {
        kind: 'entersWithCounters',
        counter: 'plusOnePlusOne',
        count: { kind: 'countZoneCards', zone: 'graveyard', whose: 'you', cardTypes: ['creature'] },
      },
      abilities: [
        {
          kind: 'activated',
          cost: {
            mana: mana({ generic: 1 }),
            tapSelf: false,
            sacrificeSelf: false,
            removeCounter: { counter: 'plusOnePlusOne', count: 1 },
          },
          effects: [],
          regenerateSelf: true,
          printedSourceReference: 'thisCreature',
          printedRegenerationReference: 'thisCreature',
        },
      ],
      keywordAbilities: [{ kind: 'dredge', count: 6, printedReminder: true, printedLast: true }],
    } as unknown as CardInput);

    const out = transpileCard(troll);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.script.text).toContain('K:etbCounter:P1P1:X\n');
    expect(out.script.text).toContain('SVar:X:Count$ValidGraveyard Creature.YouOwn');
    expect(out.script.text).toContain('K:Dredge:6');
  });

  it('exports Pit Fight with two distinct creature targets (YouCtrl + Creature)', () => {
    const pitFight = parseCard({
      id: 'gtc-223-pit-fight',
      name: 'Pit Fight',
      rarity: 'common',
      set: { code: 'GTC', collectorNumber: 223 },
      colors: ['R', 'G'],
      kind: 'instant',
      manaCost: { generic: 1, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false, hybrid: { 'R/G': 1 } },
      effects: [
        {
          kind: 'fight',
          fighter: { kind: 'targetCreatureYouControl' },
          target: { kind: 'targetCreature', distinct: true },
        },
      ],
    } as unknown as CardInput);

    const out = transpileCard(pitFight);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.script.text).toContain('ValidTgts$ Creature.YouCtrl');
    expect(out.script.text).toContain('ValidTgts$ Creature');
    expect(out.script.text).toContain('TgtPrompt$ Select another target creature');
  });

  it('exports Boros Charm unfiltered permanentsYouControl indestructible mode', () => {
    const borosCharm = parseCard({
      id: 'gtc-148-boros-charm',
      name: 'Boros Charm',
      rarity: 'uncommon',
      set: { code: 'GTC', collectorNumber: 148 },
      colors: ['W', 'R'],
      kind: 'instant',
      manaCost: mana({ R: 1, W: 1 }),
      effects: [],
      modes: [
        { effects: [{ kind: 'dealDamage', amount: 4, target: { kind: 'targetPlayerOrPlaneswalker' } }] },
        {
          effects: [
            {
              kind: 'grantKeywordUntilEndOfTurn',
              keyword: 'indestructible',
              scope: 'permanentsYouControl',
              target: { kind: 'noTarget' },
            },
          ],
        },
        {
          effects: [
            {
              kind: 'grantKeywordUntilEndOfTurn',
              keyword: 'doubleStrike',
              target: { kind: 'targetCreature' },
            },
          ],
        },
      ],
    } as unknown as CardInput);

    const out = transpileCard(borosCharm);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.script.text).toContain('ValidCards$ Permanent.YouCtrl');
    expect(out.script.text).toContain('KW$ Indestructible');
  });

  it('exports Blaze Commando DamageDoneOnce trigger for instants and sorceries you control', () => {
    const blazeCommando = parseCard({
      id: 'dgm-056-blaze-commando',
      name: 'Blaze Commando',
      rarity: 'uncommon',
      set: { code: 'DGM', collectorNumber: 56 },
      colors: ['W', 'R'],
      kind: 'creature',
      subtypes: ['Minotaur', 'Soldier'],
      manaCost: mana({ generic: 3, R: 1, W: 1 }),
      power: 5,
      toughness: 3,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: {
            kind: 'damageDealt',
            source: { controller: 'you', spellTypes: ['instant', 'sorcery'] },
          },
          effects: [
            {
              kind: 'createToken',
              count: 2,
              token: {
                name: 'Soldier',
                power: 1,
                toughness: 1,
                colors: ['R', 'W'],
                subtypes: ['Soldier'],
                keywords: ['haste'],
              },
            },
          ],
        },
      ],
    } as unknown as CardInput);

    const out = transpileCard(blazeCommando);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.script.text).toContain('Mode$ DamageDoneOnce');
    expect(out.script.text).toContain('ValidSource$ Instant.YouCtrl,Sorcery.YouCtrl');
  });

  it('refuses Frontline Medic X-in-mana-cost spell filter cleanly rather than mis-exporting', () => {
    const frontlineMedic = parseCard({
      id: 'gtc-012-frontline-medic',
      name: 'Frontline Medic',
      rarity: 'rare',
      set: { code: 'GTC', collectorNumber: 12 },
      colors: ['W'],
      kind: 'creature',
      subtypes: ['Human', 'Cleric'],
      manaCost: mana({ generic: 2, W: 1 }),
      power: 3,
      toughness: 3,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfAndTwoOthersAttack',
          printedSourceReference: 'thisCreature',
          effects: [
            {
              kind: 'grantKeywordUntilEndOfTurn',
              keyword: 'indestructible',
              scope: 'permanentsYouControl',
              scopeFilter: { cardTypes: ['creature'] },
              target: { kind: 'noTarget' },
            },
          ],
        },
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: false, sacrificeSelf: true },
          printedSourceReference: 'thisCreature',
          effects: [
            {
              kind: 'counterSpell',
              spellFilter: { hasXInManaCost: true },
            },
          ],
          counterTargetSpellUnless: { cost: mana({ generic: 3 }) },
        },
      ],
    } as unknown as CardInput);

    const out = transpileCard(frontlineMedic);
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.rejections[0]?.code).toBe('UNMAPPED_EFFECT_KIND');
  });
});
