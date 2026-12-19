import {
  mana,
  parseCard,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type InstantCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  canBlock,
  counterCount,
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

const SET = { code: 'P26', collectorNumber: 1 };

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
    seed: 'pareto26d-commander-keywords',
    active: spec.active ?? 0,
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
  for (let i = 0; i < 24; i += 1) {
    if (current.state.stack.length === 0) break;
    const pass = legalActions(current.state).find((a) => a.type === 'passPriority');
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

function advanceToSeat0Upkeep(spec: { readonly players: readonly [SeatSpec, SeatSpec] }): ReduceResult {
  let cur = setupBoard({
    players: spec.players,
    step: 'precombatMain',
    active: 1,
  });
  for (let i = 0; i < 64; i += 1) {
    if (cur.state.turn.active === 0 && cur.state.turn.step === 'upkeep') break;
    const actions = legalActions(cur.state);
    const next =
      actions.find((a) => a.type === 'passPriority') ??
      actions.find((a) => a.type === 'declareAttackers' && a.attackers.length === 0);
    if (!next) break;
    cur = apply(cur, next);
  }
  return cur;
}

describe('Pareto 26D kernel mechanics: Partner, Cumulative upkeep, Devour, Exploit, Foretell, ModalBonus', () => {
  it('CR 702.124: Partner with [Name] searches library on entry and puts partner into hand', () => {
    const leyWeaver = parseCard({
      id: 'p26-ley',
      name: 'Ley Weaver',
      set: SET,
      rarity: 'uncommon',
      kind: 'creature',
      manaCost: mana({ generic: 3, G: 1 }),
      colors: ['G'],
      subtypes: ['Human', 'Druid'],
      power: 2,
      toughness: 2,
      keywords: [],
      keywordAbilities: [{ kind: 'partner', partnerWith: 'Lore Weaver' }],
    }) as CreatureCard;
    const loreWeaver = parseCard({
      id: 'p26-lore',
      name: 'Lore Weaver',
      set: SET,
      rarity: 'uncommon',
      kind: 'creature',
      manaCost: mana({ generic: 3, U: 1 }),
      colors: ['U'],
      subtypes: ['Human', 'Wizard'],
      power: 2,
      toughness: 2,
      keywords: [],
      keywordAbilities: [{ kind: 'partner', partnerWith: 'Ley Weaver' }],
    }) as CreatureCard;

    let cur = setupBoard({
      players: [
        { battlefield: [ISLAND, ISLAND, ISLAND, ISLAND], hand: [loreWeaver], library: [ISLAND, leyWeaver] },
        {},
      ],
    });
    const loreOid = handOidOf(cur.state, 0, 'Lore Weaver');
    cur = apply(cur, { type: 'castSpell', player: 0, oid: loreOid, targets: [] });
    cur = passUntilEmpty(cur);
    // Partner with trigger is on the stack; pass priority to resolve it and pause on resolutionChoice
    cur = passUntilEmpty(cur);
    const takeAction = legalActions(cur.state).find(
      (a) => a.type === 'answerResolutionChoice' && a.option.startsWith('take:'),
    );
    expect(takeAction).toBeDefined();
    cur = apply(cur, takeAction!);
    expect(
      cur.state.players[0].hand.some((id) => lookupObject(cur.state.objects, id)?.card.name === 'Ley Weaver'),
    ).toBe(true);
  });

  it('Partner: Ghost of Ramirez DePietro cannot be blocked by creatures with toughness 3 or greater', () => {
    const ghost = parseCard({
      id: 'p26-ghost',
      name: 'Ghost of Ramirez DePietro',
      set: SET,
      rarity: 'uncommon',
      kind: 'creature',
      supertypes: ['legendary'],
      manaCost: mana({ generic: 2, U: 1 }),
      colors: ['U'],
      subtypes: ['Spirit', 'Pirate'],
      power: 2,
      toughness: 3,
      keywords: [],
      keywordAbilities: [{ kind: 'partner' }],
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'cantBeBlockedByFilter', blocker: { minToughness: 3 } },
        },
      ],
    }) as CreatureCard;
    const bigBlocker = creature('Hill Giant', 3, 3);
    const smallBlocker = creature('Grizzly Bears', 2, 2);

    const cur = setupBoard({
      players: [{ battlefield: [ghost] }, { battlefield: [bigBlocker, smallBlocker] }],
      step: 'precombatMain',
    });
    const ghostOid = oidOf(cur.state, 'Ghost of Ramirez DePietro');
    const bigOid = oidOf(cur.state, 'Hill Giant');
    const smallOid = oidOf(cur.state, 'Grizzly Bears');

    expect(canBlock(cur.state, bigOid, ghostOid)).toBe(false);
    expect(canBlock(cur.state, smallOid, ghostOid)).toBe(true);
  });

  it('CR 702.24a: Cumulative upkeep places age counters each upkeep and sacrifices when unpaid', () => {
    const efreet = parseCard({
      id: 'p26-efreet',
      name: 'Uktabi Efreet',
      set: SET,
      rarity: 'common',
      kind: 'creature',
      manaCost: mana({ generic: 2, G: 2 }),
      colors: ['G'],
      subtypes: ['Efreet'],
      power: 5,
      toughness: 4,
      keywords: [],
      keywordAbilities: [{ kind: 'cumulativeUpkeep', cost: mana({ G: 1 }) }],
    }) as CreatureCard;

    // With 1 Forest available: upkeep puts 1 age counter, player pays {G} and keeps it
    let cur = advanceToSeat0Upkeep({
      players: [{ battlefield: [efreet, FOREST] }, {}],
    });
    const efreetOid = oidOf(cur.state, 'Uktabi Efreet');
    // Upkeep trigger is on stack; pass priority to resolve
    cur = passUntilEmpty(cur);
    expect(counterCount(lookupObject(cur.state.objects, efreetOid)!.counters, 'age')).toBe(1);
    const payAction = legalActions(cur.state).find(
      (a) => a.type === 'answerResolutionChoice' && a.option === 'pay',
    );
    expect(payAction).toBeDefined();
    cur = apply(cur, payAction!);
    expect(lookupObject(cur.state.objects, efreetOid)?.zone).toBe('battlefield');

    // Without mana available: automatically sacrificed after age counter is placed
    let curNoMana = advanceToSeat0Upkeep({
      players: [{ battlefield: [efreet] }, {}],
    });
    const efreet2Oid = oidOf(curNoMana.state, 'Uktabi Efreet');
    curNoMana = passUntilEmpty(curNoMana);
    expect(lookupObject(curNoMana.state.objects, efreet2Oid)?.zone).toBe('graveyard');
  });

  it('CR 702.24a: Non-mana cumulative upkeep (pay life) deducts life per age counter or sacrifices', () => {
    const gallowbraid = parseCard({
      id: 'p26-gallowbraid',
      name: 'Gallowbraid',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      supertypes: ['legendary'],
      manaCost: mana({ generic: 3, B: 2 }),
      colors: ['B'],
      subtypes: ['Phyrexian', 'Horror'],
      power: 5,
      toughness: 5,
      keywords: ['trample'],
      keywordAbilities: [{ kind: 'cumulativeUpkeep', payLife: 1 }],
    }) as CreatureCard;

    let cur = advanceToSeat0Upkeep({
      players: [{ battlefield: [gallowbraid] }, {}],
    });
    const oid = oidOf(cur.state, 'Gallowbraid');
    cur = passUntilEmpty(cur);
    const pay = legalActions(cur.state).find(
      (a) => a.type === 'answerResolutionChoice' && a.option === 'pay',
    );
    expect(pay).toBeDefined();
    cur = apply(cur, pay!);
    expect(cur.state.players[0].life).toBe(19);
    expect(lookupObject(cur.state.objects, oid)?.zone).toBe('battlefield');
  });

  it('CR 702.82a: Devour N sacrifices chosen creatures on entry, adds N*k +1/+1 counters, and fires devourCountEffect', () => {
    const skullmulcher = parseCard({
      id: 'p26-skullmulcher',
      name: 'Skullmulcher',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      manaCost: mana({ generic: 4, G: 1 }),
      colors: ['G'],
      subtypes: ['Elemental'],
      power: 3,
      toughness: 3,
      keywords: [],
      keywordAbilities: [{ kind: 'devour', count: 2 }],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          printedSourceReference: 'thisCreature',
          effects: [{ kind: 'devourCountEffect', mode: 'drawPerDevoured' }],
        },
      ],
    }) as CreatureCard;
    const fodderA = creature('Fodder A', 1, 1);
    const fodderB = creature('Fodder B', 1, 1);

    let cur = setupBoard({
      players: [
        {
          battlefield: [FOREST, FOREST, FOREST, FOREST, FOREST, fodderA, fodderB],
          hand: [skullmulcher],
          library: [ISLAND, MOUNTAIN, PLAINS, SWAMP],
        },
        {},
      ],
    });
    const skullOid = handOidOf(cur.state, 0, 'Skullmulcher');
    const handBefore = cur.state.players[0].hand.length - 1;
    cur = apply(cur, { type: 'castSpell', player: 0, oid: skullOid, targets: [] });
    cur = passUntilEmpty(cur);
    // Pause 1: devour Fodder A
    const sac1 = legalActions(cur.state).find(
      (a) => a.type === 'answerResolutionChoice' && a.option.startsWith('sac:'),
    );
    expect(sac1).toBeDefined();
    cur = apply(cur, sac1!);
    // Pause 2: devour Fodder B (last eligible creature -> auto-commits entry!)
    const sac2 = legalActions(cur.state).find(
      (a) => a.type === 'answerResolutionChoice' && a.option.startsWith('sac:'),
    );
    expect(sac2).toBeDefined();
    cur = apply(cur, sac2!);
    // Resolve ETB draw trigger
    cur = passUntilEmpty(cur);

    expect(powerOf(cur.state, skullOid)).toBe(3 + 4);
    expect(toughnessOf(cur.state, skullOid)).toBe(3 + 4);
    expect(counterCount(lookupObject(cur.state.objects, skullOid)!.counters, 'plusOnePlusOne')).toBe(4);
    expect(cur.state.players[0].hand.length).toBe(handBefore + 2);
  });

  it('CR 702.110: Exploit optionally sacrifices a creature and triggers When this creature exploits a creature', () => {
    const faithful = parseCard({
      id: 'p26-faithful',
      name: "Sidisi's Faithful",
      set: SET,
      rarity: 'common',
      kind: 'creature',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      subtypes: ['Snake', 'Wizard'],
      power: 0,
      toughness: 4,
      keywords: [],
      keywordAbilities: [{ kind: 'exploit' }],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'selfExploits' },
          printedSourceReference: 'thisCreature',
          effects: [{ kind: 'drawCards', count: 2, target: { kind: 'noTarget' } }],
        },
      ],
    }) as CreatureCard;
    const fodder = creature('Sac Fodder', 1, 1);

    let cur = setupBoard({
      players: [{ battlefield: [ISLAND, fodder], hand: [faithful], library: [PLAINS, MOUNTAIN, FOREST] }, {}],
    });
    const faithfulOid = handOidOf(cur.state, 0, "Sidisi's Faithful");
    const fodderOid = oidOf(cur.state, 'Sac Fodder');
    cur = apply(cur, { type: 'castSpell', player: 0, oid: faithfulOid, targets: [] });
    cur = passUntilEmpty(cur);
    // Exploit trigger pauses with sac options
    const sacFodder = legalActions(cur.state).find(
      (a) => a.type === 'answerResolutionChoice' && a.option === `sac:${fodderOid}`,
    );
    expect(sacFodder).toBeDefined();
    cur = apply(cur, sacFodder!);
    // Resolve selfExploits trigger (draws 2)
    cur = passUntilEmpty(cur);
    expect(lookupObject(cur.state.objects, fodderOid)?.zone).toBe('graveyard');
    expect(cur.state.players[0].hand.length).toBe(2);
  });

  it('CR 702.143: Foretell exiles face down for {2}, cannot cast same turn, casts on later turn for foretell cost with bonus', () => {
    const fireball = parseCard({
      id: 'p26-dbf',
      name: 'Delayed Blast Fireball',
      set: SET,
      rarity: 'rare',
      kind: 'instant',
      manaCost: mana({ generic: 1, R: 2 }),
      colors: ['R'],
      effects: [
        {
          kind: 'conditionalForetellEffect',
          mode: 'damageEachOpponentAndTheirCreaturesCastFromExile',
          baseAmount: 2,
          bonusAmount: 5,
        },
      ],
      keywordAbilities: [{ kind: 'foretell', cost: mana({ generic: 4, R: 2 }), printedLast: true }],
    }) as InstantCard;

    let cur = setupBoard({
      players: [
        { battlefield: [MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN], hand: [fireball] },
        {},
      ],
    });
    const fbOid = handOidOf(cur.state, 0, 'Delayed Blast Fireball');
    const foretellAction = legalActions(cur.state).find((a) => a.type === 'foretellCard' && a.oid === fbOid);
    expect(foretellAction).toBeDefined();
    cur = apply(cur, foretellAction!);
    expect(lookupObject(cur.state.objects, fbOid)?.zone).toBe('exile');
    expect(lookupObject(cur.state.objects, fbOid)?.foretold?.owner).toBe(0);

    // Same turn: CANNOT cast for foretell cost!
    const sameTurnCast = legalActions(cur.state).find(
      (a) => a.type === 'castSpell' && a.oid === fbOid && a.castingCost === 'foretell',
    );
    expect(sameTurnCast).toBeUndefined();

    // Advance cleanly to seat 0's next precombatMain (mountains untap, later turn)
    const startTurn = cur.state.turn.number;
    for (let i = 0; i < 64; i += 1) {
      if (
        cur.state.turn.active === 0 &&
        cur.state.turn.step === 'precombatMain' &&
        cur.state.turn.number > startTurn
      ) {
        break;
      }
      const pass = legalActions(cur.state).find((a) => a.type === 'passPriority');
      if (!pass) break;
      cur = apply(cur, pass);
    }
    const laterCast = legalActions(cur.state).find(
      (a) => a.type === 'castSpell' && a.oid === fbOid && a.castingCost === 'foretell',
    );
    expect(laterCast).toBeDefined();
    const res = passUntilEmpty(apply(cur, laterCast!));
    // Cast from exile -> deals 5 damage instead of 2!
    expect(res.state.players[1].life).toBe(15);
  });

  it('CR 700.2: modalBonus unlocks extra modes only when condition is met (Flame of Anor)', () => {
    const flame = parseCard({
      id: 'p26-flame',
      name: 'Flame of Anor',
      set: SET,
      rarity: 'rare',
      kind: 'instant',
      manaCost: mana({ generic: 1, U: 1, R: 1 }),
      colors: ['U', 'R'],
      effects: [],
      modes: [
        { effects: [{ kind: 'drawCards', count: 2, target: { kind: 'targetPlayer' } }] },
        { effects: [{ kind: 'dealDamage', amount: 5, target: { kind: 'targetCreature' } }] },
      ],
      modalBonus: {
        condition: { kind: 'controlSubtype', subtype: 'Wizard' },
        unlockedMax: 2,
        optional: true,
      },
    }) as InstantCard;
    const wizard = parseCard({
      id: 'p26-wiz',
      name: 'Sage Wizard',
      set: SET,
      rarity: 'common',
      kind: 'creature',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      subtypes: ['Human', 'Wizard'],
      power: 1,
      toughness: 1,
      keywords: [],
    }) as CreatureCard;
    const bear = creature('Grizzly Bears', 2, 2);

    // Without a Wizard: choosing both modes (bitmask 3) is illegal!
    const noWiz = setupBoard({
      players: [{ battlefield: [ISLAND, MOUNTAIN, ISLAND], hand: [flame] }, { battlefield: [bear] }],
    });
    const flameOidNoWiz = handOidOf(noWiz.state, 0, 'Flame of Anor');
    const bearOidNoWiz = oidOf(noWiz.state, 'Grizzly Bears');
    expect(
      validateAction(noWiz.state, {
        type: 'castSpell',
        player: 0,
        oid: flameOidNoWiz,
        mode: 3,
        targets: [
          { kind: 'player', player: 0 },
          { kind: 'permanent', oid: bearOidNoWiz },
        ],
      }),
    ).toContain('extra modal choices');

    // With a Wizard: choosing both modes (bitmask 3) is legal and resolves both!
    let withWiz = setupBoard({
      players: [{ battlefield: [ISLAND, MOUNTAIN, ISLAND, wizard], hand: [flame] }, { battlefield: [bear] }],
    });
    const flameOid = handOidOf(withWiz.state, 0, 'Flame of Anor');
    const bearOid = oidOf(withWiz.state, 'Grizzly Bears');
    withWiz = apply(withWiz, {
      type: 'castSpell',
      player: 0,
      oid: flameOid,
      mode: 3,
      targets: [
        { kind: 'player', player: 0 },
        { kind: 'permanent', oid: bearOid },
      ],
    });
    withWiz = passUntilEmpty(withWiz);
    expect(withWiz.state.players[0].hand.length).toBe(2);
    expect(lookupObject(withWiz.state.objects, bearOid)?.zone).toBe('graveyard');
  });

  it('Wave of Terror destroys creatures with mana value equal to age counters', () => {
    const wave = parseCard({
      id: 'p26-wave',
      name: 'Wave of Terror',
      set: SET,
      rarity: 'rare',
      kind: 'enchantment',
      manaCost: mana({ generic: 2, B: 1 }),
      colors: ['B'],
      keywordAbilities: [{ kind: 'cumulativeUpkeep', cost: mana({ generic: 1 }) }],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'phase', step: 'draw', controller: 'you' },
          effects: [
            {
              kind: 'destroyCreaturesWithManaValueEqualToSourceCounters',
              counter: 'age',
              sourceNoun: 'enchantment',
              cantBeRegenerated: true,
            },
          ],
        },
      ],
    }) as EnchantmentCard;
    const oneDrop = parseCard({
      id: 'p26-one',
      name: 'Savannah Lions',
      set: SET,
      rarity: 'common',
      kind: 'creature',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      subtypes: ['Cat'],
      power: 2,
      toughness: 1,
      keywords: [],
    }) as CreatureCard;
    const twoDrop = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });

    let cur = advanceToSeat0Upkeep({
      players: [{ battlefield: [wave, SWAMP, SWAMP] }, { battlefield: [oneDrop, twoDrop] }],
    });
    const lionOid = oidOf(cur.state, 'Savannah Lions');
    const bearOid = oidOf(cur.state, 'Grizzly Bears');
    // Upkeep: put 1 age counter, pay {1}
    cur = passUntilEmpty(cur);
    const pay = legalActions(cur.state).find(
      (a) => a.type === 'answerResolutionChoice' && a.option === 'pay',
    );
    expect(pay).toBeDefined();
    cur = apply(cur, pay!);
    // Pass through upkeep into draw step -> destroys MV 1 creature (Savannah Lions), spares MV 2 (Grizzly Bears)!
    cur = apply(cur, { type: 'passPriority', player: 0 });
    cur = apply(cur, { type: 'passPriority', player: 1 });
    cur = passUntilEmpty(cur);
    expect(lookupObject(cur.state.objects, lionOid)?.zone).toBe('graveyard');
    expect(lookupObject(cur.state.objects, bearOid)?.zone).toBe('battlefield');
  });

  it("Sevinne's Reclamation returns MV<=3 permanent from graveyard and copies itself on flashback", () => {
    const sevinne = parseCard({
      id: 'p26-sevinne',
      name: "Sevinne's Reclamation",
      set: SET,
      rarity: 'rare',
      kind: 'sorcery',
      manaCost: mana({ generic: 2, W: 1 }),
      colors: ['W'],
      effects: [
        {
          kind: 'returnPermanentFromGraveyardCopyIfCastFromGraveyard',
          target: {
            kind: 'targetCardInYourGraveyard',
            filter: {
              cardTypes: ['artifact', 'creature', 'enchantment', 'land', 'planeswalker'],
              maxManaValue: 3,
            },
          },
          maxManaValue: 3,
        },
      ],
      flashback: mana({ generic: 4, W: 1 }),
    }) as SorceryCard;
    const bearA = creature('Bear A', 2, 2);
    const bearB = creature('Bear B', 2, 2);

    let cur = setupBoard({
      players: [
        {
          battlefield: [PLAINS, PLAINS, PLAINS, PLAINS, PLAINS],
          graveyard: [sevinne, bearA, bearB],
        },
        {},
      ],
    });
    const sevOid = cur.state.players[0].graveyard.find(
      (id) => lookupObject(cur.state.objects, id)?.card.name === "Sevinne's Reclamation",
    )!;
    const bearAOid = cur.state.players[0].graveyard.find(
      (id) => lookupObject(cur.state.objects, id)?.card.name === 'Bear A',
    )!;
    const bearBOid = cur.state.players[0].graveyard.find(
      (id) => lookupObject(cur.state.objects, id)?.card.name === 'Bear B',
    )!;

    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: sevOid,
      castingCost: 'flashback',
      targets: [{ kind: 'card', oid: bearAOid }],
    });
    cur = passUntilEmpty(cur);
    expect(lookupObject(cur.state.objects, bearAOid)?.zone).toBe('battlefield');
    expect(lookupObject(cur.state.objects, bearBOid)?.zone).toBe('battlefield');
    expect(lookupObject(cur.state.objects, sevOid)?.zone).toBe('exile');
  });
});
