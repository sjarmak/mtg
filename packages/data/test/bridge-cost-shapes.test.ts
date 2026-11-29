import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bridgeRefusedCostParts, loadForgeBridgeCostRoutes } from '../src/printed-card/bridge-cost-shapes';
import { readForgeScriptArchive } from '../src/printed-card/forge-install';

const bridge = readFileSync(new URL('../../forge-export/bridge/ForgeBridge.java', import.meta.url), 'utf8');
const script = (text: string) => new TextEncoder().encode(text);
const NO_ROUTES = { schemaVersion: 1 as const, kind: 'forge-bridge-cost-routes' as const, routes: [] };

describe('bridge cost shapes (#323)', () => {
  it('names only cards the bridge quotes, each pairing listed once', () => {
    const routes = loadForgeBridgeCostRoutes().routes;
    expect(routes.filter((route) => !bridge.includes(`"${route.card}"`)).map((route) => route.card)).toEqual(
      [],
    );
    const keys = routes.map((route) => `${route.card}|${route.part}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('refuses the typed discard that ended a Dominaria game, and pays a plain one', () => {
    const archive = readForgeScriptArchive();
    const read = (path: string) => archive.get(path)!;
    expect(bridgeRefusedCostParts(read('s/sanctum_spirit.txt'), ['Sanctum Spirit'], NO_ROUTES)).toEqual([
      'Discard<1/Card.Historic/historic card>',
    ]);
    expect(bridgeRefusedCostParts(read('k/keldon_raider.txt'), ['Keldon Raider'], NO_ROUTES)).toEqual([]);
  });

  it('reads spell, alternative and keyword costs, and lets a named route through', () => {
    const torgaar = script('A:SP$ PermanentCreature | Cost$ 6 B B Sac<X/Creature>\n');
    expect(bridgeRefusedCostParts(torgaar, ['Torgaar'], NO_ROUTES)).toEqual(['Sac<X/Creature>']);
    const zahid = script('S:Mode$ AlternativeCost | ValidSA$ Spell.Self | Cost$ 3 U tapXType<1/Artifact>\n');
    expect(bridgeRefusedCostParts(zahid, ['Zahid'], NO_ROUTES)).toEqual(['tapXType<1/Artifact>']);
    const routed = {
      ...NO_ROUTES,
      routes: [{ card: 'Zahid', part: 'tapXType<1/Artifact>', evidence: 'example route' }],
    };
    expect(bridgeRefusedCostParts(zahid, ['Zahid'], routed)).toEqual([]);
    expect(bridgeRefusedCostParts(zahid, ['Someone Else'], routed)).toEqual(['tapXType<1/Artifact>']);
  });

  it('pays mana, tap, a single sacrifice and source counters without a route', () => {
    const plain = script(
      'A:AB$ Draw | Cost$ 2 W T Sac<1/Creature>\nA:AB$ Pump | Cost$ SubCounter<1/LOYALTY> PayLife<2>\n',
    );
    expect(bridgeRefusedCostParts(plain, ['Plain'], NO_ROUTES)).toEqual([]);
  });
});
