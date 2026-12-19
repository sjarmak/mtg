import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import {
  beginTrace,
  characteristicsOf,
  getObject,
  legalActions,
  moveObject,
  pendingDecision,
  reduce,
  scenario,
  spellCardByOid,
  validateAction,
  type GameState,
} from '@mtg/kernel';
import { copySnapshotOf } from '../src/layers';
import { putObject } from '../src/trace';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature, lands } from './cards';

const baseSet = { code: 'TST', collectorNumber: 1 };

function pass(state: GameState): GameState {
  const decision = pendingDecision(state);
  if (decision?.kind !== 'priority') throw new Error(`expected priority, got ${decision?.kind ?? 'none'}`);
  return reduce(state, { type: 'passPriority', player: decision.player }).state;
}

describe('pareto22b multiface kernel semantics', () => {
  it('casts a Fuse split spell individually or fused from hand (CR 702.102)', () => {
    const profitLoss = parseCard({
      id: 'tst-profit-loss',
      name: 'Profit // Loss',
      kind: 'instant',
      rarity: 'uncommon',
      set: baseSet,
      colors: ['W', 'B'],
      manaCost: { generic: 3, W: 1, B: 1 },
      splitSpell: {
        fuse: true,
        faces: [
          {
            name: 'Profit',
            kind: 'instant',
            colors: ['W'],
            manaCost: { generic: 1, W: 1 },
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
          },
          {
            name: 'Loss',
            kind: 'instant',
            colors: ['B'],
            manaCost: { generic: 2, B: 1 },
            effects: [
              {
                kind: 'pumpUntilEndOfTurn',
                power: -1,
                toughness: -1,
                scope: 'permanentsOpponentsControl',
                scopeFilter: { cardTypes: ['creature'] },
                target: { kind: 'noTarget' },
              },
            ],
          },
        ],
      },
    });
    const ownBear = creature('Own Bear', 2, 2);
    const foeBear = creature('Foe Bear', 2, 2);
    let { state } = scenario({
      hands: [[profitLoss], []],
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: SWAMP, controller: 0 },
        ...lands(FOREST, 3).map((card) => ({ card, controller: 0 as const })),
        { card: ownBear, controller: 0 },
        { card: foeBear, controller: 1 },
      ],
    });
    const oid = state.players[0].hand[0]!;
    const casts = legalActions(state).filter((a) => a.type === 'castSpell' && a.oid === oid);
    expect(casts.map((a) => (a.type === 'castSpell' ? a.splitFace : undefined)).sort()).toEqual([
      0,
      1,
      'both',
    ]);

    const fusedCast = casts.find((a) => a.type === 'castSpell' && a.splitFace === 'both')!;
    state = reduce(state, fusedCast).state;
    expect(spellCardByOid(state, oid)?.name).toBe('Profit // Loss');
    state = pass(pass(state));
    expect(getObject(state, oid).zone).toBe('graveyard');
    const ownOid = state.battlefield.find((id) => getObject(state, id).card.name === 'Own Bear')!;
    const foeOid = state.battlefield.find((id) => getObject(state, id).card.name === 'Foe Bear')!;
    expect(characteristicsOf(state, ownOid)).toMatchObject({ power: 3, toughness: 3 });
    expect(characteristicsOf(state, foeOid)).toMatchObject({ power: 1, toughness: 1 });
  });

  it('refuses fusing a split card when cast from exile rather than hand (CR 702.102a)', () => {
    const fuseSpell = parseCard({
      id: 'tst-fuse-exile',
      name: 'Gain // Draw',
      kind: 'instant',
      rarity: 'uncommon',
      set: baseSet,
      colors: ['W', 'U'],
      manaCost: { W: 1, U: 1 },
      splitSpell: {
        fuse: true,
        faces: [
          {
            name: 'Gain',
            kind: 'instant',
            colors: ['W'],
            manaCost: { W: 1 },
            effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
          },
          {
            name: 'Draw',
            kind: 'instant',
            colors: ['U'],
            manaCost: { U: 1 },
            effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
          },
        ],
      },
    });
    const { state: initial } = scenario({
      hands: [[fuseSpell], []],
      libraries: [[ISLAND], [PLAINS]],
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: ISLAND, controller: 0 },
      ],
    });
    const oid = initial.players[0].hand[0]!;
    const state = moveObject(beginTrace(initial), oid, 'exile').state;
    const granted = putObject(state, {
      ...getObject(state, oid),
      exilePlayPermission: { player: 0, turn: state.turn.number },
    });
    const casts = legalActions(granted).filter((a) => a.type === 'castSpell' && a.oid === oid);
    expect(casts.map((a) => (a.type === 'castSpell' ? a.splitFace : undefined)).sort()).toEqual([0, 1]);
    expect(
      validateAction(granted, {
        type: 'castSpell',
        player: 0,
        oid,
        splitFace: 'both',
        targets: [null, null],
      }),
    ).toMatch(/cannot be cast from this zone/);
  });

  it('supports Land // Adventure: cast Adventure, then play the Land from exile (CR 715.3d)', () => {
    const townAdv = parseCard({
      id: 'tst-town-adv',
      name: 'Seaside Town',
      kind: 'land',
      rarity: 'uncommon',
      set: baseSet,
      producesMana: ['U'],
      entryReplacement: { kind: 'entersTapped' },
      adventure: {
        name: 'Quick Glance',
        kind: 'instant',
        colors: ['U'],
        manaCost: { U: 1 },
        effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
        printedAdventureReminder: true,
      },
    });
    let { state } = scenario({
      hands: [[townAdv], []],
      libraries: [[MOUNTAIN], [FOREST]],
      battlefield: [{ card: ISLAND, controller: 0 }],
    });
    const oid = state.players[0].hand[0]!;
    const advCast = legalActions(state).find(
      (a) => a.type === 'castSpell' && a.oid === oid && a.adventure === true,
    );
    expect(advCast).toBeDefined();
    state = pass(pass(reduce(state, advCast!).state));
    expect(getObject(state, oid).zone).toBe('exile');
    const playFromExile = legalActions(state).find((a) => a.type === 'playLand' && a.oid === oid);
    expect(playFromExile).toBeDefined();
    state = reduce(state, playFromExile!).state;
    expect(getObject(state, oid)).toMatchObject({ zone: 'battlefield', tapped: true });
    expect(characteristicsOf(state, oid)?.name).toBe('Seaside Town');
  });

  it('casts a Modal DFC castable back face onto the battlefield and preserves its mana cost in copies (CR 712.8g)', () => {
    const mdfc = parseCard({
      id: 'tst-mdfc-deans',
      name: 'Valorous Dean',
      kind: 'creature',
      rarity: 'rare',
      set: baseSet,
      colors: ['W'],
      manaCost: { generic: 1, W: 1 },
      subtypes: ['Human', 'Cleric'],
      power: 2,
      toughness: 2,
      modalBackFace: {
        name: 'Cunning Dean',
        kind: 'creature',
        colors: ['U'],
        manaCost: { generic: 2, U: 1 },
        subtypes: ['Human', 'Wizard'],
        power: 3,
        toughness: 4,
        keywords: ['flying'],
      },
    });
    let { state } = scenario({
      hands: [[mdfc], []],
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: ISLAND, controller: 0 },
        ...lands(FOREST, 2).map((card) => ({ card, controller: 0 as const })),
      ],
    });
    const oid = state.players[0].hand[0]!;
    const casts = legalActions(state).filter((a) => a.type === 'castSpell' && a.oid === oid);
    expect(casts).toHaveLength(2);
    const backCast = casts.find((a) => a.type === 'castSpell' && a.modalBack === true)!;
    state = reduce(state, backCast).state;
    expect(spellCardByOid(state, oid)?.name).toBe('Cunning Dean');
    state = pass(pass(state));
    expect(getObject(state, oid).zone).toBe('battlefield');
    expect(characteristicsOf(state, oid)).toMatchObject({ name: 'Cunning Dean', power: 3, toughness: 4 });
    // CR 712.8g: modal DFC back face keeps its own printed mana cost when copied.
    const snapshot = copySnapshotOf(state, oid);
    expect(snapshot.name).toBe('Cunning Dean');
    expect('manaCost' in snapshot && snapshot.manaCost).toEqual({
      generic: 2,
      W: 0,
      U: 1,
      B: 0,
      R: 0,
      G: 0,
      hasX: false,
    });
  });
});
