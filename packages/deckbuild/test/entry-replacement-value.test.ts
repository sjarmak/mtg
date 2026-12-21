/**
 * Every arm of the entry-replacement union has a price, and each price is
 * arithmetic this file can restate from a weight that was already in
 * `config.ts` (`mtg-pr8a`).
 *
 * The defect was the third instance of `mtg-gloz`'s failure mode and the second
 * one found by measurement rather than by a bug report: `evaluateCard` read
 * `card.entryReplacement` nowhere, so a 2/2 for `{1}{G}` arriving with two
 * `+1/+1` counters — a 4/4 for two mana — and a plain 2/2 were one number to
 * `buildDeck`, and so was the same 2/2 arriving tapped. Eleven nonland cards in
 * the reduced M11 and M13 print one.
 *
 * The table below is keyed by the union's own discriminant, so an arm added to
 * `PermanentEntryReplacementSchema` or `LandEntryReplacementSchema` fails to
 * compile here until somebody says what it is worth. That is the half that does
 * not go stale; the numbers are the half that says the price is derived rather
 * than picked, and a retune of `tapPermanent` or of the stat weights moves both
 * sides of every expectation at once.
 */
import { describe, expect, it } from 'vitest';
import type { Card, CardInput, LandEntryReplacement, PermanentEntryReplacement } from '@mtg/dsl';
import { parseCard } from '@mtg/dsl';
import { DEFAULT_SCORE_WEIGHTS, EFFECT_PRICING, evaluateCard } from '@mtg/deckbuild';

const WEIGHTS = DEFAULT_SCORE_WEIGHTS;

/** The same stat arithmetic `evaluate.ts` prices a body with. */
function stats(power: number, toughness: number): number {
  return WEIGHTS.creaturePowerWeight * power + WEIGHTS.creatureToughnessWeight * toughness;
}

/** One tap, unscoped and with no held-tap rider: what arriving tapped costs. */
const ONE_TAP = EFFECT_PRICING.tapPermanent.base + EFFECT_PRICING.tapPermanent.perUnit;

let minted = 0;
function build(over: Record<string, unknown>): Card {
  minted += 1;
  return parseCard({
    id: `ent-${minted}`,
    name: `Entrant ${minted}`,
    rarity: 'common',
    set: { code: 'ENT', collectorNumber: minted },
    ...over,
  } as CardInput);
}

const BEAR = { kind: 'creature', manaCost: { generic: 1, G: 1 }, colors: ['G'], power: 2, toughness: 2 };
const ROCK = { kind: 'artifact', manaCost: { generic: 2 }, colors: [] };
const TAPPER = {
  ...ROCK,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: {}, tapSelf: true },
      effects: [{ kind: 'addMana', produces: ['G'], amount: 1 }],
    },
  ],
};
const FOREST = { kind: 'land', colors: [], producesMana: ['G'] };

type EntryReplacementKind = (LandEntryReplacement | PermanentEntryReplacement)['kind'];

interface Case {
  /** What the card is, without the clause. */
  readonly host: Record<string, unknown>;
  /** Optional paired rules fields required for the clause to validate (must score 0 alone). */
  readonly withExtra?: Record<string, unknown>;
  readonly clause: LandEntryReplacement | PermanentEntryReplacement;
  /** The whole of the delta, restated from weights rather than copied from a run. */
  readonly worth: number;
  readonly why: string;
}

/** Every arm, and at least one card per arm. Total by construction. */
const CASES: Record<EntryReplacementKind, readonly Case[]> = {
  chooseCardName: [
    {
      host: ROCK,
      withExtra: {
        abilities: [{ kind: 'staticActivationRule', rule: 'chosenNameNonManaAbilitiesCantActivate' }],
      },
      clause: { kind: 'chooseCardName', nonland: true },
      worth: 0,
      why: 'Naming a card has no intrinsic board value apart from the static activation rule paired with it.',
    },
  ],
  chooseCardType: [
    {
      host: BEAR,
      clause: { kind: 'chooseCardType' },
      worth: 0,
      why: 'Choosing a card type on entry has no standalone board value without the static rule paired with it.',
    },
  ],
  becomesDayIfNeither: [
    {
      host: ROCK,
      clause: { kind: 'becomesDayIfNeither' },
      worth: 0,
      why: 'Day/night state on entry adds no direct board value.',
    },
  ],
  chooseColor: [
    {
      host: ROCK,
      clause: { kind: 'chooseColor' },
      worth: 0,
      why: 'Color choice entry replacement has zero standalone pricing.',
    },
  ],
  revealOpponentHandChooseNonlandName: [
    {
      host: BEAR,
      withExtra: {
        abilities: [
          { kind: 'staticPlayerRule', rule: 'opponentsCantCastChosenName', players: 'eachOpponent' },
        ],
      },
      clause: { kind: 'revealOpponentHandChooseNonlandName' },
      worth: 0,
      why: 'Revealing hand to name a card has no standalone board value apart from the static player rule paired with it.',
    },
  ],
  sacrificeTwoUntappedLandsOrGraveyard: [
    {
      host: FOREST,
      clause: { kind: 'sacrificeTwoUntappedLandsOrGraveyard' },
      worth: 0,
      why: 'Land entry costs belong to the mana base; this evaluator assigns every land zero rather than pricing its sacrifice payment as a spell effect.',
    },
  ],
  chooseCreatureType: [
    {
      host: BEAR,
      clause: { kind: 'chooseCreatureType' },
      worth: 0,
      why: 'Choosing a creature type on entry has no standalone value without the static ability that reads it.',
    },
    {
      host: FOREST,
      clause: { kind: 'chooseCreatureType' },
      worth: 0,
      why: 'A creature-type choice for a land mana restriction; lands score zero in this evaluator and the mana base handles land selection.',
    },
  ],
  exileAnyNumberFromGraveyard: [
    {
      host: BEAR,
      clause: { kind: 'exileAnyNumberFromGraveyard', filter: { cardTypes: ['creature'] } },
      worth: 0,
      why: 'Exiling graveyard cards on entry has no standalone value without the linked characteristic ability that reads it.',
    },
  ],
  payLifeOrEntersTapped: [
    {
      host: FOREST,
      clause: { kind: 'payLifeOrEntersTapped', life: 2 },
      worth: 0,
      why: 'A land can pay the life and arrive untapped; land bodies are priced by the mana base rather than this evaluator.',
    },
  ],
  entersTappedUnlessRevealFromHand: [
    {
      host: FOREST,
      clause: { kind: 'entersTappedUnlessRevealFromHand', subtype: 'Faerie' },
      worth: 0,
      why: 'Conditional untapped land entry belongs to the mana base; this evaluator assigns every land zero.',
    },
  ],
  chooseBasicLandTypeAndPayLifeOrEntersTapped: [
    {
      host: FOREST,
      clause: { kind: 'chooseBasicLandTypeAndPayLifeOrEntersTapped', payLife: 2 },
      worth: 0,
      why: 'Land entry belongs to the mana base; this evaluator assigns every land zero.',
    },
  ],
  entersTappedUnlessAndChooseBasicLandType: [
    {
      host: FOREST,
      clause: { kind: 'entersTappedUnlessAndChooseBasicLandType', maxOtherLands: 2 },
      worth: 0,
      why: 'Land entry belongs to the mana base; this evaluator assigns every land zero.',
    },
  ],
  chooseSubtypeFromList: [
    {
      host: FOREST,
      clause: { kind: 'chooseSubtypeFromList', subtypes: ['Elf', 'Goblin'] },
      worth: 0,
      why: 'Land entry belongs to the mana base; this evaluator assigns every land zero.',
    },
  ],
  entersTappedAsCopyOfLand: [
    {
      host: FOREST,
      clause: { kind: 'entersTappedAsCopyOfLand', fromZone: 'battlefield' },
      worth: 0,
      why: 'Land entry belongs to the mana base; this evaluator assigns every land zero.',
    },
  ],
  entersTapped: [
    {
      host: BEAR,
      clause: { kind: 'entersTapped' },
      worth: -ONE_TAP,
      why: 'A tapped creature cannot block, and blocking is the half of its first turn summoning sickness left it.',
    },
    {
      host: TAPPER,
      clause: { kind: 'entersTapped' },
      worth: -ONE_TAP,
      why: 'A mana rock that arrives tapped loses the activation it arrived for.',
    },
    {
      host: ROCK,
      clause: { kind: 'entersTapped' },
      worth: 0,
      why: 'An artifact that never taps for anything loses nothing by arriving tapped, and charging it would price a word rather than what the word does.',
    },
  ],
  entersTappedDoesNotUntap: [
    {
      host: BEAR,
      clause: { kind: 'entersTappedDoesNotUntap' },
      worth: -ONE_TAP,
      why: 'Priced as the arrival tap alone; the standing hold is not charged, and a sweep should replace that estimate.',
    },
  ],
  entersWithCounters: [
    {
      host: BEAR,
      clause: { kind: 'entersWithCounters', counter: 'plusOnePlusOne', count: 2 },
      worth: stats(2, 2),
      why: 'The body it actually has. A 2/2 that arrives with two +1/+1 counters is a 4/4 for two mana.',
    },
    {
      host: BEAR,
      clause: { kind: 'entersWithCounters', counter: 'minusOneMinusOne', count: 1 },
      worth: stats(-1, -1),
      why: 'These counters land on this card, so a shrink is a smaller body — not `putCounters`’s shrink arm, which reads a shrink aimed at an opponent.',
    },
  ],
  putCounterOnControlledPermanent: [
    {
      host: BEAR,
      clause: {
        kind: 'putCounterOnControlledPermanent',
        permanentType: 'creature',
        counter: 'plusOnePlusOne',
        count: 2,
      },
      worth: 2 * stats(1, 1),
      why: 'The same counters on another body, at the same per-counter arithmetic `EFFECT_PRICING.putCounters` charges.',
    },
    {
      host: BEAR,
      clause: {
        kind: 'putCounterOnControlledPermanent',
        permanentType: 'land',
        counter: 'plusOnePlusOne',
        count: 3,
      },
      worth: 0,
      why: 'A land has no body to grow, which is `config.ts`’s own sentence about a permanent with no body at all.',
    },
  ],
  entersAsCharacteristicChoice: [
    {
      host: { ...BEAR, power: 1, toughness: 1 },
      clause: {
        kind: 'entersAsCharacteristicChoice',
        modes: [
          { power: 3, toughness: 3 },
          { power: 1, toughness: 6 },
        ],
      },
      worth: Math.max(stats(3, 3), stats(1, 6)) - stats(1, 1),
      why: 'The mode is chosen as the permanent enters, after its controller has seen the board, so it is worth the best of them.',
    },
  ],
  entersAsCopyOfCreature: [
    {
      host: BEAR,
      clause: { kind: 'entersAsCopyOfCreature' },
      worth: 0,
      why: 'Nothing with no deck in hand, and the deck is what answers it (mtg-8w1r): clone-body.test.ts prices the same clause against one.',
    },
  ],
  choosePlayer: [
    {
      host: BEAR,
      clause: { kind: 'choosePlayer' },
      worth: 0,
      why: 'A decision: in a two-player game the choice is the opponent, and the clause rides on other text priced where it is printed.',
    },
  ],
  entersTappedUnless: [
    {
      host: FOREST,
      clause: {
        kind: 'entersTappedUnless',
        condition: {
          kind: 'countComparison',
          count: {
            kind: 'filteredCount',
            zone: 'battlefield',
            whose: 'you',
            filter: { cardTypes: ['land'] },
            excludeSource: true,
          },
          comparison: 'LE',
          threshold: 2,
        },
      },
      worth: 0,
      why: 'The mana base ranks the tempo cost; the land has no body to value.',
    },
  ],
  entersTappedUnlessControlsLandSubtype: [
    {
      host: FOREST,
      clause: { kind: 'entersTappedUnlessControlsLandSubtype', landTypes: ['Forest'] },
      worth: 0,
      why: 'Only a land prints it, and every land scores zero because which lands a deck plays is `mana-base.ts`’s decision (mtg-h6ut).',
    },
  ],
  entersTappedUnlessCondition: [
    {
      host: FOREST,
      clause: {
        kind: 'entersTappedUnlessCondition',
        condition: { kind: 'opponentsAtLeast', count: 2 },
      },
      worth: 0,
      why: 'The mana base ranks the tempo cost; the land has no body to value.',
    },
  ],
  entersTappedChooseColor: [
    {
      host: FOREST,
      clause: {
        kind: 'entersTappedChooseColor',
        exceptColor: 'U',
      },
      worth: 0,
      why: 'The mana base ranks the tempo cost; the land has no body to value.',
    },
  ],
  chooseBasicLandType: [
    {
      host: BEAR,
      clause: { kind: 'chooseBasicLandType' },
      worth: 0,
      why: 'A choice made on entry whose payoff lives on the static land-type ability it feeds.',
    },
  ],
  chooseAnotherCreatureYouControl: [
    {
      host: BEAR,
      clause: { kind: 'chooseAnotherCreatureYouControl' },
      worth: 0,
      why: 'Choosing another creature on entry has no standalone body value outside the ability that reads it.',
    },
  ],
  entersWithCountersEqualToGreatestOtherCreaturePower: [
    {
      host: BEAR,
      clause: { kind: 'entersWithCountersEqualToGreatestOtherCreaturePower', counter: 'plusOnePlusOne' },
      worth: 0,
      why: 'Board-dependent counter scaling has no fixed printed count to add at deck-evaluation time.',
    },
  ],
  removeAllCountersFromAllPermanentsAndEnterWithPlusOnePlusOne: [
    {
      host: BEAR,
      clause: { kind: 'removeAllCountersFromAllPermanentsAndEnterWithPlusOnePlusOne' },
      worth: 0,
      why: 'Board-dependent counter absorption has no fixed printed count to add at deck-evaluation time.',
    },
  ],
  riot: [
    {
      host: BEAR,
      clause: { kind: 'riot' },
      worth: 0,
      why: 'Riot choice between +1/+1 counter and haste is resolved dynamically at entry time.',
    },
  ],
  moltenSentryFlip: [
    {
      host: BEAR,
      clause: { kind: 'moltenSentryFlip' },
      worth: 0,
      why: 'Molten Sentry coin flip between 5/2 haste and 2/5 defender resolves dynamically on entry.',
    },
  ],
  eachPlayerChoosesWarOrPeace: [
    {
      host: BEAR,
      clause: { kind: 'eachPlayerChoosesWarOrPeace' },
      worth: 0,
      why: 'Archangel of Strife war-or-peace choice resolves dynamically on entry.',
    },
  ],
};

const score = (card: Card): number => evaluateCard(card, WEIGHTS).score;

describe('what replacing your own entry is worth', () => {
  for (const [kind, cases] of Object.entries(CASES)) {
    it(`${kind}: has at least one card that prints it`, () => {
      expect(cases.length).toBeGreaterThan(0);
    });

    for (const [index, probe] of cases.entries()) {
      it(`${kind}[${index}]: ${probe.why}`, () => {
        const withClause = build({ ...probe.host, ...probe.withExtra, entryReplacement: probe.clause });
        const without = build(probe.host);
        expect(score(withClause) - score(without)).toBeCloseTo(probe.worth, 10);
      });
    }
  }

  it('charges a body that arrives bigger what a body that size costs', () => {
    const grown = build({
      ...BEAR,
      entryReplacement: { kind: 'entersWithCounters', counter: 'plusOnePlusOne', count: 2 },
    });
    const printed = build({ ...BEAR, power: 4, toughness: 4 });
    // Not the same score — the printed 4/4 pays no more mana for being one, and
    // the counters do not move `keywordAbilities`' body share — but the same
    // number for the two points of power and two of toughness, which is the
    // claim that stops one rules text from having two prices.
    expect(score(grown) - score(build(BEAR))).toBeCloseTo(score(printed) - score(build(BEAR)), 10);
  });

  it('never lets a land score anything, whatever it replaces its entry with', () => {
    for (const clause of [
      { kind: 'entersTapped' } as const,
      { kind: 'entersTappedUnlessControlsLandSubtype', landTypes: ['Forest'] } as const,
      { kind: 'entersWithCounters', counter: 'plusOnePlusOne', count: 2 } as const,
    ]) {
      expect(score(build({ ...FOREST, entryReplacement: clause }))).toBe(0);
    }
  });
});
