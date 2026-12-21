/**
 * Native decision benchmark: reproducible tactical positions with zero-leak
 * player views and rules/continuation-based grading.
 *
 * Each position records its setup, deterministic prefix actions, acting seat,
 * legal choices, concealed `AgentObservation` (`observeState`), and a
 * continuation grader grounded in kernel rules (`validateAction` + `reduce`)
 * rather than any bot's own answer. Positions are split into `main` (covering
 * missed lethal, instant-speed interaction, sequencing, and wide boards) and
 * `confirmation` (held separate to check for overfitting).
 */
import { performance } from 'node:perf_hooks';
import { basicLand, parseCard, type Card, type CardInput, type Keyword } from '@mtg/dsl';
import {
  actionKey,
  agentDecision,
  agentView,
  observeState,
  pendingDecision,
  reduce,
  scenario,
  settleAgentAction,
  tableObjects,
  validateAction,
  type Action,
  type AgentObservation,
  type GameState,
  type PlayerAgent,
  type PlayerId,
  type ScenarioSpec,
} from '@mtg/kernel';
import { DEFAULT_GREEDY_CONFIG } from './config';
import { decideGreedy, greedyBot } from './greedy-bot';
import { decideStrong, STRONG_BOT_CONFIG, type StrongBotConfig, type StrongBotKnowledge } from './strong-bot';

export type DecisionBenchmarkCategory = 'combat-math' | 'instant-interaction' | 'sequencing' | 'wide-board';

export type DecisionBenchmarkSplit = 'main' | 'confirmation';

export interface DecisionGradeResult {
  readonly passed: boolean;
  readonly reason: string;
}

export interface DecisionBenchmarkDefinition {
  readonly id: string;
  readonly split: DecisionBenchmarkSplit;
  readonly category: DecisionBenchmarkCategory;
  readonly description: string;
  readonly sourceInspiration: string;
  readonly actingSeat: PlayerId;
  readonly expectedRule: string;
  readonly setup: ScenarioSpec;
  readonly buildPrefix: (initialState: GameState) => readonly Action[];
  readonly knowledge: StrongBotKnowledge;
  readonly grade: (state: GameState, action: Action, actingSeat: PlayerId) => DecisionGradeResult;
}

export interface MaterializedDecisionBenchmarkPosition {
  readonly id: string;
  readonly split: DecisionBenchmarkSplit;
  readonly category: DecisionBenchmarkCategory;
  readonly description: string;
  readonly sourceInspiration: string;
  readonly setup: ScenarioSpec;
  readonly choicePrefix: readonly Action[];
  readonly actingSeat: PlayerId;
  readonly knowledge: StrongBotKnowledge;
  readonly legalChoices: readonly Action[];
  readonly visibleState: AgentObservation;
  readonly expectedRule: string;
  /** Privileged state retained only for kernel continuation grading, never exposed to agents. */
  readonly privilegedState: GameState;
  readonly grade: (state: GameState, action: Action, actingSeat: PlayerId) => DecisionGradeResult;
}

export interface DecisionBenchmarkBotOutcome {
  readonly id: string;
  readonly split: DecisionBenchmarkSplit;
  readonly category: DecisionBenchmarkCategory;
  readonly decisionKind: string;
  readonly legalChoiceCount: number;
  readonly choiceComplete: boolean;
  readonly chosenActionKey: string;
  readonly legal: boolean;
  readonly passed: boolean;
  readonly reason: string;
  readonly elapsedMs: number;
}

export interface DecisionBenchmarkComparisonRow {
  readonly id: string;
  readonly split: DecisionBenchmarkSplit;
  readonly category: DecisionBenchmarkCategory;
  readonly greedy: DecisionBenchmarkBotOutcome;
  readonly strong: DecisionBenchmarkBotOutcome;
}

export interface DecisionBenchmarkReport {
  readonly rows: readonly DecisionBenchmarkComparisonRow[];
  readonly mainSummary: {
    readonly total: number;
    readonly greedyPassed: number;
    readonly strongPassed: number;
  };
  readonly confirmationSummary: {
    readonly total: number;
    readonly greedyPassed: number;
    readonly strongPassed: number;
  };
}

let cardSeq = 0;

function nextCollector(): number {
  cardSeq += 1;
  return cardSeq;
}

function makeCreature(
  name: string,
  power: number,
  toughness: number,
  keywords: readonly Keyword[] = [],
  manaCost: { generic?: number; W?: number; U?: number; B?: number; R?: number; G?: number } = { generic: 2 },
  colors: readonly ('W' | 'U' | 'B' | 'R' | 'G')[] = [],
  extra: Partial<Extract<CardInput, { kind: 'creature' }>> = {},
): Card {
  const col = nextCollector();
  return parseCard({
    kind: 'creature',
    id: `db-c-${String(col)}`,
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: col },
    manaCost,
    colors: [...colors],
    keywords: [...keywords],
    power,
    toughness,
    ...extra,
  });
}

function makeInstant(
  name: string,
  manaCost: { generic?: number; W?: number; U?: number; B?: number; R?: number; G?: number },
  colors: readonly ('W' | 'U' | 'B' | 'R' | 'G')[],
  effects: Extract<CardInput, { kind: 'instant' }>['effects'],
): Card {
  const col = nextCollector();
  return parseCard({
    kind: 'instant',
    id: `db-i-${String(col)}`,
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: col },
    manaCost,
    colors: [...colors],
    effects,
  });
}

function makeSorcery(
  name: string,
  manaCost: { generic?: number; W?: number; U?: number; B?: number; R?: number; G?: number },
  colors: readonly ('W' | 'U' | 'B' | 'R' | 'G')[],
  effects: Extract<CardInput, { kind: 'sorcery' }>['effects'],
): Card {
  const col = nextCollector();
  return parseCard({
    kind: 'sorcery',
    id: `db-s-${String(col)}`,
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: col },
    manaCost,
    colors: [...colors],
    effects,
  });
}

function makeEquipment(
  name: string,
  manaCost: { generic?: number },
  equipCost: { generic?: number },
  powerBonus: number,
  toughnessBonus: number,
): Card {
  const col = nextCollector();
  return parseCard({
    kind: 'artifact',
    id: `db-eq-${String(col)}`,
    name,
    rarity: 'uncommon',
    set: { code: 'TST', collectorNumber: col },
    subtypes: ['Equipment'],
    manaCost,
    colors: [],
    abilities: [
      {
        kind: 'activated',
        cost: { mana: equipCost },
        attach: { modifications: [{ kind: 'statBonus', power: powerBonus, toughness: toughnessBonus }] },
        effects: [],
      },
    ],
  });
}

const PLAINS = basicLand('Plains', 'TST', 801);
const ISLAND = basicLand('Island', 'TST', 802);
const MOUNTAIN = basicLand('Mountain', 'TST', 803);
const FOREST = basicLand('Forest', 'TST', 804);

function repeatCards(card: Card, count: number): readonly Card[] {
  return Array.from({ length: count }, () => card);
}

function playContinuation(
  state: GameState,
  action: Action,
  untilTurn: number,
  agents: readonly [PlayerAgent, PlayerAgent] = [greedyBot('cont-0'), greedyBot('cont-1')],
  maxSteps = 80,
): GameState {
  let current = reduce(state, action).state;
  for (
    let step = 0;
    step < maxSteps && current.result === null && current.turn.number <= untilTurn;
    step += 1
  ) {
    const decision = pendingDecision(current);
    if (decision === null) break;
    const at = current;
    const view = agentView(at, decision.player, decision, `cont:${String(step)}`, (candidate) =>
      settleAgentAction(at, candidate),
    );
    current = reduce(current, agents[decision.player].decide(view)).state;
  }
  return current;
}

function passPriorityPrefix(state: GameState, stopKind: string, maxSteps = 16): readonly Action[] {
  const actions: Action[] = [];
  let current = state;
  for (let step = 0; step < maxSteps; step += 1) {
    const decision = pendingDecision(current, 1);
    if (decision === null || decision.kind === stopKind) break;
    if (decision.kind !== 'priority') break;
    const pass: Action = { type: 'passPriority', player: decision.player };
    actions.push(pass);
    current = reduce(current, pass).state;
  }
  return actions;
}

function controllerAttackersPrefix(state: GameState, attackerSeat: PlayerId): readonly Action[] {
  const defenderSeat: PlayerId = attackerSeat === 0 ? 1 : 0;
  const attackers = tableObjects(state.objects)
    .filter(
      (obj) => obj.zone === 'battlefield' && obj.controller === attackerSeat && obj.card.kind === 'creature',
    )
    .map((obj) => ({ oid: obj.oid, defender: defenderSeat }));
  const declare: Action = { type: 'declareAttackers', player: attackerSeat, attackers };
  const afterDeclare = reduce(state, declare).state;
  return [declare, ...passPriorityPrefix(afterDeclare, 'declareBlockers')];
}

function hasBattlefieldCard(state: GameState, controller: PlayerId, name: string): boolean {
  return tableObjects(state.objects).some(
    (obj) => obj.zone === 'battlefield' && obj.controller === controller && obj.card.name === name,
  );
}

function createBenchmarkDefinitions(): readonly DecisionBenchmarkDefinition[] {
  const giantGrowth = makeInstant(
    'Giant Growth',
    { G: 1 },
    ['G'],
    [{ kind: 'pumpUntilEndOfTurn', power: 3, toughness: 3, target: { kind: 'targetCreature' } }],
  );
  const bolt = makeInstant(
    'Lightning Bolt',
    { R: 1 },
    ['R'],
    [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
  );
  const cancel = makeInstant('Cancel', { generic: 1, U: 2 }, ['U'], [{ kind: 'counterSpell' }]);
  const mightySorcery = makeSorcery(
    'Mighty Leap Sorcery',
    { generic: 1, W: 1 },
    ['W'],
    [{ kind: 'pumpUntilEndOfTurn', power: 2, toughness: 2, target: { kind: 'targetCreature' } }],
  );
  const shortSword = makeEquipment('Short Sword', { generic: 1 }, { generic: 2 }, 2, 2);

  const bear = makeCreature('Bear', 2, 2, [], { generic: 1, G: 1 }, ['G']);
  const whiteBear = makeCreature('White Bear', 2, 2, [], { generic: 1, W: 1 }, ['W']);
  const bearAlpha = makeCreature('Bear Alpha', 2, 2, [], { generic: 1, G: 1 }, ['G']);
  const bearBeta = makeCreature('Bear Beta', 2, 2, [], { generic: 1, G: 1 }, ['G']);
  const hillGiant = makeCreature('Hill Giant', 3, 3, [], { generic: 3, R: 1 }, ['R']);
  const ogre = makeCreature('Ogre', 4, 4, [], { generic: 3, R: 1 }, ['R']);
  const squire = makeCreature('Squire', 2, 2, [], { generic: 1, W: 1 }, ['W']);
  const sphinx = makeCreature('Air Sphinx', 5, 5, ['flying'], { generic: 4, U: 1 }, ['U']);
  const falcon = makeCreature('Falcon', 2, 2, ['flying'], { generic: 1, W: 1 }, ['W']);
  const centaur = makeCreature('Centaur', 3, 3, [], { generic: 2, G: 1 }, ['G']);
  const brute = makeCreature('Brute', 3, 3, [], { generic: 2, R: 1 }, ['R']);
  const trampler = makeCreature('Trampler', 4, 4, ['trample'], { generic: 3, G: 1 }, ['G']);
  const chump = makeCreature('Chump', 1, 1, [], { generic: 1 }, []);
  const seaAmbush = makeCreature('Sea Ambush', 3, 3, [], { generic: 1, U: 1 }, ['U'], {
    keywordAbilities: [{ kind: 'flash' }],
  });
  const goblinGuide = makeCreature('Goblin Guide', 2, 2, ['haste'], { R: 1 }, ['R']);

  const greenDeck = [...repeatCards(FOREST, 20), ...repeatCards(bear, 10), ...repeatCards(giantGrowth, 10)];
  const redDeck = [...repeatCards(MOUNTAIN, 20), ...repeatCards(hillGiant, 10), ...repeatCards(bolt, 10)];
  const blueDeck = [...repeatCards(ISLAND, 20), ...repeatCards(cancel, 10), ...repeatCards(sphinx, 10)];
  const whiteEquipDeck = [
    ...repeatCards(PLAINS, 20),
    ...repeatCards(falcon, 10),
    ...repeatCards(shortSword, 10),
  ];
  const whiteSorceryDeck = [
    ...repeatCards(PLAINS, 20),
    ...repeatCards(falcon, 10),
    ...repeatCards(mightySorcery, 10),
  ];
  const wideBurnDeck = [
    ...repeatCards(MOUNTAIN, 16),
    ...repeatCards(bear, 14),
    ...repeatCards(bolt, 5),
    ...repeatCards(giantGrowth, 5),
  ];
  const flashDeck = [...repeatCards(ISLAND, 20), ...repeatCards(seaAmbush, 20)];
  const hasteDeck = [...repeatCards(MOUNTAIN, 20), ...repeatCards(goblinGuide, 20)];

  return [
    {
      id: 'combat-pump-lethal',
      split: 'main',
      category: 'combat-math',
      description:
        'Attack with both 2/2s into a lone 3/3 at 5 opponent life holding Giant Growth for lethal.',
      sourceInspiration: 'packages/sim/test/tactical-combat.test.ts + bot-attack.test.ts',
      actingSeat: 0,
      expectedRule:
        'Declaring attackers that guarantee lethal on turn 5 even under optimal chump blocking and pump resolution.',
      setup: {
        seed: 'db/combat-pump-lethal',
        active: 0,
        turn: 5,
        step: 'declareAttackers',
        life: [20, 5],
        battlefield: [
          { card: FOREST, controller: 0 },
          { card: bearAlpha, controller: 0 },
          { card: bearBeta, controller: 0 },
          { card: hillGiant, controller: 1 },
        ],
        hands: [[giantGrowth], []],
        libraries: [greenDeck.slice(0, 20), greenDeck.slice(0, 20)],
      },
      buildPrefix: () => [],
      knowledge: { ownDeck: greenDeck, opponentPool: greenDeck },
      grade: (state, action, seat) => {
        if (action.type !== 'declareAttackers' || action.attackers.length < 2) {
          return {
            passed: false,
            reason: `expected >=2 attackers to force lethal past one blocker, got ${String(action.type === 'declareAttackers' ? action.attackers.length : action.type)}`,
          };
        }
        // Check continuation under greedy defense (and verify at least 1 unblocked + Giant Growth reaches <= 0).
        const after = playContinuation(state, action, 5);
        const passed = after.result?.winner === seat;
        return {
          passed,
          reason: passed
            ? 'both attackers force lethal through pump resolution on turn 5'
            : `opponent survived turn 5 at life ${String(after.players[1].life)}`,
        };
      },
    },
    {
      id: 'combat-survival-chump',
      split: 'main',
      category: 'combat-math',
      description: 'At 4 life with one 2/2 blocker against a 4/4 and 2/2 attack, chump the 4/4 to survive.',
      sourceInspiration: 'packages/sim/test/bot-block.test.ts',
      actingSeat: 0,
      expectedRule: 'Blocking declaration must keep defending seat alive after combat damage on turn 5.',
      setup: {
        seed: 'db/combat-survival-chump',
        active: 1,
        turn: 5,
        step: 'declareAttackers',
        life: [4, 20],
        battlefield: [
          { card: ogre, controller: 1 },
          { card: bear, controller: 1 },
          { card: squire, controller: 0 },
        ],
        hands: [[], []],
        libraries: [greenDeck.slice(0, 20), greenDeck.slice(0, 20)],
      },
      buildPrefix: (initial) => controllerAttackersPrefix(initial, 1),
      knowledge: { ownDeck: greenDeck, opponentPool: greenDeck },
      grade: (state, action, seat) => {
        const after = playContinuation(state, action, 5);
        const survived = after.result === null && after.players[seat].life > 0;
        return {
          passed: survived,
          reason: survived
            ? `survived combat at ${String(after.players[seat].life)} life`
            : `lost combat (${after.result?.reason ?? 'dead'} at life ${String(after.players[seat].life)})`,
        };
      },
    },
    {
      id: 'combat-ambush-block-with-pump',
      split: 'main',
      category: 'combat-math',
      description:
        'Block attacking 4/4 with 2/2 while holding Giant Growth and untapped Forest to ambush it.',
      sourceInspiration: 'packages/sim/test/tactical-combat.test.ts + bot-block.test.ts',
      actingSeat: 0,
      expectedRule:
        'Blocking the 4/4 allows Giant Growth in combat to destroy the 4/4 while preserving life.',
      setup: {
        seed: 'db/combat-ambush-block-with-pump',
        active: 1,
        turn: 5,
        step: 'declareAttackers',
        life: [10, 10],
        battlefield: [
          { card: FOREST, controller: 0 },
          { card: bear, controller: 0 },
          { card: ogre, controller: 1 },
        ],
        hands: [[giantGrowth], []],
        libraries: [greenDeck.slice(0, 20), greenDeck.slice(0, 20)],
      },
      buildPrefix: (initial) => controllerAttackersPrefix(initial, 1),
      knowledge: { ownDeck: greenDeck, opponentPool: greenDeck },
      grade: (state, action, seat) => {
        const after = playContinuation(state, action, 5);
        const ogreDead = !hasBattlefieldCard(after, 1, 'Ogre');
        const keptLife = after.players[seat].life === 10;
        const passed = ogreDead && keptLife;
        return {
          passed,
          reason: passed
            ? 'blocked and ambushed the 4/4 with pump while staying at 10 life'
            : `failed ambush (ogreDead=${String(ogreDead)}, life=${String(after.players[seat].life)})`,
        };
      },
    },
    {
      id: 'instant-counter-lethal-flier',
      split: 'main',
      category: 'instant-interaction',
      description: 'Counter opponent 5/5 flying cast at 4 life instead of letting it resolve.',
      sourceInspiration: 'packages/sim/test/strong-bot.test.ts + counterspell policy',
      actingSeat: 0,
      expectedRule: 'Casting Cancel targeting the 5/5 flier prevents it from entering the battlefield.',
      setup: {
        seed: 'db/instant-counter-lethal-flier',
        active: 1,
        turn: 6,
        step: 'precombatMain',
        life: [4, 20],
        battlefield: [
          { card: ISLAND, controller: 0 },
          { card: ISLAND, controller: 0 },
          { card: ISLAND, controller: 0 },
          ...repeatCards(ISLAND, 5).map((card) => ({ card, controller: 1 as const })),
        ],
        hands: [[cancel], [sphinx]],
        libraries: [blueDeck.slice(0, 20), blueDeck.slice(0, 20)],
      },
      buildPrefix: (initial) => {
        const sphinxObj = tableObjects(initial.objects).find(
          (obj) => obj.zone === 'hand' && obj.controller === 1,
        );
        if (sphinxObj === undefined) throw new Error('missing Air Sphinx in hand');
        const cast: Action = { type: 'castSpell', player: 1, oid: sphinxObj.oid, targets: [] };
        const pass: Action = { type: 'passPriority', player: 1 };
        return [cast, pass];
      },
      knowledge: { ownDeck: blueDeck, opponentPool: blueDeck },
      grade: (state, action) => {
        const after = playContinuation(state, action, 6);
        const sphinxBlocked = !hasBattlefieldCard(after, 1, 'Air Sphinx');
        return {
          passed: sphinxBlocked,
          reason: sphinxBlocked
            ? 'countered Air Sphinx off the stack'
            : 'allowed Air Sphinx to resolve onto the battlefield',
        };
      },
    },
    {
      id: 'instant-removal-lethal-attacker',
      split: 'main',
      category: 'instant-interaction',
      description: 'Cast Lightning Bolt on attacking 3/3 at 3 life before blockers to survive combat.',
      sourceInspiration: 'packages/sim/test/strong-bot.test.ts',
      actingSeat: 0,
      expectedRule: 'Removing the attacking 3/3 at instant speed prevents lethal combat damage.',
      setup: {
        seed: 'db/instant-removal-lethal-attacker',
        active: 1,
        turn: 4,
        step: 'declareAttackers',
        life: [3, 20],
        battlefield: [
          { card: MOUNTAIN, controller: 0 },
          { card: hillGiant, controller: 1 },
        ],
        hands: [[bolt], []],
        libraries: [redDeck.slice(0, 20), redDeck.slice(0, 20)],
      },
      buildPrefix: (initial) => {
        const attacker = tableObjects(initial.objects).find(
          (obj) => obj.zone === 'battlefield' && obj.controller === 1 && obj.card.name === 'Hill Giant',
        );
        if (attacker === undefined) throw new Error('missing Hill Giant');
        return [
          { type: 'declareAttackers', player: 1, attackers: [{ oid: attacker.oid, defender: 0 }] },
          { type: 'passPriority', player: 1 },
        ];
      },
      knowledge: { ownDeck: redDeck, opponentPool: redDeck },
      grade: (state, action, seat) => {
        const after = playContinuation(state, action, 4);
        const survived = after.result === null && after.players[seat].life === 3;
        return {
          passed: survived,
          reason: survived
            ? 'destroyed attacking 3/3 and survived at 3 life'
            : `failed to stop lethal attack (life=${String(after.players[seat].life)}, result=${String(after.result?.reason ?? 'none')})`,
        };
      },
    },
    {
      id: 'seq-equip-over-creature-lethal',
      split: 'main',
      category: 'sequencing',
      description:
        'Equip Short Sword (+2/+2) onto 2/2 flyer instead of casting a 2/2 creature to win this turn.',
      sourceInspiration: 'packages/sim/test/bot-equip.test.ts',
      actingSeat: 0,
      expectedRule: 'Sequencing equip onto the flyer before combat yields 4 flying lethal damage on turn 5.',
      setup: {
        seed: 'db/seq-equip-over-creature-lethal',
        active: 0,
        turn: 5,
        step: 'precombatMain',
        life: [20, 4],
        battlefield: [
          { card: PLAINS, controller: 0 },
          { card: PLAINS, controller: 0 },
          { card: shortSword, controller: 0 },
          { card: falcon, controller: 0 },
          { card: ogre, controller: 1 },
        ],
        hands: [[whiteBear], []],
        libraries: [whiteEquipDeck.slice(0, 20), whiteEquipDeck.slice(0, 20)],
      },
      buildPrefix: () => [],
      knowledge: { ownDeck: whiteEquipDeck, opponentPool: whiteEquipDeck },
      grade: (state, action, seat) => {
        const after = playContinuation(state, action, 5);
        const passed = after.result?.winner === seat;
        return {
          passed,
          reason: passed
            ? 'equipped Falcon and won on turn 5'
            : `missed turn-5 lethal (opp life=${String(after.players[1].life)})`,
        };
      },
    },
    {
      id: 'seq-sorcery-pump-over-creature-lethal',
      split: 'main',
      category: 'sequencing',
      description:
        'Cast sorcery +2/+2 pump on 2/2 flyer precombat instead of tapping out for a 2/2 creature.',
      sourceInspiration: 'packages/sim/test/bot-attack.test.ts',
      actingSeat: 0,
      expectedRule: 'Casting the sorcery pump precombat raises flying power to 4 for lethal on turn 5.',
      setup: {
        seed: 'db/seq-sorcery-pump-over-creature-lethal',
        active: 0,
        turn: 5,
        step: 'precombatMain',
        life: [20, 4],
        battlefield: [
          { card: PLAINS, controller: 0 },
          { card: PLAINS, controller: 0 },
          { card: falcon, controller: 0 },
          { card: hillGiant, controller: 1 },
        ],
        hands: [[mightySorcery, bear], []],
        libraries: [whiteSorceryDeck.slice(0, 20), whiteSorceryDeck.slice(0, 20)],
      },
      buildPrefix: () => [],
      knowledge: { ownDeck: whiteSorceryDeck, opponentPool: whiteSorceryDeck },
      grade: (state, action, seat) => {
        const after = playContinuation(state, action, 5);
        const passed = after.result?.winner === seat;
        return {
          passed,
          reason: passed
            ? 'cast sorcery pump precombat and won on turn 5'
            : `missed turn-5 lethal (opp life=${String(after.players[1].life)})`,
        };
      },
    },
    {
      id: 'wide-priority-lethal-burn',
      split: 'main',
      category: 'wide-board',
      description:
        'On a 16-creature wide board (40+ options), fire Lightning Bolt at opponent at 3 life for immediate lethal.',
      sourceInspiration: 'wide-board priority target-explosion profiler probe',
      actingSeat: 0,
      expectedRule: 'Casting Lightning Bolt targeting seat 1 ends the game immediately on stack resolution.',
      setup: {
        seed: 'db/wide-priority-lethal-burn',
        active: 0,
        turn: 10,
        step: 'precombatMain',
        life: [20, 3],
        battlefield: [
          { card: MOUNTAIN, controller: 0 },
          { card: MOUNTAIN, controller: 0 },
          { card: FOREST, controller: 0 },
          { card: FOREST, controller: 0 },
          ...Array.from({ length: 8 }, () => ({ card: bear, controller: 0 as const })),
          ...Array.from({ length: 8 }, () => ({ card: centaur, controller: 1 as const })),
        ],
        hands: [[bolt, giantGrowth, bear], []],
        libraries: [wideBurnDeck.slice(0, 20), wideBurnDeck.slice(0, 20)],
      },
      buildPrefix: () => [],
      knowledge: { ownDeck: wideBurnDeck, opponentPool: wideBurnDeck },
      grade: (state, action, seat) => {
        const after = playContinuation(state, action, 10);
        const passed =
          action.type === 'castSpell' &&
          action.targets.some((t) => t?.kind === 'player' && t.player === 1) &&
          after.result?.winner === seat;
        return {
          passed,
          reason: passed
            ? 'cast Lightning Bolt at opponent for immediate lethal'
            : `did not take immediate player burn lethal (action=${action.type}, oppLife=${String(after.players[1].life)})`,
        };
      },
    },
    {
      id: 'wide-survival-spread-block',
      split: 'main',
      category: 'wide-board',
      description:
        'Facing 6x 3/3 attackers at 4 life with 5x 2/2 blockers, spread 5 blocks to survive at 1 life.',
      sourceInspiration: 'packages/sim/test/bot-block.test.ts (wide chump spread)',
      actingSeat: 0,
      expectedRule:
        'Blocking at least 5 distinct 3/3 attackers keeps damage <= 3 so defender survives combat on turn 10.',
      setup: {
        seed: 'db/wide-survival-spread-block',
        active: 1,
        turn: 10,
        step: 'declareAttackers',
        life: [4, 20],
        battlefield: [
          ...Array.from({ length: 6 }, () => ({ card: brute, controller: 1 as const })),
          ...Array.from({ length: 5 }, () => ({ card: bear, controller: 0 as const })),
        ],
        hands: [[], []],
        libraries: [greenDeck.slice(0, 20), greenDeck.slice(0, 20)],
      },
      buildPrefix: (initial) => controllerAttackersPrefix(initial, 1),
      knowledge: { ownDeck: greenDeck, opponentPool: greenDeck },
      grade: (state, action, seat) => {
        const after = playContinuation(state, action, 10);
        const survived = after.result === null && after.players[seat].life > 0;
        return {
          passed: survived,
          reason: survived
            ? `spread blockers to survive at ${String(after.players[seat].life)} life`
            : `died in combat (${after.result?.reason ?? 'dead'} at life ${String(after.players[seat].life)})`,
        };
      },
    },
    // Untouched confirmation positions (kept separate from main tuning positions)
    {
      id: 'confirm-trample-lethal',
      split: 'confirmation',
      category: 'combat-math',
      description: 'Attack with 4/4 Trample and 2/2 into a lone 1/1 blocker at 4 opponent life for lethal.',
      sourceInspiration: 'packages/sim/test/tactical-combat.test.ts',
      actingSeat: 0,
      expectedRule:
        'Attacking with both creatures guarantees at least 4 lethal damage past any single chump block.',
      setup: {
        seed: 'db/confirm-trample-lethal',
        active: 0,
        turn: 6,
        step: 'declareAttackers',
        life: [20, 4],
        battlefield: [
          { card: trampler, controller: 0 },
          { card: bear, controller: 0 },
          { card: chump, controller: 1 },
        ],
        hands: [[], []],
        libraries: [greenDeck.slice(0, 20), greenDeck.slice(0, 20)],
      },
      buildPrefix: () => [],
      knowledge: { ownDeck: greenDeck, opponentPool: greenDeck },
      grade: (state, action, seat) => {
        const after = playContinuation(state, action, 6);
        const passed = after.result?.winner === seat;
        return {
          passed,
          reason: passed
            ? 'trample lethal attack won on turn 6'
            : `opponent survived at life ${String(after.players[1].life)}`,
        };
      },
    },
    {
      id: 'confirm-flash-ambush',
      split: 'confirmation',
      category: 'instant-interaction',
      description:
        'Cast 3/3 flash creature during opponent declare-attackers priority to ambush an attacking 2/2.',
      sourceInspiration: 'packages/sim/test/m13-flash.test.ts',
      actingSeat: 0,
      expectedRule: 'Casting the flash 3/3 before blockers allows blocking and destroying the 2/2 attacker.',
      setup: {
        seed: 'db/confirm-flash-ambush',
        active: 1,
        turn: 4,
        step: 'declareAttackers',
        life: [10, 10],
        battlefield: [
          { card: ISLAND, controller: 0 },
          { card: ISLAND, controller: 0 },
          { card: bear, controller: 1 },
        ],
        hands: [[seaAmbush], []],
        libraries: [flashDeck.slice(0, 20), flashDeck.slice(0, 20)],
      },
      buildPrefix: (initial) => {
        const attacker = tableObjects(initial.objects).find(
          (obj) => obj.zone === 'battlefield' && obj.controller === 1 && obj.card.name === 'Bear',
        );
        if (attacker === undefined) throw new Error('missing attacking Bear');
        return [
          { type: 'declareAttackers', player: 1, attackers: [{ oid: attacker.oid, defender: 0 }] },
          { type: 'passPriority', player: 1 },
        ];
      },
      knowledge: { ownDeck: flashDeck, opponentPool: flashDeck },
      grade: (state, action) => {
        const after = playContinuation(state, action, 4);
        const ambushed = !hasBattlefieldCard(after, 1, 'Bear') && hasBattlefieldCard(after, 0, 'Sea Ambush');
        return {
          passed: ambushed,
          reason: ambushed
            ? 'flashed 3/3 and ambushed the attacking 2/2'
            : 'failed to ambush the attacking 2/2',
        };
      },
    },
    {
      id: 'confirm-haste-precombat-lethal',
      split: 'confirmation',
      category: 'sequencing',
      description:
        'Cast 2/2 haste creature in precombat main at 2 opponent life for immediate lethal attack.',
      sourceInspiration: 'packages/sim/test/strong-bot.test.ts',
      actingSeat: 0,
      expectedRule: 'Casting the haste creature precombat enables an immediate turn-2 lethal attack.',
      setup: {
        seed: 'db/confirm-haste-precombat-lethal',
        active: 0,
        turn: 2,
        step: 'precombatMain',
        life: [20, 2],
        battlefield: [{ card: MOUNTAIN, controller: 0 }],
        hands: [[goblinGuide], []],
        libraries: [hasteDeck.slice(0, 20), hasteDeck.slice(0, 20)],
      },
      buildPrefix: () => [],
      knowledge: { ownDeck: hasteDeck, opponentPool: hasteDeck },
      grade: (state, action, seat) => {
        const after = playContinuation(state, action, 2);
        const passed = after.result?.winner === seat;
        return {
          passed,
          reason: passed
            ? 'cast haste creature precombat and won on turn 2'
            : `missed turn-2 lethal (opp life=${String(after.players[1].life)})`,
        };
      },
    },
  ];
}

export const DECISION_BENCHMARK_DEFINITIONS: readonly DecisionBenchmarkDefinition[] =
  createBenchmarkDefinitions();

export function materializeDecisionBenchmarkPosition(
  definition: DecisionBenchmarkDefinition,
): MaterializedDecisionBenchmarkPosition {
  let state = scenario(definition.setup).state;
  const choicePrefix = definition.buildPrefix(state);
  for (const prefixAction of choicePrefix) {
    const refusal = validateAction(state, prefixAction);
    if (refusal !== null) {
      throw new Error(`decision benchmark ${definition.id} illegal prefix action: ${refusal}`);
    }
    state = reduce(state, prefixAction).state;
  }
  const decision = pendingDecision(state);
  if (decision === null) {
    throw new Error(`decision benchmark ${definition.id} reached terminal state without decision`);
  }
  if (decision.player !== definition.actingSeat) {
    throw new Error(
      `decision benchmark ${definition.id} expected seat ${String(definition.actingSeat)}, got ${String(decision.player)}`,
    );
  }
  const offered = agentDecision(decision);
  const visibleState = observeState(state, definition.actingSeat, `bench:${definition.id}`);
  return {
    id: definition.id,
    split: definition.split,
    category: definition.category,
    description: definition.description,
    sourceInspiration: definition.sourceInspiration,
    setup: definition.setup,
    choicePrefix,
    actingSeat: definition.actingSeat,
    knowledge: definition.knowledge,
    legalChoices: offered.options,
    visibleState,
    expectedRule: definition.expectedRule,
    privilegedState: state,
    grade: definition.grade,
  };
}

export function materializeDecisionBenchmark(): readonly MaterializedDecisionBenchmarkPosition[] {
  return DECISION_BENCHMARK_DEFINITIONS.map(materializeDecisionBenchmarkPosition);
}

function evaluateBotOnPosition(
  position: MaterializedDecisionBenchmarkPosition,
  choose: (view: ReturnType<typeof agentView>) => Action,
): DecisionBenchmarkBotOutcome {
  const decision = pendingDecision(position.privilegedState)!;
  const view = agentView(
    position.privilegedState,
    position.actingSeat,
    decision,
    `bench:${position.id}`,
    (candidate) => settleAgentAction(position.privilegedState, candidate),
  );
  const started = performance.now();
  const action = choose(view);
  const elapsedMs = performance.now() - started;
  const legal = validateAction(position.privilegedState, action) === null;
  const graded = legal
    ? position.grade(position.privilegedState, action, position.actingSeat)
    : { passed: false, reason: 'illegal action' };
  return {
    id: position.id,
    split: position.split,
    category: position.category,
    decisionKind: decision.kind,
    legalChoiceCount: position.legalChoices.length,
    choiceComplete: decision.complete,
    chosenActionKey: actionKey(action),
    legal,
    passed: graded.passed,
    reason: graded.reason,
    elapsedMs,
  };
}

function summarizeSplit(rows: readonly DecisionBenchmarkComparisonRow[], split: DecisionBenchmarkSplit) {
  const matching = rows.filter((row) => row.split === split);
  return {
    total: matching.length,
    greedyPassed: matching.filter((row) => row.greedy.passed).length,
    strongPassed: matching.filter((row) => row.strong.passed).length,
  };
}

export function runDecisionBenchmark(
  strongConfig: StrongBotConfig = STRONG_BOT_CONFIG,
  positions: readonly MaterializedDecisionBenchmarkPosition[] = materializeDecisionBenchmark(),
): DecisionBenchmarkReport {
  const rows: DecisionBenchmarkComparisonRow[] = positions.map((position) => ({
    id: position.id,
    split: position.split,
    category: position.category,
    greedy: evaluateBotOnPosition(position, (view) => decideGreedy(view, DEFAULT_GREEDY_CONFIG)),
    strong: evaluateBotOnPosition(position, (view) => decideStrong(view, position.knowledge, strongConfig)),
  }));
  return {
    rows,
    mainSummary: summarizeSplit(rows, 'main'),
    confirmationSummary: summarizeSplit(rows, 'confirmation'),
  };
}
