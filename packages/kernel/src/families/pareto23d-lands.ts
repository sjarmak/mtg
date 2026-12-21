import { printedCardSubtypes } from '../characteristics';
import { sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { controllerOf, hasCardType } from '../layers';
import { gainLife } from '../damage';
import { withState } from '../trace';
import { moveObject, shuffleLibrary, tryObject, untapObject } from '../zones';

export const pareto23dLandsExecution = {
  addManaAnyCombinationRemovedCounters: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const amount = ctx.removedCounterCount ?? ctx.x ?? 0;
      if (amount <= 0) return ctx.trace;
      return withState(ctx.trace, {
        ...ctx.trace.state,
        pendingManaCombination: {
          player: ctx.controller,
          sourceOid: ctx.sourceOid,
          abilityIndex: 0,
          colors: effect.produces,
          remaining: amount,
        },
      });
    },
  },

  returnSubtypeCreatureOrPlaneswalkerFromGraveyard: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'card') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (obj?.zone !== 'graveyard') return ctx.trace;
      if (!ctx.trace.state.players[ctx.controller].graveyard.includes(ctx.target.oid)) return ctx.trace;
      const subtypes = printedCardSubtypes(obj.card, true);
      const matches =
        (obj.card.kind === 'creature' && subtypes.includes(effect.creatureSubtype)) ||
        (obj.card.kind === 'planeswalker' && subtypes.includes(effect.planeswalkerSubtype));
      if (!matches) return ctx.trace;
      return moveObject(ctx.trace, ctx.target.oid, 'hand');
    },
  },

  searchBasicLandTappedUntapIfLandsAtLeast: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const library = ctx.trace.state.players[ctx.controller].library;
      const found = library.find((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        return (
          obj !== undefined &&
          obj.card.kind === 'land' &&
          (obj.card.supertypes.includes('basic') || obj.card.basicLandType !== undefined)
        );
      });
      let current =
        found === undefined
          ? ctx.trace
          : moveObject(ctx.trace, found, 'battlefield', { tapped: true, controller: ctx.controller });
      current = shuffleLibrary(current, ctx.controller);
      if (found !== undefined && tryObject(current.state, found)?.zone === 'battlefield') {
        const landCount = current.state.battlefield.filter(
          (oid) =>
            controllerOf(current.state, oid) === ctx.controller && hasCardType(current.state, oid, 'land'),
        ).length;
        if (landCount >= effect.landCount) {
          current = untapObject(current, found);
        }
      }
      return current;
    },
  },

  searchBasicSubtypesTappedGainLife: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (source?.zone !== 'battlefield') return ctx.trace;
      let current = sacrificePermanent(ctx.trace, ctx.sourceOid, ctx.controller);
      const library = current.state.players[ctx.controller].library;
      const found = library.find((oid) => {
        const obj = tryObject(current.state, oid);
        if (obj === undefined || obj.card.kind !== 'land') return false;
        if (!obj.card.supertypes.includes('basic') && obj.card.basicLandType === undefined) return false;
        const subtypes = printedCardSubtypes(obj.card, true);
        return effect.landTypes.some((landType) => subtypes.includes(landType));
      });
      if (found !== undefined) {
        current = moveObject(current, found, 'battlefield', { tapped: true, controller: ctx.controller });
      }
      current = shuffleLibrary(current, ctx.controller);
      return gainLife(current, ctx.controller, effect.life, false);
    },
  },
} satisfies {
  readonly addManaAnyCombinationRemovedCounters: EffectExecution<'addManaAnyCombinationRemovedCounters'>;
  readonly returnSubtypeCreatureOrPlaneswalkerFromGraveyard: EffectExecution<'returnSubtypeCreatureOrPlaneswalkerFromGraveyard'>;
  readonly searchBasicLandTappedUntapIfLandsAtLeast: EffectExecution<'searchBasicLandTappedUntapIfLandsAtLeast'>;
  readonly searchBasicSubtypesTappedGainLife: EffectExecution<'searchBasicSubtypesTappedGainLife'>;
};
