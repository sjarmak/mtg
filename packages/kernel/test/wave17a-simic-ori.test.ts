import { mana, parseCard, type Card } from '@mtg/dsl';
import {
  counterCount,
  hasKeywordAbility,
  hasSubtype,
  legalActions,
  lookupObject,
  pendingDecision,
  powerOf,
  scenario,
  toughnessOf,
  type ObjectId,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, creature, instant, sorcery } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

function resolveAll(start: ReduceResult): ReduceResult {
  let current = start;
  let guard = 0;
  while (
    (current.state.stack.length > 0 || current.state.turn.awaiting !== null) &&
    current.state.result === null &&
    guard++ < 40
  ) {
    const awaiting = current.state.turn.awaiting;
    if (awaiting === 'optionalTrigger') {
      const dec = pendingDecision(current.state)!;
      current = apply(
        current,
        dec.options.find((o) => o.type === 'answerOptionalTrigger' && o.accept)!,
      );
      continue;
    }
    if (awaiting === 'may') {
      const dec = pendingDecision(current.state)!;
      current = apply(
        current,
        dec.options.find((o) => o.type === 'answerMay' && o.accept)!,
      );
      continue;
    }
    if (awaiting !== null) break;
    const player = current.state.turn.priority;
    if (player === null) break;
    current = apply(current, { type: 'passPriority', player });
  }
  return current;
}

const VOREL = parseCard({
  id: 'w17a-vorel',
  set: { code: 'DGM', collectorNumber: 115 },
  rarity: 'rare',
  kind: 'creature',
  name: 'Vorel of the Hull Clade',
  manaCost: mana({ generic: 1, U: 1, G: 1 }),
  colors: ['U', 'G'],
  supertypes: ['legendary'],
  subtypes: ['Human', 'Merfolk'],
  power: 1,
  toughness: 4,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: mana({ U: 1, G: 1 }), tapSelf: true },
      effects: [
        {
          kind: 'doubleEachCounterKind',
          target: { kind: 'targetPermanent', filter: { cardTypes: ['artifact', 'creature', 'land'] } },
        },
      ],
    },
  ],
});

const FATHOM_MAGE = parseCard({
  id: 'w17a-fathom',
  set: { code: 'GTC', collectorNumber: 162 },
  rarity: 'rare',
  kind: 'creature',
  name: 'Fathom Mage',
  manaCost: mana({ generic: 2, U: 1, G: 1 }),
  colors: ['U', 'G'],
  subtypes: ['Human', 'Wizard'],
  power: 1,
  toughness: 1,
  keywordAbilities: [{ kind: 'evolve' }],
  abilities: [
    {
      kind: 'triggered',
      condition: 'structured',
      event: {
        kind: 'countersPlaced',
        counter: 'plusOnePlusOne',
        subject: { self: true, filter: {} },
        printedPassive: true,
      },
      optional: true,
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    },
  ],
});

const MASTER_BIOMANCER = parseCard({
  id: 'w17a-biomancer',
  set: { code: 'GTC', collectorNumber: 176 },
  rarity: 'mythic',
  kind: 'creature',
  name: 'Master Biomancer',
  manaCost: mana({ generic: 2, U: 1, G: 1 }),
  colors: ['U', 'G'],
  subtypes: ['Elf', 'Wizard'],
  power: 2,
  toughness: 4,
  abilities: [
    {
      kind: 'static',
      scope: 'self',
      subtype: null,
      printedSubjectReference: 'thisCreature',
      modification: {
        kind: 'otherCreaturesYouControlEnterWithCountersEqualToPower',
        counter: 'plusOnePlusOne',
        subtype: 'Mutant',
      },
    },
  ],
});

const GYRE_SAGE = parseCard({
  id: 'w17a-gyre',
  set: { code: 'GTC', collectorNumber: 123 },
  rarity: 'rare',
  kind: 'creature',
  name: 'Gyre Sage',
  manaCost: mana({ generic: 1, G: 1 }),
  colors: ['G'],
  subtypes: ['Elf', 'Druid'],
  power: 1,
  toughness: 2,
  keywordAbilities: [{ kind: 'evolve' }],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: mana({}), tapSelf: true },
      effects: [
        {
          kind: 'addMana',
          produces: ['G'],
          amount: { kind: 'sourceCounterCount', counter: 'plusOnePlusOne', sourceNoun: 'creature' },
        },
      ],
    },
  ],
});

const SIMIC_CHARM = parseCard({
  id: 'w17a-charm',
  set: { code: 'GTC', collectorNumber: 195 },
  rarity: 'uncommon',
  kind: 'instant',
  name: 'Simic Charm',
  manaCost: mana({ U: 1, G: 1 }),
  colors: ['U', 'G'],
  modes: [
    {
      effects: [{ kind: 'pumpUntilEndOfTurn', power: 3, toughness: 3, target: { kind: 'targetCreature' } }],
    },
    {
      effects: [
        {
          kind: 'grantKeywordUntilEndOfTurn',
          keyword: 'hexproof',
          scope: 'permanentsYouControl',
          target: { kind: 'noTarget' },
        },
      ],
    },
    {
      effects: [{ kind: 'returnToHand', target: { kind: 'targetCreature' } }],
    },
  ],
});

const RAPID_HYBRIDIZATION = parseCard({
  id: 'w17a-rapid',
  set: { code: 'GTC', collectorNumber: 44 },
  rarity: 'uncommon',
  kind: 'instant',
  name: 'Rapid Hybridization',
  manaCost: mana({ U: 1 }),
  colors: ['U'],
  effects: [
    { kind: 'destroyPermanent', target: { kind: 'targetCreature' }, noRegenerate: true },
    {
      kind: 'createToken',
      count: 1,
      target: { kind: 'thatCreaturesController' },
      token: {
        name: 'Frog Lizard',
        power: 3,
        toughness: 3,
        colors: ['G'],
        subtypes: ['Frog', 'Lizard'],
        keywords: [],
      },
    },
  ],
});

const SOMBERWALD_ALPHA = parseCard({
  id: 'w17a-alpha',
  set: { code: 'ORI', collectorNumber: 198 },
  rarity: 'uncommon',
  kind: 'creature',
  name: 'Somberwald Alpha',
  manaCost: mana({ generic: 3, G: 1 }),
  colors: ['G'],
  subtypes: ['Wolf'],
  power: 3,
  toughness: 2,
  abilities: [
    {
      kind: 'triggered',
      condition: 'structured',
      event: { kind: 'becomesBlocked', subject: { controller: 'you', filter: { cardTypes: ['creature'] } } },
      effects: [
        { kind: 'pumpUntilEndOfTurn', power: 1, toughness: 1, target: { kind: 'triggeringCreature' } },
      ],
    },
    {
      kind: 'activated',
      cost: { mana: mana({ generic: 1, G: 1 }) },
      effects: [
        {
          kind: 'grantKeywordUntilEndOfTurn',
          keyword: 'trample',
          target: { kind: 'targetCreatureYouControl' },
        },
      ],
    },
  ],
});

const WILD_INSTINCTS = parseCard({
  id: 'w17a-wild',
  set: { code: 'ORI', collectorNumber: 206 },
  rarity: 'common',
  kind: 'sorcery',
  name: 'Wild Instincts',
  manaCost: mana({ generic: 3, G: 1 }),
  colors: ['G'],
  effects: [
    {
      kind: 'pumpUntilEndOfTurn',
      power: 2,
      toughness: 2,
      target: { kind: 'targetCreatureYouControl' },
    },
    {
      kind: 'fight',
      fighter: { kind: 'thatCreature' },
      target: { kind: 'targetCreatureOpponentControls' },
    },
  ],
});

const NISSAS_PILGRIMAGE = parseCard({
  id: 'w17a-pilgrimage',
  set: { code: 'ORI', collectorNumber: 190 },
  rarity: 'common',
  kind: 'sorcery',
  name: "Nissa's Pilgrimage",
  manaCost: mana({ generic: 2, G: 1 }),
  colors: ['G'],
  effects: [
    {
      kind: 'searchLibrary',
      filter: { supertypes: ['basic'], subtypes: ['Forest'] },
      count: 2,
      countIfSpellMastery: 3,
      reveal: true,
      destination: { kind: 'oneAndRest', one: 'battlefieldTapped', rest: 'hand' },
    },
  ],
});

const NISSA_DFC = parseCard({
  id: 'w17a-nissa',
  set: { code: 'ORI', collectorNumber: 189 },
  rarity: 'mythic',
  kind: 'creature',
  name: 'Nissa, Vastwood Seer',
  manaCost: mana({ generic: 2, G: 1 }),
  colors: ['G'],
  supertypes: ['legendary'],
  subtypes: ['Elf', 'Scout'],
  power: 2,
  toughness: 2,
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      printedSourceReference: 'cardNameBeforeCommaEnters',
      optional: true,
      effects: [
        {
          kind: 'searchLibrary',
          filter: { supertypes: ['basic'], subtypes: ['Forest'] },
          destination: 'hand',
          reveal: true,
        },
      ],
    },
    {
      kind: 'triggered',
      condition: 'structured',
      event: { kind: 'enters', subject: { controller: 'you', filter: { cardTypes: ['land'] } } },
      interveningIf: {
        kind: 'countComparison',
        comparison: 'GE',
        threshold: 7,
        count: { kind: 'filteredCount', zone: 'battlefield', whose: 'you', filter: { cardTypes: ['land'] } },
      },
      effects: [
        {
          kind: 'exileAndReturnSelfTransformed',
          printedSourceReference: 'cardNameBeforeComma',
          printedPronoun: 'her',
        },
      ],
    },
  ],
  backFace: {
    kind: 'planeswalker',
    name: 'Nissa, Sage Animist',
    supertypes: ['legendary'],
    subtypes: ['Nissa'],
    colors: ['G'],
    startingLoyalty: 3,
    printedLoyaltyUnbracketed: true,
    abilities: [
      {
        kind: 'activated',
        cost: { mana: mana({}) },
        loyaltyCost: 1,
        effects: [{ kind: 'revealTopCardPutLandOntoBattlefieldOtherwiseHand' }],
      },
      {
        kind: 'activated',
        cost: { mana: mana({}) },
        loyaltyCost: -2,
        effects: [
          {
            kind: 'createToken',
            count: 1,
            token: {
              name: 'Ashaya, the Awoken World',
              power: 4,
              toughness: 4,
              colors: ['G'],
              subtypes: ['Elemental'],
              keywords: [],
              legendary: true,
            },
          },
        ],
      },
      {
        kind: 'activated',
        cost: { mana: mana({}) },
        loyaltyCost: -7,
        effects: [
          {
            kind: 'animateTargetLands',
            untap: true,
            duration: 'indefinitely',
            power: 6,
            toughness: 6,
            subtypes: ['Elemental'],
            keywords: [],
            target: { kind: 'targetPermanent', count: 6, filter: { cardTypes: ['land'] } },
          },
        ],
      },
    ],
  },
});

const CORPSEJACK = parseCard({
  id: 'w17a-corpsejack',
  set: { code: 'RTR', collectorNumber: 152 },
  rarity: 'rare',
  kind: 'creature',
  name: 'Corpsejack Menace',
  manaCost: mana({ generic: 2, B: 1, G: 1 }),
  colors: ['B', 'G'],
  subtypes: ['Fungus'],
  power: 4,
  toughness: 4,
  abilities: [
    {
      kind: 'static',
      scope: 'self',
      subtype: null,
      modification: { kind: 'doublePlusOnePlusOneCountersOnCreaturesYouControl' },
    },
  ],
});

const VANILLA_BEAR = creature('Grizzly Bear', 2, 2, { cost: { generic: 1, G: 1 }, subtypes: ['Bear'] });
const VANILLA_HILL_GIANT = creature('Hill Giant', 3, 3, { cost: { generic: 3, R: 1 }, subtypes: ['Giant'] });
const REGEN_BEAR = parseCard({
  id: 'w17a-regen-bear',
  set: { code: 'TST', collectorNumber: 1 },
  rarity: 'common',
  kind: 'creature',
  name: 'Regen Bear',
  manaCost: mana({ generic: 1, G: 1 }),
  colors: ['G'],
  subtypes: ['Bear'],
  power: 2,
  toughness: 2,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: mana({ G: 1 }) },
      effects: [{ kind: 'regeneratePermanent', target: { kind: 'targetCreature' } }],
    },
  ],
});

const DUMMY_SORCERY = sorcery(
  'Dummy Sorcery',
  [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
  { G: 1 },
);
const DUMMY_INSTANT = instant(
  'Dummy Instant',
  [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
  { G: 1 },
);

const ADD_TWO_COUNTERS = instant(
  'Add Two',
  [
    {
      kind: 'putCounters',
      counter: 'plusOnePlusOne',
      count: 2,
      target: { kind: 'targetCreature' },
    },
  ],
  { G: 1 },
);

function tapMana(start: ReduceResult, player: 0 | 1, landName: string, color: 'U' | 'G'): ReduceResult {
  const landOid = start.state.battlefield.find((oid) => {
    const obj = lookupObject(start.state.objects, oid);
    return obj !== undefined && obj.controller === player && obj.card.name === landName && !obj.tapped;
  })!;
  return apply(start, { type: 'activateManaAbility', player, oid: landOid, color });
}

describe('Wave 17A kernel semantics', () => {
  it('doubles counters via placeCounters (Vorel + Fathom Mage + Corpsejack Menace)', () => {
    const start = scenario({
      life: [20, 20],
      hands: [[ADD_TWO_COUNTERS], []],
      libraries: [[FOREST, FOREST], [FOREST]],
      battlefield: [
        { card: VOREL, controller: 0, summoningSick: false },
        { card: FATHOM_MAGE, controller: 0 },
        { card: CORPSEJACK, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: ISLAND, controller: 0 },
      ],
    });
    const vorel = oidOf(start.state, 'Vorel of the Hull Clade');
    const fathom = oidOf(start.state, 'Fathom Mage');
    // Put 2 +1/+1 counters on Fathom Mage -> Corpsejack doubles to 4; Fathom draws 1.
    let state = tapMana(start, 0, 'Forest', 'G');
    state = apply(state, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(state.state, 0, 'Add Two'),
      targets: [{ kind: 'permanent', oid: fathom }],
    });
    state = resolveAll(state);
    expect(counterCount(lookupObject(state.state.objects, fathom)!.counters, 'plusOnePlusOne')).toBe(4);
    expect(state.state.players[0].hand).toHaveLength(1);

    // Vorel doubles 4 counters -> proposes +4 -> Corpsejack doubles to +8 -> total 12; Fathom draws a 2nd card.
    state = tapMana(state, 0, 'Forest', 'G');
    state = tapMana(state, 0, 'Island', 'U');
    const action = legalActions(state.state).find(
      (a) =>
        a.type === 'activateAbility' &&
        a.oid === vorel &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === fathom,
    );
    expect(
      action,
      `priority=${String(state.state.turn.priority)} awaiting=${String(state.state.turn.awaiting)} actions=${JSON.stringify(legalActions(state.state))}`,
    ).toBeDefined();
    state = apply(state, action!);
    state = resolveAll(state);
    expect(counterCount(lookupObject(state.state.objects, fathom)!.counters, 'plusOnePlusOne')).toBe(12);
    expect(state.state.players[0].hand).toHaveLength(2);
  });

  it('applies Master Biomancer live power counters and persistent Mutant subtype (including tokens, excluding self)', () => {
    const tokenMaker = instant(
      'Make Bear',
      [
        {
          kind: 'createToken',
          count: 1,
          token: {
            name: 'Bear',
            power: 2,
            toughness: 2,
            colors: ['G'],
            subtypes: ['Bear'],
            keywords: [],
          },
        },
      ],
      { G: 1 },
    );
    const killBiomancer = instant(
      'Kill Bio',
      [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
      { G: 1 },
    );
    const start = scenario({
      life: [20, 20],
      hands: [[ADD_TWO_COUNTERS, tokenMaker, killBiomancer], []],
      battlefield: [
        { card: MASTER_BIOMANCER, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
    });
    const bio = oidOf(start.state, 'Master Biomancer');
    expect(hasSubtype(start.state, bio, 'Mutant')).toBe(false);

    // Buff Master Biomancer from 2/4 to 4/6 via +1/+1 counters -> live power = 4.
    let state = tapMana(start, 0, 'Forest', 'G');
    state = apply(state, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(state.state, 0, 'Add Two'),
      targets: [{ kind: 'permanent', oid: bio }],
    });
    state = resolveAll(state);
    expect(powerOf(state.state, bio)).toBe(4);

    // Create a 2/2 Bear token -> enters with 4 +1/+1 counters and as a Mutant.
    state = tapMana(state, 0, 'Forest', 'G');
    state = apply(state, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(state.state, 0, 'Make Bear'),
      targets: [null],
    });
    state = resolveAll(state);
    const bear = state.state.battlefield.find(
      (oid) => lookupObject(state.state.objects, oid)?.card.name === 'Bear',
    )!;
    expect(counterCount(lookupObject(state.state.objects, bear)!.counters, 'plusOnePlusOne')).toBe(4);
    expect(hasSubtype(state.state, bear, 'Mutant')).toBe(true);
    expect(powerOf(state.state, bear)).toBe(6);

    // Master Biomancer leaves the battlefield; the Bear remains a Mutant.
    state = tapMana(state, 0, 'Forest', 'G');
    state = apply(state, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(state.state, 0, 'Kill Bio'),
      targets: [{ kind: 'permanent', oid: bio }],
    });
    state = resolveAll(state);
    expect(lookupObject(state.state.objects, bio)?.zone).toBe('graveyard');
    expect(hasSubtype(state.state, bear, 'Mutant')).toBe(true);
  });

  it('grants hexproof to all permanents you control via Simic Charm mode 2', () => {
    const start = scenario({
      life: [20, 20],
      hands: [[SIMIC_CHARM], []],
      battlefield: [
        { card: VANILLA_BEAR, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: ISLAND, controller: 0 },
      ],
    });
    const bear = oidOf(start.state, 'Grizzly Bear');
    const forest = oidOf(start.state, 'Forest');
    let state = tapMana(start, 0, 'Forest', 'G');
    state = tapMana(state, 0, 'Island', 'U');
    state = apply(state, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(state.state, 0, 'Simic Charm'),
      mode: 1,
      targets: [null],
    } as never);
    const done = resolveAll(state);
    expect(hasKeywordAbility(done.state, bear, 'hexproof')).toBe(true);
    expect(hasKeywordAbility(done.state, forest, 'hexproof')).toBe(true);
  });

  it('destroys bypassing regeneration and gives the creature controller a 3/3 Frog Lizard (Rapid Hybridization)', () => {
    const start = scenario({
      life: [20, 20],
      hands: [[RAPID_HYBRIDIZATION], []],
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: REGEN_BEAR, controller: 1 },
        { card: FOREST, controller: 1 },
      ],
    });
    const oppBear = oidOf(start.state, 'Regen Bear');
    let state = tapMana(start, 0, 'Island', 'U');
    state = apply(state, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(state.state, 0, 'Rapid Hybridization'),
      targets: [{ kind: 'permanent', oid: oppBear }, null],
    });
    state = apply(state, { type: 'passPriority', player: 0 });
    // Opponent activates regeneration shield targeting Regen Bear before Rapid Hybridization resolves.
    state = tapMana(state, 1, 'Forest', 'G');
    const oppRegen = legalActions(state.state).find(
      (a) =>
        a.type === 'activateAbility' &&
        a.oid === oppBear &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === oppBear,
    )!;
    state = apply(state, oppRegen);
    state = resolveAll(state);
    expect(lookupObject(state.state.objects, oppBear)?.zone).toBe('graveyard');
    const frog = state.state.battlefield.find(
      (oid) => lookupObject(state.state.objects, oid)?.card.name === 'Frog Lizard',
    )!;
    expect(frog).toBeDefined();
    expect(lookupObject(state.state.objects, frog)?.controller).toBe(1);
    expect(powerOf(state.state, frog)).toBe(3);
    expect(toughnessOf(state.state, frog)).toBe(3);
  });

  it('produces green mana equal to +1/+1 counters on Gyre Sage', () => {
    const start = scenario({
      life: [20, 20],
      hands: [[ADD_TWO_COUNTERS], []],
      battlefield: [
        { card: GYRE_SAGE, controller: 0, summoningSick: false },
        { card: FOREST, controller: 0 },
      ],
    });
    const sage = oidOf(start.state, 'Gyre Sage');
    let state = tapMana(start, 0, 'Forest', 'G');
    state = apply(state, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(state.state, 0, 'Add Two'),
      targets: [{ kind: 'permanent', oid: sage }],
    });
    state = resolveAll(state);
    const tap = legalActions(state.state).find((a) => a.type === 'activateManaAbility' && a.oid === sage)!;
    const done = apply(state, tap);
    expect(done.state.players[0].pool.G).toBe(2);
  });

  it('triggers Somberwald Alpha on becoming blocked and pumps only the blocked creature', () => {
    const start = scenario({
      life: [20, 20],
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: SOMBERWALD_ALPHA, controller: 0, summoningSick: false },
        { card: VANILLA_BEAR, controller: 0, summoningSick: false },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: VANILLA_BEAR, controller: 1 },
      ],
    });
    const attacker = start.state.battlefield.find((oid) => {
      const obj = lookupObject(start.state.objects, oid);
      return obj?.controller === 0 && obj.card.name === 'Grizzly Bear';
    })!;
    const alpha = oidOf(start.state, 'Somberwald Alpha');
    const blocker = start.state.battlefield.find((oid) => {
      const obj = lookupObject(start.state.objects, oid);
      return obj?.controller === 1 && obj.card.name === 'Grizzly Bear';
    })!;
    let state = apply(start, {
      type: 'declareAttackers',
      player: 0,
      attackers: [
        { oid: attacker, defender: 1 },
        { oid: alpha, defender: 1 },
      ],
    });
    state = apply(state, { type: 'passPriority', player: 0 });
    state = apply(state, { type: 'passPriority', player: 1 });
    state = apply(state, {
      type: 'declareBlockers',
      player: 1,
      blocks: [{ blocker, attacker }],
    });
    state = resolveAll(state);
    expect(powerOf(state.state, attacker)).toBe(3);
    expect(toughnessOf(state.state, attacker)).toBe(3);
    expect(powerOf(state.state, alpha)).toBe(3);
  });

  it('pumps then fights with the boosted power on Wild Instincts', () => {
    const start = scenario({
      life: [20, 20],
      hands: [[WILD_INSTINCTS], []],
      battlefield: [
        { card: VANILLA_BEAR, controller: 0 }, // 2/2 -> 4/4 fights 3/3 and survives!
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: VANILLA_HILL_GIANT, controller: 1 },
      ],
    });
    const bear = oidOf(start.state, 'Grizzly Bear');
    const giant = oidOf(start.state, 'Hill Giant');
    let state = start;
    for (let i = 0; i < 4; i++) state = tapMana(state, 0, 'Forest', 'G');
    state = apply(state, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(state.state, 0, 'Wild Instincts'),
      targets: [
        { kind: 'permanent', oid: bear },
        { kind: 'permanent', oid: giant },
      ],
    });
    const done = resolveAll(state);
    expect(lookupObject(done.state.objects, bear)?.zone).toBe('battlefield');
    expect(lookupObject(done.state.objects, giant)?.zone).toBe('graveyard');
  });

  it('searches up to 2 basic Forests normally and up to 3 with Spell mastery on Nissas Pilgrimage', () => {
    const makeState = (graveyard: readonly Card[]) =>
      scenario({
        life: [20, 20],
        hands: [[NISSAS_PILGRIMAGE], []],
        graveyards: [graveyard, []],
        libraries: [[FOREST, FOREST, FOREST, FOREST], [FOREST]],
        battlefield: [
          { card: FOREST, controller: 0 },
          { card: FOREST, controller: 0 },
          { card: FOREST, controller: 0 },
        ],
      });

    // Without Spell mastery: max 2 selectable
    let base = makeState([DUMMY_SORCERY]);
    for (let i = 0; i < 3; i++) base = tapMana(base, 0, 'Forest', 'G');
    base = apply(base, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(base.state, 0, "Nissa's Pilgrimage"),
      targets: [null],
    });
    base = resolveAll(base);
    expect(base.state.turn.awaiting).toBe('searchLibrary');
    expect(base.state.pendingSearch?.count).toBe(2);

    // With Spell mastery (2 instant/sorcery in graveyard): max 3 selectable
    let mastery = makeState([DUMMY_SORCERY, DUMMY_INSTANT]);
    for (let i = 0; i < 3; i++) mastery = tapMana(mastery, 0, 'Forest', 'G');
    mastery = apply(mastery, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(mastery.state, 0, "Nissa's Pilgrimage"),
      targets: [null],
    });
    mastery = resolveAll(mastery);
    expect(mastery.state.turn.awaiting).toBe('searchLibrary');
    expect(mastery.state.pendingSearch?.count).toBe(3);
  });

  it('transforms Nissa, Vastwood Seer on 7th land into Nissa, Sage Animist with 3 loyalty and runs +1 and -2', () => {
    const start = scenario({
      life: [20, 20],
      hands: [[FOREST], []],
      libraries: [
        [FOREST, VANILLA_BEAR, FOREST],
        [FOREST, FOREST],
      ],
      battlefield: [
        { card: NISSA_DFC, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
    });
    const nissa = oidOf(start.state, 'Nissa, Vastwood Seer');
    // Play 7th Forest -> Nissa exiles and returns transformed as planeswalker with 3 loyalty.
    let state = apply(start, {
      type: 'playLand',
      player: 0,
      oid: handOidOf(start.state, 0, 'Forest'),
    });
    state = resolveAll(state);
    const transformed = lookupObject(state.state.objects, nissa)!;
    expect(transformed.zone).toBe('battlefield');
    expect(transformed.faceCard?.name).toBe('Nissa, Sage Animist');
    expect(counterCount(transformed.counters, 'loyalty')).toBe(3);

    // +1: top card is Forest -> enters battlefield directly, loyalty becomes 4.
    const plusOne = legalActions(state.state).find(
      (a) => a.type === 'activateAbility' && a.oid === nissa && a.abilityIndex === 0,
    );
    expect(
      plusOne,
      `priority=${String(state.state.turn.priority)} awaiting=${String(state.state.turn.awaiting)} loyalty=${String(counterCount(transformed.counters, 'loyalty'))} actions=${JSON.stringify(legalActions(state.state))}`,
    ).toBeDefined();
    state = resolveAll(apply(state, plusOne!));
    expect(counterCount(lookupObject(state.state.objects, nissa)!.counters, 'loyalty')).toBe(4);
    expect(
      state.state.battlefield.filter((oid) => lookupObject(state.state.objects, oid)?.card.name === 'Forest'),
    ).toHaveLength(8);

    // Advance to own next turn so we can activate -2 (Ashaya token).
    let guard = 0;
    while (
      guard++ < 40 &&
      !(
        state.state.turn.active === 0 &&
        state.state.turn.number === 3 &&
        state.state.turn.step === 'precombatMain'
      )
    ) {
      const dec = pendingDecision(state.state);
      if (dec === null) break;
      if (dec.kind === 'priority') state = apply(state, { type: 'passPriority', player: dec.player });
      else if (dec.kind === 'declareAttackers')
        state = apply(state, { type: 'declareAttackers', player: dec.player, attackers: [] });
      else if (dec.kind === 'declareBlockers')
        state = apply(state, { type: 'declareBlockers', player: dec.player, blocks: [] });
      else if (dec.kind === 'discard') state = apply(state, dec.options[0]!);
      else break;
    }
    const minusTwo = legalActions(state.state).find(
      (a) => a.type === 'activateAbility' && a.oid === nissa && a.abilityIndex === 1,
    )!;
    state = resolveAll(apply(state, minusTwo));
    expect(counterCount(lookupObject(state.state.objects, nissa)!.counters, 'loyalty')).toBe(2);
    const ashaya: ObjectId | undefined = state.state.battlefield.find(
      (oid) => lookupObject(state.state.objects, oid)?.card.name === 'Ashaya, the Awoken World',
    );
    expect(ashaya).toBeDefined();
    expect(lookupObject(state.state.objects, ashaya!)?.card.supertypes).toContain('legendary');
    expect(powerOf(state.state, ashaya!)).toBe(4);
    expect(toughnessOf(state.state, ashaya!)).toBe(4);
  });
});
