/**
 * CR 702.66 (Delve): generic casting cost payment by exiling distinct cards from
 * the caster's own graveyard, computed strictly after total casting cost
 * (including chosen X, alternative costs, cost increases like Thalia, and
 * reductions) and composable with Convoke without double-paying.
 */
import { describe, expect, it } from 'vitest';
import { basicLand, parseCard, renderOracleText, type Card } from '@mtg/dsl';
import {
  IllegalActionError,
  actionKey,
  getObject,
  legalActions,
  lookupObject,
  maxPayableX,
  objectId,
  pendingDecision,
  reduce,
  reduceAll,
  scenario,
  validateAction,
  type Action,
  type GameState,
  type ObjectId,
  type PlayerId,
} from '@mtg/kernel';
import { projectDecision } from '../src/backend-projection';
import { creature, FOREST, ISLAND, SWAMP } from './cards';
import { handOidOf } from './helpers';

const TREASURE_CRUISE = parseCard({
  kind: 'sorcery',
  id: 'tst-treasure-cruise',
  name: 'Treasure Cruise',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { generic: 7, U: 1 },
  colors: ['U'],
  delve: true,
  effects: [{ kind: 'drawCards', count: 3, target: { kind: 'noTarget' } }],
});

const EMPTY_THE_PITS = parseCard({
  kind: 'instant',
  id: 'tst-empty-the-pits',
  name: 'Empty the Pits',
  rarity: 'mythic',
  set: { code: 'TST', collectorNumber: 2 },
  manaCost: { hasX: true, xSymbols: 2, B: 4 },
  colors: ['B'],
  delve: true,
  printedKeywordReminders: ['delve'],
  effects: [
    {
      kind: 'createToken',
      count: { kind: 'chosenX' },
      token: {
        name: 'Zombie',
        subtypes: ['Zombie'],
        power: 2,
        toughness: 2,
        colors: ['B'],
        keywords: [],
        entersTapped: true,
      },
    },
  ],
});

const MURDEROUS_CUT = parseCard({
  kind: 'instant',
  id: 'tst-murderous-cut',
  name: 'Murderous Cut',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 3 },
  manaCost: { generic: 4, B: 1 },
  colors: ['B'],
  delve: true,
  effects: [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
});

const ONE_PIP_DELVE = parseCard({
  kind: 'sorcery',
  id: 'tst-one-pip-delve',
  name: 'Delve Cantrip',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 4 },
  manaCost: { generic: 0, U: 1 },
  colors: ['U'],
  delve: true,
  effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
});

const CONVOKE_DELVE_BEAST = parseCard({
  kind: 'creature',
  id: 'tst-convoke-delve-beast',
  name: 'Gravewood Titan',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 5 },
  manaCost: { generic: 4, G: 2 },
  colors: ['G'],
  subtypes: ['Beast'],
  power: 6,
  toughness: 6,
  convoke: true,
  delve: true,
});

const ALT_COST_DELVE = parseCard({
  kind: 'sorcery',
  id: 'tst-alt-cost-delve',
  name: 'Blood Delve',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 6 },
  manaCost: { generic: 3, B: 1 },
  colors: ['B'],
  delve: true,
  alternativeCost: { payLife: 4, sacrificeMatching: { count: 1, filter: { cardTypes: ['creature'] } } },
  effects: [{ kind: 'drawCards', count: 2, target: { kind: 'noTarget' } }],
});

const FLASHBACK_DELVE = parseCard({
  kind: 'sorcery',
  id: 'tst-flashback-delve',
  name: 'Echoing Cruise',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 12 },
  manaCost: { generic: 4, U: 1 },
  colors: ['U'],
  delve: true,
  flashback: { generic: 3, U: 1 },
  effects: [{ kind: 'drawCards', count: 2, target: { kind: 'noTarget' } }],
});

const THALIA = parseCard({
  kind: 'creature',
  id: 'tst-thalia',
  name: 'Thalia, Guardian of Thraben',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 7 },
  manaCost: { generic: 1, W: 1 },
  colors: ['W'],
  supertypes: ['legendary'],
  subtypes: ['Human', 'Soldier'],
  keywords: ['firstStrike'],
  power: 2,
  toughness: 1,
  abilities: [
    {
      kind: 'staticPlayerRule',
      rule: 'spellsCostMoreToCast',
      players: 'eachPlayer',
      costIncrease: 1,
      spellFilter: { excludeCardTypes: ['creature'] },
    },
  ],
});

const SPELL_REDUCER = parseCard({
  kind: 'creature',
  id: 'tst-spell-reducer',
  name: 'Goblin Electromancer',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 8 },
  manaCost: { U: 1, R: 1 },
  colors: ['U', 'R'],
  subtypes: ['Goblin', 'Wizard'],
  power: 2,
  toughness: 2,
  costReduction: { cardTypes: ['instant', 'sorcery'], amount: 2 },
});

const COUNTERSPELL = parseCard({
  kind: 'instant',
  id: 'tst-counterspell',
  name: 'Counterspell',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 9 },
  manaCost: { U: 2 },
  colors: ['U'],
  effects: [{ kind: 'counterSpell' }],
});

const GREEN_MANA_ELF = parseCard({
  kind: 'creature',
  id: 'tst-green-mana-elf',
  name: 'Llanowar Elves',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 10 },
  manaCost: { G: 1 },
  colors: ['G'],
  subtypes: ['Elf', 'Druid'],
  power: 1,
  toughness: 1,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: {}, tapSelf: true },
      effects: [{ kind: 'addMana', produces: ['G'], amount: 1 }],
    },
  ],
});

const PLAIN_SORCERY = parseCard({
  kind: 'sorcery',
  id: 'tst-plain-sorcery',
  name: 'Divination',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 11 },
  manaCost: { generic: 2, U: 1 },
  colors: ['U'],
  effects: [{ kind: 'drawCards', count: 2, target: { kind: 'noTarget' } }],
});

function distinctFodder(count: number, prefix = 'Fodder'): readonly Card[] {
  return Array.from({ length: count }, (_, index) => creature(`${prefix} ${String(index + 1)}`, 1, 1));
}

function lands(card: Card, count: number, controller: PlayerId) {
  return Array.from({ length: count }, () => ({ card, controller }));
}

function castsFor(state: GameState, oid: ObjectId) {
  return legalActions(state).filter(
    (action): action is Extract<Action, { type: 'castSpell' }> =>
      action.type === 'castSpell' && action.oid === oid,
  );
}

function resolveAll(state: GameState): GameState {
  let current = state;
  for (let step = 0; step < 20 && current.stack.length > 0; step += 1) {
    const decision = pendingDecision(current);
    if (decision === null) break;
    current = reduce(current, { type: 'passPriority', player: decision.player }).state;
  }
  return current;
}

describe('CR 702.66 Delve', () => {
  for (const seat of [0, 1] as const) {
    const opp: PlayerId = seat === 0 ? 1 : 0;

    it(`seat ${String(seat)}: offers mana-only, partial, and full generic Delve payments, and handles no graveyard vs plenty of fodder`, () => {
      const lib = Array.from({ length: 6 }, (_, i) => basicLand('Island', 'TST', 200 + i));
      const noGrave = scenario({
        active: seat,
        hands: seat === 0 ? [[TREASURE_CRUISE], []] : [[], [TREASURE_CRUISE]],
        libraries: [lib, lib],
        battlefield: [...lands(ISLAND, 8, seat)],
      });
      const cruiseNoGrave = handOidOf(noGrave.state, seat, 'Treasure Cruise');
      const noGraveCasts = castsFor(noGrave.state, cruiseNoGrave);
      expect(noGraveCasts).toHaveLength(1);
      expect(noGraveCasts[0]?.delve).toBeUndefined();

      const rich = scenario({
        active: seat,
        hands: seat === 0 ? [[TREASURE_CRUISE], []] : [[], [TREASURE_CRUISE]],
        graveyards:
          seat === 0
            ? [distinctFodder(9, 'S0'), distinctFodder(4, 'S1')]
            : [distinctFodder(4, 'S0'), distinctFodder(9, 'S1')],
        libraries: [lib, lib],
        battlefield: [...lands(ISLAND, 8, seat)],
      });
      const cruiseRich = handOidOf(rich.state, seat, 'Treasure Cruise');
      const richCasts = castsFor(rich.state, cruiseRich);
      const counts = new Set(richCasts.map((action) => action.delve?.length ?? 0));
      // Mana-only (0), partial (1..6), and full generic (7) are all legal; 8 and 9 exceed generic cost 7.
      expect(counts.has(0)).toBe(true);
      expect(counts.has(3)).toBe(true);
      expect(counts.has(7)).toBe(true);
      expect(counts.has(8)).toBe(false);
      expect(counts.has(9)).toBe(false);

      // Insufficient colored mana: 8 Forests + 9 graveyard cards still cannot pay {U}.
      const noBlue = scenario({
        active: seat,
        hands: seat === 0 ? [[TREASURE_CRUISE], []] : [[], [TREASURE_CRUISE]],
        graveyards: seat === 0 ? [distinctFodder(9), []] : [[], distinctFodder(9)],
        libraries: [lib, lib],
        battlefield: [...lands(FOREST, 8, seat)],
      });
      const cruiseNoBlue = handOidOf(noBlue.state, seat, 'Treasure Cruise');
      expect(castsFor(noBlue.state, cruiseNoBlue)).toEqual([]);

      // Visible payment in projected decision & deterministic replay for this seat.
      const partial = richCasts.find((action) => action.delve?.length === 4)!;
      const decision = pendingDecision(rich.state)!;
      const projected = projectDecision(rich.state, decision);
      const partialIndex = decision.options.findIndex((option) => actionKey(option) === actionKey(partial));
      expect(partialIndex).toBeGreaterThanOrEqual(0);
      expect(projected.options[partialIndex]?.text).toContain('delving ');

      const afterCast = reduce(rich.state, partial).state;
      const afterResolve = resolveAll(afterCast);
      for (const exiledOid of partial.delve!) {
        expect(lookupObject(afterResolve.objects, exiledOid)?.zone).toBe('exile');
      }
      expect(afterResolve.players[seat].hand).toHaveLength(3);
      expect(afterResolve.players[opp].graveyard).toHaveLength(4);

      // Deterministic replay yields identical zones and hand size.
      const replayed = reduceAll(rich.state, [
        partial,
        { type: 'passPriority', player: seat },
        { type: 'passPriority', player: opp },
      ]).state;
      expect(replayed.players[seat].hand).toEqual(afterResolve.players[seat].hand);
      expect(replayed.players[seat].graveyard).toEqual(afterResolve.players[seat].graveyard);
      expect(replayed.exile).toEqual(afterResolve.exile);
    });

    it(`seat ${String(seat)}: Thalia tax increases generic cost before Delve so Delve can pay the tax`, () => {
      const lib = Array.from({ length: 6 }, (_, i) => basicLand('Island', 'TST', 300 + i));
      // Treasure Cruise ({7}{U}) + Thalia (+{1}) = {8}{U}. 1 Island + 7 graveyard cards is one short!
      const taxedShort = scenario({
        active: seat,
        hands: seat === 0 ? [[TREASURE_CRUISE], []] : [[], [TREASURE_CRUISE]],
        graveyards: seat === 0 ? [distinctFodder(7), []] : [[], distinctFodder(7)],
        libraries: [lib, lib],
        battlefield: [{ card: THALIA, controller: opp }, ...lands(ISLAND, 1, seat)],
      });
      const cruiseShort = handOidOf(taxedShort.state, seat, 'Treasure Cruise');
      expect(castsFor(taxedShort.state, cruiseShort)).toEqual([]);

      // With 8 graveyard cards + 1 Island, Delve pays all {8} (including Thalia's {1} tax)!
      const taxedPayable = scenario({
        active: seat,
        hands: seat === 0 ? [[TREASURE_CRUISE], []] : [[], [TREASURE_CRUISE]],
        graveyards: seat === 0 ? [distinctFodder(8), []] : [[], distinctFodder(8)],
        libraries: [lib, lib],
        battlefield: [{ card: THALIA, controller: opp }, ...lands(ISLAND, 1, seat)],
      });
      const cruisePayable = handOidOf(taxedPayable.state, seat, 'Treasure Cruise');
      const casts = castsFor(taxedPayable.state, cruisePayable);
      expect(casts.length).toBeGreaterThan(0);
      expect(casts.every((action) => action.delve?.length === 8)).toBe(true);
      const resolved = resolveAll(reduce(taxedPayable.state, casts[0]!).state);
      expect(resolved.players[seat].hand).toHaveLength(3);
      expect(resolved.exile).toHaveLength(8);

      // Even a {U} spell with Delve (0 printed generic) gets {1} generic from Thalia, payable via Delve!
      const taxedCantrip = scenario({
        active: seat,
        hands: seat === 0 ? [[ONE_PIP_DELVE], []] : [[], [ONE_PIP_DELVE]],
        graveyards: seat === 0 ? [distinctFodder(2), []] : [[], distinctFodder(2)],
        libraries: [lib, lib],
        battlefield: [{ card: THALIA, controller: opp }, ...lands(ISLAND, 1, seat)],
      });
      const cantripOid = handOidOf(taxedCantrip.state, seat, 'Delve Cantrip');
      const cantripCasts = castsFor(taxedCantrip.state, cantripOid);
      expect(cantripCasts.length).toBeGreaterThan(0);
      expect(cantripCasts.every((action) => action.delve?.length === 1)).toBe(true);
    });
  }

  it('large graveyard (10 distinct cards) with 1 Island finds 7-card Delve casts without exhausting search budget', () => {
    const lib = Array.from({ length: 6 }, (_, i) => basicLand('Island', 'TST', 400 + i));
    const start = scenario({
      hands: [[TREASURE_CRUISE], []],
      graveyards: [distinctFodder(10, 'BigGY'), []],
      libraries: [lib, lib],
      battlefield: [...lands(ISLAND, 1, 0)],
    });
    const cruise = handOidOf(start.state, 0, 'Treasure Cruise');
    const casts = castsFor(start.state, cruise);
    expect(casts.length).toBeGreaterThan(0);
    expect(casts.every((action) => action.delve?.length === 7)).toBe(true);
    const after = resolveAll(reduce(start.state, casts[0]!).state);
    expect(after.players[0].hand).toHaveLength(3);
    expect(after.exile).toHaveLength(7);
  });

  it('chosen X cost (Empty the Pits {X}{X}{B}{B}{B}{B}) is computed before Delve and allows graveyard cards to pay X', () => {
    expect(renderOracleText(EMPTY_THE_PITS)).toBe(
      'Delve (Each card you exile from your graveyard while casting this spell pays for {1}.)\nCreate X tapped 2/2 black Zombie creature tokens.',
    );
    const start = scenario({
      hands: [[EMPTY_THE_PITS], []],
      graveyards: [distinctFodder(6, 'Pit'), []],
      battlefield: [...lands(SWAMP, 4, 0)],
    });
    const pits = handOidOf(start.state, 0, 'Empty the Pits');
    if (EMPTY_THE_PITS.kind !== 'instant') throw new Error('expected instant');
    expect(maxPayableX(start.state, 0, EMPTY_THE_PITS, pits)).toBe(3);

    const casts = castsFor(start.state, pits);
    const xs = new Set(casts.map((action) => action.x));
    expect([...xs].sort()).toEqual([0, 1, 2, 3]);
    // At X=0, generic cost is 0, so no cards may be delved.
    const x0 = casts.filter((action) => action.x === 0);
    expect(x0).toHaveLength(1);
    expect(x0[0]?.delve).toBeUndefined();
    // At X=3, total cost is {6}{B}{B}{B}{B}; with 4 Swamps, all 6 graveyard cards must be delved.
    const x3 = casts.find((action) => action.x === 3)!;
    expect(x3.delve).toHaveLength(6);

    const after = resolveAll(reduce(start.state, x3).state);
    expect(after.exile).toHaveLength(6);
    const zombies = after.battlefield
      .map((oid) => getObject(after, oid))
      .filter((obj) => obj.card.name === 'Zombie');
    expect(zombies).toHaveLength(3);
    expect(zombies.every((z) => z.tapped)).toBe(true);
  });

  it('cost reduction applies before Delve and caps maximum delved cards at the reduced generic cost', () => {
    const lib = Array.from({ length: 6 }, (_, i) => basicLand('Island', 'TST', 500 + i));
    const start = scenario({
      hands: [[TREASURE_CRUISE], []],
      graveyards: [distinctFodder(7, 'Red'), []],
      libraries: [lib, lib],
      battlefield: [{ card: SPELL_REDUCER, controller: 0 }, ...lands(ISLAND, 2, 0)],
    });
    const cruise = handOidOf(start.state, 0, 'Treasure Cruise');
    const casts = castsFor(start.state, cruise);
    const sizes = new Set(casts.map((action) => action.delve?.length ?? 0));
    // {7}{U} reduced by {2} = {5}{U}. With 2 Islands, legal delve counts are 4 and 5 (never 6 or 7).
    expect([...sizes].sort()).toEqual([4, 5]);

    const grave = start.state.players[0].graveyard;
    expect(
      validateAction(start.state, {
        type: 'castSpell',
        player: 0,
        oid: cruise,
        targets: [null],
        delve: grave.slice(0, 6),
      }),
    ).not.toBeNull();
  });

  it('alternative cost replaces mana cost before Delve so zero-mana alternative cannot delve, while Flashback generic cost can be delved without self-exiling', () => {
    const lib = Array.from({ length: 6 }, (_, i) => basicLand('Swamp', 'TST', 550 + i));
    const start = scenario({
      hands: [[ALT_COST_DELVE], []],
      graveyards: [distinctFodder(3, 'Alt'), []],
      libraries: [lib, lib],
      battlefield: [{ card: creature('Sac Fodder', 1, 1), controller: 0 }, ...lands(SWAMP, 1, 0)],
    });
    const cardOid = handOidOf(start.state, 0, 'Blood Delve');
    const sacOid = start.state.battlefield.find(
      (oid) => getObject(start.state, oid).card.name === 'Sac Fodder',
    )!;
    const casts = castsFor(start.state, cardOid);
    const altCasts = casts.filter((action) => action.castingCost === 'alternative');
    expect(altCasts).toHaveLength(1);
    expect(altCasts[0]?.delve).toBeUndefined();
    const manaCasts = casts.filter((action) => action.castingCost === 'mana');
    expect(manaCasts.length).toBeGreaterThan(0);
    expect(manaCasts.every((action) => action.delve?.length === 3)).toBe(true);

    // Hand-built alternative cast with delve is rejected (0 generic cost).
    expect(
      validateAction(start.state, {
        type: 'castSpell',
        player: 0,
        oid: cardOid,
        targets: [null],
        castingCost: 'alternative',
        sacrifices: [sacOid],
        delve: [start.state.players[0].graveyard[0]!],
      }),
    ).not.toBeNull();

    // Flashback ({3}{U}) from graveyard with Delve: can exile other graveyard cards to pay {3},
    // but NEVER the spell itself!
    const fbStart = scenario({
      hands: [[], []],
      graveyards: [[FLASHBACK_DELVE, ...distinctFodder(3, 'FB')], []],
      libraries: [lib, lib],
      battlefield: [...lands(ISLAND, 1, 0)],
    });
    const fbOid = fbStart.state.players[0].graveyard.find(
      (oid) => getObject(fbStart.state, oid).card.name === 'Echoing Cruise',
    )!;
    const otherGrave = fbStart.state.players[0].graveyard.filter((oid) => oid !== fbOid);
    const fbCasts = castsFor(fbStart.state, fbOid);
    expect(fbCasts).toHaveLength(1);
    expect(fbCasts[0]?.castingCost).toBe('flashback');
    expect(fbCasts[0]?.delve).toHaveLength(3);
    expect(fbCasts[0]?.delve).not.toContain(fbOid);
    // Attempting to delve the Flashback spell itself is rejected!
    expect(
      validateAction(fbStart.state, {
        type: 'castSpell',
        player: 0,
        oid: fbOid,
        targets: [null],
        castingCost: 'flashback',
        delve: [fbOid, otherGrave[0]!, otherGrave[1]!],
      }),
    ).not.toBeNull();
  });

  it('interacts cleanly with Convoke without double-paying generic pips or reusing a convoked mana dork', () => {
    // {4}{G}{G} with 1 Forest, 1 Llanowar Elves, and 4 graveyard cards:
    // Elf MUST convoke {G} (or tap for {G}, leaving 2 G needed -> impossible to convoke generic and tap for G).
    // With Elf convoking {G}, Forest pays the other {G}, and 4 delved cards pay {4}!
    const start = scenario({
      hands: [[CONVOKE_DELVE_BEAST], []],
      graveyards: [distinctFodder(4, 'CD'), []],
      battlefield: [{ card: GREEN_MANA_ELF, controller: 0 }, ...lands(FOREST, 1, 0)],
    });
    const beast = handOidOf(start.state, 0, 'Gravewood Titan');
    const elf = start.state.battlefield.find(
      (oid) => getObject(start.state, oid).card.name === 'Llanowar Elves',
    )!;
    const grave = start.state.players[0].graveyard;
    const casts = castsFor(start.state, beast);
    // Two legal lines: Elf taps for {G} (mana ability) + Delve 4, OR Elf convokes {G} + Delve 4.
    // Neither can tap the Elf for generic Convoke and reuse it as a mana source.
    expect(casts).toHaveLength(2);
    const convokeCast = casts.find((action) => action.convoke !== undefined)!;
    expect(convokeCast.convoke).toEqual([{ oid: elf, pip: 'G' }]);
    expect(convokeCast.delve).toHaveLength(4);
    expect(casts.every((action) => action.delve?.length === 4)).toBe(true);

    // Double-paying generic mana (Convoke {1} + Delve 4 on {4}{G}{G} even with 2 Forests) is rejected!
    const twoForests = scenario({
      hands: [[CONVOKE_DELVE_BEAST], []],
      graveyards: [distinctFodder(4, 'CD2'), []],
      battlefield: [{ card: GREEN_MANA_ELF, controller: 0 }, ...lands(FOREST, 2, 0)],
    });
    const beast2 = handOidOf(twoForests.state, 0, 'Gravewood Titan');
    const elf2 = twoForests.state.battlefield.find(
      (oid) => getObject(twoForests.state, oid).card.name === 'Llanowar Elves',
    )!;
    const grave2 = twoForests.state.players[0].graveyard;
    expect(
      validateAction(twoForests.state, {
        type: 'castSpell',
        player: 0,
        oid: beast2,
        targets: [],
        convoke: [{ oid: elf2, pip: 'generic' }],
        delve: grave2.slice(0, 4),
      }),
    ).not.toBeNull();
    // Convoke {1} + Delve 3 + 2 Forests for {G}{G} IS legal!
    expect(
      validateAction(twoForests.state, {
        type: 'castSpell',
        player: 0,
        oid: beast2,
        targets: [],
        convoke: [{ oid: elf2, pip: 'generic' }],
        delve: grave2.slice(0, 3),
      }),
    ).toBeNull();

    // Casting the combined Convoke+Delve spell taps the Elf and exiles all 4 graveyard cards.
    const resolved = resolveAll(reduce(start.state, convokeCast).state);
    expect(getObject(resolved, elf).tapped).toBe(true);
    expect(resolved.exile).toHaveLength(4);
    expect(resolved.battlefield.some((oid) => getObject(resolved, oid).card.name === 'Gravewood Titan')).toBe(
      true,
    );
    expect(grave.every((oid) => lookupObject(resolved.objects, oid)?.zone === 'exile')).toBe(true);
  });

  it('rejects duplicates, stale objects, opponent graveyard, non-graveyard objects, over-delving, empty delve, and non-Delve spells cleanly without mutating state', () => {
    const start = scenario({
      hands: [[MURDEROUS_CUT, PLAIN_SORCERY], []],
      graveyards: [distinctFodder(5, 'Mine'), distinctFodder(3, 'Theirs')],
      battlefield: [
        { card: creature('Target Bear', 2, 2), controller: 1 },
        ...lands(SWAMP, 3, 0),
        ...lands(ISLAND, 3, 0),
      ],
    });
    const cut = handOidOf(start.state, 0, 'Murderous Cut');
    const plain = handOidOf(start.state, 0, 'Divination');
    const bear = start.state.battlefield.find(
      (oid) => getObject(start.state, oid).card.name === 'Target Bear',
    )!;
    const [g0, g1, g2, g3, g4] = start.state.players[0].graveyard;
    const [oppG0] = start.state.players[1].graveyard;
    const stale = objectId(999_999);

    const illegalActions: readonly Action[] = [
      // Duplicate object IDs
      {
        type: 'castSpell',
        player: 0,
        oid: cut,
        targets: [{ kind: 'permanent', oid: bear }],
        delve: [g0!, g0!],
      },
      // Stale / nonexistent object ID
      {
        type: 'castSpell',
        player: 0,
        oid: cut,
        targets: [{ kind: 'permanent', oid: bear }],
        delve: [g0!, stale],
      },
      // Opponent's graveyard card
      {
        type: 'castSpell',
        player: 0,
        oid: cut,
        targets: [{ kind: 'permanent', oid: bear }],
        delve: [g0!, oppG0!],
      },
      // Card in hand / battlefield instead of graveyard
      {
        type: 'castSpell',
        player: 0,
        oid: cut,
        targets: [{ kind: 'permanent', oid: bear }],
        delve: [g0!, plain],
      },
      {
        type: 'castSpell',
        player: 0,
        oid: cut,
        targets: [{ kind: 'permanent', oid: bear }],
        delve: [g0!, bear],
      },
      // Beyond generic cost ({4}{B} has generic 4, trying 5)
      {
        type: 'castSpell',
        player: 0,
        oid: cut,
        targets: [{ kind: 'permanent', oid: bear }],
        delve: [g0!, g1!, g2!, g3!, g4!],
      },
      // Empty delve array
      { type: 'castSpell', player: 0, oid: cut, targets: [{ kind: 'permanent', oid: bear }], delve: [] },
      // Delve on a spell without Delve
      { type: 'castSpell', player: 0, oid: plain, targets: [null], delve: [g0!] },
    ];

    for (const illegal of illegalActions) {
      expect(validateAction(start.state, illegal)).not.toBeNull();
      expect(() => reduce(start.state, illegal)).toThrow(IllegalActionError);
    }
    // Original state is untouched: all graveyard cards remain in graveyard, Murderous Cut remains in hand.
    expect(start.state.players[0].graveyard).toHaveLength(5);
    expect(start.state.exile).toHaveLength(0);
    expect(start.state.players[0].hand).toContain(cut);
  });

  it('keeps delved cards exiled even when the spell is countered on the stack', () => {
    const lib = Array.from({ length: 6 }, (_, i) => basicLand('Island', 'TST', 600 + i));
    const start = scenario({
      hands: [[TREASURE_CRUISE], [COUNTERSPELL]],
      graveyards: [distinctFodder(4, 'ExiledCost'), []],
      libraries: [lib, lib],
      battlefield: [...lands(ISLAND, 4, 0), ...lands(ISLAND, 2, 1)],
    });
    const cruise = handOidOf(start.state, 0, 'Treasure Cruise');
    const counter = handOidOf(start.state, 1, 'Counterspell');
    const castCruise = castsFor(start.state, cruise).find((action) => action.delve?.length === 4)!;
    const delvedIds = castCruise.delve!;

    const afterCast = reduce(start.state, castCruise).state;
    // Delved cards are exiled immediately as part of casting cost.
    for (const oid of delvedIds) expect(lookupObject(afterCast.objects, oid)?.zone).toBe('exile');
    const afterPass0 = reduce(afterCast, { type: 'passPriority', player: 0 }).state;
    const cruiseStackOid = afterPass0.stack[0]!.oid;
    const afterCounter = reduce(afterPass0, {
      type: 'castSpell',
      player: 1,
      oid: counter,
      targets: [{ kind: 'spell', oid: cruiseStackOid }],
    }).state;
    const afterResolve = resolveAll(afterCounter);

    // Treasure Cruise was countered (in graveyard, 0 cards drawn), yet all 4 delved cards stay exiled!
    expect(lookupObject(afterResolve.objects, cruise)?.zone).toBe('graveyard');
    expect(afterResolve.players[0].hand).toHaveLength(0);
    for (const oid of delvedIds) expect(lookupObject(afterResolve.objects, oid)?.zone).toBe('exile');
  });

  it('canonicalizes Delve card order in actionKey so permutations share one action identity', () => {
    const lib = Array.from({ length: 6 }, (_, i) => basicLand('Island', 'TST', 650 + i));
    const start = scenario({
      hands: [[TREASURE_CRUISE], []],
      graveyards: [distinctFodder(3, 'Perm'), []],
      libraries: [lib, lib],
      battlefield: [...lands(ISLAND, 5, 0)],
    });
    const cruise = handOidOf(start.state, 0, 'Treasure Cruise');
    const [g0, g1, g2] = start.state.players[0].graveyard;
    const a: Action = { type: 'castSpell', player: 0, oid: cruise, targets: [null], delve: [g0!, g1!, g2!] };
    const b: Action = { type: 'castSpell', player: 0, oid: cruise, targets: [null], delve: [g2!, g0!, g1!] };
    expect(actionKey(a)).toBe(actionKey(b));
  });
});
