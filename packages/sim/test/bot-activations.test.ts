/**
 * The bot has to want to pay for an activated ability.
 *
 * `bot-triggers.test.ts` made this argument for slice B and it is the same
 * argument one slice on: risk 3 of `docs/design/dsl-v1-ability-model.md` is a
 * balance gate that plays 10,035 seeded games, reports healthy win-rate bands,
 * and never once had a bot use the set's mechanic.
 *
 * For an activation the failure mode is quieter than it was for a trigger. A
 * trigger fires whether or not the bot understands it. An activation is an
 * enumerated action nothing is obliged to take, so a policy that scores it at
 * zero leaves the option sitting in `decision.options` every window of every
 * turn of every game and the mechanic is never played once. Nothing goes red:
 * the kernel is correct, the enumeration is correct, and the format is
 * unplayed.
 *
 * The assertions are `bot-statics`': not "the number is bigger" but "the action
 * the bot submits is the activation", taken from a real `pendingDecision` and
 * re-checked with `validateAction`.
 */
import { describe, expect, it } from 'vitest';
import type { AbilityInput, Card } from '@mtg/dsl';
import { parseCard } from '@mtg/dsl';
import type { Action, GameState, PlayerId } from '@mtg/kernel';
import { pendingDecision, scenario, validateAction, lookupObject } from '@mtg/kernel';
import { observeState } from '@mtg/kernel';
import type { GreedyBotConfig } from '@mtg/sim';
import {
  chooseActivation,
  decideGreedy,
  DEFAULT_GREEDY_CONFIG,
  greedyConfig,
  printedCardValue,
} from '@mtg/sim';
import { creature, MOUNTAIN, PLAINS } from './cards';

const config = DEFAULT_GREEDY_CONFIG;

/** `{1}, {T}: CARDNAME deals 1 damage to any target.` */
const PING: AbilityInput = {
  kind: 'activated',
  cost: { mana: { generic: 1 }, tapSelf: true },
  effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
};

/** `{4}: You gain 2 life.` The cheapest payload in the DSL behind four mana. */
const DEAR_LIFE: AbilityInput = {
  kind: 'activated',
  cost: { mana: { generic: 4 }, tapSelf: false },
  effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
};

let collector = 700;

function artifact(name: string, abilities: readonly AbilityInput[]): Card {
  collector += 1;
  return parseCard({
    kind: 'artifact',
    id: `tst-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: collector },
    manaCost: { generic: 2 },
    abilities: [...abilities],
  });
}

const BEACON = artifact('Ashen Beacon', [PING]);
const GILDED_FONT = artifact('Gilded Font', [DEAR_LIFE]);
const STRONGBOX = artifact("Sorcerer's Strongbox", [
  {
    kind: 'activated',
    cost: { mana: { generic: 2 }, tapSelf: true },
    effects: [
      {
        kind: 'flipCoin',
        winEffects: [
          { kind: 'sacrificeSelf', target: { kind: 'selfPermanent' } },
          { kind: 'drawCards', count: 3, target: { kind: 'noTarget' } },
        ],
      },
    ],
  },
]);
const JINXED_IDOL = artifact('Jinxed Idol', [
  {
    kind: 'triggered',
    condition: 'beginningOfYourUpkeep',
    effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'noTarget' } }],
  },
  {
    kind: 'activated',
    cost: { mana: {}, sacrificeMatching: { count: 1, filter: { cardTypes: ['creature'] } } },
    effects: [
      {
        kind: 'targetPlayerGainsControlOfSelfPermanent',
        target: { kind: 'targetOpponent' },
      },
    ],
  },
]);
const BRIGAND = creature('Brigand Scout', 1, 1, [], { generic: 1, R: 1 }, ['R']);
const GARGOYLE = parseCard({
  kind: 'creature',
  id: 'tst-gargoyle-sentinel',
  name: 'Gargoyle Sentinel',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 799 },
  manaCost: { generic: 3 },
  colors: [],
  artifact: true,
  subtypes: ['Gargoyle'],
  power: 3,
  toughness: 3,
  keywordAbilities: [{ kind: 'defender' }],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 3 } },
      effects: [
        {
          kind: 'grantKeywordUntilEndOfTurn',
          keyword: 'flying',
          removeKeywordAbility: 'defender',
          target: { kind: 'selfCreature' },
        },
      ],
    },
  ],
});

const CAPTIVATING_VAMPIRE = parseCard({
  kind: 'creature',
  id: 'm11-87-bot-probe',
  name: 'Captivating Vampire',
  rarity: 'rare',
  set: { code: 'M11', collectorNumber: 87 },
  manaCost: { generic: 1, B: 2 },
  colors: ['B'],
  subtypes: ['Vampire'],
  power: 2,
  toughness: 2,
  abilities: [
    {
      kind: 'static',
      scope: 'otherCreaturesYouControl',
      subtype: 'Vampire',
      modification: { kind: 'statBonus', power: 1, toughness: 1 },
    },
    {
      kind: 'activated',
      cost: { mana: {}, tapMatching: { count: 5, filter: { subtypes: ['Vampire'] } } },
      effects: [
        { kind: 'gainControl', target: { kind: 'targetCreature' } },
        { kind: 'addSubtype', subtype: 'Vampire', target: { kind: 'thatCreature' } },
      ],
    },
  ],
});

function vampire(name: string, power: number, toughness: number): Card {
  return parseCard({
    kind: 'creature',
    id: `tst-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: ++collector },
    manaCost: { generic: 5, B: 1 },
    colors: ['B'],
    subtypes: ['Vampire'],
    power,
    toughness,
  });
}

/** `{T}: You gain 2 life.` on a 2/2 for `1W`, so the body is the control. */
const TAP_FOR_LIFE: AbilityInput = {
  kind: 'activated',
  cost: { mana: {}, tapSelf: true },
  effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
};

function warden(name: string): Card {
  collector += 1;
  return parseCard({
    kind: 'creature',
    id: `tst-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: collector },
    manaCost: { generic: 1, W: 1 },
    colors: ['W'],
    power: 2,
    toughness: 2,
    abilities: [TAP_FOR_LIFE],
  });
}

const WARDEN = warden('Spring Warden');
const VANILLA = creature('Plain Body', 2, 2, [], { generic: 1, W: 1 }, ['W']);

/** The warden's body and payload behind a mana cost, so only the cost differs. */
function pricedWarden(name: string, generic: number): Card {
  collector += 1;
  return parseCard({
    kind: 'creature',
    id: `tst-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: collector },
    manaCost: { generic: 1, W: 1 },
    colors: ['W'],
    power: 2,
    toughness: 2,
    abilities: [
      {
        kind: 'activated',
        cost: { mana: { generic }, tapSelf: true },
        effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
      },
    ],
  });
}

const PRICED_WARDEN = pricedWarden('Toll Warden', 3);
const UNAFFORDABLE_WARDEN = pricedWarden('Vault Warden', 7);

/** The bot that reads a printed activation as text it cannot use. */
const BLIND = { ...config.cast, activationValue: 0, activationCostWeight: 0 };

function mountains(count: number): { card: Card; controller: PlayerId }[] {
  return Array.from({ length: count }, () => ({ card: MOUNTAIN, controller: 0 as PlayerId }));
}

function decide(state: GameState, profile: GreedyBotConfig = config): Action {
  const decision = pendingDecision(state, 512);
  if (decision === null) throw new Error('no decision pending');
  const action = decideGreedy(
    { state: observeState(state, 0, 'test/bot-activations.test.ts:237'), player: 0, decision },
    profile,
  );
  expect(validateAction(state, action)).toBeNull();
  return action;
}

function activationFor(state: GameState, profile: GreedyBotConfig): Action | null {
  const decision = pendingDecision(state, 512);
  if (decision === null) throw new Error('no decision pending');
  return chooseActivation(
    { state: observeState(state, 0, 'test/bot-activations.test.ts:245'), player: 0, decision },
    profile,
  );
}

describe('a permanent with a printed activated ability', () => {
  /**
   * The risk-3 assertion. An empty hand, two untapped Mountains and a beacon
   * that says something: a policy that cannot read the ability passes priority
   * here, and passes it in all 10,035 games.
   */
  it('is the action the bot submits when it has the mana and nothing better to do', () => {
    const start = scenario({
      seed: 'sim/activate/ping',
      battlefield: [...mountains(2), { card: BEACON, controller: 0 }, { card: BRIGAND, controller: 1 }],
      hands: [[], []],
    });
    const action = decide(start.state);
    expect(action.type).toBe('activateAbility');
    if (action.type !== 'activateAbility') return;
    expect(lookupObject(start.state.objects, action.oid)?.card.name).toBe('Ashen Beacon');
    expect(action.abilityIndex).toBe(0);
  });

  /**
   * The ability's targets go through `scoreEffectTargets`, which is the same
   * switch a spell's targets go through. A bot that took the first enumerated
   * tuple would point one damage at a player on 20 while a 1/1 it kills stands
   * on the other side of the board.
   */
  it('aims it at the target the shared target policy scores highest', () => {
    const start = scenario({
      seed: 'sim/activate/aim',
      battlefield: [...mountains(2), { card: BEACON, controller: 0 }, { card: BRIGAND, controller: 1 }],
      hands: [[], []],
    });
    const action = decide(start.state);
    if (action.type !== 'activateAbility') throw new Error(`expected an activation, got ${action.type}`);
    const target = action.targets[0];
    expect(target?.kind).toBe('permanent');
    if (target?.kind !== 'permanent') return;
    expect(lookupObject(start.state.objects, target.oid)?.card.name).toBe('Brigand Scout');
  });

  /**
   * Protection from a chosen color shares the keyword grant's scoring family
   * but carries no keyword, so the keyword arm threw on it and every seeded
   * game against a deck holding an Ordeal-cycle grant ended in an error.
   */
  it('scores a chosen-color protection grant onto its own creature', () => {
    const WARD = artifact('Warding Idol', [
      {
        kind: 'activated',
        cost: { mana: { generic: 1 } },
        effects: [
          { kind: 'grantProtectionFromChosenColorUntilEndOfTurn', target: { kind: 'targetCreature' } },
        ],
      },
    ]);
    const OWN = creature('Ward Sergeant', 2, 2, [], { generic: 1, W: 1 }, ['W']);
    const start = scenario({
      seed: 'sim/activate/protection',
      battlefield: [
        ...mountains(2),
        { card: WARD, controller: 0 },
        { card: OWN, controller: 0 },
        { card: BRIGAND, controller: 1 },
      ],
      hands: [[], []],
    });
    const action = decide(start.state, greedyConfig({ activate: { minimumValue: 0 } }));
    if (action.type !== 'activateAbility') return;
    const target = action.targets[0];
    if (target?.kind !== 'permanent') throw new Error('expected a permanent target');
    expect(lookupObject(start.state.objects, target.oid)?.card.name).toBe('Ward Sergeant');
  });

  /**
   * Chosen-keyword grants (`Butcher of the Horde`: "Choose vigilance, lifelink, or haste")
   * share the `grantKeyword` scoring family; without handling `grantChosenKeywordUntilEndOfTurn`
   * beside `grantProtectionFromChosenColorUntilEndOfTurn`, any game offering the activation threw.
   */
  it('scores a chosen-keyword grant on its source creature without throwing', () => {
    const CHOSEN_DEMON = parseCard({
      kind: 'creature',
      id: 'tst-chosen-keyword-demon',
      name: 'Ward Sergeant',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 799 },
      manaCost: { generic: 1, R: 1, W: 1, B: 1 },
      colors: ['R', 'W', 'B'],
      subtypes: ['Demon'],
      keywords: ['flying'],
      power: 5,
      toughness: 4,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: {}, sacrificeMatching: { count: 1, filter: { cardTypes: ['creature'] } } },
          effects: [
            {
              kind: 'grantChosenKeywordUntilEndOfTurn',
              keywords: ['vigilance', 'lifelink', 'haste'],
              target: { kind: 'selfCreature' },
            },
          ],
        },
        {
          kind: 'activated',
          cost: { mana: { generic: 1 } },
          effects: [
            {
              kind: 'grantChosenKeywordUntilEndOfTurn',
              keywords: ['vigilance', 'lifelink', 'haste'],
              target: { kind: 'selfCreature' },
            },
          ],
        },
      ],
    });
    const start = scenario({
      seed: 'sim/activate/chosen-keyword',
      battlefield: [...mountains(1), { card: CHOSEN_DEMON, controller: 0 }, { card: BRIGAND, controller: 0 }],
      hands: [[], []],
    });
    const action = activationFor(
      start.state,
      greedyConfig({ activate: { minimumValue: 0, manaValueWeight: 0 } }),
    );
    expect(action?.type).toBe('activateAbility');
    if (action?.type !== 'activateAbility') return;
    expect(action.abilityIndex).toBe(1);
  });

  /**
   * An activation whose X also sizes the graveyard exile and the -X/-X it prints. The enumeration
   * offers one action per X and per exiled set, and the target policy must price a pump whose
   * magnitude is the announced X (negated) without throwing, and aim it at the opposing creature.
   */
  it('prices an X-sized graveyard exile pump and aims it at an opposing creature', () => {
    const FIEND = parseCard({
      kind: 'creature',
      id: 'tst-graveyard-fiend',
      name: 'Graveyard Fiend',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 798 },
      manaCost: { generic: 3, B: 1 },
      colors: ['B'],
      subtypes: ['Demon'],
      power: 4,
      toughness: 5,
      abilities: [
        {
          kind: 'activated',
          cost: {
            mana: { hasX: true },
            tapSelf: true,
            exileFromGraveyard: { count: 'chosenX' },
          },
          effects: [
            {
              kind: 'pumpUntilEndOfTurn',
              power: { kind: 'chosenX', negative: true },
              toughness: { kind: 'chosenX', negative: true },
              target: { kind: 'targetCreature' },
            },
          ],
        },
      ],
    });
    const start = scenario({
      seed: 'sim/activate/graveyard-x',
      battlefield: [...mountains(3), { card: FIEND, controller: 0 }, { card: BRIGAND, controller: 1 }],
      hands: [[], []],
      graveyards: [[BRIGAND, GILDED_FONT, STRONGBOX], []],
    });
    const action = decide(start.state, greedyConfig({ activate: { minimumValue: 0 } }));
    if (action.type !== 'activateAbility') throw new Error(`the bot passed over the pump: ${action.type}`);
    expect(action.exiledFromGraveyard).toHaveLength(action.x ?? -1);
    const target = action.targets[0];
    if (target?.kind !== 'permanent') throw new Error('expected a permanent target');
    expect(lookupObject(start.state.objects, target.oid)?.card.name).toBe('Brigand Scout');
  });

  /**
   * `minimumValue` is a floor on value, and a floor nothing is measured against
   * is a number anybody may retune in any direction. Raised past what one
   * damage is worth, the same board produces the pass the unread ability
   * produced.
   */
  it('is left alone when its value does not clear the policy floor', () => {
    const start = scenario({
      seed: 'sim/activate/floor',
      battlefield: [...mountains(2), { card: BEACON, controller: 0 }, { card: BRIGAND, controller: 1 }],
      hands: [[], []],
    });
    const timid = greedyConfig({ activate: { minimumValue: 100 } });
    expect(activationFor(start.state, timid)).toBeNull();
    expect(decide(start.state, timid).type).toBe('passPriority');
  });

  it('values removing defender from its own source as part of a temporary keyword exchange', () => {
    const start = scenario({
      seed: 'sim/activate/defender-exchange',
      battlefield: [...mountains(3), { card: GARGOYLE, controller: 0 }],
      hands: [[], []],
    });
    const action = activationFor(start.state, config);
    expect(action?.type).toBe('activateAbility');
    if (action?.type !== 'activateAbility') return;
    expect(lookupObject(start.state.objects, action.oid)?.card.name).toBe('Gargoyle Sentinel');
  });

  /**
   * `manaValueWeight` is the other half of the same decision, and this is the
   * board where it decides alone: two life is worth 0.8 to the target policy
   * whatever it costs, so the only thing that can decline four mana for it is
   * the cost term.
   */
  it('declines a payload its mana cost outruns, and pays when the cost weight is zero', () => {
    const start = scenario({
      seed: 'sim/activate/cost',
      battlefield: [...mountains(5), { card: GILDED_FONT, controller: 0 }],
      hands: [[], []],
    });
    expect(activationFor(start.state, config)).toBeNull();
    expect(decide(start.state).type).toBe('passPriority');

    const spendthrift = greedyConfig({ activate: { manaValueWeight: 0 } });
    const action = decide(start.state, spendthrift);
    expect(action.type).toBe('activateAbility');
    if (action.type !== 'activateAbility') return;
    expect(lookupObject(start.state.objects, action.oid)?.card.name).toBe('Gilded Font');
  });

  it("values a fair random branch and activates Sorcerer's Strongbox", () => {
    const start = scenario({
      seed: 'sim/activate/strongbox',
      battlefield: [...mountains(2), { card: STRONGBOX, controller: 0 }],
      hands: [[], []],
    });

    const action = activationFor(start.state, config);
    expect(action?.type).toBe('activateAbility');
    if (action?.type !== 'activateAbility') return;
    expect(lookupObject(start.state.objects, action.oid)?.card.name).toBe("Sorcerer's Strongbox");
  });

  it('donates Jinxed Idol and pays with the least valuable creature', () => {
    const start = scenario({
      seed: 'sim/activate/jinxed-idol',
      battlefield: [
        { card: JINXED_IDOL, controller: 0 },
        { card: BRIGAND, controller: 0 },
        { card: GARGOYLE, controller: 0 },
      ],
      hands: [[], []],
    });

    const action = activationFor(start.state, config);
    expect(action?.type).toBe('activateAbility');
    if (action?.type !== 'activateAbility') return;
    expect(lookupObject(start.state.objects, action.oid)?.card.name).toBe('Jinxed Idol');
    expect(action.sacrifices.map((oid) => lookupObject(start.state.objects, oid)?.card.name)).toEqual([
      'Brigand Scout',
    ]);
  });

  it('does not tap five valuable Vampires before combat to steal a low-value creature', () => {
    const start = scenario({
      seed: 'sim/activate/captivating-tempo',
      battlefield: [
        { card: CAPTIVATING_VAMPIRE, controller: 0 },
        ...Array.from({ length: 4 }, (_, index) => ({
          card: vampire(`Highborn ${index + 1}`, 5, 5),
          controller: 0 as PlayerId,
        })),
        { card: BRIGAND, controller: 1 },
      ],
      hands: [[], []],
    });

    expect(decide(start.state).type).toBe('passPriority');
  });

  it('still taps a cheap Vampire cohort to steal a high-value creature', () => {
    const target = creature('Siege Giant', 6, 6);
    const start = scenario({
      seed: 'sim/activate/captivating-payoff',
      battlefield: [
        { card: CAPTIVATING_VAMPIRE, controller: 0 },
        ...Array.from({ length: 4 }, (_, index) => ({
          card: vampire(`Thrall ${index + 1}`, 1, 1),
          controller: 0 as PlayerId,
        })),
        { card: target, controller: 1 },
      ],
      hands: [[], []],
    });

    const action = decide(start.state);
    expect(action.type).toBe('activateAbility');
    if (action.type !== 'activateAbility') return;
    const chosen = action.targets[0];
    expect(chosen?.kind).toBe('permanent');
    if (chosen?.kind !== 'permanent') return;
    expect(lookupObject(start.state.objects, chosen.oid)?.card.name).toBe(target.name);
  });

  it('is not invented on a board that has none', () => {
    const start = scenario({
      seed: 'sim/activate/none',
      battlefield: [...mountains(2), { card: BRIGAND, controller: 1 }],
      hands: [[], []],
    });
    expect(activationFor(start.state, config)).toBeNull();
  });
});

/**
 * The card-in-hand half of the same risk. `printedCardValue` is what decides
 * which of two castable cards the bot spends its mana on, and it reads the
 * printed ability rather than the payload: a bot that valued an activation at
 * nothing would pick by whatever pool order happened to be there and put the
 * mechanic on the board by accident or not at all.
 */
describe('the same ability on a card in hand', () => {
  it('is worth more than the identical vanilla body', () => {
    expect(printedCardValue(config.cast, WARDEN)).toBeGreaterThan(printedCardValue(config.cast, VANILLA));
  });

  it('is worth exactly the vanilla body to a bot whose activation values are zero', () => {
    expect(printedCardValue(BLIND, WARDEN)).toBe(printedCardValue(BLIND, VANILLA));
  });

  /**
   * `activationCostWeight` was documented and read by nothing: collapsing the
   * arm to a flat `config.activationValue` left the whole suite green, so the
   * config field existed, was tuned, and changed no decision. These three cards
   * share a body and a payload and differ only in what activating costs.
   */
  it('is worth less the more the activation costs', () => {
    const free = printedCardValue(config.cast, WARDEN);
    const priced = printedCardValue(config.cast, PRICED_WARDEN);
    expect(priced).toBeLessThan(free);
    expect(free - priced).toBeCloseTo(config.cast.activationCostWeight * 3, 10);
  });

  it('floors at the vanilla body once the cost outruns the flat value', () => {
    // 7 mana at the default weight is a bigger discount than the whole flat
    // figure, and a printed ability must never make a card worth less than the
    // same card without it.
    expect(config.cast.activationValue - config.cast.activationCostWeight * 7).toBeLessThan(0);
    expect(printedCardValue(config.cast, UNAFFORDABLE_WARDEN)).toBe(printedCardValue(config.cast, VANILLA));
  });

  it('is the card the bot casts when it can afford only one of the two', () => {
    const start = scenario({
      seed: 'sim/activate/choice',
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
      ],
      hands: [[VANILLA, WARDEN], []],
    });
    const action = decide(start.state);
    expect(action.type).toBe('castSpell');
    if (action.type !== 'castSpell') return;
    expect(lookupObject(start.state.objects, action.oid)?.card.name).toBe('Spring Warden');
  });
});

describe('Gargoyle Sentinel activation guards', () => {
  const BIG_FLYER = creature('Sky Guardian', 4, 4, ['flying'], { generic: 3, W: 1 }, ['W']);
  const SMALL_FLYER = creature('Wind Drake', 2, 2, ['flying'], { generic: 2, U: 1 }, ['U']);
  const GROUND_BEATER = creature('Hill Giant', 4, 4, [], { generic: 3, R: 1 }, ['R']);

  it('does not activate in postcombatMain or end', () => {
    const start = scenario({
      seed: 'sim/activate/gargoyle-postcombat',
      battlefield: [...mountains(3), { card: GARGOYLE, controller: 0 }],
      hands: [[], []],
    });
    for (const step of ['postcombatMain', 'end'] as const) {
      const state: GameState = { ...start.state, turn: { ...start.state.turn, step } };
      expect(activationFor(state, config)).toBeNull();
    }
  });

  it('does not activate while summoningSick or tapped', () => {
    const sick = scenario({
      seed: 'sim/activate/gargoyle-sick',
      battlefield: [...mountains(3), { card: GARGOYLE, controller: 0, summoningSick: true }],
      hands: [[], []],
    });
    expect(activationFor(sick.state, config)).toBeNull();

    const tapped = scenario({
      seed: 'sim/activate/gargoyle-tapped',
      battlefield: [...mountains(3), { card: GARGOYLE, controller: 0, tapped: true }],
      hands: [[], []],
    });
    expect(activationFor(tapped.state, config)).toBeNull();
  });

  it('does not activate in precombatMain when opponent has a 4/4 flyer', () => {
    const start = scenario({
      seed: 'sim/activate/gargoyle-vs-big-flyer',
      battlefield: [...mountains(3), { card: GARGOYLE, controller: 0 }, { card: BIG_FLYER, controller: 1 }],
      hands: [[], []],
    });
    expect(activationFor(start.state, config)).toBeNull();
  });

  it('does not activate in precombatMain when opponent threatens lethal crackback', () => {
    const start = scenario({
      seed: 'sim/activate/gargoyle-lethal-crackback',
      life: [4, 20],
      battlefield: [
        ...mountains(3),
        { card: GARGOYLE, controller: 0 },
        { card: GROUND_BEATER, controller: 1 },
      ],
      hands: [[], []],
    });
    expect(activationFor(start.state, config)).toBeNull();
  });

  it('does not activate on opponent turn when no flyer is attacking', () => {
    const main = scenario({
      seed: 'sim/activate/gargoyle-opp-main',
      active: 1,
      step: 'precombatMain',
      battlefield: [
        ...mountains(3),
        { card: GARGOYLE, controller: 0 },
        { card: GROUND_BEATER, controller: 1 },
      ],
      hands: [[], []],
    });
    const state: GameState = {
      ...main.state,
      turn: { ...main.state.turn, priority: 0, passes: 1 },
    };
    expect(activationFor(state, config)).toBeNull();
  });

  it('activates on opponent turn during declareAttackers when an opposing 2/2 flyer attacks', () => {
    const start = scenario({
      seed: 'sim/activate/gargoyle-block-flyer',
      active: 1,
      step: 'declareAttackers',
      battlefield: [
        ...mountains(3),
        { card: GARGOYLE, controller: 0 },
        { card: SMALL_FLYER, controller: 1, tapped: true },
      ],
      hands: [[], []],
    });
    const flyerOid = start.state.battlefield.find(
      (oid) => lookupObject(start.state.objects, oid)?.card.name === 'Wind Drake',
    );
    if (flyerOid === undefined) throw new Error('expected Wind Drake on battlefield');
    const combatState: GameState = {
      ...start.state,
      turn: {
        ...start.state.turn,
        active: 1,
        step: 'declareAttackers',
        priority: 0,
        passes: 1,
      },
      combat: {
        attacks: [{ oid: flyerOid, defender: 0 }],
        blocks: [],
        firstStrikeDamageDone: false,
        regularDamageDone: false,
      },
    };
    const action = activationFor(combatState, config);
    expect(action?.type).toBe('activateAbility');
    if (action?.type !== 'activateAbility') return;
    expect(lookupObject(combatState.objects, action.oid)?.card.name).toBe('Gargoyle Sentinel');
  });
});
