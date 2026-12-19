import { cardColorIdentity, mana, parseCard, renderOracleText, safeParseCard, type Card } from '@mtg/dsl';
import {
  counterCount,
  legalActions,
  lookupObject,
  pendingDecision,
  playerOf,
  powerOf,
  scenario,
  toughnessOf,
  validateAction,
  type Action,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, MOUNTAIN, PLAINS, SWAMP, creature, instant } from './cards';
import { apply, handOidOf, oidOf, oidsOf, playCombat } from './helpers';

function rakishHeir(): Card {
  return parseCard({
    id: 'isd-158-rakish-heir',
    name: 'Rakish Heir',
    rarity: 'uncommon',
    set: { code: 'ISD', collectorNumber: 158 },
    colors: ['R'],
    kind: 'creature',
    subtypes: ['Vampire'],
    manaCost: mana({ generic: 2, R: 1 }),
    power: 2,
    toughness: 2,
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: {
          kind: 'combatDamageToPlayer',
          subject: { controller: 'you', filter: { subtypes: ['Vampire'] } },
        },
        effects: [
          {
            kind: 'putCounters',
            counter: 'plusOnePlusOne',
            count: 1,
            target: { kind: 'triggeringCreature' },
            printedSubject: 'it',
          },
        ],
      },
    ],
  });
}

function harvestPyre(): Card {
  return parseCard({
    id: 'isd-146-harvest-pyre',
    name: 'Harvest Pyre',
    rarity: 'common',
    set: { code: 'ISD', collectorNumber: 146 },
    colors: ['R'],
    kind: 'instant',
    manaCost: mana({ generic: 1, R: 1 }),
    additionalCost: { exileCardsFromGraveyard: 'X' },
    effects: [{ kind: 'dealDamage', amount: { kind: 'chosenX' }, target: { kind: 'targetCreature' } }],
  });
}

function lotusCobra(): Card {
  return parseCard({
    id: 'zen-168-lotus-cobra',
    name: 'Lotus Cobra',
    rarity: 'mythic',
    set: { code: 'ZEN', collectorNumber: 168 },
    colors: ['G'],
    kind: 'creature',
    subtypes: ['Snake'],
    manaCost: mana({ generic: 1, G: 1 }),
    power: 2,
    toughness: 1,
    abilities: [
      {
        kind: 'triggered',
        condition: 'controlledLandEnters',
        effects: [{ kind: 'addMana', produces: ['W', 'U', 'B', 'R', 'G'], amount: 1 }],
      },
    ],
  });
}

function hamletCaptain(): Card {
  return parseCard({
    id: 'isd-187-hamlet-captain',
    name: 'Hamlet Captain',
    rarity: 'uncommon',
    set: { code: 'ISD', collectorNumber: 187 },
    colors: ['G'],
    kind: 'creature',
    subtypes: ['Human', 'Warrior'],
    manaCost: mana({ generic: 1, G: 1 }),
    power: 2,
    toughness: 2,
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        printedSourceReference: 'thisCreature',
        event: { kind: 'attacksOrBlocks', subject: { self: true, filter: {} } },
        effects: [
          {
            kind: 'pumpUntilEndOfTurn',
            power: 1,
            toughness: 1,
            target: { kind: 'noTarget' },
            scope: 'permanentsYouControl',
            scopeFilter: { subtypes: ['Human'] },
            excludeSource: true,
          },
        ],
      },
    ],
  });
}

function elderCathar(): Card {
  return parseCard({
    id: 'isd-012-elder-cathar',
    name: 'Elder Cathar',
    rarity: 'common',
    set: { code: 'ISD', collectorNumber: 12 },
    colors: ['W'],
    kind: 'creature',
    subtypes: ['Human', 'Soldier'],
    manaCost: mana({ generic: 2, W: 1 }),
    power: 2,
    toughness: 2,
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfDies',
        printedSourceReference: 'thisCreature',
        effects: [
          {
            kind: 'putCounters',
            counter: 'plusOnePlusOne',
            count: 1,
            target: { kind: 'targetCreatureYouControl' },
            insteadIfRecipientHasSubtype: { subtype: 'Human', count: 2 },
          },
        ],
      },
    ],
  });
}

function gatherTheTownsfolk(): Card {
  return parseCard({
    id: 'dka-008-gather-the-townsfolk',
    name: 'Gather the Townsfolk',
    rarity: 'common',
    set: { code: 'DKA', collectorNumber: 8 },
    colors: ['W'],
    kind: 'sorcery',
    manaCost: mana({ generic: 1, W: 1 }),
    effects: [
      {
        kind: 'createToken',
        count: 2,
        token: {
          name: 'Human',
          subtypes: ['Human'],
          power: 1,
          toughness: 1,
          colors: ['W'],
          keywords: [],
        },
        insteadIf: {
          condition: { kind: 'controllerLifeAtMost', atMost: 5 },
          count: 5,
          abilityWord: 'Fateful hour',
          printedConditionFirst: true,
        },
      },
    ],
  });
}

function shockCard(): Card {
  return instant('Shock', [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }], { R: 1 });
}

function passBoth(current: ReduceResult): ReduceResult {
  const first = pendingDecision(current.state);
  if (first === null) return current;
  const afterFirst = apply(current, { type: 'passPriority', player: first.player });
  const second = pendingDecision(afterFirst.state);
  if (second === null) return afterFirst;
  return apply(afterFirst, { type: 'passPriority', player: second.player });
}

describe('wave 10b ISD/DKA/ZEN deck unlockers', () => {
  describe('Rakish Heir — tribal combat damage counter trigger', () => {
    it('renders exact Oracle text and puts a +1/+1 counter on each Vampire that deals combat damage to a player', () => {
      const heir = rakishHeir();
      expect(renderOracleText(heir)).toBe(
        'Whenever a Vampire you control deals combat damage to a player, put a +1/+1 counter on it.',
      );

      const allyVampire = creature('Vampire Interloper', 2, 1, {
        cost: { generic: 1, B: 1 },
        subtypes: ['Vampire', 'Scout'],
        keywords: ['flying'],
      });
      const nonVampire = creature('Goblin Piker', 2, 1, {
        cost: { generic: 1, R: 1 },
        subtypes: ['Goblin', 'Warrior'],
      });

      const start = scenario({
        active: 0,
        step: 'declareAttackers',
        battlefield: [
          { card: heir, controller: 0 },
          { card: allyVampire, controller: 0 },
          { card: nonVampire, controller: 0 },
        ],
      });

      const heirOid = oidOf(start.state, 'Rakish Heir');
      const vampOid = oidOf(start.state, 'Vampire Interloper');
      const goblinOid = oidOf(start.state, 'Goblin Piker');

      const after = playCombat(start, { attackers: [heirOid, vampOid, goblinOid] });
      expect(playerOf(after.state, 1).life).toBe(14);
      expect(counterCount(lookupObject(after.state.objects, heirOid)!.counters, 'plusOnePlusOne')).toBe(1);
      expect(counterCount(lookupObject(after.state.objects, vampOid)!.counters, 'plusOnePlusOne')).toBe(1);
      expect(counterCount(lookupObject(after.state.objects, goblinOid)!.counters, 'plusOnePlusOne')).toBe(0);
    });

    it('does not trigger for blocked combat damage or opposing Vampires', () => {
      const heir = rakishHeir();
      const blocker = creature('Sanctuary Cat', 1, 2, { cost: { W: 1 }, subtypes: ['Cat'] });
      const oppVampire = creature('Vampire Interloper', 2, 1, {
        cost: { generic: 1, B: 1 },
        subtypes: ['Vampire', 'Scout'],
      });

      const blockedStart = scenario({
        active: 0,
        step: 'declareAttackers',
        battlefield: [
          { card: heir, controller: 0 },
          { card: blocker, controller: 1 },
        ],
      });
      const afterBlocked = playCombat(blockedStart, {
        attackers: [oidOf(blockedStart.state, 'Rakish Heir')],
        blocks: [
          {
            attacker: oidOf(blockedStart.state, 'Rakish Heir'),
            blocker: oidOf(blockedStart.state, 'Sanctuary Cat'),
          },
        ],
      });
      expect(
        counterCount(
          lookupObject(afterBlocked.state.objects, oidOf(afterBlocked.state, 'Rakish Heir'))!.counters,
          'plusOnePlusOne',
        ),
      ).toBe(0);

      const oppStart = scenario({
        active: 1,
        step: 'declareAttackers',
        battlefield: [
          { card: heir, controller: 0 },
          { card: oppVampire, controller: 1 },
        ],
      });
      const afterOpp = playCombat(oppStart, { attackers: [oidOf(oppStart.state, 'Vampire Interloper')] });
      expect(
        counterCount(
          lookupObject(afterOpp.state.objects, oidOf(afterOpp.state, 'Vampire Interloper'))!.counters,
          'plusOnePlusOne',
        ),
      ).toBe(0);
    });
  });

  describe('Harvest Pyre — exile X cards from graveyard additional cost', () => {
    it('renders exact Oracle text and rejects spells with exileCardsFromGraveyard X that never read chosenX', () => {
      const pyre = harvestPyre();
      expect(renderOracleText(pyre)).toBe(
        'As an additional cost to cast this spell, exile X cards from your graveyard.\nHarvest Pyre deals X damage to target creature.',
      );

      const bad = safeParseCard({
        id: 'tst-bad-exile-x',
        name: 'Shock',
        rarity: 'common',
        set: { code: 'TST', collectorNumber: 1 },
        colors: ['R'],
        kind: 'instant',
        manaCost: mana({ R: 1 }),
        additionalCost: { exileCardsFromGraveyard: 'X' },
        effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'targetCreature' } }],
      });
      expect(bad.ok).toBe(false);
    });

    it('exiles X graveyard cards as part of casting cost without raising mana cost and deals X damage', () => {
      const pyre = harvestPyre();
      const target = creature('Hill Giant', 3, 3, { cost: { generic: 3, R: 1 }, subtypes: ['Giant'] });
      const start = scenario({
        active: 0,
        step: 'precombatMain',
        hands: [[pyre], []],
        battlefield: [
          { card: MOUNTAIN, controller: 0 },
          { card: MOUNTAIN, controller: 0 },
          { card: target, controller: 1 },
        ],
        graveyards: [[SWAMP, FOREST, PLAINS], []],
      });

      const pyreOid = handOidOf(start.state, 0, 'Harvest Pyre');
      const giantOid = oidOf(start.state, 'Hill Giant');
      const gy = [...playerOf(start.state, 0).graveyard];
      expect(gy).toHaveLength(3);

      const castActions = legalActions(start.state).filter(
        (action): action is Extract<Action, { type: 'castSpell' }> =>
          action.type === 'castSpell' && action.oid === pyreOid,
      );
      const offeredXs = [...new Set(castActions.map((a) => a.x))].sort((a, b) => (a ?? 0) - (b ?? 0));
      expect(offeredXs).toEqual([0, 1, 2, 3]);

      // Reject X > graveyard size, duplicate graveyard OIDs, and count mismatch.
      expect(
        validateAction(start.state, {
          type: 'castSpell',
          player: 0,
          oid: pyreOid,
          targets: [{ kind: 'permanent', oid: giantOid }],
          x: 4,
          exiles: [...gy, gy[0]!],
        }),
      ).not.toBeNull();
      expect(
        validateAction(start.state, {
          type: 'castSpell',
          player: 0,
          oid: pyreOid,
          targets: [{ kind: 'permanent', oid: giantOid }],
          x: 2,
          exiles: [gy[0]!, gy[0]!],
        }),
      ).not.toBeNull();
      expect(
        validateAction(start.state, {
          type: 'castSpell',
          player: 0,
          oid: pyreOid,
          targets: [{ kind: 'permanent', oid: giantOid }],
          x: 2,
          exiles: [gy[0]!],
        }),
      ).not.toBeNull();

      // Cast with X = 3 using only two Mountains ({1}{R}): mana cost stays {1}{R}.
      const onStack = apply(start, {
        type: 'castSpell',
        player: 0,
        oid: pyreOid,
        targets: [{ kind: 'permanent', oid: giantOid }],
        x: 3,
        exiles: gy,
      });
      // Exiled immediately as part of paying costs before resolution.
      expect(playerOf(onStack.state, 0).graveyard).toHaveLength(0);
      expect(onStack.state.exile).toEqual(expect.arrayContaining(gy));

      const resolved = passBoth(onStack);
      expect(resolved.state.battlefield).not.toContain(giantOid);
      expect(playerOf(resolved.state, 1).graveyard).toContain(giantOid);
    });
  });

  describe('Lotus Cobra — Landfall triggered any-color mana (CR 605.1b)', () => {
    it('has mono-green color identity, uses the stack, and prompts for any color on resolution', () => {
      const cobra = lotusCobra();
      expect(renderOracleText(cobra)).toBe(
        'Landfall — Whenever a land you control enters, add one mana of any color.',
      );
      expect(cardColorIdentity(cobra)).toEqual(['G']);

      const start = scenario({
        active: 0,
        step: 'precombatMain',
        battlefield: [{ card: cobra, controller: 0 }],
        hands: [[FOREST, shockCard()], []],
      });

      // Playing Forest puts the Landfall trigger onto the stack (CR 605.1b: not a mana ability).
      const afterLand = apply(start, {
        type: 'playLand',
        player: 0,
        oid: handOidOf(start.state, 0, 'Forest'),
      });
      expect(afterLand.state.stack).toHaveLength(1);
      expect(pendingDecision(afterLand.state)?.kind).toBe('priority');

      // Resolving the trigger pauses on a manaColor choice of all five colors.
      const awaitingColor = passBoth(afterLand);
      const colorDecision = pendingDecision(awaitingColor.state);
      expect(colorDecision?.kind).toBe('manaColor');
      if (colorDecision?.kind === 'manaColor') {
        expect(colorDecision.colors).toEqual(['W', 'U', 'B', 'R', 'G']);
      }

      const afterColor = apply(awaitingColor, { type: 'chooseManaColor', player: 0, color: 'R' });
      expect(playerOf(afterColor.state, 0).pool.R).toBe(1);

      // Spend that floating {R} immediately to cast Shock.
      const castShock = apply(afterColor, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(afterColor.state, 0, 'Shock'),
        targets: [{ kind: 'player', player: 1 }],
      });
      const done = passBoth(castShock);
      expect(playerOf(done.state, 1).life).toBe(18);
    });

    it('does not trigger when an opponent plays a land', () => {
      const cobra = lotusCobra();
      const start = scenario({
        active: 1,
        step: 'precombatMain',
        battlefield: [{ card: cobra, controller: 0 }],
        hands: [[], [FOREST]],
      });
      const afterOppLand = apply(start, {
        type: 'playLand',
        player: 1,
        oid: handOidOf(start.state, 1, 'Forest'),
      });
      expect(afterOppLand.state.stack).toHaveLength(0);
    });
  });

  describe('Hamlet Captain — attacksOrBlocks other-subtype pump', () => {
    it('renders exact Oracle text and pumps only other Humans you control when attacking', () => {
      const captain = hamletCaptain();
      expect(renderOracleText(captain)).toBe(
        'Whenever this creature attacks or blocks, other Humans you control get +1/+1 until end of turn.',
      );

      const allyHuman = creature('Doomed Traveler', 1, 1, {
        cost: { W: 1 },
        subtypes: ['Human', 'Soldier'],
      });
      const allyBeast = creature('Grizzly Bears', 2, 2, {
        cost: { generic: 1, G: 1 },
        subtypes: ['Bear'],
      });

      const start = scenario({
        active: 0,
        step: 'declareAttackers',
        battlefield: [
          { card: captain, controller: 0 },
          { card: allyHuman, controller: 0 },
          { card: allyBeast, controller: 0 },
        ],
      });

      const captainOid = oidOf(start.state, 'Hamlet Captain');
      const humanOid = oidOf(start.state, 'Doomed Traveler');
      const bearOid = oidOf(start.state, 'Grizzly Bears');

      const declared = apply(start, {
        type: 'declareAttackers',
        player: 0,
        attackers: [
          { oid: captainOid, defender: 1 },
          { oid: humanOid, defender: 1 },
        ],
      });
      expect(declared.state.stack).toHaveLength(1);

      const resolved = passBoth(declared);
      expect(powerOf(resolved.state, captainOid)).toBe(2);
      expect(toughnessOf(resolved.state, captainOid)).toBe(2);
      expect(powerOf(resolved.state, humanOid)).toBe(2);
      expect(toughnessOf(resolved.state, humanOid)).toBe(2);
      expect(powerOf(resolved.state, bearOid)).toBe(2);
      expect(toughnessOf(resolved.state, bearOid)).toBe(2);
    });

    it('also triggers when Hamlet Captain blocks', () => {
      const captain = hamletCaptain();
      const allyHuman = creature('Doomed Traveler', 1, 1, {
        cost: { W: 1 },
        subtypes: ['Human', 'Soldier'],
      });
      const oppAttacker = creature('Hill Giant', 3, 3, {
        cost: { generic: 3, R: 1 },
        subtypes: ['Giant'],
      });

      const start = scenario({
        active: 1,
        step: 'declareAttackers',
        battlefield: [
          { card: captain, controller: 0 },
          { card: allyHuman, controller: 0 },
          { card: oppAttacker, controller: 1 },
        ],
      });

      const captainOid = oidOf(start.state, 'Hamlet Captain');
      const humanOid = oidOf(start.state, 'Doomed Traveler');
      const giantOid = oidOf(start.state, 'Hill Giant');

      const attacked = apply(start, {
        type: 'declareAttackers',
        player: 1,
        attackers: [{ oid: giantOid, defender: 0 }],
      });
      const toBlock = passBoth(attacked);
      const blocked = apply(toBlock, {
        type: 'declareBlockers',
        player: 0,
        blocks: [{ attacker: giantOid, blocker: captainOid }],
      });
      expect(blocked.state.stack).toHaveLength(1);

      const resolved = passBoth(blocked);
      expect(powerOf(resolved.state, captainOid)).toBe(2);
      expect(powerOf(resolved.state, humanOid)).toBe(2);
      expect(toughnessOf(resolved.state, humanOid)).toBe(2);
    });
  });

  describe('Elder Cathar — subtype-conditional counter count replacement', () => {
    it('renders exact Oracle text and puts two counters on a Human (or Changeling) and one on a non-Human', () => {
      const cathar = elderCathar();
      expect(renderOracleText(cathar)).toBe(
        'When this creature dies, put a +1/+1 counter on target creature you control. If that creature is a Human, put two +1/+1 counters on it instead.',
      );

      const allyHuman = creature('Doomed Traveler', 1, 1, {
        cost: { W: 1 },
        subtypes: ['Human', 'Soldier'],
      });
      const allyBear = creature('Grizzly Bears', 2, 2, {
        cost: { generic: 1, G: 1 },
        subtypes: ['Bear'],
      });
      const changeling = creature('Amoeboid Changeling', 1, 1, {
        cost: { generic: 1, U: 1 },
        subtypes: ['Shapeshifter'],
        keywordAbilities: [{ kind: 'changeling' }],
      });

      // Case 1: target Human -> 2 counters.
      const s1 = scenario({
        active: 0,
        step: 'precombatMain',
        battlefield: [
          { card: cathar, controller: 0 },
          { card: allyHuman, controller: 0 },
          { card: MOUNTAIN, controller: 0 },
        ],
        hands: [[shockCard()], []],
      });
      const kill1 = passBoth(
        apply(s1, {
          type: 'castSpell',
          player: 0,
          oid: handOidOf(s1.state, 0, 'Shock'),
          targets: [{ kind: 'permanent', oid: oidOf(s1.state, 'Elder Cathar') }],
        }),
      );
      const humanOid = oidOf(kill1.state, 'Doomed Traveler');
      const decision1 = pendingDecision(kill1.state);
      expect(decision1?.kind).toBe('triggerTargets');
      const targeted1 = apply(kill1, {
        type: 'chooseTriggerTargets',
        player: 0,
        oid: decision1?.kind === 'triggerTargets' ? decision1.oid : 'ab0',
        targets: [{ kind: 'permanent', oid: humanOid }],
      });
      const done1 = passBoth(targeted1);
      expect(counterCount(lookupObject(done1.state.objects, humanOid)!.counters, 'plusOnePlusOne')).toBe(2);

      // Case 2: target non-Human -> 1 counter.
      const s2 = scenario({
        active: 0,
        step: 'precombatMain',
        battlefield: [
          { card: cathar, controller: 0 },
          { card: allyBear, controller: 0 },
          { card: MOUNTAIN, controller: 0 },
        ],
        hands: [[shockCard()], []],
      });
      const kill2 = passBoth(
        apply(s2, {
          type: 'castSpell',
          player: 0,
          oid: handOidOf(s2.state, 0, 'Shock'),
          targets: [{ kind: 'permanent', oid: oidOf(s2.state, 'Elder Cathar') }],
        }),
      );
      const bearOid = oidOf(kill2.state, 'Grizzly Bears');
      const decision2 = pendingDecision(kill2.state);
      expect(decision2?.kind).toBe('triggerTargets');
      const targeted2 = apply(kill2, {
        type: 'chooseTriggerTargets',
        player: 0,
        oid: decision2?.kind === 'triggerTargets' ? decision2.oid : 'ab0',
        targets: [{ kind: 'permanent', oid: bearOid }],
      });
      const done2 = passBoth(targeted2);
      expect(counterCount(lookupObject(done2.state.objects, bearOid)!.counters, 'plusOnePlusOne')).toBe(1);

      // Case 3: target Changeling -> counts as Human -> 2 counters.
      const s3 = scenario({
        active: 0,
        step: 'precombatMain',
        battlefield: [
          { card: cathar, controller: 0 },
          { card: changeling, controller: 0 },
          { card: MOUNTAIN, controller: 0 },
        ],
        hands: [[shockCard()], []],
      });
      const kill3 = passBoth(
        apply(s3, {
          type: 'castSpell',
          player: 0,
          oid: handOidOf(s3.state, 0, 'Shock'),
          targets: [{ kind: 'permanent', oid: oidOf(s3.state, 'Elder Cathar') }],
        }),
      );
      const changelingOid = oidOf(kill3.state, 'Amoeboid Changeling');
      const decision3 = pendingDecision(kill3.state);
      expect(decision3?.kind).toBe('triggerTargets');
      const targeted3 = apply(kill3, {
        type: 'chooseTriggerTargets',
        player: 0,
        oid: decision3?.kind === 'triggerTargets' ? decision3.oid : 'ab0',
        targets: [{ kind: 'permanent', oid: changelingOid }],
      });
      const done3 = passBoth(targeted3);
      expect(counterCount(lookupObject(done3.state.objects, changelingOid)!.counters, 'plusOnePlusOne')).toBe(
        2,
      );
    });
  });

  describe('Gather the Townsfolk — Fateful hour conditional token count', () => {
    it('renders exact Oracle text and creates 2 tokens at >5 life or 5 tokens at <=5 life', () => {
      const gather = gatherTheTownsfolk();
      expect(renderOracleText(gather)).toBe(
        'Create two 1/1 white Human creature tokens.\nFateful hour — If you have 5 or less life, create five of those tokens instead.',
      );

      // Above 5 life (6 life): creates 2 tokens.
      const above = scenario({
        active: 0,
        step: 'precombatMain',
        life: [6, 20],
        battlefield: [
          { card: PLAINS, controller: 0 },
          { card: PLAINS, controller: 0 },
        ],
        hands: [[gather], []],
      });
      const afterAbove = passBoth(
        apply(above, {
          type: 'castSpell',
          player: 0,
          oid: handOidOf(above.state, 0, 'Gather the Townsfolk'),
          targets: [null],
        }),
      );
      expect(oidsOf(afterAbove.state, 'Human')).toHaveLength(2);

      // Exactly 5 life: Fateful hour creates 5 tokens.
      const atFive = scenario({
        active: 0,
        step: 'precombatMain',
        life: [5, 20],
        battlefield: [
          { card: PLAINS, controller: 0 },
          { card: PLAINS, controller: 0 },
        ],
        hands: [[gather], []],
      });
      const afterFive = passBoth(
        apply(atFive, {
          type: 'castSpell',
          player: 0,
          oid: handOidOf(atFive.state, 0, 'Gather the Townsfolk'),
          targets: [null],
        }),
      );
      expect(oidsOf(afterFive.state, 'Human')).toHaveLength(5);

      // Checked at resolution (CR 608.2h): cast at 6 life, Shock drops p0 to 4 before resolution -> 5 tokens.
      const midStack = scenario({
        active: 0,
        step: 'precombatMain',
        life: [6, 20],
        battlefield: [
          { card: PLAINS, controller: 0 },
          { card: PLAINS, controller: 0 },
          { card: MOUNTAIN, controller: 1 },
        ],
        hands: [[gather], [shockCard()]],
      });
      const castGather = apply(midStack, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(midStack.state, 0, 'Gather the Townsfolk'),
        targets: [null],
      });
      const passToOpp = apply(castGather, { type: 'passPriority', player: 0 });
      const oppShock = apply(passToOpp, {
        type: 'castSpell',
        player: 1,
        oid: handOidOf(passToOpp.state, 1, 'Shock'),
        targets: [{ kind: 'player', player: 0 }],
      });
      const afterShock = passBoth(oppShock);
      expect(playerOf(afterShock.state, 0).life).toBe(4);
      const afterGather = passBoth(afterShock);
      expect(oidsOf(afterGather.state, 'Human')).toHaveLength(5);
    });
  });
});
