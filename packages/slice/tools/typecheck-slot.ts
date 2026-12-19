import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';

const SLOTS = 2;
const BUSY = 200;
const POLL_MS = 5000;
const MAC_LOCK_DIR = '/tmp/mtg-tsc-mac-slot-0.lock';
const MAC_STALE_GRACE_MS = 5000;
const TSGO_BIN = './node_modules/.bin/tsgo';
const USE_TSGO = process.env.MTG_USE_TSC !== '1' && existsSync(TSGO_BIN);
const MIN_AVAILABLE_GIB = USE_TSGO ? 4 : 20;
const TSC_ARGS = [
  '--max-old-space-size=12288',
  './node_modules/typescript/bin/tsc',
  '--noEmit',
  '--incremental',
  '--tsBuildInfoFile',
  './.typecheck.tsbuildinfo',
];

function commandForSlot(): { readonly cmd: string; readonly args: readonly string[] } {
  return USE_TSGO ? { cmd: TSGO_BIN, args: ['--noEmit'] } : { cmd: process.execPath, args: TSC_ARGS };
}

function availableGib(): number {
  const line = readFileSync('/proc/meminfo', 'utf8').match(/^MemAvailable:\s+(\d+) kB/m);
  return line === null ? Infinity : Number(line[1]) / 1024 / 1024;
}

function tryRun(slot: number): Promise<number> {
  const { cmd, args } = commandForSlot();
  return new Promise((resolve) => {
    spawn('flock', ['-n', '-E', String(BUSY), `/tmp/mtg-tsc-slot-${slot}.lock`, cmd, ...args], {
      stdio: 'inherit',
    }).on('exit', (code) => resolve(code ?? 1));
  });
}

function spawnTsc(): Promise<number> {
  const { cmd, args } = commandForSlot();
  return new Promise((resolve) => {
    spawn(cmd, [...args], { stdio: 'inherit' }).on('exit', (code) => resolve(code ?? 1));
  });
}

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code !== 'ESRCH';
  }
}

function clearIfStaleMacLock(): boolean {
  try {
    const ageMs = Date.now() - statSync(MAC_LOCK_DIR).mtimeMs;
    if (ageMs <= MAC_STALE_GRACE_MS) return false;
    let pid = NaN;
    try {
      pid = Number(readFileSync(`${MAC_LOCK_DIR}/pid`, 'utf8').trim());
    } catch {
      pid = NaN;
    }
    if (Number.isInteger(pid) && pid > 0 && isPidAlive(pid)) return false;
    rmSync(MAC_LOCK_DIR, { recursive: true, force: true });
    return true;
  } catch {
    return false;
  }
}

function tryAcquireMacLock(): boolean {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      mkdirSync(MAC_LOCK_DIR);
      writeFileSync(`${MAC_LOCK_DIR}/pid`, `${process.pid}\n`, 'utf8');
      return true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
      if (!clearIfStaleMacLock()) return false;
    }
  }
  return false;
}

async function runMacSlot(): Promise<number> {
  let announced = 0;
  while (!tryAcquireMacLock()) {
    if (Date.now() - announced > 60_000) {
      announced = Date.now();
      process.stdout.write(
        'typecheck: queued on macOS; waiting for the single tsc slot. Bypass with MTG_TSC_BYPASS=1.\n',
      );
    }
    await new Promise((done) => setTimeout(done, POLL_MS));
  }
  const release = (): void => {
    try {
      rmSync(MAC_LOCK_DIR, { recursive: true, force: true });
    } catch {
      // ignore cleanup failures on exit
    }
  };
  const onSignal =
    (code: number): (() => void) =>
    () => {
      release();
      process.exit(code);
    };
  const onSigint = onSignal(130);
  const onSigterm = onSignal(143);
  process.once('SIGINT', onSigint);
  process.once('SIGTERM', onSigterm);
  try {
    return await spawnTsc();
  } finally {
    process.off('SIGINT', onSigint);
    process.off('SIGTERM', onSigterm);
    release();
  }
}

async function main(): Promise<number> {
  const bypass = process.env.MTG_TSC_BYPASS === '1' || process.argv.includes('--bypass');
  if (bypass || (hostname() !== 'ds-5090' && process.platform !== 'darwin')) {
    return spawnTsc();
  }
  if (process.platform === 'darwin') {
    return runMacSlot();
  }
  let announced = 0;
  for (;;) {
    if (availableGib() >= MIN_AVAILABLE_GIB) {
      for (let slot = 0; slot < SLOTS; slot += 1) {
        const code = await tryRun(slot);
        if (code !== BUSY) return code;
      }
    }
    if (Date.now() - announced > 60_000) {
      announced = Date.now();
      process.stdout.write(
        `typecheck: queued; waiting for one of ${SLOTS} slots and ${MIN_AVAILABLE_GIB} GiB free (now ${availableGib().toFixed(1)} GiB). ` +
          'The lander bypasses with MTG_TSC_BYPASS=1.\n',
      );
    }
    await new Promise((done) => setTimeout(done, POLL_MS));
  }
}

process.exitCode = await main();
