import { createContext, createElement } from 'react';
import type { ReactElement } from 'react';
import { FormatSelect } from '../../app/FormatSelect';
import type { PlaySource } from './sources';

export const SOURCE_CHOICE_LABEL = 'Playing with';

export interface SourceChoiceProps {
  readonly sources: readonly PlaySource[];
  readonly selected: string | null;
  readonly onSource: (stem: string) => void;
  readonly compact?: boolean;
}

export const CommanderPoolChoice = createContext<SourceChoiceProps | null>(null);

export function hasCompactPools(sources: readonly PlaySource[]): boolean {
  return (
    sources.length <= 3 &&
    !sources.some((source) => source.kind === 'printed' && source.unavailableReason !== undefined)
  );
}

export function CommanderPools(props: SourceChoiceProps): ReactElement | null {
  if (props.sources.length < 2) return null;
  return createElement(
    'div',
    { className: 'mtg-roster__pools', role: 'group', 'aria-label': SOURCE_CHOICE_LABEL },
    props.sources.map((source) =>
      createElement(
        'button',
        {
          key: source.stem,
          type: 'button',
          className: 'mtg-btn',
          'aria-label': source.name,
          'aria-pressed': props.selected === source.stem,
          onClick: () => props.onSource(source.stem),
        },
        source.name.startsWith('Starter Commander')
          ? 'Starter'
          : source.name === 'Commander Preconstructed Decks'
            ? 'All'
            : source.name,
      ),
    ),
  );
}

export function playSourceEngineLabel(source: PlaySource | PlaySource['kind']): 'DSL' | 'Forge' {
  const kind = typeof source === 'string' ? source : source.kind;
  if (
    kind === 'kernel' ||
    kind === 'native-cube' ||
    kind === 'compiled-momir' ||
    kind === 'battle-box' ||
    kind === 'commander-table'
  )
    return 'DSL';
  if (typeof source !== 'string' && source.kind === 'printed' && source.nativeEngine === true) return 'DSL';
  return 'Forge';
}

export function SourceChoice(props: SourceChoiceProps): ReactElement | null {
  if (props.sources.length === 0) return null;
  if (
    props.compact !== true &&
    props.sources.length < 2 &&
    !props.sources.some((source) => source.kind === 'printed' && source.unavailableReason !== undefined)
  )
    return null;
  const showEngine = props.sources.some((source) => playSourceEngineLabel(source) === 'Forge');
  return createElement(
    'div',
    { className: 'mtg-group' },
    props.compact === true
      ? null
      : createElement('h2', { className: 'mtg-group__title' }, SOURCE_CHOICE_LABEL),
    createElement(
      'div',
      { className: 'mtg-source-choice', role: 'group', 'aria-label': SOURCE_CHOICE_LABEL },
      createElement(FormatSelect, {
        label: SOURCE_CHOICE_LABEL,
        selected: props.selected,
        onSelect: props.onSource,
        options: props.sources.map((source) => {
          const label = showEngine ? `${source.name} (${playSourceEngineLabel(source)})` : source.name;
          const reason = source.kind === 'printed' ? source.unavailableReason : undefined;
          return {
            value: source.stem,
            label: reason === undefined ? label : `${label} — ${reason}`,
            group:
              (source.kind === 'kernel' ||
                source.kind === 'commander-table' ||
                source.kind === 'native-cube') &&
              source.origin === 'custom'
                ? ('Custom' as const)
                : showEngine
                  ? playSourceEngineLabel(source)
                  : ('Official' as const),
            disabled: reason !== undefined,
          };
        }),
      }),
    ),
  );
}
