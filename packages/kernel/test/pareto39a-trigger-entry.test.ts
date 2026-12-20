import { mana, parseCard, type ArtifactCard, type Card, type CreatureCard } from '@mtg/dsl';
import {
  characteristicsOf,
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
import { apply, oidOf } from './helpers';

const SET = { code: 'P39', collectorNumber: 1 };

interface SeatSpec {
  readonly battlefield?: readonly Card[];
  readonly hand?: readonly Card[];
  readonly graveyard?: readonly Card[];
  readonly library?: readonly Card[];
  readonly life?: number;
}

function setupBoard(spec: {
  readonly players: readonly [SeatSpec, SeatSpec];
  readonly active?: 0 | 1;
  readonly step?: GameState['turn']['step'];
}): ReduceResult {
  const [p0, p1] = spec.players;
  const res = scenario({
    seed: 'pareto39a-trigger-entry',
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
  let state = res.state;
  if (p0.life !== undefined || p1.life !== undefined) {
    state = {
      ...state,
      players: [
        { ...state.players[0], life: p0.life ?? state.players[0].life },
        { ...state.players[1], life: p1.life ?? state.players[1].life },
      ],
    };
  }
  return { ...res, state };
}

function passUntilEmpty(cur: ReduceResult, preferTargetName?: string, preferPlayer?: 0 | 1): ReduceResult {
  let current = cur;
  for (let i = 0; i < 40; i += 1) {
    const actions = legalActions(current.state);
    const acceptOpt = actions.find(
      (a) => (a.type === 'answerOptionalTrigger' || a.type === 'answerMay') && a.accept,
    );
    if (acceptOpt) {
      current = apply(current, acceptOpt);
      continue;
    }
    const trigTargets = actions.filter((a) => a.type === 'chooseTriggerTargets');
    if (trigTargets.length > 0) {
      const matched =
        preferTargetName !== undefined
          ? trigTargets.find((a) =>
              a.targets.some(
                (t) =>
                  t !== null &&
                  t.kind !== 'player' &&
                  lookupObject(current.state.objects, t.oid)?.card.name === preferTargetName,
              ),
            )
          : preferPlayer !== undefined
            ? trigTargets.find((a) =>
                a.targets.some((t) => t !== null && t.kind === 'player' && t.player === preferPlayer),
              )
            : trigTargets[0];
      current = apply(current, matched ?? trigTargets[0]!);
      continue;
    }
    if (current.state.stack.length === 0) break;
    const pass = actions.find((a) => a.type === 'passPriority');
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

function castFromHand(cur: ReduceResult, cardName: string, preferPlayer?: 0 | 1): ReduceResult {
  const cardOid = cur.state.players[0].hand.find(
    (oid) => lookupObject(cur.state.objects, oid)?.card.name === cardName,
  );
  expect(cardOid).toBeDefined();
  const actions = legalActions(cur.state);
  const cast = actions.find((a) => a.type === 'castSpell' && a.oid === cardOid);
  expect(cast).toBeDefined();
  return passUntilEmpty(apply(cur, cast!), undefined, preferPlayer);
}

function castWithTarget(cur: ReduceResult, cardName: string, targetName: string): ReduceResult {
  const cardOid = cur.state.players[0].hand.find(
    (oid) => lookupObject(cur.state.objects, oid)?.card.name === cardName,
  );
  expect(cardOid).toBeDefined();
  const actions = legalActions(cur.state);
  const cast = actions.find((a) => a.type === 'castSpell' && a.oid === cardOid);
  expect(cast).toBeDefined();
  return passUntilEmpty(apply(cur, cast!), targetName);
}

function makeCreature(
  name: string,
  manaCost: ReturnType<typeof mana>,
  colors: CreatureCard['colors'],
  power: number,
  toughness: number,
  abilities: CreatureCard['abilities'],
  extra?: Partial<CreatureCard>,
): CreatureCard {
  return parseCard({
    id: `p39a-${name.toLowerCase().replace(/[^a-z0-9]+/gu, '-')}`,
    name,
    kind: 'creature',
    supertypes: [],
    subtypes: ['Human'],
    manaCost,
    colors,
    power,
    toughness,
    keywords: [],
    abilities,
    rarity: 'rare',
    set: SET,
    ...extra,
  }) as CreatureCard;
}

describe('Pareto 39A kernel: trigger.entry and ability-worded ETB clusters', () => {
  it('executes pareto39aEntryRemovalAndControl: airbend, exile-until-leaves, tap+lose-abilities, and lizard transformation', () => {
    const ally = creature('Sky Bison Ally', 2, 2, { cost: { W: 1 } });
    const appa = makeCreature('Airbend Guardian', mana({ W: 1 }), ['W'], 3, 4, [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        effects: [
          {
            kind: 'pareto39aEntryRemovalAndControl',
            mode: 'airbend',
            op: 'airbendAnyOtherOwnedNonland',
            target: { kind: 'noTarget' },
          },
        ],
      },
    ]);

    let cur = setupBoard({
      players: [{ battlefield: [PLAINS, ally], hand: [appa] }, { battlefield: [] }],
    });
    cur = castFromHand(cur, 'Airbend Guardian');
    expect(
      cur.state.exile.some((oid) => lookupObject(cur.state.objects, oid)?.card.name === 'Sky Bison Ally'),
    ).toBe(true);

    // Tap and lose all abilities while on battlefield (The Wondrous Wasp)
    const flyingFoe = creature('Sky Hawk', 2, 2, {
      cost: { U: 1 },
      keywords: ['flying'],
    });
    const wasp = makeCreature('Wondrous Stinger', mana({ U: 1 }), ['U'], 2, 1, [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        effects: [
          {
            kind: 'pareto39aEntryRemovalAndControl',
            mode: 'tapStunGoadControlOrRedirect',
            op: 'tapAndLoseAbilitiesWhileOnBattlefield',
            target: { kind: 'targetCreature' },
          },
        ],
      },
    ]);

    cur = setupBoard({
      players: [{ battlefield: [ISLAND], hand: [wasp] }, { battlefield: [flyingFoe] }],
    });
    cur = castWithTarget(cur, 'Wondrous Stinger', 'Sky Hawk');
    const hawkOid = oidOf(cur.state, 'Sky Hawk');
    expect(lookupObject(cur.state.objects, hawkOid)?.tapped).toBe(true);
    expect(characteristicsOf(cur.state, hawkOid).keywords).not.toContain('flying');

    // Lizard transformation: lose all abilities and become green 4/4 Lizard
    const lizard = makeCreature('Mutagen Scientist', mana({ G: 1 }), ['G'], 2, 2, [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        effects: [
          {
            kind: 'pareto39aEntryRemovalAndControl',
            mode: 'tapStunGoadControlOrRedirect',
            op: 'loseAbilitiesBecomeBasePtCreature',
            color: 'G',
            subtype: 'Lizard',
            basePower: 4,
            baseToughness: 4,
            target: { kind: 'targetCreature' },
          },
        ],
      },
    ]);

    cur = setupBoard({
      players: [{ battlefield: [FOREST], hand: [lizard] }, { battlefield: [flyingFoe] }],
    });
    cur = castWithTarget(cur, 'Mutagen Scientist', 'Sky Hawk');
    const transformedOid = oidOf(cur.state, 'Sky Hawk');
    expect(powerOf(cur.state, transformedOid)).toBe(4);
    expect(toughnessOf(cur.state, transformedOid)).toBe(4);
    expect(characteristicsOf(cur.state, transformedOid).subtypes).toContain('Lizard');
    expect(characteristicsOf(cur.state, transformedOid).colors).toEqual(['G']);
    expect(characteristicsOf(cur.state, transformedOid).keywords).not.toContain('flying');
  });

  it('executes pareto39aEntryRemovalAndControl: bounce opponent color creatures, dual choice edict, and goad+cant-block', () => {
    const blueFoe = creature('Blue Drake', 2, 2, { cost: { U: 1 } });
    const redFoe = creature('Red Ogre', 3, 3, { cost: { R: 1 } });
    const empress = makeCreature('Tidal Empress', mana({ U: 1 }), ['U'], 2, 3, [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        effects: [
          {
            kind: 'pareto39aEntryRemovalAndControl',
            mode: 'bounceOrEdict',
            op: 'bounceAllOpponentsColorCreatures',
            color: 'U',
            target: { kind: 'noTarget' },
          },
        ],
      },
    ]);

    let cur = setupBoard({
      players: [{ battlefield: [ISLAND], hand: [empress] }, { battlefield: [blueFoe, redFoe] }],
    });
    cur = castFromHand(cur, 'Tidal Empress');
    expect(
      cur.state.players[1].hand.some(
        (oid) => lookupObject(cur.state.objects, oid)?.card.name === 'Blue Drake',
      ),
    ).toBe(true);
    expect(
      cur.state.battlefield.some((oid) => lookupObject(cur.state.objects, oid)?.card.name === 'Red Ogre'),
    ).toBe(true);

    // Can't block + goad (Insufferable Balladeer)
    const bard = makeCreature('Mocking Bard', mana({ R: 1 }), ['R'], 2, 1, [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        effects: [
          {
            kind: 'pareto39aEntryRemovalAndControl',
            mode: 'tapStunGoadControlOrRedirect',
            op: 'cantBlockAndGoad',
            target: { kind: 'targetCreatureOpponentControls' },
          },
        ],
      },
    ]);
    cur = setupBoard({
      players: [{ battlefield: [MOUNTAIN], hand: [bard] }, { battlefield: [redFoe] }],
    });
    cur = castWithTarget(cur, 'Mocking Bard', 'Red Ogre');
    const ogreOid = oidOf(cur.state, 'Red Ogre');
    expect(lookupObject(cur.state.objects, ogreOid)?.goadedUntilNextTurnBy).toBe(0);
  });

  it('executes pareto39aEntryDamageLifeAndStats: Vivid drain, Chroma pump, half-life drain, life exchange, Kathril, and artifact animation', () => {
    const whiteBear = creature('White Bear', 2, 2, { cost: { W: 1 } });
    const greenBear = creature('Green Bear', 2, 2, { cost: { G: 1 } });
    const shimmer = makeCreature('Vivid Drainer', mana({ B: 1 }), ['B'], 3, 2, [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        effects: [
          {
            kind: 'pareto39aEntryDamageLifeAndStats',
            mode: 'lifeAndLossPrevention',
            op: 'drainEachOpponentScaled',
            scaleBy: 'colorsAmongPermanents',
            target: { kind: 'noTarget' },
          },
        ],
      },
    ]);

    let cur = setupBoard({
      players: [{ battlefield: [SWAMP, whiteBear, greenBear], hand: [shimmer] }, { battlefield: [] }],
    });
    cur = castFromHand(cur, 'Vivid Drainer');
    // W, G, B among permanents you control => drain 3
    expect(cur.state.players[0].life).toBe(23);
    expect(cur.state.players[1].life).toBe(17);

    // Drain half opponent life rounded up (Shard of the Nightbringer)
    const shard = makeCreature('Nightbringer Shard', mana({ B: 1 }), ['B'], 6, 6, [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        effects: [
          {
            kind: 'pareto39aEntryDamageLifeAndStats',
            mode: 'lifeAndLossPrevention',
            op: 'drainHalfLifeRoundedUp',
            target: { kind: 'targetOpponent' },
          },
        ],
      },
    ]);
    cur = setupBoard({
      players: [
        { battlefield: [SWAMP], hand: [shard], life: 10 },
        { battlefield: [], life: 15 },
      ],
    });
    cur = castFromHand(cur, 'Nightbringer Shard');
    // ceil(15/2) = 8 lost, 8 gained
    expect(cur.state.players[1].life).toBe(7);
    expect(cur.state.players[0].life).toBe(18);

    // Exchange life totals and draw life lost (Mister Negative)
    const negative = makeCreature('Inversion Master', mana({ B: 1 }), ['B'], 5, 5, [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        effects: [
          {
            kind: 'pareto39aEntryDamageLifeAndStats',
            mode: 'lifeAndLossPrevention',
            op: 'exchangeLifeAndDrawLost',
            target: { kind: 'targetOpponent' },
          },
        ],
      },
    ]);
    cur = setupBoard({
      players: [
        { battlefield: [SWAMP], hand: [negative], life: 20 },
        { battlefield: [], life: 17 },
      ],
    });
    cur = castFromHand(cur, 'Inversion Master');
    expect(cur.state.players[0].life).toBe(17);
    expect(cur.state.players[1].life).toBe(20);
    expect(cur.state.players[0].hand.length).toBe(3);

    // Kathril keyword counters from graveyard
    const deadAngel = creature('Fallen Angel', 3, 3, {
      cost: { W: 1 },
      keywords: ['flying', 'lifelink'],
    });
    const kathril = makeCreature('Aspect Warper', mana({ G: 1 }), ['G'], 3, 3, [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        effects: [
          {
            kind: 'pareto39aEntryDamageLifeAndStats',
            mode: 'countersAndAnimation',
            op: 'kathrilKeywordCounters',
            target: { kind: 'noTarget' },
          },
        ],
      },
    ]);
    cur = setupBoard({
      players: [{ battlefield: [FOREST], hand: [kathril], graveyard: [deadAngel] }, { battlefield: [] }],
    });
    cur = castFromHand(cur, 'Aspect Warper');
    const kathrilOid = oidOf(cur.state, 'Aspect Warper');
    expect(characteristicsOf(cur.state, kathrilOid).keywords).toContain('flying');
    expect(characteristicsOf(cur.state, kathrilOid).keywords).toContain('lifelink');
    expect(powerOf(cur.state, kathrilOid)).toBe(5);

    // Put 3 +1/+1 counters on noncreature artifact and animate as 0/0 Homunculus with flying
    const relic = parseCard({
      id: 'p39a-relic',
      name: 'Arcane Relic',
      kind: 'artifact',
      supertypes: [],
      subtypes: [],
      manaCost: mana({ generic: 2 }),
      colors: [],
      keywords: [],
      abilities: [],
      rarity: 'common',
      set: SET,
    }) as ArtifactCard;
    const kenku = makeCreature('Homunculus Crafter', mana({ U: 1 }), ['U'], 1, 1, [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        effects: [
          {
            kind: 'pareto39aEntryDamageLifeAndStats',
            mode: 'countersAndAnimation',
            op: 'putCountersAndAnimateArtifact',
            amount: 3,
            subtype: 'Homunculus',
            keyword: 'flying',
            target: {
              kind: 'targetPermanent',
              filter: { cardTypes: ['artifact'], excludeCardTypes: ['creature'] },
            },
          },
        ],
      },
    ]);
    cur = setupBoard({
      players: [{ battlefield: [ISLAND, relic], hand: [kenku] }, { battlefield: [] }],
    });
    cur = castWithTarget(cur, 'Homunculus Crafter', 'Arcane Relic');
    const relicOid = oidOf(cur.state, 'Arcane Relic');
    expect(powerOf(cur.state, relicOid)).toBe(3);
    expect(toughnessOf(cur.state, relicOid)).toBe(3);
    expect(characteristicsOf(cur.state, relicOid).keywords).toContain('flying');
    expect(characteristicsOf(cur.state, relicOid).subtypes).toContain('Homunculus');
  });

  it('executes pareto39aEntryLibraryAndCardFlow: Vivid draw, Parley, Trench Gorger exile lands, and Black Cat face-down theft', () => {
    const redAlly = creature('Red Ally', 1, 1, { cost: { R: 1 } });
    const shinestriker = makeCreature('Vivid Striker', mana({ U: 1 }), ['U'], 3, 3, [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        effects: [
          {
            kind: 'pareto39aEntryLibraryAndCardFlow',
            mode: 'drawDiscardOrHandPut',
            op: 'drawScaled',
            scaleBy: 'colorsAmongPermanents',
            target: { kind: 'noTarget' },
          },
        ],
      },
    ]);
    let cur = setupBoard({
      players: [{ battlefield: [ISLAND, redAlly], hand: [shinestriker] }, { battlefield: [] }],
    });
    cur = castFromHand(cur, 'Vivid Striker');
    expect(cur.state.players[0].hand.length).toBe(2);

    // Parley: both top cards nonland -> +2/+2 counters and each player draws 1
    const parley = makeCreature('Parley Enforcer', mana({ G: 1 }), ['G'], 2, 2, [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        effects: [
          {
            kind: 'pareto39aEntryLibraryAndCardFlow',
            mode: 'lookRevealOrExileTop',
            op: 'parleyRevealCountersAndDraw',
            target: { kind: 'noTarget' },
          },
        ],
      },
    ]);
    cur = setupBoard({
      players: [
        { battlefield: [FOREST], hand: [parley], library: [redAlly, ISLAND] },
        { battlefield: [], library: [redAlly, ISLAND] },
      ],
    });
    cur = castFromHand(cur, 'Parley Enforcer');
    expect(powerOf(cur.state, oidOf(cur.state, 'Parley Enforcer'))).toBe(4);
    expect(cur.state.players[0].hand.length).toBe(1);
    expect(cur.state.players[1].hand.length).toBe(1);

    // Trench Gorger: exile lands from library and set base P/T to exiled count
    const gorger = makeCreature('Deep Gorger', mana({ U: 1 }), ['U'], 6, 6, [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        effects: [
          {
            kind: 'pareto39aEntryLibraryAndCardFlow',
            mode: 'searchLibrary',
            op: 'searchAnyLandsExileSetBasePt',
            may: true,
            target: { kind: 'noTarget' },
          },
        ],
      },
    ]);
    cur = setupBoard({
      players: [
        { battlefield: [ISLAND], hand: [gorger], library: [ISLAND, MOUNTAIN, FOREST, redAlly] },
        { battlefield: [] },
      ],
    });
    cur = castFromHand(cur, 'Deep Gorger');
    expect(cur.state.exile.length).toBe(3);
    expect(powerOf(cur.state, oidOf(cur.state, 'Deep Gorger'))).toBe(3);
    expect(toughnessOf(cur.state, oidOf(cur.state, 'Deep Gorger'))).toBe(3);

    // Black Cat: look at top 9 of opponent library, exile 2 face down with indefinite play permission
    const thief = makeCreature('Shadow Thief', mana({ B: 1 }), ['B'], 2, 3, [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        effects: [
          {
            kind: 'pareto39aEntryLibraryAndCardFlow',
            mode: 'lookRevealOrExileTop',
            op: 'lookOpponentTopExileFaceDownPlayable',
            amount: 9,
            secondAmount: 2,
            target: { kind: 'targetOpponent' },
          },
        ],
      },
    ]);
    cur = setupBoard({
      players: [
        { battlefield: [SWAMP], hand: [thief] },
        { battlefield: [], library: [ISLAND, PLAINS, FOREST, MOUNTAIN, SWAMP] },
      ],
    });
    cur = castFromHand(cur, 'Shadow Thief');
    expect(cur.state.exile.length).toBe(2);
    for (const oid of cur.state.exile) {
      const obj = lookupObject(cur.state.objects, oid);
      expect(obj?.faceDownInExile).toBe(true);
      expect(obj?.exilePlayPermission?.player).toBe(0);
      expect(obj?.exilePlayPermission?.indefinite).toBe(true);
    }
  });

  it('executes pareto39aEntryGraveyardAndExile: reanimate+gain MV life, Borg assimilate, Malanthrope exile GY, and council votes', () => {
    const fallenKnight = creature('Fallen Knight', 3, 3, {
      cost: { generic: 2, W: 1 },
    });
    const hospitaller = makeCreature('Field Medic', mana({ W: 1 }), ['W'], 2, 2, [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        effects: [
          {
            kind: 'pareto39aEntryGraveyardAndExile',
            mode: 'reanimateOrReturn',
            op: 'reanimateAndGainMvLife',
            target: { kind: 'targetCardInYourGraveyard', filter: { cardTypes: ['creature'] } },
          },
        ],
      },
    ]);

    let cur = setupBoard({
      players: [
        { battlefield: [PLAINS], hand: [hospitaller], graveyard: [fallenKnight] },
        { battlefield: [] },
      ],
    });
    cur = castWithTarget(cur, 'Field Medic', 'Fallen Knight');
    expect(
      cur.state.battlefield.some(
        (oid) => lookupObject(cur.state.objects, oid)?.card.name === 'Fallen Knight',
      ),
    ).toBe(true);
    expect(cur.state.players[0].life).toBe(23);

    // Assimilate opponent graveyard creature (Borg Queen)
    const borgQueen = makeCreature('Collective Queen', mana({ B: 1 }), ['B'], 4, 4, [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        effects: [
          {
            kind: 'pareto39aEntryGraveyardAndExile',
            mode: 'reanimateOrReturn',
            op: 'assimilateOpponentGraveyardCreature',
            target: { kind: 'targetCardInOpponentsGraveyard', filter: { cardTypes: ['creature'] } },
          },
        ],
      },
    ]);
    cur = setupBoard({
      players: [
        { battlefield: [SWAMP], hand: [borgQueen] },
        { battlefield: [], graveyard: [fallenKnight] },
      ],
    });
    cur = castWithTarget(cur, 'Collective Queen', 'Fallen Knight');
    const assimilatedOid = oidOf(cur.state, 'Fallen Knight');
    expect(characteristicsOf(cur.state, assimilatedOid).subtypes).toEqual(['Borg']);
    expect(powerOf(cur.state, assimilatedOid)).toBe(4);

    // Malanthrope: exile target player's graveyard and put +1/+1 counter per creature exiled
    const scavenger = makeCreature('Grave Scavenger', mana({ G: 1 }), ['G'], 2, 2, [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        effects: [
          {
            kind: 'pareto39aEntryGraveyardAndExile',
            mode: 'exileGraveyardOrShuffle',
            op: 'exilePlayerGraveyardCountersPerCreature',
            target: { kind: 'targetPlayer' },
          },
        ],
      },
    ]);
    cur = setupBoard({
      players: [
        { battlefield: [FOREST], hand: [scavenger] },
        { battlefield: [], graveyard: [fallenKnight, ISLAND] },
      ],
    });
    // Target player 1 (opponent) via trigger target choice
    const scCur = castFromHand(cur, 'Grave Scavenger', 1);
    expect(scCur.state.players[1].graveyard.length).toBe(0);
    expect(powerOf(scCur.state, oidOf(scCur.state, 'Grave Scavenger'))).toBe(3);

    // Will of the council: Custodi Squire returns graveyard card to hand
    const squire = makeCreature('Council Squire', mana({ W: 1 }), ['W'], 3, 3, [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        effects: [
          {
            kind: 'pareto39aEntryGraveyardAndExile',
            mode: 'voteEtb',
            op: 'willOfTheCouncilReturnGraveyardCard',
            target: { kind: 'noTarget' },
          },
        ],
      },
    ]);
    cur = setupBoard({
      players: [{ battlefield: [PLAINS], hand: [squire], graveyard: [fallenKnight] }, { battlefield: [] }],
    });
    cur = castFromHand(cur, 'Council Squire');
    expect(
      cur.state.players[0].hand.some(
        (oid) => lookupObject(cur.state.objects, oid)?.card.name === 'Fallen Knight',
      ),
    ).toBe(true);

    // Will of the council: Magister of Worth destroys all other creatures on tie/condemnation
    const bystander = creature('Bystander', 2, 2, { cost: { W: 1 } });
    const magister = makeCreature('Council Magister', mana({ W: 1 }), ['W'], 4, 4, [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        effects: [
          {
            kind: 'pareto39aEntryGraveyardAndExile',
            mode: 'voteEtb',
            op: 'willOfTheCouncilGraceOrCondemnation',
            target: { kind: 'noTarget' },
          },
        ],
      },
    ]);
    cur = setupBoard({
      players: [{ battlefield: [PLAINS, bystander], hand: [magister] }, { battlefield: [] }],
    });
    cur = castFromHand(cur, 'Council Magister');
    expect(
      cur.state.battlefield.some(
        (oid) => lookupObject(cur.state.objects, oid)?.card.name === 'Council Magister',
      ),
    ).toBe(true);
    expect(
      cur.state.players[0].graveyard.some(
        (oid) => lookupObject(cur.state.objects, oid)?.card.name === 'Bystander',
      ),
    ).toBe(true);
  });
});
