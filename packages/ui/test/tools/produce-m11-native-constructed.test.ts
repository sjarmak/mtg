import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { canonicalJson, parseCardsDocumentJson } from '@mtg/dsl';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { parseReducedEmitArgs, runReducedEmitter } from '../../../dsl-coverage/tools/reference-reduced';
import { nativeConstructedQualified } from '../../src/lab/native-constructed';
import { bindNativeConstructedFormat } from '../../tools/native-constructed';

const pinned = join(process.cwd(), 'packages/data/data/m11');
const scratch = mkdtempSync(join(tmpdir(), 'm11-pin-'));
let setJson: string;
let reference: unknown;
afterAll(() => rmSync(scratch, { recursive: true, force: true }));
beforeAll(() => {
  runReducedEmitter(parseReducedEmitArgs(['--out', scratch, '--set', 'M11']));
  setJson = readFileSync(join(scratch, 'm11', 'set.json'), 'utf8');
  reference = JSON.parse(readFileSync(join(scratch, 'm11', 'reduced.json'), 'utf8'));
}, 60_000);

const read = (name: string): unknown => JSON.parse(readFileSync(join(pinned, name), 'utf8'));

async function qualifies(json: string): Promise<boolean> {
  const { format } = await bindNativeConstructedFormat(
    read('m11-constructed-format-v1.json'),
    read('m11-printed-catalog-v1.json'),
    { reference, setJson: json },
  );
  return nativeConstructedQualified(
    { schemaVersion: 1, formats: [format] },
    parseCardsDocumentJson(json),
  );
}

it('qualifies the M11 cards the stager builds on the pinned digests', async () => {
  expect(await qualifies(setJson)).toBe(true);
}, 60_000);

it('refuses M11 once any compiled card changes', async () => {
  const document = JSON.parse(setJson) as { cards: { name: string }[] };
  document.cards[0] = { ...document.cards[0]!, name: `${document.cards[0]!.name} changed` };
  const changed = JSON.stringify(document);
  expect(createHash('sha256').update(canonicalJson(parseCardsDocumentJson(changed))).digest('hex')).not.toBe(
    createHash('sha256').update(canonicalJson(parseCardsDocumentJson(setJson))).digest('hex'),
  );
  expect(await qualifies(changed)).toBe(false);
}, 60_000);
