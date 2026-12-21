// @vitest-environment jsdom
/**
 * Calibrated starter-40 Limited deck suggestions (`externalRatingsForSet` ->
 * `suggestSelection` -> `resuggest` -> `DraftGame` / `SupremeDraftGame` /
 * `legalBotDraftDeck`).
 */
import { createElement as h } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, within } from '@testing-library/react';
import type { Card, CardInput, Color } from '@mtg/dsl';
import { isLand, parseCard } from '@mtg/dsl';
import type { DraftPick, HumanDraftProgress, SupremeDraftProgress } from '@mtg/draft-export';
import { communityRatingsForSet } from '../../src/lab/community-ratings';
import { DraftGame, SupremeDraftGame, legalBotDraftDeck } from '../../src/routes/draft/DraftGame';
import { writePickSplit } from '../../src/routes/draft/pick-split';
import { kernelSplitKey } from '../../src/routes/draft/DraftGame';
import {
  externalRatingsForPool,
  externalRatingsForSet,
  resuggest,
  suggestSelection,
} from '../../src/routes/play/sealed';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

function m12Creature(
  id: string,
  name: string,
  collectorNumber: number,
  manaCost: Extract<CardInput, { kind: 'creature' }>['manaCost'],
  colors: readonly Color[],
  power: number,
  toughness: number,
  extra: Partial<Extract<CardInput, { kind: 'creature' }>> = {},
): Card {
  return parseCard({
    kind: 'creature',
    id,
    name,
    rarity: 'common',
    set: { code: 'M12', collectorNumber },
    manaCost,
    colors,
    power,
    toughness,
    ...extra,
  } as CardInput);
}

function makeM12Pool(): readonly Card[] {
  return [
    // Unplayable traps in M12 (<= 1.0) sitting at the front of the pool
    parseCard({
      kind: 'artifact',
      id: 'm12-211-krakens-eye',
      name: "Kraken's Eye",
      rarity: 'uncommon',
      set: { code: 'M12', collectorNumber: 211 },
      manaCost: { generic: 2 },
      colors: [],
      abilities: [
        {
          kind: 'triggered',
          condition: 'aPlayerCastsBlueSpell',
          optional: true,
          effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
        },
      ],
    }),
    parseCard({
      kind: 'instant',
      id: 'm12-4-angels-mercy',
      name: "Angel's Mercy",
      rarity: 'common',
      set: { code: 'M12', collectorNumber: 4 },
      manaCost: { generic: 2, W: 2 },
      colors: ['W'],
      effects: [{ kind: 'gainLife', amount: 7, target: { kind: 'noTarget' } }],
    }),
    // Red/White M12 pool with Inferno Titan (4.75) and real playables across curve
    m12Creature('m12-146-inferno-titan', 'Inferno Titan', 146, { generic: 4, R: 2 }, ['R'], 6, 6, {
      rarity: 'mythic',
      abilities: [
        {
          kind: 'activated',
          cost: { mana: { R: 1 } },
          effects: [{ kind: 'pumpUntilEndOfTurn', power: 1, toughness: 0, target: { kind: 'selfCreature' } }],
        },
        {
          kind: 'triggered',
          condition: 'selfEntersOrAttacks',
          effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
        },
      ],
    }),
    parseCard({
      kind: 'instant',
      id: 'm12-145-incinerate',
      name: 'Incinerate',
      rarity: 'common',
      set: { code: 'M12', collectorNumber: 145 },
      manaCost: { generic: 1, R: 1 },
      colors: ['R'],
      effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
    }),
    parseCard({
      kind: 'instant',
      id: 'm12-154-shock',
      name: 'Shock',
      rarity: 'common',
      set: { code: 'M12', collectorNumber: 154 },
      manaCost: { R: 1 },
      colors: ['R'],
      effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
    }),
    parseCard({
      kind: 'enchantment',
      id: 'm12-27-oblivion-ring',
      name: 'Oblivion Ring',
      rarity: 'uncommon',
      set: { code: 'M12', collectorNumber: 27 },
      manaCost: { generic: 2, W: 1 },
      colors: ['W'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [{ kind: 'exileTarget', target: { kind: 'targetNonlandPermanentYouDontControl' } }],
        },
      ],
    }),
    m12Creature('m12-33-serra-angel', 'Serra Angel', 33, { generic: 3, W: 2 }, ['W'], 4, 4, {
      rarity: 'uncommon',
      keywords: ['flying', 'vigilance'],
    }),
    m12Creature('m12-38-stormfront-pegasus', 'Stormfront Pegasus', 38, { generic: 1, W: 1 }, ['W'], 2, 1, {
      keywords: ['flying'],
    }),
    m12Creature('m12-18-gideons-loyal-lawkeeper', "Gideon's Lawkeeper", 18, { W: 1 }, ['W'], 1, 1),
    m12Creature('m12-16-elite-vanguard', 'Elite Vanguard', 16, { W: 1 }, ['W'], 2, 1, {
      rarity: 'uncommon',
    }),
    m12Creature('m12-19-griffin-rider', 'Griffin Rider', 19, { generic: 1, W: 1 }, ['W'], 1, 1),
    m12Creature('m12-20-griffin-sentinel', 'Griffin Sentinel', 20, { generic: 2, W: 1 }, ['W'], 1, 3, {
      keywords: ['flying', 'vigilance'],
    }),
    m12Creature('m12-32-peregrine-griffin', 'Peregrine Griffin', 32, { generic: 4, W: 1 }, ['W'], 2, 4, {
      keywords: ['flying', 'firstStrike'],
    }),
    m12Creature('m12-34-siege-mastodon', 'Siege Mastodon', 34, { generic: 4, W: 1 }, ['W'], 3, 5),
    m12Creature('m12-12-benalish-veteran', 'Benalish Veteran', 12, { generic: 2, W: 1 }, ['W'], 2, 2),
    m12Creature('m12-3-alaborn-cavalier', 'Assault Griffin', 11, { generic: 3, W: 1 }, ['W'], 3, 2, {
      keywords: ['flying'],
    }),
    m12Creature('m12-8-armored-warhorse-1', 'Armored Warhorse', 8, { W: 2 }, ['W'], 2, 3),
    m12Creature('m12-8-armored-warhorse-2', 'Armored Warhorse', 8, { W: 2 }, ['W'], 2, 3),
    m12Creature('m12-122-blood-ogre', 'Blood Ogre', 122, { generic: 2, R: 1 }, ['R'], 2, 2, {
      keywords: ['firstStrike'],
    }),
    m12Creature('m12-129-crimson-mage', 'Crimson Mage', 129, { generic: 1, R: 1 }, ['R'], 2, 1),
    m12Creature('m12-141-goblin-piker-1', 'Goblin Piker', 141, { generic: 1, R: 1 }, ['R'], 2, 1),
    m12Creature('m12-141-goblin-piker-2', 'Goblin Piker', 141, { generic: 1, R: 1 }, ['R'], 2, 1),
    m12Creature('m12-142-gorehorn-minotaurs', 'Gorehorn Minotaurs', 142, { generic: 2, R: 2 }, ['R'], 3, 3),
    m12Creature('m12-124-canyon-minotaur', 'Canyon Minotaur', 124, { generic: 3, R: 1 }, ['R'], 3, 3),
    m12Creature('m12-135-fiery-hellhound', 'Fiery Hellhound', 135, { generic: 1, R: 2 }, ['R'], 2, 2),
    m12Creature('m12-160-volcanic-dragon', 'Volcanic Dragon', 160, { generic: 4, R: 2 }, ['R'], 4, 4, {
      rarity: 'uncommon',
      keywords: ['flying', 'haste'],
    }),
    m12Creature('m12-139-goblin-arsonist', 'Goblin Arsonist', 139, { R: 1 }, ['R'], 1, 1),
    m12Creature('m12-176-giant-spider', 'Giant Spider', 176, { generic: 3, G: 1 }, ['G'], 2, 4, {
      keywords: ['reach'],
    }),
    m12Creature('m12-191-runeclaw-bear', 'Runeclaw Bear', 191, { generic: 1, G: 1 }, ['G'], 2, 2),
  ];
}

interface ElementLike {
  readonly textContent: string | null;
  querySelector(selector: string): ElementLike | null;
}

function asElement(value: unknown): ElementLike {
  return value as ElementLike;
}

function makeM12Draft(seed: string, pool: readonly Card[]): HumanDraftProgress {
  const picks: DraftPick[] = pool.map((card, at) => ({
    round: 1 + Math.floor(at / 14),
    pickNumber: 1 + (at % 14),
    seat: 0,
    card,
    packSize: 14 - (at % 14),
    openedBy: 0,
  }));
  return {
    seed,
    humanSeat: 0,
    picks: pool.map((card) => card.id),
    seats: [
      { seat: 0, picks },
      { seat: 1, picks },
    ],
    rounds: 3,
    directions: [],
    ratings: [],
    botPolicy: 'native-deck-conditioned/v1',
    nextPick: null,
    result: null,
  };
}

function makeM12Supreme(seed: string, pool: readonly Card[]): SupremeDraftProgress {
  return {
    seed,
    totalPacks: 18,
    picksPerPack: 2,
    totalPicks: 36,
    picks: pool.map((card) => card.id),
    picked: pool.map((card, at) => ({
      round: 1 + Math.floor(at / 2),
      pickNumber: 1 + (at % 2),
      seat: 0,
      card,
      packSize: 15 - (at % 2),
      openedBy: 0,
    })),
    pool,
    ratings: [],
    nextPick: null,
    complete: true,
  };
}

describe('calibrated starter-40 suggestions using staged community/17Lands ratings', () => {
  it('resolves M12 and KTK external ratings accurately', () => {
    const m12 = externalRatingsForSet('m12');
    expect(m12).toBeDefined();
    expect(m12?.get("kraken's eye")).toBe(0.65);
    expect(m12?.get('inferno titan')).toBe(4.75);
    expect(m12?.size).toBe(communityRatingsForSet('M12')?.byName.size);

    const ktk = externalRatingsForSet('KTK');
    expect(ktk).toBeDefined();
    expect(ktk?.get('wingmate roc')).toBeGreaterThanOrEqual(4.9);
    // Under-sampled in 17Lands but preserved from communityRatingsForSet
    expect(ktk?.get('lens of clarity')).toBeLessThanOrEqual(1.0);

    expect(externalRatingsForSet('UNKNOWN_SET')).toBeUndefined();
    expect(externalRatingsForPool(makeM12Pool(), null)?.get("kraken's eye")).toBe(0.65);
  });

  it("suggestSelection, resuggest, and legalBotDraftDeck keep Inferno Titan and cut Kraken's Eye in M12", () => {
    const pool = makeM12Pool();

    const chosen = suggestSelection(pool, pool);
    const chosenNames = chosen.map((idx) => pool[idx]!.name);
    expect(chosen).toHaveLength(23);
    expect(chosenNames).toContain('Inferno Titan');
    expect(chosenNames).not.toContain("Kraken's Eye");
    expect(chosenNames).not.toContain("Angel's Mercy");

    // Inferred from pool when set is omitted
    const chosenNoSet = suggestSelection(pool, null);
    expect(chosenNoSet).toEqual(chosen);

    const rebuilt = resuggest({
      pool,
      chosen: [0, 1],
      basics: null,
      set: pool,
      foils: null,
    });
    expect(rebuilt.chosen).toEqual(chosen);

    const botDeck = legalBotDraftDeck(pool, pool);
    expect(botDeck).toHaveLength(40);
    expect(botDeck.filter((card) => !isLand(card))).toHaveLength(23);
    const botNames = botDeck.map((card) => card.name);
    expect(botNames).toContain('Inferno Titan');
    expect(botNames).not.toContain("Kraken's Eye");
    expect(botNames).not.toContain("Angel's Mercy");
  });

  it('opens DraftGame and SupremeDraftGame with calibrated M12 starter-40 and rating source intact', () => {
    const pool = makeM12Pool();

    const draftSeed = 'lab/test/m12-calibrated-draft';
    const draft = makeM12Draft(draftSeed, pool);
    writePickSplit(kernelSplitKey(draftSeed), []);
    const draftView = render(h(DraftGame, { draft, set: pool }));
    const draftRoot = asElement(draftView.container);
    const draftDeckPane = draftRoot.querySelector('[data-pane="deck"]');
    const draftPoolPane = draftRoot.querySelector('[data-pane="pool"]');
    expect(draftDeckPane).not.toBeNull();
    expect(draftPoolPane).not.toBeNull();

    expect(within(draftDeckPane as never).getByText('Inferno Titan')).toBeTruthy();
    expect(within(draftDeckPane as never).queryByText("Kraken's Eye")).toBeNull();
    expect(within(draftPoolPane as never).getByText("Kraken's Eye")).toBeTruthy();
    expect(draftRoot.textContent).toContain('Draftmancer / CubeCobra Elo (Limited-calibrated)');
    cleanup();

    const supremeSeed = 'lab/test/m12-calibrated-supreme';
    const supreme = makeM12Supreme(supremeSeed, pool);
    writePickSplit(kernelSplitKey(supremeSeed), []);
    const supremeView = render(h(SupremeDraftGame, { supreme, set: pool }));
    const supremeRoot = asElement(supremeView.container);
    const supremeDeckPane = supremeRoot.querySelector('[data-pane="deck"]');
    const supremePoolPane = supremeRoot.querySelector('[data-pane="pool"]');
    expect(supremeDeckPane).not.toBeNull();
    expect(supremePoolPane).not.toBeNull();

    expect(within(supremeDeckPane as never).getByText('Inferno Titan')).toBeTruthy();
    expect(within(supremeDeckPane as never).queryByText("Kraken's Eye")).toBeNull();
    expect(within(supremePoolPane as never).getByText("Kraken's Eye")).toBeTruthy();
    expect(supremeRoot.textContent).toContain('Draftmancer / CubeCobra Elo (Limited-calibrated)');
  });

  it('keeps both Samut, Voice of Dissent copies in an akh-hou RG draft pool while leaving off-color cast spells in the sideboard', () => {
    const samut1 = parseCard({
      kind: 'creature',
      id: 'akh-205-samut-1',
      name: 'Samut, Voice of Dissent',
      rarity: 'mythic',
      set: { code: 'AKH', collectorNumber: 205 },
      supertypes: ['legendary'],
      subtypes: ['Human', 'Warrior'],
      manaCost: { generic: 3, R: 1, G: 1 },
      colors: ['R', 'G'],
      power: 3,
      toughness: 4,
      keywords: ['vigilance', 'haste'],
      keywordAbilities: [{ kind: 'flash' }, { kind: 'doubleStrike' }],
      abilities: [
        {
          kind: 'static',
          scope: 'otherCreaturesYouControl',
          modification: { kind: 'grantKeyword', keyword: 'haste' },
        },
        {
          kind: 'activated',
          cost: { mana: { W: 1 }, tapSelf: true },
          effects: [{ kind: 'untapPermanent', target: { kind: 'targetCreature' } }],
        },
      ],
    } satisfies CardInput);
    const samut2 = parseCard({
      ...samut1,
      id: 'akh-205-samut-2',
    } as CardInput);
    const samutWalker = parseCard({
      kind: 'planeswalker',
      id: 'hou-144-samut-tested',
      name: 'Samut, the Tested',
      rarity: 'mythic',
      set: { code: 'HOU', collectorNumber: 144 },
      supertypes: ['legendary'],
      subtypes: ['Samut'],
      manaCost: { generic: 2, R: 1, G: 1 },
      colors: ['R', 'G'],
      startingLoyalty: 4,
      abilities: [
        {
          kind: 'activated',
          loyaltyCost: 1,
          cost: { mana: {} },
          effects: [
            {
              kind: 'grantKeywordUntilEndOfTurn',
              keyword: 'doubleStrike',
              target: { kind: 'targetCreature' },
            },
          ],
        },
        {
          kind: 'activated',
          loyaltyCost: -2,
          cost: { mana: {} },
          effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'targetCreature' } }],
        },
      ],
    } satisfies CardInput);
    const appealAuthority = parseCard({
      kind: 'sorcery',
      id: 'hou-152-appeal',
      name: 'Appeal // Authority',
      rarity: 'uncommon',
      set: { code: 'HOU', collectorNumber: 152 },
      manaCost: { generic: 1, W: 1, G: 1 },
      colors: ['W', 'G'],
      splitSpell: {
        aftermath: true,
        faces: [
          {
            kind: 'sorcery',
            name: 'Appeal',
            manaCost: { G: 1 },
            colors: ['G'],
            effects: [
              { kind: 'pumpUntilEndOfTurn', power: 1, toughness: 1, target: { kind: 'targetCreature' } },
            ],
          },
          {
            kind: 'sorcery',
            name: 'Authority',
            manaCost: { generic: 1, W: 1 },
            colors: ['W'],
            effects: [{ kind: 'tapPermanent', target: { kind: 'targetCreature' } }],
          },
        ],
      },
    } satisfies CardInput);
    const riverHoopoe = parseCard({
      kind: 'creature',
      id: 'hou-143-hoopoe',
      name: 'River Hoopoe',
      rarity: 'uncommon',
      set: { code: 'HOU', collectorNumber: 143 },
      manaCost: { U: 1, G: 1 },
      colors: ['U', 'G'],
      power: 1,
      toughness: 3,
      keywords: ['flying'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: { generic: 3, U: 1, G: 1 } },
          effects: [
            { kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } },
            { kind: 'drawCards', count: 1, target: { kind: 'noTarget' } },
          ],
        },
      ],
    } satisfies CardInput);

    const rgCard = (id: string, name: string, num: number, color: 'R' | 'G', mv: number): Card =>
      parseCard({
        kind: 'creature',
        id,
        name,
        rarity: 'common',
        set: { code: 'AKH', collectorNumber: num },
        manaCost: color === 'R' ? { generic: mv - 1, R: 1 } : { generic: mv - 1, G: 1 },
        colors: [color],
        power: Math.max(2, mv),
        toughness: Math.max(2, mv),
      } satisfies CardInput);

    const pool: readonly Card[] = [
      appealAuthority,
      riverHoopoe,
      samut1,
      samut2,
      samutWalker,
      ...Array.from({ length: 12 }, (_unused, i) =>
        rgCard(`akh-r-${String(i)}`, `Khenra Striker ${String(i)}`, 110 + i, 'R', 2 + (i % 3)),
      ),
      ...Array.from({ length: 12 }, (_unused, i) =>
        rgCard(`akh-g-${String(i)}`, `Naga Brute ${String(i)}`, 150 + i, 'G', 2 + (i % 3)),
      ),
    ];

    const chosen = suggestSelection(pool, pool);
    const chosenIds = chosen.map((idx) => pool[idx]!.id);
    expect(chosen).toHaveLength(23);
    expect(chosenIds).toContain('akh-205-samut-1');
    expect(chosenIds).toContain('akh-205-samut-2');
    expect(chosenIds).toContain('hou-144-samut-tested');
    expect(chosenIds).not.toContain('hou-152-appeal');
    expect(chosenIds).not.toContain('hou-143-hoopoe');

    const rebuilt = resuggest({ pool, chosen: [0, 1], basics: null, set: pool, foils: null });
    expect(rebuilt.chosen).toEqual(chosen);

    const botDeck = legalBotDraftDeck(pool, pool);
    expect(botDeck).toHaveLength(40);
    const botIds = botDeck.map((card) => card.id);
    expect(botIds).toContain('akh-205-samut-1');
    expect(botIds).toContain('akh-205-samut-2');
    expect(botIds).toContain('hou-144-samut-tested');
    expect(botIds).not.toContain('hou-152-appeal');
    expect(botIds).not.toContain('hou-143-hoopoe');
    expect(
      botDeck
        .filter((card) => isLand(card))
        .every((land) => land.name === 'Mountain' || land.name === 'Forest'),
    ).toBe(true);
  });
});
