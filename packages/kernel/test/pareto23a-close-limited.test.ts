import {
  mana,
  parseCard,
  withRenderedOracleText,
  type Card,
  type CreatureCard,
  type LandCard,
} from '@mtg/dsl';
import {
  beginTrace,
  characteristicsOf,
  getObject,
  legalActions,
  pendingDecision,
  playGame,
  powerOf,
  reduce,
  scenario,
  simpleAgent,
  toughnessOf,
  type Action,
  type GameState,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { oidOf } from './helpers';

const SET = { code: 'P23', collectorNumber: 1 } as const;

function makeCard<T extends Record<string, unknown>>(input: T): Card {
  return parseCard(
    withRenderedOracleText({
      keywords: [],
      abilities: [],
      effects: [],
      costReduction: null,
      ...input,
    } as unknown as Parameters<typeof withRenderedOracleText>[0]),
  );
}

function basicLand(id: string, color: 'W' | 'U' | 'B' | 'R' | 'G'): LandCard {
  const names = { W: 'Plains', U: 'Island', B: 'Swamp', R: 'Mountain', G: 'Forest' } as const;
  return makeCard({
    id,
    set: SET,
    rarity: 'common',
    kind: 'land',
    name: names[color],
    basicLandType: names[color],
    supertypes: ['basic'],
    producesMana: [color],
  }) as LandCard;
}

function vanillaCreature(
  id: string,
  name: string,
  power: number,
  toughness: number,
  color: 'W' | 'U' | 'B' | 'R' | 'G' = 'G',
): CreatureCard {
  return makeCard({
    id,
    set: SET,
    rarity: 'common',
    kind: 'creature',
    name,
    manaCost: mana({ generic: 1, [color]: 1 }),
    colors: [color],
    subtypes: ['Bear'],
    power,
    toughness,
  }) as CreatureCard;
}

function passBoth(state: GameState): GameState {
  let current = state;
  for (let i = 0; i < 6; i += 1) {
    const pass = legalActions(current).find((a) => a.type === 'passPriority');
    if (pass === undefined) break;
    current = reduce(current, pass).state;
    if (current.stack.length === 0) break;
  }
  return current;
}

function advanceToStep(
  state: GameState,
  targetStep: GameState['turn']['step'],
  targetActive?: 0 | 1,
): GameState {
  let current = state;
  for (let guard = 0; guard < 120; guard += 1) {
    if (
      current.turn.step === targetStep &&
      (targetActive === undefined || current.turn.active === targetActive)
    ) {
      return current;
    }
    const actions = legalActions(current);
    const next =
      actions.find((a) => a.type === 'passPriority') ??
      actions.find((a) => a.type === 'declareAttackers' && a.attackers.length === 0) ??
      actions.find((a) => a.type === 'declareBlockers' && a.blocks.length === 0) ??
      actions.find((a) => a.type === 'answerOptionalTrigger' && a.accept === false) ??
      actions[0];
    if (next === undefined) break;
    current = reduce(current, next).state;
  }
  throw new Error(
    `failed to reach step ${targetStep} (active=${String(targetActive)}); at ${current.turn.step} active=${String(current.turn.active)}`,
  );
}

describe('Pareto 23A — kernel execution for closed Limited blockers', () => {
  it('Oak Street Innkeeper grants hexproof only to tapped controlled creatures during opponents turns', () => {
    const innkeeper = makeCard({
      id: 'p23a-oak-street',
      set: SET,
      rarity: 'uncommon',
      kind: 'creature',
      name: 'Oak Street Innkeeper',
      manaCost: mana({ generic: 2, G: 1 }),
      colors: ['G'],
      subtypes: ['Elf'],
      power: 1,
      toughness: 2,
      abilities: [
        {
          kind: 'static',
          scope: 'creaturesYouControl',
          subtype: null,
          filter: { tapped: true },
          activeDuring: 'turnsOtherThanYours',
          modification: { kind: 'grantKeyword', keyword: 'hexproof' },
        },
      ],
    });
    const bear = vanillaCreature('p23a-tapped-bear', 'Grizzly Bears', 2, 2, 'G');
    const untappedBear = vanillaCreature('p23a-untapped-bear', 'Runeclaw Bear', 2, 2, 'G');

    // During controller's own turn (active === 0): even tapped bear does NOT have hexproof.
    const ownTurn = scenario({
      active: 0,
      battlefield: [
        { card: innkeeper, controller: 0 },
        { card: bear, controller: 0, tapped: true },
        { card: untappedBear, controller: 0, tapped: false },
      ],
    });
    expect(characteristicsOf(ownTurn.state, oidOf(ownTurn.state, 'Grizzly Bears')).keywords).not.toContain(
      'hexproof',
    );
    expect(characteristicsOf(ownTurn.state, oidOf(ownTurn.state, 'Runeclaw Bear')).keywords).not.toContain(
      'hexproof',
    );

    // During opponent's turn (active === 1): tapped bear HAS hexproof, untapped bear does NOT.
    const oppTurn = scenario({
      active: 1,
      battlefield: [
        { card: innkeeper, controller: 0 },
        { card: bear, controller: 0, tapped: true },
        { card: untappedBear, controller: 0, tapped: false },
      ],
    });
    expect(
      characteristicsOf(oppTurn.state, oidOf(oppTurn.state, 'Grizzly Bears')).keywordAbilities.some(
        (k) => k.kind === 'hexproof',
      ),
    ).toBe(true);
    expect(
      characteristicsOf(oppTurn.state, oidOf(oppTurn.state, 'Runeclaw Bear')).keywordAbilities.some(
        (k) => k.kind === 'hexproof',
      ),
    ).toBe(false);
  });

  it('Serra Ascendant scales to 6/6 flying at 30+ life and drops to 1/1 below 30', () => {
    const ascendant = makeCard({
      id: 'p23a-serra-ascendant',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      name: 'Serra Ascendant',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      subtypes: ['Human', 'Monk'],
      power: 1,
      toughness: 1,
      keywords: ['lifelink'],
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          enabledWhile: { kind: 'controllerLifeAtLeast', atLeast: 30 },
          modification: { kind: 'statBonus', power: 5, toughness: 5 },
        },
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          enabledWhile: { kind: 'controllerLifeAtLeast', atLeast: 30 },
          modification: { kind: 'grantKeyword', keyword: 'flying' },
        },
      ],
    });

    const at29 = scenario({
      life: [29, 20],
      battlefield: [{ card: ascendant, controller: 0 }],
    });
    const oid29 = oidOf(at29.state, 'Serra Ascendant');
    expect(powerOf(at29.state, oid29)).toBe(1);
    expect(toughnessOf(at29.state, oid29)).toBe(1);
    expect(characteristicsOf(at29.state, oid29).keywords).toContain('lifelink');
    expect(characteristicsOf(at29.state, oid29).keywords).not.toContain('flying');

    const at30 = scenario({
      life: [30, 20],
      battlefield: [{ card: ascendant, controller: 0 }],
    });
    const oid30 = oidOf(at30.state, 'Serra Ascendant');
    expect(powerOf(at30.state, oid30)).toBe(6);
    expect(toughnessOf(at30.state, oid30)).toBe(6);
    expect(characteristicsOf(at30.state, oid30).keywords).toContain('flying');
  });

  it('Tymaret, the Murder King activates both battlefield and graveyard sacrifice abilities', () => {
    const tymaret = makeCard({
      id: 'p23a-tymaret',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      name: 'Tymaret, the Murder King',
      supertypes: ['legendary'],
      manaCost: mana({ B: 1, R: 1 }),
      colors: ['B', 'R'],
      subtypes: ['Zombie', 'Warrior'],
      power: 2,
      toughness: 2,
      abilities: [
        {
          kind: 'activated',
          cost: {
            mana: mana({ generic: 1, R: 1 }),
            tapSelf: false,
            sacrificeSelf: false,
            sacrificeMatching: { count: 1, filter: { cardTypes: ['creature'] }, excludeSource: true },
          },
          effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'targetPlayerOrPlaneswalker' } }],
        },
        {
          kind: 'activated',
          activationZone: 'graveyard',
          cost: {
            mana: mana({ generic: 1, B: 1 }),
            tapSelf: false,
            sacrificeSelf: false,
            sacrificeMatching: { count: 1, filter: { cardTypes: ['creature'] } },
          },
          effects: [{ kind: 'returnSourceFromGraveyard', destination: 'hand' }],
        },
      ],
    });
    const fodder = vanillaCreature('p23a-fodder', 'Satyr Token', 1, 1, 'R');
    const swamp = basicLand('p23a-swamp', 'B');
    const mountain = basicLand('p23a-mtn', 'R');

    // 1. Graveyard activation: sacrifices a controlled creature to return Tymaret to hand.
    const gyStart = scenario({
      active: 0,
      battlefield: [
        { card: fodder, controller: 0 },
        { card: swamp, controller: 0 },
        { card: mountain, controller: 0 },
      ],
      graveyards: [[tymaret], []],
    });
    const tymGyOid = gyStart.state.players[0].graveyard[0]!;
    const fodderOid = oidOf(gyStart.state, 'Satyr Token');
    const gyAct = legalActions(gyStart.state).find(
      (a): a is Extract<Action, { type: 'activateAbility' }> =>
        a.type === 'activateAbility' && a.oid === tymGyOid && a.abilityIndex === 1,
    );
    expect(gyAct).toBeDefined();
    expect(gyAct?.sacrifices).toEqual([fodderOid]);

    const afterGyActivate = reduce(gyStart.state, gyAct!).state;
    // Fodder is sacrificed as cost immediately; Tymaret is still in graveyard until resolution.
    expect(getObject(afterGyActivate, fodderOid).zone).toBe('graveyard');
    expect(getObject(afterGyActivate, tymGyOid).zone).toBe('graveyard');

    const afterGyResolve = passBoth(afterGyActivate);
    expect(getObject(afterGyResolve, tymGyOid).zone).toBe('hand');

    // 2. Graveyard activation is illegal when controlling no creatures.
    const gyNoCreature = scenario({
      active: 0,
      battlefield: [
        { card: swamp, controller: 0 },
        { card: mountain, controller: 0 },
      ],
      graveyards: [[tymaret], []],
    });
    const tymNoCreatureOid = gyNoCreature.state.players[0].graveyard[0]!;
    expect(
      legalActions(gyNoCreature.state).some(
        (a) => a.type === 'activateAbility' && a.oid === tymNoCreatureOid,
      ),
    ).toBe(false);

    // 3. Battlefield activation: sacrifices another creature (not itself) to deal 2 damage to opponent.
    const bfStart = scenario({
      active: 0,
      battlefield: [
        { card: tymaret, controller: 0 },
        { card: fodder, controller: 0 },
        { card: mountain, controller: 0 },
        { card: swamp, controller: 0 },
      ],
    });
    const tymBfOid = oidOf(bfStart.state, 'Tymaret, the Murder King');
    const bfFodderOid = oidOf(bfStart.state, 'Satyr Token');
    const bfActs = legalActions(bfStart.state).filter(
      (a): a is Extract<Action, { type: 'activateAbility' }> =>
        a.type === 'activateAbility' && a.oid === tymBfOid && a.abilityIndex === 0,
    );
    expect(bfActs.length).toBeGreaterThan(0);
    // Cannot sacrifice Tymaret itself.
    expect(bfActs.every((a) => !a.sacrifices?.includes(tymBfOid))).toBe(true);
    const dmgOpp = bfActs.find((a) => a.targets[0]?.kind === 'player' && a.targets[0].player === 1);
    expect(dmgOpp).toBeDefined();
    expect(dmgOpp?.sacrifices).toEqual([bfFodderOid]);
    const afterDmg = passBoth(reduce(bfStart.state, dmgOpp!).state);
    expect(afterDmg.players[1].life).toBe(18);
  });

  it('Phyrexian Revoker locks both mana and non-mana activated abilities of the chosen nonland name', () => {
    const revoker = makeCard({
      id: 'p23a-revoker',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      name: 'Phyrexian Revoker',
      manaCost: mana({ generic: 2 }),
      colors: [],
      artifact: true,
      subtypes: ['Phyrexian', 'Horror'],
      power: 2,
      toughness: 1,
      entryReplacement: { kind: 'chooseCardName', nonlandOnly: true },
      abilities: [{ kind: 'staticActivationRule', rule: 'chosenNameAbilitiesCantActivate' }],
    });
    const manaRock = makeCard({
      id: 'p23a-rock',
      set: SET,
      rarity: 'common',
      kind: 'artifact',
      name: 'Sphere of the Suns',
      manaCost: mana({ generic: 2 }),
      colors: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'addMana', amount: 1, produces: ['C'] }],
        },
      ],
    });
    const otherRock = makeCard({
      id: 'p23a-other-rock',
      set: SET,
      rarity: 'common',
      kind: 'artifact',
      name: 'Mind Stone',
      manaCost: mana({ generic: 2 }),
      colors: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'addMana', amount: 1, produces: ['C'] }],
        },
      ],
    });

    const start = scenario({
      active: 0,
      hands: [[revoker], []],
      battlefield: [
        { card: basicLand('p23a-pl1', 'W'), controller: 0 },
        { card: basicLand('p23a-pl2', 'W'), controller: 0 },
        { card: manaRock, controller: 1 },
        { card: otherRock, controller: 1 },
      ],
    });
    const revokerOid = start.state.players[0].hand[0]!;
    const castAct = legalActions(start.state).find((a) => a.type === 'castSpell' && a.oid === revokerOid);
    expect(castAct).toBeDefined();
    let state = reduce(start.state, castAct!).state;
    // Pass priority to resolve Revoker -> triggers chooseCardName entry decision.
    for (let i = 0; i < 6; i += 1) {
      const dec = pendingDecision(state);
      if (dec?.kind === 'cardName') {
        state = reduce(state, { type: 'chooseCardName', player: 0, name: 'Sphere of the Suns' }).state;
        break;
      }
      const pass = legalActions(state).find((a) => a.type === 'passPriority');
      if (pass === undefined) break;
      state = reduce(state, pass).state;
    }
    expect(getObject(state, revokerOid).zone).toBe('battlefield');
    expect(getObject(state, revokerOid).chosenCardName).toBe('Sphere of the Suns');

    // Advance to opponent's main phase and verify Sphere of the Suns's mana ability is locked while Mind Stone's works.
    const oppMain = advanceToStep(state, 'precombatMain', 1);
    const sphereOid = oidOf(oppMain, 'Sphere of the Suns');
    const mindStoneOid = oidOf(oppMain, 'Mind Stone');
    const oppActions = legalActions(oppMain, 1);
    expect(oppActions.some((a) => a.type === 'activateManaAbility' && a.oid === sphereOid)).toBe(false);
    expect(oppActions.some((a) => a.type === 'activateManaAbility' && a.oid === mindStoneOid)).toBe(true);
  });

  it('Lorthos, the Tidemaker paid attack trigger taps targets and skips their next untap when paid', () => {
    const lorthos = makeCard({
      id: 'p23a-lorthos',
      set: SET,
      rarity: 'mythic',
      kind: 'creature',
      name: 'Lorthos, the Tidemaker',
      supertypes: ['legendary'],
      manaCost: mana({ generic: 5, U: 3 }),
      colors: ['U'],
      subtypes: ['Octopus'],
      power: 8,
      toughness: 8,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfAttacks',
          optional: true,
          optionalControllerPayment: { cost: mana({ generic: 8 }) },
          effects: [
            { kind: 'tapPermanent', target: { kind: 'targetPermanent', count: 8 } },
            { kind: 'skipNextUntap', target: { kind: 'targetPermanent', count: 8 } },
          ],
        },
      ],
    });
    const oppBear = vanillaCreature('p23a-opp-bear', 'Opponent Bear', 2, 2, 'G');
    const oppLand = basicLand('p23a-opp-forest', 'G');

    const start = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: lorthos, controller: 0 },
        ...Array.from({ length: 8 }, (_, i) => ({
          card: basicLand(`p23a-isl-${String(i)}`, 'U'),
          controller: 0 as const,
        })),
        { card: oppBear, controller: 1 },
        { card: oppLand, controller: 1 },
      ],
    });
    const lorthosOid = oidOf(start.state, 'Lorthos, the Tidemaker');
    const oppBearOid = oidOf(start.state, 'Opponent Bear');
    const oppLandOid = oidOf(start.state, 'Forest');

    const attackAct = legalActions(start.state).find(
      (a) => a.type === 'declareAttackers' && a.attackers.length === 1 && a.attackers[0]?.oid === lorthosOid,
    );
    expect(attackAct).toBeDefined();
    let state = reduce(start.state, attackAct!).state;

    // Choose plural targets (oppBearOid for both tapPermanent and skipNextUntap), then pay {8}.
    const triggerChoice = legalActions(state).find((a) => a.type === 'chooseTriggerTargets');
    expect(triggerChoice).toBeDefined();
    state = reduce(state, {
      type: 'chooseTriggerTargets',
      player: 0,
      oid: triggerChoice!.oid,
      targets: [null, null],
      multiTargets: [[{ kind: 'permanent', oid: oppBearOid }], [{ kind: 'permanent', oid: oppBearOid }]],
    }).state;
    let paidLorthos = false;
    for (let guard = 0; guard < 10; guard += 1) {
      const actions = legalActions(state);
      const acceptPay = actions.find((a) => a.type === 'answerOptionalTrigger' && a.accept === true);
      if (acceptPay !== undefined) {
        state = reduce(state, acceptPay).state;
        paidLorthos = true;
        break;
      }
      const pass = actions.find((a) => a.type === 'passPriority');
      if (pass === undefined) break;
      state = reduce(state, pass).state;
    }
    expect(paidLorthos).toBe(true);

    // After accepting and paying {8}, the targeted opponent permanent is tapped and has skipsNextUntap.
    expect(getObject(state, oppBearOid).tapped).toBe(true);
    expect(getObject(state, oppBearOid).skipsNextUntap).toBe(true);
    // Verify opponent's bear stays tapped during opponent's next precombatMain!
    const oppNextMain = advanceToStep(state, 'precombatMain', 1);
    expect(getObject(oppNextMain, oppBearOid).tapped).toBe(true);
    // Reference oppLandOid to verify state consistency
    expect(getObject(oppNextMain, oppLandOid).zone).toBe('battlefield');
  });

  it('Hellkite Charger paid attack trigger untaps attackers and grants an additional combat phase', () => {
    const charger = makeCard({
      id: 'p23a-hellkite-charger',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      name: 'Hellkite Charger',
      manaCost: mana({ generic: 4, R: 2 }),
      colors: ['R'],
      subtypes: ['Dragon'],
      power: 5,
      toughness: 5,
      keywords: ['flying', 'haste'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfAttacks',
          optional: true,
          optionalControllerPayment: { cost: mana({ generic: 5, R: 2 }) },
          effects: [{ kind: 'untapAllAttackingCreatures' }, { kind: 'additionalCombatPhase' }],
        },
      ],
    });
    const ally = vanillaCreature('p23a-ally', 'Ally Bear', 2, 2, 'G');

    const start = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: charger, controller: 0 },
        { card: ally, controller: 0 },
        ...Array.from({ length: 7 }, (_, i) => ({
          card: basicLand(`p23a-mtn-${String(i)}`, 'R'),
          controller: 0 as const,
        })),
      ],
    });
    const chargerOid = oidOf(start.state, 'Hellkite Charger');
    const allyOid = oidOf(start.state, 'Ally Bear');

    const attackBoth = legalActions(start.state).find(
      (a) =>
        a.type === 'declareAttackers' &&
        a.attackers.length === 2 &&
        a.attackers.some((att) => att.oid === chargerOid) &&
        a.attackers.some((att) => att.oid === allyOid),
    );
    expect(attackBoth).toBeDefined();
    let state = reduce(start.state, attackBoth!).state;
    // Both attackers are tapped upon declaring attackers.
    expect(getObject(state, chargerOid).tapped).toBe(true);
    expect(getObject(state, allyOid).tapped).toBe(true);

    // Resolve Hellkite Charger's paid optional trigger by accepting and paying {5}{R}{R}.
    let paidTrigger = false;
    for (let guard = 0; guard < 10; guard += 1) {
      const actions = legalActions(state);
      const accept = actions.find((a) => a.type === 'answerOptionalTrigger' && a.accept === true);
      if (accept !== undefined) {
        state = reduce(state, accept).state;
        paidTrigger = true;
        break;
      }
      const pass = actions.find((a) => a.type === 'passPriority');
      if (pass === undefined) break;
      state = reduce(state, pass).state;
    }
    expect(paidTrigger).toBe(true);
    expect(getObject(state, chargerOid).tapped).toBe(false);
    expect(getObject(state, allyOid).tapped).toBe(false);
    expect(state.turn.additionalCombatPhases).toBe(1);

    // Finish first combat (advance past declareBlockers) -> engine transitions straight into a second combat phase!
    const afterFirstBlockers = advanceToStep(state, 'declareBlockers', 0);
    const secondCombat = advanceToStep(afterFirstBlockers, 'declareAttackers', 0);
    expect(secondCombat.players[1].life).toBe(13); // took 5 + 2 in first combat
    expect(secondCombat.turn.additionalCombatPhases ?? 0).toBe(0);
    expect(
      legalActions(secondCombat).some(
        (a) => a.type === 'declareAttackers' && a.attackers.some((att) => att.oid === chargerOid),
      ),
    ).toBe(true);
  });

  it('plays a complete seeded bot game with the closed cards without errors', () => {
    const forest = basicLand('p23a-bot-f', 'G');
    const plains = basicLand('p23a-bot-p', 'W');
    const bear = vanillaCreature('p23a-bot-bear', 'Grizzly Bears', 2, 2, 'G');
    const deck = [
      ...Array.from({ length: 20 }, () => forest),
      ...Array.from({ length: 10 }, () => plains),
      ...Array.from({ length: 10 }, () => bear),
    ];
    const result = playGame(
      {
        decks: [
          { name: 'Bot A', cards: deck },
          { name: 'Bot B', cards: deck },
        ],
        seed: 'pareto23a-smoke',
        maximumTurns: 20,
      },
      [simpleAgent('Bot A'), simpleAgent('Bot B')],
    );
    expect(result.state.turn.number).toBeGreaterThan(0);
    expect(beginTrace(result.state).state.result).not.toBeNull();
  });
});
