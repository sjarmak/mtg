import { describe, expect, it } from 'vitest';
import { mana, parseCard, type Effect } from '@mtg/dsl';
import { transpileCardScript } from '@mtg/forge-export';
import { unlistedFields } from '../src/unlisted-fields';

describe('Wave 16C Forge export', () => {
  it('exports Anafenza, Evil Twin, Jwari Shapeshifter, Agadeem Occultist, and Smother cleanly', () => {
    const anafenza = parseCard({
      kind: 'creature',
      id: 'ktk-177',
      name: 'Anafenza, the Foremost',
      rarity: 'mythic',
      set: { code: 'KTK', collectorNumber: 177 },
      manaCost: mana({ W: 1, B: 1, G: 1 }),
      colors: ['W', 'B', 'G'],
      supertypes: ['legendary'],
      subtypes: ['Human', 'Soldier'],
      power: 4,
      toughness: 4,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfAttacks',
          printedSourceReference: 'cardNameBeforeComma',
          effects: [
            {
              kind: 'putCounters',
              counter: 'plusOnePlusOne',
              count: 1,
              target: {
                kind: 'targetCreatureYouControl',
                excludeSource: true,
                restriction: { kind: 'tapped' },
              },
            },
          ],
        },
        {
          kind: 'staticPlayerRule',
          players: 'eachOpponent',
          rule: 'creatureCardsToGraveyardAreExiled',
        },
      ],
    });
    const anafenzaOut = transpileCardScript(anafenza);
    expect(anafenzaOut.ok).toBe(true);
    if (anafenzaOut.ok) {
      expect(anafenzaOut.value.lines).toContain(
        'SVar:Trig1Effect1:DB$ PutCounter | ValidTgts$ Creature.YouCtrl+Other+tapped | CounterType$ P1P1 | CounterNum$ 1',
      );
      expect(anafenzaOut.value.lines).toContain(
        "R:Event$ Moved | ActiveZones$ Battlefield | Destination$ Graveyard | ValidCard$ Card.Creature+!token+OppOwn | ReplaceWith$ Exile | Description$ If a nontoken creature an opponent owns would die or a creature card not on the battlefield would be put into an opponent's graveyard, exile that card instead.",
      );
    }

    const evilTwin = parseCard({
      kind: 'creature',
      id: 'isd-212',
      name: 'Evil Twin',
      rarity: 'rare',
      set: { code: 'ISD', collectorNumber: 212 },
      manaCost: mana({ generic: 2, U: 1, B: 1 }),
      colors: ['U', 'B'],
      subtypes: ['Shapeshifter'],
      power: 0,
      toughness: 0,
      entryReplacement: {
        kind: 'entersAsCopyOfCreature',
        except: {
          addActivatedAbilities: [
            {
              kind: 'activated',
              cost: { mana: mana({ U: 1, B: 1 }), tapSelf: true },
              effects: [
                {
                  kind: 'destroyPermanent',
                  target: { kind: 'targetCreature', restriction: { kind: 'sameNameAsSource' } },
                },
              ],
            },
          ],
        },
      },
    });
    const twinOut = transpileCardScript(evilTwin);
    expect(twinOut.ok).toBe(true);
    if (twinOut.ok) {
      expect(twinOut.value.lines).toContain(
        'SVar:DBCopy:DB$ Clone | Choices$ Creature.Other | AddAbilities$ CopyAbility1 | SpellDescription$ You may have CARDNAME enter as a copy of any creature on the battlefield, except it has "{U}{B}, {T}: Destroy target creature with the same name as this creature."',
      );
      expect(twinOut.value.lines).toContain(
        'SVar:CopyAbility1:AB$ Destroy | Cost$ U B T | ValidTgts$ Creature.sameName | SpellDescription$ Destroy target creature with the same name as this creature.',
      );
    }

    const jwari = parseCard({
      kind: 'creature',
      id: 'wwk-32',
      name: 'Jwari Shapeshifter',
      rarity: 'rare',
      set: { code: 'WWK', collectorNumber: 32 },
      manaCost: mana({ generic: 1, U: 1 }),
      colors: ['U'],
      subtypes: ['Shapeshifter', 'Ally'],
      power: 0,
      toughness: 0,
      entryReplacement: {
        kind: 'entersAsCopyOfCreature',
        filter: { subtypes: ['Ally'] },
      },
    });
    const jwariOut = transpileCardScript(jwari);
    expect(jwariOut.ok).toBe(true);
    if (jwariOut.ok) {
      expect(jwariOut.value.lines).toContain(
        'SVar:DBCopy:DB$ Clone | Choices$ Creature.Ally+Other | SpellDescription$ You may have CARDNAME enter as a copy of any Ally creature on the battlefield.',
      );
    }

    const occultist = parseCard({
      kind: 'creature',
      id: 'wwk-48',
      name: 'Agadeem Occultist',
      rarity: 'rare',
      set: { code: 'WWK', collectorNumber: 48 },
      manaCost: mana({ generic: 2, B: 1 }),
      colors: ['B'],
      subtypes: ['Human', 'Shaman', 'Ally'],
      power: 0,
      toughness: 2,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: true },
          effects: [
            {
              kind: 'returnFromGraveyard',
              control: 'you',
              target: { kind: 'targetCardInOpponentsGraveyard', filter: { cardTypes: ['creature'] } },
              ifManaValueAtMost: { kind: 'countMatching', whose: 'you', filter: { subtypes: ['Ally'] } },
            },
          ],
        },
      ],
    });
    expect(unlistedFields((occultist.abilities[0] as { effects: readonly Effect[] }).effects[0]!)).toEqual(
      [],
    );
    const occultistOut = transpileCardScript(occultist);
    expect(occultistOut.ok).toBe(true);
    if (occultistOut.ok) {
      expect(occultistOut.value.lines).toContain(
        "A:AB$ ChangeZone | Cost$ T | ValidTgts$ Creature.OppOwn | Origin$ Graveyard | Destination$ Battlefield | GainControl$ True | ConditionCheckSVar$ TargetMV | ConditionSVarCompare$ LEY | SpellDescription$ Put target creature card from an opponent's graveyard onto the battlefield under your control if its mana value is less than or equal to the number of Allies you control.",
      );
      expect(occultistOut.value.lines).toContain('SVar:Y:Count$Valid Ally.YouCtrl');
      expect(occultistOut.value.lines).toContain('SVar:TargetMV:Targeted$CardManaCost');
    }

    const smother = parseCard({
      kind: 'instant',
      id: 'wwk-68',
      name: 'Smother',
      rarity: 'uncommon',
      set: { code: 'WWK', collectorNumber: 68 },
      manaCost: mana({ generic: 1, B: 1 }),
      colors: ['B'],
      effects: [
        {
          kind: 'destroyPermanent',
          target: { kind: 'targetCreature', filter: { maxManaValue: 3 } },
          noRegenerate: true,
        },
      ],
    });
    const smotherOut = transpileCardScript(smother);
    expect(smotherOut.ok).toBe(true);
    if (smotherOut.ok) {
      expect(smotherOut.value.lines).toContain(
        "A:SP$ Destroy | ValidTgts$ Creature.cmcLE3 | NoRegen$ True | SpellDescription$ Destroy target creature with mana value 3 or less. It can't be regenerated.",
      );
    }
  });
});
