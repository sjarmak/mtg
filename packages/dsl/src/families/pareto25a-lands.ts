import { z } from 'zod';
import { CounterKindSchema, counterName, counterPhrase } from '../counters';
import { ManaCostSchema } from '../mana';
import { TargetSpecSchema } from '../targets';
import { joinWithAnd, joinWithOr, numberWord } from '../text-util';
import {
  BasicLandTypeSchema,
  CardKindSchema,
  ColorSchema,
  COLOR_WORDS,
  KEYWORD_PRINT_NAMES,
  KeywordSchema,
} from '../vocabulary';
import { defineEffectKind } from './family';

const AnimateLandGrantedSpecialSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('ward'), generic: z.int().min(1).max(10) }),
  z.strictObject({ kind: z.literal('yourTurnFirstStrike') }),
  z.strictObject({
    kind: z.literal('attackCreateTappedAttackingToken'),
    name: z.string().min(1).max(40),
    power: z.int().min(0).max(20),
    toughness: z.int().min(1).max(20),
    colors: z.array(ColorSchema).max(5),
    subtypes: z.array(z.string().min(1).max(40)).min(1).max(3),
  }),
  z.strictObject({ kind: z.literal('attackExileDefendingGraveyardCard') }),
  z.strictObject({ kind: z.literal('switchPtZero') }),
  z.strictObject({ kind: z.literal('regenerateMana'), mana: ManaCostSchema }),
]);

const LandEntrySacrificeModeSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('payMana'), generic: z.int().min(1).max(5) }),
  z.strictObject({ kind: z.literal('tapPermanent'), filter: z.enum(['any', 'artifactOrLand']) }),
  z.strictObject({
    kind: z.literal('returnLand'),
    untappedBasic: BasicLandTypeSchema.optional(),
    excludeSubtype: z.string().min(1).max(40).optional(),
  }),
  z.strictObject({ kind: z.literal('sacrificeLands'), count: z.int().min(1).max(5) }),
]);

function renderGrantedSpecial(spec: z.infer<typeof AnimateLandGrantedSpecialSchema>): string {
  switch (spec.kind) {
    case 'ward':
      return `ward {${String(spec.generic)}}`;
    case 'yourTurnFirstStrike':
      return '"During your turn, this creature has first strike."';
    case 'attackCreateTappedAttackingToken': {
      const colorText = spec.colors.map((c) => COLOR_WORDS[c]).join(' and ');
      const prefix = colorText ? `${colorText} ` : 'colorless ';
      return `"Whenever this creature attacks, create a ${String(spec.power)}/${String(spec.toughness)} ${prefix}${spec.subtypes.join(' ')} creature token that's tapped and attacking."`;
    }
    case 'attackExileDefendingGraveyardCard':
      return '"Whenever this creature attacks, exile target card from defending player\'s graveyard."';
    case 'switchPtZero':
      return '"{0}: Switch this creature\'s power and toughness until end of turn."';
    case 'regenerateMana': {
      const pips = [
        ...(spec.mana.generic > 0 ? [`{${String(spec.mana.generic)}}`] : []),
        ...Array.from({ length: spec.mana.W }, () => '{W}'),
        ...Array.from({ length: spec.mana.U }, () => '{U}'),
        ...Array.from({ length: spec.mana.B }, () => '{B}'),
        ...Array.from({ length: spec.mana.R }, () => '{R}'),
        ...Array.from({ length: spec.mana.G }, () => '{G}'),
      ].join('');
      return `"${pips}: Regenerate this creature"`;
    }
  }
}

export const pareto25aLandsFamily = [
  defineEffectKind({
    /**
     * Generalized manland animation covering variable X/X (Lair of the Hydra),
     * ward (Hall of Storm Giants), attack-trigger grants (Den of the Bugbear,
     * Hive of the Eye Tyrant), turn-conditional keywords (Restless Spire),
     * granted activated abilities (Wandering Fumarole, Spawning Pool),
     * permanent animation (Soulstone Sanctuary), graveyard CDA (Svogthos),
     * and counter-then-may-animate (Crawling Barrens).
     */
    schema: z.strictObject({
      kind: z.literal('animateLandSpecial'),
      power: z.union([z.int().min(0).max(20), z.literal('chosenX'), z.literal('yourGraveyardCreatures')]),
      toughness: z.union([z.int().min(0).max(20), z.literal('chosenX'), z.literal('yourGraveyardCreatures')]),
      colors: z.array(ColorSchema).max(5),
      subtypes: z.array(z.string().min(1).max(40)).max(3),
      allCreatureTypes: z.literal(true).optional(),
      keywords: z.array(KeywordSchema).max(6),
      permanent: z.literal(true).optional(),
      xCantBeZero: z.literal(true).optional(),
      printedDurationFirst: z.literal(true).optional(),
      putCountersBefore: z
        .strictObject({ counter: CounterKindSchema, count: z.int().min(1).max(10) })
        .optional(),
      grantedSpecial: AnimateLandGrantedSpecialSchema.optional(),
    }),
    render: (effect) => {
      if (effect.putCountersBefore !== undefined) {
        const pt = `${String(effect.power)}/${String(effect.toughness)}`;
        const sub = effect.subtypes.join(' ');
        return `Put ${counterPhrase(effect.putCountersBefore.counter, effect.putCountersBefore.count)} on this land. Then you may have it become a ${pt} ${sub} creature until end of turn. It's still a land.`;
      }
      const colors = effect.colors.map((c) => COLOR_WORDS[c]).join(' and ');
      const colorPart = colors ? `${colors} ` : '';
      const subPart = effect.subtypes.length > 0 ? `${effect.subtypes.join(' ')} ` : '';
      const grants: string[] = [
        ...effect.keywords.map((k) => KEYWORD_PRINT_NAMES[k].toLowerCase()),
        ...(effect.allCreatureTypes === true ? ['all creature types'] : []),
        ...(effect.grantedSpecial !== undefined ? [renderGrantedSpecial(effect.grantedSpecial)] : []),
      ];
      if (effect.power === 'yourGraveyardCreatures') {
        grants.push(
          '"This creature\'s power and toughness are each equal to the number of creature cards in your graveyard."',
        );
      }
      const ptPart =
        effect.power === 'yourGraveyardCreatures'
          ? ''
          : effect.power === 'chosenX'
            ? 'X/X '
            : `${String(effect.power)}/${String(effect.toughness)} `;
      const article = effect.power === 'chosenX' ? 'an' : 'a';
      const grantPart = grants.length > 0 ? ` with ${joinWithAnd(grants)}` : '';
      const body = `${article} ${ptPart}${colorPart}${subPart}creature${grantPart}`;
      const period = body.endsWith('."') ? '' : '.';
      if (effect.permanent === true) {
        return `This land becomes ${body}${period} It's still a land.`;
      }
      const sentence =
        effect.printedDurationFirst === true
          ? `Until end of turn, this land becomes ${body}${period} It's still a land.`
          : `This land becomes ${body} until end of turn. It's still a land.`;
      return effect.xCantBeZero === true ? `${sentence} X can't be 0.` : sentence;
    },
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /**
     * Pit of Offerings: exile up to N target cards from graveyards and link them to the source land
     * so its mana ability can read their colors (CR 607).
     */
    schema: z.strictObject({
      kind: z.literal('exileUpToCardsFromGraveyardsLinked'),
      maxCount: z.int().min(1).max(5),
      target: TargetSpecSchema,
    }),
    render: (effect) => `Exile up to ${numberWord(effect.maxCount)} target cards from graveyards.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInAGraveyard'],
      checkParams: () => [],
    },
    listings: { targetCount: true },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /**
     * Land ETB sacrifice-unless / sacrifice-lands triggers:
     * - Pay {1} (Archway Commons, Rupture Spire, Transguild Promenade, Gateway Plaza)
     * - Tap an untapped permanent / artifact or land (Command Bridge, Public Thoroughfare)
     * - Return an untapped basic or non-Lair land (Visions Karoo 5, Planeshift Lairs 5)
     * - Sacrifice N lands (Lotus Field)
     */
    schema: z.strictObject({
      kind: z.literal('sacrificeUnlessLandEntry'),
      mode: LandEntrySacrificeModeSchema,
    }),
    render: (effect) => {
      switch (effect.mode.kind) {
        case 'payMana':
          return `Sacrifice it unless you pay {${String(effect.mode.generic)}}.`;
        case 'tapPermanent':
          return effect.mode.filter === 'any'
            ? 'Sacrifice it unless you tap an untapped permanent you control.'
            : 'Sacrifice it unless you tap an untapped artifact or land you control.';
        case 'returnLand':
          if (effect.mode.untappedBasic !== undefined) {
            return `Sacrifice it unless you return an untapped ${effect.mode.untappedBasic} you control to its owner's hand.`;
          }
          if (effect.mode.excludeSubtype !== undefined) {
            return `Sacrifice it unless you return a non-${effect.mode.excludeSubtype} land you control to its owner's hand.`;
          }
          return "Sacrifice it unless you return a land you control to its owner's hand.";
        case 'sacrificeLands':
          return `Sacrifice ${numberWord(effect.mode.count)} lands.`;
      }
    },
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /**
     * Mercadian Masques depletion lands (Hickory Woodlot cycle) & Gemstone Mine:
     * after removing a counter for mana, sacrifice the land if no counters of that kind remain.
     */
    schema: z.strictObject({
      kind: z.literal('sacrificeSelfIfNoCounters'),
      counter: CounterKindSchema,
    }),
    render: (effect) => `If there are no ${counterName(effect.counter)} counters on this land, sacrifice it.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /**
     * Kamigawa tap-freeze duals (Waterveil Cavern cycle):
     * marks the source permanent to skip its controller's next untap step.
     */
    schema: z.strictObject({
      kind: z.literal('skipSelfNextUntap'),
    }),
    render: () => "This land doesn't untap during your next untap step.",
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /**
     * Graveyard-to-library utility lands: Mystic Sanctuary, Witch's Cottage, Mortuary Mire,
     * Hall of Heliod's Generosity, Academy Ruins, The Unicomplex (top), Mistveil Plains (bottom).
     */
    schema: z.strictObject({
      kind: z.literal('putGraveyardCardOnLibrary'),
      cardTypes: z.array(CardKindSchema).max(4),
      position: z.enum(['top', 'bottom']),
      may: z.literal(true).optional(),
      target: TargetSpecSchema,
    }),
    render: (effect) => {
      const typePart = effect.cardTypes.length === 0 ? '' : `${joinWithOr(effect.cardTypes)} `;
      const verb = effect.may === true ? 'You may put' : 'Put';
      const dest = effect.position === 'top' ? 'on top of your library' : 'on the bottom of your library';
      return `${verb} target ${typePart}card from your graveyard ${dest}.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInYourGraveyard'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /**
     * Blast Zone: destroy each nonland permanent with mana value equal to the number of
     * counters of `counter` on this land (read via LKI if sacrificed as part of cost).
     */
    schema: z.strictObject({
      kind: z.literal('destroyNonlandEqualSourceCounters'),
      counter: CounterKindSchema,
    }),
    render: (effect) =>
      `Destroy each nonland permanent with mana value equal to the number of ${counterName(effect.counter)} counters on this land.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Forsaken City: upkeep optional exile from hand to untap self. */
    schema: z.strictObject({
      kind: z.literal('mayExileHandCardToUntapSelf'),
    }),
    render: () => 'You may exile a card from your hand. If you do, untap this land.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Castle Locthwain: draw a card, then lose life equal to cards in hand. */
    schema: z.strictObject({
      kind: z.literal('drawAndLoseLifeEqualHandSize'),
    }),
    render: () => 'Draw a card, then you lose life equal to the number of cards in your hand.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Maze's End: fetch a Gate onto the battlefield, then win if you control 10+ differently named Gates. */
    schema: z.strictObject({
      kind: z.literal('searchGateAndWinIfTenDifferent'),
    }),
    render: () =>
      'Search your library for a Gate card, put it onto the battlefield, then shuffle. If you control ten or more Gates with different names, you win the game.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Next-spell-uncounterable utility land: the next spell you cast this turn can't be countered. */
    schema: z.strictObject({
      kind: z.literal('nextSpellCantBeCounteredThisTurn'),
    }),
    render: () => "The next spell you cast this turn can't be countered.",
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Port of Karfell / Tomb Fortress: mill N cards, then return a creature card from your graveyard to battlefield (tapped). */
    schema: z.strictObject({
      kind: z.literal('millAndReturnCreatureFromGraveyard'),
      millCount: z.int().min(1).max(10),
      tapped: z.literal(true).optional(),
    }),
    render: (effect) =>
      `Mill ${numberWord(effect.millCount)} cards, then return a creature card from your graveyard to the battlefield${effect.tapped === true ? ' tapped' : ''}.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Restless Anchorage: create N Map artifact tokens (CR 111.10r). */
    schema: z.strictObject({
      kind: z.literal('createMapToken'),
      count: z.int().min(1).max(4),
    }),
    render: (effect) =>
      effect.count === 1 ? 'Create a Map token.' : `Create ${numberWord(effect.count)} Map tokens.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Restless Cottage: exile up to one target card from a graveyard. */
    schema: z.strictObject({
      kind: z.literal('exileTargetGraveyardCard'),
      target: TargetSpecSchema,
    }),
    render: () => 'Exile up to one target card from a graveyard.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInAGraveyard', 'targetCardInOpponentsGraveyard'],
      checkParams: () => [],
    },
    listings: { targetCount: true },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Urza's Mine, Urza's Power Plant, Urza's Tower conditional colorless mana production. */
    schema: z.strictObject({
      kind: z.literal('addManaUrzaTron'),
      requiredSubtypes: z.array(z.string().min(1).max(40)).min(2).max(2),
      bonusAmount: z.int().min(2).max(4),
    }),
    render: (effect) => {
      const [first, second] = effect.requiredSubtypes;
      const pips = '{C}'.repeat(effect.bonusAmount);
      return `Add {C}. If you control an Urza's ${first!} and an Urza's ${second!}, add ${pips} instead.`;
    },
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    listings: { mana: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'mana' },
  }),
  defineEffectKind({
    /** Three Tree City: choose a color and add mana of that color equal to creatures you control of the chosen type. */
    schema: z.strictObject({
      kind: z.literal('addManaChosenColorEqualChosenTypeCount'),
    }),
    render: () =>
      'Choose a color. Add an amount of mana of that color equal to the number of creatures you control of the chosen type.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    listings: { mana: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'mana' },
  }),
  defineEffectKind({
    /** Cori Mountain Monastery: exile the top card of your library; until end of your next turn, you may play it. */
    schema: z.strictObject({
      kind: z.literal('exileTopCardPlayUntilNextEndStep'),
    }),
    render: () =>
      'Exile the top card of your library. Until the end of your next turn, you may play that card.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Restless Vents: optional rummage ("You may discard a card. If you do, draw a card."). */
    schema: z.strictObject({
      kind: z.literal('mayDiscardThenDraw'),
      count: z.int().min(1).max(4),
    }),
    render: (effect) =>
      effect.count === 1
        ? 'You may discard a card. If you do, draw a card.'
        : `You may discard ${numberWord(effect.count)} cards. If you do, draw ${numberWord(effect.count)} cards.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Kor Haven: prevent all combat damage that would be dealt by target attacking creature this turn. */
    schema: z.strictObject({
      kind: z.literal('preventCombatDamageByTarget'),
      target: TargetSpecSchema,
    }),
    render: () => 'Prevent all combat damage that would be dealt by target attacking creature this turn.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Moonring Island: look at the top card of target player's library. */
    schema: z.strictObject({
      kind: z.literal('lookAtTopOfTargetLibrary'),
      target: TargetSpecSchema,
    }),
    render: () => "Look at the top card of target player's library.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer', 'targetOpponent'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
