import { describe, expect, it } from 'vitest';
import {
  mana,
  parseCard,
  validateCard,
  type ArtifactCard,
  type Card,
  type CreatureCard,
  type InstantCard,
  type Keyword,
  type SorceryCard,
} from '@mtg/dsl';
import { characteristicsOf, scenario } from '@mtg/kernel';
import { applyEffect } from '../src/effects';
import { beginTrace, playerOf } from '../src/trace';
import { tryObject } from '../src/zones';
import { FOREST, PLAINS } from './cards';
import { oidOf } from './helpers';

const SET = { code: 'P34', collectorNumber: 1 };

function testCreature(
  name: string,
  power: number,
  toughness: number,
  subtypes: readonly string[] = ['Bear'],
  keywords: readonly Keyword[] = [],
): CreatureCard {
  return parseCard({
    id: `p34-${name.toLowerCase().replace(/[^a-z0-9]+/gu, '-')}`,
    name,
    kind: 'creature',
    rarity: 'common',
    set: SET,
    manaCost: mana({ generic: 2 }),
    colors: [],
    subtypes: [...subtypes],
    keywords: [...keywords],
    power,
    toughness,
  }) as CreatureCard;
}

function setupBoard(spec: {
  readonly p0Battlefield?: readonly Card[];
  readonly p1Battlefield?: readonly Card[];
  readonly p0Library?: readonly Card[];
  readonly p1Library?: readonly Card[];
}) {
  return scenario({
    seed: 'pareto34d-modal-equipment',
    active: 0,
    step: 'precombatMain',
    battlefield: [
      ...(spec.p0Battlefield ?? []).map((card) => ({ card, controller: 0 as const })),
      ...(spec.p1Battlefield ?? []).map((card) => ({ card, controller: 1 as const })),
    ],
    hands: [[], []],
    graveyards: [[], []],
    libraries: [
      [...(spec.p0Library ?? [FOREST, FOREST, FOREST, FOREST, FOREST])],
      [...(spec.p1Library ?? [PLAINS, PLAINS, PLAINS, PLAINS, PLAINS])],
    ],
  });
}

const MARK = { eventCount: 0 } as never;

describe('pareto34d modal & equipment kernel execution', () => {
  it('executes budgetedModalAction (Season of Gathering) within budget', () => {
    const bear = testCreature('Test Bear', 3, 3);
    const oppBear = testCreature('Opp Bear', 2, 2);
    const { state } = setupBoard({
      p0Battlefield: [bear],
      p1Battlefield: [oppBear],
    });

    const spell: SorceryCard = parseCard({
      id: 'p34-season-gathering',
      name: 'Season of Gathering',
      kind: 'sorcery',
      rarity: 'mythic',
      set: SET,
      manaCost: mana({ generic: 4, G: 2 }),
      colors: ['G'],
      effects: [
        {
          kind: 'budgetedModalAction',
          budget: 5,
          allowRepeat: true,
          options: [
            { cost: 1, action: 'putCounterVigilanceTrample' },
            { cost: 2, action: 'destroyAllArtifactsOrEnchantments' },
            { cost: 3, action: 'drawEqualGreatestPower' },
          ],
        },
      ],
    }) as SorceryCard;
    expect(validateCard(spell)).toEqual([]);

    const trace = applyEffect(beginTrace(state), oidOf(state, 'Test Bear'), 0, spell.effects[0]!, null, MARK);
    // Chose cost 3 (draw 3 = greatest power) + cost 2 (destroy artifacts/enchantments)
    expect(playerOf(trace.state, 0).hand.length).toBe(3);
  });

  it('executes equipmentTokenAndAttach (Auxiliary Boosters create token & attach)', () => {
    const equip: ArtifactCard = parseCard({
      id: 'p34-aux-boosters',
      name: 'Auxiliary Boosters',
      kind: 'artifact',
      subtypes: ['Equipment'],
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ generic: 4, W: 1 }),
      colors: ['W'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 3 }), tapSelf: false, sacrificeSelf: false },
          effects: [],
          attach: {
            modifications: [
              { kind: 'statBonus', power: 1, toughness: 2 },
              { kind: 'grantKeyword', keyword: 'flying' },
            ],
          },
        },
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'equipmentTokenAndAttach',
              mode: 'createTokenAndAttach',
              power: 2,
              toughness: 2,
              colors: [],
              subtypes: ['Robot'],
              artifact: true,
            },
          ],
        },
      ],
    }) as ArtifactCard;
    expect(validateCard(equip)).toEqual([]);

    const { state } = setupBoard({ p0Battlefield: [equip] });
    const eqId = oidOf(state, 'Auxiliary Boosters');
    const trace = applyEffect(
      beginTrace(state),
      eqId,
      0,
      {
        kind: 'equipmentTokenAndAttach',
        mode: 'createTokenAndAttach',
        power: 2,
        toughness: 2,
        colors: [],
        subtypes: ['Robot'],
        artifact: true,
      },
      null,
      MARK,
    );

    const eqObj = tryObject(trace.state, eqId)!;
    expect(eqObj.attachedTo).not.toBeNull();
    const robot = tryObject(trace.state, eqObj.attachedTo!)!;
    const ch = characteristicsOf(trace.state, robot.oid);
    expect(ch.subtypes).toContain('Robot');
    expect(ch.power).toBe(3);
    expect(ch.toughness).toBe(4);
    expect(ch.keywords).toContain('flying');
  });

  it('executes equipmentHostAction (phaseOutEquipped & pumpEquippedChosenX)', () => {
    const equip: ArtifactCard = parseCard({
      id: 'p34-whip',
      name: 'Demonspine Whip',
      kind: 'artifact',
      subtypes: ['Equipment'],
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ B: 1, R: 1 }),
      colors: ['B', 'R'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [],
          attach: { modifications: [] },
        },
        {
          kind: 'activated',
          cost: { mana: mana({ hasX: true }), tapSelf: false, sacrificeSelf: false },
          effects: [{ kind: 'equipmentHostAction', action: 'pumpEquippedChosenX', countFrom: 'chosenX' }],
        },
      ],
    }) as ArtifactCard;
    expect(validateCard(equip)).toEqual([]);

    const bear = testCreature('Host Bear', 2, 2);
    const { state } = setupBoard({ p0Battlefield: [equip, bear] });
    const eqId = oidOf(state, 'Demonspine Whip');
    const bearId = oidOf(state, 'Host Bear');

    let trace = applyEffect(
      beginTrace(state),
      eqId,
      0,
      { kind: 'equipmentTokenAndAttach', mode: 'attachSelfToTriggeringOrTarget' },
      { kind: 'permanent', oid: bearId },
      MARK,
    );
    trace = applyEffect(
      trace,
      eqId,
      0,
      { kind: 'equipmentHostAction', action: 'pumpEquippedChosenX', countFrom: 'chosenX' },
      null,
      { eventCount: 0 } as never,
      4,
    );
    expect(characteristicsOf(trace.state, bearId).power).toBe(6);
    expect(characteristicsOf(trace.state, bearId).toughness).toBe(2);

    trace = applyEffect(
      trace,
      eqId,
      0,
      { kind: 'equipmentHostAction', action: 'mayTapOrUntapEquipped' },
      null,
      MARK,
    );
    expect(tryObject(trace.state, bearId)?.tapped).toBe(true);
  });

  it('executes equipmentCombatPayoff (putCounterAndProliferate & attacksAloneDrain)', () => {
    const bear = testCreature('Sword Bearer', 2, 2);
    const { state } = setupBoard({ p0Battlefield: [bear] });
    const bearId = oidOf(state, 'Sword Bearer');

    let trace = applyEffect(
      beginTrace(state),
      bearId,
      0,
      { kind: 'equipmentCombatPayoff', payoff: 'putCounterAndProliferate' },
      null,
      MARK,
    );
    expect(tryObject(trace.state, bearId)?.counters.plusOnePlusOne).toBe(2);

    trace = applyEffect(
      trace,
      bearId,
      0,
      { kind: 'equipmentCombatPayoff', payoff: 'attacksAloneDrain', amount: 2 },
      null,
      MARK,
    );
    expect(playerOf(trace.state, 0).life).toBe(22);
    expect(playerOf(trace.state, 1).life).toBe(18);
  });

  it('executes modalBodyAction (gainTwiceXLife & loseAllAbilitiesBase11UntilEot)', () => {
    const oppCreature = testCreature('Big Flyer', 4, 4, ['Bird'], ['flying']);
    const { state } = setupBoard({ p1Battlefield: [oppCreature] });
    const oppId = oidOf(state, 'Big Flyer');

    let trace = applyEffect(
      beginTrace(state),
      oppId,
      0,
      {
        kind: 'modalBodyAction',
        action: 'gainTwiceXLife',
        countFrom: 'chosenX',
        twiceX: true,
        target: { kind: 'targetPlayer' },
      },
      { kind: 'player', player: 0 },
      { eventCount: 0 } as never,
      3,
    );
    expect(playerOf(trace.state, 0).life).toBe(26);

    trace = applyEffect(
      trace,
      oppId,
      0,
      {
        kind: 'modalBodyAction',
        action: 'loseAllAbilitiesBase11UntilEot',
        target: { kind: 'targetCreature' },
      },
      { kind: 'permanent', oid: oppId },
      MARK,
    );
    const ch = characteristicsOf(trace.state, oppId);
    expect(ch.power).toBe(1);
    expect(ch.toughness).toBe(1);
    expect(ch.keywords).toEqual([]);
  });

  it('executes chooseTargetSpellAction (Practiced Tactics party damage)', () => {
    const cleric = testCreature('Party Cleric', 1, 1, ['Human', 'Cleric']);
    const rogue = testCreature('Party Rogue', 1, 1, ['Human', 'Rogue']);
    const oppBear = testCreature('Opp Target', 5, 5);
    const { state } = setupBoard({
      p0Battlefield: [cleric, rogue],
      p1Battlefield: [oppBear],
    });
    const oppId = oidOf(state, 'Opp Target');
    const clericId = oidOf(state, 'Party Cleric');

    const instant: InstantCard = parseCard({
      id: 'p34-practiced-tactics',
      name: 'Practiced Tactics',
      kind: 'instant',
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      effects: [
        {
          kind: 'chooseTargetSpellAction',
          action: 'dealDamageEqualTwiceParty',
          target: { kind: 'targetCreature' },
        },
      ],
    }) as InstantCard;
    expect(validateCard(instant)).toEqual([]);

    const trace = applyEffect(
      beginTrace(state),
      clericId,
      0,
      instant.effects[0]!,
      { kind: 'permanent', oid: oppId },
      MARK,
    );
    expect(tryObject(trace.state, oppId)?.damage).toBe(4);
  });
});
