/**
 * The cost shapes the Forge bridge pays in admitted play (#323).
 *
 * `requireSupportedCost` in `packages/forge-export/bridge/ForgeBridge.java`
 * throws, and the game ends, on a chosen cost part it has no route for. The
 * decision families say who answers a question; they do not say whether the
 * bridge will pay the cost at all, so a script can close over every family and
 * still end its game on activation (Sanctum Spirit's historic discard). This
 * module reads every cost a script declares and names the parts outside the
 * bridge's general rules. A part the bridge pays only for one named card is
 * listed in `forge-bridge-cost-routes-v1.json`, which
 * `bridge-cost-shapes.test.ts` holds against the bridge source.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

export const FORGE_BRIDGE_COST_ROUTES_PATH = fileURLToPath(
  new URL('../../data/forge-bridge-cost-routes-v1.json', import.meta.url),
);

export const ForgeBridgeCostRoutesSchema = z.strictObject({
  schemaVersion: z.literal(1),
  kind: z.literal('forge-bridge-cost-routes'),
  routes: z.array(
    z.strictObject({
      card: z.string().min(1),
      part: z.string().min(1),
      /** Why the bridge pays it: the reviewed route that names this card. */
      evidence: z.string().min(1),
    }),
  ),
});
export type ForgeBridgeCostRoutes = z.infer<typeof ForgeBridgeCostRoutesSchema>;

export function loadForgeBridgeCostRoutes(): ForgeBridgeCostRoutes {
  return ForgeBridgeCostRoutesSchema.parse(JSON.parse(readFileSync(FORGE_BRIDGE_COST_ROUTES_PATH, 'utf8')));
}

const MANA = /^(?:X|XMin1|XChosen|Mandatory|[0-9]+|[WUBRGCS](?:\/?[WUBRGP2])?(?:\/P)?)$/u;

/** Split one `Cost$` value into its parts, keeping `<...>` arguments whole. */
export function forgeCostParts(cost: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of cost.trim()) {
    if (char === '<') depth += 1;
    if (char === '>') depth -= 1;
    if (char === ' ' && depth === 0) {
      if (current !== '') parts.push(current);
      current = '';
    } else current += char;
  }
  if (current !== '') parts.push(current);
  return parts;
}

/**
 * Whether the bridge pays `part` without a card-named route. Mirrors
 * `isDecisionFree` and the general branches of `requireSupportedCost` as they
 * run with the scoped contracts on, which is how admitted play opens a table.
 */
export function bridgePaysGenerally(part: string, line: string): boolean {
  if (MANA.test(part) || part === 'T') return true;
  if (/^(?:PayLife|PayEnergy|Mill)</u.test(part)) return true;
  const match = /^(\w+)<([^>]*)>$/u.exec(part);
  if (match?.[1] === undefined || match[2] === undefined) return false;
  const kind = match[1];
  const args = match[2].split('/');
  const amount = args[0];
  const type = args[1] ?? '';
  // A counter part with no type names the source itself.
  if ((kind === 'SubCounter' || kind === 'AddCounter') && args.length === 2) return true;
  if ((kind === 'Sac' || kind === 'Exile') && type === 'CARDNAME') return true;
  if (kind === 'Sac' && amount === '1') return true;
  if (kind === 'ExileFromGrave') return true;
  if (kind === 'Discard' && ((amount === '1' && type === 'Card') || type === 'Hand')) return true;
  if (kind === 'Discard' && amount === '1' && type === 'CARDNAME' && /ActivationZone\$\s*Hand/u.test(line))
    return true;
  if (kind === 'Exert' && amount === '1' && type === 'CARDNAME') return true;
  if (kind === 'tapXType' && (amount === '1' || amount === '2') && type === 'Creature') return true;
  if (kind === 'Reveal' && amount === '1' && type !== 'Hand' && type !== 'SameColor') return true;
  return false;
}

/** Every cost part of a script, from `Cost$` values and keyword costs. */
function declaredCostParts(text: string): { readonly part: string; readonly line: string }[] {
  return text
    .split(/\r?\n/u)
    .filter((line) => !line.trimStart().startsWith('#') && !line.startsWith('Oracle:'))
    .flatMap((line) => {
      const fromCosts = [...line.matchAll(/(?:^|\|)\s*Cost\$\s*([^|]+)/gu)].flatMap((found) =>
        forgeCostParts(found[1] ?? ''),
      );
      const fromKeyword = line.startsWith('K:') ? [...line.matchAll(/\w+<[^>]*>/gu)].map((m) => m[0]) : [];
      return [...new Set([...fromCosts, ...fromKeyword])].map((part) => ({ part, line }));
    });
}

/** The cost parts of `script` the bridge would refuse, for a card of these names. */
export function bridgeRefusedCostParts(
  script: Uint8Array,
  names: readonly string[],
  routes: ForgeBridgeCostRoutes,
): string[] {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(script);
  const routed = new Set(routes.routes.map((route) => `${route.card}\u0000${route.part}`));
  const refused = declaredCostParts(text).filter(
    ({ part, line }) =>
      !bridgePaysGenerally(part, line) && !names.some((name) => routed.has(`${name}\u0000${part}`)),
  );
  return [...new Set(refused.map(({ part }) => part))].sort();
}
