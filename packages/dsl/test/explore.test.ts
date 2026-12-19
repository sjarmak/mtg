import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, type CardInput } from '../src';

const REMINDER =
  "(Reveal the top card of your library. Put that card into your hand if it's a land. Otherwise, put a +1/+1 counter on this creature, then put the card back or put it into your graveyard.)";

const card = (effects: unknown[]): CardInput =>
  ({
    kind: 'creature',
    id: 'explore-probe',
    name: 'Jadelight Probe',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 1, G: 1 },
    colors: ['G'],
    subtypes: ['Merfolk'],
    power: 2,
    toughness: 1,
    abilities: [
      { kind: 'triggered', condition: 'selfEnters', printedSourceReference: 'thisCreature', effects },
    ],
  }) as unknown as CardInput;

describe('explore', () => {
  it('prints the current enters wording with the reminder', () => {
    expect(renderOracleText(parseCard(card([{ kind: 'explore', printedReminder: true }])))).toContain(
      `When this creature enters, it explores. ${REMINDER}`,
    );
  });

  it('prints two explores in a row as one sentence (Jadelight Ranger)', () => {
    const text = renderOracleText(
      parseCard(
        card([
          { kind: 'explore', printedReminder: true },
          { kind: 'explore', printedReminder: true },
        ]),
      ),
    );
    expect(text).toContain(
      `When this creature enters, it explores, then it explores again. ${REMINDER.slice(0, -1)} Then repeat this process.)`,
    );
  });
});
