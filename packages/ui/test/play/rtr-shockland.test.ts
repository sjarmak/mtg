/** Human-facing prompt and log copy for the shockland entry decision. */
import { describe, expect, it } from 'vitest';
import { BASIC_LANDS, parseCard } from '@mtg/dsl';
import {
  beginTrace,
  legalActions,
  moveObject,
  pendingDecision,
  reduce,
  reduceAll,
  scenario,
} from '@mtg/kernel';
import { describeAction, describeDecision } from '../../src/log/narrate';
import { buildPrompt } from '../../src/routes/play/prompt';

const BLOOD_CRYPT = parseCard({
  kind: 'land',
  id: 'rtr-blood-crypt-ui',
  name: 'Blood Crypt',
  rarity: 'rare',
  set: { code: 'RTR', collectorNumber: 238 },
  subtypes: ['Swamp', 'Mountain'],
  producesMana: ['B', 'R'],
  entryReplacement: { kind: 'payLifeOrEntersTapped', life: 2 },
});

describe('shockland play prompt', () => {
  it('names payment and tapped entry without making the player infer either branch', () => {
    const start = scenario({ hands: [[BLOOD_CRYPT], []] }).state;
    const oid = start.players[0].hand[0];
    if (oid === undefined) throw new Error('missing shockland');
    const state = moveObject(beginTrace(start), oid, 'battlefield').state;
    const decision = pendingDecision(state);
    if (decision === null || decision.kind !== 'entryPayLife') {
      throw new Error('shockland entry decision is absent');
    }

    const prompt = buildPrompt(state, decision, ['You', 'Bot']);
    expect(prompt.headline).toBe('Pay life or enter tapped');
    expect(prompt.explain).toBe('You may pay 2 life as Blood Crypt enters. Otherwise it enters tapped.');
    expect(prompt.choices.map((choice) => choice.label)).toEqual(['Pay 2 life', 'Enter tapped']);

    const names = {
      card: () => 'Blood Crypt',
      player: (player: 0 | 1) => `Player ${String(player)}`,
      target: () => 'Blood Crypt',
    };
    expect(decision.options.map((action) => describeAction(action, names))).toEqual([
      'pay 2 life as Blood Crypt enters',
      'have Blood Crypt enter tapped without paying 2 life',
    ]);
    expect(describeDecision(decision, names)).toBe(
      'Player 0 chooses whether to pay life as a permanent enters.',
    );
  });

  it('clarifies that the shockland enters tapped anyway when Farseek puts it onto the battlefield tapped', () => {
    const farseek = parseCard({
      kind: 'sorcery',
      id: 'rtr-farseek-ui',
      name: 'Farseek',
      rarity: 'common',
      set: { code: 'RTR', collectorNumber: 271 },
      manaCost: { generic: 1, G: 1 },
      colors: ['G'],
      effects: [
        {
          kind: 'searchLibrary',
          filter: { subtypes: ['Plains', 'Island', 'Swamp', 'Mountain'] },
          destination: 'battlefieldTapped',
        },
      ],
    });
    const forest = BASIC_LANDS[4]!;
    const start = scenario({
      hands: [[farseek], []],
      battlefield: [
        { card: forest, controller: 0 },
        { card: forest, controller: 0 },
      ],
      libraries: [[BLOOD_CRYPT], [forest]],
    }).state;

    const farseekOid = start.players[0].hand[0]!;
    const cast = reduce(start, { type: 'castSpell', player: 0, oid: farseekOid, targets: [null] }).state;
    const searching = reduceAll(cast, [
      { type: 'passPriority', player: 0 },
      { type: 'passPriority', player: 1 },
    ]).state;
    const pickCrypt = legalActions(searching).find(
      (opt) => opt.type === 'searchLibrary' && opt.found !== null,
    );
    if (pickCrypt === undefined) throw new Error('expected Blood Crypt search option');
    const state = reduce(searching, pickCrypt).state;

    const decision = pendingDecision(state);
    if (decision === null || decision.kind !== 'entryPayLife') {
      throw new Error('expected entryPayLife decision after Farseek');
    }
    expect(decision.forcedTapped).toBe(true);

    const prompt = buildPrompt(state, decision, ['You', 'Bot']);
    expect(prompt.headline).toBe('Enters tapped anyway — pay 2 life?');
    expect(prompt.explain).toBe(
      'Blood Crypt will enter tapped either way. You may still pay 2 life as it enters.',
    );
    expect(prompt.choices.map((choice) => choice.label)).toEqual([
      'Pay 2 life (still enters tapped)',
      'Keep 2 life (enters tapped)',
    ]);
  });
});
