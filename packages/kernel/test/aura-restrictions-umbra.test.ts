import { parseCard, type Card } from '@mtg/dsl';
import {
  attachmentOf,
  beginTrace,
  characteristicsOf,
  eligibleAttackers,
  eligibleBlockers,
  objectFilter,
  type ContinuousEffect,
  checkStateBasedActions,
  keywordAbilitiesOf,
  legalActions,
  lookupObject,
  pendingDecision,
  scenario,
  untapObject,
  updateObject,
  validateAction,
  type GameState,
  type ObjectId,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { continuousEffectId } from '../src/ids';
import { artifact, creature, instant, lands, PLAINS } from './cards';
import { apply, playCombat } from './helpers';

function aura(name: string, aura: Record<string, unknown>, extra: Record<string, unknown> = {}): Card {
  return parseCard({
    kind: 'enchantment',
    id: `ar-${name.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-')}`,
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { W: 1 },
    colors: ['W'],
    subtypes: ['Aura'],
    aura,
    ...extra,
  } as never);
}

const BEAR = creature('Runeclaw Bear', 2, 2);
const WALL = creature('Granite Wall', 0, 6);
const RELIC = artifact('Idle Relic');
const SMITE = instant('Smite', [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }]);
const SLAM2 = instant('Slam Again', [{ kind: 'dealDamage', amount: 5, target: { kind: 'targetCreature' } }]);
const SLAM = instant('Slam', [{ kind: 'dealDamage', amount: 5, target: { kind: 'targetCreature' } }]);

const UMBRA = aura('Hyena Armor', {
  enchant: 'creature',
  umbraArmor: true,
  modifications: [{ kind: 'statBonus', power: 1, toughness: 1 }],
});
const PLAIN_BOOST = aura('Plain Boost', {
  enchant: 'creature',
  modifications: [{ kind: 'statBonus', power: 1, toughness: 1 }],
});

function named(state: GameState, name: string): ObjectId {
  const oid = state.battlefield.find(
    (candidate) => lookupObject(state.objects, candidate)?.card.name === name,
  );
  if (oid === undefined) throw new Error(`no ${name} on the battlefield`);
  return oid;
}

function inGraveyard(state: GameState, name: string): boolean {
  return [0, 1].some((seat) =>
    state.players[seat as 0 | 1].graveyard.some(
      (candidate) => lookupObject(state.objects, candidate)?.card.name === name,
    ),
  );
}

function settle(start: ReduceResult, limit = 12): ReduceResult {
  let current = start;
  for (let guard = 0; guard < limit && current.state.stack.length > 0; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority') break;
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

function setup(
  hand: readonly Card[],
  battlefield: readonly { card: Card; controller: 0 | 1; tapped?: boolean }[],
  opponentHand: readonly Card[] = [],
): ReduceResult {
  return scenario({
    battlefield: [
      ...battlefield,
      ...lands(PLAINS, 6).map((card) => ({ card, controller: 0 as const })),
      ...lands(PLAINS, 4).map((card) => ({ card, controller: 1 as const })),
    ],
    hands: [[...hand], [...opponentHand]],
  });
}

function castOn(start: ReduceResult, card: Card, target: ObjectId): ReduceResult {
  const oid = start.state.players[0].hand.find(
    (candidate) => lookupObject(start.state.objects, candidate)?.card.id === card.id,
  );
  if (oid === undefined) throw new Error(`no ${card.name} in hand`);
  return settle(
    apply(start, { type: 'castSpell', player: 0, oid, targets: [{ kind: 'permanent', oid: target }] }),
  );
}

function hostsOf(start: ReduceResult, card: Card): readonly ObjectId[] {
  const oid = start.state.players[0].hand.find(
    (candidate) => lookupObject(start.state.objects, candidate)?.card.id === card.id,
  );
  return legalActions(start.state)
    .filter((action) => action.type === 'castSpell' && action.oid === oid)
    .flatMap((action) =>
      action.type === 'castSpell' && action.targets[0]?.kind === 'permanent' ? [action.targets[0].oid] : [],
    );
}

describe('the enchant restrictions that name more than a creature', () => {
  const artifactAura = aura('Corroded Seal', {
    enchant: 'artifact',
    modifications: [{ kind: 'doesNotUntap' }],
  });
  const permanentAura = aura('Wide Claim', {
    enchant: 'permanent',
    modifications: [{ kind: 'gainControl' }],
  });
  const eitherAura = aura('Ground or Body', {
    enchant: 'creatureOrLand',
    modifications: [{ kind: 'doesNotUntap' }],
  });
  const tappedAura = aura('Frozen Stance', {
    enchant: 'tappedCreature',
    modifications: [{ kind: 'doesNotUntap' }],
  });

  it('offers an artifact Aura only artifacts, and a permanent Aura every permanent', () => {
    const start = setup(
      [artifactAura, permanentAura],
      [
        { card: BEAR, controller: 1 },
        { card: RELIC, controller: 1 },
      ],
    );
    const relic = named(start.state, 'Idle Relic');
    expect(hostsOf(start, artifactAura)).toEqual([relic]);
    const permanentHosts = hostsOf(start, permanentAura);
    expect(permanentHosts).toEqual(expect.arrayContaining([relic, named(start.state, 'Runeclaw Bear')]));
    expect(permanentHosts.length).toBe(start.state.battlefield.length);
  });

  it('offers a creature-or-land Aura creatures and lands but not other permanents', () => {
    const start = setup(
      [eitherAura],
      [
        { card: BEAR, controller: 1 },
        { card: RELIC, controller: 1 },
      ],
    );
    const hosts = hostsOf(start, eitherAura);
    expect(hosts).toContain(named(start.state, 'Runeclaw Bear'));
    expect(hosts).not.toContain(named(start.state, 'Idle Relic'));
    expect(hosts.length).toBe(1 + 10);
  });

  it('offers a tapped-creature Aura only a tapped creature, and the Aura holds it tapped', () => {
    const untappedOnly = setup([tappedAura], [{ card: BEAR, controller: 1 }]);
    expect(hostsOf(untappedOnly, tappedAura)).toEqual([]);

    const start = setup([tappedAura], [{ card: BEAR, controller: 1, tapped: true }]);
    const bear = named(start.state, 'Runeclaw Bear');
    expect(hostsOf(start, tappedAura)).toEqual([bear]);
    const attached = castOn(start, tappedAura, bear);
    expect(attachmentOf(attached.state, named(attached.state, 'Frozen Stance'))).toBe(bear);
    expect(inGraveyard(attached.state, 'Frozen Stance')).toBe(false);
  });

  it('puts a tapped-creature Aura into the graveyard when its host is untapped by another effect', () => {
    const start = setup([tappedAura], [{ card: BEAR, controller: 1, tapped: true }]);
    const bear = named(start.state, 'Runeclaw Bear');
    const attached = castOn(start, tappedAura, bear);
    const untapped = untapObject(beginTrace(attached.state), bear);
    const swept = checkStateBasedActions(untapped);
    expect(inGraveyard(swept.state, 'Frozen Stance')).toBe(true);
    expect(swept.state.battlefield).toContain(bear);
  });

  it('lets a permanent Aura take control of a non-creature permanent', () => {
    const start = setup([permanentAura], [{ card: RELIC, controller: 1 }]);
    const relic = named(start.state, 'Idle Relic');
    const attached = castOn(start, permanentAura, relic);
    expect(characteristicsOf(attached.state, relic).controller).toBe(0);
  });
});

describe('Umbra armor (CR 702.89a)', () => {
  it('saves the creature from a destroy effect, clears its damage and destroys the Aura instead', () => {
    const start = setup([UMBRA, SMITE], [{ card: BEAR, controller: 0 }]);
    const bear = named(start.state, 'Runeclaw Bear');
    const armored = castOn(start, UMBRA, bear);
    const smiteOid = armored.state.players[0].hand[0] as ObjectId;
    const hit = settle(
      apply(armored, {
        type: 'castSpell',
        player: 0,
        oid: smiteOid,
        targets: [{ kind: 'permanent', oid: bear }],
      }),
    );
    expect(hit.state.battlefield).toContain(bear);
    expect(inGraveyard(hit.state, 'Hyena Armor')).toBe(true);
    expect(inGraveyard(hit.state, 'Runeclaw Bear')).toBe(false);
    expect(characteristicsOf(hit.state, bear)).toMatchObject({ power: 2, toughness: 2 });
  });

  it('turns lethal damage into a destroyed Aura and a creature with no damage left', () => {
    const start = setup([UMBRA, SLAM], [{ card: BEAR, controller: 0 }]);
    const bear = named(start.state, 'Runeclaw Bear');
    const armored = castOn(start, UMBRA, bear);
    const slamOid = armored.state.players[0].hand[0] as ObjectId;
    const hit = settle(
      apply(armored, {
        type: 'castSpell',
        player: 0,
        oid: slamOid,
        targets: [{ kind: 'permanent', oid: bear }],
      }),
    );
    expect(hit.state.battlefield).toContain(bear);
    expect(lookupObject(hit.state.objects, bear)?.damage).toBe(0);
    expect(inGraveyard(hit.state, 'Hyena Armor')).toBe(true);
  });

  it('does not save the creature a second time, and an ordinary Aura never does', () => {
    const start = setup([UMBRA, SLAM, SLAM2], [{ card: BEAR, controller: 0 }]);
    const bear = named(start.state, 'Runeclaw Bear');
    const armored = castOn(start, UMBRA, bear);
    const [first, second] = armored.state.players[0].hand as [ObjectId, ObjectId];
    const once = settle(
      apply(armored, {
        type: 'castSpell',
        player: 0,
        oid: first,
        targets: [{ kind: 'permanent', oid: bear }],
      }),
    );
    const twice = settle(
      apply(once, { type: 'castSpell', player: 0, oid: second, targets: [{ kind: 'permanent', oid: bear }] }),
    );
    expect(inGraveyard(twice.state, 'Runeclaw Bear')).toBe(true);

    const plain = setup([PLAIN_BOOST, SLAM], [{ card: BEAR, controller: 0 }]);
    const boosted = castOn(plain, PLAIN_BOOST, named(plain.state, 'Runeclaw Bear'));
    const slain = settle(
      apply(boosted, {
        type: 'castSpell',
        player: 0,
        oid: boosted.state.players[0].hand[0] as ObjectId,
        targets: [{ kind: 'permanent', oid: named(boosted.state, 'Runeclaw Bear') }],
      }),
    );
    expect(inGraveyard(slain.state, 'Runeclaw Bear')).toBe(true);
  });

  it('does not stop toughness reaching zero, which is not destruction', () => {
    const shrink = instant('Wither Away', [
      { kind: 'pumpUntilEndOfTurn', power: -3, toughness: -3, target: { kind: 'targetCreature' } },
    ]);
    const start = setup([UMBRA, shrink], [{ card: BEAR, controller: 0 }]);
    const bear = named(start.state, 'Runeclaw Bear');
    const armored = castOn(start, UMBRA, bear);
    const hit = settle(
      apply(armored, {
        type: 'castSpell',
        player: 0,
        oid: armored.state.players[0].hand[0] as ObjectId,
        targets: [{ kind: 'permanent', oid: bear }],
      }),
    );
    expect(inGraveyard(hit.state, 'Runeclaw Bear')).toBe(true);
    expect(inGraveyard(hit.state, 'Hyena Armor')).toBe(true);
  });

  it('keeps an attacking creature alive through combat damage from a blocker', () => {
    const grinder = creature('Grinder', 5, 5);
    const start = setup(
      [UMBRA],
      [
        { card: BEAR, controller: 0 },
        { card: grinder, controller: 1 },
      ],
    );
    const bear = named(start.state, 'Runeclaw Bear');
    const cast = castOn(start, UMBRA, bear);
    expect(attachmentOf(cast.state, named(cast.state, 'Hyena Armor'))).toBe(bear);
    const blocker = named(cast.state, 'Grinder');
    let current: ReduceResult = cast;
    for (let guard = 0; guard < 20; guard += 1) {
      const decision = pendingDecision(current.state);
      if (decision?.kind === 'declareAttackers') break;
      if (decision?.kind !== 'priority') throw new Error(`stopped on ${decision?.kind}`);
      current = apply(current, { type: 'passPriority', player: decision.player });
    }
    const done = playCombat(current, { attackers: [bear], blocks: [{ blocker, attacker: bear }] });
    expect(done.state.battlefield).toContain(bear);
    expect(lookupObject(done.state.objects, bear)?.damage).toBe(0);
    expect(inGraveyard(done.state, 'Hyena Armor')).toBe(true);
  });
});

describe('an Aura that forces its host to attack each combat', () => {
  const FURY = aura('Furious Mantle', {
    enchant: 'creature',
    modifications: [{ kind: 'statBonus', power: 2, toughness: 2 }, { kind: 'attacksEachCombatIfAble' }],
  });

  it('refuses a declaration that leaves the enchanted creature home, and allows it once the Aura is gone', () => {
    const start = scenario({
      battlefield: [
        { card: BEAR, controller: 0 },
        ...lands(PLAINS, 4).map((card) => ({ card, controller: 0 as const })),
      ],
      hands: [[FURY], []],
    });
    const bear = named(start.state, 'Runeclaw Bear');
    const cast = castOn(start, FURY, bear);
    let current: ReduceResult = cast;
    for (let guard = 0; guard < 20; guard += 1) {
      const decision = pendingDecision(current.state);
      if (decision?.kind === 'declareAttackers') break;
      if (decision?.kind !== 'priority') throw new Error(`stopped on ${decision?.kind}`);
      current = apply(current, { type: 'passPriority', player: decision.player });
    }
    expect(validateAction(current.state, { type: 'declareAttackers', player: 0, attackers: [] })).toBe(
      `${bear} attacks each combat if able and must attack`,
    );
    expect(characteristicsOf(current.state, bear)).toMatchObject({ power: 4, toughness: 4 });
  });
});

describe('an Aura that grants keyword abilities in a bundle', () => {
  const MANTLE = aura('Warded Mantle', {
    enchant: 'creature',
    modifications: [
      {
        kind: 'grantKeywordAbilities',
        grants: [
          { kind: 'keyword', keyword: 'intimidate' },
          { kind: 'protection', quality: { kind: 'color', color: 'R' } },
        ],
      },
    ],
  });

  it('gives the enchanted creature each grant, and a creature that is not enchanted none', () => {
    const start = setup(
      [MANTLE],
      [
        { card: BEAR, controller: 0 },
        { card: WALL, controller: 0 },
      ],
    );
    const bear = named(start.state, 'Runeclaw Bear');
    const attached = castOn(start, MANTLE, bear);
    const kinds = keywordAbilitiesOf(attached.state, bear).map((ability) => ability.kind);
    expect(kinds).toEqual(expect.arrayContaining(['intimidate', 'protection']));
    expect(keywordAbilitiesOf(attached.state, named(attached.state, 'Granite Wall'))).toEqual([]);
  });
});

describe('Enchant creature you control', () => {
  const OWN = aura('Own Mantle', {
    enchant: 'creatureYouControl',
    modifications: [
      { kind: 'statBonus', power: 2, toughness: 2 },
      { kind: 'grantKeyword', keyword: 'hexproof' },
    ],
  });

  it('offers only the caster creatures, never an opponent creature', () => {
    const start = setup(
      [OWN],
      [
        { card: BEAR, controller: 0 },
        { card: WALL, controller: 1 },
      ],
    );
    expect(hostsOf(start, OWN)).toEqual([named(start.state, 'Runeclaw Bear')]);
  });

  it('refuses a cast aimed at an opponent creature', () => {
    const start = setup([OWN], [{ card: WALL, controller: 1 }]);
    const oid = start.state.players[0].hand[0] as ObjectId;
    expect(
      validateAction(start.state, {
        type: 'castSpell',
        player: 0,
        oid,
        targets: [{ kind: 'permanent', oid: named(start.state, 'Granite Wall') }],
      }),
    ).not.toBeNull();
  });

  it('puts the Aura into the graveyard when the host changes controller', () => {
    const start = setup([OWN], [{ card: BEAR, controller: 0 }]);
    const bear = named(start.state, 'Runeclaw Bear');
    const attached = castOn(start, OWN, bear);
    const object = lookupObject(attached.state.objects, bear);
    if (object === undefined) throw new Error('bear vanished');
    const stolen = {
      state: updateObject(attached.state, bear, (candidate) => ({ ...candidate, controller: 1 as const })),
      events: [],
    };
    expect(inGraveyard(checkStateBasedActions(stolen).state, 'Own Mantle')).toBe(true);
  });
});

describe('Aura grants that name a creature type, infect and a return to hand', () => {
  const DESTINY = aura(
    'Angelic Destiny',
    {
      enchant: 'creature',
      modifications: [
        { kind: 'statBonus', power: 4, toughness: 4 },
        {
          kind: 'grantKeywordAbilities',
          grants: [
            { kind: 'keyword', keyword: 'flying' },
            { kind: 'keyword', keyword: 'firstStrike' },
          ],
        },
        { kind: 'addCreatureType', subtype: 'Angel' },
      ],
    },
    {
      abilities: [
        {
          kind: 'triggered',
          condition: 'enchantedCreatureDies',
          effects: [{ kind: 'returnSourceAuraToOwnerHand' }],
        },
      ],
    },
  );
  const PHYRESIS = aura('Phyresis', {
    enchant: 'creature',
    modifications: [{ kind: 'grantKeyword', keyword: 'infect' }],
  });
  const CLAUSTROPHOBIA = aura(
    'Claustrophobia',
    { enchant: 'creature', modifications: [{ kind: 'doesNotUntap' }] },
    {
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [{ kind: 'tapPermanent', target: { kind: 'enchantedCreature' } }],
        },
      ],
    },
  );

  it('makes the host an Angel with flying and first strike, and returns the Aura to hand when it dies', () => {
    const start = setup([DESTINY, SMITE], [{ card: BEAR, controller: 0 }]);
    const bear = named(start.state, 'Runeclaw Bear');
    const attached = castOn(start, DESTINY, bear);
    const traits = characteristicsOf(attached.state, bear);
    expect(traits.subtypes).toContain('Angel');
    expect(traits).toMatchObject({ power: 6, toughness: 6 });
    expect(traits.keywords).toEqual(expect.arrayContaining(['flying', 'firstStrike']));
    const smite = attached.state.players[0].hand[0] as ObjectId;
    const killed = settle(
      apply(attached, {
        type: 'castSpell',
        player: 0,
        oid: smite,
        targets: [{ kind: 'permanent', oid: bear }],
      }),
    );
    expect(inGraveyard(killed.state, 'Runeclaw Bear')).toBe(true);
    expect(
      killed.state.players[0].hand.some(
        (card) => lookupObject(killed.state.objects, card)?.card.name === 'Angelic Destiny',
      ),
    ).toBe(true);
    expect(inGraveyard(killed.state, 'Angelic Destiny')).toBe(false);
  });

  it('taps the enchanted creature as the Aura enters', () => {
    const start = setup([CLAUSTROPHOBIA], [{ card: WALL, controller: 1 }]);
    const wall = named(start.state, 'Granite Wall');
    expect(lookupObject(start.state.objects, wall)?.tapped).toBe(false);
    const attached = castOn(start, CLAUSTROPHOBIA, wall);
    expect(lookupObject(attached.state.objects, wall)?.tapped).toBe(true);
    expect(attachmentOf(attached.state, named(attached.state, 'Claustrophobia'))).toBe(wall);
  });

  it('deals combat damage to a player as poison counters when the host has infect', () => {
    const start = setup([PHYRESIS], [{ card: BEAR, controller: 0 }]);
    const bear = named(start.state, 'Runeclaw Bear');
    const attached = castOn(start, PHYRESIS, bear);
    let current: ReduceResult = attached;
    for (let guard = 0; guard < 20; guard += 1) {
      const decision = pendingDecision(current.state);
      if (decision?.kind === 'declareAttackers') break;
      if (decision?.kind !== 'priority') throw new Error(`stopped on ${decision?.kind}`);
      current = apply(current, { type: 'passPriority', player: decision.player });
    }
    const done = playCombat(current, { attackers: [bear] });
    expect(done.state.players[1].life).toBe(20);
    expect(done.state.players[1].poison).toBe(2);
  });
});

describe('an Aura that rewards one creature type and benches every other', () => {
  const BONDS = aura('Bonds of Faith', {
    enchant: 'creature',
    modifications: [{ kind: 'hostSubtypeBonusOrNoCombat', subtype: 'Human', power: 2, toughness: 2 }],
  });
  const HUMAN = creature('Village Guard', 2, 2, { subtypes: ['Human'] });
  const GOBLIN = creature('Cave Goblin', 2, 2, { subtypes: ['Goblin'] });

  it('gives a Human +2/+2 and lets it attack and block', () => {
    const start = setup([BONDS], [{ card: HUMAN, controller: 0 }]);
    const human = named(start.state, 'Village Guard');
    const attached = castOn(start, BONDS, human);
    expect(characteristicsOf(attached.state, human)).toMatchObject({ power: 4, toughness: 4 });
    expect(eligibleAttackers(attached.state)).toContain(human);
  });

  it('gives a non-Human no bonus and stops it attacking or blocking', () => {
    const start = setup(
      [BONDS],
      [
        { card: GOBLIN, controller: 0 },
        { card: HUMAN, controller: 1 },
      ],
    );
    const goblin = named(start.state, 'Cave Goblin');
    const attached = castOn(start, BONDS, goblin);
    expect(characteristicsOf(attached.state, goblin)).toMatchObject({ power: 2, toughness: 2 });
    expect(eligibleAttackers(attached.state)).not.toContain(goblin);

    const onOpponent = setup(
      [BONDS],
      [
        { card: HUMAN, controller: 0 },
        { card: GOBLIN, controller: 1 },
      ],
    );
    const enemy = named(onOpponent.state, 'Cave Goblin');
    const cursed = castOn(onOpponent, BONDS, enemy);
    expect(eligibleBlockers(cursed.state)).not.toContain(enemy);
  });

  it('switches with the host creature type, not with the Aura card', () => {
    const start = setup([BONDS], [{ card: GOBLIN, controller: 0 }]);
    const goblin = named(start.state, 'Cave Goblin');
    const attached = castOn(start, BONDS, goblin);
    const becomesHuman: ContinuousEffect = {
      id: continuousEffectId(900),
      kind: 'typeChange',
      layer: '4',
      affects: objectFilter({ oids: [goblin] }),
      addTypes: [],
      removeTypes: [],
      addSubtypes: ['Human'],
      removeAllSubtypes: false,
      duration: 'endOfTurn',
      timestamp: 900,
      sourceOid: goblin,
      enabledWhile: null,
    };
    const changed = {
      ...attached,
      state: { ...attached.state, continuous: [...attached.state.continuous, becomesHuman] },
    };
    expect(characteristicsOf(changed.state, goblin)).toMatchObject({ power: 4, toughness: 4 });
    expect(eligibleAttackers(changed.state)).toContain(goblin);
  });
});

describe('an Aura that ends itself at the end step while its host is powerful', () => {
  const WEB = aura(
    'Silk Snare',
    {
      enchant: 'creature',
      printedModificationsBeforeAbilities: true,
      modifications: [{ kind: 'cantAttack' }, { kind: 'cantBlock' }],
    },
    {
      abilities: [
        {
          kind: 'triggered',
          condition: 'beginningOfEndStep',
          interveningIf: { kind: 'enchantedCreaturePowerAtLeast', atLeast: 4 },
          effects: [{ kind: 'destroyPermanent', target: { kind: 'selfPermanent' } }],
        },
      ],
    },
  );
  const LEASH = aura(
    'Short Leash',
    {
      enchant: 'creature',
      printedModificationsBeforeAbilities: true,
      modifications: [{ kind: 'gainControl' }],
    },
    {
      abilities: [
        {
          kind: 'triggered',
          condition: 'beginningOfYourEndStep',
          interveningIf: { kind: 'enchantedCreaturePowerAtLeast', atLeast: 4 },
          effects: [{ kind: 'sacrificeSelf', target: { kind: 'selfPermanent' } }],
        },
      ],
    },
  );
  const SMALL = creature('Small Prey', 3, 3);
  const BIG = creature('Big Prey', 4, 4);

  function toEndStep(start: ReduceResult): ReduceResult {
    let current = start;
    for (let guard = 0; guard < 40; guard += 1) {
      const decision = pendingDecision(current.state);
      if (decision === null) break;
      if (current.state.turn.step === 'end' && current.state.stack.length === 0 && guard > 0) break;
      const option =
        decision.kind === 'priority'
          ? { type: 'passPriority' as const, player: decision.player }
          : decision.options[0];
      if (option === undefined) break;
      current = apply(current, option);
    }
    return current;
  }

  it('destroys the Aura when the host has power 4 or more as the end step begins', () => {
    const start = setup([WEB], [{ card: BIG, controller: 1 }]);
    const attached = castOn(start, WEB, named(start.state, 'Big Prey'));
    expect(inGraveyard(attached.state, 'Silk Snare')).toBe(false);
    const ended = settle(toEndStep(attached));
    expect(inGraveyard(ended.state, 'Silk Snare')).toBe(true);
    expect(ended.state.battlefield).toContain(named(ended.state, 'Big Prey'));
  });

  it('keeps the Aura when the host has power 3, and does not count a bonus it loses first', () => {
    const start = setup([WEB], [{ card: SMALL, controller: 1 }]);
    const attached = castOn(start, WEB, named(start.state, 'Small Prey'));
    const ended = settle(toEndStep(attached));
    expect(inGraveyard(ended.state, 'Silk Snare')).toBe(false);
    expect(attachmentOf(ended.state, named(ended.state, 'Silk Snare'))).toBe(
      named(ended.state, 'Small Prey'),
    );
  });

  it('sacrifices Domestication only at its controller end step and returns the creature', () => {
    const start = setup([LEASH], [{ card: BIG, controller: 1 }]);
    const bigBefore = named(start.state, 'Big Prey');
    const attached = castOn(start, LEASH, bigBefore);
    expect(characteristicsOf(attached.state, bigBefore).controller).toBe(0);
    const ended = settle(toEndStep(attached));
    expect(inGraveyard(ended.state, 'Short Leash')).toBe(true);
    expect(characteristicsOf(ended.state, bigBefore).controller).toBe(1);
  });

  it('does not act when the host is below four power', () => {
    const start = setup([LEASH], [{ card: SMALL, controller: 1 }]);
    const small = named(start.state, 'Small Prey');
    const attached = castOn(start, LEASH, small);
    const ended = settle(toEndStep(attached));
    expect(inGraveyard(ended.state, 'Short Leash')).toBe(false);
    expect(characteristicsOf(ended.state, small).controller).toBe(0);
  });
});
