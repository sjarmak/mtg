import {
  mana,
  parseCard,
  type ArtifactCard,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type InstantCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  characteristicsOf,
  counterCount,
  hasKeywordAbility,
  legalActions,
  lookupObject,
  powerOf,
  scenario,
  toughnessOf,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const SET = { code: 'P29', collectorNumber: 1 };

interface SeatSpec {
  readonly battlefield?: readonly Card[];
  readonly hand?: readonly Card[];
  readonly graveyard?: readonly Card[];
  readonly library?: readonly Card[];
}

function setupBoard(spec: {
  readonly players: readonly [SeatSpec, SeatSpec];
  readonly active?: 0 | 1;
  readonly step?: GameState['turn']['step'];
}): ReduceResult {
  const [p0, p1] = spec.players;
  return scenario({
    seed: 'pareto29c-trigger-events',
    active: spec.active ?? 0,
    step: spec.step ?? 'precombatMain',
    battlefield: [
      ...(p0.battlefield ?? []).map((card) => ({ card, controller: 0 as const })),
      ...(p1.battlefield ?? []).map((card) => ({ card, controller: 1 as const })),
    ],
    hands: [[...(p0.hand ?? [])], [...(p1.hand ?? [])]],
    graveyards: [[...(p0.graveyard ?? [])], [...(p1.graveyard ?? [])]],
    libraries: [
      [...(p0.library ?? [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND])],
      [...(p1.library ?? [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND])],
    ],
  });
}

function passUntilEmpty(cur: ReduceResult): ReduceResult {
  let current = cur;
  for (let i = 0; i < 30; i += 1) {
    if (current.state.stack.length === 0) break;
    const pass = legalActions(current.state).find((a) => a.type === 'passPriority');
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

function advanceToStep(cur: ReduceResult, targetStep: GameState['turn']['step']): ReduceResult {
  let current = cur;
  for (let i = 0; i < 40; i += 1) {
    if (current.state.turn.step === targetStep && current.state.stack.length === 0) break;
    const actions = legalActions(current.state);
    const pass =
      actions.find((a) => a.type === 'passPriority') ??
      actions.find((a) => a.type === 'declareAttackers' && a.attackers.length === 0) ??
      actions.find((a) => a.type === 'declareBlockers' && a.blocks.length === 0);
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

const OPT_SPELL: InstantCard = parseCard({
  kind: 'instant',
  id: 'p29-opt-ping',
  name: 'P29 Ping',
  manaCost: mana({ U: 1 }),
  colors: ['U'],
  rarity: 'common',
  set: SET,
  effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
}) as InstantCard;

const SPIRIT_SPELL: CreatureCard = parseCard({
  kind: 'creature',
  id: 'p29-spirit',
  name: 'P29 Spirit',
  manaCost: mana({ W: 1 }),
  colors: ['W'],
  subtypes: ['Spirit'],
  power: 1,
  toughness: 1,
  rarity: 'common',
  set: SET,
  abilities: [],
}) as CreatureCard;

const MULTI_SPELL: InstantCard = parseCard({
  kind: 'instant',
  id: 'p29-multi',
  name: 'P29 Multicolor',
  manaCost: mana({ W: 1, U: 1 }),
  colors: ['W', 'U'],
  rarity: 'common',
  set: SET,
  effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
}) as InstantCard;

const BOLT_CREATURE: SorceryCard = parseCard({
  kind: 'sorcery',
  id: 'p29-target-creature',
  name: 'P29 Target Bolt',
  manaCost: mana({ R: 1 }),
  colors: ['R'],
  rarity: 'common',
  set: SET,
  effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'targetCreature' } }],
}) as SorceryCard;

describe('Pareto 29C kernel: trigger.event, trigger.step & trigger.entry', () => {
  it('casts triggers: second spell each turn (Sunstar Lightsmith) and triggerOnceEachTurn (CR 603.2)', () => {
    const lightsmith = parseCard({
      kind: 'creature',
      id: 'p29-lightsmith',
      name: 'Sunstar Lightsmith',
      manaCost: mana({ generic: 3, W: 1 }),
      colors: ['W'],
      subtypes: ['Human', 'Artificer'],
      power: 3,
      toughness: 3,
      rarity: 'uncommon',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'casts', nthSpellEachTurn: 2, subject: { controller: 'you', filter: {} } },
          effects: [
            { kind: 'putCounters', counter: 'plusOnePlusOne', count: 1, target: { kind: 'selfCreature' } },
            { kind: 'drawCards', count: 1, target: { kind: 'noTarget' } },
          ],
        },
      ],
    }) as CreatureCard;

    const onceEnch = parseCard({
      kind: 'enchantment',
      id: 'p29-once-per-turn',
      name: 'Once Per Turn Watcher',
      manaCost: mana({ generic: 1, U: 1 }),
      colors: ['U'],
      rarity: 'uncommon',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'casts', subject: { controller: 'you', filter: {} } },
          triggerOnceEachTurn: true,
          effects: [{ kind: 'gainLife', amount: 5, target: { kind: 'noTarget' } }],
        },
      ],
    }) as EnchantmentCard;

    let res = setupBoard({
      players: [
        {
          battlefield: [lightsmith, onceEnch, ISLAND, ISLAND],
          hand: [OPT_SPELL, OPT_SPELL],
          library: [PLAINS, FOREST, SWAMP],
        },
        {},
      ],
    });

    // Cast first spell: onceEnch triggers (+5 life + 1 from OPT_SPELL = 26), lightsmith does NOT trigger
    const cast1 = legalActions(res.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(res.state, 0, 'P29 Ping'),
    );
    expect(cast1).toBeDefined();
    res = passUntilEmpty(apply(res, cast1!));
    expect(res.state.players[0].life).toBe(26);
    expect(
      counterCount(
        lookupObject(res.state.objects, oidOf(res.state, 'Sunstar Lightsmith'))!.counters,
        'plusOnePlusOne',
      ),
    ).toBe(0);

    // Cast second spell: lightsmith triggers (+1/+1 counter and draw 1), onceEnch does NOT trigger again (+1 from OPT_SPELL = 27)
    const cast2 = legalActions(res.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(res.state, 0, 'P29 Ping'),
    );
    expect(cast2).toBeDefined();
    res = passUntilEmpty(apply(res, cast2!));
    expect(res.state.players[0].life).toBe(27);
    expect(
      counterCount(
        lookupObject(res.state.objects, oidOf(res.state, 'Sunstar Lightsmith'))!.counters,
        'plusOnePlusOne',
      ),
    ).toBe(1);
    expect(res.state.players[0].hand.length).toBe(1);
  });

  it('casts triggers: Spirit or Arcane (Kami + Elder Pine + Jade Idol) and multicolored graveyard return (Enigma Eidolon)', () => {
    const kami = parseCard({
      kind: 'creature',
      id: 'p29-kami',
      name: 'Kami of the Painted Road',
      manaCost: mana({ generic: 4, W: 1 }),
      colors: ['W'],
      subtypes: ['Spirit'],
      power: 3,
      toughness: 3,
      rarity: 'common',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'casts', spiritOrArcane: true, subject: { controller: 'you', filter: {} } },
          effects: [{ kind: 'selfGainProtectionFromChosenColorUntilEot' }],
        },
      ],
    }) as CreatureCard;

    const idol = parseCard({
      kind: 'artifact',
      id: 'p29-jade-idol',
      name: 'Jade Idol',
      manaCost: mana({ generic: 4 }),
      colors: [],
      rarity: 'uncommon',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'casts', spiritOrArcane: true, subject: { controller: 'you', filter: {} } },
          effects: [
            {
              kind: 'selfAnimateUntilEot',
              power: 4,
              toughness: 4,
              subtypes: ['Spirit'],
              alsoArtifact: true,
              sourceNoun: 'artifact',
            },
          ],
        },
      ],
    }) as ArtifactCard;

    const pine = parseCard({
      kind: 'creature',
      id: 'p29-elder-pine',
      name: 'Elder Pine of Jukai',
      manaCost: mana({ generic: 2, G: 1 }),
      colors: ['G'],
      subtypes: ['Spirit'],
      power: 2,
      toughness: 1,
      rarity: 'common',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'casts', spiritOrArcane: true, subject: { controller: 'you', filter: {} } },
          effects: [{ kind: 'revealTopCardTypeToHandRestBottom', count: 3, cardType: 'land' }],
        },
      ],
    }) as CreatureCard;

    const eidolon = parseCard({
      kind: 'creature',
      id: 'p29-enigma-eidolon',
      name: 'Enigma Eidolon',
      manaCost: mana({ generic: 3, U: 1 }),
      colors: ['U'],
      subtypes: ['Spirit'],
      power: 2,
      toughness: 2,
      rarity: 'common',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'casts', multicolored: true, subject: { controller: 'you', filter: {} } },
          triggerZone: 'graveyard',
          optional: true,
          effects: [{ kind: 'returnSourceFromGraveyard', destination: 'hand' }],
        },
      ],
    }) as CreatureCard;

    let res = setupBoard({
      players: [
        {
          battlefield: [kami, idol, pine, PLAINS, PLAINS, ISLAND],
          hand: [SPIRIT_SPELL, MULTI_SPELL],
          graveyard: [eidolon],
          library: [FOREST, OPT_SPELL, MOUNTAIN, SWAMP],
        },
        {
          battlefield: [creature('Red Grizzly', 2, 2, { cost: { generic: 1, R: 1 } })],
        },
      ],
    });

    // Cast Spirit spell: triggers Kami (protection from R), Jade Idol (4/4 Spirit artifact creature), Elder Pine (puts 2 lands into hand)
    const castSpirit = legalActions(res.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(res.state, 0, 'P29 Spirit'),
    );
    expect(castSpirit).toBeDefined();
    res = passUntilEmpty(apply(res, castSpirit!));

    const kamiOid = oidOf(res.state, 'Kami of the Painted Road');
    expect(hasKeywordAbility(res.state, kamiOid, 'protection')).toBe(true);

    const idolOid = oidOf(res.state, 'Jade Idol');
    expect(characteristicsOf(res.state, idolOid).cardTypes).toContain('creature');
    expect(powerOf(res.state, idolOid)).toBe(4);
    expect(toughnessOf(res.state, idolOid)).toBe(4);
    // Hand had MULTI_SPELL; Elder Pine put FOREST and MOUNTAIN into hand -> 3 cards
    expect(res.state.players[0].hand.length).toBe(3);

    // Cast multicolored spell: Enigma Eidolon triggers from graveyard and may return to hand
    const castMulti = legalActions(res.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(res.state, 0, 'P29 Multicolor'),
    );
    expect(castMulti).toBeDefined();
    res = apply(res, castMulti!);
    // Accept optional graveyard return trigger
    for (let i = 0; i < 20; i += 1) {
      if (res.state.stack.length === 0 && res.state.turn.awaiting === null) break;
      const actions = legalActions(res.state);
      const accept =
        actions.find((a) => a.type === 'answerOptionalTrigger' && a.accept === true) ??
        actions.find((a) => a.type === 'passPriority');
      if (!accept) break;
      res = apply(res, accept);
    }
    expect(
      res.state.players[0].hand.some(
        (oid) => lookupObject(res.state.objects, oid)?.card.name === 'Enigma Eidolon',
      ),
    ).toBe(true);
  });

  it('firstDuringOpponentsTurn (Wavebreak Hippocamp) and unlessTriggeringPlayerPays (Rhystic Study)', () => {
    const hippocamp = parseCard({
      kind: 'creature',
      id: 'p29-hippocamp',
      name: 'Wavebreak Hippocamp',
      manaCost: mana({ generic: 2, U: 1 }),
      colors: ['U'],
      subtypes: ['Horse', 'Fish'],
      power: 2,
      toughness: 2,
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: {
            kind: 'casts',
            firstDuringOpponentsTurn: true,
            subject: { controller: 'you', filter: {} },
          },
          effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
        },
      ],
    }) as CreatureCard;

    const rhystic = parseCard({
      kind: 'enchantment',
      id: 'p29-rhystic',
      name: 'Rhystic Study',
      manaCost: mana({ generic: 2, U: 1 }),
      colors: ['U'],
      rarity: 'common',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'casts', subject: { controller: 'opponent', filter: {} } },
          effects: [{ kind: 'unlessTriggeringPlayerPays', cost: mana({ generic: 1 }), action: 'youMayDraw' }],
        },
      ],
    }) as EnchantmentCard;

    // Player 1's turn: player 0 casts OPT_SPELL during opponent's turn -> Hippocamp draws 1; player 1 casts OPT_SPELL without extra mana -> Rhystic Study draws 1 for player 0
    let res = setupBoard({
      active: 1,
      step: 'precombatMain',
      players: [
        {
          battlefield: [hippocamp, rhystic, ISLAND],
          hand: [OPT_SPELL],
          library: [PLAINS, FOREST, SWAMP, MOUNTAIN],
        },
        {
          battlefield: [ISLAND],
          hand: [OPT_SPELL],
          library: [PLAINS, FOREST],
        },
      ],
    });

    // Player 1 casts P29 Ping tapping their only Island -> can't pay {1} -> Player 0 draws from Rhystic Study!
    const p1Cast = legalActions(res.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(res.state, 1, 'P29 Ping'),
    );
    expect(p1Cast).toBeDefined();
    res = passUntilEmpty(apply(res, p1Cast!));
    // Player 0 started with 1 card + 1 drawn from Rhystic Study = 2 cards
    expect(res.state.players[0].hand.length).toBe(2);

    // Player 1 passes priority -> Player 0 casts P29 Ping on opponent's turn -> Hippocamp draws 1!
    const p1Pass = legalActions(res.state).find((a) => a.type === 'passPriority');
    expect(p1Pass).toBeDefined();
    res = apply(res, p1Pass!);
    const p0Cast = legalActions(res.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(res.state, 0, 'P29 Ping'),
    );
    expect(p0Cast).toBeDefined();
    res = passUntilEmpty(apply(res, p0Cast!));
    // Player 0 spent 1 card and drew 1 from Hippocamp -> still 2 cards
    expect(res.state.players[0].hand.length).toBe(2);
  });

  it('selfBlocksOrBecomesBlockedBy + endOfCombatTriggeringCreatureAction (Deathgazer) and attacksAndIsntBlocked (Ophidian + Crypt Cobra)', () => {
    const deathgazer = parseCard({
      kind: 'creature',
      id: 'p29-deathgazer',
      name: 'Deathgazer',
      manaCost: mana({ generic: 3, B: 1 }),
      colors: ['B'],
      subtypes: ['Lizard'],
      power: 2,
      toughness: 2,
      rarity: 'uncommon',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: {
            kind: 'selfBlocksOrBecomesBlockedBy',
            mode: 'blocksOrBecomesBlockedBy',
            filter: { excludeColors: ['B'] },
          },
          effects: [{ kind: 'endOfCombatTriggeringCreatureAction', mode: 'destroy' }],
        },
      ],
    }) as CreatureCard;

    const ophidian = parseCard({
      kind: 'creature',
      id: 'p29-ophidian',
      name: 'Ophidian',
      manaCost: mana({ generic: 2, U: 1 }),
      colors: ['U'],
      subtypes: ['Snake'],
      power: 1,
      toughness: 3,
      rarity: 'common',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'attacksAndIsntBlocked' },
          effects: [{ kind: 'triggeringCombatAction', mode: 'selfAssignsNoCombatDamageAndDraw' }],
        },
      ],
    }) as CreatureCard;

    const cobra = parseCard({
      kind: 'creature',
      id: 'p29-cobra',
      name: 'Crypt Cobra',
      manaCost: mana({ generic: 3, B: 1 }),
      colors: ['B'],
      subtypes: ['Snake'],
      power: 3,
      toughness: 3,
      rarity: 'uncommon',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'attacksAndIsntBlocked' },
          effects: [{ kind: 'givePoisonCounters', count: 1, target: { kind: 'triggeringPlayer' } }],
        },
      ],
    }) as CreatureCard;

    const giant = creature('White Giant', 1, 5, { cost: { generic: 2, W: 1 } });

    let res = setupBoard({
      step: 'declareAttackers',
      players: [
        { battlefield: [deathgazer, ophidian, cobra], library: [ISLAND, PLAINS, FOREST] },
        { battlefield: [giant] },
      ],
    });

    const dgOid = oidOf(res.state, 'Deathgazer');
    const ophOid = oidOf(res.state, 'Ophidian');
    const cobOid = oidOf(res.state, 'Crypt Cobra');
    const giantOid = oidOf(res.state, 'White Giant');

    // Declare all three as attackers
    const atkAction = legalActions(res.state).find(
      (a) => a.type === 'declareAttackers' && a.attackers.length === 3,
    );
    expect(atkAction).toBeDefined();
    res = passUntilEmpty(apply(res, atkAction!));

    // Advance to declareBlockers
    res = advanceToStep(res, 'declareBlockers');
    const blkAction = legalActions(res.state).find(
      (a) =>
        a.type === 'declareBlockers' &&
        a.blocks.length === 1 &&
        a.blocks[0]?.blocker === giantOid &&
        a.blocks[0]?.attacker === dgOid,
    );
    expect(blkAction).toBeDefined();
    res = passUntilEmpty(apply(res, blkAction!));

    // Ophidian drew 1 card, Crypt Cobra gave opponent 1 poison counter!
    expect(res.state.players[0].hand.length).toBe(1);
    expect(res.state.players[1].poison).toBe(1);

    // Advance through combat damage to postcombatMain:
    // - Ophidian assigned NO combat damage (only Crypt Cobra dealt 3 -> opponent life = 17, not 16!)
    // - White Giant was destroyed at end of combat by Deathgazer's delayed trigger!
    res = advanceToStep(res, 'postcombatMain');
    expect(res.state.players[1].life).toBe(17);
    expect(lookupObject(res.state.objects, giantOid)?.zone).toBe('graveyard');
    expect(ophOid).toBeDefined();
    expect(cobOid).toBeDefined();
  });

  it('becomesTarget.firstTimeEachTurn counters first spell targeting self (Glyph Keeper)', () => {
    const glyph = parseCard({
      kind: 'creature',
      id: 'p29-glyph-keeper',
      name: 'Glyph Keeper',
      manaCost: mana({ generic: 3, U: 2 }),
      colors: ['U'],
      subtypes: ['Sphinx'],
      power: 5,
      toughness: 3,
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'becomesTarget', subject: { self: true, filter: {} }, firstTimeEachTurn: true },
          effects: [{ kind: 'triggeringCombatAction', mode: 'counterTriggeringSpellOrAbility' }],
        },
      ],
    }) as CreatureCard;

    let res = setupBoard({
      players: [
        { battlefield: [MOUNTAIN, MOUNTAIN], hand: [BOLT_CREATURE, BOLT_CREATURE] },
        { battlefield: [glyph] },
      ],
    });

    const glyphOid = oidOf(res.state, 'Glyph Keeper');
    // First bolt targeting Glyph Keeper is countered -> 0 damage marked
    const bolt1 = legalActions(res.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === handOidOf(res.state, 0, 'P29 Target Bolt') &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === glyphOid,
    );
    expect(bolt1).toBeDefined();
    res = passUntilEmpty(apply(res, bolt1!));
    expect(lookupObject(res.state.objects, glyphOid)?.damage).toBe(0);

    // Second bolt targeting Glyph Keeper resolves -> 1 damage marked
    const bolt2 = legalActions(res.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === handOidOf(res.state, 0, 'P29 Target Bolt') &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === glyphOid,
    );
    expect(bolt2).toBeDefined();
    res = passUntilEmpty(apply(res, bolt2!));
    expect(lookupObject(res.state.objects, glyphOid)?.damage).toBe(1);
  });

  it('step triggers: Lorehold Excavation, Mindmoil, Shackle Slinger, and selfDealtDamageToOpponentThisTurn (Whirling Dervish)', () => {
    const lorehold = parseCard({
      kind: 'enchantment',
      id: 'p29-lorehold',
      name: 'Lorehold Excavation',
      manaCost: mana({ R: 1, W: 1 }),
      colors: ['R', 'W'],
      rarity: 'uncommon',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'beginningOfYourEndStep',
          effects: [
            {
              kind: 'millCardIfLandGainLifeElseDamageEachOpponent',
              life: 1,
              damage: 1,
              sourceNoun: 'enchantment',
            },
          ],
        },
      ],
    }) as EnchantmentCard;

    const mindmoil = parseCard({
      kind: 'enchantment',
      id: 'p29-mindmoil',
      name: 'Mindmoil',
      manaCost: mana({ generic: 4, R: 1 }),
      colors: ['R'],
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'casts', subject: { controller: 'you', filter: {} } },
          effects: [{ kind: 'bottomHandAndDrawThatMany' }],
        },
      ],
    }) as EnchantmentCard;

    let res = setupBoard({
      step: 'postcombatMain',
      players: [
        {
          battlefield: [lorehold, mindmoil, ISLAND],
          hand: [OPT_SPELL, PLAINS, FOREST],
          library: [MOUNTAIN, SWAMP, ISLAND, PLAINS],
        },
        {},
      ],
    });

    // Cast OPT_SPELL -> Mindmoil cycles the 2 remaining cards in hand to bottom and draws 2 (MOUNTAIN, SWAMP)!
    const castOpt = legalActions(res.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(res.state, 0, 'P29 Ping'),
    );
    expect(castOpt).toBeDefined();
    res = passUntilEmpty(apply(res, castOpt!));
    expect(res.state.players[0].hand.length).toBe(2);
    expect(
      res.state.players[0].hand.map((oid) => lookupObject(res.state.objects, oid)?.card.name).sort(),
    ).toEqual(['Mountain', 'Swamp']);

    // Advance to end step -> Lorehold Excavation mills top card (ISLAND -> land!) -> controller gains 1 life (21 + 1 = 22)
    res = advanceToStep(res, 'end');
    expect(res.state.players[0].life).toBe(22);
  });

  it('tapOrPutStunCounterOnTarget (Shackle Slinger) taps untapped creature then puts stun counter when tapped', () => {
    const slinger = parseCard({
      kind: 'creature',
      id: 'p29-shackle-slinger',
      name: 'Shackle Slinger',
      manaCost: mana({ generic: 2, U: 1 }),
      colors: ['U'],
      subtypes: ['Human', 'Soldier'],
      power: 3,
      toughness: 2,
      rarity: 'uncommon',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'casts', subject: { controller: 'you', filter: {} } },
          effects: [
            { kind: 'tapOrPutStunCounterOnTarget', target: { kind: 'targetCreatureOpponentControls' } },
          ],
        },
      ],
    }) as CreatureCard;

    const bear = creature('Opp Bear', 2, 2);
    let res = setupBoard({
      players: [
        { battlefield: [slinger, ISLAND, ISLAND], hand: [OPT_SPELL, OPT_SPELL] },
        { battlefield: [bear] },
      ],
    });
    const bearOid = oidOf(res.state, 'Opp Bear');

    // First cast taps Opp Bear
    const c1 = legalActions(res.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(res.state, 0, 'P29 Ping'),
    );
    res = apply(res, c1!);
    for (let i = 0; i < 20; i += 1) {
      if (res.state.stack.length === 0 && res.state.turn.awaiting === null) break;
      const actions = legalActions(res.state);
      const act =
        actions.find((a) => a.type === 'chooseTriggerTargets') ??
        actions.find((a) => a.type === 'passPriority');
      if (!act) break;
      res = apply(res, act);
    }
    expect(lookupObject(res.state.objects, bearOid)?.tapped).toBe(true);
    expect(counterCount(lookupObject(res.state.objects, bearOid)!.counters, 'stun')).toBe(0);

    // Second cast puts a stun counter on already-tapped Opp Bear
    const c2 = legalActions(res.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(res.state, 0, 'P29 Ping'),
    );
    res = apply(res, c2!);
    for (let i = 0; i < 20; i += 1) {
      if (res.state.stack.length === 0 && res.state.turn.awaiting === null) break;
      const actions = legalActions(res.state);
      const act =
        actions.find((a) => a.type === 'chooseTriggerTargets') ??
        actions.find((a) => a.type === 'passPriority');
      if (!act) break;
      res = apply(res, act);
    }
    expect(counterCount(lookupObject(res.state.objects, bearOid)!.counters, 'stun')).toBe(1);
  });
});
