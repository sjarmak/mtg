/**
 * Saga vocabulary shared by the renderer, the validator, the native compiler and
 * the kernel (CR 714).
 *
 * A Saga is an Enchantment with the Saga subtype whose chapter abilities are
 * ordinary triggered abilities over the structured `chapter` event. Nothing
 * else about it is stored on the card: the lore counter it enters with
 * (CR 714.3a), the one added after the draw step (CR 714.3b) and the
 * sacrifice after the last chapter (CR 714.4) are all rules of the subtype, so
 * the final chapter number is *derived* from the chapter abilities rather than
 * written down a second time where it could disagree with them.
 */
import type { Ability } from './abilities';
import type { Card } from './card';

export const SAGA_SUBTYPE = 'Saga';

/** CR 714.1: a Saga is an enchantment permanent carrying the Saga subtype. */
export function isSagaCard(card: Card): boolean {
  const isEnchantment =
    card.kind === 'enchantment' ||
    (card.kind === 'creature' && card.enchantment === true) ||
    (card.kind === 'land' && card.enchantment === true);
  return isEnchantment && card.subtypes.includes(SAGA_SUBTYPE);
}

const ROMAN: readonly (readonly [number, string])[] = [
  [10, 'X'],
  [9, 'IX'],
  [5, 'V'],
  [4, 'IV'],
  [1, 'I'],
];

/** Roman numeral for a chapter number, as printed on a Saga. */
export function romanNumeral(value: number): string {
  let rest = value;
  let text = '';
  for (const [size, letters] of ROMAN) {
    while (rest >= size) {
      text += letters;
      rest -= size;
    }
  }
  return text;
}

/** The chapter number a printed roman numeral names, or `undefined` for anything else. */
export function parseRomanNumeral(text: string): number | undefined {
  if (!/^[IVX]+$/u.test(text)) return undefined;
  for (let value = 1; value <= 10; value += 1) if (romanNumeral(value) === text) return value;
  return undefined;
}

/** `I`, or `I, II` for the grouped chapter ability. */
export function chapterLabel(chapters: readonly number[]): string {
  return chapters.map(romanNumeral).join(', ');
}

/** The chapter numbers of one ability, or `null` when it is not a chapter ability. */
export function chaptersOf(ability: Ability): readonly number[] | null {
  return ability.kind === 'triggered' && ability.event?.kind === 'chapter' ? ability.event.chapters : null;
}

/** CR 714.2b: the final chapter is the highest chapter number any chapter ability prints. */
export function sagaFinalChapter(abilities: readonly Ability[]): number | null {
  let final: number | null = null;
  for (const ability of abilities) {
    const chapters = chaptersOf(ability);
    if (chapters === null) continue;
    for (const chapter of chapters) final = final === null || chapter > final ? chapter : final;
  }
  return final;
}

/** The reminder text printed on the first line of every Saga (omitting sacrifice on transforming Sagas). */
export function sagaReminderText(finalChapter: number, transforming = false): string {
  if (transforming) return '(As this Saga enters and after your draw step, add a lore counter.)';
  return `(As this Saga enters and after your draw step, add a lore counter. Sacrifice after ${romanNumeral(finalChapter)}.)`;
}
