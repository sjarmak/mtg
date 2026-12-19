/**
 * Three M15 attachments, stated from their Oracle text:
 *
 * An Aura that returns from the graveyard: "Enchant creature / Enchanted creature gets +1/+1. / {4}{G}: Return this card from
 * your graveyard to your hand."
 * A sacrificial Aura: "Enchant creature you control / Enchanted creature gets +2/+0. / {R}, Sacrifice
 * this Aura: This Aura deals 2 damage to any target."
 * An Equipment with an optional draw: "Whenever equipped creature deals combat damage to a player, you may draw a
 * card. / Equip {2}"
 */
import { describe, expect, it } from 'vitest';
import { parseCard, type Card } from '@mtg/dsl';
import {
  beginTrace,
  canBlock,
  canBeTargetedBy,
  characteristicsOf,
  checkStateBasedActions,
  controllerOf,
  hasKeyword,
  isLegalAuraHost,
  legalActions,
  lookupObject,
  moveObject,
  pendingDecision,
  playerOf,
  powerOf,
  reduce,
  scenario,
  toughnessOf,
  type Action,
  type GameState,
  type ObjectId,
  type ReduceResult,
} from '@mtg/kernel';
import { artifact, creature, FOREST, instant, MOUNTAIN } from './cards';
import { apply, oidOf } from './helpers';

const SET = { code: 'M15', collectorNumber: 1 };

const VINEWEFT: Card = parseCard({
  kind: 'enchantment',
  id: 'test-vineweft',
  name: 'Test Vineweft',
  rarity: 'common',
  set: SET,
  manaCost: { G: 1 },
  colors: ['G'],
  subtypes: ['Aura'],
  aura: { enchant: 'creature', modifications: [{ kind: 'statBonus', power: 1, toughness: 1 }] },
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 4, G: 1 } },
      activationZone: 'graveyard',
      printedSourceReference: 'thisCard',
      effects: [{ kind: 'returnSourceFromGraveyard', destination: 'hand' }],
    },
  ],
} as never);

const FIST: Card = parseCard({
  kind: 'enchantment',
  id: 'test-fist',
  name: 'Test Fist',
  rarity: 'common',
  set: SET,
  manaCost: { generic: 1, R: 1 },
  colors: ['R'],
  subtypes: ['Aura'],
  aura: { enchant: 'creatureYouControl', modifications: [{ kind: 'statBonus', power: 2, toughness: 0 }] },
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { R: 1 }, sacrificeSelf: true },
      printedSourceReference: 'thisAura',
      effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
    },
  ],
} as never);

const GLOVES: Card = parseCard({
  kind: 'artifact',
  id: 'test-gloves',
  name: 'Test Gloves',
  rarity: 'common',
  set: SET,
  manaCost: { generic: 2 },
  subtypes: ['Equipment'],
  abilities: [
    {
      kind: 'triggered',
      condition: 'equippedCreatureDealsCombatDamageToPlayer',
      optional: true,
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    },
    {
      kind: 'activated',
      cost: { mana: { generic: 2 } },
      effects: [],
      attach: { modifications: [], printedReminder: true },
    },
  ],
} as never);

const HOST = creature('Test Host', 2, 2);
const FOE = creature('Test Foe', 3, 3);

function attachAura(state: GameState, aura: ObjectId, host: ObjectId): GameState {
  return moveObject(beginTrace(state), aura, 'battlefield', { auraHost: host }).state;
}

function resolveAll(state: GameState): GameState {
  let current = state;
  for (let guard = 0; guard < 12 && current.stack.length > 0; guard += 1) {
    const decision = pendingDecision(current);
    if (decision?.kind !== 'priority') break;
    current = reduce(current, { type: 'passPriority', player: decision.player }).state;
  }
  return current;
}

function activationsOf(
  state: GameState,
  oid: ObjectId,
): readonly Extract<Action, { type: 'activateAbility' }>[] {
  return legalActions(state).filter(
    (action): action is Extract<Action, { type: 'activateAbility' }> =>
      action.type === 'activateAbility' && action.oid === oid,
  );
}

describe('an Aura that returns itself from the graveyard', () => {
  it('gives +1/+1 while attached, and returns from the graveyard to its owner hand for {4}{G}', () => {
    const start = scenario({
      battlefield: [
        { card: HOST, controller: 0 },
        ...[FOREST, FOREST, FOREST, FOREST, FOREST].map((card) => ({ card, controller: 0 as const })),
      ],
      hands: [[VINEWEFT], []],
    }).state;
    const host = oidOf(start, HOST.name);
    const aura = playerOf(start, 0).hand[0]!;
    // Not offered from the hand: the ability works only from the graveyard.
    expect(activationsOf(start, aura)).toHaveLength(0);
    const attached = attachAura(start, aura, host);
    expect([powerOf(attached, host), toughnessOf(attached, host)]).toEqual([3, 3]);
    expect(activationsOf(attached, aura)).toHaveLength(0);

    const dead = moveObject(beginTrace(attached), aura, 'graveyard').state;
    expect([powerOf(dead, host), toughnessOf(dead, host)]).toEqual([2, 2]);
    const [action] = activationsOf(dead, aura);
    expect(action).toBeDefined();
    const returned = resolveAll(reduce(dead, action!).state);
    expect(playerOf(returned, 0).hand).toContain(aura);
    expect(lookupObject(returned.objects, aura)?.zone).toBe('hand');
    expect(playerOf(returned, 0).graveyard).not.toContain(aura);
  });

  it('cannot be paid for with four lands, which is one short of {4}{G}', () => {
    const start = scenario({
      battlefield: [FOREST, FOREST, FOREST, FOREST].map((card) => ({ card, controller: 0 as const })),
      graveyards: [[VINEWEFT], []],
    }).state;
    expect(activationsOf(start, playerOf(start, 0).graveyard[0]!)).toHaveLength(0);
  });
});

describe('an Aura that sacrifices itself for damage', () => {
  it('enchants only a creature its controller controls, and adds +2/+0', () => {
    const start = scenario({
      battlefield: [
        { card: HOST, controller: 0 },
        { card: FOE, controller: 1 },
      ],
      hands: [[FIST], []],
    }).state;
    const host = oidOf(start, HOST.name);
    const foe = oidOf(start, FOE.name);
    expect(isLegalAuraHost(start, FIST, host, 0)).toBe(true);
    expect(isLegalAuraHost(start, FIST, foe, 0)).toBe(false);
    const attached = attachAura(start, playerOf(start, 0).hand[0]!, host);
    expect([powerOf(attached, host), toughnessOf(attached, host)]).toEqual([4, 2]);
  });

  it('sacrifices itself for {R} and deals 2 damage to the target, taking the +2/+0 with it', () => {
    const start = scenario({
      battlefield: [
        { card: HOST, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
      hands: [[FIST], []],
    }).state;
    const host = oidOf(start, HOST.name);
    const aura = playerOf(start, 0).hand[0]!;
    const attached = attachAura(start, aura, host);
    const hit = activationsOf(attached, aura).find((action) =>
      action.targets.some((target) => target?.kind === 'player' && target.player === 1),
    );
    expect(hit).toBeDefined();
    const activated = reduce(attached, hit!).state;
    expect(lookupObject(activated.objects, aura)?.zone).toBe('graveyard');
    const resolved = resolveAll(activated);
    expect(resolved.players[1].life).toBe(18);
    expect(powerOf(resolved, host)).toBe(2);
  });
});

describe('an Equipment whose trigger draws optionally', () => {
  function equipped(): ReduceResult {
    const start = scenario({
      battlefield: [
        { card: HOST, controller: 0 },
        { card: GLOVES, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      libraries: [[FOREST, FOREST, FOREST], []],
      step: 'precombatMain',
    });
    const gloves = oidOf(start.state, GLOVES.name);
    const host = oidOf(start.state, HOST.name);
    const equip = activationsOf(start.state, gloves).find((action) =>
      action.targets.some((target) => target?.kind === 'permanent' && target.oid === host),
    );
    expect(equip).toBeDefined();
    return { state: resolveAll(reduce(start.state, equip!).state), events: [] };
  }

  it('equips with no modifications at all, leaving the creature as printed', () => {
    const { state } = equipped();
    const host = oidOf(state, HOST.name);
    expect(lookupObject(state.objects, oidOf(state, GLOVES.name))?.attachedTo).toBe(host);
    expect(characteristicsOf(state, host)).toMatchObject({ power: 2, toughness: 2 });
  });

  it('asks whether to draw when the equipped creature connects, and draws only if accepted', () => {
    const before = equipped();
    const host = oidOf(before.state, HOST.name);
    let combat = before;
    for (let guard = 0; guard < 10; guard += 1) {
      const decision = pendingDecision(combat.state);
      if (decision?.kind === 'declareAttackers') break;
      if (decision?.kind !== 'priority') throw new Error(`stopped on ${decision?.kind}`);
      combat = apply(combat, { type: 'passPriority', player: decision.player });
    }
    combat = apply(combat, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: host, defender: 1 }],
    });
    for (let guard = 0; guard < 12; guard += 1) {
      const decision = pendingDecision(combat.state);
      if (decision?.kind === 'optionalTrigger') break;
      if (decision?.kind === 'declareBlockers') {
        combat = apply(combat, { type: 'declareBlockers', player: decision.player, blocks: [] });
      } else if (decision?.kind === 'priority') {
        combat = apply(combat, { type: 'passPriority', player: decision.player });
      } else throw new Error(`stopped on ${decision?.kind}`);
    }
    const asked = pendingDecision(combat.state);
    if (asked?.kind !== 'optionalTrigger') throw new Error(`expected the optional draw, saw ${asked?.kind}`);
    const handBefore = playerOf(combat.state, 0).hand.length;
    const accepted = apply(combat, {
      type: 'answerOptionalTrigger',
      player: asked.player,
      oid: asked.oid,
      accept: true,
    });
    const declined = apply(combat, {
      type: 'answerOptionalTrigger',
      player: asked.player,
      oid: asked.oid,
      accept: false,
    });
    expect(playerOf(resolveAll(accepted.state), 0).hand.length).toBe(handBefore + 1);
    expect(playerOf(resolveAll(declined.state), 0).hand.length).toBe(handBefore);
    expect(combat.state.players[1].life).toBe(18);
  });
});

function aura(name: string, cost: Record<string, number>, colors: string[], clause: unknown): Card {
  return parseCard({
    kind: 'enchantment',
    id: `test-${name.toLowerCase().replace(/ /gu, '-')}`,
    name,
    rarity: 'common',
    set: SET,
    manaCost: cost,
    colors,
    subtypes: ['Aura'],
    aura: clause,
  } as never);
}

const SHROUD_CLOAK = aura('Test Cloak', { U: 2 }, ['U'], {
  enchant: 'creature',
  modifications: [{ kind: 'cantBeBlockedExceptBySubtype', subtype: 'Wall' }],
});

describe('an Aura that lets only Walls block the enchanted creature', () => {
  const WALL = creature('Test Wall', 0, 4, { subtypes: ['Wall'] });
  const BEAR = creature('Test Bear', 2, 2, { subtypes: ['Bear'] });
  const RUNNER = creature('Test Runner', 3, 1, { subtypes: ['Human'] });

  function board(withAura: boolean): { state: GameState; runner: ObjectId } {
    const start = scenario({
      battlefield: [
        { card: RUNNER, controller: 0 },
        { card: WALL, controller: 1 },
        { card: BEAR, controller: 1 },
      ],
      hands: [[SHROUD_CLOAK], []],
    }).state;
    const runner = oidOf(start, RUNNER.name);
    return {
      state: withAura ? attachAura(start, playerOf(start, 0).hand[0]!, runner) : start,
      runner,
    };
  }

  it('lets a Wall block and stops every other creature', () => {
    const { state, runner } = board(true);
    expect(canBlock(state, oidOf(state, WALL.name), runner)).toBe(true);
    expect(canBlock(state, oidOf(state, BEAR.name), runner)).toBe(false);
  });

  it('leaves blocking untouched without the Aura, and again once the Aura leaves', () => {
    const bare = board(false);
    expect(canBlock(bare.state, oidOf(bare.state, BEAR.name), bare.runner)).toBe(true);
    const start = scenario({
      battlefield: [
        { card: RUNNER, controller: 0 },
        { card: BEAR, controller: 1 },
      ],
      hands: [[SHROUD_CLOAK], []],
    }).state;
    const runner = oidOf(start, RUNNER.name);
    const cloak = playerOf(start, 0).hand[0]!;
    const enchanted = attachAura(start, cloak, runner);
    expect(canBlock(enchanted, oidOf(enchanted, BEAR.name), runner)).toBe(false);
    const gone = moveObject(beginTrace(enchanted), cloak, 'graveyard').state;
    expect(canBlock(gone, oidOf(gone, BEAR.name), runner)).toBe(true);
  });
});

describe('an Aura that makes an artifact a creature with set power and toughness', () => {
  const ENSOUL = aura('Test Ensoul', { generic: 1, U: 1 }, ['U'], {
    enchant: 'artifact',
    modifications: [{ kind: 'becomesCreature', power: 5, toughness: 5 }],
  });
  const TRINKET = artifact('Test Trinket', { generic: 1 });
  const GOLEM = creature('Test Golem', 2, 2, { artifact: true, subtypes: ['Golem'] });
  const BLADE = parseCard({
    kind: 'artifact',
    id: 'test-blade',
    name: 'Test Blade',
    rarity: 'common',
    set: SET,
    manaCost: { generic: 1 },
    subtypes: ['Equipment'],
    abilities: [
      {
        kind: 'activated',
        cost: { mana: { generic: 1 } },
        effects: [],
        attach: { modifications: [{ kind: 'statBonus', power: 1, toughness: 0 }] },
      },
    ],
  } as never);

  it('keeps the artifact type, adds creature, and sets 5/5 only while attached', () => {
    const start = scenario({
      battlefield: [{ card: TRINKET, controller: 0 }],
      hands: [[ENSOUL], []],
    }).state;
    const trinket = oidOf(start, TRINKET.name);
    expect(isLegalAuraHost(start, ENSOUL, trinket, 0)).toBe(true);
    expect(characteristicsOf(start, trinket).cardTypes).not.toContain('creature');
    const ensoul = playerOf(start, 0).hand[0]!;
    const attached = attachAura(start, ensoul, trinket);
    const now = characteristicsOf(attached, trinket);
    expect(now.cardTypes).toEqual(expect.arrayContaining(['artifact', 'creature']));
    expect([now.power, now.toughness]).toEqual([5, 5]);
    const dead = moveObject(beginTrace(attached), ensoul, 'graveyard').state;
    expect(characteristicsOf(dead, trinket).cardTypes).not.toContain('creature');
  });

  it('overwrites the base power and toughness of an artifact that was already a creature', () => {
    const start = scenario({
      battlefield: [{ card: GOLEM, controller: 0 }],
      hands: [[ENSOUL], []],
    }).state;
    const golem = oidOf(start, GOLEM.name);
    expect([powerOf(start, golem), toughnessOf(start, golem)]).toEqual([2, 2]);
    const attached = attachAura(start, playerOf(start, 0).hand[0]!, golem);
    expect([powerOf(attached, golem), toughnessOf(attached, golem)]).toEqual([5, 5]);
  });

  it('does not enchant a nonartifact permanent', () => {
    const start = scenario({
      battlefield: [{ card: HOST, controller: 0 }],
      hands: [[ENSOUL], []],
    }).state;
    expect(isLegalAuraHost(start, ENSOUL, oidOf(start, HOST.name), 0)).toBe(false);
  });

  it('unattaches an Equipment that becomes a creature (CR 301.5c)', () => {
    const start = scenario({
      battlefield: [
        { card: HOST, controller: 0 },
        { card: BLADE, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      hands: [[ENSOUL], []],
      step: 'precombatMain',
    }).state;
    const blade = oidOf(start, BLADE.name);
    const host = oidOf(start, HOST.name);
    const equip = activationsOf(start, blade).find((action) =>
      action.targets.some((target) => target?.kind === 'permanent' && target.oid === host),
    );
    expect(equip).toBeDefined();
    const equipped = resolveAll(reduce(start, equip!).state);
    expect(lookupObject(equipped.objects, blade)?.attachedTo).toBe(host);
    expect(powerOf(equipped, host)).toBe(3);
    const animated = attachAura(equipped, playerOf(equipped, 0).hand[0]!, blade);
    const settled = checkStateBasedActions(beginTrace(animated)).state;
    expect(lookupObject(settled.objects, blade)?.attachedTo).toBeUndefined();
    expect(lookupObject(settled.objects, blade)?.zone).toBe('battlefield');
    expect(powerOf(settled, host)).toBe(2);
  });
});

describe('an Aura that gives +2/+2 and protection from each color without removing Auras', () => {
  const WARD = aura('Test Ward', { generic: 3, W: 2 }, ['W'], {
    enchant: 'creature',
    modifications: [
      { kind: 'statBonus', power: 2, toughness: 2 },
      { kind: 'protectionFromEachColorKeepingAuras' },
    ],
  });
  const RED_BOON = aura('Test Boon', { R: 1 }, ['R'], {
    enchant: 'creature',
    modifications: [{ kind: 'statBonus', power: 1, toughness: 0 }],
  });
  const ZAP = parseCard({
    kind: 'instant',
    id: 'test-zap',
    name: 'Test Zap',
    rarity: 'common',
    set: SET,
    manaCost: { R: 1 },
    colors: ['R'],
    effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
  } as never);

  function warded(extra: readonly Card[] = []): { state: GameState; host: ObjectId } {
    const start = scenario({
      battlefield: [{ card: HOST, controller: 0 }],
      hands: [[WARD, ...extra], []],
    }).state;
    const host = oidOf(start, HOST.name);
    return { state: attachAura(start, playerOf(start, 0).hand[0]!, host), host };
  }

  it('gives +2/+2 and protection from all five colors, so no colored source can target it', () => {
    const { state, host } = warded();
    expect([powerOf(state, host), toughnessOf(state, host)]).toEqual([4, 4]);
    expect(canBeTargetedBy(state, host, ZAP, 1)).toBe(false);
    expect(canBeTargetedBy(state, host, RED_BOON, 1)).toBe(false);
    const qualities = characteristicsOf(state, host).keywordAbilities.filter((a) => a.kind === 'protection');
    expect(qualities).toHaveLength(5);
  });

  it('stays attached after state-based actions even though it is white itself', () => {
    const { state, host } = warded();
    const settled = checkStateBasedActions(beginTrace(state)).state;
    const ward = settled.battlefield.find((oid) => lookupObject(settled.objects, oid)?.attachedTo === host);
    expect(ward).toBeDefined();
    expect(powerOf(settled, host)).toBe(4);
  });

  it('keeps a colored Aura that was already on the creature, but a new one cannot be put on', () => {
    const start = scenario({
      battlefield: [{ card: HOST, controller: 0 }],
      hands: [[RED_BOON, WARD, RED_BOON], []],
    }).state;
    const host = oidOf(start, HOST.name);
    const [first, ward, second] = playerOf(start, 0).hand;
    const boon = attachAura(start, first!, host);
    const warded = attachAura(boon, ward!, host);
    const settled = checkStateBasedActions(beginTrace(warded)).state;
    expect(lookupObject(settled.objects, first!)?.attachedTo).toBe(host);
    expect(lookupObject(settled.objects, ward!)?.attachedTo).toBe(host);
    expect(powerOf(settled, host)).toBe(5);
    // A second red Aura cannot enter attached to a creature that has protection from red.
    const late = attachAura(settled, second!, host);
    expect(lookupObject(late.objects, second!)?.zone).toBe('hand');
  });

  it('is still removed when protection from white arrives another way', () => {
    const SHIELD = parseCard({
      kind: 'artifact',
      id: 'test-shield',
      name: 'Test Shield',
      rarity: 'common',
      set: SET,
      manaCost: { generic: 1 },
      subtypes: ['Equipment'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: { generic: 1 } },
          effects: [],
          attach: {
            modifications: [
              {
                kind: 'grantKeywordAbilities',
                grants: [{ kind: 'protection', quality: { kind: 'color', color: 'W' } }],
              },
            ],
          },
        },
      ],
    } as never);
    const start = scenario({
      battlefield: [
        { card: HOST, controller: 0 },
        { card: SHIELD, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      hands: [[WARD], []],
      step: 'precombatMain',
    }).state;
    const host = oidOf(start, HOST.name);
    const shield = oidOf(start, SHIELD.name);
    const ward = playerOf(start, 0).hand[0]!;
    const withWard = checkStateBasedActions(beginTrace(attachAura(start, ward, host))).state;
    expect(lookupObject(withWard.objects, ward)?.attachedTo).toBe(host);
    const equip = activationsOf(withWard, shield).find((action) =>
      action.targets.some((target) => target?.kind === 'permanent' && target.oid === host),
    );
    expect(equip).toBeDefined();
    const equipped = resolveAll(reduce(withWard, equip!).state);
    expect(lookupObject(equipped.objects, shield)?.attachedTo).toBe(host);
    const settled = checkStateBasedActions(beginTrace(equipped)).state;
    expect(lookupObject(settled.objects, ward)?.zone).toBe('graveyard');
    expect(powerOf(settled, host)).toBe(2);
  });
});

function equipmentCard(
  name: string,
  cost: number,
  equipFee: number,
  extra: unknown[],
  grants: unknown[],
): Card {
  return parseCard({
    kind: 'artifact',
    id: `test-${name.toLowerCase().replace(/ /gu, '-')}`,
    name,
    rarity: 'common',
    set: SET,
    manaCost: { generic: cost },
    subtypes: ['Equipment'],
    abilities: [
      {
        kind: 'activated',
        cost: { mana: { generic: equipFee } },
        effects: [],
        attach: { modifications: grants, printedReminder: true },
      },
      ...extra,
    ],
  } as never);
}

function equipOnto(state: GameState, equipment: ObjectId, host: ObjectId): GameState {
  const equip = activationsOf(state, equipment).find((action) =>
    action.targets.some((target) => target?.kind === 'permanent' && target.oid === host),
  );
  if (equip === undefined) throw new Error('no equip activation for the host');
  return resolveAll(reduce(state, equip).state);
}

function zap(name: string, amount: number): Card {
  return instant(name, [{ kind: 'dealDamage', amount, target: { kind: 'targetCreature' } }], { R: 1 });
}

describe('an Equipment that destroys the equipped creature when it is dealt damage', () => {
  const SOUP = equipmentCard(
    'Test Soup',
    1,
    3,
    [
      {
        kind: 'triggered',
        condition: 'equippedCreatureIsDealtDamage',
        effects: [{ kind: 'destroyPermanent', target: { kind: 'equippedCreature' } }],
      },
    ],
    [{ kind: 'cantBeBlocked' }],
  );
  const ZAP = zap('Test Zap One', 1);
  const BLOCKER = creature('Test Blocker', 3, 3);

  function board(equip: boolean): { state: GameState; host: ObjectId } {
    const start = scenario({
      battlefield: [
        { card: HOST, controller: 0 },
        { card: SOUP, controller: 0 },
        { card: BLOCKER, controller: 1 },
        ...[FOREST, FOREST, FOREST, MOUNTAIN].map((card) => ({ card, controller: 0 as const })),
      ],
      hands: [[ZAP], []],
    }).state;
    const host = oidOf(start, HOST.name);
    return { state: equip ? equipOnto(start, oidOf(start, SOUP.name), host) : start, host };
  }

  function zapHost(state: GameState, host: ObjectId): GameState {
    const bolt = playerOf(state, 0).hand[0]!;
    return resolveAll(
      reduce(state, { type: 'castSpell', player: 0, oid: bolt, targets: [{ kind: 'permanent', oid: host }] })
        .state,
    );
  }

  it('makes the equipped creature unblockable', () => {
    const { state, host } = board(true);
    expect(canBlock(state, oidOf(state, BLOCKER.name), host)).toBe(false);
    const bare = board(false);
    expect(canBlock(bare.state, oidOf(bare.state, BLOCKER.name), bare.host)).toBe(true);
  });

  it('destroys a 2/2 that was dealt only 1 damage', () => {
    const { state, host } = board(true);
    const after = zapHost(state, host);
    expect(lookupObject(after.objects, host)?.zone).toBe('graveyard');
    expect(lookupObject(after.objects, oidOf(after, SOUP.name))?.attachedTo).toBeUndefined();
  });

  it('leaves the same creature alive when it is not equipped', () => {
    const { state, host } = board(false);
    const after = zapHost(state, host);
    expect(lookupObject(after.objects, host)?.zone).toBe('battlefield');
    expect(lookupObject(after.objects, host)?.damage).toBe(1);
  });
});

describe('an Equipment that grants +2/+0, vigilance and an upkeep draw and changes hands when its creature dies', () => {
  const AMULET = equipmentCard(
    'Test Amulet',
    4,
    2,
    [
      {
        kind: 'triggered',
        condition: 'equippedCreatureDies',
        effects: [{ kind: 'targetPlayerGainsControlOfSelfPermanent', target: { kind: 'targetOpponent' } }],
      },
    ],
    [
      { kind: 'statBonus', power: 2, toughness: 0 },
      { kind: 'grantKeyword', keyword: 'vigilance' },
      { kind: 'grantUpkeepDrawAbility' },
    ],
  );
  const ZAP_TWO = zap('Test Zap Two', 2);

  function equipped(): { state: GameState; host: ObjectId; amulet: ObjectId } {
    const start = scenario({
      battlefield: [
        { card: HOST, controller: 0 },
        { card: AMULET, controller: 0 },
        ...[FOREST, FOREST, MOUNTAIN].map((card) => ({ card, controller: 0 as const })),
      ],
      hands: [[ZAP_TWO], []],
    }).state;
    const host = oidOf(start, HOST.name);
    const amulet = oidOf(start, AMULET.name);
    return { state: equipOnto(start, amulet, host), host, amulet };
  }

  it('gives +2/+0 and vigilance only while attached', () => {
    const { state, host } = equipped();
    expect([powerOf(state, host), toughnessOf(state, host)]).toEqual([4, 2]);
    expect(hasKeyword(state, host, 'vigilance')).toBe(true);
    const bare = scenario({ battlefield: [{ card: HOST, controller: 0 }] }).state;
    expect(hasKeyword(bare, oidOf(bare, HOST.name), 'vigilance')).toBe(false);
  });

  it('draws its controller one card at the beginning of their next upkeep', () => {
    let { state } = equipped();
    const first = state.turn.number;
    for (let guard = 0; guard < 80; guard += 1) {
      if (state.turn.number > first && state.turn.active === 0 && state.turn.step === 'upkeep') break;
      const decision = pendingDecision(state);
      if (decision === null) throw new Error('no decision before the next upkeep');
      state =
        decision.kind === 'declareAttackers'
          ? reduce(state, { type: 'declareAttackers', player: decision.player, attackers: [] }).state
          : decision.kind === 'declareBlockers'
            ? reduce(state, { type: 'declareBlockers', player: decision.player, blocks: [] }).state
            : reduce(state, { type: 'passPriority', player: (decision as { player: 0 | 1 }).player }).state;
    }
    expect(state.turn.number).toBeGreaterThan(first);
    expect(state.turn.step).toBe('upkeep');
    expect(state.turn.active).toBe(0);
    const handBefore = playerOf(state, 0).hand.length;
    const resolved = resolveAll(state);
    expect(resolved.turn.step).toBe('upkeep');
    expect(playerOf(resolved, 0).hand.length).toBe(handBefore + 1);
  });

  it('hands the Equipment to the opponent when the equipped creature dies', () => {
    const { state, host, amulet } = equipped();
    const bolt = playerOf(state, 0).hand[0]!;
    let current = reduce(state, {
      type: 'castSpell',
      player: 0,
      oid: bolt,
      targets: [{ kind: 'permanent', oid: host }],
    });
    for (let guard = 0; guard < 12; guard += 1) {
      const decision = pendingDecision(current.state);
      if (decision === null) break;
      if (decision.kind === 'triggerTargets') {
        current = reduce(current.state, {
          type: 'chooseTriggerTargets',
          player: decision.player,
          oid: decision.oid,
          targets: [{ kind: 'player', player: 1 }],
        });
      } else if (decision.kind === 'priority' && current.state.stack.length > 0) {
        current = reduce(current.state, { type: 'passPriority', player: decision.player });
      } else break;
    }
    expect(lookupObject(current.state.objects, host)?.zone).toBe('graveyard');
    expect(controllerOf(current.state, amulet)).toBe(1);
    expect(lookupObject(current.state.objects, amulet)?.zone).toBe('battlefield');
  });

  it('keeps the Equipment with its controller when the host does not die', () => {
    const weak = zap('Test Zap Weak', 1);
    const withWeak = scenario({
      battlefield: [
        { card: HOST, controller: 0 },
        { card: AMULET, controller: 0 },
        ...[FOREST, FOREST, MOUNTAIN].map((card) => ({ card, controller: 0 as const })),
      ],
      hands: [[weak], []],
    }).state;
    const h = oidOf(withWeak, HOST.name);
    const a = oidOf(withWeak, AMULET.name);
    const ready = equipOnto(withWeak, a, h);
    const after = resolveAll(
      reduce(ready, {
        type: 'castSpell',
        player: 0,
        oid: playerOf(ready, 0).hand[0]!,
        targets: [{ kind: 'permanent', oid: h }],
      }).state,
    );
    expect(lookupObject(after.objects, h)?.zone).toBe('battlefield');
    expect(controllerOf(after, a)).toBe(0);
  });
});
