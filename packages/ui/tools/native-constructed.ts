import { createHash } from 'node:crypto';
import { canonicalJson, parseCard, parseCardsDocumentJson, type Card } from '@mtg/dsl';
import { checkStandardDeck, parsePrintedCardCatalog } from '@mtg/printed-card';
import { z } from 'zod';
import type { NativeConstructedDeck, NativeConstructedFormat } from '../src/lab/native-constructed';
import { checkPrintedConstructedBundle } from '../src/lab/printed-constructed-format';

const SourceFace = z.object({
  number: z.string(),
  name: z.string(),
  layout: z.string(),
  identifiers: z.record(z.string(), z.string()),
  otherFaceIds: z.array(z.string()),
  manaCost: z.string().optional(),
  type: z.string(),
  text: z.string().optional(),
  colors: z.array(z.string()),
  power: z.string().optional(),
  toughness: z.string().optional(),
  loyalty: z.string().optional(),
});

const ReferenceSource = z.object({
  sourceSet: z.object({ code: z.string(), cards: z.array(SourceFace) }),
  cards: z.array(z.unknown()),
});

/** Uses the reference emitter's validated definitions; the printed catalog supplies identity and art. */
export async function bindNativeConstructedFormat(
  formatInput: unknown,
  catalogInput: unknown,
  emitted: { readonly reference: unknown; readonly setJson: string },
): Promise<{ readonly format: NativeConstructedFormat; readonly cards: ReadonlyMap<string, Card> }> {
  const catalog = parsePrintedCardCatalog(catalogInput);
  const { format, printings } = await checkPrintedConstructedBundle(formatInput, [catalog], async (text) =>
    createHash('sha256').update(text).digest('hex'),
  );
  const { sourceSet, cards: referenceCards } = ReferenceSource.parse(emitted.reference);
  const exactCards = new Map(
    referenceCards.map((value) => {
      const card = parseCard(value);
      return [card.id, canonicalJson(card)] as const;
    }),
  );
  if (exactCards.size !== referenceCards.length) throw new Error('Duplicate reference card IDs');
  if (
    format.rules.variant !== 'standard' ||
    format.rules.startingLife !== 20 ||
    format.sources.length !== 1 ||
    format.sources[0]?.code !== sourceSet.code
  ) {
    throw new Error(`Unsupported native Constructed rules or source for ${format.id}`);
  }
  const members = parseCardsDocumentJson(emitted.setJson);
  const cards = new Map(members.map((card) => [card.id, card]));
  if (cards.size !== members.length) throw new Error('Duplicate native Constructed runtime card IDs');
  const byNumber = new Map<string, z.infer<typeof SourceFace>[]>();
  for (const face of sourceSet.cards) {
    const faces = byNumber.get(face.number);
    if (faces === undefined) byNumber.set(face.number, [face]);
    else faces.push(face);
  }
  const decks: NativeConstructedDeck[] = format.decks.map((deck) => {
    const verdict = checkStandardDeck(deck, printings);
    if (!verdict.legal)
      throw new Error(`Illegal deck ${deck.id}: ${verdict.findings.map((f) => f.detail).join('; ')}`);
    const reasons: Extract<NativeConstructedDeck['native'], { kind: 'unavailable' }>['reasons'][number][] =
      [];
    const cardIds: string[] = [];
    const slots = deck.cards.map((slot) => {
      const printing = printings.get(slot.physicalId)!;
      const id = `${sourceSet.code.toLowerCase()}-${String(printing.position)}`;
      const card = cards.get(id);
      const faces = byNumber.get(String(printing.position));
      const face = faces?.[0];
      if (card === undefined)
        reasons.push({ code: 'missing-card', physicalId: slot.physicalId, name: slot.name });
      else if (
        exactCards.get(id) !== canonicalJson(card) ||
        faces?.length !== 1 ||
        face === undefined ||
        printing.faces.length !== 1 ||
        face.otherFaceIds.length ||
        card.set.code !== sourceSet.code ||
        card.set.collectorNumber !== printing.position ||
        card.name !== printing.name ||
        face.name !== printing.name ||
        face.identifiers['scryfallId'] !== printing.scryfallId ||
        face.identifiers['scryfallOracleId'] !== printing.oracleId ||
        canonicalJson([
          face.layout,
          face.type,
          face.manaCost ?? '',
          face.power ?? '',
          face.toughness ?? '',
          face.loyalty ?? '',
          face.colors.toSorted(),
        ]) !==
          canonicalJson([
            printing.layout,
            printing.typeLine,
            printing.manaCost ?? '',
            printing.power ?? '',
            printing.toughness ?? '',
            printing.loyalty ?? '',
            printing.colors.toSorted(),
          ]) ||
        (face.text ?? '').replace(/^\[([+−-]\d+|0)\]:/gm, '$1:') !== (printing.oracleText ?? '')
      ) {
        reasons.push({ code: 'printing-mismatch', physicalId: slot.physicalId, name: slot.name });
      } else {
        for (let copy = 0; copy < slot.count; copy += 1) cardIds.push(id);
      }
      return { ...slot, art: printing.art };
    });
    return {
      id: deck.id,
      name: deck.name,
      cards: slots,
      native: reasons.length === 0 ? { kind: 'available', cardIds } : { kind: 'unavailable', reasons },
    };
  });
  return {
    format: {
      id: format.id,
      name: format.name,
      origin: 'printed',
      startingLife: format.rules.startingLife,
      decks,
    },
    cards,
  };
}
