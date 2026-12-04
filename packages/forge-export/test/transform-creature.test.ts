/**
 * Transforming double-faced creatures export in Forge's own DoubleFaced
 * grammar. The expected lines follow Forge 2.0.14's shipped scripts for the
 * same two shapes (an Eldrazi werewolf's `{cost}: Transform` and an Innistrad
 * werewolf's upkeep pair), so a drift from that grammar fails here.
 */
import { parseCard } from '@mtg/dsl';
import { transpileCardScript } from '@mtg/forge-export';
import { describe, expect, it } from 'vitest';

function upkeep(lastTurnSpells: 'none' | 'twoOrMoreByOnePlayer') {
  return {
    kind: 'triggered' as const,
    condition: 'beginningOfEachPlayersUpkeep' as const,
    transformSelf: true as const,
    lastTurnSpells,
    effects: [],
  };
}

function lines(input: unknown): readonly string[] {
  const result = transpileCardScript(parseCard(input));
  if (!result.ok) throw new Error(JSON.stringify(result.rejections));
  return result.value.lines;
}

describe('transforming creature export', () => {
  it('writes an activated transform and a colorless back face', () => {
    expect(
      lines({
        kind: 'creature',
        id: 'tst-1-moss-prowler',
        name: 'Moss Prowler',
        rarity: 'common',
        set: { code: 'TST', collectorNumber: 1 },
        manaCost: { generic: 4, G: 1 },
        colors: ['G'],
        subtypes: ['Werewolf', 'Horror'],
        power: 2,
        toughness: 1,
        abilities: [
          { kind: 'activated', cost: { mana: { generic: 4, G: 1 } }, transformSelf: true, effects: [] },
        ],
        backFace: {
          kind: 'creature',
          name: 'Moss Devourer',
          colors: [],
          subtypes: ['Eldrazi', 'Werewolf'],
          keywords: ['flying'],
          power: 4,
          toughness: 4,
        },
      }),
    ).toEqual([
      'Name:Moss Prowler',
      'ManaCost:4 G',
      'Types:Creature Werewolf Horror',
      'PT:2/1',
      'A:AB$ SetState | Cost$ 4 G | Defined$ Self | Mode$ Transform | SpellDescription$ Transform CARDNAME.',
      'AlternateMode:DoubleFaced',
      'Oracle:{4}{G}: Transform this creature.',
      '',
      'ALTERNATE',
      '',
      'Name:Moss Devourer',
      'ManaCost:no cost',
      'Types:Creature Eldrazi Werewolf',
      'PT:4/4',
      'K:Flying',
      'Oracle:Flying',
    ]);
  });

  it("writes the werewolf pair with Forge's transform and untransform conditions", () => {
    const exported = lines({
      kind: 'creature',
      id: 'tst-2-hamlet-tanner',
      name: 'Hamlet Tanner',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 2 },
      manaCost: { generic: 2, R: 1 },
      colors: ['R'],
      subtypes: ['Human', 'Werewolf'],
      power: 2,
      toughness: 2,
      abilities: [upkeep('none')],
      backFace: {
        kind: 'creature',
        name: 'Tanner of the Moon',
        colors: ['R'],
        subtypes: ['Werewolf'],
        keywords: ['trample'],
        power: 4,
        toughness: 3,
        abilities: [upkeep('twoOrMoreByOnePlayer')],
      },
    });
    const alternate = exported.indexOf('ALTERNATE');
    expect(exported.slice(0, alternate)).toContain(
      'T:Mode$ Phase | Phase$ Upkeep | WerewolfTransformCondition$ True | TriggerZones$ Battlefield | Execute$ TrigTransform0 | TriggerDescription$ At the beginning of each upkeep, if no spells were cast last turn, transform CARDNAME.',
    );
    expect(exported.slice(alternate)).toEqual(
      expect.arrayContaining([
        'Name:Tanner of the Moon',
        'ManaCost:no cost',
        'Colors:red',
        'T:Mode$ Phase | Phase$ Upkeep | WerewolfUntransformCondition$ True | TriggerZones$ Battlefield | Execute$ TrigTransform0 | TriggerDescription$ At the beginning of each upkeep, if a player cast two or more spells last turn, transform CARDNAME.',
        'SVar:TrigTransform0:DB$ SetState | Defined$ Self | Mode$ Transform',
      ]),
    );
    expect(exported.filter((line) => line === 'AlternateMode:DoubleFaced')).toHaveLength(1);
  });
});
