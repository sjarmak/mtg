import { mana, parseCard, renderOracleText, type Card } from '@mtg/dsl';
import {
  counterCount,
  hasCardType,
  hasSubtype,
  legalActions,
  lookupObject,
  pendingDecision,
  powerOf,
  scenario,
  toughnessOf,
  type Action,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, SWAMP, creature, instant, sorcery } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

function darkblast(): Card {
  return parseCard({
    id: 'rav-82-darkblast',
    name: 'Darkblast',
    rarity: 'uncommon',
    set: { code: 'RAV', collectorNumber: 82 },
    colors: ['B'],
    kind: 'instant',
    manaCost: mana({ B: 1 }),
    keywordAbilities: [{ kind: 'dredge', count: 3, printedReminder: true, printedLast: true }],
    effects: [
      { kind: 'pumpUntilEndOfTurn', power: -1, toughness: -1, target: { kind: 'targetCreature' } },
    ],
  });
}

function nightmareVoid(): Card {
  return parseCard({
    id: 'rav-97-nightmare-void',
    name: 'Nightmare Void',
    rarity: 'uncommon',
    set: { code: 'RAV', collectorNumber: 97 },
    colors: ['B'],
    kind: 'sorcery',
    manaCost: mana({ generic: 3, B: 1 }),
    keywordAbilities: [{ kind: 'dredge', count: 2, printedReminder: true, printedLast: true }],
    effects: [{ kind: 'chooseDiscard', count: 1, target: { kind: 'targetPlayer' } }],
  });
}

function exploreCard(): Card {
  return parseCard({
    id: 'wwk-99-explore',
    name: 'Explore',
    rarity: 'common',
    set: { code: 'WWK', collectorNumber: 99 },
    colors: ['G'],
    kind: 'sorcery',
    manaCost: mana({ generic: 1, G: 1 }),
    printedEffectParagraphBreaks: [1],
    effects: [
      { kind: 'extraLandPlayThisTurn' },
      { kind: 'drawCards', count: 1, target: { kind: 'noTarget' } },
    ],
  });
}

function vastwoodAnimist(): Card {
  return parseCard({
    id: 'wwk-116-vastwood-animist',
    name: 'Vastwood Animist',
    rarity: 'uncommon',
    set: { code: 'WWK', collectorNumber: 116 },
    colors: ['G'],
    kind: 'creature',
    subtypes: ['Elf', 'Shaman', 'Ally'],
    manaCost: mana({ generic: 2, G: 1 }),
    power: 1,
    toughness: 1,
    abilities: [
      {
        kind: 'activated',
        cost: { mana: mana({}), tapSelf: true, sacrificeSelf: false },
        effects: [
          {
            kind: 'animateTargetLands',
            duration: 'endOfTurn',
            power: 0,
            toughness: 0,
            powerToughnessFrom: {
              kind: 'filteredCount',
              zone: 'battlefield',
              whose: 'you',
              filter: { subtypes: ['Ally'] },
            },
            subtypes: ['Elemental'],
            keywords: [],
            target: { kind: 'targetPermanentYouControl', filter: { cardTypes: ['land'] } },
          },
        ],
      },
    ],
  });
}

function ragingRavine(): Card {
  return parseCard({
    id: 'wwk-141-raging-ravine',
    name: 'Raging Ravine',
    rarity: 'rare',
    set: { code: 'WWK', collectorNumber: 141 },
    colors: [],
    kind: 'land',
    producesMana: ['R', 'G'],
    entryReplacement: { kind: 'entersTapped' },
    printedEntryReference: 'thisLand',
    abilities: [
      {
        kind: 'activated',
        cost: { mana: mana({ generic: 2, R: 1, G: 1 }), tapSelf: false, sacrificeSelf: false },
        printedSourceReference: 'thisLand',
        effects: [
          {
            kind: 'animateSourceUntilEndOfTurn',
            sourceLand: true,
            power: 3,
            toughness: 3,
            colors: ['R', 'G'],
            subtypes: ['Elemental'],
            keywords: [],
            grantedTriggeredAbility: {
              kind: 'triggered',
              condition: 'selfAttacks',
              effects: [
                {
                  kind: 'putCounters',
                  counter: 'plusOnePlusOne',
                  count: 1,
                  target: { kind: 'selfCreature' },
                },
              ],
            },
            printedDurationFirst: true,
            target: { kind: 'selfPermanent' },
          },
        ],
      },
    ],
  });
}

function spellskite(): Card {
  return parseCard({
    id: 'nph-159-spellskite',
    name: 'Spellskite',
    rarity: 'rare',
    set: { code: 'NPH', collectorNumber: 159 },
    colors: [],
    kind: 'creature',
    artifact: true,
    subtypes: ['Phyrexian', 'Horror'],
    manaCost: mana({ generic: 2 }),
    power: 0,
    toughness: 4,
    abilities: [
      {
        kind: 'activated',
        cost: { mana: mana({ phyrexian: { U: 1 } }), tapSelf: false, sacrificeSelf: false },
        printedPhyrexianReminder: true,
        effects: [{ kind: 'changeTargetToSelf' }],
      },
    ],
  });
}

const DIVINATION = sorcery(
  'Divination',
  [{ kind: 'drawCards', count: 2, target: { kind: 'noTarget' } }],
  { generic: 2, U: 1 },
);

const LIGHTNING_BOLT = instant(
  'Lightning Bolt',
  [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
  { R: 1 },
);

const LAVA_SPIKE = sorcery(
  'Lava Spike',
  [{ kind: 'dealDamage', amount: 3, target: { kind: 'targetPlayer' } }],
  { R: 1 },
);

const GRIZZLY_BEARS = creature('Grizzly Bears', 2, 2);
const ALLY_SCOUT = parseCard({
  id: 'tst-graypelt-hunter',
  name: 'Graypelt Hunter',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 11 },
  colors: ['G'],
  kind: 'creature',
  subtypes: ['Human', 'Warrior', 'Ally'],
  manaCost: mana({ generic: 3, G: 1 }),
  power: 2,
  toughness: 2,
});
const PINGER = parseCard({
  id: 'tst-prodigal-pyromancer',
  name: 'Prodigal Pyromancer',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 12 },
  colors: ['R'],
  kind: 'creature',
  subtypes: ['Human', 'Wizard'],
  manaCost: mana({ generic: 2, R: 1 }),
  power: 1,
  toughness: 1,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: mana({}), tapSelf: true, sacrificeSelf: false },
      effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'targetCreature' } }],
    },
  ],
});

const GIANT_STRENGTH = parseCard({
  id: 'tst-giant-strength',
  name: 'Giant Strength',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 10 },
  colors: ['R'],
  kind: 'enchantment',
  subtypes: ['Aura'],
  manaCost: mana({ R: 2 }),
  aura: {
    enchant: 'creature',
    modifications: [{ kind: 'statBonus', power: 2, toughness: 2 }],
  },
});

function passUntil(
  initial: ReduceResult,
  predicate: (r: ReduceResult) => boolean,
  maxSteps = 40,
): ReduceResult {
  let r = initial;
  for (let i = 0; i < maxSteps; i++) {
    if (predicate(r)) return r;
    const dec = pendingDecision(r.state);
    if (dec === null) break;
    if (dec.kind === 'priority') {
      r = apply(r, { type: 'passPriority', player: dec.player });
    } else if (dec.kind === 'declareAttackers') {
      r = apply(r, { type: 'declareAttackers', player: dec.player, attackers: [] });
    } else if (dec.kind === 'declareBlockers') {
      r = apply(r, { type: 'declareBlockers', player: dec.player, blocks: [] });
    } else {
      break;
    }
  }
  return r;
}

function passBoth(initial: ReduceResult): ReduceResult {
  let r = initial;
  const first = pendingDecision(r.state);
  if (first?.kind === 'priority') r = apply(r, { type: 'passPriority', player: first.player });
  const second = pendingDecision(r.state);
  if (second?.kind === 'priority') r = apply(r, { type: 'passPriority', player: second.player });
  return r;
}

describe('wave 14a: Dredge, Explore, dynamic/trigger manlands, and Spellskite', () => {
  it('replaces a draw-step draw with Dredge N (mills N, returns to hand, does not count as drawn)', () => {
    const db = darkblast();
    expect(renderOracleText(db)).toBe(
      'Target creature gets -1/-1 until end of turn.\nDredge 3 (If you would draw a card, you may mill three cards instead. If you do, return this card from your graveyard to your hand.)',
    );

    let r = scenario({
      turn: 3,
      step: 'upkeep',
      active: 0,
      graveyards: [[db], []],
      libraries: [
        [SWAMP, FOREST, ISLAND, MOUNTAIN],
        [SWAMP, SWAMP],
      ],
    });
    const dbOid = r.state.players[0].graveyard[0]!;

    r = passUntil(r, (cur) => pendingDecision(cur.state)?.kind === 'dredge');
    const dec = pendingDecision(r.state);
    expect(dec?.kind).toBe('dredge');
    if (dec?.kind !== 'dredge') throw new Error('expected dredge decision');
    expect(dec.player).toBe(0);
    expect(dec.candidates).toEqual([{ oid: dbOid, count: 3 }]);

    const eventsBeforeDredge = r.events.length;
    r = apply(r, { type: 'chooseDredge', player: 0, oid: dbOid });
    expect(r.state.players[0].hand).toContain(dbOid);
    expect(r.state.players[0].graveyard).toHaveLength(3);
    expect(r.state.players[0].library).toHaveLength(1);
    expect(r.events.slice(eventsBeforeDredge).some((e) => e.type === 'cardDrawn')).toBe(false);
    expect(r.state.turn.cardsDrawnThisTurn?.[0] ?? 0).toBe(0);
    expect(pendingDecision(r.state)?.kind).toBe('priority');
  });

  it('enforces Dredge library-size requirement (CR 702.52b) and allows declining to draw normally', () => {
    const db = darkblast();
    const nv = nightmareVoid();
    let r = scenario({
      turn: 3,
      step: 'upkeep',
      active: 0,
      graveyards: [[db, nv], []],
      libraries: [
        [SWAMP, FOREST],
        [SWAMP, SWAMP],
      ],
    });
    const nvOid = r.state.players[0].graveyard[1]!;

    r = passUntil(r, (cur) => pendingDecision(cur.state)?.kind === 'dredge');
    const dec = pendingDecision(r.state);
    expect(dec?.kind).toBe('dredge');
    if (dec?.kind !== 'dredge') throw new Error('expected dredge decision');
    // Darkblast (dredge 3) is ineligible with only 2 cards in library; Nightmare Void (dredge 2) is eligible.
    expect(dec.candidates).toEqual([{ oid: nvOid, count: 2 }]);

    r = apply(r, { type: 'chooseDredge', player: 0, oid: null });
    expect(r.state.players[0].hand).toHaveLength(1);
    expect(r.state.players[0].graveyard).toHaveLength(2);
    expect(r.state.players[0].library).toHaveLength(1);
    expect(r.events.some((e) => e.type === 'cardDrawn' && e.player === 0)).toBe(true);
    expect(r.state.turn.cardsDrawnThisTurn?.[0]).toBe(1);
  });

  it('chains Dredge across individual draws of a multi-card draw spell (CR 121.2)', () => {
    const db = darkblast();
    const nv = nightmareVoid();
    let r = scenario({
      turn: 3,
      step: 'precombatMain',
      active: 0,
      hands: [[DIVINATION], []],
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
      ],
      graveyards: [[nv], []],
      // Top 2 cards contain Darkblast; 3 more cards below for Dredge 3.
      libraries: [
        [SWAMP, db, FOREST, ISLAND, MOUNTAIN, SWAMP],
        [SWAMP, SWAMP],
      ],
    });
    const divOid = handOidOf(r.state, 0, 'Divination');
    const nvOid = r.state.players[0].graveyard[0]!;
    const dbOid = r.state.players[0].library[1]!;

    r = apply(r, { type: 'castSpell', player: 0, oid: divOid, targets: [null] });
    r = passBoth(r);

    // Draw 1: dredge Nightmare Void (mills SWAMP and Darkblast).
    const dec1 = pendingDecision(r.state);
    expect(dec1?.kind).toBe('dredge');
    if (dec1?.kind !== 'dredge') throw new Error('expected first dredge decision');
    expect(dec1.candidates).toEqual([{ oid: nvOid, count: 2 }]);
    r = apply(r, { type: 'chooseDredge', player: 0, oid: nvOid });

    // Draw 2: Darkblast is now in graveyard and immediately eligible!
    const dec2 = pendingDecision(r.state);
    expect(dec2?.kind).toBe('dredge');
    if (dec2?.kind !== 'dredge') throw new Error('expected second dredge decision');
    expect(dec2.candidates).toEqual([{ oid: dbOid, count: 3 }]);
    r = apply(r, { type: 'chooseDredge', player: 0, oid: dbOid });

    expect(r.state.players[0].hand).toContain(nvOid);
    expect(r.state.players[0].hand).toContain(dbOid);
    expect(r.state.players[0].library).toHaveLength(1);
    expect(pendingDecision(r.state)?.kind).toBe('priority');
  });

  it('Explore grants cumulative extra land plays for the turn and resets on the next turn (CR 305.2)', () => {
    const exp = exploreCard();
    expect(renderOracleText(exp)).toBe('You may play an additional land this turn.\nDraw a card.');

    let r = scenario({
      turn: 3,
      step: 'precombatMain',
      active: 0,
      hands: [[FOREST, MOUNTAIN, ISLAND, exp, exp], []],
      battlefield: [
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      libraries: [
        [SWAMP, SWAMP, SWAMP, SWAMP],
        [SWAMP, SWAMP, SWAMP],
      ],
    });

    const land1 = handOidOf(r.state, 0, 'Forest');
    const land2 = handOidOf(r.state, 0, 'Mountain');
    const land3 = handOidOf(r.state, 0, 'Island');
    const [exp1, exp2] = r.state.players[0].hand.filter(
      (oid) => lookupObject(r.state.objects, oid)?.card.name === 'Explore',
    );

    // Play 1st land; no more land plays available.
    r = apply(r, { type: 'playLand', player: 0, oid: land1 });
    expect(legalActions(r.state).some((a) => a.type === 'playLand')).toBe(false);

    // Cast first Explore -> can play 2nd land.
    r = apply(r, { type: 'castSpell', player: 0, oid: exp1!, targets: [null, null] });
    r = passBoth(r);
    expect(r.state.turn.extraLandPlaysThisTurn?.[0]).toBe(1);
    expect(legalActions(r.state).some((a) => a.type === 'playLand' && a.oid === land2)).toBe(true);
    r = apply(r, { type: 'playLand', player: 0, oid: land2 });
    expect(legalActions(r.state).some((a) => a.type === 'playLand')).toBe(false);

    // Cast second Explore -> cumulative +2 additional land plays -> can play 3rd land.
    r = apply(r, { type: 'castSpell', player: 0, oid: exp2!, targets: [null, null] });
    r = passBoth(r);
    expect(r.state.turn.extraLandPlaysThisTurn?.[0]).toBe(2);
    r = apply(r, { type: 'playLand', player: 0, oid: land3 });
    expect(legalActions(r.state).some((a) => a.type === 'playLand')).toBe(false);

    // Advance to player 0's next precombat main: allowance resets to 1.
    const startTurn = r.state.turn.number;
    r = passUntil(
      r,
      (cur) =>
        cur.state.turn.active === 0 &&
        cur.state.turn.number > startTurn &&
        cur.state.turn.step === 'precombatMain',
      80,
    );
    expect(r.state.turn.extraLandPlaysThisTurn).toBeUndefined();
  });

  it('Vastwood Animist animates target land into X/X Elemental based on Allies on resolution (CR 608.2h)', () => {
    const animist = vastwoodAnimist();
    expect(renderOracleText(animist)).toBe(
      "{T}: Target land you control becomes an X/X Elemental creature until end of turn, where X is the number of Allies you control. It's still a land.",
    );

    let r = scenario({
      turn: 3,
      step: 'precombatMain',
      active: 0,
      hands: [[ALLY_SCOUT], []],
      battlefield: [
        { card: animist, controller: 0, summoningSick: false },
        { card: ALLY_SCOUT, controller: 0, summoningSick: false },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      libraries: [
        [SWAMP, SWAMP],
        [SWAMP, SWAMP],
      ],
    });
    const animistOid = oidOf(r.state, 'Vastwood Animist');
    const targetLandOid = r.state.battlefield.find(
      (oid) => lookupObject(r.state.objects, oid)?.card.name === 'Forest',
    )!;

    r = apply(r, {
      type: 'activateAbility',
      player: 0,
      oid: animistOid,
      abilityIndex: 0,
      sacrifices: [],
      targets: [{ kind: 'permanent', oid: targetLandOid }],
    });
    r = passBoth(r);

    // Two Allies controlled at resolution -> 2/2 Elemental creature that is still a land.
    expect(hasCardType(r.state, targetLandOid, 'creature')).toBe(true);
    expect(hasCardType(r.state, targetLandOid, 'land')).toBe(true);
    expect(hasSubtype(r.state, targetLandOid, 'Elemental')).toBe(true);
    expect(powerOf(r.state, targetLandOid)).toBe(2);
    expect(toughnessOf(r.state, targetLandOid)).toBe(2);

    // Casting a 3rd Ally afterward does NOT retroactively change X (CR 608.2h).
    const scoutHandOid = handOidOf(r.state, 0, 'Graypelt Hunter');
    r = apply(r, { type: 'castSpell', player: 0, oid: scoutHandOid, targets: [] });
    r = passBoth(r);
    expect(powerOf(r.state, targetLandOid)).toBe(2);
    expect(toughnessOf(r.state, targetLandOid)).toBe(2);

    // At next turn's upkeep (after cleanup), it is no longer a creature.
    r = passUntil(r, (cur) => cur.state.turn.active === 1 && cur.state.turn.step === 'upkeep', 40);
    expect(r.state.turn.active).toBe(1);
    expect(hasCardType(r.state, targetLandOid, 'creature')).toBe(false);
    expect(hasCardType(r.state, targetLandOid, 'land')).toBe(true);
  });

  it('Raging Ravine animates with granted attack trigger, stacks on double activation, and keeps +1/+1 counters after cleanup', () => {
    const ravine = ragingRavine();
    expect(renderOracleText(ravine)).toBe(
      'This land enters tapped.\n{T}: Add {R} or {G}.\n{2}{R}{G}: Until end of turn, this land becomes a 3/3 red and green Elemental creature with "Whenever this creature attacks, put a +1/+1 counter on it." It\'s still a land.',
    );

    let r = scenario({
      turn: 3,
      step: 'precombatMain',
      active: 0,
      battlefield: [
        { card: ravine, controller: 0, tapped: false, summoningSick: false },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      libraries: [
        [SWAMP, SWAMP],
        [SWAMP, SWAMP],
      ],
    });
    const ravineOid = oidOf(r.state, 'Raging Ravine');

    // Activate Raging Ravine TWICE -> gains two instances of the attack trigger!
    for (let i = 0; i < 2; i++) {
      r = apply(r, {
        type: 'activateAbility',
        player: 0,
        oid: ravineOid,
        abilityIndex: 0,
        sacrifices: [],
        targets: [null],
      });
      r = passBoth(r);
    }

    expect(hasCardType(r.state, ravineOid, 'creature')).toBe(true);
    expect(hasCardType(r.state, ravineOid, 'land')).toBe(true);
    expect(powerOf(r.state, ravineOid)).toBe(3);
    expect(toughnessOf(r.state, ravineOid)).toBe(3);

    // Move to declare attackers and attack with Raging Ravine.
    r = passUntil(r, (cur) => pendingDecision(cur.state)?.kind === 'declareAttackers');
    r = apply(r, { type: 'declareAttackers', player: 0, attackers: [{ oid: ravineOid, defender: 1 }] });

    // Order the two simultaneous attack triggers if prompted, then resolve both.
    let guard = 0;
    while (guard++ < 20) {
      const dec = pendingDecision(r.state);
      if (dec?.kind === 'triggerOrder') {
        r = apply(r, dec.options[0]! as Action);
        continue;
      }
      if (dec?.kind === 'priority' && r.state.stack.length > 0) {
        r = apply(r, { type: 'passPriority', player: dec.player });
        continue;
      }
      break;
    }

    expect(counterCount(lookupObject(r.state.objects, ravineOid)!.counters, 'plusOnePlusOne')).toBe(2);
    expect(powerOf(r.state, ravineOid)).toBe(5);
    expect(toughnessOf(r.state, ravineOid)).toBe(5);

    // Finish combat -> deals 5 damage -> after cleanup, stops being a creature but retains both counters.
    r = passUntil(r, (cur) => cur.state.turn.active === 1 && cur.state.turn.step === 'upkeep', 40);
    expect(r.state.players[1].life).toBe(15);
    expect(hasCardType(r.state, ravineOid, 'creature')).toBe(false);
    expect(counterCount(lookupObject(r.state.objects, ravineOid)!.counters, 'plusOnePlusOne')).toBe(2);
  });

  it('Spellskite pays {U/P} with 2 life to redirect target spell onto itself (CR 115.7d)', () => {
    const skite = spellskite();
    expect(renderOracleText(skite)).toBe(
      '{U/P}: Change a target of target spell or ability to this creature. ({U/P} can be paid with either {U} or 2 life.)',
    );

    let r = scenario({
      turn: 3,
      step: 'precombatMain',
      active: 1,
      hands: [[], [LIGHTNING_BOLT]],
      battlefield: [
        { card: skite, controller: 0 },
        { card: GRIZZLY_BEARS, controller: 0 },
        { card: MOUNTAIN, controller: 1 },
      ],
      libraries: [
        [SWAMP, SWAMP],
        [SWAMP, SWAMP],
      ],
    });
    const skiteOid = oidOf(r.state, 'Spellskite');
    const bearsOid = oidOf(r.state, 'Grizzly Bears');
    const boltOid = handOidOf(r.state, 1, 'Lightning Bolt');

    // P1 casts Lightning Bolt targeting Grizzly Bears, then passes priority to P0.
    r = apply(r, {
      type: 'castSpell',
      player: 1,
      oid: boltOid,
      targets: [{ kind: 'permanent', oid: bearsOid }],
    });
    r = apply(r, { type: 'passPriority', player: 1 });

    // P0 activates Spellskite paying 2 life (no blue mana required!), targeting Lightning Bolt.
    r = apply(r, {
      type: 'activateAbility',
      player: 0,
      oid: skiteOid,
      abilityIndex: 0,
      sacrifices: [],
      lifePaid: ['U'],
      targets: [{ kind: 'spell', oid: boltOid }],
    });
    expect(r.state.players[0].life).toBe(18);

    // Resolve Spellskite ability -> Lightning Bolt now targets Spellskite.
    r = passBoth(r);
    expect(r.state.stack[0]?.targets[0]).toEqual({ kind: 'permanent', oid: skiteOid });

    // Resolve Lightning Bolt -> deals 3 to Spellskite (0/4 survives), Grizzly Bears unharmed!
    r = passBoth(r);
    expect(lookupObject(r.state.objects, bearsOid)?.zone).toBe('battlefield');
    expect(lookupObject(r.state.objects, bearsOid)?.damage).toBe(0);
    expect(lookupObject(r.state.objects, skiteOid)?.zone).toBe('battlefield');
    expect(lookupObject(r.state.objects, skiteOid)?.damage).toBe(3);
  });

  it('Spellskite redirects activated abilities and Aura spells, and is a no-op when illegal target (CR 115.7d)', () => {
    const skite = spellskite();

    // 1) Activated ability redirection.
    let r = scenario({
      turn: 3,
      step: 'precombatMain',
      active: 1,
      battlefield: [
        { card: skite, controller: 0 },
        { card: GRIZZLY_BEARS, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: PINGER, controller: 1, summoningSick: false },
      ],
      libraries: [
        [SWAMP, SWAMP],
        [SWAMP, SWAMP],
      ],
    });
    const skiteOid = oidOf(r.state, 'Spellskite');
    const bearsOid = oidOf(r.state, 'Grizzly Bears');
    const pingerOid = oidOf(r.state, 'Prodigal Pyromancer');

    r = apply(r, {
      type: 'activateAbility',
      player: 1,
      oid: pingerOid,
      abilityIndex: 0,
      sacrifices: [],
      targets: [{ kind: 'permanent', oid: bearsOid }],
    });
    const abilityOid = r.state.stack[0]!.oid;
    r = apply(r, { type: 'passPriority', player: 1 });
    r = apply(r, {
      type: 'activateAbility',
      player: 0,
      oid: skiteOid,
      abilityIndex: 0,
      sacrifices: [],
      targets: [{ kind: 'spell', oid: abilityOid }],
    });
    r = passBoth(r);
    r = passBoth(r);
    expect(lookupObject(r.state.objects, bearsOid)?.zone).toBe('battlefield');
    expect(lookupObject(r.state.objects, bearsOid)?.damage).toBe(0);
    expect(lookupObject(r.state.objects, skiteOid)?.damage).toBe(2);

    // 2) Illegal target (player-only Lava Spike): legal to activate, target unchanged on resolution.
    let r2 = scenario({
      turn: 3,
      step: 'precombatMain',
      active: 1,
      hands: [[], [LAVA_SPIKE]],
      battlefield: [
        { card: skite, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: MOUNTAIN, controller: 1 },
      ],
      libraries: [
        [SWAMP, SWAMP],
        [SWAMP, SWAMP],
      ],
    });
    const skite2 = oidOf(r2.state, 'Spellskite');
    const spikeOid = handOidOf(r2.state, 1, 'Lava Spike');
    r2 = apply(r2, {
      type: 'castSpell',
      player: 1,
      oid: spikeOid,
      targets: [{ kind: 'player', player: 0 }],
    });
    r2 = apply(r2, { type: 'passPriority', player: 1 });
    r2 = apply(r2, {
      type: 'activateAbility',
      player: 0,
      oid: skite2,
      abilityIndex: 0,
      sacrifices: [],
      targets: [{ kind: 'spell', oid: spikeOid }],
    });
    r2 = passBoth(r2);
    expect(r2.state.stack[0]?.targets[0]).toEqual({ kind: 'player', player: 0 });
    r2 = passBoth(r2);
    expect(r2.state.players[0].life).toBe(17);

    // 3) Aura spell redirection: steals opponent's Giant Strength onto Spellskite!
    let r3 = scenario({
      turn: 3,
      step: 'precombatMain',
      active: 1,
      hands: [[], [GIANT_STRENGTH]],
      battlefield: [
        { card: skite, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: GRIZZLY_BEARS, controller: 1 },
        { card: MOUNTAIN, controller: 1 },
        { card: MOUNTAIN, controller: 1 },
      ],
      libraries: [
        [SWAMP, SWAMP],
        [SWAMP, SWAMP],
      ],
    });
    const skite3 = oidOf(r3.state, 'Spellskite');
    const oppBears = oidOf(r3.state, 'Grizzly Bears');
    const auraOid = handOidOf(r3.state, 1, 'Giant Strength');
    r3 = apply(r3, {
      type: 'castSpell',
      player: 1,
      oid: auraOid,
      targets: [{ kind: 'permanent', oid: oppBears }],
    });
    r3 = apply(r3, { type: 'passPriority', player: 1 });
    r3 = apply(r3, {
      type: 'activateAbility',
      player: 0,
      oid: skite3,
      abilityIndex: 0,
      sacrifices: [],
      targets: [{ kind: 'spell', oid: auraOid }],
    });
    r3 = passBoth(r3);
    r3 = passBoth(r3);
    expect(lookupObject(r3.state.objects, auraOid)?.attachedTo).toBe(skite3);
    expect(powerOf(r3.state, skite3)).toBe(2);
    expect(toughnessOf(r3.state, skite3)).toBe(6);
  });
});
