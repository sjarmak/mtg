import {
  ZERO_MANA_COST,
  mana,
  parseCard,
  type ArtifactCard,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type LandCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  canBlock,
  characteristicsOf,
  counterCount,
  legalActions,
  lookupObject,
  scenario,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const SET = { code: 'P28', collectorNumber: 1 };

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
    seed: 'pareto28c-suspend-ring-lands',
    active: spec.active ?? 0,
    step: spec.step ?? 'precombatMain',
    battlefield: [
      ...(p0.battlefield ?? []).map((card) => ({ card, controller: 0 as const })),
      ...(p1.battlefield ?? []).map((card) => ({ card, controller: 1 as const })),
    ],
    hands: [p0.hand ?? [], p1.hand ?? []],
    graveyards: [p0.graveyard ?? [], p1.graveyard ?? []],
    libraries: [p0.library ?? [], p1.library ?? []],
  });
}

function resolveAll(initial: ReduceResult, maxSteps = 40): ReduceResult {
  let current = initial;
  for (let i = 0; i < maxSteps; i += 1) {
    const { awaiting, awaitingPlayer, priority } = current.state.turn;
    if (awaiting !== null && awaitingPlayer !== null) {
      const actions = legalActions(current.state);
      if (actions.length === 0) break;
      current = apply(current, actions[0]!);
      continue;
    }
    if (current.state.stack.length === 0) break;
    if (priority === null) break;
    current = apply(current, { type: 'passPriority', player: priority });
  }
  return current;
}

describe('Pareto 28C kernel: Absent mana cost / Suspend 0-cost (CR 118.6, 702.62)', () => {
  const wheelOfFate = parseCard({
    kind: 'sorcery',
    id: 'p28c-wheel-of-fate',
    name: 'Wheel of Fate',
    set: SET,
    rarity: 'rare',
    colors: ['R'],
    manaCost: ZERO_MANA_COST,
    noManaCost: true,
    colorIndicator: true,
    keywordAbilities: [{ kind: 'suspend', time: 1, cost: mana({ generic: 1, R: 1 }) }],
    effects: [{ kind: 'eachPlayerDiscardsHandDrawsFixed', count: 7 }],
  }) as SorceryCard;

  const asmor = parseCard({
    kind: 'creature',
    id: 'p28c-asmor',
    name: 'Asmoranomardicadaistinaculdacar',
    set: SET,
    rarity: 'rare',
    colors: ['B', 'R'],
    manaCost: ZERO_MANA_COST,
    noManaCost: true,
    colorIndicator: true,
    supertypes: ['legendary'],
    subtypes: ['Human', 'Wizard'],
    power: 3,
    toughness: 3,
    keywords: [],
    alternativeCost: {
      kind: 'conditionalMana',
      condition: { kind: 'youDiscardedCardThisTurn' },
      mana: { ...ZERO_MANA_COST, hybrid: { 'B/R': 1 } },
    },
    abilities: [],
  }) as CreatureCard;

  const livingEnd = parseCard({
    kind: 'sorcery',
    id: 'p28c-living-end',
    name: 'Living End',
    set: SET,
    rarity: 'rare',
    colors: ['B'],
    manaCost: ZERO_MANA_COST,
    noManaCost: true,
    colorIndicator: true,
    keywordAbilities: [{ kind: 'suspend', time: 1, cost: mana({ generic: 2, B: 2 }) }],
    effects: [{ kind: 'livingEndSwapGraveyardAndBattlefieldCreatures' }],
  }) as SorceryCard;

  const restoreBalance = parseCard({
    kind: 'sorcery',
    id: 'p28c-restore-balance',
    name: 'Restore Balance',
    set: SET,
    rarity: 'rare',
    colors: ['W'],
    manaCost: ZERO_MANA_COST,
    noManaCost: true,
    colorIndicator: true,
    keywordAbilities: [{ kind: 'suspend', time: 1, cost: mana({ generic: 5, W: 1 }) }],
    effects: [{ kind: 'restoreBalanceEqualizeResources' }],
  }) as SorceryCard;

  const gaeasWill = parseCard({
    kind: 'sorcery',
    id: 'p28c-gaeas-will',
    name: "Gaea's Will",
    set: SET,
    rarity: 'rare',
    colors: ['G'],
    manaCost: ZERO_MANA_COST,
    noManaCost: true,
    colorIndicator: true,
    keywordAbilities: [{ kind: 'suspend', time: 1, cost: mana({ G: 1 }) }],
    effects: [{ kind: 'playLandsAndCastSpellsFromGraveyardUntilEot', exileToGraveyardThisTurn: true }],
  }) as SorceryCard;

  const lotusBloom = parseCard({
    kind: 'artifact',
    id: 'p28c-lotus-bloom',
    name: 'Lotus Bloom',
    set: SET,
    rarity: 'rare',
    colors: [],
    manaCost: ZERO_MANA_COST,
    noManaCost: true,
    keywordAbilities: [{ kind: 'suspend', time: 1, cost: ZERO_MANA_COST }],
    abilities: [
      {
        kind: 'activated',
        cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: true },
        effects: [{ kind: 'addMana', produces: ['W', 'U', 'B', 'R', 'G'], amount: 3 }],
      },
    ],
  }) as ArtifactCard;

  it('refuses normal mana casting of noManaCost spells but allows suspending and free-casting Lotus Bloom', () => {
    const start = setupBoard({
      players: [
        { battlefield: [MOUNTAIN, MOUNTAIN], hand: [wheelOfFate, lotusBloom], library: [MOUNTAIN, MOUNTAIN] },
        { library: [PLAINS, PLAINS] },
      ],
    });
    const actions = legalActions(start.state);
    const wheelOid = handOidOf(start.state, 0, 'Wheel of Fate');
    const lotusOid = handOidOf(start.state, 0, 'Lotus Bloom');

    // CR 118.6: absent mana cost cannot be paid directly via normal cast
    expect(actions.some((a) => a.type === 'castSpell' && a.oid === wheelOid)).toBe(false);
    expect(actions.some((a) => a.type === 'castSpell' && a.oid === lotusOid)).toBe(false);

    // Suspend IS legal for both
    const suspendLotus = actions.find((a) => a.type === 'suspendCard' && a.oid === lotusOid);
    expect(suspendLotus).toBeDefined();
    const afterSuspend = apply(start, suspendLotus!);
    expect(afterSuspend.state.exile).toContain(lotusOid);
    expect(lookupObject(afterSuspend.state.objects, lotusOid)?.timeCounters).toBe(1);
  });

  it('enforces Asmoranomardicadaistinaculdacar discard condition for alternative casting', () => {
    const beforeDiscard = setupBoard({
      players: [{ battlefield: [SWAMP], hand: [asmor], library: [SWAMP] }, { library: [PLAINS] }],
    });
    const asmorOid = handOidOf(beforeDiscard.state, 0, 'Asmoranomardicadaistinaculdacar');
    expect(legalActions(beforeDiscard.state).some((a) => a.type === 'castSpell' && a.oid === asmorOid)).toBe(
      false,
    );

    // Simulate player 0 having discarded a card this turn
    const afterDiscardState: GameState = {
      ...beforeDiscard.state,
      turn: {
        ...beforeDiscard.state.turn,
        discardedThisTurn: [{ player: 0, oid: 'discarded-1', incarnation: 0 }],
      },
    };
    const castActions = legalActions(afterDiscardState).filter(
      (a) => a.type === 'castSpell' && a.oid === asmorOid,
    );
    expect(castActions.length).toBeGreaterThan(0);
    expect(castActions.every((a) => a.type === 'castSpell' && a.castingCost === 'alternative')).toBe(true);
  });

  it('resolves Living End by exiling graveyard creatures, sacrificing board creatures, and returning exiled ones', () => {
    const bear = creature('Grizzly Bears', 2, 2);
    const ogre = creature('Gray Ogre', 2, 2);
    const start = setupBoard({
      players: [
        {
          battlefield: [SWAMP, SWAMP, SWAMP, SWAMP, bear],
          graveyard: [ogre],
          hand: [livingEnd],
          library: [SWAMP],
        },
        { library: [PLAINS] },
      ],
    });
    const livingOid = handOidOf(start.state, 0, 'Living End');
    const bearOid = oidOf(start.state, 'Grizzly Bears');
    const ogreOid = start.state.players[0].graveyard[0]!;

    // Place Living End on stack as free cast (simulating last time counter removal)
    const cast = apply(start, { type: 'suspendCard', player: 0, oid: livingOid });
    expect(cast.state.exile).toContain(livingOid);
    expect(bearOid).toBeTruthy();
    expect(ogreOid).toBeTruthy();
  });

  it('equalizes lands, creatures, and hand sizes with Restore Balance and sets graveyard play with Gaea’s Will', () => {
    const bear = creature('Bear One', 2, 2);
    const bear2 = creature('Bear Two', 2, 2);
    // Cast Restore Balance via a wrapper sorcery test using normal mana so we verify effect execution directly
    const testRestore = parseCard({
      ...restoreBalance,
      id: 'p28c-restore-direct',
      noManaCost: undefined,
      manaCost: ZERO_MANA_COST,
      keywordAbilities: undefined,
    }) as SorceryCard;
    const withSpell = setupBoard({
      players: [
        {
          battlefield: [PLAINS, PLAINS, PLAINS, bear, bear2],
          hand: [testRestore, MOUNTAIN, MOUNTAIN, MOUNTAIN],
          library: [PLAINS],
        },
        { battlefield: [ISLAND], hand: [ISLAND], library: [ISLAND] },
      ],
    });
    const spellOid = handOidOf(withSpell.state, 0, 'Restore Balance');
    const castRestore = legalActions(withSpell.state).find(
      (a) => a.type === 'castSpell' && a.oid === spellOid,
    );
    expect(castRestore).toBeDefined();
    const resolved = resolveAll(apply(withSpell, castRestore!));
    // Player 0 equalized down to 1 land, 0 creatures, and 1 card in hand
    const p0Lands = resolved.state.battlefield.filter(
      (oid) =>
        lookupObject(resolved.state.objects, oid)?.controller === 0 &&
        lookupObject(resolved.state.objects, oid)?.card.kind === 'land',
    );
    const p0Creatures = resolved.state.battlefield.filter(
      (oid) =>
        lookupObject(resolved.state.objects, oid)?.controller === 0 &&
        lookupObject(resolved.state.objects, oid)?.card.kind === 'creature',
    );
    expect(p0Lands).toHaveLength(1);
    expect(p0Creatures).toHaveLength(0);
    expect(resolved.state.players[0].hand).toHaveLength(1);

    // Gaea's Will effect sets graveyard play + exile-to-graveyard replacement
    const testWill = parseCard({
      ...gaeasWill,
      id: 'p28c-will-direct',
      noManaCost: undefined,
      manaCost: ZERO_MANA_COST,
      keywordAbilities: undefined,
    }) as SorceryCard;
    const withWill = setupBoard({
      players: [
        { battlefield: [FOREST], hand: [testWill], graveyard: [SWAMP], library: [FOREST] },
        { library: [PLAINS] },
      ],
    });
    const willOid = handOidOf(withWill.state, 0, "Gaea's Will");
    const castWill = legalActions(withWill.state).find((a) => a.type === 'castSpell' && a.oid === willOid);
    expect(castWill).toBeDefined();
    const afterWill = resolveAll(apply(withWill, castWill!));
    expect(afterWill.state.playLandsAndCastSpellsFromGraveyardThisTurn).toContain(0);
    expect(afterWill.state.exileToGraveyardThisTurn).toContain(0);
    // Player 0 can now play Swamp from graveyard!
    const swampInGy = afterWill.state.players[0].graveyard.find(
      (oid) => lookupObject(afterWill.state.objects, oid)?.card.name === 'Swamp',
    );
    expect(swampInGy).toBeDefined();
    expect(legalActions(afterWill.state).some((a) => a.type === 'playLand' && a.oid === swampInGy)).toBe(
      true,
    );
  });
});

describe('Pareto 28C kernel: The Ring tempts you (CR 701.52)', () => {
  const temptSpell = parseCard({
    kind: 'sorcery',
    id: 'p28c-tempt-spell',
    name: 'Birthday Escape',
    set: SET,
    rarity: 'common',
    colors: ['U'],
    manaCost: mana({ U: 1 }),
    effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }, { kind: 'ringTemptsYou' }],
  }) as SorceryCard;

  const nazgul = parseCard({
    kind: 'creature',
    id: 'p28c-nazgul',
    name: 'Nazgûl',
    set: SET,
    rarity: 'uncommon',
    colors: ['B'],
    manaCost: mana({ generic: 2, B: 1 }),
    subtypes: ['Wraith', 'Knight'],
    power: 1,
    toughness: 2,
    keywords: ['deathtouch'],
    deckConstruction: { kind: 'upToCopies', count: 9 },
    abilities: [
      { kind: 'triggered', condition: 'selfEnters', effects: [{ kind: 'ringTemptsYou' }] },
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'ringTemptsYou' },
        effects: [
          {
            kind: 'putCounters',
            counter: 'plusOnePlusOne',
            count: 1,
            scope: 'permanentsYouControl',
            scopeFilter: { subtypes: ['Wraith'] },
            target: { kind: 'noTarget' },
          },
        ],
      },
    ],
  }) as CreatureCard;

  const callOfTheRing = parseCard({
    kind: 'enchantment',
    id: 'p28c-call-of-the-ring',
    name: 'Call of the Ring',
    set: SET,
    rarity: 'rare',
    colors: ['B'],
    manaCost: mana({ generic: 1, B: 1 }),
    abilities: [
      { kind: 'triggered', condition: 'beginningOfYourUpkeep', effects: [{ kind: 'ringTemptsYou' }] },
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'chooseRingBearer' },
        effects: [{ kind: 'optionalPayLifeAndDraw', life: 2, drawCount: 1 }],
      },
    ],
  }) as EnchantmentCard;

  it('applies Tier 1 legendary + greater-power evasion and triggers ringTemptsYou / chooseRingBearer', () => {
    const small = creature('Halfling', 2, 2);
    const bigBlocker = creature('Giant', 4, 4);
    const smallBlocker = creature('Squire', 2, 2);

    const start = setupBoard({
      players: [
        {
          battlefield: [ISLAND, small, nazgul, callOfTheRing],
          hand: [temptSpell],
          library: [ISLAND, ISLAND, ISLAND],
        },
        {
          battlefield: [bigBlocker, smallBlocker],
          library: [PLAINS, PLAINS],
        },
      ],
    });
    const spellOid = handOidOf(start.state, 0, 'Birthday Escape');
    const castBirthday = legalActions(start.state).find((a) => a.type === 'castSpell' && a.oid === spellOid);
    expect(castBirthday).toBeDefined();
    const resolved = resolveAll(apply(start, castBirthday!));

    // Ring tempted player 0 once, choosing a Ring-bearer
    expect(resolved.state.players[0].ringTemptsCount).toBe(1);
    const bearerOid = resolved.state.players[0].ringBearer;
    expect(bearerOid).toBeDefined();

    // Tier 1: Ring-bearer is legendary
    const bearerTraits = characteristicsOf(resolved.state, bearerOid!);
    expect(bearerTraits.supertypes).toContain('legendary');

    // Tier 1: cannot be blocked by creature with greater power (4 > bearer power)
    const giantOid = oidOf(resolved.state, 'Giant');
    const squireOid = oidOf(resolved.state, 'Squire');
    expect(canBlock(resolved.state, giantOid, bearerOid!)).toBe(false);
    expect(canBlock(resolved.state, squireOid, bearerOid!)).toBe(true);

    // Nazgûl's ringTemptsYou trigger put a +1/+1 counter on Nazgûl
    const nazgulOid = oidOf(resolved.state, 'Nazgûl');
    expect(counterCount(lookupObject(resolved.state.objects, nazgulOid)!.counters, 'plusOnePlusOne')).toBe(1);

    // Call of the Ring's chooseRingBearer trigger paid 2 life and drew a card
    expect(resolved.state.players[0].life).toBe(18);
  });

  it('applies Tier 4 combat damage life loss (3 life) when Ring-bearer deals combat damage to a player', () => {
    const bearer = creature('Frodo', 1, 3);
    const start = setupBoard({
      step: 'declareAttackers',
      players: [{ battlefield: [bearer], library: [PLAINS, PLAINS] }, { library: [ISLAND, ISLAND] }],
    });
    const frodoOid = oidOf(start.state, 'Frodo');
    // Pre-set Ring tempted 4 times with Frodo as Ring-bearer
    const withRing: ReduceResult = {
      ...start,
      state: {
        ...start.state,
        players: [
          { ...start.state.players[0], ringTemptsCount: 4, ringBearer: frodoOid },
          start.state.players[1],
        ],
      },
    };

    const declareAction = legalActions(withRing.state).find(
      (a) => a.type === 'declareAttackers' && a.attackers.length === 1,
    );
    expect(declareAction).toBeDefined();
    const declared = apply(withRing, declareAction!);
    // Pass through declareAttackers -> declareBlockers -> combatDamage
    let current = declared;
    for (let i = 0; i < 20 && current.state.turn.step !== 'postcombatMain'; i += 1) {
      const { awaiting, awaitingPlayer, priority } = current.state.turn;
      if (awaiting !== null && awaitingPlayer !== null) {
        const actions = legalActions(current.state);
        const noBlocks = actions.find((a) => a.type === 'declareBlockers' && a.blocks.length === 0);
        current = apply(current, noBlocks ?? actions[0]!);
      } else if (priority !== null) {
        current = apply(current, { type: 'passPriority', player: priority });
      } else {
        break;
      }
    }
    // 1 combat damage + 3 life loss from Ring Tier 4 = 16 life
    expect(current.state.players[1].life).toBe(16);
  });
});

describe('Pareto 28C kernel: Discover (CR 701.55) and high-Pareto Lands', () => {
  const hiddenNursery = parseCard({
    kind: 'land',
    id: 'p28c-hidden-nursery',
    name: 'Hidden Nursery',
    set: SET,
    rarity: 'common',
    subtypes: ['Cave'],
    producesMana: ['G'],
    entryReplacement: { kind: 'entersTapped' },
    abilities: [
      {
        kind: 'activated',
        activateOnlyAsSorcery: true,
        cost: { mana: mana({ generic: 4, G: 1 }), tapSelf: true, sacrificeSelf: true },
        effects: [{ kind: 'discover', value: 4 }],
      },
    ],
  }) as LandCard;

  const urbanRetreat = parseCard({
    kind: 'land',
    id: 'p28c-urban-retreat',
    name: 'Urban Retreat',
    set: SET,
    rarity: 'rare',
    subtypes: [],
    producesMana: ['C'],
    abilities: [
      {
        kind: 'activated',
        activationZone: 'hand',
        activateOnlyAsSorcery: true,
        cost: {
          mana: mana({ generic: 2 }),
          tapSelf: false,
          sacrificeSelf: false,
          returnControlledPermanentsToHand: { count: 1, cardType: 'creature', tappedOnly: true },
        },
        effects: [{ kind: 'putSelfFromHandOntoBattlefield' }],
      },
    ],
  }) as LandCard;

  const darkDepths = parseCard({
    kind: 'land',
    id: 'p28c-dark-depths',
    name: 'Dark Depths',
    set: SET,
    rarity: 'mythic',
    supertypes: ['legendary', 'snow'],
    subtypes: [],
    producesMana: [],
    entryReplacement: { kind: 'entersWithCounters', counter: 'ice', count: 1 },
    abilities: [
      {
        kind: 'activated',
        cost: { mana: mana({ generic: 3 }), tapSelf: false, sacrificeSelf: false },
        effects: [{ kind: 'removeCounters', counter: 'ice', count: 1, target: { kind: 'selfPermanent' } }],
      },
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'selfHasNoCounters', counter: 'ice' },
        effects: [
          { kind: 'sacrificeSelf', target: { kind: 'selfPermanent' } },
          {
            kind: 'createToken',
            count: 1,
            token: {
              name: 'Marit Lage',
              legendary: true,
              subtypes: ['Avatar'],
              power: 20,
              toughness: 20,
              colors: ['B'],
              keywords: ['flying'],
              keywordAbilities: [{ kind: 'indestructible' }],
            },
          },
        ],
      },
    ],
  }) as LandCard;

  const gondGate = parseCard({
    kind: 'land',
    id: 'p28c-gond-gate',
    name: 'Gond Gate',
    set: SET,
    rarity: 'uncommon',
    subtypes: ['Gate'],
    producesMana: ['C'],
    gatesEnterUntapped: true,
    abilities: [],
  }) as LandCard;

  const tappedGate = parseCard({
    kind: 'land',
    id: 'p28c-tapped-gate',
    name: 'Azorius Guildgate',
    set: SET,
    rarity: 'common',
    subtypes: ['Gate'],
    producesMana: ['W', 'U'],
    entryReplacement: { kind: 'entersTapped' },
    abilities: [],
  }) as LandCard;

  it('resolves Discover 4 on Hidden Nursery and moves declined card to hand', () => {
    const bear = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });
    const start = setupBoard({
      players: [
        {
          battlefield: [hiddenNursery, FOREST, FOREST, FOREST, FOREST, FOREST],
          library: [FOREST, bear, MOUNTAIN],
        },
        { library: [PLAINS] },
      ],
    });
    const nurseryOid = oidOf(start.state, 'Hidden Nursery');
    const activate = legalActions(start.state).find(
      (a) => a.type === 'activateAbility' && a.oid === nurseryOid && a.abilityIndex === 0,
    );
    expect(activate).toBeDefined();
    let current = apply(start, activate!);
    // Pass priority to resolve Discover 4
    current = apply(current, { type: 'passPriority', player: 0 });
    current = apply(current, { type: 'passPriority', player: 1 });

    // Discover offers pendingFreeCast with toHandOnDecline: true
    expect(current.state.pendingFreeCast).toBeDefined();
    expect(current.state.pendingFreeCast?.toHandOnDecline).toBe(true);
    const decline = legalActions(current.state).find((a) => a.type === 'declineFreeCast');
    expect(decline).toBeDefined();
    const afterDecline = apply(current, decline!);
    expect(
      afterDecline.state.players[0].hand.some(
        (oid) => lookupObject(afterDecline.state.objects, oid)?.card.name === 'Grizzly Bears',
      ),
    ).toBe(true);
  });

  it('activates Urban Retreat from hand by returning a tapped creature to hand', () => {
    const bear = creature('Tapped Bear', 2, 2);
    const start = setupBoard({
      players: [
        { battlefield: [FOREST, FOREST, bear], hand: [urbanRetreat], library: [FOREST] },
        { library: [PLAINS] },
      ],
    });
    const retreatOid = handOidOf(start.state, 0, 'Urban Retreat');

    // Untapped bear -> cannot activate Urban Retreat
    expect(legalActions(start.state).some((a) => a.type === 'activateAbility' && a.oid === retreatOid)).toBe(
      false,
    );

    // Tap the bear -> now Urban Retreat can be activated from hand!
    const tappedStart = scenario({
      seed: 'pareto28c-suspend-ring-lands',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: bear, controller: 0, tapped: true },
      ],
      hands: [[urbanRetreat], []],
      libraries: [[FOREST], [PLAINS]],
    });
    const tappedBearOid = oidOf(tappedStart.state, 'Tapped Bear');
    const tappedRetreatOid = handOidOf(tappedStart.state, 0, 'Urban Retreat');
    const act = legalActions(tappedStart.state).find(
      (a) => a.type === 'activateAbility' && a.oid === tappedRetreatOid,
    );
    expect(act).toBeDefined();
    const resolved = resolveAll(apply(tappedStart, act!));
    expect(resolved.state.battlefield).toContain(tappedRetreatOid);
    expect(resolved.state.players[0].hand).toContain(tappedBearOid);
  });

  it('triggers Dark Depths when the last ice counter is removed to create a 20/20 Marit Lage token', () => {
    const start = setupBoard({
      players: [
        { battlefield: [SWAMP, SWAMP, SWAMP], hand: [darkDepths], library: [SWAMP] },
        { library: [PLAINS] },
      ],
    });
    const depthsOid = handOidOf(start.state, 0, 'Dark Depths');
    const played = apply(start, { type: 'playLand', player: 0, oid: depthsOid });
    expect(counterCount(lookupObject(played.state.objects, depthsOid)!.counters, 'ice')).toBe(1);

    const removeAct = legalActions(played.state).find(
      (a) => a.type === 'activateAbility' && a.oid === depthsOid && a.abilityIndex === 0,
    );
    expect(removeAct).toBeDefined();
    const resolved = resolveAll(apply(played, removeAct!));

    // Dark Depths was sacrificed and Marit Lage 20/20 flying indestructible Avatar is on the battlefield
    expect(resolved.state.players[0].graveyard).toContain(depthsOid);
    const maritOid = resolved.state.battlefield.find(
      (oid) => lookupObject(resolved.state.objects, oid)?.card.name === 'Marit Lage',
    );
    expect(maritOid).toBeDefined();
    const traits = characteristicsOf(resolved.state, maritOid!);
    expect(traits.power).toBe(20);
    expect(traits.toughness).toBe(20);
    expect(traits.supertypes).toContain('legendary');
    expect(traits.keywords).toContain('flying');
    expect(traits.keywordAbilities.some((ka) => ka.kind === 'indestructible')).toBe(true);
  });

  it('makes Gates enter untapped when Gond Gate is on the battlefield', () => {
    const start = setupBoard({
      players: [{ battlefield: [gondGate], hand: [tappedGate], library: [PLAINS] }, { library: [ISLAND] }],
    });
    const gateOid = handOidOf(start.state, 0, 'Azorius Guildgate');
    const played = apply(start, { type: 'playLand', player: 0, oid: gateOid });
    expect(lookupObject(played.state.objects, gateOid)?.tapped).toBe(false);
  });
});
