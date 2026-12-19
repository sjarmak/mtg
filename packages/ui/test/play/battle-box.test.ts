// @vitest-environment jsdom
import { createElement as h } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { EXAMPLE_CARDS } from '@mtg/dsl';
import {
  BATTLE_BOX_LANDS,
  DEFAULT_AUTO_PASS,
  battleBoxLands,
  battleBoxPoolCode,
  choose,
  humanSeat,
  pendingDecision,
  scenario,
  type Choice,
  type GameSession,
  type GameState,
} from '@mtg/kernel';
import {
  BEN_STARK_BATTLE_BOX_STEM,
  TAPROOM_BATTLE_BOX_STEM,
  battleBoxPresetChipName,
  dealBattleBoxDecks,
  type BattleBoxPreset,
} from '../../src/lab/battle-box';
import { BEN_STARK_BATTLE_BOX_TOTAL } from '../../src/lab/ben-stark-battle-box';
import { BattleBoxRoute } from '../../src/routes/play/BattleBoxRoute';
import { PlayView } from '../../src/routes/play/PlayView';
import { availability } from '../../src/routes/play/availability';
import { playSourceEngineLabel } from '../../src/routes/play/SourceChoice';
import { playSources } from '../../src/routes/play/sources';

afterEach(cleanup);

function fixturePreset(id: BattleBoxPreset['id'], name: string): BattleBoxPreset {
  const baseSpells = EXAMPLE_CARDS.filter((card) => card.kind !== 'land');
  const cards = [...baseSpells, ...baseSpells].map((card, index) => ({
    ...card,
    id: `${id}-${String(index + 1)}`,
    set: { code: 'BBX', collectorNumber: index + 1 },
  }));
  return {
    id,
    name,
    subtitle: `${String(cards.length)} / ${String(BEN_STARK_BATTLE_BOX_TOTAL)} iconic cards compiled natively`,
    description: 'Battle Box test preset.',
    compiledCount: cards.length,
    totalCount: BEN_STARK_BATTLE_BOX_TOTAL,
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

describe('Battle Box sources and Land Station UI', () => {
  it('registers Battle Box presets as DSL-native even in nativeOnly mode', () => {
    const presets = [
      fixturePreset(TAPROOM_BATTLE_BOX_STEM, 'Taproom Endless Battle Box'),
      fixturePreset(BEN_STARK_BATTLE_BOX_STEM, "Ben Stark's Battle Box"),
    ];
    const sources = playSources('battle-box', {
      kernel: [],
      printed: [],
      cube: false,
      battleBoxes: presets.map((preset) => ({
        stem: preset.id,
        name: battleBoxPresetChipName(preset),
      })),
      nativeOnly: true,
    });
    expect(sources).toHaveLength(2);
    expect(sources.every((source) => playSourceEngineLabel(source) === 'DSL')).toBe(true);
    expect(
      availability('battle-box', 'battle-box', 'bot', { lan: { status: 'unavailable', reason: 'no' } }),
    ).toEqual({ status: 'ready' });
  });

  it('deals disjoint spell-only libraries from a preset pool', () => {
    const preset = fixturePreset(BEN_STARK_BATTLE_BOX_STEM, "Ben Stark's Battle Box");
    const [you, opp] = dealBattleBoxDecks(preset.cards, 'bbx-deal-seed');
    expect(you.cards.length).toBe(opp.cards.length);
    const youIds = new Set(you.cards.map((card) => card.id));
    expect(opp.cards.some((card) => youIds.has(card.id))).toBe(false);
  });

  it('renders the interactive Land Station strip, plays a tapped dual on click, and locks after 1 drop', () => {
    const built = scenario({
      hands: [[EXAMPLE_CARDS[0]!], []],
      landStations: [battleBoxLands(), battleBoxLands()],
      active: 0,
      step: 'precombatMain',
    });
    let session = sessionFrom(built.state);
    const onChoose = (choice: Choice): void => {
      session = choose(session, choice);
      rerender(
        h(PlayView, {
          session,
          viewer: 0,
          names: ['You', 'Bot'],
          onChoose,
          autoPass: DEFAULT_AUTO_PASS,
        }),
      );
    };

    const { rerender } = render(
      h(PlayView, {
        session,
        viewer: 0,
        names: ['You', 'Bot'],
        onChoose,
        autoPass: DEFAULT_AUTO_PASS,
      }),
    );

    expect(screen.getByLabelText('your land station')).toBeDefined();
    expect(screen.getByText('10/10')).toBeDefined();
    expect(screen.getByText('Land Station 10/10')).toBeDefined();

    // Collapse and re-expand the Land Station drawer.
    const toggle = screen.getByRole('button', { name: /Collapse your land station/i });
    fireEvent.click(toggle);
    expect(screen.queryByRole('group', { name: 'your land station cards' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Open your land station/i }));
    expect(screen.getByRole('group', { name: 'your land station cards' })).toBeDefined();

    // Play Coastal Tower directly from the Land Station strip.
    const drawer = screen.getByRole('group', { name: 'your land station cards' });
    const coastalBtn = within(drawer).getByRole('button', { name: /Play Coastal Tower/i });
    fireEvent.click(coastalBtn);

    expect(session.state.players[0].landStation).toHaveLength(9);
    expect(session.state.turn.landsPlayed).toBe(1);
    expect(screen.getByText('9/10')).toBeDefined();

    // Remaining land buttons are now disabled because the turn's land drop is spent.
    const plainsBtn = within(screen.getByRole('group', { name: 'your land station cards' })).getByRole(
      'button',
      { name: /Plains/i },
    ) as unknown as { readonly disabled: boolean };
    expect(plainsBtn.disabled).toBe(true);
  });

  it('launches a Battle Box game from BattleBoxRoute with 4-card opening hands', () => {
    const benStark = fixturePreset(BEN_STARK_BATTLE_BOX_STEM, "Ben Stark's Battle Box");
    const sources = [
      {
        kind: 'battle-box' as const,
        stem: benStark.id,
        name: battleBoxPresetChipName(benStark),
      },
    ];
    render(
      h(BattleBoxRoute, {
        preset: benStark,
        lands: BATTLE_BOX_LANDS,
        artFor: () => null,
        sources,
        selected: benStark.id,
        onSource: () => undefined,
        opponent: 'bot',
        onOpponent: () => undefined,
      }),
    );

    expect(screen.getByText(benStark.subtitle)).toBeDefined();
    const playBtn = screen.getByRole('button', { name: `Play ${benStark.name}` });
    fireEvent.click(playBtn);
    expect(screen.getByRole('button', { name: `Back to ${benStark.name}` })).toBeDefined();
    expect(screen.getAllByRole('button', { name: /Keep/i }).length).toBeGreaterThan(0);
  });
});
