import { COLORS, mana, manaValue, type Ability, type Color, type ManaColor, type TokenSpec } from '@mtg/dsl';
import { printedCardSubtypes } from '../characteristics';
import { onlyObject, type ContinuousEffect } from '../continuous';
import { placeCounters } from '../counters';
import { destroyPermanents, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { continuousEffectId, opponentOf, preventionEffectId, type ObjectId } from '../ids';
import { characteristicsOf, controllerOf, hasCardType, hasSubtype, isCreatureObject } from '../layers';
import { loseLife } from '../life';
import { addManaToPool } from '../mana';
import { lookupObject } from '../object-table';
import { endGameWith } from '../sba';
import { putObject, updatePlayer, withState } from '../trace';
import {
  createToken,
  drawCards,
  getObject,
  millCards,
  moveObject,
  putOnLibrary,
  shuffleLibrary,
  skipNextUntap,
  tapObject,
  tryObject,
  untapObject,
} from '../zones';

/** CR 111.10r: Map artifact token ("{1}, {T}, Sacrifice this token: Target creature you control explores."). */
const STANDARD_MAP_TOKEN: TokenSpec = {
  name: 'Map',
  artifact: true,
  colors: [],
  subtypes: ['Map'],
  keywords: [],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: mana({ generic: 1 }), tapSelf: true, sacrificeSelf: true },
      effects: [
        {
          kind: 'putCounters',
          counter: 'plusOnePlusOne',
          count: 1,
          target: { kind: 'targetCreatureYouControl' },
        },
      ],
    },
  ],
};

function payGenericFromPool(
  pool: {
    readonly W: number;
    readonly U: number;
    readonly B: number;
    readonly R: number;
    readonly G: number;
    readonly C: number;
  },
  amount: number,
): {
  readonly W: number;
  readonly U: number;
  readonly B: number;
  readonly R: number;
  readonly G: number;
  readonly C: number;
} | null {
  const total = pool.C + pool.W + pool.U + pool.B + pool.R + pool.G;
  if (total < amount) return null;
  let rem = amount;
  const next = { W: pool.W, U: pool.U, B: pool.B, R: pool.R, G: pool.G, C: pool.C };
  for (const key of ['C', 'W', 'U', 'B', 'R', 'G'] as const) {
    const take = Math.min(next[key], rem);
    next[key] -= take;
    rem -= take;
  }
  return next;
}

export const pareto25aLandsExecution = {
  animateLandSpecial: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const source = tryObject(current.state, ctx.sourceOid);
      if (source?.zone !== 'battlefield') return current;

      if (effect.putCountersBefore !== undefined) {
        current = placeCounters(
          current,
          ctx.sourceOid,
          effect.putCountersBefore.counter,
          effect.putCountersBefore.count,
        );
      }

      const xVal = ctx.x ?? 0;
      if (effect.power === 'chosenX' && effect.xCantBeZero === true && xVal <= 0) {
        return current;
      }

      const state = current.state;
      const timestamp = state.nextId;
      const duration = effect.permanent === true ? ('permanent' as const) : ('endOfTurn' as const);
      const common = {
        timestamp,
        sourceOid: ctx.sourceOid,
        duration,
        affects: onlyObject(ctx.sourceOid),
        enabledWhile: null,
      };
      const addedEffects: ContinuousEffect[] = [
        {
          ...common,
          id: continuousEffectId(timestamp),
          kind: 'typeChange',
          layer: '4',
          addTypes: ['creature'],
          removeTypes: [],
          addSubtypes: [...effect.subtypes],
          ...(effect.allCreatureTypes === true ? { addAllCreatureTypes: true as const } : {}),
          removeAllSubtypes: false,
        },
      ];
      if (effect.colors.length > 0) {
        addedEffects.push({
          ...common,
          id: continuousEffectId(timestamp + addedEffects.length),
          kind: 'colorChange',
          layer: '5',
          setColors: [...effect.colors],
          addColors: [],
        });
      }

      const grantedKeywordAbilities: Extract<
        ContinuousEffect,
        { readonly kind: 'abilityChange' }
      >['addKeywordAbilities'][number][] = [];
      const grantedAbilities: Ability[] = [];
      if (effect.grantedSpecial !== undefined) {
        switch (effect.grantedSpecial.kind) {
          case 'ward':
            grantedKeywordAbilities.push({
              kind: 'ward',
              mana: mana({ generic: effect.grantedSpecial.generic }),
            });
            break;
          case 'yourTurnFirstStrike':
            grantedAbilities.push({
              kind: 'static',
              scope: 'self',
              subtype: null,
              enabledWhile: { kind: 'duringYourTurn' },
              modification: { kind: 'grantKeyword', keyword: 'firstStrike' },
            });
            break;
          case 'attackCreateTappedAttackingToken':
            grantedAbilities.push({
              kind: 'triggered',
              condition: 'selfAttacks',
              effects: [
                {
                  kind: 'createToken',
                  count: 1,
                  entersAttacking: true,
                  token: {
                    name: effect.grantedSpecial.name,
                    power: effect.grantedSpecial.power,
                    toughness: effect.grantedSpecial.toughness,
                    colors: [...effect.grantedSpecial.colors],
                    subtypes: [...effect.grantedSpecial.subtypes],
                    keywords: [],
                    entersTappedAndAttacking: true,
                  },
                },
              ],
            });
            break;
          case 'attackExileDefendingGraveyardCard':
            grantedAbilities.push({
              kind: 'triggered',
              condition: 'selfAttacks',
              effects: [
                {
                  kind: 'exileTargetGraveyardCard',
                  target: { kind: 'targetCardInOpponentsGraveyard' },
                },
              ],
            });
            break;
          case 'switchPtZero':
            grantedAbilities.push({
              kind: 'activated',
              cost: { mana: mana(), tapSelf: false, sacrificeSelf: false },
              effects: [{ kind: 'switchPowerToughnessUntilEndOfTurn', target: { kind: 'selfCreature' } }],
            });
            break;
          case 'regenerateMana':
            grantedAbilities.push({
              kind: 'activated',
              cost: { mana: effect.grantedSpecial.mana, tapSelf: false, sacrificeSelf: false },
              regenerateSelf: true,
              effects: [],
            });
            break;
        }
      }

      addedEffects.push({
        ...common,
        id: continuousEffectId(timestamp + addedEffects.length),
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [...effect.keywords],
        removeKeywords: [],
        addKeywordAbilities: grantedKeywordAbilities,
        removeKeywordAbilities: [],
        addAbilities: grantedAbilities,
        prohibitActivation: false,
        removeAll: false,
      });

      if (effect.power === 'yourGraveyardCreatures') {
        addedEffects.push({
          ...common,
          id: continuousEffectId(timestamp + addedEffects.length),
          kind: 'ptDefine',
          layer: '7a',
          countOf: { kind: 'controllerGraveyardCreatures' },
          powerOffset: 0,
          toughnessOffset: 0,
        });
      } else {
        const power = effect.power === 'chosenX' ? xVal : effect.power;
        const toughness = effect.toughness === 'chosenX' ? xVal : Number(effect.toughness);
        addedEffects.push({
          ...common,
          id: continuousEffectId(timestamp + addedEffects.length),
          kind: 'ptSet',
          layer: '7b',
          power,
          toughness,
        });
      }

      return withState(current, {
        ...current.state,
        nextId: timestamp + addedEffects.length,
        continuous: [...current.state.continuous, ...addedEffects],
      });
    },
  },

  exileUpToCardsFromGraveyardsLinked: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const targetOids: ObjectId[] = [];
      if (ctx.multiTarget !== undefined && ctx.multiTarget.length > 0) {
        for (const t of ctx.multiTarget) {
          if (t.kind === 'card') targetOids.push(t.oid);
        }
      } else if (ctx.target?.kind === 'card') {
        targetOids.push(ctx.target.oid);
      }
      let current = ctx.trace;
      const exiledRefs: { readonly oid: ObjectId; readonly linkId: number }[] = [];
      for (const oid of targetOids.slice(0, effect.maxCount)) {
        const obj = tryObject(current.state, oid);
        if (obj?.zone !== 'graveyard') continue;
        const linkId = current.state.nextId;
        current = withState(current, { ...current.state, nextId: linkId + 1 });
        current = moveObject(current, oid, 'exile');
        const exiled = tryObject(current.state, oid);
        if (exiled?.zone === 'exile') {
          current = withState(current, putObject(current.state, { ...exiled, linkedExileId: linkId }));
          exiledRefs.push({ oid, linkId });
        }
      }
      if (exiledRefs.length > 0) {
        const source = tryObject(current.state, ctx.sourceOid);
        if (source?.zone === 'battlefield') {
          current = withState(
            current,
            putObject(current.state, {
              ...source,
              linkedExile: [...(source.linkedExile ?? []), ...exiledRefs],
            }),
          );
        }
      }
      return current;
    },
  },

  sacrificeUnlessLandEntry: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (source?.zone !== 'battlefield') return ctx.trace;
      const mode = effect.mode;
      switch (mode.kind) {
        case 'payMana': {
          const seat = ctx.trace.state.players[ctx.controller];
          const paid = payGenericFromPool(seat.pool, mode.generic);
          if (paid !== null) {
            return withState(
              ctx.trace,
              updatePlayer(ctx.trace.state, ctx.controller, (p) => ({
                ...p,
                pool: { ...p.pool, ...paid },
              })),
            );
          }
          return sacrificePermanent(ctx.trace, ctx.sourceOid, ctx.controller);
        }
        case 'tapPermanent': {
          const candidate = ctx.trace.state.battlefield.find((oid) => {
            if (oid === ctx.sourceOid || controllerOf(ctx.trace.state, oid) !== ctx.controller) return false;
            const obj = tryObject(ctx.trace.state, oid);
            if (obj === undefined || obj.tapped) return false;
            if (mode.filter === 'any') return true;
            return hasCardType(ctx.trace.state, oid, 'artifact') || hasCardType(ctx.trace.state, oid, 'land');
          });
          if (candidate !== undefined) return tapObject(ctx.trace, candidate);
          return sacrificePermanent(ctx.trace, ctx.sourceOid, ctx.controller);
        }
        case 'returnLand': {
          const candidate = ctx.trace.state.battlefield.find((oid) => {
            if (oid === ctx.sourceOid || controllerOf(ctx.trace.state, oid) !== ctx.controller) return false;
            if (!hasCardType(ctx.trace.state, oid, 'land')) return false;
            const obj = tryObject(ctx.trace.state, oid);
            if (obj === undefined) return false;
            if (mode.untappedBasic !== undefined) {
              return !obj.tapped && hasSubtype(ctx.trace.state, oid, mode.untappedBasic);
            }
            if (mode.excludeSubtype !== undefined) {
              return !hasSubtype(ctx.trace.state, oid, mode.excludeSubtype);
            }
            return true;
          });
          if (candidate !== undefined) return moveObject(ctx.trace, candidate, 'hand');
          return sacrificePermanent(ctx.trace, ctx.sourceOid, ctx.controller);
        }
        case 'sacrificeLands': {
          let current = ctx.trace;
          const others = current.state.battlefield.filter(
            (oid) =>
              oid !== ctx.sourceOid &&
              controllerOf(current.state, oid) === ctx.controller &&
              hasCardType(current.state, oid, 'land'),
          );
          const toSacrifice = [...others, ctx.sourceOid].slice(0, mode.count);
          for (const oid of toSacrifice) {
            if (tryObject(current.state, oid)?.zone === 'battlefield') {
              current = sacrificePermanent(current, oid, ctx.controller);
            }
          }
          return current;
        }
      }
    },
  },

  sacrificeSelfIfNoCounters: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (source?.zone !== 'battlefield') return ctx.trace;
      const count = source.counters[effect.counter] ?? 0;
      if (count > 0) return ctx.trace;
      return sacrificePermanent(ctx.trace, ctx.sourceOid, ctx.controller);
    },
  },

  skipSelfNextUntap: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (source?.zone !== 'battlefield') return ctx.trace;
      return skipNextUntap(ctx.trace, ctx.sourceOid);
    },
  },

  putGraveyardCardOnLibrary: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'card') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (obj?.zone !== 'graveyard') return ctx.trace;
      if (!ctx.trace.state.players[ctx.controller].graveyard.includes(ctx.target.oid)) return ctx.trace;
      if (effect.cardTypes.length > 0 && !effect.cardTypes.includes(obj.card.kind)) return ctx.trace;
      return putOnLibrary(ctx.trace, ctx.target.oid, effect.position);
    },
  },

  destroyNonlandEqualSourceCounters: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      const count =
        source?.zone === 'battlefield'
          ? (source.counters[effect.counter] ?? 0)
          : effect.counter === 'charge'
            ? (source?.lastKnownChargeCounters ?? 0)
            : 0;
      const victims = ctx.trace.state.battlefield.filter((oid) => {
        if (hasCardType(ctx.trace.state, oid, 'land')) return false;
        const obj = tryObject(ctx.trace.state, oid);
        if (obj === undefined) return false;
        const mv = 'manaCost' in obj.card ? manaValue(obj.card.manaCost) : 0;
        return mv === count;
      });
      if (victims.length === 0) return ctx.trace;
      return destroyPermanents(
        ctx.trace,
        victims.map((oid) => ({ oid, reason: 'destroyEffect' as const })),
      );
    },
  },

  mayExileHandCardToUntapSelf: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (source?.zone !== 'battlefield' || !source.tapped) return ctx.trace;
      const hand = ctx.trace.state.players[ctx.controller].hand;
      const cardOid = hand[0];
      if (cardOid === undefined) return ctx.trace;
      const moved = moveObject(ctx.trace, cardOid, 'exile');
      return untapObject(moved, ctx.sourceOid);
    },
  },

  drawAndLoseLifeEqualHandSize: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const drawn = drawCards(ctx.trace, ctx.controller, 1);
      const handCount = drawn.state.players[ctx.controller].hand.length;
      return handCount > 0 ? loseLife(drawn, ctx.controller, handCount) : drawn;
    },
  },

  searchGateAndWinIfTenDifferent: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const library = ctx.trace.state.players[ctx.controller].library;
      const found = library.find((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        return obj !== undefined && printedCardSubtypes(obj.card, true).includes('Gate');
      });
      let current =
        found === undefined
          ? ctx.trace
          : moveObject(ctx.trace, found, 'battlefield', { tapped: false, controller: ctx.controller });
      current = shuffleLibrary(current, ctx.controller);
      const gateNames = new Set<string>();
      for (const oid of current.state.battlefield) {
        if (controllerOf(current.state, oid) === ctx.controller && hasSubtype(current.state, oid, 'Gate')) {
          gateNames.add(characteristicsOf(current.state, oid).name);
        }
      }
      if (gateNames.size >= 10) {
        return endGameWith(current, ctx.controller, opponentOf(ctx.controller), 'spellOrAbility');
      }
      return current;
    },
  },

  nextSpellCantBeCounteredThisTurn: {
    recheck: 'untargeted',
    apply: (_effect, ctx) =>
      withState(ctx.trace, {
        ...ctx.trace.state,
        turn: {
          ...ctx.trace.state.turn,
          nextSpellCantBeCountered: [
            ...(ctx.trace.state.turn.nextSpellCantBeCountered ?? []),
            ctx.controller,
          ],
        },
      }),
  },

  millAndReturnCreatureFromGraveyard: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = millCards(ctx.trace, ctx.controller, effect.millCount);
      const creatureOid = current.state.players[ctx.controller].graveyard.find((oid) => {
        const obj = tryObject(current.state, oid);
        return obj?.card.kind === 'creature';
      });
      if (creatureOid !== undefined) {
        current = moveObject(current, creatureOid, 'battlefield', {
          tapped: effect.tapped === true,
          controller: ctx.controller,
        });
      }
      return current;
    },
  },

  createMapToken: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      for (let i = 0; i < effect.count; i += 1) {
        current = createToken(current, ctx.controller, STANDARD_MAP_TOKEN);
      }
      return current;
    },
  },

  exileTargetGraveyardCard: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const oids: ObjectId[] = [];
      if (ctx.multiTarget !== undefined && ctx.multiTarget.length > 0) {
        for (const t of ctx.multiTarget) {
          if (t.kind === 'card') oids.push(t.oid);
        }
      } else if (ctx.target?.kind === 'card') {
        oids.push(ctx.target.oid);
      }
      let current = ctx.trace;
      for (const oid of oids) {
        if (tryObject(current.state, oid)?.zone === 'graveyard') {
          current = moveObject(current, oid, 'exile');
        }
      }
      return current;
    },
  },

  addManaUrzaTron: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const hasAll = effect.requiredSubtypes.every((sub) =>
        ctx.trace.state.battlefield.some(
          (oid) =>
            controllerOf(ctx.trace.state, oid) === ctx.controller &&
            hasSubtype(ctx.trace.state, oid, "Urza's") &&
            hasSubtype(ctx.trace.state, oid, sub),
        ),
      );
      return addManaToPool(ctx.trace, ctx.controller, ctx.sourceOid, 'C', hasAll ? effect.bonusAmount : 1);
    },
  },

  addManaChosenColorEqualChosenTypeCount: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const source = lookupObject(ctx.trace.state.objects, ctx.sourceOid);
      const chosenType = source?.chosenCreatureType;
      if (chosenType === undefined) return ctx.trace;
      const count = ctx.trace.state.battlefield.filter(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === ctx.controller &&
          isCreatureObject(ctx.trace.state, oid) &&
          hasSubtype(ctx.trace.state, oid, chosenType),
      ).length;
      if (count <= 0) return ctx.trace;
      const preferred: ManaColor =
        COLORS.find((c) => ctx.trace.state.players[ctx.controller].pool[c] > 0) ?? ('G' as Color);
      return addManaToPool(ctx.trace, ctx.controller, ctx.sourceOid, preferred, count);
    },
  },

  exileTopCardPlayUntilNextEndStep: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const top = ctx.trace.state.players[ctx.controller].library[0];
      if (top === undefined) return ctx.trace;
      const moved = moveObject(ctx.trace, top, 'exile');
      const obj = getObject(moved.state, top);
      if (obj.zone !== 'exile') return moved;
      return withState(
        moved,
        putObject(moved.state, {
          ...obj,
          exilePlayPermission: {
            player: ctx.controller,
            turn: moved.state.turn.number + 2,
            throughTurn: moved.state.turn.number + 2,
          },
        }),
      );
    },
  },

  mayDiscardThenDraw: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const hand = ctx.trace.state.players[ctx.controller].hand;
      if (hand.length < effect.count) return ctx.trace;
      let current = ctx.trace;
      for (let i = 0; i < effect.count; i += 1) {
        const cardOid = current.state.players[ctx.controller].hand[0];
        if (cardOid === undefined) break;
        current = moveObject(current, cardOid, 'graveyard');
      }
      return drawCards(current, ctx.controller, effect.count);
    },
  },

  preventCombatDamageByTarget: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const state = ctx.trace.state;
      const shield = {
        id: preventionEffectId(state.nextId),
        sourceOid: ctx.sourceOid,
        controller: ctx.controller,
        timestamp: state.nextId,
        duration: 'endOfTurn' as const,
        selfReplacement: false,
        trigger: {
          kind: 'damage' as const,
          toPlayer: null,
          toPermanent: null,
          toController: null,
          toPermanentCardType: null,
          fromSource: ctx.target.oid,
          fromSpellSource: null,
          combatOnly: true,
        },
        modification: { kind: 'preventDamage' as const, amount: 'all' as const },
      };
      return withState(ctx.trace, {
        ...state,
        nextId: state.nextId + 1,
        replacements: [...state.replacements, shield],
      });
    },
  },

  lookAtTopOfTargetLibrary: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => ctx.trace,
  },
} satisfies {
  readonly animateLandSpecial: EffectExecution<'animateLandSpecial'>;
  readonly exileUpToCardsFromGraveyardsLinked: EffectExecution<'exileUpToCardsFromGraveyardsLinked'>;
  readonly sacrificeUnlessLandEntry: EffectExecution<'sacrificeUnlessLandEntry'>;
  readonly sacrificeSelfIfNoCounters: EffectExecution<'sacrificeSelfIfNoCounters'>;
  readonly skipSelfNextUntap: EffectExecution<'skipSelfNextUntap'>;
  readonly putGraveyardCardOnLibrary: EffectExecution<'putGraveyardCardOnLibrary'>;
  readonly destroyNonlandEqualSourceCounters: EffectExecution<'destroyNonlandEqualSourceCounters'>;
  readonly mayExileHandCardToUntapSelf: EffectExecution<'mayExileHandCardToUntapSelf'>;
  readonly drawAndLoseLifeEqualHandSize: EffectExecution<'drawAndLoseLifeEqualHandSize'>;
  readonly searchGateAndWinIfTenDifferent: EffectExecution<'searchGateAndWinIfTenDifferent'>;
  readonly nextSpellCantBeCounteredThisTurn: EffectExecution<'nextSpellCantBeCounteredThisTurn'>;
  readonly millAndReturnCreatureFromGraveyard: EffectExecution<'millAndReturnCreatureFromGraveyard'>;
  readonly createMapToken: EffectExecution<'createMapToken'>;
  readonly exileTargetGraveyardCard: EffectExecution<'exileTargetGraveyardCard'>;
  readonly addManaUrzaTron: EffectExecution<'addManaUrzaTron'>;
  readonly addManaChosenColorEqualChosenTypeCount: EffectExecution<'addManaChosenColorEqualChosenTypeCount'>;
  readonly exileTopCardPlayUntilNextEndStep: EffectExecution<'exileTopCardPlayUntilNextEndStep'>;
  readonly mayDiscardThenDraw: EffectExecution<'mayDiscardThenDraw'>;
  readonly preventCombatDamageByTarget: EffectExecution<'preventCombatDamageByTarget'>;
  readonly lookAtTopOfTargetLibrary: EffectExecution<'lookAtTopOfTargetLibrary'>;
};
