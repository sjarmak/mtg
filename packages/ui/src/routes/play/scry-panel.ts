import { createElement, useState } from 'react';
import type { ReactNode } from 'react';
import type { Action, Choice, Decision, GameState, ObjectId } from '@mtg/kernel';
import { lookupObject } from '@mtg/kernel';
import type { CardArt } from '../../card/ArtSlot';
import { Card } from '../../card/Card';
import { triggerHaptic } from '../../haptics';
import { castInspectLabel } from './cast-panel';
import { nameOf } from './naming';

type LibraryDecision = Extract<Decision, { kind: 'scry' | 'surveil' | 'topLibraryOrder' }>;

interface LibraryState {
  readonly decision: LibraryDecision;
  readonly top: readonly ObjectId[];
  readonly rest: readonly ObjectId[];
}

function sameList(a: readonly ObjectId[], b: readonly ObjectId[]): boolean {
  return a.length === b.length && a.every((oid, index) => oid === b[index]);
}

function findLibraryChoice(
  decision: LibraryDecision,
  top: readonly ObjectId[],
  rest: readonly ObjectId[],
): Choice | null {
  const index = decision.options.findIndex((option: Action) => {
    if (decision.kind === 'scry' && option.type === 'scry') {
      return sameList(option.top, top) && sameList(option.bottom, rest);
    }
    if (decision.kind === 'surveil' && option.type === 'surveil') {
      return sameList(option.top, top) && sameList(option.graveyard, rest);
    }
    if (decision.kind === 'topLibraryOrder' && option.type === 'orderTopLibrary') {
      return sameList(option.cards, top);
    }
    return false;
  });
  if (index >= 0) return index;
  if (decision.kind === 'scry') return { type: 'scry', player: decision.player, top, bottom: rest };
  if (decision.kind === 'surveil') return { type: 'surveil', player: decision.player, top, graveyard: rest };
  return { type: 'orderTopLibrary', player: decision.player, cards: top };
}

function moveInList(list: readonly ObjectId[], oid: ObjectId, delta: -1 | 1): readonly ObjectId[] {
  const at = list.indexOf(oid);
  const nextAt = at + delta;
  if (at < 0 || nextAt < 0 || nextAt >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(at, 1);
  if (item === undefined) return list;
  next.splice(nextAt, 0, item);
  return next;
}

export interface LibraryChoiceResult {
  readonly panel: ReactNode;
  readonly walked: ReadonlySet<number>;
}

/**
 * Visual card picker for Scry, Surveil, and top-of-library ordering decisions.
 * Renders the looked-at cards with art and per-card Top/Bottom (or Graveyard)
 * and ordering controls, submitting the exact matching option index.
 */
export function useLibraryChoice(
  decision: Decision | null,
  state: GameState,
  artFor: ((key: string) => CardArt | null) | undefined,
  onChoose: (choice: Choice) => void,
): LibraryChoiceResult | null {
  const [draft, setDraft] = useState<LibraryState | null>(null);
  const [peeking, setPeeking] = useState<LibraryDecision | null>(null);
  if (
    decision === null ||
    (decision.kind !== 'scry' && decision.kind !== 'surveil' && decision.kind !== 'topLibraryOrder') ||
    decision.cards.length === 0
  ) {
    return null;
  }

  const isPeeking = peeking === decision;
  const current: LibraryState =
    draft !== null && draft.decision === decision ? draft : { decision, top: decision.cards, rest: [] };
  const { top, rest } = current;
  const orderOnly = decision.kind === 'topLibraryOrder';
  const restLabel = decision.kind === 'surveil' ? 'Graveyard' : 'Bottom';
  const actionName = decision.kind === 'scry' ? 'Scry' : decision.kind === 'surveil' ? 'Surveil' : 'Order';
  const title =
    decision.kind === 'scry'
      ? `Scry ${String(decision.cards.length)}`
      : decision.kind === 'surveil'
        ? `Surveil ${String(decision.cards.length)}`
        : `Order top ${String(decision.cards.length)}`;

  const setBucket = (oid: ObjectId, bucket: 'top' | 'rest'): void => {
    triggerHaptic('selection');
    if (bucket === 'top') {
      if (top.includes(oid)) return;
      setDraft({ decision, top: [...top, oid], rest: rest.filter((one) => one !== oid) });
    } else {
      if (rest.includes(oid)) return;
      setDraft({ decision, top: top.filter((one) => one !== oid), rest: [...rest, oid] });
    }
  };

  const shift = (oid: ObjectId, bucket: 'top' | 'rest', delta: -1 | 1): void => {
    triggerHaptic('selection');
    if (bucket === 'top') setDraft({ decision, top: moveInList(top, oid, delta), rest });
    else setDraft({ decision, top, rest: moveInList(rest, oid, delta) });
  };

  const choice = findLibraryChoice(decision, top, rest);
  const submit = (): void => {
    if (choice === null) return;
    triggerHaptic('medium');
    onChoose(choice);
  };

  const orderedCards = [...top, ...rest];
  const confirmLabel =
    decision.cards.length === 1 && !orderOnly
      ? top.length === 1
        ? 'Keep on top'
        : `Put on ${restLabel.toLowerCase()}`
      : orderOnly
        ? 'Confirm order'
        : 'Confirm';

  const panel = createElement(
    'section',
    {
      className: 'mtg-scry-panel',
      role: 'group',
      'aria-label': title,
      ...(isPeeking ? { 'data-peeking': 'true' } : {}),
    },
    createElement(
      'div',
      { className: 'mtg-scry-panel__head' },
      createElement('span', { className: 'mtg-picker__title' }, title),
      createElement(
        'span',
        { className: 'mtg-scry-panel__summary', role: 'status' },
        orderOnly
          ? 'Leftmost card is drawn next'
          : `${String(top.length)} on top · ${String(rest.length)} ${restLabel.toLowerCase()}`,
      ),
      createElement(
        'div',
        { className: 'mtg-scry-panel__controls' },
        createElement(
          'button',
          {
            type: 'button',
            className: 'mtg-btn',
            ...(isPeeking ? { 'data-variant': 'primary' } : {}),
            onClick: (): void => {
              triggerHaptic('light');
              setPeeking(isPeeking ? null : decision);
            },
          },
          isPeeking ? `Back to ${actionName}` : 'View board',
        ),
        !isPeeking && !orderOnly && decision.cards.length > 1
          ? createElement(
              'button',
              {
                type: 'button',
                className: 'mtg-btn',
                disabled: rest.length === 0,
                onClick: (): void => {
                  triggerHaptic('light');
                  setDraft({ decision, top: decision.cards, rest: [] });
                },
              },
              'All top',
            )
          : null,
        !isPeeking && !orderOnly && decision.cards.length > 1
          ? createElement(
              'button',
              {
                type: 'button',
                className: 'mtg-btn',
                disabled: top.length === 0,
                onClick: (): void => {
                  triggerHaptic('light');
                  setDraft({ decision, top: [], rest: decision.cards });
                },
              },
              `All ${restLabel.toLowerCase()}`,
            )
          : null,
        createElement(
          'button',
          {
            type: 'button',
            className: 'mtg-btn',
            ...(isPeeking ? {} : { 'data-variant': 'primary' }),
            disabled: choice === null,
            onClick: submit,
          },
          confirmLabel,
        ),
      ),
    ),
    isPeeking
      ? null
      : createElement(
          'div',
          { className: 'mtg-scry-panel__cards' },
          ...orderedCards.map((oid) => {
            const object = lookupObject(state.objects, oid);
            const cardName = nameOf(state, oid);
            const inTop = top.includes(oid);
            const bucket: 'top' | 'rest' = inTop ? 'top' : 'rest';
            const list = inTop ? top : rest;
            const pos = list.indexOf(oid);
            const badgeText = inTop
              ? top.length > 1
                ? `Top #${String(pos + 1)}`
                : 'Top'
              : rest.length > 1
                ? `${restLabel} #${String(pos + 1)}`
                : restLabel;

            return createElement(
              'div',
              {
                key: oid,
                className: 'mtg-scry-card',
                'data-bucket': bucket,
                'data-oid': oid,
              },
              createElement('span', { className: 'mtg-scry-card__badge' }, badgeText),
              object === undefined
                ? createElement('span', { className: 'mtg-scry-card__fallback' }, cardName)
                : createElement(
                    'div',
                    {
                      className: 'mtg-scry-card__face',
                      'data-permanent-key': oid,
                      'data-inspect-full': true,
                    },
                    createElement(Card, {
                      card: object.card,
                      art: artFor?.(oid) ?? null,
                      size: 'board',
                    }),
                  ),
              !orderOnly
                ? createElement(
                    'div',
                    { className: 'mtg-scry-card__actions' },
                    createElement(
                      'button',
                      {
                        type: 'button',
                        className: 'mtg-btn',
                        'aria-label': `Keep ${cardName} on top`,
                        'aria-pressed': inTop,
                        ...(inTop ? { 'data-variant': 'primary' } : {}),
                        onClick: (): void => setBucket(oid, 'top'),
                      },
                      'Top',
                    ),
                    createElement(
                      'button',
                      {
                        type: 'button',
                        className: 'mtg-btn',
                        'aria-label': `Put ${cardName} on ${restLabel.toLowerCase()}`,
                        'aria-pressed': !inTop,
                        ...(!inTop ? { 'data-variant': 'primary' } : {}),
                        onClick: (): void => setBucket(oid, 'rest'),
                      },
                      restLabel,
                    ),
                  )
                : null,
              list.length > 1
                ? createElement(
                    'div',
                    { className: 'mtg-scry-card__order' },
                    createElement(
                      'button',
                      {
                        type: 'button',
                        className: 'mtg-btn',
                        'aria-label': `Move ${cardName} earlier`,
                        disabled: pos === 0,
                        onClick: (): void => shift(oid, bucket, -1),
                      },
                      '←',
                    ),
                    createElement(
                      'button',
                      {
                        type: 'button',
                        className: 'mtg-btn',
                        'aria-label': `Move ${cardName} later`,
                        disabled: pos === list.length - 1,
                        onClick: (): void => shift(oid, bucket, 1),
                      },
                      '→',
                    ),
                  )
                : null,
              createElement(
                'button',
                {
                  type: 'button',
                  className: 'mtg-btn mtg-scry-card__inspect',
                  'aria-label': castInspectLabel(cardName),
                  'data-permanent-key': oid,
                  'data-inspect-full': true,
                },
                'Inspect',
              ),
            );
          }),
        ),
  );

  const walked = new Set(
    decision.options.flatMap((option, index) => (option.type === 'concede' ? [] : [index])),
  );

  return { panel, walked };
}
