import { describe, expect, it } from 'vitest';
import { parseCard, type CardInput } from '@mtg/dsl';
import {
  applyDamage,
  beginTrace,
  concealedFrom,
  eligibleAttackers,
  lookupObject,
  moveObject,
  powerOf,
  reduce,
  resolveTop,
  scenario,
  toughnessOf,
  hasKeyword,
  hasSubtype,
  copySpellOnStack,
} from '@mtg/kernel';
import { creature, instant, ISLAND, PLAINS, FOREST, MOUNTAIN, lands } from './cards';

const TELEPATHY = parseCard({
  kind: 'enchantment',
  id: 'tst-telepathy',
  name: 'Telepathy',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 74 },
  manaCost: { U: 1 },
  colors: ['U'],
  abilities: [{ kind: 'staticPlayerRule', players: 'eachOpponent', rule: 'playWithHandRevealed' }],
} as unknown as CardInput);

const SERPENT = parseCard({
  kind: 'creature',
  id: 'tst-serpent',
  name: 'Islandbound Serpent',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 70 },
  manaCost: { generic: 4, U: 1 },
  colors: ['U'],
  subtypes: ['Serpent'],
  power: 4,
  toughness: 4,
  abilities: [
    {
      kind: 'static',
      scope: 'self',
      modification: { kind: 'cantAttackUnlessDefendingPlayerControlsLandType', landType: 'Island' },
    },
  ],
} as unknown as CardInput);

const COAT_OF_ARMS = parseCard({
  kind: 'artifact',
  id: 'tst-coat',
  name: 'Coat of Arms',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 207 },
  manaCost: { generic: 5 },
  colors: [],
  abilities: [
    {
      kind: 'static',
      scope: 'allCreatures',
      modification: { kind: 'statBonusPerSharedCreatureType', power: 1, toughness: 1 },
    },
  ],
} as unknown as CardInput);

const MAGEBANE = parseCard({
  kind: 'artifact',
  id: 'tst-magebane',
  name: 'Magebane Armor',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 214 },
  manaCost: { generic: 3 },
  colors: [],
  subtypes: ['Equipment'],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 2 }, tapSelf: false, sacrificeSelf: false },
      effects: [],
      attach: {
        modifications: [
          { kind: 'statBonus', power: 2, toughness: 4 },
          { kind: 'loseKeyword', keyword: 'flying' },
          { kind: 'preventAllNoncombatDamage' },
        ],
      },
    },
  ],
} as unknown as CardInput);

const COLOSSUS = parseCard({
  kind: 'creature',
  id: 'tst-colossus',
  name: 'Shuffle Colossus',
  rarity: 'mythic',
  set: { code: 'TST', collectorNumber: 208 },
  manaCost: { generic: 11 },
  colors: [],
  artifact: true,
  subtypes: ['Golem'],
  keywords: ['trample'],
  keywordAbilities: [{ kind: 'indestructible' }],
  power: 11,
  toughness: 11,
  abilities: [
    { kind: 'static', scope: 'self', modification: { kind: 'shuffleIntoLibraryInsteadOfGraveyard' } },
  ],
} as unknown as CardInput);

const MIRAGE = parseCard({
  kind: 'enchantment',
  id: 'tst-mirage',
  name: 'Convincing Mirage',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 46 },
  manaCost: { generic: 1, U: 1 },
  colors: ['U'],
  subtypes: ['Aura'],
  aura: {
    enchant: 'land',
    asEntersChooseBasicLandType: true,
    modifications: [{ kind: 'setChosenBasicLandType' }],
  },
} as unknown as CardInput);

const OPEN_VAULTS = parseCard({
  kind: 'sorcery',
  id: 'tst-open-vaults',
  name: 'Open the Vaults',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 21 },
  manaCost: { generic: 4, W: 2 },
  colors: ['W'],
  effects: [
    {
      kind: 'returnFromGraveyard',
      scope: 'artifactAndEnchantmentCardsInAllGraveyards',
      destination: 'battlefield',
      target: { kind: 'noTarget' },
    },
  ],
} as unknown as CardInput);

const UNATTACHABLE_AURA = parseCard({
  kind: 'enchantment',
  id: 'tst-creature-aura',
  name: 'Lonely Aura',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 90 },
  manaCost: { W: 1 },
  colors: ['W'],
  subtypes: ['Aura'],
  aura: { enchant: 'creature', modifications: [{ kind: 'statBonus', power: 1, toughness: 1 }] },
} as unknown as CardInput);

const DRAGON_WHELP = parseCard({
  kind: 'creature',
  id: 'tst-whelp',
  name: 'Dragon Whelp',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 133 },
  manaCost: { generic: 2, R: 2 },
  colors: ['R'],
  subtypes: ['Dragon'],
  keywords: ['flying'],
  power: 2,
  toughness: 3,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { R: 1 }, tapSelf: false, sacrificeSelf: false },
      effects: [
        { kind: 'pumpUntilEndOfTurn', power: 1, toughness: 0, target: { kind: 'selfCreature' } },
        { kind: 'sacrificeSelfAtEndStepIfActivatedAtLeast', atLeast: 4 },
      ],
    },
  ],
} as unknown as CardInput);

const POLYMORPH = parseCard({
  kind: 'sorcery',
  id: 'tst-polymorph',
  name: 'Polymorph',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 67 },
  manaCost: { generic: 3, U: 1 },
  colors: ['U'],
  effects: [
    {
      kind: 'destroyPermanent',
      target: { kind: 'targetCreature' },
      noRegenerate: true,
      controllerLibraryFollowup: 'revealUntilCreatureToBattlefield',
    },
  ],
} as unknown as CardInput);

describe('Wave 17F kernel mechanics', () => {
  it('Telepathy un-conceals opponents hands in concealedFrom', () => {
    const oppCard = creature('Secret Bear', 2, 2);
    const state = scenario({
      battlefield: [{ card: TELEPATHY, controller: 0 }],
      hands: [[], [oppCard]],
    }).state;
    const oppOid = state.players[1].hand[0]!;
    expect(concealedFrom(state, 0).has(oppOid)).toBe(false);
    expect(concealedFrom(state, 1).has(oppOid)).toBe(false);
  });

  it('Serpent cannot attack unless defending player controls an Island', () => {
    const withoutIsland = scenario({
      active: 0,
      battlefield: [
        { card: SERPENT, controller: 0 },
        { card: PLAINS, controller: 1 },
      ],
    }).state;
    expect(eligibleAttackers(withoutIsland)).toEqual([]);

    const withIsland = scenario({
      active: 0,
      battlefield: [
        { card: SERPENT, controller: 0 },
        { card: ISLAND, controller: 1 },
      ],
    }).state;
    expect(eligibleAttackers(withIsland)).toHaveLength(1);
  });

  it('Coat of Arms grants +1/+1 per other creature sharing a creature type', () => {
    const goblinWarrior = creature('Goblin Warrior', 1, 1, { subtypes: ['Goblin', 'Warrior'] });
    const goblinShaman = creature('Goblin Shaman', 1, 1, { subtypes: ['Goblin', 'Shaman'] });
    const loneElf = creature('Lone Elf', 1, 1, { subtypes: ['Elf'] });
    const state = scenario({
      battlefield: [
        { card: COAT_OF_ARMS, controller: 0 },
        { card: goblinWarrior, controller: 0 },
        { card: goblinWarrior, controller: 1 },
        { card: goblinShaman, controller: 0 },
        { card: loneElf, controller: 1 },
      ],
    }).state;
    const oids = state.battlefield.filter(
      (oid) => lookupObject(state.objects, oid)?.card.kind === 'creature',
    );
    const goblins = oids.filter((oid) => hasSubtype(state, oid, 'Goblin'));
    const elf = oids.find((oid) => hasSubtype(state, oid, 'Elf'))!;
    for (const goblin of goblins) {
      expect(powerOf(state, goblin)).toBe(3);
      expect(toughnessOf(state, goblin)).toBe(3);
    }
    expect(powerOf(state, elf)).toBe(1);
    expect(toughnessOf(state, elf)).toBe(1);
  });

  it('Magebane Armor grants +2/+4, removes flying, and prevents noncombat damage', () => {
    const flyer = creature('Sky Bird', 1, 1, { keywords: ['flying'] });
    const base = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: flyer, controller: 0 },
        { card: MAGEBANE, controller: 0 },
        ...lands(PLAINS, 2).map((card) => ({ card, controller: 0 as const })),
      ],
    });
    const birdOid = base.state.battlefield.find(
      (oid) => lookupObject(base.state.objects, oid)?.card.name === 'Sky Bird',
    )!;
    const armorOid = base.state.battlefield.find(
      (oid) => lookupObject(base.state.objects, oid)?.card.name === 'Magebane Armor',
    )!;
    const afterEquip = resolveTop(
      reduce(base.state, {
        type: 'activateAbility',
        player: 0,
        oid: armorOid,
        abilityIndex: 0,
        targets: [{ kind: 'permanent', oid: birdOid }],
        sacrifices: [],
      }),
    );
    expect(powerOf(afterEquip.state, birdOid)).toBe(3);
    expect(toughnessOf(afterEquip.state, birdOid)).toBe(5);
    expect(hasKeyword(afterEquip.state, birdOid, 'flying')).toBe(false);

    const noncombat = applyDamage(afterEquip, [
      {
        sourceOid: armorOid,
        sourceIncarnation: 0,
        controller: 1,
        recipient: { kind: 'permanent', oid: birdOid },
        amount: 10,
        deathtouch: false,
        lifelink: false,
        combat: false,
        preventable: true,
      },
    ]);
    expect(lookupObject(noncombat.state.objects, birdOid)?.damage).toBe(0);
  });

  it('Darksteel Colossus reveals and shuffles into owner library instead of graveyard from anywhere', () => {
    const base = scenario({
      battlefield: [{ card: COLOSSUS, controller: 0 }],
      hands: [[COLOSSUS], []],
    });
    const bfOid = base.state.battlefield[0]!;
    const handOid = base.state.players[0].hand[0]!;

    const fromBf = moveObject(base, bfOid, 'graveyard');
    expect(fromBf.state.players[0].graveyard).toEqual([]);
    expect(fromBf.state.players[0].library).toContain(bfOid);
    expect(fromBf.events.some((event) => event.type === 'handRevealed' && event.oids.includes(bfOid))).toBe(
      true,
    );

    const fromHand = moveObject(base, handOid, 'graveyard');
    expect(fromHand.state.players[0].graveyard).toEqual([]);
    expect(fromHand.state.players[0].library).toContain(handOid);
    expect(
      fromHand.events.some((event) => event.type === 'handRevealed' && event.oids.includes(handOid)),
    ).toBe(true);
  });

  it('Convincing Mirage prompts for a basic land type and converts enchanted land per CR 305.7', () => {
    const base = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: FOREST, controller: 1 },
        ...lands(ISLAND, 2).map((card) => ({ card, controller: 0 as const })),
      ],
      hands: [[MIRAGE], []],
    });
    const forestOid = base.state.battlefield.find(
      (oid) => lookupObject(base.state.objects, oid)?.card.name === 'Forest',
    )!;
    const mirageOid = base.state.players[0].hand[0]!;
    const cast = reduce(base.state, {
      type: 'castSpell',
      player: 0,
      oid: mirageOid,
      targets: [{ kind: 'permanent', oid: forestOid }],
    });
    const paused = resolveTop(cast);
    expect(paused.state.turn.awaiting).toBe('entryBasicLandType');
    const chosen = reduce(paused.state, {
      type: 'chooseEntryBasicLandType',
      player: 0,
      oid: mirageOid,
      basicLandType: 'Island',
    });
    expect(hasSubtype(chosen.state, forestOid, 'Island')).toBe(true);
    expect(hasSubtype(chosen.state, forestOid, 'Forest')).toBe(false);
  });

  it('Open the Vaults returns artifacts and enchantments from all graveyards and leaves unattachable Auras', () => {
    const artifact = parseCard({
      kind: 'artifact',
      id: 'tst-relic',
      name: 'Test Relic',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 91 },
      manaCost: { generic: 1 },
      colors: [],
      abilities: [],
    } as unknown as CardInput);
    const base = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: lands(PLAINS, 6).map((card) => ({ card, controller: 0 as const })),
      graveyards: [[artifact, UNATTACHABLE_AURA], [TELEPATHY]],
      hands: [[OPEN_VAULTS], []],
    });
    const cast = reduce(base.state, {
      type: 'castSpell',
      player: 0,
      oid: base.state.players[0].hand[0]!,
      targets: [null],
    });
    const resolved = resolveTop(cast);
    const bfNames = resolved.state.battlefield.map(
      (oid) => lookupObject(resolved.state.objects, oid)?.card.name,
    );
    expect(bfNames).toContain('Test Relic');
    expect(bfNames).toContain('Telepathy');
    expect(bfNames).not.toContain('Lonely Aura');
    expect(
      resolved.state.players[0].graveyard.map((oid) => lookupObject(resolved.state.objects, oid)?.card.name),
    ).toEqual(['Lonely Aura', 'Open the Vaults']);
  });

  it('Polymorph destroys without regeneration and puts the first creature card from library onto battlefield', () => {
    const bear = creature('Target Bear', 2, 2);
    const hit = creature('Polymorphed Giant', 6, 6);
    const miss = instant('Miss Spell', [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }]);
    const base = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: bear, controller: 1 },
        ...lands(ISLAND, 4).map((card) => ({ card, controller: 0 as const })),
      ],
      libraries: [[], [miss, hit]],
      hands: [[POLYMORPH], []],
    });
    const targetOid = base.state.battlefield.find(
      (oid) => lookupObject(base.state.objects, oid)?.card.name === 'Target Bear',
    )!;
    const cast = reduce(base.state, {
      type: 'castSpell',
      player: 0,
      oid: base.state.players[0].hand[0]!,
      targets: [{ kind: 'permanent', oid: targetOid }],
    });
    const resolved = resolveTop(cast);
    const oppBfNames = resolved.state.battlefield.map(
      (oid) => lookupObject(resolved.state.objects, oid)?.card.name,
    );
    expect(oppBfNames).not.toContain('Target Bear');
    expect(oppBfNames).toContain('Polymorphed Giant');
  });

  it('Dragon Whelp tracks per-turn activations and schedules self-sacrifice on the 4th activation', () => {
    const base = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: DRAGON_WHELP, controller: 0 },
        ...lands(MOUNTAIN, 4).map((card) => ({ card, controller: 0 as const })),
      ],
    });
    const whelpOid = base.state.battlefield.find(
      (oid) => lookupObject(base.state.objects, oid)?.card.name === 'Dragon Whelp',
    )!;
    let current = beginTrace(base.state);
    for (let i = 0; i < 3; i += 1) {
      current = resolveTop(
        reduce(current.state, {
          type: 'activateAbility',
          player: 0,
          oid: whelpOid,
          abilityIndex: 0,
          targets: [null, null],
          sacrifices: [],
        }),
      );
      expect(current.state.delayedTokenDepartures ?? []).toHaveLength(0);
    }
    current = resolveTop(
      reduce(current.state, {
        type: 'activateAbility',
        player: 0,
        oid: whelpOid,
        abilityIndex: 0,
        targets: [null, null],
        sacrifices: [],
      }),
    );
    expect(current.state.delayedTokenDepartures).toHaveLength(1);
    expect(current.state.delayedTokenDepartures?.[0]?.action).toBe('sacrifice');
    expect(powerOf(current.state, whelpOid)).toBe(6);
  });

  it('copySpellOnStack supports copying a spell under the opponent controller (Hive Mind primitive)', () => {
    const bolt = instant('Bolt', [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }]);
    const base = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: lands(PLAINS, 1).map((card) => ({ card, controller: 0 as const })),
      hands: [[bolt], []],
    });
    const cast = reduce(base.state, {
      type: 'castSpell',
      player: 0,
      oid: base.state.players[0].hand[0]!,
      targets: [null],
    });
    const copied = copySpellOnStack(cast, cast.state.stack[0]!.oid, { controller: 1 });
    expect(copied.state.stack).toHaveLength(2);
    expect(copied.state.stack[1]?.controller).toBe(1);
  });
});
