import {
  mana,
  parseCard,
  ZERO_MANA_COST,
  type ArtifactCard,
  type CreatureCard,
  type EnchantmentCard,
  type InstantCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  characteristicsOf,
  controllerOf,
  counterCount,
  hasKeyword,
  legalActions,
  lookupObject,
  powerOf,
  scenario,
  toughnessOf,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { creature, FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const SET = { code: 'P45', collectorNumber: 1 };

function passUntilEmpty(cur: ReduceResult): ReduceResult {
  let current = cur;
  for (let i = 0; i < 60; i += 1) {
    if (current.state.turn.awaiting !== null) break;
    if (current.state.stack.length === 0) break;
    const pass = legalActions(current.state).find((a) => a.type === 'passPriority');
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

function advanceUntil(
  cur: ReduceResult,
  predicate: (state: ReduceResult['state']) => boolean,
  maxSteps = 160,
): ReduceResult {
  let current = cur;
  for (let i = 0; i < maxSteps; i += 1) {
    if (predicate(current.state)) return current;
    const actions = legalActions(current.state);
    const pass = actions.find((a) => a.type === 'passPriority');
    if (pass) {
      current = apply(current, pass);
      continue;
    }
    const noAttackers = actions.find((a) => a.type === 'declareAttackers' && a.attackers.length === 0);
    if (noAttackers) {
      current = apply(current, noAttackers);
      continue;
    }
    const noBlockers = actions.find((a) => a.type === 'declareBlockers' && a.blocks.length === 0);
    if (noBlockers) {
      current = apply(current, noBlockers);
      continue;
    }
    const discard = actions.find((a) => a.type === 'discard');
    if (discard) {
      current = apply(current, discard);
      continue;
    }
    break;
  }
  return current;
}

describe('Pareto 45A: Guildpact (gpt) & Dissension (dis) RGD block closure kernel mechanics', () => {
  it('Benediction of Moons & Graven Dominator: life per player and base 1/1 until EOT', () => {
    const benediction = parseCard({
      id: 'p45-benediction',
      name: 'Benediction of Moons',
      set: SET,
      rarity: 'common',
      kind: 'sorcery',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      effects: [
        { kind: 'pareto45aRgdCloseAction', mode: 'gainOneLifePerPlayer', target: { kind: 'noTarget' } },
      ],
    }) as SorceryCard;

    const dominator = parseCard({
      id: 'p45-dominator',
      name: 'Graven Dominator',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      manaCost: mana({ generic: 4, W: 2 }),
      colors: ['W'],
      subtypes: ['Gargoyle'],
      power: 4,
      toughness: 4,
      keywords: ['flying'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'pareto45aRgdCloseAction',
              mode: 'eachOtherCreatureBasePt11UntilEot',
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
    }) as CreatureCard;

    const bigBear = creature('Big Bear', 5, 5);

    let cur = scenario({
      seed: 'p45-benediction-dominator',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: bigBear, controller: 1 },
      ],
      hands: [[benediction, dominator], []],
      libraries: [[PLAINS], [ISLAND]],
    });

    const benOid = handOidOf(cur.state, 0, 'Benediction of Moons');
    cur = apply(cur, { type: 'castSpell', player: 0, oid: benOid, targets: [null] });
    cur = passUntilEmpty(cur);
    expect(cur.state.players[0].life).toBe(22);

    const domOid = handOidOf(cur.state, 0, 'Graven Dominator');
    cur = apply(cur, { type: 'castSpell', player: 0, oid: domOid, targets: [] });
    cur = passUntilEmpty(cur);
    const bearOid = oidOf(cur.state, 'Big Bear');
    expect(powerOf(cur.state, bearOid)).toBe(1);
    expect(toughnessOf(cur.state, bearOid)).toBe(1);
    expect(powerOf(cur.state, domOid)).toBe(4);
  });

  it('Sky Swallower: permanent control donation of all other controlled permanents', () => {
    const swallower = parseCard({
      id: 'p45-swallower',
      name: 'Sky Swallower',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      manaCost: mana({ generic: 3, U: 2 }),
      colors: ['U'],
      subtypes: ['Leviathan'],
      power: 8,
      toughness: 8,
      keywords: ['flying'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'pareto45aRgdCloseAction',
              mode: 'targetOpponentGainsControlOfAllOtherPermanentsYouControl',
              target: { kind: 'targetOpponent' },
            },
          ],
        },
      ],
    }) as CreatureCard;

    const myBear = creature('My Bear', 2, 2);

    let cur = scenario({
      seed: 'p45-swallower',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: myBear, controller: 0 },
        { card: MOUNTAIN, controller: 1 },
      ],
      hands: [[swallower], []],
      libraries: [[ISLAND], [MOUNTAIN]],
    });

    const myBearOid = oidOf(cur.state, 'My Bear');
    const swalOid = handOidOf(cur.state, 0, 'Sky Swallower');
    cur = apply(cur, { type: 'castSpell', player: 0, oid: swalOid, targets: [] });
    cur = passUntilEmpty(cur);
    const chooseTarget = legalActions(cur.state).find((a) => a.type === 'chooseTriggerTargets');
    if (chooseTarget) {
      cur = apply(cur, chooseTarget);
      cur = passUntilEmpty(cur);
    }
    expect(controllerOf(cur.state, swalOid)).toBe(0);
    expect(controllerOf(cur.state, myBearOid)).toBe(1);
  });

  it('Crash Landing & Culling Sun: lose flying + Forest damage, and destroy MV <= 3', () => {
    const crashLanding = parseCard({
      id: 'p45-crash',
      name: 'Crash Landing',
      set: SET,
      rarity: 'uncommon',
      kind: 'instant',
      manaCost: mana({ generic: 2, G: 1 }),
      colors: ['G'],
      effects: [
        {
          kind: 'pareto45aRgdCloseAction',
          mode: 'crashLandingLoseFlyingAndDamageByForests',
          target: { kind: 'targetCreature', restriction: { kind: 'withKeyword', keyword: 'flying' } },
        },
      ],
    }) as InstantCard;

    const cullingSun = parseCard({
      id: 'p45-culling',
      name: 'Culling Sun',
      set: SET,
      rarity: 'rare',
      kind: 'sorcery',
      manaCost: mana({ generic: 2, W: 2, B: 1 }),
      colors: ['W', 'B'],
      effects: [
        {
          kind: 'pareto45aRgdCloseAction',
          mode: 'destroyEachCreatureMv3OrLess',
          target: { kind: 'noTarget' },
        },
      ],
    }) as SorceryCard;

    const flyer = parseCard({
      id: 'p45-flyer',
      name: 'Big Flyer',
      set: SET,
      rarity: 'common',
      kind: 'creature',
      manaCost: mana({ generic: 4, U: 1 }),
      colors: ['U'],
      subtypes: ['Drake'],
      power: 4,
      toughness: 5,
      keywords: ['flying'],
    }) as CreatureCard;
    const small = parseCard({
      id: 'p45-small',
      name: 'Small Guy',
      set: SET,
      rarity: 'common',
      kind: 'creature',
      manaCost: mana({ generic: 1, W: 1 }),
      colors: ['W'],
      subtypes: ['Soldier'],
      power: 2,
      toughness: 2,
    }) as CreatureCard;

    let cur = scenario({
      seed: 'p45-crash-culling',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: flyer, controller: 1 },
        { card: small, controller: 1 },
      ],
      hands: [[crashLanding, cullingSun], []],
      libraries: [[FOREST], [PLAINS]],
    });

    const flyerOid = oidOf(cur.state, 'Big Flyer');
    const smallOid = oidOf(cur.state, 'Small Guy');
    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur.state, 0, 'Crash Landing'),
      targets: [{ kind: 'permanent', oid: flyerOid }],
    });
    cur = passUntilEmpty(cur);
    expect(hasKeyword(cur.state, flyerOid, 'flying')).toBe(false);
    expect(lookupObject(cur.state.objects, flyerOid)?.damage).toBe(3);

    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur.state, 0, 'Culling Sun'),
      targets: [null],
    });
    cur = passUntilEmpty(cur);
    expect(lookupObject(cur.state.objects, smallOid)?.zone).toBe('graveyard');
    expect(lookupObject(cur.state.objects, flyerOid)?.zone).toBe('battlefield');
  });

  it('Cerebral Vortex: draws 2 cards then deals damage equal to total cards drawn this turn', () => {
    const vortex = parseCard({
      id: 'p45-vortex',
      name: 'Cerebral Vortex',
      set: SET,
      rarity: 'rare',
      kind: 'instant',
      manaCost: mana({ generic: 1, U: 1, R: 1 }),
      colors: ['U', 'R'],
      effects: [
        {
          kind: 'pareto45aRgdCloseAction',
          mode: 'cerebralVortexDrawAndDamage',
          target: { kind: 'targetPlayer' },
        },
      ],
    }) as InstantCard;

    let cur = scenario({
      seed: 'p45-vortex',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
      hands: [[vortex], []],
      libraries: [[ISLAND], [PLAINS, PLAINS, PLAINS, PLAINS]],
    });

    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur.state, 0, 'Cerebral Vortex'),
      targets: [{ kind: 'player', player: 1 }],
    });
    cur = passUntilEmpty(cur);
    expect(cur.state.players[1].hand.length).toBe(2);
    expect(cur.state.players[1].life).toBe(18);
  });

  it('Bioplasm & Witch-Maw Nephilim: attack triggers exile-pump and power>=10 trample', () => {
    const bioplasm = parseCard({
      id: 'p45-bioplasm',
      name: 'Bioplasm',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      manaCost: mana({ generic: 3, G: 2 }),
      colors: ['G'],
      subtypes: ['Ooze'],
      power: 4,
      toughness: 4,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfAttacks',
          effects: [
            { kind: 'pareto45aRgdCloseAction', mode: 'bioplasmExileTopPump', target: { kind: 'noTarget' } },
          ],
        },
      ],
    }) as CreatureCard;

    const nephilim = parseCard({
      id: 'p45-nephilim',
      name: 'Witch-Maw Nephilim',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      manaCost: mana({ G: 1, W: 1, U: 1, B: 1 }),
      colors: ['W', 'U', 'B', 'G'],
      subtypes: ['Nephilim'],
      power: 10,
      toughness: 10,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfAttacks',
          effects: [
            {
              kind: 'pareto45aRgdCloseAction',
              mode: 'gainTrampleUntilEotIfPower10OrGreater',
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
    }) as CreatureCard;

    const topBeast = creature('Top Beast', 3, 5);

    let cur = scenario({
      seed: 'p45-bioplasm-nephilim',
      active: 0,
      step: 'beginCombat',
      battlefield: [
        { card: bioplasm, controller: 0 },
        { card: nephilim, controller: 0 },
      ],
      hands: [[], []],
      libraries: [[topBeast, FOREST], [PLAINS]],
    });

    const bioOid = oidOf(cur.state, 'Bioplasm');
    const nephOid = oidOf(cur.state, 'Witch-Maw Nephilim');
    cur = advanceUntil(cur, (s) => legalActions(s).some((a) => a.type === 'declareAttackers'));
    const attackBoth = legalActions(cur.state).find(
      (a) => a.type === 'declareAttackers' && a.attackers.length === 2,
    );
    expect(attackBoth).toBeDefined();
    cur = apply(cur, attackBoth!);
    cur = passUntilEmpty(cur);
    expect(powerOf(cur.state, bioOid)).toBe(7);
    expect(toughnessOf(cur.state, bioOid)).toBe(9);
    expect(hasKeyword(cur.state, nephOid, 'trample')).toBe(true);
  });

  it('Petrified Wood-Kin (Bloodthirst X) & Guardian of the Guildpact (Protection from monocolored)', () => {
    const bolt = parseCard({
      id: 'p45-bolt',
      name: 'Shock Bolt',
      set: SET,
      rarity: 'common',
      kind: 'instant',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
    }) as InstantCard;

    const woodKin = parseCard({
      id: 'p45-woodkin',
      name: 'Petrified Wood-Kin',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      manaCost: mana({ generic: 6, G: 1 }),
      colors: ['G'],
      subtypes: ['Elemental', 'Warrior'],
      power: 3,
      toughness: 3,
      cannotBeCountered: true,
      keywordAbilities: [{ kind: 'protection', quality: { kind: 'cardType', cardType: 'instant' } }],
      entryReplacement: {
        kind: 'entersWithCounters',
        counter: 'plusOnePlusOne',
        count: { kind: 'damageDealtToOpponentsThisTurn' },
        onlyIfOpponentDealtDamageThisTurn: true,
      },
    }) as CreatureCard;

    const guardian = parseCard({
      id: 'p45-guardian',
      name: 'Guardian of the Guildpact',
      set: SET,
      rarity: 'common',
      kind: 'creature',
      manaCost: mana({ generic: 3, W: 1 }),
      colors: ['W'],
      subtypes: ['Spirit'],
      power: 2,
      toughness: 3,
      keywordAbilities: [{ kind: 'protection', quality: { kind: 'monocolored' } }],
    }) as CreatureCard;

    let cur = scenario({
      seed: 'p45-woodkin-guardian',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: guardian, controller: 1 },
      ],
      hands: [[bolt, woodKin], []],
      libraries: [[FOREST], [PLAINS]],
    });

    const guardianOid = oidOf(cur.state, 'Guardian of the Guildpact');
    const boltOid = handOidOf(cur.state, 0, 'Shock Bolt');
    const boltTargetsGuardian = legalActions(cur.state).some(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === boltOid &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === guardianOid,
    );
    expect(boltTargetsGuardian).toBe(false);

    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: boltOid,
      targets: [{ kind: 'player', player: 1 }],
    });
    cur = passUntilEmpty(cur);
    const wkOid = handOidOf(cur.state, 0, 'Petrified Wood-Kin');
    cur = apply(cur, { type: 'castSpell', player: 0, oid: wkOid, targets: [] });
    cur = passUntilEmpty(cur);
    expect(counterCount(lookupObject(cur.state.objects, wkOid)!.counters, 'plusOnePlusOne')).toBe(3);
    expect(powerOf(cur.state, wkOid)).toBe(6);
  });

  it('Forecast (Steeling Stance): activates from hand during your upkeep once per turn', () => {
    const steelingStance = parseCard({
      id: 'p45-steeling',
      name: 'Steeling Stance',
      set: SET,
      rarity: 'common',
      kind: 'instant',
      manaCost: mana({ generic: 1, W: 2 }),
      colors: ['W'],
      effects: [
        {
          kind: 'pumpUntilEndOfTurn',
          power: 1,
          toughness: 1,
          scope: 'permanentsYouControl',
          scopeFilter: { cardTypes: ['creature'] },
          target: { kind: 'noTarget' },
        },
      ],
      abilities: [
        {
          kind: 'activated',
          activationZone: 'hand',
          forecast: 'card',
          cost: { mana: mana({ W: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [
            { kind: 'pumpUntilEndOfTurn', power: 1, toughness: 1, target: { kind: 'targetCreature' } },
          ],
        },
      ],
    }) as InstantCard;

    const bear = creature('Bear', 2, 2);

    let cur = scenario({
      seed: 'p45-forecast',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: bear, controller: 0 },
      ],
      hands: [[steelingStance], []],
      libraries: [
        [PLAINS, PLAINS],
        [ISLAND, ISLAND],
      ],
    });

    const stanceOid = handOidOf(cur.state, 0, 'Steeling Stance');
    const bearOid = oidOf(cur.state, 'Bear');
    // Cannot forecast during main phase
    expect(
      legalActions(cur.state).some(
        (a) => a.type === 'activateAbility' && a.oid === stanceOid && a.abilityIndex === 0,
      ),
    ).toBe(false);
    // Advance to player 0's next upkeep
    cur = advanceUntil(cur, (s) => s.turn.active === 0 && s.turn.step === 'upkeep' && s.turn.number > 1);
    const forecastAct = legalActions(cur.state).find(
      (a) => a.type === 'activateAbility' && a.oid === stanceOid && a.abilityIndex === 0,
    );
    expect(forecastAct).toBeDefined();
    cur = apply(cur, forecastAct!);
    cur = passUntilEmpty(cur);
    expect(powerOf(cur.state, bearOid)).toBe(3);
    expect(toughnessOf(cur.state, bearOid)).toBe(3);
    expect(lookupObject(cur.state.objects, stanceOid)?.zone).toBe('hand');
    const secondForecast = legalActions(cur.state).find(
      (a) => a.type === 'activateAbility' && a.oid === stanceOid && a.abilityIndex === 0,
    );
    expect(secondForecast).toBeUndefined();
  });

  it('Cackling Flames, Anthem of Rakdos, Rain of Gore: Hellbent double damage + lifegain becomes lifeloss', () => {
    const cackling = parseCard({
      id: 'p45-cackling',
      name: 'Cackling Flames',
      set: SET,
      rarity: 'common',
      kind: 'instant',
      manaCost: mana({ generic: 3, R: 1 }),
      colors: ['R'],
      effects: [
        { kind: 'pareto45aRgdCloseAction', mode: 'cacklingFlamesDamage', target: { kind: 'anyTarget' } },
      ],
    }) as InstantCard;

    const anthem = parseCard({
      id: 'p45-anthem',
      name: 'Anthem of Rakdos',
      set: SET,
      rarity: 'rare',
      kind: 'enchantment',
      manaCost: mana({ generic: 2, B: 1, R: 2 }),
      colors: ['B', 'R'],
      abilities: [{ kind: 'staticGameRule', rule: 'hellbentDoubleDamageDealtByControlledSources' }],
    }) as EnchantmentCard;

    const rainOfGore = parseCard({
      id: 'p45-rain',
      name: 'Rain of Gore',
      set: SET,
      rarity: 'rare',
      kind: 'enchantment',
      manaCost: mana({ B: 1, R: 1 }),
      colors: ['B', 'R'],
      abilities: [{ kind: 'staticGameRule', rule: 'spellOrAbilityLifegainBecomesLifeLoss' }],
    }) as EnchantmentCard;

    const healSpell = parseCard({
      id: 'p45-heal',
      name: 'Quick Heal',
      set: SET,
      rarity: 'common',
      kind: 'instant',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      effects: [{ kind: 'gainLife', amount: 4, target: { kind: 'noTarget' } }],
    }) as InstantCard;

    let cur = scenario({
      seed: 'p45-hellbent-rain',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: anthem, controller: 0 },
        { card: rainOfGore, controller: 0 },
        { card: PLAINS, controller: 1 },
      ],
      hands: [[cackling], [healSpell]],
      libraries: [[MOUNTAIN], [PLAINS]],
    });

    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur.state, 0, 'Cackling Flames'),
      targets: [{ kind: 'player', player: 1 }],
    });
    cur = passUntilEmpty(cur);
    expect(cur.state.players[1].life).toBe(10);

    cur = apply(cur, { type: 'passPriority', player: 0 });
    cur = apply(cur, {
      type: 'castSpell',
      player: 1,
      oid: handOidOf(cur.state, 1, 'Quick Heal'),
      targets: [null],
    });
    cur = passUntilEmpty(cur);
    expect(cur.state.players[1].life).toBe(6);
  });

  it('Brace for Impact & Kill-Suit Cultist: damage prevention -> +1/+1 counters and damage -> destroy', () => {
    const brace = parseCard({
      id: 'p45-brace',
      name: 'Brace for Impact',
      set: SET,
      rarity: 'uncommon',
      kind: 'instant',
      manaCost: mana({ generic: 4, W: 1 }),
      colors: ['W'],
      effects: [
        {
          kind: 'pareto45aRgdCloseAction',
          mode: 'braceForImpact',
          target: { kind: 'targetCreature', filter: { multicolored: true } },
        },
      ],
    }) as InstantCard;

    const cultist = parseCard({
      id: 'p45-cultist',
      name: 'Kill-Suit Cultist',
      set: SET,
      rarity: 'common',
      kind: 'creature',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      subtypes: ['Goblin', 'Berserker'],
      power: 1,
      toughness: 1,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ B: 1 }), tapSelf: false, sacrificeSelf: true },
          effects: [
            {
              kind: 'pareto45aRgdCloseAction',
              mode: 'killSuitCultistNextDamageDestroys',
              target: { kind: 'targetCreature' },
            },
          ],
        },
      ],
    }) as CreatureCard;

    const ping = parseCard({
      id: 'p45-ping',
      name: 'Ping',
      set: SET,
      rarity: 'common',
      kind: 'instant',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
    }) as InstantCard;

    const multi = parseCard({
      id: 'p45-multi',
      name: 'Multi Knight',
      set: SET,
      rarity: 'common',
      kind: 'creature',
      manaCost: mana({ W: 1, U: 1 }),
      colors: ['W', 'U'],
      subtypes: ['Knight'],
      power: 2,
      toughness: 2,
    }) as CreatureCard;
    const titan = creature('Giant Titan', 6, 6);

    let cur = scenario({
      seed: 'p45-brace-cultist',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: multi, controller: 0 },
        { card: cultist, controller: 0 },
        { card: titan, controller: 1 },
      ],
      hands: [[brace, ping, ping], []],
      libraries: [[PLAINS], [FOREST]],
    });

    const multiOid = oidOf(cur.state, 'Multi Knight');
    const titanOid = oidOf(cur.state, 'Giant Titan');
    const cultistOid = oidOf(cur.state, 'Kill-Suit Cultist');

    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur.state, 0, 'Brace for Impact'),
      targets: [{ kind: 'permanent', oid: multiOid }],
    });
    cur = passUntilEmpty(cur);
    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur.state, 0, 'Ping'),
      targets: [{ kind: 'permanent', oid: multiOid }],
    });
    cur = passUntilEmpty(cur);
    expect(counterCount(lookupObject(cur.state.objects, multiOid)!.counters, 'plusOnePlusOne')).toBe(2);
    expect(powerOf(cur.state, multiOid)).toBe(4);

    const cultistAct = legalActions(cur.state).find(
      (a) =>
        a.type === 'activateAbility' &&
        a.oid === cultistOid &&
        a.abilityIndex === 0 &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === titanOid,
    );
    expect(cultistAct).toBeDefined();
    cur = apply(cur, cultistAct!);
    cur = passUntilEmpty(cur);
    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur.state, 0, 'Ping'),
      targets: [{ kind: 'permanent', oid: titanOid }],
    });
    cur = passUntilEmpty(cur);
    expect(lookupObject(cur.state.objects, titanOid)?.zone).toBe('graveyard');
  });

  it('Ignorant Bliss, Grand Arbiter Augustin IV, Dread Slag, Transguild Courier', () => {
    const bliss = parseCard({
      id: 'p45-bliss',
      name: 'Ignorant Bliss',
      set: SET,
      rarity: 'uncommon',
      kind: 'instant',
      manaCost: mana({ generic: 1, R: 1 }),
      colors: ['R'],
      effects: [
        {
          kind: 'pareto45aRgdCloseAction',
          mode: 'ignorantBlissExileHandReturnAtEndStep',
          target: { kind: 'noTarget' },
        },
      ],
    }) as InstantCard;

    const dreadSlag = parseCard({
      id: 'p45-slag',
      name: 'Dread Slag',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      manaCost: mana({ generic: 3, B: 1, R: 1 }),
      colors: ['B', 'R'],
      subtypes: ['Horror'],
      power: 9,
      toughness: 9,
      keywords: ['trample'],
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'dynamicSelfStatBonus', basis: 'minusFourPerCardInHand' },
        },
      ],
    }) as CreatureCard;

    const courier = parseCard({
      id: 'p45-courier',
      name: 'Transguild Courier',
      set: SET,
      rarity: 'uncommon',
      kind: 'creature',
      artifact: true,
      manaCost: mana({ generic: 4 }),
      colors: ['W', 'U', 'B', 'R', 'G'],
      subtypes: ['Golem'],
      power: 3,
      toughness: 3,
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'characteristicAllColors' },
        },
      ],
    }) as CreatureCard;

    const arbiter = parseCard({
      id: 'p45-arbiter',
      name: 'Grand Arbiter Augustin IV',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      supertypes: ['legendary'],
      manaCost: mana({ generic: 2, W: 1, U: 1 }),
      colors: ['W', 'U'],
      subtypes: ['Human', 'Advisor'],
      power: 2,
      toughness: 3,
      abilities: [
        { kind: 'staticGameRule', rule: 'whiteAndBlueSpellsYouCastCostOneLess' },
        { kind: 'staticPlayerRule', players: 'eachOpponent', rule: 'spellsCostMoreToCast', costIncrease: 1 },
      ],
    }) as CreatureCard;

    const azoriusSpell = parseCard({
      id: 'p45-az-spell',
      name: 'Azorius Draw',
      set: SET,
      rarity: 'common',
      kind: 'instant',
      manaCost: mana({ generic: 2, W: 1, U: 1 }),
      colors: ['W', 'U'],
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    }) as InstantCard;

    let cur = scenario({
      seed: 'p45-bliss-arbiter',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: dreadSlag, controller: 0 },
        { card: courier, controller: 0 },
        { card: arbiter, controller: 0 },
      ],
      hands: [[bliss, azoriusSpell], []],
      libraries: [[FOREST, FOREST], [PLAINS]],
    });

    const slagOid = oidOf(cur.state, 'Dread Slag');
    const courierOid = oidOf(cur.state, 'Transguild Courier');
    expect(powerOf(cur.state, slagOid)).toBe(1);
    expect(characteristicsOf(cur.state, courierOid).colors).toEqual(['W', 'U', 'B', 'R', 'G']);

    const azOid = handOidOf(cur.state, 0, 'Azorius Draw');
    expect(legalActions(cur.state).some((a) => a.type === 'castSpell' && a.oid === azOid)).toBe(true);

    const blissOid = handOidOf(cur.state, 0, 'Ignorant Bliss');
    cur = apply(cur, { type: 'castSpell', player: 0, oid: blissOid, targets: [null] });
    cur = passUntilEmpty(cur);
    expect(cur.state.players[0].hand.length).toBe(0);
    expect(powerOf(cur.state, slagOid)).toBe(9);

    cur = advanceUntil(cur, (s) => s.turn.step === 'end' && s.players[0].hand.length === 2);
    expect(cur.state.players[0].hand.length).toBe(2);
  });

  it('Omnibian, Magewrights Stone, Nightcreep: Frog 3/3, untap tap-ability creature, black + Swamps', () => {
    const omnibian = parseCard({
      id: 'p45-omnibian',
      name: 'Omnibian',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      manaCost: mana({ generic: 1, G: 2, U: 1 }),
      colors: ['U', 'G'],
      subtypes: ['Frog'],
      power: 3,
      toughness: 3,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto45aRgdCloseAction',
              mode: 'omnibianBecomeFrog33UntilEot',
              target: { kind: 'targetCreature' },
            },
          ],
        },
      ],
    }) as CreatureCard;

    const stone = parseCard({
      id: 'p45-stone',
      name: "Magewright's Stone",
      set: SET,
      rarity: 'uncommon',
      kind: 'artifact',
      manaCost: mana({ generic: 2 }),
      colors: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1 }), tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto45aRgdCloseAction',
              mode: 'magewrightsStoneUntapTapAbilityCreature',
              target: { kind: 'targetCreature' },
            },
          ],
        },
      ],
    }) as ArtifactCard;

    const nightcreep = parseCard({
      id: 'p45-nightcreep',
      name: 'Nightcreep',
      set: SET,
      rarity: 'uncommon',
      kind: 'instant',
      manaCost: mana({ B: 2 }),
      colors: ['B'],
      effects: [
        {
          kind: 'pareto45aRgdCloseAction',
          mode: 'nightcreepBlackAndSwampsUntilEot',
          target: { kind: 'noTarget' },
        },
      ],
    }) as InstantCard;

    const giant = parseCard({
      id: 'p45-giant',
      name: 'White Giant',
      set: SET,
      rarity: 'common',
      kind: 'creature',
      manaCost: mana({ generic: 4, W: 1 }),
      colors: ['W'],
      subtypes: ['Giant'],
      power: 5,
      toughness: 5,
    }) as CreatureCard;

    let cur = scenario({
      seed: 'p45-omnibian-stone',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: omnibian, controller: 0 },
        { card: stone, controller: 0 },
        { card: giant, controller: 1 },
      ],
      hands: [[nightcreep], []],
      libraries: [[SWAMP], [PLAINS]],
    });

    const omniOid = oidOf(cur.state, 'Omnibian');
    const stoneOid = oidOf(cur.state, "Magewright's Stone");
    const giantOid = oidOf(cur.state, 'White Giant');

    const omniAct = legalActions(cur.state).find(
      (a) =>
        a.type === 'activateAbility' &&
        a.oid === omniOid &&
        a.abilityIndex === 0 &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === giantOid,
    );
    expect(omniAct).toBeDefined();
    cur = apply(cur, omniAct!);
    cur = passUntilEmpty(cur);
    expect(powerOf(cur.state, giantOid)).toBe(3);
    expect(toughnessOf(cur.state, giantOid)).toBe(3);
    expect(characteristicsOf(cur.state, giantOid).subtypes).toContain('Frog');
    expect(lookupObject(cur.state.objects, omniOid)?.tapped).toBe(true);

    const stoneAct = legalActions(cur.state).find(
      (a) =>
        a.type === 'activateAbility' &&
        a.oid === stoneOid &&
        a.abilityIndex === 0 &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === omniOid,
    );
    expect(stoneAct).toBeDefined();
    cur = apply(cur, stoneAct!);
    cur = passUntilEmpty(cur);
    expect(lookupObject(cur.state.objects, omniOid)?.tapped).toBe(false);

    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur.state, 0, 'Nightcreep'),
      targets: [null],
    });
    cur = passUntilEmpty(cur);
    expect(characteristicsOf(cur.state, giantOid).colors).toEqual(['B']);
    const plainsOid = oidOf(cur.state, 'Plains');
    expect(characteristicsOf(cur.state, plainsOid).subtypes).toEqual(['Swamp']);
  });

  it('Bronze Bombshell state trigger: non-owner controller sacrifices it and takes 7 damage', () => {
    const bombshell = parseCard({
      id: 'p45-bombshell',
      name: 'Bronze Bombshell',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      artifact: true,
      manaCost: mana({ generic: 4 }),
      colors: [],
      subtypes: ['Construct'],
      power: 4,
      toughness: 1,
      abilities: [
        {
          kind: 'stateTriggered',
          condition: { kind: 'controllerIsNotOwner' },
          effects: [
            {
              kind: 'pareto45aRgdCloseAction',
              mode: 'bronzeBombshellSacrificeAndDealSeven',
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
    }) as CreatureCard;

    const donate = parseCard({
      id: 'p45-donate',
      name: 'Donate Swallower',
      set: SET,
      rarity: 'rare',
      kind: 'sorcery',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      effects: [
        {
          kind: 'pareto45aRgdCloseAction',
          mode: 'targetOpponentGainsControlOfAllOtherPermanentsYouControl',
          target: { kind: 'targetOpponent' },
        },
      ],
    }) as SorceryCard;

    let cur = scenario({
      seed: 'p45-bombshell',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: bombshell, controller: 0 },
      ],
      hands: [[donate], []],
      libraries: [[ISLAND], [PLAINS]],
    });

    const bombOid = oidOf(cur.state, 'Bronze Bombshell');
    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur.state, 0, 'Donate Swallower'),
      targets: [{ kind: 'player', player: 1 }],
    });
    cur = passUntilEmpty(cur);
    expect(lookupObject(cur.state.objects, bombOid)?.zone).toBe('graveyard');
    expect(cur.state.players[1].life).toBe(13);
  });
});
