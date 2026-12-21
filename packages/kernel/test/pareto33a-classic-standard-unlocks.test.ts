import {
  mana,
  parseCard,
  type ArtifactCard,
  type Card,
  type CreatureCard,
  type InstantCard,
  type PlaneswalkerCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  characteristicsOf,
  controllerOf,
  legalActions,
  lookupObject,
  powerOf,
  scenario,
  toughnessOf,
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
    seed: 'pareto33a-classic-standard-unlocks',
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
  for (let i = 0; i < 40; i += 1) {
    if (current.state.stack.length === 0) break;
    const pass = legalActions(current.state).find((a) => a.type === 'passPriority');
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

function advanceToStep(
  cur: ReduceResult,
  targetStep: GameState['turn']['step'],
  targetActive?: 0 | 1,
): ReduceResult {
  let current = cur;
  for (let i = 0; i < 60; i += 1) {
    if (
      current.state.turn.step === targetStep &&
      (targetActive === undefined || current.state.turn.active === targetActive)
    ) {
      return current;
    }
    const actions = legalActions(current.state);
    const pass =
      actions.find((a) => a.type === 'passPriority') ??
      actions.find((a) => a.type === 'declareAttackers' && a.attackers.length === 0) ??
      actions.find((a) => a.type === 'declareBlockers' && a.blocks.length === 0);
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

describe('Pareto 33A kernel: Classic Standard unlocks, Traps, alt-cost & activated templates', () => {
  it('Stoneforge Mystic: puts an Equipment card from hand onto the battlefield via activated ability', () => {
    const stoneforge = parseCard({
      kind: 'creature',
      id: 'p33-sfm',
      name: 'Stoneforge Mystic',
      manaCost: mana({ generic: 1, W: 1 }),
      colors: ['W'],
      subtypes: ['Kor', 'Artificer'],
      power: 1,
      toughness: 2,
      keywords: [],
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1, W: 1 }), tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'putCardFromHandOntoBattlefield',
              filter: { subtypes: ['Equipment'] },
              optional: true,
            },
          ],
        },
      ],
    }) as CreatureCard;

    const sword = parseCard({
      kind: 'artifact',
      id: 'p33-sword',
      name: 'Batterskull Test',
      manaCost: mana({ generic: 5 }),
      colors: [],
      subtypes: ['Equipment'],
      rarity: 'mythic',
      set: SET,
      abilities: [],
    }) as ArtifactCard;

    let res = setupBoard({
      players: [
        { battlefield: [stoneforge, PLAINS, PLAINS], hand: [sword, creature('Grizzly', 2, 2)] },
        { battlefield: [] },
      ],
    });
    const sfmOid = oidOf(res.state, 'Stoneforge Mystic');
    const act = legalActions(res.state).find(
      (a) => a.type === 'activateAbility' && a.oid === sfmOid && a.abilityIndex === 0,
    );
    expect(act).toBeDefined();
    res = passUntilEmpty(apply(res, act!));
    expect(res.state.turn.awaiting).toBe('resolutionChoice');
    const sfmPick = legalActions(res.state).find(
      (a) => a.type === 'answerResolutionChoice' && a.option.startsWith('hand:'),
    );
    expect(sfmPick).toBeDefined();
    res = passUntilEmpty(apply(res, sfmPick!));
    expect(
      res.state.battlefield.some(
        (oid) => lookupObject(res.state.objects, oid)?.card.name === 'Batterskull Test',
      ),
    ).toBe(true);
    expect(res.state.players[0].hand.length).toBe(1);
  });

  it('Renounce the Guilds: each player sacrifices a multicolored permanent, sparing monocolored permanents', () => {
    const renounce = parseCard({
      kind: 'instant',
      id: 'p33-renounce',
      name: 'Renounce the Guilds',
      manaCost: mana({ generic: 1, W: 1 }),
      colors: ['W'],
      rarity: 'rare',
      set: SET,
      effects: [
        {
          kind: 'sacrificePermanent',
          count: 1,
          players: 'eachPlayer',
          filter: { multicolored: true },
          target: { kind: 'noTarget' },
        },
      ],
    }) as InstantCard;

    const mono = creature('Monocolored Bear', 2, 2, { cost: { W: 1 } });
    const goldA = creature('Azorius Knight', 2, 2, { cost: { W: 1, U: 1 } });
    const goldB = creature('Golgari Troll', 3, 3, { cost: { B: 1, G: 1 } });

    let res = setupBoard({
      players: [
        { battlefield: [PLAINS, PLAINS, mono, goldA], hand: [renounce] },
        { battlefield: [creature('Red Goblin', 1, 1, { cost: { R: 1 } }), goldB] },
      ],
    });
    const renounceOid = handOidOf(res.state, 0, 'Renounce the Guilds');
    res = passUntilEmpty(apply(res, { type: 'castSpell', player: 0, oid: renounceOid, targets: [null] }));
    const onBoard = res.state.battlefield.map((oid) => lookupObject(res.state.objects, oid)?.card.name);
    expect(onBoard).toContain('Monocolored Bear');
    expect(onBoard).toContain('Red Goblin');
    expect(onBoard).not.toContain('Azorius Knight');
    expect(onBoard).not.toContain('Golgari Troll');
  });

  it('Searing Blaze: requires a controlled creature target and upgrades from 1 to 3 damage with Landfall', () => {
    const blaze = parseCard({
      kind: 'instant',
      id: 'p33-blaze',
      name: 'Searing Blaze',
      manaCost: mana({ R: 2 }),
      colors: ['R'],
      rarity: 'common',
      set: SET,
      effects: [
        {
          kind: 'dealDamageToPlayerOrPlaneswalkerAndControlledCreature',
          target: { kind: 'targetPlayerOrPlaneswalker' },
          amount: 1,
          enhancedAmount: 3,
          enhancedCondition: { kind: 'landEnteredThisTurn' },
          abilityWord: 'Landfall',
        },
      ],
    }) as InstantCard;

    // 1. Opponent has no creature -> Searing Blaze cannot legally target opponent.
    const emptyOpp = setupBoard({
      players: [{ battlefield: [MOUNTAIN, MOUNTAIN], hand: [blaze] }, { battlefield: [] }],
    });
    expect(
      legalActions(emptyOpp.state).some(
        (a) => a.type === 'castSpell' && a.targets.some((t) => t?.kind === 'player' && t.player === 1),
      ),
    ).toBe(false);

    // 2. Without Landfall -> deals 1 to opponent and 1 to opponent's 3/3 creature (survives).
    let noLandfall = setupBoard({
      players: [
        { battlefield: [MOUNTAIN, MOUNTAIN], hand: [blaze] },
        { battlefield: [creature('Hill Giant', 3, 3, { cost: { R: 1 } })] },
      ],
    });
    const blaze1 = handOidOf(noLandfall.state, 0, 'Searing Blaze');
    noLandfall = passUntilEmpty(
      apply(noLandfall, {
        type: 'castSpell',
        player: 0,
        oid: blaze1,
        targets: [{ kind: 'player', player: 1 }],
      }),
    );
    expect(noLandfall.state.players[1].life).toBe(19);
    const giantOid = oidOf(noLandfall.state, 'Hill Giant');
    expect(lookupObject(noLandfall.state.objects, giantOid)?.damage).toBe(1);

    // 3. With Landfall -> play a Mountain first, then cast Searing Blaze -> deals 3 to both (kills 3/3)!
    let withLandfall = setupBoard({
      players: [
        { battlefield: [MOUNTAIN], hand: [MOUNTAIN, blaze] },
        { battlefield: [creature('Hill Giant', 3, 3, { cost: { R: 1 } })] },
      ],
    });
    const mtnHand = handOidOf(withLandfall.state, 0, 'Mountain');
    withLandfall = apply(withLandfall, { type: 'playLand', player: 0, oid: mtnHand });
    const blaze2 = handOidOf(withLandfall.state, 0, 'Searing Blaze');
    withLandfall = passUntilEmpty(
      apply(withLandfall, {
        type: 'castSpell',
        player: 0,
        oid: blaze2,
        targets: [{ kind: 'player', player: 1 }],
      }),
    );
    expect(withLandfall.state.players[1].life).toBe(17);
    expect(
      withLandfall.state.battlefield.some(
        (oid) => lookupObject(withLandfall.state.objects, oid)?.card.name === 'Hill Giant',
      ),
    ).toBe(false);
  });

  it('Refraction Trap: unlocks {W} alt cost after opponent red instant, prevents up to 3 from chosen source, and retaliates', () => {
    const trap = parseCard({
      kind: 'instant',
      id: 'p33-refraction',
      name: 'Refraction Trap',
      manaCost: mana({ generic: 3, W: 1 }),
      colors: ['W'],
      subtypes: ['Trap'],
      rarity: 'uncommon',
      set: SET,
      alternativeCost: {
        kind: 'conditionalMana',
        condition: {
          kind: 'opponentCastMatchingSpellThisTurn',
          color: 'R',
          cardTypes: ['instant', 'sorcery'],
        },
        mana: mana({ W: 1 }),
      },
      effects: [
        {
          kind: 'preventNextDamageFromChosenSourceToYouAndPermanentsAndRetaliate',
          amount: 3,
          target: { kind: 'anyTarget' },
        },
      ],
    }) as InstantCard;

    const lavaAxe = parseCard({
      kind: 'instant',
      id: 'p33-burn5',
      name: 'Big Burn',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'dealDamage', amount: 5, target: { kind: 'anyTarget' } }],
    }) as InstantCard;

    // Before opponent casts a red instant, player 1 with only 1 Plains cannot cast Refraction Trap.
    let res = setupBoard({
      players: [
        { battlefield: [MOUNTAIN], hand: [lavaAxe] },
        { battlefield: [PLAINS], hand: [trap] },
      ],
    });
    // Player 0 casts Big Burn targeting player 1 -> passes priority to player 1.
    const burnOid = handOidOf(res.state, 0, 'Big Burn');
    res = apply(res, {
      type: 'castSpell',
      player: 0,
      oid: burnOid,
      targets: [{ kind: 'player', player: 1 }],
    });
    res = apply(res, { type: 'passPriority', player: 0 });

    // Now player 1 can cast Refraction Trap for {W} targeting player 0!
    const trapCast = legalActions(res.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.castingCost === 'alternative' &&
        a.targets.some((t) => t?.kind === 'player' && t.player === 0),
    );
    expect(trapCast).toBeDefined();
    res = passUntilEmpty(apply(res, trapCast!));
    // Big Burn deals 5 to player 1 -> 3 prevented, 2 dealt (player 1 at 18); Refraction Trap deals 3 to player 0 (at 17).
    expect(res.state.players[1].life).toBe(18);
    expect(res.state.players[0].life).toBe(17);
  });

  it('Commander free-spell cycle (Obscuring Haze) & Snuff Out / Mine Collapse / Once Upon a Time / Sunscour alt costs', () => {
    const haze = parseCard({
      kind: 'instant',
      id: 'p33-haze',
      name: 'Obscuring Haze',
      manaCost: mana({ generic: 2, G: 1 }),
      colors: ['G'],
      rarity: 'rare',
      set: SET,
      alternativeCost: {
        kind: 'conditionalMana',
        condition: { kind: 'controlsCommander' },
        mana: mana({}),
        withoutPayingManaCost: true,
      },
      effects: [{ kind: 'preventAllDamageByOpponentsCreaturesThisTurn' }],
    }) as InstantCard;

    const snuffOut = parseCard({
      kind: 'instant',
      id: 'p33-snuff',
      name: 'Snuff Out',
      manaCost: mana({ generic: 3, B: 1 }),
      colors: ['B'],
      rarity: 'common',
      set: SET,
      alternativeCost: {
        kind: 'payLife',
        payLife: 4,
        condition: { kind: 'controlsBasicLandType', subtype: 'Swamp' },
      },
      effects: [
        {
          kind: 'destroyPermanent',
          target: { kind: 'targetCreature', filter: { excludeColors: ['B'] } },
          noRegenerate: true,
        },
      ],
    }) as InstantCard;

    const ouat = parseCard({
      kind: 'instant',
      id: 'p33-ouat',
      name: 'Once Upon a Time',
      manaCost: mana({ generic: 1, G: 1 }),
      colors: ['G'],
      rarity: 'rare',
      set: SET,
      alternativeCost: {
        kind: 'conditionalMana',
        condition: { kind: 'firstSpellCastThisGame' },
        mana: mana({}),
        withoutPayingManaCost: true,
        printedItInsteadOfThisSpell: true,
      },
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    }) as InstantCard;

    const sunscour = parseCard({
      kind: 'sorcery',
      id: 'p33-sunscour',
      name: 'Sunscour',
      manaCost: mana({ generic: 5, W: 2 }),
      colors: ['W'],
      rarity: 'rare',
      set: SET,
      alternativeCost: { kind: 'exileFromHand', color: 'W', count: 2 },
      effects: [
        {
          kind: 'destroyPermanent',
          scope: 'allPermanents',
          scopeFilter: { cardTypes: ['creature'] },
          target: { kind: 'noTarget' },
        },
      ],
    }) as SorceryCard;

    // 1. Snuff Out: with Swamp and 0 mana available, can cast for 4 life and destroys nonblack creature.
    let snuffRes = setupBoard({
      players: [
        { battlefield: [SWAMP], hand: [snuffOut] },
        { battlefield: [creature('White Knight', 2, 2, { cost: { W: 1 } })] },
      ],
    });
    const snuffAct = legalActions(snuffRes.state).find(
      (a) => a.type === 'castSpell' && a.castingCost === 'alternative',
    );
    expect(snuffAct).toBeDefined();
    snuffRes = passUntilEmpty(apply(snuffRes, snuffAct!));
    expect(snuffRes.state.players[0].life).toBe(16);
    expect(snuffRes.state.battlefield.length).toBe(1); // Only Swamp left

    // 2. Once Upon a Time: free on first spell of game, NOT free on second copy.
    let ouatRes = setupBoard({
      players: [{ battlefield: [], hand: [ouat, ouat] }, { battlefield: [] }],
    });
    const firstFree = legalActions(ouatRes.state).find(
      (a) => a.type === 'castSpell' && a.castingCost === 'alternative',
    );
    expect(firstFree).toBeDefined();
    ouatRes = passUntilEmpty(apply(ouatRes, firstFree!));
    const secondFree = legalActions(ouatRes.state).find(
      (a) => a.type === 'castSpell' && a.castingCost === 'alternative',
    );
    expect(secondFree).toBeUndefined();

    // 3. Sunscour: requires 2 white cards in hand to exile and destroys all creatures.
    let sunRes = setupBoard({
      players: [
        {
          battlefield: [],
          hand: [
            sunscour,
            creature('W1', 1, 1, { cost: { W: 1 } }),
            creature('W2', 1, 1, { cost: { W: 1 } }),
          ],
        },
        { battlefield: [creature('Bear', 2, 2, { cost: { G: 1 } })] },
      ],
    });
    const sunAct = legalActions(sunRes.state).find(
      (a) => a.type === 'castSpell' && a.castingCost === 'alternative',
    );
    expect(sunAct).toBeDefined();
    expect(sunAct?.type === 'castSpell' ? sunAct.exiles?.length : 0).toBe(2);
    sunRes = passUntilEmpty(apply(sunRes, sunAct!));
    expect(sunRes.state.exile.length).toBe(2);
    expect(sunRes.state.battlefield.length).toBe(0);

    // 4. Obscuring Haze: casting with commander prevents opponent creature combat damage.
    const cmdr = creature('Commander Hero', 3, 3, { cost: { G: 1 } });
    let hazeRes = setupBoard({
      players: [
        { battlefield: [cmdr], hand: [haze] },
        { battlefield: [creature('Opp Beast', 4, 4, { cost: { R: 1 } })] },
      ],
    });
    const cmdrOid = oidOf(hazeRes.state, 'Commander Hero');
    // Register cmdrOid as player 0's commander.
    hazeRes = {
      ...hazeRes,
      state: {
        ...hazeRes.state,
        commander: {
          cards: [cmdrOid, cmdrOid],
          casts: [0, 0],
          damage: [
            [0, 0],
            [0, 0],
          ],
          returns: [],
        },
      },
    };
    const hazeAct = legalActions(hazeRes.state).find(
      (a) => a.type === 'castSpell' && a.castingCost === 'alternative',
    );
    expect(hazeAct).toBeDefined();
    hazeRes = passUntilEmpty(apply(hazeRes, hazeAct!));
    expect(hazeRes.state.turn.preventAllDamageByOpponentsCreatures).toContain(0);
  });

  it('Stone Idol Trap: reduces cost per attacking creature and exiles token at controller next end step', () => {
    const stoneIdol = parseCard({
      kind: 'instant',
      id: 'p33-stone-idol',
      name: 'Stone Idol Trap',
      manaCost: mana({ generic: 5, R: 1 }),
      colors: ['R'],
      subtypes: ['Trap'],
      rarity: 'rare',
      set: SET,
      selfCostReduction: { amount: 1, forEachAttackingCreatureAny: true },
      effects: [
        {
          kind: 'createTokenExileAtYourNextEndStep',
          token: {
            name: 'Construct',
            power: 6,
            toughness: 12,
            colors: [],
            subtypes: ['Construct'],
            keywords: ['trample'],
            artifact: true,
          },
        },
      ],
    }) as InstantCard;

    let res = setupBoard({
      players: [
        {
          battlefield: [
            creature('A1', 2, 2, { cost: { R: 1 } }),
            creature('A2', 2, 2, { cost: { R: 1 } }),
            creature('A3', 2, 2, { cost: { R: 1 } }),
          ],
        },
        { battlefield: [MOUNTAIN, MOUNTAIN, MOUNTAIN], hand: [stoneIdol] },
      ],
      active: 0,
      step: 'declareAttackers',
    });
    const atkAct = legalActions(res.state).find(
      (a) => a.type === 'declareAttackers' && a.attackers.length === 3,
    );
    expect(atkAct).toBeDefined();
    res = apply(res, atkAct!);
    res = apply(res, { type: 'passPriority', player: 0 });
    // Cost reduced by 3 -> {2}{R}, payable with 3 Mountains!
    const idolCast = legalActions(res.state).find((a) => a.type === 'castSpell');
    expect(idolCast).toBeDefined();
    res = passUntilEmpty(apply(res, idolCast!));
    expect(
      res.state.battlefield.some((oid) => lookupObject(res.state.objects, oid)?.card.name === 'Construct'),
    ).toBe(true);
    // Advance to player 0's end step -> token must STAY (it exiles at player 1's next end step!).
    res = advanceToStep(res, 'end', 0);
    expect(
      res.state.battlefield.some((oid) => lookupObject(res.state.objects, oid)?.card.name === 'Construct'),
    ).toBe(true);
    // Advance to player 1's end step -> token is exiled!
    res = advanceToStep(res, 'end', 1);
    expect(
      res.state.battlefield.some((oid) => lookupObject(res.state.objects, oid)?.card.name === 'Construct'),
    ).toBe(false);
  });

  it('Top activated templates: Emry, Giver of Runes, Jolrael, Tasigur, Mayael, Thoughtpicker Witch, Jazal, Droning Bureaucrats, en-Kor, Planebound', () => {
    // 1. Emry grants cast permission for target artifact in graveyard
    const emry = parseCard({
      kind: 'creature',
      id: 'p33-emry',
      name: 'Emry',
      manaCost: mana({ generic: 2, U: 1 }),
      colors: ['U'],
      subtypes: ['Merfolk', 'Wizard'],
      power: 1,
      toughness: 2,
      keywords: [],
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'grantCastTargetGraveyardCardThisTurn',
              target: { kind: 'targetCardInYourGraveyard', filter: { cardTypes: ['artifact'] } },
            },
          ],
        },
      ],
    }) as CreatureCard;
    const bauble = parseCard({
      kind: 'artifact',
      id: 'p33-bauble',
      name: 'Bauble',
      manaCost: mana({ generic: 0 }),
      colors: [],
      rarity: 'common',
      set: SET,
      abilities: [],
    }) as ArtifactCard;
    let emryRes = setupBoard({
      players: [{ battlefield: [emry], graveyard: [bauble] }, { battlefield: [] }],
    });
    const emryOid = oidOf(emryRes.state, 'Emry');
    const emryAct = legalActions(emryRes.state).find(
      (a) => a.type === 'activateAbility' && a.oid === emryOid,
    );
    expect(emryAct).toBeDefined();
    emryRes = passUntilEmpty(apply(emryRes, emryAct!));
    const castBauble = legalActions(emryRes.state).find((a) => a.type === 'castSpell');
    expect(castBauble).toBeDefined();
    emryRes = passUntilEmpty(apply(emryRes, castBauble!));
    expect(
      emryRes.state.battlefield.some(
        (oid) => lookupObject(emryRes.state.objects, oid)?.card.name === 'Bauble',
      ),
    ).toBe(true);

    // 2. Giver of Runes grants protection until end of turn
    const giver = parseCard({
      kind: 'creature',
      id: 'p33-giver',
      name: 'Giver of Runes',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      subtypes: ['Kor', 'Cleric'],
      power: 1,
      toughness: 2,
      keywords: [],
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'grantProtectionFromColorlessOrChosenColorUntilEot',
              target: { kind: 'targetCreatureYouControl', excludeSource: true },
            },
          ],
        },
      ],
    }) as CreatureCard;
    let giverRes = setupBoard({
      players: [
        { battlefield: [giver, creature('Ally', 2, 2, { cost: { W: 1 } })] },
        { battlefield: [creature('Red Threat', 3, 3, { cost: { R: 1 } })] },
      ],
    });
    const giverOid = oidOf(giverRes.state, 'Giver of Runes');
    const allyOid = oidOf(giverRes.state, 'Ally');
    const giverAct = legalActions(giverRes.state).find(
      (a) => a.type === 'activateAbility' && a.oid === giverOid,
    );
    expect(giverAct).toBeDefined();
    giverRes = passUntilEmpty(apply(giverRes, giverAct!));
    const allyChars = characteristicsOf(giverRes.state, allyOid);
    expect(allyChars?.keywordAbilities.some((k) => k.kind === 'protection')).toBe(true);

    // 3. Jolrael sets base P/T to hand size
    const jolrael = parseCard({
      kind: 'creature',
      id: 'p33-jolrael',
      name: 'Jolrael',
      manaCost: mana({ generic: 1, G: 1 }),
      colors: ['G'],
      subtypes: ['Human', 'Druid'],
      power: 1,
      toughness: 2,
      keywords: [],
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ G: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [{ kind: 'setControlledCreaturesBasePtEqualToHandSizeUntilEot' }],
        },
      ],
    }) as CreatureCard;
    let jolRes = setupBoard({
      players: [
        { battlefield: [jolrael, FOREST], hand: [FOREST, FOREST, FOREST, FOREST] },
        { battlefield: [] },
      ],
    });
    const jolOid = oidOf(jolRes.state, 'Jolrael');
    const jolAct = legalActions(jolRes.state).find((a) => a.type === 'activateAbility' && a.oid === jolOid);
    jolRes = passUntilEmpty(apply(jolRes, jolAct!));
    expect(powerOf(jolRes.state, jolOid)).toBe(4);
    expect(toughnessOf(jolRes.state, jolOid)).toBe(4);

    // 4. Tasigur mills 2 and returns a nonland card from graveyard to hand
    const tasigur = parseCard({
      kind: 'creature',
      id: 'p33-tasigur',
      name: 'Tasigur',
      manaCost: mana({ generic: 5, B: 1 }),
      colors: ['B'],
      subtypes: ['Human', 'Shaman'],
      power: 4,
      toughness: 5,
      keywords: [],
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ G: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [{ kind: 'millThenOpponentReturnsNonlandFromYourGraveyardToHand', millCount: 2 }],
        },
      ],
    }) as CreatureCard;
    let tasRes = setupBoard({
      players: [
        {
          battlefield: [tasigur, FOREST],
          library: [creature('Milled Elf', 1, 1, { cost: { G: 1 } }), ISLAND, ISLAND],
        },
        { battlefield: [] },
      ],
    });
    const tasOid = oidOf(tasRes.state, 'Tasigur');
    const tasAct = legalActions(tasRes.state).find((a) => a.type === 'activateAbility' && a.oid === tasOid);
    tasRes = passUntilEmpty(apply(tasRes, tasAct!));
    expect(tasRes.state.players[0].hand.length).toBe(1);
    expect(tasRes.state.players[0].graveyard.length).toBe(1);

    // 5. Mayael puts power >= 5 creature from top 5 onto battlefield
    const mayael = parseCard({
      kind: 'creature',
      id: 'p33-mayael',
      name: 'Mayael',
      manaCost: mana({ R: 1, G: 1, W: 1 }),
      colors: ['R', 'G', 'W'],
      subtypes: ['Elf', 'Shaman'],
      power: 2,
      toughness: 3,
      keywords: [],
      rarity: 'mythic',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'lookAtTopMayPutMatchingCreatureOntoBattlefield', count: 5, minPower: 5 }],
        },
      ],
    }) as CreatureCard;
    let mayaelRes = setupBoard({
      players: [
        {
          battlefield: [mayael],
          library: [
            ISLAND,
            creature('Small', 2, 2, { cost: { G: 1 } }),
            creature('Behemoth', 6, 6, { cost: { G: 1 } }),
            ISLAND,
            ISLAND,
          ],
        },
        { battlefield: [] },
      ],
    });
    const mayaelOid = oidOf(mayaelRes.state, 'Mayael');
    const mayaelAct = legalActions(mayaelRes.state).find(
      (a) => a.type === 'activateAbility' && a.oid === mayaelOid,
    );
    mayaelRes = passUntilEmpty(apply(mayaelRes, mayaelAct!));
    expect(mayaelRes.state.turn.awaiting).toBe('resolutionChoice');
    const mayaelPick = legalActions(mayaelRes.state).find(
      (a) => a.type === 'answerResolutionChoice' && a.option.startsWith('bf:'),
    );
    expect(mayaelPick).toBeDefined();
    mayaelRes = passUntilEmpty(apply(mayaelRes, mayaelPick!));
    expect(
      mayaelRes.state.battlefield.some(
        (oid) => lookupObject(mayaelRes.state.objects, oid)?.card.name === 'Behemoth',
      ),
    ).toBe(true);
    expect(controllerOf(mayaelRes.state, oidOf(mayaelRes.state, 'Behemoth'))).toBe(0);

    // 6. Planebound Accomplice cheats planeswalker into play and sacrifices it at end step
    const accomplice = parseCard({
      kind: 'creature',
      id: 'p33-planebound',
      name: 'Planebound Accomplice',
      manaCost: mana({ generic: 2, R: 1 }),
      colors: ['R'],
      subtypes: ['Human', 'Wizard'],
      power: 1,
      toughness: 3,
      keywords: [],
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ R: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'putCardFromHandWithDelayedSacrifice',
              filter: { cardTypes: ['planeswalker'] },
              optional: true,
            },
          ],
        },
      ],
    }) as CreatureCard;
    const walker = parseCard({
      kind: 'planeswalker',
      id: 'p33-walker',
      name: 'Test Walker',
      manaCost: mana({ generic: 3, R: 1 }),
      colors: ['R'],
      subtypes: ['Chandra'],
      startingLoyalty: 4,
      rarity: 'mythic',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          loyaltyCost: 1,
          cost: { mana: mana({}), tapSelf: false, sacrificeSelf: false },
          effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
        },
      ],
    }) as PlaneswalkerCard;
    let pbRes = setupBoard({
      players: [{ battlefield: [accomplice, MOUNTAIN], hand: [walker] }, { battlefield: [] }],
    });
    const pbOid = oidOf(pbRes.state, 'Planebound Accomplice');
    const pbAct = legalActions(pbRes.state).find((a) => a.type === 'activateAbility' && a.oid === pbOid);
    pbRes = passUntilEmpty(apply(pbRes, pbAct!));
    expect(pbRes.state.turn.awaiting).toBe('resolutionChoice');
    const pbPick = legalActions(pbRes.state).find(
      (a) => a.type === 'answerResolutionChoice' && a.option.startsWith('hand:'),
    );
    expect(pbPick).toBeDefined();
    pbRes = passUntilEmpty(apply(pbRes, pbPick!));
    expect(
      pbRes.state.battlefield.some(
        (oid) => lookupObject(pbRes.state.objects, oid)?.card.name === 'Test Walker',
      ),
    ).toBe(true);
    pbRes = advanceToStep(pbRes, 'end', 0);
    expect(
      pbRes.state.battlefield.some(
        (oid) => lookupObject(pbRes.state.objects, oid)?.card.name === 'Test Walker',
      ),
    ).toBe(false);

    // 7. En-Kor redirects damage from self to another controlled creature
    const nomads = parseCard({
      kind: 'creature',
      id: 'p33-nomads',
      name: 'Nomads en-Kor',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      subtypes: ['Kor', 'Soldier'],
      power: 1,
      toughness: 1,
      keywords: [],
      rarity: 'common',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'redirectNextDamageFromSelfToTargetCreatureThisTurn',
              amount: 1,
              target: { kind: 'targetCreatureYouControl' },
            },
          ],
        },
      ],
    }) as CreatureCard;
    const ping = parseCard({
      kind: 'instant',
      id: 'p33-ping',
      name: 'Ping',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
    }) as InstantCard;
    let korRes = setupBoard({
      players: [
        { battlefield: [nomads, creature('Tough Ally', 0, 4, { cost: { W: 1 } }), MOUNTAIN], hand: [ping] },
        { battlefield: [] },
      ],
    });
    const nomadsOid = oidOf(korRes.state, 'Nomads en-Kor');
    const toughOid = oidOf(korRes.state, 'Tough Ally');
    const korAct = legalActions(korRes.state).find(
      (a) =>
        a.type === 'activateAbility' &&
        a.oid === nomadsOid &&
        a.targets.some((t) => t?.kind === 'permanent' && t.oid === toughOid),
    );
    expect(korAct).toBeDefined();
    korRes = passUntilEmpty(apply(korRes, korAct!));
    const pingOid = handOidOf(korRes.state, 0, 'Ping');
    korRes = passUntilEmpty(
      apply(korRes, {
        type: 'castSpell',
        player: 0,
        oid: pingOid,
        targets: [{ kind: 'permanent', oid: nomadsOid }],
      }),
    );
    // Nomads survives (0 damage); Tough Ally absorbed the redirected 1 damage!
    expect(lookupObject(korRes.state.objects, nomadsOid)?.zone).toBe('battlefield');
    expect(lookupObject(korRes.state.objects, toughOid)?.damage).toBe(1);
  });

  it('Nemesis Trap, Jazal Goldmane, Thoughtpicker Witch, Thoughtcutter Agent, and Droning Bureaucrats', () => {
    // 1. Nemesis Trap: white attacker unlocks {B}{B} alt cost, exiles attacker, makes token copy, exiles copy at end step
    const nemesis = parseCard({
      kind: 'instant',
      id: 'p33-nemesis',
      name: 'Nemesis Trap',
      manaCost: mana({ generic: 4, B: 2 }),
      colors: ['B'],
      subtypes: ['Trap'],
      rarity: 'uncommon',
      set: SET,
      alternativeCost: {
        kind: 'conditionalMana',
        condition: { kind: 'attackingCreatureMatches', colors: ['W'] },
        mana: mana({ B: 2 }),
      },
      effects: [
        {
          kind: 'exileTargetAndCreateDelayedExileTokenCopy',
          target: { kind: 'targetCreature', filter: { combat: 'attacking' } },
        },
      ],
    }) as InstantCard;
    let nemRes = setupBoard({
      players: [
        { battlefield: [creature('White Angel', 4, 4, { cost: { W: 1 } })] },
        { battlefield: [SWAMP, SWAMP], hand: [nemesis] },
      ],
      active: 0,
      step: 'declareAttackers',
    });
    const whiteAtk = legalActions(nemRes.state).find(
      (a) => a.type === 'declareAttackers' && a.attackers.length === 1,
    );
    nemRes = apply(nemRes, whiteAtk!);
    nemRes = apply(nemRes, { type: 'passPriority', player: 0 });
    const nemCast = legalActions(nemRes.state).find(
      (a) => a.type === 'castSpell' && a.castingCost === 'alternative',
    );
    expect(nemCast).toBeDefined();
    nemRes = passUntilEmpty(apply(nemRes, nemCast!));
    // Original White Angel exiled; player 1 controls a token copy of White Angel
    expect(nemRes.state.exile.length).toBe(1);
    expect(
      nemRes.state.battlefield.some(
        (oid) =>
          controllerOf(nemRes.state, oid) === 1 &&
          lookupObject(nemRes.state.objects, oid)?.card.name === 'White Angel',
      ),
    ).toBe(true);
    // At next end step, the token copy is exiled too
    nemRes = advanceToStep(nemRes, 'end', 0);
    expect(
      nemRes.state.battlefield.some(
        (oid) => lookupObject(nemRes.state.objects, oid)?.card.name === 'White Angel',
      ),
    ).toBe(false);

    // 2. Jazal Goldmane pumps attacking creatures by count of attackers
    const jazal = parseCard({
      kind: 'creature',
      id: 'p33-jazal',
      name: 'Jazal',
      manaCost: mana({ generic: 2, W: 2 }),
      colors: ['W'],
      subtypes: ['Cat', 'Warrior'],
      power: 4,
      toughness: 4,
      keywords: [],
      rarity: 'mythic',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ W: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'pumpAttackingCreaturesDynamicUntilEot',
              whose: 'you',
              amountSource: 'attackingCreatures',
              pumpToughness: true,
            },
          ],
        },
      ],
    }) as CreatureCard;
    let jazRes = setupBoard({
      players: [
        { battlefield: [jazal, creature('Cat', 2, 2, { cost: { W: 1 } }), PLAINS] },
        { battlefield: [] },
      ],
      active: 0,
      step: 'declareAttackers',
    });
    const atkBoth = legalActions(jazRes.state).find(
      (a) => a.type === 'declareAttackers' && a.attackers.length === 2,
    );
    jazRes = apply(jazRes, atkBoth!);
    const jazOid = oidOf(jazRes.state, 'Jazal');
    const catOid = oidOf(jazRes.state, 'Cat');
    const jazAct = legalActions(jazRes.state).find((a) => a.type === 'activateAbility' && a.oid === jazOid);
    jazRes = passUntilEmpty(apply(jazRes, jazAct!));
    expect(powerOf(jazRes.state, jazOid)).toBe(6);
    expect(powerOf(jazRes.state, catOid)).toBe(4);

    // 3. Thoughtpicker Witch exiles one of opponent's top 2 library cards
    const witch = parseCard({
      kind: 'creature',
      id: 'p33-witch',
      name: 'Thoughtpicker Witch',
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      subtypes: ['Human', 'Wizard'],
      power: 1,
      toughness: 1,
      keywords: [],
      rarity: 'common',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          cost: {
            mana: mana({ generic: 1 }),
            tapSelf: false,
            sacrificeSelf: false,
            sacrificeMatching: { count: 1, filter: { cardTypes: ['creature'] } },
          },
          effects: [
            {
              kind: 'lookAtTopOfTargetOpponentsLibraryExileOne',
              count: 2,
              target: { kind: 'targetOpponent' },
            },
          ],
        },
      ],
    }) as CreatureCard;
    let witchRes = setupBoard({
      players: [
        { battlefield: [witch, SWAMP] },
        { battlefield: [], library: [ISLAND, creature('Bomb', 5, 5, { cost: { G: 1 } }), ISLAND] },
      ],
    });
    const witchOid = oidOf(witchRes.state, 'Thoughtpicker Witch');
    const witchAct = legalActions(witchRes.state).find(
      (a) => a.type === 'activateAbility' && a.oid === witchOid,
    );
    witchRes = passUntilEmpty(apply(witchRes, witchAct!));
    expect(witchRes.state.turn.awaiting).toBe('resolutionChoice');
    const bombPick = legalActions(witchRes.state).find(
      (a) =>
        a.type === 'answerResolutionChoice' &&
        a.option.startsWith('exile:') &&
        lookupObject(witchRes.state.objects, a.option.slice(6))?.card.name === 'Bomb',
    );
    expect(bombPick).toBeDefined();
    witchRes = passUntilEmpty(apply(witchRes, bombPick!));
    expect(
      witchRes.state.exile.some((oid) => lookupObject(witchRes.state.objects, oid)?.card.name === 'Bomb'),
    ).toBe(true);

    // 4. Thoughtcutter Agent causes life loss and hand reveal
    const agent = parseCard({
      kind: 'creature',
      id: 'p33-agent',
      name: 'Thoughtcutter Agent',
      manaCost: mana({ U: 1, B: 1 }),
      colors: ['U', 'B'],
      subtypes: ['Human', 'Rogue'],
      power: 1,
      toughness: 1,
      keywords: [],
      rarity: 'uncommon',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'targetPlayerLosesLifeAndRevealsHand',
              amount: 2,
              target: { kind: 'targetOpponent' },
              randomCard: true,
            },
          ],
        },
      ],
    }) as CreatureCard;
    let agRes = setupBoard({
      players: [{ battlefield: [agent] }, { battlefield: [], hand: [ISLAND, SWAMP] }],
    });
    const agOid = oidOf(agRes.state, 'Thoughtcutter Agent');
    const agAct = legalActions(agRes.state).find((a) => a.type === 'activateAbility' && a.oid === agOid);
    agRes = passUntilEmpty(apply(agRes, agAct!));
    expect(agRes.state.players[1].life).toBe(18);
    expect(agRes.events.some((e) => e.type === 'handRevealed' && e.player === 1 && e.oids.length === 1)).toBe(
      true,
    );

    // 5. Droning Bureaucrats stops creatures with mana value X from attacking or blocking
    const bureaucrats = parseCard({
      kind: 'creature',
      id: 'p33-bureaucrats',
      name: 'Droning Bureaucrats',
      manaCost: mana({ generic: 3, W: 1 }),
      colors: ['W'],
      subtypes: ['Human', 'Advisor'],
      power: 1,
      toughness: 4,
      keywords: [],
      rarity: 'uncommon',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ hasX: true }), tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'creaturesWithManaValueXCantAttackOrBlockThisTurn' }],
        },
      ],
    }) as CreatureCard;
    const twoDrop = parseCard({
      kind: 'creature',
      id: 'p33-twodrop',
      name: 'Two Drop',
      manaCost: mana({ generic: 1, G: 1 }),
      colors: ['G'],
      subtypes: ['Bear'],
      power: 2,
      toughness: 2,
      keywords: [],
      rarity: 'common',
      set: SET,
      abilities: [],
    }) as CreatureCard;
    let burRes = setupBoard({
      players: [{ battlefield: [bureaucrats, PLAINS, PLAINS] }, { battlefield: [twoDrop] }],
    });
    const burOid = oidOf(burRes.state, 'Droning Bureaucrats');
    const burAct = legalActions(burRes.state).find(
      (a) => a.type === 'activateAbility' && a.oid === burOid && a.x === 2,
    );
    expect(burAct).toBeDefined();
    burRes = passUntilEmpty(apply(burRes, burAct!));
    const twoDropOid = oidOf(burRes.state, 'Two Drop');
    expect(
      burRes.state.turnCombatRules.some((r) => r.rule === 'cantAttackThisTurn' && r.subject === twoDropOid),
    ).toBe(true);
    expect(
      burRes.state.turnCombatRules.some((r) => r.rule === 'cantBlockThisTurn' && r.subject === twoDropOid),
    ).toBe(true);
  });
});
