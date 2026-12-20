/**
 * Node-side entry point for the replay event-log recorder.
 *
 * The browser-safe recording kernel lives in `../src/replay/record-kernel.ts`
 * so both Node launchers and offline browser replay reconstruction share one
 * schema-validated implementation.
 */
export {
  ReplayDivergedError,
  STACK_ENTRY_KEYS_HANDLED,
  decisionRecord,
  gameRecordOf,
  recordChoices,
  recordGame,
  snapshotOf,
  stepRecord,
  writeEventLog,
} from '../src/replay/record-kernel';
export type {
  RecordChoicesOptions,
  RecordGameOptions,
  RecordedGame,
  StackEntryKeysCovered,
} from '../src/replay/record-kernel';
