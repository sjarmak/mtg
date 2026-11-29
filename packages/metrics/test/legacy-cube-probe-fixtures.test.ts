import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { parsePrintedCardCatalog } from '@mtg/printed-card';

it('uses only exact pinned Cube names and singleton nonbasic cards in every competence fixture', () => {
  const catalog = parsePrintedCardCatalog(
    JSON.parse(
      readFileSync(new URL('../../data/data/legacy-cube-2021-card-catalog-v1.json', import.meta.url), 'utf8'),
    ) as unknown,
  );
  const known = new Set([
    ...catalog.cards.map((c) => c.correctedName),
    'Plains',
    'Island',
    'Swamp',
    'Mountain',
    'Forest',
  ]);
  const basics = new Set(['Plains', 'Island', 'Swamp', 'Mountain', 'Forest']);
  const fixtures = JSON.parse(
    readFileSync(new URL('../../forge-export/bridge/legacy-cube-bot-probes.json', import.meta.url), 'utf8'),
  ) as {
    id: string;
    variant?: string;
    spell: string;
    target: string;
    sacrifice?: string;
    secondary?: string;
    hand: string[];
    battlefield: string[];
    graveyard: string[];
    library: string[];
    opponentBattlefield: string[];
  }[];
  expect(fixtures).toHaveLength(144);
  expect(new Set(fixtures.map((f) => `${f.id}:${f.variant ?? 'default'}`)).size).toBe(fixtures.length);
  expect(fixtures.filter((f) => f.id === 'cheat-threat').map((f) => f.variant)).toEqual([
    'show-and-tell',
    'sneak-attack',
    'arcane-artisan',
    'ilharg',
    'court-of-bounty',
  ]);
  expect(fixtures.filter((f) => f.id === 'spells-density').map((f) => f.variant)).toEqual([
    'young-pyromancer',
    'monastery-mentor',
    'snapcaster',
    'murmuring-mystic',
    'talrand',
    'murktide-delve',
    'reveler-discount',
    'spellseeker',
    'augur-bolas',
    'swiftspear',
    'steam-kin',
    'delver',
    'gearhulk',
    'pteramander',
    'drc',
    'birgi',
  ]);
  expect(fixtures.filter((f) => f.id === 'graveyard-value').map((f) => f.variant)).toEqual([
    'uro-escape',
    'bloodghast-landfall',
    'kroxa-escape',
    'eternal-witness',
    'tasigur-delve',
    'murktide-delve',
    'reveler-discount',
    'gravecrawler-recast',
    'dread-wanderer',
    'reveillark',
    'gutterbones',
    'crucible-fetch',
    'liliana',
    'lavamancer',
    'skyclave-shade',
    'pteramander',
    'phoenix',
  ]);
  expect(fixtures.filter((f) => f.id === 'tokens-wide').map((f) => f.variant)).toEqual([
    'honor-souls',
    'spear-procession',
    'gideon',
    'elesh-procession',
    'hellrider',
    'earthshaker',
    'sublime',
    'paladin-class',
    'trostani',
  ]);
  expect(fixtures.filter((f) => f.id === 'opposition-tokens').map((f) => f.variant)).toEqual([
    'opposition-bitterblossom',
    'glare-ophiomancer',
  ]);
  expect(fixtures.filter((f) => f.id === 'equipment').map((f) => f.variant)).toEqual([
    'wargear-elf',
    'fire-ice-wall',
    'batterskull-germ',
    'jitte-elf',
    'maul-elf',
    'feast-famine-wall',
    'light-shadow-wall',
    'body-mind-wall',
    'hearth-home-wall',
    'kaldra-germ',
    'greaves-elf',
  ]);
  expect(fixtures.filter((f) => f.id === 'creature-toolbox').map((f) => f.variant)).toEqual([
    'primal-command',
    'birthing-pod',
    'genesis-wave',
    'gsz-toolbox',
    'fauna-shaman',
    'chord',
    'turntimber',
    'tooth-nail',
    'fiend-artisan',
  ]);
  expect(fixtures.filter((f) => f.id === 'land-recursion').map((f) => f.variant)).toEqual([
    'wasteland-replay',
    'fetchland-replay',
  ]);
  expect(fixtures.filter((f) => f.id === 'upheaval-mana').map((f) => f.variant)).toEqual([
    'monolith-rebuild',
    'powerstone-rebuild',
  ]);
  expect(fixtures.filter((f) => f.id === 'kiki-combo').map((f) => f.variant)).toEqual([
    'pestermite',
    'deceiver-exarch',
  ]);
  expect(fixtures.filter((f) => f.id === 'lark-value').map((f) => f.variant)).toEqual([
    'wrath-reset',
    'evoke-return',
  ]);
  expect(fixtures.filter((f) => f.id === 'gifts-rites').map((f) => f.variant)).toEqual([
    'unburial-rites',
    'dread-return',
    'rites-flashback',
  ]);
  expect(fixtures.filter((f) => f.id === 'cobra-fetch').map((f) => f.variant)).toEqual([
    'misty-thragtusk',
    'catacombs-titan',
  ]);
  for (const fixture of fixtures) {
    const cards = [
      ...fixture.hand,
      ...fixture.battlefield,
      ...fixture.graveyard,
      ...fixture.library,
      ...fixture.opponentBattlefield,
    ];
    expect(fixture.library.length, fixture.id).toBeGreaterThanOrEqual(40);
    for (const name of [
      ...cards,
      fixture.spell,
      fixture.target,
      ...(fixture.sacrifice ? [fixture.sacrifice] : []),
      ...(fixture.secondary ? [fixture.secondary] : []),
    ])
      expect(known.has(name), `${fixture.id}: ${name}`).toBe(true);
    const nonbasic = cards.filter((name) => !basics.has(name));
    expect(new Set(nonbasic).size, fixture.id).toBe(nonbasic.length);
  }
});
