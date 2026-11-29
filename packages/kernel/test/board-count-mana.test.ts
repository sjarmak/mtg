/**
 * A tap-only mana source whose amount is a board count pays through the
 * planner (#257).
 *
 * Elvish Archdruid's `{T}: Add {G} for each Elf you control` was invisible to
 * `planPayment`, so a cast it alone could pay for was never enumerated: bots
 * could not use the mana, and autopass passed a priority at which the seat had
 * a play. Three Elves make three green, so the three-drop is offered and paid
 * and the four-drop is not, which a planner that promised one mana, or none,
 * or any number but the count would each get wrong.
 */
import { describe, expect, it } from 'vitest';
import type { Action } from '@mtg/kernel';
import { canRespond, lookupObject, pendingDecision, playerOf, reduce, scenario } from '@mtg/kernel';
import { creature } from './cards';
import { oidOf } from './helpers';

const ARCHDRUID = creature('Test Elf Archdruid', 2, 2, {
  subtypes: ['Elf', 'Druid'],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: {}, tapSelf: true },
      effects: [
        {
          kind: 'addMana',
          produces: ['G'],
          amount: { kind: 'countMatching', filter: { subtypes: ['Elf'] } },
        },
      ],
    },
  ],
});
const ELF = creature('Test Elf Scout', 1, 1, { subtypes: ['Elf'] });
const THREE_DROP = creature('Test Green Three-Drop', 3, 3, { cost: { generic: 2, G: 1 } });
const FOUR_DROP = creature('Test Green Four-Drop', 4, 4, { cost: { generic: 3, G: 1 } });

describe('a board-count mana source in the payment planner', () => {
  it('offers and pays the cast its count covers, and no more', () => {
    const start = scenario({
      battlefield: [
        { card: ARCHDRUID, controller: 0 },
        { card: ELF, controller: 0 },
        { card: ELF, controller: 0 },
      ],
      hands: [[THREE_DROP, FOUR_DROP], []],
    }).state;
    const [threeDrop, fourDrop] = playerOf(start, 0).hand;

    const decision = pendingDecision(start);
    const casts = (decision?.options ?? []).filter(
      (option): option is Extract<Action, { type: 'castSpell' }> => option.type === 'castSpell',
    );
    expect(casts.map((option) => option.oid)).toEqual([threeDrop]);
    expect(casts.map((option) => option.oid)).not.toContain(fourDrop);
    expect(decision !== null && canRespond(decision)).toBe(true);

    const cast = reduce(start, casts[0]!);
    expect(cast.state.stack.map((entry) => entry.oid)).toContain(threeDrop);
    expect(lookupObject(cast.state.objects, oidOf(start, ARCHDRUID.name))?.tapped).toBe(true);
    expect(playerOf(cast.state, 0).pool.G).toBe(0);
  });
});
