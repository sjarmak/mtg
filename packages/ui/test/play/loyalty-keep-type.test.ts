import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import { legalActions, lookupObject, pendingDecision, reduce, scenario } from '@mtg/kernel';
import { buildPrompt, choicesByObject } from '../../src/routes/play/prompt';
import { describeAction } from '../../src/log/narrate';
import { ActionSchema, DecisionSchema } from '../../src/routes/replay/log-schema';

const BASE = { rarity: 'rare', set: { code: 'TST', collectorNumber: 1 }, manaCost: {} };

describe('loyalty permanent-type choice through the existing play and replay surfaces', () => {
  it('keeps both typed object choices addressable and replayable, including multitype reuse', () => {
    const walker = parseCard({
      ...BASE,
      kind: 'planeswalker',
      id: 'keep-prompt-walker',
      name: 'Keep Prompt Walker',
      startingLoyalty: 10,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: {} },
          loyaltyCost: -9,
          effects: [{ kind: 'keepPermanentOfEachTypeThenSacrificeRest' }],
        },
      ],
    });
    const bodies = [0, 1].map((index) =>
      parseCard({
        ...BASE,
        kind: 'creature',
        artifact: true,
        id: `keep-prompt-body-${index}`,
        name: 'Choice Body',
        power: 2 + index,
        toughness: 2,
      }),
    );
    let current = scenario({
      battlefield: [
        { card: walker, controller: 0 },
        ...bodies.map((card) => ({ card, controller: 1 as const })),
      ],
    });
    const activation = legalActions(current.state).find((action) => action.type === 'activateAbility');
    if (activation === undefined) throw new Error('no loyalty activation');
    current = reduce(current.state, activation);
    for (let guard = 0; guard < 4; guard += 1) {
      const decision = pendingDecision(current.state);
      if (decision?.kind !== 'priority') break;
      current = reduce(current.state, { type: 'passPriority', player: decision.player });
    }
    let first: string | null = null;
    for (const cardType of ['artifact', 'creature']) {
      const decision = pendingDecision(current.state);
      if (decision?.kind !== 'permanentToKeep') throw new Error('no keep prompt');
      expect(decision.cardType).toBe(cardType);
      const prompt = buildPrompt(current.state, decision, ['Other', 'You']);
      expect(prompt.headline).toContain(cardType);
      expect(prompt.explain).toContain('You choose');
      expect(prompt.explain).toContain('a permanent may be chosen for more than one type');
      expect(prompt.choices.map((choice) => choice.index)).toEqual([0, 1]);
      expect(prompt.choices.map((choice) => choice.detail)).toEqual(['2/2', '3/2']);
      expect(choicesByObject(prompt).size).toBe(2);
      expect(
        DecisionSchema.safeParse({
          kind: decision.kind,
          player: decision.player,
          optionCount: 2,
          truncated: false,
          complete: true,
          options: decision.options,
          chosen: 0,
        }).success,
      ).toBe(true);
      const action = decision.options[0]!;
      if (action.type !== 'choosePermanentToKeep') throw new Error('not a keep option');
      expect(ActionSchema.parse(action)).toEqual(action);
      expect(
        describeAction(action, {
          card: () => 'Choice Body',
          target: () => 'your Choice Body',
          player: () => 'You',
        }),
      ).toBe('keep Choice Body');
      first ??= action.oid;
      expect(action.oid).toBe(first);
      current = reduce(current.state, action);
    }
    expect(
      current.state.battlefield.filter((oid) => lookupObject(current.state.objects, oid)?.controller === 1),
    ).toEqual([first]);
  });
});
