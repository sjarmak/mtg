import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { httpObservedBackend } from '../../src/net/backend-gateway';
import { startBackendService } from '../../tools/backend-service';
import { installedPrintedAdmissions } from '../../tools/printed-format-registry';
import { runPrintedConstructedForgeProof } from '../../tools/printed-constructed-forge';

vi.mock('../../tools/backend-service', () => ({ startBackendService: vi.fn() }));
vi.mock('../../tools/printed-format-registry', () => ({ installedPrintedAdmissions: vi.fn() }));
vi.mock('../../tools/printed-constructed-forge', () => ({ runPrintedConstructedForgeProof: vi.fn() }));

const priorArgv = process.argv;
const candidate = fileURLToPath(new URL('../fixtures/ktk-constructed-format-v1.json', import.meta.url));
const close = vi.fn(async () => undefined);
let directory: string;
let output: string;

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  directory = mkdtempSync(join(tmpdir(), 'mtg-constructed-verifier-'));
  output = join(directory, 'receipt.json');
  process.argv = [
    'node',
    'verify-printed-constructed',
    '--format',
    'ktk',
    '--candidate',
    candidate,
    '--out',
    output,
  ];
  vi.mocked(installedPrintedAdmissions).mockReturnValue({
    admissions: [
      {
        formatId: 'ktk',
        format: { id: 'ktk' },
        catalogs: [],
        evidence: { body: '{}', read: () => Buffer.from('{}') },
      },
    ],
    formats: [],
  });
});

afterEach(() => {
  process.argv = priorArgv;
  rmSync(directory, { recursive: true, force: true });
  vi.resetModules();
});

it.each([true, false])(
  'proves a routed partial format, not a withheld format (routed=%s)',
  async (routed) => {
    vi.mocked(startBackendService).mockResolvedValue({
      gateway: { host: '127.0.0.1', port: 12345, close },
      observed: {
        backend: httpObservedBackend({ id: 'forge-test', baseUrl: 'http://127.0.0.1:12345' }),
        formats: routed ? ['ktk'] : ['legacy-cube'],
      },
      message: 'Printed format ktk: verified runtime admission loaded, refusing 1 cards: Test Spell.',
      partial: [{ formatId: 'ktk', refusedCardNames: ['Test Spell'] }],
      withheld: routed ? [] : [{ formatId: 'ktk', reason: 'Runtime unavailable' }],
      close,
    });
    const receipt = { schemaVersion: 1 as const, formatId: 'ktk', formatSha256: 'a'.repeat(64), results: [] };
    vi.mocked(runPrintedConstructedForgeProof).mockResolvedValue(receipt);
    if (routed) {
      await import('../../tools/verify-printed-constructed');
      expect(JSON.parse(readFileSync(output, 'utf8'))).toEqual(receipt);
    } else {
      await expect(import('../../tools/verify-printed-constructed')).rejects.toThrow('Printed format ktk');
      expect(runPrintedConstructedForgeProof).not.toHaveBeenCalled();
    }
    expect(close).toHaveBeenCalledOnce();
  },
);
