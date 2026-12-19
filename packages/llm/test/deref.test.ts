/**
 * `inlineRefs`, and the two properties the fixture corpus depends on: an
 * unchanged contract keeps its key across a change of encoding, and an
 * expansion that cannot terminate leaves the schema valid rather than
 * truncating it.
 */
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { inlineRefs } from '../src/deref';
import { fixtureKey, toJsonSchema } from '../src/schema';

const Point = z.object({ x: z.int(), y: z.int() });
const Segment = z.object({ from: Point, to: Point });

describe('inlineRefs', () => {
  it('expands a reused definition back into every place that named it', () => {
    const expanded = inlineRefs({
      type: 'object',
      properties: { a: { $ref: '#/$defs/pt' }, b: { $ref: '#/$defs/pt' } },
      $defs: { pt: { type: 'integer' } },
    });

    expect(expanded).toEqual({
      type: 'object',
      properties: { a: { type: 'integer' }, b: { type: 'integer' } },
    });
  });

  it('reproduces what the inlining mode itself emits', () => {
    const inline = z.toJSONSchema(Segment, { io: 'output' }) as Record<string, unknown>;
    const withRefs = z.toJSONSchema(Segment, { io: 'output', reused: 'ref' }) as Record<string, unknown>;
    for (const key of ['$schema', '$id']) {
      delete inline[key];
      delete withRefs[key];
    }

    expect(JSON.stringify(withRefs)).toContain('$ref');
    expect(inlineRefs(withRefs)).toEqual(inline);
  });

  it('leaves a schema with no definitions exactly as it was', () => {
    const schema = { type: 'object', properties: { x: { type: 'integer' } } };

    expect(inlineRefs(schema)).toBe(schema);
  });

  it('keeps a sibling keyword sitting beside a $ref', () => {
    const expanded = inlineRefs({
      type: 'object',
      properties: { a: { $ref: '#/$defs/pt', description: 'the first one' } },
      $defs: { pt: { type: 'integer' } },
    });

    expect(expanded['properties']).toEqual({
      a: { type: 'integer', description: 'the first one' },
    });
  });

  it('leaves a recursive reference alone rather than expanding forever', () => {
    const expanded = inlineRefs({
      $ref: '#/$defs/node',
      $defs: { node: { type: 'object', properties: { next: { $ref: '#/$defs/node' } } } },
    });

    expect(expanded).toEqual({
      type: 'object',
      properties: { next: { $ref: '#/$defs/node' } },
    });
  });

  it('leaves a reference it cannot resolve alone', () => {
    const schema = { $ref: 'https://example.invalid/s.json', $defs: { pt: { type: 'integer' } } };

    expect(inlineRefs(schema)).toEqual({ $ref: 'https://example.invalid/s.json' });
  });

  it('does not drop a nested definitions block it never read from', () => {
    const expanded = inlineRefs({
      type: 'object',
      properties: { a: { $ref: '#/$defs/pt' }, nested: { $defs: { other: { type: 'string' } } } },
      $defs: { pt: { type: 'integer' } },
    });

    expect(expanded['properties']).toEqual({
      a: { type: 'integer' },
      nested: { $defs: { other: { type: 'string' } } },
    });
  });
});

describe('fixtureKey', () => {
  it('is unchanged by whether the schema was emitted with refs or inlined', () => {
    const request = { system: 'a system prompt', prompt: 'a prompt' };

    expect(fixtureKey({ ...request, jsonSchema: toJsonSchema(Segment, 'ref') })).toBe(
      fixtureKey({ ...request, jsonSchema: toJsonSchema(Segment, 'inline') }),
    );
  });

  it('still moves when the contract itself changes', () => {
    const request = { system: 'a system prompt', prompt: 'a prompt' };
    const widened = z.object({ from: Point, to: Point, via: Point });

    expect(fixtureKey({ ...request, jsonSchema: toJsonSchema(Segment) })).not.toBe(
      fixtureKey({ ...request, jsonSchema: toJsonSchema(widened) }),
    );
  });
});

describe('toJsonSchema encoding', () => {
  it('inlines a reused subschema by default, which is what the recordings hold', () => {
    const emitted = JSON.stringify(toJsonSchema(Segment));

    expect(emitted).not.toContain('$ref');
    expect(emitted).not.toContain('$defs');
  });

  it('states a reused subschema once when asked for refs', () => {
    const emitted = JSON.stringify(toJsonSchema(Segment, 'ref'));

    expect(emitted).toContain('$ref');
    expect(emitted).toContain('$defs');
    expect(emitted.length).toBeLessThan(JSON.stringify(toJsonSchema(Segment)).length);
  });

  it('spends fewer bytes naming refs without changing the expanded contract', () => {
    const schema = z.object({ segments: z.array(Segment), other: Segment });
    const original = z.toJSONSchema(schema, { io: 'output', reused: 'ref' });
    delete original.$schema;
    const compact = toJsonSchema(schema, 'ref');

    expect(JSON.stringify(compact).length).toBeLessThan(JSON.stringify(original).length);
    expect(inlineRefs(compact)).toEqual(inlineRefs(original));
  });

  it('does not rename property names or literal default data that look like schema refs', () => {
    const literal = { $ref: '#/$defs/__schema0', properties: { $ref: 'unchanged' } };
    const repeated = z.object({ $ref: z.string(), data: z.unknown().default(literal) });
    const schema = z.object({ first: repeated, second: repeated });
    const compact = toJsonSchema(schema, 'ref');
    const definitions = Object.values(compact['$defs'] as Record<string, unknown>);

    expect(JSON.stringify(definitions)).toContain(JSON.stringify(literal));
    expect(inlineRefs(compact)).toEqual(inlineRefs(toJsonSchema(schema)));
  });

  it('preserves distinct contracts when an authored definition already owns a short name', () => {
    const repeated = z.object({ n: z.int() });
    const schema = z.object({ left: repeated, right: repeated, named: z.string().meta({ id: 'd0' }) });

    expect(inlineRefs(toJsonSchema(schema, 'ref'))).toEqual(inlineRefs(toJsonSchema(schema)));
  });
  it('states one definition for reused shapes that only differ by instance, cascading to their parents', () => {
    const inner = () => z.object({ n: z.int() });
    const [a, b] = [inner(), inner()];
    const [parentA, parentB] = [z.object({ x: a }), z.object({ x: b })];
    const schema = z.object({
      a1: a,
      a2: a,
      b1: b,
      b2: b,
      p1: parentA,
      p2: parentA,
      q1: parentB,
      q2: parentB,
    });
    const compact = toJsonSchema(schema, 'ref');

    expect(Object.keys(compact['$defs'] as Record<string, unknown>)).toHaveLength(2);
    expect(inlineRefs(compact)).toEqual(inlineRefs(toJsonSchema(schema)));
  });

  it('keeps reused shapes with different bodies apart', () => {
    const a = z.object({ n: z.int() });
    const b = z.object({ n: z.int().min(0) });
    const schema = z.object({ a1: a, a2: a, b1: b, b2: b });
    const compact = toJsonSchema(schema, 'ref');

    expect(Object.keys(compact['$defs'] as Record<string, unknown>)).toHaveLength(2);
    expect(inlineRefs(compact)).toEqual(inlineRefs(toJsonSchema(schema)));
  });

  it('names generated definitions with at most two characters even past sixty-two of them', () => {
    const shapes = Array.from({ length: 70 }, (_, index) => z.object({ [`k${String(index)}`]: z.int() }));
    const schema = z.object(
      Object.fromEntries(
        shapes.flatMap((shape, index) => [
          [`a${String(index)}`, shape],
          [`b${String(index)}`, shape],
        ]),
      ),
    );
    const compact = toJsonSchema(schema, 'ref');
    const names = Object.keys(compact['$defs'] as Record<string, unknown>);

    expect(names.length).toBeGreaterThanOrEqual(70);
    expect(new Set(names).size).toBe(names.length);
    expect(Math.max(...names.map((name) => name.length))).toBe(2);
    expect(inlineRefs(compact)).toEqual(inlineRefs(toJsonSchema(schema)));
  });
  it('states a subschema repeated across separate instances once and keeps every constraint', () => {
    const percent = () => z.int().min(0).max(100);
    const schema = z.object({
      a: z.object({ value: percent(), other: z.string() }),
      b: z.object({ value: percent(), other: z.number() }),
      c: z.object({ value: percent(), other: z.boolean() }),
      d: z.array(percent()),
    });
    const compact = toJsonSchema(schema, 'ref');
    const text = JSON.stringify(compact);

    expect(text.split('"maximum":100').length - 1).toBe(1);
    expect(text.length).toBeLessThan(JSON.stringify(z.toJSONSchema(schema, { io: 'output' })).length);
    expect(inlineRefs(compact)).toEqual(inlineRefs(toJsonSchema(schema)));
  });

  it('expands to the same schema as the inline encoding for generated nested shapes', () => {
    let seed = 20261206;
    const next = (bound: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % bound;
    };
    const leaf = (): z.ZodType => {
      switch (next(6)) {
        case 0:
          return z
            .int()
            .min(0)
            .max(next(3) + 1);
        case 1:
          return z.literal(['a', 'b'][next(2)] ?? 'a');
        case 2:
          return z.string().min(1);
        case 3:
          return z.boolean();
        case 4:
          return z.enum(['x', 'y', 'z']);
        default:
          return z.int();
      }
    };
    const shape = (depth: number): z.ZodType => {
      if (depth === 0) return leaf();
      switch (next(5)) {
        case 0:
          return z.object({ p: shape(depth - 1), q: shape(depth - 1) });
        case 1:
          return z.array(shape(depth - 1)).min(1);
        case 2:
          return z.union([shape(depth - 1), shape(depth - 1)]);
        case 3:
          return shape(depth - 1).optional();
        default:
          return z.object({ kind: z.literal('k'), body: shape(depth - 1) });
      }
    };
    for (let round = 0; round < 120; round += 1) {
      const reused = shape(2);
      const schema = z.object({ first: reused, second: reused, third: shape(3), fourth: shape(3) });
      expect(inlineRefs(toJsonSchema(schema, 'ref')), `round ${String(round)}`).toEqual(
        inlineRefs(toJsonSchema(schema)),
      );
    }
  });
});
