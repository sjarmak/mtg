/** CR 702.103: a Bestow choice changes types, never layer-1 copiable values. */
import type { Card, EnchantmentCard } from '@mtg/dsl';
import type { GameObject } from './state';

/** An ephemeral Aura view for targeting and attachment, never a stored card face. */
export function bestowAuraOf(
  card: Card,
): (EnchantmentCard & { readonly aura: NonNullable<EnchantmentCard['aura']> }) | null {
  if (card.kind !== 'creature' || card.bestow === undefined) return null;
  return {
    id: card.id,
    name: card.name,
    set: card.set,
    rarity: card.rarity,
    manaCost: card.manaCost,
    colors: card.colors,
    supertypes: card.supertypes,
    keywords: card.keywords,
    ...(card.keywordAbilities === undefined ? {} : { keywordAbilities: card.keywordAbilities }),
    ...(card.castingRestriction === undefined ? {} : { castingRestriction: card.castingRestriction }),
    ...(card.targetingRestrictions === undefined
      ? {}
      : { targetingRestrictions: card.targetingRestrictions }),
    ...(card.cannotBeCountered === undefined ? {} : { cannotBeCountered: card.cannotBeCountered }),
    abilities: card.abilities,
    effects: [],
    costReduction: card.costReduction,
    kind: 'enchantment',
    subtypes: ['Aura'],
    aura: { enchant: 'creature', modifications: card.bestow.modifications },
  };
}

/** Ending Bestow is not a zone change and does not reset damage, counters or age. */
export function withoutBestow(object: GameObject): GameObject {
  const { bestowed: _bestowed, ...rest } = object;
  return rest;
}
