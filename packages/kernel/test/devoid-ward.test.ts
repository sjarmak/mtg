/** CR 702.114a Devoid and CR 702.21a Ward rules execution in the kernel. */
import { describe, expect, it } from 'vitest';
import { cardColorIdentity, parseCard, type AbilityInput, type KeywordAbility } from '@mtg/dsl';
import type { ObjectId, ReduceResult } from '@mtg/kernel';
import { colorsOf, devotionAmount, eventsOfType, lookupObject, pendingDecision, scenario } from '@mtg/kernel';
import { artifact, creature, FOREST, instant, lands, MOUNTAIN } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

function passUntilNotPriority(from: ReduceResult): ReduceResult {
  let current = from;
  for (let guard = 0; guard < 40; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision === null || decision.kind !== 'priority') return current;
    if (current.state.stack.length === 0) return current;
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  throw new Error('stack did not settle');
}

describe('CR 702.114a Devoid in the kernel', () => {
  const devoidCreature = parseCard({
    kind: 'creature',
    id: 'tst-devoid-eldrazi',
    name: 'Void Drone',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 2, R: 1 },
    colors: [],
    devoid: true,
    subtypes: ['Eldrazi', 'Drone'],
    power: 3,
    toughness: 2,
  });

  const devoidBolt = parseCard({
    kind: 'instant',
    id: 'tst-devoid-bolt',
    name: 'Void Spark',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 2 },
    manaCost: { R: 1 },
    colors: [],
    devoid: true,
    effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
  });

  it('is colorless in every zone while preserving its colored mana cost, color identity, and devotion', () => {
    expect(cardColorIdentity(devoidCreature)).toEqual(['R']);
    expect(cardColorIdentity(devoidBolt)).toEqual(['R']);

    const exileSpell = instant(
      'Banish Probe',
      [{ kind: 'exileTarget', target: { kind: 'targetCreature' } }],
      {},
    );
    const start = scenario({
      battlefield: [
        { card: devoidCreature, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
      hands: [[devoidBolt, exileSpell], []],
      graveyards: [[devoidCreature], []],
      libraries: [[devoidCreature], []],
    });

    const bfOid = oidOf(start.state, 'Void Drone');
    const handOid = handOidOf(start.state, 0, 'Void Spark');
    const gyOid = start.state.players[0].graveyard[0]!;
    const libOid = start.state.players[0].library[0]!;

    expect(colorsOf(start.state, bfOid)).toEqual([]);
    expect(colorsOf(start.state, handOid)).toEqual([]);
    expect(colorsOf(start.state, gyOid)).toEqual([]);
    expect(colorsOf(start.state, libOid)).toEqual([]);
    // CR 700.5: Devotion reads mana symbols in mana costs, so Devoid still counts toward devotion.
    expect(devotionAmount(start.state, 0, 'R')).toBe(1);

    // Cast Void Spark onto the stack and verify it is colorless on the stack too.
    const cast = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: handOid,
      targets: [{ kind: 'player', player: 1 }],
    });
    expect(colorsOf(cast.state, handOid)).toEqual([]);

    // Exile Void Drone and verify it is colorless in exile too.
    const banished = passUntilNotPriority(
      apply(start, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(start.state, 0, 'Banish Probe'),
        targets: [{ kind: 'permanent', oid: bfOid }],
      }),
    );
    expect(lookupObject(banished.state.objects, bfOid)?.zone).toBe('exile');
    expect(colorsOf(banished.state, bfOid)).toEqual([]);
  });

  it('bypasses protection from red because the Devoid spell is colorless', () => {
    const proRed = parseCard({
      kind: 'creature',
      id: 'tst-pro-red',
      name: 'Silver Knight Probe',
      rarity: 'uncommon',
      set: { code: 'TST', collectorNumber: 3 },
      manaCost: { W: 2 },
      colors: ['W'],
      subtypes: ['Human', 'Knight'],
      power: 2,
      toughness: 2,
      keywordAbilities: [{ kind: 'protection', quality: { kind: 'color', color: 'R' } }],
    });

    const start = scenario({
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: proRed, controller: 1 },
      ],
      hands: [[devoidBolt], []],
    });
    const knightOid = oidOf(start.state, 'Silver Knight Probe');
    const boltOid = handOidOf(start.state, 0, 'Void Spark');
    const cast = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: boltOid,
      targets: [{ kind: 'permanent', oid: knightOid }],
    });
    const settled = passUntilNotPriority(cast);
    expect(lookupObject(settled.state.objects, knightOid)?.zone).toBe('graveyard');
  });

  it('allows layer-5 color-changing effects to grant a color on top of Devoid (CR 613.3)', () => {
    const paintGreen = instant(
      'Green Wash',
      [{ kind: 'setColorsUntilEndOfTurn', colors: ['G'], target: { kind: 'targetCreature' } }],
      {},
    );
    const start = scenario({
      battlefield: [{ card: devoidCreature, controller: 0 }],
      hands: [[paintGreen], []],
    });
    const droneOid = oidOf(start.state, 'Void Drone');
    const spellOid = handOidOf(start.state, 0, 'Green Wash');
    expect(colorsOf(start.state, droneOid)).toEqual([]);
    const cast = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: spellOid,
      targets: [{ kind: 'permanent', oid: droneOid }],
    });
    const settled = passUntilNotPriority(cast);
    expect(colorsOf(settled.state, droneOid)).toEqual(['G']);
  });
});

describe('CR 702.21a Ward in the kernel', () => {
  function wardCreature(name: string, wards: readonly KeywordAbility[]) {
    return parseCard({
      kind: 'creature',
      id: `tst-${name.toLowerCase().replace(/[^a-z0-9]+/gu, '-')}`,
      name,
      rarity: 'uncommon',
      set: { code: 'TST', collectorNumber: 10 },
      manaCost: { generic: 2, U: 1 },
      colors: ['U'],
      power: 3,
      toughness: 3,
      keywordAbilities: [...wards],
    });
  }

  function castTargetSpell(
    defenderCard: ReturnType<typeof parseCard>,
    opts: {
      readonly payerLands?: number;
      readonly payerLife?: number;
      readonly extraHand?: readonly ReturnType<typeof parseCard>[];
      readonly uncounterable?: boolean;
      readonly selfTarget?: boolean;
    } = {},
  ): { readonly paused: ReduceResult; readonly targetOid: ObjectId; readonly spellOid: ObjectId } {
    const spell = parseCard({
      kind: 'instant',
      id: 'tst-poke',
      name: 'Poke',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 11 },
      manaCost: {},
      colors: [],
      ...(opts.uncounterable === true ? { cannotBeCountered: true as const } : {}),
      effects: [{ kind: 'tapPermanent', target: { kind: 'targetPermanent' } }],
    });
    const start = scenario({
      life: [opts.payerLife ?? 20, 20],
      battlefield: [
        { card: defenderCard, controller: opts.selfTarget === true ? 0 : 1 },
        ...lands(FOREST, opts.payerLands ?? 0).map((card) => ({ card, controller: 0 as const })),
      ],
      hands: [[spell, ...(opts.extraHand ?? [])], []],
    });
    const targetOid = oidOf(start.state, defenderCard.name);
    const spellOid = handOidOf(start.state, 0, 'Poke');
    const cast = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: spellOid,
      targets: [{ kind: 'permanent', oid: targetOid }],
    });
    return { paused: passUntilNotPriority(cast), targetOid, spellOid };
  }

  it('Ward {2}: lets spell resolve when paid, counters when declined or unaffordable', () => {
    const sentinel = wardCreature('Ward Sentinel', [
      { kind: 'ward', mana: { generic: 2, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false } },
    ]);

    // Payable & paid: spell resolves and taps sentinel
    const payable = castTargetSpell(sentinel, { payerLands: 2 });
    const ask = pendingDecision(payable.paused.state);
    if (ask?.kind !== 'unless') throw new Error('expected Ward unless decision');
    expect(ask.player).toBe(0);
    expect(ask.cost.generic).toBe(2);
    const paid = passUntilNotPriority(
      apply(payable.paused, { type: 'answerUnless', player: 0, oid: ask.oid, pay: true }),
    );
    expect(lookupObject(paid.state.objects, payable.targetOid)?.tapped).toBe(true);
    expect(eventsOfType(paid.events, 'spellCountered')).toHaveLength(0);

    // Payable & declined: spell is countered and sentinel stays untapped
    const declined = passUntilNotPriority(
      apply(payable.paused, { type: 'answerUnless', player: 0, oid: ask.oid, pay: false }),
    );
    expect(lookupObject(declined.state.objects, payable.targetOid)?.tapped).toBe(false);
    expect(eventsOfType(declined.events, 'spellCountered').map((e) => e.oid)).toContain(payable.spellOid);

    // Unaffordable: automatically countered without asking
    const broke = castTargetSpell(sentinel, { payerLands: 1 });
    expect(pendingDecision(broke.paused.state)?.kind).toBe('priority');
    expect(lookupObject(broke.paused.state.objects, broke.targetOid)?.tapped).toBe(false);
    expect(eventsOfType(broke.paused.events, 'spellCountered').map((e) => e.oid)).toContain(broke.spellOid);
  });

  it('does not trigger when targeted by its own controller', () => {
    const sentinel = wardCreature('Friendly Ward', [
      { kind: 'ward', mana: { generic: 2, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false } },
    ]);
    const own = castTargetSpell(sentinel, { payerLands: 0, selfTarget: true });
    expect(pendingDecision(own.paused.state)?.kind).toBe('priority');
    expect(lookupObject(own.paused.state.objects, own.targetOid)?.tapped).toBe(true);
  });

  it('triggers on opposing activated abilities and respects uncounterable spells (CR 101.2)', () => {
    const sentinel = wardCreature('Ability Ward', [
      { kind: 'ward', mana: { generic: 2, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false } },
    ]);
    const tapper = artifact('Tapper', { generic: 0 }, [
      {
        kind: 'activated',
        cost: { mana: {}, tapSelf: true },
        effects: [{ kind: 'tapPermanent', target: { kind: 'targetCreature' } }],
      } satisfies AbilityInput,
    ]);
    const start = scenario({
      battlefield: [
        { card: tapper, controller: 0 },
        { card: sentinel, controller: 1 },
      ],
    });
    const tapperOid = oidOf(start.state, 'Tapper');
    const sentinelOid = oidOf(start.state, 'Ability Ward');
    const activated = apply(start, {
      type: 'activateAbility',
      player: 0,
      oid: tapperOid,
      abilityIndex: 0,
      targets: [{ kind: 'permanent', oid: sentinelOid }],
      sacrifices: [],
    });
    const settled = passUntilNotPriority(activated);
    expect(lookupObject(settled.state.objects, sentinelOid)?.tapped).toBe(false);

    // Uncounterable spell: Ward triggers, payer declines (or cannot pay), spell still resolves!
    const uncounterable = castTargetSpell(sentinel, { payerLands: 0, uncounterable: true });
    expect(lookupObject(uncounterable.paused.state.objects, uncounterable.targetOid)?.tapped).toBe(true);
  });

  it('Ward—Pay 3 life: deducts 3 life when paid, auto-counters when life < 3', () => {
    const lifeWard = wardCreature('Life Ward', [{ kind: 'ward', payLife: 3 }]);
    const payable = castTargetSpell(lifeWard, { payerLife: 10 });
    const ask = pendingDecision(payable.paused.state);
    if (ask?.kind !== 'unless') throw new Error('expected life Ward decision');
    expect(ask.lifeCost).toBe(3);
    const paid = passUntilNotPriority(
      apply(payable.paused, { type: 'answerUnless', player: 0, oid: ask.oid, pay: true }),
    );
    expect(paid.state.players[0].life).toBe(7);
    expect(lookupObject(paid.state.objects, payable.targetOid)?.tapped).toBe(true);

    const lowLife = castTargetSpell(lifeWard, { payerLife: 2 });
    expect(lowLife.paused.state.players[0].life).toBe(2);
    expect(lookupObject(lowLife.paused.state.objects, lowLife.targetOid)?.tapped).toBe(false);
  });

  it('Ward—Discard a card: auto-counters with empty hand, auto-discards 1-card hand, asks choice for 2+ cards', () => {
    const discardWard = wardCreature('Discard Ward', [{ kind: 'ward', discardCards: 1 }]);
    const fillerA = creature('Filler A', 1, 1);
    const fillerB = creature('Filler B', 2, 2);

    // 0 cards left in hand after casting Poke -> auto-countered
    const empty = castTargetSpell(discardWard);
    expect(lookupObject(empty.paused.state.objects, empty.targetOid)?.tapped).toBe(false);

    // 1 card left in hand -> asks unless; paying discards that card automatically
    const oneCard = castTargetSpell(discardWard, { extraHand: [fillerA] });
    const askOne = pendingDecision(oneCard.paused.state);
    if (askOne?.kind !== 'unless') throw new Error('expected discard Ward decision');
    expect(askOne.discardCards).toBe(1);
    const paidOne = passUntilNotPriority(
      apply(oneCard.paused, { type: 'answerUnless', player: 0, oid: askOne.oid, pay: true }),
    );
    expect(paidOne.state.players[0].hand).toHaveLength(0);
    expect(lookupObject(paidOne.state.objects, oneCard.targetOid)?.tapped).toBe(true);

    // 2 cards left in hand -> asks unless; paying raises handDiscard choice
    const twoCards = castTargetSpell(discardWard, { extraHand: [fillerA, fillerB] });
    const askTwo = pendingDecision(twoCards.paused.state);
    if (askTwo?.kind !== 'unless') throw new Error('expected discard Ward decision');
    const afterPay = apply(twoCards.paused, { type: 'answerUnless', player: 0, oid: askTwo.oid, pay: true });
    const discardChoice = pendingDecision(afterPay.state);
    if (discardChoice?.kind !== 'handDiscard') throw new Error('expected handDiscard choice for Ward');
    const fillerAOid = handOidOf(afterPay.state, 0, 'Filler A');
    const finished = passUntilNotPriority(
      apply(afterPay, { type: 'chooseDiscards', player: 0, oids: [fillerAOid] }),
    );
    expect(finished.state.players[0].hand).toHaveLength(1);
    expect(lookupObject(finished.state.objects, fillerAOid)?.zone).toBe('graveyard');
    expect(lookupObject(finished.state.objects, twoCards.targetOid)?.tapped).toBe(true);
  });

  it('supports compound Ward—{2}, Pay 2 life, multiple Ward instances (CR 702.21c), and noncreature Ward', () => {
    const compound = wardCreature('Compound Ward', [
      { kind: 'ward', mana: { generic: 2, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false }, payLife: 2 },
    ]);
    const res = castTargetSpell(compound, { payerLands: 2, payerLife: 10 });
    const ask = pendingDecision(res.paused.state);
    if (ask?.kind !== 'unless') throw new Error('expected compound Ward decision');
    expect(ask.cost.generic).toBe(2);
    expect(ask.lifeCost).toBe(2);
    const paid = passUntilNotPriority(
      apply(res.paused, { type: 'answerUnless', player: 0, oid: ask.oid, pay: true }),
    );
    expect(paid.state.players[0].life).toBe(8);
    expect(lookupObject(paid.state.objects, res.targetOid)?.tapped).toBe(true);

    // Multiple Ward instances (CR 702.21c): Ward {1} + Ward—Pay 2 life
    const multi = wardCreature('Double Ward', [
      { kind: 'ward', mana: { generic: 1, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false } },
      { kind: 'ward', payLife: 2 },
    ]);
    const twoTriggers = castTargetSpell(multi, { payerLands: 1, payerLife: 10 });
    const firstAsk = pendingDecision(twoTriggers.paused.state);
    if (firstAsk?.kind !== 'unless') throw new Error('expected first Ward decision');
    const afterFirst = passUntilNotPriority(
      apply(twoTriggers.paused, { type: 'answerUnless', player: 0, oid: firstAsk.oid, pay: true }),
    );
    const secondAsk = pendingDecision(afterFirst.state);
    if (secondAsk?.kind !== 'unless') throw new Error('expected second Ward decision');
    const afterSecond = passUntilNotPriority(
      apply(afterFirst, { type: 'answerUnless', player: 0, oid: secondAsk.oid, pay: true }),
    );
    expect(afterSecond.state.players[0].life).toBe(8);
    expect(lookupObject(afterSecond.state.objects, twoTriggers.targetOid)?.tapped).toBe(true);

    // Noncreature permanent with Ward (Artifact)
    const wardArtifact = parseCard({
      kind: 'artifact',
      id: 'tst-warded-chalice',
      name: 'Warded Chalice',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 12 },
      manaCost: { generic: 2 },
      colors: [],
      keywordAbilities: [{ kind: 'ward', mana: { generic: 2 } }],
    });
    const artifactAttempt = castTargetSpell(wardArtifact, { payerLands: 0 });
    expect(lookupObject(artifactAttempt.paused.state.objects, artifactAttempt.targetOid)?.tapped).toBe(false);
    expect(eventsOfType(artifactAttempt.paused.events, 'spellCountered').map((e) => e.oid)).toContain(
      artifactAttempt.spellOid,
    );
  });
});
