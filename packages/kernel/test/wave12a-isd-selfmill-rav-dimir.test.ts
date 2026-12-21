import { mana, parseCard, renderOracleText, type Card } from '@mtg/dsl';
import {
  controllerOf,
  legalActions,
  lookupObject,
  pendingDecision,
  playerOf,
  scenario,
  type Action,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, artifact, creature, instant, sorcery } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

function derangedAssistant(): Card {
  return parseCard({
    id: 'isd-deranged-assistant',
    name: 'Deranged Assistant',
    rarity: 'common',
    set: { code: 'ISD', collectorNumber: 52 },
    colors: ['U'],
    kind: 'creature',
    subtypes: ['Human', 'Wizard'],
    manaCost: mana({ generic: 1, U: 1 }),
    power: 1,
    toughness: 1,
    abilities: [
      {
        kind: 'activated',
        cost: { mana: mana(), tapSelf: true, sacrificeSelf: false, millSelf: 1 },
        activateOnlyAsInstantReminder: 'withMill',
        effects: [{ kind: 'addMana', produces: ['C'], amount: 1 }],
      },
    ],
  });
}

function rotFarmSkeleton(): Card {
  return parseCard({
    id: 'dgm-rot-farm-skeleton',
    name: 'Rot Farm Skeleton',
    rarity: 'uncommon',
    set: { code: 'DGM', collectorNumber: 98 },
    colors: ['B', 'G'],
    kind: 'creature',
    subtypes: ['Plant', 'Skeleton'],
    manaCost: mana({ generic: 2, B: 1, G: 1 }),
    power: 4,
    toughness: 1,
    abilities: [
      { kind: 'static', scope: 'self', modification: { kind: 'cantBlock' } },
      {
        kind: 'activated',
        activationZone: 'graveyard',
        printedSourceReference: 'thisCard',
        activateOnlyAsSorcery: true,
        cost: { mana: mana({ generic: 2, B: 1, G: 1 }), tapSelf: false, sacrificeSelf: false, millSelf: 4 },
        effects: [{ kind: 'returnSourceFromGraveyard', destination: 'battlefield' }],
      },
    ],
  });
}

function memorysJourney(): Card {
  return parseCard({
    id: 'isd-memorys-journey',
    name: "Memory's Journey",
    rarity: 'uncommon',
    set: { code: 'ISD', collectorNumber: 66 },
    colors: ['U'],
    kind: 'instant',
    manaCost: mana({ generic: 1, U: 1 }),
    flashback: mana({ G: 1 }),
    effects: [
      { kind: 'shuffleTargetCardsFromGraveyardIntoLibrary', upTo: 3, target: { kind: 'targetPlayer' } },
    ],
  });
}

function gnawToTheBone(): Card {
  return parseCard({
    id: 'isd-gnaw-to-the-bone',
    name: 'Gnaw to the Bone',
    rarity: 'common',
    set: { code: 'ISD', collectorNumber: 183 },
    colors: ['G'],
    kind: 'instant',
    manaCost: mana({ generic: 2, G: 1 }),
    flashback: mana({ generic: 2, G: 1 }),
    effects: [
      {
        kind: 'gainLife',
        amount: {
          kind: 'ratePer',
          rate: 2,
          each: {
            kind: 'filteredCount',
            zone: 'graveyard',
            whose: 'you',
            filter: { cardTypes: ['creature'] },
          },
        },
        target: { kind: 'noTarget' },
      },
    ],
  });
}

function remand(): Card {
  return parseCard({
    id: 'rav-remand',
    name: 'Remand',
    rarity: 'uncommon',
    set: { code: 'RAV', collectorNumber: 63 },
    colors: ['U'],
    kind: 'instant',
    manaCost: mana({ generic: 1, U: 1 }),
    printedEffectParagraphBreaks: [1],
    effects: [
      { kind: 'counterSpell', destination: 'ownerHand' },
      { kind: 'drawCards', count: 1, target: { kind: 'noTarget' } },
    ],
  });
}

function compulsiveResearch(): Card {
  return parseCard({
    id: 'rav-compulsive-research',
    name: 'Compulsive Research',
    rarity: 'common',
    set: { code: 'RAV', collectorNumber: 40 },
    colors: ['U'],
    kind: 'sorcery',
    manaCost: mana({ generic: 2, U: 1 }),
    effects: [
      { kind: 'drawCards', count: 3, target: { kind: 'targetPlayer' } },
      {
        kind: 'discardCards',
        count: 2,
        target: { kind: 'thatPlayer' },
        unlessDiscardCardType: 'land',
      },
    ],
  });
}

function thirstForKnowledge(): Card {
  return parseCard({
    id: 'mrd-thirst-for-knowledge',
    name: 'Thirst for Knowledge',
    rarity: 'uncommon',
    set: { code: 'MRD', collectorNumber: 53 },
    colors: ['U'],
    kind: 'instant',
    manaCost: mana({ generic: 2, U: 1 }),
    effects: [
      { kind: 'drawCards', count: 3, target: { kind: 'noTarget' } },
      {
        kind: 'discardCards',
        count: 2,
        target: { kind: 'noTarget' },
        unlessDiscardCardType: 'artifact',
      },
    ],
  });
}

function ceruleanSphinx(): Card {
  return parseCard({
    id: 'rav-cerulean-sphinx',
    name: 'Cerulean Sphinx',
    rarity: 'rare',
    set: { code: 'RAV', collectorNumber: 39 },
    colors: ['U'],
    kind: 'creature',
    subtypes: ['Sphinx'],
    manaCost: mana({ generic: 4, U: 2 }),
    power: 5,
    toughness: 5,
    keywords: ['flying'],
    abilities: [
      {
        kind: 'activated',
        cost: { mana: mana({ U: 1 }), tapSelf: false, sacrificeSelf: false },
        printedSourceReference: 'thisCreature',
        effects: [{ kind: 'shuffleSourceIntoOwnerLibrary', fromBattlefield: true }],
      },
    ],
  });
}

function ribbonsOfNight(): Card {
  return parseCard({
    id: 'rav-ribbons-of-night',
    name: 'Ribbons of Night',
    rarity: 'uncommon',
    set: { code: 'RAV', collectorNumber: 103 },
    colors: ['B'],
    kind: 'sorcery',
    manaCost: mana({ generic: 4, B: 1 }),
    printedEffectAndJoins: [1],
    effects: [
      { kind: 'dealDamage', amount: 4, target: { kind: 'targetCreature' } },
      { kind: 'gainLife', amount: 4, target: { kind: 'noTarget' } },
      {
        kind: 'drawCards',
        count: 1,
        target: { kind: 'noTarget' },
        onlyIf: { condition: { kind: 'manaColorSpent', color: 'U' }, printedConditionFirst: true },
      },
    ],
  });
}

function shriekingGrotesque(): Card {
  return parseCard({
    id: 'gpt-shrieking-grotesque',
    name: 'Shrieking Grotesque',
    rarity: 'common',
    set: { code: 'GPT', collectorNumber: 15 },
    colors: ['W'],
    kind: 'creature',
    subtypes: ['Gargoyle'],
    manaCost: mana({ generic: 2, W: 1 }),
    power: 2,
    toughness: 1,
    keywords: ['flying'],
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        printedSourceReference: 'thisCreature',
        interveningIf: { kind: 'manaColorSpent', color: 'B', subject: 'it' },
        effects: [{ kind: 'discardCards', count: 1, target: { kind: 'targetPlayer' } }],
      },
    ],
  });
}

const UNCOUNTERABLE_BEAR = parseCard({
  id: 'w12a-uncounterable-bear',
  name: 'Grizzly Bears',
  rarity: 'common',
  set: { code: 'W12', collectorNumber: 1 },
  colors: ['G'],
  kind: 'creature',
  subtypes: ['Bear'],
  manaCost: mana({ generic: 1, G: 1 }),
  power: 2,
  toughness: 2,
  cannotBeCountered: true,
});

const MIND_CONTROL = parseCard({
  id: 'w12a-control-magic',
  name: 'Mind Control',
  rarity: 'uncommon',
  set: { code: 'W12', collectorNumber: 2 },
  colors: ['U'],
  kind: 'sorcery',
  manaCost: mana({ U: 1 }),
  effects: [{ kind: 'gainControl', target: { kind: 'targetCreature' } }],
});

const DOOM_BLADE = instant('Doom Blade', [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }], {
  B: 1,
});

const EXILE_GY_CARD = instant(
  'Tormod Snap',
  [{ kind: 'exileTarget', target: { kind: 'targetCardInAGraveyard' } }],
  { generic: 1 },
);

const REANIMATE = sorcery(
  'Zombify',
  [
    {
      kind: 'returnFromGraveyard',
      target: { kind: 'targetCardInYourGraveyard', filter: { cardTypes: ['creature'] } },
    },
  ],
  { B: 1 },
);

const FLASHBACK_PING = parseCard({
  id: 'w12a-flashback-ping',
  name: 'Lava Dart',
  rarity: 'common',
  set: { code: 'W12', collectorNumber: 3 },
  colors: ['R'],
  kind: 'instant',
  manaCost: mana({ R: 1 }),
  flashback: mana({ R: 1 }),
  effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
});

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

describe('Wave 12a: millSelf activation costs (Deranged Assistant, Rot Farm Skeleton)', () => {
  it('renders exact Oracle text for Deranged Assistant and Rot Farm Skeleton', () => {
    expect(renderOracleText(derangedAssistant())).toBe(
      '{T}, Mill a card: Add {C}. (Activate only as an instant. To mill a card, put the top card of your library into your graveyard.)',
    );
    expect(renderOracleText(rotFarmSkeleton())).toBe(
      "This creature can't block.\n{2}{B}{G}, Mill four cards: Return this card from your graveyard to the battlefield. Activate only as a sorcery.",
    );
  });

  it('taps and mills 1 card as cost to add {C} immediately, and refuses with an empty library (CR 701.13b)', () => {
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [{ card: derangedAssistant(), controller: 0 }],
      libraries: [[ISLAND], [PLAINS]],
    });
    const assistant = oidOf(start.state, 'Deranged Assistant');
    const manaAction = legalActions(start.state).find(
      (action): action is Extract<Action, { type: 'activateManaAbility' }> =>
        action.type === 'activateManaAbility' && action.oid === assistant,
    );
    expect(manaAction).toBeDefined();

    const after = apply(start, manaAction!);
    expect(after.state.stack).toHaveLength(0);
    expect(playerOf(after.state, 0).pool.C).toBe(1);
    expect(playerOf(after.state, 0).library).toHaveLength(0);
    expect(playerOf(after.state, 0).graveyard).toHaveLength(1);
    expect(lookupObject(after.state.objects, assistant)?.tapped).toBe(true);

    const emptyLib = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [{ card: derangedAssistant(), controller: 0 }],
      libraries: [[], [PLAINS]],
    });
    const assistantEmpty = oidOf(emptyLib.state, 'Deranged Assistant');
    expect(
      legalActions(emptyLib.state).some(
        (action) => action.type === 'activateManaAbility' && action.oid === assistantEmpty,
      ),
    ).toBe(false);
  });

  it('does not auto-tap Deranged Assistant during spell payment', () => {
    const oneDrop = creature('Runeclaw Bear', 1, 1, { cost: { generic: 1 } });
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [{ card: derangedAssistant(), controller: 0 }],
      hands: [[oneDrop], []],
      libraries: [[ISLAND, ISLAND], [PLAINS]],
    });
    expect(legalActions(start.state).some((action) => action.type === 'castSpell')).toBe(false);
    const assistant = oidOf(start.state, 'Deranged Assistant');
    const tapped = apply(start, { type: 'activateManaAbility', player: 0, oid: assistant, color: 'C' });
    expect(legalActions(tapped.state).some((action) => action.type === 'castSpell')).toBe(true);
  });

  it('activates Rot Farm Skeleton from graveyard by milling 4 cards, and refuses with fewer than 4 cards in library', () => {
    const enough = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [...lands(SWAMP, 2, 0), ...lands(FOREST, 2, 0)],
      graveyards: [[rotFarmSkeleton()], []],
      libraries: [[ISLAND, ISLAND, ISLAND, ISLAND], [PLAINS]],
    });
    const skelOid = playerOf(enough.state, 0).graveyard[0]!;
    const activate = legalActions(enough.state).find(
      (action): action is Extract<Action, { type: 'activateAbility' }> =>
        action.type === 'activateAbility' && action.oid === skelOid,
    );
    expect(activate).toBeDefined();
    const paid = apply(enough, activate!);
    expect(playerOf(paid.state, 0).library).toHaveLength(0);
    expect(playerOf(paid.state, 0).graveyard).toHaveLength(5);
    const resolved = resolveTop(paid);
    expect(lookupObject(resolved.state.objects, skelOid)?.zone).toBe('battlefield');

    const tooFew = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [...lands(SWAMP, 2, 0), ...lands(FOREST, 2, 0)],
      graveyards: [[rotFarmSkeleton()], []],
      libraries: [[ISLAND, ISLAND, ISLAND], [PLAINS]],
    });
    expect(legalActions(tooFew.state).some((action) => action.type === 'activateAbility')).toBe(false);
  });
});

describe("Wave 12a: Memory's Journey (shuffle up to N target graveyard cards + Flashback)", () => {
  it('shuffles chosen graveyard cards into target player library', () => {
    const bear1 = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });
    const bear2 = creature('Runeclaw Bear', 2, 2, { cost: { generic: 1, G: 1 } });
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: lands(ISLAND, 2, 0),
      hands: [[memorysJourney()], []],
      graveyards: [[bear1, bear2], []],
      libraries: [[FOREST], [PLAINS]],
    });
    const spellOid = handOidOf(start.state, 0, "Memory's Journey");
    const [gy1, gy2] = playerOf(start.state, 0).graveyard;

    const cast = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: spellOid,
      targets: [null],
      multiTargets: {
        0: [
          { kind: 'player', player: 0 },
          { kind: 'card', oid: gy1! },
          { kind: 'card', oid: gy2! },
        ],
      },
    });
    const resolved = resolveTop(cast);
    expect(playerOf(resolved.state, 0).library).toHaveLength(3);
    expect(playerOf(resolved.state, 0).library).toContain(gy1);
    expect(playerOf(resolved.state, 0).library).toContain(gy2);
    expect(playerOf(resolved.state, 0).graveyard).toEqual([spellOid]);
  });

  it('supports staged Flashback casting without allowing the spell to target itself (CR 601.2a, CR 702.34a)', () => {
    const bear = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: lands(FOREST, 1, 0),
      graveyards: [[memorysJourney(), bear], []],
      libraries: [[ISLAND], [PLAINS]],
    });
    const mjOid = playerOf(start.state, 0).graveyard[0]!;
    const bearOid = playerOf(start.state, 0).graveyard[1]!;

    const begin = apply(start, {
      type: 'beginCastSpell',
      player: 0,
      oid: mjOid,
      castingCost: 'flashback',
      targets: [null],
    });
    expect(pendingDecision(begin.state)?.kind).toBe('pluralTargets');
    const afterPlayer = apply(begin, {
      type: 'choosePluralTarget',
      player: 0,
      oid: mjOid,
      target: { kind: 'player', player: 0 },
    });
    const cardDecision = pendingDecision(afterPlayer.state);
    expect(cardDecision?.kind).toBe('pluralTargets');
    const offeredCardOids = (cardDecision?.options ?? [])
      .filter(
        (opt): opt is Extract<Action, { type: 'choosePluralTarget' }> => opt.type === 'choosePluralTarget',
      )
      .map((opt) => (opt.target?.kind === 'card' ? opt.target.oid : null));
    expect(offeredCardOids).toContain(bearOid);
    expect(offeredCardOids).not.toContain(mjOid);
    expect(offeredCardOids).toContain(null);

    const picked = apply(afterPlayer, {
      type: 'choosePluralTarget',
      player: 0,
      oid: mjOid,
      target: { kind: 'card', oid: bearOid },
    });
    const cast = apply(picked, {
      type: 'choosePluralTarget',
      player: 0,
      oid: mjOid,
      target: null,
    });
    const resolved = resolveTop(cast);
    expect(playerOf(resolved.state, 0).library).toContain(bearOid);
    expect(lookupObject(resolved.state.objects, mjOid)?.zone).toBe('exile');
  });

  it('still shuffles target player library if all targeted graveyard cards are exiled in response (CR 608.2b, CR 701.20c)', () => {
    const bear = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [...lands(ISLAND, 2, 0), ...lands(PLAINS, 1, 1)],
      hands: [[memorysJourney()], [EXILE_GY_CARD]],
      graveyards: [[bear], []],
      libraries: [[FOREST, ISLAND], [PLAINS]],
    });
    const mjOid = handOidOf(start.state, 0, "Memory's Journey");
    const bearOid = playerOf(start.state, 0).graveyard[0]!;
    const exileOid = handOidOf(start.state, 1, 'Tormod Snap');

    const cast = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: mjOid,
      targets: [null],
      multiTargets: {
        0: [
          { kind: 'player', player: 0 },
          { kind: 'card', oid: bearOid },
        ],
      },
    });
    const passed = apply(cast, { type: 'passPriority', player: 0 });
    const respond = apply(passed, {
      type: 'castSpell',
      player: 1,
      oid: exileOid,
      targets: [{ kind: 'card', oid: bearOid }],
    });
    const afterExile = resolveTop(respond);
    expect(lookupObject(afterExile.state.objects, bearOid)?.zone).toBe('exile');
    const afterMj = resolveTop(afterExile);
    expect(afterMj.events.some((e) => e.type === 'spellFizzled')).toBe(false);
    expect(afterMj.events.some((e) => e.type === 'libraryShuffled' && e.player === 0)).toBe(true);
  });
});

describe('Wave 12a: Gnaw to the Bone (gainLife ratePer graveyard creature count + Flashback)', () => {
  it('gains 2 life per creature card in your graveyard, ignoring noncreatures, and supports Flashback', () => {
    const bear1 = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });
    const bear2 = creature('Runeclaw Bear', 2, 2, { cost: { generic: 1, G: 1 } });
    const bear3 = creature('Hill Giant', 3, 3, { cost: { generic: 3, R: 1 } });
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: lands(FOREST, 6, 0),
      hands: [[gnawToTheBone()], []],
      graveyards: [[bear1, bear2, ISLAND, DOOM_BLADE], [bear3]],
      libraries: [[FOREST], [PLAINS]],
    });
    const gnawOid = handOidOf(start.state, 0, 'Gnaw to the Bone');
    const cast = apply(start, { type: 'castSpell', player: 0, oid: gnawOid, targets: [null] });
    const resolved = resolveTop(cast);
    expect(playerOf(resolved.state, 0).life).toBe(24);
    expect(lookupObject(resolved.state.objects, gnawOid)?.zone).toBe('graveyard');

    const fb = apply(resolved, {
      type: 'castSpell',
      player: 0,
      oid: gnawOid,
      castingCost: 'flashback',
      targets: [null],
    });
    const afterFb = resolveTop(fb);
    expect(playerOf(afterFb.state, 0).life).toBe(28);
    expect(lookupObject(afterFb.state.objects, gnawOid)?.zone).toBe('exile');
  });
});

describe('Wave 12a: Remand (counterSpell destination: ownerHand)', () => {
  it('renders exact Oracle text with paragraph break before Draw a card', () => {
    expect(renderOracleText(remand())).toBe(
      "Counter target spell. If that spell is countered this way, put it into its owner's hand instead of into that player's graveyard.\nDraw a card.",
    );
  });

  it("counters target spell into its owner's hand instead of graveyard and draws a card", () => {
    const bear = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [...lands(FOREST, 2, 0), ...lands(ISLAND, 2, 1)],
      hands: [[bear], [remand()]],
      libraries: [[FOREST], [PLAINS, SWAMP]],
    });
    const bearOid = handOidOf(start.state, 0, 'Grizzly Bears');
    const remandOid = handOidOf(start.state, 1, 'Remand');

    const castBear = apply(start, { type: 'castSpell', player: 0, oid: bearOid, targets: [] });
    const passed = apply(castBear, { type: 'passPriority', player: 0 });
    const castRemand = apply(passed, {
      type: 'castSpell',
      player: 1,
      oid: remandOid,
      targets: [{ kind: 'spell', oid: bearOid }, null],
    });
    const resolved = resolveTop(castRemand);
    expect(lookupObject(resolved.state.objects, bearOid)?.zone).toBe('hand');
    expect(playerOf(resolved.state, 0).graveyard).toHaveLength(0);
    expect(playerOf(resolved.state, 1).hand).toHaveLength(1);
  });

  it('does not bounce an uncounterable spell, yet still draws a card (CR 701.5a)', () => {
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [...lands(FOREST, 2, 0), ...lands(ISLAND, 2, 1)],
      hands: [[UNCOUNTERABLE_BEAR], [remand()]],
      libraries: [[FOREST], [PLAINS]],
    });
    const bearOid = handOidOf(start.state, 0, 'Grizzly Bears');
    const remandOid = handOidOf(start.state, 1, 'Remand');

    const castBear = apply(start, { type: 'castSpell', player: 0, oid: bearOid, targets: [] });
    const passed = apply(castBear, { type: 'passPriority', player: 0 });
    const castRemand = apply(passed, {
      type: 'castSpell',
      player: 1,
      oid: remandOid,
      targets: [{ kind: 'spell', oid: bearOid }, null],
    });
    const afterRemand = resolveTop(castRemand);
    expect(lookupObject(afterRemand.state.objects, bearOid)?.zone).toBe('stack');
    expect(playerOf(afterRemand.state, 1).hand).toHaveLength(1);
    const afterBear = resolveTop(afterRemand);
    expect(lookupObject(afterBear.state.objects, bearOid)?.zone).toBe('battlefield');
  });

  it('exiles a countered Flashback spell instead of returning it to hand (CR 702.34a)', () => {
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [...lands(MOUNTAIN, 1, 0), ...lands(ISLAND, 2, 1)],
      hands: [[], [remand()]],
      graveyards: [[FLASHBACK_PING], []],
      libraries: [[FOREST], [PLAINS]],
    });
    const dartOid = playerOf(start.state, 0).graveyard[0]!;
    const remandOid = handOidOf(start.state, 1, 'Remand');

    const castDart = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: dartOid,
      castingCost: 'flashback',
      targets: [{ kind: 'player', player: 1 }],
    });
    const passed = apply(castDart, { type: 'passPriority', player: 0 });
    const castRemand = apply(passed, {
      type: 'castSpell',
      player: 1,
      oid: remandOid,
      targets: [{ kind: 'spell', oid: dartOid }, null],
    });
    const resolved = resolveTop(castRemand);
    expect(lookupObject(resolved.state.objects, dartOid)?.zone).toBe('exile');
    expect(playerOf(resolved.state, 1).hand).toHaveLength(1);
  });
});

describe('Wave 12a: Compulsive Research & Thirst for Knowledge (unlessDiscardCardType)', () => {
  it('renders exact Oracle text for both Compulsive Research and Thirst for Knowledge', () => {
    expect(renderOracleText(compulsiveResearch())).toBe(
      'Target player draws three cards. Then that player discards two cards unless they discard a land card.',
    );
    expect(renderOracleText(thirstForKnowledge())).toBe(
      'Draw three cards. Then discard two cards unless you discard an artifact card.',
    );
  });

  it('allows discarding 1 land card OR 2 arbitrary cards, and forces 2 cards when no land is in hand', () => {
    const bear1 = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });
    const bear2 = creature('Runeclaw Bear', 2, 2, { cost: { generic: 1, G: 1 } });
    const withLand = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: lands(ISLAND, 3, 0),
      hands: [[compulsiveResearch()], []],
      libraries: [[ISLAND, bear1, bear2], [PLAINS]],
    });
    const crOid = handOidOf(withLand.state, 0, 'Compulsive Research');
    const cast = apply(withLand, {
      type: 'castSpell',
      player: 0,
      oid: crOid,
      targets: [{ kind: 'player', player: 0 }, null],
    });
    const paused = resolveTop(cast);
    const decision = pendingDecision(paused.state);
    expect(decision?.kind).toBe('handDiscard');
    if (decision?.kind !== 'handDiscard') return;
    const landOid = handOidOf(paused.state, 0, 'Island');
    expect(decision.unlessSingleOids).toEqual([landOid]);
    expect(
      decision.options.some(
        (o) => o.type === 'chooseDiscards' && o.oids.length === 1 && o.oids[0] === landOid,
      ),
    ).toBe(true);
    expect(decision.options.some((o) => o.type === 'chooseDiscards' && o.oids.length === 2)).toBe(true);

    const done1 = apply(paused, { type: 'chooseDiscards', player: 0, oids: [landOid] });
    expect(playerOf(done1.state, 0).hand).toHaveLength(2);
    expect(lookupObject(done1.state.objects, landOid)?.zone).toBe('graveyard');

    const bear1Oid = handOidOf(paused.state, 0, 'Grizzly Bears');
    const bear2Oid = handOidOf(paused.state, 0, 'Runeclaw Bear');
    const done2 = apply(paused, { type: 'chooseDiscards', player: 0, oids: [bear1Oid, bear2Oid] });
    expect(playerOf(done2.state, 0).hand).toEqual([landOid]);

    const bear3 = creature('Hill Giant', 3, 3, { cost: { generic: 3, R: 1 } });
    const noLand = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: lands(ISLAND, 3, 0),
      hands: [[compulsiveResearch()], []],
      libraries: [[bear1, bear2, bear3], [PLAINS]],
    });
    const castNoLand = apply(noLand, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(noLand.state, 0, 'Compulsive Research'),
      targets: [{ kind: 'player', player: 0 }, null],
    });
    const pausedNoLand = resolveTop(castNoLand);
    const noLandDecision = pendingDecision(pausedNoLand.state);
    expect(noLandDecision?.kind).toBe('handDiscard');
    if (noLandDecision?.kind !== 'handDiscard') return;
    expect(noLandDecision.unlessSingleOids).toBeUndefined();
    expect(noLandDecision.options.every((o) => o.type === 'chooseDiscards' && o.oids.length === 2)).toBe(
      true,
    );
  });

  it('supports Thirst for Knowledge artifact single-discard escape hatch', () => {
    const bauble = artifact('Ornithopter Relic', { generic: 1 });
    const bear1 = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });
    const bear2 = creature('Runeclaw Bear', 2, 2, { cost: { generic: 1, G: 1 } });
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: lands(ISLAND, 3, 0),
      hands: [[thirstForKnowledge()], []],
      libraries: [[bauble, bear1, bear2], [PLAINS]],
    });
    const cast = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(start.state, 0, 'Thirst for Knowledge'),
      targets: [null, null],
    });
    const paused = resolveTop(cast);
    const artifactOid = handOidOf(paused.state, 0, 'Ornithopter Relic');
    const after = apply(paused, { type: 'chooseDiscards', player: 0, oids: [artifactOid] });
    expect(playerOf(after.state, 0).hand).toHaveLength(2);
    expect(lookupObject(after.state.objects, artifactOid)?.zone).toBe('graveyard');
  });
});

describe("Wave 12a: Cerulean Sphinx (shuffle self into owner's library)", () => {
  it('renders exact Oracle text', () => {
    expect(renderOracleText(ceruleanSphinx())).toBe(
      "Flying\n{U}: This creature's owner shuffles it into their library.",
    );
  });

  it("shuffles into its OWNER's library even when controlled by an opponent (CR 400.3)", () => {
    const start = scenario({
      active: 1,
      step: 'precombatMain',
      battlefield: [{ card: ceruleanSphinx(), controller: 0 }, ...lands(ISLAND, 2, 1)],
      hands: [[], [MIND_CONTROL]],
      libraries: [[FOREST], [PLAINS]],
    });
    const sphinxOid = oidOf(start.state, 'Cerulean Sphinx');
    const steal = apply(start, {
      type: 'castSpell',
      player: 1,
      oid: handOidOf(start.state, 1, 'Mind Control'),
      targets: [{ kind: 'permanent', oid: sphinxOid }],
    });
    const controlled = resolveTop(steal);
    expect(controllerOf(controlled.state, sphinxOid)).toBe(1);

    const act = apply(controlled, {
      type: 'activateAbility',
      player: 1,
      oid: sphinxOid,
      abilityIndex: 0,
      targets: [null],
      sacrifices: [],
    });
    const resolved = resolveTop(act);
    expect(lookupObject(resolved.state.objects, sphinxOid)?.zone).toBe('library');
    expect(playerOf(resolved.state, 0).library).toContain(sphinxOid);
    expect(playerOf(resolved.state, 1).library).not.toContain(sphinxOid);
    expect(resolved.events.some((e) => e.type === 'libraryShuffled' && e.player === 0)).toBe(true);
  });

  it('still shuffles owner library without moving the card if destroyed before resolution (CR 701.20c)', () => {
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: ceruleanSphinx(), controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: SWAMP, controller: 1 },
      ],
      hands: [[], [DOOM_BLADE]],
      libraries: [[FOREST, ISLAND], [PLAINS]],
    });
    const sphinxOid = oidOf(start.state, 'Cerulean Sphinx');
    const act = apply(start, {
      type: 'activateAbility',
      player: 0,
      oid: sphinxOid,
      abilityIndex: 0,
      targets: [null],
      sacrifices: [],
    });
    const passed = apply(act, { type: 'passPriority', player: 0 });
    const killed = apply(passed, {
      type: 'castSpell',
      player: 1,
      oid: handOidOf(passed.state, 1, 'Doom Blade'),
      targets: [{ kind: 'permanent', oid: sphinxOid }],
    });
    const afterDoom = resolveTop(killed);
    expect(lookupObject(afterDoom.state.objects, sphinxOid)?.zone).toBe('graveyard');

    const afterAbility = resolveTop(afterDoom);
    expect(lookupObject(afterAbility.state.objects, sphinxOid)?.zone).toBe('graveyard');
    expect(afterAbility.events.some((e) => e.type === 'libraryShuffled' && e.player === 0)).toBe(true);
  });
});

describe('Wave 12a: manaColorSpent tracking (Ribbons of Night, Shrieking Grotesque)', () => {
  it('renders exact Oracle text for Ribbons of Night and Shrieking Grotesque', () => {
    expect(renderOracleText(ribbonsOfNight())).toBe(
      'Ribbons of Night deals 4 damage to target creature and you gain 4 life. If {U} was spent to cast this spell, draw a card.',
    );
    expect(renderOracleText(shriekingGrotesque())).toBe(
      'Flying\nWhen this creature enters, if {B} was spent to cast it, target player discards a card.',
    );
  });

  it('draws a card on Ribbons of Night when {U} is spent, and skips draw when no {U} is spent', () => {
    const target = creature('Hill Giant', 3, 5, { cost: { generic: 3, R: 1 } });
    const withBlue = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [...lands(SWAMP, 4, 0), { card: ISLAND, controller: 0 }, { card: target, controller: 1 }],
      hands: [[ribbonsOfNight()], []],
      libraries: [[ISLAND], [PLAINS]],
    });
    const targetOid = oidOf(withBlue.state, 'Hill Giant');
    const castBlue = apply(withBlue, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(withBlue.state, 0, 'Ribbons of Night'),
      targets: [{ kind: 'permanent', oid: targetOid }, null, null],
    });
    const resolvedBlue = resolveTop(castBlue);
    expect(lookupObject(resolvedBlue.state.objects, targetOid)?.damage).toBe(4);
    expect(playerOf(resolvedBlue.state, 0).life).toBe(24);
    expect(playerOf(resolvedBlue.state, 0).hand).toHaveLength(1);

    const noBlue = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [...lands(SWAMP, 5, 0), { card: target, controller: 1 }],
      hands: [[ribbonsOfNight()], []],
      libraries: [[ISLAND], [PLAINS]],
    });
    const targetOid2 = oidOf(noBlue.state, 'Hill Giant');
    const castNoBlue = apply(noBlue, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(noBlue.state, 0, 'Ribbons of Night'),
      targets: [{ kind: 'permanent', oid: targetOid2 }, null, null],
    });
    const resolvedNoBlue = resolveTop(castNoBlue);
    expect(lookupObject(resolvedNoBlue.state.objects, targetOid2)?.damage).toBe(4);
    expect(playerOf(resolvedNoBlue.state, 0).life).toBe(24);
    expect(playerOf(resolvedNoBlue.state, 0).hand).toHaveLength(0);
  });

  it('triggers Shrieking Grotesque ETB iff {B} was spent to cast it, survives LKI removal, and skips reanimation', () => {
    const withBlack = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [...lands(PLAINS, 2, 0), { card: SWAMP, controller: 0 }, { card: SWAMP, controller: 1 }],
      hands: [[shriekingGrotesque()], [DOOM_BLADE, FOREST]],
      libraries: [[PLAINS], [PLAINS]],
    });
    const castBlack = apply(withBlack, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(withBlack.state, 0, 'Shrieking Grotesque'),
      targets: [],
    });
    const entered = resolveTop(castBlack);
    expect(pendingDecision(entered.state)?.kind).toBe('triggerTargets');
    const triggerOid = entered.state.stack[0]!.oid;
    const targeted = apply(entered, {
      type: 'chooseTriggerTargets',
      player: 0,
      oid: triggerOid,
      targets: [{ kind: 'player', player: 1 }],
    });
    const passed = apply(targeted, { type: 'passPriority', player: 0 });
    const gargoyleOid = oidOf(passed.state, 'Shrieking Grotesque');
    const killed = apply(passed, {
      type: 'castSpell',
      player: 1,
      oid: handOidOf(passed.state, 1, 'Doom Blade'),
      targets: [{ kind: 'permanent', oid: gargoyleOid }],
    });
    const afterKill = resolveTop(killed);
    expect(lookupObject(afterKill.state.objects, gargoyleOid)?.zone).toBe('graveyard');
    const afterEtb = resolveTop(afterKill);
    expect(playerOf(afterEtb.state, 1).hand).toHaveLength(0);

    const noBlack = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: lands(PLAINS, 3, 0),
      hands: [[shriekingGrotesque()], [FOREST]],
      libraries: [[PLAINS], [PLAINS]],
    });
    const castWhite = apply(noBlack, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(noBlack.state, 0, 'Shrieking Grotesque'),
      targets: [],
    });
    const resolvedWhite = resolveTop(castWhite);
    expect(resolvedWhite.state.stack).toHaveLength(0);
    expect(playerOf(resolvedWhite.state, 1).hand).toHaveLength(1);

    const reanimated = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: lands(SWAMP, 1, 0),
      hands: [[REANIMATE], [FOREST]],
      graveyards: [[shriekingGrotesque()], []],
      libraries: [[PLAINS], [PLAINS]],
    });
    const gyOid = playerOf(reanimated.state, 0).graveyard[0]!;
    const castRean = apply(reanimated, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(reanimated.state, 0, 'Zombify'),
      targets: [{ kind: 'card', oid: gyOid }],
    });
    const afterRean = resolveTop(castRean);
    expect(lookupObject(afterRean.state.objects, gyOid)?.zone).toBe('battlefield');
    expect(afterRean.state.stack).toHaveLength(0);
    expect(playerOf(afterRean.state, 1).hand).toHaveLength(1);
  });
});
