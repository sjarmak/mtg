/**
 * Bot policies handle Delve cleanly: casting Delve spells using graveyard fodder
 * when fewer lands than the printed mana value are available, preferring to exile
 * dead fodder rather than graveyard-utility spells, and respecting actual post-Delve
 * mana cost when planning multi-spell turns.
 */
import { describe, expect, it } from 'vitest';
import { basicLand, parseCard, type Card } from '@mtg/dsl';
import {
  getObject,
  observeState,
  pendingDecision,
  scenario,
  simpleAgent,
  type AgentView,
} from '@mtg/kernel';
import { DEFAULT_GREEDY_CONFIG } from '../src/config';
import { chooseCast } from '../src/policies/cast';

const TREASURE_CRUISE = parseCard({
  kind: 'sorcery',
  id: 'sim-delve-cruise',
  name: 'Treasure Cruise',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { generic: 7, U: 1 },
  colors: ['U'],
  delve: true,
  effects: [{ kind: 'drawCards', count: 3, target: { kind: 'noTarget' } }],
});

const MURDEROUS_CUT = parseCard({
  kind: 'instant',
  id: 'sim-delve-cut',
  name: 'Murderous Cut',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 2 },
  manaCost: { generic: 4, B: 1 },
  colors: ['B'],
  delve: true,
  effects: [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
});

const FLASHBACK_DRAW = parseCard({
  kind: 'sorcery',
  id: 'sim-delve-fb',
  name: 'Deep Analysis',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 3 },
  manaCost: { generic: 3, U: 1 },
  colors: ['U'],
  flashback: { generic: 1, U: 1 },
  effects: [{ kind: 'drawCards', count: 2, target: { kind: 'noTarget' } }],
});

const BEAR = parseCard({
  kind: 'creature',
  id: 'sim-delve-bear',
  name: 'Runeclaw Bear',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 4 },
  manaCost: { generic: 1, G: 1 },
  colors: ['G'],
  subtypes: ['Bear'],
  power: 2,
  toughness: 2,
});

const THREAT = parseCard({
  kind: 'creature',
  id: 'sim-delve-threat',
  name: 'Hill Giant',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 5 },
  manaCost: { generic: 3, R: 1 },
  colors: ['R'],
  subtypes: ['Giant'],
  power: 4,
  toughness: 4,
});

function fodder(count: number): readonly Card[] {
  return Array.from({ length: count }, (_, i) =>
    parseCard({
      kind: 'creature',
      id: `sim-delve-fodder-${String(i)}`,
      name: `Fodder ${String(i + 1)}`,
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 20 + i },
      manaCost: { generic: 1 },
      colors: [],
      subtypes: ['Construct'],
      power: 1,
      toughness: 1,
    }),
  );
}

function viewOf(state: ReturnType<typeof scenario>['state']): AgentView {
  const decision = pendingDecision(state)!;
  return {
    player: decision.player,
    state: observeState(state, decision.player, 'test/delve-bot.test.ts'),
    decision,
  };
}

describe('sim bots with Delve spells', () => {
  it('GreedyBot casts Treasure Cruise using graveyard fodder with only 2 Islands on the battlefield', () => {
    const island = basicLand('Island', 'TST', 100);
    const lib = Array.from({ length: 6 }, (_, i) => basicLand('Island', 'TST', 110 + i));
    const start = scenario({
      hands: [[TREASURE_CRUISE], []],
      graveyards: [fodder(6), []],
      libraries: [lib, lib],
      battlefield: [
        { card: island, controller: 0 },
        { card: island, controller: 0 },
      ],
    });
    const chosen = chooseCast(viewOf(start.state), DEFAULT_GREEDY_CONFIG);
    expect(chosen?.type).toBe('castSpell');
    if (chosen?.type === 'castSpell') {
      expect(getObject(start.state, chosen.oid).card.name).toBe('Treasure Cruise');
      expect(chosen.delve).toHaveLength(6);
    }
  });

  it('GreedyBot prefers exiling dead fodder over a Flashback spell when casting Treasure Cruise', () => {
    const island = basicLand('Island', 'TST', 120);
    const lib = Array.from({ length: 6 }, (_, i) => basicLand('Island', 'TST', 130 + i));
    const start = scenario({
      hands: [[TREASURE_CRUISE, BEAR], []],
      graveyards: [[FLASHBACK_DRAW, ...fodder(4)], []],
      libraries: [lib, lib],
      battlefield: [
        ...Array.from({ length: 4 }, () => ({ card: island, controller: 0 as const })),
        { card: basicLand('Forest', 'TST', 140), controller: 0 },
        { card: basicLand('Forest', 'TST', 141), controller: 0 },
      ],
    });
    const fbOid = start.state.players[0].graveyard.find(
      (oid) => getObject(start.state, oid).card.name === 'Deep Analysis',
    )!;
    const chosen = chooseCast(viewOf(start.state), DEFAULT_GREEDY_CONFIG);
    expect(chosen?.type).toBe('castSpell');
    if (chosen?.type === 'castSpell' && getObject(start.state, chosen.oid).card.name === 'Treasure Cruise') {
      expect(chosen.delve).toHaveLength(4);
      expect(chosen.delve).not.toContain(fbOid);
    }
  });

  it('GreedyBot casts Murderous Cut for {B} by delving 4 cards to destroy an opposing threat', () => {
    const swamp = basicLand('Swamp', 'TST', 150);
    const start = scenario({
      hands: [[MURDEROUS_CUT], []],
      graveyards: [fodder(4), []],
      battlefield: [
        { card: swamp, controller: 0 },
        { card: THREAT, controller: 1 },
      ],
    });
    const chosen = chooseCast(viewOf(start.state), {
      ...DEFAULT_GREEDY_CONFIG,
      cast: { ...DEFAULT_GREEDY_CONFIG.cast, holdInstants: false },
    });
    expect(chosen?.type).toBe('castSpell');
    if (chosen?.type === 'castSpell') {
      expect(getObject(start.state, chosen.oid).card.name).toBe('Murderous Cut');
      expect(chosen.delve).toHaveLength(4);
    }
  });

  it('simpleAgent casts Treasure Cruise with graveyard fodder without crashing on hold-mana check', () => {
    const island = basicLand('Island', 'TST', 160);
    const lib = Array.from({ length: 6 }, (_, i) => basicLand('Island', 'TST', 170 + i));
    const start = scenario({
      hands: [[TREASURE_CRUISE], []],
      graveyards: [fodder(6), []],
      libraries: [lib, lib],
      battlefield: [
        { card: island, controller: 0 },
        { card: island, controller: 0 },
      ],
    });
    const agent = simpleAgent('delve-bot');
    const action = agent.decide(viewOf(start.state));
    expect(action.type).toBe('castSpell');
    if (action.type === 'castSpell') {
      expect(action.delve).toHaveLength(6);
    }
  });
});
