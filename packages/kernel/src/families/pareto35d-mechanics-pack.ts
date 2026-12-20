/**
 * Pareto 35D mechanics-pack kernel executions & helpers:
 * - `addActivatedMana`: CR 605 non-tap-cost activated mana production (fixed mana bundle or any color).
 * - `backupTargetCreature`: CR 702.165 Backup N ETB effect (put N +1/+1 counters on target creature;
 *   if it's another creature, grant the backup keywords and abilities until end of turn).
 * - `kickedDualEntryBonus`: CR 702.33 dual-kicker branch entry bonus (Volver cycle).
 * - CR 702.35 Madness helpers (`madnessAbilityOf`, `isMadnessExiled`, `canCastMadness`).
 * - CR 702.146 Disturb helpers (`disturbAbilityOf`, `canCastDisturb`).
 * - CR 702.171 Saddle helpers (`saddleAbilityOf`, `isSaddled`, `saddleMountCandidates`, `saddleMount`).
 */
import type { Ability, Card, Color, EffectOf, GrantableKeyword, Keyword, KeywordAbility } from '@mtg/dsl';
import { COLORS, hasTransformBackFace, KEYWORDS, ZERO_MANA_COST } from '@mtg/dsl';
import { onlyObject, type AbilityChangeEffect } from '../continuous';
import { placeCounters } from '../counters';
import type { EffectExecution } from '../effects';
import { continuousEffectId, type ObjectId, type PlayerId } from '../ids';
import { characteristicsOf, controllerOf, isCreatureObject, keywordAbilitiesOf, powerOf } from '../layers';
import { addManaToPool } from '../mana';
import { lookupObject } from '../object-table';
import type { GameObject, GameState } from '../state';
import { putObject, withState, type Trace } from '../trace';
import { getObject, isOnBattlefield, tapObject, tryObject } from '../zones';

export type MadnessAbility = Extract<KeywordAbility, { readonly kind: 'madness' }>;
export type DisturbAbility = Extract<KeywordAbility, { readonly kind: 'disturb' }>;
export type SaddleAbility = Extract<KeywordAbility, { readonly kind: 'saddle' }>;

export function madnessAbilityOf(card: Card): MadnessAbility | undefined {
  const found = card.keywordAbilities?.find((ability) => ability.kind === 'madness');
  return found?.kind === 'madness' ? found : undefined;
}

export function isMadnessExiled(object: GameObject): boolean {
  return (
    object.zone === 'exile' &&
    object.madnessExiledBy !== undefined &&
    madnessAbilityOf(object.card) !== undefined
  );
}

export function canCastMadness(player: PlayerId, object: GameObject): boolean {
  return isMadnessExiled(object) && object.madnessExiledBy === player;
}

export function disturbAbilityOf(card: Card): DisturbAbility | undefined {
  const found = card.keywordAbilities?.find((ability) => ability.kind === 'disturb');
  return found?.kind === 'disturb' ? found : undefined;
}

export function canCastDisturb(player: PlayerId, object: GameObject): boolean {
  return (
    object.zone === 'graveyard' &&
    object.owner === player &&
    disturbAbilityOf(object.card) !== undefined &&
    hasTransformBackFace(object.card)
  );
}

export function saddleAbilityOf(state: GameState, oid: ObjectId): SaddleAbility | undefined {
  const found = keywordAbilitiesOf(state, oid).find((ability) => ability.kind === 'saddle');
  return found?.kind === 'saddle' ? found : undefined;
}

export function isSaddled(object: GameObject): boolean {
  return object.saddledThisTurn === true;
}

/** CR 702.171a: other untapped creatures controlled by `player` that can help saddle `mountOid`. */
export function saddleMountCandidates(
  state: GameState,
  player: PlayerId,
  mountOid: ObjectId,
): readonly { readonly oid: ObjectId; readonly power: number }[] {
  const candidates: { readonly oid: ObjectId; readonly power: number }[] = [];
  for (const oid of state.battlefield) {
    if (oid === mountOid) continue;
    const obj = tryObject(state, oid);
    if (obj === undefined || obj.tapped) continue;
    if (controllerOf(state, oid) !== player) continue;
    if (!isCreatureObject(state, oid)) continue;
    const power = Math.max(0, powerOf(state, oid));
    if (power > 0) candidates.push({ oid, power });
  }
  return candidates;
}

/** CR 702.171a: tap the chosen creatures and mark the Mount as saddled until end of turn. */
export function saddleMount(
  trace: Trace,
  _player: PlayerId,
  mountOid: ObjectId,
  saddleOids: readonly ObjectId[],
): Trace {
  const saddle = saddleAbilityOf(trace.state, mountOid);
  if (saddle === undefined) throw new Error(`saddleMount: ${mountOid} has no saddle ability`);
  let totalPower = 0;
  for (const oid of saddleOids) {
    totalPower += Math.max(0, powerOf(trace.state, oid));
  }
  if (totalPower < saddle.power) {
    throw new Error(
      `saddleMount: total power ${String(totalPower)} is less than saddle ${String(saddle.power)}`,
    );
  }
  let current = trace;
  for (const oid of [...saddleOids].sort()) {
    current = tapObject(current, oid);
  }
  const mountObj = getObject(current.state, mountOid);
  const priorSaddlers = mountObj.saddledByOids ?? [];
  const nextSaddlers = [...new Set([...priorSaddlers, ...saddleOids])];
  current = withState(
    current,
    putObject(current.state, {
      ...mountObj,
      saddledThisTurn: true,
      saddledByOids: nextSaddlers,
    }),
  );
  return current;
}

function splitGrantableKeywords(keywords: readonly GrantableKeyword[]): {
  readonly addKeywords: Keyword[];
  readonly addKeywordAbilities: KeywordAbility[];
} {
  const addKeywords: Keyword[] = [];
  const addKeywordAbilities: KeywordAbility[] = [];
  for (const kw of keywords) {
    if ((KEYWORDS as readonly string[]).includes(kw)) {
      addKeywords.push(kw as Keyword);
    } else if (kw === 'hexproof') {
      addKeywordAbilities.push({ kind: 'hexproof' });
    } else if (kw === 'indestructible') {
      addKeywordAbilities.push({ kind: 'indestructible' });
    } else if (kw === 'doubleStrike') {
      addKeywordAbilities.push({ kind: 'doubleStrike' });
    } else if (kw === 'intimidate') {
      addKeywordAbilities.push({ kind: 'intimidate' });
    } else if (kw === 'fear') {
      addKeywordAbilities.push({ kind: 'fear' });
    } else if (kw === 'shroud') {
      addKeywordAbilities.push({ kind: 'shroud' });
    } else if (kw === 'shadow') {
      addKeywordAbilities.push({ kind: 'shadow' });
    } else if (kw === 'horsemanship') {
      addKeywordAbilities.push({ kind: 'horsemanship' });
    } else if (kw === 'skulk') {
      addKeywordAbilities.push({ kind: 'skulk' });
    } else if (kw === 'infect') {
      addKeywordAbilities.push({ kind: 'infect' });
    } else if (kw === 'undying') {
      addKeywordAbilities.push({ kind: 'undying' });
    }
  }
  return { addKeywords, addKeywordAbilities };
}

function preferredManaColor(state: GameState, player: PlayerId): Color {
  for (const oid of state.players[player]?.hand ?? []) {
    const obj = lookupObject(state.objects, oid);
    const first = obj?.card.colors[0];
    if (first !== undefined) return first;
  }
  for (const oid of state.battlefield) {
    if (controllerOf(state, oid) !== player) continue;
    const first = characteristicsOf(state, oid).colors[0];
    if (first !== undefined) return first;
  }
  return 'W';
}

export const pareto35dMechanicsPackExecution = {
  // 1. CR 605 non-tap-cost activated mana production
  addActivatedMana: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'addActivatedMana'>, ctx) => {
      if (effect.anyColor !== undefined) {
        const color = preferredManaColor(ctx.trace.state, ctx.controller);
        return addManaToPool(ctx.trace, ctx.controller, ctx.sourceOid, color, effect.anyColor);
      }
      const fixed = effect.fixed;
      if (fixed === undefined) return ctx.trace;
      let current = ctx.trace;
      if ((fixed.C ?? 0) > 0) {
        current = addManaToPool(current, ctx.controller, ctx.sourceOid, 'C', fixed.C!);
      }
      for (const color of COLORS) {
        const pips = fixed[color] ?? 0;
        if (pips > 0) {
          current = addManaToPool(current, ctx.controller, ctx.sourceOid, color, pips);
        }
      }
      return current;
    },
  } satisfies EffectExecution<'addActivatedMana'>,

  // 2. CR 702.165 Backup N
  backupTargetCreature: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'backupTargetCreature'>, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const targetOid = ctx.target.oid;
      if (!isOnBattlefield(ctx.trace.state, targetOid) || !isCreatureObject(ctx.trace.state, targetOid)) {
        return ctx.trace;
      }
      let current = placeCounters(ctx.trace, targetOid, 'plusOnePlusOne', effect.amount);
      if (targetOid === ctx.sourceOid) return current;

      const { addKeywords, addKeywordAbilities } =
        effect.grantedKeywords !== undefined
          ? splitGrantableKeywords(effect.grantedKeywords)
          : { addKeywords: [], addKeywordAbilities: [] };

      const addAbilities: Ability[] = [];
      if (effect.grantedCantBeBlockedByPowerMax !== undefined) {
        addAbilities.push({
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: {
            kind: 'cantBeBlockedByFilter',
            blocker: { maxPower: effect.grantedCantBeBlockedByPowerMax },
          },
        });
      }
      if (effect.grantedAbilityCount !== undefined && effect.grantedAbilityCount > 0) {
        const sourceObj = lookupObject(current.state.objects, ctx.sourceOid);
        if (sourceObj !== undefined) {
          const nonBackup = sourceObj.card.abilities.filter(
            (ab) => !(ab.kind === 'triggered' && ab.effects.some((e) => e.kind === 'backupTargetCreature')),
          );
          addAbilities.push(...nonBackup.slice(-effect.grantedAbilityCount));
        }
      }

      if (addKeywords.length > 0 || addKeywordAbilities.length > 0 || addAbilities.length > 0) {
        const state = current.state;
        const grant: AbilityChangeEffect = {
          id: continuousEffectId(state.nextId),
          timestamp: state.nextId,
          sourceOid: ctx.sourceOid,
          duration: 'endOfTurn',
          enabledWhile: null,
          kind: 'abilityChange',
          layer: '6',
          affects: onlyObject(targetOid),
          addKeywords,
          removeKeywords: [],
          addKeywordAbilities,
          removeKeywordAbilities: [],
          addAbilities,
          prohibitActivation: false,
          removeAll: false,
        };
        current = withState(current, {
          ...state,
          nextId: state.nextId + 1,
          continuous: [...state.continuous, grant],
        });
      }
      return current;
    },
  } satisfies EffectExecution<'backupTargetCreature'>,

  // 3. CR 702.33 Dual-kicker branch entry bonus (Volver cycle)
  kickedDualEntryBonus: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'kickedDualEntryBonus'>, ctx) => {
      if (!isOnBattlefield(ctx.trace.state, ctx.sourceOid)) return ctx.trace;
      const sourceObj = lookupObject(ctx.trace.state.objects, ctx.sourceOid);
      if (sourceObj === undefined) return ctx.trace;
      const branch = sourceObj.kickerBranch;
      const matched =
        branch === 'both' ||
        (effect.branch === 'first' &&
          (branch === 'first' || (branch === undefined && (sourceObj.kicked ?? 0) >= 1))) ||
        (effect.branch === 'second' && branch === 'second');
      if (!matched) return ctx.trace;

      let current = placeCounters(ctx.trace, ctx.sourceOid, 'plusOnePlusOne', effect.counters);
      const { addKeywords, addKeywordAbilities } =
        effect.keyword !== undefined
          ? splitGrantableKeywords([effect.keyword])
          : { addKeywords: [], addKeywordAbilities: [] };
      const addAbilities: Ability[] = [];
      if (effect.regeneratePayLife !== undefined) {
        addAbilities.push({
          kind: 'activated',
          cost: {
            mana: ZERO_MANA_COST,
            tapSelf: false,
            sacrificeSelf: false,
            payLife: effect.regeneratePayLife,
          },
          effects: [{ kind: 'regeneratePermanent', target: { kind: 'selfCreature' } }],
        });
      }
      if (effect.damageLifelink === true) {
        addKeywords.push('lifelink');
      }
      if (addKeywords.length > 0 || addKeywordAbilities.length > 0 || addAbilities.length > 0) {
        const state = current.state;
        const grant: AbilityChangeEffect = {
          id: continuousEffectId(state.nextId),
          timestamp: state.nextId,
          sourceOid: ctx.sourceOid,
          duration: 'whileSubjectRemains',
          enabledWhile: null,
          kind: 'abilityChange',
          layer: '6',
          affects: onlyObject(ctx.sourceOid),
          addKeywords,
          removeKeywords: [],
          addKeywordAbilities,
          removeKeywordAbilities: [],
          addAbilities,
          prohibitActivation: false,
          removeAll: false,
        };
        current = withState(current, {
          ...state,
          nextId: state.nextId + 1,
          continuous: [...state.continuous, grant],
        });
      }
      return current;
    },
  } satisfies EffectExecution<'kickedDualEntryBonus'>,
} as const;
