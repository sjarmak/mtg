import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText } from '../src';

const SET = { code: 'TST', collectorNumber: 1 };
const creature = (name: string, extra: object): ReturnType<typeof parseCard> =>
  parseCard({
    kind: 'creature',
    id: 'tst-printing',
    name,
    rarity: 'rare',
    set: SET,
    colors: ['U'],
    manaCost: { U: 1 },
    power: 2,
    toughness: 2,
    subtypes: ['Merfolk'],
    keywords: [],
    abilities: [],
    ...extra,
  });

const exaltedTrigger = {
  kind: 'triggered',
  condition: 'controlledCreatureAttacksAlone',
  effects: [{ kind: 'pumpUntilEndOfTurn', power: 1, toughness: 1, target: { kind: 'triggeringCreature' } }],
};

describe('islandwalk reminder', () => {
  it('prints only when requested', () => {
    const base = { keywordAbilities: [{ kind: 'landwalk', landType: 'Island' }] };
    expect(renderOracleText(creature('Probe', base))).toBe('Islandwalk');
    expect(renderOracleText(creature('Probe', { ...base, printedKeywordReminders: ['islandwalk'] }))).toBe(
      "Islandwalk (This creature can't be blocked as long as defending player controls an Island.)",
    );
  });
});

describe('Leyline "this card" reference', () => {
  const leyline = (action: object) =>
    parseCard({
      kind: 'enchantment',
      id: 'tst-leyline',
      name: 'Leyline of Sanctity',
      rarity: 'rare',
      set: SET,
      colors: [],
      manaCost: { generic: 2, U: 0 },
      openingHandAction: action,
    });
  it('keeps the card name unless the flag is set', () => {
    expect(renderOracleText(leyline({ kind: 'beginOnBattlefield' }))).toBe(
      'If Leyline of Sanctity is in your opening hand, you may begin the game with it on the battlefield.',
    );
    expect(
      renderOracleText(leyline({ kind: 'beginOnBattlefield', printedSourceReference: 'thisCard' })),
    ).toBe('If this card is in your opening hand, you may begin the game with it on the battlefield.');
  });
});

describe('self-referencing statics', () => {
  const goblin = (reference: object) =>
    creature('Bloodcrazed Goblin', {
      colors: ['R'],
      manaCost: { R: 1 },
      subtypes: ['Goblin'],
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'cantAttack' },
          enabledWhile: { kind: 'opponentUndamagedThisTurn' },
          ...reference,
        },
      ],
    });
  it('prints this creature only when the flag is set', () => {
    expect(renderOracleText(goblin({}))).toBe(
      "Bloodcrazed Goblin can't attack unless an opponent has been dealt damage this turn.",
    );
    expect(renderOracleText(goblin({ printedSubjectReference: 'thisCreature' }))).toBe(
      "This creature can't attack unless an opponent has been dealt damage this turn.",
    );
  });
});

describe('merged conditional self static', () => {
  it('joins a conditional bonus and grant into one sentence when the run is marked', () => {
    const condition = { kind: 'controllerLifeAtLeast', atLeast: 30 };
    const stat = { kind: 'static', scope: 'self', subtype: null, enabledWhile: condition };
    const abilities = (run: object) => [
      { ...stat, modification: { kind: 'statBonus', power: 5, toughness: 5 }, ...run },
      { ...stat, modification: { kind: 'grantKeyword', keyword: 'flying' }, ...run },
    ];
    const separate = creature('Serra Ascendant', { abilities: abilities({}) });
    expect(renderOracleText(separate)).toBe(
      'As long as you have 30 or more life, Serra Ascendant gets +5/+5.\nAs long as you have 30 or more life, Serra Ascendant has flying.',
    );
    const [head, tail] = abilities({ printedSubjectReference: 'thisCreature' });
    const merged = creature('Serra Ascendant', {
      abilities: [{ ...head, printedStaticRunLength: 2, printedConditionalStaticRun: true }, tail],
    });
    const unmarked = creature('Serra Ascendant', {
      abilities: [{ ...head, printedStaticRunLength: 2 }, tail],
    });
    expect(renderOracleText(merged)).toBe(
      'As long as you have 30 or more life, this creature gets +5/+5 and has flying.',
    );
    expect(renderOracleText(unmarked)).toBe(
      'As long as you have 30 or more life, this creature gets +5/+5.\nAs long as you have 30 or more life, this creature has flying.',
    );
  });
});

describe('Elixir wording', () => {
  it('prints this artifact when the shuffle names its source that way', () => {
    const elixir = (reference: object) =>
      parseCard({
        kind: 'artifact',
        id: 'tst-elixir',
        name: 'Elixir of Immortality',
        rarity: 'uncommon',
        set: SET,
        colors: [],
        manaCost: { generic: 1 },
        abilities: [
          {
            kind: 'activated',
            cost: { mana: { generic: 2 }, tapSelf: true, sacrificeSelf: false },
            effects: [
              { kind: 'gainLife', amount: 5, target: { kind: 'noTarget' } },
              { kind: 'shuffleGraveyardIntoLibrary', includeSelf: true, ...reference },
            ],
          },
        ],
      });
    expect(renderOracleText(elixir({}))).toBe(
      "{2}, {T}: You gain 5 life. Shuffle this permanent and your graveyard into their owner's library.",
    );
    expect(renderOracleText(elixir({ printedSourceReference: 'thisArtifact' }))).toBe(
      "{2}, {T}: You gain 5 life. Shuffle this artifact and your graveyard into their owner's library.",
    );
  });
});

describe('overload reminder', () => {
  it('prints the parenthetical only when requested', () => {
    const spasm = (extra: object) =>
      parseCard({
        kind: 'instant',
        id: 'tst-spasm',
        name: 'Street Spasm',
        rarity: 'uncommon',
        set: SET,
        colors: ['R'],
        manaCost: { R: 1, hasX: true },
        effects: [
          {
            kind: 'dealDamage',
            amount: { kind: 'chosenX' },
            target: {
              kind: 'targetCreatureYouDontControl',
              restriction: { kind: 'withoutKeyword', keyword: 'flying' },
            },
          },
        ],
        overload: {
          cost: { R: 2, hasX: true },
          xSymbols: 2,
          effects: [
            {
              kind: 'dealDamage',
              amount: { kind: 'chosenX' },
              scope: 'permanentsYouDontControl',
              scopeFilter: { cardTypes: ['creature'], excludeKeywords: ['flying'] },
              target: { kind: 'noTarget' },
            },
          ],
        },
        ...extra,
      });
    const plain = renderOracleText(spasm({}));
    expect(plain.endsWith('Overload {X}{X}{R}{R}')).toBe(true);
    expect(renderOracleText(spasm({ printedOverloadReminder: true }))).toBe(
      `${plain} (You may cast this spell for its overload cost. If you do, change "target" in its text to "each.")`,
    );
  });
});

describe('exalted reminders', () => {
  it('glosses a granted exalted only when the static asks', () => {
    const lord = (extra: object) =>
      creature('Sublime Archangel', {
        printedKeywordReminders: ['exalted'],
        abilities: [
          exaltedTrigger,
          {
            kind: 'static',
            scope: 'otherCreaturesYouControl',
            subtype: null,
            modification: { kind: 'grantTriggeredAbility', ability: exaltedTrigger },
            ...extra,
          },
        ],
      });
    expect(renderOracleText(lord({}))).toBe(
      'Exalted (Whenever a creature you control attacks alone, that creature gets +1/+1 until end of turn.)\nOther creatures you control have exalted.',
    );
    expect(renderOracleText(lord({ printedReminder: true }))).toBe(
      'Exalted (Whenever a creature you control attacks alone, that creature gets +1/+1 until end of turn.)\nOther creatures you control have exalted. (If a creature has multiple instances of exalted, each triggers separately.)',
    );
  });

  it('glosses exalted on a land', () => {
    const land = (extra: object) =>
      parseCard({
        kind: 'land',
        id: 'tst-cathedral',
        name: 'Cathedral of War',
        rarity: 'uncommon',
        set: SET,
        producesMana: [],
        abilities: [exaltedTrigger],
        ...extra,
      });
    expect(renderOracleText(land({}))).toBe('Exalted');
    expect(renderOracleText(land({ printedKeywordReminders: ['exalted'] }))).toBe(
      'Exalted (Whenever a creature you control attacks alone, that creature gets +1/+1 until end of turn.)',
    );
  });
});

describe('hybrid reminder row', () => {
  it('stays out of the rules text unless the row flag is set', () => {
    const militant = (extra: object) =>
      creature('Dryad Militant', {
        colors: ['G', 'W'],
        manaCost: { hybrid: { 'G/W': 1 } },
        subtypes: ['Dryad', 'Soldier'],
        abilities: [],
        printedHybridManaReminder: true,
        ...extra,
      });
    expect(renderOracleText(militant({}))).toBe('');
    expect(renderOracleText(militant({ printedHybridManaReminderRow: true }))).toBe(
      '({G/W} can be paid with either {G} or {W}.)',
    );
    expect(() =>
      militant({ printedHybridManaReminder: undefined, printedHybridManaReminderRow: true }),
    ).toThrow();
  });
});

describe('this creature in activations, entry rows and replacements', () => {
  it('prints Ancient Hellkite and Protean Hydra with the flag', () => {
    const hellkite = (reference: object) =>
      creature('Ancient Hellkite', {
        colors: ['R'],
        manaCost: { generic: 4, R: 3 },
        subtypes: ['Dragon'],
        power: 6,
        toughness: 6,
        abilities: [
          {
            kind: 'activated',
            cost: { mana: { R: 1 }, tapSelf: false, sacrificeSelf: false },
            effects: [
              { kind: 'dealDamage', amount: 1, target: { kind: 'targetCreatureDefendingPlayerControls' } },
            ],
            activateOnlyWhileAttacking: true,
            ...reference,
          },
        ],
      });
    expect(renderOracleText(hellkite({}))).toBe(
      '{R}: Ancient Hellkite deals 1 damage to target creature defending player controls. Activate only if Ancient Hellkite is attacking.',
    );
    expect(renderOracleText(hellkite({ printedSourceReference: 'thisCreature' }))).toBe(
      '{R}: This creature deals 1 damage to target creature defending player controls. Activate only if this creature is attacking.',
    );

    const hydra = (flags: object, staticFlags: object) =>
      creature('Protean Hydra', {
        colors: ['G'],
        manaCost: { G: 1, hasX: true },
        subtypes: ['Hydra'],
        power: 0,
        toughness: 0,
        entryReplacement: {
          kind: 'entersWithCounters',
          counter: 'plusOnePlusOne',
          count: { kind: 'chosenX' },
        },
        abilities: [
          {
            kind: 'static',
            scope: 'self',
            subtype: null,
            modification: { kind: 'preventDamageToSelfAndRemoveCounters', counter: 'plusOnePlusOne' },
            ...staticFlags,
          },
        ],
        ...flags,
      });
    expect(renderOracleText(hydra({}, {}))).toBe(
      'Protean Hydra enters with X +1/+1 counters on it.\nIf damage would be dealt to Protean Hydra, prevent that damage and remove that many +1/+1 counters from it.',
    );
    expect(
      renderOracleText(
        hydra({ printedEntryReference: 'thisCreature' }, { printedSubjectReference: 'thisCreature' }),
      ),
    ).toBe(
      'This creature enters with X +1/+1 counters on it.\nIf damage would be dealt to this creature, prevent that damage and remove that many +1/+1 counters from it.',
    );
  });
});
