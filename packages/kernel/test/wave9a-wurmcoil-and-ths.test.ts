import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText } from '@mtg/dsl';
import {
  counterCount,
  effectiveActivationManaCost,
  effectiveManaCost,
  hasCardType,
  hasKeyword,
  legalActions,
  lookupObject,
  pendingDecision,
  powerOf,
  reduce,
  scenario,
  toughnessOf,
  validateAction,
  type Action,
  type GameState,
} from '@mtg/kernel';
import { creature, FOREST, lands, MOUNTAIN, PLAINS, SWAMP } from './cards';
import { handOidOf, oidOf } from './helpers';

function step(state: GameState, action: Action): GameState {
  return reduce(state, action).state;
}

function passBoth(state: GameState): GameState {
  let current = state;
  const topOid = current.stack.at(-1)?.oid;
  for (let i = 0; i < 6; i += 1) {
    const decision = pendingDecision(current);
    if (decision?.kind !== 'priority') break;
    current = step(current, { type: 'passPriority', player: decision.player });
    if (topOid !== undefined && current.stack.at(-1)?.oid !== topOid) break;
  }
  return current;
}

function advanceToStep(
  state: GameState,
  targetStep: GameState['turn']['step'],
  targetTurn?: number,
): GameState {
  let current = state;
  for (let i = 0; i < 80; i += 1) {
    if (
      current.turn.step === targetStep &&
      (targetTurn === undefined || current.turn.number === targetTurn)
    ) {
      return current;
    }
    const decision = pendingDecision(current);
    if (decision === null) break;
    if (decision.kind === 'priority') {
      current = step(current, { type: 'passPriority', player: decision.player });
    } else if (decision.kind === 'declareAttackers') {
      current = step(current, { type: 'declareAttackers', player: decision.player, attackers: [] });
    } else if (decision.kind === 'declareBlockers') {
      current = step(current, { type: 'declareBlockers', player: decision.player, blocks: [] });
    } else {
      throw new Error(`Unexpected decision while advancing: ${decision.kind}`);
    }
  }
  throw new Error(`Failed to reach step ${targetStep}`);
}

const WURMCOIL_ENGINE = parseCard({
  kind: 'creature',
  id: 'wave9a-wurmcoil-engine',
  name: 'Wurmcoil Engine',
  rarity: 'mythic',
  set: { code: 'SOM', collectorNumber: 223 },
  manaCost: { generic: 6 },
  colors: [],
  artifact: true,
  subtypes: ['Phyrexian', 'Wurm'],
  power: 6,
  toughness: 6,
  keywords: ['deathtouch', 'lifelink'],
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfDies',
      printedSourceReference: 'thisCreature',
      effects: [
        {
          kind: 'createToken',
          count: 1,
          token: {
            name: 'Phyrexian Wurm',
            subtypes: ['Phyrexian', 'Wurm'],
            power: 3,
            toughness: 3,
            colors: [],
            keywords: ['deathtouch'],
            artifact: true,
          },
        },
        {
          kind: 'createToken',
          count: 1,
          printedJoinedWithPrevious: true,
          token: {
            name: 'Phyrexian Wurm',
            subtypes: ['Phyrexian', 'Wurm'],
            power: 3,
            toughness: 3,
            colors: [],
            keywords: ['lifelink'],
            artifact: true,
          },
        },
      ],
    },
  ],
} as never);

const TROSTANIS_SUMMONER = parseCard({
  kind: 'creature',
  id: 'wave9a-trostanis-summoner',
  name: "Trostani's Summoner",
  rarity: 'uncommon',
  set: { code: 'DGM', collectorNumber: 110 },
  manaCost: { generic: 5, G: 1, W: 1 },
  colors: ['G', 'W'],
  subtypes: ['Elf', 'Shaman'],
  power: 1,
  toughness: 1,
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      printedSourceReference: 'thisCreature',
      effects: [
        {
          kind: 'createToken',
          count: 1,
          token: {
            name: 'Knight',
            subtypes: ['Knight'],
            power: 2,
            toughness: 2,
            colors: ['W'],
            keywords: ['vigilance'],
          },
        },
        {
          kind: 'createToken',
          count: 1,
          printedJoinedWithPrevious: true,
          token: {
            name: 'Centaur',
            subtypes: ['Centaur'],
            power: 3,
            toughness: 3,
            colors: ['G'],
            keywords: [],
          },
        },
        {
          kind: 'createToken',
          count: 1,
          printedJoinedWithPrevious: true,
          token: {
            name: 'Rhino',
            subtypes: ['Rhino'],
            power: 4,
            toughness: 4,
            colors: ['G'],
            keywords: ['trample'],
          },
        },
      ],
    },
  ],
} as never);

const ORZHOV_CHARM = parseCard({
  kind: 'instant',
  id: 'wave9a-orzhov-charm',
  name: 'Orzhov Charm',
  rarity: 'uncommon',
  set: { code: 'DGM', collectorNumber: 94 },
  manaCost: { W: 1, B: 1 },
  colors: ['W', 'B'],
  effects: [],
  modes: [
    {
      effects: [
        {
          kind: 'returnToHand',
          target: { kind: 'targetCreatureYouControl' },
          includeControlledAttachedAuras: true,
        },
      ],
    },
    {
      effects: [
        { kind: 'destroyPermanent', target: { kind: 'targetCreature' } },
        { kind: 'loseLife', target: { kind: 'noTarget' }, amount: { kind: 'thatCreatureToughness' } },
      ],
    },
    {
      effects: [
        {
          kind: 'returnFromGraveyard',
          target: {
            kind: 'targetCardInYourGraveyard',
            filter: { cardTypes: ['creature'], maxManaValue: 1 },
          },
        },
      ],
    },
  ],
} as never);

const LOATHSOME_CATOBLEPAS = parseCard({
  kind: 'creature',
  id: 'wave9a-loathsome-catoblepas',
  name: 'Loathsome Catoblepas',
  rarity: 'common',
  set: { code: 'THS', collectorNumber: 95 },
  manaCost: { generic: 5, B: 1 },
  colors: ['B'],
  subtypes: ['Beast'],
  power: 3,
  toughness: 3,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 2, G: 1 }, tapSelf: false, sacrificeSelf: false },
      effects: [{ kind: 'mustBeBlockedThisTurnIfAble', target: { kind: 'selfCreature' } }],
    },
    {
      kind: 'triggered',
      condition: 'selfDies',
      printedSourceReference: 'thisCreature',
      effects: [
        {
          kind: 'pumpUntilEndOfTurn',
          power: -3,
          toughness: -3,
          target: { kind: 'targetCreatureYouDontControl' },
        },
      ],
    },
  ],
} as never);

const NEMESIS_OF_MORTALS = parseCard({
  kind: 'creature',
  id: 'wave9a-nemesis-of-mortals',
  name: 'Nemesis of Mortals',
  rarity: 'uncommon',
  set: { code: 'THS', collectorNumber: 163 },
  manaCost: { generic: 4, G: 2 },
  colors: ['G'],
  subtypes: ['Snake'],
  power: 5,
  toughness: 5,
  selfCostReduction: {
    amount: 1,
    forEach: {
      kind: 'filteredCount',
      zone: 'graveyard',
      whose: 'you',
      filter: { cardTypes: ['creature'] },
    },
  },
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 7, G: 2 }, tapSelf: false, sacrificeSelf: false },
      effects: [{ kind: 'monstrosity', count: 5 }],
      costReduction: {
        amount: 1,
        forEach: {
          kind: 'filteredCount',
          zone: 'graveyard',
          whose: 'you',
          filter: { cardTypes: ['creature'] },
        },
      },
    },
  ],
} as never);

const TIME_TO_FEED = parseCard({
  kind: 'sorcery',
  id: 'wave9a-time-to-feed',
  name: 'Time to Feed',
  rarity: 'common',
  set: { code: 'THS', collectorNumber: 181 },
  manaCost: { generic: 2, G: 1 },
  colors: ['G'],
  effects: [
    {
      kind: 'watchCreatureDiesThisTurn',
      target: { kind: 'targetCreatureYouDontControl' },
      printedOpponentControls: true,
      delayedEffect: { kind: 'gainLife', amount: 3 },
    },
    {
      kind: 'fight',
      fighter: { kind: 'targetCreatureYouControl' },
      target: { kind: 'thatCreature' },
    },
  ],
} as never);

const SEARING_BLOOD = parseCard({
  kind: 'instant',
  id: 'wave9a-searing-blood',
  name: 'Searing Blood',
  rarity: 'uncommon',
  set: { code: 'BNG', collectorNumber: 111 },
  manaCost: { R: 2 },
  colors: ['R'],
  effects: [
    { kind: 'dealDamage', amount: 2, target: { kind: 'targetCreature' } },
    {
      kind: 'watchCreatureDiesThisTurn',
      target: { kind: 'thatCreature' },
      delayedEffect: { kind: 'dealDamageToController', amount: 3 },
    },
  ],
} as never);

const MURDER = parseCard({
  kind: 'instant',
  id: 'wave9a-murder',
  name: 'Murder',
  rarity: 'common',
  set: { code: 'M13', collectorNumber: 101 },
  manaCost: { generic: 1, B: 2 },
  colors: ['B'],
  effects: [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
} as never);

const SHOCK = parseCard({
  kind: 'instant',
  id: 'wave9a-shock',
  name: 'Shock',
  rarity: 'common',
  set: { code: 'M14', collectorNumber: 154 },
  manaCost: { R: 1 },
  colors: ['R'],
  effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
} as never);

const DARKSTEEL_BRUTE = parseCard({
  kind: 'creature',
  id: 'wave9a-darksteel-brute',
  name: 'Darksteel Brute',
  rarity: 'uncommon',
  set: { code: 'M14', collectorNumber: 200 },
  manaCost: { generic: 4 },
  colors: [],
  artifact: true,
  subtypes: ['Construct'],
  power: 2,
  toughness: 4,
  keywordAbilities: [{ kind: 'indestructible' }],
} as never);

const OWN_AURA = parseCard({
  kind: 'enchantment',
  id: 'wave9a-own-aura',
  name: 'Blessing Aura',
  rarity: 'common',
  set: { code: 'DGM', collectorNumber: 1 },
  manaCost: { W: 1 },
  colors: ['W'],
  subtypes: ['Aura'],
  aura: {
    enchant: 'creature',
    modifications: [{ kind: 'statBonus', power: 1, toughness: 1 }],
  },
} as never);

const OPPONENT_AURA = parseCard({
  kind: 'enchantment',
  id: 'wave9a-opp-aura',
  name: 'Shackles Aura',
  rarity: 'common',
  set: { code: 'DGM', collectorNumber: 2 },
  manaCost: { W: 1 },
  colors: ['W'],
  subtypes: ['Aura'],
  aura: {
    enchant: 'creature',
    modifications: [{ kind: 'cantAttack' }],
  },
} as never);

describe('Wave 9A: Wurmcoil Engine, Orzhov Charm, Loathsome Catoblepas, Nemesis of Mortals, Time to Feed', () => {
  describe('Multi-distinct token creation (Wurmcoil Engine & Trostani Summoner)', () => {
    it('renders Wurmcoil Engine Oracle text and creates both distinct 3/3 Phyrexian Wurm artifact creature tokens on death', () => {
      expect(renderOracleText(WURMCOIL_ENGINE)).toBe(
        'Deathtouch, lifelink\nWhen this creature dies, create a 3/3 colorless Phyrexian Wurm artifact creature token with deathtouch and a 3/3 colorless Phyrexian Wurm artifact creature token with lifelink.',
      );

      let state = scenario({
        seed: 'wave9a/wurmcoil-engine',
        active: 0,
        turn: 3,
        step: 'precombatMain',
        battlefield: [
          { card: WURMCOIL_ENGINE, controller: 0 },
          ...lands(SWAMP, 3).map((card) => ({ card, controller: 0 as const })),
        ],
        hands: [[MURDER], []],
      }).state;

      const wurm = oidOf(state, 'Wurmcoil Engine');
      const murder = handOidOf(state, 0, 'Murder');
      state = step(state, {
        type: 'castSpell',
        player: 0,
        oid: murder,
        targets: [{ kind: 'permanent', oid: wurm }],
      });
      // Resolve Murder -> Wurmcoil Engine dies -> dies trigger stacks.
      state = passBoth(state);
      expect(lookupObject(state.objects, wurm)?.zone).toBe('graveyard');
      expect(state.stack.length).toBe(1);

      // Resolve Wurmcoil Engine's dies trigger -> creates two distinct 3/3 artifact creature tokens.
      state = passBoth(state);
      const tokens = state.battlefield
        .map((oid) => ({ oid, obj: lookupObject(state.objects, oid)! }))
        .filter(({ obj }) => obj.token);
      expect(tokens).toHaveLength(2);
      for (const { oid, obj } of tokens) {
        expect(obj.card.name).toBe('Phyrexian Wurm');
        expect(powerOf(state, oid)).toBe(3);
        expect(toughnessOf(state, oid)).toBe(3);
        expect(hasCardType(state, oid, 'artifact')).toBe(true);
        expect(hasCardType(state, oid, 'creature')).toBe(true);
      }
      const deathtouchTokens = tokens.filter(
        ({ oid }) => hasKeyword(state, oid, 'deathtouch') && !hasKeyword(state, oid, 'lifelink'),
      );
      const lifelinkTokens = tokens.filter(
        ({ oid }) => hasKeyword(state, oid, 'lifelink') && !hasKeyword(state, oid, 'deathtouch'),
      );
      expect(deathtouchTokens).toHaveLength(1);
      expect(lifelinkTokens).toHaveLength(1);
    });

    it('renders and creates three distinct tokens in one resolution for Trostani Summoner', () => {
      expect(renderOracleText(TROSTANIS_SUMMONER)).toBe(
        'When this creature enters, create a 2/2 white Knight creature token with vigilance, a 3/3 green Centaur creature token, and a 4/4 green Rhino creature token with trample.',
      );

      let state = scenario({
        seed: 'wave9a/trostanis-summoner',
        active: 0,
        turn: 7,
        step: 'precombatMain',
        hands: [[TROSTANIS_SUMMONER], []],
        battlefield: [
          ...lands(FOREST, 4).map((card) => ({ card, controller: 0 as const })),
          ...lands(PLAINS, 3).map((card) => ({ card, controller: 0 as const })),
        ],
      }).state;

      const summoner = handOidOf(state, 0, "Trostani's Summoner");
      state = step(state, { type: 'castSpell', player: 0, oid: summoner, targets: [] });
      state = passBoth(state); // Resolve creature spell -> ETB trigger stacks
      state = passBoth(state); // Resolve ETB trigger -> 3 distinct tokens enter

      const tokenNames = state.battlefield
        .map((oid) => lookupObject(state.objects, oid)!)
        .filter((obj) => obj.token)
        .map((obj) => obj.card.name)
        .sort();
      expect(tokenNames).toEqual(['Centaur', 'Knight', 'Rhino']);
    });
  });

  describe('Orzhov Charm (all three modes)', () => {
    it('renders exact Oracle text', () => {
      expect(renderOracleText(ORZHOV_CHARM)).toBe(
        [
          'Choose one —',
          "• Return target creature you control and all Auras you control attached to it to their owner's hand.",
          '• Destroy target creature and you lose life equal to its toughness.',
          '• Return target creature card with mana value 1 or less from your graveyard to the battlefield.',
        ].join('\n'),
      );
    });

    it('mode 0 returns target creature and controlled attached Auras to hand while leaving opponent Aura to fall off to SBA', () => {
      const BEAR = creature('Watchful Bear', 2, 2);
      let state = scenario({
        seed: 'wave9a/orzhov-charm-mode0',
        active: 0,
        turn: 3,
        step: 'precombatMain',
        hands: [[ORZHOV_CHARM, OWN_AURA], [OPPONENT_AURA]],
        battlefield: [
          { card: BEAR, controller: 0 },
          ...lands(PLAINS, 2).map((card) => ({ card, controller: 0 as const })),
          ...lands(SWAMP, 1).map((card) => ({ card, controller: 0 as const })),
          ...lands(PLAINS, 1).map((card) => ({ card, controller: 1 as const })),
        ],
      }).state;

      const bear = oidOf(state, 'Watchful Bear');
      const ownAura = handOidOf(state, 0, 'Blessing Aura');
      state = step(state, {
        type: 'castSpell',
        player: 0,
        oid: ownAura,
        targets: [{ kind: 'permanent', oid: bear }],
      });
      state = passBoth(state);
      expect(lookupObject(state.objects, ownAura)?.attachedTo).toBe(bear);

      // Advance to player 1's precombatMain to attach Shackles Aura to Watchful Bear
      state = advanceToStep(state, 'precombatMain', 4);
      const oppAura = handOidOf(state, 1, 'Shackles Aura');
      state = step(state, {
        type: 'castSpell',
        player: 1,
        oid: oppAura,
        targets: [{ kind: 'permanent', oid: bear }],
      });
      state = passBoth(state);
      expect(lookupObject(state.objects, oppAura)?.attachedTo).toBe(bear);

      // Player 1 passes priority -> Player 0 casts Orzhov Charm mode 0 targeting Watchful Bear
      state = step(state, { type: 'passPriority', player: 1 });
      const charm = handOidOf(state, 0, 'Orzhov Charm');
      state = step(state, {
        type: 'castSpell',
        player: 0,
        oid: charm,
        mode: 0,
        targets: [{ kind: 'permanent', oid: bear }],
      });
      state = passBoth(state);

      // Bear and player 0's Blessing Aura returned to hand; player 1's Shackles Aura went to graveyard via SBA!
      expect(lookupObject(state.objects, bear)?.zone).toBe('hand');
      expect(lookupObject(state.objects, ownAura)?.zone).toBe('hand');
      expect(lookupObject(state.objects, oppAura)?.zone).toBe('graveyard');
    });

    it('mode 1 destroys target creature and caster loses life equal to its LKI toughness (even if indestructible)', () => {
      const WALL = creature('Stone Wall', 0, 5);
      let state = scenario({
        seed: 'wave9a/orzhov-charm-mode1',
        active: 0,
        turn: 3,
        step: 'precombatMain',
        hands: [[ORZHOV_CHARM, ORZHOV_CHARM], []],
        battlefield: [
          ...lands(PLAINS, 2).map((card) => ({ card, controller: 0 as const })),
          ...lands(SWAMP, 2).map((card) => ({ card, controller: 0 as const })),
          { card: WALL, controller: 1 },
          { card: DARKSTEEL_BRUTE, controller: 1 },
        ],
      }).state;

      const wall = oidOf(state, 'Stone Wall');
      const brute = oidOf(state, 'Darksteel Brute');
      const charm1 = handOidOf(state, 0, 'Orzhov Charm');
      state = step(state, {
        type: 'castSpell',
        player: 0,
        oid: charm1,
        mode: 1,
        targets: [{ kind: 'permanent', oid: wall }, null],
      });
      state = passBoth(state);
      expect(lookupObject(state.objects, wall)?.zone).toBe('graveyard');
      expect(state.players[0].life).toBe(15); // 20 - 5

      // Second Orzhov Charm mode 1 targeting indestructible 2/4: survives, but caster still loses 4 life!
      const charm2 = handOidOf(state, 0, 'Orzhov Charm');
      state = step(state, {
        type: 'castSpell',
        player: 0,
        oid: charm2,
        mode: 1,
        targets: [{ kind: 'permanent', oid: brute }, null],
      });
      state = passBoth(state);
      expect(lookupObject(state.objects, brute)?.zone).toBe('battlefield');
      expect(state.players[0].life).toBe(11); // 15 - 4
    });

    it('mode 2 returns a mana value <= 1 creature card from your graveyard to the battlefield and rejects MV 2+', () => {
      const ONE_DROP = creature('Thrull Pawn', 1, 1, { cost: { B: 1 } });
      const TWO_DROP = creature('Grizzly Bear', 2, 2, { cost: { generic: 1, G: 1 } });
      let state = scenario({
        seed: 'wave9a/orzhov-charm-mode2',
        active: 0,
        turn: 3,
        step: 'precombatMain',
        hands: [[ORZHOV_CHARM], []],
        graveyards: [[ONE_DROP, TWO_DROP], []],
        battlefield: [
          ...lands(PLAINS, 1).map((card) => ({ card, controller: 0 as const })),
          ...lands(SWAMP, 1).map((card) => ({ card, controller: 0 as const })),
        ],
      }).state;

      const charm = handOidOf(state, 0, 'Orzhov Charm');
      const oneDrop = state.players[0].graveyard.find(
        (oid) => lookupObject(state.objects, oid)?.card.name === 'Thrull Pawn',
      )!;
      const twoDrop = state.players[0].graveyard.find(
        (oid) => lookupObject(state.objects, oid)?.card.name === 'Grizzly Bear',
      )!;

      expect(
        validateAction(state, {
          type: 'castSpell',
          player: 0,
          oid: charm,
          mode: 2,
          targets: [{ kind: 'card', oid: twoDrop }],
        }),
      ).not.toBeNull();

      state = step(state, {
        type: 'castSpell',
        player: 0,
        oid: charm,
        mode: 2,
        targets: [{ kind: 'card', oid: oneDrop }],
      });
      state = passBoth(state);
      expect(lookupObject(state.objects, oneDrop)?.zone).toBe('battlefield');
      expect(lookupObject(state.objects, twoDrop)?.zone).toBe('graveyard');
    });
  });

  describe('Loathsome Catoblepas (mustBeBlockedThisTurnIfAble + dies -3/-3)', () => {
    it('enforces singular must-be-blocked requirement for the turn and gives -3/-3 on death', () => {
      const BLOCKER_A = creature('Sentry A', 2, 2);
      const BLOCKER_B = creature('Sentry B', 3, 3);
      let state = scenario({
        seed: 'wave9a/loathsome-catoblepas',
        active: 0,
        turn: 3,
        step: 'precombatMain',
        battlefield: [
          { card: LOATHSOME_CATOBLEPAS, controller: 0 },
          ...lands(FOREST, 3).map((card) => ({ card, controller: 0 as const })),
          { card: BLOCKER_A, controller: 1 },
          { card: BLOCKER_B, controller: 1 },
        ],
      }).state;

      const catoblepas = oidOf(state, 'Loathsome Catoblepas');
      const blockerA = oidOf(state, 'Sentry A');
      const blockerB = oidOf(state, 'Sentry B');

      // Activate {2}{G}: This creature must be blocked this turn if able.
      state = step(state, {
        type: 'activateAbility',
        player: 0,
        oid: catoblepas,
        abilityIndex: 0,
        targets: [null],
        sacrifices: [],
      });
      state = passBoth(state);

      // Advance to declareAttackers and attack with Loathsome Catoblepas
      state = advanceToStep(state, 'declareAttackers', 3);
      state = step(state, {
        type: 'declareAttackers',
        player: 0,
        attackers: [{ oid: catoblepas, defender: 1 }],
      });
      state = advanceToStep(state, 'declareBlockers', 3);

      // Declaring zero blockers violates CR 509.1c!
      expect(validateAction(state, { type: 'declareBlockers', player: 1, blocks: [] })).not.toBeNull();
      // Blocking with ONE blocker satisfies the singular requirement (other blocker need not block!)
      expect(
        validateAction(state, {
          type: 'declareBlockers',
          player: 1,
          blocks: [{ blocker: blockerB, attacker: catoblepas }],
        }),
      ).toBeNull();

      // Block with 3/3 Sentry B so both trade in combat -> Loathsome Catoblepas dies -> dies trigger targets Sentry A!
      state = step(state, {
        type: 'declareBlockers',
        player: 1,
        blocks: [{ blocker: blockerB, attacker: catoblepas }],
      });
      // Pass through declareBlockers priority -> combatDamage resolves and both 3/3s trade
      for (let i = 0; i < 6; i += 1) {
        const decision = pendingDecision(state);
        if (decision?.kind !== 'priority') break;
        state = step(state, { type: 'passPriority', player: decision.player });
      }

      const triggerAction = legalActions(state).find(
        (a) =>
          a.type === 'chooseTriggerTargets' &&
          a.targets[0]?.kind === 'permanent' &&
          a.targets[0].oid === blockerA,
      );
      expect(triggerAction).toBeDefined();
      state = step(state, triggerAction!);
      state = passBoth(state);

      // Sentry A got -3/-3 (becomes -1/-1) and died via SBA!
      expect(lookupObject(state.objects, catoblepas)?.zone).toBe('graveyard');
      expect(lookupObject(state.objects, blockerB)?.zone).toBe('graveyard');
      expect(lookupObject(state.objects, blockerA)?.zone).toBe('graveyard');
    });
  });

  describe('Nemesis of Mortals (graveyard cost reduction on cast & Monstrosity)', () => {
    it('reduces both casting cost and Monstrosity activation cost by {1} per creature card in your graveyard (never reducing colored pips)', () => {
      expect(renderOracleText(NEMESIS_OF_MORTALS)).toBe(
        "This spell costs {1} less to cast for each creature card in your graveyard.\n{7}{G}{G}: Monstrosity 5. This ability costs {1} less to activate for each creature card in your graveyard. (If this creature isn't monstrous, put five +1/+1 counters on it and it becomes monstrous.)",
      );

      const DEAD_CREATURE = creature('Fallen Elf', 1, 1);
      // 3 creature cards + 1 noncreature card (Murder) in graveyard -> reduction is 3, NOT 4!
      let state = scenario({
        seed: 'wave9a/nemesis-cast',
        active: 0,
        turn: 3,
        step: 'precombatMain',
        hands: [[NEMESIS_OF_MORTALS], []],
        graveyards: [[DEAD_CREATURE, DEAD_CREATURE, DEAD_CREATURE, MURDER], []],
        battlefield: [...lands(FOREST, 3).map((card) => ({ card, controller: 0 as const }))],
      }).state;

      if (NEMESIS_OF_MORTALS.kind !== 'creature') throw new Error('expected creature');
      const nemesisHand = handOidOf(state, 0, 'Nemesis of Mortals');
      expect(effectiveManaCost(state, 0, NEMESIS_OF_MORTALS)).toEqual({
        generic: 1,
        W: 0,
        U: 0,
        B: 0,
        R: 0,
        G: 2,
        hasX: false,
      });

      // Cast for {1}{G}{G} with 3 Forests!
      state = step(state, { type: 'castSpell', player: 0, oid: nemesisHand, targets: [] });
      state = passBoth(state);
      const nemesis = oidOf(state, 'Nemesis of Mortals');
      expect(lookupObject(state.objects, nemesis)?.zone).toBe('battlefield');
      expect(powerOf(state, nemesis)).toBe(5);
      expect(toughnessOf(state, nemesis)).toBe(5);

      // Now test Monstrosity 5 ({7}{G}{G}) with 8 creature cards in graveyard -> reduced to {G}{G} minimum!
      let state2 = scenario({
        seed: 'wave9a/nemesis-monstrosity',
        active: 0,
        turn: 3,
        step: 'precombatMain',
        battlefield: [
          { card: NEMESIS_OF_MORTALS, controller: 0 },
          ...lands(FOREST, 2).map((card) => ({ card, controller: 0 as const })),
        ],
        graveyards: [
          [
            DEAD_CREATURE,
            DEAD_CREATURE,
            DEAD_CREATURE,
            DEAD_CREATURE,
            DEAD_CREATURE,
            DEAD_CREATURE,
            DEAD_CREATURE,
            DEAD_CREATURE,
          ],
          [],
        ],
      }).state;

      const nemesis2 = oidOf(state2, 'Nemesis of Mortals');
      const monstrosityAbility = NEMESIS_OF_MORTALS.abilities[0]!;
      expect(monstrosityAbility.kind).toBe('activated');
      if (monstrosityAbility.kind === 'activated') {
        expect(effectiveActivationManaCost(state2, 0, nemesis2, monstrosityAbility, 0)).toEqual({
          generic: 0,
          W: 0,
          U: 0,
          B: 0,
          R: 0,
          G: 2,
          hasX: false,
        });
      }

      // Activate Monstrosity 5 paying only {G}{G}!
      state2 = step(state2, {
        type: 'activateAbility',
        player: 0,
        oid: nemesis2,
        abilityIndex: 0,
        targets: [null],
        sacrifices: [],
      });
      state2 = passBoth(state2);

      expect(counterCount(lookupObject(state2.objects, nemesis2)!.counters, 'plusOnePlusOne')).toBe(5);
      expect(powerOf(state2, nemesis2)).toBe(10);
      expect(toughnessOf(state2, nemesis2)).toBe(10);
      expect(lookupObject(state2.objects, nemesis2)?.monstrous).toBe(true);
    });
  });

  describe('Time to Feed & Searing Blood (delayed dies-this-turn trigger + referent fight)', () => {
    it('renders Time to Feed Oracle text, fights, and gains 3 life when the opposing creature dies from the fight', () => {
      expect(renderOracleText(TIME_TO_FEED)).toBe(
        'Choose target creature an opponent controls. When that creature dies this turn, you gain 3 life. Target creature you control fights that creature. (Each deals damage equal to its power to the other.)',
      );

      const WOLF = creature('Timber Wolf', 3, 3);
      const PREY = creature('Grizzly Prey', 2, 2);
      let state = scenario({
        seed: 'wave9a/time-to-feed-kill',
        active: 0,
        turn: 3,
        step: 'precombatMain',
        hands: [[TIME_TO_FEED], []],
        battlefield: [
          { card: WOLF, controller: 0 },
          ...lands(FOREST, 3).map((card) => ({ card, controller: 0 as const })),
          { card: PREY, controller: 1 },
        ],
      }).state;

      const ttf = handOidOf(state, 0, 'Time to Feed');
      const wolf = oidOf(state, 'Timber Wolf');
      const prey = oidOf(state, 'Grizzly Prey');

      state = step(state, {
        type: 'castSpell',
        player: 0,
        oid: ttf,
        targets: [
          { kind: 'permanent', oid: prey },
          { kind: 'permanent', oid: wolf },
        ],
      });
      // Resolve Time to Feed -> fight deals 3 to Prey and 2 to Wolf -> SBA kills Prey -> delayed trigger stacks
      state = passBoth(state);
      expect(lookupObject(state.objects, prey)?.zone).toBe('graveyard');
      expect(lookupObject(state.objects, wolf)?.zone).toBe('battlefield');
      expect(lookupObject(state.objects, wolf)?.damage).toBe(2);
      expect(state.stack.length).toBe(1);

      // Resolve delayed trigger -> player 0 gains 3 life!
      state = passBoth(state);
      expect(state.players[0].life).toBe(23);
    });

    it('still gains 3 life if the opposing creature dies later the same turn', () => {
      const BEAR = creature('Small Bear', 2, 2);
      const GIANT = creature('Hill Giant', 3, 4);
      let state = scenario({
        seed: 'wave9a/time-to-feed-later',
        active: 0,
        turn: 3,
        step: 'precombatMain',
        hands: [[TIME_TO_FEED, SHOCK], []],
        battlefield: [
          { card: BEAR, controller: 0 },
          ...lands(FOREST, 3).map((card) => ({ card, controller: 0 as const })),
          ...lands(MOUNTAIN, 1).map((card) => ({ card, controller: 0 as const })),
          { card: GIANT, controller: 1 },
        ],
      }).state;

      const ttf = handOidOf(state, 0, 'Time to Feed');
      const shock = handOidOf(state, 0, 'Shock');
      const bear = oidOf(state, 'Small Bear');
      const giant = oidOf(state, 'Hill Giant');

      // Cast Time to Feed: 2/2 Bear fights 3/4 Giant -> Bear dies, Giant survives with 2 damage
      state = step(state, {
        type: 'castSpell',
        player: 0,
        oid: ttf,
        targets: [
          { kind: 'permanent', oid: giant },
          { kind: 'permanent', oid: bear },
        ],
      });
      state = passBoth(state);
      expect(lookupObject(state.objects, bear)?.zone).toBe('graveyard');
      expect(lookupObject(state.objects, giant)?.zone).toBe('battlefield');
      expect(state.players[0].life).toBe(20);
      expect(state.delayedCreatureDeaths?.length).toBe(1);

      // Finish off the Giant later the same turn with Shock -> delayed trigger fires!
      state = step(state, {
        type: 'castSpell',
        player: 0,
        oid: shock,
        targets: [{ kind: 'permanent', oid: giant }],
      });
      state = passBoth(state); // Shock resolves -> Giant dies -> delayed trigger stacks
      state = passBoth(state); // Delayed trigger resolves -> player 0 gains 3 life!
      expect(lookupObject(state.objects, giant)?.zone).toBe('graveyard');
      expect(state.players[0].life).toBe(23);
    });

    it('preserves CR 608.2b partial legality when your fighter dies in response, and expires at cleanup on next turn', () => {
      const BEAR = creature('Small Bear', 2, 2);
      const GIANT = creature('Hill Giant', 3, 4);
      let state = scenario({
        seed: 'wave9a/time-to-feed-partial-and-expire',
        active: 0,
        turn: 3,
        step: 'precombatMain',
        hands: [[TIME_TO_FEED], [SHOCK, MURDER]],
        battlefield: [
          { card: BEAR, controller: 0 },
          ...lands(FOREST, 3).map((card) => ({ card, controller: 0 as const })),
          { card: GIANT, controller: 1 },
          ...lands(MOUNTAIN, 1).map((card) => ({ card, controller: 1 as const })),
          ...lands(SWAMP, 3).map((card) => ({ card, controller: 1 as const })),
        ],
      }).state;

      const ttf = handOidOf(state, 0, 'Time to Feed');
      const shock = handOidOf(state, 1, 'Shock');
      const murder = handOidOf(state, 1, 'Murder');
      const bear = oidOf(state, 'Small Bear');
      const giant = oidOf(state, 'Hill Giant');

      state = step(state, {
        type: 'castSpell',
        player: 0,
        oid: ttf,
        targets: [
          { kind: 'permanent', oid: giant },
          { kind: 'permanent', oid: bear },
        ],
      });
      // Player 0 passes priority -> Player 1 responds with Shock killing Bear!
      state = step(state, { type: 'passPriority', player: 0 });
      state = step(state, {
        type: 'castSpell',
        player: 1,
        oid: shock,
        targets: [{ kind: 'permanent', oid: bear }],
      });
      state = passBoth(state); // Shock resolves -> Bear dies
      expect(lookupObject(state.objects, bear)?.zone).toBe('graveyard');

      // Time to Feed STILL resolves (Giant is still legal!) -> no fight, but delayed trigger IS scheduled!
      state = passBoth(state);
      expect(lookupObject(state.objects, giant)?.damage).toBe(0);
      expect(state.delayedCreatureDeaths?.length).toBe(1);

      // Advance to player 1's turn -> cleanup expires the delayed trigger!
      state = advanceToStep(state, 'precombatMain', 4);
      expect(state.delayedCreatureDeaths ?? []).toHaveLength(0);

      // Giant dies on player 1's turn -> delayed trigger does NOT fire
      state = step(state, {
        type: 'castSpell',
        player: 1,
        oid: murder,
        targets: [{ kind: 'permanent', oid: giant }],
      });
      state = passBoth(state);
      expect(lookupObject(state.objects, giant)?.zone).toBe('graveyard');
      expect(state.players[0].life).toBe(20);
    });

    it('Searing Blood deals 2 to target creature and 3 to its controller when it dies this turn', () => {
      expect(renderOracleText(SEARING_BLOOD)).toBe(
        "Searing Blood deals 2 damage to target creature. When that creature dies this turn, Searing Blood deals 3 damage to the creature's controller.",
      );

      const ELF = creature('Elvish Mystic', 1, 1);
      let state = scenario({
        seed: 'wave9a/searing-blood',
        active: 0,
        turn: 3,
        step: 'precombatMain',
        hands: [[SEARING_BLOOD], []],
        battlefield: [
          ...lands(MOUNTAIN, 2).map((card) => ({ card, controller: 0 as const })),
          { card: ELF, controller: 1 },
        ],
      }).state;

      const searing = handOidOf(state, 0, 'Searing Blood');
      const elf = oidOf(state, 'Elvish Mystic');

      state = step(state, {
        type: 'castSpell',
        player: 0,
        oid: searing,
        targets: [{ kind: 'permanent', oid: elf }, null],
      });
      state = passBoth(state); // Searing Blood resolves -> Elf dies -> delayed trigger stacks
      state = passBoth(state); // Delayed trigger resolves -> player 1 takes 3 damage!
      expect(lookupObject(state.objects, elf)?.zone).toBe('graveyard');
      expect(state.players[1].life).toBe(17);
    });
  });
});
