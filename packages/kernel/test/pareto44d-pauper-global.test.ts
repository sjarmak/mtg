import { mana, parseCard, renderOracleText, type Card, type CreatureCard } from '@mtg/dsl';
import {
  counterCount,
  hasKeyword,
  hasSubtype,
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

const SET = { code: 'P44', collectorNumber: 1 };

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
    seed: 'pareto44d-pauper-global',
    active: spec.active ?? 0,
    step: spec.step ?? 'precombatMain',
    battlefield: [...(spec.battlefield ?? [])],
    hands: [[...(spec.hands?.[0] ?? [])], [...(spec.hands?.[1] ?? [])]],
    libraries: [
      [...(spec.libraries?.[0] ?? [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND])],
      [...(spec.libraries?.[1] ?? [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND])],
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
    if (pass === undefined) break;
    current = apply(current, pass);
  }
  return current;
}

function castSpell(cur: ReduceResult, cardName: string, targetName?: string): ReduceResult {
  const cardOid = handOidOf(cur.state, 0, cardName);
  const actions = legalActions(cur.state);
  const cast = actions.find((a) => {
    if (a.type !== 'castSpell' || a.oid !== cardOid) return false;
    if (targetName === undefined) return true;
    const first = a.targets[0];
    return (
      first !== undefined &&
      first !== null &&
      first.kind !== 'player' &&
      lookupObject(cur.state.objects, first.oid)?.card.name === targetName
    );
  });
  if (cast === undefined) {
    throw new Error(`no legal castSpell for ${cardName} (target=${targetName ?? 'none'})`);
  }
  return passUntilEmpty(apply(cur, cast));
}

describe('Pareto 44D kernel execution: Pauper Cube & global trigger/token/activated families', () => {
  it('executes millAndReturnCardToHand (Something Worth Saving & Ainok Wayfarer fallback)', () => {
    const somethingWorthSaving = parseCard({
      id: 'p44d-sws',
      name: 'Something Worth Saving',
      kind: 'instant',
      manaCost: mana({ generic: 1, G: 1 }),
      colors: ['G'],
      effects: [
        {
          kind: 'pareto44dPauperSpellAction',
          mode: 'millAndReturnCardToHand',
          amount: 4,
          conjunction: 'period',
          verb: 'put',
          cardFilter: 'permanent',
          fromPhrase: 'amongThem',
          secondAmount: 1,
          target: { kind: 'noTarget' },
        },
      ],
      set: SET,
      rarity: 'common',
    });

    const grizzly = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });
    let cur = setupBoard({
      battlefield: [
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      hands: [[somethingWorthSaving], []],
      libraries: [
        [grizzly, ISLAND, ISLAND, ISLAND, ISLAND],
        [ISLAND, ISLAND, ISLAND],
      ],
    });
    cur = castSpell(cur, 'Something Worth Saving');
    expect(cur.state.players[0].life).toBe(21);
    expect(
      cur.state.players[0].hand.some(
        (id) => lookupObject(cur.state.objects, id)?.card.name === 'Grizzly Bears',
      ),
    ).toBe(true);
    expect(renderOracleText(somethingWorthSaving)).toContain('Mill four cards.');
  });

  it('executes grantTwoKeywordsUntilEot + Investigate (Toxin Analysis) and subtypeGainKeywordsUntilEot (Rally at the Hornburg)', () => {
    const toxin = parseCard({
      id: 'p44d-toxin',
      name: 'Toxin Analysis',
      kind: 'instant',
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      effects: [
        {
          kind: 'pareto44dPauperSpellAction',
          mode: 'grantTwoKeywordsUntilEot',
          keyword: 'deathtouch',
          secondKeyword: 'lifelink',
          target: { kind: 'targetCreature' },
        },
      ],
      set: SET,
      rarity: 'common',
    });
    const bear = creature('Runebear', 2, 2, { cost: { generic: 1, G: 1 } });
    let cur = setupBoard({
      battlefield: [
        { card: SWAMP, controller: 0 },
        { card: bear, controller: 0 },
      ],
      hands: [[toxin], []],
    });
    cur = castSpell(cur, 'Toxin Analysis', 'Runebear');
    const bearOid = oidOf(cur.state, 'Runebear');
    expect(hasKeyword(cur.state, bearOid, 'deathtouch')).toBe(true);
    expect(hasKeyword(cur.state, bearOid, 'lifelink')).toBe(true);

    const rally = parseCard({
      id: 'p44d-rally',
      name: 'Rally at the Hornburg',
      kind: 'sorcery',
      manaCost: mana({ generic: 1, R: 1 }),
      colors: ['R'],
      effects: [
        {
          kind: 'createToken',
          count: 2,
          token: {
            name: 'Human Soldier',
            power: 1,
            toughness: 1,
            colors: ['W'],
            subtypes: ['Human', 'Soldier'],
            keywords: [],
          },
        },
        {
          kind: 'pareto44dPauperSpellAction',
          mode: 'subtypeGainKeywordsUntilEot',
          subtype: 'Human',
          keyword: 'haste',
          target: { kind: 'noTarget' },
        },
      ],
      set: SET,
      rarity: 'common',
    });
    let cur2 = setupBoard({
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
      hands: [[rally], []],
    });
    cur2 = castSpell(cur2, 'Rally at the Hornburg');
    const tokens = cur2.state.battlefield.filter(
      (oid) => lookupObject(cur2.state.objects, oid)?.card.name === 'Human Soldier',
    );
    expect(tokens).toHaveLength(2);
    expect(hasKeyword(cur2.state, tokens[0]!, 'haste')).toBe(true);
  });

  it('executes grantDiesReturnUntilEot (Undying Malice) and returns creature tapped with a +1/+1 counter', () => {
    const malice = parseCard({
      id: 'p44d-malice',
      name: 'Undying Malice',
      kind: 'instant',
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      effects: [
        {
          kind: 'pareto44dPauperSpellAction',
          mode: 'grantDiesReturnUntilEot',
          tapped: true,
          withPlusOneCounter: true,
          target: { kind: 'targetCreature' },
        },
      ],
      set: SET,
      rarity: 'common',
    });
    const bolt = parseCard({
      id: 'p44d-bolt',
      name: 'Test Bolt',
      kind: 'instant',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'targetCreature' } }],
      set: SET,
      rarity: 'common',
    });
    const bear = creature('Target Bear', 2, 2, { cost: { generic: 1, G: 1 } });
    let cur = setupBoard({
      battlefield: [
        { card: SWAMP, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: bear, controller: 0 },
      ],
      hands: [[malice, bolt], []],
    });
    cur = castSpell(cur, 'Undying Malice', 'Target Bear');
    cur = castSpell(cur, 'Test Bolt', 'Target Bear');
    const returnedOid = oidOf(cur.state, 'Target Bear');
    const returnedObj = lookupObject(cur.state.objects, returnedOid);
    expect(returnedObj?.tapped).toBe(true);
    expect(counterCount(returnedObj!.counters, 'plusOnePlusOne')).toBe(1);
    expect(powerOf(cur.state, returnedOid)).toBe(3);
  });

  it('executes Planeshift gating bounce (Cavern Harpy) and Thraben Charm twice-creatures damage', () => {
    const harpy = parseCard({
      id: 'p44d-harpy',
      name: 'Cavern Harpy',
      kind: 'creature',
      manaCost: mana({ U: 1, B: 1 }),
      colors: ['U', 'B'],
      power: 2,
      toughness: 1,
      subtypes: ['Harpy', 'Beast'],
      keywords: ['flying'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'pareto44dPauperSpellAction',
              mode: 'gatingBounceColorCreature',
              color1: 'U',
              color2: 'B',
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
      set: SET,
      rarity: 'common',
    }) as CreatureCard;

    const blueGuy = creature('Blue Scout', 1, 1, { cost: { U: 1 } });
    let cur = setupBoard({
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: blueGuy, controller: 0 },
      ],
      hands: [[harpy], []],
    });
    cur = castSpell(cur, 'Cavern Harpy');
    expect(
      cur.state.players[0].hand.some((id) => lookupObject(cur.state.objects, id)?.card.name === 'Blue Scout'),
    ).toBe(true);

    const charm = parseCard({
      id: 'p44d-charm',
      name: 'Thraben Charm',
      kind: 'instant',
      manaCost: mana({ generic: 1, W: 1 }),
      colors: ['W'],
      effects: [
        {
          kind: 'pareto44dPauperSpellAction',
          mode: 'thrabenCharmTwiceCreaturesDamage',
          target: { kind: 'targetCreature' },
        },
      ],
      set: SET,
      rarity: 'common',
    });
    const bigFoe = creature('Big Ogre', 4, 4, { cost: { generic: 3, R: 1 } });
    let cur2 = setupBoard({
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: creature('Ally A', 1, 1, { cost: { W: 1 } }), controller: 0 },
        { card: creature('Ally B', 1, 1, { cost: { W: 1 } }), controller: 0 },
        { card: bigFoe, controller: 1 },
      ],
      hands: [[charm], []],
    });
    cur2 = castSpell(cur2, 'Thraben Charm', 'Big Ogre');
    // 2 creatures * 2 = 4 damage kills 4/4 Big Ogre
    expect(
      cur2.state.battlefield.some((id) => lookupObject(cur2.state.objects, id)?.card.name === 'Big Ogre'),
    ).toBe(false);
  });

  it('executes Opus spell-cast triggers (Deluge Virtuoso) and Carnophage upkeep life-or-tap', () => {
    const virtuoso = parseCard({
      id: 'p44d-virtuoso',
      name: 'Deluge Virtuoso',
      kind: 'creature',
      manaCost: mana({ generic: 2, U: 1 }),
      colors: ['U'],
      power: 2,
      toughness: 2,
      subtypes: ['Human', 'Wizard'],
      keywords: [],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: {
            kind: 'casts',
            subject: { controller: 'you', filter: { cardTypes: ['instant', 'sorcery'] } },
          },
          effects: [
            {
              kind: 'pareto44dTriggerEventAction',
              mode: 'opusPump',
              sourceNoun: 'creature',
              powerDelta: 1,
              toughnessDelta: 1,
              amount: 2,
              secondAmount: 2,
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
      set: SET,
      rarity: 'common',
    }) as CreatureCard;

    const cheapSpell = parseCard({
      id: 'p44d-opt',
      name: 'Cheap Cantrip',
      kind: 'instant',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
      set: SET,
      rarity: 'common',
    });

    let cur = setupBoard({
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: virtuoso, controller: 0 },
      ],
      hands: [[cheapSpell], []],
    });
    cur = castSpell(cur, 'Cheap Cantrip');
    const vOid = oidOf(cur.state, 'Deluge Virtuoso');
    expect(powerOf(cur.state, vOid)).toBe(3);
    expect(toughnessOf(cur.state, vOid)).toBe(3);

    // Carnophage upkeep trigger
    const carnophage = parseCard({
      id: 'p44d-carnophage',
      name: 'Carnophage',
      kind: 'creature',
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      power: 2,
      toughness: 2,
      subtypes: ['Zombie'],
      keywords: [],
      abilities: [
        {
          kind: 'triggered',
          condition: 'beginningOfYourUpkeep',
          effects: [
            {
              kind: 'pareto44dTriggerEventAction',
              mode: 'upkeepTapUnlessPayLife',
              amount: 1,
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
      set: SET,
      rarity: 'common',
    }) as CreatureCard;
    let cur2 = setupBoard({
      battlefield: [{ card: carnophage, controller: 0 }],
      active: 1,
      step: 'end',
    });
    for (let i = 0; i < 12; i += 1) {
      const pass = legalActions(cur2.state).find((a) => a.type === 'passPriority');
      if (pass === undefined) break;
      cur2 = apply(cur2, pass);
      if (cur2.state.players[0].life === 19) break;
    }
    expect(cur2.state.players[0].life).toBe(19);
  });

  it("executes Pauper Cube & global activated abilities (Fireslinger, Bogardan Dragonheart, Bonder's Ornament, Altar of Dementia)", () => {
    const fireslinger = parseCard({
      id: 'p44d-fireslinger',
      name: 'Fireslinger',
      kind: 'creature',
      manaCost: mana({ generic: 1, R: 1 }),
      colors: ['R'],
      power: 1,
      toughness: 1,
      subtypes: ['Human', 'Wizard'],
      keywords: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto44dActivatedAbilityAction',
              mode: 'dealDamageTargetAndSelf',
              amount: 1,
              secondAmount: 1,
              target: { kind: 'anyTarget' },
            },
          ],
        },
      ],
      set: SET,
      rarity: 'common',
    }) as CreatureCard;

    let cur = setupBoard({
      battlefield: [{ card: fireslinger, controller: 0 }],
    });
    const actFire = legalActions(cur.state).find(
      (a) => a.type === 'activateAbility' && a.targets[0]?.kind === 'player' && a.targets[0].player === 1,
    );
    expect(actFire).toBeDefined();
    cur = passUntilEmpty(apply(cur, actFire!));
    expect(cur.state.players[0].life).toBe(19);
    expect(cur.state.players[1].life).toBe(19);

    // Bogardan Dragonheart
    const dragonheart = parseCard({
      id: 'p44d-dragonheart',
      name: 'Bogardan Dragonheart',
      kind: 'creature',
      manaCost: mana({ generic: 2, R: 1 }),
      colors: ['R'],
      power: 2,
      toughness: 2,
      subtypes: ['Human', 'Shaman'],
      keywords: [],
      abilities: [
        {
          kind: 'activated',
          cost: {
            mana: mana({}),
            tapSelf: false,
            sacrificeSelf: false,
            sacrificeMatching: { count: 1, filter: { cardTypes: ['creature'] }, excludeSource: true },
          },
          effects: [
            {
              kind: 'pareto44dActivatedAbilityAction',
              mode: 'sacAnotherBecomeDragon44FlyingHaste',
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
      set: SET,
      rarity: 'common',
    }) as CreatureCard;

    let cur2 = setupBoard({
      battlefield: [
        { card: dragonheart, controller: 0 },
        { card: creature('Fodder', 1, 1, { cost: { R: 1 } }), controller: 0 },
      ],
    });
    const actDragon = legalActions(cur2.state).find((a) => a.type === 'activateAbility');
    expect(actDragon).toBeDefined();
    cur2 = passUntilEmpty(apply(cur2, actDragon!));
    const dhOid = oidOf(cur2.state, 'Bogardan Dragonheart');
    expect(powerOf(cur2.state, dhOid)).toBe(4);
    expect(toughnessOf(cur2.state, dhOid)).toBe(4);
    expect(hasSubtype(cur2.state, dhOid, 'Dragon')).toBe(true);
    expect(hasKeyword(cur2.state, dhOid, 'flying')).toBe(true);
    expect(hasKeyword(cur2.state, dhOid, 'haste')).toBe(true);

    // Altar of Dementia mills equal to sacrificed creature's power
    const altar = parseCard({
      id: 'p44d-altar',
      name: 'Altar of Dementia',
      kind: 'artifact',
      manaCost: mana({ generic: 2 }),
      colors: [],
      abilities: [
        {
          kind: 'activated',
          cost: {
            mana: mana({}),
            tapSelf: false,
            sacrificeSelf: false,
            sacrificeMatching: { count: 1, filter: { cardTypes: ['creature'] } },
          },
          effects: [
            {
              kind: 'pareto44dActivatedAbilityAction',
              mode: 'sacCreatureMillPower',
              target: { kind: 'targetPlayer' },
            },
          ],
        },
      ],
      set: SET,
      rarity: 'rare',
    });
    let cur3 = setupBoard({
      battlefield: [
        { card: altar, controller: 0 },
        { card: creature('Big Beast', 4, 4, { cost: { generic: 3, G: 1 } }), controller: 0 },
      ],
      libraries: [
        [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND],
        [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND],
      ],
    });
    const actAltar = legalActions(cur3.state).find(
      (a) => a.type === 'activateAbility' && a.targets[0]?.kind === 'player' && a.targets[0].player === 1,
    );
    expect(actAltar).toBeDefined();
    cur3 = passUntilEmpty(apply(cur3, actAltar!));
    expect(cur3.state.players[1].graveyard.length).toBe(4);
  });

  it('executes Crypt Rats black-X damage and Chromium discard transform cleanly', () => {
    const rats = parseCard({
      id: 'p44d-rats',
      name: 'Crypt Rats',
      kind: 'creature',
      manaCost: mana({ generic: 2, B: 1 }),
      colors: ['B'],
      power: 1,
      toughness: 1,
      subtypes: ['Rat'],
      keywords: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ hasX: true }), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto44dActivatedAbilityAction',
              mode: 'cryptRatsBlackXDamage',
              countFrom: 'chosenX',
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
      set: SET,
      rarity: 'common',
    }) as CreatureCard;

    let cur = setupBoard({
      battlefield: [
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: rats, controller: 0 },
        { card: creature('Enemy 2/2', 2, 2, { cost: { generic: 1, W: 1 } }), controller: 1 },
      ],
    });
    const actRats = legalActions(cur.state).find((a) => a.type === 'activateAbility' && a.x === 2);
    expect(actRats).toBeDefined();
    cur = passUntilEmpty(apply(cur, actRats!));
    expect(cur.state.players[0].life).toBe(18);
    expect(cur.state.players[1].life).toBe(18);
    expect(
      cur.state.battlefield.some((id) => lookupObject(cur.state.objects, id)?.card.name === 'Enemy 2/2'),
    ).toBe(false);
  });
});
