import { mana, parseCard, renderOracleText, type Card } from '@mtg/dsl';
import {
  characteristicsOf,
  legalActions,
  lookupObject,
  pendingDecision,
  playerOf,
  scenario,
  validateAction,
  type Action,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { ISLAND, PLAINS, SWAMP, creature, instant } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

function vengefulRebel(): Card {
  return parseCard({
    id: 'aer-vengeful-rebel',
    name: 'Vengeful Rebel',
    rarity: 'uncommon',
    set: { code: 'AER', collectorNumber: 73 },
    colors: ['B'],
    kind: 'creature',
    subtypes: ['Aetherborn', 'Warrior'],
    manaCost: mana({ generic: 2, B: 1 }),
    power: 3,
    toughness: 2,
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        printedSourceReference: 'thisCreature',
        printedAbilityWord: 'Revolt',
        interveningIf: { kind: 'controllerPermanentLeftThisTurn' },
        effects: [
          {
            kind: 'pumpUntilEndOfTurn',
            power: -3,
            toughness: -3,
            target: { kind: 'targetCreatureOpponentControls' },
          },
        ],
      },
    ],
  });
}

function hiddenStockpile(): Card {
  return parseCard({
    id: 'aer-hidden-stockpile',
    name: 'Hidden Stockpile',
    rarity: 'uncommon',
    set: { code: 'AER', collectorNumber: 129 },
    colors: ['W', 'B'],
    kind: 'enchantment',
    manaCost: mana({ W: 1, B: 1 }),
    abilities: [
      {
        kind: 'triggered',
        condition: 'beginningOfYourEndStep',
        printedAbilityWord: 'Revolt',
        interveningIf: { kind: 'controllerPermanentLeftThisTurn' },
        effects: [
          {
            kind: 'createToken',
            count: 1,
            token: {
              name: 'Servo',
              power: 1,
              toughness: 1,
              colors: [],
              subtypes: ['Servo'],
              keywords: [],
              artifact: true,
            },
          },
        ],
      },
      {
        kind: 'activated',
        cost: {
          mana: mana({ generic: 1 }),
          tapSelf: false,
          sacrificeSelf: false,
          sacrificeMatching: { count: 1, filter: { cardTypes: ['creature'] } },
        },
        effects: [{ kind: 'scry', count: 1 }],
      },
    ],
  });
}

function yahenni(): Card {
  return parseCard({
    id: 'aer-yahenni',
    name: 'Yahenni, Undying Partisan',
    rarity: 'rare',
    set: { code: 'AER', collectorNumber: 74 },
    colors: ['B'],
    supertypes: ['legendary'],
    kind: 'creature',
    subtypes: ['Aetherborn', 'Vampire'],
    manaCost: mana({ generic: 2, B: 1 }),
    power: 2,
    toughness: 2,
    keywords: ['haste'],
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'dies', subject: { controller: 'opponent', filter: { cardTypes: ['creature'] } } },
        printedSourceReference: 'cardNameBeforeComma',
        effects: [
          { kind: 'putCounters', counter: 'plusOnePlusOne', count: 1, target: { kind: 'selfCreature' } },
        ],
      },
      {
        kind: 'activated',
        printedSourceReference: 'cardNameBeforeComma',
        cost: {
          mana: mana(),
          tapSelf: false,
          sacrificeSelf: false,
          sacrificeMatching: { count: 1, filter: { cardTypes: ['creature'] }, excludeSource: true },
        },
        effects: [
          { kind: 'grantKeywordUntilEndOfTurn', keyword: 'indestructible', target: { kind: 'selfCreature' } },
        ],
      },
    ],
  });
}

function scrapheapScrounger(): Card {
  return parseCard({
    id: 'kld-scrapheap-scrounger',
    name: 'Scrapheap Scrounger',
    rarity: 'rare',
    set: { code: 'KLD', collectorNumber: 231 },
    colors: [],
    kind: 'creature',
    artifact: true,
    subtypes: ['Construct'],
    manaCost: mana({ generic: 2 }),
    power: 3,
    toughness: 2,
    abilities: [
      {
        kind: 'static',
        scope: 'self',
        subtype: null,
        printedSubjectReference: 'thisCreature',
        modification: { kind: 'cantBlock' },
      },
      {
        kind: 'activated',
        activationZone: 'graveyard',
        printedSourceReference: 'thisCard',
        cost: {
          mana: mana({ generic: 1, B: 1 }),
          tapSelf: false,
          sacrificeSelf: false,
          exileFromGraveyard: { count: 1, filter: { cardTypes: ['creature'] }, excludeSource: true },
        },
        effects: [{ kind: 'returnSourceFromGraveyard', destination: 'battlefield' }],
      },
    ],
  });
}

function despoilerOfSouls(): Card {
  return parseCard({
    id: 'ori-despoiler-of-souls',
    name: 'Despoiler of Souls',
    rarity: 'rare',
    set: { code: 'ORI', collectorNumber: 93 },
    colors: ['B'],
    kind: 'creature',
    subtypes: ['Horror'],
    manaCost: mana({ B: 2 }),
    power: 3,
    toughness: 1,
    abilities: [
      {
        kind: 'static',
        scope: 'self',
        subtype: null,
        printedSubjectReference: 'thisCreature',
        modification: { kind: 'cantBlock' },
      },
      {
        kind: 'activated',
        activationZone: 'graveyard',
        printedSourceReference: 'thisCard',
        cost: {
          mana: mana({ B: 2 }),
          tapSelf: false,
          sacrificeSelf: false,
          exileFromGraveyard: { count: 2, filter: { cardTypes: ['creature'] }, excludeSource: true },
        },
        effects: [{ kind: 'returnSourceFromGraveyard', destination: 'battlefield' }],
      },
    ],
  });
}

function headlessSkaab(): Card {
  return parseCard({
    id: 'dka-headless-skaab',
    name: 'Headless Skaab',
    rarity: 'common',
    set: { code: 'DKA', collectorNumber: 40 },
    colors: ['U'],
    kind: 'creature',
    subtypes: ['Zombie', 'Warrior'],
    manaCost: mana({ generic: 2, U: 1 }),
    power: 3,
    toughness: 6,
    additionalCost: { exileFromGraveyard: { count: 1, filter: { cardTypes: ['creature'] } } },
    entryReplacement: { kind: 'entersTapped' },
    printedEntryReference: 'thisCreature',
  });
}

function ghoulcallersChant(): Card {
  return parseCard({
    id: 'isd-ghoulcallers-chant',
    name: "Ghoulcaller's Chant",
    rarity: 'common',
    set: { code: 'ISD', collectorNumber: 101 },
    colors: ['B'],
    kind: 'sorcery',
    manaCost: mana({ B: 1 }),
    modes: [
      {
        effects: [
          {
            kind: 'returnToHand',
            target: { kind: 'targetCardInYourGraveyard', filter: { cardTypes: ['creature'] } },
          },
        ],
      },
      {
        effects: [
          {
            kind: 'returnToHand',
            target: {
              kind: 'targetCardInYourGraveyard',
              count: 2,
              minimum: 2,
              filter: { subtypes: ['Zombie'] },
            },
          },
        ],
      },
    ],
  });
}

function morbidPlunder(): Card {
  return parseCard({
    id: 'mbs-morbid-plunder',
    name: 'Morbid Plunder',
    rarity: 'common',
    set: { code: 'MBS', collectorNumber: 47 },
    colors: ['B'],
    kind: 'sorcery',
    manaCost: mana({ generic: 1, B: 2 }),
    effects: [
      {
        kind: 'returnToHand',
        target: { kind: 'targetCardInYourGraveyard', count: 2, filter: { cardTypes: ['creature'] } },
      },
    ],
  });
}

function gravecrawler(): Card {
  return parseCard({
    id: 'dka-gravecrawler',
    name: 'Gravecrawler',
    rarity: 'rare',
    set: { code: 'DKA', collectorNumber: 64 },
    colors: ['B'],
    kind: 'creature',
    subtypes: ['Zombie'],
    manaCost: mana({ B: 1 }),
    power: 2,
    toughness: 1,
    castFromGraveyard: { condition: { kind: 'controlsSubtype', subtype: 'Zombie', atLeast: 1 } },
    abilities: [
      {
        kind: 'static',
        scope: 'self',
        subtype: null,
        printedSubjectReference: 'thisCreature',
        modification: { kind: 'cantBlock' },
      },
    ],
  });
}

function skaabRuinator(): Card {
  return parseCard({
    id: 'isd-skaab-ruinator',
    name: 'Skaab Ruinator',
    rarity: 'mythic',
    set: { code: 'ISD', collectorNumber: 77 },
    colors: ['U'],
    kind: 'creature',
    subtypes: ['Zombie', 'Horror'],
    manaCost: mana({ generic: 1, U: 2 }),
    power: 5,
    toughness: 6,
    keywords: ['flying'],
    additionalCost: { exileFromGraveyard: { count: 3, filter: { cardTypes: ['creature'] } } },
    castFromGraveyard: {},
  });
}

function doomSpell(): Card {
  return instant('Doom Bolt', [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }], { B: 1 });
}

function exileGyCardSpell(): Card {
  return instant('Grave Snatch', [{ kind: 'exileTarget', target: { kind: 'targetCardInAGraveyard' } }], {
    B: 1,
  });
}

function lands(card: Card, count: number, controller: 0 | 1) {
  return Array.from({ length: count }, () => ({ card, controller }));
}

function resolveTop(start: ReduceResult): ReduceResult {
  const first = pendingDecision(start.state);
  if (first === null || first.kind !== 'priority') return start;
  const afterFirst = apply(start, { type: 'passPriority', player: first.player });
  const second = pendingDecision(afterFirst.state);
  if (second === null || second.kind !== 'priority') return afterFirst;
  return apply(afterFirst, { type: 'passPriority', player: second.player });
}

describe('wave 11b: Revolt, Yahenni, Scrapheap Scrounger, Skaabs, Ghoulcaller Chant, Gravecrawler', () => {
  it('renders exact Oracle text for all wave 11b target cards', () => {
    expect(renderOracleText(vengefulRebel())).toBe(
      'Revolt — When this creature enters, if a permanent left the battlefield under your control this turn, target creature an opponent controls gets -3/-3 until end of turn.',
    );
    expect(renderOracleText(hiddenStockpile())).toBe(
      'Revolt — At the beginning of your end step, if a permanent left the battlefield under your control this turn, create a 1/1 colorless Servo artifact creature token.\n{1}, Sacrifice a creature: Scry 1.',
    );
    expect(renderOracleText(yahenni())).toBe(
      'Haste\nWhenever a creature an opponent controls dies, put a +1/+1 counter on Yahenni.\nSacrifice another creature: Yahenni gains indestructible until end of turn.',
    );
    expect(renderOracleText(scrapheapScrounger())).toBe(
      "This creature can't block.\n{1}{B}, Exile another creature card from your graveyard: Return this card from your graveyard to the battlefield.",
    );
    expect(renderOracleText(despoilerOfSouls())).toBe(
      "This creature can't block.\n{B}{B}, Exile two other creature cards from your graveyard: Return this card from your graveyard to the battlefield.",
    );
    expect(renderOracleText(headlessSkaab())).toBe(
      'As an additional cost to cast this spell, exile a creature card from your graveyard.\nThis creature enters tapped.',
    );
    expect(renderOracleText(ghoulcallersChant())).toBe(
      'Choose one —\n• Return target creature card from your graveyard to your hand.\n• Return two target Zombie cards from your graveyard to your hand.',
    );
    expect(renderOracleText(gravecrawler())).toBe(
      "This creature can't block.\nYou may cast this card from your graveyard as long as you control a Zombie.",
    );
    expect(renderOracleText(skaabRuinator())).toBe(
      'As an additional cost to cast this spell, exile three creature cards from your graveyard.\nFlying\nYou may cast this card from your graveyard.',
    );
  });

  describe('Revolt triggers (Vengeful Rebel & Hidden Stockpile)', () => {
    it('Vengeful Rebel does not trigger without a controlled departure, and kills a 3/3 when revolt is active', () => {
      const targetBear = creature('Enemy Hill', 3, 3, { cost: { generic: 3 } });
      const fodder = creature('Sac Fodder', 1, 1, { cost: { generic: 1 } });
      const base = scenario({
        active: 0,
        step: 'precombatMain',
        hands: [[vengefulRebel(), doomSpell()], []],
        battlefield: [
          ...lands(SWAMP, 4, 0),
          { card: fodder, controller: 0 },
          { card: targetBear, controller: 1 },
        ],
        libraries: [
          [SWAMP, SWAMP],
          [SWAMP, SWAMP],
        ],
      });

      // Without revolt: casting Vengeful Rebel puts no trigger on the stack.
      const castNoRevolt = apply(base, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(base.state, 0, 'Vengeful Rebel'),
        targets: [],
      });
      const resolvedNoRevolt = resolveTop(castNoRevolt);
      expect(pendingDecision(resolvedNoRevolt.state)?.kind).toBe('priority');
      expect(resolvedNoRevolt.state.stack).toHaveLength(0);
      expect(lookupObject(resolvedNoRevolt.state.objects, oidOf(base.state, 'Enemy Hill'))?.zone).toBe(
        'battlefield',
      );

      // With revolt (kill own creature first): Vengeful Rebel triggers and kills Enemy Hill (-3/-3).
      const killOwn = apply(base, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(base.state, 0, 'Doom Bolt'),
        targets: [{ kind: 'permanent', oid: oidOf(base.state, 'Sac Fodder') }],
      });
      const afterKill = resolveTop(killOwn);
      expect(lookupObject(afterKill.state.objects, oidOf(base.state, 'Sac Fodder'))?.zone).toBe('graveyard');

      const castWithRevolt = apply(afterKill, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(afterKill.state, 0, 'Vengeful Rebel'),
        targets: [],
      });
      const entered = resolveTop(castWithRevolt);
      expect(pendingDecision(entered.state)?.kind).toBe('triggerTargets');
      const targetAction = legalActions(entered.state).find(
        (action): action is Extract<Action, { type: 'chooseTriggerTargets' }> =>
          action.type === 'chooseTriggerTargets',
      );
      expect(targetAction).toBeDefined();
      const aimed = apply(entered, targetAction!);
      const resolvedTrigger = resolveTop(aimed);
      expect(lookupObject(resolvedTrigger.state.objects, oidOf(base.state, 'Enemy Hill'))?.zone).toBe(
        'graveyard',
      );
    });

    it('Hidden Stockpile activates sacrifice-creature scry to enable its own Revolt end-step Servo token', () => {
      const fodder = creature('Stock Fodder', 1, 1, { cost: { generic: 1 } });
      const start = scenario({
        active: 0,
        step: 'precombatMain',
        battlefield: [
          { card: hiddenStockpile(), controller: 0 },
          { card: SWAMP, controller: 0 },
          { card: PLAINS, controller: 0 },
          { card: fodder, controller: 0 },
        ],
        libraries: [
          [SWAMP, PLAINS, ISLAND],
          [SWAMP, SWAMP],
        ],
      });

      const stockpileOid = oidOf(start.state, 'Hidden Stockpile');
      const fodderOid = oidOf(start.state, 'Stock Fodder');
      const act = apply(start, {
        type: 'activateAbility',
        player: 0,
        oid: stockpileOid,
        abilityIndex: 1,
        targets: [null],
        sacrifices: [fodderOid],
      });
      expect(lookupObject(act.state.objects, fodderOid)?.zone).toBe('graveyard');
      const resolvedScry = resolveTop(act);
      expect(pendingDecision(resolvedScry.state)?.kind).toBe('scry');
      const scryChoice = legalActions(resolvedScry.state)[0]!;
      let cur = apply(resolvedScry, scryChoice);

      // Advance through combat and postcombatMain to end step: Revolt end-step trigger fires and creates a Servo token.
      while (cur.state.turn.step !== 'end') {
        cur = resolveTop(cur);
      }
      expect(cur.state.stack).toHaveLength(1);
      cur = resolveTop(cur); // resolve Servo trigger
      const servos = cur.state.battlefield
        .map((oid) => lookupObject(cur.state.objects, oid))
        .filter((obj) => obj?.token && obj.card.name === 'Servo');
      expect(servos).toHaveLength(1);
      expect(characteristicsOf(cur.state, servos[0]!.oid).cardTypes).toContain('artifact');
      expect(characteristicsOf(cur.state, servos[0]!.oid).cardTypes).toContain('creature');
    });

    it('Hidden Stockpile does not trigger at end step when no permanent left the battlefield under your control', () => {
      const start = scenario({
        active: 0,
        step: 'postcombatMain',
        battlefield: [{ card: hiddenStockpile(), controller: 0 }],
        libraries: [
          [SWAMP, SWAMP],
          [SWAMP, SWAMP],
        ],
      });
      const atEnd = resolveTop(start);
      expect(atEnd.state.turn.step).toBe('end');
      expect(atEnd.state.stack).toHaveLength(0);
    });
  });

  describe('Yahenni, Undying Partisan', () => {
    it('grows when an opponent creature dies, ignores own creature deaths, and sacrifices another creature for indestructible', () => {
      const oppBear = creature('Enemy Bear', 2, 2, { cost: { generic: 2 } });
      const ally = creature('Ally Goblin', 1, 1, { cost: { generic: 1 } });
      const start = scenario({
        active: 0,
        step: 'precombatMain',
        hands: [[doomSpell()], [doomSpell()]],
        battlefield: [
          { card: yahenni(), controller: 0 },
          { card: ally, controller: 0 },
          { card: SWAMP, controller: 0 },
          { card: oppBear, controller: 1 },
          { card: SWAMP, controller: 1 },
        ],
        libraries: [
          [SWAMP, SWAMP],
          [SWAMP, SWAMP],
        ],
      });
      const yahenniOid = oidOf(start.state, 'Yahenni, Undying Partisan');
      const allyOid = oidOf(start.state, 'Ally Goblin');
      const oppOid = oidOf(start.state, 'Enemy Bear');

      // Kill opponent's creature -> Yahenni gets +1/+1 counter (becomes 3/3).
      let cur = apply(start, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(start.state, 0, 'Doom Bolt'),
        targets: [{ kind: 'permanent', oid: oppOid }],
      });
      cur = resolveTop(cur); // Doom Bolt resolves, trigger stacks
      cur = resolveTop(cur); // Yahenni trigger resolves
      expect(characteristicsOf(cur.state, yahenniOid).power).toBe(3);
      expect(characteristicsOf(cur.state, yahenniOid).toughness).toBe(3);

      // Opponent tries to destroy Yahenni; player 0 responds by sacrificing Ally Goblin for indestructible.
      cur = apply(cur, { type: 'passPriority', player: 0 });
      cur = apply(cur, {
        type: 'castSpell',
        player: 1,
        oid: handOidOf(cur.state, 1, 'Doom Bolt'),
        targets: [{ kind: 'permanent', oid: yahenniOid }],
      });
      cur = apply(cur, { type: 'passPriority', player: 1 });

      // Sacrifice Ally Goblin (NOT Yahenni itself — self-sacrifice must be rejected).
      expect(
        validateAction(cur.state, {
          type: 'activateAbility',
          player: 0,
          oid: yahenniOid,
          abilityIndex: 1,
          targets: [null],
          sacrifices: [yahenniOid],
        }),
      ).not.toBeNull();

      cur = apply(cur, {
        type: 'activateAbility',
        player: 0,
        oid: yahenniOid,
        abilityIndex: 1,
        targets: [null],
        sacrifices: [allyOid],
      });
      // Ally Goblin dying must NOT trigger Yahenni's opponent-creature-dies trigger!
      expect(cur.state.stack).toHaveLength(2);
      cur = resolveTop(cur); // indestructible resolves
      expect(
        characteristicsOf(cur.state, yahenniOid).keywordAbilities.some((k) => k.kind === 'indestructible'),
      ).toBe(true);
      cur = resolveTop(cur); // Doom Bolt resolves — Yahenni survives!
      expect(lookupObject(cur.state.objects, yahenniOid)?.zone).toBe('battlefield');
      expect(characteristicsOf(cur.state, yahenniOid).power).toBe(3);
    });
  });

  describe('Graveyard exile-other-creature return activations (Scrapheap Scrounger & Despoiler of Souls)', () => {
    it('Scrapheap Scrounger cannot exile itself, requires another creature card, and returns untapped', () => {
      const deadCreature = creature('Dead Grizzly', 2, 2, { cost: { generic: 2 } });
      const alone = scenario({
        active: 0,
        step: 'precombatMain',
        battlefield: lands(SWAMP, 2, 0),
        graveyards: [[scrapheapScrounger(), doomSpell()], []],
        libraries: [
          [SWAMP, SWAMP],
          [SWAMP, SWAMP],
        ],
      });
      const aloneOid = playerOf(alone.state, 0).graveyard[0]!;
      expect(
        legalActions(alone.state).filter((a) => a.type === 'activateAbility' && a.oid === aloneOid),
      ).toHaveLength(0);

      const withOther = scenario({
        active: 0,
        step: 'precombatMain',
        battlefield: lands(SWAMP, 2, 0),
        graveyards: [[scrapheapScrounger(), deadCreature], []],
        libraries: [
          [SWAMP, SWAMP],
          [SWAMP, SWAMP],
        ],
      });
      const scroungerOid = playerOf(withOther.state, 0).graveyard.find(
        (oid) => lookupObject(withOther.state.objects, oid)?.card.name === 'Scrapheap Scrounger',
      )!;
      const deadOid = playerOf(withOther.state, 0).graveyard.find(
        (oid) => lookupObject(withOther.state.objects, oid)?.card.name === 'Dead Grizzly',
      )!;

      // Self-exile is rejected
      expect(
        validateAction(withOther.state, {
          type: 'activateAbility',
          player: 0,
          oid: scroungerOid,
          abilityIndex: 1,
          targets: [null],
          sacrifices: [],
          exiledFromGraveyard: [scroungerOid],
        }),
      ).not.toBeNull();

      const activated = apply(withOther, {
        type: 'activateAbility',
        player: 0,
        oid: scroungerOid,
        abilityIndex: 1,
        targets: [null],
        sacrifices: [],
        exiledFromGraveyard: [deadOid],
      });
      expect(lookupObject(activated.state.objects, deadOid)?.zone).toBe('exile');
      const returned = resolveTop(activated);
      const obj = lookupObject(returned.state.objects, scroungerOid);
      expect(obj?.zone).toBe('battlefield');
      expect(obj?.tapped).toBe(false);
    });

    it('Despoiler of Souls requires two other creature cards in your graveyard', () => {
      const c1 = creature('Fodder One', 1, 1, { cost: { generic: 1 } });
      const c2 = creature('Fodder Two', 1, 1, { cost: { generic: 1 } });
      const oneOnly = scenario({
        active: 0,
        step: 'precombatMain',
        battlefield: lands(SWAMP, 2, 0),
        graveyards: [[despoilerOfSouls(), c1], []],
        libraries: [
          [SWAMP, SWAMP],
          [SWAMP, SWAMP],
        ],
      });
      expect(legalActions(oneOnly.state).filter((a) => a.type === 'activateAbility')).toHaveLength(0);

      const twoOthers = scenario({
        active: 0,
        step: 'precombatMain',
        battlefield: lands(SWAMP, 2, 0),
        graveyards: [[despoilerOfSouls(), c1, c2], []],
        libraries: [
          [SWAMP, SWAMP],
          [SWAMP, SWAMP],
        ],
      });
      const activate = legalActions(twoOthers.state).find((a) => a.type === 'activateAbility');
      expect(activate).toBeDefined();
      const resolved = resolveTop(apply(twoOthers, activate!));
      expect(
        resolved.state.battlefield.some(
          (oid) => lookupObject(resolved.state.objects, oid)?.card.name === 'Despoiler of Souls',
        ),
      ).toBe(true);
      expect(resolved.state.exile).toHaveLength(2);
    });
  });

  describe('Exile creature card from graveyard additional spell cost (Headless Skaab)', () => {
    it('cannot be cast without a creature card in graveyard; exiles it on cast and enters tapped', () => {
      const deadCreature = creature('Grave Corpse', 2, 2, { cost: { generic: 2 } });
      const noCreature = scenario({
        active: 0,
        step: 'precombatMain',
        hands: [[headlessSkaab()], []],
        battlefield: lands(ISLAND, 3, 0),
        graveyards: [[doomSpell()], []],
        libraries: [
          [ISLAND, ISLAND],
          [ISLAND, ISLAND],
        ],
      });
      expect(legalActions(noCreature.state).filter((a) => a.type === 'castSpell')).toHaveLength(0);

      const withCreature = scenario({
        active: 0,
        step: 'precombatMain',
        hands: [[headlessSkaab()], []],
        battlefield: lands(ISLAND, 3, 0),
        graveyards: [[deadCreature], []],
        libraries: [
          [ISLAND, ISLAND],
          [ISLAND, ISLAND],
        ],
      });
      const skaabOid = handOidOf(withCreature.state, 0, 'Headless Skaab');
      const corpseOid = playerOf(withCreature.state, 0).graveyard[0]!;
      const cast = apply(withCreature, {
        type: 'castSpell',
        player: 0,
        oid: skaabOid,
        targets: [],
        exiledFromGraveyard: [corpseOid],
      });
      expect(lookupObject(cast.state.objects, corpseOid)?.zone).toBe('exile');
      const resolved = resolveTop(cast);
      const entered = lookupObject(resolved.state.objects, skaabOid);
      expect(entered?.zone).toBe('battlefield');
      expect(entered?.tapped).toBe(true);
    });
  });

  describe("Multi-target return from graveyard (Ghoulcaller's Chant & Morbid Plunder)", () => {
    it("Ghoulcaller's Chant requires two Zombies for mode 2 and handles CR 608.2b partial-survivor resolution", () => {
      const z1 = creature('Walking Dead A', 2, 2, { cost: { generic: 2 }, subtypes: ['Zombie'] });
      const z2 = creature('Walking Dead B', 2, 2, { cost: { generic: 2 }, subtypes: ['Zombie'] });
      const human = creature('Village Guard', 2, 2, { cost: { generic: 2 }, subtypes: ['Human'] });

      // Only 1 Zombie + 1 Human: Mode 1 legal, Mode 2 illegal.
      const oneZombie = scenario({
        active: 0,
        step: 'precombatMain',
        hands: [[ghoulcallersChant()], []],
        battlefield: lands(SWAMP, 1, 0),
        graveyards: [[z1, human], []],
        libraries: [
          [SWAMP, SWAMP],
          [SWAMP, SWAMP],
        ],
      });
      const mode0Actions = legalActions(oneZombie.state).filter(
        (a) => a.type === 'castSpell' && a.mode === 0,
      );
      const mode1Actions = legalActions(oneZombie.state).filter(
        (a) => (a.type === 'castSpell' || a.type === 'beginCastSpell') && a.mode === 1,
      );
      expect(mode0Actions.length).toBe(2);
      expect(mode1Actions.length).toBe(0);

      // 2 Zombies: Mode 2 returns both; if opponent exiles one in response, the other still returns (CR 608.2b).
      const twoZombies = scenario({
        active: 0,
        step: 'precombatMain',
        hands: [[ghoulcallersChant()], [exileGyCardSpell()]],
        battlefield: [...lands(SWAMP, 1, 0), ...lands(SWAMP, 1, 1)],
        graveyards: [[z1, z2], []],
        libraries: [
          [SWAMP, SWAMP],
          [SWAMP, SWAMP],
        ],
      });
      const chantOid = handOidOf(twoZombies.state, 0, "Ghoulcaller's Chant");
      const [z1Oid, z2Oid] = playerOf(twoZombies.state, 0).graveyard as [string, string];

      // Full resolution: both Zombies return to hand
      const fullCast = apply(twoZombies, {
        type: 'castSpell',
        player: 0,
        oid: chantOid,
        mode: 1,
        targets: [null],
        multiTargets: {
          0: [
            { kind: 'card', oid: z1Oid },
            { kind: 'card', oid: z2Oid },
          ],
        },
      });
      const fullResolved = resolveTop(fullCast);
      expect(lookupObject(fullResolved.state.objects, z1Oid)?.zone).toBe('hand');
      expect(lookupObject(fullResolved.state.objects, z2Oid)?.zone).toBe('hand');

      // Partial survivor: opponent exiles z1 in response -> z2 still returns to hand!
      let partial = fullCast;
      partial = apply(partial, { type: 'passPriority', player: 0 });
      partial = apply(partial, {
        type: 'castSpell',
        player: 1,
        oid: handOidOf(partial.state, 1, 'Grave Snatch'),
        targets: [{ kind: 'card', oid: z1Oid }],
      });
      partial = resolveTop(partial); // Grave Snatch resolves -> z1 exiled
      expect(lookupObject(partial.state.objects, z1Oid)?.zone).toBe('exile');
      partial = resolveTop(partial); // Ghoulcaller's Chant resolves -> z2 returns to hand
      expect(lookupObject(partial.state.objects, z2Oid)?.zone).toBe('hand');
    });

    it('Morbid Plunder (up to two) can be cast with zero targets when graveyard is empty', () => {
      const empty = scenario({
        active: 0,
        step: 'precombatMain',
        hands: [[morbidPlunder()], []],
        battlefield: lands(SWAMP, 3, 0),
        libraries: [
          [SWAMP, SWAMP],
          [SWAMP, SWAMP],
        ],
      });
      const begin = legalActions(empty.state).find((a) => a.type === 'beginCastSpell');
      expect(begin).toBeDefined();
      const s1 = apply(empty, begin!);
      const finish = legalActions(s1.state).find((a) => a.type === 'choosePluralTarget' && a.target === null);
      expect(finish).toBeDefined();
      const resolved = resolveTop(apply(s1, finish!));
      expect(playerOf(resolved.state, 0).graveyard).toHaveLength(1);
    });
  });

  describe('Cast from graveyard permission (Gravecrawler & Skaab Ruinator)', () => {
    it('Gravecrawler can be cast from graveyard only while you control a Zombie, at sorcery speed, and enters normally', () => {
      const otherZombie = creature('Diregraf Ghoul', 2, 2, { cost: { B: 1 }, subtypes: ['Zombie'] });
      const noZombie = scenario({
        active: 0,
        step: 'precombatMain',
        battlefield: lands(SWAMP, 1, 0),
        graveyards: [[gravecrawler()], []],
        libraries: [
          [SWAMP, SWAMP],
          [SWAMP, SWAMP],
        ],
      });
      expect(legalActions(noZombie.state).filter((a) => a.type === 'castSpell')).toHaveLength(0);

      // On opponent's turn even with a Zombie: sorcery timing prevents casting!
      const oppTurn = scenario({
        active: 1,
        step: 'precombatMain',
        battlefield: [...lands(SWAMP, 1, 0), { card: otherZombie, controller: 0 }],
        graveyards: [[gravecrawler()], []],
        libraries: [
          [SWAMP, SWAMP],
          [SWAMP, SWAMP],
        ],
      });
      const passedToP0 = apply(oppTurn, { type: 'passPriority', player: 1 });
      expect(legalActions(passedToP0.state).filter((a) => a.type === 'castSpell')).toHaveLength(0);

      // On your main phase with a Zombie: castable from graveyard for {B}!
      const withZombie = scenario({
        active: 0,
        step: 'precombatMain',
        battlefield: [...lands(SWAMP, 1, 0), { card: otherZombie, controller: 0 }],
        graveyards: [[gravecrawler()], []],
        libraries: [
          [SWAMP, SWAMP],
          [SWAMP, SWAMP],
        ],
      });
      const crawlerOid = playerOf(withZombie.state, 0).graveyard[0]!;
      const cast = apply(withZombie, {
        type: 'castSpell',
        player: 0,
        oid: crawlerOid,
        targets: [],
      });
      expect(lookupObject(cast.state.objects, crawlerOid)?.zone).toBe('stack');
      const resolved = resolveTop(cast);
      expect(lookupObject(resolved.state.objects, crawlerOid)?.zone).toBe('battlefield');
    });

    it('Skaab Ruinator casts from graveyard unconditionally but cannot exile itself to pay its own additional cost (CR 601.2a)', () => {
      const f1 = creature('Skaab Meal 1', 1, 1, { cost: { generic: 1 } });
      const f2 = creature('Skaab Meal 2', 1, 1, { cost: { generic: 1 } });
      const f3 = creature('Skaab Meal 3', 1, 1, { cost: { generic: 1 } });

      // Only 2 other creatures + Skaab Ruinator itself (3 total in GY) -> CANNOT cast!
      const short = scenario({
        active: 0,
        step: 'precombatMain',
        battlefield: lands(ISLAND, 3, 0),
        graveyards: [[skaabRuinator(), f1, f2], []],
        libraries: [
          [ISLAND, ISLAND],
          [ISLAND, ISLAND],
        ],
      });
      expect(legalActions(short.state).filter((a) => a.type === 'castSpell')).toHaveLength(0);

      // 3 other creatures + Skaab Ruinator -> CAN cast from graveyard!
      const enough = scenario({
        active: 0,
        step: 'precombatMain',
        battlefield: lands(ISLAND, 3, 0),
        graveyards: [[skaabRuinator(), f1, f2, f3], []],
        libraries: [
          [ISLAND, ISLAND],
          [ISLAND, ISLAND],
        ],
      });
      const castAction = legalActions(enough.state).find((a) => a.type === 'castSpell');
      expect(castAction).toBeDefined();
      const resolved = resolveTop(apply(enough, castAction!));
      expect(
        resolved.state.battlefield.some(
          (oid) => lookupObject(resolved.state.objects, oid)?.card.name === 'Skaab Ruinator',
        ),
      ).toBe(true);
      expect(resolved.state.exile).toHaveLength(3);
    });
  });
});
