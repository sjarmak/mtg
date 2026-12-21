/**
 * The pinned slice vocabulary.
 *
 * These literal tuples are the single source of truth for every enumerated
 * value in DSL v0. The kernel enforces exactly what this vocabulary can
 * express (the co-design invariant): nothing outside these lists is
 * generatable, transpilable, or playable.
 */
import { z } from 'zod';

export const COLORS = ['W', 'U', 'B', 'R', 'G'] as const;
export const ColorSchema = z.enum(COLORS);
export type Color = z.infer<typeof ColorSchema>;

/** Mana a source may add. `C` is colorless mana, never a generic cost. */
export const MANA_COLORS = [...COLORS, 'C'] as const;
export const ManaColorSchema = z.enum(MANA_COLORS);
export type ManaColor = z.infer<typeof ManaColorSchema>;

/** WUBRG print order; every color list the DSL emits is sorted by this. */
export const COLOR_ORDER: Readonly<Record<Color, number>> = { W: 0, U: 1, B: 2, R: 3, G: 4 };

export const COLOR_WORDS: Readonly<Record<Color, string>> = {
  W: 'white',
  U: 'blue',
  B: 'black',
  R: 'red',
  G: 'green',
};

export const KEYWORDS = [
  'flying',
  'vigilance',
  'haste',
  'trample',
  'deathtouch',
  'lifelink',
  'menace',
  'reach',
  'firstStrike',
] as const;
export const KeywordSchema = z.enum(KEYWORDS);
export type Keyword = z.infer<typeof KeywordSchema>;

/** Printed English for each keyword, lowercase; renderers capitalize as needed. */
export const KEYWORD_PRINT_NAMES: Readonly<Record<Keyword, string>> = {
  flying: 'flying',
  vigilance: 'vigilance',
  haste: 'haste',
  trample: 'trample',
  deathtouch: 'deathtouch',
  lifelink: 'lifelink',
  menace: 'menace',
  reach: 'reach',
  firstStrike: 'first strike',
};

/**
 * The ten kinds of `card.ts`'s `KeywordAbility` — the keyword-shaped grants
 * whose rules consequences are wider than layer-6's flat evergreen
 * vocabulary above, so they carry their own printed line rather than joining
 * the comma-separated `KEYWORDS` one. This tuple does not derive
 * `KeywordAbilitySchema`, the way `KEYWORDS` derives `KeywordSchema` above:
 * `card.ts` is downstream of this file, so a schema built here would be a
 * schema for a type not yet declared. `exhaustive.ts`'s
 * `KeywordAbilityKindsCovered` is what keeps the two lists honest instead,
 * the same arrangement `STATIC_MODIFICATION_KINDS` already uses for
 * `StaticModification`, which lives one file away for the same reason.
 *
 * Every kind here needs a reminder the day a card can print it —
 * `reminder.ts`'s `ABILITY_LINE_REMINDER_TEXT` and `protectionLineReminder`
 * are where mtg-josx wrote the first five in, and `exhaustiveness.test.ts`
 * is what fails when a kind ships unreminded. `doubleStrike` is the sixth and
 * it arrived that way (`mtg-zd0y`); `shroud` is the seventh (`mtg-nhyv.90`).
 *
 * **`doubleStrike` is here rather than in `KEYWORDS`, and the reason is the
 * generator rather than the rules.** It is a flat layer-6 keyword in real
 * Magic, exactly the way `firstStrike` beside it is, and by rules alone it
 * belongs in the tuple above. What that tuple costs is a color-pie row in
 * `@mtg/design-data`, an entry in every total `Record<Keyword, …>` the deck
 * evaluator holds, and — the one that decides it — a changed model answer
 * schema and a changed fill prompt. `KeywordSchema` reaches the model through
 * `grantKeyword`, so 143 of the 151 recorded calls in
 * `packages/setgen/fixtures/llm/` carry the nine names inside their schema
 * and 144 carry them inside their prompt; the fixture key is
 * `sha256(system, prompt, schema)`, so a tenth name strands every one of them
 * and the bill is a live paid run. Nothing in `KEYWORD_ABILITY_KINDS` is
 * model-visible at all, which is why six keywords already live here and why
 * the seventh does too. Moving either one up is a re-record, not an edit.
 */
export const KEYWORD_ABILITY_KINDS = [
  'defender',
  'landwalk',
  'hexproof',
  'indestructible',
  'protection',
  'doubleStrike',
  'shroud',
  'flash',
  'intimidate',
  'fear',
  'unleash',
  'infect',
  'changeling',
  'cascade',
  'artifactAffinity',
  'livingWeapon',
  'persist',
  'undying',
  'suspend',
  'evoke',
  'renown',
  'evolve',
  'annihilator',
  'dredge',
  'tribute',
  'haunt',
  'afflict',
  'crew',
  'morph',
  'graft',
  'hexproofFrom',
  'wither',
  'echo',
  'vanishing',
  'ninjutsu',
  'ward',
  'champion',
  'hideaway',
  'bushido',
  'toxic',
  'soulshift',
  'flanking',
  'shadow',
  'horsemanship',
  'skulk',
  'mentor',
  'training',
  'splitSecond',
  'forMirrodin',
  'jobSelect',
  'daybound',
  'nightbound',
  'ascend',
  'afterlife',
  'myriad',
  'mobilize',
  'offspring',
  'squad',
  'partner',
  'cumulativeUpkeep',
  'devour',
  'exploit',
  'foretell',
  'startYourEngines',
  'decayed',
  'madness',
  'disturb',
  'saddle',
  'dash',
  'mutate',
] as const;

/**
 * The keyword abilities a `grantKeyword` modification may name, on top of the
 * nine evergreen `KEYWORDS` above.
 *
 * A printed static ability grants a keyword to somebody *else* — "Other Knight
 * creatures you control get +1/+1 and have indestructible" (M11's Knight
 * Exemplar) — and until `mtg-nhyv.74` the seven kinds above could only be printed
 * by a card on itself, because the only field a `grantKeyword` record carries
 * is one name out of `KEYWORDS`. This tuple is the widening, and it remains
 * narrower than all seven because each omitted kind costs something
 * specific:
 *
 *  - `landwalk` and `protection` carry a field of their own — a land type, a
 *    color or a subtype — and a `grantKeyword` record has room for exactly one
 *    name. Granting either is a modification of its own shape, which is what
 *    `card.ts`'s `grantLandwalk` already is.
 *  - `defender` is a drawback, and every evaluator downstream reads a granted
 *    keyword as value accruing to the grant's controller (`@mtg/deckbuild`'s
 *    `keywordValue`, `@mtg/sim`'s `grantKeywordScore`). A lord that handed out
 *    Defender would score as an upgrade, and the fix is a sign table in two
 *    packages rather than a name in this tuple.
 *  - `hexproof` is source-proven by Ring of Evos Isle's temporary grant. It is
 *    included here because printed and resolving grants share one vocabulary.
 *  - `doubleStrike` is source-proven by Cleaver Riot's temporary grant. It is
 *    included here because printed and resolving grants share one vocabulary.
 *  - `shroud` is source-proven by M11's Whispersilk Cloak, which grants
 *    it to the equipped creature, and it is parameterless like indestructible.
 *
 * `exhaustive.ts`'s `GrantableKeywordAbilitiesAreParameterless` is what holds
 * the first bullet to a compile error rather than a convention: a kind added
 * here whose `KeywordAbility` carries a second field fails `npm run typecheck`.
 *
 * Nothing here is model-visible, and that is what makes a member cheap.
 * `ModelStaticModificationSchema` keeps the narrow `KeywordSchema`, and
 * `grantKeywordUntilEndOfTurn` is not inside `generatableEffects` at all, so it
 * reaches `ModelEffectSchema` no more than it reaches the static's. Measured
 * when `doubleStrike` landed: `grantKeywordUntilEndOfTurn` appeared in 0 of the
 * 151 recorded calls under `packages/setgen/fixtures/llm/` and `doubleStrike`
 * in 0, so the 143 whose answer schema carries the nine names keep hashing to
 * what they always did and the bill for widening this tuple was zero.
 */
export const GRANTABLE_KEYWORD_ABILITY_KINDS = [
  'indestructible',
  'doubleStrike',
  'shroud',
  'hexproof',
  'intimidate',
  'infect',
  'undying',
  'fear',
  'shadow',
  'skulk',
  'horsemanship',
] as const;

export type GrantableKeywordAbilityKind = (typeof GRANTABLE_KEYWORD_ABILITY_KINDS)[number];

/** Everything a `grantKeyword` modification may name: layer 6 plus the above. */
export const GRANTABLE_KEYWORDS = [...KEYWORDS, ...GRANTABLE_KEYWORD_ABILITY_KINDS] as const;
export const GrantableKeywordSchema = z.enum(GRANTABLE_KEYWORDS);
export type GrantableKeyword = z.infer<typeof GrantableKeywordSchema>;

/**
 * Printed English for everything grantable, lowercase, so one renderer prints
 * "have indestructible" from the same table it prints "have flying" from.
 * A second table rather than a widened `KEYWORD_PRINT_NAMES` because that one
 * is a total `Record<Keyword, string>` several callers rely on being exactly
 * the nine.
 */
export const GRANTABLE_KEYWORD_PRINT_NAMES: Readonly<Record<GrantableKeyword, string>> = {
  ...KEYWORD_PRINT_NAMES,
  indestructible: 'indestructible',
  doubleStrike: 'double strike',
  shroud: 'shroud',
  hexproof: 'hexproof',
  intimidate: 'intimidate',
  infect: 'infect',
  undying: 'undying',
  fear: 'fear',
  shadow: 'shadow',
  skulk: 'skulk',
  horsemanship: 'horsemanship',
};

/**
 * Which half of a permanent's characteristics a granted name lands in.
 *
 * One reader rather than a `KEYWORDS.includes` written out at each site: the
 * kernel splits `Characteristics.keywords` from `Characteristics.keywordAbilities`
 * (their rules consequences differ — the CR 704 sweep reads the second and
 * nothing else), so the decision is made once, here, and every downstream table
 * that prices or spells a grant asks the same question the layer walk asks.
 */
export function isGrantableKeywordAbilityKind(
  keyword: GrantableKeyword,
): keyword is GrantableKeywordAbilityKind {
  return (GRANTABLE_KEYWORD_ABILITY_KINDS as readonly string[]).includes(keyword);
}

/**
 * The effect kinds two tables outside this package are keyed by, and therefore
 * the tuple that cannot grow without their owners.
 *
 * `@mtg/design-data` builds `COLOR_PIE_SUBJECTS` as `[...KEYWORDS,
 * ...EFFECT_KINDS]` and its document schema *refuses to load* without a row per
 * subject, so a name added here is a package that throws on import until
 * somebody researches a sourced color-pie row for it. `@mtg/setgen`'s
 * `EFFECT_RANGES` is a total `Record<EffectKind, string>` of prompt text, so a
 * name added here is also a compile error in the fill prompt and a re-record of
 * every fixture keyed to it.
 *
 * Neither cost is about whether the kernel can run the effect, which is why
 * `UNPRICED_EFFECT_KINDS` below exists rather than this tuple simply growing.
 */
export const EFFECT_KINDS = [
  'dealDamage',
  'destroyPermanent',
  'pumpUntilEndOfTurn',
  'drawCards',
  'gainLife',
  'counterSpell',
  'createToken',
  'tapPermanent',
  'returnToHand',
  'millCards',
  'putCounters',
  /**
   * The three promoted by `mtg-q5yg`, appended in the order they were promoted.
   *
   * They were unpriced for one shared reason and it is recorded below: a pie row
   * and a prompt line, the second of which was believed to re-record every
   * fixture behind it. `mtg-fv5s` retired that half. A per-batch answer tier is
   * shown only to a batch whose slots name the new thing, and `vocabularySection`
   * has always printed a row only for a kind some slot in the batch offers, so a
   * batch that asks for none of this builds the bytes it always did — which
   * `answer-schema-freeze.test.ts` now checks rather than asserts in prose.
   *
   * What did not get cheaper is the pie row, and all three were paid for rather
   * than waived: `color-pie-2021.json` carries a designation line from the
   * source for each. `exileTarget`'s is inferred from the one entry the source
   * has for exiling a permanent on the battlefield, the way `destroyPermanent`'s
   * is inferred from 'Destroy target creature.'
   */
  'exileTarget',
  'scry',
  'returnFromGraveyard',
] as const;

/**
 * Effect kinds the kernel runs that no color-pie row prices and no prompt
 * describes.
 *
 * The split is a statement about two tables, not about the engine. Everything
 * that decides what an effect *does* — the schema union, `applyEffect`,
 * `renderEffect`, `legalTargetsFor`, the Forge mapping — is total over
 * `ALL_EFFECT_KINDS` and cannot tell the halves apart. What the halves decide
 * is whether the mechanical color pie has ruled on the kind and whether the
 * fill prompt has a range line for it. The first is research and the second was
 * believed to be a bill: a range line was thought to re-record every fixture
 * behind it, which made both questions a generation run's rather than a kernel
 * change's.
 *
 * Half of that is no longer true, and `mtg-q5yg` emptied the drawer down to one
 * member by acting on it. A range line is printed per *batch* — `EFFECT_RANGES`
 * is a table and `vocabularySection` prints a row only for a kind some slot in
 * the batch offers — and the answer schema is chosen per batch too, so the cost
 * of a promotion is borne by the batches that use it and by nothing else. What
 * survives is the research: `exileTarget`, `scry` and `returnFromGraveyard` each
 * moved up carrying a designation line from the source, and the one member left
 * here is the one no card wants yet rather than the one nobody researched.
 *
 * Nothing here is generatable. `MODEL_EFFECT_KINDS` is read off
 * `ModelEffectSchema`, which is built from the generatable halves alone, so the
 * exclusion is derived rather than asserted — and the wider
 * `ZoneReachingModelEffectSchema` a promoted kind reaches the model through is
 * still not this list, so promoting a kind and generating it stay two decisions.
 */
export const UNPRICED_EFFECT_KINDS = [
  /** Bounded, controller-only library ordering with a graveyard partition. */
  'surveil',
  'explore',
  'proliferate',
  'investigate',
  /** CR 701.30's hand-authored, non-targeting creature-token copy action. */
  'populate',
  /**
   * CR 707.2's source-copy instruction, retained as one hand-authored effect.
   *
   * This is not a token specification exposed to the model: the copiable
   * values come from the resolving ability's source card, including when that
   * permanent has left the battlefield. Keeping the effect outside the priced
   * vocabulary prevents independent generator access to source-copy creation.
   */
  'createTokenCopyOfSelf',
  /**
   * CR 701.16a's action, and the last of the four still waiting.
   *
   * The other three were promoted by `mtg-q5yg` once the per-batch tier made
   * the prompt line affordable; this one was left where it is, and the reason is
   * design rather than cost. A reveal is a rider. What it is a rider *to* — pick
   * one of the cards you just saw and exile it, or make its owner discard it —
   * needs a target kind that names a card in a hand, and no `TargetKind` does.
   * So the generatable form would be a spell whose whole text is "target
   * opponent reveals their hand", which is a blank the model would have to be
   * talked out of printing rather than one it could not print.
   *
   * It is also the one kind whose pie row would be free: the source's 'Looking
   * at opponent's hand' entry reads Primary blue / Secondary black, no
   * inference needed. The row is not written, because a row exists to price a
   * card somebody wants and nobody wants this one yet.
   */
  'revealHand',
  /**
   * CR 701.16a over one uniformly selected card in a hidden hand.
   *
   * This is not `revealHand` with a smaller count: the subset is chosen by the
   * rules rather than by a player, so the seeded kernel RNG is part of the
   * effect's semantics. Merfolk Spy is the first source-bound use. The effect
   * is hand-authored only because a random hidden-zone read is not a primitive
   * the generator has been taught to value or compose.
   */
  'revealRandomCardFromHand',
  /**
   * Reveal one uniformly selected card from an event-retained player's hand,
   * then play it by the card-type branch Wild Evocation prints. The branch is
   * one atomic hand-authored primitive because the selected hidden-zone object
   * must survive from the reveal into either a land move or a cast attempt.
   */
  'playRandomHandCardWithoutPayingManaCost',
  /**
   * CR 701.12's action, and the one member here that is unpriced for a third
   * reason: not cost, not missing research, but that the generator must not
   * reach it.
   *
   * A fight needs a creature body on the battlefield as its first fighter, so
   * it is legal only inside a triggered ability on a creature card, and
   * `RoleProfile.effectKinds` is `readonly EffectKind[]` — leaving it here
   * makes it unnameable in `ROLE_PROFILES` by the type system rather than by
   * discipline. That is the same containment `putCounters` has, arrived at from
   * the other direction: `putCounters` is absent from `ModelEffectSchema`, and
   * this is absent from that *and* from every slot menu that could ask for it.
   *
   * A pie row would not be free here and that is the smaller half of the
   * reason. Green's answer to a creature is a fight (Prey Upon, Epic Confront-
   * ation, Ram Through), and the row that would price it is `destroyPermanent`'s
   * — a row already flagged INFERRED because the primitive is coarser than the
   * canon. A second coarse row is not the way to give green removal; an
   * authored card is (`mtg-nz7r`).
   */
  'fight',
  /**
   * CR 605's mana ability, and the one member here that is unpriced because
   * the color pie has nothing to say about it.
   *
   * Every other kind in this vocabulary is a thing a spell does to the game;
   * this one is a thing that pays for spells. A pie row prices a card against
   * the five colors — "who gets to destroy a creature at common" — and mana
   * production is not a question of that shape: every color taps a land, green
   * and artifacts accelerate, and the rate is a curve decision made per set
   * rather than a color allowance. `EFFECT_RANGES` has the same problem in the
   * other direction: the range that matters is not "how many mana" but "on
   * what body, behind what cost", which is a slot's question.
   *
   * It is also the kind the generator most obviously must not reach. A mana
   * ability the model prints wrong is not a weak card, it is a broken format
   * — `{T}: Add {G}{G}{G}` on a one-drop is every game — and `checkAbilities`
   * cannot tell an accelerant from a mistake because telling them apart is a
   * question about the whole set's curve. So it stays hand-authored, exactly as `fight` does,
   * and for the same reason stated the other way round: `RoleProfile.effectKinds`
   * is `readonly EffectKind[]`, so leaving it here makes it unnameable in
   * `ROLE_PROFILES` by the type system rather than by discipline.
   */
  'addMana',
  /** Persistent command-zone objects are hand-authored and have no isolated price. */
  'createEmblem',
  'giveEmblem',
  /**
   * The library and graveyard vocabulary `mtg-n0to` added, appended as one
   * block in the order it was built.
   *
   * They are here rather than beside the priced halves for the reason the
   * docblock above gives, and for one more that is specific to them: a pie row
   * prices *an effect a card is built around*, and four of these five are
   * riders. A shuffle is what a search ends with, a reveal is what a look
   * begins with, a tuck is what a bounce becomes when the card should not come
   * straight back, and emptying a graveyard is a sideboard card's whole text.
   * Pricing a rider in the same table that prices `destroyPermanent` would put
   * a number on a clause rather than on a card.
   *
   * `searchLibrary` is the exception and it is unpriced for the opposite
   * reason: it is the most powerful primitive in this file — a tutor is a
   * consistency engine, and the color pie's ruling on one depends entirely on
   * what it may find. A row that priced "search your library" without the
   * filter would be a number that means nothing, and the filter is a card's
   * decision rather than a table's. It is also the one effect here that stops a
   * resolution to ask a question (`kernel/src/scry.ts`, named for the first
   * effect that had to pause one and now holding both), so admitting it to
   * the generator would hand the model a card whose cost is a decision space.
   */
  'shuffleLibrary',
  'revealTopCards',
  'putOnLibrary',
  'exileGraveyard',
  /**
   * The graveyard's other direction, unpriced for `searchLibrary`'s first
   * reason rather than its third: it stops no resolution and asks nobody
   * anything, but what it is worth is entirely a property of the deck around
   * it. A shuffle-back is a blank in a deck with no graveyard and the whole
   * engine in a deck built on one, and a single number in a pie row would be
   * wrong in both directions at once.
   */
  'shuffleGraveyardIntoLibrary',
  'searchLibrary',
  /**
   * The hand vocabulary `mtg-avg2` added, appended as one block: a discard the
   * hand's owner chooses, and a discard its opponent chooses after seeing it.
   *
   * They are here rather than beside the priced halves for the third reason
   * `searchLibrary`'s paragraph above states, and both of them have it: each
   * stops a resolution to ask a question, so admitting either to the generator
   * would hand the model a card whose cost is a decision space rather than a
   * number. The rider argument does not cover `discardCards` — Mind Rot is a
   * common in both M11 and M13 and is a card built around exactly this — and the
   * research argument might not either, but neither matters while the pause
   * does.
   *
   * `chooseDiscard` is `revealHand`'s missing second half, and its docblock
   * above names it exactly: "pick one of the cards you just saw and exile it, or
   * make its owner discard it — needs a target kind that names a card in a
   * hand, and no `TargetKind` does". This is that clause, and it is built the
   * way the reveal itself is rather than the way a target is: the card is named
   * by an `Action` the choosing seat submits mid-resolution, so no `TargetKind`
   * has to learn to name a card in a hidden zone and CR 115.1's targeting rules
   * are never involved. The blank `revealHand` would have printed as a generated
   * card is therefore still a blank, and the reason it stays unpriced is
   * unchanged.
   */
  'discardCards',
  'chooseDiscard',
  /**
   * The life vocabulary `mtg-vobp` added, appended as one block: life lost
   * without damage, a life total set outright, and a Fog.
   *
   * Unpriced, and each for a reason of its own rather than for one shared one.
   *
   * `loseLife` is the member the pie *does* rule on — draining is black's, and
   * the source's entry for it would write the row in an afternoon. It stays
   * here because of what the row would do to the generator rather than because
   * of what it would cost: life loss is `dealDamage` with every answer to
   * damage taken away. Protection, a prevention shield and an indestructible
   * blocker all sit between a burn spell and its work, and none of them sits
   * between a drain and its. So the two are not one effect priced twice, and a
   * model shown both at neighboring rates prints the strictly better half every
   * time. Pricing them apart is a set-design decision somebody has to make on
   * purpose; until somebody has, the generator is shown one of the pair.
   *
   * `setLife` is unpriced for `addMana`'s reason: the pie has nothing to say
   * about it. A row prices a card against the five colors, and a life total set
   * to seven is not a question of that shape — the same sentence is a gain at
   * three life and a loss at twenty, so its *sign* is not a property of the
   * card at all. `EFFECT_RANGES` fails on the same point from the other side:
   * the range that matters is not how large the number is but how it compares
   * to a life total nobody has read yet, which no range line can state.
   *
   * `preventCombatDamage` is unpriced because there is nothing here to price.
   * It is the one primitive in this file with no parameter and no target, so a
   * range line would have no range to name, and its whole worth is the moment
   * it is cast on — held for the right attack it is a removal spell, cast in a
   * main phase it is a blank, and neither number is a fact about the card. It
   * is also a kind the generator must not reach, for `addMana`'s sharper
   * reason: a set that prints Fog freely is a format where combat does not
   * resolve, and no per-card check can tell one Fog from six because that is a
   * question about the whole set.
   */
  'loseLife',
  'setLife',
  'setPlayerLifeTotal',
  'preventCombatDamage',
  /** Odric's one-combat permission to make the defending side's legal block declaration. */
  'chooseBlockersThisCombat',
  /**
   * A genuinely non-targeted graveyard choice, added by `mtg-7260`'s
   * library-and-graveyard lane: one card leaves a graveyard after a player
   * chooses it during resolution.
   *
   * `returnFromGraveyard` covers both scoped mass movement and one card named
   * by a graveyard-card target. `returnToHand` and `exileTarget` accept the same
   * public-zone targets. This primitive is not shorthand for those forms: a
   * targeted card is chosen earlier and can become illegal in response, while
   * this choice does not exist until resolution.
   *
   * Unpriced for `searchLibrary`'s third reason, stated in its paragraph above
   * and true here word for word: it stops a resolution to ask a question, so
   * admitting it to the generator would hand the model a card whose cost is a
   * decision space rather than a number. The pause is what keeps it here,
   * exactly as it keeps `discardCards` here beside a Mind Rot the pie has no
   * trouble pricing.
   *
   * **It is a choice and not a target.** A caller whose text says "target card"
   * is invalid at the architecture boundary even when the happy-path move is
   * identical. The hostile difference is load-bearing: a targeted object keeps
   * its chosen oid on the stack and fizzles after a graveyard-exile response;
   * this primitive asks from the cards that remain and may choose nothing.
   */
  'chooseFromGraveyard',

  /**
   * CR 615.1's other printed shape, aimed rather than blanket: "Until end of
   * turn, prevent all damage to target creature" (Dawn Charm's first mode).
   * `preventCombatDamage` above is the life block's Fog primitive and its own
   * docblock in `effects.ts` argues every widening away from it — amount,
   * recipient, the combat restriction. This is not that primitive grown a
   * field; it is the sibling CR 615 actually prints, so the two exist side by
   * side rather than one gaining a target parameter it was deliberately kept
   * without.
   *
   * Unpriced for the same reason `preventCombatDamage` is, sharpened: a
   * targeted, uncapped prevention is card advantage against exactly one
   * removal spell or one combat step, and which spell or which step is a
   * fact about the game state the model is never shown when it drafts a
   * card. A number here would be a number about a game the model cannot see.
   */
  'preventAllDamageToTarget',

  /**
   * CR 701.20a, the action `tapPermanent` has had a name for since the first
   * effect list and its counterpart has not.
   *
   * `effects.ts` argues the shape — why it is a kind and not a rider on the
   * tap, why its space is every permanent rather than every creature, and why
   * it leaves a `doesNotUntap` hold standing. What belongs here is the half
   * this tuple decides, and it is the one kind on this list that no research
   * would move: an untap has no price because its price is the board. The same
   * sentence is a ritual on a mana source, a Fog on a blocker, and nothing at
   * all on a permanent that was not tapped, and the model drafting a card is
   * shown no board. A pie row would have to name one of the three.
   */
  'untapPermanent',

  /**
   * Rewind's non-targeted resolution choice: select up to a bounded number of
   * matching permanents, then untap them. This is separate from the targeted
   * sibling because CR 115 legality, hexproof, and the time of choice differ.
   * It remains unpriced for the same board-dependent valuation reason.
   */
  'untapPermanents',

  /**
   * One permanent misses its controller's next untap step without being
   * tapped by this effect.
   *
   * This is deliberately not another rider on `tapPermanent`. Frost Breath
   * performs two instructions in one effect — tap now, then hold — while Wall
   * of Frost performs only the second against a creature combat already
   * tapped (or vigilance left untapped). Calling the tap primitive would
   * change the board immediately and make vigilance wrong.
   *
   * Unpriced and hand-authored: the value depends on whether the permanent is
   * tapped before that untap step, a board fact the generator does not see.
   */
  'skipNextUntap',

  /**
   * CR 613.1f, layer 6, for one turn: the combat trick the DSL could print the
   * arithmetic of but never the ability.
   *
   * `effects.ts` argues why it is a resolved effect rather than a duration on
   * the `grantKeyword` modification beside it. What this tuple decides is the
   * price, and there is none, for the reason its neighbor `pumpUntilEndOfTurn`
   * has one: two points of power is a magnitude, and a keyword is not. Trample
   * on a 1/1 is worth nothing and on a 7/7 is worth the game; deathtouch is
   * worth almost nothing on a creature nobody blocks and a removal spell on one
   * everybody must; haste is worth a turn or worth zero depending on what else
   * is on the board. Every one of those readings is a fact about a board the
   * model drafting the card is never shown, so a per-unit row on the pie would
   * have to pick one of them and be wrong about the rest.
   */
  'grantKeywordUntilEndOfTurn',

  /**
   * CR 509.1b for one turn, applied by a resolving effect rather than printed
   * as a static: "target creature can't be blocked this turn."
   *
   * The restriction itself already exists as a `StaticModification`
   * (`cantBeBlocked`, `ability-shape.ts`), and this is not a second spelling of
   * it. That one is a property of a permanent for as long as the permanent is
   * there — Tormented Soul is unblockable in every combat of every turn — and
   * this one is a fact about *this* turn that a Goblin tapped to create. The
   * two differ in the field that matters, duration, and duration is not a field
   * on a `StaticModification`: `hasCombatModification` answers by re-reading
   * the printed ability off the battlefield every time it is asked, so there is
   * nowhere in that query for "and only until the end of this turn" to live.
   * The kernel therefore keeps the turn-scoped ones in their own array
   * (`state.turnCombatRules`), cleaned at CR 514.2 beside the layer-6 grants,
   * which is the same relationship `grantKeywordUntilEndOfTurn` two entries up
   * has with the printed `grantKeyword` modification.
   *
   * Unpriced and hand-authored for `grantKeywordUntilEndOfTurn`'s reason: what
   * unblockability is worth is a fact about the body it lands on and the board
   * it lands in, and the model drafting a card is shown neither.
   */
  'cantBeBlockedThisTurn',

  /**
   * CR 509.1b for one turn, on the creature doing the blocking: "target
   * creature can't block this turn." This is the blocker-side restriction,
   * not `cantBeBlockedThisTurn`, whose subject is an attacker.
   *
   * Hand-authored for the same board-dependent reason as its attacker-side
   * sibling and retained in the same `turnCombatRules` lifetime host.
   */
  'cantBlockThisTurn',

  /**
   * CR 509.1c for one turn: one chosen creature, or a group fixed as the
   * effect resolves, blocks this turn if able. The requirement participates in
   * the joint declaration maximum with `mustBeBlockedIfAble`; it never creates
   * a block that a restriction forbids.
   *
   * Hand-authored because its value is entirely a property of the combat board
   * and because the model-facing schema must remain byte-identical.
   */
  'blocksThisTurnIfAble',

  /**
   * CR 508.1d for one turn, with the defender named: "target creature attacks
   * you this turn if able."
   *
   * Alluring Siren's line, and the "you" is what makes it a member of its own
   * rather than a duration on `attacksEachCombatIfAble`. That modification is a
   * requirement to attack *something*, and the creature's controller still
   * picks which of the legal defenders — a planeswalker included. This one
   * names the player: the requirement is satisfied only by an attack aimed at
   * the controller of the ability that imposed it, so a lured creature cannot
   * be pointed at one of that player's own planeswalkers instead. The kernel
   * fixes that player when the effect resolves, so a later control change does
   * not redirect the creature the Siren already compelled.
   *
   * The defender-neutral sibling is now `attacksThisTurnIfAble`, appended for
   * Incite. The block-side sibling is `blocksThisTurnIfAble`, whose
   * blocker-relative requirement joins the CR 509.1c joint maximum rather than
   * widening either attack requirement.
   */
  'attacksYouThisTurnIfAble',
  'blocksSourceThisTurnIfAble',
  'canBlockAdditionalCreatureThisTurn',
  'mustBeBlockedThisTurnIfAble',
  'watchCreatureDiesThisTurn',
  /** CR 509.1b pairwise block restriction: target creature can't block this creature this turn. */
  'cantBlockSourceThisTurn',
  /**
   * CR 701.17: the source sacrifices itself. Arc Runner (M11 123) and Ball
   * Lightning print it under a step trigger; Fling and its kin print it as a
   * cost, which is a different thing entirely.
   *
   * **Three fields in this repository are spelled `sacrificeSelf` and this is
   * the only one that is an effect.** The other two are activation *costs*:
   * `ActivationCost.sacrificeSelf` (`ability-shape.ts`), a boolean printed
   * before the colon and paid on activation (CR 601.2h), and the same field
   * pinned to `true` inside `FuseAbilitySchema` (`effects.ts`). A reader who
   * takes this member for one of those will break the cost path, which does
   * not go through the effect union at all.
   *
   * Unpriced rather than priced, for `preventCombatDamage`'s reason: a member
   * of `EFFECT_KINDS` is a slot the fill prompt offers and a row
   * `@mtg/design-data`'s color pie and `@mtg/setgen`'s `EFFECT_RANGES` must
   * price. "Sacrifice this creature" is a drawback rather than a payload, and
   * a generator that could choose it would be a generator that could print a
   * card whose whole text is killing itself.
   */
  'sacrificeSelf',
  /**
   * CR 701.17a: the edict. Not the source, and not the caster's choice — the
   * target player sacrifices one of their own creatures, and which one is a
   * decision the kernel routes to that player (`@mtg/kernel`'s
   * `PendingPermanentSacrifice`, `mtg-4g77`).
   *
   * Unpriced for a different reason than `sacrificeSelf`'s: this one is not a
   * drawback riding on a creature's own ability, it is a removal spell's whole
   * payload, and a color-pie row for it would be earned research like
   * `exileTarget`'s. It stays out of `EFFECT_KINDS` because it stays out of
   * `generatableEffects()` entirely (`validate/effects.ts`'s `EFFECT_RULES`
   * entry says so directly): `mtg-4g77`'s containment cut kept this hand-
   * authored only, the same cut `discardCards` v. `chooseDiscard` draws
   * elsewhere, so no fill prompt reads a range line for it yet and no batch
   * pays the pie-row bill until one asks to print it.
   */
  'sacrificePermanent',
  /**
   * CR 613.4b: the target creature's base power and toughness *become* the
   * printed numbers until end of turn. Diminish (M11 52) is the whole reason
   * this kind exists, and the reason it cannot be spelled as a pump is the
   * layer: a delta applies in 7c over whatever 7b left behind, so "base 1/1"
   * on a 5/5 is not `-4/-4`, and the two spellings diverge the moment a second
   * effect touches the creature. A 5/5 given base 1/1 and then +2/+2 is 3/3;
   * the same board written as `-4/-4` plus `+2/+2` is also 3/3 by accident,
   * and a 5/5 given base 1/1 and a lord's +1/+1 while a `statBonusPer` static
   * counts something is not. `packages/kernel/test/base-pt-layer.test.ts`
   * measures the divergence rather than asserting the layer.
   *
   * Unpriced, for `sacrificePermanent`'s reason rather than `sacrificeSelf`'s:
   * a member of `EFFECT_KINDS` is a slot the fill prompt offers and a row
   * `@mtg/design-data`'s color pie and `@mtg/setgen`'s `EFFECT_RANGES` must
   * price, and nothing has asked the generator to print a characteristic-
   * setting spell. Hand-authored only keeps every model-facing schema byte-
   * identical, which is what keeps the recorded LLM fixtures keyed
   * (`sha256(system, prompt, schema)`) and costs nothing to ship.
   */
  'setBasePtUntilEndOfTurn',
  /**
   * A source card returning itself from its owner's graveyard, with no choice
   * and therefore no target. Reassembling Skeleton and Firewing Phoenix are
   * the source-attested pair: the activated ability itself exists in the
   * graveyard, and its resolution moves that exact source object rather than a
   * card selected from a zone.
   *
   * Hand-authored only. A model-facing effect has no surrounding
   * `activationZone` field with which to make this meaningful, and admitting
   * the effect alone would let the generator print a sentence the ordinary
   * battlefield activation path cannot execute.
   */
  'returnSourceFromGraveyard',
  /**
   * Rancor's CR 400.7-sensitive return. The departure trigger retains the
   * exact graveyard incarnation that fired; resolution moves only that card,
   * never a later object with the same oid. Hand-authored only because its
   * surrounding trigger condition supplies the provenance the effect needs.
   */
  'returnDepartedSourceToOwnerHand',
  /**
   * Dark Revenant's CR 400.7-sensitive library placement. A dies trigger
   * retains the exact graveyard incarnation that fired; resolution puts only
   * that card on top of its owner's library. Hand-authored only because its
   * surrounding trigger supplies the source provenance the effect needs.
   */
  'putDepartedSourceOnTopOfOwnerLibrary',
  /**
   * Serra Avatar's exact-source graveyard action. The trigger retains the
   * incarnation that entered a graveyard; resolution moves that incarnation
   * to its owner's library and shuffles only when the move succeeds.
   * Hand-authored only because the source provenance comes from its paired
   * from-anywhere trigger.
   */
  'shuffleSourceIntoOwnerLibrary',
  /** CR 613.1e: overwrite one creature's colors until cleanup. */
  'setColorsUntilEndOfTurn',
  /** CR 508.1d: the creature must attack this turn, with no defender named. */
  'attacksThisTurnIfAble',
  /**
   * Time Reversal's table-wide CR 701.22 action. The plural name is the scope:
   * every player's hand and graveyard move into their library before that
   * library is shuffled. Keeping it distinct from the controller-only
   * `shuffleGraveyardIntoLibrary` prevents either primitive from growing a
   * field no other reviewed card uses.
   */
  'shuffleHandsAndGraveyardsIntoLibraries',
  /**
   * The resolving instant or sorcery leaves the stack for exile instead of
   * taking the normal post-resolution move to its owner's graveyard.
   * Hand-authored only: an effect this dependent on its surrounding spell has
   * no meaningful model-facing slot in isolation.
   */
  'exileThisSpell',
  /**
   * A permanent-scoped relation between an exile action and a later ability on
   * the same source. Hand-authored only: neither half has meaning as an
   * isolated generator slot, and exposing it without the paired source
   * lifecycle would let a model emit a reader with no writer.
   */
  'moveSourceLinkedExile',
  /**
   * Haunting Echoes' one-resolution relation between two zones. The first
   * move supplies the names the second search may find, so neither half is a
   * useful generator slot in isolation and a public remembered-name variable
   * would let unrelated effects retain resolution-local data. Kept as one
   * hand-authored capability for the same containment reason as the linked
   * exile primitive immediately above it.
   */
  'exileNonbasicGraveyardAndMatchingLibrary',
  /**
   * Conundrum Sphinx's APNAP name choice followed by the linked top-card
   * reveal and move. Hand-authored because its input is a decision rather than
   * a generator slot and its two phases have no meaning independently.
   */
  'eachPlayerNamesCardThenRevealsTop',
  'nameNonlandCardAndExileMatchingOpponentZones',
  'searchLibraryThenOwnerNamesCard',
  /**
   * Mass Polymorph's linked library walk. Hand-authored because an unbounded
   * public reveal and a resolution-relative count are not generator slots.
   */
  'revealUntilCreatureCards',
  'revealTopCardsToHandMatching',
  'revealTopCardToHandIfMatching',
  'exileTopCardsMayPlay',
  'exileTopCardsPutOntoBattlefield',
  'canAttackThisTurnAsThoughNoDefender',
  /**
   * CR 613.1b for one turn: the resolving object's controller controls the
   * chosen creature until cleanup. Act of Treason is the measured case and
   * composes this layer-2 fact with the separate untap and haste primitives;
   * keeping those actions separate avoids a card-shaped control effect.
   *
   * Hand-authored only. A control change is neither a fixed gift nor a fixed
   * answer without the board and sacrifice outlets around it, so exposing it
   * as an isolated generated slot would require a set-level valuation policy
   * that no effect range can supply.
   */
  'gainControlUntilEndOfTurn',
  /**
   * CR 611.2a and 613.1b: the targeted player gains control of the permanent
   * whose ability is resolving, for as long as that battlefield incarnation
   * remains. Jinxed Idol is the measured card; the player is a real CR 115
   * target while the permanent is a retained source relation.
   *
   * Hand-authored only. Whether giving away a permanent is an advantage or a
   * drawback depends on the whole permanent and board, neither of which an
   * isolated generator effect slot is shown.
   */
  'targetPlayerGainsControlOfSelfPermanent',
  /**
   * Safe Passage's turn-long CR 615 shield. It protects the resolving spell's
   * controller and that player's creatures without targeting either, and the
   * creature membership is read when damage would be dealt rather than when
   * the spell resolves.
   *
   * Hand-authored only for Fog's set-level reason: the value is the attack or
   * burn spell it answers, a board state the generator is never shown, and a
   * set allowed to print these freely can make combat fail to resolve.
   */
  'preventAllDamageToYouAndCreaturesYouControl',
  /**
   * Silence's CR 601 rule change: each opponent of the resolving spell's
   * controller cannot begin casting another spell before cleanup.
   *
   * This is not a counter and not a CR 613 continuous effect. Spells already
   * on the stack remain there, while the rule is consulted at the casting
   * legality seam and expires with the turn. Hand-authored only: its value is
   * entirely timing-dependent, and exposing it as an isolated generator slot
   * would let a model print a lock without seeing the game it locks.
   */
  'cantCastSpellsThisTurn',
  /**
   * A d20 plus a printed bonus picks one of three stated token specs, and a
   * natural 1 gives one popularity instead. Hand-authored only: the payoff is
   * a set's own reward ladder, which an isolated generator slot cannot price.
   */
  'rollForLootBox',
  /**
   * Autumn's Veil's two linked turn rules. The named colors describe spell
   * sources: those spells cannot counter this effect's controller's spells or
   * target creatures that player controls. Abilities are deliberately outside
   * the effect.
   *
   * Hand-authored only. Its value is the interaction held by another player,
   * which the generator's isolated effect slot cannot see or price.
   */
  'protectSpellsAndCreaturesFromSpellColorsThisTurn',
  /** CR 115.7: optionally replace any legal subset of a target spell's targets. */
  'changeSpellTargets',
  /** CR 707.10: copy a target spell without casting it, then optionally retarget it. */
  'copySpell',
  /** One-shot turn trigger: copy the next instant or sorcery you cast, then optionally retarget it. */
  'copyNextInstantOrSorceryThisTurn',
  /**
   * CR 705's public random procedure with typed success and failure branches.
   * Its value is entirely the instructions it gates, so teaching the generator
   * to compose probabilistic cards remains a separate balance decision.
   */
  'flipCoin',
  /**
   * Dark Tutelage's linked hidden-zone instruction: reveal the current top
   * card and move that exact card to the controller's hand. Hand-authored only
   * because a library card is neither a CR 115 target nor a standalone slot a
   * generator can price; the reveal and move are meaningful only together.
   */
  'revealTopCardToHand',
  /**
   * Descendants' Path's linked reveal: the top card, a free cast when it is a creature card sharing
   * a creature type with a creature you control, otherwise (or if uncast) the library's bottom.
   * Hand-authored only: the revealed card is no CR 115 target and the cast decision is its own.
   */
  'revealTopCardMayCastSharingType',
  'exileTopWithLinkedSpirit',
  /**
   * CR 615.1's depleting prevention shield with a linked consequence.
   * Vengeful Archon fixes the protected player when the ability resolves,
   * spends a numeric pool across later damage events, and deals exactly what
   * this shield prevented to the player or planeswalker chosen on activation.
   *
   * Hand-authored only. The amount, retained target, source attribution, and
   * turn duration are one stateful contract; exposing one isolated slot to the
   * generator would provide neither enough context to price it nor a safe way
   * to compose its two linked halves.
   */
  'preventNextDamageToYouAndRetaliate',
  'preventNextDamage',
  /**
   * A resolved ability's source-bound land animation. Awakener Druid is the
   * first card to exercise it: layer 4 adds creature and a creature subtype
   * without removing land or Forest, layer 5 sets color, and layer 7b sets
   * base power/toughness. All records end with the source incarnation.
   *
   * Hand-authored only. The linked duration and three-layer bundle are not an
   * isolated effect slot the generator can safely price or compose.
   */
  'animateLandWhileSourceOnBattlefield',
  /**
   * The five RTR Keyrunes' source-bound, end-of-turn animation. Layer 4 keeps
   * artifact and adds creature while replacing creature subtypes, layer 5
   * sets colors, layer 6 grants the printed keywords, and layer 7b sets base
   * power/toughness. The source incarnation and cleanup step bound the result.
   *
   * Hand-authored only. Exposing this bundle as an isolated model slot would
   * let generated artifacts acquire a combat body the surrounding card was
   * never priced or authored to support.
   */
  'animateSourceUntilEndOfTurn',
  'animateTargetLands',
  /**
   * CR 611.2a and 613.1b without an expiry instruction: the resolving
   * controller gains control of one creature for that battlefield
   * incarnation. Hand-authored because an indefinite theft effect cannot be
   * priced without the surrounding board and sacrifice outlets.
   */
  'gainControl',
  /**
   * CR 205.3 and 613.1d: add one subtype to a chosen or retained creature for
   * that battlefield incarnation. Hand-authored because a subtype grant's
   * value is set-level tribal policy rather than an isolated effect price.
   */
  'addSubtype',
  /** Return this Aura card and attach that same incarnation to the chosen host. */
  'returnSourceAuraAttached',
  /** CR 701.15: create a one-use regeneration shield on a retained permanent. */
  'regeneratePermanent',
  'cantBeRegeneratedThisTurn',
  'takeExtraTurn',
  'givePoisonCounters',
  /** A targeted game loss, hand-authored because it has no stable set-design price. */
  'loseGame',
  'creaturesAttackSourceNextTurnIfAble',
  'creatureAttacksSourceNextTurnIfAble',
  /** An alternate win, hand-authored because its condition defines the card. */
  'winGame',
  /** Double one named counter kind on the resolving ability's source. */
  'doubleSourceCounters',
  'reorderTopLibrary',
  'selectFromTopLibrary',
  'separateTopLibraryIntoPiles',
  /** Destroy the live filtered attachments of one earlier creature referent. */
  'destroyAttachedPermanents',
  /**
   * CR 701.10's atomic exchange of two targeted creatures. Hand-authored
   * because its value is the difference between two live boards, not a stable
   * isolated effect price.
   */
  'exchangeControl',
  /**
   * A mandatory, non-targeted choice of one permanent the resolving object's
   * controller controls. The choice is made during resolution, so it cannot be
   * encoded as `returnToHand` with a target without changing the response
   * window. `TargetFilter` supplies the current battlefield characteristics;
   * the only source-attested destination is its owner's hand.
   *
   * Hand-authored only for the same reason as `chooseFromGraveyard`: resolving
   * it suspends the event stream for a player decision, whose value is a fact
   * about the live board rather than a number the generator can price.
   */
  'chooseFromBattlefield',
  /**
   * Void Stalker's source-and-target tuck, one atomic instruction because all
   * successful moves precede every affected-library shuffle. Splitting it into
   * ordinary tucks and shuffles would either expose an ordered intermediate
   * library or lose the target owner's library when control and ownership
   * differ. Hand-authored only; the generator has no reason to compose a
   * source-incarnation-sensitive multi-owner effect without the surrounding
   * activated ability.
   */
  'putSourceAndTargetOnOwnersLibrariesThenShuffle',
  /** Exile the pre-move cohort of every card in every hand and graveyard. */
  'exileHandsAndGraveyards',
  /**
   * A filtered decision over a hand this same instruction reveals, linked to
   * either an exact-card free cast or a same-name purge. Hand-authored because
   * it suspends resolution on hidden information and neither linked outcome is
   * an isolated effect the generator can price safely.
   */
  'chooseFromRevealedHand',
  /** Xathrid Gorgon's permanent, target-incarnation-bound transformation. */
  'petrifyCreature',
  /** Cast virtual copies of graveyard cards moved to exile earlier in this resolution. */
  'castCopiesOfCardsExiledThisResolutionWithoutPayingManaCosts',
  /** Druid's Deliverance's hand-authored, controller-only turn-long combat shield. */
  'preventCombatDamageToYou',
  /** CR 613: lose all abilities and become a creature of given colors, subtypes, and base P/T until end of turn. */
  'transformCreatureUntilEndOfTurn',
  /** RTR's incarnation-bound action and activation prohibition until your next turn. */
  'detainPermanent',
  /** Optional private placement during resolution, not a target. */
  'chooseFromHand',
  'keepPermanentOfEachTypeThenSacrificeRest',
  'separateIntoPilesSacrifice',
  'castSorceriesAsThoughFlashUntilYourNextTurn',
  'putThreeCountersAndAnimateArtifact',
  'untapArtifactOrCreatureAndCounterIfArtifactCreature',
  'exileColoredPermanentsManaValueChosenX',
  'chooseUpToSevenPermanentsFromHand',
  'tapOrUntapPermanent',
  'createTokenMillRepeat',
  'sacrificeCreatureForReflexiveDestroy',
  'attachSource',
  'returnSourceAuraToOwnerHand',
  /**
   * CR 702.95a's pairing instruction: "you may pair" the soulbond source with
   * one other unpaired creature its controller controls. The partner is either
   * chosen as the instruction resolves (no target; it is not targeted) or is the
   * creature a trigger retained (`triggeringCreature`). The controller answers
   * with a recorded decision that includes declining. Hand-authored only: a
   * pairing's value is a fact about two live creatures, not a stable price.
   */
  'pairCreatures',
  /**
   * Exile a permanent and return that card to the battlefield under the
   * resolving ability's controller; a token does not return (CR 111.7). It is
   * one atomic instruction because the return names the object the exile just
   * made new (CR 400.7). Hand-authored only: its value is a fact about the
   * permanent's entry triggers, not a stable price.
   */
  'blinkPermanent',
  'grantProtectionFromChosenColorUntilEndOfTurn',
  'sacrificeSelfIfEnchantedCreatureHasCounters',
  'monstrosity',
  /**
   * CR 614 redirect of the next N damage a source chosen as the effect resolves would deal to its
   * controller and permanents they control (Harm's Way). Hand-authored only: the target, the
   * chosen source and the shield are one stateful contract.
   */
  'redirectNextDamageFromChosenSource',
  /**
   * Target player shuffles up to N target cards from their graveyard into their library
   * (Memory's Journey, Quandrix Command). Hand-authored only: couples a target player with up to N
   * graveyard card targets from that player's graveyard.
   */
  'shuffleTargetCardsFromGraveyardIntoLibrary',
  /** CR 608.2d: controller chooses one of a printed list of keywords as the effect resolves. */
  'grantChosenKeywordUntilEndOfTurn',
  /** CR 122.1: remove all counters of every kind from a targeted permanent. */
  'removeAllCounters',
  /** CR 305.2: controller may play an additional land this turn. */
  'extraLandPlayThisTurn',
  /** CR 115.7d: change a target of target spell or ability on the stack to this creature. */
  'changeTargetToSelf',
  /** CR 406 / CR 607: exile the top N cards of a player's library, optionally linked to the source. */
  'exileTopLibrary',
  /** CR 500.8: add an additional combat phase after the current phase. */
  'additionalCombatPhase',
  /** CR 122.1: remove a fixed number of counters of a named kind from a target permanent. */
  'removeCounters',
  /** CR 122.1: for each kind of counter on target permanent, put another or remove one. */
  'adjustEachCounterKind',
  'grantFlashbackUntilEndOfTurn',
  /** CR 701.28: transform the source permanent, optionally untapping or tapping it first or gating on a discarded creature card. */
  'transformSelf',
  /** CR 122.1 / 701.9e: double the number of each kind of counter on target permanent. */
  'doubleEachCounterKind',
  /** CR 712.14: exile the source permanent, then return it transformed under its owner's control. */
  'exileAndReturnSelfTransformed',
  /** Reveal the top card of your library; if it's a land put it onto the battlefield, otherwise into your hand. */
  'revealTopCardPutLandOntoBattlefieldOtherwiseHand',
  /** Reveal top card; may play/cast without paying mana cost or exile it. */
  'revealTopCardMayPlayOrExile',
  /** Reveal top card; branch on creature token, land onto battlefield, or gain life. */
  'revealTopCardBranchByType',
  /** Each player discards their hand, then draws cards equal to the greatest number discarded. */
  'eachPlayerDiscardsHandDrawsGreatest',
  /** Target player chooses a card in their hand and discards the rest. */
  'chooseCardInHandDiscardRest',
  /** Until end of turn, set a creature's base P/T, colors, subtypes, keywords, and optionally strip abilities. */
  'setCreatureCharacteristicsUntilEndOfTurn',
  /** Create a delayed trigger to sacrifice this permanent at end of combat. */
  'sacrificeSelfAtEndOfCombat',
  /** CR 614.10a: target player skips their next combat phase. */
  'skipNextCombatPhase',
  /** CR 721.1: end the turn immediately. */
  'endTheTurn',
  /** Turn-scoped delayed trigger drawing cards equal to combat damage dealt to a player or planeswalker. */
  'drawCardsWhenCreatureDealsCombatDamageThisTurn',
  /** CR 718: control target player during that player's next turn. */
  'controlPlayerNextTurn',
  /** Search graveyard and/or library for a card matching a filter and attach it to target permanent. */
  'searchZonesForCardAndAttach',
  /** For each creature you control, search your library for a creature card with the same name onto the battlefield. */
  'searchLibraryForCopiesOfControlledCreatures',
  /** Randomly redistribute control of each matching permanent, optionally untapping them. */
  'scrambleControl',
  /** Put this card from its owner's graveyard on top of their library. */
  'putSourceCardOnTopOfLibrary',
  'revealTopPlayFreeOrExile',
  'revealTopCreatureToBattlefieldOrMayBottom',
  'sacrificeSelfAtEndStepIfActivatedAtLeast',
  'destroyTargetAtNextEndStep',
  'destroyOneOfTargetsAtRandom',
  'tapSubtypeDealDamageAndBacklash',
  'exileLibraryPutExiledOnTop',
  'eachOtherPlayerCopiesSpell',
  'shuffleOwnedPermanentsRevealToBattlefield',
  /** CR 701.28: transform all battlefield permanents matching a subtype filter (Moonmist). */
  'transformMatching',
  /** CR 615: prevent all combat damage that would be dealt this turn except by creatures with an excluded subtype (Moonmist). */
  'preventCombatDamageExceptBySubtypes',
  /** CR 120.3: deal damage to target opponent or planeswalker and up to one target creature that player or that planeswalker's controller controls (Ravager of the Fells). */
  'dealDamageToTargetAndControlledCreature',
  /** CR 122.5: move one counter of a named kind from one permanent to another. */
  'moveCounter',
  /** CR 303.4 / 701.3: attach target Aura attached to a permanent to another permanent with the same controller. */
  'moveAura',
  /** Reveal top library card; put onto battlefield if land, otherwise into hand. */
  'revealTopCardLandToBattlefieldOrHand',
  /** CR 701.19a / 406: search library for a card, exile it, shuffle; opponent may put it in your hand else draw N. */
  'searchLibraryExileThenOpponentMayReturnOrDraw',
  /** Look at top N cards, optionally put one sharing a name with a permanent onto the battlefield, rest on bottom. */
  'lookAtTopPutMatchingToBattlefield',
  /** Look at top N cards, reveal up to 1 or any number matching a filter to your hand, rest on bottom in any order. */
  'lookAtTopRevealToHandRestBottom',
  /** Return every card from your graveyard to your hand. */
  'returnAllFromYourGraveyardToHand',
  /** CR 402.2: grant the resolving controller no maximum hand size for the rest of the game. */
  'grantNoMaximumHandSizeForRestOfGame',
  /** Look at the top card of your library and optionally cast it without paying its mana cost if it matches a filter. */
  'lookAtTopMayCastFree',
  /** CR 707.2: become a copy of another target creature, except it has this ability. */
  'becomeCopyOfTargetExceptSelfAbility',
  /** CR 613.1d / 613.4b: target artifact becomes an artifact creature with base power and toughness indefinitely. */
  'animateTargetArtifact',
  /** CR 707.2: optionally pay mana to create a token that is a copy of the triggering permanent. */
  'createTokenCopyOfTriggeringObject',
  /** CR 607.2a: each player exiles the top N cards of their library, linked to the source permanent. */
  'imprintEachPlayerTopCards',
  /** CR 607.2a: exile the triggering spell linked to source; if exiled, its controller may cast another linked card free. */
  'exileTriggeringSpellMayCastOtherLinked',
  /** CR 701.3a: attach target Equipment you control to target creature you control. */
  'attachTargetEquipmentToTargetCreature',
  /** Wave 18H general engine primitives (CR-faithful, hand-authored only). */
  'exileSelfUnlessSacrificeAnotherCreature',
  'opponentMayTakeDamageToSacrificeSelf',
  'sacrificeRandomPermanentRepeatIfNonland',
  'sacrificeSelfUnlessPayManaPerOtherCreature',
  'exileXPerPlayerPermanentsOrHand',
  'attachAurasToSelf',
  'castSpellsAsThoughFlashThisTurn',
  'putCardFromHandOnBottomOfLibrary',
  'forEachCreatureSacrificeUnlessPayLife',
  'exileTopPermanentRepeat',
  'orderedTypeSacrifice',
  'exileOpponentLibraryUntilNonlandMayCastFree',
  'preventAllCombatDamageToAndBySourceThisTurn',
  'preventAllCombatDamageByOtherCreaturesThisTurn',
  'allCreaturesAbleToBlockTargetDoSoThisTurn',
  'preventNextDamageToYouAndPermanentsAndRetaliate',
  'copyEnchantedCreatureOntoOtherNontokenControlledCreatures',
  /** CR 613.4d layer 7d: switch target/source creature's power and toughness until end of turn. */
  'switchPowerAndToughnessUntilEndOfTurn',
  /** CR 707.2 layer 1: source becomes a copy of triggering/target creature until end of turn. */
  'becomeCopyUntilEndOfTurn',
  /** Attach target Aura you control to target creature. */
  'attachAuraToCreature',
  /** Sacrifice all permanents matching a filter, optionally creating a token per sacrificed permanent. */
  'sacrificeAllMatching',
  /** Return the nontoken permanent card retained by a sacrifice trigger onto the battlefield under your control. */
  'returnTriggeringCardToBattlefieldUnderYourControl',
  /** Optional interactive tap of any number of untapped creatures you control, gaining life per tapped creature. */
  'tapAnyNumberOfCreaturesGainLifePer',
  /** Exile the top N cards of your library; you may cast any number of spells from among them without paying mana costs. */
  'exileTopMayCastFree',
  /** CR 400.11: cast any number of matching spells from among cards you own outside the game (sideboard) without paying mana costs. */
  'castFromOutsideGame',
  /** Look privately at the top card of target player's library. */
  'lookAtTopLibrary',
  /** Reveal the top card of your library (optionally to hand) and apply a mana-value payoff. */
  'revealTopCardManaValuePayoff',
  /** Reveal from the top of your library until a nonland card, deal damage equal to its mana value, put it in hand and rest on bottom. */
  'revealUntilNonlandDealDamageAndPutInHand',
  /** Return a card matching a filter at random from your graveyard to your hand. */
  'returnCardAtRandomFromGraveyard',
  /** Search library for up to N land cards with different names; opponent picks M to graveyard, rest to hand, shuffle. */
  'searchLibraryOpponentSplitsToGraveyardAndHand',
  /** Shuffle a card from your hand into your library. */
  'shuffleCardFromHandIntoLibrary',
  /** Target opponent reveals their hand; you choose a card from it and they shuffle it into their library. */
  'targetOpponentRevealsHandChooseToLibrary',
  /** Each player's life total becomes the lowest life total among all players. */
  'equalizeLifeToLowest',
  /** Exile X target cards from target player's graveyard; that player loses 1 life and you gain 1 life per card exiled. */
  'exileXCardsFromGraveyardDrain',
  /** CR 613.1f layer 6: target/triggering creature loses a keyword until end of turn. */
  'removeKeywordUntilEndOfTurn',
  /** Each controlled creature of a subtype deals damage equal to its power to target player or planeswalker. */
  'eachControlledSubtypeDealsPowerDamage',
  'preventCombatDamageToPlayers',
  'preventNextCombatDamageToYou',
  'creaturesAttackThisTurnIfAble',
  'returnCreatureFromGraveyardHasteExile',
  'putTargetGraveyardCardsOnBottomOfLibrary',
  'addManaDevotionChosenColor',
  'revealHandDevotionChooseDiscard',
  'tapBlockedByAtEndOfCombat',
  'grantTriggeredAbilityUntilEndOfTurn',
  'becomeBasicLandType',
  'becomeCopyOfTargetCreature',
  'dealDamageToEachOpponentEqualToHandSize',
  'exileTargetAndControllerDraws',
  'giveControlToOpponent',
  'exileTopLibraryFaceDownLinked',
  'turnFaceUpPutPermanentsFromLinkedExile',
  'putLinkedExiledCreatureOntoBattlefield',
  'exileTopAndCastAnyColorGainLife',
  'chooseNonlandFromOpponentGraveyardOrHandExileCastAnyColor',
  'returnEnchantedAndSelfAtEndStep',
  'returnAllCreatureCardsFromEachGraveyardToHand',
  'pumpSelfOrEnchantedUntilEndOfTurn',
  'exileTargetsCreateTokenPerController',
  'counterSpellCreateToken',
  'createTokenEachOpponent',
  /** CR 707.2: create one or more token copies of a targeted creature or graveyard card. */
  'createTokenCopy',
  /** CR 615.12: damage can't be prevented this turn. */
  'damageCantBePreventedThisTurn',
  /** Controller-relative hexproof until end of turn (spells/abilities your opponents control). */
  'grantOpponentHexproofUntilEndOfTurn',
  /** Layer 6: remove a keyword until end of turn. */
  'loseKeywordUntilEndOfTurn',
  /** CR 300.1: choose a card type; each player sacrifices a permanent of that type. */
  'chooseCardTypeEachPlayerSacrifices',
  /** CR 119.5: double the life total of the enchanted creature's controller. */
  'doubleTargetControllerLifeTotal',
  /** Put this creature and each creature it is blocking on top of owners' libraries, then shuffle. */
  'putSelfAndBlockedCreaturesOnOwnersLibrariesThenShuffle',
  /** Sacrifice source unless controller returns a land they control to its owner's hand. */
  'sacrificeSelfUnlessReturnLand',
  /** Sacrifice source unless controller sacrifices a land. */
  'sacrificeSelfUnlessSacrificeLand',
  /** Target player reveals N cards from hand; controller chooses one to discard. */
  'revealAndChooseDiscard',
  /** Target player reveals hand and discards all cards matching filter. */
  'revealAllMatchingAndDiscard',
  /** Defending player reveals top card of library; if land, puts it into their hand. */
  'defendingPlayerRevealsTopIfLandToHand',
  /** Untap all currently attacking creatures. */
  'untapAllAttackingCreatures',
  /** Put a blaze counter on target land without one, granting upkeep 1 damage independently of source. */
  'putBlazeCounterOnLand',
  /** Controller may put a matching card from hand onto the battlefield. */
  'putMatchingCardFromHandOntoBattlefield',
  /** Look at top N cards of library; may put a creature card onto battlefield, rest on bottom. */
  'lookAtTopCardsMayPutCreatureOntoBattlefield',
  /** Look at top card of library; if land, may put it onto battlefield tapped. */
  'lookAtTopCardMayPutLandTapped',
  /** CR 718: control target player during that player's next turn. */
  'controlTargetPlayerNextTurn',
  /** Cast any number of matching cards from controller's graveyard without paying mana costs. */
  'castMatchingFromGraveyardWithoutPayingManaCost',
  /** CR 614.10: skip your next turn. */
  'skipNextTurn',
  /** Target player loses half their life, rounded up. */
  'loseHalfLifeRoundedUp',
  /** Destroy target creature; if it dies this way, create a token with its last-known P/T. */
  'destroyCreatureAndCreateTokenWithItsStats',
  /** Copy the spell that triggered this ability; may choose new targets. */
  'copyTriggeringSpell',
  /** CR 614: sources you control deal double damage this turn. */
  'doubleDamageFromYourSourcesThisTurn',
  /** Put counters on each permanent matching color filter that entered the battlefield this turn. */
  'putCountersOnCreaturesEnteredThisTurn',
  /** CR 406 / CR 115: exile any number of target spells on the stack. */
  'exileAnyNumberOfTargetSpells',
  /** CR 702.84a: Unearth resolution — return self from graveyard with haste and exile replacement/end-step trigger. */
  'unearthSelf',
  /** CR 702.141a: Encore resolution — create a hasted, must-attack token copy per opponent, sacrificed at next end step. */
  'encoreSelf',
] as const;

/**
 * The enum a *brief* names an effect kind with, and deliberately the priced
 * tuple rather than all of them.
 *
 * A brief's mechanics and a slot's menu are instructions to the generator, so a
 * mechanic that named `exileTarget` would be a slot the model cannot answer.
 * The union a card's effect carries is `EffectSchema`'s discriminant, which is
 * total over `ALL_EFFECT_KINDS`; this schema is not that union and is not
 * trying to be.
 */
export const EffectKindSchema = z.enum(EFFECT_KINDS);

/**
 * Counter kinds are the one enumerated value this file does not own.
 *
 * Each kind carries a declaration of what it does, typed as
 * `StaticModification`, which lives in `abilities.ts`, which imports this file.
 * The table therefore lives in `counters.ts` and derives its own tuple, schema
 * and union from itself. `COUNTER_KINDS` is exported from the package index
 * alongside the tuples above.
 */

/**
 * Where a targeted effect may point.
 *
 * `targetCreatureYouControl` is appended rather than inserted, and the position
 * is the whole reason this tuple has a docblock. `z.enum` emits its members in
 * tuple order, `@mtg/setgen` hashes the JSON Schema it shows the model, and
 * `MODEL_TARGET_KINDS` below is this tuple's first four members in this order —
 * so appending leaves the bytes every recorded fixture was keyed against
 * untouched, and inserting would rename all of them.
 *
 * The fifth member is Fuse's printed text. The set design document
 * carried it as an owed row for as long as the vocabulary had no word for a
 * controller: a part that reads "target creature you control" and enforces
 * "target creature" says one thing and does another, in the kernel and in the
 * Forge export alike. It is legal on `putCounters` and on nothing else, which
 * is `LEGAL_TARGETS`' decision and follows the rule the rest of this file
 * follows — a widening arrives with the card that needs it, not before.
 *
 * The sixth is CR 115.4's other restriction, "target opponent". Every player-
 * naming row in `LEGAL_TARGETS` could say *a* player and none could say
 * *which*, so "target player draws two cards" is a card that helps whoever the
 * caster points it at, including the caster. In a two-player game the space has
 * exactly one member, so the enumeration does not grow and the kernel's only
 * new work is one case in each of the two places a target kind is read.
 */
export const TARGET_KINDS = [
  'anyTarget',
  'targetCreature',
  'targetPlayer',
  'noTarget',
  'targetCreatureYouControl',
  'targetOpponent',
  /** A retained trigger referent, not a target chosen under CR 115. */
  'triggeringCreature',
  /**
   * The player named by the event that fired this ability, retained rather
   * than chosen. Liliana's Caress reads the player who discarded a card and
   * makes that same player lose life; CR 115 never turns that printed "that
   * player" into a target.
   *
   * Hand-authored only. It is appended outside `MODEL_TARGET_KINDS`, so exact
   * reference support does not widen the generator's answer space.
   */
  'triggeringPlayer',
  /**
   * CR 506.2's defending player, one step in: the creatures they control.
   *
   * The eighth, appended for the same reason the fifth and sixth were. It is
   * legal only on a triggered ability whose condition is `selfAttacks`
   * (`checkTriggeredAbility`), and that restriction is what makes the phrase
   * mean something: "defending player" has no referent outside a combat this
   * source is attacking in, so a spell or an activated ability naming it would
   * print a word the board cannot answer. The validator refuses those rather
   * than leaving the kernel to discover it at resolution.
   */
  'targetCreatureDefendingPlayerControls',
  /**
   * The one board answer this vocabulary could not print: "target artifact or
   * enchantment".
   *
   * The ninth, appended for the reason the fifth through eighth were. Two role
   * profiles carried a `substitution:` note about its absence —
   * `removalArtifactEnchantment` printed a tap and `artifactDestructionModal`
   * collapsed to direct damage — so a set whose board held an artifact had
   * nothing that answered it, and every color's answer to a permanent was the
   * same three words.
   *
   * One kind rather than two, because the printed card is one card: Disenchant
   * and Naturalize both read "target artifact or enchantment", and 177 cards in
   * Forge's 2.0.14 `res/cardsfolder` write it as the single selector
   * `ValidTgts$ Artifact,Enchantment`. Splitting it into an artifact kind and an
   * enchantment kind would double every table keyed by `TargetKind` to express a
   * distinction no common-slot answer makes.
   */
  'targetArtifactOrEnchantment',
  /** One artifact permanent controlled by anyone other than the chooser. Hand-authored for Vandalblast. */
  'targetArtifactYouDontControl',
  'targetArtifactYouControl',
  /**
   * The exact complement of the fifth member: "target creature you don't
   * control".
   *
   * The tenth, appended for the reason the fifth through ninth were. It arrives
   * with `fight`, which is the card that needs it: a creature that fights on
   * arrival must name a creature it is not on the same side as, and every kind
   * above either says *a* creature or says the wrong side of the board.
   *
   * `targetCreatureDefendingPlayerControls` enumerates the same set in a
   * two-player game, and is not this. That kind is legal only inside an attack
   * trigger, because "defending player" has no referent outside a combat this
   * source is attacking in; this one is legal wherever a creature can be named.
   * The two differ in legality context rather than in membership, which is why
   * neither is the other spelled differently.
   *
   * Spelled after the printed card rather than after Forge's selector: Foe-Razer
   * Regent, Affectionate Indrik and Kogla all read "target creature you don't
   * control", and 158 cards in 2.0.14's `res/cardsfolder` write
   * `Creature.YouDontCtrl`. `targetOpponent` already owns the word "opponent"
   * in this tuple, for a player.
   */
  'targetCreatureYouDontControl',
  /**
   * "Target permanent", and the one kind in this tuple that names a space wider
   * than a single card type.
   *
   * The eleventh, appended for the reason the fifth through tenth were. It
   * arrives with `TargetFilterSchema` (`targets.ts`) and the two are one
   * decision: M11 and M13 print "destroy target land" (Craterize), "destroy
   * target artifact or land" (Demolish), "destroy target artifact,
   * enchantment, or land" (Acidic Slime) and "exile target black or red
   * permanent" (Celestial Purge), and a kind per printed selector would be four
   * more rows in every table keyed by `TargetKind` for four cards that differ
   * only in which types they admit. So the *space* is every permanent and the
   * filter says which of them, which is how the kernel has always written this
   * question (`ObjectFilter`, `@mtg/kernel`'s `continuous.ts`).
   *
   * `targetArtifactOrEnchantment` is not folded into it and is not a duplicate
   * of it either: that kind predates the filter, 177 cards in Forge 2.0.14's
   * `res/cardsfolder` write its selector as one string, and every committed
   * card that answers a permanent names it. `checkTargetFilter` refuses the
   * filter spelling of exactly that pair, so the two encodings cannot both be
   * written for one card.
   */
  'targetPermanent',
  /**
   * The current Oracle wording of every "target player" damage spell printed
   * before planeswalkers were folded into the damage rules: "target player or
   * planeswalker".
   *
   * The twelfth. It is a kind rather than a filter on `targetPlayer` because a
   * planeswalker is not a player — the slot draws from two spaces at once, the
   * way `anyTarget` does, and a filter narrows within one space rather than
   * unioning two. M13's Lava Axe and Chandra's Fury both read it, and neither
   * is expressible as `anyTarget` (which admits a creature) or as
   * `targetPlayer` (which prints a card that reads one way and plays another
   * against a board with a planeswalker on it).
   */
  'targetPlayerOrPlaneswalker',
  /**
   * "This creature" — the ability's own source, named without a choice.
   *
   * The thirteenth. CR 115.6a is explicit that an object referring to itself is
   * not targeting itself, so this kind carries none of `targetCreature`'s
   * apparatus: no restriction fits it and no filter narrows it, because
   * `TARGET_KIND_TRAITS` gives it nothing to draw from — `triggeringCreature`'s own
   * entry is the precedent, and for the identical reason, CR 115 does not
   * target a self-reference either.
   *
   * It differs from that kind in *how* the referent is retained.
   * `triggeringCreature` is filled from the event that put the ability on the
   * stack (`TriggerContext`, which is `null` for an activation), so the DSL
   * admits it under exactly two trigger conditions. This kind is filled from
   * the ability's own `sourceOid`, which every ability on the stack carries
   * whether a trigger put it there or a player activated it — so the
   * permission it needs is a fact about the card, not about the condition:
   * `card.kind === 'creature'` (`validate/abilities.ts`), checked once for
   * both ability kinds instead of once per condition.
   *
   * M11's Fiery Hellhound ("{R}: This creature gets +1/+0 until end of turn.")
   * is an activated ability with no trigger to retain anything from; M13's
   * Griffin Protector ("Whenever Griffin Protector attacks, this creature gets
   * +1/+1 until end of turn.") prints the identical self-pump on a triggered
   * ability instead. One kind admits both because the retained fact is "the
   * source", not "the event" — confirmed against `reference-sets-v1.json`'s
   * Oracle text for both before this kind was added, not assumed from the
   * printed card.
   */
  'selfCreature',
  /**
   * "This permanent" — the same source the kind above names, with the creature
   * word taken out of the phrase and out of the permission.
   *
   * The fourteenth, appended for the reason the fifth through thirteenth were.
   * It arrives with the flagship set's legendary artifact cycle (`mtg-rji`):
   * three cards, each of which puts a counter on
   * itself every upkeep until the third one lands. Before this member the
   * vocabulary could not print any of the three, and the gap was two
   * independent walls — `putCounters` named no kind that reaches the source at
   * all, and `selfCreature` is refused on a card that is not a creature
   * (`checkSourceReferentTarget`) because the phrase it prints says "creature".
   *
   * It is a member rather than a widening of `selfCreature`, because the two
   * print different sentences and each sentence has to be true of the card
   * printing it. Widening that kind would have made "this creature" the
   * rendered text of an artifact's own ability, which is text and behavior
   * disagreeing — the one failure this vocabulary is written to refuse.
   *
   * What it needs that `selfCreature` needs too: an empty collision-space row
   * (nothing is chosen, so nothing collides, and neither a restriction nor a
   * filter narrows it), a place in `SOURCE_BODY_ONLY_TARGETS` so a spell's own
   * effect list refuses it, and exclusion from `effectChoosesTarget` so CR
   * 603.3d never asks a trigger printing it for a target.
   *
   * What it does *not* need is the card-kind gate its sibling carries, and the
   * reason is a rule that was already there: `checkPlacement`
   * (`validate/abilities.ts`) refuses an ability on an instant or a sorcery,
   * so every card that can print this kind inside an ability is already a
   * permanent. The sibling's gate asserts something strictly narrower than
   * that — creature, not merely permanent — which is why it exists and why
   * this member has no analog of it.
   *
   * The kernel needed nothing at all. `planResolution` fills a source-body
   * slot from `StackEntry.ability.sourceOid` and `placeCounters` writes a
   * counter onto whatever object it is handed, neither of which ever asked
   * what card type the object is; the two walls were both in the validator.
   */
  'selfPermanent',
  /**
   * "That creature" — the object an earlier effect on this same card already
   * chose, named again rather than chosen a second time.
   *
   * The fifteenth, appended for the reason the fifth through fourteenth were,
   * and the first member of this tuple that refers to a *sibling slot*. Every
   * kind above it either names a space the caster picks from or retains a
   * referent from outside the effect list — the triggering event, the ability's
   * own source. This one reads what an earlier slot of this same list chose,
   * which is the one relationship the kernel could not express:
   * `targetChoicesForEffects` is an `effects.map`, so two `targetCreature`
   * slots on one card choose independently and the kernel enumerated a Stabbing
   * Pain (M11 #118, "Target creature gets -1/-1 until end of turn. Tap that
   * creature.") that shrinks one creature and taps a different one. That card
   * validated clean and played wrong, which is the exact failure this
   * vocabulary exists to refuse (`mtg-nhyv.75`).
   *
   * *Which* sibling is derived rather than written down: `referentSourceIndex`
   * (`effects.ts`) takes the one earlier slot that chooses from the space this
   * phrase needs, and `checkReferentTargets` refuses the card outright when
   * there is no such slot or more than one. An index field on `TargetSpec` was
   * the alternative and it is worse in both directions — a number in the JSON
   * that can point at a slot choosing nothing, and one more thing every
   * generated card has to get right — where a derived answer either has exactly
   * one reading or is refused.
   *
   * Forge writes this referent `Defined$ Targeted`: 1,188 lines across 1,025
   * cards in 2.0.14's `res/cardsfolder`, Stabbing Pain's own
   * `SVar:DBTap:DB$ Tap | Defined$ Targeted` among them. One word there for
   * both this kind and `thatPlayer` below, because Forge's referent carries no
   * type. This tuple splits them because the printed noun differs and
   * `targetNounPhrase` prints one fixed phrase per kind.
   */
  'thatCreature',
  /**
   * "That player" — the same back-reference one space over.
   *
   * The sixteenth. It is a separate member rather than a widening of the kind
   * above for the reason `selfPermanent` is separate from `selfCreature`: the
   * two print different nouns, and a noun printed on a card has to be true of
   * what the card does. The mechanism is shared down to the line —
   * `referentSourceIndex` asks for a player-naming earlier slot instead of a
   * creature-naming one, and every table below treats the two identically.
   *
   * Sign in Blood (M11 #117, M13 #110) is the card that needs it. Its printed
   * text is one sentence, "Target player draws two cards and loses 2 life", and
   * the DSL says it as two effects, so before this member the second effect
   * carried its own `targetPlayer` slot and the kernel offered a cast that drew
   * for one player and drained the other. Forge says the same thing this kind
   * says, with the same word it uses for `thatCreature`:
   * `SVar:DBLoseLife:DB$ LoseLife | LifeAmount$ 2 | Defined$ Targeted`.
   *
   * The rendered text is "Target player draws two cards. That player loses 2
   * life", which is not the printed card's wording and is deliberately not
   * chased. `renderEffectList` prints one sentence per effect, and a DSL card
   * prints its own oracle text rather than a reproduction of a real printing —
   * what the member fixes is the kernel offering two different people.
   */
  'thatPlayer',
  /**
   * "That creature's controller" — a *player* derived from an object an earlier
   * slot chose, and the only kind in this tuple that changes space between what
   * was chosen and what is named.
   *
   * The seventeenth, and the one the whole burn-plus-drain template wants.
   * Chandra's Outrage (M11 #128) reads "deals 4 damage to target creature and 2
   * damage to that creature's controller", and before this member the second
   * half was written `targetPlayer` — a slot the caster aims, so the kernel
   * offered a cast that burned the opponent's creature and then dealt the 2 to
   * the caster's opponent or to the caster, whichever the enumeration produced.
   * With one creature on the board the kernel offered two option-sets where the
   * card has one.
   *
   * It is not `thatCreature` with a projection applied at the effect, because
   * the effect must not have to know: `dealDamage` takes a `Target` and CR
   * 120.3 lets that be a player or an object, so the projection belongs where
   * the referent is filled (`planResolution`, `@mtg/kernel`) and the effect
   * arms stay untouched. Doing it the other way would put "read the controller
   * off this object" into every primitive that can name a player.
   *
   * Forge agrees that this is its own referent rather than a modifier on the
   * first: `Defined$ TargetedController`, 175 lines across 167 cards in
   * 2.0.14's `res/cardsfolder`, and Chandra's Outrage's own second line is
   * `SVar:DBDealDamage:DB$ DealDamage | Defined$ TargetedController | NumDmg$ 2`.
   */
  'thatCreaturesController',
  /**
   * "Enchanted creature" — the creature a creature Aura is attached to.
   *
   * The eighteenth member, appended for Shiv's Embrace (M11 #156). This is a
   * retained attachment referent rather than a CR 115 target: activating the
   * Aura asks for no choice, and resolution reads the Aura's live attachment.
   * It is deliberately creature-Aura-specific rather than a generic attached
   * permanent. Equipment prints "equipped creature", and giving both phrases
   * one kind would make the renderer lie about one of them.
   *
   * Hand-authored only. `MODEL_TARGET_KINDS` remains the frozen first four, so
   * adding this engine word does not re-key any recorded generation fixture.
   */
  'enchantedCreature',
  /**
   * "Target creature an opponent controls" — a relation to the ability's
   * controller, not merely the complement of creatures they control.
   *
   * The distinction is invisible in today's two-player kernel but is part of
   * the card's contract in multiplayer and team formats: a teammate's creature
   * is not controlled by you and is also not controlled by an opponent. This
   * hand-authored member keeps that difference explicit without widening the
   * frozen model vocabulary.
   */
  'targetCreatureOpponentControls',
  /**
   * "Equipped creature" — the creature an Equipment source is currently
   * attached to. Like `enchantedCreature`, this is a retained attachment
   * referent rather than a CR 115 target: it chooses nothing and is resolved
   * from the source's live attachment relation when the effect resolves.
   *
   * Separate from the Aura word because the printed nouns and legal source
   * types differ. Hand-authored only; the frozen model target tuple does not
   * grow with this engine vocabulary.
   */
  'equippedCreature',
  /**
   * "Target card in your graveyard" — a visible-zone CR 115 choice made as
   * the spell or ability is put on the stack, not while it resolves.
   *
   * The kind is deliberately generic and its filter supplies "artifact",
   * "creature", or another printed characteristic. Hand-authored only: the
   * frozen model tuple below remains the original four target kinds.
   */
  'targetCardInYourGraveyard',
  /** A visible card in either player's graveyard, chosen as a CR 115 target. */
  'targetCardInAGraveyard',
  /**
   * The player chosen by an earlier player-or-planeswalker slot, or the
   * chosen planeswalker's controller. This is a retained referent rather than
   * another CR 115 choice and stays outside the frozen model vocabulary.
   */
  'thatPlayerOrPlaneswalkerController',
  /** The player fixed by this permanent's as-enters choice. Hand-authored only. */
  'chosenPlayer',
  /** A visible card in an opponent's graveyard, chosen as a CR 115 target. */
  'targetCardInOpponentsGraveyard',
  /** An opponent's permanent, optionally narrowed by card types. Hand-authored only. */
  'targetPermanentOpponentControls',
  /** A nonland permanent controlled by an opponent. Hand-authored for Detain. */
  'targetNonlandPermanentOpponentControls',
  /** A nonland permanent controlled by anyone other than the chooser. Hand-authored for Cyclonic Rift. */
  'targetNonlandPermanentYouDontControl',
  /** A permanent the chooser neither owns nor controls. Hand-authored for Conjured Currency. */
  'targetPermanentYouNeitherOwnNorControl',
  'targetPermanentYouOwn',
  'targetPermanentYouControl',
  'targetPermanentYouDontControl',
  /** The permanent (not necessarily a creature) enchanted by this Aura. */
  'enchantedPermanent',
  'targetPermanentTriggeringPlayerControls',
  /** A face-up exiled card owned by the resolving controller (e.g. Runic Repetition). */
  'targetExiledCardYouOwn',
  /** A face-up card in exile linked to the ability's source (e.g. Bronzebeak Foragers). */
  'targetExiledCardWithSource',
  /** The player or planeswalker that the triggering attacking creature is attacking. */
  'triggeringAttackersTarget',
] as const;
export const TargetKindSchema = z.enum(TARGET_KINDS);

/**
 * The combat status a target filter may name (CR 506.4, CR 509.1).
 *
 * Three members rather than two, because "attacking or blocking" is one printed
 * selector and not a disjunction a card assembles: Divine Verdict reads
 * "destroy target attacking or blocking creature" and Forge writes it as the
 * single qualifier `attacking,blocking`. Encoding it as two filters would need
 * a filter field that is a *list* of statuses, and a list admits
 * `['attacking', 'attacking']` and `[]`, which are a second spelling of one
 * status and a second spelling of no constraint.
 *
 * A combat status is not a characteristic (CR 506.4 makes it a property of the
 * combat, not of the object), which is why `matchesFilter` cannot answer it and
 * `@mtg/kernel`'s `target-filter.ts` reads `state.combat` beside the
 * characteristics half.
 */
export const TARGET_COMBAT_ROLES = ['attacking', 'blocking', 'blocked', 'attackingOrBlocking'] as const;
export const TargetCombatRoleSchema = z.enum(TARGET_COMBAT_ROLES);
export type TargetCombatRole = z.infer<typeof TargetCombatRoleSchema>;

/**
 * The target kinds the set generator may choose from, frozen at the four this
 * tuple held before the fifth arrived.
 *
 * Written out rather than sliced off `TARGET_KINDS`, because the freeze is the
 * point and a slice would follow the tuple it exists to stop following.
 * `ModelTargetKindsAreTargetKinds` (`exhaustive.ts`) proves the containment at
 * compile time, so a typo here is a build failure rather than a generated card
 * naming a kind the engine has never heard of.
 *
 * A generated card therefore prints "target creature" where a hand-written one
 * may print "target creature you control". The generator reaches the fifth kind
 * in exactly one place, and not by choosing it: a part token's Fuse ability
 * names it as a literal, because which creature a part may be fused onto is the
 * mechanic rather than a design decision (`FuseAbilitySchema`, `effects.ts`).
 */
export const MODEL_TARGET_KINDS = ['anyTarget', 'targetCreature', 'targetPlayer', 'noTarget'] as const;
export const ModelTargetKindSchema = z.enum(MODEL_TARGET_KINDS);

/**
 * CR 113 ability kinds the engine DSL can express.
 *
 * The first three are the model-facing object ability kinds. Engine-only
 * hand-authored shapes may extend the tuple without extending
 * `MODEL_ABILITY_KINDS`; `ModelAbilityIsAbility` proves the required
 * generator-to-engine containment, while `AbilityKindsCovered` and the
 * kernel's `assertNever` arms keep this wider tuple aligned with the executable
 * union.
 *
 * The first three retain their printed order: a static describes the
 * permanent, a trigger waits on it, and an activation prints after both because
 * it is the line the player pays for. `sortAbilities` keys fingerprints on this
 * tuple's index, so every later engine-only kind is appended rather than
 * inserted: a card printed before the addition keeps the same hash.
 */
export const ABILITY_KINDS = [
  'static',
  'triggered',
  'activated',
  'staticPlayerRule',
  'staticGameRule',
  'stateTriggered',
  'staticBundle',
  'staticActivationRule',
  'exertOnAttack',
] as const;
export const AbilityKindSchema = z.enum(ABILITY_KINDS);
export type AbilityKind = z.infer<typeof AbilityKindSchema>;

/**
 * Live CR 604 rules that affect a player rather than modify a permanent.
 *
 * These are separate from `STATIC_MODIFICATION_KINDS` because no rule has an
 * object scope, a CR 613 layer, a CR 614 event replacement, or a single combat
 * object to modify. The two conditional restrictions read a fact about the
 * affected player from the current turn. Player hexproof and flash casting
 * instead change target or cast legality continuously while their source
 * remains on the battlefield. The graveyard rule names each opponent because
 * CR 400.3 routes a card to its owner's graveyard before the replacement asks
 * whose graveyard it is.
 * `validate/abilities.ts` keeps each rule paired with its one supported player
 * scope rather than allowing the product of both scopes and every rule.
 *
 * Hand-authored only: `abilitiesOver` still builds every model-facing ability
 * union from the original three kinds, so adding this tuple cannot widen a
 * generated card or rename a recorded model fixture.
 */
export const STATIC_PLAYER_RULES = [
  'cantAttackWithCreaturesIfCastSpellThisTurn',
  'cantCastSpellsIfAttackedWithCreatureThisTurn',
  'cantDrawMoreThanOneCardEachTurn',
  'castSpellsOnlyAsSorcery',
  'hasHexproof',
  'castSpellsAsThoughFlash',
  'castSpellsFromHandWithoutPayingManaCost',
  'cardsToGraveyardAreExiled',
  'creatureCardsToGraveyardAreExiled',
  'cardsOrTokensToGraveyardAreExiled',
  'instantOrSorceryCardsToGraveyardAreExiled',
  'noMaximumHandSize',
  'playWithTopLibraryRevealed',
  'doubleCreatedTokens',
  'winInsteadOfEmptyLibraryDraw',
  'attackControllerOrPlaneswalkersTaxedByControlledEnchantments',
  'castCreatureSpellsFromTopOfLibrary',
  'playAdditionalLand',
  'playLandsFromTopOfLibrary',
  /**
   * CR 502.3 turn-based action extended by Prophet of Kruphix: the controller's creatures and lands
   * also untap during each other player's untap step. Hand-authored only.
   */
  'untapCreaturesAndLandsDuringEachOtherPlayersUntapStep',
  'spellsCostMoreToCast',
  /** CR 607.2a: controller may play lands and cast spells from among cards exiled with this source. */
  'playLandsAndCastSpellsFromLinkedExile',
  /** During controller's turn, affected opponents can't cast spells or activate abilities of artifacts, creatures, or enchantments. */
  'cantCastOrActivateArtifactCreatureEnchantmentOnOpponentsTurn',
  /** During controller's turn, affected opponents can't cast spells (e.g. Dragonlord Dromoka, Voice of Victory). */
  'cantCastSpellsDuringYourTurn',
  /** CR 615: during affected player's turn, prevent all damage that would be dealt to them. */
  'preventAllDamageDuringYourTurn',
  /** CR 607.2a: opponents can't cast spells with the same name as a card exiled with this source. */
  'opponentsCantCastSameNameAsLinkedExile',
  /** CR 101.2 / CR 701.5a: spells matching optional spellFilter controlled by controller can't be countered. */
  'spellsCantBeCountered',
  /** CR 614.1c: artifacts and creatures entering under an opponent's control enter tapped. */
  'artifactsAndCreaturesEnterTapped',
  /** CR 402.2: affected players play with their hands revealed. */
  'playWithHandRevealed',
  'cantPlayLands',
  /** CR 701.17: spells and abilities opponents control can't cause this player to sacrifice permanents. */
  'opponentsSpellsAndAbilitiesCantCauseSacrifice',
  /** CR 119.8: affected player's life total can't change (can't gain, lose, or pay nonzero life). */
  'lifeTotalCantChange',
  /** Affected players can't search libraries unless they pay {2} to ignore this effect until end of turn. */
  'cantSearchLibraries',
  /** CR 502.3: controller's artifacts also untap during each other player's untap step. */
  'untapArtifactsDuringEachOtherPlayersUntapStep',
  /** CR 101.2: affected player can't get poison counters. */
  'cantGetPoisonCounters',
  /** CR 101.2: affected player's creatures can't have -1/-1 counters put on them. */
  'creaturesYouControlCantHaveMinusOneMinusOneCounters',
  /** CR 104.3b: affected player doesn't lose the game for having 0 or less life. */
  'cantLoseForZeroOrLessLife',
  /** CR 120.3d: while affected player has 0 or less life, damage is dealt to them as though its source had infect. */
  'damageToYouAsThoughInfectWhenLifeZeroOrLess',
  /** CR 614.1c: creatures affected players control enter the battlefield tapped. */
  'creaturesOpponentsControlEnterTapped',
  'artifactsCreaturesAndLandsOpponentsControlEnterTapped',
  /** CR 118.9: once each turn, cast a spell with MV <= source time counters for {0} (As Foretold). */
  'onceEachTurnFreeCastUpToSourceTimeCounters',
  /** CR 118.9: once each turn, cast a spell from exile for {0} (Warped Space). */
  'onceEachTurnFreeCastFromExile',
  /** CR 118.9: once during each of your turns, cast a spell from hand by paying life equal to its MV (Access Maze). */
  'onceEachTurnPayLifeInsteadOfManaCost',
  /** CR 603.2d: triggered abilities of permanents you control trigger an additional time (Fractured Realm). */
  'triggeredAbilitiesTriggerAdditionalTime',
  /** CR 606.3: players can't activate planeswalkers' loyalty abilities (The Immortal Sun). */
  'playersCantActivatePlaneswalkerLoyaltyAbilities',
  /** CR 514.1: all players have no maximum hand size (Price of Knowledge). */
  'playersHaveNoMaximumHandSize',
  /** CR 502.3: untap each creature you control during each other player's untap step (Prop Room). */
  'creaturesYouControlUntapEachOtherUntapStep',
  /** CR 205.2: nonland permanents and permanent spells you control are enchantments in addition (Secret Arcade). */
  'nonlandPermanentsAndSpellsAreEnchantments',
  /** CR 614.1a: noncombat damage a source you control deals to an opponent is increased by 2 (Torture Pit). */
  'noncombatDamageToOpponentPlusTwo',
  /** CR 613.4b: creatures you control have base P/T each equal to creatures you control (Porcelain Gallery). */
  'creaturesYouControlBasePtEqualCreatureCount',
  /** CR 702.51: creature spells you cast have convoke (Dazzling Theater). */
  'creatureSpellsYouControlHaveConvoke',
  /** CR 508.1c: creatures can't attack controller or planeswalkers they control unless their controller pays {W/P} for each. */
  'attackControllerOrPlaneswalkersTaxedPhyrexianWhite',
  /** CR 607.2a: players can't cast spells with the same name as a card exiled with this source. */
  'cantCastSpellsWithNameAsLinkedExile',
  /** CR 702.6a: Equipment you control have equip {0} (gatable via enabledWhile). */
  'equipmentYouControlHaveEquipZero',
  /** CR 702.88a: instant and sorcery spells the affected player controls have rebound. */
  'instantAndSorcerySpellsHaveRebound',
  /** Spells and abilities opponents control can't cause the affected player to sacrifice permanents. */
  'opponentsCantCauseYouToSacrifice',
  /** Activated abilities of creatures opponents control can't be activated. */
  'opponentsCantActivateCreatureAbilities',
  /** Opponents can't cast spells of the color chosen as this permanent entered. */
  'opponentsCantCastSpellsOfChosenColor',
  /** Controller may look at the top card of their library any time. */
  'lookAtTopCardOfLibraryAnyTime',
  /** If controller would draw a card, may search library for a card and put it into hand instead. */
  'replaceDrawWithTutor',
  /** CR 101.2: creature cards in graveyards and libraries can't enter the battlefield. */
  'creatureCardsCantEnterFromGraveyardsOrLibraries',
  /** CR 101.2: players can't cast spells from graveyards or libraries. */
  'cantCastSpellsFromGraveyardsOrLibraries',
  /** CR 701.28: non-Human Werewolves you control can't transform. */
  'nonHumanWerewolvesCantTransform',
  /** CR 508.1d: creatures can't attack controller or planeswalkers they control unless payer pays {1} each. */
  'attackControllerOrPlaneswalkersTaxedByOne',
  /** Controller may look at the top card of their library any time. */
  'lookAtTopOfLibrary',
  /** Controller may cast instant and sorcery spells from the top of their library. */
  'castInstantOrSorcerySpellsFromTopOfLibrary',
  /** CR 702.11: planeswalkers controller controls have hexproof. */
  'planeswalkersYouControlHaveHexproof',
  /** CR 104.3b: controller can't lose the game. */
  'controllerCantLose',
  /** CR 118.9: controller may pay {W}{U}{B}{R}{G} rather than pay the mana cost for spells they cast. */
  'castSpellsWithWubrgAlternativeCost',
  /** CR 606.3: controller may activate loyalty abilities of planeswalkers they control twice each turn. */
  'activatePlaneswalkerLoyaltyAbilitiesTwiceEachTurn',
  /** CR 601.2f: each spell a player casts costs {1} more for each other spell that player cast this turn. */
  'spellsCostMorePerOtherSpellCastThisTurn',
  /** CR 614: if a land is tapped for two or more mana, it produces {C} instead. */
  'multiManaLandsProduceColorless',
  /** CR 603.2d: if a permanent of triggerSubtype you control entering causes a triggered ability of a permanent you control to trigger, it triggers an additional time. */
  'doubleControlledSubtypeEntryTriggers',
  /** CR 601.3: during each of your turns, play one land and cast one permanent spell of each permanent type from graveyard. */
  'playOneOfEachPermanentTypeFromGraveyardEachTurn',
  /** CR 101.2 / 601.2: spells with the card name chosen as this permanent entered can't be cast. */
  'chosenNameSpellsCantBeCast',
  /** CR 118.9: controller may pay {0} rather than pay the mana cost for spells matching spellFilter. */
  'mayPayZeroForFilteredSpells',
  /** CR 614.1a: replace each card draw other than the first draw in your draw step with drawing two cards. */
  'doubleExtraDraws',
  /** CR 601.2: opponents can't cast spells with the name chosen as this permanent entered. */
  'opponentsCantCastChosenName',
  /** CR 508.1d: creatures can't attack controller or planeswalkers they control unless their controller pays mana per creature. */
  'attackControllerOrPlaneswalkersTaxed',
  /** CR 509.1c: creatures can't block unless their controller pays mana per creature. */
  'blockTaxed',
  /** CR 708.5: controller may look at the top card of their library and opponents' face-down creatures any time. */
  'lookAtTopLibraryAndOpponentsFaceDown',
  /** CR 614.1a: if one or more +1/+1 counters would be put on a creature you control, put that many plus one instead. */
  'extraPlusOneCounterOnCreatures',
  /** CR 502.3: untap each creature you control with a +1/+1 counter on it during each other player's untap step. */
  'untapPlusOneCreaturesDuringEachOtherPlayersUntapStep',
  /** CR 614.1a / 500.7: if this permanent would be put into a graveyard from the battlefield, exile it and take an extra turn instead. */
  'exileSelfAndTakeExtraTurnInsteadOfGraveyard',
  /** CR 614.1c: creatures entering under the affected player's control enter tapped. */
  'creaturesEnterTapped',
  /** CR 603.6a: creatures entering the battlefield don't cause abilities to trigger. */
  'creaturesEnteringDontCauseTriggers',
  /** CR 101.2: players can't cast spells from graveyards or activate abilities of cards in graveyards. */
  'cantCastOrActivateFromGraveyards',
  /** CR 510.1a: each creature the player controls assigns combat damage equal to its toughness rather than its power. */
  'assignCombatDamageEqualToToughness',
  /** CR 508.1d: the player must attack with at least one creature each combat if able. */
  'mustAttackWithAtLeastOneCreature',
  /** CR 601.2f: spells the player casts that target a permanent of the named subtype controlled by source's controller cost more. */
  'opponentsSpellsTargetingSubtypeCostMore',
  /** CR 602.2b: abilities the player activates that target a permanent of the named subtype controlled by source's controller cost more. */
  'opponentsAbilitiesTargetingSubtypeCostMore',
  /** CR 305.1: controller may play land cards from their graveyard (e.g. Ramunap Excavator). */
  'playLandsFromGraveyard',
  /** CR 614.1c: artifacts entering under an opponent's control enter tapped (e.g. Manglehorn). */
  'opponentArtifactsEnterTapped',
  /** CR 615: prevent 1 of each damage event dealt by an opponent's source to controller. */
  'preventOneDamageFromOpponentSourcesToYou',
  /** CR 615: prevent 1 of each damage event dealt to a planeswalker you control. */
  'preventOneDamageToControlledPlaneswalkers',
  /** CR 602.2b: activated abilities of creature cards in your graveyard cost {1} less to activate. */
  'graveyardCreatureAbilitiesCostOneLess',
  /** CR 601.2h: controller may spend mana of any type to cast creature spells. */
  'spendManaOfAnyTypeForCreatureSpells',
  /** CR 702.29a: while controller has seven or more cards in hand, cycling costs may be paid as {0}. */
  'cyclingCostsZeroWithSevenInHand',
  /** CR 122.1: players can't get counters (e.g. Solemnity). */
  'playersCantGetCounters',
  /** CR 122.1: counters can't be put on artifacts, creatures, enchantments, or lands (e.g. Solemnity). */
  'permanentsCantHaveCountersPutOnThem',
  /** CR 614.1a: if one or more -1/-1 counters would be put on a creature you control, put that many minus one instead. */
  'minusOneCountersOnYourCreaturesMinusOne',
  /** CR 614.1a: if a source you control would deal noncombat damage to an opponent's creature, put that many -1/-1 counters on it instead. */
  'noncombatDamageToOpponentCreaturesAsMinusOneCounters',
  /** CR 508.1c: creatures with flying can't attack controller or planeswalkers they control (e.g. Sandwurm Convergence). */
  'flyingCreaturesCantAttackYou',
  /** CR 614.1a: if controller controls a creature, damage that would reduce their life total below 1 reduces it to 1 instead (e.g. Worship). */
  'worship',
  /** CR 502.3: Islands don't untap during their controllers' untap steps (e.g. Choke). */
  'islandsDontUntap',
  /** CR 101.2: each player can't cast more than one spell each turn (Eidolon of Rhetoric / Rule of Law). */
  'cantCastMoreThanOneSpellEachTurn',
  /** CR 702.126: nonartifact spells cast by controller have improvise. */
  'nonartifactSpellsHaveImprovise',
  /** CR 603.2d: artifact/creature ETB triggers of controller's permanents trigger an additional time. */
  'artifactOrCreatureEtbTriggersAdditionalTime',
  /** CR 601.2f: each spell costs {3} more to cast except during its controller's turn. */
  'spellsCostMoreOnOpponentsTurn',
  /** CR 302.6 / Meekstone: creatures with power 3 or greater don't untap during their controllers' untap steps. */
  'creaturesPowerThreeOrMoreDontUntap',
  /** CR 502.3 / Intruder Alarm: creatures don't untap during their controllers' untap steps. */
  'allCreaturesDontUntap',
  /** CR 508.1c / Ensnaring Bridge: creatures with power greater than cards in controller's hand can't attack. */
  'creaturesPowerGreaterThanHandCantAttack',
  /** CR 502.3 / Static Orb: while untapped, players can't untap more than two permanents during their untap steps. */
  'untapAtMostTwoPermanentsWhileUntapped',
  /** CR 614.1a / Exquisite Archangel: if controller would lose, exile this creature and set life total to starting life. */
  'exileToAvoidLosingSetStartingLife',
  /** CR 106.4 / Kruphix: if controller would lose unspent mana, that mana becomes colorless instead. */
  'unspentManaBecomesColorless',
  /** CR 615 / Iroas: prevent all damage that would be dealt to attacking creatures controller controls. */
  'preventAllDamageToAttackingCreaturesYouControl',
  /** CR 121.1 / Keranos: reveal the first card drawn each of controller's turns; land draws, nonland deals 3 to any target. */
  'revealFirstDrawEachTurnLandDrawsNonlandDamages',
  /** CR 601.2f / Battlefield Thaumaturge: each instant/sorcery spell controller casts costs {1} less for each creature it targets. */
  'instantSorceryCostsLessPerCreatureTarget',
  /** CR 601.2f: spells opponents cast that target a controlled creature with `keyword` cost `costIncrease` more (Jubilant Skybonder). */
  'opponentsSpellsTargetingKeywordCostMore',
  /** CR 601.3: once during each of your turns, you may cast a creature spell of `subtype` from your graveyard (Gisa and Geralf). */
  'castOneCreatureOfSubtypeFromGraveyardEachTurn',
  /** CR 903.8: creatures you control get +1/+1 for each time you've cast your commander from the command zone this game (Commander's Insignia). */
  'creaturesYouControlPlusOnePerCommanderCast',
  /** CR 614.1a / Aven Mindcensor: if an opponent would search a library, that player searches the top four cards instead. */
  'opponentsSearchTopFourCardsOnly',
  /** CR 615.1 / Gideon's Intervention: prevent all damage dealt to you and permanents you control by sources with the chosen name. */
  'preventAllDamageFromChosenNameToYouAndYourPermanents',
  /** CR 601.3 / Abandoned Sarcophagus: you may cast spells that have a cycling ability from your graveyard. */
  'castCyclingSpellsFromGraveyard',
  /** CR 614.1a / Abandoned Sarcophagus: if a card with cycling would go to your graveyard and wasn't cycled, exile it instead. */
  'exileNonCycledCyclingCardsGoingToGraveyard',
  /** CR 724.4 / Vnwxt: at max speed, if controller would draw a card, draw two cards instead. */
  'maxSpeedDrawTwoInstead',
  /** CR 724.4 / Racers' Scoreboard: at max speed, spells controller casts cost {1} less to cast. */
  'maxSpeedSpellsCostOneLess',
  /** CR 724.4 / Far Fortune: at max speed, sources controller controls deal +1 damage to opponents or their permanents. */
  'maxSpeedSourceDamagePlusOneToOpponents',
  /** CR 614.1a / Disciples of the Inferno: noncreature sources controller controls deal +2 damage to creatures, battles, or opponents. */
  'noncreatureDamagePlusTwoToCreatureBattleOrOpponent',
  /** CR 724.1 / Samut: noncreature spells controller casts cost {X} less to cast, where X is controller's speed. */
  'noncreatureSpellsCostSpeedLess',
  /** CR 724.1 / Samut: other creatures controller controls get +X/+0, where X is controller's speed. */
  'otherCreaturesYouControlGetSpeedPower',
  /** CR 510.1c / Zilortha: non-Human creatures controller controls may assign combat damage as though unblocked. */
  'nonHumanAssignCombatDamageAsUnblocked',
  /** CR 702.51 / Caetus: noncreature spells controller casts have convoke. */
  'noncreatureSpellsHaveConvoke',
  /** CR 613.1d / Awakened Skyclave: while on battlefield, source creature is a land in addition to its other types. */
  'selfIsAlsoLandOnBattlefield',
  /** CR 712 / Gargantuan Slabhorn: other transformed permanents controller controls have trample and ward {2}. */
  'otherTransformedPermanentsTrampleWardTwo',
  /** CR 613 / The Broken Sky: creature tokens controller controls get +1/+0 and have lifelink. */
  'creatureTokensGetPlusOneZeroAndLifelink',
  /** CR 702.34 / Catalyst Stone: flashback costs controller pays cost {2} less. */
  'flashbackCostsYouPayTwoLess',
  /** CR 702.34 / Catalyst Stone: flashback costs opponents pay cost {2} more. */
  'flashbackCostsOpponentsPayTwoMore',
  /** CR 724.4 / Hazoret: source creature can't attack or block unless controller has max speed. */
  'cantAttackOrBlockUnlessMaxSpeed',
  /** CR 724.4 / Tsagan: at max speed, source has deathtouch and other creatures controller controls have first strike. */
  'maxSpeedTsaganDeathtouchAndOthersFirstStrike',
  /** CR 613 / Ephara, Ever-Sheltering: source has lifelink and indestructible while controlling 3+ other enchantments. */
  'epharaLifelinkIndestructibleIfThreeOtherEnchantments',
  /** CR 707.5 / Lazotep Convert: may enter as a copy of any creature card in a graveyard as a 4/4 black Zombie. */
  'lazotepConvertEnterCopyGraveyard',
  /** CR 614.1c: each other creature you control enters with an additional X +1/+1 counters, where X is the number of +1/+1 counters on this creature (Bloodspore Thrinax). */
  'otherCreaturesYouControlEnterWithCountersEqualToSourceCounters',
  /** CR 106.4 / Omnath, Locus of Mana: unspent green mana doesn't empty from your mana pool as steps and phases end. */
  'unspentGreenManaDoesntEmpty',
  /** CR 402.2 / Midnight Oil: your maximum hand size is equal to the number of hour counters on this enchantment. */
  'midnightOilMaxHandSize',
  /** CR 614.1c / Metallic Mimic: each other creature you control of the chosen type enters with an additional +1/+1 counter on it. */
  'chosenTypeOtherControlledEntersPlusCounter',
  /** CR 702.109 / Warbringer: dash costs you pay cost {2} less. */
  'dashCostsYouPayTwoLess',
  /** CR 508.1c: this creature can only attack alone. */
  'selfCanOnlyAttackAlone',
  /** CR 601.2f / Blood Funnel: noncreature spells you cast cost {2} less to cast. */
  'noncreatureSpellsCostTwoLess',
  /** CR 601.2f / Goreclaw: creature spells you cast with power 4 or greater cost {2} less to cast. */
  'creatureSpellsPower4OrMoreCostTwoLess',
  /** CR 305.2 / Fastbond: you may play any number of lands on each of your turns. */
  'playAnyNumberOfLands',
  /** CR 615.1 / Losheel: prevent all combat damage that would be dealt to attacking artifact creatures you control. */
  'preventCombatDamageToAttackingArtifactCreatures',
  /** CR 614.1a / Divine Visitation: if one or more creature tokens would be created under your control, that many 4/4 white Angel creature tokens with flying and vigilance are created instead. */
  'replaceCreatureTokensWithAngels',
  /** CR 613 / Death Baron: Skeletons you control and other Zombies you control get +1/+1 and have deathtouch. */
  'skeletonsAndOtherZombiesGetPlusOneAndDeathtouch',
  /** CR 702.136 / Rhythm of the Wild: nontoken creatures you control have riot. */
  'nontokenCreaturesYouControlHaveRiot',
  /** CR 615.1 / Temple Altisaur: if a source would deal damage to another Dinosaur you control, prevent all but 1 of that damage. */
  'preventAllButOneDamageToOtherDinosaurs',
  /** CR 603.2d / Wayta, Trainer Prodigy: if a creature you control being dealt damage causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time. */
  'controlledCreatureDamageTriggersAdditionalTime',
  /** CR 702.142 / Birgi: creatures controller controls can boast twice during each of controller's turns rather than once. */
  'creaturesYouControlCanBoastTwice',
  /** CR 613.1f / Goldspan Dragon: Treasures controller controls have "{T}, Sacrifice this artifact: Add two mana of any one color." */
  'treasuresYouControlAddTwoMana',
  /** CR 615 / Questing Beast: combat damage that would be dealt by creatures controller controls can't be prevented. */
  'combatDamageByCreaturesYouControlCantBePrevented',
  /** CR 614.1a / Obosh: if a source controller controls with an odd mana value would deal damage to a permanent or player, it deals double that damage instead. */
  'oddManaValueSourcesYouControlDoubleDamage',
  /** CR 702.16 / chooseCardType: controller and creatures controller controls have protection from the chosen card type. */
  'youAndCreaturesYouControlHaveProtectionFromChosenCardType',
  /** CR 113.6m / The Ur-Dragon: Eminence — other Dragon spells you cast cost {1} less to cast. */
  'eminenceOtherDragonSpellsCostOneLess',
  /** CR 601.2f / Herald's Horn: creature spells you cast of the chosen type cost {1} less to cast. */
  'chosenTypeCreatureSpellsCostOneLess',
  /** CR 601.2f / Monastery Siege (Dragons): spells your opponents cast targeting you or a permanent you control cost {2} more to cast. */
  'opponentsSpellsTargetingYouOrControlledPermanentCostTwoMore',
  /** CR 101.2 / Taigam: instant, sorcery, and Dragon spells you control can't be countered. */
  'instantSorceryAndDragonSpellsCantBeCountered',
  /** CR 702.74 / Ashling, the Limitless: Elemental permanent spells you cast from your hand gain evoke {4} as you cast them. */
  'elementalPermanentSpellsFromHandGainEvokeFour',
  /** CR 601.3 / Realmwalker: you may cast creature spells of the chosen type from the top of your library. */
  'castChosenTypeCreatureSpellsFromTopOfLibrary',
  /** CR 613.1f / Springleaf Parade: creature tokens you control have "{T}: Add one mana of any color." */
  'creatureTokensYouControlHaveTapAddAnyColor',
  /** CR 603.2d / Yarok, the Desecrated: if a permanent entering causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time. */
  'permanentEtbTriggersAdditionalTime',
  /** CR 601.2f / Council of the Absolute: spells with the chosen name you cast cost {2} less to cast. */
  'chosenNameSpellsYouCastCostTwoLess',
  /** CR 508.1c / Blazing Archon: creatures can't attack you. */
  'creaturesCantAttackYou',
  /** CR 602.2 / Suppression Field: non-mana activated abilities cost {2} more to activate. */
  'nonmanaActivatedAbilitiesCostTwoMore',
  /** CR 614.1a / Doubling Season: effects that put counters on permanents you control put twice as many. */
  'doubleEffectCountersOnControlledPermanents',
  /** CR 601.2f / Chorus of the Conclave: pay any amount of mana as an additional cost to cast creature spells for that many +1/+1 counters. */
  'creatureSpellsMayPayExtraManaForCounters',
  /** CR 613 / Crown of Convergence: while top card of your library is a creature card, creatures you control sharing a color with it get +1/+1. */
  'crownOfConvergenceTopCreatureBuff',
  /** CR 101.2 / Circu, Dimir Lobotomist: opponents can't cast spells with the same name as a card exiled with source. */
  'opponentsCantCastSameNameAsCardExiledWithSource',
  /** CR 118.9 / Darksteel Monolith: once each turn, you may pay {0} rather than pay the mana cost for a colorless spell you cast from your hand. */
  'onceEachTurnMayPayZeroForColorlessSpellFromHand',
  /** CR 601.3 / Mystic Forge: you may cast artifact spells and colorless spells from the top of your library. */
  'castArtifactAndColorlessSpellsFromTopOfLibrary',
  /** CR 601.3b / Skittering Cicada: you may cast colorless spells as though they had flash. */
  'castColorlessSpellsAsThoughFlash',
  /** CR 601.2f / Ugin, the Ineffable: colorless spells you cast cost {2} less to cast. */
  'colorlessSpellsYouCastCostTwoLess',
  /** CR 613 / CR 903.3 / Bloodsworn Steward: commander creatures you control get +2/+2 and have haste. */
  'commanderCreaturesYouControlGetPlusTwoAndHaste',
  /** CR 607.2a / Kheru Mind-Eater: you may look at cards exiled with this creature, and you may play lands and cast spells from among those cards. */
  'lookAtAndPlayCardsExiledWithSource',
  /** CR 613.1f / Kindred Boon: each creature you control with a divinity counter on it has indestructible. */
  'controlledCreaturesWithDivinityCounterHaveIndestructible',
  /** CR 606.3 / The Wandering Emperor: while this planeswalker entered this turn, activate its loyalty abilities at instant speed. */
  'activateSelfLoyaltyAsInstantTurnEntered',
  /** CR 613.1d / Kaito, Bane of Nightmares: during your turn, while it has 1+ loyalty counters, it's a 3/4 Ninja creature with hexproof. */
  'kaitoAnimatedNinjaHexproofDuringYourTurn',
  /** CR 101.2 / Tamiyo, Collector of Tales: spells and abilities opponents control can't cause you to discard cards or sacrifice permanents. */
  'opponentsCantCauseDiscardOrSacrifice',
  /** CR 601.3 / Serra Paragon: once during each of your turns, play a land or cast a permanent spell with MV <= 3 from graveyard with exile + gain 2 life death trigger. */
  'serraParagonGraveyardPlay',
  /** CR 601.2f / Bilbo, Thief in the Night: spells you cast from anywhere other than your hand cost {1} less to cast. */
  'spellsNotFromHandCostOneLess',
  /** CR 704.5j / Council of Reeds: the legend rule doesn't apply to creatures you control. */
  'legendRuleDoesntApplyToControlledCreatures',
  /** CR 602.2b / Forensic Gadgeteer: activated abilities of artifacts you control cost {1} less to activate (minimum one mana). */
  'artifactActivatedAbilitiesCostOneLessMinOne',
  /** CR 614.1a / Quantum Riddler: while you have one or fewer cards in hand, draw that many plus one instead. */
  'oneOrFewerHandDrawPlusOne',
  /** CR 702.138 / Underworld Breach: each nonland card in your graveyard has escape (mana cost + exile three other graveyard cards). */
  'nonlandGraveyardCardsHaveEscapeThree',
  /** CR 106.6 / Agatha's Soul Cauldron: spend mana as though of any color to activate abilities of creatures you control. */
  'spendManaAnyColorForCreatureAbilities',
  /** CR 607.2a / Agatha's Soul Cauldron: creatures you control with +1/+1 counters have all activated abilities of creature cards exiled with source. */
  'plusOneCounterCreaturesHaveLinkedExileActivatedAbilities',
  /** CR 613 / Keen-Eyed Curator: while 4+ card types among cards exiled with this creature, it gets +4/+4 and has trample. */
  'keenEyedCuratorFourExiledTypesBuff',
  /** CR 702.81 / Six: during your turn, nonland permanent cards in your graveyard have retrace. */
  'nonlandPermanentsInGraveyardHaveRetraceDuringYourTurn',
  /** CR 602.2b / Zirda, the Dawnwaker: non-mana abilities you activate cost {2} less to activate (minimum one mana). */
  'nonmanaActivatedAbilitiesYouActivateCostTwoLessMinOne',
  /** CR 707.5 / Superior Spider-Man: Mind Swap — may enter as a copy of a graveyard creature card (4/4 Spider Human Hero named Superior Spider-Man) and exile it. */
  'superiorSpiderManMindSwap',
  /** CR 601.3 / Lurrus of the Dream-Den: once during each of your turns, cast a permanent spell with MV <= 2 from graveyard. */
  'castPermanentMvTwoOrLessFromGraveyardOncePerTurn',
  /** CR 613.1f / Nadu, Winged Wisdom: creatures you control have targeted reveal-top trigger (twice each turn). */
  'naduControlledCreaturesTargetedTrigger',
  /** CR 113.6m / Anger: as long as this card is in your graveyard and you control a Mountain, creatures you control have haste. */
  'graveyardWithMountainCreaturesHaveHaste',
  /** CR 613.4c / Archangel of Strife: creatures controlled by players who chose war get +3/+0. */
  'warChoosersCreaturesGetPlusThreeZero',
  /** CR 613.4c / Archangel of Strife: creatures controlled by players who chose peace get +0/+3. */
  'peaceChoosersCreaturesGetPlusZeroThree',
  /** CR 613.1f / CR 508.1d / Avatar of Slaughter: all creatures have double strike and attack each combat if able. */
  'allCreaturesDoubleStrikeAndAttackEachCombat',
  /** CR 101.2 / Basandra, Battle Seraph: players can't cast spells during combat. */
  'playersCantCastSpellsDuringCombat',
  /** CR 509.1b / Razorjaw Oni: black creatures can't block. */
  'blackCreaturesCantBlock',
  /** CR 101.2 / Stranglehold: your opponents can't search libraries. */
  'opponentsCantSearchLibraries',
  /** CR 614.1a / Stranglehold: if an opponent would begin an extra turn, that player skips that turn instead. */
  'opponentsSkipExtraTurns',
  /** CR 614.1c / Horizon Explorer: lands you control enter untapped. */
  'landsYouControlEnterUntapped',
  /** CR 607.2a / Evendo Brushrazer: during your turn, as long as you've sacrificed a nontoken permanent this turn, you may play cards exiled with this creature. */
  'duringYourTurnPlayLinkedExiledIfSacrificedNontokenThisTurn',
  /** CR 613.4c / Moraug, Fury of Akoum: each creature you control gets +1/+0 for each time it has attacked this turn. */
  'creaturesYouControlGetPlusOneZeroPerAttackThisTurn',
  /** CR 601.3 / Coven / Augur of Autumn: as long as you control three or more creatures with different powers, you may cast creature spells from the top of your library. */
  'covenCastCreatureSpellsFromTopOfLibrary',
  /** CR 702.81 / Deeproot Historian: Merfolk and Druid cards in your graveyard have retrace. */
  'merfolkAndDruidGraveyardCardsHaveRetrace',
  /** CR 601.3 / Emperor Mihail II: you may cast Merfolk spells from the top of your library. */
  'castMerfolkSpellsFromTopOfLibrary',
  /** CR 614.1c / Sage of Fables: each other Wizard creature you control enters with an additional +1/+1 counter on it. */
  'eachOtherWizardCreatureYouControlEntersWithPlusOneCounter',
  /** CR 613.1f / Svyelun of Sea and Sky: Svyelun has indestructible as long as you control at least two other Merfolk. */
  'selfIndestructibleIfControlTwoOtherMerfolk',
  /** CR 613.1f / CR 702.21 / Svyelun of Sea and Sky: other Merfolk you control have ward {1}. */
  'otherMerfolkYouControlHaveWardOne',
  /** CR 614.1a / CR 701.40 / Topography Tracker: if a creature you control would explore, instead it explores, then it explores again. */
  'exploreDoubled',
  /** Edge of Eternities Spacecraft 8+ tier (Hearthhull, the Worldseed): creature with flying, vigilance, haste and land-sacrifice drain trigger. */
  'hearthhullStationEightTier',
  /** Edge of Eternities Spacecraft 3+ tier (Exploration Broodship): play an additional land on each of your turns. */
  'stationThreeExtraLandDrop',
  /** Edge of Eternities Spacecraft 8+ tier (Exploration Broodship): creature with flying and once-per-turn graveyard permanent cast by sacrificing a land. */
  'explorationBroodshipStationEightTier',
] as const;
export const StaticPlayerRuleSchema = z.enum(STATIC_PLAYER_RULES);
export type StaticPlayerRule = z.infer<typeof StaticPlayerRuleSchema>;

/**
 * Live CR 101/104/119/615 rules that govern game actions rather than objects.
 *
 * Platinum Angel stays one paired leaf because its one printed ability shares
 * a source lifetime and controller. Leyline of Punishment prints two separate
 * static abilities, so its prohibitions are independent leaves reusable by a
 * card that carries either sentence alone.
 *
 * Hand-authored only, like `STATIC_PLAYER_RULES`: the model-facing ability
 * union remains the original three object-ability kinds.
 */
export const STATIC_GAME_RULES = [
  'controllerCantLoseAndOpponentsCantWin',
  'controllerCantWinAndOpponentsCantLose',
  'playersCantGainLife',
  'opponentsCantGainLife',
  'damageCantBePrevented',
  'cardsInGraveyardsCantBeTargets',
  'graveyardCreatureCardsHaveScavenge',
  'aurasOnControlledPermanentsHaveUmbraArmor',
  'creaturesEnteringDontTrigger',
  /** CR 118.12 / 701.17: players can't pay life or sacrifice creatures to cast spells or activate abilities. */
  'playersCantPayLifeOrSacrificeCreaturesForCosts',
  /** CR 614.1a: if an opponent would gain life, that player loses that much life instead. */
  'opponentLifeGainBecomesLifeLoss',
  'opponentsHexproofCreaturesCanBeTargeted',
  'mayLookAtLinkedExiledCards',
  /** CR 614.1a / 500.7: if a player would begin an extra turn, that player skips that turn instead. */
  'skipExtraTurns',
  'assignCombatDamageByToughness',
  'noncreatureSpellsMv4OrMoreCantBeCast',
  'noncreatureSpellsWithXCantBeCast',
  'activateCreatureAbilitiesAsThoughHaste',
  'greatestManaValueCreaturesHaveProtectionFromEachColor',
  'counteredSpellsExiledAndPlayableFree',
  'preventDamageToOtherControlledCreaturesPutCounters',
  'preventSpellDamageToOpponentCreateElementalTokens',
  'preventNoncombatDamageToYouAndGainLife',
  'skipYourDrawStep',
  'controllerMaxOneSpellPerTurn',
  'playCardsExiledWithSource',
  'oddEvenParityHaste',
  'oddEvenParityEnterTapped',
  'graveyardCreatureKeywordsOnSelf',
  'preventCombatDamageToAttackingCreaturesYouControl',
  'creaturesAssignCombatDamageByToughness',
  /** CR 121.2: players can't draw cards. */
  'playersCantDrawCards',
  /** CR 603.6a / 614: creatures entering the battlefield don't cause abilities to trigger. */
  'creaturesEnteringDontCauseTriggers',
  /** CR 613.1d / 613.1f: each noncreature, non-Equipment artifact is an Equipment with equip {X} and +X/+0. */
  'noncreatureNonEquipmentArtifactsAreEquipment',
  /** Each opponent's maximum hand size is reduced by seven. */
  'opponentsMaxHandSizeReducedBySeven',
  /** CR 607.2a: controller may cast spells from among cards exiled with this permanent (Rona, Disciple of Gix). */
  'castSpellsExiledWithSource',
  /** CR 702.15: red instant and sorcery spells you control have lifelink (Firesong and Sunspeaker). */
  'redInstantSorcerySpellsHaveLifelink',
  /** CR 614.1a / Containment Priest: if a nontoken creature would enter and it wasn't cast, exile it instead. */
  'exileNontokenCreaturesEnteringWithoutBeingCast',
  /** CR 205.4 / Leyline of Singularity: all nonland permanents are legendary. */
  'allNonlandPermanentsAreLegendary',
  /** CR 508.1 / 509.1 / Gwafa Hazid: creatures with bribery counters can't attack or block. */
  'briberyCountersCantAttackOrBlock',
  /** CR 613.1e / Painter's Servant: all cards not on battlefield, spells, and permanents are the chosen color in addition. */
  'paintersServantChosenColor',
  /** CR 613.1d / 613.4b / Duplicant: power, toughness, and creature types of last linked creature card, still a Shapeshifter. */
  'duplicantImprintStats',
  /** CR 601.2f / Trinisphere: while untapped, each spell that would cost less than three mana costs three mana. */
  'trinisphereMinimumCostThree',
  /** CR 614.1a / Rain of Gore: if a spell or ability would cause its controller to gain life, that player loses that much life instead. */
  'spellOrAbilityLifegainBecomesLifeLoss',
  /** CR 508.1d / War's Toll: if a creature an opponent controls attacks, all creatures that opponent controls attack if able. */
  'opponentAllCreaturesAttackIfOneAttacks',
  /** CR 614.1a / Anthem of Rakdos: Hellbent — while you have no cards in hand, sources you control deal double damage. */
  'hellbentDoubleDamageDealtByControlledSources',
  /** CR 601.2f / Grand Arbiter Augustin IV: white spells you cast cost {1} less and blue spells you cast cost {1} less. */
  'whiteAndBlueSpellsYouCastCostOneLess',
] as const;
export const StaticGameRuleSchema = z.enum(STATIC_GAME_RULES);
export type StaticGameRule = z.infer<typeof StaticGameRuleSchema>;

/**
 * Which permanents a static ability reaches. Compiles to one kernel
 * `ObjectFilter`; scopes that reach an opponent's permanents, or noncreature
 * permanents, are deliberately outside DSL v1.
 */
export const STATIC_SCOPES = ['self', 'creaturesYouControl', 'otherCreaturesYouControl'] as const;
export const StaticScopeSchema = z.enum(STATIC_SCOPES);
export type StaticScope = z.infer<typeof StaticScopeSchema>;

/**
 * Whole-battlefield scopes available only to hand-authored engine cards.
 *
 * `STATIC_SCOPES` remains the frozen model-facing tuple used in prompts and
 * recorded answer schemas. The full card union opts into this wider schema,
 * so a reference card can state a global rule without expanding what the set
 * generator may invent.
 */
export const ENGINE_STATIC_SCOPES = [
  ...STATIC_SCOPES,
  'landsYouControl',
  'allLands',
  'allCreatures',
  'allPermanents',
  'permanentsYouControl',
  'otherPermanentsYouControl',
  'creaturesOpponentsControl',
  /**
   * CR 702.95: the source creature and the creature it is paired with, and
   * nothing at all while the source is unpaired. The pair is live game state
   * (`pairCreatures` writes it, CR 702.95e breaks it), so this scope has no
   * filter, subtype or condition of its own to narrow it.
   */
  'pairedCreatures',
] as const;
export const EngineStaticScopeSchema = z.enum(ENGINE_STATIC_SCOPES);
export type EngineStaticScope = z.infer<typeof EngineStaticScopeSchema>;

/**
 * Which permanents a **one-shot** effect reaches when it reaches more than one.
 *
 * A separate tuple from `STATIC_SCOPES` rather than a widening of it, and the
 * reason is that the two words are evaluated at different moments and by
 * different machinery. A static scope is re-evaluated continuously by the CR
 * 613 layer walk; a one-shot scope is evaluated once, as the spell resolves,
 * and CR 609.2 then fixes the set for the rest of the resolution. The members
 * that make sense are not the same either — `self` is meaningless on a sorcery
 * and this tuple's member is meaningless on an anthem — so two tuples keep both
 * exhaustive switches total, which is the only thing that makes them worth
 * having.
 *
 * The first three members read their player off the effect's own target, which
 * is why the card that needed this needed `targetOpponent` first. That also
 * settles CR 115.1: the *player* is targeted and the objects are not, so the
 * enumeration still offers one choice per effect and an object that arrives
 * mid-resolution is not in the set.
 *
 * The second member is the one that made this a vocabulary rather than a flag.
 * `creaturesThatPlayerControls` says *which* objects and the battlefield is
 * assumed; `creatureCardsInPlayerHand` has to say *where* as well, because a
 * hand is a different zone with different contents and a different word for
 * what lives there — permanents on one side, cards on the other. Every reader
 * asks the scope for both halves rather than assuming the battlefield.
 *
 * The third member is the hand member's own reasoning applied to a graveyard:
 * CR 613 does not reach there either (CR 611.2c), so `creatureCardsInPlayerGraveyard`
 * reads printed values exactly as the hand scope does — `@mtg/kernel`'s
 * `zone-filter.ts` is what both could share, and only the graveyard arm is
 * wired up there today.
 *
 * The next three are the **untargeted board-space** group, appended by
 * `mtg-9u18` for the
 * sweepers M11 and M13 actually print. M11's four-mana white wrath, Pyroclasm,
 * Planar Cleansing, Back to Nature, Trumpet Blast, Rain of Blades, Glorious
 * Charge, Inspired Charge and Cower in Fear say a region of the board and no
 * player at all, and none of the three members above can hold one: each of those reads a
 * targeted player, and "destroy all creatures" targets nobody. So a scope names
 * a *space* and the objects inside it are chosen by a `scopeFilter`
 * (`effects.ts`) rather than by the scope word — which is why these three say
 * "permanents" where the three above say "creatures". The card type is the
 * filter's to say, and it has to be, because the nine cards above name four
 * different ones between them.
 *
 * Appended rather than inserted, and named rather than expressed as
 * "creaturesThatPlayerControls with a filter", because the subject differs:
 * `EFFECT_SCOPE_SUBJECT` below is the whole of that distinction and every
 * reader consults it instead of re-deriving it from the member's spelling.
 *
 * `permanentsOpponentsControl` is plural because that is what Magic prints
 * (Cower in Fear), and it reduces to the one opponent in this two-player
 * kernel; `@mtg/kernel`'s `opponentOf` is where the reduction happens, so a
 * kernel that ever seats three players changes there and not here.
 *
 * The penultimate member is untargeted for a different reason: it reads the union of
 * every player's graveyard rather than a board region relative to the
 * resolving controller. Giving it its own `allPlayers` subject keeps a caller
 * from treating it as either a targeted-player zone or a controller-relative
 * space. The scope already fixes both the zone and the printed creature-card
 * filter, so validation refuses a target or a second `scopeFilter` beside it.
 * The final member reads either the targeted player or a targeted permanent's
 * current controller, which keeps that resolution-time relationship explicit.
 */
export const EFFECT_SCOPES = [
  'creaturesThatPlayerControls',
  'creatureCardsInPlayerHand',
  'creatureCardsInPlayerGraveyard',
  'allPermanents',
  'permanentsYouControl',
  'permanentsOpponentsControl',
  'creatureCardsInAllGraveyards',
  'targetAndPermanentsItsPlayerControls',
  'targetAndCreaturesSharingColor',
  'targetAndCreaturesSharingName',
  'targetAndPermanentsSharingName',
  'yourGraveyardInstantOrSorcery',
  'artifactAndEnchantmentCardsInAllGraveyards',
  'permanentsThatPlayerControls',
  'creaturesDefendingPlayerControls',
  'attackingCreatures',
] as const;
export const EffectScopeSchema = z.enum(EFFECT_SCOPES);
export type EffectScope = z.infer<typeof EffectScopeSchema>;

/**
 * Whom a one-shot scope reads its group off: the player the effect targeted,
 * the player resolving it, or all players at once.
 *
 * The two words a card prints for a group differ in exactly this and in nothing
 * else. "All creatures target player controls" names a player, chooses it, and
 * the group falls out of the choice; "destroy all creatures" chooses nothing
 * (CR 115.1) and the group is a region of the board read as the spell resolves.
 * A validator that let the two mix would admit "destroy all creatures target
 * player controls" printed with no target slot, and a resolution that guessed
 * would sweep whichever board it happened to find.
 *
 * A total record rather than a predicate over the member's spelling, so a scope
 * appended tomorrow has to answer the question rather than inherit an answer
 * from how it was named. `checkEffectScope` (`validate/effects.ts`), the
 * renderer and `@mtg/kernel`'s `scopedGroup` all read this one table.
 */
export type EffectScopeSubject =
  | 'targetedPlayer'
  | 'resolvingController'
  | 'allPlayers'
  | 'targetedPlayerOrPermanentController'
  | 'targetedCreatureAndColorMates'
  | 'targetedCreatureAndNameMates'
  | 'targetedPermanentAndNameMates';

export const EFFECT_SCOPE_SUBJECT = {
  creaturesThatPlayerControls: 'targetedPlayer',
  creatureCardsInPlayerHand: 'targetedPlayer',
  creatureCardsInPlayerGraveyard: 'targetedPlayer',
  allPermanents: 'resolvingController',
  permanentsYouControl: 'resolvingController',
  permanentsOpponentsControl: 'resolvingController',
  creatureCardsInAllGraveyards: 'allPlayers',
  targetAndPermanentsItsPlayerControls: 'targetedPlayerOrPermanentController',
  targetAndCreaturesSharingColor: 'targetedCreatureAndColorMates',
  targetAndCreaturesSharingName: 'targetedCreatureAndNameMates',
  targetAndPermanentsSharingName: 'targetedPermanentAndNameMates',
  yourGraveyardInstantOrSorcery: 'resolvingController',
  artifactAndEnchantmentCardsInAllGraveyards: 'allPlayers',
  permanentsThatPlayerControls: 'targetedPlayer',
  creaturesDefendingPlayerControls: 'resolvingController',
  attackingCreatures: 'resolvingController',
} as const satisfies Readonly<Record<EffectScope, EffectScopeSubject>>;

/**
 * The subject families of `EFFECT_SCOPES`, as types, read off the table above rather
 * than spelled out a second time.
 *
 * A consumer that can only handle one half says so in its signature and gets
 * the other half refused at compile time — `@mtg/forge-export`'s zone-move
 * tables are keyed `TargetedPlayerScope`, because `ChangeZoneAll` needs an
 * `Origin$` and a space scope has no zone to name. Written as a mapped type
 * over the const table so that appending a scope to `EFFECT_SCOPES` and
 * answering the subject question puts it in exactly one of these three, and every
 * table keyed by them fails to compile until it says what the new member does.
 * That is the whole reason the table above is `as const satisfies` rather than
 * annotated: an annotation would widen every value to `EffectScopeSubject` and
 * these types would all come out `never`.
 */
export type ScopesWithSubject<S extends EffectScopeSubject> = {
  [K in EffectScope]: (typeof EFFECT_SCOPE_SUBJECT)[K] extends S ? K : never;
}[EffectScope];

export type TargetedPlayerScope = ScopesWithSubject<'targetedPlayer'>;
export type SpaceScope = ScopesWithSubject<'resolvingController'>;
export type AllPlayersScope = ScopesWithSubject<'allPlayers'>;

/**
 * The narrowing the type above describes, at run time.
 *
 * TypeScript does not narrow a key from a lookup into its own table, so a
 * caller holding an `EffectScope` and needing one subject family needs these
 * predicates rather than a comparison. They read the same table the types are
 * derived from, so the two cannot disagree.
 */
export function isSpaceScope(scope: EffectScope): scope is SpaceScope {
  return EFFECT_SCOPE_SUBJECT[scope] === 'resolvingController';
}

export function isAllPlayersScope(scope: EffectScope): scope is AllPlayersScope {
  return EFFECT_SCOPE_SUBJECT[scope] === 'allPlayers';
}

/**
 * Which players an untargeted effect reaches when it reaches more than one.
 *
 * Two members, because two *sets of seats* are what the population names.
 * `eachPlayer` is "each player draws a card" (Temple Bell, M11 217; Jace
 * Beleren's +2, M11 58) and "each player loses 3 life" (Howling Banshee, M11
 * 100); `eachOpponent` is "each opponent discards a card" (Liliana's Specter,
 * M11 104). Neither is an `EffectScope` — that vocabulary names *objects* and
 * every reader of it asks which zone and which bodies — and neither is a
 * `TargetKind` either, because "each player" chooses nothing (CR 115.1) and a
 * target kind is a choice the kernel has to enumerate and record.
 *
 * A tuple rather than a boolean for `PT_COUNT_SOURCES`' reason, and the second
 * member is why: "each opponent" is a different set and not the negation of
 * the first, so a flag would have had to be renamed to admit it. It is also
 * not `targetOpponent` spelled loosely. This kernel seats two players, so the
 * two phrases pick out the same seat, and they are still different cards —
 * a target is chosen (CR 115.1), so hexproof answers it and CR 608.2b takes
 * the whole ability when the chosen seat stops being legal; a scope chooses
 * nothing, so neither happens. Ravenous Rats (M13 106) prints the targeted
 * twin of the Specter's line in the same corpus, and giving two printed
 * identities one DSL sentence is what this member exists to avoid.
 *
 * `GRAVEYARD_OWNERS` (`effects.ts`) is the same shape one field over — an
 * untargeted "whose", resolved against the effect's own controller.
 */
export const PLAYER_SCOPES = ['eachPlayer', 'eachOpponent'] as const;
export const PlayerScopeSchema = z.enum(PLAYER_SCOPES);
export type PlayerScope = z.infer<typeof PlayerScopeSchema>;

/**
 * What a static ability does: P/T (CR 613.4c, layer 7c), a keyword (CR 613.1f,
 * layer 6), a characteristic-defining P/T (CR 613.4a, layer 7a), one of four
 * replacement effects, or one of eleven combat restrictions.
 *
 * The characteristic-changing members are layers, and for as long as they were the only members
 * this tuple could say so: each compiles to one `ContinuousEffect` and the
 * CR 613 walk resolves it. The replacements are not layers and
 * are not modifications of anything in a scope — CR 614 replacement effects
 * change an event before it happens, which the layer system never sees. They
 * live here anyway because a static ability is exactly where Magic prints them
 * (Furnace of Rath, Rhox Faithmender, Obstinate Baloth) and because the alternative was a fourth
 * ability kind whose only difference from `static` is which kernel array it
 * registers into. `packages/kernel/src/static-replacements.ts` is that array's
 * registration, written beside `registerStatics` rather than inside it for the
 * reason `cost.ts` gives about the same seam.
 *
 * Two members rather than one carrying an event name, because every consumer
 * of this tuple would have had to switch on that name anyway: the sentence, the
 * Forge form, the replaced event and the price all differ between them, so a
 * shared member would have bought one arm and paid for it with an inner switch
 * in each.
 *
 * `cantAttack`, `cantBlock` and `cantBeBlocked` already existed as
 * `AuraModification`s (`card.ts`) — Pacifism's whole shape is "this
 * restriction, attached to something", queried live off the attachment
 * relation. M11/M13 needed the same three restrictions printed directly on a
 * creature's own static, with no Aura anywhere on the board, so `mtg-t3ik`
 * widened this tuple with the same three kinds a second way and gave the
 * kernel a second live query, over printed statics instead of the attachment
 * relation (`packages/kernel/src/combat.ts`'s `hasCombatModification`). Also
 * hand-authored is `attacksEachCombatIfAble` (CR 508.1d), `mustBeBlockedIfAble`
 * (CR 509.1c) and `blockOnlyCreaturesWithKeyword` (CR 509.1b's own worked
 * example is "this creature can block only creatures with flying").
 * `cantBeBlockedBySubtype` (`mtg-nhyv.57`) is Juggernaut's "can't
 * be blocked by Walls", and it is the one CR 509.1b restriction whose second
 * permanent no scope on this ability can reach — `ability-shape.ts` argues why
 * it carries a field where five of its neighbors do not. None of the eleven
 * compiles to a `ContinuousEffect` — none changes a printed characteristic, so
 * there is no layer to put it in — and none is a CR 614 replacement either, so
 * `classifyStaticModification` (`static-modification-class.ts`) sorts all eleven
 * into a third class, `'combat'`, that the kernel's attack- and
 * block-declaration legality reads directly rather than through the layer walk
 * or `state.replacements`.
 *
 * Hand-authored only, deliberately absent from `ModelStaticModificationSchema`
 * (`ability-shape.ts`): the containment invariant is that the generator's
 * output space stays inside the engine's, and a set whose generator could
 * print "this creature must be blocked if able" on every rare would print a
 * format where combat math stops being the player's decision, exactly the
 * failure mode `doubleDamage`/`doubleLifeGain` are kept off that schema for.
 */
export const STATIC_MODIFICATION_KINDS = [
  'statBonus',
  'grantKeyword',
  'loseAndCantHaveKeyword',
  'grantKeywordAbilities',
  'grantTriggeredAbility',
  'grantActivatedAbility',
  'grantAnyColorManaAbility',
  'grantManaAbility',
  'definePt',
  'statBonusPer',
  'statBonusPerColor',
  'addSubtype',
  'addCardType',
  'becomesArtifactCreature',
  'doubleDamage',
  'doubleLifeGain',
  'doublePlusOnePlusOneCountersOnCreaturesYouControl',
  'addCountersOnControlledPermanents',
  'addCountersOnYou',
  'discardedByOpponentEntersBattlefield',
  'creaturesYouControlEnterWithPlusOnePlusOneCounterFromGraveyard',
  'otherCreaturesYouControlEnterWithCountersEqualToPower',
  'preventDamageToSelfAndRemoveCounters',
  'preventDamageToYouFromOpponentSources',
  'cantHaveCounters',
  'preventDamagePutMinusOneCounters',
  'hasActivatedAbilitiesOfLinkedExile',
  'cantAttack',
  'cantBlock',
  'cantBeBlocked',
  'attacksEachCombatIfAble',
  'mustBeBlockedIfAble',
  'canBlockAnyNumber',
  'canBlockAdditionalCreature',
  'canAttackAsThoughNoDefender',
  'blockOnlyCreaturesWithKeyword',
  'cantBeBlockedBySubtype',
  'cantBeBlockedExceptByMinBlockers',
  'cantAttackUnlessDefendingControls',
  'cantAttackDuringExtraTurns',
  'cantBeBlockedExceptBySubtype',
  'cantBeBlockedByFilter',
  'cantBeBlockedByLowerPowerThanSource',
  'cantBeBlockedByMoreThanOne',
  'cantAttackWithoutAnyOf',
  'cantAttackOrBlock',
  'cantAttackOrBlockAlone',
  'preventCombatDamage',
  'cantTransform',
  'doesNotUntap',
  'damageCannotReduceControllerLifeBelow',
  'notACreature',
  'addChosenCreatureType',
  'cantAttackUnlessDefendingPlayerControlsLandType',
  'statBonusPerSharedCreatureType',
  'shuffleIntoLibraryInsteadOfGraveyard',
  'gainActivatedAbilitiesOfOtherCreaturesWithCounter',
  'addColorsAndCreatureType',
  'cantBlockSubtype',
  'cantBeBlockedByKeyword',
  'selfDamageCantBePrevented',
  'doubleDamageToOpponentsAndPreventHalfToYou',
  'preventCombatDamageToSelfAndExileTopLibrary',
  'hasActivatedAbilitiesOfExiledCreatureCards',
  'exileInsteadOfDying',
  'mayChooseNotToUntap',
  'gainsActivatedAbilitiesFromAllGraveyardCreatures',
  'landsWithCounterAreCreatures',
  'removeKeywordAbility',
  'assignCombatDamageAsThoughUnblocked',
  'statBonusFromLinkedExile',
  'statBonusOfChosenColor',
  'cantBeBlockedExceptByCount',
  'preventDamageToYouAndCreaturesYouControl',
  'reduceActivatedAbilityCost',
  'opponentsCreaturesEnterTapped',
  'cantBlockWithPowerAtMost',
  'addDamageFromControlledSources',
  'becomesBasicLandType',
  'nonbasicLandwalk',
  'cantBeBlockedBySubtypes',
  'ifSelfWouldDiePutOnBottomOfLibrary',
  'grantSacrificeSourceDamageAbility',
  'creaturesYouControlEnterAsCopyOfSelf',
  'subtypeCombatDamageToPlayerMillsInstead',
  'doesNotUntapDuringUntapStep',
  'preventDamageToYouFromCreatures',
  'animateOtherNonAuraEnchantments',
  'addChosenBasicLandType',
  'grantKeywordToCombatPartners',
  'cantBeBlockedExceptByAtLeast',
  'cantAttackUnlessReturnPermanent',
  'cantBeBlockedUnlessAllBlock',
  'cantBeBlockedByPowerLessThanLandCount',
  'cantAttackUnlessDefendingControlsEnchantmentOrEnchanted',
  'blocksEachCombatIfAble',
  'mustBeBlockedByAllSelfOrEnchanted',
  'eachLegendaryCreatureGetsBonusPerOther',
  'protectionFromChosenColor',
  'addLifeGain',
  'creaturesDamagedBySelfExileIfDie',
  'preventNoncombatDamageToOtherControlledCreatures',
  'preventDamageFromBlockedCreatures',
  'redirectAllDamageFromControllerToSelf',
  'exileNoncastNontokenCreatures',
  'dynamicSelfStatBonus',
  'animateSelfDuringYourTurn',
  'preventAllDamageToSelfDuringYourTurn',
  'copyLinkedExileCreatureStatsAndTypesKeepingSubtype',
  'halveAllDamageRoundedDown',
  'preventDamageToControlledCreaturesFromControlledSources',
  'preventDamageFromSelfToRedCreatures',
  'damageToSelfBecomesPlusOneCounters',
  'selfCombatDamageToPlayerCountersAndMill',
  'eachLandGetsPlusTwoWhileCreature',
  'enchantedFlameKinBuff',
  'hellbentGobhobblerBuff',
  'characteristicAllColors',
] as const;
export const StaticModificationKindSchema = z.enum(STATIC_MODIFICATION_KINDS);
export type StaticModificationKind = z.infer<typeof StaticModificationKindSchema>;

/**
 * What a characteristic-defining P/T (CR 613.4a) counts.
 *
 * One member, the shape Tarmogoyf needs — "the number of card types among
 * cards in all graveyards" — a *distinct-value* count read from printed
 * cards, not a battlefield `ObjectFilter` cardinality. A widening arrives
 * with the card that needs it, not before, the same discipline
 * `EFFECT_SCOPES` states for its own third member: a self-referential
 * battlefield CDA ("this creature's power equals the number of Zombies you
 * control") is a real card too, but nothing in this slice prints one yet, so
 * it stays out until one does.
 */
export const PT_COUNT_SOURCES = ['graveyardCardTypesEach'] as const;
export const PtCountSourceSchema = z.enum(PT_COUNT_SOURCES);
export type PtCountSource = z.infer<typeof PtCountSourceSchema>;

/** Printed English for what a `PtCountSource` counts; `oracle.ts` reads this. */
export const PT_COUNT_PRINT_TEXT: Readonly<Record<PtCountSource, string>> = {
  graveyardCardTypesEach: 'the number of card types among cards in all graveyards',
};

/**
 * CR 603 trigger conditions: what a printed trigger watches for.
 *
 * The first three watch the source itself. The rest scan a board or an event
 * that is not the source's own arrival, attack or death — a step beginning,
 * another permanent's arrival, a spell being cast, combat damage to a player,
 * a block being declared, life being gained. Every member is answered by an
 * event the kernel already emits: `permanentEntered`, `zoneChanged` out of the
 * battlefield, `attackersDeclared`, `stepBegan`, `spellCast`, `damageDealt`,
 * `blockersDeclared` and `lifeChanged` (`packages/kernel/src/triggers.ts`
 * names which event answers which condition).
 *
 * This tuple preserves the existing named encodings, including filtered
 * siblings such as "you cast a spell" and "you cast an instant or sorcery."
 * New selector families use the separate structured event form when it can
 * represent their semantics exactly.
 */
export const TRIGGER_CONDITIONS = [
  'selfEnters',
  'selfAttacks',
  'selfDies',
  /** Any battlefield departure, regardless of the destination zone. */
  'selfLeavesBattlefield',
  /** The source moved specifically from the battlefield to a graveyard. */
  'selfPutIntoGraveyardFromBattlefield',
  /** The source card moved from any zone into a graveyard. */
  'selfPutIntoGraveyardFromAnywhere',
  /** The creature this Aura enchanted died; retain that creature's controller. */
  'enchantedCreatureDies',
  'enchantedPermanentLeavesBattlefield',
  'selfPutIntoGraveyardFromLibrary',
  'oneOrMoreControlledCreaturesAttack',
  /** The land this Aura currently enchants became tapped; retain that land's controller. */
  'enchantedLandBecomesTapped',
  /**
   * CR 603.2c: the source became the target of a spell or ability.
   *
   * This is one condition across the four target-choice records the kernel
   * emits: casting a spell, copying a spell, activating an ability, and choosing
   * targets for a triggered ability. The target chooser and the source's
   * controller are irrelevant; only the source object's id is compared.
   *
   * Hand-authored only: it is deliberately absent from
   * `MODEL_TRIGGER_CONDITIONS`, so adding exact Phantom Beast support does not
   * widen the generator's output schema or invalidate recorded fixtures.
   */
  'selfBecomesTarget',
  /**
   * This permanent became the target of a stack object controlled by an
   * opponent of its controller.
   *
   * Frost Titan is narrower than `selfBecomesTarget` in the one place that
   * matters: a friendly spell or ability does not fire it. The matching stack
   * object is retained as event context rather than chosen as a CR 115 target,
   * because the trigger must be able to counter either a spell or an ability
   * and ordinary `TargetSpec` deliberately exposes only targetable spells.
   *
   * Hand-authored only: the generator's frozen trigger subset does not gain a
   * clause whose stack-reference semantics it has not been taught to compose.
   */
  'selfBecomesTargetByOpponent',
  'controlledCreatureAttacksAlone',
  /** The source itself attacked and no other creature attacked in this declaration. */
  'selfAttacksAlone',
  /** The source and at least three other creatures attacked in this declaration. */
  'selfAndThreeOthersAttack',
  'selfAndTwoOthersAttack',
  'selfBecomesUntapped',
  /** CR 603.6b: the beginning of your upkeep step. */
  'beginningOfYourUpkeep',
  /** CR 603.6b: the beginning of every player's upkeep step. */
  'beginningOfEachPlayersUpkeep',
  /**
   * CR 603.6b: the beginning of every player's draw step (Howling Mine). It retains the
   * player whose draw step it is, which the effect reads as \"that player\".
   *
   * Hand-authored only: deliberately absent from `MODEL_TRIGGER_CONDITIONS`.
   */
  'beginningOfEachPlayersDrawStep',
  /** CR 603.6b: the beginning of your end step. */
  'beginningOfYourEndStep',
  /**
   * CR 603.6e: another permanent you control enters the battlefield.
   *
   * "Another" is the id comparison `conditionsFrom` already needs for every
   * scan-the-board condition (the source is never the entering permanent
   * itself), and CR 603.6e is explicit that simultaneous arrivals still see
   * each other — a token doubling spell that makes two tokens at once still
   * fires this on both, which is why the exclusion is by id and not by "was
   * anything else already on the battlefield".
   */
  'anotherControlledPermanentEnters',
  /** Landfall: any land enters under this permanent's controller, including itself. */
  'controlledLandEnters',
  /**
   * A land with one declared basic land subtype entered under this ability's
   * controller. The subtype is carried by the triggered ability's
   * `landSubtype` field rather than baked into five condition names, so one
   * kernel event path covers Plains through Forest and nonbasic lands with a
   * basic land type correctly.
   *
   * Hand-authored only. The paired `triggerZone` field can make the source
   * function from its owner's graveyard; neither declaration widens the model
   * schema or invalidates recorded generation fixtures.
   */
  'controlledLandSubtypeEnters',
  /**
   * A creature enters under this permanent's controller, including this
   * permanent itself when it is a creature. This is deliberately distinct
   * from the `anotherControlledCreatureEnters` sibling: Leyline of Vitality's
   * source text has no source exclusion, and a future creature with the same
   * wording must see its own arrival.
   *
   * Hand-authored only: it remains outside `MODEL_TRIGGER_CONDITIONS`.
   */
  'controlledCreatureEnters',
  'controlledCreatureWithPowerFourOrGreaterEnters',
  /**
   * The creature-filtered sibling of `anotherControlledPermanentEnters`. Most
   * printed cards asking "another creature enters" mean exactly that and not
   * "another permanent", so the narrower member exists for the same reason
   * `selfDiesNotSacrificed` exists beside `selfDies`: a filter a card actually
   * wants, named rather than left unreachable.
   */
  'anotherControlledCreatureEnters',
  /** CR 601.2i: you cast a spell, of any kind. */
  'youCastSpell',
  'youCastThisSpell',
  'youCastSpellTargetingSelf',
  /**
   * The instant/sorcery-filtered sibling of `youCastSpell`, for the "whenever
   * you cast an instant or sorcery spell" cards a creature or enchantment
   * prints far more often than the unfiltered version.
   */
  'youCastInstantOrSorcery',
  /** CR 601.2i: a spell you cast has no creature card type. */
  'youCastNoncreatureSpell',
  /**
   * CR 510.1c: the source dealt combat damage, and a player took it.
   *
   * The player-recipient half of what `selfDealsCombatDamageToCreature`
   * already narrows `damageDealt` down to; the two are siblings on the same
   * event rather than one condition with a recipient filter, for the same
   * reason every other pair in this tuple is two members. Unlike the creature
   * arm, a damaged player is not a retained referent: none of the effects this
   * slice expresses target "the player this creature just hit", so
   * `triggeringOid` stays absent here and `TriggerContextKind` stays
   * unwidened.
   */
  'selfDealsCombatDamageToPlayer',
  /** A controlled creature dealt combat damage to a player; retain that creature and the final amount. */
  'controlledCreatureDealsCombatDamageToPlayer',
  /**
   * CR 509.1h / CR 603.6: the source was declared as a blocker.
   *
   * `blockersDeclared` carries the whole set of blocks in one event
   * (`packages/kernel/src/events.ts`), one entry per attacker with its
   * assigned blockers, so the source's id has to be searched for inside every
   * block's blocker list rather than read off a single field the way
   * `selfAttacks` reads `attack.oid`.
   */
  'selfBlocks',
  /**
   * The creature enchanted by this Aura was declared as an attacker or blocker.
   *
   * The source is the Aura, not the creature. The kernel reads the live
   * attachment when combat is declared, so moving the Aura moves the watch and
   * an unattached Aura watches nothing. Hand-authored only: the generator has
   * no attachment-relative trigger vocabulary.
   */
  'enchantedCreatureAttacksOrBlocks',
  'equippedCreatureDealsCombatDamageToPlayer',
  /**
   * Damage was dealt to the creature this Equipment is attached to (Hot Soup).
   * Watched through the live attachment when the damage event is recorded;
   * hand-authored only, like the other attachment-relative watches.
   */
  'equippedCreatureIsDealtDamage',
  /**
   * The creature this Equipment was attached to died (Avarice Amulet). The
   * attachment is read from the departure event, so the Equipment still
   * watches the creature that was equipped when it left.
   */
  'equippedCreatureDies',
  /**
   * The creature enchanted by this Aura became a target of one spell or ability.
   * The live attachment is read when the target event is recorded, and repeated
   * target slots on one stack object still form one event. Hand-authored only.
   */
  'enchantedCreatureBecomesTarget',
  /**
   * CR 509.3b: the source blocked one particular creature.
   *
   * Unlike `selfBlocks`, this condition names the opposing creature and fires
   * once per such pairing. That distinction matters when another effect lets
   * one creature block more than one attacker: "whenever this creature
   * blocks" fires once, while "whenever this creature blocks a creature"
   * fires once for each creature it blocked. The paired creature is retained
   * as `triggeringCreature`; CR 115 does not make it a target.
   *
   * Hand-authored only. The generator cannot name the retained referent and
   * this member is deliberately absent from `MODEL_TRIGGER_CONDITIONS`.
   */
  'selfBlocksCreature',
  /**
   * CR 119.3 / CR 702.15e: the controller gained life, lifelink included.
   *
   * `damage.ts`'s `gainLife` is the single function that ever emits
   * `lifeChanged` with a positive delta, under `reason: 'gainLife'` or
   * `reason: 'lifelink'` — the two are one trigger condition, not two, because
   * CR 702.15e already settled that lifelink is a way of gaining life and not
   * a kind of its own. Every function that takes life away reports a reason
   * this member is not — `damage.ts`'s own life-loss half reports `'damage'`
   * and `life.ts`'s `loseLife` reports `'lifeLoss'` — so no negative-delta
   * event answers it. A life total *set* upward is not the exception it looks
   * like: CR 118.5 says the player gains the difference, so `setLife` routes
   * through `gainLife` and this trigger fires, which is what the printed cards
   * do.
   */
  'youGainLife',
  /**
   * CR 701.17b: dying, but not by having been sacrificed.
   *
   * A trigger condition rather than a `Condition`, and the choice is the whole
   * reason this member has a docblock. `Condition` (`condition.ts`) asks the
   * board a question — how many Merfolk do you control — and is re-asked
   * continuously by the layer walk. "It wasn't sacrificed" is not a question
   * about the board at all: nothing on any battlefield, in any graveyard, at
   * any moment, distinguishes a creature that was destroyed from one its
   * controller ate. It is a question about *how the event that fired this
   * trigger happened*, and a trigger condition is already exactly that — the
   * tuple's other members name events too, and `controlledCreatureAttacksAlone`
   * is already a compound event description rather than a bare one. Putting it
   * on `Condition` would also have asked every one of `Condition`'s
   * `switch`/`assertNever` readers (`condition.ts` names all five) to grow a
   * dispatch case they do not need for it.
   *
   * Hand-authored only: it is deliberately absent from
   * `MODEL_TRIGGER_CONDITIONS`, so the generator's space stays inside the
   * engine's. The card that asked for it is the flagship set's Gloom Hands,
   * whose token must not be payable by sacrificing it.
   */
  'selfDiesNotSacrificed',
  /**
   * CR 510.1: the source dealt combat damage, and a creature took it.
   *
   * A trigger condition rather than a `Condition` for the same reason
   * `selfDiesNotSacrificed` is one, and the reason is sharper here. `Condition`
   * asks the board a standing question and is re-asked by every layer walk; no
   * standing question about any board distinguishes a creature that took two
   * damage in combat from one that took two off a burn spell. Damage marked on
   * a permanent records an amount, not a cause, and by the time anything could
   * read it the combat damage step has ended. The cause is a property of the
   * event, and a trigger condition is a description of an event — the tuple's
   * other members already name compound ones.
   *
   * The damaged creature is the referent, and it is the *existing*
   * `triggeringCreature` target kind rather than a second one: a retained
   * referent from the triggering event is exactly what that kind already means,
   * and CR 115 does not target it here either. `packages/kernel/src/triggers.ts`
   * reads it off the `damageDealt` event's recipient.
   *
   * Hand-authored only: deliberately absent from `MODEL_TRIGGER_CONDITIONS`, so
   * the generator's output space stays inside the engine's enforceable space.
   * The generator has no way to name the referent — `MODEL_TARGET_KINDS` does
   * not carry `triggeringCreature` — so a condition it could print would be a
   * trigger it could not aim.
   *
   * The flagship set's Gloom N is the ability word on it (`gloomAbility`),
   * Toxic's shape with the counters landing on the creature rather than on a
   * player. The condition stays shared rather than reserved, the way Flurry
   * rush's below is: the set's white-green legend grows himself off the same
   * event, and only the exact envelope earns the word.
   */
  'selfDealsCombatDamageToCreature',
  /**
   * CR 509.1a / CR 509.1h, both halves of one block, filtered by power: the
   * source blocked a creature with greater power, or a creature with greater
   * power blocked it.
   *
   * The flagship set's Flurry rush is the mechanic that asked for it, and the
   * design intent is the whole reason the two halves are one condition rather
   * than two: the ability word rewards winning a combat through timing rather
   * than through raw size, so it has to read the *pairing* — this creature and
   * a bigger one, whichever of them chose the fight. A card printing only the
   * blocking half would go blank the moment its controller stopped attacking
   * into it, which is exactly the board state the mechanic exists to make
   * interesting.
   *
   * "Greater power" is compared once, when blockers are declared, against the
   * characteristics both creatures have at that moment — a pump spell cast
   * afterward in the declare-blockers step does not retroactively fire or unfire
   * it, the same way CR 509.1a's own legality checks are made at declaration.
   * The comparison is strict: an equal-power blocker is not greater, which is
   * what keeps a 3/3 from triggering off another 3/3.
   *
   * One trigger per qualifying creature, not per block. A double block by two
   * larger creatures is two triggering events under CR 603.2, because the
   * condition names a creature and two creatures satisfy it, and the retained
   * referent differs between them.
   *
   * The referent is the *existing* `triggeringCreature` target kind rather than
   * a second one, for `selfDealsCombatDamageToCreature`'s reason: a retained
   * referent from the triggering event is what that kind already means, and CR
   * 115 does not target it here either.
   *
   * Hand-authored only: deliberately absent from `MODEL_TRIGGER_CONDITIONS`, so
   * the generator's output space stays inside the engine's enforceable space.
   * The generator has no way to name the referent — `MODEL_TARGET_KINDS` does
   * not carry `triggeringCreature` — so a condition it could print would be a
   * trigger it could not aim.
   */
  'selfBlocksOrIsBlockedByGreaterPower',
  /**
   * CR 509.3c and CR 509.3d: the source blocked a creature, or a creature
   * blocked the source. One trigger per pairing, because the condition names
   * "a creature" and each pairing is its own event under CR 603.2 (Engulfing
   * Slagwurm). Nothing filters by power, so equal and smaller creatures count.
   *
   * The other creature of the pairing is the retained `triggeringCreature`,
   * with its power and toughness as they stood when blockers were declared.
   * The retained values are only the fallback: an effect reads the live value
   * while that creature is still the same object on the battlefield, and the
   * retained one once it is not (CR 608.2h).
   *
   * Hand-authored only and absent from `MODEL_TRIGGER_CONDITIONS`, for
   * `selfBlocksOrIsBlockedByGreaterPower`'s reason.
   */
  'selfBlocksOrIsBlockedByCreature',
  /**
   * CR 603.6e and CR 508.1, as one printed condition: the source entered the
   * battlefield, or it was declared as an attacker.
   *
   * `selfBlocksOrIsBlockedByGreaterPower`'s shape, and the argument for one
   * member rather than two abilities is the same one Magic itself makes by
   * printing the line this way. The M11 Titan cycle is five mythics whose whole
   * design is that the payoff arrives twice — once when the body lands and once
   * every combat afterwards — and a card printing the two halves as two
   * abilities is a different card: CR 603.2 would fire both the turn a Titan
   * entered untapped and attacked, which is not what any of the five do.
   *
   * The kernel answers it from the two events the two halves already emit
   * (`permanentEntered` and `attackersDeclared`, `packages/kernel/src/
   * triggers.ts`), one match per event, so an entering attacker that somehow
   * did both inside one scan window fires it once per event and never twice on
   * one.
   *
   * No referent is retained. Neither half names a body nobody chose — the
   * source is the source in both — so this member stays off
   * `TRIGGERING_CREATURE_CONDITIONS` and `TriggerContextKind` stays unwidened.
   *
   * Hand-authored only: deliberately absent from `MODEL_TRIGGER_CONDITIONS`, so
   * the generator's output space stays inside the engine's enforceable space
   * and every recorded fixture key still replays.
   */
  'selfEntersOrAttacks',
  /** CR 701.28g: this permanent transformed onto the named face (Ravager of the Fells). Hand-authored only. */
  'selfTransformsInto',
  /** CR 603.6a / 701.28g: this permanent entered or transformed onto the named face (Huntmaster of the Fells). Hand-authored only. */
  'selfEntersOrTransformsInto',
  /**
   * CR 603.2c and CR 603.10: one or more creature cards were put into the
   * controller's graveyard from that player's library by one effect.
   *
   * "One or more" is one trigger per simultaneous move, not one per card: milling
   * three cards that include two creatures makes one Zombie, not two. The kernel
   * reads the zone changes one effect emits back to back as one move, and the
   * rest of an ordinary mill, a selection's rest-into-graveyard and a revealed
   * pile's graveyard half all arrive that way. Only the controller's own cards
   * from the controller's own library count, since the printed text says "your
   * graveyard from your library".
   *
   * Hand-authored only: deliberately absent from `MODEL_TRIGGER_CONDITIONS`.
   */
  'youCreatureCardsPutIntoGraveyardFromLibrary',
  /**
   * CR 601.2i and CR 105.2, as five members rather than one member with a color
   * field: a player cast a spell of this color.
   *
   * M11 prints the cycle as five two-mana artifacts, one per color, each of
   * which may gain its controller a life, and two things about the printed line
   * decide the shape. The first is *whose* spell. The line says "a player", not
   * "you", so the trigger watches the whole table and `conditionsFrom` scans the
   * entire battlefield rather than the caster's half of it — the only condition
   * in this tuple that does. `youCastSpell` and `youCastInstantOrSorcery` are
   * not wider versions of this with a color dropped; they are the
   * controller-filtered readings of the same event and stay separate for that
   * reason rather than for a color one.
   *
   * The second is the color, and it is five members because each artifact
   * watches every player for exactly one color. The engine-only `spellColors`
   * field instead refines `youCastSpell`: it watches only its controller and
   * treats several listed colors as one any-of filter, so a multicolored spell
   * fires once. Neither shape can stand in for the other without changing who
   * triggers it or how many triggers a multicolored spell creates.
   * `COLOR_CAST_TRIGGER_CONDITIONS` below is the single map from a color to this
   * cycle's member, so nothing assembles a member name by concatenating a letter
   * onto a prefix.
   *
   * A multicolored spell answers each of its colors exactly once (CR 105.2b),
   * which is what the printed cards do: one white-blue spell gains a life off a
   * Feather and a life off an Eye, and neither of them twice.
   *
   * Hand-authored only: deliberately absent from `MODEL_TRIGGER_CONDITIONS`, so
   * the generator's output space stays inside the engine's enforceable space and
   * every recorded fixture key still replays.
   */
  'aPlayerCastsWhiteSpell',
  /** Blue's member of the cycle `aPlayerCastsWhiteSpell` argues for. */
  'aPlayerCastsBlueSpell',
  /** Black's member of the cycle `aPlayerCastsWhiteSpell` argues for. */
  'aPlayerCastsBlackSpell',
  /** Red's member of the cycle `aPlayerCastsWhiteSpell` argues for. */
  'aPlayerCastsRedSpell',
  /** Green's member of the cycle `aPlayerCastsWhiteSpell` argues for. */
  'aPlayerCastsGreenSpell',
  /**
   * CR 119.3 read from across the table: an opponent of this permanent's
   * controller was dealt damage that was not combat damage.
   *
   * M11's red 1/3 flying Elemental prints it. `combat` is the flag `applyDamage`
   * carries through the replacement pipeline, so this member is the exact
   * complement on the `damageDealt` event of what `selfDealsCombatDamageToPlayer`
   * reads there, and no single event can answer both.
   *
   * "An opponent" rather than "a player" is the whole of the controller test,
   * and it is why this scan runs with an inverted filter. Every other
   * board-scanning condition in this tuple enumerates the permanents of the
   * player the event names; this one enumerates the permanents of everybody who
   * is *not* that player, because the seat that took the damage is the seat that
   * must not fire. The source is not part of the condition at all — the printed
   * line never says who dealt it, so a burn spell, a tapped creature's ability
   * and an opponent's own artifact hurting them are one event to this member.
   *
   * No referent is retained. The damaged player is not a body any effect in this
   * vocabulary aims at, so `triggeringOid` stays absent and `TriggerContextKind`
   * stays unwidened, for the reason `selfDealsCombatDamageToPlayer` gives.
   *
   * Hand-authored only: deliberately absent from `MODEL_TRIGGER_CONDITIONS`, so
   * the generator's output space stays inside the engine's enforceable space.
   */
  'opponentDealtNoncombatDamage',
  /**
   * The power-filtered sibling of `anotherControlledCreatureEnters`: another
   * creature you control entered, and its power is 3 or greater.
   *
   * Garruk's Packleader (M11 177, M13 175) prints it, and the threshold is in
   * this member's name because it is in the card's. "Power 3 or greater" is a
   * printed constant rather than a parameter any card in this population varies,
   * and a numeric field on the triggered ability would owe the same four total
   * `Record`s the color cycle above declines to owe. `TRIGGER_POWER_THRESHOLD`
   * below is the one place the number is written, so the printed line and the
   * kernel's comparison cannot drift.
   *
   * Power is read at the moment the arrival is scanned, through the layer system
   * (`characteristicsOf`), which is CR 603.2's reading: the condition is checked
   * against the game as it exists immediately after the event, and
   * `permanentEntered` is emitted with the object already on the battlefield. So
   * a 2/2 arriving under an anthem fires it and a 4/4 arriving under a -2/-0
   * effect does not.
   *
   * A filter on the wider member and never a replacement for it, the way
   * `selfDiesNotSacrificed` filters `selfDies`: an arriving 4/4 answers this
   * condition and `anotherControlledCreatureEnters` and
   * `anotherControlledPermanentEnters` alike, and a card fires on the one it
   * printed.
   *
   * Hand-authored only: deliberately absent from `MODEL_TRIGGER_CONDITIONS`, so
   * the generator's output space stays inside the engine's enforceable space.
   */
  'anotherControlledCreatureWithPowerThreeOrGreaterEnters',
  'anotherControlledCreatureSubtypeEnters',
  /**
   * CR 121.1: this permanent's controller drew one card.
   *
   * `drawCards` emits one `cardDrawn` event for each card actually moved from
   * the library to the hand, so this member keeps Magic's per-card granularity:
   * drawing two cards fires it twice, while a failed draw from an empty library
   * fires it zero times. The source is not the drawn card. Like `youGainLife`,
   * the kernel scans the drawing player's battlefield and the ordinary
   * ability-list check decides which permanents print this condition.
   *
   * Hand-authored only: deliberately absent from `MODEL_TRIGGER_CONDITIONS`, so
   * exact Jace's Erasure support does not widen the generator schema or change
   * recorded fixture keys.
   */
  'youDrawCard',
  /** One opposing card draw, retaining the drawing player but not the card. Hand-authored only. */
  'opponentDrawsCard',
  /**
   * One card was discarded by an opponent of this permanent's controller.
   *
   * The kernel's discard record may carry several cards because one effect
   * can discard a batch. This condition is nevertheless per card: CR 603.2
   * sees each discarded card as the event Liliana's Caress names, so a batch
   * of two produces two triggers. The discarding seat is retained as a player
   * referent for `triggeringPlayer` and is never a CR 115 target.
   *
   * Hand-authored only: deliberately absent from
   * `MODEL_TRIGGER_CONDITIONS`, preserving generator containment.
   */
  'opponentDiscardsCard',
  /**
   * \"Whenever a player taps a land for mana\" (Manabarbs): any player, on any permanent
   * that can hold the ability. It retains the tapping player, which the effect reads as
   * \"that player\". One tap is one trigger however many mana the land adds, so the
   * kernel reads the tap event immediately before the first mana it produced.
   *
   * Hand-authored only: deliberately absent from `MODEL_TRIGGER_CONDITIONS`.
   */
  'aPlayerTapsLandForMana',
  /**
   * CR 603.6b again, and the unfiltered reading of it: the end step began, on
   * anybody's turn.
   *
   * `beginningOfYourEndStep` is fifteen members above and is *not* this one.
   * That member reads "your", so `conditionsFrom` narrows the `stepBegan` scan
   * to the permanents the active player controls; this member reads "the", so
   * it scans the whole battlefield. Arc Runner (M11 123) and Ball Lightning
   * print the unfiltered word, and on an opponent's turn the difference is the
   * whole card: the filtered member would leave a borrowed creature alive
   * through the turn it was meant to die in.
   *
   * A second member rather than a controller flag on the first, for the reason
   * the tuple's own header gives: `abilitiesOver`'s condition parameter is a
   * bare enum with no payload, so a filter is a named member. It is the same
   * split `selfDies` / `selfDiesNotSacrificed` already made.
   *
   * Hand-authored only: deliberately absent from `MODEL_TRIGGER_CONDITIONS`, so
   * the generator's output space stays inside the engine's enforceable space.
   */
  'beginningOfEndStep',
  'selfBecomesMonstrous',
  /** CR 702.112c: this permanent's status changed from not renowned to renowned. Hand-authored only. */
  'selfBecomesRenowned',
  /** CR 702.112c: a creature controlled by this permanent's controller became renowned. Hand-authored only. */
  'controlledCreatureBecomesRenowned',
  /**
   * Any other creature entered the battlefield, under either player's control.
   * The event retains that creature so an effect may read its power at
   * resolution. Hand-authored only: the model-facing condition tuple remains
   * frozen.
   */
  'anotherCreatureEnters',
  /**
   * A creature controlled by this permanent's controller moved from the
   * battlefield to a graveyard. The departed battlefield incarnation is the
   * retained creature referent, so effects may read its last-known power after
   * CR 400.7 has made the graveyard object a new incarnation.
   *
   * Hand-authored only: the model-facing trigger tuple remains frozen.
   */
  'controlledCreatureDies',
  /** Hand-authored: one match for each +1/+1 counter removed from the source. */
  'selfPlusOnePlusOneCounterRemoved',
  /** A creature attacks this permanent's controller or a planeswalker they control. */
  'creatureAttacksYouOrPlaneswalkerYouControl',
  /** The source permanent was dealt a nonzero amount of damage. */
  'selfIsDealtDamage',
  /**
   * The creature enchanted by this Aura was declared as an attacker. The attack-only half of
   * `enchantedCreatureAttacksOrBlocks`: the live attachment is read when combat is declared.
   * Hand-authored only.
   */
  'enchantedCreatureAttacks',
  /**
   * CR 701.17: this permanent was sacrificed ("When you sacrifice this Aura,"). Narrower than
   * `selfDies`, which also fires for a destroyed permanent, and the complement of
   * `selfDiesNotSacrificed`. Hand-authored only.
   */
  'selfSacrificed',
  /** CR 702.29c: triggered ability firing when this card is discarded to pay a cycling cost. */
  'selfIsCycled',
  /** CR 701.39: triggered ability firing whenever you exert a creature. */
  'youExertACreature',
  /** Whenever an enchanted creature or land becomes tapped. */
  'enchantedPermanentBecomesTapped',
  /** Whenever combat damage is dealt to you or a planeswalker you control (e.g. from graveyard). */
  'combatDamageDealtToYouOrPlaneswalkerYouControl',
  /** Whenever an opponent is dealt damage by an instant/sorcery spell or planeswalker you control (filtered by source colors). */
  'opponentDealtDamageBySpellOrPlaneswalkerYouControl',
  /** CR 603.6a: this permanent entered the battlefield from a graveyard. */
  'selfEntersFromGraveyard',
  /** CR 509.3c: this creature became blocked by a creature (one trigger per blocker). */
  'selfBecomesBlockedByCreature',
  /** CR 508.1 / 509.1: this creature attacked or blocked. */
  'selfAttacksOrBlocks',
  /** CR 508.1: a creature you control attacked. */
  'controlledCreatureAttacks',
  /** CR 119.3: an opponent lost life (retains player and final life lost). */
  'opponentLosesLife',
  /** CR 603.2c: a creature you control became the target of an instant or sorcery spell. */
  'controlledCreatureBecomesTargetOfInstantOrSorcerySpell',
  /** CR 508.1: the creature this Equipment is attached to attacked. */
  'equippedCreatureAttacks',
  /** CR 508.1: the creature this Equipment is attached to attacked alone. */
  'equippedCreatureAttacksAlone',
  /** CR 603.2c: the creature this Aura is attached to became the target of a spell. */
  'enchantedCreatureBecomesTargetOfSpell',
  /** Whenever a permanent deals damage to this permanent's controller. */
  'permanentDealsDamageToYou',
  /** Whenever an opponent casts a spell. */
  'opponentCastsSpell',
  /** Whenever you sacrifice another permanent. */
  'youSacrificeAnotherPermanent',
  /** Whenever an artifact is put into an opponent's graveyard from the battlefield. */
  'artifactPutIntoOpponentGraveyardFromBattlefield',
  /** Whenever a nontoken creature dies (any player). */
  'nontokenCreatureDies',
  /** Whenever a nontoken creature is put into your graveyard from the battlefield. */
  'nontokenCreaturePutIntoYourGraveyardFromBattlefield',
  /** Whenever a land enters under an opponent's control. */
  'opponentLandEnters',
  /** Whenever equipped creature becomes blocked by a creature. */
  'equippedCreatureBecomesBlocked',
  /** Whenever this Equipment becomes unattached from a permanent. */
  'equipmentBecomesUnattached',
  /** Whenever a player casts an instant or sorcery spell targeting only a single permanent of a subtype. */
  'aPlayerCastsInstantOrSorceryTargetingSingleSubtype',
  /** When this creature dies during combat. */
  'selfDiesDuringCombat',
  /** Whenever an opponent shuffles their library. */
  'opponentShufflesLibrary',
  /** When the permanent this Aura enchants is put into a graveyard. */
  'enchantedPermanentPutIntoGraveyard',
  /** At the beginning of the upkeep of enchanted permanent's controller. */
  'beginningOfEnchantedPermanentsControllersUpkeep',
  /** Whenever a land an opponent controls with the same name as a card exiled with this source enters. */
  'landWithLinkedExileNameEntersUnderOpponent',
  /** Whenever you tap a land for mana. */
  'youTapLandForMana',
  /** Whenever an opponent taps a land for mana. */
  'opponentTapsLandForMana',
  /** Whenever a land's ability causes you to add one or more mana of the chosen color. */
  'landAbilityAddsChosenColorMana',
  /** Whenever you cast a spell with {H} (Phyrexian mana) in its mana cost. */
  'youCastPhyrexianSpell',
  /** Whenever the controller is dealt damage (retains triggeringDamageAmount). */
  'youAreDealtDamage',
  /** Whenever the controller becomes the target of a spell. */
  'youBecomeTargetOfSpell',
  /** Whenever an opponent sacrifices a nontoken permanent (retains departed card). */
  'opponentSacrificesNontokenPermanent',
  /** Whenever any player sacrifices a creature. */
  'playerSacrificesCreature',
  /** Whenever a player casts a spell sharing a color with this permanent's chosen color (retains triggeringPlayer). */
  'playerCastsSpellOfChosenColor',
  /** Whenever a creature with flying attacks (retains triggeringCreature). */
  'creatureWithFlyingAttacks',
  /** Whenever one or more creatures attack. */
  'oneOrMoreCreaturesAttack',
  /** Whenever a creature you control with power 2 or less attacks (retains triggeringCreature and defender/PW target). */
  'controlledCreatureWithPowerAtMostAttacks',
  /** CR 120.3: an opponent was dealt damage by a matching spell or planeswalker you control. */
  'opponentDealtDamageByControlledSource',
  'controlledSpellOrAbilityCountersSpell',
  'cardPutIntoYourGraveyardFromAnywhere',
  'cardPutIntoOpponentsGraveyardFromAnywhere',
  'controlledSourceDealsDamageToOpponent',
  'selfDealsDamageToOpponent',
  'controlledCreatureDealsCombatDamageToCreature',
  'beginningOfEachOpponentsEndStep',
  'beginningOfEachPlayersEndStep',
  'enchantedCreatureDealsCombatDamageToPlayer',
  'enchantedCreatureIsDealtDamage',
  'controlledInstantOrSorcerySameNameInGraveyard',
  /** The creature enchanted by this Aura was declared as a blocker. Hand-authored only. */
  'enchantedCreatureBlocks',
  /** Beginning of the upkeep of the player enchanted by this Aura (Curse). Hand-authored only. */
  'enchantedPlayerUpkeep',
  /** The player enchanted by this Aura casts an instant or sorcery spell. Hand-authored only. */
  'enchantedPlayerCastsInstantOrSorcery',
  /** CR 104.3: a player loses the game. Hand-authored only. */
  'aPlayerLosesTheGame',
  'subtypeCreatureDealsDamageToYou',
  'creatureEntersFromYourGraveyard',
  /** CR 702.140d: triggers whenever this permanent mutates. */
  'selfMutates',
  /** CR 603.2 / Golgari Brownscale: triggers when this card is put into your hand from your graveyard. */
  'selfPutIntoHandFromGraveyard',
] as const;
export type NamedTriggerCondition = (typeof TRIGGER_CONDITIONS)[number];
export const TriggerConditionSchema = z.enum([...TRIGGER_CONDITIONS, 'structured']);
export type TriggerCondition = z.infer<typeof TriggerConditionSchema>;

/**
 * The conditions that retain a creature from their own triggering event.
 *
 * Each name holds a body nobody chose: exalted's lone attacker, the creature a
 * `selfDealsCombatDamageToCreature` trigger just damaged, each creature a
 * `selfBlocksCreature` trigger just blocked, the larger creature a
 * `selfBlocksOrIsBlockedByGreaterPower` trigger just met in a block, and the
 * creature one of the other-creature entry conditions just saw. CR 115 targets
 * none of them, which is why `triggeringCreature` is a retained referent rather
 * than a target kind a spell may choose.
 *
 * It is one list because three places have to agree on it and two of them
 * already drifted. `validate/abilities.ts` decides which abilities may print a
 * `triggeringCreature` target, `@mtg/kernel`'s `TriggerContext` carries the
 * referent on the stack, and `@mtg/ui`'s replay log schema parses it back out
 * of a file. The schema restated the list as a literal, the kernel gained
 * `selfBlocksOrIsBlockedByGreaterPower`, and the first game that put one on the
 * stack failed to load with a zod error naming two accepted kinds. The list
 * lives here, in the package all three already depend on, because the replay
 * route may not import `@mtg/kernel` at all — a viewer that can reach the
 * engine is a second engine that can disagree with the first.
 *
 * What is *not* here is exalted's extra clause: the condition retains its
 * attacker only inside the one canonical envelope `isExaltedAbility` checks,
 * while the other conditions retain one on every ability that prints them. That is a
 * fact about an ability rather than about a condition, so it stays at the call
 * site that has the ability in hand.
 */
export const TRIGGERING_CREATURE_CONDITIONS = [
  'selfAttacks',
  'controlledCreatureAttacksAlone',
  'selfDealsCombatDamageToCreature',
  'selfBlocksCreature',
  'selfBlocksOrIsBlockedByGreaterPower',
  'selfBlocksOrIsBlockedByCreature',
  'anotherCreatureEnters',
  'anotherControlledCreatureEnters',
  'controlledCreatureDies',
  'controlledCreatureDealsCombatDamageToPlayer',
  'controlledCreatureEnters',
  'enchantedCreatureAttacks',
  'selfBecomesBlockedByCreature',
  'controlledCreatureBecomesTargetOfInstantOrSorcerySpell',
  'enchantedCreatureBlocks',
  'enchantedCreatureIsDealtDamage',
  'subtypeCreatureDealsDamageToYou',
  'creatureEntersFromYourGraveyard',
  'equippedCreatureAttacks',
  'equippedCreatureAttacksAlone',
  'creatureWithFlyingAttacks',
  'controlledCreatureWithPowerAtMostAttacks',
] as const satisfies readonly TriggerCondition[];

export type TriggeringCreatureCondition = (typeof TRIGGERING_CREATURE_CONDITIONS)[number];

/** Conditions that retain the spell-or-ability object that caused them. */
export const TRIGGERING_STACK_OBJECT_CONDITIONS = [
  'selfBecomesTargetByOpponent',
] as const satisfies readonly TriggerCondition[];

export type TriggeringStackObjectCondition = (typeof TRIGGERING_STACK_OBJECT_CONDITIONS)[number];

/** Conditions that retain the player named by their triggering event. */
export const TRIGGERING_PLAYER_CONDITIONS = [
  'opponentDrawsCard',
  'opponentDiscardsCard',
  'aPlayerTapsLandForMana',
  /** Only the castFromGraveyardByAnyPlayer refinement retains its caster. */
  'youCastSpell',
  'selfDealsCombatDamageToPlayer',
  'equippedCreatureDealsCombatDamageToPlayer',
  'enchantedCreatureDealsCombatDamageToPlayer',
  'enchantedCreatureDies',
  'enchantedPermanentLeavesBattlefield',
  'selfPutIntoGraveyardFromLibrary',
  'oneOrMoreControlledCreaturesAttack',
  'enchantedLandBecomesTapped',
  'enchantedPermanentBecomesTapped',
  'beginningOfEachPlayersUpkeep',
  'beginningOfEachPlayersDrawStep',
  'creatureAttacksYouOrPlaneswalkerYouControl',
  'selfAttacksAlone',
  'permanentDealsDamageToYou',
  'opponentCastsSpell',
  'opponentLandEnters',
  'equipmentBecomesUnattached',
  'nontokenCreatureDies',
  'nontokenCreaturePutIntoYourGraveyardFromBattlefield',
  'aPlayerCastsInstantOrSorceryTargetingSingleSubtype',
  'opponentShufflesLibrary',
  'opponentLosesLife',
  'beginningOfEnchantedPermanentsControllersUpkeep',
  'landWithLinkedExileNameEntersUnderOpponent',
  'playerCastsSpellOfChosenColor',
  'cardPutIntoOpponentsGraveyardFromAnywhere',
] as const satisfies readonly TriggerCondition[];

export type TriggeringPlayerCondition = (typeof TRIGGERING_PLAYER_CONDITIONS)[number];

/**
 * Conditions exposed to the set generator, frozen before exalted widened the
 * hand-authored engine vocabulary. Fixture keys hash this enum's JSON Schema.
 */
export const MODEL_TRIGGER_CONDITIONS = ['selfEnters', 'selfAttacks', 'selfDies'] as const;
export const ModelTriggerConditionSchema = z.enum(MODEL_TRIGGER_CONDITIONS);
export type ModelTriggerCondition = z.infer<typeof ModelTriggerConditionSchema>;

/**
 * Printed English for each condition, up to and including the comma; `{name}`
 * is the card's name. A total `Record`, the same device as
 * `KEYWORD_PRINT_NAMES`: a condition added without a print rule is a compile
 * error rather than a card that renders half a sentence.
 */
export const TRIGGER_PRINT_TEMPLATES: Readonly<Record<NamedTriggerCondition, string>> = {
  selfEnters: 'When {name} enters the battlefield,',
  selfAttacks: 'Whenever {name} attacks,',
  selfDies: 'When {name} dies,',
  selfLeavesBattlefield: 'When {name} leaves the battlefield,',
  selfPutIntoGraveyardFromBattlefield: 'When {name} is put into a graveyard from the battlefield,',
  selfPutIntoGraveyardFromAnywhere: 'When {name} is put into a graveyard from anywhere,',
  enchantedCreatureDies: 'When enchanted creature dies,',
  enchantedPermanentLeavesBattlefield: 'When enchanted permanent leaves the battlefield,',
  selfPutIntoGraveyardFromLibrary: 'When this card is put into your graveyard from your library,',
  oneOrMoreControlledCreaturesAttack: 'Whenever one or more creatures you control attack,',
  enchantedLandBecomesTapped: 'Whenever enchanted land becomes tapped,',
  selfBecomesTarget: 'When {name} becomes the target of a spell or ability,',
  selfBecomesTargetByOpponent:
    'Whenever {name} becomes the target of a spell or ability an opponent controls,',
  controlledCreatureAttacksAlone: 'Whenever a creature you control attacks alone,',
  selfAttacksAlone: 'Whenever {name} attacks alone,',
  selfAndThreeOthersAttack: 'Whenever {name} and at least three other creatures attack,',
  selfAndTwoOthersAttack: 'Battalion — Whenever {name} and at least two other creatures attack,',
  selfBecomesUntapped: 'Inspired — Whenever {name} becomes untapped,',
  selfDiesNotSacrificed: "When {name} dies, if it wasn't sacrificed,",
  selfDealsCombatDamageToCreature: 'Whenever {name} deals combat damage to a creature,',
  beginningOfYourUpkeep: 'At the beginning of your upkeep,',
  beginningOfEachPlayersUpkeep: "At the beginning of each player's upkeep,",
  beginningOfEachPlayersDrawStep: "At the beginning of each player's draw step,",
  beginningOfYourEndStep: 'At the beginning of your end step,',
  beginningOfEndStep: 'At the beginning of the end step,',
  selfBecomesMonstrous: 'When {name} becomes monstrous,',
  selfBecomesRenowned: 'When {name} becomes renowned,',
  controlledCreatureBecomesRenowned: 'Whenever a creature you control becomes renowned,',
  anotherCreatureEnters: 'Whenever another creature enters,',
  controlledCreatureDies: 'Whenever a creature you control dies,',
  anotherControlledPermanentEnters: 'Whenever another permanent you control enters the battlefield,',
  controlledLandEnters: 'Landfall — Whenever a land you control enters,',
  controlledLandSubtypeEnters: 'Whenever a {subtype} you control enters,',
  controlledCreatureEnters: 'Whenever a creature you control enters,',
  controlledCreatureWithPowerFourOrGreaterEnters:
    'Whenever a creature you control with power 4 or greater enters,',
  anotherControlledCreatureEnters: 'Whenever another creature you control enters,',
  youCastSpell: 'Whenever you cast a spell,',
  youCastThisSpell: 'When you cast this spell,',
  youCastSpellTargetingSelf: 'Heroic — Whenever you cast a spell that targets {name},',
  youCastInstantOrSorcery: 'Whenever you cast an instant or sorcery spell,',
  youCastNoncreatureSpell: 'Whenever you cast a noncreature spell,',
  selfDealsCombatDamageToPlayer: 'Whenever {name} deals combat damage to a player,',
  controlledCreatureDealsCombatDamageToPlayer:
    'Whenever a creature you control deals combat damage to a player,',
  selfBlocks: 'Whenever {name} blocks,',
  enchantedCreatureAttacksOrBlocks: 'When enchanted creature attacks or blocks,',
  equippedCreatureDealsCombatDamageToPlayer: 'Whenever equipped creature deals combat damage to a player,',
  equippedCreatureIsDealtDamage: 'Whenever equipped creature is dealt damage,',
  equippedCreatureDies: 'Whenever equipped creature dies,',
  enchantedCreatureBecomesTarget: 'When enchanted creature becomes the target of a spell or ability,',
  selfBlocksCreature: 'Whenever {name} blocks a creature,',
  youGainLife: 'Whenever you gain life,',
  selfBlocksOrIsBlockedByGreaterPower:
    'Whenever {name} blocks or becomes blocked by a creature with greater power,',
  selfBlocksOrIsBlockedByCreature: 'Whenever {name} blocks or becomes blocked by a creature,',
  selfEntersOrAttacks: 'Whenever {name} enters or attacks,',
  selfTransformsInto: 'Whenever {name} transforms into {transformName},',
  selfEntersOrTransformsInto: 'Whenever {name} enters or transforms into {transformName},',
  youCreatureCardsPutIntoGraveyardFromLibrary:
    'Whenever one or more creature cards are put into your graveyard from your library,',
  aPlayerCastsWhiteSpell: 'Whenever a player casts a white spell,',
  aPlayerCastsBlueSpell: 'Whenever a player casts a blue spell,',
  aPlayerCastsBlackSpell: 'Whenever a player casts a black spell,',
  aPlayerCastsRedSpell: 'Whenever a player casts a red spell,',
  aPlayerCastsGreenSpell: 'Whenever a player casts a green spell,',
  opponentDealtNoncombatDamage: 'Whenever an opponent is dealt noncombat damage,',
  anotherControlledCreatureWithPowerThreeOrGreaterEnters:
    'Whenever another creature you control with power 3 or greater enters the battlefield,',
  anotherControlledCreatureSubtypeEnters: 'Whenever another {subtype} you control enters,',
  youDrawCard: 'Whenever you draw a card,',
  opponentDrawsCard: 'Whenever an opponent draws a card,',
  opponentDiscardsCard: 'Whenever an opponent discards a card,',
  aPlayerTapsLandForMana: 'Whenever a player taps a land for mana,',
  selfPlusOnePlusOneCounterRemoved: 'Whenever a +1/+1 counter is removed from {name},',
  creatureAttacksYouOrPlaneswalkerYouControl:
    'Whenever a creature attacks you or a planeswalker you control,',
  selfIsDealtDamage: 'Whenever {name} is dealt damage,',
  enchantedCreatureAttacks: 'Whenever enchanted creature attacks,',
  selfSacrificed: 'When you sacrifice {name},',
  selfIsCycled: 'When you cycle this card,',
  youExertACreature: 'Whenever you exert a creature,',
  enchantedPermanentBecomesTapped: 'When enchanted permanent becomes tapped,',
  combatDamageDealtToYouOrPlaneswalkerYouControl:
    'Whenever combat damage is dealt to you or a planeswalker you control,',
  opponentDealtDamageBySpellOrPlaneswalkerYouControl:
    'Whenever an opponent is dealt damage by an instant or sorcery spell you control or by a planeswalker you control,',
  selfEntersFromGraveyard: 'When {name} enters from a graveyard,',
  selfBecomesBlockedByCreature: 'Whenever {name} becomes blocked by a creature,',
  selfAttacksOrBlocks: 'Whenever {name} attacks or blocks,',
  controlledCreatureAttacks: 'Whenever a creature you control attacks,',
  opponentLosesLife: 'Whenever an opponent loses life,',
  controlledCreatureBecomesTargetOfInstantOrSorcerySpell:
    'Whenever a creature you control becomes the target of an instant or sorcery spell,',
  equippedCreatureAttacks: 'Whenever equipped creature attacks,',
  equippedCreatureAttacksAlone: 'Whenever equipped creature attacks alone,',
  enchantedCreatureBecomesTargetOfSpell: 'When enchanted creature becomes the target of a spell,',
  permanentDealsDamageToYou: 'Whenever a permanent deals damage to you,',
  opponentCastsSpell: 'Whenever an opponent casts a spell,',
  youSacrificeAnotherPermanent: 'Whenever you sacrifice another permanent,',
  artifactPutIntoOpponentGraveyardFromBattlefield:
    "Whenever an artifact is put into an opponent's graveyard from the battlefield,",
  nontokenCreatureDies: 'Whenever a nontoken creature dies,',
  nontokenCreaturePutIntoYourGraveyardFromBattlefield:
    'Whenever a nontoken creature is put into your graveyard from the battlefield,',
  opponentLandEnters: "Whenever a land enters under an opponent's control,",
  equippedCreatureBecomesBlocked: 'Whenever equipped creature becomes blocked by a creature,',
  equipmentBecomesUnattached: 'Whenever this Equipment becomes unattached from a permanent,',
  aPlayerCastsInstantOrSorceryTargetingSingleSubtype:
    'Whenever a player casts an instant or sorcery spell that targets only a single {subtype},',
  selfDiesDuringCombat: 'When {name} dies during combat,',
  opponentShufflesLibrary: 'Whenever an opponent shuffles their library,',
  enchantedPermanentPutIntoGraveyard: 'When enchanted artifact is put into a graveyard,',
  beginningOfEnchantedPermanentsControllersUpkeep:
    "At the beginning of the upkeep of enchanted permanent's controller,",
  landWithLinkedExileNameEntersUnderOpponent:
    'Whenever a land an opponent controls with the same name as the exiled card enters,',
  youTapLandForMana: 'Whenever you tap a land for mana,',
  opponentTapsLandForMana: 'Whenever an opponent taps a land for mana,',
  landAbilityAddsChosenColorMana:
    "Whenever a land's ability causes you to add one or more mana of the chosen color,",
  youCastPhyrexianSpell: 'Whenever you cast a spell with {H} in its mana cost,',
  youAreDealtDamage: "Whenever you're dealt damage,",
  youBecomeTargetOfSpell: 'Whenever you become the target of a spell,',
  opponentSacrificesNontokenPermanent: 'Whenever an opponent sacrifices a nontoken permanent,',
  playerSacrificesCreature: 'Whenever a player sacrifices a creature,',
  playerCastsSpellOfChosenColor: 'Whenever a player casts a spell of the chosen color,',
  creatureWithFlyingAttacks: 'Whenever a creature with flying attacks,',
  oneOrMoreCreaturesAttack: 'Whenever one or more creatures attack,',
  controlledCreatureWithPowerAtMostAttacks: 'Whenever a creature you control with power 2 or less attacks,',
  opponentDealtDamageByControlledSource:
    'Whenever an opponent is dealt damage by a matching source you control,',
  controlledSpellOrAbilityCountersSpell: 'Whenever a spell or ability you control counters a spell,',
  cardPutIntoYourGraveyardFromAnywhere: 'Whenever a card is put into your graveyard from anywhere,',
  cardPutIntoOpponentsGraveyardFromAnywhere:
    "Whenever a card is put into an opponent's graveyard from anywhere,",
  controlledSourceDealsDamageToOpponent: 'Whenever a source you control deals damage to an opponent,',
  selfDealsDamageToOpponent: 'Whenever {name} deals damage to an opponent,',
  controlledCreatureDealsCombatDamageToCreature:
    'Whenever a creature you control deals combat damage to a creature,',
  beginningOfEachOpponentsEndStep: "At the beginning of each opponent's end step,",
  beginningOfEachPlayersEndStep: 'At the beginning of each end step,',
  enchantedCreatureDealsCombatDamageToPlayer: 'Whenever enchanted creature deals combat damage to a player,',
  enchantedCreatureIsDealtDamage: 'Whenever enchanted creature is dealt damage,',
  controlledInstantOrSorcerySameNameInGraveyard:
    'Whenever you cast an instant or sorcery spell that has the same name as a card in your graveyard,',
  enchantedCreatureBlocks: 'Whenever enchanted creature blocks,',
  enchantedPlayerUpkeep: "At the beginning of enchanted player's upkeep,",
  enchantedPlayerCastsInstantOrSorcery: 'Whenever enchanted player casts an instant or sorcery spell,',
  aPlayerLosesTheGame: 'Whenever a player loses the game,',
  subtypeCreatureDealsDamageToYou: 'Whenever a {subtype} deals damage to you,',
  creatureEntersFromYourGraveyard: 'Whenever this creature or another creature enters from your graveyard,',
  selfMutates: 'Whenever {name} mutates,',
  selfPutIntoHandFromGraveyard: 'When this card is put into your hand from your graveyard,',
};

/**
 * The condition each color's cast trigger is, as a total `Record`.
 *
 * The device `BASIC_LAND_COLOR` uses one file over, and for its reason: the
 * kernel reads a cast spell's colors and needs the member each one names, and
 * the alternative is assembling `aPlayerCasts${color}Spell` from a letter, which
 * types as `string` and fails at the moment a color is renamed rather than at
 * the moment somebody compiles. Total over `Color`, so a sixth color is a
 * compile error here rather than a spell that quietly triggers nothing.
 */
export const COLOR_CAST_TRIGGER_CONDITIONS: Readonly<Record<Color, TriggerCondition>> = {
  W: 'aPlayerCastsWhiteSpell',
  U: 'aPlayerCastsBlueSpell',
  B: 'aPlayerCastsBlackSpell',
  R: 'aPlayerCastsRedSpell',
  G: 'aPlayerCastsGreenSpell',
};

/**
 * The printed power `anotherControlledCreatureWithPowerThreeOrGreaterEnters`
 * names, written once so the sentence and the comparison cannot disagree.
 */
export const TRIGGER_POWER_THRESHOLD = 3;

export const CARD_KINDS = [
  'creature',
  'instant',
  'sorcery',
  'artifact',
  'land',
  'enchantment',
  'planeswalker',
  'battle',
] as const;
export const CardKindSchema = z.enum(CARD_KINDS);
export type CardKind = z.infer<typeof CardKindSchema>;

export const RARITIES = ['common', 'uncommon', 'rare', 'mythic'] as const;
export const RaritySchema = z.enum(RARITIES);
export type Rarity = z.infer<typeof RaritySchema>;

export const SUPERTYPES = ['basic', 'legendary', 'snow'] as const;
export const SupertypeSchema = z.enum(SUPERTYPES);
export type Supertype = z.infer<typeof SupertypeSchema>;

export const BASIC_LAND_TYPES = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'] as const;
export const BasicLandTypeSchema = z.enum(BASIC_LAND_TYPES);
export type BasicLandType = z.infer<typeof BasicLandTypeSchema>;

export const BASIC_LAND_COLOR: Readonly<Record<BasicLandType, Color>> = {
  Plains: 'W',
  Island: 'U',
  Swamp: 'B',
  Mountain: 'R',
  Forest: 'G',
};

/**
 * The inverse of `BASIC_LAND_COLOR`, for the many places that hold a color and
 * need to print or look up its basic. Derived rather than written out a second
 * time: two hand-maintained copies of the same five-way mapping are two chances
 * to swap Swamp and Island in one of them.
 */
export const BASIC_LAND_FOR_COLOR: Readonly<Record<Color, BasicLandType>> = Object.fromEntries(
  BASIC_LAND_TYPES.map((type) => [BASIC_LAND_COLOR[type], type]),
) as Readonly<Record<Color, BasicLandType>>;

/** Card kinds that stay on the battlefield once resolved. */
export const PERMANENT_CARD_KINDS: readonly CardKind[] = [
  'creature',
  'artifact',
  'land',
  'enchantment',
  'planeswalker',
  'battle',
];

/** Card kinds that use the stack and then go to the graveyard. */
export const SPELL_CARD_KINDS: readonly CardKind[] = ['instant', 'sorcery'];

/** Subtype words: capitalized, letters plus apostrophe/hyphen (e.g. `Djinn`, `Kor`). */
export const SUBTYPE_PATTERN = /^[A-Z][A-Za-z'-]*$/;

/**
 * A subtype a printed card may carry: one or more of those words joined by
 * single spaces, read as one type. CR 205.3m lists two-word creature types,
 * Time Lord among them, and a two-word type is still one type: a card that is
 * a Time Lord is not a Time and not a Lord, and an effect naming Time Lords
 * names all of it. The kernel compares a subtype as a whole string, so storing
 * the type as one list entry is what keeps it one type everywhere it is read.
 *
 * The validator accepts this wider shape; the generator's vocabulary and the
 * model-facing schemas keep `SUBTYPE_PATTERN`, so a generated card stays
 * inside what the validator accepts rather than equal to it.
 */
export const PRINTED_SUBTYPE_PATTERN = /^[A-Z][A-Za-z'-]*(?: [A-Z][A-Za-z'-]*)*$/;

/**
 * A token's printed name: capitalized words, apostrophes and hyphens, nothing
 * else. `Reaper's Scythe` and `Trophy-Horn Construct` pass; a name carrying a
 * colon, a dash used as punctuation, a bracket, a slash or a line break is rules
 * text that ended up in the name field, which is what a live generation of The
 * flagship set produced (`Wyrmhead Horn`, then its whole activated ability).
 *
 * The shape is only half of "this is a name". A sentence written in plain words
 * satisfies every character class here, so the pattern is paired with
 * `TOKEN_NAME_MAX_LENGTH` and neither is the check on its own.
 *
 * **The comma is refused deliberately**, and it is the mark that decides what
 * this pattern is worth (`mtg-arg`). Of the 910 single-face token printings in
 * the card store, 55 are refused, and 38 of those are not game tokens at all:
 * 24 are one collector product's player bio, decklist and advertisement cards,
 * and 14 more are one crossover's minigame, each named `Event:` and then its
 * scene. Seventeen carry a comma, and eleven of the seventeen are that same
 * crossover's character tokens. So the whole of what admitting the comma
 * would buy is **six printings out of 910**: the ordinary legendary-style
 * titles, of which `Primo, the Indivisible` is one.
 *
 * What it would cost was measured the same way and is larger. Take the store's
 * 35,106 rules-text openings, trim each to the characters `TOKEN_NAME_MAX_LENGTH`
 * allows, and ask how many read as a name under this pattern: 41.8% already do,
 * and admitting the comma takes that to 60.1%. Those 6,433 further sentences are
 * nearly all one shape, the clause a trigger opens with, whose only punctuation
 * inside 40 characters is the comma that ends it.
 *
 * The obvious narrowing does not work, and that is the finding rather than the
 * guess. Admitting a comma only before a title-cased appositive — the actual
 * grammar of `Primo, the Indivisible` — admits `Horn, Sacrifice This` just as
 * readily, because an imperative packed into a name field is title-cased too,
 * and that is the exact string a repair produces when it is told to shorten a
 * name and nothing tells it to stop writing rules. Against those same openings
 * title-cased, which is how a model writes into a name field, the appositive
 * grammar costs 41.8% to 56.4% and refuses nothing the plain widening admits. It
 * also misdescribes what it claims to model: it turns away 224 of the 3,125
 * comma-bearing card names that fit the cap, and each repair grows a hardcoded
 * list of English function words. Separating a title from an imperative means
 * knowing that one word is an adjective and the other is a verb, which is a
 * reading of what the words mean. Readings go to a model, and this validator
 * runs without one.
 *
 * Letters outside ASCII are a separate axis, refused for a separate reason. All
 * twelve non-ASCII token names in the store belong to that same collector
 * product and are real people's surnames, so the population offers no evidence
 * that a game token wants one; and `tokenSlug` maps every character outside
 * `[a-z0-9]` to a separator, so an accented name would be keyed into the art
 * manifest, the renderer and the Forge script under an id that has dropped the
 * letter. Widening that is a change to `token.ts`, not to a character class
 * here.
 */
export const TOKEN_NAME_PATTERN = /^[A-Z][A-Za-z0-9'’-]*(?: [A-Za-z0-9'’-]+)*$/;

export const LEGENDARY_TOKEN_NAME_PATTERN = /^[A-Z][A-Za-z0-9'’-]*(?:,? [A-Za-z0-9'’-]+)*$/;

/**
 * The longest a token may be named, measured rather than picked.
 *
 * Two independent readings land on the same number. Every one of the 910
 * single-face token printings in the card store is 34 characters or shorter
 * (median 9, 99th percentile 28); the only token names past that are the
 * `A // B` composites of a double-faced token, which one `TokenSpec` cannot
 * express anyway. And `@mtg/setgen`'s `CARD_NAME_MAX_LENGTH` is 40, which is
 * what `@mtg/ui`'s name-fit ladder is calibrated against — a token is drawn on
 * that same face, because `tokenCard` builds a real `Card` for it, so a token
 * name longer than a card name would clip on a bar no card name can reach.
 *
 * So 40 is the card face's own bound with six characters of headroom over the
 * longest token Magic has printed. It is deliberately not `TokenSpecSchema`'s
 * 80: that cap is a schema guard against an unbounded string, and a 71-character
 * name of ordinary capitalized words passed both it and the pattern until this
 * constant existed.
 */
export const TOKEN_NAME_MAX_LENGTH = 40;

/**
 * The longest a card's flavor text may be, measured rather than picked — the
 * same two-reading argument `TOKEN_NAME_MAX_LENGTH` above makes.
 *
 * **What real Magic prints.** Of the 13,554 printings since 2015 in the card
 * store that carry flavor text, the median is 80 characters, the 90th percentile
 * 132 and the 95th 149; 155 of them exceed 180 and the longest is 448.
 *
 * **What this lab's card face can hold.** The rules box of a full face is
 * costed in CSS pixels against an 87px budget, 18.85px to a line at the top of
 * the fit ladder — 4.6 lines — and a line holds about 34 characters there
 * (`@mtg/ui`'s `anatomy.ts`), so about 157 characters is the whole box — every
 * word of rules text, every reminder and the flavor text together. Flavor text
 * alone longer than that could never be drawn even on a vanilla creature whose
 * box holds nothing else, which is Vastwood Gorger's shape and the one this
 * bound has to clear.
 *
 * 160 is under the box and over the 95th percentile of what Magic prints. It is
 * a schema guard rather than a layout promise: a card whose rules text leaves no
 * room prints no flavor text at all, and that decision is
 * `@mtg/ui`'s `textBoxBlocks` rather than this number.
 */
export const FLAVOR_TEXT_MAX_LENGTH = 160;

/**
 * What flavor text may not contain: a line break, or a brace token.
 *
 * A line break, because a face lays the flavor text out as one paragraph and the
 * fit arithmetic counts it as one; an authored break would be counted as part of
 * the same paragraph and then wrap somewhere else entirely. Real Magic uses the
 * break almost only for an attribution line ("—Speaker"), which 3,169 of the
 * 3,209 broken flavor texts since 2015 are, so refusing the break costs
 * attributions and nothing else. They are outside DSL v1 deliberately.
 *
 * A brace token, because `{T}` in a rules line is painted as a mana symbol by
 * both renderers and flavor text is prose that is never painted. A card whose
 * flavor mentions a brace would print an unresolvable symbol on one face and a
 * literal brace on the other.
 */
export const FLAVOR_TEXT_FORBIDDEN = /[\n{}]/;

/** Card ids are stable lowercase slugs (`slc-lightning-lash`). */
export const CARD_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Set codes are 3-5 uppercase alphanumerics, matching Scryfall's shape. */
export const SET_CODE_PATTERN = /^[A-Z0-9]{3,5}$/;

/**
 * Compile-time exhaustiveness guard for discriminated-union switches.
 * Reaching it at runtime means input bypassed schema validation.
 */
export function assertNever(value: never, context: string): never {
  throw new Error(`${context}: unhandled variant ${JSON.stringify(value)}`);
}

/** Sorts colors into WUBRG print order without mutating the input. */
export function sortColors(colors: readonly Color[]): Color[] {
  return [...colors].sort((a, b) => COLOR_ORDER[a] - COLOR_ORDER[b]);
}

/** Sorts keywords into the canonical vocabulary order without mutating the input. */
export function sortKeywords(keywords: readonly Keyword[]): Keyword[] {
  return [...keywords].sort((a, b) => KEYWORDS.indexOf(a) - KEYWORDS.indexOf(b));
}
