/**
 * Wave 20E general CR-faithful effect families covering XLN Limited mechanics
 * (and reusable across Magic without card-name hacks).
 */
import { z } from 'zod';
import { CardKindSchema, ColorSchema, KeywordSchema, KEYWORD_PRINT_NAMES, COLOR_WORDS } from '../vocabulary';
import { TargetSpecSchema } from '../targets';
import { numberWord, withArticle } from '../text-util';
import { defineEffectKind } from './family';

function joinOr(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  if (items.length === 2) return `${items[0]} or ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, or ${items.at(-1)}`;
}

function joinAnd(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items.at(-1)}`;
}

function shortCardName(name: string): string {
  const comma = name.indexOf(',');
  return comma === -1 ? name : name.slice(0, comma);
}

export const wave20eXlnFamily = [
  /** CR 701.10a / CR 119.7: two target players exchange life totals. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exchangeLifeTotals'),
      target: TargetSpecSchema,
      printedHave: z.literal(true).optional(),
    }),
    render: (effect) =>
      effect.printedHave === true
        ? 'Have two target players exchange life totals.'
        : 'Two target players exchange life totals.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
    listings: { targetCount: true },
  }),

  /** Search your library for any number of cards with the same name as this card, reveal them, put them into your hand, then shuffle. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('searchLibrarySameNameToHand'),
    }),
    render: (_effect, ctx) =>
      `Search your library for any number of cards named ${ctx.cardName}, reveal them, put them into your hand, then shuffle.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** You may reveal a card of a given subtype from your hand; if you do, gain N life. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('mayRevealSubtypeFromHandGainLife'),
      subtype: z.string().min(1).max(40),
      life: z.int().min(1).max(20),
    }),
    render: (effect) =>
      `You may reveal ${withArticle(effect.subtype)} card from your hand. If you do, you gain ${String(effect.life)} life.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Put the resolving spell onto the bottom of its owner's library instead of the graveyard. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('putThisSpellOnBottomOfLibrary'),
    }),
    render: (_effect, ctx) => `Put ${ctx.cardName} on the bottom of its owner's library.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Exile all attacking creatures target player controls; that player may search for that many basic lands tapped. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileAttackingCreaturesSearchBasicLands'),
      target: TargetSpecSchema,
    }),
    render: () =>
      'Exile all attacking creatures target player controls. That player may search their library for that many basic land cards, put those cards onto the battlefield tapped, then shuffle.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** Each opponent may search their library for a basic land card, put it onto the battlefield tapped, then shuffle. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('eachOpponentMaySearchBasicLandTapped'),
    }),
    render: () =>
      'Each opponent may search their library for a basic land card, put it onto the battlefield tapped, then shuffle.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** Look at the top N cards of your library, reveal a matching card to hand, put the rest on bottom in any order. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('lookTopRevealMatchingToHand'),
      count: z.int().min(1).max(10),
      cardTypes: z.array(CardKindSchema).min(1).optional(),
      subtypes: z.array(z.string().min(1).max(40)).min(1).optional(),
      excludeCardTypes: z.array(CardKindSchema).min(1).optional(),
    }),
    render: (effect) => {
      let descriptor: string;
      if (effect.excludeCardTypes !== undefined && effect.excludeCardTypes.length > 0) {
        descriptor = `${effect.excludeCardTypes.map((t) => `non${t}`).join(', ')} card`;
      } else {
        const terms = [...(effect.subtypes ?? []), ...(effect.cardTypes ?? [])];
        descriptor = `${joinOr(terms)} card`;
      }
      return `Look at the top ${numberWord(effect.count)} cards of your library. You may reveal ${withArticle(descriptor)} from among them and put it into your hand. Put the rest on the bottom of your library in any order.`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Exile target creature you control, return it under its owner's control; if a <Subtype> was exiled this way, draw a card. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('blinkCreatureDrawIfSubtype'),
      subtype: z.string().min(1).max(40),
      target: TargetSpecSchema,
    }),
    render: (effect) =>
      `Exile target creature you control, then return that card to the battlefield under its owner's control. If ${withArticle(effect.subtype)} was exiled this way, draw a card.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureYouControl'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Counter target spell or ability that targets you or a creature you control. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('counterSpellOrAbilityTargetingYouOrControlledCreature'),
    }),
    render: () => 'Counter target spell or ability that targets you or a creature you control.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Return one card of each listed subtype from your graveyard to your hand. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnOneOfEachSubtypeFromGraveyard'),
      subtypes: z.array(z.string().min(1).max(40)).min(2).max(6),
    }),
    render: (effect) => {
      const [first, ...rest] = effect.subtypes;
      return `Return ${withArticle(first!)} card from your graveyard to your hand, then do the same for ${joinAnd(rest)}.`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Draw N cards, discard M at random; if two discarded cards share a card type, put K +1/+1 counters on this creature. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('drawDiscardRandomCountersIfSharedType'),
      drawCount: z.int().min(1).max(7),
      discardCount: z.int().min(2).max(5),
      counterCount: z.int().min(1).max(5),
    }),
    render: (effect) =>
      `Draw ${numberWord(effect.drawCount)} cards, then discard ${numberWord(effect.discardCount)} cards at random. If two cards that share a card type are discarded this way, put ${numberWord(effect.counterCount)} +1/+1 counters on this creature.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Put X +1/+1 counters on target land you control; it becomes a P/T <Subtype> creature with optional keyword and is still a land. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('putXCountersAndAnimateLand'),
      subtype: z.string().min(1).max(40),
      basePower: z.int().min(0).max(10),
      baseToughness: z.int().min(0).max(10),
      keyword: KeywordSchema.optional(),
      target: TargetSpecSchema,
    }),
    render: (effect) => {
      const kw = effect.keyword === undefined ? '' : ` with ${KEYWORD_PRINT_NAMES[effect.keyword]}`;
      return `Put X +1/+1 counters on target land you control. That land becomes a ${String(effect.basePower)}/${String(effect.baseToughness)} ${effect.subtype} creature${kw}. It's still a land.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanentYouControl'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Reveal top N cards (where N is combat damage dealt), put any number of matching-subtype creature cards onto the battlefield, rest on bottom randomly. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('revealTopByDamagePutSubtypeCreatures'),
      subtype: z.string().min(1).max(40),
    }),
    render: (effect) =>
      `Reveal that many cards from the top of your library. Put any number of ${effect.subtype} creature cards from among them onto the battlefield and the rest on the bottom of your library in a random order.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Exile another target artifact or creature until this creature leaves; you may cast it while exiled spending mana of any type. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileUntilSourceLeavesMayCastAnyMana'),
      target: TargetSpecSchema,
    }),
    render: () =>
      'Exile another target creature or artifact until this creature leaves the battlefield. You may cast that card for as long as it remains exiled, and mana of any type can be spent to cast that spell.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** You may discard a card. If you do, untap this permanent. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('mayDiscardToUntapSelf'),
      printedSourceReference: z.enum(['thisArtifact', 'thisCreature', 'thisPermanent']).optional(),
    }),
    render: (effect, ctx) => {
      const ref =
        effect.printedSourceReference === 'thisArtifact'
          ? 'this artifact'
          : effect.printedSourceReference === 'thisCreature'
            ? 'this creature'
            : effect.printedSourceReference === 'thisPermanent'
              ? 'this permanent'
              : ctx.cardName;
      return `You may discard a card. If you do, untap ${ref}.`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Reveal top X cards (where X is triggering spell's MV); may cast a spell with MV <= X without paying mana cost; rest on bottom randomly. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('revealTopBySpellManaValueCastFree'),
    }),
    render: () =>
      "Reveal the top X cards of your library, where X is that spell's mana value. You may cast a spell with mana value X or less from among cards revealed this way without paying its mana cost. Put the rest on the bottom of your library in a random order.",
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Reveal top N cards; for each card, put it into hand unless any opponent pays K life, then exile the rest. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('revealTopPunisherPayLifeToExile'),
      count: z.int().min(1).max(7),
      lifePayment: z.int().min(1).max(10),
    }),
    render: (effect) =>
      `Reveal the top ${numberWord(effect.count)} cards of your library. For each of those cards, put that card into your hand unless any opponent pays ${String(effect.lifePayment)} life. Then exile the rest.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Exile up to N target creature cards from graveyards; opponent separates into two piles; put chosen pile onto battlefield, rest to graveyards. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileGraveyardCreaturesOpponentPilesReanimate'),
      target: TargetSpecSchema,
    }),
    render: (effect) =>
      `Exile up to ${numberWord(effect.target.count ?? 5)} target creature cards from graveyards. An opponent separates those cards into two piles. Put all cards from the pile of your choice onto the battlefield under your control and the rest into their owners' graveyards.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInAGraveyard'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
    listings: { targetCount: true },
  }),

  /** Delayed combat-damage loot trigger for the rest of the turn. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('grantCombatDamageLootUntilEndOfTurn'),
    }),
    render: () =>
      'Whenever one or more creatures you control deal combat damage to a player this turn, draw a card, then discard a card.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Create a creature token with "When this token becomes the target of a spell, sacrifice it." */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('createTokenWithSpellTargetSacrifice'),
      power: z.int().min(0).max(10),
      toughness: z.int().min(0).max(10),
      color: ColorSchema,
      subtype: z.string().min(1).max(40),
    }),
    render: (effect) =>
      `Create a ${String(effect.power)}/${String(effect.toughness)} ${COLOR_WORDS[effect.color]} ${effect.subtype} creature token with "When this token becomes the target of a spell, sacrifice it."`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Create N nonlegendary token copies of the source permanent (CR 707.9b). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('createNonlegendaryTokenCopiesOfSelf'),
      count: z.int().min(1).max(5),
    }),
    render: (effect, ctx) =>
      `Create ${numberWord(effect.count)} tokens that are copies of ${shortCardName(ctx.cardName)}, except they're not legendary.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Search library and/or graveyard for a specific named card, reveal it, put into hand, shuffle if library searched. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('searchLibraryOrGraveyardNamedCardToHand'),
      cardName: z.string().min(1).max(80),
      printedThen: z.literal(true).optional(),
    }),
    render: (effect) =>
      `Search your library and/or graveyard for a card named ${effect.cardName}, reveal it, ${effect.printedThen === true ? 'then ' : 'and '}put it into your hand. If you searched your library this way, shuffle.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Target creature of subtype you control deals damage equal to its power to target creature you don't control. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('subtypeCreatureBite'),
      subtype: z.string().min(1).max(40),
      target: TargetSpecSchema,
    }),
    render: (effect) =>
      `Target ${effect.subtype} you control deals damage equal to its power to target creature you don't control.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureOpponentControls'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** Pump target creature, or give a larger pump instead if you control a planeswalker of the given subtype. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pumpWithPlaneswalkerSubtypeBonus'),
      power: z.int().min(-10).max(10),
      toughness: z.int().min(-10).max(10),
      bonusPower: z.int().min(-10).max(10),
      bonusToughness: z.int().min(-10).max(10),
      planeswalkerSubtype: z.string().min(1).max(40),
      target: TargetSpecSchema,
    }),
    render: (effect) => {
      const fmt = (p: number, t: number) =>
        `${p >= 0 ? '+' : ''}${String(p)}/${t >= 0 ? '+' : ''}${String(t)}`;
      return `Target creature gets ${fmt(effect.power, effect.toughness)} until end of turn. If you control ${withArticle(effect.planeswalkerSubtype)} planeswalker, that creature gets ${fmt(effect.bonusPower, effect.bonusToughness)} until end of turn instead.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Surveil N, then if controller has at least threshold cards in graveyard, may transform this permanent. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('surveilThenMayTransformIfGraveyardAtLeast'),
      surveilCount: z.int().min(1).max(5),
      threshold: z.int().min(1).max(20),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect, ctx) => {
      const reminder =
        effect.printedReminder === true
          ? ' (Look at the top card of your library. You may put that card into your graveyard.)'
          : '';
      return `Surveil ${String(effect.surveilCount)}. Then if you have ${numberWord(effect.threshold)} or more cards in your graveyard, you may transform ${ctx.cardName}.${reminder}`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Optionally scry, put a counter on this artifact, then if at least threshold counters, remove them, transform, and optionally create Treasures. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('putCounterThenTransformIfAtLeast'),
      counter: z.enum(['charge', 'landmark']),
      threshold: z.int().min(1).max(10),
      optional: z.literal(true).optional(),
      scryCount: z.int().min(1).max(5).optional(),
      treasureCount: z.int().min(1).max(5).optional(),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) => {
      const scryPrefix = effect.scryCount !== undefined ? `Scry ${String(effect.scryCount)}. ` : '';
      const may = effect.optional === true ? 'you may ' : '';
      const tail =
        effect.treasureCount !== undefined
          ? `remove those counters, transform this artifact, and create ${numberWord(effect.treasureCount)} Treasure tokens.`
          : 'remove those counters and transform it.';
      const reminder =
        effect.printedReminder === true
          ? ' (They\'re artifacts with "{T}, Sacrifice this token: Add one mana of any color.")'
          : '';
      return `${scryPrefix}Put a ${effect.counter} counter on this artifact. Then if there are ${numberWord(effect.threshold)} or more ${effect.counter} counters on it, ${may}${tail}${reminder}`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Schedule exiling this permanent at end of combat, then returning it transformed under your control. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('scheduleExileReturnSelfTransformedAtEndOfCombat'),
    }),
    render: () =>
      'Exile it at end of combat, then return it to the battlefield transformed under your control.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Untap target attacking creature an opponent controls and remove it from combat. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('untapAndRemoveFromCombat'),
      target: TargetSpecSchema,
    }),
    render: () => 'Untap target attacking creature an opponent controls and remove it from combat.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureOpponentControls'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** Add one mana of any color; when spent to cast an instant or sorcery spell, copy that spell (Primal Wellspring). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('addManaAndCopyNextInstantOrSorcery'),
    }),
    render: () =>
      'Add one mana of any color. When that mana is spent to cast an instant or sorcery spell, copy that spell and you may choose new targets for the copy.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
    listings: { mana: true },
  }),
] as const;
