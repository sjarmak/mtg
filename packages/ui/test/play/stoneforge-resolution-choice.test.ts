import { describe, expect, it } from 'vitest';
import { mana, parseCard, ZERO_MANA_COST, type ArtifactCard, type CreatureCard } from '@mtg/dsl';
import { legalActions, pendingDecision, reduce, scenario } from '@mtg/kernel';
import { buildPrompt } from '../../src/routes/play/prompt';
import type { SeatNames } from '../../src/routes/play/position';

const NAMES: SeatNames = ['You', 'Opponent'];
const SET = { code: 'TST', collectorNumber: 1 };

const STONEFORGE: CreatureCard = parseCard({
  kind: 'creature',
  id: 'ui-sfm',
  name: 'Stoneforge Mystic',
  rarity: 'rare',
  set: SET,
  manaCost: mana({ generic: 1, W: 1 }),
  colors: ['W'],
  subtypes: ['Kor', 'Artificer'],
  power: 1,
  toughness: 2,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
      effects: [
        {
          kind: 'activatedCardZoneAction',
          mode: 'putCardFromHandOntoBattlefield',
          cardFilter: { subtypes: ['Equipment'] },
        },
      ],
    },
  ],
}) as CreatureCard;

const BATTERSKULL: ArtifactCard = parseCard({
  kind: 'artifact',
  id: 'ui-batterskull',
  name: 'Batterskull',
  rarity: 'mythic',
  set: SET,
  manaCost: mana({ generic: 5 }),
  colors: [],
  subtypes: ['Equipment'],
  abilities: [],
}) as ArtifactCard;

const SWORD: ArtifactCard = parseCard({
  kind: 'artifact',
  id: 'ui-sword',
  name: 'Sword of War and Peace',
  rarity: 'mythic',
  set: SET,
  manaCost: mana({ generic: 3 }),
  colors: [],
  subtypes: ['Equipment'],
  abilities: [],
}) as ArtifactCard;

describe('UI prompt for Stoneforge Mystic resolutionChoice', () => {
  it('renders readable choice labels and links each option to its hand card oid', () => {
    let state = scenario({
      seed: 'ui-sfm-prompt',
      active: 0,
      step: 'precombatMain',
      battlefield: [{ card: STONEFORGE, controller: 0 }],
      hands: [[BATTERSKULL, SWORD], []],
    }).state;

    const act = legalActions(state).find((a) => a.type === 'activateAbility')!;
    state = reduce(state, act).state;
    for (let i = 0; i < 10 && state.stack.length > 0; i += 1) {
      const pass = legalActions(state).find((a) => a.type === 'passPriority');
      if (pass === undefined) break;
      state = reduce(state, pass).state;
    }

    const decision = pendingDecision(state)!;
    expect(decision.kind).toBe('resolutionChoice');
    const prompt = buildPrompt(state, decision, NAMES);
    expect(prompt.headline).toBe(
      'Choose an Equipment card from your hand to put onto the battlefield, or decline',
    );
    expect(prompt.choices.map((c) => c.label)).toEqual([
      'Put Batterskull onto the battlefield',
      'Put Sword of War and Peace onto the battlefield',
      'Decline',
    ]);
    expect(prompt.choices[0]!.oids).toEqual([state.players[0].hand[0]]);
    expect(prompt.choices[1]!.oids).toEqual([state.players[0].hand[1]]);
    expect(prompt.choices[2]!.oids).toEqual([]);
  });
});
