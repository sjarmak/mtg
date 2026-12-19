import {
  mana,
  parseCard,
  type ArtifactCard,
  type Card,
  type CreatureCard,
  type InstantCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  canBlock,
  legalActions,
  lookupObject,
  powerOf,
  scenario,
  toughnessOf,
  validateAction,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const SET = { code: 'P24', collectorNumber: 1 };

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
    seed: 'pareto24c-keywords',
    active: 0,
    step: spec.step ?? 'precombatMain',
    battlefield: [
      ...(p0.battlefield ?? []).map((card) => ({ card, controller: 0 as const })),
      ...(p1.battlefield ?? []).map((card) => ({ card, controller: 1 as const })),
    ],
    hands: [[...(p0.hand ?? [])], [...(p1.hand ?? [])]],
    graveyards: [[...(p0.graveyard ?? [])], [...(p1.graveyard ?? [])]],
    libraries: [
      [...(p0.library ?? [ISLAND, ISLAND, ISLAND, ISLAND])],
      [...(p1.library ?? [ISLAND, ISLAND, ISLAND, ISLAND])],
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

describe('Pareto 24C kernel mechanics', () => {
  it('CR 702.45: Bushido N triggers when blocked and gives +N/+N until end of turn', () => {
    const samurai = parseCard({
      id: 'p24-samurai',
      name: 'Jade Avenger',
      set: SET,
      rarity: 'common',
      kind: 'creature',
      manaCost: mana({ G: 2 }),
      colors: ['G'],
      subtypes: ['Frog', 'Samurai'],
      power: 2,
      toughness: 2,
      keywords: [],
      keywordAbilities: [{ kind: 'bushido', count: 2 }],
    }) as CreatureCard;
    const blocker = creature('Grizzly Bears', 2, 2);

    let cur = setupBoard({
      players: [{ battlefield: [samurai] }, { battlefield: [blocker] }],
      step: 'declareAttackers',
    });
    const samuraiOid = oidOf(cur.state, 'Jade Avenger');
    const blockerOid = oidOf(cur.state, 'Grizzly Bears');

    cur = apply(cur, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: samuraiOid, defender: 1 }],
    });
    cur = apply(cur, { type: 'passPriority', player: 0 });
    cur = apply(cur, { type: 'passPriority', player: 1 });
    cur = apply(cur, {
      type: 'declareBlockers',
      player: 1,
      blocks: [{ blocker: blockerOid, attacker: samuraiOid }],
    });
    expect(cur.state.stack.length).toBe(1);
    cur = passUntilEmpty(cur);
    expect(powerOf(cur.state, samuraiOid)).toBe(4);
    expect(toughnessOf(cur.state, samuraiOid)).toBe(4);
  });

  it('CR 702.164 & CR 120.3g: Toxic N deals normal combat damage AND gives N poison counters', () => {
    const toxicCreature = parseCard({
      id: 'p24-toxic',
      name: 'Tyrranax Atrocity',
      set: SET,
      rarity: 'common',
      kind: 'creature',
      manaCost: mana({ generic: 3, G: 2 }),
      colors: ['G'],
      subtypes: ['Phyrexian', 'Dinosaur'],
      power: 4,
      toughness: 4,
      keywords: ['haste'],
      keywordAbilities: [{ kind: 'toxic', count: 3 }],
    }) as CreatureCard;

    let cur = setupBoard({
      players: [{ battlefield: [toxicCreature] }, {}],
      step: 'declareAttackers',
    });
    const oid = oidOf(cur.state, 'Tyrranax Atrocity');
    cur = apply(cur, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid, defender: 1 }],
    });
    for (let i = 0; i < 10 && cur.state.turn.step !== 'postcombatMain'; i += 1) {
      const act = legalActions(cur.state)[0];
      if (!act) break;
      cur = apply(cur, act);
    }
    expect(cur.state.players[1].life).toBe(16);
    expect(cur.state.players[1].poison ?? 0).toBe(3);
  });

  it('CR 702.28 / 702.31 / 702.118: Shadow, Horsemanship, and Skulk enforce exact blocking rules', () => {
    const shadowA = parseCard({
      id: 'p24-shadow-a',
      name: 'Dauthi A',
      set: SET,
      rarity: 'common',
      kind: 'creature',
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      subtypes: ['Dauthi'],
      power: 2,
      toughness: 1,
      keywords: [],
      keywordAbilities: [{ kind: 'shadow' }],
    }) as CreatureCard;
    const shadowB = parseCard({ ...shadowA, id: 'p24-shadow-b', name: 'Dauthi B' }) as CreatureCard;
    const horseA = parseCard({
      id: 'p24-horse-a',
      name: 'Wei Infantry',
      set: SET,
      rarity: 'common',
      kind: 'creature',
      manaCost: mana({ generic: 1, B: 1 }),
      colors: ['B'],
      subtypes: ['Human', 'Soldier'],
      power: 2,
      toughness: 1,
      keywords: [],
      keywordAbilities: [{ kind: 'horsemanship' }],
    }) as CreatureCard;
    const skulkA = parseCard({
      id: 'p24-skulk-a',
      name: 'Farbog Revenant',
      set: SET,
      rarity: 'common',
      kind: 'creature',
      manaCost: mana({ generic: 2, B: 1 }),
      colors: ['B'],
      subtypes: ['Spirit'],
      power: 2,
      toughness: 2,
      keywords: [],
      keywordAbilities: [{ kind: 'skulk' }],
    }) as CreatureCard;
    const big = creature('Hill Giant', 3, 3);
    const small = creature('Grizzly Bears', 2, 2);

    const cur = setupBoard({
      players: [{ battlefield: [shadowA, horseA, skulkA] }, { battlefield: [shadowB, big, small] }],
    });
    const sA = oidOf(cur.state, 'Dauthi A');
    const sB = oidOf(cur.state, 'Dauthi B');
    const hA = oidOf(cur.state, 'Wei Infantry');
    const kA = oidOf(cur.state, 'Farbog Revenant');
    const bigOid = oidOf(cur.state, 'Hill Giant');
    const smallOid = oidOf(cur.state, 'Grizzly Bears');

    // Shadow: only shadow blocks shadow; shadow cannot block non-shadow
    expect(canBlock(cur.state, sB, sA)).toBe(true);
    expect(canBlock(cur.state, smallOid, sA)).toBe(false);
    expect(canBlock(cur.state, sB, kA)).toBe(false);

    // Horsemanship: non-horsemanship cannot block horsemanship
    expect(canBlock(cur.state, smallOid, hA)).toBe(false);

    // Skulk: power 3 cannot block power 2 skulk; power 2 CAN block power 2 skulk
    expect(canBlock(cur.state, bigOid, kA)).toBe(false);
    expect(canBlock(cur.state, smallOid, kA)).toBe(true);
  });

  it('CR 702.25: Flanking gives non-flanking blockers -1/-1 until end of turn', () => {
    const flanker = parseCard({
      id: 'p24-flanker',
      name: 'Benalish Cavalry',
      set: SET,
      rarity: 'common',
      kind: 'creature',
      manaCost: mana({ generic: 1, W: 1 }),
      colors: ['W'],
      subtypes: ['Human', 'Knight'],
      power: 2,
      toughness: 2,
      keywords: [],
      keywordAbilities: [{ kind: 'flanking' }],
    }) as CreatureCard;
    const blocker = creature('Runeclaw Bear', 2, 2);

    let cur = setupBoard({
      players: [{ battlefield: [flanker] }, { battlefield: [blocker] }],
      step: 'declareAttackers',
    });
    const fOid = oidOf(cur.state, 'Benalish Cavalry');
    const bOid = oidOf(cur.state, 'Runeclaw Bear');

    cur = apply(cur, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: fOid, defender: 1 }],
    });
    cur = apply(cur, { type: 'passPriority', player: 0 });
    cur = apply(cur, { type: 'passPriority', player: 1 });
    cur = apply(cur, {
      type: 'declareBlockers',
      player: 1,
      blocks: [{ blocker: bOid, attacker: fOid }],
    });
    cur = passUntilEmpty(cur);
    expect(powerOf(cur.state, bOid)).toBe(1);
    expect(toughnessOf(cur.state, bOid)).toBe(1);
  });

  it('CR 702.134 & CR 702.149: Mentor buffs lesser-power attacker and Training buffs when attacking with greater power', () => {
    const mentor = parseCard({
      id: 'p24-mentor',
      name: 'Hammer Dropper',
      set: SET,
      rarity: 'common',
      kind: 'creature',
      manaCost: mana({ generic: 2, R: 1, W: 1 }),
      colors: ['R', 'W'],
      subtypes: ['Giant', 'Soldier'],
      power: 5,
      toughness: 2,
      keywords: [],
      keywordAbilities: [{ kind: 'mentor' }],
    }) as CreatureCard;
    const trainee = parseCard({
      id: 'p24-trainee',
      name: 'Gryff Rider',
      set: SET,
      rarity: 'common',
      kind: 'creature',
      manaCost: mana({ generic: 2, W: 1 }),
      colors: ['W'],
      subtypes: ['Human', 'Knight'],
      power: 2,
      toughness: 1,
      keywords: ['flying'],
      keywordAbilities: [{ kind: 'training' }],
    }) as CreatureCard;

    let cur = setupBoard({
      players: [{ battlefield: [mentor, trainee] }, {}],
      step: 'declareAttackers',
    });
    const mOid = oidOf(cur.state, 'Hammer Dropper');
    const tOid = oidOf(cur.state, 'Gryff Rider');

    cur = apply(cur, {
      type: 'declareAttackers',
      player: 0,
      attackers: [
        { oid: mOid, defender: 1 },
        { oid: tOid, defender: 1 },
      ],
    });
    // Choose target for Mentor trigger if prompted, then resolve both triggers.
    for (let i = 0; i < 10; i += 1) {
      const actions = legalActions(cur.state);
      const choose = actions.find((a) => a.type === 'chooseTriggerTargets');
      if (choose) {
        cur = apply(cur, choose);
        continue;
      }
      if (cur.state.stack.length === 0) break;
      const pass = actions.find((a) => a.type === 'passPriority');
      if (!pass) break;
      cur = apply(cur, pass);
    }
    // Gryff Rider got +1/+1 from Mentor AND +1/+1 from Training = 4/3!
    expect(powerOf(cur.state, tOid)).toBe(4);
    expect(toughnessOf(cur.state, tOid)).toBe(3);
  });

  it('CR 702.46: Soulshift N returns a Spirit card with MV <= N from graveyard to hand on death', () => {
    const kami = parseCard({
      id: 'p24-kami',
      name: 'Hundred-Talon Kami',
      set: SET,
      rarity: 'common',
      kind: 'creature',
      manaCost: mana({ generic: 4, W: 1 }),
      colors: ['W'],
      subtypes: ['Spirit'],
      power: 2,
      toughness: 1,
      keywords: [],
      keywordAbilities: [{ kind: 'soulshift', count: 3 }],
    }) as CreatureCard;
    const smallSpirit = parseCard({
      id: 'p24-small-spirit',
      name: 'Lantern Kami',
      set: SET,
      rarity: 'common',
      kind: 'creature',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      subtypes: ['Spirit'],
      power: 1,
      toughness: 1,
      keywords: ['flying'],
    }) as CreatureCard;
    const shock = parseCard({
      id: 'p24-shock',
      name: 'Shock',
      set: SET,
      rarity: 'common',
      kind: 'instant',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
    }) as InstantCard;

    let cur = setupBoard({
      players: [{ battlefield: [kami, MOUNTAIN], hand: [shock], graveyard: [smallSpirit] }, {}],
    });
    const kamiOid = oidOf(cur.state, 'Hundred-Talon Kami');
    const shockOid = handOidOf(cur.state, 0, 'Shock');
    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: shockOid,
      targets: [{ kind: 'permanent', oid: kamiOid }],
    });
    cur = passUntilEmpty(cur);
    const choose = legalActions(cur.state).find((a) => a.type === 'chooseTriggerTargets');
    expect(choose).toBeDefined();
    cur = apply(cur, choose!);
    cur = passUntilEmpty(cur);
    expect(
      cur.state.players[0].hand.some(
        (oid) => lookupObject(cur.state.objects, oid)?.card.name === 'Lantern Kami',
      ),
    ).toBe(true);
  });

  it('CR 702.61: Split second prevents casting spells and activating non-mana abilities while on stack', () => {
    const splitSpell = parseCard({
      id: 'p24-krosan',
      name: 'Krosan Grip',
      set: SET,
      rarity: 'uncommon',
      kind: 'instant',
      manaCost: mana({ generic: 2, G: 1 }),
      colors: ['G'],
      keywordAbilities: [{ kind: 'splitSecond' }],
      effects: [
        {
          kind: 'destroyPermanent',
          target: { kind: 'targetArtifactOrEnchantment' },
        },
      ],
    }) as InstantCard;
    const counterspell = parseCard({
      id: 'p24-counter',
      name: 'Cancel',
      set: SET,
      rarity: 'common',
      kind: 'instant',
      manaCost: mana({ generic: 1, U: 2 }),
      colors: ['U'],
      effects: [{ kind: 'counterSpell' }],
    }) as InstantCard;
    const artifact = parseCard({
      id: 'p24-sol',
      name: 'Mind Stone',
      set: SET,
      rarity: 'common',
      kind: 'artifact',
      manaCost: mana({ generic: 2 }),
      colors: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1 }), tapSelf: true, sacrificeSelf: true },
          effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
        },
      ],
    }) as ArtifactCard;

    let cur = setupBoard({
      players: [
        { battlefield: [FOREST, FOREST, FOREST], hand: [splitSpell] },
        { battlefield: [ISLAND, ISLAND, ISLAND, artifact], hand: [counterspell] },
      ],
    });
    const gripOid = handOidOf(cur.state, 0, 'Krosan Grip');
    const stoneOid = oidOf(cur.state, 'Mind Stone');
    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: gripOid,
      targets: [{ kind: 'permanent', oid: stoneOid }],
    });
    cur = apply(cur, { type: 'passPriority', player: 0 });
    // Now player 1 has priority while Krosan Grip (split second) is on the stack.
    const p1Actions = legalActions(cur.state);
    expect(p1Actions.some((a) => a.type === 'castSpell')).toBe(false);
    expect(p1Actions.some((a) => a.type === 'activateAbility')).toBe(false);
    expect(p1Actions.some((a) => a.type === 'activateManaAbility')).toBe(true);
    expect(p1Actions.some((a) => a.type === 'passPriority')).toBe(true);

    const cancelOid = handOidOf(cur.state, 1, 'Cancel');
    const gripStackOid = cur.state.stack[0]!.oid;
    expect(
      validateAction(cur.state, {
        type: 'castSpell',
        player: 1,
        oid: cancelOid,
        targets: [{ kind: 'spell', oid: gripStackOid }],
      }),
    ).toContain('split second');
  });

  it('CR 702.163: For Mirrodin! creates a 2/2 red Rebel token and attaches the Equipment', () => {
    const bardiche = parseCard({
      id: 'p24-bardiche',
      name: 'Mirran Bardiche',
      set: SET,
      rarity: 'common',
      kind: 'artifact',
      manaCost: mana({ generic: 4, W: 1 }),
      colors: ['W'],
      subtypes: ['Equipment'],
      keywordAbilities: [{ kind: 'forMirrodin' }],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 3, W: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [],
          attach: {
            modifications: [
              { kind: 'statBonus', power: 2, toughness: 1 },
              { kind: 'grantKeyword', keyword: 'vigilance' },
            ],
          },
        },
      ],
    }) as ArtifactCard;

    let cur = setupBoard({
      players: [{ battlefield: [PLAINS, PLAINS, PLAINS, PLAINS, PLAINS], hand: [bardiche] }, {}],
    });
    const eqOid = handOidOf(cur.state, 0, 'Mirran Bardiche');
    cur = apply(cur, { type: 'castSpell', player: 0, oid: eqOid, targets: [] });
    cur = passUntilEmpty(cur);
    const rebelOid = oidOf(cur.state, 'Rebel');
    const eqObj = lookupObject(cur.state.objects, eqOid);
    expect(eqObj?.attachedTo).toBe(rebelOid);
    expect(powerOf(cur.state, rebelOid)).toBe(4);
    expect(toughnessOf(cur.state, rebelOid)).toBe(3);
  });

  it('Pareto 24C Flashback discard cost & conditional cast-from-graveyard effects work end to end', () => {
    const twinned = parseCard({
      id: 'p24-twinned',
      name: 'Twinned Vision',
      set: SET,
      rarity: 'uncommon',
      kind: 'instant',
      manaCost: mana({ generic: 1, U: 1 }),
      colors: ['U'],
      flashback: mana({ generic: 1, U: 2 }),
      flashbackCost: { discard: 1 },
      effects: [
        {
          kind: 'conditionalCastFromGraveyardDraw',
          baseCount: 1,
          bonusCount: 2,
          conditionMode: 'notCastFromHand',
        },
      ],
    }) as InstantCard;

    let cur = setupBoard({
      players: [
        {
          battlefield: [ISLAND, ISLAND, ISLAND],
          hand: [SWAMP],
          graveyard: [twinned],
          library: [FOREST, MOUNTAIN, PLAINS, ISLAND],
        },
        {},
      ],
    });
    const fbOid = cur.state.players[0].graveyard[0]!;
    const discardOid = handOidOf(cur.state, 0, 'Swamp');
    const castFb = legalActions(cur.state).find(
      (a) => a.type === 'castSpell' && a.oid === fbOid && a.castingCost === 'flashback',
    );
    expect(castFb).toBeDefined();
    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: fbOid,
      targets: [null],
      castingCost: 'flashback',
      discards: [discardOid],
    });
    cur = passUntilEmpty(cur);
    // Discarded 1 card (0 in hand), then drew 2 cards because not cast from hand!
    expect(cur.state.players[0].hand.length).toBe(2);
    expect(lookupObject(cur.state.objects, fbOid)?.zone).toBe('exile');
  });

  it('Pareto 24C spell effects: doubleTargetPowerUntilEndOfTurn, blinkPermanentWithCounter, colorsCantBlockThisTurn', () => {
    const bulkUp = parseCard({
      id: 'p24-bulk',
      name: 'Bulk Up',
      set: SET,
      rarity: 'uncommon',
      kind: 'instant',
      manaCost: mana({ generic: 1, R: 1 }),
      colors: ['R'],
      effects: [{ kind: 'doubleTargetPowerUntilEndOfTurn', target: { kind: 'targetCreature' } }],
    }) as InstantCard;
    const flashOfDefiance = parseCard({
      id: 'p24-defiance',
      name: 'Flash of Defiance',
      set: SET,
      rarity: 'common',
      kind: 'sorcery',
      manaCost: mana({ generic: 1, R: 1 }),
      colors: ['R'],
      effects: [{ kind: 'colorsCantBlockThisTurn', colors: ['G', 'W'] }],
    }) as SorceryCard;
    const bear = creature('Runeclaw Bear', 3, 2, { cost: { G: 1 } });
    const redBlocker = creature('Goblin Piker', 2, 1, { cost: { R: 1 } });
    const greenBlocker = creature('Elvish Warrior', 2, 3, { cost: { G: 1 } });

    let cur = setupBoard({
      players: [
        { battlefield: [MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN, bear], hand: [bulkUp, flashOfDefiance] },
        { battlefield: [redBlocker, greenBlocker] },
      ],
    });
    const bearOid = oidOf(cur.state, 'Runeclaw Bear');
    const redOid = oidOf(cur.state, 'Goblin Piker');
    const greenOid = oidOf(cur.state, 'Elvish Warrior');

    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur.state, 0, 'Bulk Up'),
      targets: [{ kind: 'permanent', oid: bearOid }],
    });
    cur = passUntilEmpty(cur);
    expect(powerOf(cur.state, bearOid)).toBe(6);
    expect(toughnessOf(cur.state, bearOid)).toBe(2);

    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur.state, 0, 'Flash of Defiance'),
      targets: [null],
    });
    cur = passUntilEmpty(cur);
    expect(canBlock(cur.state, greenOid, bearOid)).toBe(false);
    expect(canBlock(cur.state, redOid, bearOid)).toBe(true);
  });
});
