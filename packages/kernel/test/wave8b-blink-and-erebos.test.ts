import { mana, parseCard, renderOracleText, type Card } from '@mtg/dsl';
import {
  characteristicsOf,
  hasCardType,
  hasSubtype,
  lookupObject,
  pendingDecision,
  playerOf,
  scenario,
  type Action,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { ISLAND, PLAINS, SWAMP, creature, instant } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

function peelFromReality(): Card {
  return parseCard({
    id: 'avr-71',
    name: 'Peel from Reality',
    set: { code: 'AVR', collectorNumber: 71 },
    rarity: 'common',
    colors: ['U'],
    supertypes: [],
    subtypes: [],
    keywords: [],
    abilities: [],
    kind: 'instant',
    manaCost: mana({ generic: 1, U: 1 }),
    effects: [
      { kind: 'returnToHand', target: { kind: 'targetCreatureYouControl' } },
      { kind: 'returnToHand', target: { kind: 'targetCreatureYouDontControl' } },
    ],
  });
}

function ghostlyFlicker(): Card {
  return parseCard({
    id: 'avr-57',
    name: 'Ghostly Flicker',
    set: { code: 'AVR', collectorNumber: 57 },
    rarity: 'common',
    colors: ['U'],
    supertypes: [],
    subtypes: [],
    keywords: [],
    abilities: [],
    kind: 'instant',
    manaCost: mana({ generic: 2, U: 1 }),
    effects: [
      {
        kind: 'blinkPermanent',
        target: {
          kind: 'targetPermanentYouControl',
          filter: { cardTypes: ['artifact', 'creature', 'land'] },
          count: 2,
          minimum: 2,
        },
      },
    ],
  });
}

function conjurersCloset(): Card {
  return parseCard({
    id: 'avr-214',
    name: "Conjurer's Closet",
    set: { code: 'AVR', collectorNumber: 214 },
    rarity: 'rare',
    colors: [],
    supertypes: [],
    subtypes: [],
    keywords: [],
    effects: [],
    kind: 'artifact',
    manaCost: mana({ generic: 5 }),
    abilities: [
      {
        kind: 'triggered',
        condition: 'beginningOfYourEndStep',
        optional: true,
        effects: [{ kind: 'blinkPermanent', target: { kind: 'targetCreatureYouControl' } }],
      },
    ],
  });
}

function erebos(): Card {
  return parseCard({
    id: 'ths-85',
    name: 'Erebos, God of the Dead',
    set: { code: 'THS', collectorNumber: 85 },
    rarity: 'mythic',
    colors: ['B'],
    supertypes: ['legendary'],
    subtypes: ['God'],
    keywords: [],
    keywordAbilities: [{ kind: 'indestructible' }],
    effects: [],
    kind: 'creature',
    enchantment: true,
    power: 5,
    toughness: 7,
    manaCost: mana({ generic: 3, B: 1 }),
    abilities: [
      {
        kind: 'static',
        scope: 'self',
        subtype: null,
        modification: { kind: 'notACreature' },
        enabledWhile: { kind: 'devotionLessThan', colors: ['B'], lessThan: 5, printedReminder: true },
        printedSubjectReference: 'cardNameBeforeComma',
      },
      { kind: 'staticGameRule', rule: 'opponentsCantGainLife' },
      {
        kind: 'activated',
        cost: { mana: mana({ generic: 1, B: 1 }), tapSelf: false, sacrificeSelf: false, payLife: 2 },
        effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
      },
    ],
  });
}

function rescueFromTheUnderworld(): Card {
  return parseCard({
    id: 'ths-102',
    name: 'Rescue from the Underworld',
    set: { code: 'THS', collectorNumber: 102 },
    rarity: 'uncommon',
    colors: ['B'],
    supertypes: [],
    subtypes: [],
    keywords: [],
    abilities: [],
    kind: 'instant',
    manaCost: mana({ generic: 4, B: 1 }),
    additionalCost: { sacrificeMatching: { count: 1, filter: { cardTypes: ['creature'] } } },
    effects: [
      {
        kind: 'returnFromGraveyard',
        target: { kind: 'targetCardInYourGraveyard', filter: { cardTypes: ['creature'] } },
        control: 'you',
        withSacrificedAtNextUpkeep: true,
      },
      { kind: 'exileThisSpell' },
    ],
  });
}

function etbLifegainCreature(name = 'Cathedral Sanctifier', amount = 3): Card {
  return creature(name, 1, 1, {
    cost: { W: 1 },
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        effects: [{ kind: 'gainLife', amount, target: { kind: 'noTarget' } }],
      },
    ],
  });
}

function etbDrawCreature(name = 'Elvish Visionary'): Card {
  return creature(name, 1, 1, {
    cost: { generic: 1, G: 1 },
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
      },
    ],
  });
}

function soulWarden(): Card {
  return creature('Soul Warden', 1, 1, {
    cost: { W: 1 },
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'enters', subject: { other: true, filter: { cardTypes: ['creature'] } } },
        effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
      },
    ],
  });
}

function blackPipPermanent(name: string, bPips: number): Card {
  return creature(name, 2, 2, { cost: { B: bPips } });
}

function hybridBlackWhitePermanent(): Card {
  return parseCard({
    id: 'hybrid-bw',
    name: 'Mourning Thrull',
    set: { code: 'GPT', collectorNumber: 121 },
    rarity: 'common',
    colors: ['W', 'B'],
    supertypes: [],
    subtypes: ['Thrull'],
    keywords: [],
    effects: [],
    abilities: [],
    kind: 'creature',
    power: 1,
    toughness: 1,
    manaCost: { generic: 1, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false, hybrid: { 'W/B': 1 } },
  });
}

function murder(): Card {
  return instant('Murder', [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }], {
    generic: 1,
    B: 2,
  });
}

function demystify(): Card {
  return instant(
    'Demystify',
    [
      {
        kind: 'destroyPermanent',
        target: { kind: 'targetPermanent', filter: { cardTypes: ['enchantment'] } },
      },
    ],
    { W: 1 },
  );
}

function lifegainInstant(amount = 4): Card {
  return instant('Healing Salve', [{ kind: 'gainLife', amount, target: { kind: 'noTarget' } }], { W: 1 });
}

function exileGraveyardCard(): Card {
  return instant('Cremate', [{ kind: 'exileTarget', target: { kind: 'targetCardInAGraveyard' } }], { B: 1 });
}

function bear(name = 'Grizzly Bears'): Card {
  return creature(name, 2, 2);
}

function lands(card: Card, count: number, controller: 0 | 1) {
  return Array.from({ length: count }, () => ({ card, controller }));
}

function passUntil(
  start: ReduceResult,
  predicate: (result: ReduceResult) => boolean,
  maxSteps = 120,
): ReduceResult {
  let current = start;
  for (let i = 0; i < maxSteps; i++) {
    if (predicate(current)) return current;
    const decision = pendingDecision(current.state);
    if (decision === null) throw new Error('game ended before predicate was met');
    const pass = decision.options.find((option) => option.type === 'passPriority');
    if (pass !== undefined) {
      current = apply(current, pass);
      continue;
    }
    const emptyAttackers = decision.options.find(
      (option) => option.type === 'declareAttackers' && option.attackers.length === 0,
    );
    if (emptyAttackers !== undefined) {
      current = apply(current, emptyAttackers);
      continue;
    }
    const emptyBlockers = decision.options.find(
      (option) => option.type === 'declareBlockers' && option.blocks.length === 0,
    );
    if (emptyBlockers !== undefined) {
      current = apply(current, emptyBlockers);
      continue;
    }
    const timestampOrOrder = decision.options.find((option) => option.type === 'chooseEntryTimestampNext');
    if (timestampOrOrder !== undefined) {
      current = apply(current, timestampOrOrder);
      continue;
    }
    throw new Error(`unexpected non-pass decision: ${decision.options.map((o) => o.type).join(', ')}`);
  }
  throw new Error('passUntil exceeded maxSteps');
}

function resolveAll(start: ReduceResult): ReduceResult {
  return passUntil(start, (res) => res.state.stack.length === 0 && res.state.turn.awaiting === null);
}

function castAction(state: ReduceResult['state'], cardName: string): Extract<Action, { type: 'castSpell' }> {
  const decision = pendingDecision(state);
  if (decision === null) throw new Error('no pending decision');
  for (const option of decision.options) {
    if (option.type === 'castSpell' && lookupObject(state.objects, option.oid)?.card.name === cardName) {
      return option;
    }
  }
  throw new Error(`no legal castSpell option for ${cardName}`);
}

describe('Peel from Reality (two-slot creature bounce)', () => {
  it('renders exact Oracle text', () => {
    expect(renderOracleText(peelFromReality())).toBe(
      "Return target creature you control and target creature you don't control to their owners' hands.",
    );
  });

  for (const seat of [0, 1] as const) {
    it(`bounces one controlled creature and one opposing creature when cast by seat ${seat}`, () => {
      const opp = seat === 0 ? 1 : 0;
      const start = scenario({
        active: seat,
        battlefield: [
          ...lands(ISLAND, 2, seat),
          { card: bear('Ally Bear'), controller: seat },
          { card: bear('Enemy Bear'), controller: opp },
        ],
        hands: seat === 0 ? [[peelFromReality()], []] : [[], [peelFromReality()]],
      });
      const allyOid = oidOf(start.state, 'Ally Bear');
      const enemyOid = oidOf(start.state, 'Enemy Bear');
      const peelOid = handOidOf(start.state, seat, 'Peel from Reality');

      const cast = apply(start, {
        type: 'castSpell',
        player: seat,
        oid: peelOid,
        targets: [
          { kind: 'permanent', oid: allyOid },
          { kind: 'permanent', oid: enemyOid },
        ],
      });
      const done = resolveAll(cast);

      expect(lookupObject(done.state.objects, allyOid)?.zone).toBe('hand');
      expect(lookupObject(done.state.objects, enemyOid)?.zone).toBe('hand');
      expect(playerOf(done.state, seat).hand).toContain(allyOid);
      expect(playerOf(done.state, opp).hand).toContain(enemyOid);
    });
  }

  it('requires both a controlled creature and an opposing creature to cast', () => {
    const start = scenario({
      active: 0,
      battlefield: [...lands(ISLAND, 2, 0), { card: bear('Only Mine'), controller: 0 }],
      hands: [[peelFromReality()], []],
    });
    const decision = pendingDecision(start.state);
    expect(decision?.options.some((o) => o.type === 'castSpell')).toBe(false);
  });

  it('CR 608.2b: still bounces the surviving target if the other leaves before resolution', () => {
    const start = scenario({
      active: 0,
      battlefield: [
        ...lands(ISLAND, 2, 0),
        ...lands(SWAMP, 3, 1),
        { card: bear('Ally Bear'), controller: 0 },
        { card: bear('Enemy Bear'), controller: 1 },
      ],
      hands: [[peelFromReality()], [murder()]],
    });
    const allyOid = oidOf(start.state, 'Ally Bear');
    const enemyOid = oidOf(start.state, 'Enemy Bear');
    const peelOid = handOidOf(start.state, 0, 'Peel from Reality');
    const murderOid = handOidOf(start.state, 1, 'Murder');

    let cur = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: peelOid,
      targets: [
        { kind: 'permanent', oid: allyOid },
        { kind: 'permanent', oid: enemyOid },
      ],
    });
    cur = apply(cur, { type: 'passPriority', player: 0 });
    cur = apply(cur, {
      type: 'castSpell',
      player: 1,
      oid: murderOid,
      targets: [{ kind: 'permanent', oid: allyOid }],
    });
    const done = resolveAll(cur);

    expect(lookupObject(done.state.objects, allyOid)?.zone).toBe('graveyard');
    expect(lookupObject(done.state.objects, enemyOid)?.zone).toBe('hand');
  });
});

describe('Ghostly Flicker (multi-target blink)', () => {
  it('renders exact Oracle text', () => {
    expect(renderOracleText(ghostlyFlicker())).toBe(
      'Exile two target artifacts, creatures, and/or lands you control, then return those cards to the battlefield under your control.',
    );
  });

  for (const seat of [0, 1] as const) {
    it(`blinks two controlled permanents simultaneously and re-triggers ETBs for seat ${seat}`, () => {
      const start = scenario({
        active: seat,
        battlefield: [
          ...lands(ISLAND, 3, seat),
          { card: etbLifegainCreature('Sanctifier', 3), controller: seat, tapped: true, charge: 2 },
          { card: etbDrawCreature('Visionary'), controller: seat },
        ],
        hands: seat === 0 ? [[ghostlyFlicker()], []] : [[], [ghostlyFlicker()]],
        libraries: seat === 0 ? [[ISLAND, ISLAND], [ISLAND]] : [[ISLAND], [ISLAND, ISLAND]],
      });
      const sancOid = oidOf(start.state, 'Sanctifier');
      const visOid = oidOf(start.state, 'Visionary');
      const flickerOid = handOidOf(start.state, seat, 'Ghostly Flicker');

      expect(lookupObject(start.state.objects, sancOid)?.tapped).toBe(true);
      expect(lookupObject(start.state.objects, sancOid)?.counters.charge).toBe(2);
      const lifeBefore = playerOf(start.state, seat).life;
      const handBefore = playerOf(start.state, seat).hand.length;

      const cast = apply(start, {
        type: 'castSpell',
        player: seat,
        oid: flickerOid,
        targets: [null],
        multiTargets: {
          0: [
            { kind: 'permanent', oid: sancOid },
            { kind: 'permanent', oid: visOid },
          ],
        },
      });
      const done = resolveAll(cast);

      expect(lookupObject(done.state.objects, sancOid)?.zone).toBe('battlefield');
      expect(lookupObject(done.state.objects, visOid)?.zone).toBe('battlefield');
      expect(lookupObject(done.state.objects, sancOid)?.tapped).toBe(false);
      expect(lookupObject(done.state.objects, sancOid)?.counters.charge ?? 0).toBe(0);
      expect(playerOf(done.state, seat).life).toBe(lifeBefore + 3);
      expect(playerOf(done.state, seat).hand.length).toBe(handBefore);
    });
  }

  it('can blink a tapped land and a creature, returning the land untapped, and triggers Soul Warden for simultaneous entry', () => {
    const start = scenario({
      active: 0,
      battlefield: [
        ...lands(ISLAND, 3, 0),
        { card: PLAINS, controller: 0, tapped: true },
        { card: soulWarden(), controller: 0 },
        { card: bear('Bear'), controller: 0 },
      ],
      hands: [[ghostlyFlicker()], []],
    });
    const plainsOid = oidOf(start.state, 'Plains');
    const bearOid = oidOf(start.state, 'Bear');
    const flickerOid = handOidOf(start.state, 0, 'Ghostly Flicker');
    const lifeBefore = playerOf(start.state, 0).life;

    const cast = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: flickerOid,
      targets: [null],
      multiTargets: {
        0: [
          { kind: 'permanent', oid: plainsOid },
          { kind: 'permanent', oid: bearOid },
        ],
      },
    });
    const done = resolveAll(cast);

    expect(lookupObject(done.state.objects, plainsOid)?.tapped).toBe(false);
    expect(lookupObject(done.state.objects, bearOid)?.zone).toBe('battlefield');
    expect(playerOf(done.state, 0).life).toBe(lifeBefore + 1);
  });

  it('CR 608.2b: blinks the remaining legal target if one target is destroyed in response', () => {
    const start = scenario({
      active: 0,
      battlefield: [
        ...lands(ISLAND, 3, 0),
        ...lands(SWAMP, 3, 1),
        { card: etbLifegainCreature('Sanctifier', 3), controller: 0 },
        { card: bear('Doomed Bear'), controller: 0 },
      ],
      hands: [[ghostlyFlicker()], [murder()]],
    });
    const sancOid = oidOf(start.state, 'Sanctifier');
    const bearOid = oidOf(start.state, 'Doomed Bear');
    const flickerOid = handOidOf(start.state, 0, 'Ghostly Flicker');
    const murderOid = handOidOf(start.state, 1, 'Murder');
    const lifeBefore = playerOf(start.state, 0).life;

    let cur = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: flickerOid,
      targets: [null],
      multiTargets: {
        0: [
          { kind: 'permanent', oid: sancOid },
          { kind: 'permanent', oid: bearOid },
        ],
      },
    });
    cur = apply(cur, { type: 'passPriority', player: 0 });
    cur = apply(cur, {
      type: 'castSpell',
      player: 1,
      oid: murderOid,
      targets: [{ kind: 'permanent', oid: bearOid }],
    });
    const done = resolveAll(cur);

    expect(lookupObject(done.state.objects, bearOid)?.zone).toBe('graveyard');
    expect(lookupObject(done.state.objects, sancOid)?.zone).toBe('battlefield');
    expect(playerOf(done.state, 0).life).toBe(lifeBefore + 3);
  });

  it('CR 111.7: blinking a token and a nontoken returns only the nontoken while the token stays exiled', () => {
    const start = scenario({
      active: 0,
      battlefield: [
        ...lands(ISLAND, 3, 0),
        { card: etbLifegainCreature('Sanctifier', 3), controller: 0 },
        { card: bear('Bear Token'), controller: 0, token: true },
      ],
      hands: [[ghostlyFlicker()], []],
    });
    const sancOid = oidOf(start.state, 'Sanctifier');
    const tokOid = oidOf(start.state, 'Bear Token');
    const flickerOid = handOidOf(start.state, 0, 'Ghostly Flicker');
    const lifeBefore = playerOf(start.state, 0).life;

    const done = resolveAll(
      apply(start, {
        type: 'castSpell',
        player: 0,
        oid: flickerOid,
        targets: [null],
        multiTargets: {
          0: [
            { kind: 'permanent', oid: sancOid },
            { kind: 'permanent', oid: tokOid },
          ],
        },
      }),
    );

    expect(lookupObject(done.state.objects, sancOid)?.zone).toBe('battlefield');
    expect(lookupObject(done.state.objects, tokOid)?.zone).toBe('exile');
    expect(playerOf(done.state, 0).life).toBe(lifeBefore + 3);
  });
});

describe("Conjurer's Closet (optional end-step blink trigger)", () => {
  it('renders exact Oracle text', () => {
    expect(renderOracleText(conjurersCloset())).toBe(
      'At the beginning of your end step, you may exile target creature you control, then return that card to the battlefield under your control.',
    );
  });

  for (const seat of [0, 1] as const) {
    it(`triggers at seat ${seat}'s end step and blinks when accepted`, () => {
      const start = scenario({
        active: seat,
        battlefield: [
          { card: conjurersCloset(), controller: seat },
          { card: etbLifegainCreature('Sanctifier', 3), controller: seat, tapped: true, charge: 1 },
        ],
      });
      const sancOid = oidOf(start.state, 'Sanctifier');
      expect(lookupObject(start.state.objects, sancOid)?.tapped).toBe(true);
      expect(lookupObject(start.state.objects, sancOid)?.counters.charge).toBe(1);
      const lifeBefore = playerOf(start.state, seat).life;

      const atTarget = passUntil(
        start,
        (res) => pendingDecision(res.state)?.options.some((o) => o.type === 'chooseTriggerTargets') === true,
      );
      const targetOpt = pendingDecision(atTarget.state)?.options.find(
        (o) =>
          o.type === 'chooseTriggerTargets' &&
          o.targets[0]?.kind === 'permanent' &&
          o.targets[0].oid === sancOid,
      );
      expect(targetOpt).toBeDefined();
      const targeted = apply(atTarget, targetOpt!);
      const atChoice = passUntil(
        targeted,
        (res) => pendingDecision(res.state)?.options.some((o) => o.type === 'answerOptionalTrigger') === true,
      );
      const acceptOpt = pendingDecision(atChoice.state)?.options.find(
        (o) => o.type === 'answerOptionalTrigger' && o.accept === true,
      );
      expect(acceptOpt).toBeDefined();
      const accept = apply(atChoice, acceptOpt!);
      const done = resolveAll(accept);

      expect(lookupObject(done.state.objects, sancOid)?.zone).toBe('battlefield');
      expect(lookupObject(done.state.objects, sancOid)?.tapped).toBe(false);
      expect(lookupObject(done.state.objects, sancOid)?.counters.charge ?? 0).toBe(0);
      expect(playerOf(done.state, seat).life).toBe(lifeBefore + 3);
    });
  }

  it('leaves the creature untouched when declined and does not trigger on opponent end step', () => {
    const start = scenario({
      active: 0,
      battlefield: [
        { card: conjurersCloset(), controller: 0 },
        { card: etbLifegainCreature('Sanctifier', 3), controller: 0, tapped: true, charge: 1 },
      ],
      libraries: [
        [ISLAND, ISLAND],
        [ISLAND, ISLAND],
      ],
    });
    const sancOid = oidOf(start.state, 'Sanctifier');
    const lifeBefore = playerOf(start.state, 0).life;

    const atTarget = passUntil(
      start,
      (res) => pendingDecision(res.state)?.options.some((o) => o.type === 'chooseTriggerTargets') === true,
    );
    const targetOpt = pendingDecision(atTarget.state)?.options.find(
      (o) =>
        o.type === 'chooseTriggerTargets' &&
        o.targets[0]?.kind === 'permanent' &&
        o.targets[0].oid === sancOid,
    );
    expect(targetOpt).toBeDefined();
    const targeted = apply(atTarget, targetOpt!);
    const atChoice = passUntil(
      targeted,
      (res) => pendingDecision(res.state)?.options.some((o) => o.type === 'answerOptionalTrigger') === true,
    );
    const declineOpt = pendingDecision(atChoice.state)?.options.find(
      (o) => o.type === 'answerOptionalTrigger' && o.accept === false,
    );
    expect(declineOpt).toBeDefined();
    const declined = apply(atChoice, declineOpt!);
    expect(lookupObject(declined.state.objects, sancOid)?.tapped).toBe(true);
    expect(lookupObject(declined.state.objects, sancOid)?.counters.charge).toBe(1);
    expect(playerOf(declined.state, 0).life).toBe(lifeBefore);

    const nextOwnTurn = passUntil(
      declined,
      (res) => res.state.turn.active === 0 && res.state.turn.number > start.state.turn.number,
    );
    expect(nextOwnTurn.state.turn.active).toBe(0);
    expect(playerOf(nextOwnTurn.state, 0).life).toBe(lifeBefore);
  });
});

describe('Erebos, God of the Dead (devotion toggle, opponent life-gain prevention, draw activation)', () => {
  it('renders exact Oracle text', () => {
    expect(renderOracleText(erebos())).toBe(
      "Indestructible\nAs long as your devotion to black is less than five, Erebos isn't a creature. (Each {B} in the mana costs of permanents you control counts toward your devotion to black.)\nYour opponents can't gain life.\n{1}{B}, Pay 2 life: Draw a card.",
    );
  });

  it('is an enchantment (not a creature or God) when devotion < 5, and becomes a 5/7 creature at devotion >= 5 including hybrid pips', () => {
    const lowDevotion = scenario({
      active: 0,
      battlefield: [
        ...lands(SWAMP, 4, 0),
        ...lands(PLAINS, 1, 1),
        ...lands(SWAMP, 3, 1),
        { card: erebos(), controller: 0 },
        { card: blackPipPermanent('Shade', 3), controller: 0 },
      ],
      hands: [[], [murder(), demystify()]],
    });
    const erebosOid = oidOf(lowDevotion.state, 'Erebos, God of the Dead');
    expect(hasCardType(lowDevotion.state, erebosOid, 'enchantment')).toBe(true);
    expect(hasCardType(lowDevotion.state, erebosOid, 'creature')).toBe(false);
    expect(hasSubtype(lowDevotion.state, erebosOid, 'God')).toBe(false);

    const passed = apply(lowDevotion, { type: 'passPriority', player: 0 });
    const oppOpts = pendingDecision(passed.state)?.options ?? [];
    expect(
      oppOpts.some(
        (o) =>
          o.type === 'castSpell' &&
          lookupObject(passed.state.objects, o.oid)?.card.name === 'Murder' &&
          o.targets[0]?.kind === 'permanent' &&
          o.targets[0].oid === erebosOid,
      ),
    ).toBe(false);
    expect(
      oppOpts.some(
        (o) =>
          o.type === 'castSpell' &&
          lookupObject(passed.state.objects, o.oid)?.card.name === 'Demystify' &&
          o.targets[0]?.kind === 'permanent' &&
          o.targets[0].oid === erebosOid,
      ),
    ).toBe(true);

    const highDevotion = scenario({
      active: 0,
      battlefield: [
        { card: erebos(), controller: 0 },
        { card: blackPipPermanent('Shade', 3), controller: 0 },
        { card: hybridBlackWhitePermanent(), controller: 0 },
      ],
    });
    const erebosHighOid = oidOf(highDevotion.state, 'Erebos, God of the Dead');
    expect(hasCardType(highDevotion.state, erebosHighOid, 'enchantment')).toBe(true);
    expect(hasCardType(highDevotion.state, erebosHighOid, 'creature')).toBe(true);
    expect(hasSubtype(highDevotion.state, erebosHighOid, 'God')).toBe(true);
    expect(characteristicsOf(highDevotion.state, erebosHighOid).power).toBe(5);
    expect(characteristicsOf(highDevotion.state, erebosHighOid).toughness).toBe(7);
  });

  it('CR 506.4: stops dealing combat damage if devotion drops below 5 mid-combat', () => {
    const start = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        ...lands(SWAMP, 3, 1),
        { card: erebos(), controller: 0 },
        { card: blackPipPermanent('Devotion Battery', 4), controller: 0 },
      ],
      hands: [[], [murder()]],
    });
    const erebosOid = oidOf(start.state, 'Erebos, God of the Dead');
    const batteryOid = oidOf(start.state, 'Devotion Battery');
    const murderOid = handOidOf(start.state, 1, 'Murder');
    const oppLifeBefore = playerOf(start.state, 1).life;

    let cur = apply(start, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: erebosOid, defender: 1 }],
    });
    cur = apply(cur, { type: 'passPriority', player: 0 });
    cur = apply(cur, {
      type: 'castSpell',
      player: 1,
      oid: murderOid,
      targets: [{ kind: 'permanent', oid: batteryOid }],
    });
    cur = passUntil(cur, (res) => res.state.turn.step === 'postcombatMain');

    expect(hasCardType(cur.state, erebosOid, 'creature')).toBe(false);
    expect(playerOf(cur.state, 1).life).toBe(oppLifeBefore);
  });

  for (const seat of [0, 1] as const) {
    it(`prevents opponent life gain while still allowing controller (seat ${seat}) to gain life, even when not a creature`, () => {
      const opp = seat === 0 ? 1 : 0;
      const start = scenario({
        active: seat,
        battlefield: [
          ...lands(PLAINS, 2, seat),
          ...lands(PLAINS, 2, opp),
          { card: erebos(), controller: seat },
        ],
        hands: [[lifegainInstant(4)], [lifegainInstant(4)]],
      });
      const ownLifeBefore = playerOf(start.state, seat).life;
      const oppLifeBefore = playerOf(start.state, opp).life;

      const ownCast = apply(start, castAction(start.state, 'Healing Salve'));
      const afterOwn = resolveAll(ownCast);
      expect(playerOf(afterOwn.state, seat).life).toBe(ownLifeBefore + 4);

      const toOpp = apply(afterOwn, { type: 'passPriority', player: seat });
      const oppCast = apply(toOpp, castAction(toOpp.state, 'Healing Salve'));
      const afterOpp = resolveAll(oppCast);
      expect(playerOf(afterOpp.state, opp).life).toBe(oppLifeBefore);
    });
  }

  it('activates {1}{B}, Pay 2 life: Draw a card even while not a creature', () => {
    const start = scenario({
      active: 0,
      battlefield: [...lands(SWAMP, 2, 0), { card: erebos(), controller: 0 }],
      hands: [[], []],
      libraries: [[SWAMP, SWAMP], [SWAMP]],
    });
    const erebosOid = oidOf(start.state, 'Erebos, God of the Dead');
    expect(hasCardType(start.state, erebosOid, 'creature')).toBe(false);
    const lifeBefore = playerOf(start.state, 0).life;
    const handBefore = playerOf(start.state, 0).hand.length;

    const decision = pendingDecision(start.state);
    const activate = decision?.options.find(
      (option) => option.type === 'activateAbility' && option.oid === erebosOid,
    );
    expect(activate).toBeDefined();
    const done = resolveAll(apply(start, activate!));

    expect(playerOf(done.state, 0).life).toBe(lifeBefore - 2);
    expect(playerOf(done.state, 0).hand.length).toBe(handBefore + 1);
  });

  it('CR 603.6b: entering with devotion < 5 does not trigger creature-ETB, entering with devotion >= 5 does', () => {
    const lowStart = scenario({
      active: 0,
      battlefield: [...lands(SWAMP, 4, 0), { card: soulWarden(), controller: 0 }],
      hands: [[erebos()], []],
    });
    const lifeLow = playerOf(lowStart.state, 0).life;
    const afterLow = resolveAll(apply(lowStart, castAction(lowStart.state, 'Erebos, God of the Dead')));
    expect(playerOf(afterLow.state, 0).life).toBe(lifeLow);

    const highStart = scenario({
      active: 0,
      battlefield: [
        ...lands(SWAMP, 4, 0),
        { card: soulWarden(), controller: 0 },
        { card: blackPipPermanent('Devotion Four', 4), controller: 0 },
      ],
      hands: [[erebos()], []],
    });
    const lifeHigh = playerOf(highStart.state, 0).life;
    const afterHigh = resolveAll(apply(highStart, castAction(highStart.state, 'Erebos, God of the Dead')));
    expect(playerOf(afterHigh.state, 0).life).toBe(lifeHigh + 1);
  });
});

describe('Rescue from the Underworld (sacrifice-linked delayed upkeep return + self-exile)', () => {
  it('renders exact Oracle text', () => {
    expect(renderOracleText(rescueFromTheUnderworld())).toBe(
      'As an additional cost to cast this spell, sacrifice a creature.\nChoose target creature card in your graveyard. Return that card and the sacrificed card to the battlefield under your control at the beginning of your next upkeep. Exile Rescue from the Underworld.',
    );
  });

  for (const seat of [0, 1] as const) {
    it(`sacrifices a creature, exiles itself, and returns both cards simultaneously at seat ${seat}'s next upkeep`, () => {
      const start = scenario({
        active: seat,
        battlefield: [
          ...lands(SWAMP, 5, seat),
          { card: etbLifegainCreature('Sacrificed Sanctifier', 3), controller: seat },
        ],
        graveyards:
          seat === 0
            ? [[etbDrawCreature('Graveyard Visionary')], []]
            : [[], [etbDrawCreature('Graveyard Visionary')]],
        hands: seat === 0 ? [[rescueFromTheUnderworld()], []] : [[], [rescueFromTheUnderworld()]],
        libraries: [
          [SWAMP, SWAMP, SWAMP],
          [SWAMP, SWAMP, SWAMP],
        ],
      });
      const sacOid = oidOf(start.state, 'Sacrificed Sanctifier');
      const gyOid = playerOf(start.state, seat).graveyard[0]!;
      const rescueOid = handOidOf(start.state, seat, 'Rescue from the Underworld');
      const lifeBefore = playerOf(start.state, seat).life;

      const cast = apply(start, {
        type: 'castSpell',
        player: seat,
        oid: rescueOid,
        targets: [{ kind: 'card', oid: gyOid }, null],
        sacrifices: [sacOid],
      });
      expect(lookupObject(cast.state.objects, sacOid)?.zone).toBe('graveyard');

      const resolved = resolveAll(cast);
      expect(lookupObject(resolved.state.objects, rescueOid)?.zone).toBe('exile');
      expect(lookupObject(resolved.state.objects, sacOid)?.zone).toBe('graveyard');
      expect(lookupObject(resolved.state.objects, gyOid)?.zone).toBe('graveyard');
      expect(resolved.state.delayedZoneChanges?.length).toBe(1);

      const oppMain = passUntil(
        resolved,
        (res) => res.state.turn.active !== seat && res.state.turn.step === 'precombatMain',
      );
      expect(lookupObject(oppMain.state.objects, sacOid)?.zone).toBe('graveyard');
      expect(lookupObject(oppMain.state.objects, gyOid)?.zone).toBe('graveyard');

      const nextOwnMain = passUntil(
        oppMain,
        (res) =>
          res.state.turn.active === seat &&
          res.state.turn.step === 'precombatMain' &&
          res.state.turn.number > start.state.turn.number,
      );
      expect(lookupObject(nextOwnMain.state.objects, sacOid)?.zone).toBe('battlefield');
      expect(lookupObject(nextOwnMain.state.objects, gyOid)?.zone).toBe('battlefield');
      expect(lookupObject(nextOwnMain.state.objects, sacOid)?.controller).toBe(seat);
      expect(lookupObject(nextOwnMain.state.objects, gyOid)?.controller).toBe(seat);
      expect(nextOwnMain.state.delayedZoneChanges).toBeUndefined();
      expect(playerOf(nextOwnMain.state, seat).life).toBe(lifeBefore + 3);
    });
  }

  it('CR 608.2b: fizzles to graveyard (not exile) with no delayed return if the graveyard target is exiled in response', () => {
    const start = scenario({
      active: 0,
      battlefield: [
        ...lands(SWAMP, 5, 0),
        ...lands(SWAMP, 1, 1),
        { card: bear('Sacrificed Bear'), controller: 0 },
      ],
      graveyards: [[bear('Target Bear')], []],
      hands: [[rescueFromTheUnderworld()], [exileGraveyardCard()]],
    });
    const sacOid = oidOf(start.state, 'Sacrificed Bear');
    const gyOid = playerOf(start.state, 0).graveyard[0]!;
    const rescueOid = handOidOf(start.state, 0, 'Rescue from the Underworld');
    const cremateOid = handOidOf(start.state, 1, 'Cremate');

    let cur = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: rescueOid,
      targets: [{ kind: 'card', oid: gyOid }, null],
      sacrifices: [sacOid],
    });
    cur = apply(cur, { type: 'passPriority', player: 0 });
    cur = apply(cur, {
      type: 'castSpell',
      player: 1,
      oid: cremateOid,
      targets: [{ kind: 'card', oid: gyOid }],
    });
    const done = resolveAll(cur);

    expect(lookupObject(done.state.objects, gyOid)?.zone).toBe('exile');
    expect(lookupObject(done.state.objects, rescueOid)?.zone).toBe('graveyard');
    expect(lookupObject(done.state.objects, sacOid)?.zone).toBe('graveyard');
    expect(done.state.delayedZoneChanges).toBeUndefined();
  });

  it('still returns the surviving card at next upkeep if the other card leaves the graveyard before upkeep', () => {
    const start = scenario({
      active: 0,
      battlefield: [
        ...lands(SWAMP, 5, 0),
        ...lands(SWAMP, 1, 1),
        { card: bear('Sacrificed Bear'), controller: 0 },
      ],
      graveyards: [[bear('Target Bear')], []],
      hands: [[rescueFromTheUnderworld()], [exileGraveyardCard()]],
      libraries: [
        [SWAMP, SWAMP, SWAMP],
        [SWAMP, SWAMP, SWAMP],
      ],
    });
    const sacOid = oidOf(start.state, 'Sacrificed Bear');
    const gyOid = playerOf(start.state, 0).graveyard[0]!;
    const rescueOid = handOidOf(start.state, 0, 'Rescue from the Underworld');
    const cremateOid = handOidOf(start.state, 1, 'Cremate');

    let cur = resolveAll(
      apply(start, {
        type: 'castSpell',
        player: 0,
        oid: rescueOid,
        targets: [{ kind: 'card', oid: gyOid }, null],
        sacrifices: [sacOid],
      }),
    );
    expect(lookupObject(cur.state.objects, rescueOid)?.zone).toBe('exile');

    cur = apply(cur, { type: 'passPriority', player: 0 });
    cur = resolveAll(
      apply(cur, {
        type: 'castSpell',
        player: 1,
        oid: cremateOid,
        targets: [{ kind: 'card', oid: gyOid }],
      }),
    );
    expect(lookupObject(cur.state.objects, gyOid)?.zone).toBe('exile');

    const nextOwnMain = passUntil(
      cur,
      (res) =>
        res.state.turn.active === 0 &&
        res.state.turn.step === 'precombatMain' &&
        res.state.turn.number > start.state.turn.number,
    );
    expect(lookupObject(nextOwnMain.state.objects, gyOid)?.zone).toBe('exile');
    expect(lookupObject(nextOwnMain.state.objects, sacOid)?.zone).toBe('battlefield');
  });
});
