import { describe, expect, it } from 'vitest';
import type { AbilityInput } from '@mtg/dsl';
import { parseCard } from '@mtg/dsl';
import type { GameState, ObjectId } from '@mtg/kernel';
import {
  beginTrace,
  eligibleAttackers,
  eligibleBlockers,
  moveObject,
  scenario,
  validateAction,
} from '@mtg/kernel';
import { artifact, creature } from './cards';
import { handOidOf, oidOf } from './helpers';

const TAP_FOR_GREEN: AbilityInput = {
  kind: 'activated',
  cost: { mana: {}, tapSelf: true },
  effects: [{ kind: 'addMana', produces: ['G'], amount: 1 }],
};
const TAP_OTHER: AbilityInput = {
  kind: 'activated',
  cost: { mana: {}, tapSelf: true },
  effects: [{ kind: 'tapPermanent', target: { kind: 'targetCreature' } }],
};

const HOST = creature('Caged Mystic', 2, 2, { abilities: [TAP_FOR_GREEN, TAP_OTHER] });
const OTHER = creature('Free Mystic', 2, 2, { abilities: [TAP_FOR_GREEN, TAP_OTHER] });
const ROCK = artifact('Mana Rock', {}, [TAP_FOR_GREEN, TAP_OTHER]);

const FETTERS = parseCard({
  kind: 'enchantment',
  id: 'test-fetters',
  name: 'Test Fetters',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { generic: 3, W: 1 },
  colors: ['W'],
  subtypes: ['Aura'],
  aura: {
    enchant: 'permanent',
    modifications: [
      { kind: 'cantAttack' },
      { kind: 'cantBlock' },
      { kind: 'cantActivateAbilities', exceptManaAbilities: true },
    ],
  },
});

function attached(hostName: string): { state: GameState; host: ObjectId; other: ObjectId } {
  const start = scenario({
    battlefield: [
      { card: HOST, controller: 0, summoningSick: false },
      { card: OTHER, controller: 0, summoningSick: false },
      { card: ROCK, controller: 0 },
    ],
    hands: [[FETTERS], []],
  }).state;
  const host = oidOf(start, hostName);
  const aura = handOidOf(start, 0, 'Test Fetters');
  const state = moveObject(beginTrace(start), aura, 'battlefield', { auraHost: host }).state;
  return { state, host, other: oidOf(start, 'Free Mystic') };
}

function activate(state: GameState, oid: ObjectId, abilityIndex: number, target?: ObjectId) {
  return validateAction(state, {
    type: 'activateAbility',
    player: 0,
    oid,
    abilityIndex,
    targets: target === undefined ? [] : [{ kind: 'permanent', oid: target }],
    sacrifices: [],
  });
}

describe("an Aura that stops activated abilities unless they're mana abilities", () => {
  it('refuses a non-mana ability of an enchanted creature and still offers its mana ability', () => {
    const { state, host, other } = attached('Caged Mystic');
    expect(activate(state, host, 1, other)).toMatch(/unless they're mana abilities/u);
    expect(
      validateAction(state, { type: 'activateManaAbility', player: 0, oid: host, color: 'G' }),
    ).toBeNull();
    expect(eligibleAttackers(state)).not.toContain(host);
    expect(eligibleBlockers(state)).not.toContain(host);
  });

  it('applies to an enchanted artifact, since the Aura enchants any permanent', () => {
    const { state, host, other } = attached('Mana Rock');
    expect(activate(state, host, 1, other)).toMatch(/unless they're mana abilities/u);
    expect(
      validateAction(state, { type: 'activateManaAbility', player: 0, oid: host, color: 'G' }),
    ).toBeNull();
  });

  it('leaves every other permanent alone', () => {
    const { state, other, host } = attached('Caged Mystic');
    expect(activate(state, other, 1, host)).toBeNull();
    expect(eligibleAttackers(state)).toContain(other);
  });
});
