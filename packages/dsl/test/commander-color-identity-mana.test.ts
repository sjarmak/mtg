import { describe, expect, it } from 'vitest';
import type { CardInput } from '../src/index';
import {
  BASIC_LANDS,
  cardColorIdentity,
  isStaticManaProduces,
  manaAbilityOf,
  manaSourceColors,
  MODEL_EFFECT_KINDS,
  parseCard,
  renderOracleText,
  serializeCard,
  validateCard,
} from '../src/index';

const commanderManaAbility = () => ({
  kind: 'activated' as const,
  cost: { mana: {}, tapSelf: true, sacrificeSelf: false },
  effects: [{ kind: 'addMana' as const, produces: { kind: 'commanderColorIdentity' as const }, amount: 1 }],
});

const commandTower: CardInput = {
  kind: 'land',
  id: 'tst-command-tower',
  name: 'Command Tower',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 1 },
  producesMana: [],
  abilities: [commanderManaAbility()],
};

const arcaneSignet: CardInput = {
  kind: 'artifact',
  id: 'tst-arcane-signet',
  name: 'Arcane Signet',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 2 },
  manaCost: { generic: 2 },
  colors: [],
  abilities: [commanderManaAbility()],
};

const commandersSphere: CardInput = {
  kind: 'artifact',
  id: 'tst-commanders-sphere',
  name: "Commander's Sphere",
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 3 },
  manaCost: { generic: 3 },
  colors: [],
  abilities: [
    commanderManaAbility(),
    {
      kind: 'activated',
      cost: { mana: {}, tapSelf: false, sacrificeSelf: true },
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    },
  ],
};

const manaCreature: CardInput = {
  kind: 'creature',
  id: 'tst-commander-dork',
  name: 'Stone Elf',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 4 },
  manaCost: { generic: 2 },
  colors: [],
  power: 1,
  toughness: 1,
  abilities: [commanderManaAbility()],
};

describe('commander color identity mana selector in @mtg/dsl', () => {
  it('parses, round-trips, and renders source-independent commander mana cards', () => {
    const tower = parseCard(commandTower);
    const signet = parseCard(arcaneSignet);
    const sphere = parseCard(commandersSphere);
    const creature = parseCard(manaCreature);

    expect(renderOracleText(tower)).toBe(
      "{T}: Add one mana of any color in your commander's color identity.",
    );
    expect(renderOracleText(signet)).toBe(
      "{T}: Add one mana of any color in your commander's color identity.",
    );
    expect(renderOracleText(sphere)).toBe(
      "{T}: Add one mana of any color in your commander's color identity.\nSacrifice Commander's Sphere: Draw a card.",
    );
    expect(renderOracleText(creature)).toBe(
      "{T}: Add one mana of any color in your commander's color identity.",
    );

    for (const card of [tower, signet, sphere, creature]) {
      expect(parseCard(JSON.parse(serializeCard(card)))).toEqual(card);
      expect(manaAbilityOf(card)).not.toBeNull();
      // Static manaSourceColors never falls back to WUBRG or C for runtime selectors.
      expect(manaSourceColors(card)).toEqual([]);
      expect(cardColorIdentity(card)).toEqual([]);
      const effect = manaAbilityOf(card)!.effects[0];
      expect(effect?.kind === 'addMana' && !isStaticManaProduces(effect.produces)).toBe(true);
    }

    // Static producers stay untouched.
    const forest = BASIC_LANDS.find((land) => land.name === 'Forest')!;
    expect(manaSourceColors(forest)).toEqual(['G']);
    expect(MODEL_EFFECT_KINDS).not.toContain('addMana');
  });

  it('computes canonical WUBRG color identity from cost, rules text, and faces', () => {
    const colorless = parseCard({
      kind: 'creature',
      id: 'tst-colorless-cmdr',
      name: 'Iron Golem',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 10 },
      manaCost: { generic: 5 },
      colors: [],
      supertypes: ['legendary'],
      artifact: true,
      power: 5,
      toughness: 5,
    });
    const bantFromRules = parseCard({
      kind: 'creature',
      id: 'tst-bant-cmdr',
      name: 'Stone Warden',
      rarity: 'mythic',
      set: { code: 'TST', collectorNumber: 11 },
      manaCost: { G: 1, W: 1 },
      colors: ['W', 'G'],
      supertypes: ['legendary'],
      power: 3,
      toughness: 3,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: { U: 1 }, tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
        },
      ],
    });
    expect(cardColorIdentity(colorless)).toEqual([]);
    expect(cardColorIdentity(bantFromRules)).toEqual(['W', 'U', 'G']);
  });

  it('rejects invalid shapes on commanderColorIdentity addMana effects', () => {
    const spell: CardInput = {
      kind: 'sorcery',
      id: 'tst-bad-spell',
      name: 'Bad Rite',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 20 },
      manaCost: { generic: 1 },
      colors: [],
      effects: [{ kind: 'addMana', produces: { kind: 'commanderColorIdentity' }, amount: 1 }],
    };
    expect(validateCard(spell).map((v) => v.code)).toContain('MANA_ABILITY_INVALID');

    const twoMana: CardInput = {
      ...arcaneSignet,
      id: 'tst-bad-amount',
      abilities: [
        {
          kind: 'activated',
          cost: { mana: {}, tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'addMana', produces: { kind: 'commanderColorIdentity' }, amount: 2 }],
        },
      ],
    };
    expect(validateCard(twoMana).map((v) => v.code)).toContain('MANA_ABILITY_INVALID');

    const fixedDistribution: CardInput = {
      ...arcaneSignet,
      id: 'tst-bad-dist',
      abilities: [
        {
          kind: 'activated',
          cost: { mana: {}, tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'addMana',
              produces: { kind: 'commanderColorIdentity' },
              amount: 1,
              distribution: 'fixed',
            },
          ],
        },
      ],
    };
    expect(validateCard(fixedDistribution).map((v) => v.code)).toContain('MANA_ABILITY_INVALID');
  });

  it('renders countMatching any-color mana without inflating color identity', () => {
    const channeler = parseCard({
      kind: 'creature',
      id: 'tst-elf-channeler',
      name: 'Probe Elf Channeler',
      rarity: 'uncommon',
      set: { code: 'TST', collectorNumber: 21 },
      manaCost: { generic: 3, G: 1 },
      colors: ['G'],
      subtypes: ['Elf', 'Druid'],
      power: 2,
      toughness: 2,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: { generic: 0, hasX: false }, tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'addMana',
              produces: ['W', 'U', 'B', 'R', 'G'],
              amount: { kind: 'countMatching', filter: { subtypes: ['Elf'] }, whose: 'each' },
            },
          ],
        },
      ],
    });
    expect(renderOracleText(channeler)).toBe(
      '{T}: Add X mana of any one color, where X is the number of Elves on the battlefield.',
    );
    expect(cardColorIdentity(channeler)).toEqual(['G']);
  });
});
