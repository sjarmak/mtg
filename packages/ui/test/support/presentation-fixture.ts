import type { PrintedCardPresentation, PrintedPresentationCatalog } from '@mtg/printed-card';
import { stagedPresentation } from '../../tools/presentation-shards';
import type { StagedPresentation } from '../../tools/presentation-shards';

const UUID = '00000000-0000-0000-0000-000000000001';

export function presentation(
  position: number,
  name: string,
  faceNames: readonly string[] = [name],
  observedNames: readonly string[] = [name],
): PrintedCardPresentation {
  return {
    physicalId: `probe:${String(position)}`,
    position,
    name,
    oracleId: UUID,
    scryfallId: UUID,
    manaCost: '{1}{G}',
    manaValue: 2,
    typeLine: 'Creature — Probe',
    oracleText: null,
    power: '2',
    toughness: '2',
    loyalty: null,
    colors: ['G'],
    colorIdentity: ['G'],
    faces: faceNames.map((faceName) => ({
      name: faceName,
      manaCost: '{1}{G}',
      typeLine: 'Creature — Probe',
      oracleText: null,
      power: '2',
      toughness: '2',
      loyalty: null,
      colors: ['G'],
    })),
    art: {
      status: 'available',
      source: 'scryfall',
      scryfallId: UUID,
      images: [{ face: null, uris: { art_crop: `https://cards.example/probe-${String(position)}.jpg` } }],
    },
    observedNames: [...observedNames],
    setCode: 'PRB',
    rarity: 'common',
  };
}

export function presentationCatalog(cards: readonly PrintedCardPresentation[]): PrintedPresentationCatalog {
  return {
    schemaVersion: 1,
    kind: 'printed-presentation-catalog',
    selection: 'oldest-english-image-printing-per-oracle-creature-paper-before-digital-plus-named-avatar',
    cards: [...cards],
  };
}

export interface ServedPresentation {
  readonly staged: StagedPresentation;
  readonly files: Map<string, string>;
  readonly fetched: string[];
  readonly fetchJson: (url: string) => Promise<unknown>;
}

export function servedPresentation(
  cards: readonly PrintedCardPresentation[],
  byteBudget: number,
): ServedPresentation {
  const staged = stagedPresentation(presentationCatalog(cards), 'formats/probe', byteBudget);
  const files = new Map(staged.files.map((file) => [file.url, file.body]));
  const fetched: string[] = [];
  return {
    staged,
    files,
    fetched,
    fetchJson: async (url) => {
      fetched.push(url);
      const body = files.get(url);
      if (body === undefined) throw new Error(`Nothing is staged at ${url}`);
      return JSON.parse(body) as unknown;
    },
  };
}
