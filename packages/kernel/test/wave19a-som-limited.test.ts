import { parseCard, type Card, type Color, type Effect } from '@mtg/dsl';
import {
  abilitiesOf,
  controllerOf,
  counterCount,
  hasCardType,
  hasKeywordAbility,
  lookupObject,
  markedDamage,
  powerOf,
  scenario,
  toughnessOf,
  type ObjectId,
  type PlayerId,
  type ReduceResult,
  type ScenarioPermanent,
  type Step,
  type Target,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { applyEffect } from '../src/effects';
import { FOREST, MOUNTAIN, PLAINS, SWAMP } from './cards';
import { oidOf } from './helpers';

const ZERO_MANA = { generic: 0, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false } as const;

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

function runEffect(
  start: ReduceResult,
  sourceOid: ObjectId,
  controller: PlayerId,
  effect: Effect,
  target: Target | null = null,
  x: number | null = null,
  multiTarget?: readonly Target[],
): ReduceResult {
  const mark = start.events.length;
  const next = applyEffect(start, sourceOid, controller, effect, target, mark, x, undefined, multiTarget);
  return next;
}

function makeCreature(opts: {
  id: string;
  name: string;
  power: number;
  toughness: number;
  color?: Color;
  artifact?: boolean;
  subtypes?: readonly string[];
  abilities?: readonly unknown[];
}): Card {
  const c = opts.color;
  return parseCard({
    id: opts.id,
    rarity: 'common',
    set: { code: 'SOM', collectorNumber: 1 },
    kind: 'creature',
    ...(opts.artifact ? { artifact: true } : {}),
    name: opts.name,
    manaCost: {
      generic: 1,
      W: c === 'W' ? 1 : 0,
      U: c === 'U' ? 1 : 0,
      B: c === 'B' ? 1 : 0,
      R: c === 'R' ? 1 : 0,
      G: c === 'G' ? 1 : 0,
      hasX: false,
    },
    colors: c ? [c] : [],
    subtypes: [...(opts.subtypes ?? ['Construct'])],
    power: opts.power,
    toughness: opts.toughness,
    abilities: opts.abilities ?? [],
  });
}

function makeArtifact(id: string, name: string, genericCost = 2): Card {
  return parseCard({
    id,
    rarity: 'common',
    set: { code: 'SOM', collectorNumber: 2 },
    kind: 'artifact',
    name,
    manaCost: { generic: genericCost, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false },
    colors: [],
    abilities: [],
  });
}

describe('wave 19a kernel mechanics (SOM Limited)', () => {
  it('enforces lifeTotalCantChange against damage and life gain', () => {
    const emperion = makeCreature({
      id: 'som-test-emperion',
      name: 'Platinum Emperion',
      power: 8,
      toughness: 8,
      artifact: true,
      subtypes: ['Golem'],
      abilities: [{ kind: 'staticPlayerRule', rule: 'lifeTotalCantChange', players: 'controller' }],
    });
    const start = pos({ players: [{ battlefield: [emperion] }, { battlefield: [MOUNTAIN] }] });
    const src = oidOf(start.state, 'Mountain');
    const afterDmg = runEffect(
      start,
      src,
      1,
      { kind: 'dealDamage', amount: 5, target: { kind: 'targetPlayer' } },
      { kind: 'player', player: 0 },
    );
    expect(afterDmg.state.players[0].life).toBe(20);
    const afterGain = runEffect(afterDmg, src, 0, {
      kind: 'gainLife',
      amount: 7,
      target: { kind: 'noTarget' },
    });
    expect(afterGain.state.players[0].life).toBe(20);
  });

  it('switches power and toughness until end of turn (Twisted Image)', () => {
    const wall = makeCreature({ id: 'wall-04', name: 'Wall', power: 0, toughness: 4, color: 'W' });
    const start = pos({ players: [{ battlefield: [wall] }, { battlefield: [] }] });
    const wallOid = oidOf(start.state, 'Wall');
    const after = runEffect(
      start,
      wallOid,
      0,
      { kind: 'switchPowerToughnessUntilEndOfTurn', target: { kind: 'targetCreature' } },
      { kind: 'permanent', oid: wallOid },
    );
    expect(powerOf(after.state, wallOid)).toBe(4);
    expect(toughnessOf(after.state, wallOid)).toBe(0);
  });

  it('adds artifact card type until end of turn (Liquimetal Coating)', () => {
    const bear = makeCreature({ id: 'grizzly', name: 'Grizzly', power: 2, toughness: 2, color: 'G' });
    const start = pos({ players: [{ battlefield: [bear] }, { battlefield: [] }] });
    const bearOid = oidOf(start.state, 'Grizzly');
    expect(hasCardType(start.state, bearOid, 'artifact')).toBe(false);
    const after = runEffect(
      start,
      bearOid,
      0,
      { kind: 'addCardTypeUntilEndOfTurn', cardType: 'artifact', target: { kind: 'targetPermanent' } },
      { kind: 'permanent', oid: bearOid },
    );
    expect(hasCardType(after.state, bearOid, 'artifact')).toBe(true);
    expect(hasCardType(after.state, bearOid, 'creature')).toBe(true);
  });

  it('grants protection from artifacts until end of turn (Tel-Jilad Defiance)', () => {
    const elf = makeCreature({ id: 'elf-prot', name: 'Elf', power: 2, toughness: 2, color: 'G' });
    const start = pos({ players: [{ battlefield: [elf] }, { battlefield: [] }] });
    const elfOid = oidOf(start.state, 'Elf');
    const after = runEffect(
      start,
      elfOid,
      0,
      {
        kind: 'grantProtectionFromCardTypeUntilEndOfTurn',
        cardType: 'artifact',
        target: { kind: 'targetCreature' },
      },
      { kind: 'permanent', oid: elfOid },
    );
    expect(hasKeywordAbility(after.state, elfOid, 'protection')).toBe(true);
  });

  it('destroys all other permanents except lands and tokens (Elspeth Tirel)', () => {
    const srcCard = makeArtifact('src-pw', 'Source', 3);
    const bear = makeCreature({ id: 'victim-bear', name: 'Bear', power: 2, toughness: 2, color: 'G' });
    const start = pos({
      players: [{ battlefield: [srcCard, PLAINS, FOREST] }, { battlefield: [bear, SWAMP] }],
    });
    const srcOid = oidOf(start.state, 'Source');
    const after = runEffect(start, srcOid, 0, {
      kind: 'destroyAllOtherPermanentsExcept',
      excludeCardTypes: ['land'],
      excludeTokens: true,
    });
    expect(
      after.state.battlefield.some((oid) => lookupObject(after.state.objects, oid)?.card.name === 'Bear'),
    ).toBe(false);
    expect(
      after.state.battlefield.some((oid) => lookupObject(after.state.objects, oid)?.card.name === 'Source'),
    ).toBe(true);
    expect(
      after.state.battlefield.some((oid) => lookupObject(after.state.objects, oid)?.card.name === 'Plains'),
    ).toBe(true);
    expect(
      after.state.battlefield.some((oid) => lookupObject(after.state.objects, oid)?.card.name === 'Swamp'),
    ).toBe(true);
  });

  it('puts -1/-1 counters on each creature target player controls (Contagion Engine)', () => {
    const engine = makeArtifact('engine-0', 'Engine', 6);
    const c1 = makeCreature({ id: 'c1', name: 'C1', power: 3, toughness: 3, color: 'W' });
    const c2 = makeCreature({ id: 'c2', name: 'C2', power: 3, toughness: 3, color: 'W' });
    const start = pos({ players: [{ battlefield: [engine] }, { battlefield: [c1, c2] }] });
    const engOid = oidOf(start.state, 'Engine');
    const after = runEffect(
      start,
      engOid,
      0,
      {
        kind: 'putCountersOnEachCreatureTargetPlayerControls',
        counter: 'minusOneMinusOne',
        count: 1,
        target: { kind: 'targetPlayer' },
      },
      { kind: 'player', player: 1 },
    );
    expect(
      counterCount(lookupObject(after.state.objects, oidOf(after.state, 'C1'))!.counters, 'minusOneMinusOne'),
    ).toBe(1);
    expect(
      counterCount(lookupObject(after.state.objects, oidOf(after.state, 'C2'))!.counters, 'minusOneMinusOne'),
    ).toBe(1);
  });

  it('drains X from opponent and gains life lost (Exsanguinate)', () => {
    const start = pos({ players: [{ battlefield: [SWAMP] }, { battlefield: [] }] });
    const srcOid = oidOf(start.state, 'Swamp');
    const after = runEffect(start, srcOid, 0, { kind: 'eachOpponentLosesXLifeYouGainLifeLost' }, null, 4);
    expect(after.state.players[1].life).toBe(16);
    expect(after.state.players[0].life).toBe(24);
  });

  it('destroys target artifact and pumps self by mana value (Hoard-Smelter Dragon)', () => {
    const dragon = makeCreature({ id: 'drag', name: 'Dragon', power: 5, toughness: 5, color: 'R' });
    const relic = makeArtifact('big-art', 'Big Artifact', 4);
    const start = pos({ players: [{ battlefield: [dragon] }, { battlefield: [relic] }] });
    const dragOid = oidOf(start.state, 'Dragon');
    const artOid = oidOf(start.state, 'Big Artifact');
    const after = runEffect(
      start,
      dragOid,
      0,
      { kind: 'destroyArtifactAndPumpSelfByManaValue', printedSourceReference: 'thisCreature' },
      { kind: 'permanent', oid: artOid },
    );
    expect(after.state.battlefield.includes(artOid)).toBe(false);
    expect(powerOf(after.state, dragOid)).toBe(9);
  });

  it('grants activated abilities from graveyard creatures (Necrotic Ooze)', () => {
    const ooze = makeCreature({
      id: 'som-ooze',
      name: 'Necrotic Ooze',
      power: 4,
      toughness: 3,
      color: 'B',
      subtypes: ['Ooze'],
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'gainsActivatedAbilitiesFromAllGraveyardCreatures' },
        },
      ],
    });
    const gyCreature = makeCreature({
      id: 'som-gy-act',
      name: 'Pinger',
      power: 1,
      toughness: 1,
      color: 'R',
      subtypes: ['Goblin'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA, tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
        },
      ],
    });
    const start = pos({ players: [{ battlefield: [ooze], graveyard: [gyCreature] }, { battlefield: [] }] });
    const oozeOid = oidOf(start.state, 'Necrotic Ooze');
    const activated = abilitiesOf(start.state, oozeOid).filter((a) => a.kind === 'activated');
    expect(activated).toHaveLength(1);
    expect(controllerOf(start.state, oozeOid)).toBe(0);
  });

  it('grants tap-for-damage ability to Mountains via emblem (Koth of the Hammer)', () => {
    const start = pos({ players: [{ battlefield: [MOUNTAIN] }, { battlefield: [] }] });
    const mOid = oidOf(start.state, 'Mountain');
    const after = runEffect(start, mOid, 0, {
      kind: 'createEmblem',
      emblem: {
        name: 'Koth Emblem',
        grantsTapDamageAbility: {
          filter: { cardTypes: ['land'], subtypes: ['Mountain'] },
          amount: 1,
        },
      },
    });
    const dmgAbilities = abilitiesOf(after.state, mOid).filter(
      (a) => a.kind === 'activated' && a.effects[0]?.kind === 'dealDamage',
    );
    expect(dmgAbilities).toHaveLength(1);
  });

  it('deals 2 and 1 damage to distinct targets (Arc Trail)', () => {
    const c1 = makeCreature({ id: 'arc-c1', name: 'Arc C1', power: 2, toughness: 2, color: 'W' });
    const start = pos({ players: [{ battlefield: [MOUNTAIN] }, { battlefield: [c1] }] });
    const srcOid = oidOf(start.state, 'Mountain');
    const c1Oid = oidOf(start.state, 'Arc C1');
    const after = runEffect(
      start,
      srcOid,
      0,
      { kind: 'dealDamageToTwoDistinctTargets', firstAmount: 2, secondAmount: 1 },
      null,
      null,
      [
        { kind: 'permanent', oid: c1Oid },
        { kind: 'player', player: 1 },
      ],
    );
    expect(markedDamage(after.state, c1Oid)).toBe(2);
    expect(after.state.players[1].life).toBe(19);
  });
});
