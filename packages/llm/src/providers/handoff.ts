/**
 * A transport whose model is whoever answers a file.
 *
 * `send` writes the request to `<dir>/<id>.request.json` and waits for
 * `<dir>/<id>.response.json`. The answerer is an agent outside this process,
 * typically the agent of the thread that started the run, which reads the
 * request, decides, and writes the response with `tools/handoff.ts answer`.
 * Everything around the call is unchanged: the core still parses, validates
 * and repairs, and the caller's own checks still run, so a handoff run differs
 * from a claude-cli run only in who answered.
 *
 * Both files stay in the directory after the call, so the directory is the
 * record of every prompt and answer. The answerer states its model in the
 * response, and that is the model the completion reports; nobody here can see
 * what it was billed, so the cost is `unknown` and its dollars are zero.
 *
 * There is no default directory: a run that forgot to name one must fail
 * rather than wait on a path nobody is watching.
 */
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { LlmConfigError, LlmTransportError } from '../errors';
import type { JsonSchema, LlmTransport, RawRequest, RawResponse } from '../types';
import { ZERO_USAGE } from '../types';

export const HANDOFF_DIR_ENV = 'MTG_LLM_HANDOFF_DIR';
export const HANDOFF_TIMEOUT_ENV = 'MTG_LLM_HANDOFF_TIMEOUT_MS';
/** An agent reads a long prompt and thinks before answering; an hour is the stated ceiling. */
export const DEFAULT_HANDOFF_TIMEOUT_MS = 3_600_000;
const POLL_MS = 250;

export const HandoffRequestSchema = z.strictObject({
  schemaVersion: z.literal(1),
  id: z.string().min(1),
  system: z.string(),
  prompt: z.string(),
  jsonSchema: z.record(z.string(), z.unknown()),
  maxTokens: z.number().int().positive(),
});
export type HandoffRequest = z.infer<typeof HandoffRequestSchema>;

export const HandoffResponseSchema = z.strictObject({
  schemaVersion: z.literal(1),
  /** The model that decided, as the answerer states it. */
  model: z.string().trim().min(1),
  /** The answer, exactly as a model would have returned it: one JSON value. */
  text: z.string(),
});
export type HandoffResponse = z.infer<typeof HandoffResponseSchema>;

export interface HandoffOptions {
  readonly dir?: string;
  readonly timeoutMs?: number;
  readonly env?: Readonly<Record<string, string | undefined>>;
}

export function handoffRequestPath(dir: string, id: string): string {
  return join(dir, `${id}.request.json`);
}

export function handoffResponsePath(dir: string, id: string): string {
  return join(dir, `${id}.response.json`);
}

/** Write a file so a reader polling for it never sees it half written. */
export function writeAtomically(path: string, content: string): void {
  const temporary = `${path}.${randomUUID()}.tmp`;
  writeFileSync(temporary, content, { flag: 'wx' });
  renameSync(temporary, path);
}

/** Requests in the directory that have no response yet, oldest first. */
export function pendingHandoffs(dir: string): readonly HandoffRequest[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((file) => file.endsWith('.request.json'))
    .sort()
    .map((file) => HandoffRequestSchema.parse(JSON.parse(readFileSync(join(dir, file), 'utf8'))))
    .filter((request) => !existsSync(handoffResponsePath(dir, request.id)));
}

function resolveTimeout(options: HandoffOptions, env: Readonly<Record<string, string | undefined>>): number {
  if (options.timeoutMs !== undefined) return options.timeoutMs;
  const raw = env[HANDOFF_TIMEOUT_ENV];
  if (raw === undefined || raw.trim() === '') return DEFAULT_HANDOFF_TIMEOUT_MS;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new LlmConfigError(`${HANDOFF_TIMEOUT_ENV} must be a positive whole number of ms, got ${raw}`);
  }
  return parsed;
}

async function awaitResponse(path: string, timeoutMs: number): Promise<HandoffResponse> {
  const deadline = Date.now() + timeoutMs;
  while (!existsSync(path)) {
    if (Date.now() >= deadline) {
      throw new LlmTransportError('handoff', `no answer at ${path} after ${String(timeoutMs)}ms`);
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  const parsed = HandoffResponseSchema.safeParse(JSON.parse(readFileSync(path, 'utf8')));
  if (!parsed.success) {
    throw new LlmTransportError(
      'handoff',
      `${path} is not a handoff response: ${z.prettifyError(parsed.error)}`,
    );
  }
  return parsed.data;
}

export function createHandoffTransport(options: HandoffOptions = {}): LlmTransport {
  const env = options.env ?? process.env;
  const dir = options.dir ?? env[HANDOFF_DIR_ENV];
  if (dir === undefined || dir.trim() === '') {
    throw new LlmConfigError(
      `the handoff provider needs ${HANDOFF_DIR_ENV} to name the directory its answerer watches`,
    );
  }
  const timeoutMs = resolveTimeout(options, env);
  mkdirSync(dir, { recursive: true });

  return {
    name: 'handoff',
    model: 'handoff',
    async send(request: RawRequest): Promise<RawResponse> {
      const id = `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`;
      const handoff: HandoffRequest = {
        schemaVersion: 1,
        id,
        system: request.system,
        prompt: request.prompt,
        jsonSchema: request.jsonSchema as JsonSchema & Record<string, unknown>,
        maxTokens: request.maxTokens,
      };
      writeAtomically(handoffRequestPath(dir, id), `${JSON.stringify(handoff, null, 2)}\n`);
      const response = await awaitResponse(handoffResponsePath(dir, id), timeoutMs);
      return {
        text: response.text,
        usage: ZERO_USAGE,
        costUsd: 0,
        costSource: 'unknown',
        model: response.model,
      };
    },
  };
}
