import { mana, parseCard, renderOracleText, type Card } from '@mtg/dsl';
import {
  canBlock,
  eligibleAttackers,
  legalActions,
  lookupObject,
  pendingDecision,
  powerOf,
  scenario,
  toughnessOf,
  type Action,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, PLAINS, SWAMP, creature, instant } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const DEFAULT_LIBS: readonly [readonly Card[], readonly Card[]] = [
  [PLAINS, PLAINS, PLAINS, SWAMP, SWAMP],
  [SWAMP, SWAMP, SWAMP, PLAINS, PLAINS],
];

function blindHunter(): Card {
  return parseCard({
    id: 'gpt-102-blind-hunter',
    name: 'Blind Hunter',
    rarity: 'common',
    set: { code: 'GPT', collectorNumber: 102 },
    colors: ['W', 'B'],
    kind: 'creature',
    subtypes: ['Bat'],
    manaCost: mana({ generic: 2, W: 1, B: 1 }),
    power: 2,
    toughness: 2,
    keywords: ['flying'],
    keywordAbilities: [{ kind: 'haunt', printedReminder: true }],
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'hauntedCreatureDies', orSelfEnters: true },
        printedSourceReference: 'thisCreature',
        effects: [
          { kind: 'loseLife', amount: 2, target: { kind: 'targetPlayer' } },
          { kind: 'gainLife', amount: 2, target: { kind: 'noTarget' }, printedJoinedWithPrevious: true },
        ],
      },
    ],
  });
}

function belfrySpirit(): Card {
  return parseCard({
    id: 'gpt-2-belfry-spirit',
    name: 'Belfry Spirit',
    rarity: 'uncommon',
    set: { code: 'GPT', collectorNumber: 2 },
    colors: ['W'],
    kind: 'creature',
    subtypes: ['Spirit'],
    manaCost: mana({ generic: 3, W: 2 }),
    power: 1,
    toughness: 1,
    keywords: ['flying'],
    keywordAbilities: [{ kind: 'haunt', printedReminder: true }],
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'hauntedCreatureDies', orSelfEnters: true },
        printedSourceReference: 'thisCreature',
        effects: [
          {
            kind: 'createToken',
            count: 2,
            token: {
              name: 'Bat',
              colors: ['B'],
              subtypes: ['Bat'],
              power: 1,
              toughness: 1,
              keywords: ['flying'],
            },
          },
        ],
      },
    ],
  });
}

function orzhovPontiff(): Card {
  return parseCard({
    id: 'gpt-124-orzhov-pontiff',
    name: 'Orzhov Pontiff',
    rarity: 'rare',
    set: { code: 'GPT', collectorNumber: 124 },
    colors: ['W', 'B'],
    kind: 'creature',
    subtypes: ['Human', 'Cleric'],
    manaCost: mana({ generic: 1, W: 1, B: 1 }),
    power: 1,
    toughness: 1,
    keywordAbilities: [{ kind: 'haunt', printedReminder: true }],
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'hauntedCreatureDies', orSelfEnters: true },
        printedSourceReference: 'thisCreature',
        effects: [],
        modes: [
          {
            effects: [
              {
                kind: 'pumpUntilEndOfTurn',
                power: 1,
                toughness: 1,
                scope: 'permanentsYouControl',
                scopeFilter: { cardTypes: ['creature'] },
                target: { kind: 'noTarget' },
              },
            ],
          },
          {
            effects: [
              {
                kind: 'pumpUntilEndOfTurn',
                power: -1,
                toughness: -1,
                scope: 'permanentsOpponentsControl',
                scopeFilter: { cardTypes: ['creature'] },
                target: { kind: 'noTarget' },
                printedYouDontControl: true,
              },
            ],
          },
        ],
      },
    ],
  });
}

function cryOfContrition(): Card {
  return parseCard({
    id: 'gpt-46-cry-of-contrition',
    name: 'Cry of Contrition',
    rarity: 'common',
    set: { code: 'GPT', collectorNumber: 46 },
    colors: ['B'],
    kind: 'sorcery',
    manaCost: mana({ B: 1 }),
    keywordAbilities: [{ kind: 'haunt', printedReminder: true }],
    effects: [{ kind: 'discardCards', count: 1, target: { kind: 'targetPlayer' } }],
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'hauntedCreatureDies' },
        effects: [{ kind: 'discardCards', count: 1, target: { kind: 'targetPlayer' } }],
      },
    ],
  });
}

function mourningThrull(): Card {
  return parseCard({
    id: 'gpt-146-mourning-thrull',
    name: 'Mourning Thrull',
    rarity: 'common',
    set: { code: 'GPT', collectorNumber: 146 },
    colors: ['W', 'B'],
    kind: 'creature',
    subtypes: ['Thrull'],
    manaCost: mana({ generic: 1, hybrid: { 'W/B': 1 } }),
    power: 1,
    toughness: 1,
    keywords: ['flying'],
    printedHybridManaReminder: true,
    printedHybridManaReminderRow: true,
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'damageDealt' },
        printedSourceReference: 'thisCreature',
        effects: [
          {
            kind: 'gainLife',
            amount: { kind: 'triggeringDamageAmount' },
            target: { kind: 'noTarget' },
          },
        ],
      },
    ],
  });
}

function sunhomeEnforcer(): Card {
  return parseCard({
    id: 'rav-233-sunhome-enforcer',
    name: 'Sunhome Enforcer',
    rarity: 'uncommon',
    set: { code: 'RAV', collectorNumber: 233 },
    colors: ['R', 'W'],
    kind: 'creature',
    subtypes: ['Giant', 'Soldier'],
    manaCost: mana({ generic: 2, R: 1, W: 1 }),
    power: 2,
    toughness: 4,
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'damageDealt', combatOnly: true },
        printedSourceReference: 'thisCreature',
        effects: [
          {
            kind: 'gainLife',
            amount: { kind: 'triggeringDamageAmount' },
            target: { kind: 'noTarget' },
          },
        ],
      },
    ],
  });
}

function pilloryOfTheSleepless(): Card {
  return parseCard({
    id: 'gpt-125-pillory-of-the-sleepless',
    name: 'Pillory of the Sleepless',
    rarity: 'uncommon',
    set: { code: 'GPT', collectorNumber: 125 },
    colors: ['W', 'B'],
    kind: 'enchantment',
    subtypes: ['Aura'],
    manaCost: mana({ generic: 1, W: 1, B: 1 }),
    aura: {
      enchant: 'creature',
      modifications: [
        { kind: 'cantAttack' },
        { kind: 'cantBlock' },
        {
          kind: 'grantTriggeredAbility',
          ability: {
            kind: 'triggered',
            condition: 'beginningOfYourUpkeep',
            effects: [{ kind: 'loseLife', amount: 1, target: { kind: 'noTarget' } }],
          },
        },
      ],
    },
  });
}

const MURDER = instant('Murder', [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }], {
  B: 1,
});

const BOUNCE = instant('Unsummon', [{ kind: 'returnToHand', target: { kind: 'targetCreature' } }], { U: 1 });

const COUNTER = instant('Cancel', [{ kind: 'counterSpell' }], { U: 1 });

const FIGHT = instant(
  'Prey Upon',
  [
    {
      kind: 'fight',
      fighter: { kind: 'targetCreatureYouControl' },
      target: { kind: 'targetCreatureYouDontControl' },
    },
  ],
  { G: 1 },
);

function passBoth(current: ReduceResult): ReduceResult {
  const first = current.state.turn.priority;
  if (first === null) throw new Error('no priority to pass');
  let res = apply(current, { type: 'passPriority', player: first });
  if (res.state.turn.priority !== null) {
    res = apply(res, { type: 'passPriority', player: res.state.turn.priority });
  }
  return res;
}

function bf(cards: readonly Card[], controller: 0 | 1) {
  return cards.map((card) => ({ card, controller }));
}

describe('wave 15c Orzhov Haunt, Mourning Thrull, and Pillory of the Sleepless', () => {
  it('Blind Hunter triggers on ETB, exiles haunting target creature on death, and triggers again when the haunted creature dies', () => {
    const hunter = blindHunter();
    expect(renderOracleText(hunter)).toBe(
      'Flying\nHaunt (When this creature dies, exile it haunting target creature.)\nWhen this creature enters or the creature it haunts dies, target player loses 2 life and you gain 2 life.',
    );

    const bear = creature('Grizzly Bears', 2, 2);
    let res = scenario({
      step: 'precombatMain',
      active: 0,
      hands: [[hunter, MURDER, MURDER], []],
      battlefield: [...bf([PLAINS, PLAINS, SWAMP, SWAMP, SWAMP, SWAMP], 0), ...bf([bear], 1)],
      libraries: DEFAULT_LIBS,
    });

    const hunterOid = handOidOf(res.state, 0, 'Blind Hunter');
    const bearOid = oidOf(res.state, 'Grizzly Bears');

    // Cast Blind Hunter
    res = apply(res, { type: 'castSpell', player: 0, oid: hunterOid, targets: [] });
    res = passBoth(res);

    // ETB trigger awaits target player -> choose opponent (player 1)
    const etbDecision = pendingDecision(res.state);
    expect(etbDecision?.kind).toBe('triggerTargets');
    if (etbDecision?.kind !== 'triggerTargets') throw new Error('expected ETB triggerTargets');
    res = apply(res, {
      type: 'chooseTriggerTargets',
      player: 0,
      oid: etbDecision.oid,
      targets: [{ kind: 'player', player: 1 }, null],
    });
    res = passBoth(res);

    expect(res.state.players[0].life).toBe(22);
    expect(res.state.players[1].life).toBe(18);

    // Kill Blind Hunter -> Haunt triggers targeting Grizzly Bears
    const murder1 = handOidOf(res.state, 0, 'Murder');
    res = apply(res, {
      type: 'castSpell',
      player: 0,
      oid: murder1,
      targets: [{ kind: 'permanent', oid: hunterOid }],
    });
    res = passBoth(res);

    // Haunt trigger is on the stack awaiting creature target
    const hauntDecision = pendingDecision(res.state);
    expect(hauntDecision?.kind).toBe('triggerTargets');
    if (hauntDecision?.kind !== 'triggerTargets') throw new Error('expected haunt triggerTargets');
    res = apply(res, {
      type: 'chooseTriggerTargets',
      player: 0,
      oid: hauntDecision.oid,
      targets: [{ kind: 'permanent', oid: bearOid }],
    });
    res = passBoth(res);

    // Blind Hunter is now exiled haunting Grizzly Bears
    const exiledHunter = lookupObject(res.state.objects, hunterOid);
    expect(exiledHunter?.zone).toBe('exile');
    expect(exiledHunter?.haunting?.oid).toBe(bearOid);

    // Now kill Grizzly Bears -> Blind Hunter's trigger fires from exile
    const murder2 = handOidOf(res.state, 0, 'Murder');
    res = apply(res, {
      type: 'castSpell',
      player: 0,
      oid: murder2,
      targets: [{ kind: 'permanent', oid: bearOid }],
    });
    res = passBoth(res);

    const hauntedDeathDecision = pendingDecision(res.state);
    expect(hauntedDeathDecision?.kind).toBe('triggerTargets');
    if (hauntedDeathDecision?.kind !== 'triggerTargets')
      throw new Error('expected haunted-death triggerTargets');
    res = apply(res, {
      type: 'chooseTriggerTargets',
      player: 0,
      oid: hauntedDeathDecision.oid,
      targets: [{ kind: 'player', player: 1 }, null],
    });
    res = passBoth(res);

    expect(res.state.players[0].life).toBe(24);
    expect(res.state.players[1].life).toBe(16);
    // Haunting link is cleanly cleared after the haunted creature leaves the battlefield
    expect(lookupObject(res.state.objects, hunterOid)?.haunting).toBeUndefined();
  });

  it('Haunt stays in graveyard when no legal target exists (CR 603.3d) or when its target dies in response (CR 608.2b)', () => {
    const hunter = blindHunter();

    // Case A: no other creatures on battlefield
    let resA = scenario({
      step: 'precombatMain',
      active: 0,
      hands: [[MURDER], []],
      battlefield: bf([hunter, SWAMP], 0),
      libraries: DEFAULT_LIBS,
    });
    const hunterA = oidOf(resA.state, 'Blind Hunter');
    const murderA = handOidOf(resA.state, 0, 'Murder');
    resA = apply(resA, {
      type: 'castSpell',
      player: 0,
      oid: murderA,
      targets: [{ kind: 'permanent', oid: hunterA }],
    });
    resA = passBoth(resA);

    expect(resA.state.stack).toHaveLength(0);
    expect(lookupObject(resA.state.objects, hunterA)?.zone).toBe('graveyard');

    // Case B: target dies in response to Haunt trigger
    const bear = creature('Grizzly Bears', 2, 2);
    let resB = scenario({
      step: 'precombatMain',
      active: 0,
      hands: [[MURDER, MURDER], []],
      battlefield: [...bf([hunter, SWAMP, SWAMP], 0), ...bf([bear], 1)],
      libraries: DEFAULT_LIBS,
    });
    const hunterB = oidOf(resB.state, 'Blind Hunter');
    const bearB = oidOf(resB.state, 'Grizzly Bears');
    const murderB1 = handOidOf(resB.state, 0, 'Murder');
    resB = apply(resB, {
      type: 'castSpell',
      player: 0,
      oid: murderB1,
      targets: [{ kind: 'permanent', oid: hunterB }],
    });
    resB = passBoth(resB);

    const hauntDecision = pendingDecision(resB.state);
    expect(hauntDecision?.kind).toBe('triggerTargets');
    if (hauntDecision?.kind !== 'triggerTargets') throw new Error('expected haunt triggerTargets');
    resB = apply(resB, {
      type: 'chooseTriggerTargets',
      player: 0,
      oid: hauntDecision.oid,
      targets: [{ kind: 'permanent', oid: bearB }],
    });

    // Destroy Grizzly Bears in response to Haunt trigger
    const murderB2 = handOidOf(resB.state, 0, 'Murder');
    resB = apply(resB, {
      type: 'castSpell',
      player: 0,
      oid: murderB2,
      targets: [{ kind: 'permanent', oid: bearB }],
    });
    // Resolve Murder (kills Bear), then Haunt trigger fizzles
    resB = passBoth(resB);
    resB = passBoth(resB);

    expect(resB.state.stack).toHaveLength(0);
    expect(lookupObject(resB.state.objects, hunterB)?.zone).toBe('graveyard');
    expect(lookupObject(resB.state.objects, hunterB)?.haunting).toBeUndefined();
  });

  it('bouncing a haunted creature clears the haunt link without triggering the dies ability (CR 400.7)', () => {
    const hunter = blindHunter();
    const bear = creature('Grizzly Bears', 2, 2);
    let res = scenario({
      step: 'precombatMain',
      active: 0,
      hands: [[MURDER, BOUNCE], []],
      battlefield: [...bf([hunter, SWAMP, ISLAND], 0), ...bf([bear], 1)],
      libraries: DEFAULT_LIBS,
    });
    const hunterOid = oidOf(res.state, 'Blind Hunter');
    const bearOid = oidOf(res.state, 'Grizzly Bears');

    // Kill Blind Hunter -> haunt Grizzly Bears
    res = apply(res, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(res.state, 0, 'Murder'),
      targets: [{ kind: 'permanent', oid: hunterOid }],
    });
    res = passBoth(res);
    const hauntDecision = pendingDecision(res.state);
    if (hauntDecision?.kind !== 'triggerTargets') throw new Error('expected haunt triggerTargets');
    res = apply(res, {
      type: 'chooseTriggerTargets',
      player: 0,
      oid: hauntDecision.oid,
      targets: [{ kind: 'permanent', oid: bearOid }],
    });
    res = passBoth(res);
    expect(lookupObject(res.state.objects, hunterOid)?.haunting?.oid).toBe(bearOid);

    // Bounce Grizzly Bears -> Blind Hunter should NOT trigger, and haunting link is cleared
    res = apply(res, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(res.state, 0, 'Unsummon'),
      targets: [{ kind: 'permanent', oid: bearOid }],
    });
    res = passBoth(res);

    expect(res.state.stack).toHaveLength(0);
    expect(res.state.players[0].life).toBe(20);
    expect(res.state.players[1].life).toBe(20);
    expect(lookupObject(res.state.objects, hunterOid)?.haunting).toBeUndefined();
  });

  it('Orzhov Pontiff supports modal choices on both ETB (+1/+1) and haunted creature death (-1/-1)', () => {
    const pontiff = orzhovPontiff();
    const ally = creature('Silvercoat Lion', 2, 2);
    const enemyBig = creature('Hill Giant', 3, 3);
    const enemySmall = creature('Fugitive Wizard', 1, 1);

    let res = scenario({
      step: 'precombatMain',
      active: 0,
      hands: [[pontiff, MURDER, MURDER], []],
      battlefield: [...bf([ally, PLAINS, SWAMP, SWAMP, SWAMP, SWAMP], 0), ...bf([enemyBig, enemySmall], 1)],
      libraries: DEFAULT_LIBS,
    });
    const pontiffOid = handOidOf(res.state, 0, 'Orzhov Pontiff');
    const allyOid = oidOf(res.state, 'Silvercoat Lion');
    const enemyBigOid = oidOf(res.state, 'Hill Giant');
    const enemySmallOid = oidOf(res.state, 'Fugitive Wizard');

    // Cast Orzhov Pontiff -> choose mode 0 (+1/+1 to creatures you control)
    res = apply(res, { type: 'castSpell', player: 0, oid: pontiffOid, targets: [] });
    res = passBoth(res);
    const etbMode = pendingDecision(res.state);
    expect(etbMode?.kind).toBe('triggerMode');
    if (etbMode?.kind !== 'triggerMode') throw new Error('expected ETB triggerMode');
    res = apply(res, { type: 'chooseTriggerMode', player: 0, oid: etbMode.oid, mode: 0 });
    res = passBoth(res);

    expect(powerOf(res.state, allyOid)).toBe(3);
    expect(toughnessOf(res.state, allyOid)).toBe(3);

    // Kill Orzhov Pontiff -> haunt Hill Giant
    res = apply(res, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(res.state, 0, 'Murder'),
      targets: [{ kind: 'permanent', oid: pontiffOid }],
    });
    res = passBoth(res);
    const hauntDec = pendingDecision(res.state);
    if (hauntDec?.kind !== 'triggerTargets') throw new Error('expected haunt triggerTargets');
    res = apply(res, {
      type: 'chooseTriggerTargets',
      player: 0,
      oid: hauntDec.oid,
      targets: [{ kind: 'permanent', oid: enemyBigOid }],
    });
    res = passBoth(res);

    // Kill Hill Giant -> Orzhov Pontiff modal trigger fires from exile -> choose mode 1 (-1/-1 to opponent creatures)
    res = apply(res, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(res.state, 0, 'Murder'),
      targets: [{ kind: 'permanent', oid: enemyBigOid }],
    });
    res = passBoth(res);

    const deathMode = pendingDecision(res.state);
    expect(deathMode?.kind).toBe('triggerMode');
    if (deathMode?.kind !== 'triggerMode') throw new Error('expected haunted-death triggerMode');
    res = apply(res, { type: 'chooseTriggerMode', player: 0, oid: deathMode.oid, mode: 1 });
    res = passBoth(res);

    // Fugitive Wizard (1/1) died to -1/-1 SBA!
    expect(lookupObject(res.state.objects, enemySmallOid)?.zone).toBe('graveyard');
    // Ally was NOT shrunk!
    expect(powerOf(res.state, allyOid)).toBe(3);
  });

  it('Belfry Spirit creates two flying Bat tokens on ETB and two more when the haunted creature dies', () => {
    const spirit = belfrySpirit();
    let res = scenario({
      step: 'precombatMain',
      active: 0,
      hands: [[spirit, MURDER, MURDER], []],
      battlefield: bf([PLAINS, PLAINS, PLAINS, PLAINS, PLAINS, SWAMP, SWAMP], 0),
      libraries: DEFAULT_LIBS,
    });
    const spiritOid = handOidOf(res.state, 0, 'Belfry Spirit');
    res = apply(res, { type: 'castSpell', player: 0, oid: spiritOid, targets: [] });
    res = passBoth(res);
    res = passBoth(res);

    const batTokens = () =>
      res.state.battlefield.filter((oid) => lookupObject(res.state.objects, oid)?.card.name === 'Bat');
    expect(batTokens()).toHaveLength(2);
    const firstBat = batTokens()[0]!;

    // Kill Belfry Spirit -> haunt first Bat token
    res = apply(res, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(res.state, 0, 'Murder'),
      targets: [{ kind: 'permanent', oid: spiritOid }],
    });
    res = passBoth(res);
    const hauntDec = pendingDecision(res.state);
    if (hauntDec?.kind !== 'triggerTargets') throw new Error('expected haunt triggerTargets');
    res = apply(res, {
      type: 'chooseTriggerTargets',
      player: 0,
      oid: hauntDec.oid,
      targets: [{ kind: 'permanent', oid: firstBat }],
    });
    res = passBoth(res);

    // Kill the haunted Bat -> Belfry Spirit creates 2 more Bats (1 remaining + 2 new = 3)
    res = apply(res, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(res.state, 0, 'Murder'),
      targets: [{ kind: 'permanent', oid: firstBat }],
    });
    res = passBoth(res);
    res = passBoth(res);

    expect(batTokens()).toHaveLength(3);
  });

  it('Spell Haunt (Cry of Contrition) exiles haunting target after resolving, fires on haunted death, and does NOT trigger if countered', () => {
    const cry = cryOfContrition();
    const bear = creature('Grizzly Bears', 2, 2);

    // Resolved spell Haunt
    let res = scenario({
      step: 'precombatMain',
      active: 0,
      hands: [
        [cry, MURDER],
        [PLAINS, SWAMP],
      ],
      battlefield: [...bf([SWAMP, SWAMP], 0), ...bf([bear], 1)],
      libraries: DEFAULT_LIBS,
    });
    const cryOid = handOidOf(res.state, 0, 'Cry of Contrition');
    const bearOid = oidOf(res.state, 'Grizzly Bears');

    res = apply(res, {
      type: 'castSpell',
      player: 0,
      oid: cryOid,
      targets: [{ kind: 'player', player: 1 }],
    });
    res = passBoth(res);

    // Opponent discards 1 card
    const disc1 = pendingDecision(res.state);
    expect(disc1?.kind).toBe('handDiscard');
    res = apply(res, legalActions(res.state)[0]!);

    // Cry of Contrition's Haunt triggers from graveyard -> haunt Bear
    const hauntDec = pendingDecision(res.state);
    expect(hauntDec?.kind).toBe('triggerTargets');
    if (hauntDec?.kind !== 'triggerTargets') throw new Error('expected spell haunt triggerTargets');
    res = apply(res, {
      type: 'chooseTriggerTargets',
      player: 0,
      oid: hauntDec.oid,
      targets: [{ kind: 'permanent', oid: bearOid }],
    });
    res = passBoth(res);

    expect(lookupObject(res.state.objects, cryOid)?.zone).toBe('exile');
    expect(lookupObject(res.state.objects, cryOid)?.haunting?.oid).toBe(bearOid);
    expect(res.state.players[1].hand).toHaveLength(1);

    // Kill Bear -> Cry triggers from exile -> opponent discards second card
    res = apply(res, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(res.state, 0, 'Murder'),
      targets: [{ kind: 'permanent', oid: bearOid }],
    });
    res = passBoth(res);

    const deathDec = pendingDecision(res.state);
    expect(deathDec?.kind).toBe('triggerTargets');
    if (deathDec?.kind !== 'triggerTargets') throw new Error('expected cry haunted-death triggerTargets');
    res = apply(res, {
      type: 'chooseTriggerTargets',
      player: 0,
      oid: deathDec.oid,
      targets: [{ kind: 'player', player: 1 }],
    });
    res = passBoth(res);

    expect(res.state.players[1].hand).toHaveLength(0);

    // Countered Cry of Contrition must NOT trigger Haunt (CR 702.55a)
    let res2 = scenario({
      step: 'precombatMain',
      active: 0,
      hands: [[cry], [COUNTER]],
      battlefield: [...bf([SWAMP], 0), ...bf([bear, ISLAND], 1)],
      libraries: DEFAULT_LIBS,
    });
    const cry2 = handOidOf(res2.state, 0, 'Cry of Contrition');
    res2 = apply(res2, {
      type: 'castSpell',
      player: 0,
      oid: cry2,
      targets: [{ kind: 'player', player: 1 }],
    });
    res2 = apply(res2, { type: 'passPriority', player: 0 });
    res2 = apply(res2, {
      type: 'castSpell',
      player: 1,
      oid: handOidOf(res2.state, 1, 'Cancel'),
      targets: [{ kind: 'spell', oid: cry2 }],
    });
    res2 = passBoth(res2);

    expect(res2.state.stack).toHaveLength(0);
    expect(lookupObject(res2.state.objects, cry2)?.zone).toBe('graveyard');
  });

  it('Mourning Thrull gains life on both combat and noncombat damage; Sunhome Enforcer only on combat damage', () => {
    const thrull = mourningThrull();
    const enforcer = sunhomeEnforcer();
    const wall = creature('Wall of Stone', 0, 5);

    // Noncombat damage via Fight: Mourning Thrull triggers (+1 life), Sunhome Enforcer does NOT
    let res = scenario({
      step: 'precombatMain',
      active: 0,
      hands: [[FIGHT, FIGHT], []],
      battlefield: [...bf([thrull, enforcer, FOREST, FOREST], 0), ...bf([wall], 1)],
      libraries: DEFAULT_LIBS,
    });
    const thrullOid = oidOf(res.state, 'Mourning Thrull');
    const enforcerOid = oidOf(res.state, 'Sunhome Enforcer');
    const wallOid = oidOf(res.state, 'Wall of Stone');

    res = apply(res, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(res.state, 0, 'Prey Upon'),
      targets: [null],
      multiTargets: {
        0: [
          { kind: 'permanent', oid: thrullOid },
          { kind: 'permanent', oid: wallOid },
        ],
      },
    });
    res = passBoth(res); // Fight resolves -> Mourning Thrull trigger on stack
    expect(res.state.stack).toHaveLength(1);
    res = passBoth(res); // Mourning Thrull lifegain trigger resolves
    expect(res.state.players[0].life).toBe(21);

    // Sunhome Enforcer fights Wall of Stone -> noncombat damage -> NO trigger!
    res = apply(res, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(res.state, 0, 'Prey Upon'),
      targets: [null],
      multiTargets: {
        0: [
          { kind: 'permanent', oid: enforcerOid },
          { kind: 'permanent', oid: wallOid },
        ],
      },
    });
    res = passBoth(res);
    expect(res.state.stack).toHaveLength(0);
    expect(res.state.players[0].life).toBe(21);

    // Combat damage: both Mourning Thrull (1) and Sunhome Enforcer (2) trigger!
    let combat = scenario({
      step: 'declareAttackers',
      active: 0,
      battlefield: bf([thrull, enforcer], 0),
      libraries: DEFAULT_LIBS,
    });
    const tOid = oidOf(combat.state, 'Mourning Thrull');
    const eOid = oidOf(combat.state, 'Sunhome Enforcer');
    combat = apply(combat, {
      type: 'declareAttackers',
      player: 0,
      attackers: [
        { oid: tOid, defender: 1 },
        { oid: eOid, defender: 1 },
      ],
    });
    combat = passBoth(combat);
    while (
      combat.state.turn.step === 'declareBlockers' ||
      combat.state.turn.awaiting === 'triggerOrder' ||
      combat.state.stack.length > 0
    ) {
      if (combat.state.turn.awaiting === 'triggerOrder') {
        combat = apply(combat, legalActions(combat.state)[0]!);
      } else {
        combat = passBoth(combat);
      }
    }
    expect(combat.state.players[1].life).toBe(17);
    expect(combat.state.players[0].life).toBe(23);
  });

  it('Pillory of the Sleepless prevents attacking/blocking and causes enchanted creature controller to lose 1 life on their upkeep', () => {
    const pillory = pilloryOfTheSleepless();
    expect(renderOracleText(pillory)).toBe(
      'Enchant creature\nEnchanted creature can\'t attack or block.\nEnchanted creature has "At the beginning of your upkeep, you lose 1 life."',
    );

    const bear = creature('Grizzly Bears', 2, 2);
    let res = scenario({
      step: 'precombatMain',
      active: 0,
      hands: [[pillory], []],
      battlefield: [...bf([PLAINS, SWAMP, SWAMP], 0), ...bf([bear], 1)],
      libraries: DEFAULT_LIBS,
    });
    const pilloryOid = handOidOf(res.state, 0, 'Pillory of the Sleepless');
    const bearOid = oidOf(res.state, 'Grizzly Bears');

    // Cast Pillory on opponent's Grizzly Bears
    res = apply(res, {
      type: 'castSpell',
      player: 0,
      oid: pilloryOid,
      targets: [{ kind: 'permanent', oid: bearOid }],
    });
    res = passBoth(res);

    // Enchanted creature can't block
    expect(canBlock(res.state, bearOid, bearOid)).toBe(false);

    // Advance to opponent's upkeep (turn 2, player 1 active) -> opponent loses 1 life, player 0 does not
    const advanceToUpkeep = (current: ReduceResult, targetActive: 0 | 1): ReduceResult => {
      let s = current;
      for (let i = 0; i < 40; i += 1) {
        if (
          s.state.turn.active === targetActive &&
          s.state.turn.step === 'upkeep' &&
          s.state.stack.length === 0
        )
          break;
        const actions = legalActions(s.state);
        const pass: Action | undefined =
          actions.find((a) => a.type === 'passPriority') ??
          actions.find((a) => a.type === 'declareAttackers' && a.attackers.length === 0) ??
          actions[0];
        if (!pass) break;
        s = apply(s, pass);
      }
      return s;
    };

    res = advanceToUpkeep(res, 1);
    expect(res.state.players[0].life).toBe(20);
    expect(res.state.players[1].life).toBe(19);
    // On opponent's turn, enchanted creature still can't attack
    expect(eligibleAttackers(res.state)).not.toContain(bearOid);

    // Advance to player 0's next upkeep -> player 0 does NOT lose life!
    res = advanceToUpkeep(res, 0);
    expect(res.state.players[0].life).toBe(20);
    expect(res.state.players[1].life).toBe(19);
  });
});
