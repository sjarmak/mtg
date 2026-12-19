// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MOMIR_AVATAR_ART_URL } from '../../src/lab/compiled-momir';
import { OFFICIAL_TOKENS_URL } from '../../src/lab/token-art';
import { assertBundleArtComplete, auditBundleArt } from '../../tools/verify-bundle-art';

const tempDirs: string[] = [];

function makeFixtureBundle(opts: {
  includeTokenEntry?: boolean;
  localizeToken?: boolean;
  includeMomirArt?: boolean;
}): { clientDir: string; aliases: Record<string, string> } {
  const clientDir = mkdtempSync(join(tmpdir(), 'mtg-verify-art-'));
  tempDirs.push(clientDir);

  const localCardPath = 'sets/momir/art/fixture-card.jpg';
  const localAvatarPath = 'sets/momir/art/avatar.jpg';
  const localTokenPath = 'sets/tokens/art/fixture-bird.jpg';
  const cardUri = 'https://cards.scryfall.io/art_crop/front/a/a/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.jpg';
  const tokenUri = 'https://cards.scryfall.io/art_crop/front/b/b/bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb.jpg';

  mkdirSync(join(clientDir, 'sets/momir/art'), { recursive: true });
  mkdirSync(join(clientDir, 'sets/tokens/art'), { recursive: true });
  writeFileSync(join(clientDir, localCardPath), 'jpg-bytes');
  writeFileSync(join(clientDir, localAvatarPath), 'jpg-bytes');
  writeFileSync(join(clientDir, localTokenPath), 'jpg-bytes');

  const momirCard = {
    id: 'momir-1',
    name: 'Skywatch Sentinel',
    kind: 'creature',
    rarity: 'common',
    set: { code: 'FIX', collectorNumber: 1 },
    colors: ['W'],
    supertypes: [],
    subtypes: ['Bird'],
    keywords: [],
    effects: [],
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        effects: [
          {
            kind: 'createToken',
            count: 1,
            token: {
              name: 'Bird',
              power: 1,
              toughness: 1,
              colors: ['W'],
              subtypes: ['Bird'],
              keywords: ['flying'],
            },
          },
        ],
      },
    ],
    costReduction: null,
    power: 1,
    toughness: 3,
    manaCost: { generic: 2, W: 1, U: 0, B: 0, R: 0, G: 0, hasX: false },
  };

  writeFileSync(
    join(clientDir, 'compiled-momir.json'),
    JSON.stringify({
      version: 1,
      contentCode: `momir-${'a'.repeat(64)}`,
      creatures: 1,
      cards: [momirCard],
      art: opts.includeMomirArt === false ? {} : { 'momir-1': cardUri },
    }),
  );

  const tokens =
    opts.includeTokenEntry === false
      ? []
      : [
          {
            physicalId: 'tfix-token:0001:bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
            position: 1,
            setCode: 'TFIX',
            name: 'Bird',
            observedNames: ['Bird'],
            oracleId: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
            scryfallId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
            typeLine: 'Token Creature — Bird',
            power: '1',
            toughness: '1',
            loyalty: null,
            colors: ['W'],
            faces: [
              {
                name: 'Bird',
                manaCost: null,
                typeLine: 'Token Creature — Bird',
                oracleText: 'Flying',
                power: '1',
                toughness: '1',
                loyalty: null,
                colors: ['W'],
              },
            ],
            art: {
              status: 'available',
              source: 'scryfall',
              scryfallId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
              images: [{ face: null, uris: { art_crop: tokenUri } }],
            },
          },
        ];

  writeFileSync(
    join(clientDir, OFFICIAL_TOKENS_URL),
    JSON.stringify({
      schemaVersion: 1,
      sets: [
        {
          code: 'TFIX',
          sourceUrl: 'https://example.test/tfix',
          sourceSha256: '0'.repeat(64),
          fetchedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      engine: { name: 'forge', version: '2.0.14' },
      tokens,
    }),
  );

  const aliases: Record<string, string> = {
    [cardUri]: localCardPath,
    [MOMIR_AVATAR_ART_URL]: localAvatarPath,
    ...(opts.localizeToken === false ? {} : { [tokenUri]: localTokenPath }),
  };

  writeFileSync(
    join(clientDir, 'client-build.json'),
    JSON.stringify({
      formatVersion: 1,
      files: [
        { path: 'compiled-momir.json' },
        { path: OFFICIAL_TOKENS_URL },
        { path: localCardPath },
        { path: localAvatarPath },
        { path: localTokenPath },
      ],
    }),
  );

  return { clientDir, aliases };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('verify-bundle-art', () => {
  it('passes when all bundled cards and token producers resolve to localized files', () => {
    const { clientDir, aliases } = makeFixtureBundle({});
    const summary = assertBundleArtComplete({ clientDir, printedArtAliases: aliases, requireLocal: true });
    expect(summary).toMatchObject({
      momirCards: 1,
      tokenProducersChecked: 1,
      tokenSheetsLoaded: 1,
    });
  });

  it('fails when a token producer has no matching official token printing', () => {
    const { clientDir, aliases } = makeFixtureBundle({ includeTokenEntry: false });
    const result = auditBundleArt({ clientDir, printedArtAliases: aliases, requireLocal: true });
    expect(result.ok).toBe(false);
    expect(result.issues.some((line) => line.includes('Missing token art') && line.includes('Bird'))).toBe(
      true,
    );
  });

  it('fails when a matched token art is still an unlocalized remote URL', () => {
    const { clientDir, aliases } = makeFixtureBundle({ localizeToken: false });
    const result = auditBundleArt({ clientDir, printedArtAliases: aliases, requireLocal: true });
    expect(result.ok).toBe(false);
    expect(
      result.issues.some((line) => line.includes('Unlocalized remote art') && line.includes('Bird')),
    ).toBe(true);
  });

  it('fails when a compiled Momir card is missing art', () => {
    const { clientDir, aliases } = makeFixtureBundle({ includeMomirArt: false });
    expect(() =>
      assertBundleArtComplete({ clientDir, printedArtAliases: aliases, requireLocal: true }),
    ).toThrow(/Missing Momir card art: Skywatch Sentinel/);
  });
});
