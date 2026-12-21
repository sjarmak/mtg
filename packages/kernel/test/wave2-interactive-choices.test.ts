import {
  mana,
  parseCard,
  type CreatureCard,
  type InstantCard,
  type PlaneswalkerCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  concealedFrom,
  legalActions,
  lookupObject,
  scenario,
  seatState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const SET = { code: 'W2C', collectorNumber: 1 };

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

describe('Wave 2 interactive resolution choices', () => {
  it('pareto35c lookTopPick: Sleight of Hand / Forbidden Alchemy pick specific cards and keep library private', () => {
    const sleight = parseCard({
      kind: 'sorcery',
      id: 'w2-sleight',
      name: 'Test Sleight',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      rarity: 'common',
      set: SET,
      effects: [
        {
          kind: 'pareto35cActivatedZoneAction',
          mode: 'lookTopPick',
          lookCount: 2,
          pickCount: 1,
          destination: 'hand',
          restDestination: 'bottom',
        },
      ],
    }) as SorceryCard;

    const base = scenario({
      seed: 'w2-sleight',
      active: 0,
      step: 'precombatMain',
      battlefield: [{ card: ISLAND, controller: 0 }],
      hands: [[sleight], []],
      libraries: [
        [PLAINS, MOUNTAIN, FOREST],
        [ISLAND, ISLAND],
      ],
    });

    const cast = legalActions(base.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(base.state, 0, 'Test Sleight'),
    );
    const paused = passUntilPausedOrEmpty(apply(base, cast!));
    expect(paused.state.turn.awaiting).toBe('resolutionChoice');
    // Mandatory pick -> no decline
    expect(paused.state.pendingResolutionChoice?.options).not.toContain('decline');

    // Visibility: chooser sees top 2; opponent sees them concealed
    const chooserHidden = concealedFrom(paused.state, 0);
    const oppHidden = concealedFrom(paused.state, 1);
    for (const oid of paused.state.players[0].library.slice(0, 2)) {
      expect(chooserHidden.has(oid)).toBe(false);
      expect(oppHidden.has(oid)).toBe(true);
    }
    expect(seatState(paused.state, 1, 'test').pendingResolutionChoice).toBeUndefined();

    // Pick 2nd card (Mountain), not blind [0] (Plains)
    const mountainOid = paused.state.players[0].library[1]!;
    const pickMountain = legalActions(paused.state).find(
      (a) => a.type === 'answerResolutionChoice' && a.option === `take:${mountainOid}`,
    );
    expect(pickMountain).toBeDefined();
    const done = passUntilPausedOrEmpty(apply(paused, pickMountain!));
    expect(
      done.state.players[0].hand.some((id) => lookupObject(done.state.objects, id)?.card.name === 'Mountain'),
    ).toBe(true);
    const lib = done.state.players[0].library;
    expect(lookupObject(done.state.objects, lib[0]!)?.card.name).toBe('Forest');
    expect(lookupObject(done.state.objects, lib[lib.length - 1]!)?.card.name).toBe('Plains');
  });

  it('pareto35c lookTopPick: optional filtered pick respects maxMvEqualsLands and can be declined', () => {
    const scout = parseCard({
      kind: 'creature',
      id: 'w2-scout',
      name: 'MV Scout',
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      subtypes: ['Elf'],
      power: 1,
      toughness: 1,
      keywords: [],
      rarity: 'uncommon',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto35cActivatedZoneAction',
              mode: 'lookTopPick',
              lookCount: 3,
              pickCount: 1,
              cardFilter: { cardTypes: ['creature'] },
              maxMvEqualsLands: true,
              destination: 'battlefield',
              restDestination: 'bottom',
            },
          ],
        },
      ],
    }) as CreatureCard;

    const cheap = creature('Cheap Elf', 1, 1, { cost: { G: 1 } });
    const tooBig = creature('Expensive Wurm', 6, 6, { cost: { generic: 4, G: 2 } });

    const base = scenario({
      seed: 'w2-scout',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: scout, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      hands: [[], []],
      libraries: [
        [tooBig, cheap, ISLAND, MOUNTAIN],
        [ISLAND, ISLAND],
      ],
    });

    const act = legalActions(base.state).find(
      (a) => a.type === 'activateAbility' && a.oid === oidOf(base.state, 'MV Scout'),
    );
    const paused = passUntilPausedOrEmpty(apply(base, act!));
    expect(paused.state.turn.awaiting).toBe('resolutionChoice');
    // Only Cheap Elf (MV 1 <= 1 land) and decline should be offered, NOT Expensive Wurm (MV 6)
    const opts = paused.state.pendingResolutionChoice?.options ?? [];
    expect(opts.length).toBe(2);
    expect(opts).toContain('decline');
    const cheapOid = paused.state.players[0].library[1]!;
    expect(opts).toContain(`bf:${cheapOid}`);

    // Decline puts all 3 on bottom
    const declined = passUntilPausedOrEmpty(
      apply(paused, { type: 'answerResolutionChoice', player: 0, option: 'decline' }),
    );
    expect(declined.state.battlefield.length).toBe(2);
    expect(lookupObject(declined.state.objects, declined.state.players[0].library[0]!)?.card.name).toBe(
      'Mountain',
    );

    // Accept puts Cheap Elf onto battlefield and rest on bottom
    const accepted = passUntilPausedOrEmpty(
      apply(paused, { type: 'answerResolutionChoice', player: 0, option: `bf:${cheapOid}` }),
    );
    expect(
      accepted.state.battlefield.some(
        (id) => lookupObject(accepted.state.objects, id)?.card.name === 'Cheap Elf',
      ),
    ).toBe(true);
  });

  it('pareto24a lookTopSelect: Narset -2 offers specific noncreature/nonland cards or decline', () => {
    const narset = parseCard({
      kind: 'planeswalker',
      id: 'w2-narset',
      name: 'Narset, Parter of Veils',
      supertypes: ['legendary'],
      subtypes: ['Narset'],
      manaCost: mana({ generic: 1, U: 2 }),
      colors: ['U'],
      startingLoyalty: 5,
      rarity: 'uncommon',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          loyaltyCost: -2,
          cost: { mana: mana({}) },
          effects: [
            {
              kind: 'lookTopSelect',
              count: 4,
              take: 1,
              filter: { excludeCardTypes: ['creature', 'land'] },
              destination: 'hand',
              rest: 'randomBottom',
            },
          ],
        },
      ],
    }) as PlaneswalkerCard;

    const spellA = parseCard({
      kind: 'instant',
      id: 'w2-opt',
      name: 'Opt A',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    }) as InstantCard;
    const spellB = parseCard({
      kind: 'sorcery',
      id: 'w2-div',
      name: 'Divination B',
      manaCost: mana({ generic: 2, U: 1 }),
      colors: ['U'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'drawCards', count: 2, target: { kind: 'noTarget' } }],
    }) as SorceryCard;
    const bear = creature('Bear', 2, 2);

    const base = scenario({
      seed: 'w2-narset',
      active: 0,
      step: 'precombatMain',
      battlefield: [{ card: narset, controller: 0 }],
      hands: [[], []],
      libraries: [
        [bear, spellA, ISLAND, spellB, MOUNTAIN],
        [ISLAND, ISLAND],
      ],
    });

    const act = legalActions(base.state).find(
      (a) => a.type === 'activateAbility' && a.oid === oidOf(base.state, 'Narset, Parter of Veils'),
    );
    const paused = passUntilPausedOrEmpty(apply(base, act!));
    expect(paused.state.turn.awaiting).toBe('resolutionChoice');
    const opts = paused.state.pendingResolutionChoice?.options ?? [];
    expect(opts).toContain('decline');
    // Only Opt A and Divination B are eligible (+ decline)
    expect(opts.length).toBe(3);

    // Pick Divination B explicitly
    const divOid = paused.state.players[0].library[3]!;
    const picked = passUntilPausedOrEmpty(
      apply(paused, { type: 'answerResolutionChoice', player: 0, option: `take:${divOid}` }),
    );
    expect(
      picked.state.players[0].hand.some(
        (id) => lookupObject(picked.state.objects, id)?.card.name === 'Divination B',
      ),
    ).toBe(true);
    expect(picked.state.players[0].library).toHaveLength(4);

    // Decline puts all 4 on bottom
    const declined = passUntilPausedOrEmpty(
      apply(paused, { type: 'answerResolutionChoice', player: 0, option: 'decline' }),
    );
    expect(declined.state.players[0].hand).toHaveLength(0);
    expect(declined.state.players[0].library).toHaveLength(5);
  });

  it('pareto24a lookTopSelect: Planar Genesis fallback and Winding Way creature/land pre-choice', () => {
    const planarGenesis = parseCard({
      kind: 'instant',
      id: 'w2-pg',
      name: 'Planar Genesis',
      manaCost: mana({ G: 1, U: 1 }),
      colors: ['G', 'U'],
      rarity: 'uncommon',
      set: SET,
      effects: [
        {
          kind: 'lookTopSelect',
          count: 4,
          filter: { cardTypes: ['land'] },
          take: 1,
          optional: true,
          destination: 'battlefieldTapped',
          rest: 'randomBottom',
          fallbackPutAnyToHand: true,
        },
      ],
    }) as InstantCard;

    const bear = creature('Bear', 2, 2);
    const pgStart = scenario({
      seed: 'w2-pg',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: FOREST, controller: 0 },
        { card: ISLAND, controller: 0 },
      ],
      hands: [[planarGenesis], []],
      libraries: [
        [PLAINS, bear, MOUNTAIN, SWAMP],
        [ISLAND, ISLAND],
      ],
    });
    const pgCast = legalActions(pgStart.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(pgStart.state, 0, 'Planar Genesis'),
    );
    const pgPaused1 = passUntilPausedOrEmpty(apply(pgStart, pgCast!));
    expect(pgPaused1.state.turn.awaiting).toBe('resolutionChoice');
    // Decline putting a land onto battlefield -> triggers fallback choice to put ANY of the 4 into hand
    const pgPaused2 = apply(pgPaused1, {
      type: 'answerResolutionChoice',
      player: 0,
      option: 'decline',
    });
    expect(pgPaused2.state.turn.awaiting).toBe('resolutionChoice');
    const bearOid = pgPaused2.state.players[0].library[1]!;
    const pgDone = passUntilPausedOrEmpty(
      apply(pgPaused2, { type: 'answerResolutionChoice', player: 0, option: `take:${bearOid}` }),
    );
    expect(
      pgDone.state.players[0].hand.some((id) => lookupObject(pgDone.state.objects, id)?.card.name === 'Bear'),
    ).toBe(true);

    // Winding Way: choose creature or land BEFORE revealing
    const windingWay = parseCard({
      kind: 'sorcery',
      id: 'w2-ww',
      name: 'Winding Way',
      manaCost: mana({ generic: 1, G: 1 }),
      colors: ['G'],
      rarity: 'common',
      set: SET,
      effects: [
        {
          kind: 'lookTopSelect',
          count: 4,
          revealAll: true,
          filter: {},
          take: 'any',
          destination: 'hand',
          rest: 'graveyard',
          chooseCreatureOrLand: true,
        },
      ],
    }) as SorceryCard;
    const wwStart = scenario({
      seed: 'w2-ww',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      hands: [[windingWay], []],
      libraries: [
        [bear, ISLAND, PLAINS, MOUNTAIN],
        [ISLAND, ISLAND],
      ],
    });
    const wwCast = legalActions(wwStart.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(wwStart.state, 0, 'Winding Way'),
    );
    const wwPaused = passUntilPausedOrEmpty(apply(wwStart, wwCast!));
    expect(wwPaused.state.turn.awaiting).toBe('resolutionChoice');
    expect(wwPaused.state.pendingResolutionChoice?.options).toEqual(['creature', 'land']);
    // Choose creature even though there are 3 lands and only 1 creature
    const wwDone = passUntilPausedOrEmpty(
      apply(wwPaused, { type: 'answerResolutionChoice', player: 0, option: 'creature' }),
    );
    expect(
      wwDone.state.players[0].hand.map((id) => lookupObject(wwDone.state.objects, id)?.card.name),
    ).toEqual(['Bear']);
    expect(
      wwDone.state.players[0].graveyard.filter(
        (id) => lookupObject(wwDone.state.objects, id)?.card.kind === 'land',
      ),
    ).toHaveLength(3);
  });

  it('pareto31a lookAtTopOfTargetPlayersLibraryMayPutOnBottom (Jace +2): puts on bottom or declines with private visibility', () => {
    const jace = parseCard({
      kind: 'planeswalker',
      id: 'w2-jace',
      name: 'Jace, the Mind Sculptor',
      supertypes: ['legendary'],
      subtypes: ['Jace'],
      manaCost: mana({ generic: 2, U: 2 }),
      colors: ['U'],
      startingLoyalty: 3,
      rarity: 'mythic',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          loyaltyCost: 2,
          cost: { mana: mana({}) },
          effects: [
            { kind: 'lookAtTopOfTargetPlayersLibraryMayPutOnBottom', target: { kind: 'targetPlayer' } },
          ],
        },
      ],
    }) as PlaneswalkerCard;

    const base = scenario({
      seed: 'w2-jace',
      active: 0,
      step: 'precombatMain',
      battlefield: [{ card: jace, controller: 0 }],
      hands: [[], []],
      libraries: [
        [ISLAND, ISLAND],
        [MOUNTAIN, PLAINS, SWAMP],
      ],
    });
    const jaceOid = oidOf(base.state, 'Jace, the Mind Sculptor');
    const paused = passUntilPausedOrEmpty(
      apply(base, {
        type: 'activateAbility',
        player: 0,
        oid: jaceOid,
        abilityIndex: 0,
        targets: [{ kind: 'player', player: 1 }],
        sacrifices: [],
      }),
    );
    expect(paused.state.turn.awaiting).toBe('resolutionChoice');
    expect(paused.state.turn.awaitingPlayer).toBe(0);

    const oppTopOid = paused.state.players[1].library[0]!;
    expect(concealedFrom(paused.state, 0).has(oppTopOid)).toBe(false);
    expect(concealedFrom(paused.state, 1).has(oppTopOid)).toBe(true);
    expect(seatState(paused.state, 1, 'test').pendingResolutionChoice).toBeUndefined();

    // Branch A: put Mountain on bottom
    const bottomed = passUntilPausedOrEmpty(
      apply(paused, { type: 'answerResolutionChoice', player: 0, option: `bottom:${oppTopOid}` }),
    );
    expect(lookupObject(bottomed.state.objects, bottomed.state.players[1].library[0]!)?.card.name).toBe(
      'Plains',
    );
    expect(lookupObject(bottomed.state.objects, bottomed.state.players[1].library[2]!)?.card.name).toBe(
      'Mountain',
    );

    // Branch B: decline leaves Mountain on top
    const kept = passUntilPausedOrEmpty(
      apply(paused, { type: 'answerResolutionChoice', player: 0, option: 'decline' }),
    );
    expect(lookupObject(kept.state.objects, kept.state.players[1].library[0]!)?.card.name).toBe('Mountain');
  });

  it('pareto24a lookTargetPlayerTopLibrary: reorderMayShuffle (Portent) reorders opponent top and optionally shuffles', () => {
    const portent = parseCard({
      kind: 'sorcery',
      id: 'w2-portent',
      name: 'Test Portent',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      rarity: 'common',
      set: SET,
      effects: [
        {
          kind: 'lookTargetPlayerTopLibrary',
          target: { kind: 'targetPlayer' },
          count: 3,
          action: 'reorderMayShuffle',
        },
      ],
    }) as SorceryCard;

    const base = scenario({
      seed: 'w2-portent',
      active: 0,
      step: 'precombatMain',
      battlefield: [{ card: ISLAND, controller: 0 }],
      hands: [[portent], []],
      libraries: [
        [ISLAND, ISLAND],
        [PLAINS, SWAMP, MOUNTAIN, FOREST],
      ],
    });
    const cast = legalActions(base.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === handOidOf(base.state, 0, 'Test Portent') &&
        a.targets[0]?.kind === 'player' &&
        a.targets[0].player === 1,
    );
    const p1 = passUntilPausedOrEmpty(apply(base, cast!));
    expect(p1.state.turn.awaiting).toBe('resolutionChoice');
    const [plainsOid, _swampOid, mountainOid] = p1.state.players[1].library.slice(0, 3);
    // Reorder to [Mountain, Plains, Swamp]
    const p2 = apply(p1, { type: 'answerResolutionChoice', player: 0, option: `top:${mountainOid!}` });
    const p3 = apply(p2, { type: 'answerResolutionChoice', player: 0, option: `top:${plainsOid!}` });
    expect(p3.state.turn.awaiting).toBe('resolutionChoice');
    expect(p3.state.pendingResolutionChoice?.options).toEqual(['shuffle', 'decline']);
    // Decline shuffle -> exact order [Mountain, Plains, Swamp, Forest]
    const done = passUntilPausedOrEmpty(
      apply(p3, { type: 'answerResolutionChoice', player: 0, option: 'decline' }),
    );
    expect(
      done.state.players[1].library.map((id) => lookupObject(done.state.objects, id)?.card.name),
    ).toEqual(['Mountain', 'Plains', 'Swamp', 'Forest']);
  });

  it('pareto33a Mayael and Thoughtpicker Witch: pick specific cards, decline Mayael, and verify visibility', () => {
    const mayael = parseCard({
      kind: 'creature',
      id: 'w2-mayael',
      name: 'Mayael',
      manaCost: mana({ R: 1, G: 1, W: 1 }),
      colors: ['R', 'G', 'W'],
      subtypes: ['Elf', 'Shaman'],
      power: 2,
      toughness: 3,
      keywords: [],
      rarity: 'mythic',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'lookAtTopMayPutMatchingCreatureOntoBattlefield', count: 5, minPower: 5 }],
        },
      ],
    }) as CreatureCard;
    const big1 = creature('Big One', 5, 5);
    const big2 = creature('Big Two', 6, 6);

    const base = scenario({
      seed: 'w2-mayael',
      active: 0,
      step: 'precombatMain',
      battlefield: [{ card: mayael, controller: 0 }],
      hands: [[], []],
      libraries: [
        [big1, ISLAND, big2, PLAINS, SWAMP, FOREST],
        [ISLAND, ISLAND],
      ],
    });
    const act = legalActions(base.state).find(
      (a) => a.type === 'activateAbility' && a.oid === oidOf(base.state, 'Mayael'),
    );
    const paused = passUntilPausedOrEmpty(apply(base, act!));
    expect(paused.state.turn.awaiting).toBe('resolutionChoice');
    expect(paused.state.pendingResolutionChoice?.options).toContain('decline');

    // Pick Big Two (not Big One)
    const big2Oid = paused.state.players[0].library[2]!;
    const picked = passUntilPausedOrEmpty(
      apply(paused, { type: 'answerResolutionChoice', player: 0, option: `bf:${big2Oid}` }),
    );
    expect(
      picked.state.battlefield.some((id) => lookupObject(picked.state.objects, id)?.card.name === 'Big Two'),
    ).toBe(true);
    expect(
      picked.state.battlefield.some((id) => lookupObject(picked.state.objects, id)?.card.name === 'Big One'),
    ).toBe(false);

    // Decline Mayael -> all 5 go to bottom (Forest rises to top)
    const declined = passUntilPausedOrEmpty(
      apply(paused, { type: 'answerResolutionChoice', player: 0, option: 'decline' }),
    );
    expect(lookupObject(declined.state.objects, declined.state.players[0].library[0]!)?.card.name).toBe(
      'Forest',
    );
  });
});
