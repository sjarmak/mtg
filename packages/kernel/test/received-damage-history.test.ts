import { parseCard } from '@mtg/dsl';
import {
  applyDamage,
  beginTrace,
  lookupObject,
  moveObject,
  scenario,
  targetChoicesFor,
  updateObject,
  type DamageInstance,
  type DamageRecipient,
  type GameState,
  type ObjectId,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { beginTurn, cleanupTurnEffects } from '../src/turn';
import { creature, lands, PLAINS, planeswalker } from './cards';
import { damageToPermanent, replacement, withReplacements } from './continuous-helpers';
import { handOidOf, oidOf } from './helpers';

const probe = (name: string, filter: object) =>
  parseCard({
    kind: 'instant',
    id: `received-damage-${name.toLowerCase().replace(/ /g, '-')}`,
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 900 },
    colors: ['W'],
    manaCost: { generic: 2, W: 1 },
    effects: [{ kind: 'destroyPermanent', target: { kind: 'targetCreature', filter } }],
  });
const RECEIVED = probe('Received Probe', { wasDealtDamageThisTurn: true });
const DEALT = probe('Dealt Probe', { dealtDamageThisTurn: true });

const DEALER = creature('Damage Dealer', 2, 3);
const VICTIM = creature('Damage Victim', 2, 5);
const BYSTANDER = creature('Damage Bystander', 2, 5);
const WALKER = planeswalker('Received Walker', 5, []);
const BATTLE = parseCard({
  kind: 'battle',
  id: 'received-damage-battle',
  name: 'Received Battle',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 901 },
  manaCost: { generic: 3 },
  colors: [],
  defense: 5,
});

function opening(): GameState {
  return scenario({
    battlefield: [
      ...lands(PLAINS, 3).map((card) => ({ card, controller: 0 as const })),
      { card: DEALER, controller: 1 },
      { card: VICTIM, controller: 1 },
      { card: BYSTANDER, controller: 1 },
      { card: WALKER, controller: 0 },
      { card: BATTLE, controller: 0 },
    ],
    hands: [[RECEIVED, DEALT], []],
  }).state;
}

function hit(
  sourceOid: ObjectId,
  recipient: DamageRecipient,
  amount = 1,
  extra: Partial<DamageInstance> = {},
): DamageInstance {
  return {
    sourceOid,
    sourceIncarnation: 0,
    controller: 1,
    recipient,
    amount,
    deathtouch: false,
    lifelink: false,
    combat: false,
    preventable: true,
    ...extra,
  };
}

function choices(state: GameState, card: typeof RECEIVED): readonly ObjectId[] {
  const spell = handOidOf(state, 0, card.name);
  return (targetChoicesFor(state, card, 0, spell)[0] ?? []).flatMap((target) =>
    target?.kind === 'permanent' ? [target.oid] : [],
  );
}

const permanent = (state: GameState, name: string): DamageRecipient => ({
  kind: 'permanent',
  oid: oidOf(state, name),
});

describe('received-damage history', () => {
  it('names the recipient and leaves the dealer to the dealt-damage filter', () => {
    const start = opening();
    const done = applyDamage(beginTrace(start), [
      hit(oidOf(start, DEALER.name), permanent(start, VICTIM.name)),
    ]);
    expect(choices(done.state, RECEIVED)).toEqual([oidOf(start, VICTIM.name)]);
    expect(choices(done.state, DEALT)).toEqual([oidOf(start, DEALER.name)]);
  });

  it('ignores zero damage, fully prevented damage and a player recipient', () => {
    const start = opening();
    const dealer = oidOf(start, DEALER.name);
    const victim = oidOf(start, VICTIM.name);
    const zero = applyDamage(beginTrace(start), [hit(dealer, permanent(start, VICTIM.name), 0)]);
    expect(choices(zero.state, RECEIVED)).toEqual([]);
    const shielded = withReplacements(start, [
      replacement(damageToPermanent(victim), { kind: 'preventDamage', amount: 'all' }),
    ]);
    const prevented = applyDamage(beginTrace(shielded), [hit(dealer, permanent(start, VICTIM.name))]);
    expect(choices(prevented.state, RECEIVED)).toEqual([]);
    const player = applyDamage(beginTrace(start), [hit(dealer, { kind: 'player', player: 0 })]);
    expect(player.state.turn.damagedThisTurn ?? []).toEqual([]);
  });

  it('records partially prevented damage that still reaches the creature', () => {
    const start = opening();
    const victim = oidOf(start, VICTIM.name);
    const shielded = withReplacements(start, [
      replacement(damageToPermanent(victim), { kind: 'preventDamage', amount: 1 }),
    ]);
    const done = applyDamage(beginTrace(shielded), [
      hit(oidOf(start, DEALER.name), permanent(start, VICTIM.name), 2),
    ]);
    expect(choices(done.state, RECEIVED)).toEqual([victim]);
  });

  it('does not record damage to a planeswalker or a battle', () => {
    const start = opening();
    const dealer = oidOf(start, DEALER.name);
    const done = applyDamage(beginTrace(start), [
      hit(dealer, permanent(start, WALKER.name)),
      hit(dealer, permanent(start, BATTLE.name)),
    ]);
    expect(done.state.turn.damagedThisTurn ?? []).toEqual([]);
  });

  it('records infect damage, which marks no damage on the creature', () => {
    const start = opening();
    const done = applyDamage(beginTrace(start), [
      hit(oidOf(start, DEALER.name), permanent(start, VICTIM.name), 1, { infect: true }),
    ]);
    expect(choices(done.state, RECEIVED)).toEqual([oidOf(start, VICTIM.name)]);
  });

  it('retains the history after the damage is removed', () => {
    const start = opening();
    const victim = oidOf(start, VICTIM.name);
    const done = applyDamage(beginTrace(start), [
      hit(oidOf(start, DEALER.name), permanent(start, VICTIM.name)),
    ]);
    const healed = updateObject(done.state, victim, (object) => ({ ...object, damage: 0 }));
    expect(choices(healed, RECEIVED)).toEqual([victim]);
  });

  it('does not carry over to a new incarnation or the next turn', () => {
    const start = opening();
    const victim = oidOf(start, VICTIM.name);
    const done = applyDamage(beginTrace(start), [
      hit(oidOf(start, DEALER.name), permanent(start, VICTIM.name)),
    ]);
    const departed = moveObject(done, victim, 'exile');
    const returned = moveObject(departed, victim, 'battlefield', { controller: 1 });
    expect(choices(returned.state, RECEIVED)).toEqual([]);
    expect(choices(beginTurn(beginTrace(done.state), 1).state, RECEIVED)).toEqual([]);
  });

  it('survives cleanup removing the damage and clears only on the next turn', () => {
    const start = opening();
    const victim = oidOf(start, VICTIM.name);
    const done = applyDamage(beginTrace(start), [
      hit(oidOf(start, DEALER.name), permanent(start, VICTIM.name)),
    ]);
    const cleaned = cleanupTurnEffects(done);
    expect(lookupObject(cleaned.state.objects, victim)?.damage).toBe(0);
    expect(choices(cleaned.state, RECEIVED)).toEqual([victim]);
    expect(choices(beginTurn(cleaned, 1).state, RECEIVED)).toEqual([]);
  });

  it('keeps every damaged creature once however often it is hit', () => {
    const start = opening();
    const dealer = oidOf(start, DEALER.name);
    const done = applyDamage(beginTrace(start), [
      hit(dealer, permanent(start, VICTIM.name)),
      hit(dealer, permanent(start, VICTIM.name)),
      hit(dealer, permanent(start, BYSTANDER.name)),
    ]);
    expect(done.state.turn.damagedThisTurn).toHaveLength(2);
  });
});
