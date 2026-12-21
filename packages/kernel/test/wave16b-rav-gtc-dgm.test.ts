import { mana, parseCard, type Card, type CardInput, type CounterKind } from '@mtg/dsl';
import {
  counterCount,
  hasKeyword,
  hasKeywordAbility,
  legalActions,
  lookupObject,
  pendingDecision,
  powerOf,
  scenario,
  toughnessOf,
  validateAction,
  type GameState,
  type ManaColor,
  type ObjectId,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import {
  artifact,
  creature,
  enchantment,
  FOREST,
  instant,
  ISLAND,
  lands,
  MOUNTAIN,
  PLAINS,
  sorcery,
  SWAMP,
} from './cards';
import { apply, damageOn, handOidOf, inGraveyard, oidOf, oidsOf, playCombat } from './helpers';

function counterOn(state: GameState, oid: ObjectId, kind: CounterKind): number {
  return counterCount(lookupObject(state.objects, oid)!.counters, kind);
}

function passUntilPriority(start: ReduceResult): ReduceResult {
  let current = start;
  let guard = 0;
  while (current.state.stack.length > 0 && current.state.result === null && guard++ < 40) {
    const dec = pendingDecision(current.state);
    if (dec === null || dec.kind !== 'priority') break;
    current = apply(current, { type: 'passPriority', player: dec.player });
  }
  return current;
}

function resolveAll(start: ReduceResult): ReduceResult {
  let current = start;
  let guard = 0;
  while (
    (current.state.stack.length > 0 || current.state.turn.awaiting !== null) &&
    current.state.result === null &&
    guard++ < 40
  ) {
    const dec = pendingDecision(current.state);
    if (dec === null) break;
    if (dec.kind === 'priority') {
      current = apply(current, { type: 'passPriority', player: dec.player });
      continue;
    }
    if (dec.kind === 'optionalTrigger') {
      current = apply(
        current,
        dec.options.find((o) => o.type === 'answerOptionalTrigger' && o.accept)!,
      );
      continue;
    }
    if (dec.kind === 'may') {
      current = apply(
        current,
        dec.options.find((o) => o.type === 'answerMay' && o.accept)!,
      );
      continue;
    }
    break;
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

function golgariGraveTroll(): Card {
  return parseCard({
    id: 'rav-167-golgari-grave-troll',
    name: 'Golgari Grave-Troll',
    rarity: 'rare',
    set: { code: 'RAV', collectorNumber: 167 },
    colors: ['G'],
    kind: 'creature',
    subtypes: ['Troll', 'Skeleton'],
    manaCost: mana({ generic: 4, G: 1 }),
    power: 0,
    toughness: 0,
    printedEntryReference: 'thisCreature',
    entryReplacement: {
      kind: 'entersWithCounters',
      counter: 'plusOnePlusOne',
      count: { kind: 'countZoneCards', zone: 'graveyard', whose: 'you', cardTypes: ['creature'] },
    },
    abilities: [
      {
        kind: 'activated',
        cost: {
          mana: mana({ generic: 1 }),
          tapSelf: false,
          sacrificeSelf: false,
          removeCounter: { counter: 'plusOnePlusOne', count: 1 },
        },
        effects: [],
        regenerateSelf: true,
        printedSourceReference: 'thisCreature',
        printedRegenerationReference: 'thisCreature',
      },
    ],
    keywordAbilities: [{ kind: 'dredge', count: 6, printedReminder: true, printedLast: true }],
  } as unknown as CardInput);
}

function pitFight(): Card {
  return parseCard({
    id: 'gtc-223-pit-fight',
    name: 'Pit Fight',
    rarity: 'common',
    set: { code: 'GTC', collectorNumber: 223 },
    colors: ['R', 'G'],
    kind: 'instant',
    manaCost: { generic: 1, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false, hybrid: { 'R/G': 1 } },
    effects: [
      {
        kind: 'fight',
        fighter: { kind: 'targetCreatureYouControl' },
        target: { kind: 'targetCreature', distinct: true },
      },
    ],
  } as unknown as CardInput);
}

function borosCharm(): Card {
  return parseCard({
    id: 'gtc-148-boros-charm',
    name: 'Boros Charm',
    rarity: 'uncommon',
    set: { code: 'GTC', collectorNumber: 148 },
    colors: ['W', 'R'],
    kind: 'instant',
    manaCost: mana({ R: 1, W: 1 }),
    effects: [],
    modes: [
      { effects: [{ kind: 'dealDamage', amount: 4, target: { kind: 'targetPlayerOrPlaneswalker' } }] },
      {
        effects: [
          {
            kind: 'grantKeywordUntilEndOfTurn',
            keyword: 'indestructible',
            scope: 'permanentsYouControl',
            target: { kind: 'noTarget' },
          },
        ],
      },
      {
        effects: [
          {
            kind: 'grantKeywordUntilEndOfTurn',
            keyword: 'doubleStrike',
            target: { kind: 'targetCreature' },
          },
        ],
      },
    ],
  } as unknown as CardInput);
}

function frontlineMedic(): Card {
  return parseCard({
    id: 'gtc-012-frontline-medic',
    name: 'Frontline Medic',
    rarity: 'rare',
    set: { code: 'GTC', collectorNumber: 12 },
    colors: ['W'],
    kind: 'creature',
    subtypes: ['Human', 'Cleric'],
    manaCost: mana({ generic: 2, W: 1 }),
    power: 3,
    toughness: 3,
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfAndTwoOthersAttack',
        printedSourceReference: 'thisCreature',
        effects: [
          {
            kind: 'grantKeywordUntilEndOfTurn',
            keyword: 'indestructible',
            scope: 'permanentsYouControl',
            scopeFilter: { cardTypes: ['creature'] },
            target: { kind: 'noTarget' },
          },
        ],
      },
      {
        kind: 'activated',
        cost: { mana: mana({}), tapSelf: false, sacrificeSelf: true },
        printedSourceReference: 'thisCreature',
        effects: [
          {
            kind: 'counterSpell',
            spellFilter: { hasXInManaCost: true },
          },
        ],
        counterTargetSpellUnless: { cost: mana({ generic: 3 }) },
      },
    ],
  } as unknown as CardInput);
}

function blazeCommando(): Card {
  return parseCard({
    id: 'dgm-056-blaze-commando',
    name: 'Blaze Commando',
    rarity: 'uncommon',
    set: { code: 'DGM', collectorNumber: 56 },
    colors: ['W', 'R'],
    kind: 'creature',
    subtypes: ['Minotaur', 'Soldier'],
    manaCost: mana({ generic: 3, R: 1, W: 1 }),
    power: 5,
    toughness: 3,
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: {
          kind: 'damageDealt',
          source: { controller: 'you', spellTypes: ['instant', 'sorcery'] },
        },
        effects: [
          {
            kind: 'createToken',
            count: 2,
            token: {
              name: 'Soldier',
              power: 1,
              toughness: 1,
              colors: ['R', 'W'],
              subtypes: ['Soldier'],
              keywords: ['haste'],
            },
          },
        ],
      },
    ],
  } as unknown as CardInput);
}

describe('wave 16b RAV/GTC/DGM unlockers', () => {
  describe('Golgari Grave-Troll', () => {
    it('enters with +1/+1 counters matching only creature cards in your graveyard and dies as 0/0 with none', () => {
      const trollA = golgariGraveTroll();
      const trollB = golgariGraveTroll();
      const emptyStart = scenario({
        battlefield: [...lands(FOREST, 5).map((card) => ({ card, controller: 0 as const }))],
        hands: [[trollA], []],
        graveyards: [
          [FOREST, instant('Opt', [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }])],
          [creature('Enemy Bear', 2, 2), creature('Enemy Lion', 2, 1)],
        ],
      });
      const castEmpty = apply(emptyStart, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(emptyStart.state, 0, 'Golgari Grave-Troll'),
        targets: [],
      });
      const resolvedEmpty = resolveAll(castEmpty);
      expect(oidsOf(resolvedEmpty.state, 'Golgari Grave-Troll')).toHaveLength(0);
      expect(
        resolvedEmpty.state.players[0].graveyard.some(
          (oid) => lookupObject(resolvedEmpty.state.objects, oid)?.card.name === 'Golgari Grave-Troll',
        ),
      ).toBe(true);

      const seededStart = scenario({
        battlefield: [...lands(FOREST, 5).map((card) => ({ card, controller: 0 as const }))],
        hands: [[trollB], []],
        graveyards: [
          [creature('Dead Elf', 1, 1), creature('Dead Spider', 1, 2), creature('Dead Wurm', 4, 4), FOREST],
          [creature('Opponent Grizzly', 2, 2)],
        ],
      });
      const castSeeded = apply(seededStart, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(seededStart.state, 0, 'Golgari Grave-Troll'),
        targets: [],
      });
      const resolvedSeeded = resolveAll(castSeeded);
      const trollOid = oidOf(resolvedSeeded.state, 'Golgari Grave-Troll');
      expect(counterOn(resolvedSeeded.state, trollOid, 'plusOnePlusOne')).toBe(3);
      expect(powerOf(resolvedSeeded.state, trollOid)).toBe(3);
      expect(toughnessOf(resolvedSeeded.state, trollOid)).toBe(3);
    });

    it('counts itself in your graveyard when reanimated (CR 614.1c), regenerates by removing a counter, and dredges 6', () => {
      const troll = golgariGraveTroll();
      const reanimate = sorcery(
        'Test Reanimate',
        [
          {
            kind: 'returnFromGraveyard',
            target: { kind: 'targetCardInYourGraveyard', filter: { cardTypes: ['creature'] } },
          },
        ],
        { B: 1 },
      );
      const murder = instant(
        'Test Doom',
        [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
        { B: 1 },
      );

      let result = scenario({
        battlefield: [
          { card: SWAMP, controller: 0 },
          { card: FOREST, controller: 0 },
          { card: SWAMP, controller: 1 },
        ],
        hands: [[reanimate], [murder]],
        graveyards: [[troll, creature('Crypt Creeper', 2, 1)], []],
        libraries: [[FOREST, FOREST, FOREST, FOREST, FOREST, FOREST, FOREST], [PLAINS]],
      });

      const trollGyOid = result.state.players[0].graveyard[0]!;
      result = apply(result, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(result.state, 0, 'Test Reanimate'),
        targets: [{ kind: 'card', oid: trollGyOid }],
      });
      result = resolveAll(result);

      const trollOid = oidOf(result.state, 'Golgari Grave-Troll');
      // Troll + Crypt Creeper were both creature cards in your graveyard when Troll entered.
      expect(counterOn(result.state, trollOid, 'plusOnePlusOne')).toBe(2);
      expect(powerOf(result.state, trollOid)).toBe(2);
      expect(toughnessOf(result.state, trollOid)).toBe(2);

      // Opponent casts destroy targeting Grave-Troll; controller activates regeneration removing a +1/+1 counter.
      result = apply(result, { type: 'passPriority', player: 0 });
      result = apply(result, {
        type: 'castSpell',
        player: 1,
        oid: handOidOf(result.state, 1, 'Test Doom'),
        targets: [{ kind: 'permanent', oid: trollOid }],
      });
      result = apply(result, { type: 'passPriority', player: 1 });
      result = tapLand(result, 0, FOREST.name, 'G');
      result = apply(result, {
        type: 'activateAbility',
        player: 0,
        oid: trollOid,
        abilityIndex: 0,
        sacrifices: [],
        targets: [],
      });
      result = resolveAll(result);

      expect(inGraveyard(result.state, trollOid)).toBe(false);
      expect(counterOn(result.state, trollOid, 'plusOnePlusOne')).toBe(1);
      expect(powerOf(result.state, trollOid)).toBe(1);

      // Put Grave-Troll in graveyard and draw via Dredge 6 on draw step.
      const trollForDredge = golgariGraveTroll();
      let dredgeState = scenario({
        active: 0,
        turn: 1,
        step: 'upkeep',
        battlefield: [{ card: FOREST, controller: 0 }],
        hands: [[], []],
        graveyards: [[trollForDredge], []],
        libraries: [
          [
            creature('Milled 1', 1, 1),
            creature('Milled 2', 1, 1),
            creature('Milled 3', 1, 1),
            creature('Milled 4', 1, 1),
            creature('Milled 5', 1, 1),
            creature('Milled 6', 1, 1),
            FOREST,
          ],
          [PLAINS, PLAINS],
        ],
      });
      while (pendingDecision(dredgeState.state)?.kind === 'priority') {
        const prio = pendingDecision(dredgeState.state);
        if (prio?.kind !== 'priority') break;
        dredgeState = apply(dredgeState, { type: 'passPriority', player: prio.player });
      }
      const dec = pendingDecision(dredgeState.state);
      if (dec?.kind !== 'dredge') throw new Error(`expected dredge decision, got ${dec?.kind}`);
      const dredgeAction = dec.options.find((opt) => opt.type === 'chooseDredge' && opt.oid !== null);
      if (dredgeAction === undefined) throw new Error('expected Grave-Troll dredge option');
      dredgeState = apply(dredgeState, dredgeAction);
      expect(
        dredgeState.state.players[0].hand.some(
          (oid) => lookupObject(dredgeState.state.objects, oid)?.card.name === 'Golgari Grave-Troll',
        ),
      ).toBe(true);
      expect(dredgeState.state.players[0].graveyard).toHaveLength(6);
      expect(dredgeState.state.players[0].library).toHaveLength(1);
    });
  });

  describe('Pit Fight', () => {
    it('lets your creature fight an enemy or another creature you control, forbids self-fight, and aborts under CR 701.12c', () => {
      const pf1 = pitFight();
      const pf2 = pitFight();
      const start = scenario({
        battlefield: [
          ...lands(MOUNTAIN, 2).map((card) => ({ card, controller: 0 as const })),
          ...lands(FOREST, 2).map((card) => ({ card, controller: 0 as const })),
          { card: creature('Gruul Crusher', 4, 4), controller: 0 },
          { card: creature('Friendly Bear', 2, 5), controller: 0 },
          { card: creature('Enemy Watcher', 3, 5), controller: 1 },
        ],
        hands: [[pf1, pf2], []],
      });

      const pf1Oid = handOidOf(start.state, 0, 'Pit Fight');
      const crusher = oidOf(start.state, 'Gruul Crusher');
      const bear = oidOf(start.state, 'Friendly Bear');
      const watcher = oidOf(start.state, 'Enemy Watcher');

      // Cannot fight the same creature twice.
      const selfFightViolations = validateAction(start.state, {
        type: 'castSpell',
        player: 0,
        oid: pf1Oid,
        targets: [null],
        multiTargets: {
          0: [
            { kind: 'permanent', oid: crusher },
            { kind: 'permanent', oid: crusher },
          ],
        },
      });
      expect(selfFightViolations).not.toBeNull();

      // Staged plural-target selection offers controlled creatures first, then all OTHER creatures on slot 2.
      const begun = apply(start, {
        type: 'beginCastSpell',
        player: 0,
        oid: pf1Oid,
        targets: [null],
      });
      const slot1Dec = pendingDecision(begun.state);
      expect(slot1Dec?.kind).toBe('pluralTargets');
      const slot1Names =
        slot1Dec?.kind === 'pluralTargets'
          ? slot1Dec.options.flatMap((o) =>
              o.type === 'choosePluralTarget' && o.target?.kind === 'permanent'
                ? [lookupObject(begun.state.objects, o.target.oid)?.card.name]
                : [],
            )
          : [];
      expect(slot1Names.sort()).toEqual(['Friendly Bear', 'Gruul Crusher']);

      const choseCrusher = apply(begun, {
        type: 'choosePluralTarget',
        player: 0,
        oid: pf1Oid,
        target: { kind: 'permanent', oid: crusher },
      });
      const slot2Dec = pendingDecision(choseCrusher.state);
      const slot2Names =
        slot2Dec?.kind === 'pluralTargets'
          ? slot2Dec.options.flatMap((o) =>
              o.type === 'choosePluralTarget' && o.target?.kind === 'permanent'
                ? [lookupObject(choseCrusher.state.objects, o.target.oid)?.card.name]
                : [],
            )
          : [];
      expect(slot2Names.sort()).toEqual(['Enemy Watcher', 'Friendly Bear']);

      // Legal direct cast actions also never pair [x, x].
      const fightCasts = legalActions(start.state).filter(
        (action) => action.type === 'castSpell' && action.oid === pf1Oid,
      );
      for (const action of fightCasts) {
        if (action.type !== 'castSpell') continue;
        const pair = action.multiTargets?.[0] ?? [];
        expect(pair).toHaveLength(2);
        expect(pair[0]).not.toEqual(pair[1]);
      }

      // Fight an opponent's creature.
      let result = apply(start, {
        type: 'castSpell',
        player: 0,
        oid: pf1Oid,
        targets: [null],
        multiTargets: {
          0: [
            { kind: 'permanent', oid: crusher },
            { kind: 'permanent', oid: watcher },
          ],
        },
      });
      result = resolveAll(result);
      expect(damageOn(result.state, crusher)).toBe(3);
      expect(damageOn(result.state, watcher)).toBe(4);

      // Fight another creature you control!
      const pf2Oid = handOidOf(result.state, 0, 'Pit Fight');
      result = apply(result, {
        type: 'castSpell',
        player: 0,
        oid: pf2Oid,
        targets: [null],
        multiTargets: {
          0: [
            { kind: 'permanent', oid: bear },
            { kind: 'permanent', oid: crusher },
          ],
        },
      });
      result = resolveAll(result);
      expect(damageOn(result.state, bear)).toBe(4);
      expect(inGraveyard(result.state, bear)).toBe(false);
      // Crusher already had 3 damage; +2 from Bear = 5 lethal on 4/4!
      expect(inGraveyard(result.state, crusher)).toBe(true);
    });

    it('neither creature deals damage if one target leaves before Pit Fight resolves (CR 701.12c)', () => {
      const pf = pitFight();
      const unsummon = instant(
        'Test Unsummon',
        [{ kind: 'returnToHand', target: { kind: 'targetCreature' } }],
        { U: 1 },
      );
      let result = scenario({
        battlefield: [
          { card: MOUNTAIN, controller: 0 },
          { card: FOREST, controller: 0 },
          { card: ISLAND, controller: 1 },
          { card: creature('Ally Lion', 3, 3), controller: 0 },
          { card: creature('Enemy Ogre', 2, 4), controller: 1 },
        ],
        hands: [[pf], [unsummon]],
      });
      const ally = oidOf(result.state, 'Ally Lion');
      const enemy = oidOf(result.state, 'Enemy Ogre');
      result = apply(result, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(result.state, 0, 'Pit Fight'),
        targets: [null],
        multiTargets: {
          0: [
            { kind: 'permanent', oid: ally },
            { kind: 'permanent', oid: enemy },
          ],
        },
      });
      result = apply(result, { type: 'passPriority', player: 0 });
      result = apply(result, {
        type: 'castSpell',
        player: 1,
        oid: handOidOf(result.state, 1, 'Test Unsummon'),
        targets: [{ kind: 'permanent', oid: enemy }],
      });
      result = resolveAll(result);
      expect(damageOn(result.state, ally)).toBe(0);
    });
  });

  describe('Boros Charm', () => {
    it('grants indestructible to all permanents you control (mode 1) plus supports burn (mode 0) and double strike (mode 2)', () => {
      const wrath = sorcery(
        'Test Wipe',
        [
          {
            kind: 'destroyPermanent',
            scope: 'allPermanents',
            scopeFilter: { cardTypes: ['creature'] },
            target: { kind: 'noTarget' },
          },
        ],
        { W: 2 },
      );
      const vindicate = sorcery(
        'Test Stone Rain',
        [{ kind: 'destroyPermanent', target: { kind: 'targetPermanent' } }],
        { W: 1 },
      );

      let result = scenario({
        battlefield: [
          { card: MOUNTAIN, controller: 0 },
          { card: PLAINS, controller: 0 },
          { card: creature('Boros Scout', 2, 2), controller: 0 },
          { card: artifact('Boros Relic Dummy', { generic: 2 }), controller: 0 },
          { card: enchantment('Test Anthem', { generic: 2 }), controller: 0 },
          { card: PLAINS, controller: 1 },
          { card: PLAINS, controller: 1 },
          { card: creature('Enemy Squire', 1, 2), controller: 1 },
        ],
        hands: [[borosCharm()], []],
      });

      result = apply(result, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(result.state, 0, 'Boros Charm'),
        mode: 1,
        targets: [null],
      });
      result = resolveAll(result);

      const scout = oidOf(result.state, 'Boros Scout');
      const art = oidOf(result.state, 'Boros Relic Dummy');
      const ench = oidOf(result.state, 'Test Anthem');
      const ownMountain = oidOf(result.state, 'Mountain');
      expect(hasKeywordAbility(result.state, scout, 'indestructible')).toBe(true);
      expect(hasKeywordAbility(result.state, art, 'indestructible')).toBe(true);
      expect(hasKeywordAbility(result.state, ench, 'indestructible')).toBe(true);
      expect(hasKeywordAbility(result.state, ownMountain, 'indestructible')).toBe(true);
      expect(hasKeywordAbility(result.state, oidOf(result.state, 'Enemy Squire'), 'indestructible')).toBe(
        false,
      );

      // Protect against destroyPermanent across creature + land.
      let destroyResult = scenario({
        active: 1,
        turn: 2,
        battlefield: [
          { card: MOUNTAIN, controller: 0 },
          { card: PLAINS, controller: 0 },
          { card: creature('Protected Soldier', 2, 2), controller: 0 },
          { card: PLAINS, controller: 1 },
          { card: PLAINS, controller: 1 },
          { card: PLAINS, controller: 1 },
          { card: creature('Exposed Enemy', 2, 2), controller: 1 },
        ],
        hands: [[borosCharm()], [wrath, vindicate]],
      });
      destroyResult = apply(destroyResult, {
        type: 'castSpell',
        player: 1,
        oid: handOidOf(destroyResult.state, 1, 'Test Wipe'),
        targets: [null],
      });
      destroyResult = apply(destroyResult, { type: 'passPriority', player: 1 });
      destroyResult = apply(destroyResult, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(destroyResult.state, 0, 'Boros Charm'),
        mode: 1,
        targets: [null],
      });
      destroyResult = resolveAll(destroyResult);
      expect(oidsOf(destroyResult.state, 'Protected Soldier')).toHaveLength(1);
      expect(oidsOf(destroyResult.state, 'Exposed Enemy')).toHaveLength(0);

      destroyResult = apply(destroyResult, {
        type: 'castSpell',
        player: 1,
        oid: handOidOf(destroyResult.state, 1, 'Test Stone Rain'),
        targets: [{ kind: 'permanent', oid: oidOf(destroyResult.state, 'Mountain') }],
      });
      destroyResult = resolveAll(destroyResult);
      expect(oidsOf(destroyResult.state, 'Mountain')).toHaveLength(1);

      // Mode 0 (4 damage) & Mode 2 (double strike)
      let otherModes = scenario({
        battlefield: [
          { card: MOUNTAIN, controller: 0 },
          { card: PLAINS, controller: 0 },
          { card: MOUNTAIN, controller: 0 },
          { card: PLAINS, controller: 0 },
          { card: creature('Boros Elite', 2, 2), controller: 0 },
        ],
        hands: [[borosCharm(), borosCharm()], []],
      });
      const elite = oidOf(otherModes.state, 'Boros Elite');
      otherModes = apply(otherModes, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(otherModes.state, 0, 'Boros Charm'),
        mode: 0,
        targets: [{ kind: 'player', player: 1 }],
      });
      otherModes = resolveAll(otherModes);
      expect(otherModes.state.players[1].life).toBe(16);

      otherModes = apply(otherModes, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(otherModes.state, 0, 'Boros Charm'),
        mode: 2,
        targets: [{ kind: 'permanent', oid: elite }],
      });
      otherModes = resolveAll(otherModes);
      expect(hasKeywordAbility(otherModes.state, elite, 'doubleStrike')).toBe(true);
    });
  });

  describe('Frontline Medic', () => {
    it('triggers battalion for indestructible and sacrifices to counter X-cost spells unless {3} is paid (ignoring non-X spells)', () => {
      const xSpellZero = sorcery(
        'Test Blaze',
        [{ kind: 'dealDamage', amount: { kind: 'chosenX' }, target: { kind: 'anyTarget' } }],
        { R: 1, hasX: true },
      );
      const nonXSpell = sorcery(
        'Test Bolt',
        [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
        { R: 1 },
      );

      // Battalion check
      let combatState = scenario({
        active: 0,
        turn: 2,
        step: 'declareAttackers',
        battlefield: [
          { card: frontlineMedic(), controller: 0 },
          { card: creature('Battalion Ally A', 2, 2), controller: 0 },
          { card: creature('Battalion Ally B', 2, 2), controller: 0 },
          { card: creature('Big Blocker', 6, 6), controller: 1 },
        ],
      });
      const medic = oidOf(combatState.state, 'Frontline Medic');
      const allyA = oidOf(combatState.state, 'Battalion Ally A');
      const allyB = oidOf(combatState.state, 'Battalion Ally B');
      const blocker = oidOf(combatState.state, 'Big Blocker');
      combatState = playCombat(combatState, {
        attackers: [medic, allyA, allyB],
        blocks: [{ blocker, attacker: medic }],
      });
      expect(inGraveyard(combatState.state, medic)).toBe(false);

      // Sacrifice ability rejects non-X spell, counters X=0 spell when declined, allows when paid.
      const xPaidStart = scenario({
        battlefield: [
          { card: frontlineMedic(), controller: 1 },
          ...lands(MOUNTAIN, 4).map((card) => ({ card, controller: 0 as const })),
        ],
        hands: [[xSpellZero, nonXSpell], []],
      });
      const medicOid = oidOf(xPaidStart.state, 'Frontline Medic');

      let nonXResult = apply(xPaidStart, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(xPaidStart.state, 0, 'Test Bolt'),
        targets: [{ kind: 'player', player: 1 }],
      });
      nonXResult = apply(nonXResult, { type: 'passPriority', player: 0 });
      const medicActsOnNonX = legalActions(nonXResult.state).filter(
        (action) => action.type === 'activateAbility' && action.oid === medicOid,
      );
      expect(medicActsOnNonX).toHaveLength(0);

      const xSpellOid = handOidOf(xPaidStart.state, 0, 'Test Blaze');
      let xResult = apply(xPaidStart, {
        type: 'castSpell',
        player: 0,
        oid: xSpellOid,
        x: 0,
        targets: [{ kind: 'player', player: 1 }],
      });
      xResult = apply(xResult, { type: 'passPriority', player: 0 });
      xResult = apply(xResult, {
        type: 'activateAbility',
        player: 1,
        oid: medicOid,
        abilityIndex: 1,
        sacrifices: [],
        targets: [{ kind: 'spell', oid: xSpellOid }],
      });
      expect(inGraveyard(xResult.state, medicOid)).toBe(true);
      xResult = passUntilPriority(xResult);
      const unlessDec = pendingDecision(xResult.state);
      if (unlessDec?.kind !== 'unless') throw new Error(`expected unless decision, got ${unlessDec?.kind}`);
      expect(unlessDec.cost.generic).toBe(3);
      const paid = apply(xResult, { type: 'answerUnless', player: 0, oid: unlessDec.oid, pay: true });
      expect(lookupObject(paid.state.objects, xSpellOid)?.zone).toBe('stack');

      const declined = apply(xResult, { type: 'answerUnless', player: 0, oid: unlessDec.oid, pay: false });
      expect(lookupObject(declined.state.objects, xSpellOid)?.zone).toBe('graveyard');
    });
  });

  describe('Blaze Commando', () => {
    it('creates two 1/1 RW Soldier tokens with haste once per instant/sorcery damage batch, and ignores combat, opponent, or 0 damage', () => {
      const bolt = instant('Test Shock', [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }], {
        R: 1,
      });
      const divided = sorcery(
        'Test Split Burn',
        [
          {
            kind: 'dealDamage',
            amount: 2,
            target: { kind: 'anyTarget', anyNumber: true },
            division: { kind: 'asYouChoose' },
          },
        ],
        { R: 1 },
      );
      const fogShield = instant(
        'Test Shield',
        [{ kind: 'preventAllDamageToTarget', target: { kind: 'targetCreature' } }],
        { W: 1 },
      );

      let result = scenario({
        battlefield: [
          { card: blazeCommando(), controller: 0 },
          ...lands(MOUNTAIN, 3).map((card) => ({ card, controller: 0 as const })),
          { card: MOUNTAIN, controller: 1 },
          { card: creature('Dummy Target', 3, 3), controller: 1 },
        ],
        hands: [[bolt, divided], [bolt]],
      });

      // Player 0 casts Shock targeting opponent -> triggers Blaze Commando once -> two 1/1 RW haste Soldiers.
      result = apply(result, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(result.state, 0, 'Test Shock'),
        targets: [{ kind: 'player', player: 1 }],
      });
      result = resolveAll(result);
      expect(result.state.players[1].life).toBe(18);
      const soldiers1 = oidsOf(result.state, 'Soldier');
      expect(soldiers1).toHaveLength(2);
      for (const sid of soldiers1) {
        expect(powerOf(result.state, sid)).toBe(1);
        expect(toughnessOf(result.state, sid)).toBe(1);
        expect(hasKeyword(result.state, sid, 'haste')).toBe(true);
        const obj = lookupObject(result.state.objects, sid)!;
        expect(obj.card.colors).toEqual(['R', 'W']);
      }

      // Divided burn to 2 targets in a single spell deals simultaneous damage -> triggers only ONCE (+2 tokens, total 4).
      const dummy = oidOf(result.state, 'Dummy Target');
      result = apply(result, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(result.state, 0, 'Test Split Burn'),
        targets: [null],
        multiTargets: {
          0: [
            { kind: 'player', player: 1 },
            { kind: 'permanent', oid: dummy },
          ],
        },
        damageAllocations: { 0: [1, 1] },
      });
      result = resolveAll(result);
      expect(result.state.players[1].life).toBe(17);
      expect(damageOn(result.state, dummy)).toBe(1);
      expect(oidsOf(result.state, 'Soldier')).toHaveLength(4);

      // Opponent casts Shock -> Blaze Commando must NOT trigger.
      result = apply(result, { type: 'passPriority', player: 0 });
      result = apply(result, {
        type: 'castSpell',
        player: 1,
        oid: handOidOf(result.state, 1, 'Test Shock'),
        targets: [{ kind: 'player', player: 0 }],
      });
      result = resolveAll(result);
      expect(result.state.players[0].life).toBe(18);
      expect(oidsOf(result.state, 'Soldier')).toHaveLength(4);

      // Prevented damage from your Shock -> 0 damage dealt -> Blaze Commando must NOT trigger.
      const prevStart = scenario({
        battlefield: [
          { card: blazeCommando(), controller: 0 },
          { card: MOUNTAIN, controller: 0 },
          { card: PLAINS, controller: 1 },
          { card: creature('Shielded Dummy', 3, 3), controller: 1 },
        ],
        hands: [[bolt], [fogShield]],
      });
      const shielded = oidOf(prevStart.state, 'Shielded Dummy');
      let prevResult = apply(prevStart, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(prevStart.state, 0, 'Test Shock'),
        targets: [{ kind: 'permanent', oid: shielded }],
      });
      prevResult = apply(prevResult, { type: 'passPriority', player: 0 });
      prevResult = apply(prevResult, {
        type: 'castSpell',
        player: 1,
        oid: handOidOf(prevResult.state, 1, 'Test Shield'),
        targets: [{ kind: 'permanent', oid: shielded }],
      });
      prevResult = resolveAll(prevResult);
      expect(damageOn(prevResult.state, shielded)).toBe(0);
      expect(oidsOf(prevResult.state, 'Soldier')).toHaveLength(0);

      // Combat damage from Blaze Commando does NOT trigger Blaze Commando.
      let combatState = scenario({
        active: 0,
        turn: 2,
        step: 'declareAttackers',
        battlefield: [{ card: blazeCommando(), controller: 0 }],
      });
      combatState = playCombat(combatState, { attackers: [oidOf(combatState.state, 'Blaze Commando')] });
      expect(combatState.state.players[1].life).toBe(15);
      expect(oidsOf(combatState.state, 'Soldier')).toHaveLength(0);
    });
  });
});
