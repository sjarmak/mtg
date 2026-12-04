import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  checkCommanderDeck,
  parsePrintedCardCatalog,
  parsePrintedConstructedFormat,
  parsePrintedTokenPrintings,
} from '@mtg/printed-card';
import { FORGE_TOKEN_SCRIPTS_PATH, readForgeScriptArchive } from '../src/printed-card/forge-install';
import { verifiedPrintedFormat } from '../src/printed-card/play-admission';
import { catalogTokenScriptReferences } from '../src/printed-card/token-references';
import { parseForgeTokenScript } from '../src/printed-card/token-printings';
import { expectPrintedCoverageClosed } from './printed-format-coverage';

const dataRoot = new URL('../data/commander-precons/', import.meta.url);
const readData = (file: string) => readFileSync(new URL(file, dataRoot), 'utf8');
const sha256 = (body: string) => createHash('sha256').update(body).digest('hex');

const CATALOG_FILES = [
  'scd-printed-catalog-v1.json',
  'c17-printed-catalog-v1.json',
  'ala-printed-catalog-v1.json',
  'c13-printed-catalog-v1.json',
  'cma-printed-catalog-v1.json',
  'c16-printed-catalog-v1.json',
  'cmm-printed-catalog-v1.json',
  'khc-printed-catalog-v1.json',
  'khm-printed-catalog-v1.json',
  'lcc-printed-catalog-v1.json',
  'lci-printed-catalog-v1.json',
  'pip-printed-catalog-v1.json',
  'mic-printed-catalog-v1.json',
  'mid-printed-catalog-v1.json',
  'eoc-printed-catalog-v1.json',
  'eoe-printed-catalog-v1.json',
  'ecc-printed-catalog-v1.json',
  'ecl-printed-catalog-v1.json',
  'tdc-printed-catalog-v1.json',
  'tdm-printed-catalog-v1.json',
] as const;

// Each later build has its own recipe and sources, with a deck-scoped catalog per set, in the
// build evidence's order. Veloci-Ramp-Tor and Explorers of the Deep share LCC, LCI and PIP, so
// they are one build.
const DECK_BUILDS = [
  { name: 'elven-empire', decks: ['elven-empire'] },
  { name: 'lcc-lci-pip', decks: ['veloci-ramp-tor', 'explorers-of-the-deep'] },
  { name: 'undead-unleashed', decks: ['undead-unleashed'] },
  { name: 'world-shaper', decks: ['world-shaper'] },
  { name: 'dance-of-the-elements', decks: ['dance-of-the-elements'] },
  { name: 'mardu-surge', decks: ['mardu-surge'] },
] as const;

const NEW_WAVE_DECK_IDS = [
  'draconic-domination',
  'vampiric-bloodlust',
  'heavenly-inferno',
  'plunder-the-graves',
  'invent-superiority',
  'eldrazi-unbound',
];

describe('Commander Preconstructed Decks printed format sources', () => {
  const catalogInputs = CATALOG_FILES.map((file) => JSON.parse(readData(file)) as unknown);
  const catalogs = catalogInputs.map(parsePrintedCardCatalog);
  const formatInput = JSON.parse(readData('commander-precons-constructed-format-v1.json')) as unknown;
  const format = parsePrintedConstructedFormat(formatInput);
  const evidence = JSON.parse(readData('build-evidence.json')) as {
    status: string;
    formatId: string;
    formatSha256: string;
    forgeVersion: string;
    builds: readonly { sourceCodes: readonly string[]; sourceSha256: string; archiveSha256: string }[];
    catalogs: readonly { code: string; cards: number; contentSha256: string }[];
    artifactSha256: Record<string, string>;
  };

  it('keeps refused costs strict-partial and admits them only under the computer policy', () => {
    expectPrintedCoverageClosed(catalogInputs);
    const admission = JSON.parse(readData('play-admission/admission.json')) as {
      unreviewedCostPolicy?: string;
      cards: readonly { review: string }[];
    };
    expect(admission.unreviewedCostPolicy).toBe('computer');
    expect(admission.cards.filter((card) => card.review === 'computer-answered')).toHaveLength(72);
    expect(admission.cards.filter((card) => card.review === 'excluded')).toEqual([]);
  }, 180_000);

  it('binds the staged catalogs, format and the eight sub-builds to the build evidence', () => {
    expect(format.id).toBe('commander-precons');
    expect(format.rules).toEqual({ variant: 'commander', startingLife: 40 });
    expect(evidence.status).toBe('catalog-only-not-play-admitted');
    expect(evidence.formatId).toBe(format.id);
    expect(evidence.formatSha256).toBe(format.contentSha256);
    expect(evidence.forgeVersion).toBe('2.0.14');
    expect(format.sources.map((source) => source.code)).toEqual([
      'SCD',
      'C17',
      'ALA',
      'C13',
      'CMA',
      'C16',
      'CMM',
      'KHC',
      'KHM',
      'LCC',
      'LCI',
      'PIP',
      'MIC',
      'MID',
      'EOC',
      'EOE',
      'ECC',
      'ECL',
      'TDC',
      'TDM',
    ]);
    expect(evidence.catalogs).toEqual(
      format.sources.map((source, index) => ({
        code: source.code,
        cards: catalogs[index]!.cards.length,
        contentSha256: catalogs[index]!.contentSha256,
      })),
    );
    expect(evidence.builds.map((build) => build.sourceCodes)).toEqual([
      ['SCD'],
      ['C17', 'ALA', 'C13', 'CMA', 'C16', 'CMM'],
      ['KHC', 'KHM'],
      ['LCC', 'LCI', 'PIP'],
      ['MIC', 'MID'],
      ['EOC', 'EOE'],
      ['ECC', 'ECL'],
      ['TDC', 'TDM'],
    ]);
    expect(sha256(readFileSync(new URL('../scd/scd-printed-sources-v1.json', dataRoot), 'utf8'))).toBe(
      evidence.builds[0]!.sourceSha256,
    );
    expect(sha256(readData('commander-precons-printed-sources-v1.json'))).toBe(
      evidence.builds[1]!.sourceSha256,
    );
    DECK_BUILDS.forEach(({ name }, index) =>
      expect(sha256(readData(`${name}-printed-sources-v1.json`))).toBe(
        evidence.builds[index + 2]!.sourceSha256,
      ),
    );
    for (const build of evidence.builds) expect(build.archiveSha256).toBe(evidence.builds[0]!.archiveSha256);
    for (const file of [
      ...CATALOG_FILES,
      'commander-precons-constructed-format-v1.json',
      'onboarding-format-v1.json',
      'commander-precons-printed-sources-v1.json',
      ...DECK_BUILDS.flatMap(({ name }) => [`${name}-recipe-v1.json`, `${name}-printed-sources-v1.json`]),
    ]) {
      expect(sha256(readData(file))).toBe(evidence.artifactSha256[file]);
    }
  });

  it('holds eighteen precons across twenty sets, each one commander over ninety-nine cards', () => {
    expect(format.decks.map((deck) => deck.id)).toEqual([
      'chaos-incarnate',
      'draconic-destruction',
      'first-flight',
      'grave-danger',
      'token-triumph',
      'draconic-domination',
      'vampiric-bloodlust',
      'heavenly-inferno',
      'plunder-the-graves',
      'invent-superiority',
      'eldrazi-unbound',
      'elven-empire',
      'veloci-ramp-tor',
      'explorers-of-the-deep',
      'undead-unleashed',
      'world-shaper',
      'dance-of-the-elements',
      'mardu-surge',
    ]);
    const printings = new Map(
      catalogs.flatMap((catalog) => catalog.cards).map((card) => [card.physicalId, card]),
    );
    for (const deck of format.decks) {
      expect(deck.commanders).toHaveLength(1);
      expect(deck.cards.reduce((sum, slot) => sum + slot.count, 0)).toBe(99);
      for (const slot of [...deck.commanders, ...deck.cards]) {
        expect(printings.get(slot.physicalId)?.correctedName).toBe(slot.name);
      }
    }
  });

  it('passes every precon through the Commander deck check, each inside its commander’s colors', () => {
    const printings = new Map(
      catalogs.flatMap((catalog) => catalog.cards).map((card) => [card.physicalId, card]),
    );
    expect(
      format.decks.map((deck) => {
        const verdict = checkCommanderDeck(deck, printings);
        return [deck.id, verdict.legal, verdict.cards, verdict.colorIdentity.join(''), verdict.findings];
      }),
    ).toEqual([
      ['chaos-incarnate', true, 100, 'BR', []],
      ['draconic-destruction', true, 100, 'RG', []],
      ['first-flight', true, 100, 'WU', []],
      ['grave-danger', true, 100, 'UB', []],
      ['token-triumph', true, 100, 'WG', []],
      ['draconic-domination', true, 100, 'WUBRG', []],
      ['vampiric-bloodlust', true, 100, 'WBR', []],
      ['heavenly-inferno', true, 100, 'WBR', []],
      ['plunder-the-graves', true, 100, 'BG', []],
      ['invent-superiority', true, 100, 'WUBR', []],
      ['eldrazi-unbound', true, 100, '', []],
      ['elven-empire', true, 100, 'BG', []],
      ['veloci-ramp-tor', true, 100, 'WRG', []],
      ['explorers-of-the-deep', true, 100, 'UG', []],
      ['undead-unleashed', true, 100, 'UB', []],
      ['world-shaper', true, 100, 'BRG', []],
      ['dance-of-the-elements', true, 100, 'WUBRG', []],
      ['mardu-surge', true, 100, 'WBR', []],
    ]);
  });

  it('is, card for card, the decks the shipped recipes describe', () => {
    type Recipe = {
      decks: readonly {
        id: string;
        commanders: readonly { name: string }[];
        cards: readonly { name: string; count: number }[];
      }[];
    };
    const recipe = JSON.parse(readData('onboarding-format-v1.json')) as Recipe;
    expect(recipe.decks.map((deck) => deck.id)).toEqual(NEW_WAVE_DECK_IDS);
    const deckRecipes = DECK_BUILDS.map(
      ({ name }) => JSON.parse(readData(`${name}-recipe-v1.json`)) as Recipe,
    );
    expect(deckRecipes.map((entry) => entry.decks.map((deck) => deck.id))).toEqual(
      DECK_BUILDS.map(({ decks }) => decks),
    );
    for (const recipeDeck of [recipe, ...deckRecipes].flatMap((entry) => entry.decks)) {
      const deck = format.decks.find((entry) => entry.id === recipeDeck.id)!;
      expect(deck.commanders.map((entry) => entry.name)).toEqual(
        recipeDeck.commanders.map((entry) => entry.name),
      );
      const counts = new Map<string, number>();
      for (const entry of recipeDeck.cards)
        counts.set(entry.name, (counts.get(entry.name) ?? 0) + entry.count);
      const built = new Map<string, number>();
      for (const slot of deck.cards) built.set(slot.name, (built.get(slot.name) ?? 0) + slot.count);
      expect(built).toEqual(counts);
    }
  });

  it('is the identity a probe suite would bind: the constructed format and its twenty catalogs, checksums re-derived', () => {
    const verified = verifiedPrintedFormat(formatInput, catalogInputs);
    expect(verified.format.kind).toBe('printed-constructed-format');
    expect(verified.format.contentSha256).toBe(format.contentSha256);
    expect(verified.catalogs.map((entry) => entry.contentSha256)).toEqual(
      catalogs.map((catalog) => catalog.contentSha256),
    );
    const tampered = { ...(formatInput as Record<string, unknown>), name: 'Not the shipped decks' };
    expect(() => verifiedPrintedFormat(tampered, catalogInputs)).toThrow(/format checksum mismatch/u);
    expect(() => verifiedPrintedFormat(formatInput, [])).toThrow(/exactly the recipe source catalogs/u);
  });

  it('gives every token the twenty catalogs create a printing the board can pick by name and color', () => {
    // The board matches a token by its engine name, then by color (`printingFor` in
    // packages/ui/src/routes/play/backend-position.ts), so a name alone is not enough:
    // Afterlife's white and black Spirit has no row even where a white Spirit does (#311).
    const sheet = parsePrintedTokenPrintings(
      JSON.parse(readData('commander-precons-token-printings-v1.json')),
    );
    const created = catalogTokenScriptReferences(
      [...new Set(catalogs.flatMap((catalog) => catalog.cards.map((card) => card.forgeScript)))],
      readForgeScriptArchive(),
    );
    const unbound = created.filter((reference) => {
      const file = `${reference}.txt`;
      const script = parseForgeTokenScript(file, readFileSync(`${FORGE_TOKEN_SCRIPTS_PATH}/${file}`, 'utf8'));
      if (script === undefined) throw new Error(`Forge token script ${file} states no token`);
      return !sheet.tokens.some(
        (token) =>
          token.observedNames.includes(script.name) && token.colors.join('') === script.colors.join(''),
      );
    });
    expect(created.length).toBeGreaterThan(100);
    expect(unbound).toEqual([]);
  }, 180_000);
});
