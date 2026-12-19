import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, safeParseCard, type Card } from '@mtg/dsl';
import {
  attachmentOf,
  copiableValuesOf,
  hasCardType,
  hasKeyword,
  hasSubtype,
  legalActions,
  lookupObject,
  pendingDecision,
  powerOf,
  reduce,
  scenario,
  serializeEvents,
  stateFingerprint,
  toughnessOf,
  validateAction,
  type Action,
  type GameState,
  type PlayerId,
  type ReduceResult,
} from '@mtg/kernel';
import { creature, FOREST, lands } from './cards';
import { handOidOf, oidOf } from './helpers';

const GIFT = parseCard({
  kind: 'creature',
  id: 'test-bestow-gift',
  name: 'Canopy Gift',
  set: { code: 'TST', collectorNumber: 1 },
  rarity: 'common',
  manaCost: { generic: 1, G: 1 },
  colors: ['G'],
  enchantment: true,
  subtypes: ['Dryad'],
  power: 1,
  toughness: 2,
  keywords: ['reach'],
  bestow: {
    manaCost: { generic: 3, G: 1 },
    modifications: [
      { kind: 'statBonus', power: 1, toughness: 2 },
      { kind: 'grantKeyword', keyword: 'reach' },
    ],
  },
});
const HOST = creature('Patient Host', 2, 3);
const OTHER = creature('Other Host', 4, 2);
const SHROUD = creature('Hidden Host', 3, 5, { keywordAbilities: [{ kind: 'shroud' }] });
const BOUNCE = parseCard({
  kind: 'instant',
  id: 'test-bestow-bounce',
  name: 'Return Guest',
  set: { code: 'TST', collectorNumber: 2 },
  rarity: 'common',
  manaCost: {},
  colors: [],
  effects: [{ kind: 'returnToHand', target: { kind: 'targetCreature' } }],
});
const WARD = parseCard({
  kind: 'instant',
  id: 'test-bestow-ward',
  name: 'Veiled Guest',
  set: { code: 'TST', collectorNumber: 4 },
  rarity: 'common',
  manaCost: {},
  colors: [],
  effects: [{ kind: 'grantKeywordUntilEndOfTurn', keyword: 'hexproof', target: { kind: 'targetCreature' } }],
});
const ANIMATOR = creature('Grove Shaper', 1, 1, {
  cost: {},
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      effects: [
        {
          kind: 'animateLandWhileSourceOnBattlefield',
          power: 4,
          toughness: 5,
          colors: ['G'],
          subtypes: ['Treefolk'],
          target: { kind: 'targetPermanent', filter: { subtypes: ['Forest'] } },
        },
      ],
    },
  ],
});
const AURA = parseCard({
  kind: 'enchantment',
  id: 'test-bestow-aura',
  name: 'Ordinary Gift',
  set: { code: 'TST', collectorNumber: 3 },
  rarity: 'common',
  manaCost: { G: 1 },
  colors: ['G'],
  subtypes: ['Aura'],
  aura: { enchant: 'creature', modifications: [{ kind: 'statBonus', power: 1, toughness: 2 }] },
});

function setup(player: PlayerId, mana = 5, card = GIFT): ReduceResult {
  return scenario({
    seed: 'bestow/rules/v1',
    active: player,
    battlefield: [
      { card: HOST, controller: player },
      { card: OTHER, controller: player === 0 ? 1 : 0 },
      { card: SHROUD, controller: player },
      ...lands(FOREST, mana).map((card) => ({ card, controller: player })),
    ],
    hands:
      player === 0
        ? [
            [card, BOUNCE],
            [BOUNCE, WARD],
          ]
        : [
            [BOUNCE, WARD],
            [card, BOUNCE],
          ],
  });
}

/** Record decision indexes and replay them through fresh legal decisions, not reducers' internals. */
function recording(start: ReduceResult) {
  let result = start;
  const choices: number[] = [];
  const frames: string[] = [];
  function choose(action: Action) {
    const options = legalActions(result.state);
    const index = options.findIndex((option) => JSON.stringify(option) === JSON.stringify(action));
    expect(index, `missing legal choice ${JSON.stringify(action)}`).toBeGreaterThanOrEqual(0);
    choices.push(index);
    const next = reduce(result.state, options[index]!);
    result = { state: next.state, events: [...result.events, ...next.events] };
    frames.push(stateFingerprint(result.state));
  }
  return {
    get state() {
      return result.state;
    },
    get events() {
      return result.events;
    },
    choose,
    cast(card: Card, player: PlayerId, target?: string, bestow = false) {
      const oid = handOidOf(result.state, player, card.name);
      const action = legalActions(result.state).find(
        (action) =>
          action.type === 'castSpell' &&
          action.oid === oid &&
          (action.castingCost === 'bestow') === bestow &&
          (target === undefined
            ? action.targets.length === 0
            : action.targets.some((t) => t?.kind === 'permanent' && t.oid === target)),
      );
      expect(action).toBeDefined();
      choose(action!);
      return oid;
    },
    resolve() {
      for (let i = 0; result.state.stack.length > 0 && i < 20; i += 1) {
        const decision = pendingDecision(result.state);
        if (decision?.kind === 'triggerTargets') choose(decision.options[0]!);
        else {
          expect(decision?.kind).toBe('priority');
          choose({ type: 'passPriority', player: decision!.player });
        }
      }
      expect(result.state.stack).toHaveLength(0);
    },
    replay() {
      let replayed = start;
      for (const [step, index] of choices.entries()) {
        const action = legalActions(replayed.state)[index];
        expect(action).toBeDefined();
        const next = reduce(replayed.state, action!);
        replayed = { state: next.state, events: [...replayed.events, ...next.events] };
        expect(stateFingerprint(replayed.state)).toBe(frames[step]);
      }
      expect(serializeEvents(replayed.events)).toBe(serializeEvents(result.events));
      expect(stateFingerprint(replayed.state)).toBe(stateFingerprint(result.state));
      return replayed;
    },
  };
}

function casts(state: GameState, name: string) {
  return legalActions(state).filter(
    (a): a is Extract<Action, { type: 'castSpell' }> =>
      a.type === 'castSpell' && lookupObject(state.objects, a.oid)?.card.name === name,
  );
}

describe.each([0, 1] as const)('Bestow from seat %i', (player) => {
  it('offers both modes with different payments, both legal hosts, and no target for the creature', () => {
    const start = setup(player);
    const actions = casts(start.state, GIFT.name);
    expect(actions.filter((a) => a.castingCost !== 'bestow').map((a) => a.targets)).toEqual([[]]);
    expect(actions.filter((a) => a.castingCost === 'bestow').map((a) => a.targets)).toEqual([
      [{ kind: 'permanent', oid: oidOf(start.state, HOST.name) }],
      [{ kind: 'permanent', oid: oidOf(start.state, OTHER.name) }],
    ]);
    const cheap = setup(player, 2);
    expect(casts(cheap.state, GIFT.name)).toHaveLength(1);
    expect(casts(cheap.state, GIFT.name)[0]?.targets).toEqual([]);
    const game = recording(start);
    const oid = game.cast(GIFT, player);
    expect(
      game.state.battlefield.filter(
        (id) =>
          lookupObject(game.state.objects, id)?.card.kind === 'land' &&
          lookupObject(game.state.objects, id)?.tapped,
      ),
    ).toHaveLength(2);
    game.resolve();
    expect(hasCardType(game.state, oid, 'creature')).toBe(true);
    expect(attachmentOf(game.state, oid)).toBeUndefined();
    expect(powerOf(game.state, oid)).toBe(1);
    expect(toughnessOf(game.state, oid)).toBe(2);
    expect(hasKeyword(game.state, oid, 'reach')).toBe(true);
    game.replay();
  });

  it.each([false, true])(
    'attaches to an opposing host=%s and becomes its creature when that host leaves',
    (opposing) => {
      const start = setup(player);
      const host = oidOf(start.state, opposing ? OTHER.name : HOST.name);
      const game = recording(start);
      const oid = game.cast(GIFT, player, host, true);
      expect(hasCardType(game.state, oid, 'creature')).toBe(false);
      expect(hasSubtype(game.state, oid, 'Aura')).toBe(true);
      expect(game.state.stack.at(-1)?.castingCost).toBe('bestow');
      expect(
        game.state.battlefield.filter((id) => lookupObject(game.state.objects, id)?.tapped),
      ).toHaveLength(4);
      game.resolve();
      expect(attachmentOf(game.state, oid)).toBe(host);
      expect(hasCardType(game.state, oid, 'creature')).toBe(false);
      expect(powerOf(game.state, host)).toBe(opposing ? 5 : 3);
      expect(toughnessOf(game.state, host)).toBe(opposing ? 4 : 5);
      expect(hasKeyword(game.state, host, 'reach')).toBe(true);
      expect(copiableValuesOf(game.state, oid)).toEqual(GIFT);
      const incarnation = lookupObject(game.state.objects, oid)?.incarnation;
      game.cast(BOUNCE, player, host);
      game.resolve();
      expect(lookupObject(game.state.objects, oid)?.zone).toBe('battlefield');
      expect(lookupObject(game.state.objects, oid)?.incarnation).toBe(incarnation);
      expect(hasCardType(game.state, oid, 'creature')).toBe(true);
      expect(hasSubtype(game.state, oid, 'Dryad')).toBe(true);
      expect(hasSubtype(game.state, oid, 'Aura')).toBe(false);
      expect(attachmentOf(game.state, oid)).toBeUndefined();
      expect(powerOf(game.state, host)).toBe(opposing ? 4 : 2);
      expect(hasKeyword(game.state, host, 'reach')).toBe(false);
      expect(game.state.continuous.filter((e) => e.sourceOid === oid)).toEqual([]);
      game.replay();
    },
  );

  it.each([GIFT, AURA])('rechecks the target before resolving $name and replays the outcome', (card) => {
    const start = setup(player, 5, card);
    const game = recording(start);
    const host = oidOf(start.state, HOST.name);
    const oid = game.cast(card, player, host, card === GIFT);
    game.cast(BOUNCE, player, host);
    game.resolve();
    expect(lookupObject(game.state.objects, oid)?.zone).toBe(card === GIFT ? 'battlefield' : 'graveyard');
    expect(game.events.filter((e) => e.type === 'spellFizzled' && e.oid === oid)).toHaveLength(
      card === GIFT ? 0 : 1,
    );
    if (card === GIFT) expect(hasCardType(game.state, oid, 'creature')).toBe(true);
    game.replay();
  });

  it('resolves as a creature when the opposing target gains hexproof without leaving', () => {
    const start = setup(player);
    const game = recording(start);
    const host = oidOf(start.state, OTHER.name);
    const oid = game.cast(GIFT, player, host, true);
    game.choose({ type: 'passPriority', player });
    game.cast(WARD, player === 0 ? 1 : 0, host);
    game.resolve();
    expect(lookupObject(game.state.objects, host)?.zone).toBe('battlefield');
    expect(hasCardType(game.state, oid, 'creature')).toBe(true);
    expect(attachmentOf(game.state, oid)).toBeUndefined();
    expect(powerOf(game.state, host)).toBe(4);
    game.replay();
  });

  it('detaches from a surviving land when its animation ends and replays the transition', () => {
    const initial = scenario({
      seed: 'bestow/animated-host/v1',
      active: player,
      battlefield: lands(FOREST, 5).map((card) => ({ card, controller: player })),
      hands: player === 0 ? [[GIFT, ANIMATOR, BOUNCE], []] : [[], [GIFT, ANIMATOR, BOUNCE]],
    });
    const game = recording(initial);
    const source = game.cast(ANIMATOR, player);
    game.resolve();
    const host = game.state.battlefield.find(
      (oid) => hasCardType(game.state, oid, 'land') && hasCardType(game.state, oid, 'creature'),
    )!;
    expect(host).toBeDefined();
    const oid = game.cast(GIFT, player, host, true);
    game.resolve();
    expect(powerOf(game.state, host)).toBe(5);
    expect(toughnessOf(game.state, host)).toBe(7);
    const incarnation = lookupObject(game.state.objects, oid)?.incarnation;
    game.cast(BOUNCE, player, source);
    game.resolve();
    expect(lookupObject(game.state.objects, host)?.zone).toBe('battlefield');
    expect(hasCardType(game.state, host, 'creature')).toBe(false);
    expect(hasCardType(game.state, oid, 'creature')).toBe(true);
    expect(lookupObject(game.state.objects, oid)?.incarnation).toBe(incarnation);
    expect(attachmentOf(game.state, oid)).toBeUndefined();
    expect(hasKeyword(game.state, host, 'reach')).toBe(false);
    game.replay();
  });

  it('refuses Bestow without a legal target and rejects an unprinted alternate cost', () => {
    const start = setup(player);
    const oid = handOidOf(start.state, player, GIFT.name);
    const base = { type: 'castSpell' as const, player, oid, castingCost: 'bestow' as const };
    for (const targets of [[], [{ kind: 'permanent' as const, oid: oidOf(start.state, SHROUD.name) }]]) {
      const action = { ...base, targets };
      expect(validateAction(start.state, action)).not.toBeNull();
      const before = stateFingerprint(start.state);
      expect(() => reduce(start.state, action)).toThrow();
      expect(stateFingerprint(start.state)).toBe(before);
    }
    expect(
      validateAction(start.state, { ...base, oid: handOidOf(start.state, player, BOUNCE.name), targets: [] }),
    ).not.toBeNull();
  });

  it.each([false, true])('uses flash=%s for both casting modes on the opponent turn', (flash) => {
    const card = flash ? parseCard({ ...GIFT, keywordAbilities: [{ kind: 'flash' }] }) : GIFT;
    const start = setup(player, 5, card);
    const game = recording({
      ...start,
      state: { ...start.state, turn: { ...start.state.turn, active: player === 0 ? 1 : 0 } },
    });
    const options = casts(game.state, card.name);
    expect(options.some((a) => a.castingCost === 'bestow')).toBe(flash);
    expect(options.some((a) => a.castingCost !== 'bestow')).toBe(flash);
    if (flash) {
      expect(renderOracleText(card)).toMatch(/^Flash\nBestow /);
      expect(
        renderOracleText(parseCard({ ...card, keywordLineGroups: [[{ kind: 'flash' }], ['reach']] })),
      ).toBe(renderOracleText(card));
      game.cast(card, player, oidOf(game.state, HOST.name), true);
      game.resolve();
      game.replay();
    }
  });

  it.each(['creature', 'enchantment'] as const)(
    'checks %s-only flash permission against the selected spell type',
    (type) => {
      const permission = parseCard({
        kind: 'enchantment',
        id: 'test-bestow-flash-permission',
        name: 'Guest Permission',
        set: { code: 'TST', collectorNumber: 5 },
        rarity: 'rare',
        manaCost: {},
        abilities: [
          {
            kind: 'staticPlayerRule',
            players: 'controller',
            rule: 'castSpellsAsThoughFlash',
            spellFilter: { cardTypes: [type] },
          },
        ],
      });
      const opponent = player === 0 ? 1 : 0;
      const game = recording(
        scenario({
          active: opponent,
          battlefield: [
            { card: HOST, controller: player },
            { card: permission, controller: player },
            ...lands(FOREST, 5).map((card) => ({ card, controller: player })),
          ],
          hands: player === 0 ? [[GIFT], []] : [[], [GIFT]],
        }),
      );
      game.choose({ type: 'passPriority', player: opponent });
      const options = casts(game.state, GIFT.name);
      expect(options.some((a) => a.castingCost !== 'bestow')).toBe(true);
      expect(options.some((a) => a.castingCost === 'bestow')).toBe(type === 'enchantment');
      game.cast(
        GIFT,
        player,
        type === 'enchantment' ? oidOf(game.state, HOST.name) : undefined,
        type === 'enchantment',
      );
      game.resolve();
      game.replay();
    },
  );

  it('grants several flat keywords and removes all of them on detachment', () => {
    if (GIFT.kind !== 'creature') throw new Error('fixture');
    const card = parseCard({
      ...GIFT,
      bestow: {
        ...GIFT.bestow,
        modifications: [
          { kind: 'statBonus', power: 1, toughness: 2 },
          ...(['reach', 'vigilance', 'trample', 'deathtouch'] as const).map((keyword) => ({
            kind: 'grantKeyword',
            keyword,
          })),
        ],
      },
    });
    const game = recording(setup(player, 5, card));
    const host = oidOf(game.state, HOST.name);
    game.cast(card, player, host, true);
    game.resolve();
    for (const keyword of ['reach', 'vigilance', 'trample', 'deathtouch'] as const)
      expect(hasKeyword(game.state, host, keyword)).toBe(true);
    game.cast(BOUNCE, player, host);
    game.resolve();
    for (const keyword of ['reach', 'vigilance', 'trample', 'deathtouch'] as const)
      expect(hasKeyword(game.state, host, keyword)).toBe(false);
    game.replay();
  });
});

it('renders the bounded contract and explicitly rejects unsupported Bestow clauses', () => {
  expect(renderOracleText(GIFT)).toContain('Bestow {3}{G}');
  expect(renderOracleText(GIFT)).toContain('Enchanted creature gets +1/+2 and has reach.');
  if (GIFT.kind !== 'creature') throw new Error('fixture');
  for (const modifications of [
    [{ kind: 'gainControl' }],
    [{ kind: 'statBonusPer', power: 1, toughness: 1, count: { kind: 'landsYouControl' } }],
  ]) {
    expect(safeParseCard({ ...GIFT, bestow: { ...GIFT.bestow, modifications } }).ok).toBe(false);
  }
  expect(
    safeParseCard({
      ...GIFT,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
        },
      ],
    }).ok,
  ).toBe(false);
});
