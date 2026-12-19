import { describe, expect, it } from 'vitest';
import type { Card, CardInput } from '@mtg/dsl';
import { basicLand, parseCard } from '@mtg/dsl';
import type { Action, GameEvent, GameState, PlayerAgent, PlayerId } from '@mtg/kernel';
import { lookupObject, observeState, pendingDecision, reduce, scenario, validateAction } from '@mtg/kernel';
import type { GreedyBotConfig } from '@mtg/sim';
import {
  activationValue,
  chooseActivation,
  decideGreedy,
  DEFAULT_GREEDY_CONFIG,
  greedyBot,
  greedyConfig,
} from '@mtg/sim';
import { creature, FOREST, instant, MOUNTAIN, PLAINS, sorcery, SWAMP } from './cards';

const ISLAND = basicLand('Island', 'TST', 505);

const EVOLVING_WILDS = parseCard({
  kind: 'land',
  id: 'tst-evolving-wilds',
  name: 'Evolving Wilds',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 801 },
  producesMana: [],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: {}, tapSelf: true, sacrificeSelf: true },
      effects: [
        {
          kind: 'searchLibrary',
          filter: { cardTypes: ['land'], supertypes: ['basic'] },
          destination: 'battlefieldTapped',
          count: 1,
        },
        { kind: 'shuffleLibrary' },
      ],
    },
  ],
} as unknown as CardInput);

const TERRAMORPHIC_EXPANSE = parseCard({
  kind: 'land',
  id: 'tst-terramorphic-expanse',
  name: 'Terramorphic Expanse',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 802 },
  producesMana: [],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: {}, tapSelf: true, sacrificeSelf: true },
      effects: [
        {
          kind: 'searchLibrary',
          filter: { cardTypes: ['land'], supertypes: ['basic'] },
          destination: 'battlefieldTapped',
          count: 1,
        },
        { kind: 'shuffleLibrary' },
      ],
    },
  ],
} as unknown as CardInput);

const BANT_PANORAMA = parseCard({
  kind: 'land',
  id: 'tst-bant-panorama',
  name: 'Bant Panorama',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 803 },
  producesMana: ['C'],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 1 }, tapSelf: true, sacrificeSelf: true },
      effects: [
        {
          kind: 'searchLibrary',
          filter: { subtypes: ['Forest', 'Plains', 'Island'], supertypes: ['basic'] },
          destination: 'battlefieldTapped',
        },
      ],
    },
  ],
} as unknown as CardInput);

const WINDSWEPT_HEATH = parseCard({
  kind: 'land',
  id: 'tst-windswept-heath',
  name: 'Windswept Heath',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 804 },
  producesMana: [],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: {}, tapSelf: true, sacrificeSelf: true },
      effects: [
        {
          kind: 'searchLibrary',
          filter: { subtypes: ['Forest', 'Plains'] },
          destination: 'battlefield',
        },
      ],
    },
  ],
} as unknown as CardInput);

const POLLUTED_DELTA = parseCard({
  kind: 'land',
  id: 'tst-polluted-delta',
  name: 'Polluted Delta',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 805 },
  producesMana: [],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: {}, tapSelf: true, payLife: 1, sacrificeSelf: true },
      effects: [
        {
          kind: 'searchLibrary',
          filter: { subtypes: ['Island', 'Swamp'] },
          destination: 'battlefield',
        },
      ],
    },
  ],
} as unknown as CardInput);

const ORACLE = parseCard({
  kind: 'creature',
  id: 'tst-oracle-of-mul-daya',
  name: 'Oracle of Mul Daya',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 806 },
  manaCost: { generic: 3, G: 1 },
  colors: ['G'],
  power: 2,
  toughness: 2,
  abilities: [{ kind: 'staticPlayerRule', players: 'controller', rule: 'playWithTopLibraryRevealed' }],
} as unknown as CardInput);

const BLUE_CREATURE = creature('Blue Scout', 1, 1, ['flying'], { U: 1 }, ['U']);
const RED_TWO_DROP = creature('Grizzly Bears', 2, 2, [], { generic: 1, R: 1 }, ['R']);
const FILLER = creature('Hill Giant', 3, 3, [], { generic: 3, R: 1 }, ['R']);
const LIGHTNING_BOLT = instant(
  'Lightning Bolt',
  [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
  { R: 1 },
  ['R'],
);
const DIVINATION = sorcery(
  'Divination',
  [{ kind: 'drawCards', count: 2, target: { kind: 'noTarget' } }],
  { generic: 2, U: 1 },
  ['U'],
);

function decide(
  state: GameState,
  player: PlayerId = 0,
  profile: GreedyBotConfig = DEFAULT_GREEDY_CONFIG,
): Action {
  const decision = pendingDecision(state, 512);
  if (decision === null || decision.player !== player) {
    throw new Error(`expected decision for player ${String(player)}`);
  }
  const action = decideGreedy(
    { state: observeState(state, player, 'test/bot-fetch-lands.test.ts:decide'), player, decision },
    profile,
  );
  expect(validateAction(state, action)).toBeNull();
  return action;
}

function stepGame(
  initial: GameState,
  agents: readonly [PlayerAgent, PlayerAgent],
  stop: (state: GameState, events: readonly GameEvent[]) => boolean,
  maxSteps = 200,
): { readonly state: GameState; readonly events: readonly GameEvent[] } {
  let state = initial;
  const events: GameEvent[] = [];
  for (let step = 0; step < maxSteps; step += 1) {
    if (stop(state, events)) break;
    const decision = pendingDecision(state, 512);
    if (decision === null) break;
    const view = {
      state: observeState(state, decision.player, `test/bot-fetch-lands.test.ts:${String(step)}`),
      player: decision.player,
      decision,
    };
    const action = agents[decision.player].decide(view);
    expect(validateAction(state, action)).toBeNull();
    const next = reduce(state, action);
    state = next.state;
    events.push(...next.events);
  }
  return { state, events };
}

function passiveAgent(name: string): PlayerAgent {
  return {
    name,
    decide(view): Action {
      if (view.decision.kind === 'priority') return { type: 'passPriority', player: view.player };
      if (view.decision.kind === 'declareAttackers') {
        return { type: 'declareAttackers', player: view.player, attackers: [] };
      }
      if (view.decision.kind === 'declareBlockers') {
        return { type: 'declareBlockers', player: view.player, blocks: [] };
      }
      return decideGreedy(view, DEFAULT_GREEDY_CONFIG);
    },
  };
}

describe('greedy bot fetch land activation (#454)', () => {
  it('activates Evolving Wilds and fetches the missing basic color needed by hand', () => {
    const start = scenario({
      seed: 'sim/fetch/missing-color',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: EVOLVING_WILDS, controller: 0 },
        { card: SWAMP, controller: 0 },
      ],
      hands: [[BLUE_CREATURE], []],
      libraries: [
        [FOREST, ISLAND, MOUNTAIN],
        [FOREST, FOREST],
      ],
    });

    const first = decide(start.state, 0);
    expect(first.type).toBe('activateAbility');
    if (first.type !== 'activateAbility') return;
    expect(lookupObject(start.state.objects, first.oid)?.card.name).toBe('Evolving Wilds');

    let state = reduce(start.state, first).state;
    state = reduce(state, { type: 'passPriority', player: 0 }).state;
    state = reduce(state, { type: 'passPriority', player: 1 }).state;

    const searchAction = decide(state, 0);
    expect(searchAction.type).toBe('searchLibrary');
    if (searchAction.type !== 'searchLibrary') return;
    expect(lookupObject(state.objects, searchAction.found ?? '')?.card.name).toBe('Island');

    state = reduce(state, searchAction).state;
    const islands = state.battlefield
      .map((oid) => lookupObject(state.objects, oid))
      .filter((obj) => obj?.controller === 0 && obj.card.name === 'Island');
    expect(islands).toHaveLength(1);
    expect(islands[0]?.tapped).toBe(true);
  });

  it('activates Terramorphic Expanse and also cracks Evolving Wilds past saturation lands', () => {
    const start = scenario({
      seed: 'sim/fetch/late-game',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        ...Array.from({ length: 7 }, () => ({ card: SWAMP, controller: 0 as PlayerId })),
        { card: TERRAMORPHIC_EXPANSE, controller: 0 },
      ],
      hands: [[], []],
      libraries: [
        [ISLAND, SWAMP],
        [FOREST, FOREST],
      ],
    });

    const action = decide(start.state, 0);
    expect(action.type).toBe('activateAbility');
    if (action.type !== 'activateAbility') return;
    expect(lookupObject(start.state.objects, action.oid)?.card.name).toBe('Terramorphic Expanse');
  });

  it('prioritizes a fetch land that can supply a missing color over one that cannot', () => {
    const start = scenario({
      seed: 'sim/fetch/priority-order',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: WINDSWEPT_HEATH, controller: 0, tapped: false },
        { card: EVOLVING_WILDS, controller: 0, tapped: false },
        { card: SWAMP, controller: 0 },
      ],
      hands: [[BLUE_CREATURE], []],
      libraries: [
        [FOREST, ISLAND, PLAINS],
        [FOREST, FOREST],
      ],
    });

    const decision = pendingDecision(start.state, 512);
    if (decision === null || decision.kind !== 'priority') throw new Error('expected priority decision');
    const view = {
      state: observeState(start.state, 0, 'test/bot-fetch-lands.test.ts:priority'),
      player: 0 as PlayerId,
      decision,
    };
    const activations = decision.options.filter(
      (option): option is Extract<Action, { type: 'activateAbility' }> => option.type === 'activateAbility',
    );
    const heathOpt = activations.find(
      (opt) => lookupObject(start.state.objects, opt.oid)?.card.name === 'Windswept Heath',
    );
    const wildsOpt = activations.find(
      (opt) => lookupObject(start.state.objects, opt.oid)?.card.name === 'Evolving Wilds',
    );
    expect(heathOpt).toBeDefined();
    expect(wildsOpt).toBeDefined();
    if (heathOpt === undefined || wildsOpt === undefined) return;

    const heathScore = activationValue(view, DEFAULT_GREEDY_CONFIG, heathOpt);
    const wildsScore = activationValue(view, DEFAULT_GREEDY_CONFIG, wildsOpt);
    expect(wildsScore).not.toBeNull();
    expect(heathScore).not.toBeNull();
    expect(wildsScore!).toBeGreaterThan(heathScore!);

    const chosen = chooseActivation(view, DEFAULT_GREEDY_CONFIG);
    expect(chosen?.oid).toBe(wildsOpt.oid);
  });

  it('does not activate Evolving Wilds when the library is empty (negative control)', () => {
    const start = scenario({
      seed: 'sim/fetch/empty-library',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: EVOLVING_WILDS, controller: 0 },
        { card: SWAMP, controller: 0 },
      ],
      hands: [[BLUE_CREATURE], []],
      libraries: [[], [FOREST]],
    });

    const decision = pendingDecision(start.state, 512);
    if (decision === null || decision.kind !== 'priority') throw new Error('expected priority decision');
    const view = {
      state: observeState(start.state, 0, 'test/bot-fetch-lands.test.ts:empty'),
      player: 0 as PlayerId,
      decision,
    };
    expect(chooseActivation(view, DEFAULT_GREEDY_CONFIG)).toBeNull();
    expect(decide(start.state, 0).type).toBe('passPriority');
  });

  it('does not activate Evolving Wilds when the visible library contains no basic lands', () => {
    const start = scenario({
      seed: 'sim/fetch/visible-no-basics',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: EVOLVING_WILDS, controller: 0 },
        { card: ORACLE, controller: 0 },
      ],
      hands: [[BLUE_CREATURE], []],
      libraries: [[FILLER], [FOREST]],
    });

    expect(decide(start.state, 0).type).toBe('passPriority');
  });

  it('does not crack a second Evolving Wilds after searching out the last basic land', () => {
    const start = scenario({
      seed: 'sim/fetch/exhausted-after-last-basic',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: EVOLVING_WILDS, controller: 0 },
        { card: EVOLVING_WILDS, controller: 0 },
      ],
      hands: [[DIVINATION], []],
      libraries: [
        [ISLAND, FILLER, FILLER],
        [FOREST, FOREST, FOREST],
      ],
    });

    const bot0 = greedyBot('greedy-0');
    const bot1 = passiveAgent('passive-1');
    const result = stepGame(
      start.state,
      [bot0, bot1],
      (state) => state.turn.number > start.state.turn.number || state.turn.step === 'beginCombat',
    );

    const activatedWilds = result.events.filter(
      (event) => event.type === 'abilityActivated' && event.player === 0,
    );
    expect(activatedWilds).toHaveLength(1);

    const remainingWilds = result.state.battlefield
      .map((oid) => lookupObject(result.state.objects, oid))
      .filter((obj) => obj?.controller === 0 && obj.card.name === 'Evolving Wilds');
    const fetchedIslands = result.state.battlefield
      .map((oid) => lookupObject(result.state.objects, oid))
      .filter((obj) => obj?.controller === 0 && obj.card.name === 'Island');
    expect(remainingWilds).toHaveLength(1);
    expect(fetchedIslands).toHaveLength(1);
  });

  it('does not crack a second Evolving Wilds after a search observes zero basics in library', () => {
    const start = scenario({
      seed: 'sim/fetch/exhausted-zero-basics',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: EVOLVING_WILDS, controller: 0 },
        { card: EVOLVING_WILDS, controller: 0 },
      ],
      hands: [[DIVINATION], []],
      libraries: [
        [FILLER, FILLER, FILLER],
        [FOREST, FOREST, FOREST],
      ],
    });

    const bot0 = greedyBot('greedy-0');
    const bot1 = passiveAgent('passive-1');
    const result = stepGame(
      start.state,
      [bot0, bot1],
      (state) => state.turn.number > start.state.turn.number || state.turn.step === 'beginCombat',
    );

    const activatedWilds = result.events.filter(
      (event) => event.type === 'abilityActivated' && event.player === 0,
    );
    expect(activatedWilds).toHaveLength(1);
    const remainingWilds = result.state.battlefield
      .map((oid) => lookupObject(result.state.objects, oid))
      .filter((obj) => obj?.controller === 0 && obj.card.name === 'Evolving Wilds');
    expect(remainingWilds).toHaveLength(1);
  });

  it('does not pay lethal life to crack Polluted Delta at 1 life, but cracks it at 20 life', () => {
    const atOne = scenario({
      seed: 'sim/fetch/lethal-life',
      active: 0,
      step: 'precombatMain',
      life: [1, 20],
      battlefield: [{ card: POLLUTED_DELTA, controller: 0 }],
      hands: [[BLUE_CREATURE], []],
      libraries: [[ISLAND], [FOREST]],
    });
    expect(decide(atOne.state, 0).type).toBe('passPriority');

    const atTwenty = scenario({
      seed: 'sim/fetch/safe-life',
      active: 0,
      step: 'precombatMain',
      life: [20, 20],
      battlefield: [{ card: POLLUTED_DELTA, controller: 0 }],
      hands: [[BLUE_CREATURE], []],
      libraries: [[ISLAND], [FOREST]],
    });
    const action = decide(atTwenty.state, 0);
    expect(action.type).toBe('activateAbility');
  });

  it('cracks Bant Panorama when affordable and missing one of its colors, but not otherwise', () => {
    const missingBlue = scenario({
      seed: 'sim/fetch/panorama-needed',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: BANT_PANORAMA, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
      hands: [[DIVINATION], []],
      libraries: [
        [ISLAND, FOREST],
        [FOREST, FOREST],
      ],
    });
    const action = decide(missingBlue.state, 0);
    expect(action.type).toBe('activateAbility');
    if (action.type !== 'activateAbility') return;
    expect(lookupObject(missingBlue.state.objects, action.oid)?.card.name).toBe('Bant Panorama');

    const notNeeded = scenario({
      seed: 'sim/fetch/panorama-unneeded',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: BANT_PANORAMA, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
      hands: [[FILLER], []],
      libraries: [
        [ISLAND, FOREST],
        [FOREST, FOREST],
      ],
    });
    expect(decide(notNeeded.state, 0).type).toBe('passPriority');
  });

  it('casts a spell using Bant Panorama colorless mana rather than cracking it first', () => {
    const start = scenario({
      seed: 'sim/fetch/panorama-cast-first',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: BANT_PANORAMA, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
      hands: [[RED_TWO_DROP, DIVINATION], []],
      libraries: [
        [ISLAND, FOREST],
        [FOREST, FOREST],
      ],
    });

    const action = decide(start.state, 0);
    expect(action.type).toBe('castSpell');
    if (action.type !== 'castSpell') return;
    expect(lookupObject(start.state.objects, action.oid)?.card.name).toBe('Grizzly Bears');
  });

  it('holds Bant Panorama on own main phase when holding a castable instant, and cracks on opponent end step', () => {
    const ownMain = scenario({
      seed: 'sim/fetch/panorama-hold-instant',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: BANT_PANORAMA, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
      hands: [[LIGHTNING_BOLT, DIVINATION], []],
      libraries: [
        [ISLAND, FOREST],
        [FOREST, FOREST],
      ],
    });
    expect(decide(ownMain.state, 0, greedyConfig({ cast: { holdInstants: true } })).type).toBe(
      'passPriority',
    );

    const oppEnd = scenario({
      seed: 'sim/fetch/panorama-opp-end',
      active: 1,
      step: 'end',
      battlefield: [
        { card: BANT_PANORAMA, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
      hands: [[DIVINATION], []],
      libraries: [
        [ISLAND, FOREST],
        [FOREST, FOREST],
      ],
    });
    const afterOppPass = reduce(oppEnd.state, { type: 'passPriority', player: 1 }).state;
    const oppEndAction = decide(afterOppPass, 0);
    expect(oppEndAction.type).toBe('activateAbility');
    if (oppEndAction.type !== 'activateAbility') return;
    expect(lookupObject(afterOppPass.objects, oppEndAction.oid)?.card.name).toBe('Bant Panorama');
  });

  it('end-to-end: plays Evolving Wilds, cracks it for Island, untaps next turn, and casts a blue spell', () => {
    const fillerCards: Card[] = Array.from({ length: 6 }, () => FOREST);
    const start = scenario({
      seed: 'sim/fetch/e2e-cast',
      active: 0,
      step: 'precombatMain',
      battlefield: [],
      hands: [[EVOLVING_WILDS, BLUE_CREATURE], []],
      libraries: [[FOREST, ISLAND, MOUNTAIN, FILLER, FILLER, FILLER], fillerCards],
    });

    const bot0 = greedyBot('greedy-0');
    const bot1 = passiveAgent('passive-1');
    const result = stepGame(
      start.state,
      [bot0, bot1],
      (state) =>
        state.battlefield.some((oid) => {
          const obj = lookupObject(state.objects, oid);
          return obj?.controller === 0 && obj.card.name === 'Blue Scout';
        }) || state.turn.number > 4,
      300,
    );

    expect(result.events.some((event) => event.type === 'abilityActivated' && event.player === 0)).toBe(true);
    expect(result.events.some((event) => event.type === 'librarySearched' && event.player === 0)).toBe(true);
    expect(result.events.some((event) => event.type === 'spellCast' && event.player === 0)).toBe(true);

    const controlledNames = result.state.battlefield
      .map((oid) => lookupObject(result.state.objects, oid))
      .filter((obj) => obj?.controller === 0)
      .map((obj) => obj?.card.name);
    expect(controlledNames).toContain('Island');
    expect(controlledNames).toContain('Blue Scout');
    expect(controlledNames).not.toContain('Evolving Wilds');
  });
});
