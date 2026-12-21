// @vitest-environment jsdom
import { createElement as h } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { parseCard, type Card, type CardInput } from '@mtg/dsl';
import {
  JHOIRA_AVATAR_NAME,
  MOMIR_AVATAR_NAME,
  agentView,
  chooseAction,
  createSession,
  humanSeat,
  jhoiraAvatarId,
  lookupObject,
  momirAvatarId,
  pendingDecision,
  type GameSetup,
} from '@mtg/kernel';
import { greedyBot } from '@mtg/sim';
import { MOMIR_AVATAR_ART_URL } from '../../src/lab/compiled-momir';
import { MOMIR_DECK } from '../../src/lab/curated-momir';
import { CuratedMomirRoute } from '../../src/routes/play/CuratedMomirRoute';
import { PlayView } from '../../src/routes/play/PlayView';
import { stepCancelLabel } from '../../src/routes/play/step-panel';
import { ActionSchema, EventSchema } from '../../src/routes/replay/log-schema';

const BEAR_2 = parseCard({
  kind: 'creature',
  id: 'ui-mojho-bear',
  name: 'UI Bear',
  rarity: 'common',
  set: { code: 'UIM', collectorNumber: 1 },
  manaCost: { generic: 2 },
  colors: [],
  power: 2,
  toughness: 2,
} as CardInput);

const BEAST_4 = parseCard({
  kind: 'creature',
  id: 'ui-mojho-beast',
  name: 'UI Beast',
  rarity: 'common',
  set: { code: 'UIM', collectorNumber: 6 },
  manaCost: { generic: 4 },
  colors: [],
  power: 4,
  toughness: 4,
} as CardInput);

const BOLT = parseCard({
  kind: 'instant',
  id: 'ui-mojho-bolt',
  name: 'UI Bolt',
  rarity: 'common',
  set: { code: 'UIM', collectorNumber: 2 },
  manaCost: { R: 1 },
  colors: ['R'],
  effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
} as CardInput);

const OPT_DRAW = parseCard({
  kind: 'instant',
  id: 'ui-mojho-draw',
  name: 'UI Quick Draw',
  rarity: 'common',
  set: { code: 'UIM', collectorNumber: 3 },
  manaCost: { U: 1 },
  colors: ['U'],
  effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
} as CardInput);

const SHATTER = parseCard({
  kind: 'instant',
  id: 'ui-mojho-shatter',
  name: 'UI Shatter',
  rarity: 'common',
  set: { code: 'UIM', collectorNumber: 4 },
  manaCost: { generic: 1, R: 1 },
  colors: ['R'],
  effects: [{ kind: 'destroyPermanent', target: { kind: 'targetArtifactOrEnchantment' } }],
} as CardInput);

const SWORD_1 = parseCard({
  kind: 'artifact',
  id: 'ui-mojho-sword',
  name: 'UI Short Sword',
  rarity: 'common',
  set: { code: 'UIM', collectorNumber: 5 },
  manaCost: { generic: 1 },
  colors: [],
  subtypes: ['Equipment'],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 1 }, tapSelf: false, sacrificeSelf: false },
      effects: [],
      attach: {
        modifications: [{ kind: 'statBonus', power: 1, toughness: 1 }],
      },
    },
  ],
} as CardInput);

function readyMoJhoStoSession(jhoiraPool: readonly Card[] = [BOLT, OPT_DRAW, SHATTER]) {
  const setup: GameSetup = {
    seed: 'ui-mojhosto-test',
    decks: [
      { name: 'You', cards: MOMIR_DECK },
      { name: 'Opponent', cards: MOMIR_DECK },
    ],
    momirPool: [BEAR_2],
    jhoiraPool,
    stonehewerPool: [SWORD_1],
    startingPlayer: 0,
  };
  let session = createSession(setup, [humanSeat('You'), humanSeat('Opponent')]);
  for (let guard = 0; guard < 150; guard += 1) {
    const pending = session.pending;
    if (pending === null) break;
    if (pending.kind === 'mulligan') {
      session = chooseAction(
        session,
        pending.options.find((o) => o.type === 'keepHand')!,
      );
      continue;
    }
    const p0Lands = session.state.battlefield.filter(
      (oid) => lookupObject(session.state.objects, oid)?.controller === 0,
    ).length;
    if (
      pending.player === 0 &&
      pending.kind === 'priority' &&
      session.state.turn.active === 0 &&
      session.state.turn.step === 'precombatMain' &&
      session.state.stack.length === 0
    ) {
      const land = pending.options.find((o) => o.type === 'playLand');
      if (land !== undefined) {
        session = chooseAction(session, land);
        continue;
      }
      if (p0Lands >= 3) break;
    }
    session = chooseAction(
      session,
      pending.options.find((o) => o.type === 'passPriority') ?? pending.options[0]!,
    );
  }
  return session;
}

interface HostEl {
  getAttribute(name: string): string | null;
  querySelector(selector: string): HostEl | null;
  querySelectorAll(selector: string): ArrayLike<HostEl>;
}

function asEl(value: unknown): HostEl {
  return value as HostEl;
}

afterEach(() => {
  cleanup();
});

describe('MoJho and MoJhoSto UI', () => {
  it('renders the Momir / MoJho / MoJhoSto variant selector and starts the chosen preset', () => {
    render(
      h(CuratedMomirRoute, {
        cards: [BEAR_2],
        jhoiraCards: [BOLT, OPT_DRAW, SHATTER],
        stonehewerCards: [SWORD_1],
        name: 'Momir (1 creatures)',
        kind: 'compiled-momir',
        artFor: () => null,
        sources: [],
        selected: null,
        onSource: () => undefined,
        opponent: 'bot',
        onOpponent: () => undefined,
      }),
    );

    const momirBtn = screen.getByRole('button', { name: 'Momir' });
    const mojhoBtn = screen.getByRole('button', { name: 'MoJho' });
    const mojhostoBtn = screen.getByRole('button', { name: 'MoJhoSto' });
    expect(asEl(momirBtn).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Play Momir' })).toBeTruthy();

    fireEvent.click(mojhoBtn);
    expect(asEl(mojhoBtn).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Play MoJho' })).toBeTruthy();

    fireEvent.click(mojhostoBtn);
    expect(asEl(mojhostoBtn).getAttribute('aria-pressed')).toBe('true');
    const startBtn = screen.getByRole('button', { name: 'Play MoJhoSto' });
    fireEvent.click(startBtn);
    expect(screen.getByRole('button', { name: 'Back to MoJhoSto' })).toBeTruthy();
  });

  it('shows both Momir and Jhoira direct buttons on the board and renders the 3-spell Jhoira chooser overlay', () => {
    let session = readyMoJhoStoSession();
    const onChoose = vi.fn();

    const { container, rerender } = render(
      h(PlayView, {
        session,
        viewer: 0,
        names: ['You', 'Opponent'],
        onChoose,
      }),
    );

    const root = asEl(container);
    // Both Momir and Jhoira buttons are ready on the table (Stonehewer is passive, not a button).
    const avatarButtons = root.querySelectorAll(".mtg-avatar-action[data-ready='true']");
    expect(avatarButtons.length).toBe(2);
    expect(root.querySelector(`.mtg-avatar-action[data-avatar-key='${momirAvatarId(0)}']`)).not.toBeNull();
    const jhoiraBtn = root.querySelector(`.mtg-avatar-action[data-avatar-key='${jhoiraAvatarId(0)}']`);
    expect(jhoiraBtn).not.toBeNull();

    // Activate Jhoira and resolve to reach the 3-spell `freeCast` overlay.
    const jhoiraAction = session.pending!.options.find((o) => o.type === 'activateJhoira')!;
    session = chooseAction(session, jhoiraAction);
    while (session.pending?.kind === 'priority' && session.state.stack.length > 0) {
      session = chooseAction(session, { type: 'passPriority', player: session.pending.player });
    }
    expect(session.pending?.kind).toBe('freeCast');

    rerender(
      h(PlayView, {
        session,
        viewer: 0,
        names: ['You', 'Opponent'],
        onChoose,
      }),
    );

    // The 3-spell chooser overlay should render all 3 spells cleanly.
    expect(root.querySelector('.mtg-jhoira-panel')).not.toBeNull();
    expect(root.querySelectorAll('.mtg-jhoira-card').length).toBe(3);

    // UI Shatter has no legal targets (disabled), UI Quick Draw has 1 click cast, UI Bolt has target chooser.
    const cannotCast = screen.getByRole('button', { name: /UI Shatter has no legal targets/i });
    expect((cannotCast as { disabled?: boolean }).disabled).toBe(true);

    // Clicking "Choose targets" on UI Bolt opens the target list with Back to 3 spells.
    fireEvent.click(screen.getByRole('button', { name: /Choose targets for UI Bolt/i }));
    expect(screen.getByRole('button', { name: 'Back to 3 spells' })).toBeTruthy();

    // View board toggles peek mode cleanly, and Back to Jhoira restores.
    fireEvent.click(screen.getByRole('button', { name: 'View board' }));
    expect(root.querySelector(".mtg-jhoira-panel[data-peeking='true']")).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back to Jhoira' }));

    // Return to 3 spells and cast UI Quick Draw directly in 1 click.
    fireEvent.click(screen.getByRole('button', { name: 'Back to 3 spells' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cast UI Quick Draw' }));
    expect(onChoose).toHaveBeenCalledTimes(1);
    const chosenIndex = onChoose.mock.calls[0]?.[0] as number;
    const chosen = session.pending!.options[chosenIndex];
    expect(chosen?.type).toBe('castSpell');
    if (chosen?.type === 'castSpell') {
      expect(lookupObject(session.state.objects, chosen.oid)?.card.name).toBe('UI Quick Draw');
    }
  });

  it('records and validates MoJhoSto replay log entries through ActionSchema and EventSchema', () => {
    const setup: GameSetup = {
      seed: 'ui-mojhosto-replay-schema',
      decks: [
        { name: 'Bot A', cards: MOMIR_DECK },
        { name: 'Bot B', cards: MOMIR_DECK },
      ],
      momirPool: [BEAR_2, BEAST_4],
      jhoiraPool: [BOLT, OPT_DRAW, SHATTER],
      stonehewerPool: [SWORD_1],
    };
    const agents = [greedyBot('Bot A'), greedyBot('Bot B')] as const;
    let session = createSession(setup, [humanSeat('Bot A'), humanSeat('Bot B')]);
    let sawJhoira = false;
    for (let guard = 0; guard < 1200 && session.pending !== null; guard += 1) {
      const decision = pendingDecision(session.state)!;
      const action = agents[decision.player].decide(
        agentView(session.state, decision.player, decision, `step-${String(guard)}`),
      );
      expect(ActionSchema.safeParse(action).success).toBe(true);
      if (action.type === 'activateJhoira') sawJhoira = true;
      session = chooseAction(session, action);
    }
    let sawStonehewerTrigger = false;
    for (const event of session.events) {
      expect(EventSchema.safeParse(event).success).toBe(true);
      if (event.type === 'abilityTriggered' && event.condition === 'stonehewer') {
        sawStonehewerTrigger = true;
      }
    }
    expect(sawJhoira).toBe(true);
    expect(sawStonehewerTrigger).toBe(true);
  });

  it('renders a concise Cancel Momir control after choosing X and resolves Momir avatar art', () => {
    expect(stepCancelLabel(MOMIR_AVATAR_NAME)).toBe('Cancel Momir');
    expect(stepCancelLabel(JHOIRA_AVATAR_NAME)).toBe('Cancel Jhoira');
    expect(stepCancelLabel('UI Bear')).toBe('Cancel UI Bear');

    const session = readyMoJhoStoSession();
    const momirCardId = momirAvatarId(0);
    const { container } = render(
      h(PlayView, {
        session,
        viewer: 0,
        names: ['You', 'Opponent'],
        onChoose: () => undefined,
      }),
    );

    const root = asEl(container);
    const momirImg = root.querySelector(`img[alt="${MOMIR_AVATAR_NAME} illustration"]`);
    expect(momirImg).not.toBeNull();
    expect(momirImg?.getAttribute('src')).toBe(MOMIR_AVATAR_ART_URL);

    const momirBtn = root.querySelector(`.mtg-avatar-action[data-avatar-key='${momirCardId}']`);
    expect(momirBtn).not.toBeNull();
    fireEvent.click(momirBtn as unknown as Element);

    const chooseOne = screen.getByRole('button', { name: 'X = 1' });
    fireEvent.click(chooseOne);

    const cancelBtn = screen.getByRole('button', { name: 'Cancel Momir' });
    expect(cancelBtn).toBeTruthy();
    fireEvent.click(cancelBtn);
    expect(screen.queryByRole('button', { name: 'Cancel Momir' })).toBeNull();
  });
});
