import { describe, expect, it } from 'vitest';
import type { Effect } from '@mtg/dsl';
import { transpileAbility } from '../src/ability-script';
import { transpileEffect } from '../src/effect-script';
import { unlistedFields } from '../src/unlisted-fields';

describe('Wave 17A forge effect fields', () => {
  it('recognizes doubleEachCounterKind, exileAndReturnSelfTransformed, and revealTopCardPutLandOntoBattlefieldOtherwiseHand without unlisted fields and refuses unmapped export cleanly', () => {
    const doubleCounters = {
      kind: 'doubleEachCounterKind',
      target: { kind: 'targetPermanent', filter: { cardTypes: ['artifact', 'creature', 'land'] } },
    } as unknown as Effect;
    const flipWalker = {
      kind: 'exileAndReturnSelfTransformed',
      printedSourceReference: 'cardNameBeforeComma',
      printedPronoun: 'her',
    } as unknown as Effect;
    const revealLand = {
      kind: 'revealTopCardPutLandOntoBattlefieldOtherwiseHand',
    } as unknown as Effect;

    for (const effect of [doubleCounters, flipWalker, revealLand]) {
      expect(unlistedFields(effect)).toEqual([]);
      expect(transpileEffect(effect, 'c1', 'effects[0]').ok).toBe(false);
    }
  });

  it('tracks countIfSpellMastery on searchLibrary and refuses unmapped export cleanly', () => {
    const spellMasterySearch = {
      kind: 'searchLibrary',
      filter: { supertypes: ['basic'], subtypes: ['Forest'] },
      count: 2,
      countIfSpellMastery: 3,
      reveal: true,
      destination: { kind: 'oneAndRest', one: 'battlefieldTapped', rest: 'hand' },
    } as unknown as Effect;

    expect(unlistedFields(spellMasterySearch)).toEqual([]);
    expect(transpileEffect(spellMasterySearch, 'c2', 'effects[0]').ok).toBe(false);
  });

  it('refuses unmapped export cleanly for otherCreaturesYouControlEnterWithCountersEqualToPower', () => {
    const ability = {
      kind: 'static',
      scope: 'self',
      subtype: null,
      printedSubjectReference: 'thisCreature',
      modification: {
        kind: 'otherCreaturesYouControlEnterWithCountersEqualToPower',
        counter: 'plusOnePlusOne',
        subtype: 'Mutant',
      },
    } as Parameters<typeof transpileAbility>[0];

    expect(transpileAbility(ability, 0, 'c3', 'abilities[0]', 'Master Biomancer').ok).toBe(false);
  });
});
