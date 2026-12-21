// @vitest-environment jsdom
import { createElement as h } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { EXAMPLE_CARDS } from '@mtg/dsl';
import {
  BATTLE_BOX_LANDS,
  DEFAULT_AUTO_PASS,
  battleBoxPoolCode,
  humanSeat,
  pendingDecision,
  scenario,
  type Choice,
  type GameSession,
  type GameState,
} from '@mtg/kernel';
import { TAPROOM_BATTLE_BOX_STEM, type BattleBoxPreset } from '../../src/lab/battle-box';
import { BattleBoxRoute, buildBattleBoxPlayConfig } from '../../src/routes/play/BattleBoxRoute';
import { CuratedMomirRoute } from '../../src/routes/play/CuratedMomirRoute';
import { PlayLibrary } from '../../src/routes/play/PlayLibrary';
import type { PlayLibraryDeviceSnapshot } from '../../src/routes/play/play-library-model';
import { PlayView } from '../../src/routes/play/PlayView';
import {
  QUICK_EMBLEM_HUD_LABEL,
  QUICK_EMBLEM_TOGGLES_LABEL,
  decodeQuickEmblemsParam,
  encodeQuickEmblemsParam,
} from '../../src/routes/play/quick-emblems';
import { uiStyleSheet } from '../../src/styles/index';

afterEach(cleanup);

function fixtureBattleBoxPreset(): BattleBoxPreset {
  const spells = EXAMPLE_CARDS.filter((card) => card.kind !== 'land');
  const cards = [...spells, ...spells].map((card, index) => ({
    ...card,
    id: `bbx-${String(index + 1)}`,
    set: { code: 'BBX', collectorNumber: index + 1 },
  }));
  return {
    id: TAPROOM_BATTLE_BOX_STEM,
    name: 'Taproom Endless Battle Box',
    subtitle: 'Battle Box test preset',
    description: 'Spell-only shared pool.',
    compiledCount: cards.length,
    totalCount: cards.length,
    contentCode: battleBoxPoolCode(cards),
    cards,
  };
}

function sessionFrom(state: GameState): GameSession {
  return {
    seats: [humanSeat('You'), humanSeat('Bot')],
    state,
    pending: pendingDecision(state),
    events: [],
    choices: [],
    decisions: 0,
    result: state.result,
    beat: null,
    committed: null,
  };
}

describe('Quick Format Emblems UI', () => {
  it('encodes and decodes URL emblem params canonically', () => {
    expect(encodeQuickEmblemsParam(['treasure-per-upkeep', 'omniscience'])).toBe(
      'omniscience,treasure-per-upkeep',
    );
    expect(decodeQuickEmblemsParam('cascade, invalid, omniscience, cascade')).toEqual([
      'omniscience',
      'cascade',
    ]);
    expect(decodeQuickEmblemsParam(undefined)).toEqual([]);
  });

  it('toggles Quick Format Emblems in Play Library Quick Modes and threads them into PlayLibraryDetail launch', () => {
    const preset = fixtureBattleBoxPreset();
    const snapshot: PlayLibraryDeviceSnapshot = {
      stagedSets: [],
      printedFormats: [],
      compiledHistoricalDecks: null,
      commanderTable: null,
      compiledMomir: null,
      compiledBattleBox: {
        version: 1,
        lands: [...BATTLE_BOX_LANDS],
        presets: [preset],
      },
      hasLegacyCube: false,
      nativeOnly: true,
      lanAvailable: false,
      qualifiedConstructedFormats: new Set(),
      fallbackSetReady: false,
      fallbackCards: [],
    };
    const onLaunch = vi.fn();
    render(
      h(PlayLibrary, {
        snapshot,
        onLaunch,
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Quick Modes' }));
    const presetBar = screen.getByRole('group', { name: QUICK_EMBLEM_TOGGLES_LABEL });
    fireEvent.click(within(presetBar).getByRole('button', { name: 'Omniscience' }));
    fireEvent.click(within(presetBar).getByRole('button', { name: 'Cascade' }));

    fireEvent.click(screen.getByRole('button', { name: /Taproom Endless Battle Box/i }));
    const dialog = screen.getByRole('dialog', { name: /Taproom Endless Battle Box details/i });
    const detailToggles = within(dialog).getByRole('group', { name: QUICK_EMBLEM_TOGGLES_LABEL });
    expect(
      (
        within(detailToggles).getByRole('button', { name: 'Omniscience' }) as {
          readonly getAttribute: (name: string) => string | null;
        }
      ).getAttribute('aria-pressed'),
    ).toBe('true');
    fireEvent.click(within(detailToggles).getByRole('button', { name: 'Treasure-per-Upkeep' }));

    fireEvent.click(within(dialog).getByRole('button', { name: /Play Taproom Endless Battle Box/i }));
    expect(onLaunch).toHaveBeenCalledTimes(1);
    const [target] = onLaunch.mock.calls[0]!;
    expect(target).toMatchObject({
      kind: 'battle-box',
      presetId: TAPROOM_BATTLE_BOX_STEM,
      quickEmblems: ['omniscience', 'cascade', 'treasure-per-upkeep'],
    });
  });

  it('exposes toggleable Quick Format Emblems on BattleBoxRoute and CuratedMomirRoute setup screens', () => {
    const preset = fixtureBattleBoxPreset();
    const builtCfg = buildBattleBoxPlayConfig(preset, BATTLE_BOX_LANDS, 'greedy', 'bbx-emblem-seed', [
      'cascade',
      'omniscience',
    ]);
    expect(builtCfg.setup.quickEmblems).toEqual(['omniscience', 'cascade']);

    render(
      h(BattleBoxRoute, {
        preset,
        lands: BATTLE_BOX_LANDS,
        sources: [],
        selected: preset.id,
        onSource: () => undefined,
        opponent: 'bot',
        onOpponent: () => undefined,
        artFor: () => null,
      }),
    );
    const bbxToggles = screen.getByRole('group', { name: QUICK_EMBLEM_TOGGLES_LABEL });
    fireEvent.click(within(bbxToggles).getByRole('button', { name: 'Treasure-per-Upkeep' }));
    fireEvent.click(screen.getByRole('button', { name: `Play ${preset.name}` }));
    const hud = screen.getByRole('group', { name: QUICK_EMBLEM_HUD_LABEL });
    expect(within(hud).getByText('Treasure')).toBeDefined();

    cleanup();
    const creatures = EXAMPLE_CARDS.filter((c) => c.kind === 'creature');
    render(
      h(CuratedMomirRoute, {
        cards: creatures,
        name: 'Momir Basic',
        kind: 'compiled-momir',
        sources: [],
        selected: 'compiled-momir',
        onSource: () => undefined,
        opponent: 'bot',
        onOpponent: () => undefined,
        artFor: () => null,
      }),
    );
    const momirToggles = screen.getByRole('group', { name: QUICK_EMBLEM_TOGGLES_LABEL });
    fireEvent.click(within(momirToggles).getByRole('button', { name: 'Omniscience' }));
    fireEvent.click(screen.getByRole('button', { name: 'Play Momir Basic' }));
    expect(
      within(screen.getByRole('group', { name: QUICK_EMBLEM_HUD_LABEL })).getByText('Omni'),
    ).toBeDefined();
  });

  it('shows understated HUD emblem pills in PlayView only when emblems are enabled and lists them in Game menu', () => {
    const plain = scenario({
      hands: [[EXAMPLE_CARDS[0]!], []],
      active: 0,
      step: 'precombatMain',
    });
    const plainRender = render(
      h(PlayView, {
        session: sessionFrom(plain.state),
        viewer: 0,
        names: ['You', 'Bot'],
        onChoose: () => undefined,
        autoPass: DEFAULT_AUTO_PASS,
      }),
    );
    expect(screen.queryByRole('group', { name: QUICK_EMBLEM_HUD_LABEL })).toBeNull();
    plainRender.unmount();

    const withEmblems = scenario({
      hands: [[EXAMPLE_CARDS[0]!], []],
      active: 0,
      step: 'precombatMain',
      quickEmblems: ['omniscience', 'cascade', 'treasure-per-upkeep'],
    });
    const noop: (choice: Choice) => void = () => undefined;
    render(
      h(PlayView, {
        session: sessionFrom(withEmblems.state),
        viewer: 0,
        names: ['You', 'Bot'],
        onChoose: noop,
        autoPass: DEFAULT_AUTO_PASS,
      }),
    );
    const hud = screen.getByRole('group', { name: QUICK_EMBLEM_HUD_LABEL });
    expect(within(hud).getByText('Omni')).toBeDefined();
    expect(within(hud).getByText('Cascade')).toBeDefined();
    expect(within(hud).getByText('Treasure')).toBeDefined();

    // Open Game menu in rail to inspect full rules text.
    fireEvent.click(screen.getByRole('button', { name: 'Game' }));
    const summary = screen.getByRole('region', { name: QUICK_EMBLEM_HUD_LABEL });
    expect(within(summary).getByText('Omniscience')).toBeDefined();
    expect(within(summary).getByText('Cascade')).toBeDefined();
    expect(within(summary).getByText('Treasure-per-Upkeep')).toBeDefined();

    // Verify stylesheet includes responsive quick emblem & HUD rules.
    const css = uiStyleSheet();
    expect(css).toContain('.mtg-quick-emblems__pill');
    expect(css).toContain('.mtg-emblem-hud__pill');
  });
});
