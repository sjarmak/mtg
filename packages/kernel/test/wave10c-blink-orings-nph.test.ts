import { mana, parseCard, renderOracleText, type Card } from '@mtg/dsl';
import {
  characteristicsOf,
  controllerOf,
  lookupObject,
  pendingDecision,
  playerOf,
  powerOf,
  scenario,
  toughnessOf,
  validateAction,
  type Action,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { ISLAND, MOUNTAIN, PLAINS, SWAMP, creature, instant } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

function felidarGuardian(): Card {
  return parseCard({
    id: 'aer-19',
    name: 'Felidar Guardian',
    set: { code: 'AER', collectorNumber: 19 },
    rarity: 'uncommon',
    colors: ['W'],
    supertypes: [],
    subtypes: ['Cat', 'Beast'],
    keywords: [],
    effects: [],
    kind: 'creature',
    manaCost: mana({ generic: 3, W: 1 }),
    power: 1,
    toughness: 4,
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        optional: true,
        printedSourceReference: 'thisCreature',
        effects: [
          {
            kind: 'blinkPermanent',
            returnController: 'owner',
            target: { kind: 'targetPermanentYouControl', excludeSource: true },
          },
        ],
      },
    ],
  });
}

function acrobaticManeuver(): Card {
  return parseCard({
    id: 'kld-1',
    name: 'Acrobatic Maneuver',
    set: { code: 'KLD', collectorNumber: 1 },
    rarity: 'common',
    colors: ['W'],
    supertypes: [],
    subtypes: [],
    keywords: [],
    abilities: [],
    kind: 'instant',
    manaCost: mana({ generic: 2, W: 1 }),
    printedEffectParagraphBreaks: [1],
    effects: [
      {
        kind: 'blinkPermanent',
        returnController: 'owner',
        target: { kind: 'targetCreatureYouControl' },
      },
      { kind: 'drawCards', count: 1, target: { kind: 'noTarget' } },
    ],
  });
}

function aetherTradewinds(): Card {
  return parseCard({
    id: 'kld-38',
    name: 'Aether Tradewinds',
    set: { code: 'KLD', collectorNumber: 38 },
    rarity: 'common',
    colors: ['U'],
    supertypes: [],
    subtypes: [],
    keywords: [],
    abilities: [],
    kind: 'instant',
    manaCost: mana({ generic: 2, U: 1 }),
    effects: [
      { kind: 'returnToHand', target: { kind: 'targetPermanentYouControl' } },
      { kind: 'returnToHand', target: { kind: 'targetPermanentYouDontControl' } },
    ],
  });
}

function journeyToNowhere(): Card {
  return parseCard({
    id: 'wwk-1',
    name: 'Journey to Nowhere',
    set: { code: 'WWK', collectorNumber: 1 },
    rarity: 'common',
    colors: ['W'],
    supertypes: [],
    subtypes: [],
    keywords: [],
    effects: [],
    kind: 'enchantment',
    manaCost: mana({ generic: 1, W: 1 }),
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        printedSourceReference: 'thisEnchantment',
        effects: [{ kind: 'exileTarget', target: { kind: 'targetCreature' }, linkToSource: true }],
      },
      {
        kind: 'triggered',
        condition: 'selfLeavesBattlefield',
        printedSourceReference: 'thisEnchantment',
        effects: [{ kind: 'moveSourceLinkedExile', destination: 'battlefieldUnderOwner' }],
      },
    ],
  });
}

function mindshrieker(): Card {
  return parseCard({
    id: 'isd-67',
    name: 'Mindshrieker',
    set: { code: 'ISD', collectorNumber: 67 },
    rarity: 'rare',
    colors: ['U'],
    supertypes: [],
    subtypes: ['Spirit', 'Bird'],
    keywords: ['flying'],
    effects: [],
    kind: 'creature',
    manaCost: mana({ generic: 1, U: 1 }),
    power: 1,
    toughness: 1,
    abilities: [
      {
        kind: 'activated',
        cost: { mana: mana({ generic: 2 }), tapSelf: false, sacrificeSelf: false },
        printedSourceReference: 'thisCreature',
        effects: [
          { kind: 'millCards', count: 1, target: { kind: 'targetPlayer' } },
          {
            kind: 'pumpUntilEndOfTurn',
            target: { kind: 'selfCreature' },
            power: { kind: 'milledCardManaValueThisResolution' },
            toughness: { kind: 'milledCardManaValueThisResolution' },
          },
        ],
      },
    ],
  });
}

function immolatingSouleater(): Card {
  return parseCard({
    id: 'nph-139',
    name: 'Immolating Souleater',
    set: { code: 'NPH', collectorNumber: 139 },
    rarity: 'common',
    colors: [],
    supertypes: [],
    subtypes: ['Phyrexian', 'Dog'],
    keywords: [],
    effects: [],
    kind: 'creature',
    artifact: true,
    manaCost: mana({ generic: 2 }),
    power: 1,
    toughness: 1,
    abilities: [
      {
        kind: 'activated',
        cost: { mana: mana({ phyrexian: { R: 1 } }), tapSelf: false, sacrificeSelf: false },
        printedSourceReference: 'thisCreature',
        printedPhyrexianReminder: true,
        effects: [
          { kind: 'pumpUntilEndOfTurn', target: { kind: 'selfCreature' }, power: 1, toughness: 0 },
        ],
      },
    ],
  });
}

function batterskull(): Card {
  return parseCard({
    id: 'nph-130',
    name: 'Batterskull',
    set: { code: 'NPH', collectorNumber: 130 },
    rarity: 'mythic',
    colors: [],
    supertypes: [],
    subtypes: ['Equipment'],
    keywords: [],
    keywordAbilities: [{ kind: 'livingWeapon' }],
    printedKeywordReminders: ['livingWeapon'],
    effects: [],
    kind: 'artifact',
    manaCost: mana({ generic: 5 }),
    abilities: [
      {
        kind: 'activated',
        cost: { mana: mana({ generic: 5 }), tapSelf: false, sacrificeSelf: false },
        effects: [],
        attach: {
          modifications: [
            { kind: 'statBonus', power: 4, toughness: 4 },
            { kind: 'grantKeyword', keyword: 'vigilance' },
            { kind: 'grantKeyword', keyword: 'lifelink' },
          ],
        },
      },
      {
        kind: 'activated',
        cost: { mana: mana({ generic: 3 }), tapSelf: false, sacrificeSelf: false },
        printedSourceReference: 'thisEquipment',
        effects: [{ kind: 'returnToHand', target: { kind: 'selfPermanent' } }],
      },
    ],
  });
}

function swordOfWarAndPeace(): Card {
  return parseCard({
    id: 'nph-161',
    name: 'Sword of War and Peace',
    set: { code: 'NPH', collectorNumber: 161 },
    rarity: 'mythic',
    colors: [],
    supertypes: [],
    subtypes: ['Equipment'],
    keywords: [],
    effects: [],
    kind: 'artifact',
    manaCost: mana({ generic: 3 }),
    abilities: [
      {
        kind: 'activated',
        cost: { mana: mana({ generic: 2 }), tapSelf: false, sacrificeSelf: false },
        effects: [],
        attach: {
          modifications: [
            { kind: 'statBonus', power: 2, toughness: 2 },
            {
              kind: 'grantKeywordAbilities',
              grants: [
                { kind: 'protection', quality: { kind: 'color', color: 'R' } },
                { kind: 'protection', quality: { kind: 'color', color: 'W' } },
              ],
            },
          ],
        },
      },
      {
        kind: 'triggered',
        condition: 'equippedCreatureDealsCombatDamageToPlayer',
        printedSourceReference: 'thisEquipment',
        effects: [
          {
            kind: 'dealDamage',
            amount: { kind: 'triggeringPlayerHandSize' },
            target: { kind: 'triggeringPlayer' },
          },
          {
            kind: 'gainLife',
            amount: { kind: 'countZoneCards', zone: 'hand', whose: 'you', printed: 'forEach' },
            target: { kind: 'noTarget' },
          },
        ],
      },
    ],
  });
}

function actOfTreason(): Card {
  return parseCard({
    id: 'm10-124',
    name: 'Act of Treason',
    set: { code: 'M10', collectorNumber: 124 },
    rarity: 'common',
    colors: ['R'],
    supertypes: [],
    subtypes: [],
    keywords: [],
    abilities: [],
    kind: 'sorcery',
    manaCost: mana({ generic: 2, R: 1 }),
    effects: [
      { kind: 'gainControlUntilEndOfTurn', target: { kind: 'targetCreature' } },
      { kind: 'untapPermanent', target: { kind: 'thatCreature' } },
      { kind: 'grantKeywordUntilEndOfTurn', keyword: 'haste', target: { kind: 'thatCreature' } },
    ],
  });
}

function disenchant(): Card {
  return instant(
    'Disenchant',
    [{ kind: 'destroyPermanent', target: { kind: 'targetArtifactOrEnchantment' } }],
    { generic: 1, W: 1 },
  );
}

function lands(card: Card, count: number, controller: 0 | 1) {
  return Array.from({ length: count }, () => ({ card, controller }));
}

function passOnce(result: ReduceResult): ReduceResult {
  const decision = pendingDecision(result.state);
  if (decision === null) return result;
  const pass = decision.options.find((option) => option.type === 'passPriority');
  if (pass === undefined) throw new Error(`expected passPriority, got ${decision.kind}`);
  return apply(result, pass);
}

function passBoth(result: ReduceResult): ReduceResult {
  return passOnce(passOnce(result));
}

describe('wave10c: blink under owner control & two-slot permanent bounce', () => {
  it('Felidar Guardian renders exact Oracle text and blinks another permanent (cannot target itself)', () => {
    const guardian = felidarGuardian();
    expect(renderOracleText(guardian)).toBe(
      "When this creature enters, you may exile another target permanent you control, then return that card to the battlefield under its owner's control.",
    );

    const start = scenario({
      active: 0,
      battlefield: lands(PLAINS, 4, 0),
      hands: [[guardian], []],
      libraries: [[PLAINS], [PLAINS]],
    });

    const cast = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(start.state, 0, 'Felidar Guardian'),
      targets: [],
    });
    const entered = passBoth(cast);
    const guardianOid = oidOf(entered.state, 'Felidar Guardian');

    const decision = pendingDecision(entered.state);
    expect(decision?.kind).toBe('triggerTargets');
    const targetedOids = (decision?.options ?? [])
      .filter((a): a is Extract<Action, { type: 'chooseTriggerTargets' }> => a.type === 'chooseTriggerTargets')
      .map((a) => (a.targets[0]?.kind === 'permanent' ? a.targets[0].oid : null));
    expect(targetedOids).toHaveLength(4);
    expect(targetedOids).not.toContain(guardianOid);

    const tappedPlains = targetedOids[0]!;
    expect(lookupObject(entered.state.objects, tappedPlains)?.tapped).toBe(true);
    const chosen = apply(entered, {
      type: 'chooseTriggerTargets',
      player: 0,
      oid: decision?.kind === 'triggerTargets' ? decision.oid : '',
      targets: [{ kind: 'permanent', oid: tappedPlains }],
    });
    const askOptional = passBoth(chosen);
    const optDecision = pendingDecision(askOptional.state);
    expect(optDecision?.kind).toBe('optionalTrigger');
    const accepted = apply(askOptional, {
      type: 'answerOptionalTrigger',
      player: 0,
      oid: optDecision?.kind === 'optionalTrigger' ? optDecision.oid : '',
      accept: true,
    });
    expect(lookupObject(accepted.state.objects, tappedPlains)?.zone).toBe('battlefield');
    expect(lookupObject(accepted.state.objects, tappedPlains)?.tapped).toBe(false);
  });

  it("Acrobatic Maneuver blinks a stolen creature under its owner's control and draws a card", () => {
    const maneuver = acrobaticManeuver();
    expect(renderOracleText(maneuver)).toBe(
      "Exile target creature you control, then return that card to the battlefield under its owner's control.\nDraw a card.",
    );

    const bear = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });
    const start = scenario({
      active: 0,
      battlefield: [
        ...lands(MOUNTAIN, 3, 0),
        ...lands(PLAINS, 3, 0),
        { card: bear, controller: 1 },
      ],
      hands: [[actOfTreason(), maneuver], []],
      libraries: [[ISLAND], [PLAINS]],
    });

    const bearOid = oidOf(start.state, 'Grizzly Bears');
    const stole = passBoth(
      apply(start, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(start.state, 0, 'Act of Treason'),
        targets: [{ kind: 'permanent', oid: bearOid }, null, null],
      }),
    );
    expect(controllerOf(stole.state, bearOid)).toBe(0);

    const blinked = passBoth(
      apply(stole, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(stole.state, 0, 'Acrobatic Maneuver'),
        targets: [{ kind: 'permanent', oid: bearOid }, null],
      }),
    );
    // Returned under its owner's control (seat 1), NOT seat 0, and seat 0 drew a card.
    expect(lookupObject(blinked.state.objects, bearOid)?.zone).toBe('battlefield');
    expect(controllerOf(blinked.state, bearOid)).toBe(1);
    expect(playerOf(blinked.state, 0).hand).toHaveLength(1);
  });

  it('Aether Tradewinds bounces one permanent you control and one you do not control (including noncreatures)', () => {
    const tradewinds = aetherTradewinds();
    expect(renderOracleText(tradewinds)).toBe(
      "Return target permanent you control and target permanent you don't control to their owners' hands.",
    );

    const start = scenario({
      active: 0,
      battlefield: [...lands(ISLAND, 3, 0), { card: PLAINS, controller: 0 }, { card: SWAMP, controller: 1 }],
      hands: [[tradewinds], []],
      libraries: [[ISLAND], [SWAMP]],
    });

    const ownPlains = oidOf(start.state, 'Plains');
    const oppSwamp = oidOf(start.state, 'Swamp');
    const tradewindsOid = handOidOf(start.state, 0, 'Aether Tradewinds');

    // Rejects swapping slots (opponent permanent in slot 0).
    expect(
      validateAction(start.state, {
        type: 'castSpell',
        player: 0,
        oid: tradewindsOid,
        targets: [
          { kind: 'permanent', oid: oppSwamp },
          { kind: 'permanent', oid: ownPlains },
        ],
      }),
    ).not.toBeNull();

    const resolved = passBoth(
      apply(start, {
        type: 'castSpell',
        player: 0,
        oid: tradewindsOid,
        targets: [
          { kind: 'permanent', oid: ownPlains },
          { kind: 'permanent', oid: oppSwamp },
        ],
      }),
    );
    expect(lookupObject(resolved.state.objects, ownPlains)?.zone).toBe('hand');
    expect(lookupObject(resolved.state.objects, oppSwamp)?.zone).toBe('hand');
  });
});

describe('wave10c: Journey to Nowhere CR 607.2a linked exile', () => {
  it('exiles target creature on ETB and returns it under owner control on LTB', () => {
    const journey = journeyToNowhere();
    expect(renderOracleText(journey)).toBe(
      "When this enchantment enters, exile target creature.\nWhen this enchantment leaves the battlefield, return the exiled card to the battlefield under its owner's control.",
    );

    const bear = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });
    const start = scenario({
      active: 0,
      battlefield: [...lands(PLAINS, 4, 0), { card: bear, controller: 1 }],
      hands: [[journey, disenchant()], []],
      libraries: [[PLAINS], [PLAINS]],
    });

    const bearOid = oidOf(start.state, 'Grizzly Bears');
    const entered = passBoth(
      apply(start, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(start.state, 0, 'Journey to Nowhere'),
        targets: [],
      }),
    );
    const journeyOid = oidOf(entered.state, 'Journey to Nowhere');
    const triggerDecision = pendingDecision(entered.state);
    expect(triggerDecision?.kind).toBe('triggerTargets');
    const targeted = apply(entered, {
      type: 'chooseTriggerTargets',
      player: 0,
      oid: triggerDecision?.kind === 'triggerTargets' ? triggerDecision.oid : '',
      targets: [{ kind: 'permanent', oid: bearOid }],
    });
    const exiled = passBoth(targeted);
    expect(lookupObject(exiled.state.objects, bearOid)?.zone).toBe('exile');

    // Destroy Journey to Nowhere -> LTB triggers and returns Grizzly Bears to seat 1's battlefield.
    const destroyed = passBoth(
      apply(exiled, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(exiled.state, 0, 'Disenchant'),
        targets: [{ kind: 'permanent', oid: journeyOid }],
      }),
    );
    const returned = passBoth(destroyed);
    expect(lookupObject(returned.state.objects, bearOid)?.zone).toBe('battlefield');
    expect(lookupObject(returned.state.objects, bearOid)?.controller).toBe(1);
  });

  it('CR 607.2a stack trick: if Journey leaves before ETB resolves, creature stays exiled permanently', () => {
    const bear = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });
    const start = scenario({
      active: 0,
      battlefield: [...lands(PLAINS, 4, 0), { card: bear, controller: 1 }],
      hands: [[journeyToNowhere(), disenchant()], []],
      libraries: [[PLAINS], [PLAINS]],
    });

    const bearOid = oidOf(start.state, 'Grizzly Bears');
    const entered = passBoth(
      apply(start, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(start.state, 0, 'Journey to Nowhere'),
        targets: [],
      }),
    );
    const journeyOid = oidOf(entered.state, 'Journey to Nowhere');
    const triggerDecision = pendingDecision(entered.state);
    const etbOnStack = apply(entered, {
      type: 'chooseTriggerTargets',
      player: 0,
      oid: triggerDecision?.kind === 'triggerTargets' ? triggerDecision.oid : '',
      targets: [{ kind: 'permanent', oid: bearOid }],
    });

    // Respond to ETB trigger by destroying Journey to Nowhere.
    const disenchantCast = apply(etbOnStack, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(etbOnStack.state, 0, 'Disenchant'),
      targets: [{ kind: 'permanent', oid: journeyOid }],
    });
    const afterDisenchant = passBoth(disenchantCast);
    const afterLtb = passBoth(afterDisenchant);
    const afterEtb = passBoth(afterLtb);
    expect(lookupObject(afterEtb.state.objects, journeyOid)?.zone).toBe('graveyard');
    expect(lookupObject(afterEtb.state.objects, bearOid)?.zone).toBe('exile');
  });
});

describe('wave10c: Mindshrieker mill-and-pump by milled mana value', () => {
  it('renders exact Oracle text and pumps +X/+X by the milled card mana value (and +0/+0 for land or empty library)', () => {
    const shrieker = mindshrieker();
    expect(renderOracleText(shrieker)).toBe(
      "Flying\n{2}: Target player mills a card. This creature gets +X/+X until end of turn, where X is the milled card's mana value.",
    );

    const fiveDrop = creature('Air Elemental', 4, 4, { cost: { generic: 3, U: 2 } });
    const start = scenario({
      active: 0,
      battlefield: [{ card: shrieker, controller: 0 }, ...lands(ISLAND, 6, 0)],
      libraries: [[ISLAND], [fiveDrop, PLAINS]],
    });

    const shriekerOid = oidOf(start.state, 'Mindshrieker');
    expect(powerOf(start.state, shriekerOid)).toBe(1);
    expect(toughnessOf(start.state, shriekerOid)).toBe(1);

    // First activation: mills Air Elemental (MV 5) -> Mindshrieker becomes 6/6.
    const first = passBoth(
      apply(start, {
        type: 'activateAbility',
        player: 0,
        oid: shriekerOid,
        abilityIndex: 0,
        targets: [{ kind: 'player', player: 1 }, null],
        sacrifices: [],
      }),
    );
    expect(powerOf(first.state, shriekerOid)).toBe(6);
    expect(toughnessOf(first.state, shriekerOid)).toBe(6);

    // Second activation: mills Plains (MV 0) -> stays 6/6.
    const second = passBoth(
      apply(first, {
        type: 'activateAbility',
        player: 0,
        oid: shriekerOid,
        abilityIndex: 0,
        targets: [{ kind: 'player', player: 1 }, null],
        sacrifices: [],
      }),
    );
    expect(powerOf(second.state, shriekerOid)).toBe(6);
    expect(toughnessOf(second.state, shriekerOid)).toBe(6);

    // Third activation: opponent library is empty -> mills nothing, +0/+0, stays 6/6.
    const third = passBoth(
      apply(second, {
        type: 'activateAbility',
        player: 0,
        oid: shriekerOid,
        abilityIndex: 0,
        targets: [{ kind: 'player', player: 1 }, null],
        sacrifices: [],
      }),
    );
    expect(powerOf(third.state, shriekerOid)).toBe(6);
    expect(toughnessOf(third.state, shriekerOid)).toBe(6);
  });
});

describe('wave10c: Phyrexian mana in activated ability costs (Immolating Souleater)', () => {
  it('offers both colored mana and 2-life payments when both are affordable, and enforces life legality', () => {
    const souleater = immolatingSouleater();
    expect(renderOracleText(souleater)).toBe(
      '{R/P}: This creature gets +1/+0 until end of turn. ({R/P} can be paid with either {R} or 2 life.)',
    );

    const withMountain = scenario({
      active: 0,
      life: [20, 20],
      battlefield: [{ card: souleater, controller: 0 }, { card: MOUNTAIN, controller: 0 }],
      libraries: [[MOUNTAIN], [PLAINS]],
    });

    const oid = oidOf(withMountain.state, 'Immolating Souleater');
    const activations = (pendingDecision(withMountain.state)?.options ?? []).filter(
      (a): a is Extract<Action, { type: 'activateAbility' }> => a.type === 'activateAbility' && a.oid === oid,
    );
    expect(activations).toHaveLength(2);
    expect(activations.some((a) => a.lifePaid === undefined)).toBe(true);
    expect(activations.some((a) => a.lifePaid?.length === 1 && a.lifePaid[0] === 'R')).toBe(true);

    // Pay with 2 life -> Mountain stays untapped, life becomes 18, power becomes 2.
    const paidLife = passBoth(
      apply(withMountain, {
        type: 'activateAbility',
        player: 0,
        oid,
        abilityIndex: 0,
        targets: [null],
        sacrifices: [],
        lifePaid: ['R'],
      }),
    );
    expect(playerOf(paidLife.state, 0).life).toBe(18);
    expect(powerOf(paidLife.state, oid)).toBe(2);
    expect(toughnessOf(paidLife.state, oid)).toBe(1);
    expect(lookupObject(paidLife.state.objects, oidOf(paidLife.state, 'Mountain'))?.tapped).toBe(false);

    // Pay with {R} -> Mountain taps, life stays 18, power becomes 3.
    const paidMana = passBoth(
      apply(paidLife, {
        type: 'activateAbility',
        player: 0,
        oid,
        abilityIndex: 0,
        targets: [null],
        sacrifices: [],
      }),
    );
    expect(playerOf(paidMana.state, 0).life).toBe(18);
    expect(powerOf(paidMana.state, oid)).toBe(3);
    expect(lookupObject(paidMana.state.objects, oidOf(paidMana.state, 'Mountain'))?.tapped).toBe(true);

    // With 1 life and no red mana: cannot pay 2 life -> refused.
    const lowLife = scenario({
      active: 0,
      life: [1, 20],
      battlefield: [{ card: souleater, controller: 0 }],
      libraries: [[MOUNTAIN], [PLAINS]],
    });
    const lowOid = oidOf(lowLife.state, 'Immolating Souleater');
    expect(
      (pendingDecision(lowLife.state)?.options ?? []).filter(
        (a) => a.type === 'activateAbility' && a.oid === lowOid,
      ),
    ).toHaveLength(0);
    expect(
      validateAction(lowLife.state, {
        type: 'activateAbility',
        player: 0,
        oid: lowOid,
        abilityIndex: 0,
        targets: [null],
        sacrifices: [],
        lifePaid: ['R'],
      }),
    ).toBe('you cannot pay that much life');
  });
});

describe('wave10c: Batterskull (Living weapon + Equipment self-bounce)', () => {
  it('renders exact Oracle text, enters with a 4/4 vigilance lifelink Germ, and self-bounces for {3}', () => {
    const skull = batterskull();
    expect(renderOracleText(skull)).toBe(
      "Living weapon (When this Equipment enters, create a 0/0 black Phyrexian Germ creature token, then attach this to it.)\nEquipped creature gets +4/+4 and has vigilance and lifelink.\n{3}: Return this Equipment to its owner's hand.\nEquip {5}",
    );

    const start = scenario({
      active: 0,
      battlefield: lands(PLAINS, 8, 0),
      hands: [[skull], []],
      libraries: [[PLAINS], [PLAINS]],
    });

    const resolved = passBoth(
      apply(start, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(start.state, 0, 'Batterskull'),
        targets: [],
      }),
    );
    const attached = passBoth(resolved);
    const skullOid = oidOf(attached.state, 'Batterskull');
    const germOid = oidOf(attached.state, 'Phyrexian Germ');
    expect(lookupObject(attached.state.objects, skullOid)?.attachedTo).toBe(germOid);
    expect(powerOf(attached.state, germOid)).toBe(4);
    expect(toughnessOf(attached.state, germOid)).toBe(4);
    const germChars = characteristicsOf(attached.state, germOid);
    expect(germChars.keywords).toContain('vigilance');
    expect(germChars.keywords).toContain('lifelink');

    // Activate {3}: Return this Equipment to its owner's hand -> Batterskull returns, 0/0 Germ dies to SBA.
    const bounced = passBoth(
      apply(attached, {
        type: 'activateAbility',
        player: 0,
        oid: skullOid,
        abilityIndex: 1,
        targets: [null],
        sacrifices: [],
      }),
    );
    expect(lookupObject(bounced.state.objects, skullOid)?.zone).toBe('hand');
    // CR 704.5f + CR 704.5d: the 0/0 Phyrexian Germ dies and ceases to exist off the battlefield.
    expect(lookupObject(bounced.state.objects, germOid)?.zone).not.toBe('battlefield');
  });
});

describe('wave10c: Sword of War and Peace (dual protection + combat damage hand-size trigger)', () => {
  it('renders exact Oracle text, grants +2/+2 and protection from red and white, and resolves hand-size trigger', () => {
    const sword = swordOfWarAndPeace();
    expect(renderOracleText(sword)).toBe(
      'Equipped creature gets +2/+2 and has protection from red and from white.\nWhenever equipped creature deals combat damage to a player, this Equipment deals damage to that player equal to the number of cards in their hand and you gain 1 life for each card in your hand.\nEquip {2}',
    );

    const bear = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });
    const whiteBlocker = creature('Savannah Lions', 2, 1, { cost: { W: 1 } });
    const start = scenario({
      active: 0,
      life: [20, 20],
      hands: [
        [PLAINS, PLAINS, PLAINS],
        [ISLAND, ISLAND, ISLAND, ISLAND],
      ],
      battlefield: [
        { card: bear, controller: 0 },
        { card: sword, controller: 0 },
        ...lands(PLAINS, 2, 0),
        { card: whiteBlocker, controller: 1 },
      ],
      libraries: [[PLAINS], [ISLAND]],
    });

    const bearOid = oidOf(start.state, 'Grizzly Bears');
    const swordOid = oidOf(start.state, 'Sword of War and Peace');
    const blockerOid = oidOf(start.state, 'Savannah Lions');

    const equipped = passBoth(
      apply(start, {
        type: 'activateAbility',
        player: 0,
        oid: swordOid,
        abilityIndex: 0,
        targets: [{ kind: 'permanent', oid: bearOid }],
        sacrifices: [],
      }),
    );
    expect(powerOf(equipped.state, bearOid)).toBe(4);
    expect(toughnessOf(equipped.state, bearOid)).toBe(4);
    const bearChars = characteristicsOf(equipped.state, bearOid);
    expect(bearChars.keywordAbilities).toContainEqual({
      kind: 'protection',
      quality: { kind: 'color', color: 'R' },
    });
    expect(bearChars.keywordAbilities).toContainEqual({
      kind: 'protection',
      quality: { kind: 'color', color: 'W' },
    });

    // Advance to combat and attack with equipped 4/4 Bear.
    const declareAtk = passBoth(passBoth(equipped));
    const attacked = apply(declareAtk, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: bearOid, defender: 1 }],
    });
    const declareBlk = passBoth(attacked);

    // White blocker cannot legally block because of protection from white.
    expect(
      validateAction(declareBlk.state, {
        type: 'declareBlockers',
        player: 1,
        blocks: [{ blocker: blockerOid, attacker: bearOid }],
      }),
    ).not.toBeNull();

    const noBlocks = apply(declareBlk, { type: 'declareBlockers', player: 1, blocks: [] });
    const combatDamage = passBoth(noBlocks);
    expect(playerOf(combatDamage.state, 1).life).toBe(16);
    expect(playerOf(combatDamage.state, 0).life).toBe(20);

    const afterTrigger = passBoth(combatDamage);
    expect(playerOf(afterTrigger.state, 1).life).toBe(12);
    expect(playerOf(afterTrigger.state, 0).life).toBe(23);
  });

  it('deals 0 damage when damaged player has an empty hand while still gaining life for controller hand', () => {
    const bear = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });
    const sword = swordOfWarAndPeace();
    const start = scenario({
      active: 0,
      life: [15, 20],
      hands: [[PLAINS, PLAINS], []],
      battlefield: [
        { card: bear, controller: 0 },
        { card: sword, controller: 0 },
        ...lands(PLAINS, 2, 0),
      ],
      libraries: [[PLAINS], [ISLAND]],
    });

    const bearOid = oidOf(start.state, 'Grizzly Bears');
    const swordOid = oidOf(start.state, 'Sword of War and Peace');
    const equipped = passBoth(
      apply(start, {
        type: 'activateAbility',
        player: 0,
        oid: swordOid,
        abilityIndex: 0,
        targets: [{ kind: 'permanent', oid: bearOid }],
        sacrifices: [],
      }),
    );
    const declareAtk = passBoth(passBoth(equipped));
    const attacked = apply(declareAtk, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: bearOid, defender: 1 }],
    });
    // Seat 1 has no creatures: pass through declareAttackers priority, declareBlockers priority, then resolve the Sword trigger.
    const afterDeclareBlockers = passBoth(attacked);
    const combatDamage = passBoth(afterDeclareBlockers);
    const afterTrigger = passBoth(combatDamage);

    expect(playerOf(afterTrigger.state, 1).life).toBe(16);
    expect(playerOf(afterTrigger.state, 0).life).toBe(17);
  });

  it('Felidar Guardian optional blink can be declined leaving the targeted permanent untouched', () => {
    const guardian = felidarGuardian();
    const start = scenario({
      active: 0,
      battlefield: lands(PLAINS, 4, 0),
      hands: [[guardian], []],
      libraries: [[PLAINS], [PLAINS]],
    });
    const entered = passBoth(
      apply(start, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(start.state, 0, 'Felidar Guardian'),
        targets: [],
      }),
    );
    const decision = pendingDecision(entered.state);
    const tappedPlains = (decision?.options ?? []).find(
      (a): a is Extract<Action, { type: 'chooseTriggerTargets' }> => a.type === 'chooseTriggerTargets',
    )!.targets[0]!;
    const plainsOid = tappedPlains.kind === 'permanent' ? tappedPlains.oid : '';
    const askOptional = passBoth(
      apply(entered, {
        type: 'chooseTriggerTargets',
        player: 0,
        oid: decision?.kind === 'triggerTargets' ? decision.oid : '',
        targets: [tappedPlains],
      }),
    );
    const opt = pendingDecision(askOptional.state);
    const declined = apply(askOptional, {
      type: 'answerOptionalTrigger',
      player: 0,
      oid: opt?.kind === 'optionalTrigger' ? opt.oid : '',
      accept: false,
    });
    expect(lookupObject(declined.state.objects, plainsOid)?.tapped).toBe(true);
  });

  it('Immolating Souleater allows paying 2 life at exactly 2 life (causing SBA loss)', () => {
    const start = scenario({
      active: 0,
      life: [2, 20],
      battlefield: [{ card: immolatingSouleater(), controller: 0 }],
      libraries: [[MOUNTAIN], [PLAINS]],
    });
    const oid = oidOf(start.state, 'Immolating Souleater');
    const paid = apply(start, {
      type: 'activateAbility',
      player: 0,
      oid,
      abilityIndex: 0,
      targets: [null],
      sacrifices: [],
      lifePaid: ['R'],
    });
    expect(playerOf(paid.state, 0).life).toBe(0);
    expect(paid.state.result?.winner).toBe(1);
  });
});
