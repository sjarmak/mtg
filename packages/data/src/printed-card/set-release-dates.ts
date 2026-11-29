import type Database from 'better-sqlite3';

export interface SetReleaseDates {
  readonly schemaVersion: 1;
  readonly releaseDates: Readonly<Record<string, string | null>>;
}

/**
 * Every writer stores `set_code` upper-cased (`scryfall/mappers.ts`,
 * `store/lab-cards.ts`), so the lookup upper-cases its argument instead of
 * comparing with `COLLATE NOCASE`. A NOCASE comparison cannot use
 * `printing_set_idx` and scanned the whole store once per code: 8.5 GB read
 * for one launch's 54 codes (#335), against 17 MB through the index.
 */
const EARLIEST_PRINTING = `
  SELECT MIN(released_at) AS released_at
  FROM printing
  WHERE set_code = ? AND released_at IS NOT NULL
`;

export function readSetReleaseDates(
  database: Database.Database,
  setCodes: readonly string[],
): SetReleaseDates {
  const statement = database.prepare(EARLIEST_PRINTING);
  const releaseDates = Object.fromEntries(
    setCodes.map((code) => {
      const upper = code.toUpperCase();
      const row = statement.get(upper) as { readonly released_at: string | null };
      return [upper, row.released_at];
    }),
  );
  return { schemaVersion: 1, releaseDates };
}
