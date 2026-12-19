import { describe, expect, it } from 'vitest';
import { EffectSchema, ModelEffectSchema, renderOracleText, safeParseCard } from '@mtg/dsl';

const base = { id: 'tst-1', name: 'Probe', rarity: 'common', set: { code: 'TST', collectorNumber: 1 } };
const spell = (effects: readonly object[]) =>
  ({ ...base, kind: 'sorcery', manaCost: { generic: 2, U: 1 }, colors: ['U'], effects }) as const;
const creatureWith = (effects: readonly object[]) => ({
  ...base,
  kind: 'creature',
  manaCost: { generic: 1, U: 1 },
  colors: ['U'],
  power: 1,
  toughness: 1,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 0 }, tapSelf: true, sacrificeSelf: false },
      effects,
    },
  ],
});
const render = (input: object): string => {
  const parsed = safeParseCard(input);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.violations));
  return renderOracleText(parsed.card);
};
const refused = (input: object, path: string) => {
  const parsed = safeParseCard(input);
  expect(parsed.ok).toBe(false);
  if (!parsed.ok) expect(parsed.violations.map((v) => v.path)).toContain(path);
};

describe('text-only effect forms printed exactly as the source prints them', () => {
  const sleep = {
    kind: 'tapPermanent',
    target: { kind: 'targetPlayer' },
    scope: 'creaturesThatPlayerControls',
    doesNotUntap: true,
  };
  const tutor = { kind: 'searchLibrary', filter: {}, destination: 'hand' };
  const siren = { kind: 'attacksYouThisTurnIfAble', target: { kind: 'targetCreatureYouDontControl' } };
  const treason = [
    { kind: 'gainControlUntilEndOfTurn', target: { kind: 'targetCreature' } },
    { kind: 'untapPermanent', target: { kind: 'thatCreature' } },
    { kind: 'grantKeywordUntilEndOfTurn', keyword: 'haste', target: { kind: 'thatCreature' } },
  ];
  const stampedeGrant = {
    kind: 'grantKeywordUntilEndOfTurn',
    keyword: 'trample',
    target: { kind: 'noTarget' },
    scope: 'permanentsYouControl',
    scopeFilter: { cardTypes: ['creature'] },
  };
  const greatest = { kind: 'greatestPowerAmong', among: { cardTypes: ['creature'] } };
  const stampedePump = {
    kind: 'pumpUntilEndOfTurn',
    power: greatest,
    toughness: greatest,
    target: { kind: 'noTarget' },
    scope: 'permanentsYouControl',
    scopeFilter: { cardTypes: ['creature'] },
  };

  it('keeps the default text of every form', () => {
    expect(render(spell([sleep]))).toBe(
      "Tap all creatures target player controls. Those creatures don't untap during their controller's next untap step.",
    );
    expect(render(spell([tutor]))).toBe(
      'Search your library for a card, put it into your hand, then shuffle.',
    );
    expect(render(creatureWith([siren]))).toBe(
      "{T}: Target creature you don't control attacks you this turn if able.",
    );
    expect(render(spell(treason))).toBe(
      'Gain control of target creature until end of turn. Untap that creature. That creature gains haste until end of turn.',
    );
    expect(render(spell([stampedeGrant, stampedePump]))).toBe(
      'Creatures you control gain trample until end of turn. Creatures you control get +X/+X until end of turn, where X is the greatest power among creatures you control.',
    );
  });

  it('prints each source wording only when its field is set', () => {
    expect(render(spell([{ ...sleep, printedStasisController: 'thatPlayer' }]))).toBe(
      "Tap all creatures target player controls. Those creatures don't untap during that player's next untap step.",
    );
    expect(render(spell([{ ...tutor, printedThatCard: true }]))).toBe(
      'Search your library for a card, put that card into your hand, then shuffle.',
    );
    expect(render(spell([{ ...tutor, destination: 'battlefieldTapped', printedThatCard: true }]))).toBe(
      'Search your library for a card, put that card onto the battlefield tapped, then shuffle.',
    );
    expect(render(creatureWith([{ ...siren, printedOpponentControls: true }]))).toBe(
      '{T}: Target creature an opponent controls attacks you this turn if able.',
    );
    expect(
      render(
        spell(
          treason.map((e) =>
            e.kind === 'grantKeywordUntilEndOfTurn'
              ? { ...e, printedSubject: 'it', printedReminder: 'standard' }
              : e,
          ),
        ),
      ),
    ).toBe(
      'Gain control of target creature until end of turn. Untap that creature. It gains haste until end of turn. (It can attack and {T} this turn.)',
    );
    expect(render(spell([{ ...stampedeGrant, printedJoinedBeforePump: true }, stampedePump]))).toBe(
      'Until end of turn, creatures you control gain trample and get +X/+X, where X is the greatest power among creatures you control.',
    );
  });

  it('refuses each field outside the one shape that can print it', () => {
    refused(
      spell([{ ...sleep, doesNotUntap: undefined, printedStasisController: 'thatPlayer' }]),
      'effects[0].printedStasisController',
    );
    refused(
      spell([
        {
          ...sleep,
          scope: undefined,
          target: { kind: 'targetCreature' },
          printedStasisController: 'thatPlayer',
        },
      ]),
      'effects[0].printedStasisController',
    );
    for (const odd of [
      { anyNumber: true, destination: 'exile' },
      { destination: 'libraryTop' },
      { searcher: 'eachPlayer' },
      { destination: 'exile' },
    ])
      refused(spell([{ ...tutor, ...odd, printedThatCard: true }]), 'effects[0].printedThatCard');
    refused(
      creatureWith([
        {
          kind: 'attacksYouThisTurnIfAble',
          target: { kind: 'targetCreature' },
          printedOpponentControls: true,
        },
      ]),
      'abilities[0].effects[0].printedOpponentControls',
    );
    refused(
      spell([
        {
          kind: 'grantKeywordUntilEndOfTurn',
          keyword: 'haste',
          target: { kind: 'targetCreature' },
          printedSubject: 'it',
        },
      ]),
      'effects[0].printedSubject',
    );
    refused(
      spell([{ ...stampedeGrant, printedJoinedBeforePump: true }]),
      'effects[0].printedJoinedBeforePump',
    );
    refused(
      spell([stampedePump, { ...stampedeGrant, printedJoinedBeforePump: true }]),
      'effects[1].printedJoinedBeforePump',
    );
    refused(
      spell([{ ...stampedeGrant, printedJoinedBeforePump: true, printedReminder: 'standard' }, stampedePump]),
      'effects[0].printedJoinedBeforePump',
    );
    refused(
      spell([
        { ...stampedeGrant, printedJoinedBeforePump: true },
        { ...stampedePump, scope: 'creaturesThatPlayerControls', target: { kind: 'targetPlayer' } },
      ]),
      'effects[0].printedJoinedBeforePump',
    );
    refused(
      spell([
        { ...stampedeGrant, printedJoinedBeforePump: true },
        {
          ...stampedePump,
          power: {
            kind: 'ratePer',
            rate: 1,
            each: { kind: 'countMatching', filter: { subtypes: ['Swamp'] } },
          },
          toughness: {
            kind: 'ratePer',
            rate: 1,
            each: { kind: 'countMatching', filter: { subtypes: ['Swamp'] } },
          },
        },
      ]),
      'effects[0].printedJoinedBeforePump',
    );
  });

  it('keeps the generator and model vocabularies closed to every field', () => {
    const forms = [
      { ...sleep, printedStasisController: 'thatPlayer' },
      { ...tutor, printedThatCard: true },
      { ...siren, printedOpponentControls: true },
      { ...treason[2], printedSubject: 'it' },
      { ...stampedeGrant, printedJoinedBeforePump: true },
    ];
    for (const form of forms) {
      expect(EffectSchema.safeParse(form).success).toBe(false);
      expect(ModelEffectSchema.safeParse(form).success).toBe(false);
    }
  });
});

describe('the retained creature printed as it after a control change', () => {
  const trample = (extra: object) => ({
    kind: 'grantKeywordUntilEndOfTurn',
    keyword: 'trample',
    additionalKeywords: ['haste'],
    target: { kind: 'thatCreature' },
    ...extra,
  });
  const blood = (untap: object, grant: object) => [
    { kind: 'gainControlUntilEndOfTurn', target: { kind: 'targetCreature' } },
    { kind: 'untapPermanent', target: { kind: 'thatCreature' }, ...untap },
    trample(grant),
  ];

  it('prints the plain wording by default and the source wording with both fields', () => {
    expect(render(spell(blood({}, {})))).toBe(
      'Gain control of target creature until end of turn. Untap that creature. That creature gains trample and haste until end of turn.',
    );
    expect(render(spell(blood({ printedSubject: 'it' }, { printedSubject: 'it' })))).toBe(
      'Gain control of target creature until end of turn. Untap it. It gains trample and haste until end of turn.',
    );
  });

  it('refuses the untap pronoun on any other target and keeps it closed to the generator', () => {
    refused(
      spell([{ kind: 'untapPermanent', target: { kind: 'targetCreature' }, printedSubject: 'it' }]),
      'effects[0].printedSubject',
    );
    const form = { kind: 'untapPermanent', target: { kind: 'thatCreature' }, printedSubject: 'it' };
    expect(EffectSchema.safeParse(form).success).toBe(false);
    expect(ModelEffectSchema.safeParse(form).success).toBe(false);
  });
});
