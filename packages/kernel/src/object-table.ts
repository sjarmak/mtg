/**
 * The table of every game object, keyed by object id (#310).
 *
 * `ObjectTable` is opaque: nothing outside this file indexes, spreads or
 * iterates it directly. Every emitted event keeps the state it saw
 * (`Trace.eventStates`), so the table cannot be updated in place; a write has
 * to leave every older version intact. A plain record made each write copy the
 * whole table, so a batch of N tokens cost N times the table. Here the table is
 * a persistent radix trie keyed on the id's counter (`o<n>`, see `objectId`):
 * a write copies one root-to-leaf path of 32-slot nodes and shares the rest.
 *
 * The table stays plain data (nested arrays and numbers), so it survives
 * `structuredClone` and worker boundaries as-is. Two tables with the same
 * entries inserted in the same order have the same shape, so deep equality and
 * `stateFingerprint` (which hashes `objectRecord`) behave as the record did.
 *
 * Iteration is insertion order, exactly as the record's own key order was. Ids
 * are minted ascending, so insertion order is normally counter order and the
 * trie is walked directly; the first insert below the largest counter builds
 * an explicit order list, and iteration follows that from then on.
 */
import { bearsTriggeredAbility, blocksLayerWalkSkip } from './battlefield-summary';
import type { ObjectId } from './ids';
import { copiableCardOf } from './state';
import type { GameObject } from './state';

declare const objectTableBrand: unique symbol;

export interface ObjectTable {
  readonly [objectTableBrand]: true;
}

const BITS = 5;
const WIDTH = 1 << BITS;
const MASK = WIDTH - 1;

/** A 32-slot node: leaves hold the stored values, inner nodes hold child nodes. */
type Node = readonly unknown[];

/** Values keyed by non-negative integers; `shift` is the root's bit offset. */
interface Trie {
  readonly shift: number;
  readonly root: Node;
}

/**
 * How many objects whose record says `battlefield` have a copiable card that
 * blocks the layer-walk skip, and how many print a triggered ability. Kept on
 * every write so `layers.ts` can answer both questions without walking the
 * board (#310); see `battlefieldCounts`.
 */
interface BattlefieldCounts {
  readonly skipBlockers: number;
  readonly triggerBearers: number;
}

interface TableData extends BattlefieldCounts {
  readonly objects: Trie;
  readonly size: number;
  /** The largest counter present, or -1 when empty. */
  readonly max: number;
  /** Counters in insertion order, kept only once an insert arrived out of counter order. */
  readonly order: Trie | null;
}

type ObjectRecord = Readonly<Record<ObjectId, GameObject>>;

const EMPTY_NODE: Node = Object.freeze(new Array<unknown>(WIDTH).fill(undefined));
const EMPTY_TRIE: Trie = { shift: 0, root: EMPTY_NODE };
const EMPTY: TableData = {
  objects: EMPTY_TRIE,
  size: 0,
  max: -1,
  order: null,
  skipBlockers: 0,
  triggerBearers: 0,
};

/**
 * Below this many objects the table is just the plain record: on a normal board
 * a whole-record copy is cheap and a native property read beats any trie walk,
 * and reads far outnumber writes. Only boards past it (token runaways) pay for
 * the trie, where the copies it saves dominate. The form depends only on the
 * size, so equal tables still have equal shapes.
 */
const TRIE_AT = 512;

interface SmallTable extends BattlefieldCounts {
  readonly record: ObjectRecord;
}
type Table = SmallTable | TableData;
const EMPTY_SMALL: SmallTable = { record: {}, skipBlockers: 0, triggerBearers: 0 };
const isSmall = (table: Table): table is SmallTable => 'record' in table;

const data = (table: ObjectTable): Table => table as unknown as Table;
const brand = (table: Table): ObjectTable => table as unknown as ObjectTable;

function trieGet(trie: Trie, index: number): unknown {
  if (index >= 2 ** (trie.shift + BITS)) return undefined;
  let node: Node | undefined = trie.root;
  for (let shift = trie.shift; shift > 0; shift -= BITS) {
    node = node[(index >>> shift) & MASK] as Node | undefined;
    if (node === undefined) return undefined;
  }
  return node[index & MASK];
}

function nodeSet(node: Node, shift: number, index: number, value: unknown): Node {
  const copy = node.slice();
  const slot = (index >>> shift) & MASK;
  copy[slot] =
    shift === 0 ? value : nodeSet((node[slot] as Node | undefined) ?? EMPTY_NODE, shift - BITS, index, value);
  return copy;
}

function trieSet(trie: Trie, index: number, value: unknown): Trie {
  let { shift, root } = trie;
  while (index >= 2 ** (shift + BITS)) {
    const grown = EMPTY_NODE.slice();
    grown[0] = root;
    root = grown;
    shift += BITS;
  }
  return { shift, root: nodeSet(root, shift, index, value) };
}

/** Visit every stored value, ascending by index. */
function trieEach(trie: Trie, visit: (index: number, value: unknown) => void): void {
  const walk = (node: Node, shift: number, base: number): void => {
    for (let slot = 0; slot < WIDTH; slot++) {
      const child = node[slot];
      if (child === undefined) continue;
      const index = base + slot * 2 ** shift;
      if (shift === 0) visit(index, child);
      else walk(child as Node, shift - BITS, index);
    }
  };
  walk(trie.root, trie.shift, 0);
}

/** Visit every object with its counter, in table order. */
function tableEach(table: TableData, visit: (counter: number, object: GameObject) => void): void {
  if (table.order === null)
    trieEach(table.objects, (counter, object) => visit(counter, object as GameObject));
  else
    trieEach(table.order, (_seq, counter) =>
      visit(counter as number, trieGet(table.objects, counter as number) as GameObject),
    );
}

/** `o<n>` to `n`, or -1 for any id `objectId` cannot have minted. */
const counters = new Map<string, number>();
function counterOf(oid: ObjectId): number {
  let counter = counters.get(oid);
  if (counter === undefined) {
    counter = /^o(?:0|[1-9]\d{0,8})$/u.test(oid) ? Number(oid.slice(1)) : -1;
    counters.set(oid, counter);
  }
  return counter;
}

const SKIP_BLOCKER = 1;
const TRIGGER_BEARER = 2;
/** Both predicates per copiable card, asked once per card rather than once per write. */
const cardFlags = new WeakMap<object, number>();

function battlefieldFlags(object: GameObject | undefined): number {
  if (object === undefined || object.zone !== 'battlefield') return 0;
  const card = copiableCardOf(object);
  let flags = cardFlags.get(card);
  if (flags === undefined) {
    flags =
      (blocksLayerWalkSkip(card) ? SKIP_BLOCKER : 0) | (bearsTriggeredAbility(card) ? TRIGGER_BEARER : 0);
    cardFlags.set(card, flags);
  }
  return flags;
}

/** `counts` with one object's contribution replaced: `before` out, `after` in. */
function recount(
  counts: BattlefieldCounts,
  before: GameObject | undefined,
  after: GameObject,
): BattlefieldCounts {
  const was = battlefieldFlags(before);
  const now = battlefieldFlags(after);
  if (was === now) return counts;
  return {
    skipBlockers: counts.skipBlockers - (was & SKIP_BLOCKER) + (now & SKIP_BLOCKER),
    triggerBearers: counts.triggerBearers - ((was & TRIGGER_BEARER) >> 1) + ((now & TRIGGER_BEARER) >> 1),
  };
}

function set(table: TableData, oid: ObjectId, object: GameObject): TableData {
  const counter = counterOf(oid);
  if (counter < 0) throw new Error(`object table key is not an object id: ${oid}`);
  const objects = trieSet(table.objects, counter, object);
  const previous = trieGet(table.objects, counter) as GameObject | undefined;
  const { skipBlockers, triggerBearers } = recount(table, previous, object);
  if (previous !== undefined) return { ...table, objects, skipBlockers, triggerBearers };
  let order = table.order;
  if (order === null && counter < table.max) {
    // The first out-of-order insert: record the order so far, which is counter order.
    let seq = 0;
    let built = EMPTY_TRIE;
    trieEach(table.objects, (present) => {
      built = trieSet(built, seq++, present);
    });
    order = built;
  }
  return {
    objects,
    size: table.size + 1,
    max: Math.max(table.max, counter),
    order: order === null ? null : trieSet(order, table.size, counter),
    skipBlockers,
    triggerBearers,
  };
}

/** A table holding exactly these entries, for setup, scenarios and fixtures. */
export function objectTable(entries: ObjectRecord = {}): ObjectTable {
  return withObjects(brand(EMPTY_SMALL), entries);
}

/** The object under this id, or `undefined` when the table has none. */
export function lookupObject(table: ObjectTable, oid: ObjectId): GameObject | undefined {
  const current = data(table);
  if (isSmall(current)) return current.record[oid];
  const counter = counterOf(oid);
  return counter < 0 ? undefined : (trieGet(current.objects, counter) as GameObject | undefined);
}

/** A new table with these entries set, each under its own key; `table` is unchanged. */
export function withObjects(table: ObjectTable, entries: ObjectRecord): ObjectTable {
  const current = data(table);
  if (isSmall(current)) {
    const record = { ...current.record, ...entries };
    if (Object.keys(record).length < TRIE_AT) {
      let counts: BattlefieldCounts = current;
      for (const oid in entries) counts = recount(counts, current.record[oid], entries[oid]!);
      return brand({ record, skipBlockers: counts.skipBlockers, triggerBearers: counts.triggerBearers });
    }
    // Crossing the threshold replays the record in its own order into a trie.
    let grown = EMPTY;
    for (const oid in record) grown = set(grown, oid, record[oid]!);
    return brand(grown);
  }
  let next = current;
  for (const oid in entries) next = set(next, oid, entries[oid]!);
  return brand(next);
}

/** A trie table's iteration, built once per table version: a state is read far more often than written. */
const trieEntriesCache = new WeakMap<TableData, readonly (readonly [ObjectId, GameObject])[]>();
const trieObjectsCache = new WeakMap<TableData, readonly GameObject[]>();

function trieEntries(table: TableData): readonly (readonly [ObjectId, GameObject])[] {
  let entries = trieEntriesCache.get(table);
  if (entries === undefined) {
    const out: (readonly [ObjectId, GameObject])[] = [];
    tableEach(table, (counter, object) => out.push([`o${String(counter)}`, object]));
    entries = out;
    trieEntriesCache.set(table, entries);
  }
  return entries;
}

/** Every object, in table order. */
export function tableObjects(table: ObjectTable): readonly GameObject[] {
  const current = data(table);
  if (isSmall(current)) return Object.values(current.record);
  let objects = trieObjectsCache.get(current);
  if (objects === undefined) {
    objects = trieEntries(current).map(([, object]) => object);
    trieObjectsCache.set(current, objects);
  }
  return objects;
}

/** Every object id, in table order. */
export function tableObjectIds(table: ObjectTable): readonly ObjectId[] {
  const current = data(table);
  return isSmall(current) ? Object.keys(current.record) : trieEntries(current).map(([oid]) => oid);
}

/** Every `[id, object]` pair, in table order. */
export function tableEntries(table: ObjectTable): readonly (readonly [ObjectId, GameObject])[] {
  const current = data(table);
  return isSmall(current) ? Object.entries(current.record) : trieEntries(current);
}

/**
 * The table as a plain record, in table order, for serialization
 * (`stateFingerprint`, byte counts) and the few readers that share code with a
 * non-kernel object record. Linear in a large table: not for hot paths.
 */
export function objectRecord(table: ObjectTable): ObjectRecord {
  const current = data(table);
  return isSmall(current) ? current.record : Object.fromEntries(trieEntries(current));
}

/**
 * Counts over every object whose record says `battlefield`. Arrivals write the
 * record before appending to `GameState.battlefield` and departures drop the id
 * before rewriting the record (`zones.ts`), so these objects are always a
 * superset of the battlefield list: a zero here proves a zero there. A
 * non-zero count settles nothing, and the caller walks the list.
 */
export function battlefieldCounts(table: ObjectTable): BattlefieldCounts {
  const { skipBlockers, triggerBearers } = data(table);
  return { skipBlockers, triggerBearers };
}
