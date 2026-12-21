import { z } from 'zod';
import { AmountSchema } from '../amount';
import { CardFilterSchema } from '../card-filter';
import { CounterKindSchema } from '../counters';
import { KeywordAbilitySchema } from '../keyword-ability';
import { TargetFilterSchema, TargetSpecSchema } from '../targets';
import { capitalize, joinWithAnd, numberWord } from '../text-util';
import {
  CardKindSchema,
  COLOR_WORDS,
  ColorSchema,
  GRANTABLE_KEYWORD_PRINT_NAMES,
  GrantableKeywordSchema,
  KEYWORD_PRINT_NAMES,
  KeywordSchema,
} from '../vocabulary';
import { defineEffectKind } from './family';

export const domMechanicsFamily = [
  defineEffectKind({
    /** CR 701.10: double target (or self) creature's power and toughness until end of turn. */
    schema: z.strictObject({
      kind: z.literal('doublePowerAndToughness'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      effect.target.kind === 'selfCreature'
        ? 'Double its power and toughness until end of turn.'
        : `Double ${ctx.who(effect.target)}'s power and toughness until end of turn.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['selfCreature', 'targetCreature', 'targetCreatureYouControl'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'pump' },
  }),
  defineEffectKind({
    /** CR 701.10: exchange controller's life total with source creature's power (Evra, Halcyon Witness). */
    schema: z.strictObject({
      kind: z.literal('exchangeLifeWithSourcePower'),
    }),
    render: () => "Exchange your life total with this creature's power.",
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 614.1a: colored sources you control deal +N damage this turn (The Flame of Keld). */
    schema: z.strictObject({
      kind: z.literal('damageBonusFromColorThisTurn'),
      color: ColorSchema,
      amount: z.int().min(1).max(10),
    }),
    render: (effect) =>
      `If a ${COLOR_WORDS[effect.color]} source you control would deal damage to a permanent or player this turn, it deals that much damage plus ${String(effect.amount)} to that permanent or player instead.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Return all matching cards from your graveyard to battlefield or hand (optionally put there this turn). */
    schema: z.strictObject({
      kind: z.literal('returnAllMatchingFromGraveyard'),
      filter: CardFilterSchema,
      destination: z.enum(['battlefield', 'hand']),
      putThereThisTurn: z.literal(true).optional(),
    }),
    render: (effect, ctx) => {
      const cards = ctx.cardFilterPhrase(effect.filter).replace(/^a |^an /u, '');
      const plural = cards.endsWith(' card') ? `${cards}s` : cards;
      if (effect.putThereThisTurn === true) {
        return `Return to your ${effect.destination} all ${plural} in your graveyard that were put there from anywhere this turn.`;
      }
      return effect.destination === 'battlefield'
        ? `Return all ${plural} from your graveyard to the battlefield.`
        : `Return all ${plural} from your graveyard to your hand.`;
    },
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Animate all controlled permanents matching filter into creatures (The Antiquities War, Sylvan Awakening). */
    schema: z.strictObject({
      kind: z.literal('animateControlledPermanents'),
      filter: z.enum(['artifacts', 'lands']),
      power: z.int().min(0).max(20),
      toughness: z.int().min(1).max(20),
      addSubtypes: z.array(z.string().min(1).max(40)).optional(),
      addKeywords: z.array(KeywordSchema).optional(),
      addKeywordAbilities: z.array(KeywordAbilitySchema).optional(),
      duration: z.enum(['untilEndOfTurn', 'untilYourNextTurn']),
      keepArtifactCreature: z.literal(true).optional(),
      stillLands: z.literal(true).optional(),
    }),
    render: (effect) => {
      const sub = effect.addSubtypes?.length ? `${effect.addSubtypes.join(' ')} ` : '';
      const kws = [
        ...(effect.addKeywords ?? []).map((kw) => KEYWORD_PRINT_NAMES[kw]),
        ...(effect.addKeywordAbilities ?? []).map((ka) =>
          ka.kind === 'indestructible' ? 'indestructible' : ka.kind,
        ),
      ];
      const kwClause = kws.length > 0 ? ` with ${joinWithAnd(kws)}` : '';
      if (effect.filter === 'lands' && effect.duration === 'untilYourNextTurn') {
        const tail = effect.stillLands === true ? " They're still lands." : '';
        return `Until your next turn, all lands you control become ${String(effect.power)}/${String(effect.toughness)} ${sub}creatures${kwClause}.${tail}`;
      }
      const typeWord = effect.keepArtifactCreature === true ? 'artifact creatures' : `${sub}creatures`;
      const dur = effect.duration === 'untilYourNextTurn' ? 'until your next turn' : 'until end of turn';
      return `${capitalize(effect.filter)} you control become ${typeWord} with base power and toughness ${String(effect.power)}/${String(effect.toughness)}${kwClause} ${dur}.`;
    },
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 305.7: Target land you control becomes the basic land type of your choice in addition until EOT (Navigator's Compass). */
    schema: z.strictObject({
      kind: z.literal('addBasicLandTypeUntilEndOfTurn'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `Until end of turn, ${ctx.who(effect.target)} becomes the basic land type of your choice in addition to its other types.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanentYouControl', 'targetPermanent'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Until end of turn, whenever you cast an instant or sorcery spell, copy it (The Mirari Conjecture). */
    schema: z.strictObject({
      kind: z.literal('copyInstantOrSorcerySpellsThisTurn'),
    }),
    render: () =>
      'Until end of turn, whenever you cast an instant or sorcery spell, copy it. You may choose new targets for the copy.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Search library for 2 cards: 1 to hand, 1 to graveyard, then shuffle (Final Parting). */
    schema: z.strictObject({
      kind: z.literal('searchLibrarySplitHandAndGraveyard'),
      count: z.int().min(2).max(2),
    }),
    render: (effect) =>
      `Search your library for ${numberWord(effect.count)} cards. Put one into your hand and the other into your graveyard. Then shuffle.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Each player returns N matching cards from their graveyard to battlefield or hand (Fall of the Thran). */
    schema: z.strictObject({
      kind: z.literal('eachPlayerReturnsFromGraveyard'),
      filter: CardFilterSchema,
      count: z.int().min(1).max(4),
      destination: z.enum(['battlefield', 'hand']),
    }),
    render: (effect, ctx) => {
      const noun = ctx.cardFilterPhrase(effect.filter).replace(/^a |^an /u, '');
      const plural = effect.count === 1 ? noun : noun.endsWith(' card') ? `${noun}s` : noun;
      const dest = effect.destination === 'battlefield' ? 'to the battlefield' : 'to their hand';
      return `Each player returns ${numberWord(effect.count)} ${plural} from their graveyard ${dest}.`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 613.1d: Target/referent permanent becomes an additional card type indefinitely (Phyrexian Scriptures). */
    schema: z.strictObject({
      kind: z.literal('addCardTypePermanently'),
      cardType: CardKindSchema,
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) => {
      const article = /^[aeiou]/u.test(effect.cardType) ? 'an' : 'a';
      return `${capitalize(ctx.who(effect.target))} becomes ${article} ${effect.cardType} in addition to its other types.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['thatCreature', 'targetCreature', 'targetPermanent'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Sacrifice a matching permanent you control; if you do, deal N damage to each creature (The First Eruption). */
    schema: z.strictObject({
      kind: z.literal('sacrificeMatchingThenEffects'),
      filter: TargetFilterSchema,
      damageEachCreature: z.int().min(1).max(20),
    }),
    render: (effect) => {
      const noun = effect.filter.subtypes?.[0] ?? effect.filter.cardTypes?.[0] ?? 'permanent';
      const article = /^[AEIOUaeiou]/u.test(noun) ? 'an' : 'a';
      return `Sacrifice ${article} ${noun}. If you do, this Saga deals ${String(effect.damageEachCreature)} damage to each creature.`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Until your next turn, creatures you control gain "{T}: Add one mana of any color." (DOM green Saga). */
    schema: z.strictObject({
      kind: z.literal('grantManaAbilityUntilNextTurn'),
      group: z.literal('creaturesYouControl'),
    }),
    render: () => 'Until your next turn, creatures you control gain "{T}: Add one mana of any color."',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** You may return a matching card from your graveyard to your hand or battlefield (The Mending of Dominaria). */
    schema: z.strictObject({
      kind: z.literal('mayReturnCardFromGraveyard'),
      filter: CardFilterSchema,
      destination: z.enum(['hand', 'battlefield']),
    }),
    render: (effect, ctx) => {
      const dest = effect.destination === 'hand' ? 'to your hand' : 'to the battlefield';
      return `You may return ${ctx.cardFilterPhrase(effect.filter)} from your graveyard ${dest}.`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Sacrifice another creature; if you can't, this creature deals N damage to you (Rite of Belzenlok Demon). */
    schema: z.strictObject({
      kind: z.literal('sacrificeAnotherCreatureOrDamage'),
      amount: z.int().min(1).max(20),
    }),
    render: (effect) =>
      `Sacrifice another creature. If you can't, this creature deals ${String(effect.amount)} damage to you.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Create creature token(s) with computed size, count, or attached rules (Chainer's Torment, Rite of Belzenlok, Karn, Valduk). */
    schema: z.strictObject({
      kind: z.literal('createTokenWithRules'),
      name: z.string().min(1).max(80),
      colors: z.array(ColorSchema),
      subtypes: z.array(z.string().min(1).max(40)),
      keywords: z.array(KeywordSchema).optional(),
      artifact: z.literal(true).optional(),
      power: z.int().min(0).max(20).optional(),
      toughness: z.int().min(0).max(20).optional(),
      computedSize: z.enum(['halfLifeRoundedUp']).optional(),
      countFrom: z.enum(['attachedAurasAndEquipment']).optional(),
      dealsDamageEqualToPowerToController: z.literal(true).optional(),
      upkeepSacrificeAnotherOrDamage: z.int().min(1).max(20).optional(),
      statBonusPerControlledArtifacts: z.literal(true).optional(),
      exileAtEndStep: z.literal(true).optional(),
    }),
    render: (effect) => {
      const colorWord =
        effect.colors.length === 0 ? 'colorless' : effect.colors.map((c) => COLOR_WORDS[c]).join(' and ');
      const pt =
        effect.computedSize === 'halfLifeRoundedUp'
          ? 'X/X'
          : `${String(effect.power ?? 0)}/${String(effect.toughness ?? 0)}`;
      const typeNoun = effect.artifact === true ? 'artifact creature token' : 'creature token';
      const kws = (effect.keywords ?? []).map((kw) => KEYWORD_PRINT_NAMES[kw]);
      const extraRules: string[] = [...kws];
      if (effect.upkeepSacrificeAnotherOrDamage !== undefined) {
        extraRules.push(
          `"At the beginning of your upkeep, sacrifice another creature. If you can't, this token deals ${String(effect.upkeepSacrificeAnotherOrDamage)} damage to you."`,
        );
      }
      if (effect.statBonusPerControlledArtifacts === true) {
        extraRules.push('"This token gets +1/+1 for each artifact you control."');
      }
      const withClause = extraRules.length > 0 ? ` with ${joinWithAnd(extraRules)}` : '';
      const prefix =
        effect.countFrom === 'attachedAurasAndEquipment'
          ? 'For each Aura and Equipment attached to this creature, create'
          : 'Create';
      const article = pt.startsWith('X') ? 'an' : 'a';
      const sizeClause =
        effect.computedSize === 'halfLifeRoundedUp' ? ', where X is half your life total, rounded up' : '';
      const dmgClause =
        effect.dealsDamageEqualToPowerToController === true ? ' It deals X damage to you.' : '';
      const exileClause =
        effect.exileAtEndStep === true ? ' Exile those tokens at the beginning of the next end step.' : '';
      const body = `${prefix} ${article} ${pt} ${colorWord} ${effect.subtypes.join(' ')} ${typeNoun}${withClause}${sizeClause}`;
      const period = body.endsWith('."') ? '' : '.';
      return `${body}${period}${dmgClause}${exileClause}`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Attach source Equipment to target creature you control (Forebear's Blade). */
    schema: z.strictObject({
      kind: z.literal('attachSourceToTarget'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) => `Attach this Equipment to ${ctx.who(effect.target)}.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureYouControl'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'pump' },
  }),
  defineEffectKind({
    /** CR 707.2: Create a token that's a copy of target/equipped/self creature (Helm of the Host, Mishra's Self-Replicator). */
    schema: z.strictObject({
      kind: z.literal('createTokenCopyOfSubject'),
      target: TargetSpecSchema,
      nonlegendary: z.literal(true).optional(),
      grantHaste: z.literal(true).optional(),
    }),
    render: (effect, ctx) => {
      const subject =
        effect.target.kind === 'equippedCreature'
          ? 'equipped creature'
          : effect.target.kind === 'selfCreature'
            ? 'this creature'
            : ctx.who(effect.target);
      const nonleg = effect.nonlegendary === true ? ", except the token isn't legendary" : '';
      const haste = effect.grantHaste === true ? ' That token gains haste.' : '';
      return `Create a token that's a copy of ${subject}${nonleg}.${haste}`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['equippedCreature', 'selfCreature', 'targetCreatureYouControl'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Put a matching permanent card from your hand onto the battlefield (Thran Temporal Gateway). */
    schema: z.strictObject({
      kind: z.literal('putCardFromHandOntoBattlefield'),
      filter: CardFilterSchema,
      optional: z.literal(true).optional(),
    }),
    render: (effect, ctx) => {
      const prefix = effect.optional === true ? 'You may put' : 'Put';
      return `${prefix} ${ctx.cardFilterPhrase(effect.filter)} from your hand onto the battlefield.`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Discard a card unless you exile a matching card from your graveyard (Urza's Tome). */
    schema: z.strictObject({
      kind: z.literal('discardUnlessExileFromGraveyard'),
      filter: CardFilterSchema,
    }),
    render: (effect, ctx) =>
      `Then discard a card unless you exile ${ctx.cardFilterPhrase(effect.filter)} from your graveyard.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** If target/referent creature is legendary, it gains keyword until end of turn (Blessing of Belzenlok). */
    schema: z.strictObject({
      kind: z.literal('conditionalGrantKeywordIfLegendary'),
      keyword: GrantableKeywordSchema,
      target: TargetSpecSchema,
    }),
    render: (effect) =>
      `If it's legendary, it also gains ${GRANTABLE_KEYWORD_PRINT_NAMES[effect.keyword]} until end of turn.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['thatCreature', 'targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'pump' },
  }),
  defineEffectKind({
    /** Put counter(s) on target creature if it's legendary (Ancient Animus). */
    schema: z.strictObject({
      kind: z.literal('conditionalPutCounterIfLegendary'),
      counter: CounterKindSchema,
      count: z.int().min(1).max(10),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `Put ${numberWord(effect.count)} +1/+1 counter${effect.count === 1 ? '' : 's'} on ${ctx.who(effect.target)} if it's legendary.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureYouControl', 'targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'pump' },
  }),
  defineEffectKind({
    /** Target/triggering player discards a card at random; if they can't, controller draws a card (Urgoros). */
    schema: z.strictObject({
      kind: z.literal('discardAtRandomOrControllerDraws'),
      target: TargetSpecSchema,
    }),
    render: () => "That player discards a card at random. If the player can't, you draw a card.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['triggeringPlayer', 'targetPlayer', 'targetOpponent'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Flip two coins: both heads → double strike EOT, both tails → menace EOT (Two-Headed Giant). */
    schema: z.strictObject({
      kind: z.literal('flipTwoCoinsAttackBonus'),
    }),
    render: () =>
      'Flip two coins. If both coins come up heads, this creature gains double strike until end of turn. If both coins come up tails, this creature gains menace until end of turn.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Exile top cards until nonland, put into hand, repeat if MV >= threshold, take damage per card (Demonlord Belzenlok). */
    schema: z.strictObject({
      kind: z.literal('exileTopUntilNonlandRepeatAtManaValue'),
      threshold: z.int().min(1).max(15),
      damagePerCard: z.int().min(1).max(10),
    }),
    render: (effect) =>
      `Exile cards from the top of your library until you exile a nonland card, then put that card into your hand. If the card's mana value is ${String(effect.threshold)} or greater, repeat this process. This creature deals ${String(effect.damagePerCard)} damage to you for each card put into your hand this way.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Look at top X cards, put any number of matching cards onto battlefield, rest to gy/bottom (Kamahl's Druidic Vow). */
    schema: z.strictObject({
      kind: z.literal('lookTopPutMatchingOntoBattlefield'),
      count: AmountSchema,
      includeLands: z.literal(true).optional(),
      includeLegendaryPermanents: z.literal(true).optional(),
      maxManaValueEqualsX: z.literal(true).optional(),
      rest: z.enum(['graveyard', 'bottom']),
    }),
    render: (effect) => {
      const restText = effect.rest === 'graveyard' ? 'into your graveyard' : 'on the bottom of your library';
      return `Look at the top X cards of your library. You may put any number of land and/or legendary permanent cards with mana value X or less from among them onto the battlefield. Put the rest ${restText}.`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Add mana in any combination of listed colors equal to number of attacking creatures you control (Grand Warlord Radha). */
    schema: z.strictObject({
      kind: z.literal('addManaPerAttackingCreature'),
      colors: z.array(ColorSchema).min(1),
      retainsUntilEndOfTurn: z.literal(true).optional(),
    }),
    render: (effect) => {
      const colorList = effect.colors.map((c) => `{${c}}`).join(' and/or ');
      const retain =
        effect.retainsUntilEndOfTurn === true
          ? " Until end of turn, you don't lose this mana as steps and phases end."
          : '';
      return `Add that much mana in any combination of ${colorList}.${retain}`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** At the beginning of the next end step, untap up to N lands (Teferi, Hero of Dominaria). */
    schema: z.strictObject({
      kind: z.literal('untapLandsAtNextEndStep'),
      count: z.int().min(1).max(6),
    }),
    render: (effect) =>
      `At the beginning of the next end step, untap up to ${numberWord(effect.count)} lands.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Discard up to N cards, then draw that many cards (Jaya Ballard). */
    schema: z.strictObject({
      kind: z.literal('discardUpToThenDrawThatMany'),
      max: z.int().min(1).max(7),
    }),
    render: (effect) => `Discard up to ${numberWord(effect.max)} cards, then draw that many cards.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Reveal top N cards; opponent picks one to hand, exile the rest with a counter (Karn, Scion of Urza). */
    schema: z.strictObject({
      kind: z.literal('revealTopOpponentPicksHandExileWithCounter'),
      count: z.int().min(2).max(4),
      counter: CounterKindSchema,
    }),
    render: (effect) =>
      `Reveal the top ${numberWord(effect.count)} cards of your library. An opponent chooses one of them. Put that card into your hand and exile the other with a ${effect.counter} counter on it.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Put a card you own with a counter of the named kind from exile into your hand (Karn, Scion of Urza). */
    schema: z.strictObject({
      kind: z.literal('returnExiledWithCounterToHand'),
      counter: CounterKindSchema,
    }),
    render: (effect) =>
      `Put a card you own with a ${effect.counter} counter on it from exile into your hand.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Target player shuffles up to N cards from their graveyard into their library (Gaea's Blessing). */
    schema: z.strictObject({
      kind: z.literal('shuffleUpToCardsFromGraveyardIntoLibrary'),
      max: z.int().min(1).max(5),
      target: TargetSpecSchema,
    }),
    render: (effect) =>
      `Target player shuffles up to ${numberWord(effect.max)} target cards from their graveyard into their library.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Choose up to N nonenchantment permanents you don't control and put a counter on each (Haphazard Bombardment). */
    schema: z.strictObject({
      kind: z.literal('putCountersOnOpponentsNonenchantments'),
      count: z.int().min(1).max(6),
      counter: CounterKindSchema,
    }),
    render: (effect) =>
      `Choose ${numberWord(effect.count)} nonenchantment permanents you don't control and put an ${effect.counter} counter on each of them.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** If at least minCount permanents you don't control have counter, destroy one at random (Haphazard Bombardment). */
    schema: z.strictObject({
      kind: z.literal('destroyRandomOpponentPermanentWithCounter'),
      counter: CounterKindSchema,
      minCount: z.int().min(1).max(6),
    }),
    render: (effect) =>
      `If ${numberWord(effect.minCount)} or more permanents you don't control have an ${effect.counter} counter on them, destroy one of those permanents at random.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
] as const;
