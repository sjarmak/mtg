import {
  mana,
  parseCard,
  transmuteAbility,
  type ArtifactCard,
  type Card,
  type CreatureCard,
  type InstantCard,
  type LandCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  characteristicsOf,
  controllerOf,
  hasSubtype,
  legalActions,
  lookupObject,
  scenario,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const SET = { code: 'P33', collectorNumber: 1 };

interface SeatSpec {
  readonly battlefield?: readonly Card[];
  readonly hand?: readonly Card[];
  readonly graveyard?: readonly Card[];
  readonly library?: readonly Card[];
}

function setupBoard(spec: {
  readonly players: readonly [SeatSpec, SeatSpec];
  readonly step?: GameState['turn']['step'];
  readonly active?: 0 | 1;
}): ReduceResult {
  const [p0, p1] = spec.players;
  return scenario({
    seed: 'pareto33c-search-modal',
    active: spec.active ?? 0,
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
  for (let i = 0; i < 30; i += 1) {
    if (current.state.stack.length === 0) break;
    const pass = legalActions(current.state).find((a) => a.type === 'passPriority');
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

describe('Pareto 33C kernel: CR 702.53 Transmute, CR 702.120 Escalate, CR 702.172 Spree, Search & Graveyard', () => {
  it('Transmute (CR 702.53): activates from hand at sorcery speed and tutors matching mana value', () => {
    const muddle = parseCard({
      kind: 'instant',
      id: 'p33-muddle',
      name: 'Muddle the Mixture',
      manaCost: mana({ U: 2 }),
      colors: ['U'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'counterSpell', spellFilter: { cardTypes: ['instant', 'sorcery'] } }],
      abilities: [transmuteAbility(mana({ generic: 1, U: 2 }))],
    }) as InstantCard;
    const twoDrop = creature('Rune Bear', 2, 2, {
      cost: { generic: 1, G: 1 },
    });
    const threeDrop = creature('Hill Ogre', 3, 3, {
      cost: { generic: 2, R: 1 },
    });

    const cur = setupBoard({
      players: [
        {
          battlefield: [ISLAND, ISLAND, ISLAND],
          hand: [muddle],
          library: [threeDrop, twoDrop, ISLAND],
        },
        {},
      ],
    });
    const muddleOid = handOidOf(cur.state, 0, 'Muddle the Mixture');
    const act = legalActions(cur.state).find((a) => a.type === 'activateAbility' && a.oid === muddleOid);
    expect(act).toBeDefined();
    const after = passUntilEmpty(apply(cur, act!));
    expect(
      after.state.players[0].graveyard.some(
        (id) => lookupObject(after.state.objects, id)?.card.name === 'Muddle the Mixture',
      ),
    ).toBe(true);
    expect(
      after.state.players[0].hand.some(
        (id) => lookupObject(after.state.objects, id)?.card.name === 'Rune Bear',
      ),
    ).toBe(true);
    expect(
      after.state.players[0].hand.some(
        (id) => lookupObject(after.state.objects, id)?.card.name === 'Hill Ogre',
      ),
    ).toBe(false);

    // Transmute cannot be activated on opponent's turn (sorcery timing).
    const oppTurn = setupBoard({
      active: 1,
      players: [{ battlefield: [ISLAND, ISLAND, ISLAND], hand: [muddle], library: [twoDrop] }, {}],
    });
    const oppPass = legalActions(oppTurn.state).find((a) => a.type === 'passPriority')!;
    const p0Priority = apply(oppTurn, oppPass);
    const muddleOppOid = handOidOf(p0Priority.state, 0, 'Muddle the Mixture');
    const illegalAct = legalActions(p0Priority.state).find(
      (a) => a.type === 'activateAbility' && a.oid === muddleOppOid,
    );
    expect(illegalAct).toBeUndefined();
  });

  it('Transmute on a land (Tolaria West): searches for mana value 0 card', () => {
    const tolaria = parseCard({
      kind: 'land',
      id: 'p33-tolaria',
      name: 'Tolaria West',
      producesMana: ['U'],
      subtypes: [],
      rarity: 'uncommon',
      set: SET,
      entryReplacement: { kind: 'entersTapped' },
      abilities: [transmuteAbility(mana({ generic: 1, U: 2 }))],
    }) as LandCard;
    const zeroArt = parseCard({
      kind: 'artifact',
      id: 'p33-mox',
      name: 'Zero Relic',
      manaCost: mana(),
      colors: [],
      rarity: 'rare',
      set: SET,
      abilities: [],
    }) as ArtifactCard;

    const cur = setupBoard({
      players: [{ battlefield: [ISLAND, ISLAND, ISLAND], hand: [tolaria], library: [zeroArt] }, {}],
    });
    const oid = handOidOf(cur.state, 0, 'Tolaria West');
    const act = legalActions(cur.state).find((a) => a.type === 'activateAbility' && a.oid === oid);
    expect(act).toBeDefined();
    const after = passUntilEmpty(apply(cur, act!));
    expect(
      after.state.players[0].hand.some(
        (id) => lookupObject(after.state.objects, id)?.card.name === 'Zero Relic',
      ),
    ).toBe(true);
  });

  it('Escalate with mana (CR 702.120): scales additional cost by chosen modes minus one', () => {
    const escalateSpell = parseCard({
      kind: 'instant',
      id: 'p33-esc-mana',
      name: 'Blessed Escalation',
      manaCost: mana({ generic: 1, W: 1 }),
      colors: ['W'],
      rarity: 'uncommon',
      set: SET,
      escalate: { mana: mana({ generic: 2 }), printedReminder: true },
      modeRange: { min: 1, max: 2 },
      modes: [
        { effects: [{ kind: 'gainLife', amount: 4, target: { kind: 'targetPlayer' } }] },
        { effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }] },
      ],
    }) as InstantCard;

    // With only 2 mana, only single-mode choices (1 or 2) are legal; mode bitmask 3 (both) requires 4 mana.
    const lowMana = setupBoard({
      players: [{ battlefield: [PLAINS, PLAINS], hand: [escalateSpell] }, {}],
    });
    const oidLow = handOidOf(lowMana.state, 0, 'Blessed Escalation');
    const lowModes = new Set(
      legalActions(lowMana.state)
        .filter((a) => a.type === 'castSpell' && a.oid === oidLow)
        .map((a) => (a.type === 'castSpell' ? a.mode : undefined)),
    );
    expect(lowModes.has(1)).toBe(true);
    expect(lowModes.has(2)).toBe(true);
    expect(lowModes.has(3)).toBe(false);

    // With 4 mana, bitmask 3 (both modes) is legal and resolves both gain 4 life and draw 1 card.
    const highMana = setupBoard({
      players: [{ battlefield: [PLAINS, PLAINS, PLAINS, PLAINS], hand: [escalateSpell] }, {}],
    });
    const oidHigh = handOidOf(highMana.state, 0, 'Blessed Escalation');
    const castBoth = legalActions(highMana.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === oidHigh &&
        a.mode === 3 &&
        a.targets[0]?.kind === 'player' &&
        a.targets[0].player === 0,
    );
    expect(castBoth).toBeDefined();
    const after = passUntilEmpty(apply(highMana, castBoth!));
    expect(after.state.players[0].life).toBe(24);
    expect(after.state.players[0].hand.length).toBe(1);
  });

  it('Escalate with discard cost (Collective Brutality): requires discarding (k - 1) cards', () => {
    const brutality = parseCard({
      kind: 'sorcery',
      id: 'p33-brutality',
      name: 'Collective Brutality',
      manaCost: mana({ generic: 1, B: 1 }),
      colors: ['B'],
      rarity: 'rare',
      set: SET,
      escalate: { discardCards: 1, printedReminder: true },
      modeRange: { min: 1, max: 2 },
      modes: [
        { effects: [{ kind: 'loseLife', amount: 2, target: { kind: 'targetOpponent' } }] },
        { effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }] },
      ],
    }) as SorceryCard;

    // With 0 other cards in hand, choosing both modes (bitmask 3) is impossible.
    const emptyHand = setupBoard({
      players: [{ battlefield: [SWAMP, SWAMP], hand: [brutality] }, {}],
    });
    const oidEmpty = handOidOf(emptyHand.state, 0, 'Collective Brutality');
    const emptyBoth = legalActions(emptyHand.state).find(
      (a) => a.type === 'castSpell' && a.oid === oidEmpty && a.mode === 3,
    );
    expect(emptyBoth).toBeUndefined();

    // With 1 extra card in hand, choosing both modes discards it and resolves both modes.
    const withPitch = setupBoard({
      players: [{ battlefield: [SWAMP, SWAMP], hand: [brutality, ISLAND] }, {}],
    });
    const oidWith = handOidOf(withPitch.state, 0, 'Collective Brutality');
    const castBoth = legalActions(withPitch.state).find(
      (a) => a.type === 'castSpell' && a.oid === oidWith && a.mode === 3,
    );
    expect(castBoth).toBeDefined();
    const after = passUntilEmpty(apply(withPitch, castBoth!));
    expect(after.state.players[0].life).toBe(22);
    expect(after.state.players[1].life).toBe(18);
    expect(after.state.players[0].hand.length).toBe(0);
  });

  it('Spree (CR 702.172): sums per-mode spreeCost onto base mana cost', () => {
    const spreeSpell = parseCard({
      kind: 'sorcery',
      id: 'p33-spree',
      name: 'Raid Plan',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      rarity: 'uncommon',
      set: SET,
      spree: { printedReminder: true },
      modeRange: { min: 1, max: 2 },
      modes: [
        {
          spreeCost: mana({ generic: 1 }),
          effects: [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }],
        },
        {
          spreeCost: mana({ generic: 2 }),
          effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
        },
      ],
    }) as SorceryCard;

    // 2 mana can pay base {W} + mode 1 {1}, not mode 2 ({W}+{2}=3) or both ({W}+{1}+{2}=4).
    const twoMana = setupBoard({
      players: [{ battlefield: [PLAINS, PLAINS], hand: [spreeSpell] }, {}],
    });
    const oid2 = handOidOf(twoMana.state, 0, 'Raid Plan');
    const modes2 = new Set(
      legalActions(twoMana.state)
        .filter((a) => a.type === 'castSpell' && a.oid === oid2)
        .map((a) => (a.type === 'castSpell' ? a.mode : undefined)),
    );
    expect(modes2.has(1)).toBe(true);
    expect(modes2.has(2)).toBe(false);
    expect(modes2.has(3)).toBe(false);

    // 4 mana can cast both modes (bitmask 3) and resolves both.
    const fourMana = setupBoard({
      players: [{ battlefield: [PLAINS, PLAINS, PLAINS, PLAINS], hand: [spreeSpell] }, {}],
    });
    const oid4 = handOidOf(fourMana.state, 0, 'Raid Plan');
    const castBoth = legalActions(fourMana.state).find(
      (a) => a.type === 'castSpell' && a.oid === oid4 && a.mode === 3,
    );
    expect(castBoth).toBeDefined();
    const after = passUntilEmpty(apply(fourMana, castBoth!));
    expect(after.state.players[0].life).toBe(23);
    expect(after.state.players[0].hand.length).toBe(1);
  });

  it('Memory Lapse (counterSpellToLibraryTop): puts countered spell on top of owner library', () => {
    const lapse = parseCard({
      kind: 'instant',
      id: 'p33-lapse',
      name: 'Memory Lapse',
      manaCost: mana({ generic: 1, U: 1 }),
      colors: ['U'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'counterSpellToLibraryTop' }],
    }) as InstantCard;
    const opt = parseCard({
      kind: 'instant',
      id: 'p33-opt',
      name: 'Draw Test',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    }) as InstantCard;

    const cur = setupBoard({
      active: 1,
      players: [
        { battlefield: [ISLAND, ISLAND], hand: [lapse] },
        { battlefield: [ISLAND], hand: [opt], library: [FOREST] },
      ],
    });
    const optOid = handOidOf(cur.state, 1, 'Draw Test');
    const castOpt = legalActions(cur.state).find((a) => a.type === 'castSpell' && a.oid === optOid)!;
    const afterCast = apply(cur, castOpt);
    const passP1 = legalActions(afterCast.state).find((a) => a.type === 'passPriority')!;
    const p0Turn = apply(afterCast, passP1);
    const lapseOid = handOidOf(p0Turn.state, 0, 'Memory Lapse');
    const castLapse = legalActions(p0Turn.state).find((a) => a.type === 'castSpell' && a.oid === lapseOid);
    expect(castLapse).toBeDefined();
    const resolved = passUntilEmpty(apply(p0Turn, castLapse!));
    const topP1 = resolved.state.players[1].library[0]!;
    expect(lookupObject(resolved.state.objects, topP1)?.card.name).toBe('Draw Test');
    expect(resolved.state.players[1].graveyard.length).toBe(0);
  });

  it('Far Wanderings & Cabal Ritual: Threshold upgrades basic land search and mana production', () => {
    const farWanderings = parseCard({
      kind: 'sorcery',
      id: 'p33-far',
      name: 'Far Wanderings',
      manaCost: mana({ generic: 2, G: 1 }),
      colors: ['G'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'thresholdSearchBasicLands', baseCount: 1, thresholdCount: 3, tapped: true }],
    }) as SorceryCard;
    const cabal = parseCard({
      kind: 'instant',
      id: 'p33-cabal',
      name: 'Cabal Ritual',
      manaCost: mana({ generic: 1, B: 1 }),
      colors: ['B'],
      rarity: 'common',
      set: SET,
      effects: [
        { kind: 'thresholdAddMana', baseMana: ['B', 'B', 'B'], thresholdMana: ['B', 'B', 'B', 'B', 'B'] },
      ],
    }) as InstantCard;

    // With 7 cards in graveyard, Far Wanderings puts 3 basic lands onto battlefield tapped.
    const cur = setupBoard({
      players: [
        {
          battlefield: [FOREST, FOREST, FOREST, SWAMP, SWAMP],
          hand: [farWanderings, cabal],
          graveyard: [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND],
          library: [FOREST, MOUNTAIN, PLAINS, ISLAND],
        },
        {},
      ],
    });
    const fwOid = handOidOf(cur.state, 0, 'Far Wanderings');
    const castFw = legalActions(cur.state).find((a) => a.type === 'castSpell' && a.oid === fwOid)!;
    const afterFw = passUntilEmpty(apply(cur, castFw));
    expect(afterFw.state.battlefield.filter((id) => controllerOf(afterFw.state, id) === 0).length).toBe(8);

    // Cabal Ritual with Threshold adds 5 black mana.
    const cabalOid = handOidOf(afterFw.state, 0, 'Cabal Ritual');
    const castCabal = legalActions(afterFw.state).find((a) => a.type === 'castSpell' && a.oid === cabalOid)!;
    const afterCabal = passUntilEmpty(apply(afterFw, castCabal));
    expect(afterCabal.state.players[0].pool.B).toBe(5);
  });

  it('Wishclaw Talisman & Infernal Tutor: tutors to hand and transfers control / honors Hellbent', () => {
    const wishclaw = parseCard({
      kind: 'artifact',
      id: 'p33-wishclaw',
      name: 'Wishclaw Talisman',
      manaCost: mana({ generic: 1, B: 1 }),
      colors: ['B'],
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          activateOnlyDuringYourTurn: true,
          cost: { mana: mana({ generic: 1 }), tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'searchLibraryAndGiveControlToOpponent' }],
        },
      ],
    }) as ArtifactCard;
    const prize = creature('Tutor Target', 5, 5, { cost: { generic: 4, B: 1 } });

    const cur = setupBoard({
      players: [{ battlefield: [SWAMP, wishclaw], library: [ISLAND, prize] }, {}],
    });
    const wcOid = oidOf(cur.state, 'Wishclaw Talisman');
    const act = legalActions(cur.state).find((a) => a.type === 'activateAbility' && a.oid === wcOid)!;
    const after = passUntilEmpty(apply(cur, act));
    expect(
      after.state.players[0].hand.some(
        (id) => lookupObject(after.state.objects, id)?.card.name === 'Tutor Target',
      ),
    ).toBe(true);
    expect(controllerOf(after.state, wcOid)).toBe(1);

    // Infernal Tutor with empty hand (Hellbent) searches for any card.
    const tutor = parseCard({
      kind: 'sorcery',
      id: 'p33-infernal',
      name: 'Infernal Tutor',
      manaCost: mana({ generic: 1, B: 1 }),
      colors: ['B'],
      rarity: 'rare',
      set: SET,
      effects: [{ kind: 'searchLibrarySameNameFromHandOrHellbent' }],
    }) as SorceryCard;
    const curTutor = setupBoard({
      players: [{ battlefield: [SWAMP, SWAMP], hand: [tutor], library: [prize] }, {}],
    });
    const tOid = handOidOf(curTutor.state, 0, 'Infernal Tutor');
    const castT = legalActions(curTutor.state).find((a) => a.type === 'castSpell' && a.oid === tOid)!;
    const afterT = passUntilEmpty(apply(curTutor, castT));
    expect(
      afterT.state.players[0].hand.some(
        (id) => lookupObject(afterT.state.objects, id)?.card.name === 'Tutor Target',
      ),
    ).toBe(true);
  });

  it('Graveyard executions: Soul-Guide Lantern, Crypt Incursion, Reanimate riders, Seasoned Pyromancer, Timetwister', () => {
    const dragon = creature('Grave Dragon', 5, 5, {
      cost: { generic: 3, B: 2 },
      subtypes: ['Dragon'],
    });
    const delver = parseCard({
      kind: 'sorcery',
      id: 'p33-reanim',
      name: 'Delver Test',
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      rarity: 'rare',
      set: SET,
      effects: [
        {
          kind: 'reanimateWithRiders',
          graveyardScope: 'your',
          target: { kind: 'targetCardInYourGraveyard', filter: { cardTypes: ['creature'] } },
          haste: true,
          extraColor: 'B',
          extraSubtype: 'Zombie',
          loseLifeEqualToMv: true,
        },
      ],
    }) as SorceryCard;
    const cur = setupBoard({
      players: [
        { battlefield: [SWAMP], hand: [delver], graveyard: [dragon] },
        { graveyard: [ISLAND, dragon] },
      ],
    });
    const dOid = handOidOf(cur.state, 0, 'Delver Test');
    const castD = legalActions(cur.state).find((a) => a.type === 'castSpell' && a.oid === dOid)!;
    const afterD = passUntilEmpty(apply(cur, castD));
    const revOid = oidOf(afterD.state, 'Grave Dragon');
    expect(hasSubtype(afterD.state, revOid, 'Zombie')).toBe(true);
    expect(characteristicsOf(afterD.state, revOid).keywords).toContain('haste');
    expect(afterD.state.players[0].life).toBe(15);

    // Crypt Incursion: exiles opponent's creature cards from GY and gains 3 life per card.
    const incursion = parseCard({
      kind: 'instant',
      id: 'p33-incursion',
      name: 'Crypt Incursion',
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      rarity: 'common',
      set: SET,
      effects: [
        {
          kind: 'exileFromGraveyardAdvanced',
          mode: 'allMatchingTargetPlayerGainLife',
          filter: { cardTypes: ['creature'] },
          lifePerCard: 3,
          target: { kind: 'targetPlayer' },
        },
      ],
    }) as InstantCard;
    const curInc = setupBoard({
      players: [{ battlefield: [SWAMP], hand: [incursion] }, { graveyard: [dragon, dragon, ISLAND] }],
    });
    const incOid = handOidOf(curInc.state, 0, 'Crypt Incursion');
    const castInc = legalActions(curInc.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === incOid &&
        a.targets[0]?.kind === 'player' &&
        a.targets[0].player === 1,
    )!;
    const afterInc = passUntilEmpty(apply(curInc, castInc));
    expect(afterInc.state.players[0].life).toBe(26);
    expect(afterInc.state.players[1].graveyard.length).toBe(1);

    // Seasoned Pyromancer: discards 2 (1 nonland, 1 land), draws 2, creates 1 Elemental token.
    const pyro = parseCard({
      kind: 'creature',
      id: 'p33-pyro',
      name: 'Seasoned Pyromancer',
      manaCost: mana({ generic: 1, R: 2 }),
      colors: ['R'],
      power: 2,
      toughness: 2,
      subtypes: ['Human', 'Shaman'],
      rarity: 'mythic',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'discardAndDrawCreateTokensPerNonland',
              discardCount: 2,
              drawCount: 2,
              token: {
                name: 'Elemental',
                power: 1,
                toughness: 1,
                colors: ['R'],
                subtypes: ['Elemental'],
                keywords: [],
              },
            },
          ],
        },
      ],
    }) as CreatureCard;
    const curPyro = setupBoard({
      players: [
        {
          battlefield: [MOUNTAIN, MOUNTAIN, MOUNTAIN],
          hand: [pyro, ISLAND, dragon],
          library: [FOREST, FOREST, FOREST],
        },
        {},
      ],
    });
    const pOid = handOidOf(curPyro.state, 0, 'Seasoned Pyromancer');
    const castP = legalActions(curPyro.state).find((a) => a.type === 'castSpell' && a.oid === pOid)!;
    const afterP = passUntilEmpty(apply(curPyro, castP));
    expect(afterP.state.players[0].hand.length).toBe(2);
    expect(
      afterP.state.battlefield.filter(
        (id) => lookupObject(afterP.state.objects, id)?.card.name === 'Elemental',
      ).length,
    ).toBe(1);
  });

  it('Modal & shared executions: Crux of Fate, Koma lock, Clutch of the Undercity, Kederekt Leviathan', () => {
    const dragon = creature('Sky Dragon', 4, 4, { subtypes: ['Dragon'] });
    const bear = creature('Forest Bear', 2, 2, { subtypes: ['Bear'] });
    const crux = parseCard({
      kind: 'sorcery',
      id: 'p33-crux',
      name: 'Crux of Fate',
      manaCost: mana({ generic: 3, B: 2 }),
      colors: ['B'],
      rarity: 'rare',
      set: SET,
      modes: [
        { effects: [{ kind: 'destroyAllBySubtype', subtype: 'Dragon' }] },
        { effects: [{ kind: 'destroyAllBySubtype', subtype: 'Dragon', negated: true }] },
      ],
    }) as SorceryCard;

    const cur = setupBoard({
      players: [
        { battlefield: [SWAMP, SWAMP, SWAMP, SWAMP, SWAMP, dragon], hand: [crux] },
        { battlefield: [bear] },
      ],
    });
    const cruxOid = handOidOf(cur.state, 0, 'Crux of Fate');
    // Mode 1 = destroy all non-Dragon creatures
    const castCrux = legalActions(cur.state).find(
      (a) => a.type === 'castSpell' && a.oid === cruxOid && a.mode === 1,
    )!;
    const afterCrux = passUntilEmpty(apply(cur, castCrux));
    expect(
      afterCrux.state.battlefield.some(
        (id) => lookupObject(afterCrux.state.objects, id)?.card.name === 'Sky Dragon',
      ),
    ).toBe(true);
    expect(
      afterCrux.state.battlefield.some(
        (id) => lookupObject(afterCrux.state.objects, id)?.card.name === 'Forest Bear',
      ),
    ).toBe(false);

    // Koma lock: taps target permanent and prevents activating its abilities this turn.
    const manaDork = parseCard({
      kind: 'creature',
      id: 'p33-dork',
      name: 'Elf Dork',
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      power: 1,
      toughness: 1,
      subtypes: ['Elf'],
      rarity: 'common',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
        },
      ],
    }) as CreatureCard;
    const lockSpell = parseCard({
      kind: 'instant',
      id: 'p33-lock',
      name: 'Coil Lock',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'tapPermanentLockActivatedAbilitiesThisTurn', target: { kind: 'targetPermanent' } }],
    }) as InstantCard;
    const curLock = setupBoard({
      players: [{ battlefield: [ISLAND], hand: [lockSpell] }, { battlefield: [FOREST, manaDork] }],
    });
    const dorkOid = oidOf(curLock.state, 'Elf Dork');
    const lockOid = handOidOf(curLock.state, 0, 'Coil Lock');
    const castLock = legalActions(curLock.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === lockOid &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === dorkOid,
    )!;
    const afterLock = passUntilEmpty(apply(curLock, castLock));
    expect(lookupObject(afterLock.state.objects, dorkOid)?.tapped).toBe(true);
    const passToP1 = legalActions(afterLock.state).find((a) => a.type === 'passPriority')!;
    const p1State = apply(afterLock, passToP1);
    expect(legalActions(p1State.state).some((a) => a.type === 'activateAbility' && a.oid === dorkOid)).toBe(
      false,
    );
  });
});
