// @vitest-environment jsdom
import { createElement as h } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { basicLand, formatManaCost, mana, parseCard } from '@mtg/dsl';
import { pendingDecision, reduce, scenario } from '@mtg/kernel';
import type { Action, Decision } from '@mtg/kernel';
import { Battlefield, permanentMarks } from '../../src/board/Battlefield';
import { ZoneBrowser } from '../../src/board/ZoneBrowser';
import { Card, faceAccessibleName, faceDetailText } from '../../src/card/Card';
import { ManaPips } from '../../src/card/ManaPips';
import { costPips, pipToken } from '../../src/card/anatomy';
import { castPlansFor } from '../../src/routes/play/cast';
import { FullCardView, ReadCard } from '../../src/routes/play/full-view';
import { findInspected } from '../../src/routes/play/inspect';
import { boardPosition } from '../../src/routes/play/position';
import { buildPrompt } from '../../src/routes/play/prompt';
import { stepPlansFor, stepStage } from '../../src/routes/play/steps';

afterEach(cleanup);

const NAMES = ['You', 'Bot'] as const;

interface DomRoot {
  querySelector(selector: string): DomElement | null;
  querySelectorAll(selector: string): ArrayLike<DomElement>;
}

interface DomElement {
  readonly textContent: string | null;
  getAttribute(name: string): string | null;
}

function domRoot(container: unknown): DomRoot {
  return container as DomRoot;
}

function makeSplitFuseCard() {
  return parseCard({
    kind: 'instant',
    id: 'ux-split-fuse',
    name: 'Spark // Surge',
    rarity: 'uncommon',
    set: { code: 'TST', collectorNumber: 10 },
    manaCost: mana({ generic: 2, R: 1, U: 1 }),
    colors: ['U', 'R'],
    splitSpell: {
      fuse: true,
      faces: [
        {
          kind: 'instant',
          name: 'Spark',
          manaCost: mana({ generic: 1, R: 1 }),
          colors: ['R'],
          effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'targetCreature' } }],
        },
        {
          kind: 'instant',
          name: 'Surge',
          manaCost: mana({ generic: 1, U: 1 }),
          colors: ['U'],
          effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
        },
      ],
    },
  });
}

function makeAftermathCard() {
  return parseCard({
    kind: 'sorcery',
    id: 'ux-aftermath',
    name: 'Cinder // Ash',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 11 },
    manaCost: mana({ generic: 2, R: 1, B: 1 }),
    colors: ['B', 'R'],
    splitSpell: {
      aftermath: true,
      faces: [
        {
          kind: 'sorcery',
          name: 'Cinder',
          manaCost: mana({ generic: 1, R: 1 }),
          colors: ['R'],
          effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'targetPlayer' } }],
        },
        {
          kind: 'sorcery',
          name: 'Ash',
          manaCost: mana({ generic: 1, B: 1 }),
          colors: ['B'],
          effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
        },
      ],
    },
  });
}

function makeRoomCard() {
  return parseCard({
    kind: 'enchantment',
    id: 'ux-room',
    name: 'Sunlit Study // Moonlit Parlor',
    rarity: 'uncommon',
    set: { code: 'TST', collectorNumber: 12 },
    manaCost: mana({ generic: 3, W: 1, U: 1 }),
    colors: ['W', 'U'],
    subtypes: ['Room'],
    splitRoom: {
      faces: [
        {
          kind: 'enchantment',
          name: 'Sunlit Study',
          manaCost: mana({ generic: 1, W: 1 }),
          colors: ['W'],
          subtypes: ['Room'],
          abilities: [
            {
              kind: 'triggered',
              condition: 'selfEnters',
              effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
            },
          ],
        },
        {
          kind: 'enchantment',
          name: 'Moonlit Parlor',
          manaCost: mana({ generic: 2, U: 1 }),
          colors: ['U'],
          subtypes: ['Room'],
          abilities: [
            {
              kind: 'triggered',
              condition: 'selfEnters',
              effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
            },
          ],
        },
      ],
    },
  });
}

function makeSagaCard() {
  return parseCard({
    kind: 'enchantment',
    id: 'ux-saga',
    name: 'Chronicle of the First Lantern',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 13 },
    manaCost: mana({ generic: 2, W: 1 }),
    colors: ['W'],
    subtypes: ['Saga'],
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'chapter', chapters: [1] },
        effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
      },
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'chapter', chapters: [2] },
        effects: [{ kind: 'scry', count: 2 }],
      },
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'chapter', chapters: [3] },
        effects: [{ kind: 'drawCards', count: 2, target: { kind: 'noTarget' } }],
      },
    ],
  });
}

describe('Split, Fuse, Aftermath, and Room UX', () => {
  it('renders both halves names and mana costs on Card and cycles halves in ReadCard', () => {
    const split = makeSplitFuseCard();
    const { container } = render(h(Card, { card: split, size: 'full' }));
    const halves = domRoot(container).querySelector('.mtg-card__halves');
    expect(halves?.textContent).toContain('Spark');
    expect(halves?.textContent).toContain('Surge');
    expect(halves?.textContent).toContain('Fuse');
    expect(faceDetailText(split)).toContain('Left half: Spark ({1}{R}). Right half: Surge ({1}{U}).');

    cleanup();
    render(h(ReadCard, { inspected: { key: 'split-1', card: split, art: null } }));
    expect(screen.getByRole('group', { name: /Spark \/\/ Surge/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show Spark face of Spark // Surge' }));
    expect(screen.getByRole('group', { name: /^Spark\. Mana cost \{1\}\{R\}/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show Surge face of Spark // Surge' }));
    expect(screen.getByRole('group', { name: /^Surge\. Mana cost \{1\}\{U\}/ })).toBeTruthy();
  });

  it('distinguishes Left, Right, Fuse, Aftermath, and Room doors in prompt labels and details', () => {
    const split = makeSplitFuseCard();
    const aftermath = makeAftermathCard();
    const room = makeRoomCard();
    const bear = parseCard({
      kind: 'creature',
      id: 'ux-target-bear',
      name: 'River Scout',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 1 },
      manaCost: mana({ generic: 1, G: 1 }),
      colors: ['G'],
      subtypes: ['Scout'],
      power: 2,
      toughness: 2,
    });
    const state = scenario({
      hands: [[split, room], []],
      graveyards: [[aftermath], []],
      battlefield: [
        { card: bear, controller: 1 },
        ...Array.from({ length: 4 }, () => ({ card: basicLand('Island', 'TST', 1), controller: 0 as const })),
        ...Array.from({ length: 4 }, () => ({
          card: basicLand('Mountain', 'TST', 2),
          controller: 0 as const,
        })),
        ...Array.from({ length: 4 }, () => ({ card: basicLand('Plains', 'TST', 3), controller: 0 as const })),
        ...Array.from({ length: 4 }, () => ({ card: basicLand('Swamp', 'TST', 4), controller: 0 as const })),
      ],
    }).state;

    const decision = pendingDecision(state)!;
    const prompt = buildPrompt(state, decision, NAMES);
    const labels = prompt.choices.map((c) => `${c.label}${c.detail === null ? '' : ` [${c.detail}]`}`);

    expect(labels.some((line) => line.includes('Cast Spark (Left)'))).toBe(true);
    expect(labels.some((line) => line.includes('Cast Surge (Right)'))).toBe(true);
    expect(
      labels.some((line) => line.includes('Cast Spark // Surge — Fuse') && line.includes('Fuse both halves')),
    ).toBe(true);
    expect(
      labels.some(
        (line) => line.includes('Cast Ash — Aftermath') && line.includes('Aftermath from graveyard'),
      ),
    ).toBe(true);
    expect(labels.some((line) => line.includes('Cast Sunlit Study (Left door)'))).toBe(true);
    expect(labels.some((line) => line.includes('Cast Moonlit Parlor (Right door)'))).toBe(true);

    // Stepwise walk offers visual face choices for split & room cards
    const steps = stepPlansFor(state, decision, NAMES);
    const splitOid = state.players[0].hand[0]!;
    const roomOid = state.players[0].hand[1]!;
    const splitStage = stepStage(steps.get(`obj:${splitOid}`)!, []);
    expect(splitStage?.kind).toBe('ask');
    if (splitStage?.kind === 'ask') {
      expect(splitStage.candidates.map((m) => m.face?.name)).toEqual(['Spark', 'Surge', 'Spark // Surge']);
    }
    const roomStage = stepStage(steps.get(`obj:${roomOid}`)!, []);
    expect(roomStage?.kind).toBe('ask');
    if (roomStage?.kind === 'ask') {
      expect(roomStage.candidates.map((m) => m.face?.name)).toEqual(['Sunlit Study', 'Moonlit Parlor']);
    }

    // Unlocking the second door of a Room on the battlefield names the door & cost
    const castLeftRoom = decision.options.find(
      (opt): opt is Extract<Action, { type: 'castSpell' }> =>
        opt.type === 'castSpell' && opt.oid === roomOid && opt.splitFace === 0,
    )!;
    const afterCast = reduce(state, castLeftRoom).state;
    const afterResolve = reduce(reduce(afterCast, { type: 'passPriority', player: 0 }).state, {
      type: 'passPriority',
      player: 1,
    }).state;
    const afterTrigger = reduce(reduce(afterResolve, { type: 'passPriority', player: 0 }).state, {
      type: 'passPriority',
      player: 1,
    }).state;
    const unlockPrompt = buildPrompt(afterTrigger, pendingDecision(afterTrigger)!, NAMES);
    const unlockChoice = unlockPrompt.choices.find((c) => c.kind === 'unlockDoor');
    expect(unlockChoice?.label).toBe('Unlock Moonlit Parlor (Right door)');
    expect(unlockChoice?.detail).toBe('Pay {2}{U}');
  });
});

describe('Double-Faced Cards & ZoneBrowser FaceFlip', () => {
  it('supports FaceFlip for transforming enchantments, transforming artifacts, adventures, and transformed battlefield permanents', () => {
    const dfcEnchantment = parseCard({
      kind: 'enchantment',
      id: 'ux-dfc-ench',
      name: 'Lantern Oath',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 20 },
      manaCost: mana({ generic: 1, W: 1 }),
      colors: ['W'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 2 }) },
          effects: [{ kind: 'transformSelf', printedSourceReference: 'thisEnchantment' }],
        },
      ],
      backFace: {
        kind: 'creature',
        name: 'Lantern Avatar',
        colors: ['W'],
        subtypes: ['Spirit'],
        power: 4,
        toughness: 4,
        keywords: ['flying'],
      },
    });
    const dfcArtifact = parseCard({
      kind: 'artifact',
      id: 'ux-dfc-art',
      name: 'Clockwork Relic',
      rarity: 'uncommon',
      set: { code: 'TST', collectorNumber: 21 },
      manaCost: mana({ generic: 2 }),
      colors: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 3 }), tapSelf: true },
          effects: [{ kind: 'transformSelf', printedSourceReference: 'thisArtifact' }],
        },
      ],
      backFace: {
        kind: 'land',
        name: 'Clockwork Foundry',
        producesMana: ['C'],
      },
    });
    const adventurer = parseCard({
      kind: 'creature',
      id: 'ux-adv',
      name: 'Tidewalker Scholar',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 22 },
      manaCost: mana({ generic: 2, U: 1 }),
      colors: ['U'],
      subtypes: ['Merfolk', 'Wizard'],
      power: 2,
      toughness: 2,
      adventure: {
        kind: 'instant',
        name: 'Chart the Shallows',
        manaCost: mana({ U: 1 }),
        colors: ['U'],
        effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
      },
    });

    // Transforming enchantment
    render(h(ReadCard, { inspected: { key: 'e1', card: dfcEnchantment, art: null } }));
    fireEvent.click(screen.getByRole('button', { name: 'Show Lantern Avatar face of Lantern Oath' }));
    expect(screen.getByRole('group', { name: /Lantern Avatar/ })).toBeTruthy();
    cleanup();

    // Transforming artifact -> land
    render(h(ReadCard, { inspected: { key: 'a1', card: dfcArtifact, art: null } }));
    fireEvent.click(screen.getByRole('button', { name: 'Show Clockwork Foundry face of Clockwork Relic' }));
    expect(screen.getByRole('group', { name: /Clockwork Foundry/ })).toBeTruthy();
    cleanup();

    // Adventure inspect
    render(
      h(FullCardView, {
        card: { key: 'adv1', card: adventurer, art: null },
        onClose: () => undefined,
        phone: true,
      }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Show Chart the Shallows face of Tidewalker Scholar' }),
    );
    expect(screen.getByRole('group', { name: /Chart the Shallows/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
    cleanup();

    // Already-transformed permanent on the battlefield preserves otherFaces in boardPosition + findInspected
    const base = scenario({
      battlefield: [
        { card: dfcEnchantment, controller: 0 },
        { card: basicLand('Plains', 'TST', 1), controller: 0 },
        { card: basicLand('Plains', 'TST', 1), controller: 0 },
      ],
    }).state;
    const permOid = base.battlefield[0]!;
    const transformDecision = pendingDecision(base)!;
    const activateTransform = transformDecision.options.find(
      (opt) => opt.type === 'activateAbility' && opt.oid === permOid,
    )!;
    const afterActivate = reduce(base, activateTransform).state;
    const afterPass0 = reduce(afterActivate, { type: 'passPriority', player: 0 }).state;
    const transformedState = reduce(afterPass0, { type: 'passPriority', player: 1 }).state;
    const board = boardPosition(transformedState, 0, NAMES);
    const inspected = findInspected(board, String(permOid));
    expect(inspected?.card.name).toBe('Lantern Avatar');
    expect(inspected?.otherFaces?.map((f) => f.name)).toEqual(['Lantern Oath']);

    render(h(ReadCard, { inspected: inspected! }));
    fireEvent.click(screen.getByRole('button', { name: 'Show Lantern Oath face of Lantern Avatar' }));
    expect(screen.getByRole('group', { name: /Lantern Oath/ })).toBeTruthy();
    cleanup();

    // ZoneBrowser preview renders FaceFlip for graveyard split/DFC cards
    const { container: gyContainer } = render(
      h(ZoneBrowser, {
        label: 'Your graveyard',
        cards: [{ key: 'gy-1', card: makeAftermathCard(), art: null }],
        emptyText: 'Empty',
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: /Your graveyard, 1 card/ }));
    const dialog = domRoot(gyContainer).querySelector('.mtg-zone-dialog') as unknown as HTMLElement;
    const flipGy = within(dialog).getByRole('button', {
      name: 'Show Cinder face of Cinder // Ash',
      hidden: true,
    });
    expect(flipGy).toBeTruthy();
    fireEvent.click(flipGy);
    expect(
      within(dialog).getByRole('button', { name: 'Show Ash face of Cinder // Ash', hidden: true }),
    ).toBeTruthy();
  });
});

describe('Alternative & Additional Costs + Phyrexian Pips', () => {
  it('renders Phyrexian and colorless mana pips accurately', () => {
    const phyCost = mana({ generic: 1, C: 1, phyrexian: { W: 1, B: 1 } });
    expect(costPips(phyCost).map(pipToken)).toEqual(['1', 'C', 'W/P', 'B/P']);
    expect(formatManaCost(phyCost)).toBe('{1}{C}{W/P}{B/P}');

    const { container } = render(h(ManaPips, { cost: mana({ phyrexian: { G: 1 } }) }));
    const pips = domRoot(container).querySelectorAll('.mtg-pip');
    expect(pips).toHaveLength(1);
    expect(pips[0]?.getAttribute('data-pip')).toBe('g');
    expect(pips[0]?.getAttribute('data-pip-compact')).toBe('true');
    expect(pips[0]?.textContent).toBe('G/P');
  });

  it('labels Entwine, Buyback, Flashback, Foretell, Escape, Kicker, Overload, and Phyrexian life splits clearly', () => {
    const entwineCard = parseCard({
      kind: 'sorcery',
      id: 'ux-entwine',
      name: 'Dual Verdict',
      rarity: 'uncommon',
      set: { code: 'TST', collectorNumber: 30 },
      manaCost: mana({ generic: 1, W: 1 }),
      colors: ['W'],
      modes: [
        { effects: [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }] },
        { effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }] },
      ],
      entwine: { cost: mana({ generic: 2 }) },
    });
    const buybackCard = parseCard({
      kind: 'instant',
      id: 'ux-buyback',
      name: 'Echoing Pulse',
      rarity: 'uncommon',
      set: { code: 'TST', collectorNumber: 31 },
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      buyback: { mana: mana({ generic: 2 }) },
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    });
    const kickerCard = parseCard({
      kind: 'sorcery',
      id: 'ux-kicker',
      name: 'Charged Bolt',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 32 },
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      kicker: { cost: mana({ generic: 2 }) },
      effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'targetPlayer' } }],
      kickedInstead: [{ kind: 'dealDamage', amount: 4, target: { kind: 'targetPlayer' } }],
    });
    const flashbackCard = parseCard({
      kind: 'sorcery',
      id: 'ux-flashback',
      name: 'Recalled Insight',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 33 },
      manaCost: mana({ generic: 1, U: 1 }),
      colors: ['U'],
      flashback: mana({ generic: 3, U: 1 }),
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    });
    const foretellCard = parseCard({
      kind: 'sorcery',
      id: 'ux-foretell',
      name: 'Omen of Dawn',
      rarity: 'uncommon',
      set: { code: 'TST', collectorNumber: 34 },
      manaCost: mana({ generic: 2, W: 1 }),
      colors: ['W'],
      keywordAbilities: [{ kind: 'foretell', cost: mana({ W: 1 }) }],
      effects: [{ kind: 'gainLife', amount: 4, target: { kind: 'noTarget' } }],
    });
    const escapeCard = parseCard({
      kind: 'creature',
      id: 'ux-escape',
      name: 'Ashborn Hound',
      rarity: 'uncommon',
      set: { code: 'TST', collectorNumber: 35 },
      manaCost: mana({ generic: 1, R: 1 }),
      colors: ['R'],
      subtypes: ['Hound'],
      power: 2,
      toughness: 2,
      escape: { mana: mana({ generic: 2, R: 1 }), exileCount: 2 },
    });
    const overloadCard = parseCard({
      kind: 'instant',
      id: 'ux-overload',
      name: 'Rift Sweep',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 36 },
      manaCost: mana({ generic: 1, U: 1 }),
      colors: ['U'],
      effects: [{ kind: 'tapPermanent', target: { kind: 'targetCreatureYouDontControl' } }],
      overload: {
        cost: mana({ generic: 3, U: 1 }),
        effects: [
          {
            kind: 'tapPermanent',
            scope: 'permanentsYouDontControl',
            scopeFilter: { cardTypes: ['creature'] },
            target: { kind: 'noTarget' },
          },
        ],
      },
    });
    const phyrexianCard = parseCard({
      kind: 'sorcery',
      id: 'ux-phyrexian',
      name: 'Iron Tithe',
      rarity: 'uncommon',
      set: { code: 'TST', collectorNumber: 37 },
      manaCost: mana({ generic: 1, phyrexian: { W: 1 } }),
      colors: ['W'],
      effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
    });
    const bear = parseCard({
      kind: 'creature',
      id: 'ux-opp-bear',
      name: 'Briarhorn Charger',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 2 },
      manaCost: mana({ generic: 1, G: 1 }),
      colors: ['G'],
      subtypes: ['Beast'],
      power: 2,
      toughness: 2,
    });

    const state = scenario({
      hands: [[entwineCard, buybackCard, kickerCard, foretellCard, overloadCard, phyrexianCard], []],
      graveyards: [
        [flashbackCard, escapeCard, basicLand('Plains', 'TST', 1), basicLand('Island', 'TST', 2)],
        [],
      ],
      battlefield: [
        { card: bear, controller: 1 },
        ...Array.from({ length: 4 }, () => ({ card: basicLand('Plains', 'TST', 1), controller: 0 as const })),
        ...Array.from({ length: 4 }, () => ({ card: basicLand('Island', 'TST', 2), controller: 0 as const })),
        ...Array.from({ length: 4 }, () => ({
          card: basicLand('Mountain', 'TST', 3),
          controller: 0 as const,
        })),
      ],
    }).state;

    const decision = pendingDecision(state)!;
    // castPlansFor must NOT collapse cards with entwine, buyback, kicker, or Phyrexian life choices
    const plans = castPlansFor(state, decision);
    expect(plans.has(state.players[0].hand[0]!)).toBe(false);
    expect(plans.has(state.players[0].hand[1]!)).toBe(false);
    expect(plans.has(state.players[0].hand[2]!)).toBe(false);
    expect(plans.has(state.players[0].hand[5]!)).toBe(false);

    const prompt = buildPrompt(state, decision, NAMES);
    const byLine = prompt.choices.map((c) => `${c.label}${c.detail === null ? '' : ` [${c.detail}]`}`);

    expect(
      byLine.some((s) => s.includes('Cast Dual Verdict — Entwine') && s.includes('Pay {3}{W} (Entwine)')),
    ).toBe(true);
    expect(
      byLine.some((s) => s.includes('Cast Echoing Pulse — Buyback') && s.includes('Pay {2}{U} (Buyback)')),
    ).toBe(true);
    expect(
      byLine.some((s) => s.includes('Cast Charged Bolt — Kicked') && s.includes('Pay {2}{R} (Kicked)')),
    ).toBe(true);
    expect(
      byLine.some(
        (s) => s.includes('Cast Recalled Insight — Flashback') && s.includes('Pay {3}{U} (Flashback)'),
      ),
    ).toBe(true);
    expect(
      byLine.some((s) => s.includes('Foretell Omen of Dawn') && s.includes('Pay {2} to exile face down')),
    ).toBe(true);
    expect(
      byLine.some((s) => s.includes('Cast Ashborn Hound — Escape') && s.includes('Pay {2}{R} (Escape)')),
    ).toBe(true);
    expect(
      byLine.some((s) => s.includes('Cast Rift Sweep — Overload') && s.includes('Pay {3}{U} (Overload)')),
    ).toBe(true);
    expect(
      byLine.some((s) => s.includes('Cast Iron Tithe — Pay 2 life') && s.includes('Pay {1} and 2 life')),
    ).toBe(true);

    // Modal / Entwine stepwise prompt preserves each mode + Entwine choice cleanly
    const modalSteps = stepPlansFor(state, decision, NAMES);
    const entwineStep = stepStage(modalSteps.get(`obj:${String(state.players[0].hand[0]!)}`)!, []);
    expect(entwineStep?.kind).toBe('ask');
    if (entwineStep?.kind === 'ask') {
      expect(entwineStep.candidates.some((m) => m.label.startsWith('Entwine ({2}):'))).toBe(true);
    }

    // Foretell cast from exile on a later turn
    const foretellAction = decision.options.find(
      (opt) => opt.type === 'foretellCard' && opt.oid === state.players[0].hand[3],
    )!;
    let next = reduce(state, foretellAction).state;
    // Advance to turn 3 (player 0's next turn)
    for (
      let i = 0;
      i < 40 && (next.turn.number < 3 || next.turn.active !== 0 || next.turn.step !== 'precombatMain');
      i += 1
    ) {
      const d: Decision = pendingDecision(next)!;
      const pass = d.options.find((o) => o.type === 'passPriority') ?? d.options[0]!;
      next = reduce(next, pass).state;
    }
    const foretoldPrompt = buildPrompt(next, pendingDecision(next)!, NAMES);
    expect(
      foretoldPrompt.choices.some(
        (c) => c.label.includes('Cast Omen of Dawn — Foretell') && c.detail === 'Pay {W} (Foretell)',
      ),
    ).toBe(true);
  });
});

describe('Sagas & Chapter Tracks', () => {
  it('renders Saga chapter pills, active chapter highlighting, and Lore mark on Battlefield and Card', () => {
    const saga = makeSagaCard();
    const state = scenario({
      battlefield: [{ card: saga, controller: 0, lore: 2 }],
    }).state;
    const permOid = state.battlefield[0]!;
    const board = boardPosition(state, 0, NAMES);
    const permanent = board.you.battlefield.permanents[0]!;

    expect(permanent.lore).toBe(2);
    const marks = permanentMarks(permanent);
    const loreMark = marks.find((m) => m.key === 'lore');
    expect(loreMark?.label).toBe('Lore II/III');
    expect(loreMark?.title).toContain('Chapter II of III; next: III');

    const { container } = render(
      h(Battlefield, {
        label: 'Your battlefield',
        permanents: [permanent],
      }),
    );
    expect(screen.getByRole('img', { name: /Chapter II of III/ })).toBeTruthy();
    const activeStep = domRoot(container).querySelector('.mtg-card__saga-step[data-chapter-state="active"]');
    expect(activeStep?.textContent).toBe('II');
    const doneStep = domRoot(container).querySelector('.mtg-card__saga-step[data-chapter-state="done"]');
    expect(doneStep?.textContent).toBe('I');
    const activeLine = domRoot(container).querySelector('.mtg-card__line[data-chapter-state="active"]');
    expect(activeLine?.textContent).toContain('II — Scry 2.');
    expect(faceAccessibleName(saga, undefined, 2)).toContain('Lore 2 of 3');
    expect(faceDetailText(saga, null, 2)).toContain('Lore counters: 2/3');

    // Inspecting the Saga preserves lore counter in ReadCard
    const inspected = findInspected(board, permOid)!;
    expect(inspected.lore).toBe(2);
    cleanup();
    const { container: fullContainer } = render(h(ReadCard, { inspected }));
    expect(domRoot(fullContainer).querySelector('.mtg-card__saga-lore')?.textContent).toBe('Lore II/III');
    expect(
      domRoot(fullContainer).querySelector('.mtg-card__line[data-chapter-state="active"]')?.textContent,
    ).toContain('II — Scry 2.');
  });
});
