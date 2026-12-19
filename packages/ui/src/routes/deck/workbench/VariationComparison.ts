import { BASIC_LAND_TYPES, COLORS } from '@mtg/dsl';
import { createElement as h, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { fetchVariation } from './client';
import type { Answer, Variation, VariationSummary } from './client';

interface CardEvidence {
  readonly name: string;
  readonly count: number;
  readonly reason: string;
  readonly citations: readonly { readonly id: string; readonly statement?: string }[] | null;
}

function cardEvidence(variation: Variation): ReadonlyMap<string, CardEvidence> {
  const criteria = new Map(variation.statedCriteria.map(({ id, statement }) => [id, statement]));
  const cards = new Map<string, CardEvidence>();
  for (const { id, name, count, reason, criteria: cited } of [...variation.spells, ...variation.lands]) {
    const citations = [...new Set(cited)].sort().map((criterion) => {
      const statement = criteria.get(criterion);
      return statement === undefined ? { id: criterion } : { id: criterion, statement };
    });
    cards.set(id, { name, count, reason, citations });
  }
  for (const { id, color, count } of variation.basics) {
    cards.set(id, {
      name: BASIC_LAND_TYPES[COLORS.indexOf(color)] ?? color,
      count,
      reason: 'Allocated by mana demand',
      citations: null,
    });
  }
  return cards;
}

function evidenceCell(card: CardEvidence | undefined): ReactElement {
  if (card === undefined) return h('td', { className: 'mtg-workbench__hint' }, 'Not in deck');
  return h(
    'td',
    null,
    h('strong', null, `${card.count} ${card.count === 1 ? 'copy' : 'copies'}`),
    h('p', { className: 'mtg-workbench__entry-reason' }, card.reason),
    card.citations === null
      ? null
      : card.citations.length === 0
        ? h('p', { className: 'mtg-workbench__issue' }, 'No criteria cited')
        : h(
            'ul',
            { className: 'mtg-workbench__cites', 'aria-label': 'Cited criteria' },
            card.citations.map(({ id, statement }) =>
              h(
                'li',
                {
                  key: id,
                  className: 'mtg-workbench__cite',
                  'data-resolved': String(statement !== undefined),
                },
                statement ?? `Unresolved: ${id}`,
              ),
            ),
          ),
  );
}

function comparisonTable(base: Variation, target: Variation): ReactElement {
  const before = cardEvidence(base);
  const after = cardEvidence(target);
  const ids = new Set([...before.keys(), ...after.keys()]);
  const rows = [...ids].flatMap((id) => {
    const left = before.get(id);
    const right = after.get(id);
    if (JSON.stringify(left) === JSON.stringify(right)) return [];
    return [
      h(
        'tr',
        { key: id },
        h('th', { scope: 'row', title: id }, left?.name ?? right?.name),
        evidenceCell(left),
        evidenceCell(right),
      ),
    ];
  });
  if (rows.length === 0) return h('p', { role: 'status' }, 'No changes to cards or card provenance.');
  return h(
    'table',
    { className: 'mtg-workbench__comparison-table', 'aria-label': 'Variation comparison' },
    h(
      'thead',
      null,
      h(
        'tr',
        null,
        h('th', { scope: 'col' }, 'Card'),
        h('th', { scope: 'col' }, base.name),
        h('th', { scope: 'col' }, target.name),
      ),
    ),
    h('tbody', null, rows),
  );
}

interface VariationComparisonProps {
  readonly base: Variation;
  readonly alternatives: readonly VariationSummary[];
}

export function VariationComparison({ base, alternatives }: VariationComparisonProps): ReactElement {
  const [expanded, setExpanded] = useState(false);
  const [targetId, setTargetId] = useState('');
  const [answer, setAnswer] = useState<Answer<Variation> | null>(null);
  useEffect(() => {
    if (!expanded || targetId === '') return undefined;
    let current = true;
    void fetchVariation(targetId).then((result) => {
      if (current) setAnswer(result);
    });
    return () => {
      current = false;
    };
  }, [expanded, targetId]);

  return h(
    'section',
    { className: 'mtg-workbench__section', 'aria-label': 'Compare variations' },
    h(
      'div',
      { className: 'mtg-workbench__variation-actions' },
      h(
        'button',
        {
          className: 'mtg-btn',
          type: 'button',
          'aria-expanded': expanded,
          onClick: () => {
            setExpanded(!expanded);
            setTargetId('');
            setAnswer(null);
          },
        },
        expanded ? 'Close comparison' : 'Compare variations',
      ),
      expanded
        ? h(
            'label',
            { className: 'mtg-workbench__opponent' },
            'Compare with',
            h(
              'select',
              {
                className: 'mtg-select',
                value: targetId,
                onChange: (event: { target: { value: string } }) => {
                  setTargetId(event.target.value);
                  setAnswer(null);
                },
              },
              h('option', { value: '' }, 'Choose a variation'),
              alternatives.map(({ id, name }) => h('option', { key: id, value: id }, name)),
            ),
          )
        : null,
    ),
    targetId === ''
      ? null
      : answer === null
        ? h('p', { role: 'status', className: 'mtg-workbench__hint' }, 'Reading variation…')
        : answer.kind === 'ok'
          ? comparisonTable(base, answer.value)
          : h('p', { role: 'alert', className: 'mtg-workbench__refusal' }, answer.message),
  );
}
