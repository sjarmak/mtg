/**
 * Edicts that read the creature they took, and exile or shrink of every creature
 * sharing a target's name. Each card below is written out by hand from its pinned
 * Oracle text; the expectations are derived from the Comprehensive Rules, not
 * from what the kernel returns.
 *
 *   Tribute to Hunger {2}{B}  Target opponent sacrifices a creature of their choice.
 *     You gain life equal to that creature's toughness.
 *     Ruling 2024-11-08: use the sacrificed creature's toughness as it last
 *     existed on the battlefield (CR 608.2h).
 *   Devour Flesh {1}{B}  Target player sacrifices a creature of their choice, then
 *     gains life equal to that creature's toughness.
 *   Twisted Justice {4}{U}{B}  Target player sacrifices a creature of their choice.
 *     You draw cards equal to that creature's power.
 *   Sever the Bloodline {3}{B}  Exile target creature and all other creatures with
 *     the same name as that creature.
 *     Rulings: only one target, so the others are exiled even through hexproof;
 *     an illegal target means the spell doesn't resolve and nothing is exiled
 *     (CR 608.2b); an object with no name has the same name as nothing (CR 201.2a).
 *   Bile Blight {B}{B}  Target creature and all other creatures with the same name
 *     as that creature get -3/-3 until end of turn.
 */
import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, type Card, type CardInput } from '@mtg/dsl';
import {
  beginTrace,
  eventsOfType,
  lookupObject,
  moveObject,
  pendingDecision,
  scenario,
  toughnessOf,
  type ObjectId,
  type ReduceResult,
  type Target,
} from '@mtg/kernel';
import { artifact, creature, FOREST, ISLAND, lands, MOUNTAIN, SWAMP } from './cards';
import { onlyObject, pump, withContinuous } from './continuous-helpers';
import { apply, damageOn, handOidOf, oidOf, oidsOf } from './helpers';

const TOUGHNESS = { kind: 'sacrificedPermanentToughnessThisResolution' } as const;
const POWER = { kind: 'sacrificedPermanentPowerThisResolution' } as const;
const NONE = { kind: 'noTarget' } as const;
const SCOPE = 'targetAndCreaturesSharingName';

function spell(
  kind: 'instant' | 'sorcery',
  name: string,
  cost: object,
  colors: string[],
  effects: object[],
): Card {
  return parseCard({
    kind,
    id: `tst-${name.toLowerCase().replaceAll(' ', '-')}`,
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    colors,
    manaCost: cost,
    effects,
  } as unknown as CardInput);
}

const TRIBUTE = spell(
  'instant',
  'Tribute to Hunger',
  { generic: 2, B: 1 },
  ['B'],
  [
    { kind: 'sacrificePermanent', target: { kind: 'targetOpponent' } },
    { kind: 'gainLife', amount: TOUGHNESS, target: NONE },
  ],
);
const DEVOUR = spell(
  'instant',
  'Devour Flesh',
  { generic: 1, B: 1 },
  ['B'],
  [
    { kind: 'sacrificePermanent', target: { kind: 'targetPlayer' } },
    { kind: 'gainLife', amount: TOUGHNESS, target: { kind: 'thatPlayer' } },
  ],
);
const JUSTICE = spell(
  'sorcery',
  'Twisted Justice',
  { generic: 4, U: 1, B: 1 },
  ['U', 'B'],
  [
    { kind: 'sacrificePermanent', target: { kind: 'targetPlayer' } },
    { kind: 'drawCards', count: POWER, target: NONE },
  ],
);
const SEVER = spell(
  'sorcery',
  'Sever the Bloodline',
  { generic: 3, B: 1 },
  ['B'],
  [{ kind: 'exileTarget', target: { kind: 'targetCreature' }, scope: SCOPE }],
);
const BLIGHT = spell(
  'instant',
  'Bile Blight',
  { B: 2 },
  ['B'],
  [
    {
      kind: 'pumpUntilEndOfTurn',
      power: -3,
      toughness: -3,
      target: { kind: 'targetCreature' },
      scope: SCOPE,
    },
  ],
);

const HOMING = spell(
  'instant',
  'Homing Lightning',
  { generic: 2, R: 2 },
  ['R'],
  [{ kind: 'dealDamage', amount: 4, target: { kind: 'targetCreature' }, scope: SCOPE }],
);
const PULSE = spell(
  'sorcery',
  'Maelstrom Pulse',
  { generic: 1, B: 1, G: 1 },
  ['B', 'G'],
  [
    {
      kind: 'destroyPermanent',
      target: { kind: 'targetPermanent', filter: { excludeCardTypes: ['land'] } },
      scope: 'targetAndPermanentsSharingName',
    },
  ],
);
const HEAL = spell(
  'instant',
  'Heal the Scars',
  { generic: 3, G: 1 },
  ['G'],
  [
    { kind: 'regeneratePermanent', target: { kind: 'targetCreature' } },
    { kind: 'gainLife', amount: { kind: 'thatCreatureToughness' }, target: NONE },
  ],
);
const GRISLY = spell(
  'instant',
  'Grisly Spectacle',
  { generic: 2, B: 2 },
  ['B'],
  [
    {
      kind: 'destroyPermanent',
      target: {
        kind: 'targetPermanent',
        filter: { cardTypes: ['creature'], excludeCardTypes: ['artifact'] },
      },
    },
    { kind: 'millCards', count: { kind: 'thatCreaturePower' }, target: { kind: 'thatCreaturesController' } },
  ],
);

const AT_OPPONENT: readonly Target[] = [{ kind: 'player', player: 1 }];
const AT_SELF: readonly Target[] = [{ kind: 'player', player: 0 }];

interface Seat {
  readonly card: Card;
  readonly controller: 0 | 1;
}

function table(
  hand: Card,
  board: readonly Seat[],
  swamps = 6,
  extraMana: readonly Card[] = [],
  theirLibrary = 1,
): ReduceResult {
  return scenario({
    life: [10, 20],
    battlefield: [
      ...[...lands(SWAMP, swamps), ...extraMana].map((card) => ({ card, controller: 0 as const })),
      ...board,
    ],
    hands: [[hand], []],
    libraries: [
      [creature('Filler A', 1, 1), creature('Filler B', 1, 1), creature('Filler C', 1, 1)],
      Array.from({ length: theirLibrary }, () => creature('Their Filler', 1, 1)),
    ],
    seed: 'referent-edicts-same-name',
  });
}

/** One slot per effect (the validator requires it); effects that choose nothing take null. */
function slots(start: ReduceResult, name: string, targets: readonly Target[]): (Target | null)[] {
  const card = lookupObject(start.state.objects, handOidOf(start.state, 0, name))?.card;
  const effects = card !== undefined && 'effects' in card ? card.effects.length : targets.length;
  return [...targets, ...Array.from({ length: effects - targets.length }, () => null)];
}

/** Casts player 0's only spell at `targets` and passes until it resolves or stops to ask. */
function cast(start: ReduceResult, name: string, targets: readonly Target[]): ReduceResult {
  let current = apply(start, {
    type: 'castSpell',
    player: 0,
    oid: handOidOf(start.state, 0, name),
    targets: slots(start, name, targets),
  });
  for (let guard = 0; guard < 4 && current.state.stack.length > 0; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority') break;
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

function choose(asked: ReduceResult, oid: ObjectId): ReduceResult {
  const decision = pendingDecision(asked.state);
  if (decision?.kind !== 'permanentSacrifice') throw new Error('no sacrifice choice was pending');
  return apply(asked, { type: 'sacrificePermanent', player: decision.player, oid });
}

const zoneOf = (result: ReduceResult, oid: ObjectId) => lookupObject(result.state.objects, oid)?.zone;

describe('Oracle text of the hand-written cards', () => {
  it('renders each card exactly as printed', () => {
    expect(renderOracleText(TRIBUTE)).toBe(
      "Target opponent sacrifices a creature of their choice. You gain life equal to that creature's toughness.",
    );
    expect(renderOracleText(DEVOUR)).toBe(
      "Target player sacrifices a creature of their choice, then gains life equal to that creature's toughness.",
    );
    expect(renderOracleText(JUSTICE)).toBe(
      "Target player sacrifices a creature of their choice. You draw cards equal to that creature's power.",
    );
    expect(renderOracleText(SEVER)).toBe(
      'Exile target creature and all other creatures with the same name as that creature.',
    );
    expect(renderOracleText(BLIGHT)).toBe(
      'Target creature and all other creatures with the same name as that creature get -3/-3 until end of turn.',
    );
  });
});

describe('Tribute to Hunger: the edict reads the creature its victim chose', () => {
  const GUARD = creature('Guard', 2, 5);
  const SCRAPPER = creature('Scrapper', 4, 1);
  const board: readonly Seat[] = [
    { card: GUARD, controller: 1 },
    { card: SCRAPPER, controller: 1 },
  ];

  it('asks the opponent, and the caster gains the toughness of whichever creature they pick', () => {
    const asked = cast(table(TRIBUTE, board), TRIBUTE.name, AT_OPPONENT);
    const decision = pendingDecision(asked.state);
    if (decision?.kind !== 'permanentSacrifice') throw new Error('no sacrifice choice was pending');
    expect(decision.player).toBe(1);

    const guard = oidOf(asked.state, 'Guard');
    const scrapper = oidOf(asked.state, 'Scrapper');
    const big = choose(asked, guard);
    expect(zoneOf(big, guard)).toBe('graveyard');
    expect(big.state.players[0].life).toBe(15);
    expect(big.state.players[1].life).toBe(20);

    const small = choose(asked, scrapper);
    expect(zoneOf(small, scrapper)).toBe('graveyard');
    expect(small.state.players[0].life).toBe(11);
  });

  it('reads toughness as the creature last existed on the battlefield, layers included (CR 608.2h)', () => {
    const asked = cast(table(TRIBUTE, board), TRIBUTE.name, AT_OPPONENT);
    const guard = oidOf(asked.state, 'Guard');
    const buffed: ReduceResult = {
      ...asked,
      state: withContinuous(asked.state, [pump(onlyObject(guard), 0, 2)]),
    };
    const done = choose(buffed, guard);
    expect(done.state.players[0].life).toBe(10 + 7);
  });

  it('asks nobody when the opponent has one creature, and still sacrifices it rather than destroying it', () => {
    const lone = creature('Lone Wall', 0, 6, { keywordAbilities: [{ kind: 'indestructible' }] });
    const done = cast(table(TRIBUTE, [{ card: lone, controller: 1 }]), TRIBUTE.name, AT_OPPONENT);
    expect(pendingDecision(done.state)?.kind).not.toBe('permanentSacrifice');
    expect(eventsOfType(done.events, 'permanentSacrificed')).toHaveLength(1);
    expect(eventsOfType(done.events, 'permanentDestroyed')).toHaveLength(0);
    expect(done.state.players[0].life).toBe(16);
  });

  it("gains nothing when the opponent controls no creature, and does not take the caster's own", () => {
    const mine = creature('Mine', 1, 9);
    const done = cast(table(TRIBUTE, [{ card: mine, controller: 0 }]), TRIBUTE.name, AT_OPPONENT);
    expect(eventsOfType(done.events, 'permanentSacrificed')).toHaveLength(0);
    expect(zoneOf(done, oidOf(done.state, 'Mine'))).toBe('battlefield');
    expect(done.state.players[0].life).toBe(10);
  });

  it('does not count a noncreature permanent, so a lone artifact is not sacrificed', () => {
    const done = cast(
      table(TRIBUTE, [{ card: artifact('Trinket', { generic: 1 }), controller: 1 }]),
      TRIBUTE.name,
      AT_OPPONENT,
    );
    expect(eventsOfType(done.events, 'permanentSacrificed')).toHaveLength(0);
    expect(done.state.players[0].life).toBe(10);
  });
});

describe('Devour Flesh and Twisted Justice: who gains and who draws', () => {
  const board: readonly Seat[] = [
    { card: creature('Guard', 2, 5), controller: 1 },
    { card: creature('Mine', 1, 3), controller: 0 },
  ];

  it('gives the life to the player who sacrificed, not to the caster', () => {
    const done = cast(table(DEVOUR, board), DEVOUR.name, AT_OPPONENT);
    expect(done.state.players[1].life).toBe(25);
    expect(done.state.players[0].life).toBe(10);
  });

  it("aimed at the caster, takes the caster's creature and gives the caster its toughness", () => {
    const done = cast(table(DEVOUR, board), DEVOUR.name, AT_SELF);
    expect(zoneOf(done, oidOf(done.state, 'Guard'))).toBe('battlefield');
    expect(done.state.players[0].life).toBe(13);
    expect(done.state.players[1].life).toBe(20);
  });

  it('draws the caster as many cards as the sacrificed creature had power', () => {
    const asked = cast(
      table(
        JUSTICE,
        [...board, { card: creature('Brute', 3, 1), controller: 1 }, { card: ISLAND, controller: 0 }],
        5,
      ),
      JUSTICE.name,
      AT_OPPONENT,
    );
    const guard = choose(asked, oidOf(asked.state, 'Guard'));
    expect(guard.state.players[0].hand).toHaveLength(2);
    const brute = choose(asked, oidOf(asked.state, 'Brute'));
    expect(brute.state.players[0].hand).toHaveLength(3);
    expect(eventsOfType(brute.events, 'cardDrawn')).toHaveLength(3);
  });
});

describe('Sever the Bloodline and Bile Blight: the same-name group', () => {
  const TWIN_A = creature('Twin', 2, 2);
  const TWIN_B = creature('Twin', 4, 4);
  const HEXPROOF_TWIN = creature('Twin', 1, 1, { keywordAbilities: [{ kind: 'hexproof' }] });
  const OTHER = creature('Stranger', 2, 2);

  it('exiles the target and every other creature with its name, whoever controls it', () => {
    const start = table(SEVER, [
      { card: TWIN_A, controller: 1 },
      { card: TWIN_B, controller: 0 },
      { card: HEXPROOF_TWIN, controller: 1 },
      { card: OTHER, controller: 1 },
    ]);
    const twins = oidsOf(start.state, 'Twin');
    const target = twins[0]!;
    const done = cast(start, SEVER.name, [{ kind: 'permanent', oid: target }]);
    for (const twin of twins) expect(zoneOf(done, twin)).toBe('exile');
    expect(zoneOf(done, oidOf(done.state, 'Stranger'))).toBe('battlefield');
  });

  it('leaves a noncreature permanent with the same name alone', () => {
    const start = table(SEVER, [
      { card: TWIN_A, controller: 1 },
      { card: artifact('Twin', { generic: 2 }), controller: 1 },
    ]);
    const [twinCreature] = oidsOf(start.state, 'Twin').filter(
      (oid) => lookupObject(start.state.objects, oid)?.card.kind === 'creature',
    );
    const [twinArtifact] = oidsOf(start.state, 'Twin').filter(
      (oid) => lookupObject(start.state.objects, oid)?.card.kind === 'artifact',
    );
    const done = cast(start, SEVER.name, [{ kind: 'permanent', oid: twinCreature! }]);
    expect(zoneOf(done, twinCreature!)).toBe('exile');
    expect(zoneOf(done, twinArtifact!)).toBe('battlefield');
  });

  it('does nothing to anyone when the target is gone by resolution (CR 608.2b)', () => {
    const start = table(SEVER, [
      { card: TWIN_A, controller: 1 },
      { card: TWIN_B, controller: 1 },
    ]);
    const [target, other] = oidsOf(start.state, 'Twin');
    let current = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(start.state, 0, SEVER.name),
      targets: slots(start, SEVER.name, [{ kind: 'permanent', oid: target! }]),
    });
    const gone = moveObject(beginTrace(current.state), target!, 'graveyard');
    current = { state: gone.state, events: [...current.events, ...gone.events] };
    for (let guard = 0; guard < 4 && current.state.stack.length > 0; guard += 1) {
      const decision = pendingDecision(current.state);
      if (decision?.kind !== 'priority') break;
      current = apply(current, { type: 'passPriority', player: decision.player });
    }
    expect(zoneOf(current, other!)).toBe('battlefield');
    expect(zoneOf(current, target!)).toBe('graveyard');
  });

  it('shrinks the whole same-name group by 3 and nothing else (Bile Blight)', () => {
    const start = table(BLIGHT, [
      { card: TWIN_A, controller: 1 },
      { card: TWIN_B, controller: 0 },
      { card: OTHER, controller: 1 },
    ]);
    const small = oidsOf(start.state, 'Twin').find((oid) => toughnessOf(start.state, oid) === 2)!;
    const big = oidsOf(start.state, 'Twin').find((oid) => toughnessOf(start.state, oid) === 4)!;
    const done = cast(start, BLIGHT.name, [{ kind: 'permanent', oid: small }]);
    expect(zoneOf(done, small)).toBe('graveyard');
    expect(zoneOf(done, big)).toBe('battlefield');
    expect(toughnessOf(done.state, big)).toBe(1);
    expect(toughnessOf(done.state, oidOf(done.state, 'Stranger'))).toBe(2);
  });
});

describe('Homing Lightning, Maelstrom Pulse, Heal the Scars, Grisly Spectacle', () => {
  const TWIN_A = creature('Twin', 2, 3);
  const TWIN_B = creature('Twin', 1, 6);
  const OTHER = creature('Stranger', 2, 3);
  const permanentAt = (oid: ObjectId): Target => ({ kind: 'permanent', oid });

  it('Homing Lightning prints Oracle text and deals 4 to the target and each same-name creature only', () => {
    expect(renderOracleText(HOMING)).toBe(
      'Homing Lightning deals 4 damage to target creature and each other creature with the same name as that creature.',
    );
    const start = table(
      HOMING,
      [
        { card: TWIN_A, controller: 1 },
        { card: TWIN_B, controller: 0 },
        { card: OTHER, controller: 1 },
      ],
      0,
      lands(MOUNTAIN, 4),
    );
    const [first, second] = oidsOf(start.state, 'Twin');
    const done = cast(start, HOMING.name, [permanentAt(first!)]);
    const [small, big] = [first!, second!].sort(
      (a, b) => toughnessOf(start.state, a) - toughnessOf(start.state, b),
    );
    expect(zoneOf(done, small!)).toBe('graveyard');
    expect(zoneOf(done, big!)).toBe('battlefield');
    expect(damageOn(done.state, big!)).toBe(4);
    expect(damageOn(done.state, oidOf(done.state, 'Stranger'))).toBe(0);
  });

  it('Maelstrom Pulse destroys the target and every permanent with its name, and spares an indestructible one', () => {
    expect(renderOracleText(PULSE)).toBe(
      'Destroy target nonland permanent and all other permanents with the same name as that permanent.',
    );
    const ward = creature('Idol', 1, 1, { keywordAbilities: [{ kind: 'indestructible' }] });
    const start = table(
      PULSE,
      [
        { card: artifact('Idol', { generic: 1 }), controller: 1 },
        { card: creature('Idol', 2, 2), controller: 0 },
        { card: ward, controller: 1 },
        { card: OTHER, controller: 1 },
      ],
      2,
      [FOREST],
    );
    const idols = oidsOf(start.state, 'Idol');
    const target = idols.find((oid) => lookupObject(start.state.objects, oid)?.card.kind === 'artifact')!;
    const done = cast(start, PULSE.name, [permanentAt(target)]);
    const survivors = idols.filter((oid) => zoneOf(done, oid) === 'battlefield');
    expect(survivors).toHaveLength(1);
    expect(lookupObject(done.state.objects, survivors[0]!)?.card.kind).toBe('creature');
    expect(toughnessOf(done.state, survivors[0]!)).toBe(1);
    expect(zoneOf(done, oidOf(done.state, 'Stranger'))).toBe('battlefield');
  });

  it('Heal the Scars regenerates the creature and gains life equal to its layered toughness', () => {
    expect(renderOracleText(HEAL)).toBe(
      "Regenerate target creature. You gain life equal to that creature's toughness.",
    );
    const start = table(HEAL, [{ card: creature('Guard', 2, 5), controller: 1 }], 0, lands(FOREST, 4));
    const guard = oidOf(start.state, 'Guard');
    const buffed: ReduceResult = {
      ...start,
      state: withContinuous(start.state, [pump(onlyObject(guard), 0, 2)]),
    };
    const done = cast(buffed, HEAL.name, [permanentAt(guard)]);
    expect(done.state.players[0].life).toBe(17);
    expect(
      done.state.replacements.some((r) => r.modification.kind === 'regenerate' && r.sourceOid === guard),
    ).toBe(true);
    expect(zoneOf(done, guard)).toBe('battlefield');
  });

  it("Grisly Spectacle destroys, then mills its controller by the creature's last-known power", () => {
    expect(renderOracleText(GRISLY)).toBe(
      "Destroy target nonartifact creature. Its controller mills cards equal to that creature's power.",
    );
    const brute = creature('Brute', 2, 2);
    const start = table(GRISLY, [{ card: brute, controller: 1 }], 4, [], 8);
    const target = oidOf(start.state, 'Brute');
    const buffed: ReduceResult = {
      ...start,
      state: withContinuous(start.state, [pump(onlyObject(target), 3, 0)]),
    };
    const done = cast(buffed, GRISLY.name, [permanentAt(target)]);
    expect(zoneOf(done, target)).toBe('graveyard');
    expect(done.state.players[1].library).toHaveLength(8 - 5);
    expect(done.state.players[0].library).toHaveLength(3);
  });

  it('Grisly Spectacle mills the caster when the caster controlled the creature', () => {
    const own = creature('Own Brute', 4, 4);
    const start = table(GRISLY, [{ card: own, controller: 0 }], 4, [], 8);
    const target = oidOf(start.state, 'Own Brute');
    const done = cast(start, GRISLY.name, [permanentAt(target)]);
    expect(done.state.players[0].library).toHaveLength(0);
    expect(done.state.players[1].library).toHaveLength(8);
  });

  it('Grisly Spectacle cannot target an artifact creature', () => {
    const golem = creature('Golem', 3, 3, { artifact: true });
    const start = table(GRISLY, [{ card: golem, controller: 1 }], 4, [], 8);
    expect(() => cast(start, GRISLY.name, [permanentAt(oidOf(start.state, 'Golem'))])).toThrow();
  });
});
