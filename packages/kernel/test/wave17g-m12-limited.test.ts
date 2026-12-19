import { mana, parseCard, type AbilityInput, type Card, type Color } from '@mtg/dsl';
import {
  controllerOf,
  counterCount,
  hasKeyword,
  hasKeywordAbility,
  legalActions,
  lookupObject,
  pendingDecision,
  powerOf,
  scenario,
  toughnessOf,
  type ManaColor,
  type ReduceResult,
  type ScenarioPermanent,
  type Step,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, artifact, creature, instant, sorcery } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

interface SeatInput {
  readonly battlefield?: readonly Card[];
  readonly hand?: readonly Card[];
  readonly library?: readonly Card[];
  readonly graveyard?: readonly Card[];
}

function pos(input: {
  readonly active?: 0 | 1;
  readonly step?: Step;
  readonly seed?: string;
  readonly players: readonly [SeatInput, SeatInput];
}): ReduceResult {
  const [p0, p1] = input.players;
  const battlefield: ScenarioPermanent[] = [
    ...(p0.battlefield ?? []).map((card) => ({ card, controller: 0 as const, summoningSick: false })),
    ...(p1.battlefield ?? []).map((card) => ({ card, controller: 1 as const, summoningSick: false })),
  ];
  return scenario({
    active: input.active,
    step: input.step,
    seed: input.seed,
    battlefield,
    hands: [p0.hand ?? [], p1.hand ?? []],
    ...(p0.library || p1.library ? { libraries: [p0.library ?? [], p1.library ?? []] } : {}),
    graveyards: [p0.graveyard ?? [], p1.graveyard ?? []],
  });
}

function resolveAll(start: ReduceResult, preferredTargetOid?: string): ReduceResult {
  let current = start;
  let guard = 0;
  while (
    (current.state.stack.length > 0 || current.state.turn.awaiting !== null) &&
    current.state.result === null &&
    guard++ < 60
  ) {
    const awaiting = current.state.turn.awaiting;
    if (awaiting !== null) {
      const dec = pendingDecision(current.state);
      if (!dec || dec.options.length === 0) break;
      const opt =
        dec.options.find(
          (o) =>
            (preferredTargetOid !== undefined &&
              'targets' in o &&
              Array.isArray(o.targets) &&
              o.targets.some(
                (t) =>
                  t !== null &&
                  typeof t === 'object' &&
                  'oid' in t &&
                  t.oid === preferredTargetOid,
              )) ||
            (o.type === 'answerOptionalTrigger' && o.accept) ||
            (o.type === 'answerMay' && o.accept),
        ) ?? dec.options[0]!;
      current = apply(current, opt);
      continue;
    }
    const player = current.state.turn.priority;
    if (player === null) break;
    current = apply(current, { type: 'passPriority', player });
  }
  return current;
}

function tapLand(start: ReduceResult, player: 0 | 1, landName: string, color: ManaColor): ReduceResult {
  const landOid = start.state.battlefield.find((oid) => {
    const obj = lookupObject(start.state.objects, oid);
    return obj !== undefined && obj.controller === player && obj.card.name === landName && !obj.tapped;
  });
  if (landOid === undefined) throw new Error(`no untapped ${landName} for player ${String(player)}`);
  return apply(start, { type: 'activateManaAbility', player, oid: landOid, color });
}

let seq = 0;
function nextCardId(prefix: string): { id: string; collectorNumber: number } {
  seq += 1;
  return { id: `${prefix}-${String(seq)}`, collectorNumber: (seq % 900) + 1 };
}

function enchantment(
  name: string,
  cost: Parameters<typeof mana>[0],
  colors: Color[],
  abilities: readonly AbilityInput[],
): Card {
  const { id, collectorNumber } = nextCardId('m12-ench');
  return parseCard({
    kind: 'enchantment',
    id,
    name,
    rarity: 'rare',
    set: { code: 'M12', collectorNumber },
    manaCost: mana(cost),
    colors,
    abilities: [...abilities],
  });
}

function aura(
  name: string,
  cost: Parameters<typeof mana>[0],
  colors: Color[],
  enchant: 'creature' | 'permanent',
  modifications: unknown[],
  abilities: readonly AbilityInput[] = [],
): Card {
  const { id, collectorNumber } = nextCardId('m12-aura');
  return parseCard({
    kind: 'enchantment',
    id,
    name,
    rarity: 'uncommon',
    set: { code: 'M12', collectorNumber },
    manaCost: mana(cost),
    colors,
    subtypes: ['Aura'],
    aura: { enchant, modifications },
    abilities: [...abilities],
  });
}

function stepTo(start: ReduceResult, targetStep: string, targetActive?: 0 | 1): ReduceResult {
  let current = start;
  for (let i = 0; i < 60 && current.state.result === null; i += 1) {
    if (
      current.state.turn.step === targetStep &&
      (targetActive === undefined || current.state.turn.active === targetActive)
    ) {
      return current;
    }
    if (current.state.turn.awaiting !== null) {
      const dec = pendingDecision(current.state);
      if (dec && dec.options.length > 0) {
        current = apply(current, dec.options[0]!);
        continue;
      }
      break;
    }
    const p = current.state.turn.priority;
    if (p === null) break;
    current = apply(current, { type: 'passPriority', player: p });
  }
  return current;
}

describe('wave 17g M12 Limited mechanics', () => {
  it('Sundial of the Infinite only activates during your turn and ends the turn cleanly', () => {
    const sundial = artifact('Sundial of the Infinite', { generic: 2 }, [
      {
        kind: 'activated',
        cost: { mana: mana({ generic: 1 }), tapSelf: true, sacrificeSelf: false },
        activateOnlyDuringYourTurn: true,
        effects: [{ kind: 'endTheTurn' }],
      },
    ]);
    const bolt = instant(
      'Shock',
      [{ kind: 'dealDamage', amount: 2, target: { kind: 'targetOpponent' } }],
      { R: 1 },
    );
    const s0 = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [sundial, PLAINS], hand: [] },
        { battlefield: [MOUNTAIN], hand: [bolt] },
      ],
    });
    const sundialOid = oidOf(s0.state, 'Sundial of the Infinite');
    const p0Tapped = tapLand(s0, 0, 'Plains', 'W');
    expect(
      legalActions(p0Tapped.state).some(
        (a) => a.type === 'activateAbility' && a.oid === sundialOid,
      ),
    ).toBe(true);

    const afterPass = apply(p0Tapped, { type: 'passPriority', player: 0 });
    const afterMana = tapLand(afterPass, 1, 'Mountain', 'R');
    const shockOid = handOidOf(afterMana.state, 1, 'Shock');
    const withShock = apply(afterMana, {
      type: 'castSpell',
      player: 1,
      oid: shockOid,
      targets: [{ kind: 'player', player: 0 }],
    });
    const afterP1Pass = apply(withShock, { type: 'passPriority', player: 1 });
    const afterSundial = apply(afterP1Pass, {
      type: 'activateAbility',
      player: 0,
      oid: sundialOid,
      abilityIndex: 0,
      targets: [null],
      sacrifices: [],
    });
    const resolved = resolveAll(afterSundial);
    expect(resolved.state.players[0].life).toBe(20);
    expect(resolved.state.stack).toHaveLength(0);
    expect(resolved.state.exile.length).toBeGreaterThanOrEqual(1);

    const s1 = pos({
      active: 1,
      step: 'precombatMain',
      players: [{ battlefield: [sundial, PLAINS] }, { battlefield: [] }],
    });
    const p1Passed = apply(s1, { type: 'passPriority', player: 1 });
    const p0ManaOnOppTurn = tapLand(p1Passed, 0, 'Plains', 'W');
    expect(
      legalActions(p0ManaOnOppTurn.state).some(
        (a) => a.type === 'activateAbility' && a.oid === oidOf(s1.state, 'Sundial of the Infinite'),
      ),
    ).toBe(false);
  });

  it('Grand Abolisher blocks opponent casts, non-mana abilities, and artifact mana abilities during controller turn', () => {
    const abolisher = creature('Grand Abolisher', 2, 2, {
      cost: { W: 2 },
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'eachOpponent',
          rule: 'cantCastOrActivateArtifactCreatureEnchantmentOnOpponentsTurn',
        },
      ],
    });
    const prism = artifact('Mana Prism', { generic: 2 }, [
      {
        kind: 'activated',
        cost: { mana: mana({}), tapSelf: true, sacrificeSelf: false },
        effects: [{ kind: 'addMana', produces: ['U'], amount: 1 }],
      },
    ]);
    const opt = instant('Opt', [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }], { U: 1 });
    const s0 = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [abolisher] },
        { battlefield: [ISLAND, prism], hand: [opt] },
      ],
    });
    const passed = apply(s0, { type: 'passPriority', player: 0 });
    const oppActions = legalActions(passed.state);
    expect(oppActions.some((a) => a.type === 'castSpell')).toBe(false);
    expect(
      oppActions.some(
        (a) => a.type === 'activateManaAbility' && a.oid === oidOf(s0.state, 'Mana Prism'),
      ),
    ).toBe(false);
    expect(
      oppActions.some(
        (a) => a.type === 'activateManaAbility' && a.oid === oidOf(s0.state, 'Island'),
      ),
    ).toBe(true);

    const s1 = pos({
      active: 1,
      step: 'precombatMain',
      players: [
        { battlefield: [abolisher] },
        { battlefield: [ISLAND, prism], hand: [opt] },
      ],
    });
    const p1Actions = legalActions(s1.state);
    expect(
      p1Actions.some(
        (a) => a.type === 'activateManaAbility' && a.oid === oidOf(s1.state, 'Mana Prism'),
      ),
    ).toBe(true);
    const tapped = tapLand(s1, 1, 'Island', 'U');
    expect(legalActions(tapped.state).some((a) => a.type === 'castSpell')).toBe(true);
  });

  it('Personal Sanctuary prevents damage to controller only during their turn', () => {
    const sanctuary = enchantment('Personal Sanctuary', { generic: 2, W: 1 }, ['W'], [
      { kind: 'staticPlayerRule', players: 'controller', rule: 'preventAllDamageDuringYourTurn' },
    ]);
    const bolt = instant(
      'Shock',
      [{ kind: 'dealDamage', amount: 2, target: { kind: 'targetOpponent' } }],
      { R: 1 },
    );
    const ownTurn = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [sanctuary] },
        { battlefield: [MOUNTAIN], hand: [bolt] },
      ],
    });
    const p1Passed = apply(ownTurn, { type: 'passPriority', player: 0 });
    const mana1 = tapLand(p1Passed, 1, 'Mountain', 'R');
    const castOwn = apply(mana1, {
      type: 'castSpell',
      player: 1,
      oid: handOidOf(mana1.state, 1, 'Shock'),
      targets: [{ kind: 'player', player: 0 }],
    });
    expect(resolveAll(castOwn).state.players[0].life).toBe(20);

    const oppTurn = pos({
      active: 1,
      step: 'precombatMain',
      players: [
        { battlefield: [sanctuary] },
        { battlefield: [MOUNTAIN], hand: [bolt] },
      ],
    });
    const mana2 = tapLand(oppTurn, 1, 'Mountain', 'R');
    const castOpp = apply(mana2, {
      type: 'castSpell',
      player: 1,
      oid: handOidOf(mana2.state, 1, 'Shock'),
      targets: [{ kind: 'player', player: 0 }],
    });
    expect(resolveAll(castOpp).state.players[0].life).toBe(18);
  });

  it('Empires cycle powers up when you control the other two named artifacts', () => {
    const crown = artifact('Crown of Empires', { generic: 2 }, []);
    const throne = artifact('Throne of Empires', { generic: 4 }, []);
    const scepter = artifact('Scepter of Empires', { generic: 3 }, [
      {
        kind: 'activated',
        cost: { mana: mana({}), tapSelf: true, sacrificeSelf: false },
        effects: [
          {
            kind: 'dealDamage',
            amount: 1,
            target: { kind: 'targetPlayerOrPlaneswalker' },
            insteadIf: {
              condition: {
                kind: 'controlsNamedPermanents',
                cardType: 'artifact',
                names: ['Crown of Empires', 'Throne of Empires'],
              },
              amount: 3,
            },
          },
        ],
      },
    ]);
    const without = pos({
      active: 0,
      step: 'precombatMain',
      players: [{ battlefield: [scepter] }, { battlefield: [] }],
    });
    const r1 = resolveAll(
      apply(without, {
        type: 'activateAbility',
        player: 0,
        oid: oidOf(without.state, 'Scepter of Empires'),
        abilityIndex: 0,
        targets: [{ kind: 'player', player: 1 }],
        sacrifices: [],
      }),
    );
    expect(r1.state.players[1].life).toBe(19);

    const withAll = pos({
      active: 0,
      step: 'precombatMain',
      players: [{ battlefield: [scepter, crown, throne] }, { battlefield: [] }],
    });
    const r2 = resolveAll(
      apply(withAll, {
        type: 'activateAbility',
        player: 0,
        oid: oidOf(withAll.state, 'Scepter of Empires'),
        abilityIndex: 0,
        targets: [{ kind: 'player', player: 1 }],
        sacrifices: [],
      }),
    );
    expect(r2.state.players[1].life).toBe(17);
  });

  it('Aegis Angel indestructible and Master Thief control last while source is controlled', () => {
    const bear = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });
    const relic = artifact('Relic', { generic: 1 }, []);
    const angel = creature('Aegis Angel', 5, 5, {
      cost: { generic: 4, W: 2 },
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'grantKeywordUntilEndOfTurn',
              keyword: 'indestructible',
              target: { kind: 'targetPermanent', excludeSource: true },
              duration: 'whileYouControlSource',
            },
          ],
        },
      ],
    });
    const thief = creature('Master Thief', 2, 2, {
      cost: { generic: 2, U: 2 },
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'gainControl',
              target: { kind: 'targetPermanent', filter: { cardTypes: ['artifact'] } },
              duration: 'whileYouControlSource',
            },
          ],
        },
      ],
    });

    const s0 = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [bear, PLAINS, PLAINS, PLAINS, PLAINS, PLAINS, PLAINS], hand: [angel] },
        { battlefield: [] },
      ],
    });
    let cur = s0;
    for (let i = 0; i < 6; i += 1) cur = tapLand(cur, 0, 'Plains', 'W');
    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur.state, 0, 'Aegis Angel'),
      targets: [],
    });
    cur = resolveAll(cur, oidOf(cur.state, 'Grizzly Bears'));
    expect(hasKeywordAbility(cur.state, oidOf(cur.state, 'Grizzly Bears'), 'indestructible')).toBe(true);

    const sThief = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [ISLAND, ISLAND, ISLAND, ISLAND], hand: [thief] },
        { battlefield: [relic] },
      ],
    });
    let ct = sThief;
    for (let i = 0; i < 4; i += 1) ct = tapLand(ct, 0, 'Island', 'U');
    ct = apply(ct, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(ct.state, 0, 'Master Thief'),
      targets: [],
    });
    ct = resolveAll(ct);
    const relicOid = oidOf(ct.state, 'Relic');
    expect(controllerOf(ct.state, relicOid)).toBe(0);
  });

  it('Spirit Mantle grants protection from creatures and Lure forces all blockers', () => {
    const mantle = aura('Spirit Mantle', { generic: 1, W: 1 }, ['W'], 'creature', [
      { kind: 'statBonus', power: 1, toughness: 1 },
      {
        kind: 'grantKeywordAbilities',
        grants: [{ kind: 'protection', quality: { kind: 'cardType', cardType: 'creature' } }],
      },
    ]);
    const attacker = creature('Bear', 2, 2, { cost: { generic: 1, G: 1 } });
    const blocker = creature('Wall', 2, 2, { cost: { generic: 1, G: 1 } });
    const s0 = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [attacker, PLAINS, PLAINS], hand: [mantle] },
        { battlefield: [blocker] },
      ],
    });
    const atkOid = oidOf(s0.state, 'Bear');
    let cm = tapLand(tapLand(s0, 0, 'Plains', 'W'), 0, 'Plains', 'W');
    cm = resolveAll(
      apply(cm, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(cm.state, 0, 'Spirit Mantle'),
        targets: [{ kind: 'permanent', oid: atkOid }],
      }),
    );
    const atCombat = stepTo(cm, 'declareAttackers', 0);
    const attacked = apply(atCombat, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: atkOid, defender: 1 }],
    });
    const atBlock = stepTo(attacked, 'declareBlockers', 0);
    const blockChoices = legalActions(atBlock.state).filter((a) => a.type === 'declareBlockers');
    expect(blockChoices.every((a) => a.blocks.length === 0)).toBe(true);

    const lure = aura('Lure', { generic: 1, G: 2 }, ['G'], 'creature', [{ kind: 'mustBeBlockedByAll' }]);
    const b1 = creature('Elf One', 1, 1, { cost: { G: 1 } });
    const b2 = creature('Elf Two', 1, 1, { cost: { G: 1 } });
    const sLure = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [attacker, FOREST, FOREST, FOREST], hand: [lure] },
        { battlefield: [b1, b2] },
      ],
    });
    const lureAtk = oidOf(sLure.state, 'Bear');
    let cl = sLure;
    for (let i = 0; i < 3; i += 1) cl = tapLand(cl, 0, 'Forest', 'G');
    cl = resolveAll(
      apply(cl, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(cl.state, 0, 'Lure'),
        targets: [{ kind: 'permanent', oid: lureAtk }],
      }),
    );
    const lCombat = stepTo(cl, 'declareAttackers', 0);
    const lAfterAtk = apply(lCombat, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: lureAtk, defender: 1 }],
    });
    const lBlock = stepTo(lAfterAtk, 'declareBlockers', 0);
    const legalBlocks = legalActions(lBlock.state).filter((a) => a.type === 'declareBlockers');
    expect(legalBlocks.length).toBeGreaterThan(0);
    expect(legalBlocks.every((a) => a.blocks.length === 2)).toBe(true);
  });

  it('Brink of Disaster destroys tapped enchanted permanent and Worldslayer spares itself', () => {
    const brink = aura(
      'Brink of Disaster',
      { generic: 2, B: 2 },
      ['B'],
      'permanent',
      [],
      [
        {
          kind: 'triggered',
          condition: 'enchantedPermanentBecomesTapped',
          effects: [{ kind: 'destroyPermanent', target: { kind: 'enchantedPermanent' } }],
        },
      ],
    );
    const targetLand = parseCard({ ...PLAINS, id: 'target-plains', set: { code: 'TST', collectorNumber: 901 } });
    const s0 = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [SWAMP, SWAMP, SWAMP, SWAMP, targetLand], hand: [brink] },
        { battlefield: [] },
      ],
    });
    const plainsOid = oidOf(s0.state, 'Plains');
    let cb = s0;
    for (let i = 0; i < 4; i += 1) cb = tapLand(cb, 0, 'Swamp', 'B');
    cb = resolveAll(
      apply(cb, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(cb.state, 0, 'Brink of Disaster'),
        targets: [{ kind: 'permanent', oid: plainsOid }],
      }),
    );
    const resolved = resolveAll(tapLand(cb, 0, 'Plains', 'W'));
    expect(resolved.state.battlefield).not.toContain(plainsOid);

    const worldslayer = parseCard({
      kind: 'artifact',
      id: 'm12-worldslayer',
      name: 'Worldslayer',
      rarity: 'rare',
      set: { code: 'M12', collectorNumber: 222 },
      manaCost: mana({ generic: 5 }),
      colors: [],
      subtypes: ['Equipment'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'equippedCreatureDealsCombatDamageToPlayer',
          effects: [
            {
              kind: 'destroyPermanent',
              scope: 'allPermanents',
              excludeSource: true,
              target: { kind: 'noTarget' },
            },
          ],
        },
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 5 }), tapSelf: false, sacrificeSelf: false },
          attach: { modifications: [] },
          effects: [],
        },
      ],
    });
    const bear = creature('Bear', 2, 2, { cost: { generic: 1, G: 1 } });
    const sWorld = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [bear, worldslayer, PLAINS, PLAINS, PLAINS, PLAINS, PLAINS] },
        { battlefield: [MOUNTAIN] },
      ],
    });
    const bearOid = oidOf(sWorld.state, 'Bear');
    const wsOid = oidOf(sWorld.state, 'Worldslayer');
    let sw = sWorld;
    for (let i = 0; i < 5; i += 1) sw = tapLand(sw, 0, 'Plains', 'W');
    const equipped = resolveAll(
      apply(sw, {
        type: 'activateAbility',
        player: 0,
        oid: wsOid,
        abilityIndex: 1,
        targets: [{ kind: 'permanent', oid: bearOid }],
        sacrifices: [],
      }),
    );
    const atAtk = stepTo(equipped, 'declareAttackers', 0);
    const attacked = apply(atAtk, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: bearOid, defender: 1 }],
    });
    const afterDmg = resolveAll(stepTo(attacked, 'endCombat', 0));
    expect(afterDmg.state.battlefield).toEqual([wsOid]);
  });

  it('Adaptive Automaton chooses a creature type and Sutured Ghoul tracks exiled total P/T', () => {
    const automaton = parseCard({
      kind: 'creature',
      id: 'm12-auto',
      name: 'Adaptive Automaton',
      rarity: 'rare',
      set: { code: 'M12', collectorNumber: 201 },
      manaCost: mana({ generic: 3 }),
      colors: [],
      subtypes: ['Construct'],
      artifact: true,
      power: 2,
      toughness: 2,
      entryReplacement: { kind: 'chooseCreatureType' },
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          printedSubjectReference: 'thisCreature',
          modification: { kind: 'addChosenCreatureType' },
        },
        {
          kind: 'static',
          scope: 'otherCreaturesYouControl',
          subtype: null,
          subtypeChosen: true,
          modification: { kind: 'statBonus', power: 1, toughness: 1 },
        },
      ],
    });
    const goblin = creature('Goblin Raider', 2, 2, {
      cost: { generic: 1, R: 1 },
      subtypes: ['Goblin'],
    });
    const sAuto = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [goblin, PLAINS, PLAINS, PLAINS], hand: [automaton] },
        { battlefield: [] },
      ],
    });
    let ca = sAuto;
    for (let i = 0; i < 3; i += 1) ca = tapLand(ca, 0, 'Plains', 'W');
    ca = apply(ca, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(ca.state, 0, 'Adaptive Automaton'),
      targets: [],
    });
    ca = apply(ca, { type: 'passPriority', player: 0 });
    ca = apply(ca, { type: 'passPriority', player: 1 });
    if (ca.state.turn.awaiting !== null) {
      const dec = pendingDecision(ca.state)!;
      const goblinChoice = dec.options.find(
        (o) => 'creatureType' in o && o.creatureType === 'Goblin',
      )!;
      ca = apply(ca, goblinChoice);
    }
    const autoOid = oidOf(ca.state, 'Adaptive Automaton');
    expect(lookupObject(ca.state.objects, autoOid)?.chosenCreatureType).toBe('Goblin');
    expect(powerOf(ca.state, oidOf(ca.state, 'Goblin Raider'))).toBe(3);
    expect(toughnessOf(ca.state, oidOf(ca.state, 'Goblin Raider'))).toBe(3);

    const ghoul = parseCard({
      kind: 'creature',
      id: 'm12-ghoul',
      name: 'Sutured Ghoul',
      rarity: 'rare',
      set: { code: 'M12', collectorNumber: 112 },
      manaCost: mana({ generic: 4, B: 3 }),
      colors: ['B'],
      subtypes: ['Zombie'],
      keywords: ['trample'],
      power: 0,
      toughness: 0,
      entryReplacement: { kind: 'exileAnyNumberFromGraveyard', filter: { cardTypes: ['creature'] } },
      characteristicPowerToughness: { kind: 'linkedExileTotalStats' },
    });
    const big = creature('Craw Wurm', 6, 4, { cost: { generic: 4, G: 2 } });
    const small = creature('Bear', 2, 2, { cost: { generic: 1, G: 1 } });
    const sGhoul = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        {
          battlefield: [SWAMP, SWAMP, SWAMP, SWAMP, SWAMP, SWAMP, SWAMP],
          hand: [ghoul],
          graveyard: [big, small],
        },
        { battlefield: [] },
      ],
    });
    let cg = sGhoul;
    for (let i = 0; i < 7; i += 1) cg = tapLand(cg, 0, 'Swamp', 'B');
    cg = resolveAll(
      apply(cg, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(cg.state, 0, 'Sutured Ghoul'),
        targets: [],
      }),
    );
    const ghoulOid = oidOf(cg.state, 'Sutured Ghoul');
    expect(powerOf(cg.state, ghoulOid)).toBe(8);
    expect(toughnessOf(cg.state, ghoulOid)).toBe(6);
  });

  it('Mind Unbound accumulates lore counters and draws matching cards each upkeep', () => {
    const mindUnbound = enchantment('Mind Unbound', { generic: 4, U: 2 }, ['U'], [
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'phase', step: 'upkeep', controller: 'you' },
        effects: [
          { kind: 'putCounters', counter: 'lore', count: 1, target: { kind: 'selfPermanent' } },
          {
            kind: 'drawCards',
            count: { kind: 'sourceCounterCount', counter: 'lore', sourceNoun: 'enchantment' },
            target: { kind: 'noTarget' },
          },
        ],
      },
    ]);
    const s0 = pos({
      active: 1,
      step: 'end',
      players: [
        { battlefield: [mindUnbound], library: [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND] },
        { battlefield: [], library: [PLAINS, PLAINS, PLAINS] },
      ],
    });
    const afterUpkeep = resolveAll(stepTo(s0, 'precombatMain', 0));
    const mindObj = lookupObject(afterUpkeep.state.objects, oidOf(afterUpkeep.state, 'Mind Unbound'))!;
    expect(counterCount(mindObj.counters, 'lore')).toBe(1);
    expect(afterUpkeep.state.players[0].hand.length).toBeGreaterThanOrEqual(2);
  });

  it('Turn to Frog overwrites P/T, color, subtype, and removes abilities until end of turn', () => {
    const turnToFrog = instant(
      'Turn to Frog',
      [
        {
          kind: 'setCreatureCharacteristicsUntilEndOfTurn',
          target: { kind: 'targetCreature' },
          power: 1,
          toughness: 1,
          colors: ['U'],
          subtypes: ['Frog'],
          loseAllAbilities: true,
        },
      ],
      { generic: 1, U: 1 },
    );
    const angel = creature('Serra Angel', 4, 4, {
      cost: { generic: 3, W: 2 },
      keywords: ['flying', 'vigilance'],
    });
    const s0 = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [ISLAND, ISLAND], hand: [turnToFrog] },
        { battlefield: [angel] },
      ],
    });
    let cur = tapLand(tapLand(s0, 0, 'Island', 'U'), 0, 'Island', 'U');
    const angelOid = oidOf(cur.state, 'Serra Angel');
    cur = resolveAll(
      apply(cur, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(cur.state, 0, 'Turn to Frog'),
        targets: [{ kind: 'permanent', oid: angelOid }],
      }),
    );
    expect(powerOf(cur.state, angelOid)).toBe(1);
    expect(toughnessOf(cur.state, angelOid)).toBe(1);
    expect(hasKeyword(cur.state, angelOid, 'flying')).toBe(false);

    const nextTurn = stepTo(cur, 'precombatMain', 1);
    expect(powerOf(nextTurn.state, angelOid)).toBe(4);
    expect(toughnessOf(nextTurn.state, angelOid)).toBe(4);
    expect(hasKeyword(nextTurn.state, angelOid, 'flying')).toBe(true);
  });

  it("Jace's Archivist, Monomania, Doubling Chant, and Scrambleverse execute cleanly", () => {
    const archivist = sorcery('Wheel', [{ kind: 'eachPlayerDiscardsHandDrawsGreatest' }], { U: 1 });
    const sArch = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [ISLAND], hand: [archivist, PLAINS], library: [ISLAND, ISLAND, ISLAND, ISLAND] },
        { battlefield: [], hand: [SWAMP, SWAMP, SWAMP], library: [FOREST, FOREST, FOREST, FOREST] },
      ],
    });
    const rArch = resolveAll(
      apply(tapLand(sArch, 0, 'Island', 'U'), {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(sArch.state, 0, 'Wheel'),
        targets: [null],
      }),
    );
    expect(rArch.state.players[0].hand).toHaveLength(3);
    expect(rArch.state.players[1].hand).toHaveLength(3);

    const monomania = sorcery(
      'Monomania',
      [{ kind: 'chooseCardInHandDiscardRest', target: { kind: 'targetPlayer' } }],
      { generic: 3, B: 2 },
    );
    const sMono = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [SWAMP, SWAMP, SWAMP, SWAMP, SWAMP], hand: [monomania] },
        { battlefield: [], hand: [PLAINS, ISLAND, MOUNTAIN, FOREST] },
      ],
    });
    let cm = sMono;
    for (let i = 0; i < 5; i += 1) cm = tapLand(cm, 0, 'Swamp', 'B');
    cm = resolveAll(
      apply(cm, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(cm.state, 0, 'Monomania'),
        targets: [{ kind: 'player', player: 1 }],
      }),
    );
    expect(cm.state.players[1].hand).toHaveLength(1);

    const bear = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });
    const chant = sorcery(
      'Doubling Chant',
      [{ kind: 'searchLibraryForCopiesOfControlledCreatures' }],
      { generic: 5, G: 1 },
    );
    const sChant = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        {
          battlefield: [bear, FOREST, FOREST, FOREST, FOREST, FOREST, FOREST],
          hand: [chant],
          library: [bear, ISLAND],
        },
        { battlefield: [] },
      ],
    });
    let cc = sChant;
    for (let i = 0; i < 6; i += 1) cc = tapLand(cc, 0, 'Forest', 'G');
    cc = resolveAll(
      apply(cc, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(cc.state, 0, 'Doubling Chant'),
        targets: [null],
      }),
    );
    const bears = cc.state.battlefield.filter(
      (oid) => lookupObject(cc.state.objects, oid)?.card.name === 'Grizzly Bears',
    );
    expect(bears).toHaveLength(2);

    const scramble = sorcery(
      'Scrambleverse',
      [{ kind: 'scrambleControl', filter: { excludeCardTypes: ['land'] }, untap: true }],
      { R: 1 },
    );
    const rel1 = artifact('Relic One', { generic: 1 }, []);
    const rel2 = artifact('Relic Two', { generic: 1 }, []);
    const sScramble = pos({
      active: 0,
      step: 'precombatMain',
      seed: 'wave17g-scramble-42',
      players: [
        { battlefield: [MOUNTAIN, rel1], hand: [scramble] },
        { battlefield: [rel2] },
      ],
    });
    const rScramble = resolveAll(
      apply(tapLand(sScramble, 0, 'Mountain', 'R'), {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(sScramble.state, 0, 'Scrambleverse'),
        targets: [null],
      }),
    );
    expect([0, 1]).toContain(controllerOf(rScramble.state, oidOf(rScramble.state, 'Relic One')));
    expect([0, 1]).toContain(controllerOf(rScramble.state, oidOf(rScramble.state, 'Relic Two')));
  });

  it('Stonehorn Dignitary skips combat, Crumbling Colossus sacrifices at end of combat, and Sorin queues turn control', () => {
    const stonehorn = creature('Stonehorn Dignitary', 1, 4, {
      cost: { generic: 3, W: 1 },
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [{ kind: 'skipNextCombatPhase', target: { kind: 'targetOpponent' } }],
        },
      ],
    });
    const sSkip = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [PLAINS, PLAINS, PLAINS, PLAINS], hand: [stonehorn] },
        { battlefield: [creature('Bear', 2, 2, { cost: { G: 1 } })] },
      ],
    });
    let cs = sSkip;
    for (let i = 0; i < 4; i += 1) cs = tapLand(cs, 0, 'Plains', 'W');
    cs = resolveAll(
      apply(cs, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(cs.state, 0, 'Stonehorn Dignitary'),
        targets: [],
      }),
    );
    expect(cs.state.skipNextCombatPhases?.[1]).toBe(1);
    const p1Main1 = stepTo(cs, 'precombatMain', 1);
    const nextStep = apply(
      apply(p1Main1, { type: 'passPriority', player: 1 }),
      { type: 'passPriority', player: 0 },
    );
    expect(nextStep.state.turn.step).toBe('postcombatMain');

    const colossus = creature('Crumbling Colossus', 7, 4, {
      cost: { generic: 5 },
      artifact: true,
      keywords: ['trample'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfAttacks',
          effects: [{ kind: 'sacrificeSelfAtEndOfCombat', target: { kind: 'selfCreature' } }],
        },
      ],
    });
    const sCol = pos({
      active: 0,
      step: 'declareAttackers',
      players: [{ battlefield: [colossus] }, { battlefield: [] }],
    });
    const colOid = oidOf(sCol.state, 'Crumbling Colossus');
    const cAfterAtk = resolveAll(
      apply(sCol, {
        type: 'declareAttackers',
        player: 0,
        attackers: [{ oid: colOid, defender: 1 }],
      }),
    );
    const cAfterCombat = stepTo(cAfterAtk, 'postcombatMain', 0);
    expect(cAfterCombat.state.battlefield).not.toContain(colOid);

    const mindslaver = sorcery(
      'Control Next Turn',
      [{ kind: 'controlPlayerNextTurn', target: { kind: 'targetPlayer' } }],
      { B: 1 },
    );
    const sCtrl = pos({
      active: 0,
      step: 'precombatMain',
      players: [{ battlefield: [SWAMP], hand: [mindslaver] }, { battlefield: [] }],
    });
    const rCtrl = resolveAll(
      apply(tapLand(sCtrl, 0, 'Swamp', 'B'), {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(sCtrl.state, 0, 'Control Next Turn'),
        targets: [{ kind: 'player', player: 1 }],
      }),
    );
    expect(rCtrl.state.pendingTurnControls).toEqual([{ target: 1, controller: 0 }]);
    const p1Turn = stepTo(rCtrl, 'precombatMain', 1);
    expect(p1Turn.state.activeTurnControl).toEqual({ controlledPlayer: 1, controller: 0 });
    const p0NextTurn = stepTo(p1Turn, 'precombatMain', 0);
    expect(p0NextTurn.state.activeTurnControl).toBeUndefined();
  });

  it("Chandra's Phoenix returns from graveyard and Vengeful Pharaoh destroys attacker from graveyard", () => {
    const phoenix = creature("Chandra's Phoenix", 2, 2, {
      cost: { generic: 1, R: 2 },
      keywords: ['flying', 'haste'],
      abilities: [
        {
          kind: 'triggered',
          triggerZone: 'graveyard',
          condition: 'opponentDealtDamageBySpellOrPlaneswalkerYouControl',
          effects: [{ kind: 'returnSourceFromGraveyard', destination: 'hand' }],
        },
      ],
    });
    const bolt = instant(
      'Shock',
      [{ kind: 'dealDamage', amount: 2, target: { kind: 'targetOpponent' } }],
      { R: 1 },
    );
    const sPhx = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [MOUNTAIN], hand: [bolt], graveyard: [phoenix] },
        { battlefield: [] },
      ],
    });
    const rPhx = resolveAll(
      apply(tapLand(sPhx, 0, 'Mountain', 'R'), {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(sPhx.state, 0, 'Shock'),
        targets: [{ kind: 'player', player: 1 }],
      }),
    );
    expect(
      rPhx.state.players[0].hand.map((oid) => lookupObject(rPhx.state.objects, oid)?.card.name),
    ).toEqual(["Chandra's Phoenix"]);
    expect(
      rPhx.state.players[0].graveyard.map((oid) => lookupObject(rPhx.state.objects, oid)?.card.name),
    ).toEqual(['Shock']);

    const pharaoh = creature('Vengeful Pharaoh', 5, 4, {
      cost: { generic: 2, B: 3 },
      keywords: ['deathtouch'],
      abilities: [
        {
          kind: 'triggered',
          triggerZone: 'graveyard',
          condition: 'combatDamageDealtToYouOrPlaneswalkerYouControl',
          effects: [
            { kind: 'destroyPermanent', target: { kind: 'targetCreature', filter: { combat: 'attacking' } } },
            { kind: 'putSourceCardOnTopOfLibrary' },
          ],
        },
      ],
    });
    const atk = creature('Bear', 2, 2, { cost: { G: 1 } });
    const sPha = pos({
      active: 1,
      step: 'declareAttackers',
      players: [
        { battlefield: [], graveyard: [pharaoh], library: [PLAINS] },
        { battlefield: [atk] },
      ],
    });
    const atkOid = oidOf(sPha.state, 'Bear');
    const rPha = resolveAll(
      stepTo(
        apply(sPha, {
          type: 'declareAttackers',
          player: 1,
          attackers: [{ oid: atkOid, defender: 0 }],
        }),
        'endCombat',
        1,
      ),
    );
    expect(rPha.state.battlefield).not.toContain(atkOid);
    expect(lookupObject(rPha.state.objects, rPha.state.players[0].library[0]!)?.card.name).toBe(
      'Vengeful Pharaoh',
    );
  });
});
