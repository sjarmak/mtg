/**
 * Reminder text: what a keyword *means*, in the wording a card printed today
 * would carry.
 *
 * # It is not rules text, and it is deliberately not in `renderOracleText`
 *
 * Nothing here is reachable from `renderOracleText`, and three separate things
 * would break if it were.
 *
 * 1. `@mtg/setgen`'s `redFlagsFor` charges a New World Order `longText` red flag
 *    at more than 140 characters of `renderOracleText(card)`, and a common
 *    carrying two red flags is `NWO_MULTI_RED_FLAG`, an error. Real Magic does
 *    not count reminder text against a card's complexity — reminder text is what
 *    a set prints *to reduce* complexity — so a reminder inside the counted
 *    string would fail sets that are fine. This is not hypothetical here:
 *    `mtg-18a` records a counter whose 71-character reminder, which *is* inside
 *    `renderOracleText` because `renderEffect` appends it, priced the flagship's
 *    only part counter out of common by arithmetic alone.
 * 2. `oracleText` on a card record is validated to equal `renderOracleText(card)`
 *    exactly (`ORACLE_TEXT_MISMATCH`), and `@mtg/forge-export` transpiles from
 *    the same string. Reminder text is not something Forge wants restated on a
 *    card whose keyword it already implements.
 * 3. One definition per keyword lives here, rather than the same sentence
 *    repeated on every card that has the keyword and free to be repeated
 *    *differently*. A keyword is already vocabulary the engine enforces; its
 *    reminder is presentation, so it is derived where the card is drawn.
 *
 * # Which keywords get one: every keyword but flying
 *
 * Measured over the 38,623-card store rather than chosen. Reminder text in real
 * Magic is a decision the *set* makes, not the keyword: of the 157 sets that
 * first-printed 15 or more cards carrying one of our nine keywords, 46 gave
 * reminder text to none of them and 97 more to under a quarter, while only three
 * gave it to most. The three are core sets and beginner-facing products — Ninth
 * Edition, Tenth Edition, Magic Origins, the Core Set 2019-2021 run, Foundations
 * — which is the audience rule stated as data.
 *
 * Inside a set that does print reminders, one keyword is skipped and it is
 * always the same one. Foundations (2024, the current beginner-facing premier
 * set) first-printed 62 cards with flying and gave **none** of them reminder
 * text, while giving it to 53 of the 71 cards carrying the other eight: 8/12
 * vigilance, 5/7 haste, 12/16 trample, 8/9 deathtouch, 8/11 lifelink, 3/5
 * menace, 8/10 reach, 6/8 first strike. Core Set 2021 is the same shape (0/13
 * flying). Wind Drake (KLD 070), the reference for this work, prints a bare
 * `Flying` for the same reason.
 *
 * So: **flying is assumed known and every other keyword is explained.** That is
 * one `null` in the table below, and moving a keyword to either side of the line
 * is editing one entry.
 *
 * # A keyword with a reminder is printed on its own line
 *
 * Also measured, and it is why `keywordLines` exists beside `renderOracleText`'s
 * comma-separated one. Real cards keep the unreminded keywords together and give
 * each reminded one a line: Deathgaze Cockatrice prints `Flying` then
 * `Deathtouch (…)`, Kederekt Creeper prints `Menace (…)` then `Deathtouch (…)`,
 * Air Response Unit prints `Flying, vigilance` then its reminded ability.
 *
 * # Where each wording came from
 *
 * The store's Oracle text, taken from the cards that carry each reminder, and
 * every one of the nine is attested on a card reprinted in the newest set the
 * store holds (2026-11-13) except deathtouch, whose single wording is attested
 * to 2026-04-24 and has no competitor at all.
 *
 * Trample is the one that moved and the one worth reading twice. The playtester's
 * request quotes "…to the player or planeswalker it's attacking", which is the
 * wording every card first printed through 2024 carries — all twelve trample
 * reminders in Foundations say it. Every card first printed from 2025 onward
 * says "…to the player it's attacking", with no planeswalker: seven such cards,
 * the newest being Gorn Captain in the store's newest set, plus four more that
 * differ only in the pronoun. One recently reprinted card still shows the older
 * wording (Pelakka Wurm, first printed 2009), which is Oracle keeping a card's
 * own printed reminder rather than resyncing it. The wording below is therefore
 * the one a card printed today gets. Change this one entry if the older wording
 * is wanted.
 */
import { formatOverloadCost, type OverloadProfile } from './overload';
import { HYBRID_MANA_COLORS, hybridPips, phyrexianPips, type ManaCost } from './mana';
import type { CardKind, Keyword } from './vocabulary';
import { BASIC_LAND_TYPES, COLOR_WORDS, COLORS, KEYWORD_PRINT_NAMES, sortKeywords } from './vocabulary';
import { capitalize, joinWithOr, numberWord, withArticle } from './text-util';

/**
 * What each keyword means, or `null` for a keyword this lab prints bare.
 *
 * A total `Record`, the same device `KEYWORD_PRINT_NAMES` and
 * `TRIGGER_PRINT_TEMPLATES` use: a keyword added to `KEYWORDS` without a
 * decision here is a compile error rather than a card that quietly explains
 * nothing. `null` is the decision "this one needs no explanation", which is a
 * different statement from "nobody has looked at it yet" and is why the type is
 * `string | null` rather than an optional key.
 */
export const KEYWORD_REMINDER_TEXT: Readonly<Record<Keyword, string | null>> = {
  flying: null,
  vigilance: "Attacking doesn't cause this creature to tap.",
  haste: 'This creature can attack and {T} as soon as it comes under your control.',
  trample: "This creature can deal excess combat damage to the player it's attacking.",
  deathtouch: 'Any amount of damage this deals to a creature is enough to destroy it.',
  lifelink: 'Damage dealt by this creature also causes you to gain that much life.',
  menace: "This creature can't be blocked except by two or more creatures.",
  reach: 'This creature can block creatures with flying.',
  firstStrike: 'This creature deals combat damage before creatures without first strike.',
};

/**
 * The source-faithful payment gloss for a single two-color hybrid pip.
 *
 * Returns `null` outside that deliberately narrow printed shape. Card
 * validation requires this non-null shape whenever
 * `printedHybridManaReminder` is present, so a face never guesses which of
 * several symbols it was meant to explain.
 */
export function hybridManaReminderText(cost: ManaCost): string | null {
  const pips = hybridPips(cost);
  const phyrexian = phyrexianPips(cost);
  if (pips.length === 0 && phyrexian.length === 0 && (cost.C ?? 0) > 0) {
    return '({C} represents colorless mana.)';
  }
  if (
    pips.length === 0 &&
    phyrexian.length > 0 &&
    new Set(phyrexian).size === 1 &&
    phyrexian[0] !== undefined
  ) {
    return `({${phyrexian[0]}/P} can be paid with either {${phyrexian[0]}} or 2 life.)`;
  }
  const only = pips[0];
  if (pips.length !== 1 || only === undefined) return null;
  const [first, second] = HYBRID_MANA_COLORS[only[0]];
  return `({${only[0]}} can be paid with either {${first}} or {${second}}.)`;
}

/**
 * The two runs a reminder line is set in: the keyword, and the gloss on it.
 *
 * A printed card sets the keyword in the roman rules face and only the
 * parenthetical in italics, because the keyword *is* rules text and the
 * parenthetical is an explanation of it. So the line is composed from two named
 * parts rather than from one string a renderer would have to take apart again —
 * a second derivation of where the keyword ends is a second chance to put the
 * italics somewhere else.
 */
export interface KeywordReminder {
  /** The keyword as printed, set roman: `Trample`, `First strike`. */
  readonly keyword: string;
  /** The parenthetical explanation, set italic, parentheses included. */
  readonly gloss: string;
}

/** One keyword's printed reminder, in its two runs, or `null` when it prints bare. */
export function keywordReminder(keyword: Keyword): KeywordReminder | null {
  const reminder = KEYWORD_REMINDER_TEXT[keyword];
  if (reminder === null) return null;
  return { keyword: capitalize(KEYWORD_PRINT_NAMES[keyword]), gloss: `(${reminder})` };
}

/** One keyword's printed reminder line, or `null` when it prints bare. */
export function keywordReminderLine(keyword: Keyword): string | null {
  const runs = keywordReminder(keyword);
  return runs === null ? null : `${runs.keyword} ${runs.gloss}`;
}

/**
 * Reminder text for a printed ability line that carries one but is not itself
 * a flat keyword from `KEYWORDS`.
 *
 * Exalted (CR 702.83) is the one entry today, and it is not in `KEYWORDS`
 * beside vigilance and trample for a reason: its trigger has to notice *how
 * many* creatures attacked, which is real game state a kernel resolves rather
 * than a static grant a layer applies, so `abilities.ts` models it as a
 * `TriggeredAbility` and `renderTriggeredAbility` special-cases it to the one
 * word `'Exalted'`. What a printed card does with that word does not care
 * which structure produced it: it reminds Exalted exactly the way it reminds
 * a flat keyword, name upright and gloss italic in parentheses on its own
 * line, and the wording is unanimous across every Oracle-text printing of the
 * mechanic sampled from Forge's shipped card scripts (19 of the 20 cards whose
 * Oracle text carries the keyword, Qasali Pridemage among them; the one
 * exception, Repartee, is a card whose own ability template omits the
 * parenthetical Forge otherwise reprints verbatim).
 *
 * Keyed by the exact printed line — `renderOracleText` puts a triggered
 * ability alone on its own line by construction, the same fact the keyword
 * line already leans on — rather than by inspecting the ability's structure a
 * second time, which would make this table and `isExaltedAbility` two places
 * that have to agree about what counts as Exalted.
 *
 * Four of the five `KeywordAbility` kinds `card.ts` carried when mtg-josx
 * landed join Exalted here: Defender, Hexproof and Indestructible print one
 * fixed line each,
 * so they are literals the same way Exalted is. Landwalk prints one of five
 * lines depending only on which basic land it names, so those five are
 * generated from `BASIC_LAND_TYPES` below rather than typed out — a sixth
 * basic land type would need a decision no five hand-written strings would
 * ever surface, and the wording is uniform across all five in the store
 * (Adrestia, Anaconda, Canyon Wildcat, Boggart Loggers, Boggart Arsonists):
 * only the land name and its article change. All six wordings are the store's
 * Oracle text, attested on cards reprinted in the newest set the store holds
 * except Indestructible, whose one-clause wording (Darksteel Colossus,
 * Predator Ooze, 2024-11-15) replaced an older one that also stated what
 * happens at 0 toughness (Darksteel Myr, Darksteel Sentinel) — CR 704.5g
 * already covers that case for every creature, reminder or not, so the
 * newer wording is the one a card printed today gets, the same argument
 * `KEYWORD_REMINDER_TEXT`'s trample entry makes above.
 *
 * The fifth kind, Protection, is not here: its printed line names an
 * arbitrary-length list of qualities (`Protection from black and from red`,
 * `Protection from Humans`), so no fixed dictionary entry could name every
 * line it might print. `protectionLineReminder` below computes its reminder
 * instead, and `abilityLineReminder` tries it as a fallback when this table
 * has no exact-line match.
 *
 * Double strike is the sixth kind (`mtg-zd0y`) and prints a fixed line, so it
 * is a literal like the first three. Its wording is the store's rather than
 * invented: M13's Cleaver Riot prints the mass form, "(They deal both
 * first-strike and regular combat damage.)", and the row below is that
 * sentence with the singular subject every other creature-only row here uses.
 * Creature-only for the same reason Defender and landwalk are — a permanent
 * that never deals combat damage has nowhere to put it — so its gloss names
 * "this creature" outright and `selfNamingReminder` leaves it alone.
 *
 * Shroud is the seventh kind (`mtg-nhyv.90`). Its fixed reminder differs from
 * Hexproof only by removing the controller exception, and the same permanent-
 * type substitution therefore serves both: a creature says "this creature"
 * while an Equipment such as Whispersilk Cloak says "this artifact".
 */
const LANDWALK_REMINDER: Readonly<Record<string, string>> = Object.fromEntries(
  BASIC_LAND_TYPES.map((landType) => [
    `${landType}walk`,
    `This creature can't be blocked as long as defending player controls ${withArticle(landType)}.`,
  ]),
);

/**
 * The three reminders whose wording depends on what the card *is* (`mtg-rji`,
 * `mtg-nhyv.90`).
 *
 * Hexproof, indestructible and shroud are static abilities of any permanent
 * (CR 702.11b, CR 702.12a, CR 702.18a), and `checkKeywords` lets a noncreature
 * permanent print any of them, so their reminders cannot say "this creature" the way Defender's
 * and landwalk's can — those two are refused anywhere but a creature, because
 * their rules are about attacking and blocking. The gloss names the card's own
 * type instead — CR 205.1a's five permanent types are the nouns — which is one
 * substitution rather than a second wording, so it is one function per line
 * here and `ABILITY_LINE_REMINDER_TEXT`'s creature rows are built from it. Two
 * literals would be two chances to reword the creature case and leave the
 * artifact case behind.
 *
 * **The creature wording is the store's and the rest is derived from it.** The
 * table's rows are still the measured Oracle text this file's own docblock
 * argues for (Darksteel Colossus for indestructible), because `('creature')`
 * reproduces them byte for byte — `reminder.test.ts` asserts exactly that. What
 * a real noncreature permanent prints has not been measured against the card
 * store, and it is stated here so a later reader knows which half to check
 * rather than assuming both were.
 */
const SELF_NAMING_REMINDER = {
  Hexproof: (self: string) =>
    `This ${self} can't be the target of spells or abilities your opponents control.`,
  Indestructible: (self: string) => `Damage and effects that say "destroy" don't destroy this ${self}.`,
  Shroud: (self: string) => `This ${self} can't be the target of spells or abilities.`,
} as const;

export const ABILITY_LINE_REMINDER_TEXT: Readonly<Record<string, string>> = {
  Infect:
    'This creature deals damage to creatures in the form of -1/-1 counters and to players in the form of poison counters.',
  Changeling: 'This card is every creature type.',
  Cascade:
    'When you cast this spell, exile cards from the top of your library until you exile a nonland card with lesser mana value. You may cast it without paying its mana cost if the resulting spell has lesser mana value. Put the exiled cards on the bottom in a random order.',
  Persist:
    "When this creature dies, if it had no -1/-1 counters on it, return it to the battlefield under its owner's control with a -1/-1 counter on it.",
  Undying:
    "When this creature dies, if it had no +1/+1 counters on it, return it to the battlefield under its owner's control with a +1/+1 counter on it.",
  'Umbra armor':
    'If enchanted creature would be destroyed, instead remove all damage from it and destroy this Aura.',
  'Living weapon':
    'When this Equipment enters, create a 0/0 black Phyrexian Germ creature token, then attach this to it.',
  'For Mirrodin!':
    'When this Equipment enters, create a 2/2 red Rebel creature token, then attach this to it.',
  'Job select':
    'When this Equipment enters, create a 1/1 colorless Hero creature token, then attach this to it.',
  Flanking:
    'Whenever a creature without flanking blocks this creature, the blocking creature gets -1/-1 until end of turn.',
  Shadow: 'This creature can block or be blocked by only creatures with shadow.',
  Horsemanship: "This creature can't be blocked except by creatures with horsemanship.",
  Skulk: "This creature can't be blocked by creatures with greater power.",
  Mentor:
    'Whenever this creature attacks, put a +1/+1 counter on target attacking creature with lesser power.',
  Training:
    'Whenever this creature attacks with another creature with greater power, put a +1/+1 counter on this creature.',
  'Split second':
    "As long as this spell is on the stack, players can't cast spells or activate abilities that aren't mana abilities.",
  Daybound: 'If a player casts no spells during their own turn, it becomes night next turn.',
  Nightbound: 'If a player casts at least two spells during their own turn, it becomes day next turn.',
  Ascend: "If you control ten or more permanents, you get the city's blessing for the rest of the game.",
  'Affinity for artifacts': 'This spell costs {1} less to cast for each artifact you control.',
  Delve: 'Each card you exile from your graveyard while casting this spell pays for {1}.',
  Convoke:
    "Your creatures can help cast this spell. Each creature you tap while casting this spell pays for {1} or one mana of that creature's color.",
  Exalted: 'Whenever a creature you control attacks alone, that creature gets +1/+1 until end of turn.',
  'Battle cry': 'Whenever this creature attacks, each other attacking creature gets +1/+0 until end of turn.',
  Soulbond:
    'You may pair this creature with another unpaired creature when either enters. They remain paired for as long as you control both of them.',
  'Other creatures you control have exalted.':
    'If a creature has multiple instances of exalted, each triggers separately.',
  Defender: "This creature can't attack.",
  'Double strike': 'This creature deals both first-strike and regular combat damage.',
  Hexproof: SELF_NAMING_REMINDER.Hexproof('creature'),
  Indestructible: SELF_NAMING_REMINDER.Indestructible('creature'),
  Shroud: SELF_NAMING_REMINDER.Shroud('creature'),
  Flash: 'You may cast this spell any time you could cast an instant.',
  Intimidate:
    "This creature can't be blocked except by artifact creatures and/or creatures that share a color with it.",
  Fear: "This creature can't be blocked except by artifact creatures and/or black creatures.",
  Unleash:
    "You may have this creature enter with a +1/+1 counter on it. It can't block as long as it has a +1/+1 counter on it.",
  Rebound:
    'If you cast this spell from your hand, exile it as it resolves. At the beginning of your next upkeep, you may cast this card from exile without paying its mana cost.',
  ...LANDWALK_REMINDER,
};

/**
 * This line's reminder worded for a noncreature permanent, or `null` when the
 * line is not one of the two that can sit on one.
 *
 * The card kind *is* the noun: `artifact`, `enchantment`, `land` and
 * `planeswalker` are the words a card prints for themselves (CR 205.1a), so
 * nothing maps them. An instant or a sorcery never reaches here — the validator
 * refuses a keyword ability on one, and a spell has no face on the battlefield
 * to remind anybody of.
 */
function selfNamingReminder(line: string, kind: CardKind): string | null {
  if (line === 'Hexproof') return SELF_NAMING_REMINDER.Hexproof(kind);
  if (line === 'Indestructible') return SELF_NAMING_REMINDER.Indestructible(kind);
  if (line === 'Shroud') return SELF_NAMING_REMINDER.Shroud(kind);
  return null;
}

/**
 * Every color word `protectionQualityPhrase` (`oracle.ts`) can print for a
 * `{ kind: 'color' }` protection quality, mapped back to the word itself —
 * the reverse lookup `protectionLineReminder` needs to tell a color quality
 * apart from a subtype one in an already-printed line, without re-deriving
 * `ProtectionQuality` from English.
 */
const PROTECTION_COLOR_WORDS: ReadonlySet<string> = new Set(COLORS.map((color) => COLOR_WORDS[color]));

/**
 * Protection's reminder, computed from the printed line rather than stored,
 * because the line itself is computed: `keywordAbilityLines` (`oracle.ts`)
 * joins every `protection` ability on the card into one row, `Protection
 * from ${quality} and from ${quality} …`, and the qualities are an arbitrary
 * list the schema does not bound in content.
 *
 * Reminded only when every named quality is a color. Measured, the same way
 * `KEYWORD_REMINDER_TEXT`'s flying entry is measured: no sampled card reminds
 * a subtype- or characteristic-named protection at all — Yawgmoth, Thran
 * Physician prints a bare `Protection from Humans`, Kitsune Riftwalker a bare
 * `Protection from Spirits and from Arcane` — while a color-only list is
 * reminded on sight (Shifting Ceratops, Great Sable Stag, Paladin en-Vec).
 * A quality list this function cannot fully name in the reminder therefore
 * prints bare rather than partially, the same policy `keywordAbilityLines`
 * already applies to the printed line itself: one sentence, naming
 * everything the keyword grants, or nothing.
 *
 * The wording is Shifting Ceratops's (2023-11-17, the newest sampled
 * printing): "blocked, targeted, dealt damage, enchanted, or equipped by"
 * names every zone protection reaches into, one more than the CR 702.16b text
 * older cards like Great Sable Stag print. The qualities join with "or" here
 * even though the printed keyword line above joins them with "and from" —
 * `text-util.ts`'s `joinWithOr` explains why the two do not agree, and
 * should not.
 */
function protectionLineReminder(line: string): KeywordReminder | null {
  const match = /^Protection from (.+)$/.exec(line);
  const qualityList = match?.[1];
  if (qualityList === undefined) return null;
  const qualities = qualityList.split(' and from ');
  if (!qualities.every((quality) => PROTECTION_COLOR_WORDS.has(quality))) return null;
  return {
    keyword: line,
    gloss: `(This creature can't be blocked, targeted, dealt damage, enchanted, or equipped by anything ${joinWithOr(qualities)}.)`,
  };
}

/**
 * Flurry rush's reminder, computed rather than stored, for protection's reason
 * one step milder: the printed line carries a number, so no fixed dictionary
 * entry could name every line the ability word might print. A rank is a small
 * integer and the table could in principle have held ten rows, which is exactly
 * the argument against it — ten rows that differ in one character are ten
 * chances to typo the sentence, and an eleventh rank would print bare with
 * nothing failing.
 *
 * The wording is the mechanic's own definition, in Magic's reminder register:
 * present tense, "this creature" for the source the way `ABILITY_LINE_REMINDER_TEXT`'s
 * Defender and Indestructible rows already say it, and the damage stated in the
 * same breath as the trigger because the ability word has no second sentence.
 *
 * Deliberately not gated on the rank being one the set actually prints: this
 * function answers "what does this line mean", and a line reaches it only from
 * `renderTriggeredAbility`, which only writes it for an ability
 * `flurryRushRank` accepted.
 */
function flurryRushLineReminder(line: string): KeywordReminder | null {
  const match = /^Flurry rush ([1-9][0-9]*)$/.exec(line);
  const rank = match?.[1];
  if (rank === undefined) return null;
  return {
    keyword: line,
    gloss: `(Whenever this creature blocks or becomes blocked by a creature with greater power, this creature deals ${rank} damage to that creature.)`,
  };
}

/**
 * Gloom's reminder, computed for Flurry rush's reason and worded to say the two
 * things a player has to know that the word does not: that the counters land on
 * the creature that was hit, and what a gloom counter does once it is there.
 *
 * The second half is the same parenthetical the set's longhand gloom cards
 * already print, because a gloom counter is a -1/-1 counter with an identity
 * rather than a familiar keyword a player can be assumed to know. Printing the
 * trigger without it would be a line that tells you a counter arrives and never
 * says what it costs the creature.
 */
function gloomLineReminder(line: string): KeywordReminder | null {
  const match = /^Gloom ([1-9][0-9]*)$/.exec(line);
  const rank = match?.[1];
  if (rank === undefined) return null;
  const counters = rank === '1' ? 'a gloom counter' : `${rank} gloom counters`;
  return {
    keyword: line,
    gloss: `(Whenever this creature deals combat damage to a creature, put ${counters} on that creature. A creature with a gloom counter gets -1/-1.)`,
  };
}

const POPULATE_COPY_ACTION = "create a token that's a copy of a creature token you control.";

/** Populate's reminder, derived from any exact rules row that prints the action. */
function populateLineReminder(line: string): KeywordReminder | null {
  const startsTheRow = line.startsWith('Populate.');
  const followsAnAction = /, then populate\.$/.test(line) || /(?:,|:|\.) (?:populate|Populate)\.$/.test(line);
  if (!startsTheRow && !followsAnAction) return null;
  return {
    keyword: line,
    gloss: `(${startsTheRow ? `To populate, ${POPULATE_COPY_ACTION}` : capitalize(POPULATE_COPY_ACTION)})`,
  };
}

const OVERLOAD_REMINDER_TEXT =
  '(You may cast this spell for its overload cost. If you do, change "target" in its text to "each.")';

/** Overload's printed keyword and reminder runs, derived from its structured profile. */
export function overloadReminder(profile: OverloadProfile): KeywordReminder {
  return {
    keyword: `Overload ${formatOverloadCost(profile)}`,
    gloss: OVERLOAD_REMINDER_TEXT,
  };
}

/** Overload's reminder is cost-independent and derived from its rendered keyword line. */
function overloadLineReminder(line: string): KeywordReminder | null {
  if (!/^Overload (?:\{[^}]+\})+$/.test(line)) return null;
  return {
    keyword: line,
    gloss: OVERLOAD_REMINDER_TEXT,
  };
}

const FLASHBACK_REMINDER_TEXT =
  '(You may cast this card from your graveyard for its flashback cost. Then exile it.)';

function flashbackLineReminder(line: string): KeywordReminder | null {
  if (!/^Flashback(?: (?:\{[^}]+\})+|\u2014.+\.)$/u.test(line)) return null;
  return { keyword: line, gloss: FLASHBACK_REMINDER_TEXT };
}

function buybackLineReminder(line: string): KeywordReminder | null {
  const manaMatch = /^Buyback ((?:\{[^}]+\})+)$/u.exec(line);
  if (manaMatch !== null) {
    return {
      keyword: line,
      gloss: `(You may pay an additional ${manaMatch[1]} as you cast this spell. If you do, put this card into your hand as it resolves.)`,
    };
  }
  const nonManaMatch = /^Buyback\u2014(.+)\.$/u.exec(line);
  if (nonManaMatch !== null) {
    const cost = nonManaMatch[1]!;
    const lowered = cost.charAt(0).toLowerCase() + cost.slice(1);
    return {
      keyword: line,
      gloss: `(You may ${lowered} in addition to any other costs as you cast this spell. If you do, put this card into your hand as it resolves.)`,
    };
  }
  return null;
}

function escapeLineReminder(line: string): KeywordReminder | null {
  if (!/^Escape\u2014.+\.$/u.test(line)) return null;
  return {
    keyword: line,
    gloss: '(You may cast this card from your graveyard for its escape cost.)',
  };
}

function unearthLineReminder(line: string): KeywordReminder | null {
  const match = /^Unearth ((?:\{[^}]+\})+)$/u.exec(line);
  if (match === null) return null;
  const cost = match[1]!;
  return {
    keyword: line,
    gloss: `(${cost}: Return this card from your graveyard to the battlefield. It gains haste. Exile it at the beginning of the next end step or if it would leave the battlefield. Unearth only as a sorcery.)`,
  };
}

function encoreLineReminder(line: string): KeywordReminder | null {
  const match = /^Encore ((?:\{[^}]+\})+)$/u.exec(line);
  if (match === null) return null;
  const cost = match[1]!;
  return {
    keyword: line,
    gloss: `(${cost}, Exile this card from your graveyard: For each opponent, create a token copy that attacks that opponent this turn if able. They gain haste. Sacrifice them at the beginning of the next end step. Activate only as a sorcery.)`,
  };
}

const SUSPEND_LINE = /^Suspend (\d+)\u2014((?:\{[^}]+\})+)$/;

function suspendLineReminder(line: string, kind: CardKind, noManaCost = false): KeywordReminder | null {
  const match = SUSPEND_LINE.exec(line);
  const time = Number(match?.[1]);
  const cost = match?.[2];
  if (cost === undefined || !Number.isInteger(time) || time < 1) return null;
  const counters = time === 1 ? 'a time counter' : `${numberWord(time)} time counters`;
  const haste = kind === 'creature' ? ' It has haste.' : '';
  const payLead = noManaCost ? `pay ${cost}` : `you may pay ${cost}`;
  return {
    keyword: line,
    gloss: `(Rather than cast this card from your hand, ${payLead} and exile it with ${counters} on it. At the beginning of your upkeep, remove a time counter. When the last is removed, you may cast it without paying its mana cost.${haste})`,
  };
}

const EVOKE_LINE = /^Evoke (?:\{[^}]+\})+$/;

function evokeLineReminder(line: string): KeywordReminder | null {
  return EVOKE_LINE.test(line)
    ? {
        keyword: line,
        gloss: "(You may cast this spell for its evoke cost. If you do, it's sacrificed when it enters.)",
      }
    : null;
}

const EVOLVE_REMINDER_TEXT =
  '(Whenever a creature you control enters, if that creature has greater power or toughness than this creature, put a +1/+1 counter on this creature.)';

function renownLineReminder(line: string): KeywordReminder | null {
  const match = /^Renown ([1-9][0-9]*)$/.exec(line);
  const count = Number(match?.[1]);
  if (match === null || !Number.isInteger(count)) return null;
  const counters = count === 1 ? 'a +1/+1 counter' : `${numberWord(count)} +1/+1 counters`;
  return {
    keyword: line,
    gloss: `(When this creature deals combat damage to a player, if it isn't renowned, put ${counters} on it and it becomes renowned.)`,
  };
}

function annihilatorLineReminder(line: string): KeywordReminder | null {
  const match = /^Annihilator ([1-9][0-9]*)$/.exec(line);
  const count = Number(match?.[1]);
  if (match === null || !Number.isInteger(count)) return null;
  const permanents = count === 1 ? 'a permanent' : `${numberWord(count)} permanents`;
  return {
    keyword: line,
    gloss: `(Whenever this creature attacks, defending player sacrifices ${permanents} of their choice.)`,
  };
}

function dredgeLineReminder(line: string): KeywordReminder | null {
  const match = /^Dredge ([1-9][0-9]*)$/.exec(line);
  const count = Number(match?.[1]);
  if (match === null || !Number.isInteger(count)) return null;
  const cards = count === 1 ? 'a card' : `${numberWord(count)} cards`;
  return {
    keyword: line,
    gloss: `(If you would draw a card, you may mill ${cards} instead. If you do, return this card from your graveyard to your hand.)`,
  };
}

function tributeLineReminder(line: string): KeywordReminder | null {
  const match = /^Tribute ([1-9][0-9]*)$/.exec(line);
  const count = Number(match?.[1]);
  if (match === null || !Number.isInteger(count)) return null;
  const counters = count === 1 ? 'a +1/+1 counter' : `${numberWord(count)} +1/+1 counters`;
  return {
    keyword: line,
    gloss: `(As this creature enters, an opponent of your choice may put ${counters} on it.)`,
  };
}

function afflictLineReminder(line: string): KeywordReminder | null {
  const match = /^Afflict ([1-9][0-9]*)$/.exec(line);
  const count = Number(match?.[1]);
  if (match === null || !Number.isInteger(count)) return null;
  return {
    keyword: line,
    gloss: `(Whenever this creature becomes blocked, defending player loses ${String(count)} life.)`,
  };
}

function crewLineReminder(line: string): KeywordReminder | null {
  const match = /^Crew ([0-9]+)$/.exec(line);
  const power = Number(match?.[1]);
  if (match === null || !Number.isInteger(power)) return null;
  return {
    keyword: line,
    gloss: `(Tap any number of creatures you control with total power ${String(power)} or more: This Vehicle becomes an artifact creature until end of turn.)`,
  };
}

function morphLineReminder(line: string): KeywordReminder | null {
  if (
    !/^Morph (?:\{[^}]+\})+$/u.test(line) &&
    !/^Morph—Reveal a (white|blue|black|red|green) card in your hand\.$/u.test(line) &&
    !/^Morph—Discard (?:a (?:[A-Z][A-Za-z-]* )?card|[a-z]+ cards)\.$/u.test(line) &&
    !/^Morph—Sacrifice (?:a|an|[a-z]+) [A-Z][A-Za-z-]*s?\.$/u.test(line) &&
    !/^Morph—Return (?:a|an|[a-z]+) [A-Z][A-Za-z-]*s? you control to (?:its|their) owner's hand\.$/u.test(
      line,
    )
  ) {
    return null;
  }
  return {
    keyword: line,
    gloss:
      '(You may cast this card face down as a 2/2 creature for {3}. Turn it face up any time for its morph cost.)',
  };
}

function graftLineReminder(line: string): KeywordReminder | null {
  const match = /^Graft ([1-9][0-9]*)$/.exec(line);
  const count = Number(match?.[1]);
  if (match === null || !Number.isInteger(count)) return null;
  const counters = count === 1 ? 'a +1/+1 counter' : `${numberWord(count)} +1/+1 counters`;
  return {
    keyword: line,
    gloss: `(This creature enters with ${counters} on it. Whenever another creature enters, you may move a +1/+1 counter from this creature onto it.)`,
  };
}

function hexproofFromLineReminder(line: string): KeywordReminder | null {
  const match = /^Hexproof from (white|blue|black|red|green)$/u.exec(line);
  if (!match) return null;
  return {
    keyword: line,
    gloss: `(This creature can't be the target of ${match[1]!} spells or abilities your opponents control.)`,
  };
}

function echoLineReminder(line: string): KeywordReminder | null {
  if (!/^Echo (?:\{[^}]+\})+$/u.test(line)) return null;
  return {
    keyword: line,
    gloss:
      '(At the beginning of your upkeep, if this came under your control since the beginning of your last upkeep, sacrifice it unless you pay its echo cost.)',
  };
}

function vanishingLineReminder(line: string, kind: CardKind): KeywordReminder | null {
  const match = /^Vanishing ([1-9][0-9]*)$/.exec(line);
  const count = Number(match?.[1]);
  if (match === null || !Number.isInteger(count)) return null;
  const counters = count === 1 ? 'a time counter' : `${numberWord(count)} time counters`;
  const noun = kind === 'creature' ? 'creature' : kind === 'artifact' ? 'artifact' : 'permanent';
  return {
    keyword: line,
    gloss: `(This ${noun} enters with ${counters} on it. At the beginning of your upkeep, remove a time counter from it. When the last is removed, sacrifice it.)`,
  };
}

function ninjutsuLineReminder(line: string): KeywordReminder | null {
  const match = /^Ninjutsu ((?:\{[^}]+\})+)$/u.exec(line);
  if (match?.[1] === undefined) return null;
  return {
    keyword: line,
    gloss: `(${match[1]}, Return an unblocked attacker you control to hand: Put this card onto the battlefield from your hand tapped and attacking.)`,
  };
}

function wardSubjectNoun(kind: CardKind): string {
  switch (kind) {
    case 'artifact':
      return 'artifact';
    case 'creature':
      return 'creature';
    case 'enchantment':
      return 'enchantment';
    case 'land':
      return 'land';
    case 'planeswalker':
      return 'planeswalker';
    case 'battle':
    case 'instant':
    case 'sorcery':
      return 'permanent';
  }
}

function wardLineReminder(line: string, kind: CardKind): KeywordReminder | null {
  const noun = wardSubjectNoun(kind);
  const manaMatch = /^Ward ((?:\{[^}]+\})+)$/u.exec(line);
  if (manaMatch !== null) {
    return {
      keyword: line,
      gloss: `(Whenever this ${noun} becomes the target of a spell or ability an opponent controls, counter it unless that player pays ${manaMatch[1]!}.)`,
    };
  }
  const lifeMatch = /^Ward\u2014Pay ([1-9][0-9]*) life\.$/u.exec(line);
  if (lifeMatch !== null) {
    return {
      keyword: line,
      gloss: `(Whenever this ${noun} becomes the target of a spell or ability an opponent controls, counter it unless that player pays ${lifeMatch[1]!} life.)`,
    };
  }
  const discardMatch = /^Ward\u2014Discard (a card|[a-z]+ cards)\.$/u.exec(line);
  if (discardMatch !== null) {
    return {
      keyword: line,
      gloss: `(Whenever this ${noun} becomes the target of a spell or ability an opponent controls, counter it unless that player discards ${discardMatch[1]!}.)`,
    };
  }
  const manaLifeMatch = /^Ward\u2014((?:\{[^}]+\})+), Pay ([1-9][0-9]*) life\.$/u.exec(line);
  if (manaLifeMatch !== null) {
    return {
      keyword: line,
      gloss: `(Whenever this ${noun} becomes the target of a spell or ability an opponent controls, counter it unless that player pays ${manaLifeMatch[1]!} and ${manaLifeMatch[2]!} life.)`,
    };
  }
  const sacMatch =
    /^Ward\u2014Sacrifice (a (?:creature|permanent|nonland permanent|Food)|(?:two|three) (?:creatures|permanents|nonland permanents))\.$/u.exec(
      line,
    );
  if (sacMatch !== null) {
    return {
      keyword: line,
      gloss: `(Whenever this ${noun} becomes the target of a spell or ability an opponent controls, counter it unless that player sacrifices ${sacMatch[1]!}.)`,
    };
  }
  return null;
}

function championLineReminder(line: string): KeywordReminder | null {
  const match = /^Champion (?:a|an) (creature|[A-Z][A-Za-z-]*)$/.exec(line);
  if (match === null) return null;
  const target = match[1]!;
  return {
    keyword: line,
    gloss: `(When this enters, sacrifice it unless you exile another ${target} you control. When this leaves the battlefield, that card returns to the battlefield.)`,
  };
}

function hideawayLineReminder(line: string): KeywordReminder | null {
  const match = /^Hideaway ([1-9][0-9]*)$/.exec(line);
  const count = Number(match?.[1]);
  if (match === null || !Number.isInteger(count)) return null;
  return {
    keyword: line,
    gloss: `(When this land enters, look at the top ${numberWord(count)} cards of your library, exile one face down, then put the rest on the bottom in a random order.)`,
  };
}

function bushidoLineReminder(line: string): KeywordReminder | null {
  const match = /^Bushido ([1-9][0-9]*)$/.exec(line);
  const count = Number(match?.[1]);
  if (match === null || !Number.isInteger(count)) return null;
  return {
    keyword: line,
    gloss: `(Whenever this creature blocks or becomes blocked, it gets +${String(count)}/+${String(count)} until end of turn.)`,
  };
}

function toxicLineReminder(line: string): KeywordReminder | null {
  const match = /^Toxic ([1-9][0-9]*)$/.exec(line);
  const count = Number(match?.[1]);
  if (match === null || !Number.isInteger(count)) return null;
  const counters = count === 1 ? 'a poison counter' : `${numberWord(count)} poison counters`;
  return {
    keyword: line,
    gloss: `(Players dealt combat damage by this creature also get ${counters}.)`,
  };
}

function soulshiftLineReminder(line: string): KeywordReminder | null {
  const match = /^Soulshift ([0-9]+)$/.exec(line);
  const count = Number(match?.[1]);
  if (match === null || !Number.isInteger(count)) return null;
  return {
    keyword: line,
    gloss: `(When this creature dies, you may return target Spirit card with mana value ${String(count)} or less from your graveyard to your hand.)`,
  };
}

function megamorphLineReminder(line: string): KeywordReminder | null {
  if (!/^Megamorph (?:\{[^}]+\})+$/u.test(line)) return null;
  return {
    keyword: line,
    gloss:
      '(You may cast this card face down as a 2/2 creature for {3}. Turn it face up any time for its megamorph cost and put a +1/+1 counter on it.)',
  };
}

function disguiseLineReminder(line: string): KeywordReminder | null {
  if (!/^Disguise (?:\{[^}]+\})+$/u.test(line)) return null;
  return {
    keyword: line,
    gloss:
      '(You may cast this card face down for {3} as a 2/2 creature with ward {2}. Turn it face up any time for its disguise cost.)',
  };
}

function entwineLineReminder(line: string): KeywordReminder | null {
  if (!/^Entwine(?: (?:\{[^}]+\})+|\u2014.+)$/u.test(line)) return null;
  return {
    keyword: line,
    gloss: '(Choose both if you pay the entwine cost.)',
  };
}

function escalateLineReminder(line: string): KeywordReminder | null {
  if (!/^Escalate(?: (?:\{[^}]+\})+|\u2014.+)$/u.test(line)) return null;
  return {
    keyword: line,
    gloss: '(Pay this cost for each mode chosen beyond the first.)',
  };
}

function spreeLineReminder(line: string): KeywordReminder | null {
  if (line !== 'Spree') return null;
  return {
    keyword: line,
    gloss: '(Choose one or more additional costs.)',
  };
}

function transmuteLineReminder(line: string): KeywordReminder | null {
  const match = /^Transmute ((?:\{[^}]+\})+)$/u.exec(line);
  if (match === null) return null;
  return {
    keyword: line,
    gloss: `(${match[1]!}, Discard this card: Search your library for a card with the same mana value as this card, reveal it, put it into your hand, then shuffle. Transmute only as a sorcery.)`,
  };
}

function afterlifeLineReminder(line: string): KeywordReminder | null {
  const match = /^Afterlife ([1-9][0-9]*)$/u.exec(line);
  const count = Number(match?.[1]);
  if (match === null || !Number.isInteger(count)) return null;
  const tokens =
    count === 1
      ? 'a 1/1 white and black Spirit creature token with flying'
      : `${numberWord(count)} 1/1 white and black Spirit creature tokens with flying`;
  return {
    keyword: line,
    gloss: `(When this creature dies, create ${tokens}.)`,
  };
}

function mobilizeLineReminder(line: string): KeywordReminder | null {
  const match = /^Mobilize ([1-9][0-9]*)$/u.exec(line);
  const count = Number(match?.[1]);
  if (match === null || !Number.isInteger(count)) return null;
  const tokens =
    count === 1
      ? 'a tapped and attacking 1/1 red Warrior creature token. Sacrifice it at the beginning of the next end step.'
      : `${numberWord(count)} tapped and attacking 1/1 red Warrior creature tokens. Sacrifice them at the beginning of the next end step.`;
  return {
    keyword: line,
    gloss: `(Whenever this creature attacks, create ${tokens})`,
  };
}

function offspringLineReminder(line: string): KeywordReminder | null {
  const match = /^Offspring ((?:\{[^}]+\})+)$/u.exec(line);
  if (match === null) return null;
  return {
    keyword: line,
    gloss: `(You may pay an additional ${match[1]!} as you cast this spell. If you do, when this creature enters, create a 1/1 token copy of it.)`,
  };
}

function squadLineReminder(line: string): KeywordReminder | null {
  const match = /^Squad ((?:\{[^}]+\})+)$/u.exec(line);
  if (match === null) return null;
  return {
    keyword: line,
    gloss: `(As an additional cost to cast this spell, you may pay ${match[1]!} any number of times. When this creature enters, create that many tokens that are copies of it.)`,
  };
}

const MYRIAD_REMINDER_TEXT =
  "(Whenever this creature attacks, for each opponent other than defending player, you may create a token copy that's tapped and attacking that player or a planeswalker they control. Exile the tokens at end of combat.)";

function partnerLineReminder(line: string): KeywordReminder | null {
  if (line === 'Partner') {
    return { keyword: line, gloss: '(You can have two commanders if both have partner.)' };
  }
  const withMatch = /^Partner with (.+)$/u.exec(line);
  if (withMatch !== null) {
    return {
      keyword: line,
      gloss: `(When this creature enters, target player may put ${withMatch[1]!} into their hand from their library, then shuffle.)`,
    };
  }
  if (/^Partner\u2014.+$/u.test(line)) {
    return { keyword: line, gloss: '(You can have two commanders if both have this ability.)' };
  }
  return null;
}

function cumulativeUpkeepLineReminder(line: string): KeywordReminder | null {
  if (!/^Cumulative upkeep(?: |\u2014).+$/u.test(line)) return null;
  return {
    keyword: line,
    gloss:
      '(At the beginning of your upkeep, put an age counter on this permanent, then sacrifice it unless you pay its upkeep cost for each age counter on it.)',
  };
}

function devourLineReminder(line: string): KeywordReminder | null {
  if (line === 'Devour X, where X is the number of creatures devoured this way') {
    return {
      keyword: line,
      gloss:
        '(As this creature enters, you may sacrifice any number of creatures. It enters with X +1/+1 counters on it for each of those creatures.)',
    };
  }
  const match = /^Devour (?:(artifact|Food|land) )?([1-9][0-9]*)$/u.exec(line);
  if (match === null) return null;
  const quality = match[1];
  const count = Number(match[2]);
  if (!Number.isInteger(count)) return null;
  const noun =
    quality === 'artifact'
      ? 'artifacts'
      : quality === 'Food'
        ? 'Foods'
        : quality === 'land'
          ? 'lands'
          : 'creatures';
  const mult =
    count === 1 ? 'that many' : count === 2 ? 'twice that many' : `${numberWord(count)} times that many`;
  return {
    keyword: line,
    gloss: `(As this creature enters, you may sacrifice any number of ${noun}. It enters with ${mult} +1/+1 counters on it.)`,
  };
}

function exploitLineReminder(line: string): KeywordReminder | null {
  if (line !== 'Exploit') return null;
  return { keyword: line, gloss: '(When this creature enters, you may sacrifice a creature.)' };
}

function foretellLineReminder(line: string): KeywordReminder | null {
  if (!/^Foretell (?:\{[^}]+\})+$/u.test(line)) return null;
  return {
    keyword: line,
    gloss:
      '(During your turn, you may pay {2} and exile this card from your hand face down. Cast it on a later turn for its foretell cost.)',
  };
}

function startYourEnginesLineReminder(line: string): KeywordReminder | null {
  if (line !== 'Start your engines!') return null;
  return {
    keyword: line,
    gloss:
      '(If you have no speed, it starts at 1. It increases once on each of your turns when an opponent loses life. Max speed is 4.)',
  };
}

function decayedLineReminder(line: string): KeywordReminder | null {
  if (line !== 'Decayed') return null;
  return {
    keyword: line,
    gloss: "(This creature can't block. When it attacks, sacrifice it at end of combat.)",
  };
}

function madnessLineReminder(line: string): KeywordReminder | null {
  if (!/^Madness (?:\{[^}]+\})+$/u.test(line)) return null;
  return {
    keyword: line,
    gloss:
      '(If you discard this card, discard it into exile. When you do, cast it for its madness cost or put it into your graveyard.)',
  };
}

function disturbLineReminder(line: string): KeywordReminder | null {
  if (!/^Disturb (?:\{[^}]+\})+$/u.test(line)) return null;
  return {
    keyword: line,
    gloss: '(You may cast this card from your graveyard transformed for its disturb cost.)',
  };
}

function saddleLineReminder(line: string): KeywordReminder | null {
  const match = /^Saddle (\d+)$/u.exec(line);
  if (!match) return null;
  return {
    keyword: line,
    gloss: `(Tap any number of other creatures you control with total power ${match[1]} or more: This Mount becomes saddled until end of turn. Saddle only as a sorcery.)`,
  };
}
function dashLineReminder(line: string): KeywordReminder | null {
  if (!/^Dash (?:\{[^}]+\})+$/u.test(line)) return null;
  return {
    keyword: line,
    gloss:
      "(You may cast this spell for its dash cost. If you do, it gains haste, and it's returned from the battlefield to its owner's hand at the beginning of the next end step.)",
  };
}
function mutateLineReminder(line: string): KeywordReminder | null {
  if (!/^Mutate (?:\{[^}]+\})+$/u.test(line)) return null;
  return {
    keyword: line,
    gloss:
      '(If you cast this spell for its mutate cost, put it over or under target non-Human creature you own. They mutate into the creature on top plus all abilities from under it.)',
  };
}
const MIRACLE_REMINDER_TEXT =
  "(You may cast this card for its miracle cost when you draw it if it's the first card you drew this turn.)";

function miracleLineReminder(line: string): KeywordReminder | null {
  if (!/^Miracle (?:\{[^}]+\})+$/.test(line)) return null;
  return { keyword: line, gloss: MIRACLE_REMINDER_TEXT };
}

/** Reminder presentation for an activated ability that grants its own creature a keyword. */
function activatedSelfGrantReminder(line: string): KeywordReminder | null {
  const match = /^.+: This creature gains ([a-z ]+) until end of turn\.$/.exec(line);
  const printedKeyword = match?.[1];
  if (printedKeyword === undefined) return null;
  const entry = (Object.entries(KEYWORD_PRINT_NAMES) as [Keyword, string][]).find(
    ([, printed]) => printed === printedKeyword,
  );
  if (entry === undefined) return null;
  const reminder = KEYWORD_REMINDER_TEXT[entry[0]];
  return reminder === null ? null : { keyword: line, gloss: `(${reminder})` };
}

/**
 * One ability line's printed reminder, in its two runs, or `null` when the line
 * has none.
 *
 * `kind` is the card the line is printed on, and it defaults to `creature`
 * because every line this table names but two is refused anywhere else. The two
 * are hexproof and indestructible, whose gloss names the card's own type; a
 * caller that has the card should pass its kind, and one that does not gets the
 * wording every card printed before `mtg-rji` carried.
 */
export function abilityLineReminder(
  line: string,
  kind: CardKind = 'creature',
  noManaCost = false,
): KeywordReminder | null {
  const selfNamed = kind === 'creature' ? null : selfNamingReminder(line, kind);
  if (selfNamed !== null) return { keyword: line, gloss: `(${selfNamed})` };
  const reminder = ABILITY_LINE_REMINDER_TEXT[line];
  if (reminder !== undefined) return { keyword: line, gloss: `(${reminder})` };
  return (
    protectionLineReminder(line) ??
    flurryRushLineReminder(line) ??
    gloomLineReminder(line) ??
    populateLineReminder(line) ??
    overloadLineReminder(line) ??
    flashbackLineReminder(line) ??
    buybackLineReminder(line) ??
    escapeLineReminder(line) ??
    unearthLineReminder(line) ??
    encoreLineReminder(line) ??
    (line === 'Retrace'
      ? {
          keyword: line,
          gloss:
            '(You may cast this card from your graveyard by discarding a land card in addition to paying its other costs.)',
        }
      : null) ??
    (line === 'Jump-start'
      ? {
          keyword: line,
          gloss:
            '(You may cast this card from your graveyard by discarding a card in addition to paying its other costs. Then exile this card.)',
        }
      : null) ??
    suspendLineReminder(line, kind, noManaCost) ??
    evokeLineReminder(line) ??
    renownLineReminder(line) ??
    annihilatorLineReminder(line) ??
    dredgeLineReminder(line) ??
    tributeLineReminder(line) ??
    afflictLineReminder(line) ??
    crewLineReminder(line) ??
    morphLineReminder(line) ??
    graftLineReminder(line) ??
    hexproofFromLineReminder(line) ??
    echoLineReminder(line) ??
    vanishingLineReminder(line, kind) ??
    ninjutsuLineReminder(line) ??
    (line === 'Wither'
      ? { keyword: line, gloss: '(This deals damage to creatures in the form of -1/-1 counters.)' }
      : null) ??
    wardLineReminder(line, kind) ??
    championLineReminder(line) ??
    hideawayLineReminder(line) ??
    bushidoLineReminder(line) ??
    toxicLineReminder(line) ??
    soulshiftLineReminder(line) ??
    megamorphLineReminder(line) ??
    disguiseLineReminder(line) ??
    entwineLineReminder(line) ??
    escalateLineReminder(line) ??
    spreeLineReminder(line) ??
    transmuteLineReminder(line) ??
    afterlifeLineReminder(line) ??
    mobilizeLineReminder(line) ??
    offspringLineReminder(line) ??
    squadLineReminder(line) ??
    (line === 'Myriad' ? { keyword: line, gloss: MYRIAD_REMINDER_TEXT } : null) ??
    partnerLineReminder(line) ??
    cumulativeUpkeepLineReminder(line) ??
    devourLineReminder(line) ??
    exploitLineReminder(line) ??
    foretellLineReminder(line) ??
    startYourEnginesLineReminder(line) ??
    decayedLineReminder(line) ??
    madnessLineReminder(line) ??
    disturbLineReminder(line) ??
    saddleLineReminder(line) ??
    dashLineReminder(line) ??
    mutateLineReminder(line) ??
    (line === 'Evolve' ? { keyword: line, gloss: EVOLVE_REMINDER_TEXT } : null) ??
    (line === 'Haunt'
      ? {
          keyword: line,
          gloss:
            kind === 'instant' || kind === 'sorcery'
              ? '(When this spell card is put into a graveyard after resolving, exile it haunting target creature.)'
              : '(When this creature dies, exile it haunting target creature.)',
        }
      : null) ??
    miracleLineReminder(line) ??
    activatedSelfGrantReminder(line)
  );
}

/** The keywords of a card that print bare, in canonical order. */
export function bareKeywords(keywords: readonly Keyword[]): readonly Keyword[] {
  return sortKeywords(keywords).filter((keyword) => KEYWORD_REMINDER_TEXT[keyword] === null);
}

/** The keywords of a card that print a reminder, in canonical order. */
export function remindedKeywords(keywords: readonly Keyword[]): readonly Keyword[] {
  return sortKeywords(keywords).filter((keyword) => KEYWORD_REMINDER_TEXT[keyword] !== null);
}

/** One printed keyword line with no reminder on it: `Flying, vigilance`. */
export function bareKeywordLine(keywords: readonly Keyword[]): string | null {
  const bare = bareKeywords(keywords);
  if (bare.length === 0) return null;
  return capitalize(bare.map((keyword) => KEYWORD_PRINT_NAMES[keyword]).join(', '));
}

/**
 * A card's keyword lines as a face prints them: the bare ones on one line, then
 * one line per reminded keyword.
 *
 * `renderOracleText`'s own keyword line is the *rules* statement — every keyword,
 * comma-separated, no reminders — and stays exactly as it is, because that is
 * what the NWO gate counts, what Forge transpiles and what `oracleText` is
 * validated against. This is the same facts laid out the way a card prints them.
 */
export function keywordLines(keywords: readonly Keyword[]): readonly string[] {
  const bare = bareKeywordLine(keywords);
  const reminded = remindedKeywords(keywords).map((keyword) => {
    const line = keywordReminderLine(keyword);
    if (line === null) throw new Error(`reminder: ${keyword} was filtered as reminded and has no reminder`);
    return line;
  });
  return bare === null ? reminded : [bare, ...reminded];
}
