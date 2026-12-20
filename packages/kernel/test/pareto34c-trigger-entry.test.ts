import { mana, parseCard, type Card, type CreatureCard, type InstantCard } from '@mtg/dsl';
import {
  counterCount,
  legalActions,
  lookupObject,
  powerOf,
  scenario,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const SET = { code: 'P34', collectorNumber: 1 };

interface SeatSpec {
  readonly battlefield?: readonly Card[];
  readonly hand?: readonly Card[];
  readonly graveyard?: readonly Card[];
  readonly library?: readonly Card[];
}

function setupBoard(spec: {
  readonly players: readonly [SeatSpec, SeatSpec];
  readonly active?: 0 | 1;
  readonly step?: GameState['turn']['step'];
}): ReduceResult {
  const [p0, p1] = spec.players;
  return scenario({
    seed: 'pareto34c-trigger-entry',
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

function castFromHandAndResolve(cur: ReduceResult, seat: 0 | 1, cardName: string): ReduceResult {
  let current = cur;
  const oid = handOidOf(current.state, seat, cardName);
  const cast = legalActions(current.state).find((a) => a.type === 'castSpell' && a.oid === oid);
  expect(cast, `expected cast action for ${cardName}`).toBeDefined();
  current = apply(current, cast!);
  for (let i = 0; i < 40; i += 1) {
    const actions = legalActions(current.state);
    const chooseTarget =
      actions.find(
        (a) =>
          a.type === 'chooseTriggerTargets' &&
          a.targets.some((t) => t !== null && t.kind === 'player' && t.player === 1),
      ) ?? actions.find((a) => a.type === 'chooseTriggerTargets');
    if (chooseTarget) {
      current = apply(current, chooseTarget);
      continue;
    }
    if (current.state.stack.length === 0) break;
    const pass = actions.find((a) => a.type === 'passPriority');
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

const SHOCK: InstantCard = parseCard({
  id: 'p34-shock',
  rarity: 'common',
  kind: 'instant',
  name: 'Shock',
  manaCost: mana({ R: 1 }),
  colors: ['R'],
  effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
  set: SET,
}) as InstantCard;

const BEAR = parseCard({
  id: 'p34-bear',
  rarity: 'common',
  kind: 'creature',
  name: 'Grizzly Bears',
  manaCost: mana({ generic: 1, G: 1 }),
  colors: ['G'],
  subtypes: ['Bear'],
  power: 2,
  toughness: 2,
  set: SET,
}) as CreatureCard;

describe('Pareto 34C kernel: trigger.entry ETB effect families', () => {
  it('entryOptionalCostAction: Forage exiles 3 GY cards to draw a card', () => {
    const sentries = parseCard({
      id: 'p34-sentries',
      rarity: 'common',
      kind: 'creature',
      name: 'Treetop Sentries',
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      subtypes: ['Squirrel', 'Archer'],
      power: 2,
      toughness: 4,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'entryOptionalCostAction',
              cost: { kind: 'forage' },
              outcome: { kind: 'draw', count: 1 },
            },
          ],
        },
      ],
      set: SET,
    }) as CreatureCard;

    let res = setupBoard({
      players: [
        {
          battlefield: [FOREST],
          hand: [sentries],
          graveyard: [ISLAND, MOUNTAIN, SWAMP],
          library: [PLAINS, ISLAND, ISLAND],
        },
        {},
      ],
    });
    res = castFromHandAndResolve(res, 0, 'Treetop Sentries');
    expect(res.state.players[0].graveyard.length).toBe(0);
    expect(res.state.exile.length).toBe(3);
    expect(res.state.players[0].hand.length).toBe(1);
  });

  it('entryCastFromGraveyardFree: exiles eligible GY instant and grants free cast this turn', () => {
    const dwellers = parseCard({
      id: 'p34-dwellers',
      rarity: 'rare',
      kind: 'creature',
      name: 'Goblin Dark-Dwellers',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      subtypes: ['Goblin'],
      power: 4,
      toughness: 4,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'entryCastFromGraveyardFree',
              cardTypes: ['instant', 'sorcery'],
              maxManaValue: 3,
              whoseGraveyard: 'your',
              exileInsteadOfGraveyard: true,
            },
          ],
        },
      ],
      set: SET,
    }) as CreatureCard;

    let res = setupBoard({
      players: [{ battlefield: [MOUNTAIN], hand: [dwellers], graveyard: [SHOCK] }, {}],
    });
    res = castFromHandAndResolve(res, 0, 'Goblin Dark-Dwellers');
    expect(res.state.players[0].graveyard.length).toBe(0);
    expect(res.state.exile.length).toBe(1);
    const exiledShock = lookupObject(res.state.objects, res.state.exile[0]!);
    expect(exiledShock?.exileCastPermission?.player).toBe(0);
  });

  it('entryRevealTopPickToHand: Atraxa picks one card per card type and bottoms the rest', () => {
    const atraxa = parseCard({
      id: 'p34-atraxa',
      rarity: 'mythic',
      kind: 'creature',
      name: 'Atraxa, Grand Unifier',
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      subtypes: ['Phyrexian', 'Angel'],
      power: 7,
      toughness: 7,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [{ kind: 'entryRevealTopPickToHand', count: 5, pickMode: 'onePerCardType' }],
        },
      ],
      set: SET,
    }) as CreatureCard;

    let res = setupBoard({
      players: [
        {
          battlefield: [FOREST],
          hand: [atraxa],
          library: [ISLAND, MOUNTAIN, BEAR, SHOCK, BEAR],
        },
        {},
      ],
    });
    res = castFromHandAndResolve(res, 0, 'Atraxa, Grand Unifier');
    // 1 land, 1 creature, 1 instant -> 3 cards in hand, 2 on bottom of library
    expect(res.state.players[0].hand.length).toBe(3);
    expect(res.state.players[0].library.length).toBe(2);
  });

  it('entryHandDisruptionAction: Vendilion Clique tucks nonland from opponent hand and draws 1', () => {
    const clique = parseCard({
      id: 'p34-clique',
      rarity: 'mythic',
      kind: 'creature',
      name: 'Vendilion Clique',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      subtypes: ['Faerie', 'Wizard'],
      power: 3,
      toughness: 1,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'entryHandDisruptionAction',
              mode: 'tuckNonlandAndDraw',
              target: { kind: 'targetPlayer' },
            },
          ],
        },
      ],
      set: SET,
    }) as CreatureCard;

    let res = setupBoard({
      players: [
        { battlefield: [ISLAND], hand: [clique] },
        { hand: [ISLAND, SHOCK], library: [PLAINS, MOUNTAIN] },
      ],
    });
    res = castFromHandAndResolve(res, 0, 'Vendilion Clique');
    // Opponent's Shock was tucked to bottom and they drew Plains (hand size stays 2, Shock no longer in hand)
    expect(res.state.players[1].hand.length).toBe(2);
    const oppHandNames = res.state.players[1].hand.map(
      (oid) => lookupObject(res.state.objects, oid)?.card.name,
    );
    expect(oppHandNames).not.toContain('Shock');
    expect(oppHandNames).toContain('Plains');
  });

  it('entryExileTopFreeCast: Etali exiles top until nonland for each player and grants free cast', () => {
    const etali = parseCard({
      id: 'p34-etali',
      rarity: 'rare',
      kind: 'creature',
      name: 'Etali, Primal Conqueror',
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      subtypes: ['Elder', 'Dinosaur'],
      power: 7,
      toughness: 7,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [{ kind: 'entryExileTopFreeCast', mode: 'eachPlayerExileUntilNonlandCastFree' }],
        },
      ],
      set: SET,
    }) as CreatureCard;

    let res = setupBoard({
      players: [
        { battlefield: [FOREST], hand: [etali], library: [ISLAND, BEAR, PLAINS] },
        { library: [MOUNTAIN, SHOCK, SWAMP] },
      ],
    });
    res = castFromHandAndResolve(res, 0, 'Etali, Primal Conqueror');
    // 2 lands + 2 nonlands exiled; both nonlands have free cast permission for player 0
    expect(res.state.exile.length).toBe(4);
    const castable = res.state.exile.filter(
      (oid) => lookupObject(res.state.objects, oid)?.exileCastPermission?.player === 0,
    );
    expect(castable.length).toBe(2);
  });

  it('entryBoardSweepOrMultiTargetAction: God-Eternal Rhonas doubles other creatures power', () => {
    const rhonas = parseCard({
      id: 'p34-rhonas',
      rarity: 'mythic',
      kind: 'creature',
      name: 'God-Eternal Rhonas',
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      subtypes: ['Zombie', 'God'],
      power: 5,
      toughness: 5,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'entryBoardSweepOrMultiTargetAction',
              mode: 'doubleOtherControlledPowerAndKeyword',
              keyword: 'vigilance',
            },
          ],
        },
      ],
      set: SET,
    }) as CreatureCard;

    let res = setupBoard({
      players: [{ battlefield: [FOREST, BEAR], hand: [rhonas] }, {}],
    });
    res = castFromHandAndResolve(res, 0, 'God-Eternal Rhonas');
    const bearOid = oidOf(res.state, 'Grizzly Bears');
    expect(powerOf(res.state, bearOid)).toBe(4);
  });

  it('entryZoneOrLibraryAction: Krang draws up to 4 cards in hand', () => {
    const krang = parseCard({
      id: 'p34-krang',
      rarity: 'rare',
      kind: 'creature',
      name: 'Krang, Master Mind',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      subtypes: ['Utrom', 'Warrior'],
      power: 5,
      toughness: 5,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [{ kind: 'entryZoneOrLibraryAction', mode: 'drawUpToHandSize', amount: 4 }],
        },
      ],
      set: SET,
    }) as CreatureCard;

    let res = setupBoard({
      players: [
        { battlefield: [ISLAND], hand: [krang, PLAINS], library: [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND] },
        {},
      ],
    });
    res = castFromHandAndResolve(res, 0, 'Krang, Master Mind');
    // Hand had 1 card (Plains) after casting Krang -> drew 3 to reach 4
    expect(res.state.players[0].hand.length).toBe(4);
  });

  it('entryAdversaryMultiPayAction: Primal Adversary pays extra mana for +1/+1 counters and animated lands', () => {
    const adversary = parseCard({
      id: 'p34-adversary',
      rarity: 'mythic',
      kind: 'creature',
      name: 'Primal Adversary',
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      subtypes: ['Wolf'],
      power: 4,
      toughness: 3,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'entryAdversaryMultiPayAction',
              mana: mana({ generic: 1, G: 1 }),
              mode: 'animateLands',
              power: 3,
              toughness: 3,
              subtype: 'Wolf',
            },
          ],
        },
      ],
      set: SET,
    }) as CreatureCard;

    let res = setupBoard({
      players: [{ battlefield: [FOREST, FOREST, FOREST], hand: [adversary] }, {}],
    });
    res = castFromHandAndResolve(res, 0, 'Primal Adversary');
    const advOid = oidOf(res.state, 'Primal Adversary');
    // 1 Forest paid cast, 2 Forests remained -> paid {1}{G} once -> 1 +1/+1 counter
    expect(counterCount(lookupObject(res.state.objects, advOid)!.counters, 'plusOnePlusOne')).toBe(1);
  });
});
