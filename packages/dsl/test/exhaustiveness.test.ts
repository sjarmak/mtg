import { describe, expect, it } from 'vitest';
import {
  ABILITY_KINDS,
  abilityLineReminder,
  assertNever,
  CARD_KINDS,
  ALL_EFFECT_KINDS,
  EFFECT_KINDS,
  exampleCard,
  KEYWORD_ABILITY_KINDS,
  KEYWORDS,
  LEGAL_TARGETS,
  KEYWORD_PRINT_NAMES,
  MODEL_TRIGGER_CONDITIONS,
  oracleRows,
  STATIC_MODIFICATION_KINDS,
  STATIC_SCOPES,
  TARGET_KINDS,
  TRIGGER_CONDITIONS,
  TRIGGER_PRINT_TEMPLATES,
  VIOLATION_CODES,
} from '@mtg/dsl';
import type {
  Ability,
  AbilityKindsCovered,
  Card,
  CardKindsCovered,
  Effect,
  AnyEffectKind,
  EffectKindsCovered,
  GrantableKeywordAbilitiesAreParameterless,
  KeywordAbility,
  KeywordAbilityKindsCovered,
  PricedEffectKindsAreEffectKinds,
  KeywordsCovered,
  StaticModification,
  StaticModificationsCovered,
  TargetKindsCovered,
} from '@mtg/dsl';

/**
 * These assignments are the compile-time guard: each alias resolves to
 * `true` only when the pinned vocabulary tuple and the schema-derived union
 * are mutually assignable. Adding an effect primitive to the schema without
 * adding it to ALL_EFFECT_KINDS (or vice versa) makes `npm run typecheck` fail
 * here, before any test runs. `pricedEffectKindsAreEffectKinds` is the one that
 * is one-directional: the priced half of the vocabulary must name only
 * primitives the schema carries, while the schema may carry primitives the
 * color pie has not ruled on.
 *
 * `grantableKeywordAbilitiesAreParameterless` is not a tuple-versus-union guard
 * at all — it holds a *shape* rule, that every keyword ability a `grantKeyword`
 * record may name is a bare `{ kind }` with no second field for that record to
 * lose. It is asserted here because this is where the aliases are spent.
 *
 * `abilityKindsCovered` is the one that matters while `mtg-bc2.132` is in
 * flight: `ABILITY_KINDS` grows one member per slice, and this assignment plus
 * the kernel's `assertNever` over `Ability['kind']` are what stop a kind being
 * added to the schema in one slice and to the engine in another.
 */
const effectKindsCovered: EffectKindsCovered = true;
const pricedEffectKindsAreEffectKinds: PricedEffectKindsAreEffectKinds = true;
const targetKindsCovered: TargetKindsCovered = true;
const cardKindsCovered: CardKindsCovered = true;
const keywordsCovered: KeywordsCovered = true;
const abilityKindsCovered: AbilityKindsCovered = true;
const staticModificationsCovered: StaticModificationsCovered = true;
const keywordAbilityKindsCovered: KeywordAbilityKindsCovered = true;
const grantableKeywordAbilitiesAreParameterless: GrantableKeywordAbilitiesAreParameterless = true;

/** Exhaustive maps: a missing arm is a compile error, not a runtime surprise. */
const EFFECT_IS_TARGETED: Record<AnyEffectKind, boolean> = {
  dealDamage: true,
  destroyPermanent: true,
  destroyAttachedPermanents: false,
  exchangeControl: false,
  pumpUntilEndOfTurn: true,
  drawCards: true,
  gainLife: true,
  counterSpell: false,
  createToken: false,
  tapPermanent: true,
  returnToHand: true,
  millCards: true,
  putCounters: true,
  exileTarget: true,
  revealHand: true,
  revealRandomCardFromHand: false,
  playRandomHandCardWithoutPayingManaCost: false,
  castCopiesOfCardsExiledThisResolutionWithoutPayingManaCosts: false,
  scry: false,
  surveil: false,
  proliferate: false,
  investigate: false,
  reorderTopLibrary: false,
  selectFromTopLibrary: false,
  separateTopLibraryIntoPiles: false,
  returnFromGraveyard: true,
  fight: true,
  petrifyCreature: true,
  addMana: false,
  createEmblem: false,
  shuffleLibrary: false,
  revealTopCards: false,
  revealTopCardToHand: false,
  putOnLibrary: true,
  // Its target is hand-authored only, so the generator-facing target row is
  // empty even though the exact card chooses a creature.
  putSourceAndTargetOnOwnersLibrariesThenShuffle: false,
  exileGraveyard: false,
  shuffleGraveyardIntoLibrary: false,
  searchLibrary: false,
  discardCards: true,
  chooseDiscard: true,
  loseLife: true,
  setLife: false,
  loseGame: false,
  winGame: false,
  preventCombatDamage: false,
  preventCombatDamageToYou: false,
  detainPermanent: false,
  chooseBlockersThisCombat: false,
  chooseFromGraveyard: false,
  chooseFromBattlefield: false,
  populate: false,
  createTokenCopyOfSelf: false,
  preventAllDamageToTarget: true,
  untapPermanent: true,
  untapPermanents: false,
  skipNextUntap: true,
  grantKeywordUntilEndOfTurn: true,
  gainControlUntilEndOfTurn: false,
  gainControl: false,
  addSubtype: false,
  targetPlayerGainsControlOfSelfPermanent: false,
  cantBeBlockedThisTurn: true,
  attacksYouThisTurnIfAble: true,
  // False, and this map is about `LEGAL_TARGETS` rather than about the type:
  // `sacrificeSelf` does carry a target, but it is `selfCreature` — a retained
  // referent (CR 115.6a), hand-authored, and generatable from nothing — so the
  // generatable row this map reads is empty.
  sacrificeSelf: false,
  // True, and squarely so: CR 701.17a's edict targets a player outright
  // (`targetPlayer` generatable, `targetOpponent` hand-authored), the opposite
  // case from the retained-referent row just above.
  sacrificePermanent: true,
  // False, and it is `sacrificeSelf`'s reason rather than the edict's: the kind
  // targets a creature outright, but its whole target list is hand-authored
  // (`EFFECT_RULES.setBasePtUntilEndOfTurn` states `generatableTargets: []`),
  // and the generatable row is what this map reads.
  setBasePtUntilEndOfTurn: false,
  returnSourceFromGraveyard: false,
  returnDepartedSourceToOwnerHand: false,
  putDepartedSourceOnTopOfOwnerLibrary: false,
  shuffleSourceIntoOwnerLibrary: false,
  returnSourceAuraAttached: false,
  regeneratePermanent: false,
  doubleSourceCounters: false,
  setColorsUntilEndOfTurn: false,
  attacksThisTurnIfAble: false,
  cantBlockThisTurn: true,
  blocksThisTurnIfAble: true,
  shuffleHandsAndGraveyardsIntoLibraries: false,
  exileHandsAndGraveyards: false,
  exileThisSpell: false,
  moveSourceLinkedExile: false,
  exileNonbasicGraveyardAndMatchingLibrary: false,
  eachPlayerNamesCardThenRevealsTop: false,
  nameNonlandCardAndExileMatchingOpponentZones: false,
  revealUntilCreatureCards: false,
  preventNextDamageToYouAndRetaliate: true,
  preventAllDamageToYouAndCreaturesYouControl: false,
  cantCastSpellsThisTurn: false,
  rollForLootBox: false,
  protectSpellsAndCreaturesFromSpellColorsThisTurn: false,
  changeSpellTargets: false,
  copySpell: false,
  copyNextInstantOrSorceryThisTurn: false,
  flipCoin: false,
  animateLandWhileSourceOnBattlefield: false,
  animateSourceUntilEndOfTurn: false,
  chooseFromRevealedHand: true,
  chooseFromHand: false,
};

function describeCard(card: Card): string {
  switch (card.kind) {
    case 'creature':
      return `creature ${card.power}/${card.toughness}`;
    case 'instant':
      return 'instant';
    case 'sorcery':
      return 'sorcery';
    case 'artifact':
      return 'artifact';
    case 'land':
      return `land ${card.basicLandType}`;
    case 'planeswalker':
      return `planeswalker ${String(card.startingLoyalty)}`;
    case 'battle':
      return `battle ${String(card.defense)}`;
    case 'enchantment':
      return 'enchantment';
    default:
      return assertNever(card, 'describeCard');
  }
}

describe('vocabulary exhaustiveness', () => {
  it('holds the compile-time coverage assertions', () => {
    expect([
      effectKindsCovered,
      pricedEffectKindsAreEffectKinds,
      targetKindsCovered,
      cardKindsCovered,
      keywordsCovered,
      abilityKindsCovered,
      staticModificationsCovered,
      keywordAbilityKindsCovered,
      grantableKeywordAbilitiesAreParameterless,
    ]).toEqual([true, true, true, true, true, true, true, true, true]);
  });

  it('has no duplicate vocabulary entries', () => {
    for (const tuple of [
      EFFECT_KINDS,
      TARGET_KINDS,
      CARD_KINDS,
      KEYWORDS,
      ABILITY_KINDS,
      STATIC_SCOPES,
      STATIC_MODIFICATION_KINDS,
      KEYWORD_ABILITY_KINDS,
      TRIGGER_CONDITIONS,
      VIOLATION_CODES,
    ]) {
      expect(new Set<string>(tuple).size).toBe(tuple.length);
    }
  });

  it('gives every effect kind a targeting rule and every keyword a printed name', () => {
    for (const kind of ALL_EFFECT_KINDS) {
      expect(LEGAL_TARGETS[kind], kind).toBeDefined();
      const targeted = EFFECT_IS_TARGETED[kind];
      expect(LEGAL_TARGETS[kind].length > 0, kind).toBe(targeted);
      for (const target of LEGAL_TARGETS[kind]) {
        expect(TARGET_KINDS).toContain(target);
      }
    }
    for (const keyword of KEYWORDS) {
      expect(KEYWORD_PRINT_NAMES[keyword], keyword).toBeTruthy();
    }
  });

  it('narrows card kinds exhaustively', () => {
    const seen = new Set(CARD_KINDS.map((kind) => kind));
    expect(seen.size).toBe(CARD_KINDS.length);
    const land: Card = {
      kind: 'land',
      id: 'x-forest',
      name: 'Forest',
      rarity: 'common',
      set: { code: 'XXX', collectorNumber: 1 },
      colors: [],
      supertypes: ['basic'],
      subtypes: [],
      keywords: [],
      effects: [],
      abilities: [],
      costReduction: null,
      basicLandType: 'Forest',
      producesMana: ['G'],
    };
    expect(describeCard(land)).toBe('land Forest');
  });

  it('assertNever throws when a variant escapes validation', () => {
    const rogue = { kind: 'contraption' } as unknown as Card;
    expect(() => describeCard(rogue)).toThrow(/unhandled variant/);
  });

  it('every effect variant is constructible from the pinned vocabulary', () => {
    const samples: Effect[] = [
      { kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } },
      { kind: 'destroyPermanent', target: { kind: 'targetCreature' } },
      { kind: 'pumpUntilEndOfTurn', power: 1, toughness: 1, target: { kind: 'targetCreature' } },
      { kind: 'drawCards', count: 1, target: { kind: 'noTarget' } },
      { kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } },
      { kind: 'counterSpell' },
      { kind: 'changeSpellTargets' },
      { kind: 'copySpell', spellFilter: { cardTypes: ['instant', 'sorcery'] } },
      { kind: 'copyNextInstantOrSorceryThisTurn' },
      {
        kind: 'createToken',
        count: 1,
        token: { name: 'T', power: 1, toughness: 1, colors: [], subtypes: [], keywords: [] },
      },
      { kind: 'populate' },
      { kind: 'tapPermanent', target: { kind: 'targetCreature' } },
      { kind: 'returnToHand', target: { kind: 'targetCreature' } },
      { kind: 'millCards', count: 1, target: { kind: 'noTarget' } },
      { kind: 'putCounters', counter: 'plusOnePlusOne', count: 1, target: { kind: 'targetCreature' } },
      { kind: 'exileTarget', target: { kind: 'targetCreature' } },
      { kind: 'revealHand', target: { kind: 'targetOpponent' } },
      { kind: 'revealRandomCardFromHand', target: { kind: 'triggeringPlayer' } },
      {
        kind: 'playRandomHandCardWithoutPayingManaCost',
        target: { kind: 'triggeringPlayer' },
      },
      { kind: 'castCopiesOfCardsExiledThisResolutionWithoutPayingManaCosts' },
      { kind: 'scry', count: 1 },
      { kind: 'surveil', count: 1 },
      { kind: 'proliferate' },
      { kind: 'investigate', count: 1 },
      { kind: 'reorderTopLibrary', count: 5 },
      {
        kind: 'selectFromTopLibrary',
        count: 3,
        filter: { cardTypes: ['instant', 'sorcery'] },
        optional: true,
        reveal: true,
        destination: 'hand',
        rest: 'bottom',
      },
      { kind: 'separateTopLibraryIntoPiles', count: 5 },
      {
        kind: 'returnFromGraveyard',
        scope: 'creatureCardsInPlayerGraveyard',
        target: { kind: 'targetPlayer' },
      },
      { kind: 'fight', target: { kind: 'targetCreatureYouDontControl' } },
      { kind: 'petrifyCreature', target: { kind: 'targetCreature' } },
      { kind: 'addMana', produces: ['G'], amount: 1 },
      {
        kind: 'createEmblem',
        emblem: {
          name: 'Mana Emblem',
          grantsManaAbility: {
            filter: { cardTypes: ['land'], subtypes: ['Swamp'] },
            produces: ['B'],
            amount: 4,
          },
        },
      },
      { kind: 'shuffleLibrary' },
      { kind: 'revealTopCards', count: 1 },
      { kind: 'revealTopCardToHand' },
      { kind: 'putOnLibrary', position: 'top', target: { kind: 'targetCreature' } },
      {
        kind: 'putSourceAndTargetOnOwnersLibrariesThenShuffle',
        target: { kind: 'targetCreature' },
      },
      { kind: 'exileGraveyard', whose: 'each' },
      { kind: 'shuffleGraveyardIntoLibrary', includeSelf: true },
      { kind: 'searchLibrary', filter: { supertypes: ['basic'] }, destination: 'battlefield' },
      { kind: 'discardCards', count: 1, target: { kind: 'targetPlayer' } },
      { kind: 'chooseDiscard', count: 1, target: { kind: 'targetOpponent' } },
      { kind: 'loseLife', amount: 2, target: { kind: 'targetOpponent' } },
      { kind: 'setLife', amount: 10 },
      { kind: 'preventCombatDamage' },
      { kind: 'preventCombatDamageToYou' },
      { kind: 'detainPermanent', target: { kind: 'targetCreatureOpponentControls' } },
      { kind: 'chooseBlockersThisCombat' },
      {
        kind: 'chooseFromGraveyard',
        whose: 'you',
        filter: { cardTypes: ['creature'] },
        destination: 'hand',
      },
      {
        kind: 'chooseFromBattlefield',
        filter: { cardTypes: ['creature'] },
        destination: 'hand',
      },
      {
        kind: 'chooseFromRevealedHand',
        target: { kind: 'targetOpponent' },
        filter: { cardTypes: ['instant', 'sorcery'] },
        outcome: { kind: 'mayCastWithoutPayingManaCost' },
      },
      { kind: 'chooseFromHand', cardKind: 'basicLand', entersTapped: true },
      { kind: 'preventAllDamageToTarget', target: { kind: 'targetCreature' } },
      { kind: 'untapPermanent', target: { kind: 'targetPermanent' } },
      { kind: 'untapPermanents', upTo: 4, filter: { cardTypes: ['land'] } },
      { kind: 'skipNextUntap', target: { kind: 'targetCreature' } },
      { kind: 'grantKeywordUntilEndOfTurn', keyword: 'flying', target: { kind: 'targetCreature' } },
      { kind: 'cantBeBlockedThisTurn', target: { kind: 'targetCreature' } },
      { kind: 'attacksYouThisTurnIfAble', target: { kind: 'targetCreatureYouDontControl' } },
      { kind: 'sacrificeSelf', target: { kind: 'selfCreature' } },
      { kind: 'sacrificePermanent', target: { kind: 'targetOpponent' } },
      { kind: 'setBasePtUntilEndOfTurn', power: 1, toughness: 1, target: { kind: 'targetCreature' } },
      {
        kind: 'animateLandWhileSourceOnBattlefield',
        power: 4,
        toughness: 5,
        colors: ['G'],
        subtypes: ['Treefolk'],
        target: { kind: 'targetPermanent', filter: { subtypes: ['Forest'] } },
      },
      {
        kind: 'animateSourceUntilEndOfTurn',
        power: 2,
        toughness: 2,
        colors: ['W', 'U'],
        subtypes: ['Bird'],
        keywords: ['flying'],
        target: { kind: 'selfPermanent' },
      },
      { kind: 'returnSourceFromGraveyard', destination: 'hand' },
      { kind: 'returnDepartedSourceToOwnerHand' },
      { kind: 'putDepartedSourceOnTopOfOwnerLibrary' },
      { kind: 'shuffleSourceIntoOwnerLibrary' },
      { kind: 'returnSourceAuraAttached', target: { kind: 'targetCreatureYouDontControl' } },
      { kind: 'regeneratePermanent', target: { kind: 'equippedCreature' } },
      { kind: 'doubleSourceCounters', counter: 'plusOnePlusOne' },
      {
        kind: 'destroyAttachedPermanents',
        target: { kind: 'thatCreature' },
        filter: { subtypes: ['Equipment'] },
      },
      { kind: 'setColorsUntilEndOfTurn', colors: ['R'], target: { kind: 'targetCreature' } },
      { kind: 'attacksThisTurnIfAble', target: { kind: 'targetCreature' } },
      { kind: 'cantBlockThisTurn', target: { kind: 'targetCreature' } },
      { kind: 'blocksThisTurnIfAble', target: { kind: 'targetCreature' } },
      { kind: 'shuffleHandsAndGraveyardsIntoLibraries' },
      { kind: 'exileHandsAndGraveyards' },
      { kind: 'loseGame', target: { kind: 'targetPlayer' } },
      { kind: 'winGame' },
      { kind: 'exileThisSpell' },
      { kind: 'moveSourceLinkedExile', destination: 'hand' },
      {
        kind: 'exileNonbasicGraveyardAndMatchingLibrary',
        target: { kind: 'targetPlayer' },
      },
      { kind: 'eachPlayerNamesCardThenRevealsTop' },
      {
        kind: 'nameNonlandCardAndExileMatchingOpponentZones',
        target: { kind: 'targetOpponent' },
      },
      { kind: 'revealUntilCreatureCards', count: 1 },
      {
        kind: 'preventNextDamageToYouAndRetaliate',
        amount: { kind: 'chosenX' },
        target: { kind: 'targetPlayerOrPlaneswalker' },
      },
      { kind: 'gainControlUntilEndOfTurn', target: { kind: 'targetCreature' } },
      { kind: 'gainControl', target: { kind: 'targetCreature' } },
      { kind: 'addSubtype', subtype: 'Vampire', target: { kind: 'thatCreature' } },
      {
        kind: 'targetPlayerGainsControlOfSelfPermanent',
        target: { kind: 'targetOpponent' },
      },
      { kind: 'preventAllDamageToYouAndCreaturesYouControl' },
      {
        kind: 'cantCastSpellsThisTurn',
        players: 'eachOpponent',
      },
      {
        kind: 'rollForLootBox',
        bronze: { name: 'T', power: 1, toughness: 1, colors: [], subtypes: [], keywords: [] },
        silver: { name: 'T', power: 1, toughness: 1, colors: [], subtypes: [], keywords: [] },
        gold: { name: 'T', power: 1, toughness: 1, colors: [], subtypes: [], keywords: [] },
      },
      {
        kind: 'protectSpellsAndCreaturesFromSpellColorsThisTurn',
        colors: ['U', 'B'],
      },
      {
        kind: 'flipCoin',
        winEffects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
      },
      {
        kind: 'exchangeControl',
        target: { kind: 'targetCreature', count: 2, minimum: 2 },
      },
      { kind: 'createTokenCopyOfSelf' },
    ];
    expect(samples.map((e) => e.kind).sort()).toEqual([...ALL_EFFECT_KINDS].sort());
  });

  it('every ability variant is constructible from the pinned vocabulary', () => {
    const samples: Ability[] = [
      {
        kind: 'static',
        scope: 'otherCreaturesYouControl',
        subtype: 'Merfolk',
        modification: { kind: 'statBonus', power: 1, toughness: 1 },
      },
      {
        kind: 'triggered',
        condition: 'selfEnters',
        effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
      },
      {
        kind: 'activated',
        cost: {
          mana: { generic: 1, W: 0, U: 0, B: 0, R: 1, G: 0, hasX: false },
          tapSelf: true,
          sacrificeSelf: false,
        },
        effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
      },
      {
        kind: 'staticPlayerRule',
        players: 'eachOpponent',
        rule: 'cantAttackWithCreaturesIfCastSpellThisTurn',
      },
      {
        kind: 'staticGameRule',
        rule: 'controllerCantLoseAndOpponentsCantWin',
      },
      {
        kind: 'staticActivationRule',
        rule: 'chosenNameNonManaAbilitiesCantActivate',
      },
      {
        kind: 'stateTriggered',
        condition: { kind: 'controllerControlsNoPermanentWithCounter', counter: 'phylactery' },
        effects: [{ kind: 'sacrificeSelf', target: { kind: 'selfCreature' } }],
      },
      {
        kind: 'staticBundle',
        scope: 'otherCreaturesYouControl',
        subtype: 'Vampire',
        includeSelf: true,
        enabledWhile: { kind: 'controllerTopLibraryHasColor', color: 'B' },
        modifications: [
          { kind: 'statBonus', power: 2, toughness: 1 },
          { kind: 'grantKeyword', keyword: 'flying' },
        ],
      },
    ];
    expect(samples.map((ability) => ability.kind).sort()).toEqual([...ABILITY_KINDS].sort());
  });

  it('gives every trigger condition a printed template', () => {
    for (const condition of MODEL_TRIGGER_CONDITIONS) {
      expect(TRIGGER_PRINT_TEMPLATES[condition], condition).toContain('{name}');
    }
    expect(TRIGGER_PRINT_TEMPLATES.controlledCreatureAttacksAlone).toContain(
      'a creature you control attacks alone',
    );
  });

  it('every static modification is constructible from the pinned vocabulary', () => {
    const samples: StaticModification[] = [
      { kind: 'statBonus', power: 1, toughness: 1 },
      { kind: 'grantKeyword', keyword: 'vigilance' },
      {
        kind: 'grantKeywordAbilities',
        grants: [
          { kind: 'keyword', keyword: 'flying' },
          { kind: 'protection', quality: { kind: 'color', color: 'B' } },
        ],
      },
      {
        kind: 'grantTriggeredAbility',
        ability: {
          kind: 'triggered',
          condition: 'beginningOfYourUpkeep',
          effects: [{ kind: 'sacrificeSelf', target: { kind: 'selfCreature' } }],
        },
      },
      { kind: 'definePt', countOf: 'graveyardCardTypesEach', powerOffset: 0, toughnessOffset: 1 },
      {
        kind: 'statBonusPer',
        power: 0,
        toughness: 1,
        each: { kind: 'landsWithSubtype', subtype: 'Mountain', whose: 'you' },
      },
      { kind: 'statBonusPerColor', power: 1, toughness: 0 },
      { kind: 'addSubtype', subtype: 'Island' },
      { kind: 'grantAnyColorManaAbility' },
      { kind: 'doubleDamage' },
      { kind: 'doubleLifeGain' },
      { kind: 'doublePlusOnePlusOneCountersOnCreaturesYouControl' },
      { kind: 'discardedByOpponentEntersBattlefield' },
      { kind: 'cantAttack' },
      { kind: 'cantBlock' },
      { kind: 'cantBeBlocked' },
      { kind: 'attacksEachCombatIfAble' },
      { kind: 'mustBeBlockedIfAble' },
      { kind: 'blockOnlyCreaturesWithKeyword', keyword: 'flying' },
      { kind: 'cantBeBlockedBySubtype', subtype: 'Wall' },
      { kind: 'cantBeBlockedByFilter', blocker: { keywords: ['vigilance'] } },
      { kind: 'cantBeBlockedByLowerPowerThanSource' },
      { kind: 'cantAttackOrBlock' },
      { kind: 'cantAttackOrBlockAlone' },
      {
        kind: 'cantAttackWithoutAnyOf',
        anyOf: [{ kind: 'keyword', keyword: 'flying' }],
      },
      { kind: 'canBlockAnyNumber' },
      { kind: 'canAttackAsThoughNoDefender' },
      { kind: 'preventDamageToSelfAndRemoveCounters', counter: 'plusOnePlusOne' },
      { kind: 'preventCombatDamage' },
      { kind: 'damageCannotReduceControllerLifeBelow', minimum: 7 },
    ];
    expect(samples.map((modification) => modification.kind).sort()).toEqual(
      [...STATIC_MODIFICATION_KINDS].sort(),
    );
  });

  /**
   * mtg-josx: every `KeywordAbility` kind is constructible from the pinned
   * vocabulary (the same shape the effect and ability tests above already
   * check), *and* the row it prints carries a reminder. The second half is
   * the guard this bead exists to add — `keywordAbilityKindsCovered` above
   * only proves the tuple and the schema union agree on which kinds exist; a
   * eighth kind could be added to both and still print with no explanation the
   * way the original five once did. One card per kind, built by overriding
   * `exampleCard`'s creature the same way `reminder.test.ts` already does for
   * flat keywords, so the row each assertion reads is the row the real
   * renderer would print rather than a hand-typed string that could drift
   * from it.
   */
  it('every keyword ability variant is constructible and prints with a reminder', () => {
    const base = exampleCard('slc-skywatch-sentinel');
    const samples: KeywordAbility[] = [
      { kind: 'defender' },
      { kind: 'landwalk', landType: 'Island' },
      { kind: 'hexproof' },
      { kind: 'indestructible' },
      { kind: 'protection', quality: { kind: 'color', color: 'W' } },
      { kind: 'doubleStrike' },
      { kind: 'shroud' },
      { kind: 'flash' },
      { kind: 'intimidate' },
      { kind: 'infect' },
      { kind: 'changeling' },
      { kind: 'unleash' },
      { kind: 'cascade' },
      { kind: 'artifactAffinity' },
    ];
    expect(samples.map((ability) => ability.kind).sort()).toEqual([...KEYWORD_ABILITY_KINDS].sort());

    for (const ability of samples) {
      const card: Card = { ...base, keywords: [], keywordAbilities: [ability] };
      const rows = oracleRows(card);
      const printed = rows.find((row) => abilityLineReminder(row.text) !== null);
      expect(
        printed,
        `${ability.kind} printed no row with a reminder; rows were ${rows.map((r) => r.text).join(' | ')}`,
      ).toBeDefined();
    }
  });
});
