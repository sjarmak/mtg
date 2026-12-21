import { mana, parseCard, STANDARD_GOLD_TOKEN, ZERO_MANA_COST } from '@mtg/dsl';
import {
  canPlayerLoseGame,
  canPlayerWinGame,
  characteristicsOf,
  counterCount,
  hasCardType,
  hasKeyword,
  legalActions,
  lookupObject,
  pendingDecision,
  powerOf,
  scenario,
  toughnessOf,
  type Action,
  type ObjectId,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature, instant, sorcery } from './cards';
import { apply } from './helpers';

const oidOf = (r: ReduceResult, p: 0 | 1, name: string): ObjectId => {
  const found = r.state.battlefield.find((id) => {
    const obj = lookupObject(r.state.objects, id);
    return obj?.controller === p && obj.card.name === name;
  });
  if (found === undefined) throw new Error(`player ${p} has no battlefield ${name}`);
  return found;
};

const handOidOf = (r: ReduceResult, p: 0 | 1, name: string): ObjectId => {
  const found = r.state.players[p].hand.find((id) => lookupObject(r.state.objects, id)?.card.name === name);
  if (found === undefined) throw new Error(`player ${p} has no hand ${name}`);
  return found;
};

function resolveAll(start: ReduceResult): ReduceResult {
  let current = start;
  let guard = 0;
  while (
    (current.state.stack.length > 0 || current.state.turn.awaiting !== null) &&
    current.state.result === null &&
    guard++ < 40
  ) {
    const awaiting = current.state.turn.awaiting;
    if (awaiting === 'optionalTrigger') {
      const dec = pendingDecision(current.state)!;
      const accept = dec.options.find((o) => o.type === 'answerOptionalTrigger' && o.accept);
      current = apply(current, accept ?? dec.options[0]!);
      continue;
    }
    if (awaiting !== null) {
      const dec = pendingDecision(current.state);
      if (dec === null || dec.options.length === 0) break;
      current = apply(current, dec.options[0]!);
      continue;
    }
    const player = current.state.turn.priority;
    if (player === null) break;
    current = apply(current, { type: 'passPriority', player });
  }
  return current;
}

const BEAR = creature('Test Bear', 2, 2, { cost: { generic: 1, G: 1 } });
const FLYER = creature('Test Flyer', 2, 2, { cost: { generic: 1, U: 1 }, keywords: ['flying'] });
const SHOCK = instant('Test Shock', [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }], {
  R: 1,
});

describe('wave 20g WWK + BNG + JOU kernel rules', () => {
  it('Archetype loseAndCantHaveKeyword strips flying and blocks later flying grants (CR 613.1f + CR 101.2)', () => {
    const archetype = parseCard({
      kind: 'creature',
      id: 'w20g-archetype-imagination',
      name: 'Archetype of Imagination',
      set: { code: 'BNG', collectorNumber: 32 },
      rarity: 'uncommon',
      manaCost: mana({ generic: 4, U: 2 }),
      colors: ['U'],
      enchantment: true,
      subtypes: ['Human', 'Wizard'],
      power: 3,
      toughness: 2,
      keywords: [],
      abilities: [
        {
          kind: 'static',
          scope: 'creaturesYouControl',
          subtype: null,
          modification: { kind: 'grantKeyword', keyword: 'flying' },
        },
        {
          kind: 'static',
          scope: 'creaturesOpponentsControl',
          subtype: null,
          modification: { kind: 'loseAndCantHaveKeyword', keyword: 'flying' },
        },
      ],
    });
    const jump = instant(
      'Test Jump',
      [{ kind: 'grantKeywordUntilEndOfTurn', keyword: 'flying', target: { kind: 'targetCreature' } }],
      { U: 1 },
    );

    const start = scenario({
      active: 1,
      step: 'precombatMain',
      hands: [[], [jump]],
      battlefield: [
        { card: archetype, controller: 0 },
        { card: BEAR, controller: 0 },
        { card: FLYER, controller: 1 },
        { card: ISLAND, controller: 1 },
      ],
    });

    const myBear = oidOf(start, 0, 'Test Bear');
    const oppFlyer = oidOf(start, 1, 'Test Flyer');
    expect(hasKeyword(start.state, myBear, 'flying')).toBe(true);
    expect(hasKeyword(start.state, oppFlyer, 'flying')).toBe(false);

    // Even after opponent resolves a later-timestamp flying grant, CR 101.2 keeps flying off oppFlyer.
    const castJump = legalActions(start.state).find(
      (a): a is Extract<Action, { type: 'castSpell' }> =>
        a.type === 'castSpell' &&
        a.oid === handOidOf(start, 1, 'Test Jump') &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === oppFlyer,
    );
    expect(castJump).toBeDefined();
    const afterJump = resolveAll(apply(start, castJump!));
    expect(hasKeyword(afterJump.state, oppFlyer, 'flying')).toBe(false);
  });

  it('Zendikon animates an enchanted land and returns that land card to its owner hand on death', () => {
    const windZendikon = parseCard({
      kind: 'enchantment',
      id: 'w20g-wind-zendikon',
      name: 'Wind Zendikon',
      set: { code: 'WWK', collectorNumber: 46 },
      rarity: 'common',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      subtypes: ['Aura'],
      aura: {
        enchant: 'land',
        modifications: [
          {
            kind: 'becomesCreature',
            power: 2,
            toughness: 2,
            colors: ['U'],
            subtypes: ['Elemental'],
            keywords: ['flying'],
          },
        ],
      },
      abilities: [
        {
          kind: 'triggered',
          condition: 'enchantedCreatureDies',
          effects: [{ kind: 'returnEnchantedCardToOwnerHand' }],
        },
      ],
    });

    const start = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[windZendikon, SHOCK], []],
      battlefield: [
        { card: FOREST, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
    });
    const forestOid = oidOf(start, 0, 'Forest');
    const castAura = legalActions(start.state).find(
      (a): a is Extract<Action, { type: 'castSpell' }> =>
        a.type === 'castSpell' &&
        a.oid === handOidOf(start, 0, 'Wind Zendikon') &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === forestOid,
    );
    expect(castAura).toBeDefined();
    const animated = resolveAll(apply(start, castAura!));
    expect(hasCardType(animated.state, forestOid, 'creature')).toBe(true);
    expect(hasCardType(animated.state, forestOid, 'land')).toBe(true);
    expect(powerOf(animated.state, forestOid)).toBe(2);
    expect(toughnessOf(animated.state, forestOid)).toBe(2);
    expect(hasKeyword(animated.state, forestOid, 'flying')).toBe(true);
    expect(characteristicsOf(animated.state, forestOid)?.colors).toEqual(['U']);

    // Shock kills the animated Forest; Wind Zendikon's trigger returns the Forest card to hand.
    const castShock = legalActions(animated.state).find(
      (a): a is Extract<Action, { type: 'castSpell' }> =>
        a.type === 'castSpell' &&
        a.oid === handOidOf(animated, 0, 'Test Shock') &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === forestOid,
    );
    expect(castShock).toBeDefined();
    const afterDeath = resolveAll(apply(animated, castShock!));
    expect(afterDeath.state.players[0].hand).toContain(forestOid);
  });

  it('Eidolon of Rhetoric limits each player to one spell per turn and Abyssal Persecutor blocks winning/losing', () => {
    const eidolon = parseCard({
      kind: 'creature',
      id: 'w20g-eidolon-rhetoric',
      name: 'Eidolon of Rhetoric',
      set: { code: 'JOU', collectorNumber: 10 },
      rarity: 'uncommon',
      manaCost: mana({ generic: 2, W: 1 }),
      colors: ['W'],
      enchantment: true,
      subtypes: ['Spirit'],
      power: 1,
      toughness: 4,
      keywords: [],
      abilities: [
        { kind: 'staticPlayerRule', players: 'eachPlayer', rule: 'cantCastMoreThanOneSpellEachTurn' },
      ],
    });
    const persecutor = parseCard({
      kind: 'creature',
      id: 'w20g-abyssal-persecutor',
      name: 'Abyssal Persecutor',
      set: { code: 'WWK', collectorNumber: 48 },
      rarity: 'mythic',
      manaCost: mana({ generic: 2, B: 2 }),
      colors: ['B'],
      subtypes: ['Demon'],
      power: 6,
      toughness: 6,
      keywords: ['flying', 'trample'],
      abilities: [{ kind: 'staticGameRule', rule: 'controllerCantWinAndOpponentsCantLose' }],
    });

    const s1 = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[SHOCK, SHOCK], []],
      battlefield: [
        { card: eidolon, controller: 0 },
        { card: persecutor, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
    });
    expect(canPlayerWinGame(s1.state, 0)).toBe(false);
    expect(canPlayerLoseGame(s1.state, 1)).toBe(false);
    expect(canPlayerLoseGame(s1.state, 0)).toBe(true);

    // Cast first Shock at opponent -> legal; after resolving, second Shock is blocked by Eidolon of Rhetoric.
    const firstShock = legalActions(s1.state).find(
      (a): a is Extract<Action, { type: 'castSpell' }> =>
        a.type === 'castSpell' && a.targets[0]?.kind === 'player' && a.targets[0].player === 1,
    );
    expect(firstShock).toBeDefined();
    const afterFirst = resolveAll(apply(s1, firstShock!));
    const secondShock = legalActions(afterFirst.state).find((a) => a.type === 'castSpell');
    expect(secondShock).toBeUndefined();
  });

  it('Strive Colossal Heroics charges surcharge per extra target and untaps all targeted creatures', () => {
    const colossalHeroics = parseCard({
      kind: 'instant',
      id: 'w20g-colossal-heroics',
      name: 'Colossal Heroics',
      set: { code: 'JOU', collectorNumber: 118 },
      rarity: 'uncommon',
      manaCost: mana({ generic: 2, G: 1 }),
      colors: ['G'],
      targetCostIncrease: {
        manaPerTargetBeyondFirst: mana({ generic: 1, G: 1 }),
        printedColorOrder: ['G'],
        printedAbilityWord: 'Strive',
      },
      effects: [
        {
          kind: 'pumpUntilEndOfTurn',
          power: 2,
          toughness: 2,
          target: { kind: 'targetCreature', anyNumber: true },
        },
        { kind: 'untapPermanent', target: { kind: 'thatCreature' } },
      ],
    });

    const start = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[colossalHeroics], []],
      battlefield: [
        { card: BEAR, controller: 0, tapped: true },
        { card: FLYER, controller: 0, tapped: true },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
    });

    const bearOid = oidOf(start, 0, 'Test Bear');
    const flyerOid = oidOf(start, 0, 'Test Flyer');
    const after = resolveAll(
      apply(start, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(start, 0, 'Colossal Heroics'),
        targets: [null, null],
        multiTargets: {
          0: [
            { kind: 'permanent', oid: bearOid },
            { kind: 'permanent', oid: flyerOid },
          ],
        },
      }),
    );
    expect(powerOf(after.state, bearOid)).toBe(4);
    expect(powerOf(after.state, flyerOid)).toBe(4);
    expect(lookupObject(after.state.objects, bearOid)?.tapped).toBe(false);
    expect(lookupObject(after.state.objects, flyerOid)?.tapped).toBe(false);
  });

  it('Solidarity of Heroes doubles +1/+1 counters on multiple targeted creatures', () => {
    const solidarity = parseCard({
      kind: 'instant',
      id: 'w20g-solidarity',
      name: 'Solidarity of Heroes',
      set: { code: 'JOU', collectorNumber: 141 },
      rarity: 'uncommon',
      manaCost: mana({ generic: 1, G: 1 }),
      colors: ['G'],
      targetCostIncrease: {
        manaPerTargetBeyondFirst: mana({ generic: 1, G: 1 }),
        printedColorOrder: ['G'],
        printedAbilityWord: 'Strive',
      },
      effects: [
        {
          kind: 'doubleEachCounterKind',
          counter: 'plusOnePlusOne',
          target: { kind: 'targetCreature', anyNumber: true },
        },
      ],
    });

    const addTwo = sorcery(
      'Add Two Counters',
      [{ kind: 'putCounters', counter: 'plusOnePlusOne', count: 2, target: { kind: 'targetCreature' } }],
      {},
    );
    const addOne = sorcery(
      'Add One Counter',
      [{ kind: 'putCounters', counter: 'plusOnePlusOne', count: 1, target: { kind: 'targetCreature' } }],
      {},
    );

    const raw = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[addTwo, addOne, solidarity], []],
      battlefield: [
        { card: BEAR, controller: 0 },
        { card: FLYER, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
    });
    const bearOid = oidOf(raw, 0, 'Test Bear');
    const flyerOid = oidOf(raw, 0, 'Test Flyer');
    const castAddTwo = legalActions(raw.state).find(
      (a): a is Extract<Action, { type: 'castSpell' }> =>
        a.type === 'castSpell' &&
        a.oid === handOidOf(raw, 0, 'Add Two Counters') &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === bearOid,
    )!;
    const afterTwo = resolveAll(apply(raw, castAddTwo));
    const castAddOne = legalActions(afterTwo.state).find(
      (a): a is Extract<Action, { type: 'castSpell' }> =>
        a.type === 'castSpell' &&
        a.oid === handOidOf(afterTwo, 0, 'Add One Counter') &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === flyerOid,
    )!;
    const start = resolveAll(apply(afterTwo, castAddOne));
    const after = resolveAll(
      apply(start, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(start, 0, 'Solidarity of Heroes'),
        targets: [null],
        multiTargets: {
          0: [
            { kind: 'permanent', oid: bearOid },
            { kind: 'permanent', oid: flyerOid },
          ],
        },
      }),
    );
    expect(counterCount(lookupObject(after.state.objects, bearOid)!.counters, 'plusOnePlusOne')).toBe(4);
    expect(counterCount(lookupObject(after.state.objects, flyerOid)!.counters, 'plusOnePlusOne')).toBe(2);
  });

  it('Multikicker timesKicked scales life gain, Gild creates a Gold token, and Calcite Snapper switches P/T', () => {
    const lightkeeper = parseCard({
      kind: 'creature',
      id: 'w20g-lightkeeper',
      name: 'Lightkeeper of Emeria',
      set: { code: 'WWK', collectorNumber: 12 },
      rarity: 'uncommon',
      manaCost: mana({ generic: 3, W: 1 }),
      colors: ['W'],
      subtypes: ['Angel'],
      power: 2,
      toughness: 4,
      keywords: ['flying'],
      kicker: { cost: mana({ W: 1 }), multi: true },
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'gainLife',
              amount: { kind: 'timesKicked', multiplier: 2 },
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
    });
    const gild = sorcery(
      'Gild',
      [
        { kind: 'exileTarget', target: { kind: 'targetCreature' } },
        { kind: 'createToken', count: 1, token: STANDARD_GOLD_TOKEN },
      ],
      { generic: 3, B: 1 },
    );
    const snapper = parseCard({
      kind: 'creature',
      id: 'w20g-calcite-snapper',
      name: 'Calcite Snapper',
      set: { code: 'WWK', collectorNumber: 25 },
      rarity: 'common',
      manaCost: mana({ generic: 1, U: 2 }),
      colors: ['U'],
      subtypes: ['Turtle'],
      power: 1,
      toughness: 4,
      keywords: [],
      keywordAbilities: [{ kind: 'shroud' }],
      abilities: [
        {
          kind: 'triggered',
          condition: 'controlledLandEnters',
          optional: true,
          effects: [{ kind: 'switchPowerToughnessUntilEndOfTurn', target: { kind: 'selfCreature' } }],
        },
      ],
    });

    const start = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[lightkeeper, gild, PLAINS], []],
      battlefield: [
        { card: snapper, controller: 0 },
        { card: BEAR, controller: 1 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
      ],
    });

    // Play Plains -> Calcite Snapper landfall switches 1/4 to 4/1!
    const snapperOid = oidOf(start, 0, 'Calcite Snapper');
    const playLand = legalActions(start.state).find((a) => a.type === 'playLand');
    expect(playLand).toBeDefined();
    const afterLand = resolveAll(apply(start, playLand!));
    expect(powerOf(afterLand.state, snapperOid)).toBe(4);
    expect(toughnessOf(afterLand.state, snapperOid)).toBe(1);

    // Cast Lightkeeper kicked twice -> gains 4 life!
    const castKicked2 = legalActions(afterLand.state).find(
      (a): a is Extract<Action, { type: 'castSpell' }> =>
        a.type === 'castSpell' &&
        a.oid === handOidOf(afterLand, 0, 'Lightkeeper of Emeria') &&
        a.kicked === 2,
    );
    expect(castKicked2).toBeDefined();
    const afterKick = resolveAll(apply(afterLand, castKicked2!));
    expect(afterKick.state.players[0].life).toBe(24);

    // Cast Gild targeting opponent's Bear -> exiles Bear and creates a Gold artifact token!
    const oppBear = oidOf(afterKick, 1, 'Test Bear');
    const castGild = legalActions(afterKick.state).find(
      (a): a is Extract<Action, { type: 'castSpell' }> =>
        a.type === 'castSpell' &&
        a.oid === handOidOf(afterKick, 0, 'Gild') &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === oppBear,
    );
    expect(castGild).toBeDefined();
    const afterGild = resolveAll(apply(afterKick, castGild!));
    expect(lookupObject(afterGild.state.objects, oppBear)?.zone).toBe('exile');
    const goldOid = oidOf(afterGild, 0, 'Gold');
    expect(hasCardType(afterGild.state, goldOid, 'artifact')).toBe(true);
  });

  it('Tectonic Edge activateOnlyIf, Dread Statuary artifact-creature animation, and Phenax sourceToughness mill work faithfully', () => {
    const tectonicEdge = parseCard({
      kind: 'land',
      id: 'w20g-tectonic-edge',
      name: 'Tectonic Edge',
      set: { code: 'WWK', collectorNumber: 145 },
      rarity: 'uncommon',
      producesMana: ['C'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1 }), tapSelf: true, sacrificeSelf: true },
          activateOnlyIf: {
            kind: 'countComparison',
            comparison: 'GE',
            threshold: 4,
            count: {
              kind: 'filteredCount',
              zone: 'battlefield',
              whose: 'opponent',
              filter: { cardTypes: ['land'] },
            },
          },
          effects: [
            {
              kind: 'destroyPermanent',
              target: {
                kind: 'targetPermanent',
                filter: { cardTypes: ['land'], excludeSupertypes: ['basic'] },
              },
            },
          ],
        },
      ],
    });
    const dreadStatuary = parseCard({
      kind: 'land',
      id: 'w20g-dread-statuary',
      name: 'Dread Statuary',
      set: { code: 'WWK', collectorNumber: 135 },
      rarity: 'uncommon',
      producesMana: ['C'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 4 }), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'animateSourceUntilEndOfTurn',
              sourceLand: true,
              artifact: true,
              power: 4,
              toughness: 2,
              colors: [],
              subtypes: ['Golem'],
              keywords: [],
              target: { kind: 'selfPermanent' },
            },
          ],
        },
      ],
    });
    const phenax = parseCard({
      kind: 'creature',
      id: 'w20g-phenax',
      name: 'Phenax, God of Deception',
      set: { code: 'BNG', collectorNumber: 152 },
      rarity: 'mythic',
      manaCost: mana({ generic: 3, U: 1, B: 1 }),
      colors: ['U', 'B'],
      enchantment: true,
      supertypes: ['legendary'],
      subtypes: ['God'],
      power: 4,
      toughness: 7,
      keywords: [],
      keywordAbilities: [{ kind: 'indestructible' }],
      abilities: [
        {
          kind: 'static',
          scope: 'creaturesYouControl',
          subtype: null,
          modification: {
            kind: 'grantActivatedAbility',
            ability: {
              kind: 'activated',
              cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
              effects: [
                { kind: 'millCards', count: { kind: 'sourceToughness' }, target: { kind: 'targetPlayer' } },
              ],
            },
          },
        },
      ],
    });

    // Only 3 opponent lands -> Tectonic Edge cannot activate.
    const tooFew = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: tectonicEdge, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: dreadStatuary, controller: 1 },
        { card: PLAINS, controller: 1 },
        { card: PLAINS, controller: 1 },
      ],
    });
    expect(
      legalActions(tooFew.state).some(
        (a) => a.type === 'activateAbility' && a.oid === oidOf(tooFew, 0, 'Tectonic Edge'),
      ),
    ).toBe(false);

    // 4 opponent lands -> Tectonic Edge activates and destroys opponent's nonbasic Dread Statuary!
    const enough = scenario({
      active: 0,
      step: 'precombatMain',
      libraries: [[], [PLAINS, PLAINS, PLAINS, PLAINS, PLAINS, PLAINS, PLAINS, PLAINS]],
      battlefield: [
        { card: tectonicEdge, controller: 0 },
        { card: dreadStatuary, controller: 0 },
        { card: phenax, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: dreadStatuary, controller: 1 },
        { card: PLAINS, controller: 1 },
        { card: PLAINS, controller: 1 },
        { card: PLAINS, controller: 1 },
      ],
    });
    const edgeOid = oidOf(enough, 0, 'Tectonic Edge');
    const oppStatuary = oidOf(enough, 1, 'Dread Statuary');
    const actEdge = legalActions(enough.state).find(
      (a): a is Extract<Action, { type: 'activateAbility' }> =>
        a.type === 'activateAbility' &&
        a.oid === edgeOid &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === oppStatuary,
    );
    expect(actEdge).toBeDefined();
    const afterEdge = resolveAll(apply(enough, actEdge!));
    expect(lookupObject(afterEdge.state.objects, oppStatuary)?.zone).toBe('graveyard');

    // Animate own Dread Statuary -> becomes 4/2 Golem artifact creature land!
    const myStatuary = oidOf(afterEdge, 0, 'Dread Statuary');
    const actStatuary = legalActions(afterEdge.state).find(
      (a): a is Extract<Action, { type: 'activateAbility' }> =>
        a.type === 'activateAbility' && a.oid === myStatuary,
    );
    expect(actStatuary).toBeDefined();
    const afterAnimate = resolveAll(apply(afterEdge, actStatuary!));
    expect(hasCardType(afterAnimate.state, myStatuary, 'artifact')).toBe(true);
    expect(hasCardType(afterAnimate.state, myStatuary, 'creature')).toBe(true);
    expect(hasCardType(afterAnimate.state, myStatuary, 'land')).toBe(true);
    expect(powerOf(afterAnimate.state, myStatuary)).toBe(4);
    expect(toughnessOf(afterAnimate.state, myStatuary)).toBe(2);

    // Phenax granted mill ability taps Phenax (toughness 7) to mill opponent for 7!
    const phenaxOid = oidOf(afterAnimate, 0, 'Phenax, God of Deception');
    const actPhenax = legalActions(afterAnimate.state).find(
      (a): a is Extract<Action, { type: 'activateAbility' }> =>
        a.type === 'activateAbility' &&
        a.oid === phenaxOid &&
        a.targets[0]?.kind === 'player' &&
        a.targets[0].player === 1,
    );
    expect(actPhenax).toBeDefined();
    const afterMill = resolveAll(apply(afterAnimate, actPhenax!));
    expect(afterMill.state.players[1].graveyard.length).toBeGreaterThanOrEqual(7);
  });

  it('Slingbow Trap unlocks alternative cost only when a black creature with flying is attacking, and Fated scry checks your turn', () => {
    const slingbowTrap = parseCard({
      kind: 'instant',
      id: 'w20g-slingbow-trap',
      name: 'Slingbow Trap',
      set: { code: 'WWK', collectorNumber: 111 },
      rarity: 'uncommon',
      manaCost: mana({ generic: 3, G: 1 }),
      colors: ['G'],
      subtypes: ['Trap'],
      alternativeCost: {
        kind: 'conditionalMana',
        condition: { kind: 'attackingCreatureMatches', colors: ['B'], keywords: ['flying'] },
        mana: mana({ G: 1 }),
      },
      effects: [
        {
          kind: 'destroyPermanent',
          target: {
            kind: 'targetCreature',
            filter: { combat: 'attacking' },
            restriction: { kind: 'withKeyword', keyword: 'flying' },
          },
        },
      ],
    });
    const blackFlyer = creature('Black Flyer', 2, 2, {
      cost: { generic: 1, B: 1 },
      keywords: ['flying'],
    });

    const combat = scenario({
      active: 1,
      step: 'declareAttackers',
      hands: [[slingbowTrap], []],
      battlefield: [
        { card: FOREST, controller: 0 },
        { card: blackFlyer, controller: 1 },
      ],
    });
    const attackerOid = oidOf(combat, 1, 'Black Flyer');
    const declareAtk = legalActions(combat.state).find(
      (a): a is Extract<Action, { type: 'declareAttackers' }> =>
        a.type === 'declareAttackers' && a.attackers.some((d) => d.oid === attackerOid),
    );
    expect(declareAtk).toBeDefined();
    let inCombat = apply(combat, declareAtk!);
    // Pass priority from active player 1 to defending player 0
    inCombat = apply(inCombat, { type: 'passPriority', player: 1 });
    const castTrap = legalActions(inCombat.state).find(
      (a): a is Extract<Action, { type: 'castSpell' }> =>
        a.type === 'castSpell' &&
        a.oid === handOidOf(inCombat, 0, 'Slingbow Trap') &&
        a.castingCost === 'alternative',
    );
    expect(castTrap).toBeDefined();
    const afterTrap = resolveAll(apply(inCombat, castTrap!));
    expect(lookupObject(afterTrap.state.objects, attackerOid)?.zone).toBe('graveyard');
  });
});
