import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import {
  beginTrace,
  getObject,
  legalActions,
  moveObject,
  pendingDecision,
  reduce,
  scenario,
  validateAction,
  type Action,
  type GameState,
  type ObjectId,
} from '@mtg/kernel';
import { creature, ISLAND, MOUNTAIN, lands, instant } from './cards';

const CARD = parseCard({
  kind: 'instant',
  id: 'tst-cycling-study',
  name: 'Cycling Study',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 1 },
  colors: ['U'],
  manaCost: { U: 1 },
  effects: [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }],
  abilities: [
    {
      kind: 'activated',
      activationZone: 'hand',
      cost: { mana: { generic: 1, U: 1 }, discardSelf: true },
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    },
  ],
});
const OTHER = creature('Cycling Neighbor', 2, 3);
const HOLD = instant('Cycling Response', [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }], {});
type Activation = Extract<Action, { type: 'activateAbility' }>;
function action(state: GameState, oid: ObjectId): Activation {
  const found = legalActions(state).find(
    (a): a is Activation => a.type === 'activateAbility' && a.oid === oid,
  );
  if (found === undefined) throw new Error('cycling was not offered');
  return found;
}
function resolve(state: GameState): GameState {
  let next = state;
  for (let guard = 0; guard < 8 && next.stack.length > 0; guard++) {
    const decision = pendingDecision(next);
    if (decision?.kind !== 'priority') throw new Error('expected priority');
    next = reduce(next, { type: 'passPriority', player: decision.player }).state;
  }
  expect(next.stack).toHaveLength(0);
  return next;
}
function opened() {
  return scenario({
    hands: [[CARD, OTHER, HOLD], [CARD]],
    libraries: [[OTHER], [OTHER]],
    graveyards: [[CARD], []],
    battlefield: lands(ISLAND, 2).map((card) => ({ card, controller: 0 as const })),
  }).state;
}

describe('cycling payment and resolution', () => {
  it.each(['instant', 'sorcery'] as const)(
    'runs a nonbattlefield activation from a %s without a cycling exception',
    (kind) => {
      const card = parseCard({
        ...CARD,
        kind,
        abilities: [
          {
            kind: 'activated',
            activationZone: 'graveyard',
            cost: { mana: { U: 1 }, exileSelf: true },
            effects: [{ kind: 'drawCards', count: 2, target: { kind: 'noTarget' } }],
          },
        ],
      });
      const state = scenario({
        hands: [[card], []],
        graveyards: [[card], [card]],
        libraries: [[OTHER, OTHER, OTHER], [OTHER]],
        battlefield: [{ card: ISLAND, controller: 0 }],
      }).state;
      const oid = state.players[0].graveyard[0]!;
      const activation = action(state, oid);
      for (const wrong of [state.players[0].hand[0]!, state.players[1].graveyard[0]!])
        expect(validateAction(state, { ...activation, oid: wrong })).toBe('source is not in your graveyard');
      const paid = reduce(state, activation).state;
      expect(getObject(paid, oid).zone).toBe('exile');
      expect(paid.players[0].hand).toHaveLength(1);
      const resolved = resolve(paid);
      expect(resolved.players[0].hand).toHaveLength(3);
      expect(resolved.players[0].library).toHaveLength(1);
      expect(resolved.players[0].life).toBe(state.players[0].life);
    },
  );

  it('discards the source, not a hand choice, pays mana now and draws only on resolution', () => {
    const state = opened(),
      oid = state.players[0].hand[0]!;
    const activation = action(state, oid);
    expect(activation.discards).toBeUndefined();
    const paid = reduce(state, activation);
    expect(getObject(paid.state, oid).zone).toBe('graveyard');
    expect(paid.state.players[0].hand).toEqual(state.players[0].hand.slice(1));
    expect(paid.state.players[0].library).toHaveLength(1);
    expect(paid.state.stack).toHaveLength(1);
    expect(paid.state.battlefield.every((id) => getObject(paid.state, id).tapped)).toBe(true);
    expect(paid.events).toContainEqual(
      expect.objectContaining({ type: 'cardsDiscarded', player: 0, oids: [oid] }),
    );
    const resolved = resolve(paid.state);
    expect(resolved.players[0].library).toHaveLength(0);
    expect(resolved.players[0].hand).toHaveLength(3);
    expect(resolved.players[0].life).toBe(state.players[0].life);
  });

  it('allows normal casting instead, opponent-turn cycling and cycling over a spell', () => {
    const state = opened(),
      oid = state.players[0].hand[0]!;
    const cast = legalActions(state).find((a) => a.type === 'castSpell' && a.oid === oid);
    if (!cast) throw new Error('normal cast lost');
    const resolved = resolve(reduce(state, cast).state);
    expect(resolved.players[0].life).toBe(state.players[0].life + 3);
    const responding = reduce(state, {
      type: 'castSpell',
      player: 0,
      oid: state.players[0].hand[2]!,
      targets: [null],
    }).state;
    expect(validateAction(responding, action(responding, oid))).toBeNull();
    const theirTurn = { ...state, turn: { ...state.turn, active: 1 as const, priority: 0 as const } };
    expect(validateAction(theirTurn, action(theirTurn, oid))).toBeNull();
  });

  it('refuses wrong-owner and wrong-zone sources, insufficient mana and substituted discard choices', () => {
    const state = opened(),
      oid = state.players[0].hand[0]!,
      activation = action(state, oid);
    for (const wrong of [state.players[1].hand[0]!, state.players[0].graveyard[0]!])
      expect(validateAction(state, { ...activation, oid: wrong })).toBe('source is not in your hand');
    const poor = scenario({ hands: [[CARD], []], battlefield: [{ card: ISLAND, controller: 0 }] }).state;
    expect(legalActions(poor).some((a) => a.type === 'activateAbility')).toBe(false);
    const wrongColors = scenario({
      hands: [[CARD], []],
      battlefield: lands(MOUNTAIN, 2).map((card) => ({ card, controller: 0 as const })),
    }).state;
    expect(legalActions(wrongColors).some((a) => a.type === 'activateAbility')).toBe(false);
    expect(validateAction(state, { ...activation, discards: [state.players[0].hand[1]!] })).not.toBeNull();
    const battlefield = scenario({ battlefield: [{ card: CARD, controller: 0 }] }).state;
    expect(validateAction(battlefield, { ...activation, oid: battlefield.battlefield[0]! })).toBe(
      'source is not in your hand',
    );
  });

  it('keeps the draw after a graveyard replacement and fires ordinary discard triggers', () => {
    const replacement = parseCard({
      kind: 'enchantment',
      id: 'tst-cycling-replacement',
      name: 'Cycling Replacement',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 2 },
      colors: [],
      manaCost: {},
      abilities: [
        { kind: 'staticPlayerRule', players: 'eachPlayer', rule: 'cardsOrTokensToGraveyardAreExiled' },
      ],
    });
    const watcher = parseCard({
      kind: 'enchantment',
      id: 'tst-discard-watcher',
      name: 'Discard Watcher',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 3 },
      colors: [],
      manaCost: {},
      abilities: [
        {
          kind: 'triggered',
          condition: 'opponentDiscardsCard',
          effects: [{ kind: 'loseLife', amount: 2, target: { kind: 'triggeringPlayer' } }],
        },
      ],
    });
    const state = scenario({
      hands: [[CARD, OTHER], []],
      libraries: [[OTHER], [OTHER]],
      battlefield: [
        { card: replacement, controller: 0 },
        { card: watcher, controller: 1 },
        ...lands(ISLAND, 2).map((card) => ({ card, controller: 0 as const })),
      ],
    }).state;
    const oid = state.players[0].hand[0]!;
    const paid = reduce(state, action(state, oid)).state;
    expect(getObject(paid, oid).zone).toBe('exile');
    expect(paid.stack).toHaveLength(2);
    const resolved = resolve(paid);
    expect(resolved.players[0].life).toBe(state.players[0].life - 2);
    expect(resolved.players[1].life).toBe(state.players[1].life);
    expect(resolved.players[0].hand).toHaveLength(2);
    expect(resolved.players[0].library).toHaveLength(0);
  });

  it('pays the source even for zero mana and does not offer cycling from the battlefield', () => {
    const zero = creature('Free Cycling Body', 2, 3, {
      abilities: [
        {
          kind: 'activated',
          activationZone: 'hand',
          cost: { mana: {}, discardSelf: true },
          effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
        },
      ],
    });
    const state = scenario({ hands: [[zero], []], libraries: [[OTHER], [OTHER]] }).state;
    const oid = state.players[0].hand[0]!;
    const resolved = resolve(reduce(state, action(state, oid)).state);
    expect(getObject(resolved, oid).zone).toBe('graveyard');
    expect(resolved.players[0].hand).toHaveLength(1);
    expect(resolved.players[0].library).toHaveLength(0);
    const onBoard = scenario({ battlefield: [{ card: zero, controller: 0 }] }).state;
    expect(legalActions(onBoard).some((a) => a.type === 'activateAbility')).toBe(false);
  });

  it.each(['hand', 'graveyard'] as const)('obeys a retained-name activation prohibition in %s', (zone) => {
    const lock = parseCard({
      kind: 'artifact',
      id: 'tst-cycling-lock',
      name: 'Named Activation Lock',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 4 },
      colors: [],
      manaCost: {},
      entryReplacement: { kind: 'chooseCardName' },
      abilities: [{ kind: 'staticActivationRule', rule: 'chosenNameNonManaAbilitiesCantActivate' }],
    });
    const card =
      zone === 'hand'
        ? CARD
        : creature(CARD.name, 2, 3, {
            abilities: [
              {
                kind: 'activated',
                activationZone: 'graveyard',
                cost: { mana: { U: 1 }, exileSelf: true },
                effects: [{ kind: 'drawCards', count: 2, target: { kind: 'noTarget' } }],
              },
            ],
          });
    const inHand = scenario({
      hands: [[card, lock], []],
      battlefield: lands(ISLAND, 2).map((card) => ({ card, controller: 0 as const })),
    }).state;
    const oid = inHand.players[0].hand[0]!,
      lockId = inHand.players[0].hand[1]!;
    const state = zone === 'graveyard' ? moveObject(beginTrace(inHand), oid, 'graveyard').state : inHand;
    const activation = action(state, oid);
    const pending = moveObject(beginTrace(state), lockId, 'battlefield').state;
    const locked = reduce(pending, { type: 'chooseCardName', player: 0, name: CARD.name }).state;
    expect(legalActions(locked).some((a) => a.type === 'activateAbility' && a.oid === oid)).toBe(false);
    expect(validateAction(locked, activation)).not.toBeNull();
    const unlocked = moveObject(beginTrace(locked), lockId, 'graveyard').state;
    expect(validateAction(unlocked, activation)).toBeNull();
  });
});
