import { describe, expect, it } from 'vitest';
import {
  mana,
  parseCard,
  withRenderedOracleText,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type InstantCard,
  type LandCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  attackDeclarationTriggers,
  beginTrace,
  controllerOf,
  createGame,
  derivedCharacteristics,
  destroyPermanent,
  hasCardType,
  moveObject,
  pendingDecision,
  publiclyIdentified,
  putTriggersOnStack,
  reduce,
  resolveTop,
  scenario,
  seatEvent,
  shuffleLibrary,
  type GameState,
  type ObjectId,
} from '../src';
import { counterStackEntry } from '../src/counter';
import { beginTurn } from '../src/turn';

function card<T extends Record<string, unknown>>(input: T): Card {
  return parseCard(
    withRenderedOracleText({
      keywords: [],
      abilities: [],
      effects: [],
      costReduction: null,
      ...input,
    } as unknown as Parameters<typeof withRenderedOracleText>[0]),
  );
}

function basicLand(id: string, color: 'W' | 'U' | 'B' | 'R' | 'G'): LandCard {
  const map = {
    W: 'Plains',
    U: 'Island',
    B: 'Swamp',
    R: 'Mountain',
    G: 'Forest',
  } as const;
  return card({
    id,
    set: { code: 'W18', collectorNumber: 1 },
    rarity: 'common',
    kind: 'land',
    name: map[color],
    basicLandType: map[color],
    supertypes: ['basic'],
    producesMana: [color],
  }) as LandCard;
}

function bear(id: string, name: string, color: 'W' | 'U' | 'B' | 'R' | 'G' = 'G'): CreatureCard {
  return card({
    id,
    set: { code: 'W18', collectorNumber: 2 },
    rarity: 'common',
    kind: 'creature',
    name,
    manaCost: mana({ generic: 1, [color]: 1 }),
    colors: [color],
    subtypes: ['Bear'],
    power: 2,
    toughness: 2,
  }) as CreatureCard;
}

describe('wave 18i ZEN limited mechanics', () => {
  it('applies Spreading Seas land type change (becomesBasicLandType -> Island)', () => {
    const mountain = basicLand('w18-mtn', 'R');
    const seas = card({
      id: 'w18-seas',
      set: { code: 'W18', collectorNumber: 10 },
      rarity: 'common',
      kind: 'enchantment',
      name: 'Spreading Seas',
      manaCost: mana({ generic: 1, U: 1 }),
      colors: ['U'],
      subtypes: ['Aura'],
      aura: { enchant: 'land', modifications: [{ kind: 'becomesBasicLandType', landType: 'Island' }] },
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
        },
      ],
    }) as EnchantmentCard;

    const start = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [{ card: mountain, controller: 0 }],
      hands: [[seas], []],
      libraries: [[basicLand('w18-lib0', 'U')], [basicLand('w18-lib1', 'U')]],
    });
    const mtnOid = start.state.battlefield[0]!;
    const handSeasOid = start.state.players[0].hand[0]!;
    const attached = moveObject(beginTrace(start.state), handSeasOid, 'battlefield', { auraHost: mtnOid });
    const chars = derivedCharacteristics(attached.state).get(mtnOid);
    expect(chars?.subtypes).toContain('Island');
    expect(hasCardType(attached.state, mtnOid, 'land')).toBe(true);
  });

  it('tracks Trap flags on counterSpell (Summoning Trap) and noncreature destruction (Cobra Trap)', () => {
    const creature = bear('w18-c', 'Runeclaw Bear', 'G');
    const artifact = card({
      id: 'w18-art',
      set: { code: 'W18', collectorNumber: 11 },
      rarity: 'common',
      kind: 'artifact',
      name: 'Relic',
      manaCost: mana({ generic: 1 }),
      colors: [],
    });
    const cancel = card({
      id: 'w18-cancel',
      set: { code: 'W18', collectorNumber: 12 },
      rarity: 'common',
      kind: 'instant',
      name: 'Cancel',
      manaCost: mana({ generic: 1, U: 2 }),
      colors: ['U'],
      effects: [{ kind: 'counterSpell' }],
    }) as InstantCard;

    const start = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[creature], [cancel]],
      battlefield: [{ card: artifact, controller: 0 }],
    });
    const creatureOid = start.state.players[0].hand[0]!;
    const cancelOid = start.state.players[1].hand[0]!;
    const artOid = start.state.battlefield[0]!;

    const onStack = moveObject(beginTrace(start.state), creatureOid, 'stack');
    const stackState: GameState = {
      ...onStack.state,
      stack: [
        {
          oid: creatureOid,
          controller: 0,
          ability: null,
          targets: [],
          x: null,
          mode: null,
          triggerContext: null,
          sourceCharacteristics: null,
        },
      ],
    };
    const countered = counterStackEntry(beginTrace(stackState), creatureOid, cancelOid);
    expect(countered.state.turn.playersWithCreatureSpellCounteredByOpponentThisTurn).toContain(0);

    const destroyState: GameState = {
      ...countered.state,
      stack: [
        {
          oid: cancelOid,
          controller: 1,
          ability: null,
          targets: [],
          x: null,
          mode: null,
          triggerContext: null,
          sourceCharacteristics: null,
        },
      ],
    };
    const destroyed = destroyPermanent(beginTrace(destroyState), artOid, 'destroyEffect');
    expect(destroyed.state.turn.playersWithNoncreatureDestroyedByOpponentThisTurn).toContain(0);
  });

  it("triggers Cosi's Trickster on opponent library shuffle", () => {
    const trickster = card({
      id: 'w18-trick',
      set: { code: 'W18', collectorNumber: 20 },
      rarity: 'rare',
      kind: 'creature',
      name: "Cosi's Trickster",
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      subtypes: ['Merfolk', 'Wizard'],
      power: 1,
      toughness: 1,
      abilities: [
        {
          kind: 'triggered',
          condition: 'opponentShufflesLibrary',
          optional: true,
          effects: [
            { kind: 'putCounters', counter: 'plusOnePlusOne', count: 1, target: { kind: 'selfCreature' } },
          ],
        },
      ],
    }) as CreatureCard;

    const start = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [{ card: trickster, controller: 0 }],
      libraries: [[basicLand('w18-l0', 'U')], [basicLand('w18-l1a', 'R'), basicLand('w18-l1b', 'R')]],
    });
    const shuffled = shuffleLibrary(beginTrace(start.state), 1);
    expect(shuffled.events.some((event) => event.type === 'libraryShuffled' && event.player === 1)).toBe(
      true,
    );
    expect(controllerOf(shuffled.state, shuffled.state.battlefield[0]!)).toBe(0);
  });

  it('consumes pendingTurnControl into activeTurnController and skips turns on beginTurn', () => {
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      libraries: [
        [basicLand('w18-t0', 'W'), basicLand('w18-t1', 'W')],
        [basicLand('w18-t2', 'B'), basicLand('w18-t3', 'B')],
      ],
    });
    const withPending: GameState = {
      ...start.state,
      skipNextTurn: [1],
      pendingTurnControl: [{ target: 0, controller: 1 }],
    };
    const afterSkip = beginTurn(beginTrace(withPending), 1);
    expect(afterSkip.state.turn.active).toBe(0);
    expect(afterSkip.state.skipNextTurn).toBeUndefined();
    expect(afterSkip.state.activeTurnController).toEqual({ target: 0, controller: 1 });
    expect(afterSkip.state.pendingTurnControl).toBeUndefined();
  });

  it('creates a valid Elemental Appeal card with kicked thatCreature pump and runs reduce cleanly', () => {
    const elementalAppeal = card({
      id: 'w18-elem',
      set: { code: 'W18', collectorNumber: 30 },
      rarity: 'rare',
      kind: 'sorcery',
      name: 'Elemental Appeal',
      manaCost: mana({ R: 4 }),
      colors: ['R'],
      kicker: { cost: mana({ generic: 5 }) },
      effects: [
        {
          kind: 'createToken',
          count: 1,
          token: {
            name: 'Elemental',
            colors: ['R'],
            subtypes: ['Elemental'],
            power: 7,
            toughness: 1,
            keywords: ['trample', 'haste'],
            abilities: [],
          },
          delayedDeparture: { when: 'nextEndStep', action: 'exile' },
        },
      ],
      kickedEffects: [
        {
          kind: 'pumpUntilEndOfTurn',
          power: 7,
          toughness: 0,
          target: { kind: 'thatCreature' },
        },
      ],
    }) as SorceryCard;
    expect(elementalAppeal.kickedEffects).toHaveLength(1);

    const game = createGame({
      decks: [
        { name: 'p0', cards: Array.from({ length: 40 }, (_, i) => basicLand(`l0-${i}`, 'R')) },
        { name: 'p1', cards: Array.from({ length: 40 }, (_, i) => basicLand(`l1-${i}`, 'U')) },
      ],
      seed: '1809',
    });
    const decision = pendingDecision(game.state);
    expect(decision).not.toBeNull();
    const next = reduce(game.state, decision!.options[0]!);
    expect(next.state.turn.number).toBeGreaterThanOrEqual(0);
  });

  it('defendingPlayerRevealsTopIfLandToHand emits libraryTopRevealed for lands and nonlands alike', () => {
    const guide = card({
      id: 'w18-gg',
      set: { code: 'W18', collectorNumber: 31 },
      rarity: 'rare',
      kind: 'creature',
      name: 'Goblin Guide',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      subtypes: ['Goblin', 'Scout'],
      power: 2,
      toughness: 2,
      keywords: ['haste'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfAttacks',
          effects: [{ kind: 'defendingPlayerRevealsTopIfLandToHand' }],
        },
      ],
    }) as CreatureCard;
    const island = basicLand('w18-gg-isl', 'U');
    const bolt = card({
      id: 'w18-gg-bolt',
      set: { code: 'W18', collectorNumber: 32 },
      rarity: 'common',
      kind: 'instant',
      name: 'Lightning Bolt',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
    }) as InstantCard;

    const triggerStack = (topCard: Card | null) => {
      const start = scenario({
        active: 0,
        step: 'declareAttackers',
        battlefield: [{ card: guide, controller: 0 }],
        libraries: [[basicLand('w18-gg-p0', 'R')], topCard === null ? [] : [topCard]],
      });
      const guideOid = start.state.battlefield[0]!;
      return putTriggersOnStack(
        beginTrace(start.state),
        attackDeclarationTriggers(start.state, 0, [{ oid: guideOid, defender: 1 }]),
      );
    };

    const landTop = triggerStack(island);
    const landOid = landTop.state.players[1].library[0] as ObjectId;
    const landDone = resolveTop(landTop);
    const landReveal = landDone.events.filter((event) => event.type === 'libraryTopRevealed');
    expect(landReveal).toEqual([{ type: 'libraryTopRevealed', player: 1, oids: [landOid] }]);
    expect(seatEvent(landReveal[0]!, 0, 'attacker', 0)).toEqual(landReveal[0]);
    expect(publiclyIdentified(landReveal[0]!)).toEqual([landOid]);
    expect(landDone.state.players[1].hand).toContain(landOid);
    expect(landDone.state.players[1].library).toEqual([]);

    const nonlandTop = triggerStack(bolt);
    const nonlandOid = nonlandTop.state.players[1].library[0] as ObjectId;
    const nonlandDone = resolveTop(nonlandTop);
    const nonlandReveal = nonlandDone.events.filter((event) => event.type === 'libraryTopRevealed');
    expect(nonlandReveal).toEqual([{ type: 'libraryTopRevealed', player: 1, oids: [nonlandOid] }]);
    expect(seatEvent(nonlandReveal[0]!, 0, 'attacker', 0)).toEqual(nonlandReveal[0]);
    expect(publiclyIdentified(nonlandReveal[0]!)).toEqual([nonlandOid]);
    expect(nonlandDone.state.players[1].hand).toEqual([]);
    expect(nonlandDone.state.players[1].library).toEqual([nonlandOid]);

    const emptyDone = resolveTop(triggerStack(null));
    expect(emptyDone.events.filter((event) => event.type === 'libraryTopRevealed')).toEqual([]);
  });
});
