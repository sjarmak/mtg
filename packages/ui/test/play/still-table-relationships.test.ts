// @vitest-environment jsdom
/**
 * Focused regression tests for still-table priority dock, combat cues,
 * stack collapse/targeting safety, and distinct permanent preservation.
 */
import { createElement as h } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Card } from '@mtg/dsl';
import { EXAMPLE_CARDS, basicLand, parseCard } from '@mtg/dsl';
import type { GameSession, GameState, PlayerId } from '@mtg/kernel';
import { humanSeat, legalActions, lookupObject, pendingDecision, reduce, scenario } from '@mtg/kernel';
import { Battlefield, groupAttachments, groupPermanentPiles } from '../../src/board/Battlefield';
import type { BoardPermanent } from '../../src/board/Battlefield';
import { Board } from '../../src/board/Board';
import { COMBAT_ZONE_LABEL } from '../../src/board/CombatZone';
import { RESOLVE_LABEL, RESOLVES_NEXT, StackZone } from '../../src/board/StackZone';
import { ZoneBrowser } from '../../src/board/ZoneBrowser';
import { dealMirrorGame } from '../../src/routes/play/deal';
import { LiveGame } from '../../src/routes/play/LiveGame';
import { PlayView } from '../../src/routes/play/PlayView';
import { PRIORITY_LABEL, PRIORITY_STATUS_LABEL } from '../../src/routes/play/priority';
import { boardPosition } from '../../src/routes/play/position';
import type { SeatNames } from '../../src/routes/play/position';
import { uiStyleSheet } from '../../src/styles/index';

afterEach(cleanup);

const NAMES: SeatNames = ['You', 'Bot'];
const MOUNTAIN = basicLand('Mountain', 'XMP', 250);
const SPELL: Card = parseCard({
  kind: 'instant',
  id: 'xmp-shock-arrow',
  name: 'Shock Arrow',
  rarity: 'common',
  set: { code: 'XMP', collectorNumber: 100 },
  manaCost: { R: 1 },
  colors: ['R'],
  effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
});
const CREATURES = EXAMPLE_CARDS.filter((card) => card.kind === 'creature');
const CREATURE_A: Card = CREATURES[0]!;
const CREATURE_B: Card = CREATURES[1] ?? CREATURE_A;

function asDom(node: unknown): {
  readonly textContent: string | null;
  readonly parentElement: unknown;
  getAttribute(name: string): string | null;
  querySelector(selector: string): unknown;
  querySelectorAll(selector: string): ArrayLike<unknown>;
} {
  return node as {
    readonly textContent: string | null;
    readonly parentElement: unknown;
    getAttribute(name: string): string | null;
    querySelector(selector: string): unknown;
    querySelectorAll(selector: string): ArrayLike<unknown>;
  };
}

function sessionAt(state: GameState): GameSession {
  return {
    seats: [humanSeat('You'), humanSeat('Bot')],
    state,
    events: [],
    result: null,
    pending: pendingDecision(state),
    choices: [],
    decisions: 0,
    beat: null,
    committed: null,
  };
}

function mainPhaseWithStack(stackCount: number): GameState {
  let current = scenario({
    battlefield: [
      { card: MOUNTAIN, controller: 0 },
      { card: MOUNTAIN, controller: 0 },
      { card: MOUNTAIN, controller: 0 },
      { card: CREATURE_B, controller: 1 },
    ],
    hands: [[SPELL, SPELL], []],
  }).state;
  for (let i = 0; i < stackCount; i++) {
    const cast = legalActions(current).find((action) => action.type === 'castSpell');
    if (cast === undefined) throw new Error('the fixture ran out of castable spells');
    current = reduce(current, cast).state;
  }
  return current;
}

describe('still table & reserved priority status dock', () => {
  it('never mounts a shifting mtg-page-note thinking banner above PlayView in LiveGame', () => {
    const dealt = dealMirrorGame(EXAMPLE_CARDS, {
      seed: 'still-table-livegame',
      youName: 'You',
      opponentName: 'Bot',
    });
    const config = {
      ...dealt.config,
      openingRoll: undefined,
      setup: { ...dealt.config.setup, startingPlayer: 1 as PlayerId },
      botThinks: true,
    };
    const { container } = render(h(LiveGame, { config, report: null }));
    const liveRoot = asDom(container).querySelector('.mtg-live');
    expect(liveRoot).not.toBeNull();
    const topNotes = Array.from(asDom(liveRoot).querySelectorAll(':scope > .mtg-page-note'));
    expect(topNotes.some((node) => (asDom(node).textContent ?? '').includes('thinking'))).toBe(false);
  });

  it('shows turn ownership, priority/thinking state, and stack response summary inside the reserved dock', () => {
    const emptyState = mainPhaseWithStack(0);
    const { rerender } = render(
      h(PlayView, {
        session: sessionAt(emptyState),
        viewer: 0,
        names: NAMES,
        onChoose: () => undefined,
      }),
    );

    const priorityGroup = asDom(screen.getByRole('group', { name: PRIORITY_LABEL }));
    const dock = priorityGroup.querySelector('.mtg-priority__dock');
    expect(dock).not.toBeNull();
    expect(asDom(dock).textContent).toContain('Your turn');
    expect(asDom(dock).textContent).toContain('Your priority');
    expect(asDom(dock).querySelector('.mtg-priority__responding')).toBeNull();

    const stacked = mainPhaseWithStack(1);
    rerender(
      h(PlayView, {
        session: sessionAt(stacked),
        viewer: 0,
        names: NAMES,
        awaitingName: 'Bot',
        onChoose: () => undefined,
      }),
    );

    const updatedDock = asDom(screen.getByRole('group', { name: PRIORITY_LABEL })).querySelector(
      '.mtg-priority__dock',
    );
    expect(asDom(updatedDock).textContent).toContain('Your turn');
    expect(asDom(updatedDock).textContent).toContain('Bot thinking');
    expect(asDom(updatedDock).textContent).toContain(`Responding to ${SPELL.name}`);
    expect(asDom(screen.getByRole('status', { name: PRIORITY_STATUS_LABEL })).textContent).toContain(
      'Bot thinking',
    );
  });

  it('reserves min-height on desktop/mobile priority dock and combat controls and respects reduced motion', () => {
    const sheet = uiStyleSheet();
    expect(sheet).toContain('.mtg-priority__dock');
    expect(sheet).toContain('min-height: 2.375rem');
    expect(sheet).toContain('.mtg-priority__note-slot');
    expect(sheet).toContain('min-height: 4.5rem');
    expect(sheet).toContain('.mtg-combat__controls');
    expect(sheet).toContain('min-height: 2.25rem');
    expect(sheet).toContain('prefers-reduced-motion: reduce');
  });
});

describe('combat relationship cues', () => {
  it('draws readable non-color attacker-to-defender and blocker-to-attacker labels', () => {
    const base = scenario({
      battlefield: [
        { card: CREATURE_A, controller: 0, summoningSick: false },
        { card: CREATURE_B, controller: 1, summoningSick: false },
      ],
      step: 'declareAttackers',
      active: 0,
      turn: 3,
    }).state;
    const attacker = base.battlefield.find((oid) => lookupObject(base.objects, oid)?.controller === 0)!;
    const blocker = base.battlefield.find((oid) => lookupObject(base.objects, oid)?.controller === 1)!;
    const combatState: GameState = {
      ...base,
      combat: {
        ...base.combat,
        attacks: [{ oid: attacker, defender: 1 }],
        blocks: [{ attacker, blockers: [blocker] }],
      },
    };

    const { container } = render(h(Board, boardPosition(combatState, 0, NAMES)));
    const band = asDom(container).querySelector(`[aria-label='${COMBAT_ZONE_LABEL}']`);
    const attackerCue = asDom(band).querySelector(".mtg-combat__cue[data-role='attacker']");
    const blockerCue = asDom(band).querySelector(".mtg-combat__cue[data-role='blocker']");
    expect(asDom(attackerCue).textContent).toBe(`→ ${NAMES[1]}`);
    expect(asDom(attackerCue).getAttribute('aria-label')).toBe(`Attacking defender ${NAMES[1]}`);
    expect(asDom(blockerCue).textContent).toBe(`Blocks your ${CREATURE_A.name}`);
    expect(asDom(blockerCue).getAttribute('aria-label')).toBe(`Blocks your ${CREATURE_A.name}`);
  });
});

describe('collapsible stack with targeting guarantee', () => {
  it('toggles beneath entries collapsed when stack > 1 while keeping the top entry resolvable', () => {
    const onResolve = vi.fn();
    render(
      h(StackZone, {
        entries: [
          { key: 'bottom', card: SPELL, controller: 'You' },
          { key: 'top', card: CREATURE_A, controller: 'Bot' },
        ],
        onResolve,
      }),
    );

    const stack = screen.getByRole('group', { name: 'Stack' });
    expect(within(stack).getAllByRole('listitem')).toHaveLength(2);

    const collapseBtn = screen.getByRole('button', { name: /hide 1 beneath/i });
    fireEvent.click(collapseBtn);

    const collapsedItems = within(stack).getAllByRole('listitem');
    expect(collapsedItems).toHaveLength(1);
    expect(asDom(collapsedItems[0]).textContent).toContain(CREATURE_A.name);
    expect(asDom(collapsedItems[0]).textContent).toContain(RESOLVES_NEXT);
    expect(asDom(asDom(stack).querySelector('.mtg-stack-seam__count')).textContent).toBe(
      `Stack (2) · Top: ${CREATURE_A.name}`,
    );

    fireEvent.click(within(stack).getByRole('button', { name: RESOLVE_LABEL }));
    expect(onResolve).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /expand stack/i }));
    expect(within(stack).getAllByRole('listitem')).toHaveLength(2);
  });

  it('automatically keeps every legal target button accessible when targetableKeys is non-empty', () => {
    const onAim = vi.fn();
    const { rerender } = render(
      h(StackZone, {
        entries: [
          { key: 'bottom', card: SPELL, controller: 'You' },
          { key: 'top', card: CREATURE_A, controller: 'Bot' },
        ],
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: /hide 1 beneath/i }));
    expect(within(screen.getByRole('group', { name: 'Stack' })).getAllByRole('listitem')).toHaveLength(1);

    rerender(
      h(StackZone, {
        entries: [
          { key: 'bottom', card: SPELL, controller: 'You' },
          { key: 'top', card: CREATURE_A, controller: 'Bot' },
        ],
        aim: {
          answers: new Set(['bottom']),
          onAim,
        },
        targetableKeys: new Set(['bottom']),
      }),
    );

    const stack = screen.getByRole('group', { name: 'Stack' });
    expect(asDom(stack).querySelectorAll('.mtg-stack__entry')).toHaveLength(2);
    const targetBtn = within(stack).getByRole('button', {
      name: new RegExp(`Target ${SPELL.name}`, 'i'),
    });
    fireEvent.click(targetBtn);
    expect(onAim).toHaveBeenCalledWith('bottom');
  });
});

describe('tokens, distinct permanents, and inspect-mid-choice', () => {
  it('never collapses tokens sharing a pileId when names, counters, or tapped states differ', () => {
    const baseToken: Card = {
      ...CREATURE_A,
      id: 'shared-token-id',
      subtypes: ['Soldier'],
    };
    const permanents: BoardPermanent[] = [
      ...Array.from({ length: 10 }, (_unused, index) => ({
        key: `same-${String(index)}`,
        card: baseToken,
        pileId: 'token-pile',
      })),
      {
        key: 'token-counter',
        card: baseToken,
        pileId: 'token-pile',
        counters: 1,
      },
      {
        key: 'token-named-counter',
        card: baseToken,
        pileId: 'token-pile',
        namedCounters: { shield: 1 },
      },
      {
        key: 'token-tapped',
        card: baseToken,
        pileId: 'token-pile',
        tapped: true,
      },
      {
        key: 'token-renamed',
        card: { ...baseToken, name: CREATURE_B.name, subtypes: CREATURE_B.subtypes },
        pileId: 'token-pile',
      },
    ];

    const piled = groupPermanentPiles(groupAttachments(permanents));
    expect(piled).toHaveLength(5);
    expect(piled[0]?.groups).toHaveLength(10);
    render(h(Battlefield, { label: 'Battlefield', permanents }));
    expect(
      screen.getByRole('button', { name: new RegExp(`10 ${CREATURE_A.name} permanents, collapsed`) }),
    ).toBeTruthy();
  });

  it('returns cleanly from ZoneBrowser mid-choice inspection without propagating Escape', () => {
    const onParentKeyDown = vi.fn();
    render(
      h(
        'div',
        { onKeyDown: onParentKeyDown },
        h(ZoneBrowser, {
          label: 'Graveyard',
          emptyText: 'No cards',
          cards: [{ key: 'gy-1', card: SPELL }],
          playableKeys: new Set(['gy-1']),
          actionsFor: () => [{ label: 'Cast from graveyard', onChoose: () => undefined }],
        }),
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: /Graveyard/ }));
    fireEvent.click(screen.getAllByRole('button', { name: new RegExp(SPELL.name), hidden: true })[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'Inspect', hidden: true }));
    fireEvent.click(screen.getByRole('button', { name: 'All cards', hidden: true }));
    const dialog = screen.getByRole('dialog', { hidden: true });
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onParentKeyDown).not.toHaveBeenCalled();
  });
});
