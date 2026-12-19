/**
 * Attack-policy unit tests on constructed board states.
 *
 * Every case states the position, the heuristic under test, and the expected
 * declaration. Nothing here plays a whole game: `scenario` builds the board and
 * the policy is called directly, so a failure names the heuristic that broke.
 */
import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import {
  advance,
  botSeat,
  combatDefenders,
  eligibleAttackers,
  humanSeat,
  scenario,
  validateAction,
  lookupObject,
} from '@mtg/kernel';
import type { GameSession, GameState, ObjectId } from '@mtg/kernel';
import { DEFAULT_GREEDY_CONFIG, chooseAttackers, greedyBot, greedyConfig } from '@mtg/sim';
import { creature, creatureWithStatic } from './cards';

const config = DEFAULT_GREEDY_CONFIG;

function attackersFor(state: GameState, overrides = config): readonly ObjectId[] {
  return chooseAttackers(state, 0, eligibleAttackers(state), overrides).map((declaration) => declaration.oid);
}

function nameOf(state: GameState, oid: ObjectId): string {
  return lookupObject(state.objects, oid)?.card.name ?? '?';
}

describe('attack policy', () => {
  it('attacks a planeswalker it can remove and otherwise keeps pressure on the player', () => {
    const walker = parseCard({
      kind: 'planeswalker',
      id: 'bot-attack-walker',
      name: 'Tactical Arbiter',
      rarity: 'rare',
      set: { code: 'BOT', collectorNumber: 1 },
      manaCost: { generic: 3 },
      colors: [],
      supertypes: ['legendary'],
      subtypes: ['Tactician'],
      startingLoyalty: 3,
    });
    const strong = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: creature('Closer', 4, 4), controller: 0 },
        { card: walker, controller: 1 },
      ],
    }).state;
    const strongAttack = chooseAttackers(
      strong,
      0,
      eligibleAttackers(strong),
      config,
      combatDefenders(strong, 0),
    );
    expect(strongAttack[0]?.defender).toEqual({
      kind: 'planeswalker',
      oid: strong.battlefield.find((oid) => lookupObject(strong.objects, oid)?.card.name === walker.name),
    });

    const weak = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: creature('Poke', 2, 2), controller: 0 },
        { card: walker, controller: 1 },
      ],
    }).state;
    expect(
      chooseAttackers(weak, 0, eligibleAttackers(weak), config, combatDefenders(weak, 0))[0]?.defender,
    ).toBe(1);
  });

  it('finishes a lethal player attack before removing a killable planeswalker', () => {
    const walker = parseCard({
      kind: 'planeswalker',
      id: 'bot-lethal-walker',
      name: 'Last-Ditch Arbiter',
      rarity: 'rare',
      set: { code: 'BOT', collectorNumber: 2 },
      manaCost: { generic: 3 },
      colors: [],
      supertypes: ['legendary'],
      subtypes: ['Tactician'],
      startingLoyalty: 3,
    });
    const state = scenario({
      active: 0,
      step: 'declareAttackers',
      life: [20, 3],
      battlefield: [
        { card: creature('Finisher', 4, 4), controller: 0 },
        { card: walker, controller: 1 },
      ],
    }).state;

    const attack = chooseAttackers(state, 0, eligibleAttackers(state), config, combatDefenders(state, 0));
    expect(attack).toHaveLength(1);
    expect(attack[0]?.defender).toBe(1);
  });

  it("swings when the defender's only blocker dies for free", () => {
    const { state } = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: creature('Bruiser', 3, 3), controller: 0 },
        { card: creature('Squire', 1, 1), controller: 1 },
      ],
    });
    expect(attackersFor(state).map((oid) => nameOf(state, oid))).toEqual(['Bruiser']);
  });

  it('holds back an attacker that would simply die', () => {
    const { state } = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: creature('Runt', 2, 2), controller: 0 },
        { card: creature('Colossus', 4, 4), controller: 1 },
      ],
    });
    expect(attackersFor(state)).toEqual([]);
  });

  it("does not submit Mogg Flunkies as the attack's only creature", () => {
    const { state } = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        {
          card: creatureWithStatic('Mogg Flunkies', 3, 3, { kind: 'cantAttackOrBlockAlone' }),
          controller: 0,
        },
      ],
    });

    expect(attackersFor(state)).toEqual([]);
  });

  it('returns an exact-M13 game to human priority when the bot controls lone Mogg Flunkies', () => {
    const moggFlunkies = parseCard({
      kind: 'creature',
      id: 'm13-143',
      name: 'Mogg Flunkies',
      rarity: 'common',
      set: { code: 'M13', collectorNumber: 143 },
      manaCost: { generic: 1, R: 1 },
      colors: ['R'],
      subtypes: ['Goblin'],
      power: 3,
      toughness: 3,
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'cantAttackOrBlockAlone' },
        },
      ],
    });
    const position = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [{ card: moggFlunkies, controller: 0 }],
    });
    const session: GameSession = {
      seats: [botSeat(greedyBot('Bot')), humanSeat('You')],
      state: position.state,
      events: position.events,
      result: null,
      pending: null,
      beat: null,
      choices: [],
      decisions: 0,
      committed: null,
    };

    const advanced = advance(session, { maxDecisions: 8 });

    expect(advanced.decisions).toBeGreaterThan(0);
    expect(advanced.pending).toMatchObject({ kind: 'priority', player: 1 });
    expect(advanced.events).toContainEqual({ type: 'attackersDeclared', player: 0, attacks: [] });
  });

  it('adds a companion when a Flunkies-shaped creature is compelled to attack', () => {
    const compelled = parseCard({
      kind: 'creature',
      id: 'bot-compelled-flunkies',
      name: 'Compelled Flunkies',
      rarity: 'common',
      set: { code: 'BOT', collectorNumber: 3 },
      manaCost: { generic: 2, R: 1 },
      colors: ['R'],
      power: 3,
      toughness: 3,
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'cantAttackOrBlockAlone' },
        },
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'attacksEachCombatIfAble' },
        },
      ],
    });
    const { state } = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: compelled, controller: 0 },
        { card: creature('Reluctant Companion', 1, 1), controller: 0 },
        { card: creature('Colossus', 5, 5), controller: 1 },
      ],
    });

    expect(attackersFor(state).map((oid) => nameOf(state, oid))).toEqual([
      'Compelled Flunkies',
      'Reluctant Companion',
    ]);
  });

  it('sends a creature that attacks each combat if able into a losing exchange (CR 508.1d)', () => {
    // "Holds back an attacker that would simply die", with the requirement
    // printed on the runt: the policy still scores the attack as a loss, and
    // still has to make it.
    const { state } = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        {
          card: creatureWithStatic('Berserk Runt', 2, 2, { kind: 'attacksEachCombatIfAble' }),
          controller: 0,
        },
        { card: creature('Colossus', 4, 4), controller: 1 },
      ],
    });
    expect(attackersFor(state).map((oid) => nameOf(state, oid))).toEqual(['Berserk Runt']);
  });

  it('honors turn-scoped attack requirements, and a lure points the attack at its player (CR 508.1d)', () => {
    // mtg-lab#366: greedy read only the printed `attacksEachCombatIfAble`, so
    // an effect that made a creature attack this turn, or attack one player,
    // was dropped with the losing exchange or sent at the walker it could
    // kill, and the kernel refused the declaration.
    const walker = parseCard({
      kind: 'planeswalker',
      id: 'bot-lure-walker',
      name: 'Bystander Arbiter',
      rarity: 'rare',
      set: { code: 'BOT', collectorNumber: 4 },
      manaCost: { generic: 3 },
      colors: [],
      supertypes: ['legendary'],
      subtypes: ['Tactician'],
      startingLoyalty: 2,
    });
    const base = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: creature('Lured Runt', 2, 2), controller: 0 },
        { card: creature('Goaded Runt', 2, 2), controller: 0 },
        { card: creature('Colossus', 4, 4), controller: 1 },
        { card: walker, controller: 1 },
      ],
    }).state;
    const oid = (name: string): ObjectId => {
      const found = base.battlefield.find((candidate) => nameOf(base, candidate) === name);
      if (found === undefined) throw new Error(`no ${name}`);
      return found;
    };
    const state: GameState = {
      ...base,
      turnCombatRules: [
        {
          rule: 'attacksYouThisTurnIfAble',
          sourceOid: oid('Colossus'),
          subject: oid('Lured Runt'),
          defender: 1,
        },
        { rule: 'attacksThisTurnIfAble', sourceOid: oid('Colossus'), subject: oid('Goaded Runt') },
      ],
    };
    const attack = chooseAttackers(state, 0, eligibleAttackers(state), config, combatDefenders(state, 0));
    expect(attack.map((declaration) => [nameOf(state, declaration.oid), declaration.defender])).toEqual([
      ['Lured Runt', 1],
      ['Goaded Runt', { kind: 'planeswalker', oid: oid('Bystander Arbiter') }],
    ]);
    expect(validateAction(state, { type: 'declareAttackers', player: 0, attackers: attack })).toBeNull();
  });

  it('keeps the compelled attacker when the race guard sends the rest home', () => {
    const { state } = scenario({
      active: 0,
      step: 'declareAttackers',
      life: [6, 20],
      battlefield: [
        {
          card: creatureWithStatic('Berserk Runt', 2, 2, { kind: 'attacksEachCombatIfAble' }),
          controller: 0,
        },
        { card: creature('Guard', 3, 3), controller: 0 },
        { card: creature('Raider A', 4, 4), controller: 1 },
        { card: creature('Raider B', 4, 4), controller: 1 },
      ],
    });
    expect(attackersFor(state).map((oid) => nameOf(state, oid))).toEqual(['Berserk Runt']);
  });

  it('attacks into a bigger creature when first strike wins the exchange', () => {
    const { state } = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: creature('Duelist', 3, 2, ['firstStrike']), controller: 0 },
        { card: creature('Brute', 2, 3), controller: 1 },
      ],
    });
    expect(attackersFor(state).map((oid) => nameOf(state, oid))).toEqual(['Duelist']);
  });

  it('swings with everything for lethal even when the attack is a losing trade', () => {
    const { state } = scenario({
      active: 0,
      step: 'declareAttackers',
      life: [20, 3],
      battlefield: [
        { card: creature('Pauper A', 2, 2), controller: 0 },
        { card: creature('Pauper B', 2, 2), controller: 0 },
        { card: creature('Wall', 0, 6), controller: 1, tapped: true },
      ],
    });
    expect(attackersFor(state)).toHaveLength(2);
  });

  it('keeps a blocker home when the opponent can race us', () => {
    const { state } = scenario({
      active: 0,
      step: 'declareAttackers',
      life: [2, 20],
      battlefield: [
        { card: creature('Charger A', 3, 3), controller: 0 },
        { card: creature('Charger B', 3, 3), controller: 0 },
        { card: creature('Charger C', 3, 3), controller: 0 },
        { card: creature('Raider', 2, 2), controller: 1 },
      ],
    });
    // Every attack is profitable, but one body must stay home to answer the
    // 2-power attacker against our 2 life.
    expect(attackersFor(state)).toHaveLength(2);
  });

  it('never holds a vigilance creature back, because attacking costs it nothing', () => {
    const { state } = scenario({
      active: 0,
      step: 'declareAttackers',
      life: [2, 20],
      battlefield: [
        { card: creature('Sentinel', 3, 3, ['vigilance']), controller: 0 },
        { card: creature('Raider', 2, 2), controller: 1 },
      ],
    });
    expect(attackersFor(state).map((oid) => nameOf(state, oid))).toEqual(['Sentinel']);
  });

  it('turns the race guard off when the profile says so', () => {
    const reckless = greedyConfig({ attack: { defensiveThreatRatio: Number.POSITIVE_INFINITY } });
    const { state } = scenario({
      active: 0,
      step: 'declareAttackers',
      life: [2, 20],
      battlefield: [
        { card: creature('Charger A', 3, 3), controller: 0 },
        { card: creature('Charger B', 3, 3), controller: 0 },
        { card: creature('Raider', 2, 2), controller: 1 },
      ],
    });
    expect(attackersFor(state, reckless)).toHaveLength(2);
  });

  it('respects flying: a grounded blocker does not make an attack unprofitable', () => {
    const { state } = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: creature('Drake', 2, 2, ['flying']), controller: 0 },
        { card: creature('Ogre', 4, 4), controller: 1 },
      ],
    });
    expect(attackersFor(state).map((oid) => nameOf(state, oid))).toEqual(['Drake']);
  });

  it('holds back a 1/3 that would simply bounce off an untapped 1/3 blocker', () => {
    const { state } = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: creature('Sentry', 1, 3), controller: 0 },
        { card: creature('Opposing Sentry', 1, 3), controller: 1 },
      ],
    });
    expect(attackersFor(state)).toEqual([]);

    const largerToughness = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: creature('Bear', 2, 2), controller: 0 },
        { card: creature('Wall', 0, 4), controller: 1 },
      ],
    }).state;
    expect(attackersFor(largerToughness)).toEqual([]);
  });

  it('still attacks with a 1/3 into a 1/3 when it has vigilance, lifelink, deathtouch, menace, or an attack trigger', () => {
    const vigilance = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: creature('Watchful Sentry', 1, 3, ['vigilance']), controller: 0 },
        { card: creature('Opposing Sentry', 1, 3), controller: 1 },
      ],
    }).state;
    expect(attackersFor(vigilance).map((oid) => nameOf(vigilance, oid))).toEqual(['Watchful Sentry']);

    const lifelink = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: creature('Cleric', 1, 3, ['lifelink']), controller: 0 },
        { card: creature('Opposing Sentry', 1, 3), controller: 1 },
      ],
    }).state;
    expect(attackersFor(lifelink).map((oid) => nameOf(lifelink, oid))).toEqual(['Cleric']);

    const deathtouch = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: creature('Viper', 1, 3, ['deathtouch']), controller: 0 },
        { card: creature('Opposing Sentry', 1, 3), controller: 1 },
      ],
    }).state;
    expect(attackersFor(deathtouch).map((oid) => nameOf(deathtouch, oid))).toEqual(['Viper']);

    const menace = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: creature('Prowler', 1, 3, ['menace']), controller: 0 },
        { card: creature('Opposing Sentry', 1, 3), controller: 1 },
      ],
    }).state;
    expect(attackersFor(menace).map((oid) => nameOf(menace, oid))).toEqual(['Prowler']);

    const triggerAttacker = parseCard({
      kind: 'creature',
      id: 'bot-attack-trigger-1-3',
      name: 'Herald Sentry',
      rarity: 'common',
      set: { code: 'BOT', collectorNumber: 5 },
      manaCost: { generic: 1, W: 1 },
      colors: ['W'],
      power: 1,
      toughness: 3,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfAttacks',
          effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'targetPlayer' } }],
        },
      ],
    });
    const triggered = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: triggerAttacker, controller: 0 },
        { card: creature('Opposing Sentry', 1, 3), controller: 1 },
      ],
    }).state;
    expect(attackersFor(triggered).map((oid) => nameOf(triggered, oid))).toEqual(['Herald Sentry']);
  });

  it('still attacks with a 1/3 past a tapped blocker or when CR 508.1d compels it', () => {
    const tapped = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: creature('Sentry', 1, 3), controller: 0 },
        { card: creature('Tapped Sentry', 1, 3), controller: 1, tapped: true },
      ],
    }).state;
    expect(attackersFor(tapped).map((oid) => nameOf(tapped, oid))).toEqual(['Sentry']);

    const forced = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        {
          card: creatureWithStatic('Compelled Sentry', 1, 3, { kind: 'attacksEachCombatIfAble' }),
          controller: 0,
        },
        { card: creature('Opposing Sentry', 1, 3), controller: 1 },
      ],
    }).state;
    expect(attackersFor(forced).map((oid) => nameOf(forced, oid))).toEqual(['Compelled Sentry']);
  });

  it('swings wide when two 1/3s overwhelm one 1/3, but holds a 1/3 beside a 4/4 the 1/3 will not chump', () => {
    const wide = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: creature('Sentry A', 1, 3), controller: 0 },
        { card: creature('Sentry B', 1, 3), controller: 0 },
        { card: creature('Opposing Sentry', 1, 3), controller: 1 },
      ],
    }).state;
    expect(attackersFor(wide).map((oid) => nameOf(wide, oid))).toEqual(['Sentry A', 'Sentry B']);

    const mixed = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: creature('Bruiser', 4, 4), controller: 0 },
        { card: creature('Sentry', 1, 3), controller: 0 },
        { card: creature('Opposing Sentry', 1, 3), controller: 1 },
      ],
    }).state;
    expect(attackersFor(mixed).map((oid) => nameOf(mixed, oid))).toEqual(['Bruiser']);

    const chumpForced = scenario({
      active: 0,
      step: 'declareAttackers',
      life: [20, 4],
      battlefield: [
        { card: creature('Bruiser', 4, 4), controller: 0 },
        { card: creature('Sentry', 1, 3), controller: 0 },
        { card: creature('Opposing Sentry', 1, 3), controller: 1 },
      ],
    }).state;
    expect(attackersFor(chumpForced).map((oid) => nameOf(chumpForced, oid))).toEqual(['Bruiser', 'Sentry']);
  });
});
