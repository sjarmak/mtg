import type { Card, Color } from '@mtg/dsl';
import { lookupObject } from '../object-table';
import { copiableCardOf, type GameObject, type GameState } from '../state';

const PAINTERS_SERVANT_COLORS_CACHE = new WeakMap<GameState, readonly Color[]>();

/**
 * CR 613.1e: extra color(s) granted to all cards not on the battlefield,
 * spells, and permanents by active battlefield sources.
 */
export function paintersServantAddedColors(state: GameState): readonly Color[] {
  const cached = PAINTERS_SERVANT_COLORS_CACHE.get(state);
  if (cached !== undefined) return cached;
  const added: Color[] = [];
  for (const oid of state.battlefield) {
    const obj = lookupObject(state.objects, oid);
    if (obj === undefined) continue;
    const chosen = obj.chosenColors?.[0];
    if (chosen === undefined) continue;
    const card = copiableCardOf(obj);
    if (
      card.abilities.some((ab) => ab.kind === 'staticGameRule' && ab.rule === 'paintersServantChosenColor')
    ) {
      if (!added.includes(chosen)) added.push(chosen);
    }
  }
  PAINTERS_SERVANT_COLORS_CACHE.set(state, added);
  return added;
}

/** Colors of an off-battlefield card or spell, including Painter's Servant additions. */
export function effectiveCardColors(state: GameState, card: Card): readonly Color[] {
  const extra = paintersServantAddedColors(state);
  if (extra.length === 0) return card.colors;
  const out = [...card.colors];
  for (const c of extra) {
    if (!out.includes(c)) out.push(c);
  }
  return out;
}

/** CR 607.2a: last card exiled with `sourceObj` that is currently a creature card in exile. */
export function lastLinkedCreatureForDuplicant(
  state: GameState,
  sourceObj: GameObject,
): GameObject | undefined {
  const linked = sourceObj.linkedExile;
  if (linked === undefined || linked.length === 0) return undefined;
  for (let i = linked.length - 1; i >= 0; i -= 1) {
    const ref = linked[i]!;
    const exiled = lookupObject(state.objects, ref.oid);
    if (exiled?.zone === 'exile' && exiled.linkedExileId === ref.linkId && exiled.card.kind === 'creature') {
      return exiled;
    }
  }
  return undefined;
}
