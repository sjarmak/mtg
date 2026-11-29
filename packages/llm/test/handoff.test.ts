/**
 * The handoff transport, driven through the provider core the way decklab
 * drives it: a request goes to disk, something outside answers it, and the
 * core parses and validates the answer exactly as it would a model's.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createProvider } from '../src/core';
import { LlmConfigError, LlmTransportError } from '../src/errors';
import {
  createHandoffTransport,
  handoffResponsePath,
  pendingHandoffs,
  type HandoffRequest,
} from '../src/providers/handoff';
import { makeTempDir, removeTempDir } from './helpers';

let dir = '';
beforeEach(() => {
  dir = makeTempDir();
});
afterEach(() => {
  removeTempDir(dir);
});

/** Answer each request as it appears, in order, until the answers run out. */
async function answerEach(texts: readonly string[], model = 'gpt-test'): Promise<readonly HandoffRequest[]> {
  const seen: HandoffRequest[] = [];
  while (seen.length < texts.length) {
    const [next] = pendingHandoffs(dir);
    if (next === undefined) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      continue;
    }
    writeFileSync(
      handoffResponsePath(dir, next.id),
      JSON.stringify({ schemaVersion: 1, model, text: texts[seen.length] }),
    );
    seen.push(next);
  }
  return seen;
}

const schema = z.object({ landCount: z.int().min(20).max(27) });

describe('handoff transport', () => {
  it('hands the prompt out, returns the answer validated, and reports the answerer as the model', async () => {
    const provider = createProvider(createHandoffTransport({ dir }));
    const [completion, requests] = await Promise.all([
      provider.complete({ system: 'You build decks.', prompt: 'How many lands?', schema }),
      answerEach(['{"landCount": 24}']),
    ]);

    expect(completion.value).toEqual({ landCount: 24 });
    expect(completion.meta.provider).toBe('handoff');
    expect(completion.meta.model).toBe('gpt-test');
    expect(completion.meta.costSource).toBe('unknown');
    expect(requests[0]?.system).toBe('You build decks.');
    expect(requests[0]?.prompt).toContain('How many lands?');
    // Both halves stay on disk as the record of the run.
    expect(readdirSync(dir).toSorted()).toEqual([
      `${requests[0]!.id}.request.json`,
      `${requests[0]!.id}.response.json`,
    ]);
  });

  it('sends an answer that fails the schema back through the core as a second request', async () => {
    const provider = createProvider(createHandoffTransport({ dir }), { maxAttempts: 2 });
    const [completion, requests] = await Promise.all([
      provider.complete({ system: 's', prompt: 'How many lands?', schema }),
      answerEach(['{"landCount": 40}', '{"landCount": 25}']),
    ]);
    expect(completion.value).toEqual({ landCount: 25 });
    expect(requests).toHaveLength(2);
    expect(requests[1]!.id).not.toBe(requests[0]!.id);
  });

  it('fails after its timeout when nobody answers, leaving the request on disk', async () => {
    const transport = createHandoffTransport({ dir, timeoutMs: 300 });
    await expect(
      transport.send({ system: 's', prompt: 'p', jsonSchema: { type: 'object' }, maxTokens: 10 }),
    ).rejects.toThrow(LlmTransportError);
    const left = readdirSync(dir);
    expect(left).toHaveLength(1);
    expect(JSON.parse(readFileSync(join(dir, left[0]!), 'utf8'))).toMatchObject({ prompt: 'p' });
  });

  it('refuses to start without a directory to hand off to', () => {
    expect(() => createHandoffTransport({ env: {} })).toThrow(LlmConfigError);
    expect(() => createHandoffTransport({ env: { MTG_LLM_HANDOFF_DIR: dir } })).not.toThrow();
  });
});
