import { describe, expect, it } from 'vitest';
import { mana, parseCard, ZERO_MANA_COST, type ArtifactCard, type CreatureCard } from '@mtg/dsl';
import {
  legalActions,
  lookupObject,
  observeState,
  pendingDecision,
  reduce,
  scenario,
  validateAction,
} from '@mtg/kernel';
import { chooseActivation, decideGreedy, DEFAULT_GREEDY_CONFIG } from '@mtg/sim';

const SET = { code: 'TST', collectorNumber: 1 };

const STONEFORGE: CreatureCard = parseCard({
  kind: 'creature',
  id: 'sim-sfm',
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

const SWORD: ArtifactCard = parseCard({
  kind: 'artifact',
  id: 'sim-sword',
  name: 'Sword of War and Peace',
  rarity: 'mythic',
  set: SET,
  manaCost: mana({ generic: 3 }),
  colors: [],
  subtypes: ['Equipment'],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: mana({ generic: 2 }), tapSelf: false, sacrificeSelf: false },
      effects: [],
      attach: {
        modifications: [
          { kind: 'statBonus', power: 2, toughness: 2 },
          {
            kind: 'grantKeywordAbilities',
            grants: [
              { kind: 'protection', quality: { kind: 'color', color: 'W' } },
              { kind: 'protection', quality: { kind: 'color', color: 'R' } },
            ],
          },
        ],
      },
    },
  ],
}) as ArtifactCard;

const BATTERSKULL: ArtifactCard = parseCard({
  kind: 'artifact',
  id: 'sim-batterskull',
  name: 'Batterskull',
  rarity: 'mythic',
  set: SET,
  manaCost: mana({ generic: 5 }),
  colors: [],
  subtypes: ['Equipment'],
  keywordAbilities: [{ kind: 'livingWeapon' }],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: mana({ generic: 5 }), tapSelf: false, sacrificeSelf: false },
      effects: [],
      attach: {
        modifications: [
          { kind: 'statBonus', power: 4, toughness: 4 },
          { kind: 'grantKeyword', keyword: 'vigilance' },
          { kind: 'grantKeyword', keyword: 'lifelink' },
        ],
      },
    },
  ],
}) as ArtifactCard;

describe('greedy bot putCardFromHandOntoBattlefield policy', () => {
  it('activates Stoneforge Mystic when holding Equipment and chooses Batterskull over Sword of War and Peace', () => {
    const start = scenario({
      seed: 'sim-sfm-policy',
      active: 0,
      step: 'precombatMain',
      battlefield: [{ card: STONEFORGE, controller: 0 }],
      // Put Sword first so enumeration order alone would have picked Sword.
      hands: [[SWORD, BATTERSKULL], []],
    });

    let state = start.state;
    const priorityView = {
      state: observeState(state, 0, 'test'),
      player: 0 as const,
      decision: pendingDecision(state)!,
    };
    const activation = chooseActivation(priorityView, DEFAULT_GREEDY_CONFIG);
    expect(activation?.type).toBe('activateAbility');
    expect(validateAction(state, activation!)).toBeNull();

    state = reduce(state, activation!).state;
    for (let i = 0; i < 10 && state.stack.length > 0; i += 1) {
      const pass = legalActions(state).find((a) => a.type === 'passPriority');
      if (pass === undefined) break;
      state = reduce(state, pass).state;
    }

    const decision = pendingDecision(state)!;
    expect(decision.kind).toBe('resolutionChoice');
    const choice = decideGreedy(
      {
        state: observeState(state, 0, 'test'),
        player: 0,
        decision,
      },
      DEFAULT_GREEDY_CONFIG,
    );
    const batterskullOid = state.players[0].hand.find(
      (oid) => lookupObject(state.objects, oid)?.card.name === 'Batterskull',
    )!;
    expect(choice).toEqual({
      type: 'answerResolutionChoice',
      player: 0,
      option: `put:${batterskullOid}`,
    });
  });
});
