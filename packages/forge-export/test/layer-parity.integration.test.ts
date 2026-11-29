/**
 * CR 613 parity against a booted Forge (mtg-lab #178), and the static-scope
 * check for `FORGE_STATIC_AFFECTED` (mtg-lab #174).
 *
 * Each case in `support/layer-parity-corpus.ts` is built twice, as a kernel
 * board and as Forge construction steps, and every subject's resolved
 * characteristics must agree: name, card types, subtypes, power, toughness,
 * controller and keywords. A divergence fails the test; it is not reported and
 * passed.
 *
 * `FORGE_DIVERGENCES` is the one exception, and it is checked the other way
 * round: a listed case must still diverge from Forge in exactly the stated way
 * and the kernel must still give the CR answer. A Forge release that fixes it,
 * or a kernel change that starts agreeing with Forge, fails here and has to
 * be looked at.
 *
 * Skipped unless `MTG_REQUIRE_FORGE_BRIDGE=1`, like every installed-Forge
 * test: a checkout without `tools/forge/dist` is a normal checkout, and
 * absence is never a pass, so the variable turns a missing Forge into a red.
 */
import { describe, expect, it } from 'vitest';
import { runForgeLayerParity } from '../src/layer-parity';
import type { ForgeParityResult } from '../src/layer-parity';
import type { ParityCase, Resolved } from './support/layer-parity-corpus';
import { LAYER_CASES, STATIC_CASES, forgeResolved, kernelResolved } from './support/layer-parity-corpus';

const required = process.env['MTG_REQUIRE_FORGE_BRIDGE'] === '1';
const CASES: readonly ParityCase[] = [...LAYER_CASES, ...STATIC_CASES];

/**
 * Cases where Forge 2.0.14 is wrong and the kernel is right, each with the
 * field that differs and Forge's value for it.
 */
const FORGE_DIVERGENCES: Readonly<
  Record<
    string,
    {
      readonly subject: string;
      readonly field: keyof Resolved;
      readonly forge: unknown;
      readonly issue: string;
    }
  >
> = {
  // CR 613.8a: Living Lands changes what Xenograft applies to, so Xenograft
  // depends on it and applies after it whatever the timestamps; the animated
  // Forest is a Zombie. Forge applies the two in timestamp order.
  'dependency-613-8-reorders': {
    subject: 'forest',
    field: 'subtypes',
    forge: ['Forest'],
    issue: 'mtg-lab #317, Forge 2.0.14 does not apply CR 613.8 dependency to an AddType$ that animates lands',
  },
};

function both(parityCase: ParityCase, result: ForgeParityResult | undefined) {
  if (result === undefined) throw new Error(`Forge returned nothing for ${parityCase.id}`);
  if ('error' in result) throw new Error(`Forge could not build ${parityCase.id}: ${result.error}`);
  const kernel = parityCase.kernel();
  return parityCase.subjects.map((subject) => {
    const forge = result.objects.find((object) => object.ref === subject);
    const oid = kernel.refs.get(subject);
    if (forge === undefined || oid === undefined)
      throw new Error(`${parityCase.id} has no subject ${subject}`);
    return { subject, forge: forgeResolved(forge), kernel: kernelResolved(kernel.state, oid) };
  });
}

describe.skipIf(!required)('CR 613 parity with an installed Forge', () => {
  let results: ReadonlyMap<string, ForgeParityResult> | null = null;

  it('builds every case in one Forge run', async () => {
    results = await runForgeLayerParity(
      CASES.map((parityCase) => ({ id: parityCase.id, ops: parityCase.forge })),
    );
    expect(
      results,
      'MTG_REQUIRE_FORGE_BRIDGE=1 but no Forge is installed under tools/forge/dist',
    ).not.toBeNull();
  }, 400_000);

  it.each(CASES.map((parityCase) => [parityCase.id, parityCase] as const))('%s', (id, parityCase) => {
    if (results === null) throw new Error('the Forge run did not complete');
    const divergence = FORGE_DIVERGENCES[id];
    for (const { subject, forge, kernel } of both(parityCase, results.get(id))) {
      if (divergence?.subject !== subject) {
        expect(kernel, `${parityCase.rule} (${subject})`).toEqual(forge);
        continue;
      }
      expect(forge[divergence.field], `${divergence.issue}: Forge no longer diverges`).toEqual(
        divergence.forge,
      );
      expect(kernel[divergence.field], `${parityCase.rule}: kernel now agrees with Forge`).not.toEqual(
        divergence.forge,
      );
      expect(
        { ...kernel, [divergence.field]: null },
        `${parityCase.rule} (${subject}, other fields)`,
      ).toEqual({
        ...forge,
        [divergence.field]: null,
      });
    }
  });
});
