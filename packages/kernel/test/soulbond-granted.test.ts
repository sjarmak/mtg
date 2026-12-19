/**
 * Abilities a soulbond pair grants to both of its creatures (CR 702.95, CR 613.1f), from the
 * rules text of the three grant shapes rather than from any card's implementation.
 *
 * Granted activated ability: "each of those creatures has \"{R}: This creature gets +1/+0 until
 * end of turn.\"" Granted blink: "...has \"{1}{U}: Exile this creature, then return it to the
 * battlefield under your control.\"" Granted trigger: "...has \"Whenever this creature deals
 * damage to an opponent, draw a card.\""
 */
import { describe, expect, it } from 'vitest';
import { soulbondAbilities, type AbilityInput, type Card } from '@mtg/dsl';
import {
  abilitiesOf,
  legalActions,
  lookupObject,
  partnerOf,
  playerOf,
  powerOf,
  reduce,
  reduceAll,
  scenario,
  withObjects,
  type Action,
  type GameState,
  type ObjectId,
} from '@mtg/kernel';
import { creature, ISLAND, MOUNTAIN } from './cards';
import { oidOf, playCombat } from './helpers';

function grant(ability: unknown): AbilityInput {
  return {
    kind: 'static',
    scope: 'pairedCreatures',
    subtype: null,
    printedSubjectReference: 'thisCreature',
    modification: { kind: 'grantActivatedAbility', ability },
  } as unknown as AbilityInput;
}

function grantTrigger(ability: unknown): AbilityInput {
  return {
    kind: 'static',
    scope: 'pairedCreatures',
    subtype: null,
    printedSubjectReference: 'thisCreature',
    modification: { kind: 'grantTriggeredAbility', ability },
  } as unknown as AbilityInput;
}

function bonder(name: string, paired: AbilityInput): Card {
  return creature(name, 2, 2, { abilities: [...soulbondAbilities(), paired] });
}

/** Both creatures on the battlefield, ready to act, with the pair records written the way pairing writes them. */
function pairedBoard(
  source: Card,
  friend: Card,
  extra: readonly Card[] = [],
  opts: {
    readonly paired?: boolean;
    readonly step?: 'declareAttackers';
    readonly library?: readonly Card[];
  } = {},
): { state: GameState; source: ObjectId; friend: ObjectId } {
  const start = scenario({
    battlefield: [
      { card: source, controller: 0, summoningSick: false },
      { card: friend, controller: 0, summoningSick: false },
      ...extra.map((card) => ({ card, controller: 0 as const })),
    ],
    libraries: [[...(opts.library ?? [])], []],
    ...(opts.step === undefined ? {} : { step: opts.step }),
  }).state;
  const a = oidOf(start, source.name);
  const b = oidOf(start, friend.name);
  if (opts.paired === false) return { state: start, source: a, friend: b };
  return {
    state: {
      ...start,
      objects: withObjects(start.objects, {
        [a]: { ...lookupObject(start.objects, a)!, pair: { with: b, controller: 0 } },
        [b]: { ...lookupObject(start.objects, b)!, pair: { with: a, controller: 0 } },
      }),
    },
    source: a,
    friend: b,
  };
}

function activations(
  state: GameState,
  oid: ObjectId,
): readonly Extract<Action, { type: 'activateAbility' }>[] {
  return legalActions(state).filter(
    (action): action is Extract<Action, { type: 'activateAbility' }> =>
      action.type === 'activateAbility' && action.oid === oid,
  );
}

function resolveStack(state: GameState): GameState {
  return reduceAll(state, [
    { type: 'passPriority', player: 0 },
    { type: 'passPriority', player: 1 },
  ]).state;
}

describe('a granted activated ability', () => {
  const PUMP = grant({
    kind: 'activated',
    cost: { mana: { R: 1 }, tapSelf: false },
    effects: [{ kind: 'pumpUntilEndOfTurn', power: 1, toughness: 0, target: { kind: 'selfCreature' } }],
  });
  const STONE = bonder('Test Stone', PUMP);
  const FRIEND = creature('Test Mate', 3, 3);

  it('is offered on each paired creature, and only while they are paired', () => {
    const paired = pairedBoard(STONE, FRIEND, [MOUNTAIN]);
    expect(activations(paired.state, paired.source)).toHaveLength(1);
    expect(activations(paired.state, paired.friend)).toHaveLength(1);
    const apart = pairedBoard(STONE, FRIEND, [MOUNTAIN], { paired: false });
    expect(activations(apart.state, apart.source)).toHaveLength(0);
    expect(activations(apart.state, apart.friend)).toHaveLength(0);
  });

  it('acts on the creature that activated it and not on its partner', () => {
    const { state, source, friend } = pairedBoard(STONE, FRIEND, [MOUNTAIN]);
    const [action] = activations(state, friend);
    const resolved = resolveStack(reduce(state, action!).state);
    expect(powerOf(resolved, friend)).toBe(4);
    expect(powerOf(resolved, source)).toBe(2);
  });

  it('is not on the card itself: the grant is live state, gone with the pair', () => {
    const { state, friend } = pairedBoard(STONE, FRIEND, [MOUNTAIN]);
    expect(abilitiesOf(state, friend).some((ability) => ability.kind === 'activated')).toBe(true);
    expect(FRIEND.abilities.some((ability) => ability.kind === 'activated')).toBe(false);
  });
});

describe('a granted blink (exile this creature, then return it under your control)', () => {
  const BLINK = grant({
    kind: 'activated',
    cost: { mana: { generic: 1, U: 1 }, tapSelf: false },
    effects: [{ kind: 'blinkPermanent', target: { kind: 'selfCreature' } }],
  });
  const NAV = bonder('Test Navigator', BLINK);
  const FRIEND = creature('Test Blinker', 3, 3);

  it('returns the partner as a new, unpaired object, and the source loses the grant (CR 400.7, CR 702.95e)', () => {
    const { state, source, friend } = pairedBoard(NAV, FRIEND, [ISLAND, ISLAND]);
    const before = lookupObject(state.objects, friend)!;
    const [action] = activations(state, friend);
    const resolved = resolveStack(reduce(state, action!).state);
    const after = lookupObject(resolved.objects, friend)!;
    expect(after.zone).toBe('battlefield');
    expect((after.incarnation ?? 0) > (before.incarnation ?? 0)).toBe(true);
    expect(after.summoningSick).toBe(true);
    expect(partnerOf(resolved, friend)).toBeUndefined();
    expect(partnerOf(resolved, source)).toBeUndefined();
    expect(abilitiesOf(resolved, source).some((ability) => ability.kind === 'activated')).toBe(false);
    expect(activations(resolved, friend)).toHaveLength(0);
  });

  it('blinks the source itself as well, and it returns under its controller', () => {
    const { state, source } = pairedBoard(NAV, FRIEND, [ISLAND, ISLAND]);
    const [action] = activations(state, source);
    const resolved = resolveStack(reduce(state, action!).state);
    const after = lookupObject(resolved.objects, source)!;
    expect(after.zone).toBe('battlefield');
    expect(after.controller).toBe(0);
    expect(partnerOf(resolved, source)).toBeUndefined();
  });

  it('does not return a token, which ceases to exist in exile (CR 111.7)', () => {
    const start = scenario({
      battlefield: [
        { card: NAV, controller: 0, summoningSick: false },
        { card: FRIEND, controller: 0, summoningSick: false, token: true },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
      ],
    }).state;
    const a = oidOf(start, NAV.name);
    const b = oidOf(start, FRIEND.name);
    const paired: GameState = {
      ...start,
      objects: withObjects(start.objects, {
        [a]: { ...lookupObject(start.objects, a)!, pair: { with: b, controller: 0 } },
        [b]: { ...lookupObject(start.objects, b)!, pair: { with: a, controller: 0 } },
      }),
    };
    const [action] = activations(paired, b);
    const resolved = resolveStack(reduce(paired, action!).state);
    expect(lookupObject(resolved.objects, b)?.zone).not.toBe('battlefield');
  });
});

describe('a granted trigger on damage to an opponent', () => {
  const DRAW = grantTrigger({
    kind: 'triggered',
    condition: 'selfDealsCombatDamageToPlayer',
    includesNoncombatDamage: true,
    triggeringPlayerIsOpponent: true,
    effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
  });
  const LOOK = bonder('Test Lookout', DRAW);
  const FRIEND = creature('Test Scout', 3, 3);
  const library = [MOUNTAIN, MOUNTAIN, MOUNTAIN];

  it('draws a card when only the partner connects in combat', () => {
    const { state, friend } = pairedBoard(LOOK, FRIEND, [], { step: 'declareAttackers', library });
    const done = playCombat({ state, events: [] }, { attackers: [friend] });
    expect(done.state.players[1].life).toBe(17);
    expect(playerOf(done.state, 0).hand).toHaveLength(1);
  });

  it('draws nothing for a creature that is not paired', () => {
    const { state, friend } = pairedBoard(LOOK, FRIEND, [], {
      paired: false,
      step: 'declareAttackers',
      library,
    });
    const done = playCombat({ state, events: [] }, { attackers: [friend] });
    expect(done.state.players[1].life).toBe(17);
    expect(playerOf(done.state, 0).hand).toHaveLength(0);
  });

  it('draws once per paired creature that connects', () => {
    const { state, source, friend } = pairedBoard(LOOK, FRIEND, [], { step: 'declareAttackers', library });
    const done = playCombat({ state, events: [] }, { attackers: [source, friend] });
    expect(playerOf(done.state, 0).hand).toHaveLength(2);
  });

  it('reads damage from a non-combat source, but only damage to an opponent', () => {
    const PING = creature('Test Pinger', 1, 1, {
      abilities: [
        {
          kind: 'activated',
          cost: { mana: {}, tapSelf: true },
          effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
        },
      ],
    });
    const run = (player: 0 | 1): number => {
      const { state, friend } = pairedBoard(LOOK, PING, [], { library });
      const [action] = activations(state, friend).filter((candidate) =>
        candidate.targets.some((target) => target?.kind === 'player' && target.player === player),
      );
      const aimed: Action = {
        ...action!,
        targets: [{ kind: 'player', player }],
      };
      // The ping resolves first; the trigger it causes goes on the stack and resolves second.
      const resolved = resolveStack(resolveStack(reduce(state, aimed).state));
      return playerOf(resolved, 0).hand.length;
    };
    expect(run(1)).toBe(1);
    expect(run(0)).toBe(0);
  });
});
