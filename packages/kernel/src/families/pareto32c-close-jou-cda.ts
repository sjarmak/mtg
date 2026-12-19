/**
 * Pareto 32C CR-faithful kernel executions:
 * - Surgical same-name exile (Deicide, Crumble to Dust, The End, Eradicate, Splinter, Sowing Salt,
 *   Test of Talents, Quash, Counterbore)
 * - Optional discard into same-mana-value library search (Disciple of Deceit — closes JOU Limited)
 * - Count-bounded library search (Beseech the Queen)
 * - Color-count card draw among controlled permanents (Karn, Gilded Guardian)
 * - X-permanent ETB helpers (Fractal Harness, Dune Drifter)
 * - Graveyard card to top of library (Monastery Messenger)
 */
import { cardManaValue, type Color } from '@mtg/dsl';
import { attachEquipmentByEffect } from '../attach';
import { filteredCountValue, printedCardSubtypes, selectMatching } from '../characteristics';
import { targetObjectFilter } from '../continuous';
import { counterStackEntry } from '../counter';
import { placeCounters } from '../counters';
import type { EffectExecution } from '../effects';
import { characteristicsOf, controllerOf, derivedCharacteristics } from '../layers';
import { discardFromHand } from '../scry';
import { spellCard } from '../stack-spell';
import { playerOf, type Trace } from '../trace';
import { selectPrintedByCardFilter } from '../zone-filter';
import { createToken, drawCards, moveObject, putOnLibrary, shuffleLibrary, tryObject } from '../zones';

function surgicalExileFromZones(
  trace: Trace,
  seat: 0 | 1,
  cardName: string,
  drawPerHandExiled: boolean,
): Trace {
  let current = trace;
  let handExiled = 0;
  const player = playerOf(current.state, seat);
  const handSnapshot = [...player.hand];
  const gySnapshot = [...player.graveyard];
  const libSnapshot = [...player.library];

  for (const oid of gySnapshot) {
    const obj = tryObject(current.state, oid);
    if (obj !== undefined && !obj.token && obj.card.name === cardName) {
      current = moveObject(current, oid, 'exile');
    }
  }
  for (const oid of handSnapshot) {
    const obj = tryObject(current.state, oid);
    if (obj !== undefined && !obj.token && obj.card.name === cardName) {
      current = moveObject(current, oid, 'exile');
      if (tryObject(current.state, oid)?.zone === 'exile') {
        handExiled += 1;
      }
    }
  }
  for (const oid of libSnapshot) {
    const obj = tryObject(current.state, oid);
    if (obj !== undefined && !obj.token && obj.card.name === cardName) {
      current = moveObject(current, oid, 'exile');
    }
  }
  current = shuffleLibrary(current, seat);
  if (drawPerHandExiled && handExiled > 0) {
    current = drawCards(current, seat, handExiled);
  }
  return current;
}

export const pareto32cCloseJouCdaExecution = {
  exileTargetAndSurgicalSameName: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const targetOid = ctx.target.oid;
      const targetObj = tryObject(ctx.trace.state, targetOid);
      if (targetObj === undefined || targetObj.zone !== 'battlefield') return ctx.trace;
      const targetController = controllerOf(ctx.trace.state, targetOid);
      const battlefieldName = characteristicsOf(ctx.trace.state, targetOid).name;

      const exiledTrace = moveObject(ctx.trace, targetOid, 'exile');
      const exiledObj = tryObject(exiledTrace.state, targetOid);
      if (effect.requireSubtype !== undefined) {
        if (
          exiledObj === undefined ||
          exiledObj.zone !== 'exile' ||
          exiledObj.token ||
          !printedCardSubtypes(exiledObj.card).includes(effect.requireSubtype)
        ) {
          return exiledTrace;
        }
        return surgicalExileFromZones(
          exiledTrace,
          targetController,
          exiledObj.card.name,
          effect.drawPerHandExiled === true,
        );
      }

      const searchName = exiledObj !== undefined && !exiledObj.token ? exiledObj.card.name : battlefieldName;
      return surgicalExileFromZones(
        exiledTrace,
        targetController,
        searchName,
        effect.drawPerHandExiled === true,
      );
    },
  },

  counterSpellAndSurgicalSameName: {
    recheck: 'stackObject',
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'spell') return ctx.trace;
      const targetOid = ctx.target.oid;
      const entry = ctx.trace.state.stack.find((e) => e.oid === targetOid);
      if (entry === undefined || entry.ability !== null) return ctx.trace;
      const targetController = entry.controller;
      const card = spellCard(ctx.trace.state, entry);
      const spellName = card?.name;

      const afterCounter = counterStackEntry(
        ctx.trace,
        entry.oid,
        ctx.sourceOid,
        ctx.sourceCard ?? ctx.sourceOid,
        'graveyard',
      );
      if (spellName === undefined) return afterCounter;
      return surgicalExileFromZones(
        afterCounter,
        targetController,
        spellName,
        effect.drawPerHandExiled === true,
      );
    },
  },

  mayDiscardSearchSameManaValue: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const seat = playerOf(ctx.trace.state, ctx.controller);
      const discardCandidates = selectPrintedByCardFilter(ctx.trace.state, seat.hand, effect.discardFilter);
      if (discardCandidates.length === 0) return ctx.trace;

      const searchPool =
        effect.searchFilter !== undefined
          ? selectPrintedByCardFilter(ctx.trace.state, seat.library, effect.searchFilter)
          : seat.library;
      const libraryByMv = new Map<number, (typeof searchPool)[number]>();
      for (const libOid of searchPool) {
        const libObj = tryObject(ctx.trace.state, libOid);
        if (libObj === undefined) continue;
        const mv = cardManaValue(libObj.card);
        if (!libraryByMv.has(mv)) libraryByMv.set(mv, libOid);
      }

      let chosenDiscard: (typeof discardCandidates)[number] | undefined;
      let targetMv: number | undefined;
      for (const handOid of discardCandidates) {
        const handObj = tryObject(ctx.trace.state, handOid);
        if (handObj === undefined) continue;
        const mv = cardManaValue(handObj.card);
        if (libraryByMv.has(mv)) {
          chosenDiscard = handOid;
          targetMv = mv;
          break;
        }
      }
      if (chosenDiscard === undefined || targetMv === undefined) return ctx.trace;

      let current = discardFromHand(ctx.trace, ctx.controller, [chosenDiscard], null);
      const libAfter = playerOf(current.state, ctx.controller).library;
      const filteredAfter =
        effect.searchFilter !== undefined
          ? selectPrintedByCardFilter(current.state, libAfter, effect.searchFilter)
          : libAfter;
      const found = filteredAfter.find((libOid) => {
        const obj = tryObject(current.state, libOid);
        return obj !== undefined && cardManaValue(obj.card) === targetMv;
      });
      if (found !== undefined) {
        current = moveObject(current, found, 'hand');
      }
      return shuffleLibrary(current, ctx.controller);
    },
  },

  searchLibraryMaxManaValueEqualCount: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const state = ctx.trace.state;
      const map = derivedCharacteristics(state);
      const maxMv = filteredCountValue(
        { state, battlefield: state.battlefield, map },
        effect.count,
        ctx.controller,
        ctx.sourceOid,
      );
      const lib = playerOf(state, ctx.controller).library;
      const pool = effect.filter !== undefined ? selectPrintedByCardFilter(state, lib, effect.filter) : lib;
      let bestOid: (typeof pool)[number] | undefined;
      let bestMv = -1;
      for (const oid of pool) {
        const obj = tryObject(state, oid);
        if (obj === undefined) continue;
        const mv = cardManaValue(obj.card);
        if (mv <= maxMv && mv > bestMv) {
          bestMv = mv;
          bestOid = oid;
        }
      }
      let current = ctx.trace;
      if (bestOid !== undefined) {
        current =
          effect.destination === 'battlefield'
            ? moveObject(current, bestOid, 'battlefield', { controller: ctx.controller })
            : moveObject(current, bestOid, 'hand');
      }
      return shuffleLibrary(current, ctx.controller);
    },
  },

  drawForEachColorAmongControlled: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const state = ctx.trace.state;
      const map = derivedCharacteristics(state);
      const filter = targetObjectFilter(effect.filter);
      const matching = selectMatching(state, state.battlefield, map, {
        ...filter,
        controller: ctx.controller,
        excludeOids: effect.excludeSource === true ? [ctx.sourceOid] : null,
      });
      const colors = new Set<Color>();
      for (const oid of matching) {
        const chars = map.get(oid);
        if (chars === undefined) continue;
        for (const color of chars.colors) colors.add(color);
      }
      if (colors.size === 0) return ctx.trace;
      return drawCards(ctx.trace, ctx.controller, colors.size);
    },
  },

  createZeroZeroTokenWithXCountersAndAttach: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const x = ctx.x ?? 0;
      const before = new Set(ctx.trace.state.battlefield);
      let current = createToken(ctx.trace, ctx.controller, {
        name: effect.tokenName,
        subtypes: [...effect.subtypes],
        colors: [...effect.colors],
        power: 0,
        toughness: 0,
        keywords: [],
      });
      const created = current.state.battlefield.find((oid) => !before.has(oid));
      if (created !== undefined) {
        if (x > 0) {
          current = placeCounters(current, created, 'plusOnePlusOne', x, ctx.controller);
        }
        if (tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
          current = attachEquipmentByEffect(current, ctx.sourceOid, created);
        }
      }
      return current;
    },
  },

  returnFromGraveyardMaxManaValueX: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'card') return ctx.trace;
      const oid = ctx.target.oid;
      const obj = tryObject(ctx.trace.state, oid);
      if (obj === undefined || obj.zone !== 'graveyard' || obj.owner !== ctx.controller) {
        return ctx.trace;
      }
      const x = ctx.x ?? 0;
      if (cardManaValue(obj.card) > x) return ctx.trace;
      return moveObject(ctx.trace, oid, 'battlefield', { controller: ctx.controller });
    },
  },

  putGraveyardCardOnTopOfLibrary: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'card') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (obj === undefined || obj.zone !== 'graveyard') return ctx.trace;
      return putOnLibrary(ctx.trace, ctx.target.oid, 'top');
    },
  },
} satisfies {
  readonly exileTargetAndSurgicalSameName: EffectExecution<'exileTargetAndSurgicalSameName'>;
  readonly counterSpellAndSurgicalSameName: EffectExecution<'counterSpellAndSurgicalSameName'>;
  readonly mayDiscardSearchSameManaValue: EffectExecution<'mayDiscardSearchSameManaValue'>;
  readonly searchLibraryMaxManaValueEqualCount: EffectExecution<'searchLibraryMaxManaValueEqualCount'>;
  readonly drawForEachColorAmongControlled: EffectExecution<'drawForEachColorAmongControlled'>;
  readonly createZeroZeroTokenWithXCountersAndAttach: EffectExecution<'createZeroZeroTokenWithXCountersAndAttach'>;
  readonly returnFromGraveyardMaxManaValueX: EffectExecution<'returnFromGraveyardMaxManaValueX'>;
  readonly putGraveyardCardOnTopOfLibrary: EffectExecution<'putGraveyardCardOnTopOfLibrary'>;
};
