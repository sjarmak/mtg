import { mana, parseCard, type Card, type CreatureCard, type EnchantmentCard } from '@mtg/dsl';
import {
  counterCount,
  legalActions,
  lookupObject,
  scenario,
  withObjects,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, PLAINS, creature } from './cards';
import { apply, oidOf } from './helpers';

const SET = { code: 'P40', collectorNumber: 1 };

function setupBoard(spec: {
  readonly battlefield?: readonly { readonly card: Card; readonly controller: 0 | 1 }[];
  readonly hands?: readonly [readonly Card[], readonly Card[]];
  readonly libraries?: readonly [readonly Card[], readonly Card[]];
  readonly life?: readonly [number, number];
  readonly active?: 0 | 1;
  readonly step?: GameState['turn']['step'];
}): ReduceResult {
  const res = scenario({
    seed: 'pareto40a-trigger-event',
    active: spec.active ?? 0,
    step: spec.step ?? 'precombatMain',
    battlefield: [...(spec.battlefield ?? [])],
    hands: [[...(spec.hands?.[0] ?? [])], [...(spec.hands?.[1] ?? [])]],
    libraries: [
      [...(spec.libraries?.[0] ?? [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND])],
      [...(spec.libraries?.[1] ?? [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND])],
    ],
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
  for (let i = 0; i < 30; i += 1) {
    const actions = legalActions(current.state);
    const acceptOpt = actions.find(
      (a) => (a.type === 'answerOptionalTrigger' || a.type === 'answerMay') && a.accept,
    );
    if (acceptOpt) {
      current = apply(current, acceptOpt);
      continue;
    }
    const trigTargets = actions.filter((a) => a.type === 'chooseTriggerTargets');
    if (trigTargets.length > 0) {
      const matched =
        preferTargetName !== undefined
          ? trigTargets.find((a) =>
              a.targets.some(
                (t) =>
                  t !== null &&
                  t.kind !== 'player' &&
                  lookupObject(current.state.objects, t.oid)?.card.name === preferTargetName,
              ),
            )
          : trigTargets[0];
      current = apply(current, matched ?? trigTargets[0]!);
      continue;
    }
    if (current.state.stack.length === 0) break;
    const pass = actions.find((a) => a.type === 'passPriority');
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

describe('Pareto 40A kernel execution: trigger.event & Day/Night', () => {
  it('becomesDayIfNeither sets dayNight to day when permanent enters', () => {
    const dayWatcher = parseCard({
      id: 'p40a-day-watcher',
      name: 'Daylight Sentry',
      kind: 'creature',
      rarity: 'common',
      set: SET,
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      supertypes: [],
      subtypes: ['Human'],
      power: 2,
      toughness: 2,
      keywords: [],
      effects: [],
      costReduction: null,
      entryReplacement: { kind: 'becomesDayIfNeither' },
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'dayBecomesNightOrNightBecomesDay' },
          effects: [
            { kind: 'pareto40aTriggerCastAndFlow', mode: 'dayNightLookTopPutOneGraveyard', amount: 2 },
          ],
        },
      ],
    }) as CreatureCard;

    let res = setupBoard({
      hands: [[dayWatcher], []],
      battlefield: [{ card: PLAINS, controller: 0 }],
    });
    expect(res.state.dayNight).toBeUndefined();
    const castAction = legalActions(res.state).find((a) => a.type === 'castSpell');
    expect(castAction).toBeDefined();
    res = passUntilEmpty(apply(res, castAction!));
    expect(res.state.dayNight).toBe('day');
  });

  it('untapAllCreatures untaps all tapped creatures when a creature enters', () => {
    const untapAlarm = parseCard({
      id: 'p40a-untap-alarm',
      name: 'Alarm Enchantment',
      kind: 'enchantment',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ generic: 2, U: 1 }),
      colors: ['U'],
      supertypes: [],
      subtypes: [],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'enters', subject: { filter: { cardTypes: ['creature'] } } },
          effects: [{ kind: 'pareto40aTriggerCombatAndCounters', mode: 'untapAllCreatures' }],
        },
      ],
    }) as EnchantmentCard;

    const myTapped = creature('Tapped Ally', 2, 2);
    const oppTapped = creature('Tapped Rival', 2, 2);
    const cheap = creature('New Recruit', 1, 1, { cost: mana({ G: 1 }) });

    let res = setupBoard({
      battlefield: [
        { card: untapAlarm, controller: 0 },
        { card: myTapped, controller: 0 },
        { card: oppTapped, controller: 1 },
        { card: FOREST, controller: 0 },
      ],
      hands: [[cheap], []],
    });
    const myOid = oidOf(res.state, 'Tapped Ally');
    const oppOid = oidOf(res.state, 'Tapped Rival');
    res = {
      ...res,
      state: {
        ...res.state,
        objects: withObjects(res.state.objects, {
          [myOid]: { ...lookupObject(res.state.objects, myOid)!, tapped: true },
          [oppOid]: { ...lookupObject(res.state.objects, oppOid)!, tapped: true },
        }),
      },
    };
    const castAction = legalActions(res.state).find((a) => a.type === 'castSpell');
    expect(castAction).toBeDefined();
    res = passUntilEmpty(apply(res, castAction!));
    expect(lookupObject(res.state.objects, myOid)?.tapped).toBe(false);
    expect(lookupObject(res.state.objects, oppOid)?.tapped).toBe(false);
  });

  it('castRevealTopLandsToHandRestBottom puts lands in hand and rest on bottom', () => {
    const oracleScout = parseCard({
      id: 'p40a-oracle-scout',
      name: 'Topdeck Scout',
      kind: 'creature',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ generic: 2, G: 1 }),
      colors: ['G'],
      supertypes: [],
      subtypes: ['Elf'],
      power: 2,
      toughness: 2,
      keywords: [],
      effects: [],
      costReduction: null,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'casts', subject: { controller: 'you', filter: {} } },
          effects: [
            { kind: 'pareto40aTriggerCastAndFlow', mode: 'castRevealTopLandsToHandRestBottom', amount: 3 },
          ],
        },
      ],
    }) as CreatureCard;

    const nonland = creature('Library Bear', 2, 2);
    const spell = creature('Trigger Caster', 1, 1, { cost: mana({ G: 1 }) });
    let res = setupBoard({
      battlefield: [
        { card: oracleScout, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      hands: [[spell], []],
      libraries: [[FOREST, nonland, ISLAND, FOREST], [ISLAND]],
    });
    const castAction = legalActions(res.state).find((a) => a.type === 'castSpell');
    expect(castAction).toBeDefined();
    res = passUntilEmpty(apply(res, castAction!));
    expect(res.state.players[0].hand.length).toBe(2);
    expect(lookupObject(res.state.objects, res.state.players[0].library.at(-1)!)?.card.name).toBe(
      'Library Bear',
    );
  });

  it('discardExileCardFromGraveyard exiles discarded card from graveyard cleanly', () => {
    const archive = parseCard({
      id: 'p40a-archive',
      name: 'Discard Vault',
      kind: 'enchantment',
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ generic: 1 }),
      colors: [],
      supertypes: [],
      subtypes: [],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'discards', controller: 'you' },
          effects: [
            {
              kind: 'pareto40aTriggerCastAndFlow',
              mode: 'discardExileCardFromGraveyard',
              may: true,
              playableDuration: 'thisTurn',
            },
          ],
        },
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 0 }), discard: 1 },
          effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
        },
      ],
    }) as EnchantmentCard;

    const spare = creature('Discarded Card', 2, 2);
    let res = setupBoard({
      battlefield: [{ card: archive, controller: 0 }],
      hands: [[spare], []],
    });
    const act = legalActions(res.state).find((a) => a.type === 'activateAbility');
    expect(act).toBeDefined();
    res = passUntilEmpty(apply(res, act!));
    expect(res.state.exile.length).toBe(1);
    expect(lookupObject(res.state.objects, res.state.exile[0]!)?.card.name).toBe('Discarded Card');
  });

  it('putCounterAndDouble puts a +1/+1 counter and doubles +1/+1 counters on target', () => {
    const doubler = parseCard({
      id: 'p40a-doubler',
      name: 'Pack Doubler',
      kind: 'creature',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ generic: 1, G: 1 }),
      colors: ['G'],
      supertypes: [],
      subtypes: ['Beast'],
      power: 2,
      toughness: 2,
      keywords: [],
      effects: [],
      costReduction: null,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ G: 1 }) },
          effects: [
            {
              kind: 'pareto40aTriggerCombatAndCounters',
              mode: 'putCounterAndDouble',
              target: { kind: 'targetCreatureYouControl' },
            },
          ],
        },
      ],
    }) as CreatureCard;

    const ally = creature('Buff Recipient', 2, 2);
    let res = setupBoard({
      battlefield: [
        { card: doubler, controller: 0 },
        { card: ally, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
    });
    const allyOid = oidOf(res.state, 'Buff Recipient');
    const act = legalActions(res.state).find(
      (a) =>
        a.type === 'activateAbility' &&
        a.targets.some((t) => t !== null && t.kind === 'permanent' && t.oid === allyOid),
    );
    expect(act).toBeDefined();
    res = passUntilEmpty(apply(res, act!));
    expect(counterCount(lookupObject(res.state.objects, allyOid)!.counters, 'plusOnePlusOne')).toBe(2);
  });
});
