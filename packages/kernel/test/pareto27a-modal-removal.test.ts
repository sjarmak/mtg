import {
  mana,
  parseCard,
  STANDARD_POWERSTONE_TOKEN,
  type Card,
  type CreatureCard,
  type InstantCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  hasKeyword,
  legalActions,
  lookupObject,
  powerOf,
  scenario,
  toughnessOf,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { withObjects } from '../src/object-table';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const SET = { code: 'P27', collectorNumber: 1 };

interface SeatSpec {
  readonly battlefield?: readonly Card[];
  readonly hand?: readonly Card[];
  readonly graveyard?: readonly Card[];
  readonly library?: readonly Card[];
}

function setupBoard(spec: {
  readonly players: readonly [SeatSpec, SeatSpec];
  readonly step?: GameState['turn']['step'];
}): ReduceResult {
  const [p0, p1] = spec.players;
  return scenario({
    seed: 'pareto27a-modal-removal',
    active: 0,
    step: spec.step ?? 'precombatMain',
    battlefield: [
      ...(p0.battlefield ?? []).map((card) => ({ card, controller: 0 as const })),
      ...(p1.battlefield ?? []).map((card) => ({ card, controller: 1 as const })),
    ],
    hands: [[...(p0.hand ?? [])], [...(p1.hand ?? [])]],
    graveyards: [[...(p0.graveyard ?? [])], [...(p1.graveyard ?? [])]],
    libraries: [
      [...(p0.library ?? [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND])],
      [...(p1.library ?? [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND])],
    ],
  });
}

function passUntilEmpty(cur: ReduceResult): ReduceResult {
  let current = cur;
  for (let i = 0; i < 20; i += 1) {
    if (current.state.stack.length === 0) break;
    const pass = legalActions(current.state).find((a) => a.type === 'passPriority');
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

describe('Pareto 27A kernel: Conditional modals, Repeatable modes, Extraction, Copies, Quality sweeps & Removal', () => {
  it('Conditional modal (Commander Will): Jeskas Will chooses 1 mode without commander, or both with commander', () => {
    const jeskasWill = parseCard({
      kind: 'sorcery',
      id: 'p27-jeskas-will',
      name: "Jeska's Will",
      manaCost: mana({ generic: 2, R: 1 }),
      colors: ['R'],
      effects: [],
      modes: [
        { effects: [{ kind: 'addManaForOpponentHandSize', color: 'R', target: { kind: 'targetOpponent' } }] },
        { effects: [{ kind: 'exileTopPlayableUntilEndOfTurn', count: 3 }] },
      ],
      conditionalModes: { condition: 'controlCommander', min: 2, max: 2, optional: true },
      rarity: 'rare',
      set: SET,
    }) as SorceryCard;

    // Without commander: only single-mode casts (mode 1 or mode 2, bitmask 0b01 or 0b10), NOT both (0b11 = 3)
    const noCmd = setupBoard({
      players: [
        { battlefield: [MOUNTAIN, MOUNTAIN, MOUNTAIN], hand: [jeskasWill] },
        { hand: [ISLAND, ISLAND, ISLAND] },
      ],
    });
    const willOid = handOidOf(noCmd.state, 0, "Jeska's Will");
    const noCmdModes = new Set(
      legalActions(noCmd.state)
        .filter((a) => a.type === 'castSpell' && a.oid === willOid)
        .map((a) => (a.type === 'castSpell' ? a.mode : undefined)),
    );
    expect(noCmdModes.has(1)).toBe(true);
    expect(noCmdModes.has(2)).toBe(true);
    expect(noCmdModes.has(3)).toBe(false);

    // Cast mode 1 (add R per opponent hand card = 3 R)
    const castMode1 = legalActions(noCmd.state).find(
      (a) => a.type === 'castSpell' && a.oid === willOid && a.mode === 1,
    )!;
    const afterMode1 = passUntilEmpty(apply(noCmd, castMode1));
    expect(afterMode1.state.players[0].pool.R).toBe(3);

    // With commander on battlefield: mode 3 (both modes) becomes legal!
    const cmdCreature = creature('Jeska Commander', 2, 2);
    const withCmdBase = setupBoard({
      players: [
        { battlefield: [MOUNTAIN, MOUNTAIN, MOUNTAIN, cmdCreature], hand: [jeskasWill] },
        { hand: [ISLAND, ISLAND] },
      ],
    });
    const cmdOid = oidOf(withCmdBase.state, 'Jeska Commander');
    const withCmd: ReduceResult = {
      ...withCmdBase,
      state: {
        ...withCmdBase.state,
        commander: {
          cards: [cmdOid, cmdOid],
          casts: [1, 0],
          damage: [
            [0, 0],
            [0, 0],
          ],
          returns: [],
        },
      },
    };
    const willOid2 = handOidOf(withCmd.state, 0, "Jeska's Will");
    const withCmdCastBoth = legalActions(withCmd.state).find(
      (a) => a.type === 'castSpell' && a.oid === willOid2 && a.mode === 3,
    );
    expect(withCmdCastBoth).toBeDefined();
    const afterBoth = passUntilEmpty(apply(withCmd, withCmdCastBoth!));
    expect(afterBoth.state.players[0].pool.R).toBe(2);
    expect(afterBoth.state.exile.length).toBeGreaterThanOrEqual(3);
  });

  it('Conditional modal (Kicker): Inscription of Insight allows 1 mode unkicked and up to all 3 kicked', () => {
    const inscription = parseCard({
      kind: 'sorcery',
      id: 'p27-inscription',
      name: 'Inscription of Insight',
      manaCost: mana({ generic: 3, U: 1 }),
      colors: ['U'],
      kicker: { cost: mana({ generic: 2, U: 2 }) },
      effects: [],
      modes: [
        { effects: [{ kind: 'returnToHand', target: { kind: 'targetCreature', count: 2 } }] },
        {
          effects: [
            { kind: 'scry', count: 2 },
            { kind: 'drawCards', count: 2, target: { kind: 'noTarget' } },
          ],
        },
        {
          effects: [
            {
              kind: 'createTokenEqualToTargetHandSize',
              target: { kind: 'targetPlayer' },
              colors: ['U'],
              subtypes: ['Illusion'],
            },
          ],
        },
      ],
      conditionalModes: { condition: 'kicked', min: 1, max: 3 },
      rarity: 'rare',
      set: SET,
    }) as SorceryCard;

    // With 4 mana (not enough for kicker): only 1-mode casts legal
    const fourMana = setupBoard({
      players: [{ battlefield: [ISLAND, ISLAND, ISLAND, ISLAND], hand: [inscription, PLAINS, PLAINS] }, {}],
    });
    const oid = handOidOf(fourMana.state, 0, 'Inscription of Insight');
    const casts4 = legalActions(fourMana.state).filter((a) => a.type === 'castSpell' && a.oid === oid);
    expect(
      casts4.every((a) => a.type === 'castSpell' && (a.mode === 1 || a.mode === 2 || a.mode === 4)),
    ).toBe(true);

    // Cast mode 3 (bitmask 4) targeting self -> creates 2/2 Illusion (2 cards left in hand)
    const castToken = casts4.find((a) => a.type === 'castSpell' && a.mode === 4)!;
    const afterToken = passUntilEmpty(apply(fourMana, castToken));
    const illusionOid = oidOf(afterToken.state, 'Illusion');
    expect(powerOf(afterToken.state, illusionOid)).toBe(2);
    expect(toughnessOf(afterToken.state, illusionOid)).toBe(2);

    // With 8 mana: kicked multi-mode (e.g. mode 6 = modes 2 + 3) is legal!
    const eightMana = setupBoard({
      players: [
        {
          battlefield: [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND],
          hand: [inscription, PLAINS],
        },
        {},
      ],
    });
    const oid8 = handOidOf(eightMana.state, 0, 'Inscription of Insight');
    const kickedMulti = legalActions(eightMana.state).find(
      (a) => a.type === 'castSpell' && a.oid === oid8 && a.kicked === 1 && a.mode === 6,
    );
    expect(kickedMulti).toBeDefined();
  });

  it('Repeatable modes (CR 700.2d): Righteous Confluence chooses same mode three times (gain 15 life)', () => {
    const confluence = parseCard({
      kind: 'sorcery',
      id: 'p27-righteous-confluence',
      name: 'Righteous Confluence',
      manaCost: mana({ generic: 3, W: 2 }),
      colors: ['W'],
      effects: [],
      modes: [
        {
          effects: [
            {
              kind: 'createToken',
              count: 1,
              token: {
                name: 'Knight',
                power: 2,
                toughness: 2,
                colors: ['W'],
                subtypes: ['Knight'],
                keywords: ['vigilance'],
              },
            },
          ],
        },
        {
          effects: [
            {
              kind: 'exileTarget',
              target: { kind: 'targetPermanent', filter: { cardTypes: ['enchantment'] } },
            },
          ],
        },
        { effects: [{ kind: 'gainLife', amount: 5, target: { kind: 'noTarget' } }] },
      ],
      modeRange: { min: 3, max: 3, allowRepeat: true },
      rarity: 'rare',
      set: SET,
    }) as SorceryCard;

    const cur = setupBoard({
      players: [{ battlefield: [PLAINS, PLAINS, PLAINS, PLAINS, PLAINS], hand: [confluence] }, {}],
    });
    const oid = handOidOf(cur.state, 0, 'Righteous Confluence');
    // Mode tuple (2, 2, 2) in base 3 = 2 + 2*3 + 2*9 = 26 -> gain 15 life!
    const castTripleLife = legalActions(cur.state).find(
      (a) => a.type === 'castSpell' && a.oid === oid && a.mode === 26,
    );
    expect(castTripleLife).toBeDefined();
    const after = passUntilEmpty(apply(cur, castTripleLife!));
    expect(after.state.players[0].life).toBe(35);
  });

  it('CR 201.4 extraction: Dispossess exiles all matching artifact copies from hand, graveyard & library', () => {
    const solRing = parseCard({
      kind: 'artifact',
      id: 'p27-sol-ring',
      name: 'Sol Ring',
      manaCost: mana({ generic: 1 }),
      colors: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'addMana', produces: ['C'], amount: 2 }],
        },
      ],
      rarity: 'uncommon',
      set: SET,
    });
    const dispossess = parseCard({
      kind: 'sorcery',
      id: 'p27-dispossess',
      name: 'Dispossess',
      manaCost: mana({ generic: 2, B: 1 }),
      colors: ['B'],
      effects: [
        {
          kind: 'extractNamedCards',
          nameConstraint: 'artifact',
          target: { kind: 'targetOpponent' },
          maxCount: 'any',
        },
      ],
      rarity: 'rare',
      set: SET,
    }) as SorceryCard;

    const cur = setupBoard({
      players: [
        { battlefield: [SWAMP, SWAMP, SWAMP], hand: [dispossess] },
        { hand: [solRing], graveyard: [solRing], library: [solRing, ISLAND, ISLAND] },
      ],
    });
    const oid = handOidOf(cur.state, 0, 'Dispossess');
    const cast = legalActions(cur.state).find((a) => a.type === 'castSpell' && a.oid === oid)!;
    const after = passUntilEmpty(apply(cur, cast));
    const exiledSolRings = after.state.exile.filter(
      (x) => lookupObject(after.state.objects, x)?.card.name === 'Sol Ring',
    );
    expect(exiledSolRings).toHaveLength(3);
    expect(after.state.players[1].hand).toHaveLength(0);
    expect(after.state.players[1].graveyard).toHaveLength(0);
  });

  it('Hate Mirage & Polymorphous Rush: copy tokens with haste and temporary clone until EOT', () => {
    const big = creature('Colossus', 6, 6);
    const small = creature('Grizzly Bears', 2, 2);
    const hateMirage = parseCard({
      kind: 'sorcery',
      id: 'p27-hate-mirage',
      name: 'Hate Mirage',
      manaCost: mana({ generic: 3, R: 1 }),
      colors: ['R'],
      effects: [
        {
          kind: 'copyTargetsWithHasteExileAtEndStep',
          target: { kind: 'targetCreatureYouDontControl', count: 2 },
          haste: true,
          exileAtEndStep: true,
        },
      ],
      rarity: 'uncommon',
      set: SET,
    }) as SorceryCard;

    const cur = setupBoard({
      players: [
        { battlefield: [MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN, small], hand: [hateMirage] },
        { battlefield: [big] },
      ],
    });
    const oid = handOidOf(cur.state, 0, 'Hate Mirage');
    const bigOid = oidOf(cur.state, 'Colossus');
    const after = passUntilEmpty(
      apply(cur, {
        type: 'castSpell',
        player: 0,
        oid,
        targets: [null],
        multiTargets: { 0: [{ kind: 'permanent', oid: bigOid }] },
      }),
    );
    const myColossus = after.state.battlefield.find(
      (x) =>
        lookupObject(after.state.objects, x)?.controller === 0 &&
        lookupObject(after.state.objects, x)?.card.name === 'Colossus',
    );
    expect(myColossus).toBeDefined();
    expect(hasKeyword(after.state, myColossus!, 'haste')).toBe(true);
    expect(powerOf(after.state, myColossus!)).toBe(6);

    // Polymorphous Rush turns our 2/2 into a 6/6 Colossus until EOT
    const rush = parseCard({
      kind: 'instant',
      id: 'p27-rush',
      name: 'Polymorphous Rush',
      manaCost: mana({ generic: 2, U: 1 }),
      colors: ['U'],
      targetCostIncrease: {
        manaPerTargetBeyondFirst: mana({ generic: 1, U: 1 }),
        printedColorOrder: ['U'],
        printedAbilityWord: 'Strive',
      },
      effects: [
        {
          kind: 'targetsBecomeCopyOfChosenCreature',
          target: { kind: 'targetCreatureYouControl', anyNumber: true },
          copyMode: 'targetsBecomeCopyOfChosen',
        },
      ],
      rarity: 'rare',
      set: SET,
    }) as InstantCard;

    const cur2 = setupBoard({
      players: [{ battlefield: [ISLAND, ISLAND, ISLAND, small], hand: [rush] }, { battlefield: [big] }],
    });
    const smallOid = oidOf(cur2.state, 'Grizzly Bears');
    const rushOid = handOidOf(cur2.state, 0, 'Polymorphous Rush');
    const afterRush = passUntilEmpty(
      apply(cur2, {
        type: 'castSpell',
        player: 0,
        oid: rushOid,
        targets: [null],
        multiTargets: { 0: [{ kind: 'permanent', oid: smallOid }] },
      }),
    );
    expect(powerOf(afterRush.state, smallOid)).toBe(6);
  });

  it('Choose-quality sweep: Extinction Event exiles all creatures of the chosen parity', () => {
    const evenBear = creature('Even Bear', 2, 2, { cost: { generic: 2 } });
    const oddWolf = creature('Odd Wolf', 3, 3, { cost: { generic: 3 } });
    const extinction = parseCard({
      kind: 'sorcery',
      id: 'p27-extinction',
      name: 'Extinction Event',
      manaCost: mana({ generic: 3, B: 1 }),
      colors: ['B'],
      effects: [
        { kind: 'chooseQualitySweep', target: { kind: 'noTarget' }, mode: { kind: 'oddOrEvenExile' } },
      ],
      rarity: 'rare',
      set: SET,
    }) as SorceryCard;

    const cur = setupBoard({
      players: [
        { battlefield: [SWAMP, SWAMP, SWAMP, SWAMP, oddWolf], hand: [extinction] },
        { battlefield: [evenBear] },
      ],
    });
    const oid = handOidOf(cur.state, 0, 'Extinction Event');
    const cast = legalActions(cur.state).find((a) => a.type === 'castSpell' && a.oid === oid)!;
    const after = passUntilEmpty(apply(cur, cast));
    // Opponent had 1 even creature and 0 odd -> chooses even -> Even Bear exiled, Odd Wolf survives!
    expect(
      after.state.exile.some((x) => lookupObject(after.state.objects, x)?.card.name === 'Even Bear'),
    ).toBe(true);
    expect(
      after.state.battlefield.some((x) => lookupObject(after.state.objects, x)?.card.name === 'Odd Wolf'),
    ).toBe(true);
  });

  it('Arbalest Engineers modal ETB creates a tapped Powerstone token on mode 2', () => {
    const engineers = parseCard({
      kind: 'creature',
      id: 'p27-arbalest',
      name: 'Arbalest Engineers',
      manaCost: mana({ generic: 1, R: 1, G: 1 }),
      colors: ['R', 'G'],
      subtypes: ['Human', 'Artificer'],
      power: 2,
      toughness: 2,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [],
          modes: [
            { effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }] },
            {
              effects: [
                {
                  kind: 'chooseTargetAction',
                  target: { kind: 'targetCreature' },
                  action: { kind: 'putPlusOneCounterAndGainKeywords', keywords: ['trample', 'haste'] },
                },
              ],
            },
            {
              effects: [
                {
                  kind: 'createToken',
                  count: 1,
                  token: { ...STANDARD_POWERSTONE_TOKEN, entersTapped: true },
                },
              ],
            },
          ],
        },
      ],
      rarity: 'uncommon',
      set: SET,
    }) as CreatureCard;

    const cur = setupBoard({
      players: [{ battlefield: [MOUNTAIN, FOREST, MOUNTAIN], hand: [engineers] }, {}],
    });
    const oid = handOidOf(cur.state, 0, 'Arbalest Engineers');
    const cast = legalActions(cur.state).find((a) => a.type === 'castSpell' && a.oid === oid)!;
    let next = apply(cur, cast);
    // Resolve creature spell -> ETB modal trigger asks for mode
    for (let i = 0; i < 6; i += 1) {
      const pick = legalActions(next.state).find((a) => a.type === 'chooseTriggerMode' && a.mode === 2);
      if (pick) {
        next = apply(next, pick);
        break;
      }
      const pass = legalActions(next.state).find((a) => a.type === 'passPriority');
      if (!pass) break;
      next = apply(next, pass);
    }
    const after = passUntilEmpty(next);
    const powerstone = after.state.battlefield.find(
      (x) => lookupObject(after.state.objects, x)?.card.name === 'Powerstone',
    );
    expect(powerstone).toBeDefined();
    expect(lookupObject(after.state.objects, powerstone!)?.tapped).toBe(true);
  });

  it('Road of Return puts commander from command zone into hand', () => {
    const road = parseCard({
      kind: 'sorcery',
      id: 'p27-road',
      name: 'Road of Return',
      manaCost: mana({ G: 2 }),
      colors: ['G'],
      effects: [],
      modes: [
        {
          effects: [
            {
              kind: 'chooseTargetAction',
              target: { kind: 'targetCardInYourGraveyard' },
              action: { kind: 'returnPermanentCardFromGraveyardToHandOrTop' },
            },
          ],
        },
        { effects: [{ kind: 'returnCommanderToHand' }] },
      ],
      entwine: { cost: mana({ generic: 2 }), printedReminder: true },
      rarity: 'rare',
      set: SET,
    }) as SorceryCard;

    const cmd = creature('Green Commander', 4, 4);
    const base = setupBoard({
      players: [{ battlefield: [FOREST, FOREST], hand: [road, cmd] }, {}],
    });
    const cmdOid = handOidOf(base.state, 0, 'Green Commander');
    // Move commander to command zone
    const cmdObj = lookupObject(base.state.objects, cmdOid)!;
    const withCmdInZone: ReduceResult = {
      ...base,
      state: {
        ...base.state,
        objects: withObjects(base.state.objects, { [cmdOid]: { ...cmdObj, zone: 'command' } }),
        players: [
          { ...base.state.players[0], hand: base.state.players[0].hand.filter((x) => x !== cmdOid) },
          base.state.players[1],
        ],
        commander: {
          cards: [cmdOid, cmdOid],
          casts: [0, 0],
          damage: [
            [0, 0],
            [0, 0],
          ],
          returns: [],
        },
      },
    };
    const roadOid = handOidOf(withCmdInZone.state, 0, 'Road of Return');
    const castCmdMode = legalActions(withCmdInZone.state).find(
      (a) => a.type === 'castSpell' && a.oid === roadOid && a.mode === 1,
    )!;
    const after = passUntilEmpty(apply(withCmdInZone, castCmdMode));
    expect(after.state.players[0].hand).toContain(cmdOid);
  });

  it('Time to Reflect exiles a creature that blocked a Zombie this turn', () => {
    const zombie = creature('Walking Corpse', 2, 2, { subtypes: ['Zombie'] });
    const blocker = creature('Hill Giant', 3, 3);
    const timeToReflect = parseCard({
      kind: 'instant',
      id: 'p27-ttr',
      name: 'Time to Reflect',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      effects: [
        {
          kind: 'pareto27aRemoval',
          action: 'exile',
          target: { kind: 'targetCreature' },
          rule: { kind: 'blockedOrWasBlockedByFilter', subtype: 'Zombie' },
        },
      ],
      rarity: 'uncommon',
      set: SET,
    }) as InstantCard;

    const base = setupBoard({
      players: [{ battlefield: [PLAINS, zombie], hand: [timeToReflect] }, { battlefield: [blocker] }],
    });
    const zombieOid = oidOf(base.state, 'Walking Corpse');
    const blockerOid = oidOf(base.state, 'Hill Giant');
    const withBlock: ReduceResult = {
      ...base,
      state: {
        ...base.state,
        turn: {
          ...base.state.turn,
          blockedPairsThisTurn: [
            { attackerOid: zombieOid, attackerIncarnation: 0, blockerOid, blockerIncarnation: 0 },
          ],
        },
      },
    };
    const ttrOid = handOidOf(withBlock.state, 0, 'Time to Reflect');
    const cast = legalActions(withBlock.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === ttrOid &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === blockerOid,
    )!;
    const after = passUntilEmpty(apply(withBlock, cast));
    expect(after.state.exile).toContain(blockerOid);
  });
});
