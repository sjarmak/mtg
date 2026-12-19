/**
 * Pareto 28B — General, CR-faithful activated ability & impulse-draw primitives:
 * - CR 701.43 Adapt N (Pteramander, Knighted Myr, Benthic Biomancer, Zegana, Growth-Chamber Guardian, etc.)
 * - CR 613 Indefinite self-upgrade (Warden of the First Tree, Figure of Destiny, Figure of Fable)
 * - CR 613.4c Dual-option self pump (+1/-1 or -1/+1: Brightling, Endling, Shorecrasher Elemental)
 * - CR 613.1d Chosen creature type until EOT (Mistform Stalker/Seaswift/Shrieker/Dreamer/Wall/Mutant, Imagecrafter)
 * - CR 613.1e Chosen color or colorless until EOT (Rainbow Crow, Caldera Kavu, Spiritmonger, Raging Spirit, Ancient Kavu)
 * - CR 305.7 Each controlled land becomes chosen basic land type until EOT (Terraformer)
 * - CR 701.18 Look at top card(s) of library, optionally mill (Deceiver cycle, Lurking Informant)
 * - CR 605 Mana Batteries & sacrificed-artifact MV mana (Mana Battery cycle, Priest of Yawgmoth)
 * - CR 509.1b Keyword-gated / defender-gated unblockability (Gingerbrute, Resilient Roadrunner, Sabertooth Alley Cat)
 * - CR 613.1d/7b Animate noncreature artifact until EOT (Alloy Animist, Sydri)
 * - CR 702.26 Phase out self (Rainbow Efreet, Teferi's Honor Guard, Mist Dragon)
 * - CR 406/701.16 Activated library/draw/life/damage/equipment effects (Scrib Nibblers, Fa'adiyah Seer, Sindbad,
 *   Heartless Hidetsugu, Tezzeret's Simulacrum, Temur Sabertooth, Balan, Nin)
 */
import { z } from 'zod';
import { CounterKindSchema } from '../counters';
import { TargetSpecSchema } from '../targets';
import { capitalize, numberWord } from '../text-util';
import { ColorSchema, GrantableKeywordSchema, KEYWORD_PRINT_NAMES, SUBTYPE_PATTERN } from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

function formatSigned(n: number): string {
  return n >= 0 ? `+${String(n)}` : String(n);
}

function formatPtDelta(power: number, toughness: number): string {
  return `${formatSigned(power)}/${formatSigned(toughness)}`;
}

function renderKeywordList(keywords: readonly z.infer<typeof GrantableKeywordSchema>[]): string {
  const names = keywords.map((k) =>
    k in KEYWORD_PRINT_NAMES ? KEYWORD_PRINT_NAMES[k as keyof typeof KEYWORD_PRINT_NAMES] : k,
  );
  if (names.length === 1) return names[0]!;
  if (names.length === 2) return `${names[0]!} and ${names[1]!}`;
  return `${names.slice(0, -1).join(', ')}, and ${names.at(-1)!}`;
}

export const pareto28bActivatedImpulseFamily = [
  defineEffectKind({
    /** CR 701.43a: Adapt N — if this creature has no +1/+1 counters on it, put N +1/+1 counters on it. */
    schema: z.strictObject({
      kind: z.literal('adaptSelf'),
      count: z.int().min(1).max(10),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) => {
      const counterPhrase =
        effect.count === 1 ? 'a +1/+1 counter' : `${numberWord(effect.count)} +1/+1 counters`;
      const reminder =
        effect.printedReminder === true
          ? ` (If this creature has no +1/+1 counters on it, put ${counterPhrase} on it.)`
          : '';
      return `Adapt ${String(effect.count)}.${reminder}`;
    },
    rules: {
      generatableTargets: [],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /**
     * CR 613 indefinite self-upgrade (whileSubjectRemains): Warden of the First Tree,
     * Figure of Destiny, Figure of Fable.
     */
    schema: z.strictObject({
      kind: z.literal('upgradeSelfCharacteristics'),
      ifSelfHasSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(4).optional(),
      basePower: z.int().min(0).max(20).optional(),
      baseToughness: z.int().min(0).max(20).optional(),
      keywords: z.array(GrantableKeywordSchema).min(1).max(3).optional(),
      protectionFromEachOpponent: z.literal(true).optional(),
      putPlusOneCounters: z.int().min(1).max(10).optional(),
    }),
    render: (effect) => {
      const lead =
        effect.ifSelfHasSubtype !== undefined
          ? `If this creature is ${/^[AEIOU]/u.test(effect.ifSelfHasSubtype) ? 'an' : 'a'} ${effect.ifSelfHasSubtype}, `
          : '';
      if (effect.putPlusOneCounters !== undefined && effect.subtypes === undefined) {
        const c =
          effect.putPlusOneCounters === 1
            ? 'a +1/+1 counter'
            : `${numberWord(effect.putPlusOneCounters)} +1/+1 counters`;
        return `${lead}put ${c} on it.`;
      }
      const subject = effect.ifSelfHasSubtype !== undefined ? 'it' : 'This creature';
      const subtypeStr = (effect.subtypes ?? []).join(' ');
      const article = /^[AEIOU]/u.test(subtypeStr) ? 'an' : 'a';
      const traits: string[] = [];
      if (effect.basePower !== undefined && effect.baseToughness !== undefined) {
        traits.push(`base power and toughness ${String(effect.basePower)}/${String(effect.baseToughness)}`);
      }
      if (effect.keywords !== undefined && effect.keywords.length > 0) {
        if (traits.length > 0) {
          for (const k of effect.keywords) {
            traits.push(
              k in KEYWORD_PRINT_NAMES ? KEYWORD_PRINT_NAMES[k as keyof typeof KEYWORD_PRINT_NAMES] : k,
            );
          }
        } else {
          traits.push(renderKeywordList(effect.keywords));
        }
      }
      if (effect.protectionFromEachOpponent === true) {
        traits.push('protection from each of your opponents');
      }
      let withClause = '';
      if (traits.length === 1) {
        withClause = ` with ${traits[0]!}`;
      } else if (traits.length === 2) {
        withClause = ` with ${traits[0]!} and ${traits[1]!}`;
      } else if (traits.length > 2) {
        withClause = ` with ${traits.slice(0, -1).join(', ')}, and ${traits.at(-1)!}`;
      }
      return `${lead}${subject} becomes ${article} ${subtypeStr}${withClause}.`;
    },
    rules: {
      generatableTargets: [],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** CR 613.4c: "This creature gets +1/-1 or -1/+1 until end of turn." (Brightling, Endling, Shorecrasher Elemental). */
    schema: z.strictObject({
      kind: z.literal('pumpSelfEitherWayUntilEndOfTurn'),
      powerA: z.int().min(-10).max(10),
      toughnessA: z.int().min(-10).max(10),
      powerB: z.int().min(-10).max(10),
      toughnessB: z.int().min(-10).max(10),
    }),
    render: (effect) =>
      `This creature gets ${formatPtDelta(effect.powerA, effect.toughnessA)} or ${formatPtDelta(effect.powerB, effect.toughnessB)} until end of turn.`,
    rules: {
      generatableTargets: [],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** CR 613.1d: target creature (or self) becomes the creature type of your choice until end of turn (Mistform cycle, Imagecrafter). */
    schema: z.strictObject({
      kind: z.literal('becomeChosenCreatureTypeUntilEndOfTurn'),
      target: TargetSpecSchema,
      excludeWall: z.literal(true).optional(),
    }),
    render: (effect, ctx) =>
      effect.excludeWall === true
        ? `Choose a creature type other than Wall. ${capitalize(ctx.who(effect.target))} becomes that type until end of turn.`
        : `${capitalize(ctx.who(effect.target))} becomes the creature type of your choice until end of turn.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['selfCreature', 'targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** CR 613.1e: target becomes the color of your choice or colorless until end of turn (Rainbow Crow, Spiritmonger, Raging Spirit). */
    schema: z.strictObject({
      kind: z.literal('becomeColorOrColorlessUntilEndOfTurn'),
      target: TargetSpecSchema,
      mode: z.enum(['chosenColor', 'colorless']),
    }),
    render: (effect, ctx) =>
      effect.mode === 'colorless'
        ? `${capitalize(ctx.who(effect.target))} becomes colorless until end of turn.`
        : `${capitalize(ctx.who(effect.target))} becomes the color of your choice until end of turn.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['selfCreature', 'targetPermanent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** CR 305.7: choose a basic land type; each land you control becomes that type until end of turn (Terraformer). */
    schema: z.strictObject({
      kind: z.literal('eachControlledLandBecomesChosenBasicTypeUntilEndOfTurn'),
    }),
    render: () => 'Choose a basic land type. Each land you control becomes that type until end of turn.',
    rules: {
      generatableTargets: [],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** CR 701.18: look at the top card(s) of your or target player's library, optionally milling it (Deceiver cycle, Lurking Informant). */
    schema: z.strictObject({
      kind: z.literal('lookAtTopCardsOfLibrary'),
      count: z.int().min(1).max(4),
      target: TargetSpecSchema,
      mayPutIntoGraveyard: z.literal(true).optional(),
    }),
    render: (effect, ctx) => {
      const cards = effect.count === 1 ? 'card' : `${numberWord(effect.count)} cards`;
      const targeted = effect.target.kind !== 'noTarget';
      const owner = targeted ? `${ctx.who(effect.target)}'s` : 'your';
      const mill =
        effect.mayPutIntoGraveyard === true
          ? ` You may put that card into ${targeted ? "that player's" : 'your'} graveyard.`
          : '';
      return `Look at the top ${cards} of ${owner} library.${mill}`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['noTarget', 'targetPlayer'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** CR 605: add {C}, then add an additional {C} for each counter removed to pay this ability's cost (Mana Battery cycle). */
    schema: z.strictObject({
      kind: z.literal('addManaBasePlusRemovedCounters'),
      color: ColorSchema,
      counter: CounterKindSchema,
    }),
    render: (effect) =>
      `Add {${effect.color}}, then add an additional {${effect.color}} for each ${effect.counter} counter removed this way.`,
    rules: {
      generatableTargets: [],
      checkParams: noParams,
    },
    listings: { mana: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'mana' },
  }),

  defineEffectKind({
    /** CR 605: add an amount of {C} equal to the sacrificed artifact's mana value (Priest of Yawgmoth, Red Priest of Yawgmoth). */
    schema: z.strictObject({
      kind: z.literal('addManaEqualSacrificedArtifactMv'),
      color: ColorSchema,
    }),
    render: (effect) => `Add an amount of {${effect.color}} equal to the sacrificed artifact's mana value.`,
    rules: {
      generatableTargets: [],
      checkParams: noParams,
    },
    listings: { mana: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'mana' },
  }),

  defineEffectKind({
    /** CR 509.1b: unblockable this turn except by creatures with a keyword (Gingerbrute, Resilient Roadrunner) or with defender (Sabertooth Alley Cat). */
    schema: z.strictObject({
      kind: z.literal('cantBeBlockedExceptByTraitThisTurn'),
      target: TargetSpecSchema,
      trait: z.enum(['haste', 'defender']),
    }),
    render: (effect, ctx) =>
      effect.trait === 'defender'
        ? `Creatures without defender can't block ${ctx.who(effect.target)} this turn.`
        : `${capitalize(ctx.who(effect.target))} can't be blocked this turn except by creatures with ${effect.trait}.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['selfCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** CR 613.1d / 613.4b: animate target noncreature artifact until end of turn (Alloy Animist, Sydri). */
    schema: z.strictObject({
      kind: z.literal('animateNoncreatureArtifactUntilEndOfTurn'),
      target: TargetSpecSchema,
      power: z.union([z.int().min(0).max(20), z.literal('manaValue')]),
      toughness: z.union([z.int().min(0).max(20), z.literal('manaValue')]),
    }),
    render: (effect, ctx) =>
      effect.power === 'manaValue'
        ? `${capitalize(ctx.who(effect.target))} becomes an artifact creature with power and toughness each equal to its mana value until end of turn.`
        : `Until end of turn, ${ctx.who(effect.target)} becomes a ${String(effect.power)}/${String(effect.toughness)} artifact creature.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent', 'targetArtifactYouControl'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'pump' },
  }),

  defineEffectKind({
    /** CR 701.16: draw a card and reveal it; if it isn't a land card, discard it (Fa'adiyah Seer, Sindbad). */
    schema: z.strictObject({
      kind: z.literal('drawCardRevealDiscardUnlessLand'),
    }),
    render: () => "Draw a card and reveal it. If it isn't a land card, discard it.",
    rules: {
      generatableTargets: [],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** CR 702.26: this creature phases out (Rainbow Efreet, Teferi's Honor Guard, Mist Dragon). */
    schema: z.strictObject({
      kind: z.literal('phaseOutSelf'),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) =>
      effect.printedReminder === true
        ? "This creature phases out. (While it's phased out, it's treated as though it doesn't exist. It phases in before you untap during your next untap step.)"
        : 'This creature phases out.',
    rules: {
      generatableTargets: [],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** CR 406: exile the top card of target player's library; if it's a land card, gain N life (Scrib Nibblers). */
    schema: z.strictObject({
      kind: z.literal('exileTopOfTargetLibraryGainLifeIfLand'),
      target: TargetSpecSchema,
      life: z.int().min(1).max(10),
    }),
    render: (effect, ctx) =>
      `Exile the top card of ${ctx.who(effect.target)}'s library. If it's a land card, you gain ${String(effect.life)} life.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** CR 120.3: source deals damage to each player equal to half that player's life total, rounded down (Heartless Hidetsugu). */
    schema: z.strictObject({
      kind: z.literal('dealDamageHalfLifeRoundedDownEachPlayer'),
    }),
    render: (_effect, ctx) =>
      `${ctx.cardName} deals damage to each player equal to half that player's life total, rounded down.`,
    rules: {
      generatableTargets: [],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Target opponent loses N life, or M life instead if you control a named planeswalker subtype (Tezzeret's Simulacrum). */
    schema: z.strictObject({
      kind: z.literal('opponentLosesLifeOrMoreIfPlaneswalker'),
      target: TargetSpecSchema,
      baseAmount: z.int().min(1).max(10),
      bonusAmount: z.int().min(1).max(10),
      planeswalkerSubtype: z.string().regex(SUBTYPE_PATTERN),
    }),
    render: (effect, ctx) =>
      `${capitalize(ctx.who(effect.target))} loses ${String(effect.baseAmount)} life. If you control a ${effect.planeswalkerSubtype} planeswalker, that player loses ${String(effect.bonusAmount)} life instead.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetOpponent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),

  defineEffectKind({
    /** CR 603.12: you may return another creature you control to its owner's hand; if you do, this creature gains indestructible until EOT (Temur Sabertooth). */
    schema: z.strictObject({
      kind: z.literal('mayReturnAnotherCreatureGrantIndestructible'),
    }),
    render: () =>
      "You may return another creature you control to its owner's hand. If you do, this creature gains indestructible until end of turn.",
    rules: {
      generatableTargets: [],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** CR 701.3: attach all Equipment you control to this creature (Balan, Wandering Knight). */
    schema: z.strictObject({
      kind: z.literal('attachAllControlledEquipmentToSelf'),
    }),
    render: (_effect, ctx) => `Attach all Equipment you control to ${ctx.cardName}.`,
    rules: {
      generatableTargets: [],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** CR 120.3 / 121.1: source deals X damage to target creature; that creature's controller draws X cards (Nin, the Pain Artist). */
    schema: z.strictObject({
      kind: z.literal('dealXDamageToCreatureControllerDrawsX'),
      target: TargetSpecSchema,
    }),
    render: (_effect, ctx) =>
      `${ctx.cardName} deals X damage to target creature. That creature's controller draws X cards.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),
] as const;
