/**
 * The interaction controller shared by every live rules adapter.
 *
 * `PlayView` and `BackendGame` turn different rules projections into the slots
 * below. They do not own a second table shell: disclosure state, inspection,
 * the hand seam, prompt placement, the context rail, and the frame boundary
 * live here once.
 */
import { createElement, Fragment, useLayoutEffect, useRef, useState } from 'react';
import type { ContextType, ReactElement, ReactNode, Ref } from 'react';
import type { QuickFormatEmblem } from '@mtg/kernel';
import { asClosest, asFocusable, focusedNode } from './focus';
import type { FocusableNode } from './focus';
import type { InspectedCard } from './inspect';
import { inspectedKey, useInspection } from './inspect';
import { askToggle, useAskCollapse } from './ask-collapse';
import { useStoredCollapse } from './collapse-preference';
import { askAlert, askFlyout, useAskFlyout } from './ask-flyout';
import type { AskSlot } from './ask-flyout';
import { handSeamHandle, handSeamStyle, useHandSeam } from './hand-seam';
import { handToggle, useHandCollapse } from './hand-collapse';
import { FullCardView, useFullView } from './full-view';
import { railToggle, useRailCollapse } from './rail-collapse';
import { PlayFrame } from './PlayFrame';
import { ignoreToggle, PlayRailRequest } from './PlayRail';
import type { IgnoreControl } from './PlayRail';
import { useCoarsePointer, useLandscapeTouch, usePhonePlay } from './pointer';
import { phoneCardKey, usePhoneCard } from './phone-card';
import { playTable } from './table';
import type { TableInput } from './table';
import { playDetails, playToolbar } from './toolbar';
import { CardSlot } from '../../board/CardSlot';
import { CardPopover } from './cast-panel';

export interface PlaySurfaceLayout {
  readonly askCollapsed: boolean;
  readonly askHead: ReactNode;
  readonly askFlyout: ReactNode;
  readonly handCast: ReactNode;
  readonly prompt: ReactNode;
  readonly steps: ReactNode;
  readonly seam: ReactNode;
  readonly seamStyle?: Readonly<Record<string, string>>;
  readonly railCollapsed: boolean;
  readonly commandCollapsed: boolean;
  readonly onToggleCommand: () => void;
  readonly railHead: ReactNode;
  readonly podControls: ReactNode;
  readonly rail: ReactNode;
}

type PlaySurfaceTable = Omit<TableInput, keyof PlaySurfaceLayout>;

interface RailJumpTarget {
  querySelector(selector: string): RailJumpTarget | null;
  scrollIntoView(options: { block: 'nearest'; inline: 'nearest' }): void;
}

export interface PlaySurfaceProps {
  readonly seatName: string;
  readonly slot: AskSlot;
  readonly panel: ReactNode;
  readonly priority: (askCollapsed: boolean) => ReactNode;
  readonly steps: ReactNode;
  readonly stepText: string;
  readonly choicesMade: number;
  readonly quickEmblems?: readonly QuickFormatEmblem[] | undefined;
  readonly decisions: number;
  readonly events: number;
  readonly opensItself: boolean;
  readonly openingHand?: boolean;
  readonly toolbar?: ReactNode;
  readonly status?: ReactNode;
  readonly projectionVersion?: number;
  readonly rootRef?: Ref<HTMLDivElement>;
  readonly ignoreControl?: (key: string) => IgnoreControl | null;
  readonly inspect: (key: string | null) => InspectedCard | null;
  readonly contextRail: (inspected: InspectedCard | null, reveal: string | null) => ReactNode;
  readonly onEscape?: (() => boolean) | undefined;
  /** Rules adapters supply facts and controls; this component owns the renderer. */
  readonly table: PlaySurfaceTable;
}

/** The normal play controller. Rules engines only adapt data into its slots. */
export function PlaySurface(props: PlaySurfaceProps): ReactElement {
  const [railRequest, setRailRequest] = useState<ContextType<typeof PlayRailRequest>>(null);
  const coarse = useCoarsePointer();
  const landscapeTouch = useLandscapeTouch();
  const phone = usePhonePlay();
  const ask = useAskCollapse();
  const rail = useRailCollapse(coarse);
  const command = useStoredCollapse('mtg.play.command', false);
  const seam = useHandSeam();
  const hand = useHandCollapse();
  const full = useFullView();
  const readerOpener = useRef<FocusableNode | null>(null);
  const fullCard = props.inspect(full.key);
  const phoneReader = phone && fullCard !== null;
  const fullOpen = fullCard !== null;
  useLayoutEffect((): void => {
    if (fullOpen) return;
    readerOpener.current?.focus();
    readerOpener.current = null;
  }, [fullOpen]);
  const inspection = useInspection();
  function openFullView(event: { readonly target: unknown }): void {
    const key = inspectedKey(event.target);
    if (key === null) return;
    readerOpener.current =
      asFocusable(asClosest(event.target)?.closest('.mtg-card, button')) ?? focusedNode();
    inspection.onInspect(event);
    full.open(key);
  }
  const targeting = props.table.selection.targeting;
  const position = props.table.position;
  const sides = [position.you, position.opponent, ...(position.pod?.others.map((one) => one.side) ?? [])];
  const onTable = new Set([
    ...sides.flatMap((side) => side.battlefield.permanents.map((card) => card.key)),
    ...(position.you.hand?.cards.map((card) => card.key) ?? []),
    ...(position.you.commandZone?.commanders.map((card) => card.key) ?? []),
    ...(position.you.avatars?.cards.map((card) => card.key) ?? []),
    ...(position.you.libraryTop?.cards.map((card) => card.key) ?? []),
    ...position.stack.entries.map((entry) => entry.key),
  ]);
  const offeredCards = new Map(
    (targeting?.stage.candidates ?? []).flatMap(({ target, label }) => {
      if (target === null || target.kind === 'player' || onTable.has(target.oid)) return [];
      const card = props.inspect(target.oid);
      return card === null ? [] : [[target.oid, { ...card, label, target }] as const];
    }),
  );
  const cardChoices =
    offeredCards.size === 0
      ? null
      : createElement(
          'div',
          { className: 'mtg-card-choices', role: 'group', 'aria-label': 'Card choices' },
          ...[...offeredCards.values()].map((card) =>
            createElement(CardSlot, {
              key: card.key,
              kind: 'hand',
              card: card.card,
              art: card.art,
              permanentKey: card.key,
              footnote: card.label,
              picked: targeting?.selected?.has(card.key) === true,
              onSelect: (): void => {
                if (card.target.kind === 'spell') targeting?.aimSpell(card.key);
                else targeting?.aim(card.key);
              },
            }),
          ),
        );
  function inspectInRail(event: { target: unknown; currentTarget: unknown }): void {
    if (inspectedKey(event.target) === null) return;
    if (props.table.selection.targeting === null) props.table.selection.dismiss();
    rail.expand();
    inspection.onInspect(event);
    if (coarse) {
      (event.currentTarget as RailJumpTarget | null)
        ?.querySelector('.mtg-board__rail')
        ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }
  const decisionRevision = `${String(props.decisions)}:${String(props.projectionVersion ?? '')}`;
  const touchCard = usePhoneCard(coarse, decisionRevision, openFullView);
  const flyout = useAskFlyout({
    collapsed: ask.collapsed,
    slot: props.slot,
    decisions: props.decisions,
    events: props.events,
    opensItself: props.opensItself,
  });
  const seamStyle = handSeamStyle(seam.share);
  const selected = props.inspect(props.table.selection.openKey);
  const picker = selected === null ? null : props.table.selection.pickerFor(selected.key, selected.card.name);
  const actions = props.table.selection.targetBar ?? picker;
  const avatarPicker =
    actions !== null && position.you.avatars?.cards.some(({ key }) => key === selected?.key) === true;
  const railCollapsed = rail.collapsed || (phone && avatarPicker);
  const ignore = phoneReader ? (props.ignoreControl?.(fullCard.key) ?? null) : null;
  const awaitingTarget =
    targeting !== null &&
    (targeting.stage.candidates.some((candidate) => candidate.target !== null) ||
      targeting.selected !== undefined);
  const handChoiceAnchor = props.table.selection.handChoiceAnchor;
  const handChoicePopover = props.table.selection.handChoice !== undefined && handChoiceAnchor !== undefined;
  const cardPopover =
    actions !== null &&
    selected !== null &&
    !awaitingTarget &&
    !avatarPicker &&
    props.table.selection.handChoice === undefined;
  const railButton = railToggle({
    collapsed: railCollapsed,
    toggle:
      phone && avatarPicker
        ? props.table.selection.dismiss
        : (): void => {
            if (railCollapsed) setRailRequest({ section: 'Log' });
            rail.toggle();
          },
  });
  const handControls = createElement(
    'div',
    landscapeTouch ? { className: 'mtg-pod-controls' } : { className: 'mtg-rail__head', 'data-head': 'hand' },
    landscapeTouch && railCollapsed ? railButton : null,
    createElement(
      'button',
      {
        type: 'button',
        className: 'mtg-btn mtg-play-menu',
        'aria-label': 'Game menu',
        onClick: (): void => {
          rail.expand();
          setRailRequest({ section: 'Game' });
        },
      },
      'Game',
    ),
    handToggle(hand, position.you.hand?.cards.length ?? 0),
  );
  const layout: PlaySurfaceLayout = {
    askCollapsed: ask.collapsed,
    askHead: askToggle(ask),
    handCast: null,
    askFlyout: createElement(
      Fragment,
      null,
      props.table.selection.libraryChoice ?? null,
      handChoicePopover ? null : (props.table.selection.handChoice ?? null),
      props.table.selection.targetPicker ?? null,
      cardChoices,
      actions === null || cardPopover
        ? null
        : createElement(
            'div',
            {
              className: 'mtg-target-bar',
              'data-targeting': targeting !== null ? '' : undefined,
              'data-avatar-picker': avatarPicker ? '' : undefined,
            },
            actions,
          ),
      askFlyout(flyout.open, props.slot, props.panel, flyout.asked),
    ),
    prompt: createElement(
      Fragment,
      null,
      playDetails({
        stepText: props.stepText,
        choicesMade: props.choicesMade,
        stepsDrawn: props.steps !== null,
        ...(props.quickEmblems === undefined ? {} : { quickEmblems: props.quickEmblems }),
      }),
      ask.collapsed ? null : props.panel,
      ask.collapsed ? askAlert(props.slot, flyout.open, flyout.toggle, coarse) : null,
      props.priority(ask.collapsed),
    ),
    steps: props.steps,
    seam: handSeamHandle(seam, props.seatName),
    ...(seamStyle === undefined ? {} : { seamStyle }),
    railCollapsed,
    commandCollapsed: command.collapsed,
    onToggleCommand: command.toggle,
    podControls: landscapeTouch ? handControls : null,
    railHead: createElement(
      Fragment,
      null,
      landscapeTouch && railCollapsed ? null : railButton,
      createElement(
        'div',
        { className: 'mtg-rail__head mtg-play-dock' },
        ...(['Info', 'Log'] as const).map((section) =>
          createElement(
            'button',
            {
              key: section,
              type: 'button',
              className: 'mtg-btn',
              'aria-label': section === 'Info' ? 'Open card reader' : 'Open game log',
              onClick: (): void => {
                rail.expand();
                setRailRequest({ section });
              },
            },
            section === 'Info' ? 'Card' : 'Log',
          ),
        ),
      ),
      landscapeTouch ? null : handControls,
    ),
    rail: props.contextRail(
      props.inspect(inspection.key),
      inspection.reveal ?? (coarse ? inspection.key : null),
    ),
  };
  const table = playTable({
    ...props.table,
    ...layout,
    decisionRevision,
    selection: picker === null ? props.table.selection : { ...props.table.selection, pickerFor: () => null },
  });
  return createElement(
    PlayRailRequest.Provider,
    { value: railRequest },
    props.status ?? null,
    fullCard === null
      ? null
      : createElement(FullCardView, {
          card: fullCard,
          onClose: full.close,
          phone,
          showClose: coarse,
          controls: ignore === null ? null : ignoreToggle(ignore, fullCard.card.name),
        }),
    createElement(PlayFrame, {
      table,
      popover: handChoicePopover
        ? createElement(
            CardPopover,
            {
              key: handChoiceAnchor,
              anchorKey: handChoiceAnchor,
              dismissable: false,
            },
            props.table.selection.handChoice,
          )
        : cardPopover
          ? createElement(
              CardPopover,
              {
                key: selected.key,
                anchorKey: selected.key,
                dismissable: !fullOpen,
                onDismiss: props.table.selection.dismiss,
              },
              actions,
            )
          : null,
      phone,
      inert: phoneReader,
      openingHand: props.openingHand === true,
      toolbar: playToolbar(props.toolbar ?? null),
      inspectInertOnClick: true,
      ...(coarse
        ? {
            ...touchCard,
            ...(phone
              ? {
                  onDoubleClickCapture: (event): void => {
                    if (phoneCardKey(event.target) !== null) event.stopPropagation();
                  },
                }
              : {}),
          }
        : {}),
      onDoubleClick: (event): void => {
        const key = inspectedKey(event.target);
        if (key !== null && props.table.staging.eligible.has(key)) return;
        // During a hand choice, two quick presses on a candidate toggle it twice.
        // The browser's follow-up double click must not also open Full View.
        if (
          props.table.selection.handChoice &&
          asClosest(event.target)?.closest('[data-slot="hand"] > .mtg-card[data-interactive="true"]')
        )
          return;
        full.onDoubleClick(event);
      },
      handCollapsed:
        hand.collapsed &&
        !position.you.hand?.cards.some((card) =>
          targeting?.stage.candidates.some(
            ({ target }) => target?.kind === 'card' && target.oid === card.key,
          ),
        ),
      commandCollapsed: command.collapsed,
      ...(props.rootRef === undefined ? {} : { rootRef: props.rootRef }),
      ...(props.projectionVersion === undefined ? {} : { projectionVersion: props.projectionVersion }),
      onFocus: inspection.onFocus,
      onInspect: inspectInRail,
      onInspectFull: openFullView,
      onContextMenu: (event): void => {
        if (inspectedKey(event.target) === null) return;
        rail.expand();
        inspection.onContextMenu(event);
        if (coarse) {
          (event.currentTarget as RailJumpTarget | null)
            ?.querySelector('.mtg-board__rail')
            ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
      },
      onEscape: (event): void => {
        if (fullCard !== null) {
          full.close();
          event.stopPropagation();
          return;
        }
        if (props.onEscape?.() !== true) return;
        event.stopPropagation();
      },
    }),
  );
}
