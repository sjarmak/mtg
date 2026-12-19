import { createElement, useState } from 'react';
import type { ReactNode } from 'react';
import type { Choice, Decision, GameState, ObjectId } from '@mtg/kernel';
import type { CardArt } from '../../card/ArtSlot';
import { Card } from '../../card/Card';
import { triggerHaptic } from '../../haptics';
import { castInspectLabel } from './cast-panel';
import { choiceLabel } from './choice-button';
import type { SeatNames } from './position';
import { choiceText } from './prompt';

export interface JhoiraChoiceResult {
  readonly panel: ReactNode;
  readonly walked: ReadonlySet<number>;
}

/**
 * 3-spell chooser overlay for Jhoira of the Ghitu Avatar (`freeCast` with
 * `pendingFreeCast.jhoira`). Works across desktop, portrait/landscape mobile,
 * touch, and Retroid gamepad via `.mtg-scry-panel.mtg-jhoira-panel`.
 */
export function useJhoiraChoice(
  decision: Decision | null,
  state: GameState,
  names: SeatNames,
  artFor: ((key: string) => CardArt | null) | undefined,
  onChoose: (choice: Choice) => void,
): JhoiraChoiceResult | null {
  const [peeking, setPeeking] = useState<Decision | null>(null);
  const [picked, setPicked] = useState<{ readonly decision: Decision; readonly oid: ObjectId } | null>(null);

  const jhoira = state.pendingFreeCast?.jhoira;
  if (decision === null || decision.kind !== 'freeCast' || jhoira === undefined || jhoira.offers.length === 0) {
    return null;
  }

  const isPeeking = peeking === decision;
  const activeOid = picked !== null && picked.decision === decision ? picked.oid : null;
  const declineIndex = decision.options.findIndex((option) => option.type === 'declineFreeCast');

  const optionsByOffer = new Map<ObjectId, { readonly index: number; readonly label: string; readonly detail: string | null }[]>();
  for (const offer of jhoira.offers) optionsByOffer.set(offer.oid, []);
  for (const [index, option] of decision.options.entries()) {
    if (option.type !== 'castSpell' && option.type !== 'beginCastSpell') continue;
    const list = optionsByOffer.get(option.oid);
    if (list === undefined) continue;
    const text = choiceText(state, names, option);
    list.push({ index, label: text.label, detail: text.detail });
  }

  const activeOffer = activeOid === null ? undefined : jhoira.offers.find((offer) => offer.oid === activeOid);
  const activeOptions = activeOffer === undefined ? [] : (optionsByOffer.get(activeOffer.oid) ?? []);
  const kindWord = jhoira.kind === 'instant' ? 'Instant' : 'Sorcery';
  const title = activeOffer !== undefined ? `Cast ${activeOffer.card.name}` : `Jhoira — Choose a ${kindWord}`;

  const submitIndex = (index: number): void => {
    triggerHaptic('medium');
    setPicked(null);
    onChoose(index);
  };

  const panel = createElement(
    'section',
    {
      className: 'mtg-scry-panel mtg-jhoira-panel',
      role: 'region',
      'aria-label': title,
      'data-peeking': isPeeking ? 'true' : undefined,
    },
    createElement(
      'div',
      { className: 'mtg-scry-panel__head' },
      createElement('strong', { className: 'mtg-cast__title' }, title),
      createElement(
        'span',
        { className: 'mtg-scry-panel__summary' },
        isPeeking
          ? 'Viewing board — return to cast up to 1 spell'
          : activeOffer !== undefined
            ? `${String(activeOptions.length)} legal choices · without paying mana cost`
            : `Cast up to 1 of ${String(jhoira.offers.length)} without paying its mana cost`,
      ),
      createElement(
        'div',
        { className: 'mtg-scry-panel__controls' },
        activeOffer !== undefined && !isPeeking
          ? createElement(
              'button',
              {
                type: 'button',
                className: 'mtg-btn',
                onClick: (): void => {
                  triggerHaptic('selection');
                  setPicked(null);
                },
              },
              'Back to 3 spells',
            )
          : null,
        createElement(
          'button',
          {
            type: 'button',
            className: 'mtg-btn',
            'aria-pressed': isPeeking,
            onClick: (): void => {
              triggerHaptic('selection');
              setPeeking(isPeeking ? null : decision);
            },
          },
          isPeeking ? 'Back to Jhoira' : 'View board',
        ),
        declineIndex >= 0
          ? createElement(
              'button',
              {
                type: 'button',
                className: 'mtg-btn',
                onClick: (): void => submitIndex(declineIndex),
              },
              'Decline',
            )
          : null,
      ),
    ),
    isPeeking
      ? null
      : activeOffer !== undefined
        ? createElement(
            'div',
            { className: 'mtg-jhoira-panel__targets' },
            createElement(
              'div',
              { className: 'mtg-scry-card mtg-jhoira-card', 'data-oid': activeOffer.oid },
              createElement(
                'div',
                {
                  className: 'mtg-scry-card__face',
                  'data-permanent-key': activeOffer.oid,
                  'data-inspect-full': true,
                },
                createElement(Card, {
                  card: activeOffer.card,
                  art: artFor?.(activeOffer.oid) ?? null,
                  size: 'board',
                }),
              ),
              createElement(
                'button',
                {
                  type: 'button',
                  className: 'mtg-btn mtg-scry-card__inspect',
                  'aria-label': castInspectLabel(activeOffer.card.name),
                  'data-permanent-key': activeOffer.oid,
                  'data-inspect-full': true,
                },
                'Inspect',
              ),
            ),
            createElement(
              'div',
              { className: 'mtg-jhoira-panel__choices', role: 'list' },
              ...activeOptions.map((option, pos) =>
                createElement(
                  'button',
                  {
                    key: option.index,
                    type: 'button',
                    className: 'mtg-choice',
                    ...(pos === 0 ? { autoFocus: true } : {}),
                    onClick: (): void => submitIndex(option.index),
                  },
                  choiceLabel(
                    option.detail === null ? option.label : `${option.label} — ${option.detail}`,
                  ),
                ),
              ),
            ),
          )
        : createElement(
            'div',
            { className: 'mtg-scry-panel__cards mtg-jhoira-panel__cards' },
            ...jhoira.offers.map((offer, pos) => {
              const offerOptions = optionsByOffer.get(offer.oid) ?? [];
              const castable = offerOptions.length > 0;
              const single = offerOptions.length === 1 ? offerOptions[0] : undefined;
              const castAction = (): void => {
                if (!castable) return;
                if (single !== undefined) {
                  submitIndex(single.index);
                } else {
                  triggerHaptic('selection');
                  setPicked({ decision, oid: offer.oid });
                }
              };
              return createElement(
                'div',
                {
                  key: offer.oid,
                  className: 'mtg-scry-card mtg-jhoira-card',
                  'data-oid': offer.oid,
                  'data-castable': castable ? 'true' : 'false',
                },
                createElement(
                  'span',
                  { className: 'mtg-scry-card__badge' },
                  castable
                    ? single !== undefined
                      ? 'Ready to cast'
                      : `${String(offerOptions.length)} target choices`
                    : 'No legal targets',
                ),
                createElement(
                  'div',
                  {
                    className: 'mtg-scry-card__face',
                    'data-permanent-key': offer.oid,
                    'data-inspect-full': true,
                  },
                  createElement(Card, {
                    card: offer.card,
                    art: artFor?.(offer.oid) ?? null,
                    size: 'board',
                  }),
                ),
                createElement(
                  'button',
                  {
                    type: 'button',
                    className: 'mtg-btn mtg-jhoira-card__cast',
                    'data-variant': castable ? 'primary' : undefined,
                    disabled: !castable,
                    ...(pos === 0 && castable ? { autoFocus: true } : {}),
                    'aria-label': castable
                      ? single !== undefined
                        ? `Cast ${offer.card.name}`
                        : `Choose targets for ${offer.card.name}`
                      : `${offer.card.name} has no legal targets`,
                    onClick: castAction,
                  },
                  castable ? (single !== undefined ? 'Cast' : 'Choose targets') : 'Cannot cast',
                ),
                createElement(
                  'button',
                  {
                    type: 'button',
                    className: 'mtg-btn mtg-scry-card__inspect',
                    'aria-label': castInspectLabel(offer.card.name),
                    'data-permanent-key': offer.oid,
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
