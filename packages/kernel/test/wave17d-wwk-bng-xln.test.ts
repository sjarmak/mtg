import { mana, parseCard, ZERO_MANA_COST, type Card } from '@mtg/dsl';
import {
  characteristicsOf,
  counterCount,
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
import { FOREST, MOUNTAIN, PLAINS, SWAMP, creature, instant } from './cards';
import { apply } from './helpers';
import { withObjects } from '../src/object-table';

const oidOf = (r: ReduceResult, p: 0 | 1, name: string): ObjectId => {
  const found = r.state.battlefield.find((id) => {
    const obj = lookupObject(r.state.objects, id);
    return obj?.controller === p && obj.card.name === name;
  });
  if (found === undefined) throw new Error(`player ${p} has no battlefield ${name}`);
  return found;
};

const handOidOf = (r: ReduceResult, p: 0 | 1, name: string): ObjectId => {
  const found = r.state.players[p].hand.find((id) => lookupObject(r.state.objects, id)?.card.name === name);
  if (found === undefined) throw new Error(`player ${p} has no hand ${name}`);
  return found;
};

interface SimplePlayerSetup {
  readonly hand?: readonly Card[];
  readonly graveyard?: readonly Card[];
  readonly library?: readonly Card[];
  readonly battlefield?: readonly Card[];
}

const mk = (input: {
  readonly active: 0 | 1;
  readonly step: NonNullable<Parameters<typeof scenario>[0]>['step'];
  readonly players: readonly [SimplePlayerSetup, SimplePlayerSetup];
}): ReduceResult =>
  scenario({
    active: input.active,
    step: input.step,
    hands: [input.players[0].hand ?? [], input.players[1].hand ?? []],
    graveyards: [input.players[0].graveyard ?? [], input.players[1].graveyard ?? []],
    libraries: [input.players[0].library ?? [], input.players[1].library ?? []],
    battlefield: [
      ...(input.players[0].battlefield ?? []).map((card) => ({ card, controller: 0 as const })),
      ...(input.players[1].battlefield ?? []).map((card) => ({ card, controller: 1 as const })),
    ],
  });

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
    if (awaiting === 'discard' || awaiting === 'handDiscard') {
      const dec = pendingDecision(current.state)!;
      current = apply(current, dec.options[0]!);
      continue;
    }
    if (awaiting !== null) break;
    const player = current.state.turn.priority;
    if (player === null) break;
    current = apply(current, { type: 'passPriority', player });
  }
  return current;
}

const VAMPIRE_BEAR = creature('Vampire Bear', 2, 2, {
  cost: { generic: 1, W: 1 },
  subtypes: ['Vampire'],
});
const DINO_TWO = creature('Test Dino', 2, 2, {
  cost: { generic: 1, G: 1 },
  subtypes: ['Dinosaur'],
});
const ELF_TWO = creature('Test Elf', 2, 2, {
  cost: { generic: 1, G: 1 },
  subtypes: ['Elf'],
});
const SHOCK = instant('Test Shock', [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }], {
  R: 1,
});

const ASHIOK = parseCard({
  id: 'test-ashiok',
  name: 'Ashiok, Nightmare Weaver',
  set: { code: 'THS', collectorNumber: 188 },
  rarity: 'mythic',
  kind: 'planeswalker',
  supertypes: ['legendary'],
  subtypes: ['Ashiok'],
  colors: ['U', 'B'],
  manaCost: mana({ generic: 1, U: 1, B: 1 }),
  startingLoyalty: 3,
  effects: [],
  abilities: [
    {
      kind: 'activated',
      loyaltyCost: 2,
      cost: { mana: ZERO_MANA_COST, tapSelf: false, sacrificeSelf: false },
      effects: [
        {
          kind: 'exileTopLibrary',
          count: 3,
          target: { kind: 'targetOpponent' },
          linkToSource: true,
          printedDirectExile: true,
        },
      ],
    },
    {
      kind: 'activated',
      loyaltyCost: { kind: 'removeChosenX' },
      cost: { mana: ZERO_MANA_COST, tapSelf: false, sacrificeSelf: false },
      effects: [{ kind: 'putLinkedExileCreature', manaValue: 'chosenX', addSubtype: 'Nightmare' }],
    },
    {
      kind: 'activated',
      loyaltyCost: -10,
      cost: { mana: ZERO_MANA_COST, tapSelf: false, sacrificeSelf: false },
      effects: [{ kind: 'exileHandsAndGraveyards', opponentsOnly: true }],
    },
  ],
});

const IXALANS_BINDING = parseCard({
  id: 'test-ixalans-binding',
  name: "Ixalan's Binding",
  set: { code: 'XLN', collectorNumber: 17 },
  rarity: 'uncommon',
  kind: 'enchantment',
  colors: ['W'],
  manaCost: mana({ generic: 3, W: 1 }),
  effects: [],
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      effects: [
        {
          kind: 'exileTarget',
          returnWhenSourceLeaves: true,
          target: { kind: 'targetNonlandPermanentOpponentControls' },
        },
      ],
    },
    {
      kind: 'staticPlayerRule',
      rule: 'opponentsCantCastSameNameAsLinkedExile',
      players: 'eachOpponent',
    },
  ],
});

const MAVREN_FEIN = parseCard({
  id: 'test-mavren-fein',
  name: 'Mavren Fein, Dusk Apostle',
  set: { code: 'XLN', collectorNumber: 24 },
  rarity: 'rare',
  kind: 'creature',
  supertypes: ['legendary'],
  subtypes: ['Vampire', 'Cleric'],
  colors: ['W'],
  manaCost: mana({ generic: 2, W: 1 }),
  power: 2,
  toughness: 2,
  effects: [],
  abilities: [
    {
      kind: 'triggered',
      condition: 'structured',
      event: {
        kind: 'attacks',
        subject: {
          controller: 'you',
          oneOrMore: true,
          nontoken: true,
          filter: { subtypes: ['Vampire'] },
        },
      },
      effects: [
        {
          kind: 'createToken',
          count: 1,
          token: {
            name: 'Vampire',
            power: 1,
            toughness: 1,
            colors: ['W'],
            subtypes: ['Vampire'],
            keywords: ['lifelink'],
          },
        },
      ],
    },
  ],
});

const BLOODCRAZED_PALADIN = parseCard({
  id: 'test-bloodcrazed-paladin',
  name: 'Bloodcrazed Paladin',
  set: { code: 'XLN', collectorNumber: 93 },
  rarity: 'rare',
  kind: 'creature',
  subtypes: ['Vampire', 'Knight'],
  colors: ['B'],
  manaCost: mana({ generic: 1, B: 1 }),
  power: 1,
  toughness: 1,
  keywords: [],
  keywordAbilities: [{ kind: 'flash' }],
  entryReplacement: {
    kind: 'entersWithCounters',
    counter: 'plusOnePlusOne',
    count: { kind: 'creaturesDiedThisTurn' },
  },
  effects: [],
  abilities: [],
});

const VONA = parseCard({
  id: 'test-vona',
  name: 'Vona, Butcher of Magan',
  set: { code: 'XLN', collectorNumber: 231 },
  rarity: 'mythic',
  kind: 'creature',
  supertypes: ['legendary'],
  subtypes: ['Vampire', 'Knight'],
  colors: ['W', 'B'],
  manaCost: mana({ generic: 3, W: 1, B: 1 }),
  power: 4,
  toughness: 4,
  keywords: ['vigilance', 'lifelink'],
  effects: [],
  abilities: [
    {
      kind: 'activated',
      activateOnlyDuringYourTurn: true,
      cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false, payLife: 7 },
      effects: [
        {
          kind: 'destroyPermanent',
          target: { kind: 'targetPermanent', filter: { excludeCardTypes: ['land'] } },
        },
      ],
    },
  ],
});

const ADANTO_VANGUARD = parseCard({
  id: 'test-adanto-vanguard',
  name: 'Adanto Vanguard',
  set: { code: 'XLN', collectorNumber: 1 },
  rarity: 'uncommon',
  kind: 'creature',
  subtypes: ['Vampire', 'Soldier'],
  colors: ['W'],
  manaCost: mana({ generic: 1, W: 1 }),
  power: 1,
  toughness: 1,
  effects: [],
  abilities: [
    {
      kind: 'static',
      scope: 'self',
      subtype: null,
      printedSubjectReference: 'thisCreature',
      enabledWhile: { kind: 'selfAttacking' },
      modification: { kind: 'statBonus', power: 2, toughness: 0 },
    },
  ],
});

const UNCLAIMED_TERRITORY = parseCard({
  id: 'test-unclaimed-territory',
  name: 'Unclaimed Territory',
  set: { code: 'XLN', collectorNumber: 258 },
  rarity: 'uncommon',
  kind: 'land',
  producesMana: ['C'],
  entryReplacement: { kind: 'chooseCreatureType' },
  effects: [],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
      effects: [
        {
          kind: 'addMana',
          produces: ['W', 'U', 'B', 'R', 'G'],
          amount: 1,
          spendRestriction: 'creatureSpellOfChosenType',
        },
      ],
    },
  ],
});

const RAGING_SWORDTOOTH = parseCard({
  id: 'test-raging-swordtooth',
  name: 'Raging Swordtooth',
  set: { code: 'XLN', collectorNumber: 226 },
  rarity: 'uncommon',
  kind: 'creature',
  subtypes: ['Dinosaur'],
  colors: ['R', 'G'],
  manaCost: mana({ generic: 3, R: 1, G: 1 }),
  power: 5,
  toughness: 5,
  keywords: ['trample'],
  effects: [],
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      effects: [
        {
          kind: 'dealDamage',
          amount: 1,
          scope: 'allPermanents',
          scopeFilter: { cardTypes: ['creature'] },
          excludeSource: true,
          target: { kind: 'noTarget' },
        },
      ],
    },
  ],
});

const DEATHGORGE_SCAVENGER = parseCard({
  id: 'test-deathgorge-scavenger',
  name: 'Deathgorge Scavenger',
  set: { code: 'XLN', collectorNumber: 184 },
  rarity: 'rare',
  kind: 'creature',
  subtypes: ['Dinosaur'],
  colors: ['G'],
  manaCost: mana({ generic: 2, G: 1 }),
  power: 3,
  toughness: 2,
  effects: [],
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEntersOrAttacks',
      optional: true,
      effects: [
        {
          kind: 'exileTarget',
          target: { kind: 'targetCardInAGraveyard' },
          ifExiledCardType: { creatureGainLife: 2, noncreatureSelfPump: { power: 1, toughness: 1 } },
        },
      ],
    },
  ],
});

const SAVAGE_STOMP = parseCard({
  id: 'test-savage-stomp',
  name: 'Savage Stomp',
  set: { code: 'XLN', collectorNumber: 205 },
  rarity: 'uncommon',
  kind: 'sorcery',
  colors: ['G'],
  manaCost: mana({ generic: 2, G: 1 }),
  selfCostReduction: { amount: 2, ifTargetsControlledSubtype: 'Dinosaur' },
  effects: [
    {
      kind: 'putCounters',
      counter: 'plusOnePlusOne',
      count: 1,
      target: { kind: 'targetCreatureYouControl' },
    },
    { kind: 'fight', fighter: { kind: 'thatCreature' }, target: { kind: 'targetCreatureYouDontControl' } },
  ],
  abilities: [],
});

const BLOODHUSK_RITUALIST = parseCard({
  id: 'test-bloodhusk',
  name: 'Bloodhusk Ritualist',
  set: { code: 'WWK', collectorNumber: 50 },
  rarity: 'uncommon',
  kind: 'creature',
  subtypes: ['Vampire', 'Shaman'],
  colors: ['B'],
  manaCost: mana({ generic: 2, B: 1 }),
  kicker: { cost: mana({ B: 1 }), multi: true, printedReminder: true },
  power: 2,
  toughness: 2,
  effects: [],
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      effects: [
        { kind: 'discardCards', count: 1, countFrom: 'timesKicked', target: { kind: 'targetOpponent' } },
      ],
    },
  ],
});

const LAVACLAW_REACHES = parseCard({
  id: 'test-lavaclaw-reaches',
  name: 'Lavaclaw Reaches',
  set: { code: 'WWK', collectorNumber: 139 },
  rarity: 'rare',
  kind: 'land',
  producesMana: ['B', 'R'],
  entryReplacement: { kind: 'entersTapped' },
  effects: [],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: mana({ generic: 1, B: 1, R: 1 }), tapSelf: false, sacrificeSelf: false },
      effects: [
        {
          kind: 'animateSourceUntilEndOfTurn',
          sourceLand: true,
          printedDurationFirst: true,
          power: 2,
          toughness: 2,
          colors: ['B', 'R'],
          subtypes: ['Elemental'],
          keywords: [],
          grantedActivatedAbility: {
            kind: 'activated',
            cost: { mana: { ...ZERO_MANA_COST, hasX: true }, tapSelf: false, sacrificeSelf: false },
            effects: [
              {
                kind: 'pumpUntilEndOfTurn',
                power: { kind: 'chosenX' },
                toughness: 0,
                target: { kind: 'selfCreature' },
              },
            ],
          },
          target: { kind: 'selfPermanent' },
        },
      ],
    },
  ],
});

const HUATLI = parseCard({
  id: 'test-huatli',
  name: 'Huatli, Warrior Poet',
  set: { code: 'XLN', collectorNumber: 224 },
  rarity: 'mythic',
  kind: 'planeswalker',
  supertypes: ['legendary'],
  subtypes: ['Huatli'],
  colors: ['R', 'W'],
  manaCost: mana({ generic: 3, R: 1, W: 1 }),
  startingLoyalty: 3,
  effects: [],
  abilities: [
    {
      kind: 'activated',
      loyaltyCost: 2,
      cost: { mana: ZERO_MANA_COST, tapSelf: false, sacrificeSelf: false },
      effects: [
        {
          kind: 'gainLife',
          amount: { kind: 'greatestPowerAmong', among: { cardTypes: ['creature'] } },
          target: { kind: 'noTarget' },
        },
      ],
    },
    {
      kind: 'activated',
      loyaltyCost: 0,
      cost: { mana: ZERO_MANA_COST, tapSelf: false, sacrificeSelf: false },
      effects: [
        {
          kind: 'createToken',
          count: 1,
          token: {
            name: 'Dinosaur',
            power: 3,
            toughness: 3,
            colors: ['G'],
            subtypes: ['Dinosaur'],
            keywords: ['trample'],
          },
        },
      ],
    },
    {
      kind: 'activated',
      loyaltyCost: { kind: 'removeChosenX' },
      cost: { mana: ZERO_MANA_COST, tapSelf: false, sacrificeSelf: false },
      effects: [
        {
          kind: 'dealDamage',
          amount: { kind: 'chosenX' },
          division: { kind: 'asYouChoose' },
          cantBlockThisTurn: true,
          target: { kind: 'targetCreature', anyNumber: true },
        },
      ],
    },
  ],
});

function cast(
  state: ReduceResult,
  player: 0 | 1,
  oid: ObjectId,
  extra: Record<string, unknown> = {},
): ReduceResult {
  return resolveAll(
    apply(state, {
      type: 'castSpell',
      player,
      oid,
      targets: [],
      ...extra,
    } as Parameters<typeof apply>[1]),
  );
}

describe('wave 17d kernel CR semantics', () => {
  it('Ashiok +2 links top 3 exiled cards, -X puts matching creature as a Nightmare, -10 exiles only opponents hands and graveyards', () => {
    const start = mk({
      active: 0,
      step: 'precombatMain',
      players: [
        { hand: [PLAINS], graveyard: [FOREST], library: [PLAINS], battlefield: [ASHIOK] },
        { hand: [MOUNTAIN], graveyard: [SWAMP], library: [DINO_TWO, PLAINS, MOUNTAIN, FOREST] },
      ],
    });
    const ashiokOid = oidOf(start, 0, 'Ashiok, Nightmare Weaver');

    // +2 exiles top 3 of opponent's library (DINO_TWO, PLAINS, MOUNTAIN)
    let current = resolveAll(
      apply(start, {
        type: 'activateAbility',
        player: 0,
        oid: ashiokOid,
        abilityIndex: 0,
        targets: [{ kind: 'player', player: 1 }],
        sacrifices: [],
      }),
    );
    expect(counterCount(lookupObject(current.state.objects, ashiokOid)!.counters, 'loyalty')).toBe(5);
    expect(current.state.players[1].library).toHaveLength(1);
    expect(current.state.exile).toHaveLength(3);
    expect(lookupObject(current.state.objects, ashiokOid)?.linkedExile).toHaveLength(3);

    // -2 returns the sole MV-2 creature (Test Dino) under player 0's control as a Nightmare!
    current = {
      ...current,
      state: {
        ...current.state,
        objects: withObjects(current.state.objects, {
          [ashiokOid]: {
            ...lookupObject(current.state.objects, ashiokOid)!,
            counters: { ...lookupObject(current.state.objects, ashiokOid)!.counters, loyalty: 10 },
          },
        }),
        turn: {
          ...current.state.turn,
          number: current.state.turn.number + 1,
          active: 0,
          step: 'precombatMain',
          priority: 0,
        },
      },
    };
    current = resolveAll(
      apply(current, {
        type: 'activateAbility',
        player: 0,
        oid: ashiokOid,
        abilityIndex: 1,
        targets: [null],
        sacrifices: [],
        x: 2,
      }),
    );
    const dinoOid = oidOf(current, 0, 'Test Dino');
    expect(lookupObject(current.state.objects, dinoOid)?.zone).toBe('battlefield');
    expect(lookupObject(current.state.objects, dinoOid)?.controller).toBe(0);
    expect(hasSubtype(current.state, dinoOid, 'Nightmare')).toBe(true);
    expect(hasSubtype(current.state, dinoOid, 'Dinosaur')).toBe(true);

    // Reset loyalty to 10 and activate -10: opponent's hand & graveyard exiled, player 0's untouched!
    current = {
      ...current,
      state: {
        ...current.state,
        objects: withObjects(current.state.objects, {
          [ashiokOid]: {
            ...lookupObject(current.state.objects, ashiokOid)!,
            counters: { ...lookupObject(current.state.objects, ashiokOid)!.counters, loyalty: 10 },
          },
        }),
        turn: {
          ...current.state.turn,
          number: current.state.turn.number + 1,
          active: 0,
          step: 'precombatMain',
          priority: 0,
        },
      },
    };
    current = resolveAll(
      apply(current, {
        type: 'activateAbility',
        player: 0,
        oid: ashiokOid,
        abilityIndex: 2,
        targets: [null],
        sacrifices: [],
      }),
    );
    expect(current.state.players[1].hand).toHaveLength(0);
    expect(current.state.players[1].graveyard).toHaveLength(0);
    expect(current.state.players[0].hand).toHaveLength(1);
    // Player 0's original Forest remains in the graveyard alongside Ashiok (0 loyalty -> CR 704.5i).
    expect(
      current.state.players[0].graveyard.map((id) => lookupObject(current.state.objects, id)?.card.name),
    ).toEqual(['Forest', 'Ashiok, Nightmare Weaver']);
  });

  it("Ixalan's Binding prevents opponents from casting spells with the same name as the exiled card", () => {
    const start = mk({
      active: 0,
      step: 'precombatMain',
      players: [
        { hand: [IXALANS_BINDING], battlefield: [PLAINS, PLAINS, PLAINS, PLAINS] },
        { hand: [DINO_TWO], battlefield: [DINO_TWO, FOREST, FOREST] },
      ],
    });
    const bindingOid = handOidOf(start, 0, "Ixalan's Binding");
    const oppDino = oidOf(start, 1, 'Test Dino');
    let current = cast(start, 0, bindingOid);
    if (current.state.turn.awaiting === 'triggerTargets') {
      const dec = pendingDecision(current.state)!;
      if (dec.kind === 'triggerTargets') {
        current = resolveAll(
          apply(current, {
            type: 'chooseTriggerTargets',
            player: 0,
            oid: dec.oid,
            targets: [{ kind: 'permanent', oid: oppDino }],
          }),
        );
      }
    }
    expect(lookupObject(current.state.objects, oppDino)?.zone).toBe('exile');

    // Give opponent priority on their turn and verify Test Dino in hand cannot be cast.
    current = {
      ...current,
      state: {
        ...current.state,
        turn: {
          ...current.state.turn,
          number: current.state.turn.number + 1,
          active: 1,
          step: 'precombatMain',
          priority: 1,
        },
      },
    };
    const oppCastDinos = legalActions(current.state).filter((a) => a.type === 'castSpell');
    expect(oppCastDinos).toHaveLength(0);
  });

  it('Mavren Fein triggers once when multiple nontoken Vampires attack', () => {
    const start = mk({
      active: 0,
      step: 'declareAttackers',
      players: [{ battlefield: [MAVREN_FEIN, VAMPIRE_BEAR] }, { battlefield: [] }],
    });
    const mavren = oidOf(start, 0, 'Mavren Fein, Dusk Apostle');
    const bear = oidOf(start, 0, 'Vampire Bear');
    const attacked = resolveAll(
      apply(start, {
        type: 'declareAttackers',
        player: 0,
        attackers: [
          { oid: mavren, defender: 1 },
          { oid: bear, defender: 1 },
        ],
      }),
    );
    const vampireTokens = attacked.state.battlefield.filter(
      (oid) => lookupObject(attacked.state.objects, oid)?.token,
    );
    expect(vampireTokens).toHaveLength(1);
    expect(characteristicsOf(attacked.state, vampireTokens[0]!).keywords).toContain('lifelink');
  });

  it('Bloodcrazed Paladin enters with +1/+1 counters equal to creatures that died this turn', () => {
    const start = mk({
      active: 0,
      step: 'precombatMain',
      players: [{ hand: [BLOODCRAZED_PALADIN], battlefield: [SWAMP, SWAMP] }, { battlefield: [] }],
    });
    const withDeaths: ReduceResult = {
      ...start,
      state: {
        ...start.state,
        turn: {
          ...start.state.turn,
          battlefieldDeparturesThisTurn: [
            { controller: 0, creature: true, died: true },
            { controller: 1, creature: true, died: true },
            { controller: 1, creature: false, died: true },
          ],
        },
      },
    };
    const paladinOid = handOidOf(withDeaths, 0, 'Bloodcrazed Paladin');
    const after = cast(withDeaths, 0, paladinOid);
    expect(counterCount(lookupObject(after.state.objects, paladinOid)!.counters, 'plusOnePlusOne')).toBe(2);
    expect(powerOf(after.state, paladinOid)).toBe(3);
  });

  it('Vona activates only during your turn and Adanto Vanguard gets +2/+0 while attacking', () => {
    const start = mk({
      active: 0,
      step: 'precombatMain',
      players: [{ battlefield: [VONA, ADANTO_VANGUARD] }, { battlefield: [ELF_TWO] }],
    });
    const vonaOid = oidOf(start, 0, 'Vona, Butcher of Magan');
    const vanguardOid = oidOf(start, 0, 'Adanto Vanguard');
    expect(powerOf(start.state, vanguardOid)).toBe(1);
    expect(legalActions(start.state).some((a) => a.type === 'activateAbility' && a.oid === vonaOid)).toBe(
      true,
    );

    // On opponent's turn, Vona cannot be activated.
    const oppTurn: ReduceResult = {
      ...start,
      state: {
        ...start.state,
        turn: { ...start.state.turn, active: 1, priority: 0 },
      },
    };
    expect(legalActions(oppTurn.state).some((a) => a.type === 'activateAbility' && a.oid === vonaOid)).toBe(
      false,
    );

    // Attacking with Adanto Vanguard grants +2/+0.
    const attackStart: ReduceResult = {
      ...start,
      state: {
        ...start.state,
        turn: {
          ...start.state.turn,
          step: 'declareAttackers',
          priority: null,
          awaiting: 'attackers',
          awaitingPlayer: 0,
        },
      },
    };
    const attacked = apply(attackStart, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: vanguardOid, defender: 1 }],
    });
    expect(powerOf(attacked.state, vanguardOid)).toBe(3);
    expect(toughnessOf(attacked.state, vanguardOid)).toBe(1);
  });

  it('Raging Swordtooth damages each other creature but not itself', () => {
    const start = mk({
      active: 0,
      step: 'precombatMain',
      players: [
        { hand: [RAGING_SWORDTOOTH], battlefield: [MOUNTAIN, MOUNTAIN, MOUNTAIN, FOREST, FOREST] },
        { battlefield: [ELF_TWO] },
      ],
    });
    const toothOid = handOidOf(start, 0, 'Raging Swordtooth');
    const elfOid = oidOf(start, 1, 'Test Elf');
    const after = cast(start, 0, toothOid);
    expect(lookupObject(after.state.objects, toothOid)?.damage).toBe(0);
    expect(lookupObject(after.state.objects, elfOid)?.damage).toBe(1);
  });

  it('Deathgorge Scavenger gains 2 life on creature exile and pumps +1/+1 on noncreature exile', () => {
    const start = mk({
      active: 0,
      step: 'precombatMain',
      players: [
        { hand: [DEATHGORGE_SCAVENGER], battlefield: [FOREST, FOREST, FOREST] },
        { graveyard: [ELF_TWO, SHOCK] },
      ],
    });
    const scavOid = handOidOf(start, 0, 'Deathgorge Scavenger');
    const elfGy = start.state.players[1].graveyard[0]!;
    const shockGy = start.state.players[1].graveyard[1]!;

    // Trigger 1 on ETB: exile creature card -> +2 life
    let current = resolveAll(
      apply(start, {
        type: 'castSpell',
        player: 0,
        oid: scavOid,
        targets: [],
      }),
    );
    // Accept optional ETB trigger target if asked
    if (current.state.turn.awaiting === 'triggerTargets') {
      const dec = pendingDecision(current.state)!;
      if (dec.kind === 'triggerTargets') {
        const opt = dec.options.find(
          (o) => o.type === 'chooseTriggerTargets' && JSON.stringify(o).includes(elfGy),
        );
        current = resolveAll(apply(current, opt!));
      }
    }
    expect(current.state.players[0].life).toBe(22);

    // Attack to trigger again: exile noncreature -> +1/+1 until end of turn
    current = {
      ...current,
      state: {
        ...current.state,
        objects: withObjects(current.state.objects, {
          [scavOid]: { ...lookupObject(current.state.objects, scavOid)!, summoningSick: false },
        }),
        turn: {
          ...current.state.turn,
          step: 'declareAttackers',
          priority: null,
          awaiting: 'attackers',
          awaitingPlayer: 0,
        },
      },
    };
    current = apply(current, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: scavOid, defender: 1 }],
    });
    if (current.state.turn.awaiting === 'optionalTrigger') {
      current = apply(
        current,
        pendingDecision(current.state)!.options.find((o) => o.type === 'answerOptionalTrigger' && o.accept)!,
      );
    }
    if (current.state.turn.awaiting === 'triggerTargets') {
      const dec = pendingDecision(current.state)!;
      if (dec.kind === 'triggerTargets') {
        const opt = dec.options.find(
          (o) => o.type === 'chooseTriggerTargets' && JSON.stringify(o).includes(shockGy),
        );
        current = resolveAll(apply(current, opt!));
      }
    }
    expect(powerOf(current.state, scavOid)).toBe(4);
    expect(toughnessOf(current.state, scavOid)).toBe(3);
  });

  it('Savage Stomp costs {2} less when targeting a Dinosaur you control', () => {
    const withDino = mk({
      active: 0,
      step: 'precombatMain',
      players: [{ hand: [SAVAGE_STOMP], battlefield: [FOREST, DINO_TWO] }, { battlefield: [ELF_TWO] }],
    });
    const stompOid = handOidOf(withDino, 0, 'Savage Stomp');
    const dinoOid = oidOf(withDino, 0, 'Test Dino');
    const elfOid = oidOf(withDino, 1, 'Test Elf');
    const after = cast(withDino, 0, stompOid, {
      targets: [
        { kind: 'permanent', oid: dinoOid },
        { kind: 'permanent', oid: elfOid },
      ],
    });
    expect(counterCount(lookupObject(after.state.objects, dinoOid)!.counters, 'plusOnePlusOne')).toBe(1);
    expect(lookupObject(after.state.objects, elfOid)?.zone).toBe('graveyard');
  });

  it('Bloodhusk Ritualist multikicked twice makes target opponent discard two cards', () => {
    const start = mk({
      active: 0,
      step: 'precombatMain',
      players: [
        { hand: [BLOODHUSK_RITUALIST], battlefield: [SWAMP, SWAMP, SWAMP, SWAMP, SWAMP] },
        { hand: [PLAINS, MOUNTAIN, FOREST] },
      ],
    });
    const bloodhusk = handOidOf(start, 0, 'Bloodhusk Ritualist');
    let current = resolveAll(
      apply(start, {
        type: 'castSpell',
        player: 0,
        oid: bloodhusk,
        targets: [],
        kicked: 2,
      }),
    );
    if (current.state.turn.awaiting === 'triggerTargets') {
      const dec = pendingDecision(current.state)!;
      if (dec.kind === 'triggerTargets') {
        current = resolveAll(
          apply(current, {
            type: 'chooseTriggerTargets',
            player: 0,
            oid: dec.oid,
            targets: [{ kind: 'player', player: 1 }],
          }),
        );
      }
    }
    expect(lookupObject(current.state.objects, bloodhusk)?.kicked).toBe(2);
    expect(current.state.players[1].hand).toHaveLength(1);
  });

  it('Lavaclaw Reaches animates with {X}: +X/+0 and pumps +3/+0 when activated for X=3', () => {
    const start = mk({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [LAVACLAW_REACHES, SWAMP, MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN] },
        { battlefield: [] },
      ],
    });
    const landOid = oidOf(start, 0, 'Lavaclaw Reaches');
    let current = resolveAll(
      apply(start, {
        type: 'activateAbility',
        player: 0,
        oid: landOid,
        abilityIndex: 0,
        targets: [null],
        sacrifices: [],
      }),
    );
    expect(powerOf(current.state, landOid)).toBe(2);
    expect(toughnessOf(current.state, landOid)).toBe(2);

    // Granted ability {X}: +X/+0 is at index 1.
    current = resolveAll(
      apply(current, {
        type: 'activateAbility',
        player: 0,
        oid: landOid,
        abilityIndex: 1,
        targets: [null],
        sacrifices: [],
        x: 3,
      }),
    );
    expect(powerOf(current.state, landOid)).toBe(5);
    expect(toughnessOf(current.state, landOid)).toBe(2);
  });

  it('Huatli -X deals divided damage and stops damaged creatures from blocking this turn', () => {
    const start = mk({
      active: 0,
      step: 'precombatMain',
      players: [{ battlefield: [HUATLI] }, { battlefield: [DINO_TWO, ELF_TWO] }],
    });
    const huatli = oidOf(start, 0, 'Huatli, Warrior Poet');
    const dino = oidOf(start, 1, 'Test Dino');
    const elf = oidOf(start, 1, 'Test Elf');
    const after = resolveAll(
      apply(start, {
        type: 'activateAbility',
        player: 0,
        oid: huatli,
        abilityIndex: 2,
        targets: [null],
        sacrifices: [],
        multiTargets: {
          0: [
            { kind: 'permanent', oid: dino },
            { kind: 'permanent', oid: elf },
          ],
        },
        damageAllocations: { 0: [1, 1] },
        x: 2,
      }),
    );
    expect(lookupObject(after.state.objects, dino)?.damage).toBe(1);
    expect(lookupObject(after.state.objects, elf)?.damage).toBe(1);
    const rules = after.state.turnCombatRules.filter((r) => r.rule === 'cantBlockThisTurn');
    expect(rules.map((r) => r.subject).sort()).toEqual([dino, elf].sort());
  });

  it('Unclaimed Territory restricts colored mana to creature spells of chosen subtype', () => {
    const start = mk({
      active: 0,
      step: 'precombatMain',
      players: [
        { hand: [DINO_TWO, ELF_TWO], battlefield: [UNCLAIMED_TERRITORY, FOREST] },
        { battlefield: [] },
      ],
    });
    const territory = oidOf(start, 0, 'Unclaimed Territory');
    const withChoice: ReduceResult = {
      ...start,
      state: {
        ...start.state,
        objects: withObjects(start.state.objects, {
          [territory]: { ...lookupObject(start.state.objects, territory)!, chosenCreatureType: 'Dinosaur' },
        }),
      },
    };
    const dinoHand = handOidOf(withChoice, 0, 'Test Dino');
    const elfHand = handOidOf(withChoice, 0, 'Test Elf');
    const castable = legalActions(withChoice.state)
      .filter((a) => a.type === 'castSpell')
      .map((a) => a.oid);
    // Dino ({1}{G}) can use Territory for G or {1}; Elf ({1}{G}) can use Territory for C ({1}) and Forest for G!
    expect(castable).toContain(dinoHand);
    expect(castable).toContain(elfHand);

    // Replace Forest with Plains: now only Dino can be cast (Territory must produce G, restricted to Dinosaurs)!
    const noForest = mk({
      active: 0,
      step: 'precombatMain',
      players: [
        { hand: [DINO_TWO, ELF_TWO], battlefield: [UNCLAIMED_TERRITORY, PLAINS] },
        { battlefield: [] },
      ],
    });
    const t2 = oidOf(noForest, 0, 'Unclaimed Territory');
    const chosen: ReduceResult = {
      ...noForest,
      state: {
        ...noForest.state,
        objects: withObjects(noForest.state.objects, {
          [t2]: { ...lookupObject(noForest.state.objects, t2)!, chosenCreatureType: 'Dinosaur' },
        }),
      },
    };
    const castable2 = legalActions(chosen.state)
      .filter((a) => a.type === 'castSpell')
      .map((a) => a.oid);
    expect(castable2).toContain(handOidOf(chosen, 0, 'Test Dino'));
    expect(castable2).not.toContain(handOidOf(chosen, 0, 'Test Elf'));
  });
});
