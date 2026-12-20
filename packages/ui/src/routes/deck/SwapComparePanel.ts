/**
 * Non-destructive 1-for-1 swap comparison panel for the deck builder.
 *
 * Mirrors `SampleHandPanel`: closed by default and **unmounted** when closed so
 * it costs the deck pane one button row and zero card nodes until opened. When
 * open, lets the player propose swapping one card out of the current build for
 * a legal card from the pool or a basic land, runs paired-seed opening-hand &
 * turn-1..3 mana/castability comparisons (`./swap-compare.ts`), surfaces
 * concrete helped and hurt matched seeds with side-by-side inspection, and
 * leaves the saved deck untouched until the player explicitly presses Apply.
 */
import { createElement, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { plural } from '../../copy';
import { useDismissable } from '../play/dismiss';
import type { ContainerNode } from '../play/focus';
import { HAND_SIZE } from './sample-hand';
import { DEFAULT_SWAP_SAMPLE_SIZE, compareSwap } from './swap-compare';
import type {
  CardSlotView,
  PairedBinaryMetric,
  PairedMeanMetric,
  PairedSeedOutcome,
  PairedVerdict,
  SwapCardFacts,
  SwapComparisonReport,
  TurnTrace,
} from './swap-compare';

export const COMPARE_SWAP_LABEL = 'Compare a swap';
export const SWAP_OUT_LABEL = 'Swap out';
export const SWAP_IN_LABEL = 'Swap in';
export const SWAP_HANDS_LABEL = 'Hands (N)';
export const SWAP_SEED_LABEL = 'Compare seed';
export const APPLY_SWAP_LABEL = 'Apply swap';
export const DISCARD_SWAP_LABEL = 'Discard';
export const INSPECT_IN_SAMPLE_HAND_LABEL = 'Open in Sample hand';
export const SWAP_SCOPE_NOTE =
  'Opening hands & turns 1–3 only (paired London mulligan, castability by turn 3). Not a win-rate estimate.';

const SAMPLE_SIZES: readonly number[] = [100, 200, 500];

export interface SwapOutOption {
  readonly id: string;
  readonly label: string;
  readonly group: 'Spells' | 'Lands';
  /** Index in `deckCards` (`0..L-1`). */
  readonly slot: number;
  readonly facts: SwapCardFacts;
  /** False when the swap can only be previewed (e.g. an auto-retained land). */
  readonly appliable?: boolean;
}

export interface SwapInOption {
  readonly id: string;
  readonly label: string;
  readonly group: 'Pool' | 'Basics';
  readonly facts: SwapCardFacts;
  readonly appliable?: boolean;
}

export interface SwapCompareOpenRequest {
  readonly outId: string;
  readonly inId: string;
  readonly nonce: number;
}

export interface SwapComparePanelProps {
  readonly deckCards: readonly SwapCardFacts[];
  readonly outOptions: readonly SwapOutOption[];
  readonly inOptions: readonly SwapInOption[];
  readonly seed: string;
  readonly onApplySwap?: ((outId: string, inId: string) => void) | undefined;
  readonly onInspectSeed?: ((seed: string, onThePlay: boolean) => void) | undefined;
  /** Opens the panel directly on a concrete swap pair (e.g. from Last Cuts to 40). */
  readonly openRequest?: SwapCompareOpenRequest | null;
}

function formatPct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function formatSignedPctPoints(value: number): string {
  const pts = value * 100;
  if (Math.abs(pts) < 0.05) return '0.0 pp';
  const sign = pts > 0 ? '+' : '';
  return `${sign}${pts.toFixed(1)} pp`;
}

function formatSignedNumber(value: number): string {
  if (Math.abs(value) < 0.005) return '0.00';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(2)}`;
}

function verdictLabel(verdict: PairedVerdict, discordant: number, pValue?: number): string {
  if (verdict === 'identical') return 'No difference';
  if (verdict === 'clear') {
    if (pValue !== undefined) {
      const pText = pValue < 0.001 ? '<0.001' : pValue.toFixed(3);
      return `Directional (p=${pText}, n=${String(discordant)} changed)`;
    }
    return `Directional (${String(discordant)} changed)`;
  }
  if (pValue !== undefined) {
    return `Noisy / inconclusive (p=${pValue.toFixed(2)}, ${String(discordant)} changed)`;
  }
  return `Noisy / inconclusive (${String(discordant)} changed)`;
}

function cardTag(card: CardSlotView): ReactElement {
  return createElement(
    'li',
    {
      key: `${String(card.slot)}-${card.name}`,
      className: 'mtg-swap__card-chip',
      'data-swapped': card.isSwappedSlot ? 'true' : undefined,
      'data-tapped': card.entersTapped ? 'true' : undefined,
    },
    card.name,
    card.entersTapped ? createElement('span', { className: 'mtg-swap__badge' }, 'tapped') : null,
    card.isSwappedSlot
      ? createElement('span', { className: 'mtg-swap__badge mtg-swap__badge--swap' }, 'swap')
      : null,
  );
}

function turnSummary(trace: TurnTrace): string {
  const parts: string[] = [];
  if (trace.drawn !== null) parts.push(`draw ${trace.drawn.name}`);
  if (trace.playedLand !== null) {
    parts.push(`play ${trace.playedLand.name}${trace.enteredTapped ? ' (tapped)' : ''}`);
  } else {
    parts.push('no land');
  }
  parts.push(`${String(trace.untappedSources)}/${String(trace.totalLands)} mana`);
  if (trace.onCurveSpellNames.length > 0) {
    parts.push(`on curve: ${trace.onCurveSpellNames.slice(0, 2).join(', ')}`);
  } else if (trace.castableSpellNames.length > 0) {
    parts.push(`casts: ${trace.castableSpellNames.slice(0, 2).join(', ')}`);
  } else if (trace.tappedBlockedSpellNames.length > 0) {
    parts.push(`tapped-delayed: ${trace.tappedBlockedSpellNames.slice(0, 2).join(', ')}`);
  } else if (trace.colorBlockedSpellNames.length > 0) {
    parts.push(`color-blocked: ${trace.colorBlockedSpellNames.slice(0, 2).join(', ')}`);
  }
  return parts.join(' · ');
}

function handSide(
  heading: string,
  side: 'before' | 'after',
  evaluation: PairedSeedOutcome['before'],
): ReactElement {
  const statusBits = [
    evaluation.mulligans === 0
      ? 'Kept 7'
      : `Mulliganed ${String(evaluation.mulligans)} → kept ${String(evaluation.keptCards.length)}`,
    evaluation.landShort ? 'land-short' : null,
    evaluation.earlyColorFailure ? 'T3 color failure' : null,
    evaluation.tappedDelay ? 'tapped delay' : null,
    `${String(evaluation.onCurveTurns)}/3 on-curve`,
  ].filter((bit): bit is string => bit !== null);

  return createElement(
    'div',
    { className: 'mtg-swap__side', 'data-side': side },
    createElement(
      'div',
      { className: 'mtg-swap__side-head' },
      createElement('strong', null, heading),
      createElement('span', { className: 'mtg-swap__side-status' }, statusBits.join(' · ')),
    ),
    createElement('span', { className: 'mtg-swap__sublabel' }, 'Initial hand'),
    createElement(
      'ul',
      { className: 'mtg-swap__chips', role: 'list' },
      ...evaluation.initialSeven.map(cardTag),
    ),
    evaluation.bottomedCards.length === 0
      ? null
      : createElement(
          'p',
          { className: 'mtg-swap__bottomed' },
          `Bottomed: ${evaluation.bottomedCards.map((c) => c.name).join(', ')}`,
        ),
    createElement(
      'ol',
      { className: 'mtg-swap__turns', role: 'list' },
      ...evaluation.turns.map((trace) =>
        createElement(
          'li',
          {
            key: trace.turn,
            className: 'mtg-swap__turn',
            'data-tapped-delay': trace.tappedBlockedSpellNames.length > 0 ? 'true' : undefined,
            'data-color-block':
              trace.castableSpellNames.length === 0 &&
              trace.tappedBlockedSpellNames.length === 0 &&
              trace.colorBlockedSpellNames.length > 0
                ? 'true'
                : undefined,
          },
          createElement('span', { className: 'mtg-swap__turn-num' }, `T${String(trace.turn)}`),
          createElement('span', { className: 'mtg-swap__turn-text' }, turnSummary(trace)),
        ),
      ),
    ),
  );
}

function binaryRow(metric: PairedBinaryMetric): ReactElement {
  return createElement(
    'tr',
    { key: metric.key, 'data-metric': metric.key, 'data-verdict': metric.verdict },
    createElement('th', { scope: 'row' }, metric.label),
    createElement('td', { className: 'mtg-swap__num' }, formatPct(metric.beforeRate)),
    createElement('td', { className: 'mtg-swap__num' }, formatPct(metric.afterRate)),
    createElement('td', { className: 'mtg-swap__num' }, formatSignedPctPoints(metric.delta)),
    createElement('td', { className: 'mtg-swap__num' }, `${String(metric.gained)} / ${String(metric.lost)}`),
    createElement(
      'td',
      { className: 'mtg-swap__num' },
      `[${formatSignedPctPoints(metric.ciLow)}, ${formatSignedPctPoints(metric.ciHigh)}]`,
    ),
    createElement(
      'td',
      null,
      createElement(
        'span',
        { className: 'mtg-swap__verdict', 'data-verdict': metric.verdict },
        verdictLabel(metric.verdict, metric.discordant, metric.pValue),
      ),
    ),
  );
}

function meanRow(metric: PairedMeanMetric): ReactElement {
  return createElement(
    'tr',
    { key: metric.key, 'data-metric': metric.key, 'data-verdict': metric.verdict },
    createElement('th', { scope: 'row' }, metric.label),
    createElement('td', { className: 'mtg-swap__num' }, metric.beforeMean.toFixed(2)),
    createElement('td', { className: 'mtg-swap__num' }, metric.afterMean.toFixed(2)),
    createElement('td', { className: 'mtg-swap__num' }, formatSignedNumber(metric.delta)),
    createElement('td', { className: 'mtg-swap__num' }, String(metric.discordant)),
    createElement(
      'td',
      { className: 'mtg-swap__num' },
      `[${formatSignedNumber(metric.ciLow)}, ${formatSignedNumber(metric.ciHigh)}]`,
    ),
    createElement(
      'td',
      null,
      createElement(
        'span',
        { className: 'mtg-swap__verdict', 'data-verdict': metric.verdict },
        verdictLabel(metric.verdict, metric.discordant),
      ),
    ),
  );
}

function seedGroup(
  title: string,
  kind: 'helped' | 'hurt',
  total: number,
  seeds: readonly PairedSeedOutcome[],
  selectedSeed: string | null,
  onSelect: (seed: string) => void,
): ReactElement {
  return createElement(
    'div',
    { className: 'mtg-swap__seed-group', 'data-kind': kind },
    createElement('h4', { className: 'mtg-swap__group-title' }, `${title} (${String(total)})`),
    seeds.length === 0
      ? createElement('p', { className: 'mtg-swap__empty' }, 'None in this sample.')
      : createElement(
          'ul',
          { className: 'mtg-swap__seed-list', role: 'list' },
          ...seeds.map((outcome) => {
            const active = selectedSeed === outcome.seed;
            return createElement(
              'li',
              { key: outcome.seed },
              createElement(
                'button',
                {
                  type: 'button',
                  className: 'mtg-btn mtg-swap__seed-btn',
                  'aria-pressed': active,
                  onClick: (): void => onSelect(outcome.seed),
                },
                createElement('span', { className: 'mtg-swap__seed-id' }, `#${String(outcome.index + 1)}`),
                createElement(
                  'span',
                  { className: 'mtg-swap__seed-reason' },
                  outcome.reasons.slice(0, 2).join(' · ') || kind,
                ),
              ),
            );
          }),
        ),
  );
}

function groupedOptions(
  options: readonly { readonly id: string; readonly label: string; readonly group: string }[],
  groupOrder: readonly string[],
): readonly ReactElement[] {
  const groups = groupOrder
    .map((group) => ({
      group,
      items: options.filter((opt) => opt.group === group),
    }))
    .filter((entry) => entry.items.length > 0);
  return groups.map(({ group, items }) =>
    createElement(
      'optgroup',
      { key: group, label: group },
      ...items.map((opt) => createElement('option', { key: opt.id, value: opt.id }, opt.label)),
    ),
  );
}

export function SwapComparePanel(props: SwapComparePanelProps): ReactElement {
  const [open, setOpen] = useState(false);
  const [outId, setOutId] = useState<string>('');
  const [inId, setInId] = useState<string>('');
  const [onThePlay, setOnThePlay] = useState(true);
  const [sampleSize, setSampleSize] = useState(DEFAULT_SWAP_SAMPLE_SIZE);
  const [seed, setSeed] = useState(() => props.seed);
  const [selectedSeed, setSelectedSeed] = useState<string | null>(null);
  const rootRef = useRef<ContainerNode | null>(null);
  const lastRequestNonce = useRef<number | null>(null);
  const openRequest = props.openRequest;
  useEffect(() => {
    if (openRequest === null || openRequest === undefined) return;
    if (lastRequestNonce.current === openRequest.nonce) return;
    lastRequestNonce.current = openRequest.nonce;
    setOpen(true);
    setOutId(openRequest.outId);
    setInId(openRequest.inId);
    setSelectedSeed(null);
  }, [openRequest]);

  useDismissable({
    open,
    within: (): ContainerNode | null => rootRef.current,
    onDismiss: (): void => setOpen(false),
  });

  const resolvedOut = props.outOptions.find((opt) => opt.id === outId) ?? null;
  const resolvedIn = props.inOptions.find((opt) => opt.id === inId) ?? null;
  const shortDeck = props.deckCards.length < HAND_SIZE;

  const report: SwapComparisonReport | null = useMemo(() => {
    if (!open || shortDeck || resolvedOut === null || resolvedIn === null) return null;
    if (resolvedOut.slot < 0 || resolvedOut.slot >= props.deckCards.length) return null;
    return compareSwap({
      before: props.deckCards,
      outSlot: resolvedOut.slot,
      inCard: resolvedIn.facts,
      baseSeed: seed.trim() === '' ? props.seed : seed.trim(),
      sampleSize,
      onThePlay,
    });
  }, [open, shortDeck, resolvedOut, resolvedIn, props.deckCards, seed, props.seed, sampleSize, onThePlay]);

  const inspectedOutcome =
    report === null || selectedSeed === null
      ? null
      : (report.outcomes.find((outcome) => outcome.seed === selectedSeed) ?? null);

  const toggle = createElement(
    'button',
    {
      type: 'button',
      className: 'mtg-swap__summary',
      'aria-expanded': open,
      onClick: (): void => setOpen((was) => !was),
    },
    COMPARE_SWAP_LABEL,
  );

  if (!open) return createElement('div', { ref: rootRef, className: 'mtg-swap' }, toggle);

  const canApply =
    report !== null &&
    !report.identical &&
    props.onApplySwap !== undefined &&
    resolvedOut !== null &&
    resolvedIn !== null &&
    resolvedOut.appliable !== false &&
    resolvedIn.appliable !== false;

  const readOnlyReason =
    report !== null &&
    !report.identical &&
    (resolvedOut?.appliable === false || resolvedIn?.appliable === false)
      ? 'Read-only preview: auto-retained land cannot be cut directly.'
      : null;

  const discard = (): void => {
    setOutId('');
    setInId('');
    setSelectedSeed(null);
  };

  const apply = (): void => {
    if (!canApply || props.onApplySwap === undefined || resolvedOut === null || resolvedIn === null) return;
    props.onApplySwap(resolvedOut.id, resolvedIn.id);
    discard();
    setOpen(false);
  };

  const controls = createElement(
    'div',
    { className: 'mtg-swap__controls' },
    createElement(
      'label',
      { className: 'mtg-field mtg-swap__select-field' },
      createElement('span', { className: 'mtg-field__label' }, SWAP_OUT_LABEL),
      createElement(
        'select',
        {
          className: 'mtg-input mtg-swap__select',
          'aria-label': SWAP_OUT_LABEL,
          value: resolvedOut?.id ?? '',
          onChange: (event: { readonly target: { readonly value: string } }): void => {
            setOutId(event.target.value);
            setSelectedSeed(null);
          },
        },
        createElement('option', { value: '' }, 'Choose card to cut…'),
        ...groupedOptions(props.outOptions, ['Lands', 'Spells']),
      ),
    ),
    createElement(
      'label',
      { className: 'mtg-field mtg-swap__select-field' },
      createElement('span', { className: 'mtg-field__label' }, SWAP_IN_LABEL),
      createElement(
        'select',
        {
          className: 'mtg-input mtg-swap__select',
          'aria-label': SWAP_IN_LABEL,
          value: resolvedIn?.id ?? '',
          onChange: (event: { readonly target: { readonly value: string } }): void => {
            setInId(event.target.value);
            setSelectedSeed(null);
          },
        },
        createElement('option', { value: '' }, 'Choose replacement…'),
        ...groupedOptions(props.inOptions, ['Pool', 'Basics']),
      ),
    ),
    createElement(
      'div',
      { className: 'mtg-swap__meta-row' },
      createElement(
        'div',
        { className: 'mtg-swap__play-toggle', role: 'group', 'aria-label': 'Turn order' },
        createElement(
          'button',
          {
            type: 'button',
            className: 'mtg-btn',
            'aria-pressed': onThePlay,
            onClick: (): void => {
              setOnThePlay(true);
              setSelectedSeed(null);
            },
          },
          'On the play',
        ),
        createElement(
          'button',
          {
            type: 'button',
            className: 'mtg-btn',
            'aria-pressed': !onThePlay,
            onClick: (): void => {
              setOnThePlay(false);
              setSelectedSeed(null);
            },
          },
          'On the draw',
        ),
      ),
      createElement(
        'label',
        { className: 'mtg-field mtg-swap__hands' },
        createElement('span', { className: 'mtg-field__label' }, SWAP_HANDS_LABEL),
        createElement(
          'select',
          {
            className: 'mtg-input',
            'aria-label': SWAP_HANDS_LABEL,
            value: String(sampleSize),
            onChange: (event: { readonly target: { readonly value: string } }): void => {
              const parsed = Number(event.target.value);
              if (Number.isFinite(parsed) && parsed > 0) setSampleSize(parsed);
              setSelectedSeed(null);
            },
          },
          ...SAMPLE_SIZES.map((n) => createElement('option', { key: n, value: String(n) }, String(n))),
        ),
      ),
      createElement(
        'label',
        { className: 'mtg-field mtg-swap__seed' },
        createElement('span', { className: 'mtg-field__label' }, SWAP_SEED_LABEL),
        createElement('input', {
          className: 'mtg-input',
          value: seed,
          spellCheck: false,
          onChange: (event: { readonly target: { readonly value: string } }): void => {
            setSeed(event.target.value);
            setSelectedSeed(null);
          },
        }),
      ),
    ),
    createElement(
      'div',
      { className: 'mtg-swap__actions' },
      createElement(
        'button',
        {
          type: 'button',
          className: 'mtg-btn',
          'data-variant': canApply ? 'primary' : undefined,
          disabled: !canApply,
          onClick: apply,
        },
        APPLY_SWAP_LABEL,
      ),
      createElement(
        'button',
        {
          type: 'button',
          className: 'mtg-btn',
          disabled: outId === '' && inId === '' && selectedSeed === null,
          onClick: discard,
        },
        DISCARD_SWAP_LABEL,
      ),
      createElement(
        'button',
        {
          type: 'button',
          className: 'mtg-btn mtg-swap__close',
          'aria-label': 'Close swap comparison',
          onClick: (): void => setOpen(false),
        },
        'Done',
      ),
    ),
    readOnlyReason === null ? null : createElement('p', { className: 'mtg-swap__note' }, readOnlyReason),
  );

  const body = shortDeck
    ? createElement('p', { className: 'mtg-prompt__explain' }, 'Add at least seven cards to compare a swap.')
    : report === null
      ? createElement(
          'p',
          { className: 'mtg-swap__note' },
          'Pick one card to cut and one legal replacement to run a non-destructive paired-seed check. Your saved deck stays unchanged until you press Apply swap.',
        )
      : createElement(
          'div',
          { className: 'mtg-swap__results' },
          createElement(
            'p',
            { className: 'mtg-swap__summary-line', 'data-identical': report.identical ? 'true' : undefined },
            `${report.outName} → ${report.inName} · N = ${String(report.sampleSize)} paired hands · slot-paired shuffle · ${report.onThePlay ? 'on the play' : 'on the draw'} · London mulligan (${String(report.minimumLands)}–${String(report.maximumLands)} lands, T${String(report.castableByTurn)} castable) · ${String(report.helpedTotal)} helped / ${String(report.hurtTotal)} hurt / ${String(report.sameTotal)} tied`,
          ),
          createElement(
            'div',
            { className: 'mtg-swap__table-scroll' },
            createElement(
              'table',
              { className: 'mtg-swap__table' },
              createElement(
                'thead',
                null,
                createElement(
                  'tr',
                  null,
                  createElement('th', { scope: 'col' }, 'Metric'),
                  createElement('th', { scope: 'col' }, 'Before'),
                  createElement('th', { scope: 'col' }, 'After'),
                  createElement('th', { scope: 'col' }, 'Delta'),
                  createElement('th', { scope: 'col' }, '+ / −'),
                  createElement('th', { scope: 'col' }, '95% CI'),
                  createElement('th', { scope: 'col' }, 'Signal'),
                ),
              ),
              createElement(
                'tbody',
                null,
                binaryRow(report.keepRate),
                binaryRow(report.landShortRate),
                binaryRow(report.earlyColorFailureRate),
                binaryRow(report.tappedDelayRate),
                binaryRow(report.onCurveRate),
                meanRow(report.onCurveTurns),
                meanRow(report.avgKeptCards),
              ),
            ),
          ),
          createElement(
            'p',
            { className: 'mtg-swap__legend' },
            plural(report.sampleSize, 'matched seed'),
            ` · Helped/hurt counts compare the same permutation over deck slots [0..${String(props.deckCards.length - 1)}], changing only slot #${String(report.outSlot)}.`,
          ),
          createElement(
            'div',
            { className: 'mtg-swap__seed-groups' },
            seedGroup('Helped seeds', 'helped', report.helpedTotal, report.helpedSeeds, selectedSeed, (s) =>
              setSelectedSeed((was) => (was === s ? null : s)),
            ),
            seedGroup('Hurt seeds', 'hurt', report.hurtTotal, report.hurtSeeds, selectedSeed, (s) =>
              setSelectedSeed((was) => (was === s ? null : s)),
            ),
          ),
          inspectedOutcome === null
            ? null
            : createElement(
                'div',
                {
                  className: 'mtg-swap__inspector',
                  role: 'region',
                  'aria-label': `Matched seed ${inspectedOutcome.seed}`,
                },
                createElement(
                  'div',
                  { className: 'mtg-swap__inspector-head' },
                  createElement(
                    'strong',
                    null,
                    `Seed #${String(inspectedOutcome.index + 1)} (${inspectedOutcome.verdict}): ${inspectedOutcome.reasons.join(' · ') || 'Identical outcome'}`,
                  ),
                  createElement('code', { className: 'mtg-swap__seed-code' }, inspectedOutcome.seed),
                  props.onInspectSeed === undefined
                    ? null
                    : createElement(
                        'button',
                        {
                          type: 'button',
                          className: 'mtg-btn',
                          onClick: (): void => props.onInspectSeed?.(inspectedOutcome.seed, report.onThePlay),
                        },
                        INSPECT_IN_SAMPLE_HAND_LABEL,
                      ),
                ),
                createElement(
                  'div',
                  { className: 'mtg-swap__sides' },
                  handSide(`Before (${report.outName})`, 'before', inspectedOutcome.before),
                  handSide(`After (${report.inName})`, 'after', inspectedOutcome.after),
                ),
              ),
        );

  return createElement(
    'div',
    { ref: rootRef, className: 'mtg-swap', 'data-open': true },
    toggle,
    createElement('p', { className: 'mtg-swap__scope' }, SWAP_SCOPE_NOTE),
    controls,
    body,
  );
}
