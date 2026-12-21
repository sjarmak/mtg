import {
  mana,
  parseCard,
  type ArtifactCard,
  type CreatureCard,
  type InstantCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  beginTrace,
  concealedFrom,
  legalActions,
  lookupObject,
  placeCounters,
  scenario,
  seatState,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const SET = { code: 'W1C', collectorNumber: 1 };

function passUntilPausedOrEmpty(cur: ReduceResult): ReduceResult {
  let current = cur;
  for (let i = 0; i < 40; i += 1) {
    if (current.state.stack.length === 0 || current.state.turn.awaiting !== null) break;
    const pass = legalActions(current.state).find((a) => a.type === 'passPriority');
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

function advanceToStep(
  cur: ReduceResult,
  targetStep: GameState['turn']['step'],
  targetActive?: 0 | 1,
): ReduceResult {
  let current = cur;
  for (let i = 0; i < 60; i += 1) {
    if (
      current.state.turn.step === targetStep &&
      (targetActive === undefined || current.state.turn.active === targetActive)
    ) {
      return current;
    }
    const actions = legalActions(current.state);
    const pass =
      actions.find((a) => a.type === 'passPriority') ??
      actions.find((a) => a.type === 'declareAttackers' && a.attackers.length === 0) ??
      actions.find((a) => a.type === 'declareBlockers' && a.blocks.length === 0);
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

describe('Wave 1 interactive resolution choices', () => {
  it('putCardFromHandOntoBattlefield: lets player choose among matching cards or decline', () => {
    const caller = parseCard({
      kind: 'creature',
      id: 'w1-caller',
      name: 'Test Caller',
      manaCost: mana({ generic: 3, G: 1 }),
      colors: ['G'],
      subtypes: ['Elf'],
      power: 1,
      toughness: 1,
      keywords: [],
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ G: 1 }), tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'putCardFromHandOntoBattlefield',
              filter: { cardTypes: ['creature'] },
              optional: true,
            },
          ],
        },
      ],
    }) as CreatureCard;

    const small = creature('Small Elf', 2, 2, { cost: { G: 1 } });
    const big = creature('Big Beast', 6, 6, { cost: { generic: 4, G: 2 } });

    const base = scenario({
      seed: 'w1-hand-put',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: caller, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      hands: [[small, big, ISLAND], []],
      libraries: [
        [ISLAND, ISLAND],
        [ISLAND, ISLAND],
      ],
    });

    const callerOid = oidOf(base.state, 'Test Caller');
    const act = legalActions(base.state).find((a) => a.type === 'activateAbility' && a.oid === callerOid);
    expect(act).toBeDefined();

    const paused = passUntilPausedOrEmpty(apply(base, act!));
    expect(paused.state.turn.awaiting).toBe('resolutionChoice');
    expect(paused.state.pendingResolutionChoice?.options).toContain('decline');
    // Only the 2 creatures should be offered, not the Island
    const handOpts = paused.state.pendingResolutionChoice?.options.filter((o) => o.startsWith('hand:')) ?? [];
    expect(handOpts.length).toBe(2);

    // Branch A: choose the smaller creature explicitly (not blind highest-MV)
    const smallOid = handOidOf(paused.state, 0, 'Small Elf');
    const pickSmall = legalActions(paused.state).find(
      (a) => a.type === 'answerResolutionChoice' && a.option === `hand:${smallOid}`,
    );
    expect(pickSmall).toBeDefined();
    const afterSmall = passUntilPausedOrEmpty(apply(paused, pickSmall!));
    expect(
      afterSmall.state.battlefield.some(
        (id) => lookupObject(afterSmall.state.objects, id)?.card.name === 'Small Elf',
      ),
    ).toBe(true);
    expect(
      afterSmall.state.battlefield.some(
        (id) => lookupObject(afterSmall.state.objects, id)?.card.name === 'Big Beast',
      ),
    ).toBe(false);

    // Branch B: decline leaves both creatures in hand
    const decline = legalActions(paused.state).find(
      (a) => a.type === 'answerResolutionChoice' && a.option === 'decline',
    );
    expect(decline).toBeDefined();
    const afterDecline = passUntilPausedOrEmpty(apply(paused, decline!));
    expect(afterDecline.state.players[0].hand.length).toBe(3);
  });

  it('putCreatureFromHandMatchingChargeCounters: lets player choose creature with matching MV or decline', () => {
    const vial = parseCard({
      kind: 'artifact',
      id: 'w1-vial',
      name: 'Test Vial',
      manaCost: mana({ generic: 1 }),
      colors: [],
      subtypes: [],
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'putCreatureFromHandMatchingChargeCounters' }],
        },
      ],
    }) as ArtifactCard;

    const twoDropA = creature('First Two-Drop', 2, 1, { cost: { generic: 1, W: 1 } });
    const twoDropB = creature('Second Two-Drop', 1, 3, { cost: { U: 2 } });
    const threeDrop = creature('Three-Drop', 3, 3, { cost: { generic: 2, G: 1 } });

    const rawBase = scenario({
      seed: 'w1-vial',
      active: 0,
      step: 'precombatMain',
      battlefield: [{ card: vial, controller: 0 }],
      hands: [[twoDropA, twoDropB, threeDrop], []],
      libraries: [
        [ISLAND, ISLAND],
        [ISLAND, ISLAND],
      ],
    });

    const vialOid = oidOf(rawBase.state, 'Test Vial');
    const base = placeCounters(beginTrace(rawBase.state), vialOid, 'charge', 2);
    const act = legalActions(base.state).find((a) => a.type === 'activateAbility' && a.oid === vialOid);
    const paused = passUntilPausedOrEmpty(apply(base, act!));
    expect(paused.state.turn.awaiting).toBe('resolutionChoice');

    const secondOid = handOidOf(paused.state, 0, 'Second Two-Drop');
    const pickSecond = legalActions(paused.state).find(
      (a) => a.type === 'answerResolutionChoice' && a.option === `hand:${secondOid}`,
    );
    expect(pickSecond).toBeDefined();
    expect(paused.state.pendingResolutionChoice?.options).toContain('decline');
    // Three-drop must not be offered
    const threeOid = handOidOf(paused.state, 0, 'Three-Drop');
    expect(paused.state.pendingResolutionChoice?.options).not.toContain(`hand:${threeOid}`);

    const after = passUntilPausedOrEmpty(apply(paused, pickSecond!));
    expect(
      after.state.battlefield.some(
        (id) => lookupObject(after.state.objects, id)?.card.name === 'Second Two-Drop',
      ),
    ).toBe(true);
    expect(
      after.state.battlefield.some(
        (id) => lookupObject(after.state.objects, id)?.card.name === 'First Two-Drop',
      ),
    ).toBe(false);
  });

  it('putCardFromHandWithDelayedSacrifice: lets player choose creature and sacrifices it at end step', () => {
    const breach = parseCard({
      kind: 'instant',
      id: 'w1-breach',
      name: 'Test Breach',
      manaCost: mana({ generic: 4, R: 1 }),
      colors: ['R'],
      rarity: 'rare',
      set: SET,
      effects: [
        {
          kind: 'putCardFromHandWithDelayedSacrifice',
          filter: { cardTypes: ['creature'] },
          optional: true,
        },
      ],
    }) as InstantCard;

    const alpha = creature('Alpha Giant', 3, 3, { cost: { generic: 2, R: 1 } });
    const omega = creature('Omega Titan', 7, 7, { cost: { generic: 6, R: 2 } });

    const base = scenario({
      seed: 'w1-breach',
      active: 0,
      step: 'precombatMain',
      battlefield: [MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN].map((card) => ({
        card,
        controller: 0 as const,
      })),
      hands: [[breach, alpha, omega], []],
      libraries: [
        [MOUNTAIN, MOUNTAIN],
        [MOUNTAIN, MOUNTAIN],
      ],
    });

    const cast = legalActions(base.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(base.state, 0, 'Test Breach'),
    );
    const paused = passUntilPausedOrEmpty(apply(base, cast!));
    expect(paused.state.turn.awaiting).toBe('resolutionChoice');

    const alphaOid = handOidOf(paused.state, 0, 'Alpha Giant');
    const pickAlpha = legalActions(paused.state).find(
      (a) => a.type === 'answerResolutionChoice' && a.option === `hand:${alphaOid}`,
    );
    const afterPut = passUntilPausedOrEmpty(apply(paused, pickAlpha!));
    expect(
      afterPut.state.battlefield.some(
        (id) => lookupObject(afterPut.state.objects, id)?.card.name === 'Alpha Giant',
      ),
    ).toBe(true);

    const atEnd = advanceToStep(afterPut, 'end', 0);
    expect(
      atEnd.state.battlefield.some(
        (id) => lookupObject(atEnd.state.objects, id)?.card.name === 'Alpha Giant',
      ),
    ).toBe(false);
  });

  it('putLandFromHandOntoBattlefieldOptional: lets player pick which land or decline', () => {
    const spiral = parseCard({
      kind: 'instant',
      id: 'w1-spiral',
      name: 'Test Spiral',
      manaCost: mana({ G: 1, U: 1 }),
      colors: ['G', 'U'],
      rarity: 'common',
      set: SET,
      effects: [
        { kind: 'drawCards', count: 1, target: { kind: 'noTarget' } },
        { kind: 'putLandFromHandOntoBattlefieldOptional' },
      ],
    }) as InstantCard;

    const base = scenario({
      seed: 'w1-spiral',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: FOREST, controller: 0 },
        { card: ISLAND, controller: 0 },
      ],
      hands: [[spiral, PLAINS, SWAMP], []],
      libraries: [
        [MOUNTAIN, FOREST],
        [ISLAND, ISLAND],
      ],
    });

    const cast = legalActions(base.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(base.state, 0, 'Test Spiral'),
    );
    const paused = passUntilPausedOrEmpty(apply(base, cast!));
    expect(paused.state.turn.awaiting).toBe('resolutionChoice');

    // Player drew Mountain, plus had Plains and Swamp in hand -> all 3 lands offered + decline
    const swampOid = handOidOf(paused.state, 0, 'Swamp');
    const pickSwamp = legalActions(paused.state).find(
      (a) => a.type === 'answerResolutionChoice' && a.option === `hand:${swampOid}`,
    );
    expect(pickSwamp).toBeDefined();
    const afterSwamp = passUntilPausedOrEmpty(apply(paused, pickSwamp!));
    expect(
      afterSwamp.state.battlefield.some(
        (id) => lookupObject(afterSwamp.state.objects, id)?.card.name === 'Swamp',
      ),
    ).toBe(true);
  });

  it('lookAtTopThreeOneHandOneTopOneBottom: pauses for hand pick and top pick while keeping library hidden from opponent', () => {
    const telling = parseCard({
      kind: 'instant',
      id: 'w1-telling',
      name: 'Test Telling',
      manaCost: mana({ generic: 1, U: 1 }),
      colors: ['U'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'lookAtTopThreeOneHandOneTopOneBottom' }],
    }) as InstantCard;

    const base = scenario({
      seed: 'w1-telling',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
      ],
      hands: [[telling], []],
      libraries: [
        [PLAINS, SWAMP, MOUNTAIN, FOREST],
        [ISLAND, ISLAND],
      ],
    });

    const cast = legalActions(base.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(base.state, 0, 'Test Telling'),
    );
    const paused1 = passUntilPausedOrEmpty(apply(base, cast!));
    expect(paused1.state.turn.awaiting).toBe('resolutionChoice');

    // Visibility: chooser sees all 3 top-library cards; opponent sees them concealed and sees no pendingResolutionChoice
    const chooserHidden = concealedFrom(paused1.state, 0);
    const oppHidden = concealedFrom(paused1.state, 1);
    for (const oid of paused1.state.players[0].library.slice(0, 3)) {
      expect(chooserHidden.has(oid)).toBe(false);
      expect(oppHidden.has(oid)).toBe(true);
    }
    expect(seatState(paused1.state, 1, 'test').pendingResolutionChoice).toBeUndefined();

    // Pick Mountain (3rd card) into hand
    const mountainOid = paused1.state.players[0].library[2]!;
    expect(lookupObject(paused1.state.objects, mountainOid)?.card.name).toBe('Mountain');
    const paused2 = apply(paused1, {
      type: 'answerResolutionChoice',
      player: 0,
      option: `hand:${mountainOid}`,
    });
    expect(paused2.state.turn.awaiting).toBe('resolutionChoice');

    // Pick Swamp (originally 2nd card) on top -> Plains goes to bottom
    const swampOid = paused2.state.players[0].library[1]!;
    expect(lookupObject(paused2.state.objects, swampOid)?.card.name).toBe('Swamp');
    const done = passUntilPausedOrEmpty(
      apply(paused2, { type: 'answerResolutionChoice', player: 0, option: `top:${swampOid}` }),
    );
    expect(
      done.state.players[0].hand.some((id) => lookupObject(done.state.objects, id)?.card.name === 'Mountain'),
    ).toBe(true);
    const finalLib = done.state.players[0].library;
    expect(lookupObject(done.state.objects, finalLib[0]!)?.card.name).toBe('Swamp');
    expect(lookupObject(done.state.objects, finalLib[finalLib.length - 1]!)?.card.name).toBe('Plains');
  });

  it('mayPutCardFromHandOnBottomThenDraw: lets player choose card or decline without drawing', () => {
    const prophecy = parseCard({
      kind: 'sorcery',
      id: 'w1-prophecy',
      name: 'Test Bottom Draw',
      manaCost: mana({ generic: 1, R: 1 }),
      colors: ['R'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'mayPutCardFromHandOnBottomThenDraw', count: 1 }],
    }) as SorceryCard;

    const base = scenario({
      seed: 'w1-prophecy',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
      hands: [[prophecy, PLAINS, SWAMP], []],
      libraries: [
        [FOREST, ISLAND],
        [ISLAND, ISLAND],
      ],
    });

    const cast = legalActions(base.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(base.state, 0, 'Test Bottom Draw'),
    );
    const paused = passUntilPausedOrEmpty(apply(base, cast!));
    expect(paused.state.turn.awaiting).toBe('resolutionChoice');

    // Decline -> neither puts on bottom nor draws
    const declined = passUntilPausedOrEmpty(
      apply(paused, { type: 'answerResolutionChoice', player: 0, option: 'decline' }),
    );
    expect(declined.state.players[0].hand.length).toBe(2);
    expect(lookupObject(declined.state.objects, declined.state.players[0].library[0]!)?.card.name).toBe(
      'Forest',
    );

    // Choose Plains -> Plains goes to bottom, draws Forest
    const plainsOid = handOidOf(paused.state, 0, 'Plains');
    const accepted = passUntilPausedOrEmpty(
      apply(paused, { type: 'answerResolutionChoice', player: 0, option: `hand:${plainsOid}` }),
    );
    expect(
      accepted.state.players[0].hand.some(
        (id) => lookupObject(accepted.state.objects, id)?.card.name === 'Forest',
      ),
    ).toBe(true);
    const lib = accepted.state.players[0].library;
    expect(lookupObject(accepted.state.objects, lib[lib.length - 1]!)?.card.name).toBe('Plains');
  });

  it('millThenOpponentReturnsNonlandFromYourGraveyardToHand: opponent chooses among multiple nonlands', () => {
    const millReturn = parseCard({
      kind: 'creature',
      id: 'w1-tas',
      name: 'Test Delver',
      manaCost: mana({ generic: 5, B: 1 }),
      colors: ['B'],
      subtypes: ['Human'],
      power: 4,
      toughness: 5,
      keywords: [],
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ G: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [{ kind: 'millThenOpponentReturnsNonlandFromYourGraveyardToHand', millCount: 2 }],
        },
      ],
    }) as CreatureCard;

    const weakCard = creature('Weak Goblin', 1, 1, { cost: { R: 1 } });
    const strongCard = creature('Strong Dragon', 5, 5, { cost: { generic: 4, R: 2 } });

    const base = scenario({
      seed: 'w1-tas',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: millReturn, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      graveyards: [[strongCard], []],
      libraries: [
        [weakCard, ISLAND, ISLAND],
        [ISLAND, ISLAND],
      ],
    });

    const srcOid = oidOf(base.state, 'Test Delver');
    const act = legalActions(base.state).find((a) => a.type === 'activateAbility' && a.oid === srcOid);
    const paused = passUntilPausedOrEmpty(apply(base, act!));

    expect(paused.state.turn.awaiting).toBe('resolutionChoice');
    expect(paused.state.turn.awaitingPlayer).toBe(1);

    const weakGyOid = paused.state.players[0].graveyard.find(
      (id) => lookupObject(paused.state.objects, id)?.card.name === 'Weak Goblin',
    )!;
    const after = passUntilPausedOrEmpty(
      apply(paused, { type: 'answerResolutionChoice', player: 1, option: `gy:${weakGyOid}` }),
    );
    expect(
      after.state.players[0].hand.some(
        (id) => lookupObject(after.state.objects, id)?.card.name === 'Weak Goblin',
      ),
    ).toBe(true);
    expect(
      after.state.players[0].graveyard.some(
        (id) => lookupObject(after.state.objects, id)?.card.name === 'Strong Dragon',
      ),
    ).toBe(true);
  });

  it('chooseUpToOneCreatureDestroyRest: lets player choose any creature to spare or destroy all', () => {
    const sweep = parseCard({
      kind: 'sorcery',
      id: 'w1-sweep',
      name: 'Test Blast',
      manaCost: mana({ generic: 4, W: 1, B: 1, G: 1 }),
      colors: ['W', 'B', 'G'],
      rarity: 'rare',
      set: SET,
      effects: [{ kind: 'chooseUpToOneCreatureDestroyRest' }],
    }) as SorceryCard;

    const small = creature('Kept Bird', 1, 1, { cost: { W: 1 } });
    const big = creature('Lost Wurm', 6, 6, { cost: { generic: 4, G: 2 } });
    const opp = creature('Opp Bear', 2, 2, { cost: { generic: 1, G: 1 } });

    const base = scenario({
      seed: 'w1-blast',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: small, controller: 0 },
        { card: big, controller: 0 },
        { card: opp, controller: 1 },
      ],
      hands: [[sweep], []],
      libraries: [
        [PLAINS, PLAINS],
        [ISLAND, ISLAND],
      ],
    });

    const cast = legalActions(base.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(base.state, 0, 'Test Blast'),
    );
    const paused = passUntilPausedOrEmpty(apply(base, cast!));
    expect(paused.state.turn.awaiting).toBe('resolutionChoice');

    // Player chooses to spare the smaller utility creature instead of blind P+T sort
    const keptOid = oidOf(paused.state, 'Kept Bird');
    const keptRes = passUntilPausedOrEmpty(
      apply(paused, { type: 'answerResolutionChoice', player: 0, option: `keep:${keptOid}` }),
    );
    expect(
      keptRes.state.battlefield.some(
        (id) => lookupObject(keptRes.state.objects, id)?.card.name === 'Kept Bird',
      ),
    ).toBe(true);
    expect(
      keptRes.state.battlefield.some(
        (id) => lookupObject(keptRes.state.objects, id)?.card.name === 'Lost Wurm',
      ),
    ).toBe(false);
    expect(
      keptRes.state.battlefield.some(
        (id) => lookupObject(keptRes.state.objects, id)?.card.name === 'Opp Bear',
      ),
    ).toBe(false);

    // Or choose none ("decline") -> destroys all creatures
    const noneRes = passUntilPausedOrEmpty(
      apply(paused, { type: 'answerResolutionChoice', player: 0, option: 'decline' }),
    );
    expect(
      noneRes.state.battlefield.some(
        (id) => lookupObject(noneRes.state.objects, id)?.card.kind === 'creature',
      ),
    ).toBe(false);
  });
});
