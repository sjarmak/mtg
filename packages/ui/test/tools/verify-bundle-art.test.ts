// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MOMIR_AVATAR_ART_URL } from '../../src/lab/compiled-momir';
import { SET_INDEX_VERSION } from '../../src/lab/set-index';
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

  it('audits Historical and Set DFC back-face art completeness and localization', () => {
    const { clientDir, aliases } = makeFixtureBundle({});
    const frontLocal = 'sets/dka/art/huntmaster-front.jpg';
    const backLocal = 'sets/dka/art/ravager-back.jpg';
    const frontUri = 'https://cards.scryfall.io/art_crop/front/d/d/dddddddd-dddd-dddd-dddd-dddddddddddd.jpg';
    const backUri = 'https://cards.scryfall.io/art_crop/back/e/e/eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee.jpg';
    mkdirSync(join(clientDir, 'sets/dka/art'), { recursive: true });
    writeFileSync(join(clientDir, frontLocal), 'jpg-bytes');
    writeFileSync(join(clientDir, backLocal), 'jpg-bytes');

    const dfcCard = {
      id: 'dka-140-huntmaster',
      name: 'Huntmaster of the Fells',
      kind: 'creature',
      rarity: 'mythic',
      set: { code: 'DKA', collectorNumber: 140 },
      colors: ['R', 'G'],
      supertypes: [],
      subtypes: ['Human', 'Werewolf'],
      keywords: [],
      effects: [],
      abilities: [],
      costReduction: null,
      power: 2,
      toughness: 2,
      manaCost: { generic: 2, R: 1, G: 1, W: 0, U: 0, B: 0, hasX: false },
      backFace: {
        kind: 'creature',
        name: 'Ravager of the Fells',
        colors: ['R', 'G'],
        supertypes: [],
        subtypes: ['Werewolf'],
        power: 4,
        toughness: 4,
        keywords: ['trample'],
        effects: [],
        abilities: [],
      },
    };

    writeFileSync(
      join(clientDir, 'compiled-historical-decks.json'),
      JSON.stringify({
        cards: [dfcCard],
        art: { 'dka-140-huntmaster': frontUri },
      }),
    );

    const missingBack = auditBundleArt({
      clientDir,
      printedArtAliases: { ...aliases, [frontUri]: frontLocal, [backUri]: backLocal },
      requireLocal: true,
    });
    expect(missingBack.ok).toBe(false);
    expect(missingBack.issues).toContain(
      'Missing Historical DFC back-face art: Huntmaster of the Fells (dka-140-huntmaster)',
    );

    writeFileSync(
      join(clientDir, 'compiled-historical-decks.json'),
      JSON.stringify({
        cards: [dfcCard],
        art: { 'dka-140-huntmaster': frontUri },
        backArt: { 'dka-140-huntmaster': backUri },
      }),
    );
    const unlocalizedBack = auditBundleArt({
      clientDir,
      printedArtAliases: { ...aliases, [frontUri]: frontLocal },
      requireLocal: true,
    });
    expect(unlocalizedBack.ok).toBe(false);
    expect(
      unlocalizedBack.issues.some(
        (line) => line.includes('Unlocalized remote art') && line.includes('Huntmaster of the Fells'),
      ),
    ).toBe(true);

    writeFileSync(
      join(clientDir, 'sets/index.json'),
      JSON.stringify({
        formatVersion: SET_INDEX_VERSION,
        selected: 'dka',
        sets: [
          {
            stem: 'dka',
            code: 'DKA',
            name: 'Dark Ascension',
            what: 'official DKA reference build',
            cardCount: 1,
            reduced: false,
            origin: 'official',
            setUrl: 'sets/dka/set.json',
            artUrl: 'sets/dka/art.json',
          },
        ],
      }),
    );
    writeFileSync(join(clientDir, 'sets/dka/set.json'), JSON.stringify({ cards: [dfcCard] }));
    writeFileSync(
      join(clientDir, 'sets/dka/art.json'),
      JSON.stringify({
        formatVersion: 2,
        art: {
          'dka-140-huntmaster': [
            { href: frontLocal, alt: 'Huntmaster of the Fells // Ravager of the Fells front' },
          ],
        },
      }),
    );
    const missingSetBack = auditBundleArt({
      clientDir,
      printedArtAliases: { ...aliases, [frontUri]: frontLocal, [backUri]: backLocal },
      requireLocal: true,
    });
    expect(missingSetBack.ok).toBe(false);
    expect(missingSetBack.issues).toContain(
      'Missing DFC back-face art in dka: Huntmaster of the Fells (dka-140-huntmaster)',
    );

    writeFileSync(
      join(clientDir, 'sets/dka/art.json'),
      JSON.stringify({
        formatVersion: 2,
        art: {
          'dka-140-huntmaster': [
            { href: frontLocal, alt: 'Huntmaster of the Fells // Ravager of the Fells, front face' },
            { href: backLocal, alt: 'Huntmaster of the Fells // Ravager of the Fells, back face' },
          ],
        },
      }),
    );
    writeFileSync(
      join(clientDir, 'client-build.json'),
      JSON.stringify({
        formatVersion: 1,
        files: [
          { path: 'compiled-momir.json' },
          { path: 'compiled-historical-decks.json' },
          { path: OFFICIAL_TOKENS_URL },
          { path: 'sets/momir/art/fixture-card.jpg' },
          { path: 'sets/momir/art/avatar.jpg' },
          { path: 'sets/tokens/art/fixture-bird.jpg' },
          { path: 'sets/index.json' },
          { path: 'sets/dka/set.json' },
          { path: 'sets/dka/art.json' },
          { path: frontLocal },
          { path: backLocal },
        ],
      }),
    );
    const passed = assertBundleArtComplete({
      clientDir,
      printedArtAliases: { ...aliases, [frontUri]: frontLocal, [backUri]: backLocal },
      requireLocal: true,
    });
    expect(passed.dslSets).toBe(1);
  });

  it('allows single-faced split/aftermath cards in Constructed inventories while still requiring back faces for true DFCs', () => {
    const { clientDir, aliases } = makeFixtureBundle({});
    const splitUri = 'https://cards.scryfall.io/art_crop/front/a/4/a4b32135-7061-4278-a01a-4fcbaadc9706.jpg';
    const splitLocal = 'sets/akh-hou/art/split.jpg';
    const dfcFrontUri =
      'https://cards.scryfall.io/art_crop/front/c/c/cccccccc-cccc-cccc-cccc-cccccccccccc.jpg';
    const dfcFrontLocal = 'sets/akh-hou/art/dfc-front.jpg';
    mkdirSync(join(clientDir, 'sets/akh-hou/art'), { recursive: true });
    writeFileSync(join(clientDir, splitLocal), 'jpg-bytes');
    writeFileSync(join(clientDir, dfcFrontLocal), 'jpg-bytes');

    writeFileSync(
      join(clientDir, 'sets/index.json'),
      JSON.stringify({
        formatVersion: SET_INDEX_VERSION,
        selected: 'akh-hou',
        sets: [
          {
            stem: 'akh-hou',
            code: 'AKH-HOU',
            name: 'Amonkhet / Hour of Devastation',
            what: 'fixture constructed bundle',
            cardCount: 1,
            reduced: true,
            origin: 'official',
            setUrl: 'sets/akh-hou/set.json',
            nativeConstructedSetUrl: 'sets/akh-hou/native-constructed-set.json',
            nativeConstructedInventoryUrl: 'sets/akh-hou/native-constructed-inventory.json',
          },
        ],
      }),
    );
    writeFileSync(
      join(clientDir, 'sets/akh-hou/native-constructed-set.json'),
      JSON.stringify({
        cards: [
          {
            id: 'akh-212',
            name: 'Never // Return',
            kind: 'sorcery',
            rarity: 'rare',
            set: { code: 'AKH', collectorNumber: 212 },
            colors: ['B'],
            supertypes: [],
            subtypes: [],
            keywords: [],
            effects: [],
            abilities: [],
            costReduction: null,
            manaCost: { generic: 1, W: 0, U: 0, B: 2, R: 0, G: 0, hasX: false },
          },
        ],
      }),
    );
    writeFileSync(
      join(clientDir, 'sets/akh-hou/native-constructed-inventory.json'),
      JSON.stringify({
        formats: [
          {
            decks: [
              {
                cards: [
                  {
                    name: 'Never // Return',
                    art: { images: [{ face: null, uris: { art_crop: splitUri } }] },
                  },
                ],
              },
            ],
          },
        ],
      }),
    );
    writeFileSync(
      join(clientDir, 'client-build.json'),
      JSON.stringify({
        formatVersion: 1,
        files: [
          { path: 'compiled-momir.json' },
          { path: OFFICIAL_TOKENS_URL },
          { path: 'sets/momir/art/fixture-card.jpg' },
          { path: 'sets/momir/art/avatar.jpg' },
          { path: 'sets/tokens/art/fixture-bird.jpg' },
          { path: 'sets/index.json' },
          { path: 'sets/akh-hou/native-constructed-set.json' },
          { path: 'sets/akh-hou/native-constructed-inventory.json' },
          { path: splitLocal },
        ],
      }),
    );

    const splitOnly = auditBundleArt({
      clientDir,
      printedArtAliases: { ...aliases, [splitUri]: splitLocal },
      requireLocal: true,
    });
    expect(splitOnly.ok).toBe(true);

    writeFileSync(
      join(clientDir, 'sets/akh-hou/native-constructed-inventory.json'),
      JSON.stringify({
        formats: [
          {
            decks: [
              {
                cards: [
                  {
                    name: 'Never // Return',
                    art: { images: [{ face: null, uris: { art_crop: splitUri } }] },
                  },
                  {
                    name: 'Huntmaster of the Fells',
                    art: { images: [{ face: 0, uris: { art_crop: dfcFrontUri } }] },
                  },
                ],
              },
            ],
          },
        ],
      }),
    );
    const missingDfcBack = auditBundleArt({
      clientDir,
      printedArtAliases: { ...aliases, [splitUri]: splitLocal, [dfcFrontUri]: dfcFrontLocal },
      requireLocal: true,
    });
    expect(missingDfcBack.ok).toBe(false);
    expect(missingDfcBack.issues).toContain(
      'Missing Constructed inventory DFC back-face art in akh-hou: Huntmaster of the Fells',
    );
  });
});
