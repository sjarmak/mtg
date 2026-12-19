import { createElement as h, useState } from 'react';
import type { ReactElement } from 'react';
import type { PreparedPrintedLimitedFormat } from '@mtg/draft-export';
import { DRAFT_RESUME_LABEL } from '../draft/DraftChooser';
import { savedRunSelect } from '../play/PlayLanding';
import { PLAY_RESUME_LABEL } from '../play/SealedChooser';
import { readPrintedLibrary } from './printed-library';
import type { PrintedLibraryEntry } from './printed-library';

interface Props {
  readonly prepared: PreparedPrintedLimitedFormat;
  readonly mode: PrintedLibraryEntry['mode'];
  readonly onResume: (seed: string) => void;
}

export function PrintedSavedSessions({ prepared, mode, onResume }: Props): ReactElement | null {
  const [library] = useState(() => readPrintedLibrary(prepared.format.id, prepared.fingerprint));
  if (library.error !== null) return h('p', { role: 'alert' }, library.error);
  return savedRunSelect(
    mode === 'draft' ? DRAFT_RESUME_LABEL : PLAY_RESUME_LABEL,
    library.entries
      .filter((entry) => entry.mode === mode && entry.issue === null)
      .map((entry) => ({ value: entry.seed, label: entry.seed })),
    onResume,
  );
}
