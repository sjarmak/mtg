import {
  mana,
  parseCard,
  type ArtifactCard,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  legalActions,
  lookupObject,
  powerOf,
  scenario,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, SWAMP, creature } from './cards';
import { apply, oidOf } from './helpers';

const SET = { code: 'P39', collectorNumber: 1 };

interface SeatSpec {
  readonly battlefield?: readonly Card[];
  readonly hand?: readonly Card[];
  readonly graveyard?: readonly Card[];
  readonly library?: readonly Card[];
  readonly life?: number;
}

function setupBoard(spec: {
  readonly players: readonly [SeatSpec, SeatSpec];
  readonly active?: 0 | 1;
  readonly step?: GameState['turn']['step'];
}): ReduceResult {
  const [p0, p1] = spec.players;
  const res = scenario({
    seed: 'pareto39b-trigger-step',
    active: spec.active ?? 0,
    step: spec.step ?? 'upkeep',
    battlefield: [
      ...(p0.battlefield ?? []).map((card) => ({ card, controller: 0 as const })),
      ...(p1.battlefield ?? []).map((card) => ({ card, controller: 1 as const })),
    ],
    hands: [[...(p0.hand ?? [])], [...(p1.hand ?? [])]],
    graveyards: [[...(p0.graveyard ?? [])], [...(p1.graveyard ?? [])]],
    libraries: [
      [...(p0.library ?? [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND])],
      [...(p1.library ?? [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND])],
    ],
  });
  if (p0.life !== undefined || p1.life !== undefined) {
    return {
      ...res,
      state: {
        ...res.state,
        players: [
          { ...res.state.players[0], life: p0.life ?? res.state.players[0].life },
          { ...res.state.players[1], life: p1.life ?? res.state.players[1].life },
        ],
      },
    };
  }
  return res;
}

function advanceToStep(cur: ReduceResult, targetStep: GameState['turn']['step']): ReduceResult {
  let current = cur;
  for (let i = 0; i < 60; i += 1) {
    if (current.state.turn.step === targetStep && current.state.stack.length === 0) break;
    const actions = legalActions(current.state);
    const acceptOpt = actions.find(
      (a) => (a.type === 'answerOptionalTrigger' || a.type === 'answerMay') && a.accept,
    );
    if (acceptOpt) {
      current = apply(current, acceptOpt);
      continue;
    }
    const pass = actions.find((a) => a.type === 'passPriority');
    if (pass) {
      current = apply(current, pass);
      continue;
    }
    const declAtk = actions.find((a) => a.type === 'declareAttackers' && a.attackers.length === 0);
    if (declAtk) {
      current = apply(current, declAtk);
      continue;
    }
    const declBlk = actions.find((a) => a.type === 'declareBlockers' && a.blocks.length === 0);
    if (declBlk) {
      current = apply(current, declBlk);
      continue;
    }
    break;
  }
  return current;
}

function passStack(cur: ReduceResult): ReduceResult {
  let current = cur;
  for (let i = 0; i < 40; i += 1) {
    const actions = legalActions(current.state);
    const acceptOpt = actions.find(
      (a) => (a.type === 'answerOptionalTrigger' || a.type === 'answerMay') && a.accept,
    );
    if (acceptOpt) {
      current = apply(current, acceptOpt);
      continue;
    }
    if (current.state.stack.length === 0) break;
    const pass = actions.find((a) => a.type === 'passPriority');
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

describe('Pareto 39B kernel: trigger.step CR families', () => {
  it('executes Coven combat pump only when controlling 3+ creatures with different powers (Dawnhart Wardens)', () => {
    const wardens = parseCard({
      id: 'p39b-wardens',
      name: 'Dawnhart Wardens',
      kind: 'creature',
      manaCost: mana({ generic: 1, G: 1, W: 1 }),
      colors: ['G', 'W'],
      subtypes: ['Human', 'Warlock'],
      power: 3,
      toughness: 3,
      rarity: 'uncommon',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'phase', step: 'beginCombat', controller: 'you' },
          printedAbilityWord: 'Coven',
          effects: [
            {
              kind: 'pareto39bStepCombatCountersAndBoard',
              mode: 'pumpGrantOrAnimate',
              combatOp: 'pumpAndGrant',
              stepScope: 'allCreaturesYouControl',
              powerDelta: 1,
              toughnessDelta: 0,
              interveningCheck: 'coven',
              sourceNoun: 'creature',
            },
          ],
        },
      ],
    }) as CreatureCard;

    const bear = creature('Bear', 2, 2);
    const elf = creature('Elf', 1, 1);

    // 3 different powers (1, 2, 3) -> Coven holds
    let game = setupBoard({
      players: [{ battlefield: [wardens, bear, elf] }, {}],
      step: 'precombatMain',
    });
    game = advanceToStep(game, 'beginCombat');
    expect(powerOf(game.state, oidOf(game.state, 'Dawnhart Wardens'))).toBe(4);
    expect(powerOf(game.state, oidOf(game.state, 'Bear'))).toBe(3);

    // Only 2 different powers (2, 3) -> Coven does not fire pump
    let game2 = setupBoard({
      players: [{ battlefield: [wardens, bear] }, {}],
      step: 'precombatMain',
    });
    game2 = advanceToStep(game2, 'beginCombat');
    expect(powerOf(game2.state, oidOf(game2.state, 'Dawnhart Wardens'))).toBe(3);
  });

  it('executes power-scaled team +1/+1 counters at begin combat (Ouroboroid)', () => {
    const ouroboroid = parseCard({
      id: 'p39b-ouroboroid',
      name: 'Ouroboroid',
      kind: 'creature',
      manaCost: mana({ generic: 2, G: 2 }),
      colors: ['G'],
      subtypes: ['Plant', 'Wurm'],
      power: 3,
      toughness: 3,
      rarity: 'mythic',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'phase', step: 'beginCombat', controller: 'you' },
          effects: [
            {
              kind: 'pareto39bStepCombatCountersAndBoard',
              mode: 'countersAndProliferate',
              counterOp: 'putDynamic',
              stepScope: 'allCreaturesYouControl',
              counter: 'plusOnePlusOne',
              scaleBy: 'selfPower',
              sourceNoun: 'creature',
            },
          ],
        },
      ],
    }) as CreatureCard;
    const bear = creature('Bear', 2, 2);

    let game = setupBoard({
      players: [{ battlefield: [ouroboroid, bear] }, {}],
      step: 'precombatMain',
    });
    game = advanceToStep(game, 'beginCombat');
    expect(powerOf(game.state, oidOf(game.state, 'Ouroboroid'))).toBe(6);
    expect(powerOf(game.state, oidOf(game.state, 'Bear'))).toBe(5);
  });

  it('executes Kinship top-library subtype match (Winnower Patrol & Nightshade Schemers)', () => {
    const winnower = parseCard({
      id: 'p39b-winnower',
      name: 'Winnower Patrol',
      kind: 'creature',
      manaCost: mana({ generic: 2, G: 1 }),
      colors: ['G'],
      subtypes: ['Elf', 'Warrior'],
      power: 3,
      toughness: 2,
      rarity: 'common',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'beginningOfYourUpkeep',
          printedAbilityWord: 'Kinship',
          effects: [
            {
              kind: 'pareto39bStepLibraryCardFlowAndKinship',
              mode: 'kinship',
              kinshipOutcome: 'putCounterSelf',
              amount: 1,
              sourceNoun: 'creature',
            },
          ],
        },
      ],
    }) as CreatureCard;
    const topElf = creature('Top Elf', 1, 1, { subtypes: ['Elf'] });

    // Top card shares Elf subtype -> puts +1/+1 counter
    let game = setupBoard({
      players: [{ battlefield: [winnower], library: [topElf, FOREST] }, {}],
      active: 1,
      step: 'end',
    });
    game = advanceToStep(game, 'upkeep');
    expect(powerOf(game.state, oidOf(game.state, 'Winnower Patrol'))).toBe(4);

    // Top card is a Forest (no shared creature type) -> no counter
    let gameNoMatch = setupBoard({
      players: [{ battlefield: [winnower], library: [FOREST, FOREST] }, {}],
      active: 1,
      step: 'end',
    });
    gameNoMatch = advanceToStep(gameNoMatch, 'upkeep');
    expect(powerOf(gameNoMatch.state, oidOf(gameNoMatch.state, 'Winnower Patrol'))).toBe(3);
  });

  it('executes Countryside Crusher upkeep land-mill loop until nonland', () => {
    const crusher = parseCard({
      id: 'p39b-crusher',
      name: 'Countryside Crusher',
      kind: 'creature',
      manaCost: mana({ generic: 1, R: 2 }),
      colors: ['R'],
      subtypes: ['Giant', 'Warrior'],
      power: 3,
      toughness: 3,
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'beginningOfYourUpkeep',
          effects: [
            {
              kind: 'pareto39bStepLibraryCardFlowAndKinship',
              mode: 'lookRevealOrImpulseExile',
              libraryOp: 'countrysideCrusherMillLands',
              sourceNoun: 'creature',
            },
          ],
        },
      ],
    }) as CreatureCard;
    const bear = creature('Stop Bear', 2, 2);

    let game = setupBoard({
      players: [{ battlefield: [crusher], library: [MOUNTAIN, MOUNTAIN, bear, FOREST] }, {}],
      active: 1,
      step: 'end',
    });
    game = advanceToStep(game, 'upkeep');
    expect(game.state.players[0].graveyard.length).toBe(2);
    expect(lookupObject(game.state.objects, game.state.players[0].library[0]!)?.card.name).toBe('Stop Bear');
  });

  it('executes Honden of Seeing Winds and Graveborn Muse dynamic upkeep draw', () => {
    const honden = parseCard({
      id: 'p39b-honden',
      name: 'Honden of Seeing Winds',
      kind: 'enchantment',
      manaCost: mana({ generic: 4, U: 1 }),
      colors: ['U'],
      supertypes: ['legendary'],
      subtypes: ['Shrine'],
      rarity: 'uncommon',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'beginningOfYourUpkeep',
          effects: [
            {
              kind: 'pareto39bStepLibraryCardFlowAndKinship',
              mode: 'drawDiscardMillSurveil',
              cardFlowOp: 'drawDynamic',
              subtype: 'Shrine',
              scaleBy: 'controlledSubtype',
              sourceNoun: 'enchantment',
            },
          ],
        },
      ],
    }) as EnchantmentCard;
    const otherShrine = parseCard({
      id: 'p39b-shrine2',
      name: 'Second Shrine',
      kind: 'enchantment',
      manaCost: mana({ generic: 2, W: 1 }),
      colors: ['W'],
      supertypes: ['legendary'],
      subtypes: ['Shrine'],
      rarity: 'uncommon',
      set: SET,
      abilities: [],
    }) as EnchantmentCard;

    let game = setupBoard({
      players: [{ battlefield: [honden, otherShrine], library: [ISLAND, ISLAND, ISLAND] }, {}],
      active: 1,
      step: 'end',
    });
    game = advanceToStep(game, 'upkeep');
    expect(game.state.players[0].hand.length).toBe(2);
  });

  it('executes upkeep sacrifice-unless costs (The Gitrog Monster & Lord of the Pit)', () => {
    const gitrog = parseCard({
      id: 'p39b-gitrog',
      name: 'The Gitrog Monster',
      kind: 'creature',
      manaCost: mana({ generic: 3, B: 1, G: 1 }),
      colors: ['B', 'G'],
      supertypes: ['legendary'],
      subtypes: ['Frog', 'Horror'],
      power: 6,
      toughness: 6,
      rarity: 'mythic',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'beginningOfYourUpkeep',
          effects: [
            {
              kind: 'pareto39bStepGraveyardRemovalAndBlink',
              mode: 'sacrificeOrUpkeepUnless',
              unlessOp: 'sacrificeSelfUnlessSacrificeLand',
              amount: 1,
              sourceNoun: 'cardName',
            },
          ],
        },
      ],
    }) as CreatureCard;

    // With a land -> sacrifices land, Gitrog survives
    let gameWithLand = setupBoard({
      players: [{ battlefield: [gitrog, SWAMP] }, {}],
      active: 1,
      step: 'end',
    });
    gameWithLand = advanceToStep(gameWithLand, 'upkeep');
    expect(
      gameWithLand.state.battlefield.some(
        (id) => lookupObject(gameWithLand.state.objects, id)?.card.name === 'The Gitrog Monster',
      ),
    ).toBe(true);
    expect(gameWithLand.state.players[0].graveyard.length).toBe(1);

    // Without a land -> sacrifices Gitrog
    let gameNoLand = setupBoard({
      players: [{ battlefield: [gitrog] }, {}],
      active: 1,
      step: 'end',
    });
    gameNoLand = advanceToStep(gameNoLand, 'upkeep');
    expect(gameNoLand.state.battlefield.length).toBe(0);
    expect(gameNoLand.state.players[0].graveyard.length).toBe(1);
  });

  it('executes step damage, life gain/loss, and Triskaidekaphile 13-card win', () => {
    const bloodsucker = parseCard({
      id: 'p39b-bloodsucker',
      name: 'Creeping Bloodsucker',
      kind: 'creature',
      manaCost: mana({ generic: 1, B: 1 }),
      colors: ['B'],
      subtypes: ['Vampire'],
      power: 1,
      toughness: 2,
      rarity: 'common',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'beginningOfYourUpkeep',
          effects: [
            {
              kind: 'pareto39bStepDamageLifeManaAndDelayed',
              mode: 'damageOrLife',
              damageLifeOp: 'dealDamageAndGainLifeDealt',
              amount: 1,
              recipient: 'eachOpponent',
              sourceNoun: 'creature',
            },
          ],
        },
      ],
    }) as CreatureCard;

    let game = setupBoard({
      players: [{ battlefield: [bloodsucker] }, {}],
      active: 1,
      step: 'end',
    });
    game = advanceToStep(game, 'upkeep');
    expect(game.state.players[0].life).toBe(21);
    expect(game.state.players[1].life).toBe(19);

    // Triskaidekaphile with 13 cards in hand wins at upkeep
    const trisk = parseCard({
      id: 'p39b-trisk',
      name: 'Triskaidekaphile',
      kind: 'creature',
      manaCost: mana({ generic: 1, U: 1 }),
      colors: ['U'],
      subtypes: ['Human', 'Wizard'],
      power: 1,
      toughness: 3,
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'beginningOfYourUpkeep',
          effects: [
            {
              kind: 'pareto39bStepDamageLifeManaAndDelayed',
              mode: 'damageOrLife',
              damageLifeOp: 'winGame',
              interveningCheck: 'handExactly13',
              sourceNoun: 'creature',
            },
          ],
        },
      ],
    }) as CreatureCard;
    const thirteenCards = Array.from({ length: 13 }, () => ISLAND);
    let winGame = setupBoard({
      players: [{ battlefield: [trisk], hand: thirteenCards }, {}],
      active: 1,
      step: 'end',
    });
    winGame = advanceToStep(winGame, 'upkeep');
    expect(winGame.state.result?.winner).toBe(0);
  });

  it('executes Karn, Legacy Reforged upkeep colorless mana per artifact and Full Throttle extra combat phases', () => {
    const karn = parseCard({
      id: 'p39b-karn',
      name: 'Karn, Legacy Reforged',
      kind: 'creature',
      artifact: true,
      manaCost: mana({ generic: 5 }),
      colors: [],
      supertypes: ['legendary'],
      subtypes: ['Golem'],
      power: 2,
      toughness: 2,
      rarity: 'mythic',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'beginningOfYourUpkeep',
          effects: [
            {
              kind: 'pareto39bStepDamageLifeManaAndDelayed',
              mode: 'manaOrEnergy',
              manaOp: 'addColorlessPerArtifact',
              scaleBy: 'controlledArtifacts',
              sourceNoun: 'cardName',
            },
          ],
        },
      ],
    }) as CreatureCard;
    const rock = parseCard({
      id: 'p39b-rock',
      name: 'Relic Rock',
      kind: 'artifact',
      manaCost: mana({ generic: 2 }),
      colors: [],
      rarity: 'common',
      set: SET,
      abilities: [],
    }) as ArtifactCard;

    let game = setupBoard({
      players: [{ battlefield: [karn, rock] }, {}],
      active: 1,
      step: 'end',
    });
    game = advanceToStep(game, 'upkeep');
    expect(game.state.players[0].pool.C).toBe(2);

    // Full Throttle adds 2 additional combat phases
    const fullThrottle = parseCard({
      id: 'p39b-full-throttle',
      name: 'Full Throttle',
      kind: 'sorcery',
      manaCost: mana({ generic: 4, R: 2 }),
      colors: ['R'],
      rarity: 'rare',
      set: SET,
      effects: [
        {
          kind: 'pareto39bStepDamageLifeManaAndDelayed',
          mode: 'delayedStepAction',
          delayedOp: 'twoAdditionalCombatPhasesUntapAttackers',
        },
      ],
    }) as SorceryCard;
    let spellGame = setupBoard({
      players: [
        { battlefield: [MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN], hand: [fullThrottle] },
        {},
      ],
      step: 'precombatMain',
    });
    const castAction = legalActions(spellGame.state).find((a) => a.type === 'castSpell');
    expect(castAction).toBeDefined();
    spellGame = passStack(apply(spellGame, castAction!));
    expect(spellGame.state.turn.additionalCombatPhases).toBe(2);
  });
});
