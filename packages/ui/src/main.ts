/**
 * Browser entry point for `packages/ui/index.html`.
 *
 * The card list is the DSL's own example set, committed, so the dev app is
 * alive without a build step and without reading `out/`.
 *
 * The analysis documents are neither committed nor derivable from it: a
 * measured run is a sweep somebody paid for, true about one set at one
 * revision. `npm run analyze` writes them and a fresh checkout gets the
 * Analysis tab's `absent` state naming that command.
 *
 * The statistics log is the same kind of thing and used to be treated as the
 * card list instead — a committed three-game slice of a TGR run, served under
 * whatever set the lab had opened. `npm run play` stages one now, and only when
 * a log on disk is about the set being played (`tools/stage-run-log.ts`).
 *
 * The event log is not committed and deliberately: a recorded game is about a
 * megabyte, and one in git is a megabyte that quietly stops matching the engine
 * the day the kernel changes how a game plays. `npm run play` records it from
 * pinned seeds before it opens the lab, and a bare `vite dev` gets the Replay
 * tab's `absent` state naming that command.
 */
import { createElement } from 'react';
import { EXAMPLE_CARDS } from '@mtg/dsl';
import { LabApp } from './dev/LabApp';
import { COMPILED_MOMIR_FILE } from './lab/compiled-momir';
import { COMPILED_BATTLE_BOX_FILE } from './lab/battle-box';
import { COMPILED_HISTORICAL_DECKS_FILE } from './lab/historical-decks';
import { NATIVE_TABLE_ART } from './lab/native-table-art';
import { SET_INDEX_URL } from './lab/set-index';
import { PRINTED_FORMAT_INDEX_URL } from './lab/printed-format';
import { OFFICIAL_TOKENS_URL } from './lab/token-art';
import { EVIDENCE_URL } from './routes/analysis/evidence-record';
import { hasStaticAsset } from './net/static-client';
import { mount } from './mount';
import type { CommanderTable } from './lab/commander-table';

declare const __MTG_COMMANDER_TABLE__: CommanderTable | null | undefined;
declare const __MTG_APP_TITLE__: string | null | undefined;
declare const __MTG_HIDE_COMMANDER__: boolean | undefined;
declare const __MTG_NATIVE_ONLY__: boolean | undefined;

const appTitle =
  typeof __MTG_APP_TITLE__ === 'string' && __MTG_APP_TITLE__.length > 0 ? __MTG_APP_TITLE__ : 'The Taproom';
const hideCommander = typeof __MTG_HIDE_COMMANDER__ === 'boolean' && __MTG_HIDE_COMMANDER__;
const nativeOnly = typeof __MTG_NATIVE_ONLY__ === 'boolean' ? __MTG_NATIVE_ONLY__ : true;

mount(
  'root',
  createElement(LabApp, {
    commanderTable: typeof __MTG_COMMANDER_TABLE__ === 'undefined' ? null : (__MTG_COMMANDER_TABLE__ ?? null),
    ...(hideCommander ? { hiddenSubs: ['commander'] as const } : {}),
    ...(nativeOnly ? { nativeOnly: true } : {}),
    // Staged by `npm run play` when a statistics log about the staged set is on
    // disk; absent otherwise, which leaves the Analysis tab's games section
    // naming `npm run slice` rather than summarizing somebody else's run.
    ...(hasStaticAsset('replay.slice.jsonl') ? { replayUrl: 'replay.slice.jsonl' } : {}),
    // Written by `npm run analyze`; absent in a fresh checkout, which leaves the
    // Analysis tab naming that command rather than showing an empty dashboard.
    ...(hasStaticAsset('analysis.json') ? { analysisUrl: 'analysis.json' } : {}),
    // Static reference profiles staged for the executable set by `npm run play`.
    ...(hasStaticAsset('calibration.json') ? { calibrationUrl: 'calibration.json' } : {}),
    // Optional paired before/after proposal. Missing is a named Analysis state.
    ...(hasStaticAsset('retune.json') ? { retuneUrl: 'retune.json' } : {}),
    // Staged by `npm run play` from the ledgers under `out/` and the recorded
    // games under `data/gameplay/`; absent leaves the Analysis tab's evidence
    // section naming the command that scans them.
    ...(hasStaticAsset(EVIDENCE_URL) ? { evidenceUrl: EVIDENCE_URL } : {}),
    // Staged by `npm run play`; absent in a plain `vite dev`, which leaves the
    // Replay tab saying which command records one.
    ...(hasStaticAsset('replay.events.jsonl') ? { eventLogUrl: 'replay.events.jsonl' } : {}),
    // Staged by `npm run play`; absent in a plain `vite dev`, which falls back
    // to dealing sealed packs from the example cards. The fallback for a page
    // with no index: when the index below resolves, the set, its art and its
    // decks all come off the row the picker has selected.
    ...(hasStaticAsset('set.json') ? { setUrl: 'set.json' } : {}),
    // One row per set `npm run play` found and staged, each a bundle under
    // `public/sets/<stem>/`. The shell draws a picker over it, so switching
    // sets is a click rather than a server restart. Absent in a plain `vite
    // dev`, which leaves the three flat urls above answering as they always did.
    ...(hasStaticAsset(SET_INDEX_URL) ? { setIndexUrl: SET_INDEX_URL } : {}),
    ...(hasStaticAsset('native-constructed-inventory.json')
      ? { nativeConstructedInventoryUrl: 'native-constructed-inventory.json' }
      : {}),
    ...(hasStaticAsset(PRINTED_FORMAT_INDEX_URL) ? { printedFormatIndexUrl: PRINTED_FORMAT_INDEX_URL } : {}),
    ...(hasStaticAsset(COMPILED_MOMIR_FILE) ? { compiledMomirUrl: COMPILED_MOMIR_FILE } : {}),
    ...(hasStaticAsset(COMPILED_BATTLE_BOX_FILE) ? { compiledBattleBoxUrl: COMPILED_BATTLE_BOX_FILE } : {}),
    ...(hasStaticAsset(COMPILED_HISTORICAL_DECKS_FILE)
      ? { compiledHistoricalDecksUrl: COMPILED_HISTORICAL_DECKS_FILE }
      : {}),
    ...(hasStaticAsset(NATIVE_TABLE_ART) ? { nativeTableArtUrl: NATIVE_TABLE_ART } : {}),
    // Staged by `npm run lab`; absent until something builds a deck, which the
    // Deck tab says rather than showing an empty page.
    ...(hasStaticAsset('deck.json') ? { deckUrl: 'deck.json' } : {}),
    // Staged by `npm run play` alongside the set, when a precon file exists for
    // it. Absent leaves the Play tab a sealed builder and nothing else.
    ...(hasStaticAsset('precons.json') ? { preconUrl: 'precons.json' } : {}),
    // Staged by `npm run play` alongside the set, when that set has been through
    // the art pipeline. Absent leaves every card on its pending frame.
    ...(hasStaticAsset('art.json') ? { artUrl: 'art.json' } : {}),
    // A separate printed-card artifact: it is never parsed as a generated set, and is omitted in DSL-only external builds.
    ...(nativeOnly
      ? {}
      : {
          ...(hasStaticAsset('legacy-cube-2021-card-catalog-v1.json')
            ? { legacyCubeUrl: 'legacy-cube-2021-card-catalog-v1.json' }
            : {}),
          ...(hasStaticAsset('legacy-cube-advisor-calibration.json')
            ? { legacyCubeCalibrationUrl: 'legacy-cube-advisor-calibration.json' }
            : {}),
          ...(hasStaticAsset('legacy-cube-2021-forge-ready-v1.json')
            ? { legacyCubeForgeReadyUrl: 'legacy-cube-2021-forge-ready-v1.json' }
            : {}),
          ...(hasStaticAsset('legacy-cube-2021-token-printings-v1.json')
            ? { legacyCubeTokensUrl: 'legacy-cube-2021-token-printings-v1.json' }
            : {}),
        }),
    ...(hasStaticAsset(OFFICIAL_TOKENS_URL) ? { officialTokensUrl: OFFICIAL_TOKENS_URL } : {}),
    cards: EXAMPLE_CARDS,
    title: appTitle,
  }),
);
