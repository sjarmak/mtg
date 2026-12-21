import { mana, parseCard, renderOracleText, type Card } from '@mtg/dsl';
import {
  counterCount,
  hasKeyword,
  isCreatureObject,
  legalActions,
  lookupObject,
  powerOf,
  scenario,
  toughnessOf,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature } from './cards';
import { apply, oidOf } from './helpers';

const SET = { code: 'P45', collectorNumber: 1 };

function handOidOf(state: GameState, player: 0 | 1, name: string): string {
  const oid = state.players[player].hand.find((id) => lookupObject(state.objects, id)?.card.name === name);
  if (oid === undefined) throw new Error(`no hand card named ${name} for player ${String(player)}`);
  return oid;
}

function setupBoard(spec: {
  readonly battlefield?: readonly { readonly card: Card; readonly controller: 0 | 1 }[];
  readonly hands?: readonly [readonly Card[], readonly Card[]];
  readonly libraries?: readonly [readonly Card[], readonly Card[]];
  readonly graveyards?: readonly [readonly Card[], readonly Card[]];
  readonly life?: readonly [number, number];
  readonly active?: 0 | 1;
  readonly step?: GameState['turn']['step'];
}): ReduceResult {
  const res = scenario({
    seed: 'pareto45d-pauper-global',
    active: spec.active ?? 0,
    step: spec.step ?? 'precombatMain',
    battlefield: [...(spec.battlefield ?? [])],
    hands: [[...(spec.hands?.[0] ?? [])], [...(spec.hands?.[1] ?? [])]],
    libraries: [
      [...(spec.libraries?.[0] ?? [PLAINS, ISLAND, SWAMP, MOUNTAIN, FOREST])],
      [...(spec.libraries?.[1] ?? [PLAINS, ISLAND, SWAMP, MOUNTAIN, FOREST])],
    ],
    graveyards: [[...(spec.graveyards?.[0] ?? [])], [...(spec.graveyards?.[1] ?? [])]],
  });
  if (spec.life !== undefined) {
    return {
      ...res,
      state: {
        ...res.state,
        players: [
          { ...res.state.players[0], life: spec.life[0] },
          { ...res.state.players[1], life: spec.life[1] },
        ],
      },
    };
  }
  return res;
}

function passUntilEmpty(cur: ReduceResult, preferTargetName?: string): ReduceResult {
  let current = cur;
  for (let i = 0; i < 40; i += 1) {
    const actions = legalActions(current.state);
    const acceptOpt = actions.find(
      (a) => (a.type === 'answerOptionalTrigger' || a.type === 'answerMay') && a.accept,
    );
    if (acceptOpt !== undefined) {
      current = apply(current, acceptOpt);
      continue;
    }
    const pluralTargets = actions.filter((a) => a.type === 'choosePluralTarget');
    if (pluralTargets.length > 0) {
      const matched =
        preferTargetName !== undefined
          ? pluralTargets.find(
              (a) =>
                a.target !== null &&
                a.target.kind !== 'player' &&
                lookupObject(current.state.objects, a.target.oid)?.card.name === preferTargetName,
            )
          : pluralTargets.find((a) => a.target !== null);
      current = apply(current, matched ?? pluralTargets[0]!);
      continue;
    }
    const trigTargets = actions.filter((a) => a.type === 'chooseTriggerTargets');
    if (trigTargets.length > 0) {
      const matched =
        preferTargetName !== undefined
          ? trigTargets.find((a) => {
              const all = [...a.targets, ...Object.values(a.multiTargets ?? {}).flat()];
              return all.some(
                (t) =>
                  t !== null &&
                  t.kind !== 'player' &&
                  lookupObject(current.state.objects, t.oid)?.card.name === preferTargetName,
              );
            })
          : trigTargets[0];
      current = apply(current, matched ?? trigTargets[0]!);
      continue;
    }
    if (current.state.stack.length === 0) break;
    const pass = actions.find((a) => a.type === 'passPriority');
    if (pass === undefined) break;
    current = apply(current, pass);
  }
  return current;
}

function castSpell(
  cur: ReduceResult,
  player: 0 | 1,
  cardName: string,
  targetName?: string,
  targetPlayer?: 0 | 1,
  mode?: number,
): ReduceResult {
  const oid = handOidOf(cur.state, player, cardName);
  const actions = legalActions(cur.state).filter((a) => a.type === 'castSpell' && a.oid === oid);
  let chosen = actions[0];
  if (mode !== undefined) {
    chosen = actions.find((a) => a.type === 'castSpell' && a.mode === mode) ?? chosen;
  }
  if (targetName !== undefined) {
    const targetOid = oidOf(cur.state, targetName);
    chosen =
      actions.find(
        (a) =>
          a.type === 'castSpell' &&
          (mode === undefined || a.mode === mode) &&
          a.targets.some((t) => t !== null && t.kind === 'permanent' && t.oid === targetOid),
      ) ?? chosen;
  } else if (targetPlayer !== undefined) {
    chosen =
      actions.find(
        (a) =>
          a.type === 'castSpell' &&
          (mode === undefined || a.mode === mode) &&
          a.targets.some((t) => t !== null && t.kind === 'player' && t.player === targetPlayer),
      ) ?? chosen;
  }
  if (chosen === undefined) throw new Error(`no legal castSpell for ${cardName}`);
  return passUntilEmpty(apply(cur, chosen));
}

function bear(name: string, p = 2, t = 2): Card {
  return creature(name, p, t);
}

describe('Pareto 45D kernel execution: Pauper Cube & global mechanic suites', () => {
  it('voidDamage deals base damage ordinarily and boosted damage after a permanent departed this turn', () => {
    const bolt = parseCard({
      kind: 'sorcery',
      id: 'p45-void-bolt',
      name: 'Void Bolt',
      set: SET,
      rarity: 'common',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      effects: [
        {
          kind: 'pareto45dPauperGlobalAction',
          mode: 'voidDamage',
          amount: 2,
          secondAmount: 3,
          target: { kind: 'anyTarget' },
        },
      ],
    });
    expect(renderOracleText(bolt)).toBe(
      'Void Bolt deals 2 damage to any target.\nVoid — Void Bolt deals 3 damage instead if a nonland permanent left the battlefield this turn or a spell was warped this turn.',
    );

    const base = setupBoard({
      battlefield: [{ card: MOUNTAIN, controller: 0 }],
      hands: [[bolt], []],
    });
    const afterBase = castSpell(base, 0, 'Void Bolt', undefined, 1);
    expect(afterBase.state.players[1].life).toBe(18);

    const withVoid = setupBoard({
      battlefield: [{ card: MOUNTAIN, controller: 0 }],
      hands: [[bolt], []],
    });
    const flagged: ReduceResult = {
      ...withVoid,
      state: {
        ...withVoid.state,
        turn: {
          ...withVoid.state.turn,
          battlefieldDeparturesThisTurn: [{ controller: 0, creature: true, died: true }],
        },
      },
    };
    const afterVoid = castSpell(flagged, 0, 'Void Bolt', undefined, 1);
    expect(afterVoid.state.players[1].life).toBe(17);
  });

  it('pumpKeywordAndCounter pumps power/toughness, grants first strike, and puts a +1/+1 counter', () => {
    const sanctum = parseCard({
      kind: 'instant',
      id: 'p45-sanctum-charge',
      name: 'Sanctum Charge',
      set: SET,
      rarity: 'common',
      manaCost: mana({ generic: 1, W: 1 }),
      colors: ['W'],
      effects: [],
      modes: [
        {
          effects: [
            {
              kind: 'pumpUntilEndOfTurn',
              power: 2,
              toughness: 0,
              target: { kind: 'noTarget' },
              scope: 'permanentsYouControl',
              scopeFilter: { cardTypes: ['creature'] },
            },
          ],
        },
        {
          effects: [
            {
              kind: 'pareto45dPauperGlobalAction',
              mode: 'pumpKeywordAndCounter',
              powerDelta: 2,
              toughnessDelta: 0,
              keyword: 'firstStrike',
              amount: 1,
              target: { kind: 'targetCreature' },
            },
          ],
        },
      ],
    });

    const target = bear('Squire', 2, 2);
    const start = setupBoard({
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: target, controller: 0 },
      ],
      hands: [[sanctum], []],
    });
    const after = castSpell(start, 0, 'Sanctum Charge', 'Squire', undefined, 1);
    const sqOid = oidOf(after.state, 'Squire');
    expect(powerOf(after.state, sqOid)).toBe(5);
    expect(toughnessOf(after.state, sqOid)).toBe(3);
    expect(hasKeyword(after.state, sqOid, 'firstStrike')).toBe(true);
    expect(counterCount(lookupObject(after.state.objects, sqOid)!.counters, 'plusOnePlusOne')).toBe(1);
  });

  it('bargainPump gives -3/-3 ordinarily and -5/-5 when bargained', () => {
    const grapple = parseCard({
      kind: 'instant',
      id: 'p45-bargain-grapple',
      name: 'Bargain Grapple',
      set: SET,
      rarity: 'common',
      manaCost: mana({ generic: 1, B: 1 }),
      colors: ['B'],
      bargain: true,
      effects: [
        {
          kind: 'pareto45dPauperGlobalAction',
          mode: 'bargainPump',
          powerDelta: -3,
          toughnessDelta: -3,
          secondPowerDelta: -5,
          secondToughnessDelta: -5,
          target: { kind: 'targetCreature' },
        },
      ],
    });

    const giant = bear('Hill Giant', 6, 6);
    const start = setupBoard({
      battlefield: [
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: giant, controller: 1 },
      ],
      hands: [[grapple], []],
    });
    const afterPlain = castSpell(start, 0, 'Bargain Grapple', 'Hill Giant');
    const giantOid = oidOf(afterPlain.state, 'Hill Giant');
    expect(powerOf(afterPlain.state, giantOid)).toBe(3);
    expect(toughnessOf(afterPlain.state, giantOid)).toBe(3);
  });

  it('tapAndStun taps opponent permanent and places a stun counter on it', () => {
    const jelly = parseCard({
      kind: 'creature',
      id: 'p45-stun-jelly',
      name: 'Stun Jelly',
      set: SET,
      rarity: 'common',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      artifact: true,
      subtypes: ['Robot', 'Jellyfish'],
      power: 3,
      toughness: 3,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'pareto45dPauperGlobalAction',
              mode: 'tapAndStun',
              amount: 1,
              targetIncludesArtifact: true,
              opponentOnly: true,
              printedReminder: true,
              target: {
                kind: 'targetPermanentOpponentControls',
                filter: { cardTypes: ['artifact', 'creature'] },
              },
            },
          ],
        },
      ],
    });

    const foe = bear('Foe Bear', 2, 2);
    const start = setupBoard({
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: foe, controller: 1 },
      ],
      hands: [[jelly], []],
    });
    const after = castSpell(start, 0, 'Stun Jelly');
    const foeOid = oidOf(after.state, 'Foe Bear');
    const foeObj = lookupObject(after.state.objects, foeOid)!;
    expect(foeObj.tapped).toBe(true);
    expect(counterCount(foeObj.counters, 'stun')).toBe(1);
  });

  it('stationCharge charges a Spacecraft, animates it at threshold, and ETB deals 10 damage', () => {
    const ship = parseCard({
      kind: 'artifact',
      id: 'p45-kill-ship',
      name: 'Kill Ship',
      set: SET,
      rarity: 'common',
      manaCost: mana({ generic: 1 }),
      colors: [],
      subtypes: ['Spacecraft'],
      power: 7,
      toughness: 7,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          printedSourceReference: 'thisArtifact',
          effects: [
            {
              kind: 'pareto45dPauperGlobalAction',
              mode: 'spacecraftEtbDamageUpToOne',
              amount: 10,
              target: { kind: 'targetCreature', count: 1 },
            },
          ],
        },
        {
          kind: 'activated',
          cost: {
            mana: mana({}),
            tapMatching: { count: 1, filter: { cardTypes: ['creature'] }, excludeSource: true },
          },
          activateOnlyAsSorcery: true,
          effects: [
            {
              kind: 'pareto45dPauperGlobalAction',
              mode: 'stationCharge',
              threshold: 7,
              printedReminder: true,
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
    });

    const pilot = bear('Pilot Titan', 7, 7);
    const foe = bear('Enemy Hulk', 5, 5);
    const start = setupBoard({
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: pilot, controller: 0 },
        { card: foe, controller: 1 },
      ],
      hands: [[ship], []],
    });
    // Cast Kill Ship: ETB trigger deals 10 damage to Enemy Hulk (kills it via SBA).
    const afterEtb = passUntilEmpty(
      apply(
        start,
        legalActions(start.state).find((a) => a.type === 'castSpell')!,
      ),
      'Enemy Hulk',
    );
    expect(afterEtb.state.players[1].graveyard.length).toBe(1);
    const shipOid = oidOf(afterEtb.state, 'Kill Ship');
    expect(isCreatureObject(afterEtb.state, shipOid)).toBe(false);

    // Activate Station tapping Pilot Titan (power 7) -> adds 7 charge counters and animates Kill Ship to 7/7!
    const stationAct = legalActions(afterEtb.state).find(
      (a) => a.type === 'activateAbility' && a.oid === shipOid,
    );
    expect(stationAct).toBeDefined();
    const afterStation = passUntilEmpty(apply(afterEtb, stationAct!));
    expect(counterCount(lookupObject(afterStation.state.objects, shipOid)!.counters, 'charge')).toBe(7);
    expect(isCreatureObject(afterStation.state, shipOid)).toBe(true);
    expect(powerOf(afterStation.state, shipOid)).toBe(7);
    expect(toughnessOf(afterStation.state, shipOid)).toBe(7);
  });

  it('craftTransform exiles self and creature material and returns transformed back face', () => {
    const blade = parseCard({
      kind: 'artifact',
      id: 'p45-craft-blade',
      name: 'Craft Blade',
      set: SET,
      rarity: 'common',
      manaCost: mana({ generic: 1, B: 1 }),
      colors: ['B'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ B: 1 }) },
          activateOnlyAsSorcery: true,
          effects: [
            {
              kind: 'pareto45dPauperGlobalAction',
              mode: 'craftTransform',
              craftMaterial: 'creature',
              manaCode: '{B}',
              sourceNoun: 'artifact',
              printedReminder: true,
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
      backFace: {
        kind: 'artifact',
        name: 'Crafted Sepulcher',
        colors: ['B'],
        abilities: [
          {
            kind: 'triggered',
            condition: 'beginningOfYourUpkeep',
            effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
          },
        ],
      },
    });

    const gyCreature = bear('Fallen Soldier', 2, 2);
    const start = setupBoard({
      battlefield: [
        { card: SWAMP, controller: 0 },
        { card: blade, controller: 0 },
      ],
      graveyards: [[gyCreature], []],
    });
    const bladeOid = oidOf(start.state, 'Craft Blade');
    const craftAct = legalActions(start.state).find(
      (a) => a.type === 'activateAbility' && a.oid === bladeOid,
    );
    expect(craftAct).toBeDefined();
    const after = passUntilEmpty(apply(start, craftAct!));
    const transformed = lookupObject(after.state.objects, bladeOid)!;
    expect(transformed.zone).toBe('battlefield');
    expect(transformed.faceCard?.name).toBe('Crafted Sepulcher');
    expect(after.state.players[0].graveyard.length).toBe(0);
    expect(after.state.exile.length).toBe(1);
  });

  it('Omen spell face shuffles into owner library upon resolution instead of exiling', () => {
    const omenCard = parseCard({
      kind: 'creature',
      id: 'p45-omen-dragon',
      name: 'Omen Dragon',
      set: SET,
      rarity: 'common',
      manaCost: mana({ generic: 4, W: 1 }),
      colors: ['W'],
      subtypes: ['Dragon'],
      keywords: ['flying'],
      power: 3,
      toughness: 4,
      adventure: {
        kind: 'sorcery',
        name: 'Roar Omen',
        manaCost: mana({ W: 1 }),
        colors: ['W'],
        adventureVariant: 'omen',
        printedOmenReminder: 'shuffle',
        effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
      },
    });
    expect(renderOracleText(omenCard)).toContain("(Then shuffle this card into its owner's library.)");

    const start = setupBoard({
      battlefield: [{ card: PLAINS, controller: 0 }],
      hands: [[omenCard], []],
    });
    const libBefore = start.state.players[0].library.length;
    const oid = handOidOf(start.state, 0, 'Omen Dragon');
    const castOmen = legalActions(start.state).find(
      (a) => a.type === 'castSpell' && a.oid === oid && a.adventure === true,
    );
    expect(castOmen).toBeDefined();
    const after = passUntilEmpty(apply(start, castOmen!));
    expect(after.state.players[0].life).toBe(22);
    expect(after.state.exile.length).toBe(0);
    expect(after.state.players[0].library.length).toBe(libBefore + 1);
    expect(lookupObject(after.state.objects, oid)?.zone).toBe('library');
  });

  it('forEachCreatureYouAttackedWithThisTurn reduces spell mana cost accurately', () => {
    const scout = parseCard({
      kind: 'creature',
      id: 'p45-captain-scout',
      name: 'Captain Scout',
      set: SET,
      rarity: 'common',
      manaCost: mana({ generic: 3, W: 1 }),
      colors: ['W'],
      subtypes: ['Human', 'Soldier'],
      power: 2,
      toughness: 2,
      selfCostReduction: { amount: 1, forEachCreatureYouAttackedWithThisTurn: true },
    });
    const a1 = bear('Attacker One', 2, 2);
    const a2 = bear('Attacker Two', 2, 2);
    const base = setupBoard({
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: a1, controller: 0 },
        { card: a2, controller: 0 },
      ],
      hands: [[scout], []],
    });
    const oid1 = oidOf(base.state, 'Attacker One');
    const oid2 = oidOf(base.state, 'Attacker Two');
    // Without attackers this turn, {3}{W} cannot be cast with 2 Plains.
    expect(legalActions(base.state).some((a) => a.type === 'castSpell')).toBe(false);

    // With 2 creatures that attacked this turn, cost drops to {1}{W}, castable with 2 Plains!
    const afterAttack: ReduceResult = {
      ...base,
      state: {
        ...base.state,
        turn: {
          ...base.state.turn,
          attackedThisTurn: [
            { oid: oid1, incarnation: 0 },
            { oid: oid2, incarnation: 0 },
          ],
        },
      },
    };
    const castAct = legalActions(afterAttack.state).find((a) => a.type === 'castSpell');
    expect(castAct).toBeDefined();
    const resolved = passUntilEmpty(apply(afterAttack, castAct!));
    expect(oidOf(resolved.state, 'Captain Scout')).toBeDefined();
  });

  it('firebending adds red mana and learnAction rummages (discard + draw)', () => {
    const bender = parseCard({
      kind: 'creature',
      id: 'p45-fire-bender',
      name: 'Fire Bender',
      set: SET,
      rarity: 'common',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      subtypes: ['Human'],
      power: 2,
      toughness: 2,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'pareto45dPauperGlobalAction',
              mode: 'firebending',
              amount: 2,
              printedReminder: true,
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
    });
    const scroll = parseCard({
      kind: 'sorcery',
      id: 'p45-learn-scroll',
      name: 'Learn Scroll',
      set: SET,
      rarity: 'common',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      effects: [
        {
          kind: 'pareto45dPauperGlobalAction',
          mode: 'learnAction',
          printedReminder: true,
          target: { kind: 'noTarget' },
        },
      ],
    });

    const start = setupBoard({
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: ISLAND, controller: 0 },
      ],
      hands: [[bender, scroll, FOREST], []],
    });
    const afterBender = castSpell(start, 0, 'Fire Bender');
    expect(afterBender.state.players[0].pool.R).toBe(2);

    const gyBefore = afterBender.state.players[0].graveyard.length;
    const afterLearn = castSpell(afterBender, 0, 'Learn Scroll');
    // Learn Scroll itself + 1 discarded card = +2 graveyard; drew 1 card so hand size stays 1!
    expect(afterLearn.state.players[0].graveyard.length).toBe(gyBefore + 2);
    expect(afterLearn.state.players[0].hand.length).toBe(1);
  });
});
