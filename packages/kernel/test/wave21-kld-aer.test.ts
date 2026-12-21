import {
  mana,
  parseCard,
  ZERO_MANA_COST,
  type ArtifactCard,
  type Card,
  type CreatureCard,
  type InstantCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  characteristicsOf,
  legalActions,
  lookupObject,
  scenario,
  selectedCastingManaCost,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature } from './cards';
import { apply, oidOf } from './helpers';

const SET = { code: 'W21', collectorNumber: 1 };

function bf(p0: readonly Card[], p1: readonly Card[] = []) {
  return [
    ...p0.map((card) => ({ card, controller: 0 as const })),
    ...p1.map((card) => ({ card, controller: 1 as const })),
  ];
}

function handOidOf(state: GameState, name: string, player: 0 | 1 = 0): string {
  const found = state.players[player].hand.find(
    (oid) => lookupObject(state.objects, oid)?.card.name === name,
  );
  if (found === undefined) throw new Error(`handOidOf: "${name}" not found`);
  return found;
}

function resolveAll(cur: ReduceResult): ReduceResult {
  let current = cur;
  for (let i = 0; i < 40; i += 1) {
    if (current.state.stack.length === 0 || current.state.turn.awaiting !== null) break;
    const pass = legalActions(current.state).find((a) => a.type === 'passPriority');
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

function resolveTriggersAccepting(cur: ReduceResult, targetFilter?: (oid: string) => boolean): ReduceResult {
  let current = resolveAll(cur);
  for (let i = 0; i < 20; i += 1) {
    if (current.state.turn.awaiting === null && current.state.stack.length === 0) break;
    if (current.state.turn.awaiting === null) {
      current = resolveAll(current);
      continue;
    }
    const actions = legalActions(current.state);
    const opt =
      actions.find(
        (a) =>
          a.type === 'chooseTriggerTargets' &&
          (targetFilter === undefined ||
            (a.targets[0]?.kind === 'permanent' && targetFilter(a.targets[0].oid))),
      ) ?? actions.find((a) => (a.type === 'answerOptionalTrigger' || a.type === 'answerMay') && a.accept);
    if (!opt) break;
    current = resolveAll(apply(current, opt));
  }
  return current;
}

function advanceToPlayerUpkeep(cur: ReduceResult, player: 0 | 1): ReduceResult {
  let current = cur;
  for (let i = 0; i < 60; i += 1) {
    if (
      current.state.turn.active === player &&
      current.state.turn.step === 'upkeep' &&
      current.state.turn.awaiting === null
    ) {
      return current;
    }
    const actions = legalActions(current.state);
    const next =
      actions.find((a) => a.type === 'passPriority') ??
      actions.find((a) => a.type === 'declareAttackers' && a.attackers.length === 0) ??
      actions.find((a) => a.type === 'declareBlockers' && a.blocks.length === 0) ??
      actions.find((a) => a.type === 'discard');
    if (!next) break;
    current = apply(current, next);
  }
  throw new Error(`Did not reach player ${player} upkeep`);
}

describe('Wave 21 kernel mechanics: Imprint, Copy, Color-Shift, Cost-Floor, and Interactive Artifacts', () => {
  it('Imprint hand exile links nonartifact nonland card and supplies its colors for mana', () => {
    const imprintMox = parseCard({
      id: 'w21-mox',
      name: 'Imprint Mox',
      kind: 'artifact',
      rarity: 'mythic',
      set: SET,
      manaCost: ZERO_MANA_COST,
      colors: [],
      supertypes: [],
      subtypes: [],
      keywords: [],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          printedAbilityWord: 'Imprint',
          printedSourceReference: 'thisArtifact',
          effects: [
            {
              kind: 'wave21ArtifactAndImprintAction',
              mode: 'mayExileNonartifactNonlandFromHandLinked',
              target: { kind: 'noTarget' },
            },
          ],
        },
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'addMana', produces: { kind: 'exiledCardsColors', singular: true }, amount: 1 }],
        },
      ],
      costReduction: null,
    }) as ArtifactCard;

    const redBear = creature('Red Bear', 2, 2, { cost: { R: 1, generic: 1 } });
    const relic = parseCard({
      id: 'w21-relic',
      name: 'Ineligible Relic',
      kind: 'artifact',
      rarity: 'common',
      set: SET,
      manaCost: mana({ generic: 1 }),
      colors: [],
      supertypes: [],
      subtypes: [],
      keywords: [],
      abilities: [],
      costReduction: null,
    }) as ArtifactCard;

    let res = scenario({
      seed: 'w21-mox-test',
      active: 0,
      step: 'precombatMain',
      hands: [[imprintMox, redBear, relic, MOUNTAIN], []],
    });

    res = apply(res, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(res.state, 'Imprint Mox'),
      targets: [],
    });
    res = resolveAll(res);
    expect(res.state.turn.awaiting).toBe('resolutionChoice');
    const opts = res.state.pendingResolutionChoice!.options;
    expect(opts).toContain(`hand:${handOidOf(res.state, 'Red Bear')}`);
    expect(opts).not.toContain(`hand:${handOidOf(res.state, 'Ineligible Relic')}`);
    expect(opts).toContain('decline');

    res = apply(res, {
      type: 'answerResolutionChoice',
      player: 0,
      option: `hand:${handOidOf(res.state, 'Red Bear')}`,
    });
    expect(res.state.turn.awaiting).toBeNull();

    const moxOid = oidOf(res.state, 'Imprint Mox');
    const redManaAction = legalActions(res.state).find(
      (a) => a.type === 'activateManaAbility' && a.oid === moxOid && a.color === 'R',
    );
    expect(redManaAction).toBeDefined();
    const blueManaAction = legalActions(res.state).find(
      (a) => a.type === 'activateManaAbility' && a.oid === moxOid && a.color === 'U',
    );
    expect(blueManaAction).toBeUndefined();

    res = apply(res, redManaAction!);
    expect(res.state.players[0].pool.R).toBe(1);
  });

  it('Global chosen-color addition applies across battlefield, stack, hand, and graveyard and pairs with shared-color repeat mill', () => {
    const colorServant = parseCard({
      id: 'w21-servant',
      name: 'Color Servant',
      kind: 'creature',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ generic: 2 }),
      colors: [],
      supertypes: [],
      subtypes: ['Scarecrow'],
      power: 1,
      toughness: 3,
      artifact: true,
      keywords: [],
      entryReplacement: { kind: 'chooseColor' },
      printedEntryReference: 'thisCreature',
      abilities: [{ kind: 'staticGameRule', rule: 'paintersServantChosenColor' }],
      effects: [],
      costReduction: null,
    }) as CreatureCard;

    const millWheel = parseCard({
      id: 'w21-millwheel',
      name: 'Repeat Millstone',
      kind: 'artifact',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ generic: 1 }),
      colors: [],
      supertypes: [],
      subtypes: [],
      keywords: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 3 }), tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'wave21ArtifactAndImprintAction',
              mode: 'grindstoneMillRepeat',
              target: { kind: 'targetPlayer' },
              count: 2,
            },
          ],
        },
      ],
      costReduction: null,
    }) as ArtifactCard;

    const colorlessSpell = parseCard({
      id: 'w21-bolt',
      name: 'Test Bolt',
      kind: 'instant',
      rarity: 'common',
      set: SET,
      manaCost: mana({ generic: 1 }),
      colors: [],
      supertypes: [],
      subtypes: [],
      keywords: [],
      effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
      costReduction: null,
    }) as InstantCard;

    let res = scenario({
      seed: 'w21-servant-mill',
      active: 0,
      step: 'precombatMain',
      hands: [[colorServant, colorlessSpell], []],
      battlefield: bf([millWheel, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND]),
      libraries: [[], [ISLAND, MOUNTAIN, PLAINS, SWAMP, FOREST, ISLAND]],
    });

    res = apply(res, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(res.state, 'Color Servant'),
      targets: [],
    });
    res = resolveAll(res);
    expect(res.state.turn.awaiting).toBe('entryColors');
    res = apply(res, {
      type: 'chooseEntryColors',
      player: 0,
      oid: lookupObject(res.state.objects, res.state.pendingEntryColorsChoice!.oid)!.oid,
      colors: ['U', 'U'],
    });
    expect(res.state.turn.awaiting).toBeNull();

    // Off-battlefield cards and battlefield permanents are now Blue in addition
    expect(characteristicsOf(res.state, oidOf(res.state, 'Repeat Millstone')).colors).toContain('U');
    expect(characteristicsOf(res.state, handOidOf(res.state, 'Test Bolt')).colors).toContain('U');

    // Cast Test Bolt and verify spell on stack has Blue
    const boltOid = handOidOf(res.state, 'Test Bolt');
    res = apply(res, { type: 'castSpell', player: 0, oid: boltOid, targets: [null] });
    expect(characteristicsOf(res.state, boltOid).colors).toContain('U');
    res = resolveAll(res);

    // Activate Repeat Millstone targeting opponent: because every land is Blue, all 6 cards mill!
    const wheelOid = oidOf(res.state, 'Repeat Millstone');
    const act = legalActions(res.state).find(
      (a) =>
        a.type === 'activateAbility' &&
        a.oid === wheelOid &&
        a.targets[0]?.kind === 'player' &&
        a.targets[0].player === 1,
    );
    expect(act).toBeDefined();
    res = resolveAll(apply(res, act!));
    expect(res.state.players[1].library).toHaveLength(0);
    expect(res.state.players[1].graveyard).toHaveLength(6);
  });

  it('Repeat mill stops when milled pair shares no color', () => {
    const millWheel = parseCard({
      id: 'w21-millwheel-2',
      name: 'Repeat Millstone',
      kind: 'artifact',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ generic: 1 }),
      colors: [],
      supertypes: [],
      subtypes: [],
      keywords: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 3 }), tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'wave21ArtifactAndImprintAction',
              mode: 'grindstoneMillRepeat',
              target: { kind: 'targetPlayer' },
              count: 2,
            },
          ],
        },
      ],
      costReduction: null,
    }) as ArtifactCard;

    const r1 = creature('Red One', 1, 1, { cost: { R: 1 } });
    const r2 = creature('Red Two', 1, 1, { cost: { R: 1 } });
    const u1 = creature('Blue One', 1, 1, { cost: { U: 1 } });
    const g1 = creature('Green One', 1, 1, { cost: { G: 1 } });

    let res = scenario({
      seed: 'w21-mill-stop',
      active: 0,
      step: 'precombatMain',
      battlefield: bf([millWheel, ISLAND, ISLAND, ISLAND]),
      libraries: [[], [r1, r2, u1, g1, PLAINS, SWAMP]],
    });

    const wheelOid = oidOf(res.state, 'Repeat Millstone');
    const act = legalActions(res.state).find(
      (a) =>
        a.type === 'activateAbility' &&
        a.oid === wheelOid &&
        a.targets[0]?.kind === 'player' &&
        a.targets[0].player === 1,
    );
    expect(act).toBeDefined();
    res = resolveAll(apply(res, act!));
    // Pair 1 (r1, r2) shares R -> repeats. Pair 2 (u1, g1) shares no color -> stops at 4 milled!
    expect(res.state.players[1].graveyard).toHaveLength(4);
    expect(res.state.players[1].library).toHaveLength(2);
  });

  it('Face-down hand-to-library exchange swaps selected hand cards with top of library and reorders', () => {
    const rack = parseCard({
      id: 'w21-rack',
      name: 'Scroll Swap',
      kind: 'artifact',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ generic: 2 }),
      colors: [],
      supertypes: [],
      subtypes: [],
      keywords: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1 }), tapSelf: true, sacrificeSelf: false },
          effects: [
            { kind: 'wave21ArtifactAndImprintAction', mode: 'scrollRack', target: { kind: 'noTarget' } },
          ],
        },
      ],
      costReduction: null,
    }) as ArtifactCard;

    const cA = creature('Card A', 1, 1, { cost: { W: 1 } });
    const cB = creature('Card B', 1, 1, { cost: { U: 1 } });
    const cC = creature('Card C', 1, 1, { cost: { B: 1 } });
    const top1 = creature('Top One', 1, 1, { cost: { R: 1 } });
    const top2 = creature('Top Two', 1, 1, { cost: { G: 1 } });

    let res = scenario({
      seed: 'w21-rack-test',
      active: 0,
      step: 'precombatMain',
      hands: [[cA, cB, cC], []],
      battlefield: bf([rack, ISLAND]),
      libraries: [[top1, top2, PLAINS], []],
    });

    const aOid = handOidOf(res.state, 'Card A');
    const bOid = handOidOf(res.state, 'Card B');
    const rackOid = oidOf(res.state, 'Scroll Swap');
    const act = legalActions(res.state).find((a) => a.type === 'activateAbility' && a.oid === rackOid);
    expect(act).toBeDefined();
    res = resolveAll(apply(res, act!));
    expect(res.state.turn.awaiting).toBe('resolutionChoice');
    res = apply(res, { type: 'answerResolutionChoice', player: 0, option: `hand:${aOid}` });
    res = apply(res, { type: 'answerResolutionChoice', player: 0, option: `hand:${bOid}` });
    res = apply(res, { type: 'answerResolutionChoice', player: 0, option: 'done' });

    const handNames = res.state.players[0].hand.map((id) => lookupObject(res.state.objects, id)?.card.name);
    expect(handNames).toEqual(['Card C', 'Top One', 'Top Two']);

    // Ordering exiled cards onto top of library: put Card A first, then Card B ends up on top!
    expect(res.state.turn.awaiting).toBe('resolutionChoice');
    res = apply(res, { type: 'answerResolutionChoice', player: 0, option: `top:${aOid}` });
    expect(res.state.turn.awaiting).toBeNull();
    const libNames = res.state.players[0].library.map((id) => lookupObject(res.state.objects, id)?.card.name);
    expect(libNames).toEqual(['Card B', 'Card A', 'Plains']);
  });

  it('Artifact clone copies any artifact on the battlefield including noncreature artifacts', () => {
    const steelClone = parseCard({
      id: 'w21-steel',
      name: 'Artifact Copy',
      kind: 'artifact',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ generic: 3 }),
      colors: [],
      supertypes: [],
      subtypes: [],
      keywords: [],
      entryReplacement: { kind: 'entersAsCopyOfCreature', artifactOnly: true },
      abilities: [],
      costReduction: null,
    }) as ArtifactCard;

    const solSource = parseCard({
      id: 'w21-sol',
      name: 'Mana Relic',
      kind: 'artifact',
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ generic: 1 }),
      colors: [],
      supertypes: [],
      subtypes: [],
      keywords: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'addMana', produces: ['C'], amount: 2 }],
        },
      ],
      costReduction: null,
    }) as ArtifactCard;

    let res = scenario({
      seed: 'w21-steel-test',
      active: 0,
      step: 'precombatMain',
      hands: [[steelClone], []],
      battlefield: bf([ISLAND, ISLAND, ISLAND], [solSource]),
    });

    const cloneOid = handOidOf(res.state, 'Artifact Copy');
    const targetSolOid = oidOf(res.state, 'Mana Relic');
    res = apply(res, { type: 'castSpell', player: 0, oid: cloneOid, targets: [] });
    res = resolveAll(res);
    expect(res.state.turn.awaiting).toBe('entryCopy');
    res = apply(res, {
      type: 'chooseEntryCopy',
      player: 0,
      oid: cloneOid,
      copyOf: targetSolOid,
    });
    expect(res.state.turn.awaiting).toBeNull();
    expect(characteristicsOf(res.state, cloneOid).name).toBe('Mana Relic');

    const tapCopied = legalActions(res.state).find(
      (a) => a.type === 'activateManaAbility' && a.oid === cloneOid && a.color === 'C',
    );
    expect(tapCopied).toBeDefined();
    res = apply(res, tapCopied!);
    expect(res.state.players[0].pool.C).toBe(2);
  });

  it('Chosen-opponent upkeep vise chooses an opponent and deals excess-hand damage on their upkeep', () => {
    const vise = parseCard({
      id: 'w21-vise',
      name: 'Hand Vise',
      kind: 'artifact',
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ generic: 1 }),
      colors: [],
      supertypes: [],
      subtypes: [],
      keywords: [],
      entryReplacement: { kind: 'choosePlayer', opponentOnly: true },
      printedEntryReference: 'thisArtifact',
      abilities: [
        {
          kind: 'triggered',
          condition: 'beginningOfEachPlayersUpkeep',
          triggeringPlayerIsChosenPlayer: true,
          effects: [
            {
              kind: 'wave21ArtifactAndImprintAction',
              mode: 'blackViseUpkeepDamage',
              target: { kind: 'noTarget' },
              threshold: 4,
            },
          ],
        },
      ],
      costReduction: null,
    }) as ArtifactCard;

    let res = scenario({
      seed: 'w21-vise-test',
      active: 0,
      step: 'precombatMain',
      hands: [[vise], [PLAINS, ISLAND, SWAMP, MOUNTAIN, FOREST, PLAINS, ISLAND]],
      battlefield: bf([ISLAND]),
      libraries: [
        [PLAINS, PLAINS, PLAINS],
        [PLAINS, PLAINS, PLAINS],
      ],
    });

    const viseOid = handOidOf(res.state, 'Hand Vise');
    res = apply(res, { type: 'castSpell', player: 0, oid: viseOid, targets: [] });
    res = resolveAll(res);
    expect(res.state.turn.awaiting).toBe('entryPlayer');
    expect(
      legalActions(res.state)
        .filter((a) => a.type === 'chooseEntryPlayer')
        .map((a) => a.chosen),
    ).toEqual([1]);
    res = apply(res, { type: 'chooseEntryPlayer', player: 0, oid: viseOid, chosen: 1 });
    expect(res.state.turn.awaiting).toBeNull();

    res = advanceToPlayerUpkeep(res, 1);
    res = resolveAll(res);
    expect(res.state.players[1].life).toBe(17);

    res = advanceToPlayerUpkeep(res, 0);
    res = resolveAll(res);
    expect(res.state.players[0].life).toBe(20);
  });

  it('Nontoken creature imprint copies base P/T and creature types while keeping Shapeshifter', () => {
    const shapeshifter = parseCard({
      id: 'w21-duplicant',
      name: 'Imprint Shapeshifter',
      kind: 'creature',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ generic: 6 }),
      colors: [],
      supertypes: [],
      subtypes: ['Shapeshifter'],
      power: 2,
      toughness: 4,
      artifact: true,
      keywords: [],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          printedAbilityWord: 'Imprint',
          printedSourceReference: 'thisCreature',
          optional: true,
          effects: [
            {
              kind: 'exileTarget',
              target: { kind: 'targetCreature', filter: { cardTypes: ['creature'], nontoken: true } },
              linkToSource: true,
            },
          ],
        },
        { kind: 'staticGameRule', rule: 'duplicantImprintStats' },
      ],
      effects: [],
      costReduction: null,
    }) as CreatureCard;

    const dragon = creature('Target Dragon', 5, 6, { cost: { generic: 4, R: 2 }, subtypes: ['Dragon'] });
    const lands = Array.from({ length: 6 }, () => MOUNTAIN);

    let res = scenario({
      seed: 'w21-duplicant-test',
      active: 0,
      step: 'precombatMain',
      hands: [[shapeshifter], []],
      battlefield: bf(lands, [dragon]),
    });

    const dupOid = handOidOf(res.state, 'Imprint Shapeshifter');
    const dragonOid = oidOf(res.state, 'Target Dragon');
    res = apply(res, { type: 'castSpell', player: 0, oid: dupOid, targets: [] });
    res = resolveTriggersAccepting(res, (oid) => oid === dragonOid);

    expect(lookupObject(res.state.objects, dragonOid)?.zone).toBe('exile');
    const chars = characteristicsOf(res.state, dupOid);
    expect(chars.power).toBe(5);
    expect(chars.toughness).toBe(6);
    expect(chars.subtypes).toContain('Dragon');
    expect(chars.subtypes).toContain('Shapeshifter');
  });

  it('Imprinted-land mana doubler adds bonus mana only for lands with the same name as the exiled card', () => {
    const manaLens = parseCard({
      id: 'w21-lens',
      name: 'Imprint Lens',
      kind: 'artifact',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ generic: 3 }),
      colors: [],
      supertypes: [],
      subtypes: [],
      keywords: [],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          printedAbilityWord: 'Imprint',
          printedSourceReference: 'thisArtifact',
          optional: true,
          effects: [
            {
              kind: 'exileTarget',
              target: { kind: 'targetPermanentYouControl', filter: { cardTypes: ['land'] } },
              linkToSource: true,
            },
          ],
        },
        {
          kind: 'triggered',
          condition: 'structured',
          event: {
            kind: 'tapsForMana',
            subject: { filter: { cardTypes: ['land'] } },
            sameNameAsLinkedExile: true,
          },
          effects: [{ kind: 'addOneManaOfAnyTypeLandProduced', printedControllerPhrase: 'itsController' }],
        },
      ],
      costReduction: null,
    }) as ArtifactCard;

    let res = scenario({
      seed: 'w21-lens-test',
      active: 0,
      step: 'precombatMain',
      hands: [[manaLens], []],
      battlefield: bf([ISLAND, ISLAND, ISLAND, ISLAND, MOUNTAIN], [ISLAND]),
    });

    const lensOid = handOidOf(res.state, 'Imprint Lens');
    res = apply(res, { type: 'castSpell', player: 0, oid: lensOid, targets: [] });
    res = resolveTriggersAccepting(
      res,
      (oid) => lookupObject(res.state.objects, oid)?.card.name === 'Island',
    );

    const myIsland = res.state.battlefield.find(
      (oid) =>
        lookupObject(res.state.objects, oid)?.controller === 0 &&
        lookupObject(res.state.objects, oid)?.card.name === 'Island' &&
        !lookupObject(res.state.objects, oid)?.tapped,
    )!;
    res = apply(res, { type: 'activateManaAbility', player: 0, oid: myIsland, color: 'U' });
    expect(res.state.players[0].pool.U).toBe(2);

    const myMountain = oidOf(res.state, 'Mountain');
    res = apply(res, { type: 'activateManaAbility', player: 0, oid: myMountain, color: 'R' });
    expect(res.state.players[0].pool.R).toBe(1);
  });

  it('Basic-land-type destruction chooses one land of each present basic land type and destroys them', () => {
    const landTitan = parseCard({
      id: 'w21-titan',
      name: 'Land Breaker Titan',
      kind: 'creature',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ generic: 8 }),
      colors: [],
      supertypes: [],
      subtypes: ['Golem'],
      power: 7,
      toughness: 10,
      artifact: true,
      keywords: [],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'enters', subject: { self: true, filter: {} }, orSelfLeaves: true },
          printedSourceReference: 'thisCreature',
          effects: [
            {
              kind: 'wave21ArtifactAndImprintAction',
              mode: 'sunderingTitanDestroyLands',
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
      effects: [],
      costReduction: null,
    }) as CreatureCard;

    let res = scenario({
      seed: 'w21-titan-test',
      active: 0,
      step: 'precombatMain',
      hands: [[landTitan], []],
      battlefield: bf(
        [FOREST, FOREST, FOREST, FOREST, FOREST, FOREST, FOREST, FOREST],
        [PLAINS, ISLAND, ISLAND],
      ),
    });

    const titanOid = handOidOf(res.state, 'Land Breaker Titan');
    res = apply(res, { type: 'castSpell', player: 0, oid: titanOid, targets: [] });
    res = resolveAll(res);
    expect(res.state.turn.awaiting).toBe('resolutionChoice');
    const pickIsland = res.state.pendingResolutionChoice!.options[0]!;
    res = apply(res, { type: 'answerResolutionChoice', player: 0, option: pickIsland });
    expect(res.state.turn.awaiting).toBe('resolutionChoice');
    const pickForest = res.state.pendingResolutionChoice!.options[0]!;
    res = apply(res, { type: 'answerResolutionChoice', player: 0, option: pickForest });
    expect(res.state.turn.awaiting).toBeNull();

    expect(res.state.players[0].graveyard).toHaveLength(1);
    expect(res.state.players[1].graveyard).toHaveLength(2);
  });

  it('Untapped minimum-cost-3 sphere raises spells costing less than three mana (including free casts) and ignores tapped', () => {
    const sphere = parseCard({
      id: 'w21-sphere',
      name: 'Three Sphere',
      kind: 'artifact',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ generic: 3 }),
      colors: [],
      supertypes: [],
      subtypes: [],
      keywords: [],
      abilities: [{ kind: 'staticGameRule', rule: 'trinisphereMinimumCostThree' }],
      costReduction: null,
    }) as ArtifactCard;

    const zeroOrb = parseCard({
      id: 'w21-zero',
      name: 'Zero Orb',
      kind: 'artifact',
      rarity: 'common',
      set: SET,
      manaCost: ZERO_MANA_COST,
      colors: [],
      supertypes: [],
      subtypes: [],
      keywords: [],
      abilities: [],
      costReduction: null,
    }) as ArtifactCard;

    const oneBlackSpell = parseCard({
      id: 'w21-oneblack',
      name: 'One Black Spell',
      kind: 'sorcery',
      rarity: 'common',
      set: SET,
      manaCost: mana({ generic: 1, B: 1 }),
      colors: ['B'],
      supertypes: [],
      subtypes: [],
      keywords: [],
      effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
      costReduction: null,
    }) as SorceryCard;

    const res = scenario({
      seed: 'w21-sphere-test',
      active: 0,
      step: 'precombatMain',
      hands: [[zeroOrb, oneBlackSpell], []],
      battlefield: bf([sphere]),
    });

    expect(selectedCastingManaCost(res.state, 0, zeroOrb, undefined, 'mana')).toEqual(mana({ generic: 3 }));
    expect(selectedCastingManaCost(res.state, 0, oneBlackSpell, undefined, 'mana')).toEqual(
      mana({ generic: 2, B: 1 }),
    );
    expect(selectedCastingManaCost(res.state, 0, oneBlackSpell, undefined, 'withoutMana')).toEqual(
      mana({ generic: 3 }),
    );

    const tappedRes = scenario({
      seed: 'w21-sphere-tapped',
      active: 0,
      step: 'precombatMain',
      hands: [[zeroOrb, oneBlackSpell], []],
      battlefield: [{ card: sphere, controller: 0, tapped: true }],
    });
    expect(selectedCastingManaCost(tappedRes.state, 0, zeroOrb, undefined, 'mana')).toEqual(ZERO_MANA_COST);
    expect(selectedCastingManaCost(tappedRes.state, 0, oneBlackSpell, undefined, 'mana')).toEqual(
      mana({ generic: 1, B: 1 }),
    );
  });
});
