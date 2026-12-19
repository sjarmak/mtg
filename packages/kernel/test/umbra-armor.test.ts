import { describe, expect, it } from 'vitest';
import { canonicalJson, parseCard, type Card } from '@mtg/dsl';
import {
  affectedPlayerFor,
  applyDamage,
  applyReplacements,
  attachmentOf,
  beginTrace,
  characteristicsOf,
  checkStateBasedActions,
  chooseInOrder,
  createRegenerationShield,
  destroyPermanent,
  destroyPermanents,
  eventsOfType,
  lookupObject,
  moveObject,
  objectFilter,
  pendingDecision,
  reduce,
  sacrificePermanent,
  scenario,
  umbraArmorReplacementsFor,
  type Action,
  type ContinuousEffect,
  type GameState,
  type ObjectId,
  type PlayerId,
  type ReduceResult,
  type ReplacementChooser,
} from '@mtg/kernel';
import { attachAuraTo, unattach } from '../src/attach';
import { continuousEffectId } from '../src/ids';
import { creature, instant, lands, PLAINS, sorcery } from './cards';
import { apply, playCombat } from './helpers';

function umbraAura(
  name: string,
  collectorNumber: number,
  modifications: readonly Record<string, unknown>[],
  extra: Record<string, unknown> = {},
): Card {
  return parseCard({
    kind: 'enchantment',
    id: `ua-${name.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-')}`,
    name,
    rarity: 'common',
    set: { code: 'ROE', collectorNumber },
    manaCost: { W: 1 },
    colors: ['W'],
    subtypes: ['Aura'],
    aura: {
      enchant: 'creature',
      modifications,
      umbraArmor: true,
    },
    printedKeywordReminders: ['umbraArmor'],
    ...extra,
  } as never);
}

const BEAR = creature('Runeclaw Bear', 2, 2);
const LION = creature('Silvercoat Lion', 2, 2);
const LEGEND_A = parseCard({
  kind: 'creature',
  id: 'ua-isamaru-1',
  name: 'Isamaru, Hound of Konda',
  rarity: 'rare',
  set: { code: 'CHK', collectorNumber: 19 },
  manaCost: { W: 1 },
  colors: ['W'],
  supertypes: ['legendary'],
  subtypes: ['Dog'],
  power: 2,
  toughness: 2,
} as never);
const LEGEND_B = parseCard({
  kind: 'creature',
  id: 'ua-isamaru-2',
  name: 'Isamaru, Hound of Konda',
  rarity: 'rare',
  set: { code: 'CHK', collectorNumber: 19 },
  manaCost: { W: 1 },
  colors: ['W'],
  supertypes: ['legendary'],
  subtypes: ['Dog'],
  power: 2,
  toughness: 2,
} as never);
const INDESTRUCTIBLE_BEAR = creature('Darksteel Myr', 2, 2, {
  keywordAbilities: [{ kind: 'indestructible' }],
});
const FIRST_STRIKE_DEATHTOUCHER = creature('Typhoid Rats', 1, 1, {
  keywords: ['firstStrike', 'deathtouch'],
});
const FIRST_STRIKE_BRUTE = creature('Youthful Knight', 4, 4, {
  keywords: ['firstStrike'],
});
const UMBRA_MYSTIC = parseCard({
  kind: 'creature',
  id: 'ua-umbra-mystic',
  name: 'Umbra Mystic',
  rarity: 'rare',
  set: { code: 'ROE', collectorNumber: 52 },
  manaCost: { generic: 2, W: 1 },
  colors: ['W'],
  subtypes: ['Human', 'Wizard'],
  power: 2,
  toughness: 2,
  abilities: [{ kind: 'staticGameRule', rule: 'aurasOnControlledPermanentsHaveUmbraArmor' }],
} as never);

const ELAND_UMBRA = umbraAura('Eland Umbra', 19, [{ kind: 'statBonus', power: 0, toughness: 4 }]);
const HYENA_UMBRA = umbraAura('Hyena Umbra', 26, [
  { kind: 'statBonus', power: 1, toughness: 1 },
  { kind: 'grantKeyword', keyword: 'firstStrike' },
]);
const MAMMOTH_UMBRA = umbraAura('Mammoth Umbra', 37, [
  { kind: 'statBonus', power: 3, toughness: 3 },
  { kind: 'grantKeyword', keyword: 'vigilance' },
]);
const SPIDER_UMBRA = umbraAura('Spider Umbra', 208, [
  { kind: 'statBonus', power: 1, toughness: 1 },
  { kind: 'grantKeyword', keyword: 'reach' },
]);
const INDESTRUCTIBLE_UMBRA = umbraAura('Boar Umbra', 179, [{ kind: 'statBonus', power: 3, toughness: 3 }], {
  keywordAbilities: [{ kind: 'indestructible' }],
});
const PLAIN_AURA = parseCard({
  kind: 'enchantment',
  id: 'ua-pacifism',
  name: 'Pacifism',
  rarity: 'common',
  set: { code: 'M11', collectorNumber: 20 },
  manaCost: { generic: 1, W: 1 },
  colors: ['W'],
  subtypes: ['Aura'],
  aura: {
    enchant: 'creature',
    modifications: [{ kind: 'statBonus', power: 1, toughness: 1 }],
  },
} as never);

const MURDER = instant('Murder', [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }]);
const DARK_BANISHING = instant('Dark Banishing', [
  { kind: 'destroyPermanent', target: { kind: 'targetCreature' }, noRegenerate: true },
]);
const WRATH = sorcery('Wrath of God', [
  {
    kind: 'destroyPermanent',
    target: { kind: 'noTarget' },
    scope: 'allPermanents',
    scopeFilter: { cardTypes: ['creature'] },
    noRegenerate: true,
  },
]);
const PLANAR_CLEANSING = sorcery('Planar Cleansing', [
  {
    kind: 'destroyPermanent',
    target: { kind: 'noTarget' },
    scope: 'allPermanents',
    scopeFilter: { excludeCardTypes: ['land'] },
  },
]);
const EXILE_SPELL = instant('Swords to Plowshares', [
  { kind: 'exileTarget', target: { kind: 'targetCreature' } },
]);
const BOUNCE_SPELL = instant('Unsummon', [{ kind: 'returnToHand', target: { kind: 'targetCreature' } }]);
const PING = instant('Slam', [{ kind: 'dealDamage', amount: 1, target: { kind: 'targetCreature' } }]);

function named(state: GameState, name: string): ObjectId {
  const oid = state.battlefield.find(
    (candidate) => lookupObject(state.objects, candidate)?.card.name === name,
  );
  if (oid === undefined) throw new Error(`no ${name} on battlefield`);
  return oid;
}

function inGraveyardOf(state: GameState, seat: PlayerId, name: string): boolean {
  return state.players[seat].graveyard.some((oid) => lookupObject(state.objects, oid)?.card.name === name);
}

function settle(start: ReduceResult, limit = 16): ReduceResult {
  let current = start;
  for (let guard = 0; guard < limit && current.state.stack.length > 0; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority') break;
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

function castOn(
  start: ReduceResult,
  player: PlayerId,
  card: Card,
  target: ObjectId | null = null,
): ReduceResult {
  const oid = start.state.players[player].hand.find(
    (candidate) => lookupObject(start.state.objects, candidate)?.card.id === card.id,
  );
  if (oid === undefined) throw new Error(`seat ${player} does not hold ${card.name}`);
  return settle(
    apply(start, {
      type: 'castSpell',
      player,
      oid,
      targets:
        target !== null
          ? [{ kind: 'permanent', oid: target }]
          : card.effects.length > 0
            ? card.effects.map(() => null)
            : [],
    }),
  );
}

function setup(
  battlefield: readonly { card: Card; controller: PlayerId }[],
  hands: readonly [readonly Card[], readonly Card[]] = [[], []],
  active: PlayerId = 0,
): ReduceResult {
  return scenario({
    active,
    battlefield: [
      ...battlefield,
      ...lands(PLAINS, 6).map((card) => ({ card, controller: 0 as const })),
      ...lands(PLAINS, 6).map((card) => ({ card, controller: 1 as const })),
    ],
    hands: [[...hands[0]], [...hands[1]]],
  });
}

function loseAllAbilities(target: ObjectId, timestamp: number): ContinuousEffect {
  return {
    id: continuousEffectId(timestamp),
    timestamp,
    sourceOid: target,
    duration: 'endOfTurn',
    affects: objectFilter({ oids: [target] }),
    enabledWhile: null,
    kind: 'abilityChange',
    layer: '6',
    addKeywords: [],
    removeKeywords: [],
    addKeywordAbilities: [],
    removeKeywordAbilities: [],
    addAbilities: [],
    prohibitActivation: false,
    removeAll: true,
  };
}

describe('Umbra armor: live attachment, incarnation and layer-6 ability loss (CR 702.89a)', () => {
  it('derives an incarnation-bound replacement that ends on detachment, movement, or blink', () => {
    const start = setup(
      [
        { card: BEAR, controller: 0 },
        { card: LION, controller: 0 },
      ],
      [[HYENA_UMBRA], []],
    );
    const bear = named(start.state, 'Runeclaw Bear');
    const lion = named(start.state, 'Silvercoat Lion');
    const attached = castOn(start, 0, HYENA_UMBRA, bear);
    const aura = named(attached.state, 'Hyena Umbra');

    const liveEffects = umbraArmorReplacementsFor(attached.state, bear);
    expect(liveEffects).toHaveLength(1);
    const staleEffect = liveEffects[0]!;
    expect(staleEffect.modification).toMatchObject({
      kind: 'umbraArmor',
      auraOid: aura,
      hostOid: bear,
    });

    // Moving the Aura onto Lion ends protection on Bear (even against the stale record) and protects Lion.
    const moved = attachAuraTo(beginTrace(attached.state), aura, lion);
    expect(umbraArmorReplacementsFor(moved.state, bear)).toEqual([]);
    expect(umbraArmorReplacementsFor(moved.state, lion)).toHaveLength(1);
    expect(
      applyReplacements(moved.state, { kind: 'destroy', oid: bear }, undefined, [staleEffect]).event,
    ).not.toBeNull();

    const bearDead = destroyPermanent(moved, bear, 'destroyEffect');
    expect(inGraveyardOf(bearDead.state, 0, 'Runeclaw Bear')).toBe(true);
    expect(attachmentOf(bearDead.state, aura)).toBe(lion);

    // Detaching ends protection immediately as well.
    const detached = unattach(beginTrace(moved.state), aura);
    expect(umbraArmorReplacementsFor(detached.state, lion)).toEqual([]);
    const lionDead = destroyPermanent(detached, lion, 'destroyEffect');
    expect(inGraveyardOf(lionDead.state, 0, 'Silvercoat Lion')).toBe(true);

    // Changing host incarnation (moving off and back) invalidates any captured pre-blink replacement.
    const blinked = moveObject(moveObject(beginTrace(attached.state), bear, 'exile'), bear, 'battlefield');
    expect(
      applyReplacements(blinked.state, { kind: 'destroy', oid: bear }, undefined, [staleEffect]).event,
    ).not.toBeNull();
  });

  it('ends protection when the Aura loses all abilities in layer 6 (printed or granted by Umbra Mystic)', () => {
    const start = setup([{ card: BEAR, controller: 0 }], [[HYENA_UMBRA, MURDER], []]);
    const bear = named(start.state, 'Runeclaw Bear');
    const attached = castOn(start, 0, HYENA_UMBRA, bear);
    const aura = named(attached.state, 'Hyena Umbra');
    expect(characteristicsOf(attached.state, aura).umbraArmor).toBe(true);

    const strippedState: GameState = {
      ...attached.state,
      continuous: [...attached.state.continuous, loseAllAbilities(aura, 900)],
    };
    expect(characteristicsOf(strippedState, aura).umbraArmor).toBe(false);
    expect(umbraArmorReplacementsFor(strippedState, bear)).toEqual([]);

    const killed = destroyPermanent(beginTrace(strippedState), bear, 'destroyEffect');
    expect(inGraveyardOf(killed.state, 0, 'Runeclaw Bear')).toBe(true);

    // Granted by Umbra Mystic: layer-6 removeAll on the Aura after Mystic enters removes it;
    // removeAll on Umbra Mystic itself also removes it.
    const mysticStart = setup(
      [
        { card: UMBRA_MYSTIC, controller: 0 },
        { card: BEAR, controller: 0 },
      ],
      [[PLAIN_AURA], []],
    );
    const mystic = named(mysticStart.state, 'Umbra Mystic');
    const mysticBear = named(mysticStart.state, 'Runeclaw Bear');
    const plainAttached = castOn(mysticStart, 0, PLAIN_AURA, mysticBear);
    const plainAura = named(plainAttached.state, 'Pacifism');
    expect(characteristicsOf(plainAttached.state, plainAura).umbraArmor).toBe(true);

    const auraStripped: GameState = {
      ...plainAttached.state,
      continuous: [...plainAttached.state.continuous, loseAllAbilities(plainAura, 900)],
    };
    expect(characteristicsOf(auraStripped, plainAura).umbraArmor).toBe(false);

    const mysticStripped: GameState = {
      ...plainAttached.state,
      continuous: [...plainAttached.state.continuous, loseAllAbilities(mystic, 900)],
    };
    expect(characteristicsOf(mysticStripped, plainAura).umbraArmor).toBe(false);

    // Timestamp order (CR 613.1f): an earlier removeAll (timestamp 0) is overwritten by Mystic's later grant.
    const earlierRemoved: GameState = {
      ...plainAttached.state,
      continuous: [...plainAttached.state.continuous, loseAllAbilities(plainAura, 0)],
    };
    expect(characteristicsOf(earlierRemoved, plainAura).umbraArmor).toBe(true);
  });
});

describe('Umbra armor: destruction coverage, combat preservation and bypasses', () => {
  it('replaces direct destroy with marked damage and "can\'t be regenerated", clearing all damage', () => {
    const start = setup([{ card: BEAR, controller: 0 }], [[ELAND_UMBRA, DARK_BANISHING], []]);
    const bear = named(start.state, 'Runeclaw Bear');
    const attached = castOn(start, 0, ELAND_UMBRA, bear);
    // Mark 2 damage on the 2/6 Bear: if Umbra armor failed to clear damage, dropping +0/+4 would kill it in SBAs.
    const damaged = applyDamage(beginTrace(attached.state), [
      {
        sourceOid: 'burn',
        controller: 1,
        recipient: { kind: 'permanent', oid: bear },
        amount: 2,
        deathtouch: false,
        lifelink: false,
        preventable: true,
        combat: false,
      },
    ]);
    const withCantRegen: ReduceResult = {
      ...attached,
      state: {
        ...damaged.state,
        objects: {
          ...damaged.state.objects,
          [bear]: { ...lookupObject(damaged.state.objects, bear)!, cantRegenerateThisTurn: true },
        },
      },
    };
    const hit = castOn(withCantRegen, 0, DARK_BANISHING, bear);
    expect(hit.state.battlefield).toContain(bear);
    expect(lookupObject(hit.state.objects, bear)?.damage).toBe(0);
    expect(lookupObject(hit.state.objects, bear)?.deathtouched).toBe(false);
    expect(inGraveyardOf(hit.state, 0, 'Eland Umbra')).toBe(true);
    expect(eventsOfType(hit.events, 'replacementApplied').some((event) => event.event === 'destroy')).toBe(
      true,
    );
  });

  it('replaces deathtouch SBA and clears the deathtouched flag so later nonlethal damage does not kill', () => {
    const start = setup([{ card: BEAR, controller: 0 }], [[HYENA_UMBRA, PING], []]);
    const bear = named(start.state, 'Runeclaw Bear');
    const attached = castOn(start, 0, HYENA_UMBRA, bear);

    const hit = checkStateBasedActions(
      applyDamage(beginTrace(attached.state), [
        {
          sourceOid: 'dt-source',
          controller: 1,
          recipient: { kind: 'permanent', oid: bear },
          amount: 1,
          deathtouch: true,
          lifelink: false,
          preventable: true,
          combat: false,
        },
      ]),
    );
    expect(hit.state.battlefield).toContain(bear);
    expect(lookupObject(hit.state.objects, bear)?.damage).toBe(0);
    expect(lookupObject(hit.state.objects, bear)?.deathtouched).toBe(false);
    expect(inGraveyardOf(hit.state, 0, 'Hyena Umbra')).toBe(true);

    // 1 non-deathtouch damage on a 2/2 must NOT kill it (proves deathtouched was cleared).
    const afterPing = castOn({ ...attached, state: hit.state }, 0, PING, bear);
    expect(afterPing.state.battlefield).toContain(bear);
    expect(lookupObject(afterPing.state.objects, bear)?.damage).toBe(1);
  });

  it('does not tap the host or remove it from combat on mid-combat destroy or first-strike lethal/deathtouch', () => {
    // 1. Untapped vigilance attacker hit by Murder during combat stays untapped, stays attacking, and deals damage.
    const vigilanceStart = setup([{ card: BEAR, controller: 0 }], [[MAMMOTH_UMBRA], [MURDER]]);
    const vBear = named(vigilanceStart.state, 'Runeclaw Bear');
    const vCast = castOn(vigilanceStart, 0, MAMMOTH_UMBRA, vBear);
    let current = vCast;
    for (let guard = 0; guard < 20; guard += 1) {
      const decision = pendingDecision(current.state);
      if (decision?.kind === 'declareAttackers') break;
      if (decision?.kind !== 'priority') throw new Error(`unexpected decision ${decision?.kind}`);
      current = apply(current, { type: 'passPriority', player: decision.player });
    }
    current = apply(current, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: vBear, defender: 1 }],
    });
    expect(lookupObject(current.state.objects, vBear)?.tapped).toBe(false);
    // Seat 0 passes priority in declareAttackers, seat 1 casts Murder on the attacking Bear.
    current = apply(current, { type: 'passPriority', player: 0 });
    current = castOn(current, 1, MURDER, vBear);

    expect(current.state.battlefield).toContain(vBear);
    expect(inGraveyardOf(current.state, 0, 'Mammoth Umbra')).toBe(true);
    expect(lookupObject(current.state.objects, vBear)?.tapped).toBe(false);
    expect(current.state.combat?.attacks.some((entry) => entry.oid === vBear)).toBe(true);

    // Finish combat unblocked: Bear is still attacking (as a 2/2 now) and deals 2 combat damage!
    for (let guard = 0; guard < 20; guard += 1) {
      const decision = pendingDecision(current.state);
      if (decision === null || current.state.turn.step === 'postcombatMain') break;
      if (decision.kind === 'declareBlockers') {
        current = apply(current, { type: 'declareBlockers', player: 1, blocks: [] });
      } else if (decision.kind === 'priority') {
        current = apply(current, { type: 'passPriority', player: decision.player });
      } else {
        throw new Error(`unexpected decision ${decision.kind}`);
      }
    }
    expect(current.state.players[1].life).toBe(18);

    // 2. Attacking Bear blocked by a first-strike deathtouch blocker survives first-strike damage and strikes back.
    const fsStart = setup(
      [
        { card: BEAR, controller: 0 },
        { card: FIRST_STRIKE_DEATHTOUCHER, controller: 1 },
      ],
      [[ELAND_UMBRA], []],
    );
    const fsBear = named(fsStart.state, 'Runeclaw Bear');
    const rats = named(fsStart.state, 'Typhoid Rats');
    let fsCurrent = castOn(fsStart, 0, ELAND_UMBRA, fsBear);
    for (let guard = 0; guard < 20; guard += 1) {
      const decision = pendingDecision(fsCurrent.state);
      if (decision?.kind === 'declareAttackers') break;
      if (decision?.kind !== 'priority') throw new Error(`unexpected decision ${decision?.kind}`);
      fsCurrent = apply(fsCurrent, { type: 'passPriority', player: decision.player });
    }
    const fsDone = playCombat(fsCurrent, {
      attackers: [fsBear],
      blocks: [{ blocker: rats, attacker: fsBear }],
    });
    expect(fsDone.state.battlefield).toContain(fsBear);
    expect(lookupObject(fsDone.state.objects, fsBear)?.damage).toBe(0);
    expect(inGraveyardOf(fsDone.state, 0, 'Eland Umbra')).toBe(true);
    // Bear stayed in combat after first-strike damage and killed Typhoid Rats in regular combat damage!
    expect(inGraveyardOf(fsDone.state, 1, 'Typhoid Rats')).toBe(true);
  });

  it('bypasses Umbra armor for sacrifice, exile, legend rule, and bounce to hand', () => {
    // Sacrifice
    const sacStart = setup([{ card: BEAR, controller: 0 }], [[HYENA_UMBRA], []]);
    const sacBear = named(sacStart.state, 'Runeclaw Bear');
    const sacArmored = castOn(sacStart, 0, HYENA_UMBRA, sacBear);
    const sacDone = checkStateBasedActions(sacrificePermanent(beginTrace(sacArmored.state), sacBear, 0));
    expect(inGraveyardOf(sacDone.state, 0, 'Runeclaw Bear')).toBe(true);
    expect(inGraveyardOf(sacDone.state, 0, 'Hyena Umbra')).toBe(true);

    // Exile
    const exileStart = setup([{ card: BEAR, controller: 0 }], [[HYENA_UMBRA, EXILE_SPELL], []]);
    const exileBear = named(exileStart.state, 'Runeclaw Bear');
    const exileDone = castOn(castOn(exileStart, 0, HYENA_UMBRA, exileBear), 0, EXILE_SPELL, exileBear);
    expect(lookupObject(exileDone.state.objects, exileBear)?.zone).toBe('exile');
    expect(inGraveyardOf(exileDone.state, 0, 'Hyena Umbra')).toBe(true);

    // Bounce to hand
    const bounceStart = setup([{ card: BEAR, controller: 0 }], [[HYENA_UMBRA, BOUNCE_SPELL], []]);
    const bounceBear = named(bounceStart.state, 'Runeclaw Bear');
    const bounceDone = castOn(castOn(bounceStart, 0, HYENA_UMBRA, bounceBear), 0, BOUNCE_SPELL, bounceBear);
    expect(lookupObject(bounceDone.state.objects, bounceBear)?.zone).toBe('hand');
    expect(inGraveyardOf(bounceDone.state, 0, 'Hyena Umbra')).toBe(true);

    // Legend rule (CR 704.5j puts loser into graveyard, not destruction)
    const legendStart = setup([{ card: LEGEND_A, controller: 0 }], [[HYENA_UMBRA, LEGEND_B], []]);
    const firstLegend = named(legendStart.state, 'Isamaru, Hound of Konda');
    const legendArmored = castOn(legendStart, 0, HYENA_UMBRA, firstLegend);
    const secondCast = castOn(legendArmored, 0, LEGEND_B);
    expect(pendingDecision(secondCast.state)?.kind).toBe('legendRule');
    const secondLegend = secondCast.state.battlefield.find(
      (oid) =>
        oid !== firstLegend &&
        lookupObject(secondCast.state.objects, oid)?.card.name === 'Isamaru, Hound of Konda',
    )!;
    // Choose to keep the unenchanted legend: the enchanted one goes to graveyard without Umbra armor saving it.
    const legendDone = apply(secondCast, { type: 'keepLegend', player: 0, oid: secondLegend });
    expect(lookupObject(legendDone.state.objects, firstLegend)?.zone).toBe('graveyard');
    expect(inGraveyardOf(legendDone.state, 0, 'Hyena Umbra')).toBe(true);
    expect(legendDone.state.battlefield).toContain(secondLegend);
  });

  it('never consumes an Aura on an indestructible host, and saves the host even when the Aura is indestructible', () => {
    // Indestructible host does NOT consume Umbra Aura on destroy, wrath, lethal damage, or deathtouch.
    const indHostStart = setup(
      [{ card: INDESTRUCTIBLE_BEAR, controller: 0 }],
      [[HYENA_UMBRA, MURDER, WRATH], []],
    );
    const indBear = named(indHostStart.state, 'Darksteel Myr');
    const armored = castOn(indHostStart, 0, HYENA_UMBRA, indBear);
    const afterMurder = castOn(armored, 0, MURDER, indBear);
    const afterWrath = castOn(afterMurder, 0, WRATH);
    const afterDamage = checkStateBasedActions(
      applyDamage(beginTrace(afterWrath.state), [
        {
          sourceOid: 'lethal-dt',
          controller: 1,
          recipient: { kind: 'permanent', oid: indBear },
          amount: 10,
          deathtouch: true,
          lifelink: false,
          preventable: true,
          combat: false,
        },
      ]),
    );
    expect(afterDamage.state.battlefield).toContain(indBear);
    expect(afterDamage.state.battlefield).toContain(named(afterDamage.state, 'Hyena Umbra'));
    expect(eventsOfType(afterMurder.events, 'replacementApplied')).toEqual([]);
    expect(eventsOfType(afterWrath.events, 'replacementApplied')).toEqual([]);

    // Indestructible Aura still saves the destructible host, clears damage, and survives attached!
    const indAuraStart = setup(
      [{ card: BEAR, controller: 0 }],
      [[INDESTRUCTIBLE_UMBRA, MURDER, PLANAR_CLEANSING], []],
    );
    const bear = named(indAuraStart.state, 'Runeclaw Bear');
    const indAuraAttached = castOn(indAuraStart, 0, INDESTRUCTIBLE_UMBRA, bear);
    const indAura = named(indAuraAttached.state, 'Boar Umbra');

    const afterLethal = checkStateBasedActions(
      applyDamage(beginTrace(indAuraAttached.state), [
        {
          sourceOid: 'lethal',
          controller: 1,
          recipient: { kind: 'permanent', oid: bear },
          amount: 6,
          deathtouch: false,
          lifelink: false,
          preventable: true,
          combat: false,
        },
      ]),
    );
    expect(afterLethal.state.battlefield).toContain(bear);
    expect(lookupObject(afterLethal.state.objects, bear)?.damage).toBe(0);
    expect(afterLethal.state.battlefield).toContain(indAura);
    expect(attachmentOf(afterLethal.state, indAura)).toBe(bear);

    const afterSweep = castOn({ ...indAuraAttached, state: afterLethal.state }, 0, PLANAR_CLEANSING);
    expect(afterSweep.state.battlefield).toContain(bear);
    expect(afterSweep.state.battlefield).toContain(indAura);
    expect(attachmentOf(afterSweep.state, indAura)).toBe(bear);
  });
});

describe('Umbra armor: CR 616.1 choice, regeneration interaction, simultaneous destruction and seat/ownership symmetry', () => {
  it('lets the host controller choose among multiple Umbra Auras and destroys only one', () => {
    const start = setup([{ card: BEAR, controller: 0 }], [[HYENA_UMBRA, SPIDER_UMBRA], []]);
    const bear = named(start.state, 'Runeclaw Bear');
    const withBoth = castOn(castOn(start, 0, HYENA_UMBRA, bear), 0, SPIDER_UMBRA, bear);
    const hyena = named(withBoth.state, 'Hyena Umbra');
    const spider = named(withBoth.state, 'Spider Umbra');
    const replacements = umbraArmorReplacementsFor(withBoth.state, bear);
    expect(replacements).toHaveLength(2);
    const hyenaId = replacements.find((effect) => effect.sourceOid === hyena)!.id;
    const spiderId = replacements.find((effect) => effect.sourceOid === spider)!.id;

    let observedAffected: PlayerId | undefined;
    const chooseSpider: ReplacementChooser = (candidates, affected, event) => {
      observedAffected = affected;
      return chooseInOrder([spiderId])(candidates, affected, event);
    };
    const pickedSpider = destroyPermanent(
      beginTrace(withBoth.state),
      bear,
      'destroyEffect',
      undefined,
      chooseSpider,
    );
    expect(observedAffected).toBe(0);
    expect(pickedSpider.state.battlefield).toContain(bear);
    expect(inGraveyardOf(pickedSpider.state, 0, 'Spider Umbra')).toBe(true);
    expect(attachmentOf(pickedSpider.state, hyena)).toBe(bear);
    expect(characteristicsOf(pickedSpider.state, bear).keywords).toContain('firstStrike');

    const pickedHyena = destroyPermanent(
      beginTrace(withBoth.state),
      bear,
      'destroyEffect',
      undefined,
      chooseInOrder([hyenaId]),
    );
    expect(pickedHyena.state.battlefield).toContain(bear);
    expect(inGraveyardOf(pickedHyena.state, 0, 'Hyena Umbra')).toBe(true);
    expect(attachmentOf(pickedHyena.state, spider)).toBe(bear);
    expect(characteristicsOf(pickedHyena.state, bear).keywords).toContain('reach');
  });

  it('lets the host controller choose between Umbra armor and an available regeneration shield, while noRegenerate forces Umbra armor', () => {
    const start = setup([{ card: BEAR, controller: 0 }], [[MAMMOTH_UMBRA], []]);
    const bear = named(start.state, 'Runeclaw Bear');
    const withAura = castOn(start, 0, MAMMOTH_UMBRA, bear);
    const shielded = createRegenerationShield(beginTrace(withAura.state), bear, 0);
    const regenId = shielded.state.replacements[0]!.id;
    const umbraId = umbraArmorReplacementsFor(shielded.state, bear)[0]!.id;

    // 1. Choose Umbra armor: destroys Aura, keeps Bear untapped, leaves regeneration shield unspent.
    const choseUmbra = destroyPermanent(
      beginTrace(shielded.state),
      bear,
      'destroyEffect',
      undefined,
      chooseInOrder([umbraId]),
    );
    expect(choseUmbra.state.battlefield).toContain(bear);
    expect(inGraveyardOf(choseUmbra.state, 0, 'Mammoth Umbra')).toBe(true);
    expect(lookupObject(choseUmbra.state.objects, bear)?.tapped).toBe(false);
    expect(choseUmbra.state.replacements.some((effect) => effect.id === regenId)).toBe(true);
    expect(eventsOfType(choseUmbra.events, 'permanentRegenerated')).toEqual([]);

    // 2. Choose regeneration: spends shield, taps Bear, keeps Mammoth Umbra attached.
    const choseRegen = destroyPermanent(
      beginTrace(shielded.state),
      bear,
      'destroyEffect',
      undefined,
      chooseInOrder([regenId]),
    );
    expect(choseRegen.state.battlefield).toContain(bear);
    expect(lookupObject(choseRegen.state.objects, bear)?.tapped).toBe(true);
    expect(choseRegen.state.battlefield).toContain(named(choseRegen.state, 'Mammoth Umbra'));
    expect(choseRegen.state.replacements).toEqual([]);
    expect(eventsOfType(choseRegen.events, 'permanentRegenerated')).toHaveLength(1);

    // 3. "Can't be regenerated" excludes the shield even if chooser prefers it: Umbra armor applies and shield stays unspent.
    const noRegen = destroyPermanent(
      beginTrace(shielded.state),
      bear,
      'destroyEffect',
      true,
      chooseInOrder([regenId, umbraId]),
    );
    expect(noRegen.state.battlefield).toContain(bear);
    expect(inGraveyardOf(noRegen.state, 0, 'Mammoth Umbra')).toBe(true);
    expect(noRegen.state.replacements.some((effect) => effect.id === regenId)).toBe(true);
  });

  it('saves the host on simultaneous destruction of Aura and host regardless of battlefield order', () => {
    // Construct a board where the Aura appears BEFORE its host in `state.battlefield`:
    // Bear enters first, Hyena Umbra attaches to Bear, Lion enters later, then Hyena Umbra moves onto Lion.
    const start = setup([{ card: BEAR, controller: 0 }], [[HYENA_UMBRA, LION, PLANAR_CLEANSING], []]);
    const bear = named(start.state, 'Runeclaw Bear');
    const onBear = castOn(start, 0, HYENA_UMBRA, bear);
    const aura = named(onBear.state, 'Hyena Umbra');
    const withLion = castOn(onBear, 0, LION);
    const lion = named(withLion.state, 'Silvercoat Lion');
    const moved = attachAuraTo(beginTrace(withLion.state), aura, lion);

    // Verify Aura genuinely precedes Lion in battlefield order!
    expect(moved.state.battlefield.indexOf(aura)).toBeLessThan(moved.state.battlefield.indexOf(lion));

    // Planar Cleansing destroys all nonland permanents simultaneously (Bear, Hyena Umbra, Lion).
    const swept = castOn({ ...withLion, state: moved.state }, 0, PLANAR_CLEANSING);
    expect(swept.state.battlefield).toContain(lion);
    expect(inGraveyardOf(swept.state, 0, 'Hyena Umbra')).toBe(true);
    expect(inGraveyardOf(swept.state, 0, 'Runeclaw Bear')).toBe(true);
    expect(eventsOfType(swept.events, 'permanentDestroyed').filter((e) => e.oid === aura)).toHaveLength(1);

    // Also verify creature-only Wrath of God (noRegenerate) with two Umbra Auras destroys only one Aura.
    const wrathStart = setup([{ card: BEAR, controller: 0 }], [[HYENA_UMBRA, SPIDER_UMBRA, WRATH], []]);
    const wBear = named(wrathStart.state, 'Runeclaw Bear');
    const wBoth = castOn(castOn(wrathStart, 0, HYENA_UMBRA, wBear), 0, SPIDER_UMBRA, wBear);
    const wDone = castOn(wBoth, 0, WRATH);
    expect(wDone.state.battlefield).toContain(wBear);
    expect(wDone.state.players[0].graveyard).toHaveLength(2); // Wrath + exactly one Umbra Aura
    expect(wDone.state.battlefield.filter((oid) => attachmentOf(wDone.state, oid) === wBear)).toHaveLength(1);
  });

  it('runs controls from both seats including opposing ownership of multiple Umbra Auras', () => {
    for (const [hostSeat, auraSeat] of [
      [0, 1],
      [1, 0],
    ] as const) {
      const hands: [Card[], Card[]] = [[], []];
      hands[auraSeat] = [HYENA_UMBRA, SPIDER_UMBRA];
      const start = setup([{ card: BEAR, controller: hostSeat }], hands, auraSeat);
      const bear = named(start.state, 'Runeclaw Bear');
      const withBoth = castOn(castOn(start, auraSeat, HYENA_UMBRA, bear), auraSeat, SPIDER_UMBRA, bear);
      const hyena = named(withBoth.state, 'Hyena Umbra');
      const spider = named(withBoth.state, 'Spider Umbra');
      const replacements = umbraArmorReplacementsFor(withBoth.state, bear);
      const spiderId = replacements.find((effect) => effect.sourceOid === spider)!.id;

      expect(affectedPlayerFor(withBoth.state, { kind: 'destroy', oid: bear })).toBe(hostSeat);

      let chooserSeat: PlayerId | undefined;
      const done = destroyPermanents(
        beginTrace(withBoth.state),
        [{ oid: bear, reason: 'destroyEffect' }],
        (candidates, affected, event) => {
          chooserSeat = affected;
          return chooseInOrder([spiderId])(candidates, affected, event);
        },
      );

      expect(chooserSeat).toBe(hostSeat);
      expect(done.state.battlefield).toContain(bear);
      // Destroyed Aura goes to its OWNER's graveyard (auraSeat), not hostSeat!
      expect(inGraveyardOf(done.state, auraSeat, 'Spider Umbra')).toBe(true);
      expect(inGraveyardOf(done.state, hostSeat, 'Spider Umbra')).toBe(false);
      // The unchosen Aura remains attached to the host.
      expect(attachmentOf(done.state, hyena)).toBe(bear);
    }
  });

  it('replays deterministically across casting an Umbra Aura and surviving lethal combat', () => {
    const initial = setup(
      [
        { card: BEAR, controller: 0 },
        { card: FIRST_STRIKE_BRUTE, controller: 1 },
      ],
      [[HYENA_UMBRA], []],
    );
    const bear = named(initial.state, 'Runeclaw Bear');
    const brute = named(initial.state, 'Youthful Knight');
    const hyenaOid = initial.state.players[0].hand[0]!;

    const actions: Action[] = [];
    const record = (current: ReduceResult, action: Action): ReduceResult => {
      actions.push(action);
      return apply(current, action);
    };

    let current = record(initial, {
      type: 'castSpell',
      player: 0,
      oid: hyenaOid,
      targets: [{ kind: 'permanent', oid: bear }],
    });
    for (let guard = 0; guard < 30; guard += 1) {
      const decision = pendingDecision(current.state);
      if (decision === null || current.state.turn.step === 'postcombatMain') break;
      if (decision.kind === 'declareAttackers') {
        current = record(current, {
          type: 'declareAttackers',
          player: 0,
          attackers: [{ oid: bear, defender: 1 }],
        });
      } else if (decision.kind === 'declareBlockers') {
        current = record(current, {
          type: 'declareBlockers',
          player: 1,
          blocks: [{ blocker: brute, attacker: bear }],
        });
      } else if (decision.kind === 'priority') {
        current = record(current, { type: 'passPriority', player: decision.player });
      } else {
        throw new Error(`unexpected decision ${decision.kind}`);
      }
    }

    expect(current.state.battlefield).toContain(bear);
    expect(lookupObject(current.state.objects, bear)?.damage).toBe(0);
    expect(inGraveyardOf(current.state, 0, 'Hyena Umbra')).toBe(true);

    // Replay the exact action log from initial.state and verify bit-for-bit determinism.
    let replayed: ReduceResult = { state: initial.state, events: [] };
    const replayedEvents = [];
    for (const action of actions) {
      replayed = reduce(replayed.state, action);
      replayedEvents.push(...replayed.events);
    }
    expect(canonicalJson(replayed.state)).toBe(canonicalJson(current.state));
    expect(
      eventsOfType(replayedEvents, 'replacementApplied').some((event) => event.event === 'destroy'),
    ).toBe(true);
  });
});
