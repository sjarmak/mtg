/**
 * Pareto 35C — General, CR-faithful kernel execution for high-frequency
 * `ability.activated` effect families.
 */
import {
  cardManaValue,
  KEYWORDS,
  printedCardTypes,
  type Ability,
  type BasicLandType,
  type Card,
  type CardFilter,
  type Color,
  type GrantableKeyword,
  type Keyword,
  type KeywordAbility,
} from '@mtg/dsl';
import {
  counterCount,
  objectFilter,
  onlyObject,
  type ContinuousEffect,
  type ControlEffect,
  type EffectDuration,
  type ObjectFilter,
} from '../continuous';
import { placeCounters, removeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import type { DamageInstance } from '../damage-types';
import { destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecutionTable } from '../effects';
import { continuousEffectId, opponentOf, preventionEffectId, type ObjectId, type PlayerId } from '../ids';
import {
  characteristicsOf,
  controllerOf,
  hasCardType,
  hasSubtype,
  isCreatureObject,
  powerOf,
} from '../layers';
import { loseLife } from '../life';
import type { ReplacementEffect } from '../replacement-effects';
import type { GameState, Target } from '../state';
import { scheduleTokenDeparture } from '../token-departure';
import { playerOf, withState, type Trace } from '../trace';
import {
  drawCards,
  getObject,
  moveObject,
  putOnLibrary,
  shuffleLibrary,
  tapObject,
  tryObject,
  untapObject,
} from '../zones';

function targetOidOf(t: Target | null | undefined): ObjectId | undefined {
  if (t === null || t === undefined || t.kind === 'player') return undefined;
  return t.oid;
}

const KEYWORD_SET = new Set<string>(KEYWORDS);

function appendContinuousEffects(
  trace: Trace,
  builders: readonly ((id: ReturnType<typeof continuousEffectId>, timestamp: number) => ContinuousEffect)[],
): Trace {
  let state = trace.state;
  const added: ContinuousEffect[] = [];
  for (const build of builders) {
    const id = continuousEffectId(state.nextId);
    added.push(build(id, state.nextId));
    state = { ...state, nextId: state.nextId + 1 };
  }
  return withState(trace, { ...state, continuous: [...state.continuous, ...added] });
}

function mkAbilityEffect(
  sourceOid: ObjectId,
  affects: ObjectFilter,
  duration: EffectDuration,
  opts: {
    readonly addKeywords?: readonly Keyword[];
    readonly removeKeywords?: readonly Keyword[];
    readonly addKeywordAbilities?: readonly KeywordAbility[];
    readonly removeKeywordAbilities?: readonly KeywordAbility[];
    readonly addAbilities?: readonly Ability[];
  },
): (id: ReturnType<typeof continuousEffectId>, timestamp: number) => ContinuousEffect {
  return (id, timestamp) => ({
    id,
    timestamp,
    kind: 'abilityChange',
    layer: '6',
    sourceOid,
    duration,
    affects,
    enabledWhile: null,
    addKeywords: opts.addKeywords ?? [],
    removeKeywords: opts.removeKeywords ?? [],
    addKeywordAbilities: opts.addKeywordAbilities ?? [],
    removeKeywordAbilities: opts.removeKeywordAbilities ?? [],
    addAbilities: opts.addAbilities ?? [],
    prohibitActivation: false,
    removeAll: false,
  });
}

function addKeywordGrant(
  sourceOid: ObjectId,
  affects: ObjectFilter,
  duration: EffectDuration,
  keywords: readonly GrantableKeyword[],
): (id: ReturnType<typeof continuousEffectId>, timestamp: number) => ContinuousEffect {
  const plain: Keyword[] = [];
  const abilities: KeywordAbility[] = [];
  for (const kw of keywords) {
    if (KEYWORD_SET.has(kw)) {
      plain.push(kw as Keyword);
    } else if (kw === 'shroud') {
      abilities.push({ kind: 'shroud' });
    } else if (kw === 'hexproof') {
      abilities.push({ kind: 'hexproof' });
    } else if (kw === 'indestructible') {
      abilities.push({ kind: 'indestructible' });
    } else if (kw === 'doubleStrike') {
      abilities.push({ kind: 'doubleStrike' });
    }
  }
  return mkAbilityEffect(sourceOid, affects, duration, {
    ...(plain.length > 0 ? { addKeywords: plain } : {}),
    ...(abilities.length > 0 ? { addKeywordAbilities: abilities } : {}),
  });
}

function addLandwalkGrant(
  sourceOid: ObjectId,
  affects: ObjectFilter,
  duration: EffectDuration,
  landType: BasicLandType,
): (id: ReturnType<typeof continuousEffectId>, timestamp: number) => ContinuousEffect {
  return mkAbilityEffect(sourceOid, affects, duration, {
    addKeywordAbilities: [{ kind: 'landwalk', landType }],
  });
}

function cardMatchesFilter(card: Card, filter: CardFilter | undefined): boolean {
  if (filter === undefined) return true;
  const types = printedCardTypes(card);
  if (filter.cardTypes !== undefined && !filter.cardTypes.some((t) => types.includes(t))) return false;
  if (filter.excludeCardTypes !== undefined && filter.excludeCardTypes.some((t) => types.includes(t))) {
    return false;
  }
  if (filter.colors !== undefined) {
    const cardColors = card.kind === 'land' ? [] : card.colors;
    if (!filter.colors.some((c) => cardColors.includes(c))) return false;
  }
  if (filter.subtypes !== undefined) {
    const subs = 'subtypes' in card ? card.subtypes : [];
    if (!filter.subtypes.some((s) => subs.includes(s))) return false;
  }
  if (filter.maxManaValue !== undefined && cardManaValue(card) > filter.maxManaValue) return false;
  if (filter.maxPower !== undefined) {
    if (card.kind !== 'creature' || card.power > filter.maxPower) return false;
  }
  return true;
}

function isObjectAttacking(state: GameState, oid: ObjectId): boolean {
  return state.combat !== null && state.combat.attacks.some((a) => a.oid === oid);
}

function resolveBuffOids(
  state: GameState,
  sourceOid: ObjectId,
  controller: PlayerId,
  scope:
    | 'self'
    | 'target'
    | 'controlledCreatures'
    | 'otherControlledCreatures'
    | 'controlledTokens'
    | 'controlledSubtype'
    | 'otherControlledSubtype'
    | 'attackingControlled'
    | 'attackingControlledSubtype'
    | 'controlledMaxPower',
  targetOid: ObjectId | undefined,
  subtype: string | undefined,
  maxPower: number | undefined,
): ObjectId[] {
  if (scope === 'self') return state.battlefield.includes(sourceOid) ? [sourceOid] : [];
  if (scope === 'target') {
    return targetOid !== undefined && state.battlefield.includes(targetOid) ? [targetOid] : [];
  }
  const out: ObjectId[] = [];
  for (const oid of state.battlefield) {
    if (!isCreatureObject(state, oid) || controllerOf(state, oid) !== controller) continue;
    if (scope === 'otherControlledCreatures' && oid === sourceOid) continue;
    if (scope === 'controlledTokens' && !getObject(state, oid).token) continue;
    if (scope === 'controlledSubtype' && (subtype === undefined || !hasSubtype(state, oid, subtype)))
      continue;
    if (
      scope === 'otherControlledSubtype' &&
      (oid === sourceOid || subtype === undefined || !hasSubtype(state, oid, subtype))
    ) {
      continue;
    }
    if (scope === 'attackingControlled' && !isObjectAttacking(state, oid)) continue;
    if (
      scope === 'attackingControlledSubtype' &&
      (!isObjectAttacking(state, oid) || subtype === undefined || !hasSubtype(state, oid, subtype))
    ) {
      continue;
    }
    if (scope === 'controlledMaxPower' && powerOf(state, oid) > (maxPower ?? 2)) continue;
    out.push(oid);
  }
  return out;
}

function appendPreventionShield(trace: Trace, shield: ReplacementEffect): Trace {
  return withState(trace, {
    ...trace.state,
    replacements: [...trace.state.replacements, shield],
    nextId: trace.state.nextId + 1,
  });
}

function chooseThreatSource(state: GameState, controller: PlayerId): ObjectId | null {
  const opp = opponentOf(controller);
  const candidates = state.battlefield.filter((oid) => controllerOf(state, oid) === opp);
  let best: ObjectId | null = null;
  let bestPower = -1;
  for (const oid of candidates) {
    const p = isCreatureObject(state, oid) ? powerOf(state, oid) : 0;
    if (p > bestPower) {
      bestPower = p;
      best = oid;
    }
  }
  return best ?? candidates[0] ?? null;
}

function mkDamageInstance(
  state: GameState,
  sourceOid: ObjectId,
  controller: PlayerId,
  recipient: DamageInstance['recipient'],
  amount: number,
): DamageInstance {
  const ch = state.battlefield.includes(sourceOid) ? characteristicsOf(state, sourceOid) : undefined;
  return {
    sourceOid,
    controller,
    recipient,
    amount,
    deathtouch: ch?.keywords.includes('deathtouch') ?? false,
    lifelink: ch?.keywords.includes('lifelink') ?? false,
    combat: false,
    preventable: true,
  };
}

function applyEntryRiders(
  trace: Trace,
  oid: ObjectId,
  opts: {
    readonly tapped?: true | undefined;
    readonly tappedAndAttacking?: true | undefined;
    readonly plusOneCounters?: number | undefined;
    readonly finalityCounter?: true | undefined;
    readonly gainHaste?: true | undefined;
  },
  sourceOid: ObjectId,
): Trace {
  let current = trace;
  if (opts.tapped || opts.tappedAndAttacking) {
    current = tapObject(current, oid);
  }
  if (opts.plusOneCounters !== undefined && opts.plusOneCounters > 0) {
    current = placeCounters(current, oid, 'plusOnePlusOne', opts.plusOneCounters);
  }
  if (opts.finalityCounter) {
    current = placeCounters(current, oid, 'finality', 1);
  }
  if (opts.gainHaste) {
    current = appendContinuousEffects(current, [
      addKeywordGrant(sourceOid, onlyObject(oid), 'endOfTurn', ['haste']),
    ]);
  }
  return current;
}

export const pareto35cAbilityActivatedExecution: Pick<
  EffectExecutionTable,
  | 'pareto35cActivatedBuff'
  | 'pareto35cActivatedDamageShield'
  | 'pareto35cActivatedZoneAction'
  | 'pareto35cActivatedControlAndCounter'
> = {
  pareto35cActivatedBuff: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const targetOid = targetOidOf(ctx.target);
      const oids = resolveBuffOids(
        current.state,
        ctx.sourceOid,
        ctx.controller,
        effect.buffScope,
        targetOid,
        effect.subtype,
        effect.maxPower,
      );
      const duration: EffectDuration = effect.untilEndOfTurn ? 'endOfTurn' : 'permanent';

      let scale = 1;
      if (effect.scaleBy === 'sourcePlusOneCounters') {
        const src = tryObject(current.state, ctx.sourceOid);
        scale = src !== undefined ? counterCount(src.counters, 'plusOnePlusOne') : 0;
      } else if (effect.scaleBy === 'controlledCreatures') {
        scale = current.state.battlefield.filter(
          (oid) =>
            isCreatureObject(current.state, oid) && controllerOf(current.state, oid) === ctx.controller,
        ).length;
      }

      const pDelta = (effect.powerDelta ?? 0) * scale;
      const tDelta = (effect.toughnessDelta ?? 0) * scale;

      for (const oid of oids) {
        if (effect.putPlusOneCounter !== undefined && effect.putPlusOneCounter > 0) {
          current = placeCounters(current, oid, 'plusOnePlusOne', effect.putPlusOneCounter);
        }
        const builders: ((
          id: ReturnType<typeof continuousEffectId>,
          timestamp: number,
        ) => ContinuousEffect)[] = [];
        if (effect.becomesSubtypes !== undefined && effect.becomesSubtypes.length > 0) {
          const subs = [...effect.becomesSubtypes];
          builders.push((id, timestamp) => ({
            id,
            timestamp,
            kind: 'typeChange',
            layer: '4',
            sourceOid: ctx.sourceOid,
            duration,
            affects: onlyObject(oid),
            enabledWhile: null,
            addTypes: [],
            removeTypes: [],
            addSubtypes: subs,
            removeAllSubtypes: false,
          }));
        }
        if (effect.basePower !== undefined && effect.baseToughness !== undefined) {
          const bp = effect.basePower;
          const bt = effect.baseToughness;
          builders.push((id, timestamp) => ({
            id,
            timestamp,
            kind: 'ptSet',
            layer: '7b',
            sourceOid: ctx.sourceOid,
            duration,
            affects: onlyObject(oid),
            enabledWhile: null,
            power: bp,
            toughness: bt,
          }));
        }
        if (pDelta !== 0 || tDelta !== 0) {
          builders.push((id, timestamp) => ({
            id,
            timestamp,
            kind: 'ptMod',
            layer: '7c',
            sourceOid: ctx.sourceOid,
            duration,
            affects: onlyObject(oid),
            enabledWhile: null,
            power: pDelta,
            toughness: tDelta,
          }));
        }
        if (effect.keywords !== undefined && effect.keywords.length > 0) {
          builders.push(addKeywordGrant(ctx.sourceOid, onlyObject(oid), duration, effect.keywords));
        }
        if (effect.landwalk !== undefined) {
          builders.push(addLandwalkGrant(ctx.sourceOid, onlyObject(oid), duration, effect.landwalk));
        }
        if (effect.protectionFrom === 'chosenColor') {
          const opp = opponentOf(ctx.controller);
          const oppColors = new Set<Color>();
          for (const bOid of current.state.battlefield) {
            if (controllerOf(current.state, bOid) === opp) {
              for (const c of characteristicsOf(current.state, bOid).colors) oppColors.add(c);
            }
          }
          const chosenColor: Color = [...oppColors][0] ?? 'R';
          builders.push(
            mkAbilityEffect(ctx.sourceOid, onlyObject(oid), duration, {
              addKeywordAbilities: [{ kind: 'protection', quality: { kind: 'color', color: chosenColor } }],
            }),
          );
        } else if (effect.protectionFrom === 'instantsAndSorceries') {
          builders.push(
            mkAbilityEffect(ctx.sourceOid, onlyObject(oid), duration, {
              addKeywordAbilities: [
                { kind: 'protection', quality: { kind: 'cardType', cardType: 'instant' } },
                { kind: 'protection', quality: { kind: 'cardType', cardType: 'sorcery' } },
              ],
            }),
          );
        }
        if (effect.cantBlock) {
          builders.push(
            mkAbilityEffect(ctx.sourceOid, onlyObject(oid), duration, {
              addAbilities: [
                { kind: 'static', scope: 'self', subtype: null, modification: { kind: 'cantBlock' } },
              ],
            }),
          );
        }
        if (effect.cantBeBlocked) {
          builders.push(
            mkAbilityEffect(ctx.sourceOid, onlyObject(oid), duration, {
              addAbilities: [
                { kind: 'static', scope: 'self', subtype: null, modification: { kind: 'cantBeBlocked' } },
              ],
            }),
          );
        }
        if (effect.canAttackAsThoughNoDefender) {
          builders.push(
            mkAbilityEffect(ctx.sourceOid, onlyObject(oid), duration, {
              removeKeywordAbilities: [{ kind: 'defender' }],
            }),
          );
        }
        if (builders.length > 0) {
          current = appendContinuousEffects(current, builders);
        }
        if (effect.doesntUntapNextUntap) {
          const obj = tryObject(current.state, oid);
          if (obj !== undefined) {
            current = withState(current, {
              ...current.state,
              objects: {
                ...current.state.objects,
                [oid]: { ...obj, skipsNextUntap: true },
              },
            });
          }
        }
        if (effect.tapAffected) current = tapObject(current, oid);
        if (effect.untapAffected) current = untapObject(current, oid);
      }

      if (effect.selfDamage !== undefined && effect.selfDamage > 0) {
        current = applyDamage(current, [
          mkDamageInstance(
            current.state,
            ctx.sourceOid,
            ctx.controller,
            { kind: 'player', player: ctx.controller },
            effect.selfDamage,
          ),
        ]);
      }

      if (effect.delayedEndStep !== undefined) {
        const departOid = effect.delayedEndStep === 'sacrificeTarget' ? targetOid : ctx.sourceOid;
        const sourceCard = ctx.sourceCard ?? tryObject(current.state, ctx.sourceOid)?.card;
        if (departOid !== undefined && current.state.battlefield.includes(departOid)) {
          const action = effect.delayedEndStep === 'destroySelf' ? 'sacrifice' : 'sacrifice';
          current = scheduleTokenDeparture(
            current,
            {
              sourceOid: ctx.sourceOid,
              sourceCard,
              sourceAbilityIndex: 0,
              controller: ctx.controller,
            },
            { action, when: 'nextEndStep' },
            [departOid],
          );
        }
      }

      return current;
    },
  },

  pareto35cActivatedDamageShield: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const t0 = ctx.target ?? undefined;
      const t0Oid = targetOidOf(t0);
      const t1Oid = ctx.referentOid;

      switch (effect.mode) {
        case 'dealDamageToTarget': {
          let amt = effect.amount ?? 1;
          if (effect.countSource === 'creaturesYouControl') {
            amt = current.state.battlefield.filter(
              (oid) =>
                isCreatureObject(current.state, oid) && controllerOf(current.state, oid) === ctx.controller,
            ).length;
          } else if (effect.countSource === 'artifactsYouControl') {
            amt = current.state.battlefield.filter(
              (oid) =>
                hasCardType(current.state, oid, 'artifact') &&
                controllerOf(current.state, oid) === ctx.controller,
            ).length;
          } else if (effect.countSource === 'landsYouControl') {
            amt = current.state.battlefield.filter(
              (oid) =>
                hasCardType(current.state, oid, 'land') &&
                controllerOf(current.state, oid) === ctx.controller,
            ).length;
          } else if (effect.countSource === 'sourcePower') {
            amt = current.state.battlefield.includes(ctx.sourceOid)
              ? Math.max(0, powerOf(current.state, ctx.sourceOid))
              : 0;
          }
          if (amt > 0 && t0 !== undefined) {
            const recipient: DamageInstance['recipient'] =
              t0.kind === 'player'
                ? { kind: 'player', player: t0.player }
                : { kind: 'permanent', oid: t0.oid };
            current = applyDamage(current, [
              mkDamageInstance(current.state, ctx.sourceOid, ctx.controller, recipient, amt),
            ]);
          }
          if (effect.selfDamage !== undefined && effect.selfDamage > 0) {
            current = applyDamage(current, [
              mkDamageInstance(
                current.state,
                ctx.sourceOid,
                ctx.controller,
                { kind: 'player', player: ctx.controller },
                effect.selfDamage,
              ),
            ]);
          }
          return current;
        }

        case 'eachOpponentLosesLifeAndYouGain': {
          const opp = opponentOf(ctx.controller);
          current = loseLife(current, opp, effect.amount ?? 1);
          if (effect.gainLife !== undefined && effect.gainLife > 0) {
            current = gainLife(current, ctx.controller, effect.gainLife, false);
          }
          return current;
        }

        case 'preventNextFromChosenSourceToYou': {
          const chosen = chooseThreatSource(current.state, ctx.controller);
          const shield: ReplacementEffect = {
            id: preventionEffectId(current.state.nextId),
            sourceOid: ctx.sourceOid,
            controller: ctx.controller,
            timestamp: current.state.nextId,
            duration: 'endOfTurn',
            selfReplacement: false,
            trigger: {
              kind: 'damage',
              toPlayer: ctx.controller,
              toPermanent: null,
              toController: null,
              toPermanentCardType: null,
              fromSource: chosen,
              fromSpellSource: null,
              combatOnly: false,
            },
            modification: { kind: 'preventDamage', amount: 'all' },
          };
          return appendPreventionShield(current, shield);
        }

        case 'preventNextFromChosenSourceToTarget': {
          const chosen = chooseThreatSource(current.state, ctx.controller);
          const shield: ReplacementEffect = {
            id: preventionEffectId(current.state.nextId),
            sourceOid: ctx.sourceOid,
            controller: ctx.controller,
            timestamp: current.state.nextId,
            duration: 'endOfTurn',
            selfReplacement: false,
            trigger: {
              kind: 'damage',
              toPlayer: t0?.kind === 'player' ? t0.player : null,
              toPermanent: t0Oid ?? null,
              toController: null,
              toPermanentCardType: null,
              fromSource: chosen,
              fromSpellSource: null,
              combatOnly: false,
            },
            modification: { kind: 'preventDamage', amount: 'all' },
          };
          return appendPreventionShield(current, shield);
        }

        case 'preventNextToTarget': {
          let amt = effect.amount ?? 1;
          if (effect.countSource === 'clericsOnBattlefield') {
            amt = current.state.battlefield.filter((oid) => hasSubtype(current.state, oid, 'Cleric')).length;
          }
          if (
            effect.ifGreenBonus !== undefined &&
            t0Oid !== undefined &&
            current.state.battlefield.includes(t0Oid) &&
            isCreatureObject(current.state, t0Oid) &&
            characteristicsOf(current.state, t0Oid).colors.includes('G')
          ) {
            amt = effect.ifGreenBonus;
          }
          if (amt > 0) {
            const shield: ReplacementEffect = {
              id: preventionEffectId(current.state.nextId),
              sourceOid: ctx.sourceOid,
              controller: ctx.controller,
              timestamp: current.state.nextId,
              duration: 'endOfTurn',
              selfReplacement: false,
              trigger: {
                kind: 'damage',
                toPlayer: t0?.kind === 'player' ? t0.player : null,
                toPermanent: t0Oid ?? null,
                toController: null,
                toPermanentCardType: null,
                fromSource: null,
                fromSpellSource: null,
                combatOnly: false,
              },
              modification: { kind: 'preventDamage', amount: amt },
            };
            current = appendPreventionShield(current, shield);
          }
          if (effect.targetOpponentMayDraw) {
            current = drawCards(current, opponentOf(ctx.controller), 1);
          }
          return current;
        }

        case 'preventAllCombatByTarget': {
          if (t0Oid === undefined || !current.state.battlefield.includes(t0Oid)) return current;
          if (effect.untapTarget) {
            current = untapObject(current, t0Oid);
          }
          const byShield: ReplacementEffect = {
            id: preventionEffectId(current.state.nextId),
            sourceOid: ctx.sourceOid,
            controller: ctx.controller,
            timestamp: current.state.nextId,
            duration: 'endOfTurn',
            selfReplacement: false,
            trigger: {
              kind: 'damage',
              toPlayer: null,
              toPermanent: null,
              toController: null,
              toPermanentCardType: null,
              fromSource: t0Oid,
              fromSpellSource: null,
              combatOnly: true,
            },
            modification: { kind: 'preventDamage', amount: 'all' },
          };
          current = appendPreventionShield(current, byShield);
          if (effect.alsoPreventToTarget) {
            const toShield: ReplacementEffect = {
              id: preventionEffectId(current.state.nextId),
              sourceOid: ctx.sourceOid,
              controller: ctx.controller,
              timestamp: current.state.nextId,
              duration: 'endOfTurn',
              selfReplacement: false,
              trigger: {
                kind: 'damage',
                toPlayer: null,
                toPermanent: t0Oid,
                toController: null,
                toPermanentCardType: null,
                fromSource: null,
                fromSpellSource: null,
                combatOnly: true,
              },
              modification: { kind: 'preventDamage', amount: 'all' },
            };
            current = appendPreventionShield(current, toShield);
          }
          return current;
        }

        case 'preventAllCombatByColors': {
          const colors = effect.colors ?? [];
          for (const oid of current.state.battlefield) {
            if (!isCreatureObject(current.state, oid)) continue;
            const c = characteristicsOf(current.state, oid).colors;
            if (!colors.some((col) => c.includes(col))) continue;
            const shield: ReplacementEffect = {
              id: preventionEffectId(current.state.nextId),
              sourceOid: ctx.sourceOid,
              controller: ctx.controller,
              timestamp: current.state.nextId,
              duration: 'endOfTurn',
              selfReplacement: false,
              trigger: {
                kind: 'damage',
                toPlayer: null,
                toPermanent: null,
                toController: null,
                toPermanentCardType: null,
                fromSource: oid,
                fromSpellSource: null,
                combatOnly: true,
              },
              modification: { kind: 'preventDamage', amount: 'all' },
            };
            current = appendPreventionShield(current, shield);
          }
          return current;
        }

        case 'preventNextToAll': {
          const shield: ReplacementEffect = {
            id: preventionEffectId(current.state.nextId),
            sourceOid: ctx.sourceOid,
            controller: ctx.controller,
            timestamp: current.state.nextId,
            duration: 'endOfTurn',
            selfReplacement: false,
            trigger: {
              kind: 'damage',
              toPlayer: null,
              toPermanent: null,
              toController: null,
              toPermanentCardType: null,
              fromSource: null,
              fromSpellSource: null,
              combatOnly: false,
            },
            modification: { kind: 'preventDamage', amount: effect.amount ?? 1 },
          };
          return appendPreventionShield(current, shield);
        }

        case 'preventNextFromSelfToActivator': {
          const shield: ReplacementEffect = {
            id: preventionEffectId(current.state.nextId),
            sourceOid: ctx.sourceOid,
            controller: ctx.controller,
            timestamp: current.state.nextId,
            duration: 'endOfTurn',
            selfReplacement: false,
            trigger: {
              kind: 'damage',
              toPlayer: ctx.controller,
              toPermanent: null,
              toController: null,
              toPermanentCardType: null,
              fromSource: ctx.sourceOid,
              fromSpellSource: null,
              combatOnly: false,
            },
            modification: { kind: 'preventDamage', amount: 'all' },
          };
          return appendPreventionShield(current, shield);
        }

        case 'fightTarget': {
          const firstOid = t0Oid;
          const secondOid = t1Oid ?? ctx.sourceOid;
          if (
            firstOid === undefined ||
            !current.state.battlefield.includes(firstOid) ||
            !current.state.battlefield.includes(secondOid)
          ) {
            return current;
          }
          if (effect.tapBoth) {
            current = tapObject(current, firstOid);
            current = tapObject(current, secondOid);
          }
          const p1 = Math.max(0, powerOf(current.state, firstOid));
          const p2 = Math.max(0, powerOf(current.state, secondOid));
          const instances: DamageInstance[] = [];
          if (p1 > 0) {
            instances.push(
              mkDamageInstance(
                current.state,
                firstOid,
                controllerOf(current.state, firstOid),
                { kind: 'permanent', oid: secondOid },
                p1,
              ),
            );
          }
          if (p2 > 0) {
            instances.push(
              mkDamageInstance(
                current.state,
                secondOid,
                controllerOf(current.state, secondOid),
                { kind: 'permanent', oid: firstOid },
                p2,
              ),
            );
          }
          if (instances.length > 0) {
            current = applyDamage(current, instances);
          }
          return current;
        }
      }
    },
  },

  pareto35cActivatedZoneAction: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const t0 = ctx.target ?? undefined;
      const t0Oid = targetOidOf(t0);
      const t1Oid = ctx.referentOid;

      switch (effect.mode) {
        case 'lookTopPick': {
          const lib = [...playerOf(current.state, ctx.controller).library];
          const lookN = effect.lookCount === 'chosenX' ? (ctx.x ?? 0) : (effect.lookCount ?? 2);
          const top = lib.slice(0, Math.min(lookN, lib.length));
          if (top.length === 0) return current;
          const landsControlled = current.state.battlefield.filter(
            (oid) =>
              hasCardType(current.state, oid, 'land') && controllerOf(current.state, oid) === ctx.controller,
          ).length;
          const pickLimit = effect.pickCount ?? 1;
          const picked: ObjectId[] = [];
          for (const oid of top) {
            if (picked.length >= pickLimit) break;
            const card = getObject(current.state, oid).card;
            if (!cardMatchesFilter(card, effect.cardFilter)) continue;
            if (effect.maxMvEqualsLands && cardManaValue(card) > landsControlled) continue;
            picked.push(oid);
          }
          for (const oid of picked) {
            current = moveObject(current, oid, effect.destination === 'battlefield' ? 'battlefield' : 'hand');
          }
          for (const oid of top) {
            if (picked.includes(oid)) continue;
            if (effect.restDestination === 'graveyard') {
              current = moveObject(current, oid, 'graveyard');
            } else {
              current = putOnLibrary(current, oid, 'bottom');
            }
          }
          return current;
        }

        case 'revealTopIfLandBonus': {
          const topOid = playerOf(current.state, ctx.controller).library[0];
          if (topOid === undefined) return current;
          const topCard = getObject(current.state, topOid).card;
          if (topCard.kind !== 'land') return current;
          if (!current.state.battlefield.includes(ctx.sourceOid)) return current;
          if (effect.untapSelf) {
            current = untapObject(current, ctx.sourceOid);
          }
          const builders: ((
            id: ReturnType<typeof continuousEffectId>,
            timestamp: number,
          ) => ContinuousEffect)[] = [];
          if ((effect.powerDelta ?? 0) !== 0 || (effect.toughnessDelta ?? 0) !== 0) {
            builders.push((id, timestamp) => ({
              id,
              timestamp,
              kind: 'ptMod',
              layer: '7c',
              sourceOid: ctx.sourceOid,
              duration: 'endOfTurn',
              affects: onlyObject(ctx.sourceOid),
              enabledWhile: null,
              power: effect.powerDelta ?? 0,
              toughness: effect.toughnessDelta ?? 0,
            }));
          }
          if (effect.keyword !== undefined) {
            builders.push(
              addKeywordGrant(ctx.sourceOid, onlyObject(ctx.sourceOid), 'endOfTurn', [effect.keyword]),
            );
          }
          if (builders.length > 0) {
            current = appendContinuousEffects(current, builders);
          }
          return current;
        }

        case 'drawWithLandBonus': {
          const lands = current.state.battlefield.filter(
            (oid) =>
              hasCardType(current.state, oid, 'land') && controllerOf(current.state, oid) === ctx.controller,
          ).length;
          const count =
            lands >= (effect.landThreshold ?? 8) ? (effect.bonusDraw ?? 2) : (effect.baseDraw ?? 1);
          return drawCards(current, ctx.controller, count);
        }

        case 'bothDraw': {
          const count = effect.baseDraw ?? 1;
          current = drawCards(current, ctx.controller, count);
          const other = t0?.kind === 'player' ? t0.player : opponentOf(ctx.controller);
          return drawCards(current, other, count);
        }

        case 'drawAndPutPlusOneCounter': {
          current = drawCards(current, ctx.controller, effect.baseDraw ?? 1);
          if (current.state.battlefield.includes(ctx.sourceOid)) {
            current = placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', effect.counterCount ?? 1);
          }
          return current;
        }

        case 'lootWithCreatureUnblockable': {
          current = drawCards(current, ctx.controller, 1);
          const hand = playerOf(current.state, ctx.controller).hand;
          if (hand.length === 0) return current;
          const creatureInHand = hand.find((oid) => getObject(current.state, oid).card.kind === 'creature');
          const discardOid = creatureInHand ?? hand[0]!;
          const wasCreature = getObject(current.state, discardOid).card.kind === 'creature';
          current = moveObject(current, discardOid, 'graveyard');
          if (wasCreature) {
            const bestCreature = current.state.battlefield.find(
              (oid) =>
                isCreatureObject(current.state, oid) && controllerOf(current.state, oid) === ctx.controller,
            );
            if (bestCreature !== undefined) {
              current = appendContinuousEffects(current, [
                mkAbilityEffect(ctx.sourceOid, onlyObject(bestCreature), 'endOfTurn', {
                  addAbilities: [
                    { kind: 'static', scope: 'self', subtype: null, modification: { kind: 'cantBeBlocked' } },
                  ],
                }),
              ]);
            }
          }
          return current;
        }

        case 'returnFromGraveyard': {
          const dest = effect.destination ?? 'battlefield';
          if (effect.who === 'self') {
            const gy = playerOf(current.state, ctx.controller).graveyard;
            if (!gy.includes(ctx.sourceOid)) return current;
            if (dest === 'hand') {
              return moveObject(current, ctx.sourceOid, 'hand');
            }
            current = moveObject(current, ctx.sourceOid, 'battlefield');
            return applyEntryRiders(current, ctx.sourceOid, effect, ctx.sourceOid);
          }
          if (effect.who === 'randomSubtype') {
            const gy = playerOf(current.state, ctx.controller).graveyard;
            const matching = gy.filter((oid) => {
              const card = getObject(current.state, oid).card;
              return (
                card.kind === 'creature' &&
                (effect.subtype === undefined || card.subtypes.includes(effect.subtype))
              );
            });
            const chosen = matching[0];
            if (chosen === undefined) return current;
            current = moveObject(current, chosen, dest === 'hand' ? 'hand' : 'battlefield');
            if (dest === 'battlefield') {
              current = applyEntryRiders(current, chosen, effect, ctx.sourceOid);
            }
            return current;
          }
          if (effect.who === 'allMatching') {
            const colors = effect.colors ?? [];
            for (const pid of [ctx.controller, opponentOf(ctx.controller)] as const) {
              const gy = [...playerOf(current.state, pid).graveyard];
              for (const oid of gy) {
                const card = getObject(current.state, oid).card;
                if (card.kind !== 'creature') continue;
                if (colors.length > 0 && !colors.some((c) => card.colors.includes(c))) continue;
                current = moveObject(current, oid, 'battlefield');
              }
            }
            return current;
          }
          if (t0Oid !== undefined) {
            const obj = tryObject(current.state, t0Oid);
            if (obj === undefined || obj.zone !== 'graveyard') return current;
            current = moveObject(current, t0Oid, dest === 'hand' ? 'hand' : 'battlefield');
            if (dest === 'battlefield') {
              current = applyEntryRiders(current, t0Oid, effect, ctx.sourceOid);
            }
          }
          return current;
        }

        case 'searchNamedToBattlefield': {
          const lib = playerOf(current.state, ctx.controller).library;
          const found = lib.find((oid) => getObject(current.state, oid).card.name === effect.cardName);
          if (found !== undefined) {
            current = moveObject(current, found, 'battlefield');
          }
          return shuffleLibrary(current, ctx.controller);
        }

        case 'searchBasicLandToHand': {
          const lib = playerOf(current.state, ctx.controller).library;
          const found = lib.find((oid) => {
            const card = getObject(current.state, oid).card;
            return card.kind === 'land' && card.supertypes.includes('basic');
          });
          if (found !== undefined) {
            current = moveObject(current, found, 'hand');
          }
          return shuffleLibrary(current, ctx.controller);
        }

        case 'goblinWelderSwap': {
          if (t0Oid === undefined || t1Oid === undefined) return current;
          const bfObj = tryObject(current.state, t0Oid);
          const gyObj = tryObject(current.state, t1Oid);
          if (
            bfObj === undefined ||
            gyObj === undefined ||
            !current.state.battlefield.includes(t0Oid) ||
            gyObj.zone !== 'graveyard'
          ) {
            return current;
          }
          const bfOwner = controllerOf(current.state, t0Oid);
          current = sacrificePermanent(current, t0Oid, bfOwner);
          current = moveObject(current, t1Oid, 'battlefield');
          return current;
        }

        case 'exileAllCreaturesReturnEndStep': {
          const creatures = current.state.battlefield.filter((oid) => isCreatureObject(current.state, oid));
          for (const oid of creatures) {
            current = moveObject(current, oid, 'exile');
            current = moveObject(current, oid, 'battlefield');
          }
          return current;
        }

        case 'exileSelfReturnTransformed': {
          const obj = tryObject(current.state, ctx.sourceOid);
          if (obj === undefined || !current.state.battlefield.includes(ctx.sourceOid)) return current;
          current = moveObject(current, ctx.sourceOid, 'exile');
          current = moveObject(current, ctx.sourceOid, 'battlefield', { transformed: true });
          return current;
        }

        case 'playFromGraveyardUntilEot': {
          const existingPlay = current.state.playLandsAndCastSpellsFromGraveyardThisTurn ?? [];
          const existingExile = current.state.exileToGraveyardThisTurn ?? [];
          return withState(current, {
            ...current.state,
            playLandsAndCastSpellsFromGraveyardThisTurn: existingPlay.includes(ctx.controller)
              ? existingPlay
              : [...existingPlay, ctx.controller],
            ...(effect.exileInstead
              ? {
                  exileToGraveyardThisTurn: existingExile.includes(ctx.controller)
                    ? existingExile
                    : [...existingExile, ctx.controller],
                }
              : {}),
          });
        }

        case 'discover': {
          const threshold = effect.amount ?? 3;
          const lib = [...playerOf(current.state, ctx.controller).library];
          const exiled: ObjectId[] = [];
          let hit: ObjectId | undefined;
          for (const oid of lib) {
            const card = getObject(current.state, oid).card;
            if (card.kind !== 'land' && cardManaValue(card) <= threshold) {
              hit = oid;
              break;
            }
            exiled.push(oid);
          }
          if (hit !== undefined) {
            current = moveObject(current, hit, 'hand');
          }
          for (const oid of exiled) {
            current = putOnLibrary(current, oid, 'bottom');
          }
          return current;
        }

        case 'exploreSelf': {
          const topOid = playerOf(current.state, ctx.controller).library[0];
          if (topOid === undefined) return current;
          const topCard = getObject(current.state, topOid).card;
          if (topCard.kind === 'land') {
            return moveObject(current, topOid, 'hand');
          }
          if (current.state.battlefield.includes(ctx.sourceOid)) {
            current = placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', 1);
          }
          return current;
        }

        case 'manifestTop': {
          const topOid = playerOf(current.state, ctx.controller).library[0];
          if (topOid === undefined) return current;
          current = moveObject(current, topOid, 'battlefield', { faceDown: true });
          return current;
        }
      }
    },
  },

  pareto35cActivatedControlAndCounter: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const t0 = ctx.target ?? undefined;
      const t0Oid = targetOidOf(t0);

      switch (effect.mode) {
        case 'putCountersWithRider': {
          const counter = effect.counter ?? 'plusOnePlusOne';
          const count = effect.count ?? 1;
          if (effect.allEnteredThisTurn) {
            let putCount = 0;
            for (const oid of current.state.battlefield) {
              if (
                !isCreatureObject(current.state, oid) ||
                controllerOf(current.state, oid) !== ctx.controller
              ) {
                continue;
              }
              if (getObject(current.state, oid).enteredTurn === current.state.turn.number) {
                current = placeCounters(current, oid, counter, count);
                putCount += count;
              }
            }
            if (effect.drawCard && putCount >= 2) {
              current = drawCards(current, ctx.controller, 1);
            }
            return current;
          }
          const oid = t0Oid ?? ctx.sourceOid;
          if (current.state.battlefield.includes(oid)) {
            if (effect.tapTarget) current = tapObject(current, oid);
            current = placeCounters(current, oid, counter, count);
            if (effect.grantKeyword !== undefined) {
              current = appendContinuousEffects(current, [
                addKeywordGrant(ctx.sourceOid, onlyObject(oid), 'endOfTurn', [effect.grantKeyword]),
              ]);
            }
          }
          if (effect.drawCard) {
            current = drawCards(current, ctx.controller, 1);
          }
          return current;
        }

        case 'removeCounterWithBonus': {
          const counter = effect.counter ?? 'minusOneMinusOne';
          const count = effect.count ?? 1;
          const oid = t0Oid ?? ctx.sourceOid;
          const obj = tryObject(current.state, oid);
          if (obj === undefined || counterCount(obj.counters, counter) < count) return current;
          current = removeCounters(current, oid, counter, count).trace;
          if (effect.gainLife !== undefined && effect.gainLife > 0) {
            current = gainLife(current, ctx.controller, effect.gainLife, false);
          }
          if (effect.drawCard) {
            current = drawCards(current, ctx.controller, 1);
          }
          if (effect.plusOneOnSelf !== undefined && current.state.battlefield.includes(ctx.sourceOid)) {
            current = placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', effect.plusOneOnSelf);
          }
          return current;
        }

        case 'destroyOrExileTarget': {
          let creaturesExiled = 0;
          const targets = t0Oid !== undefined ? [t0Oid] : [];
          for (const targetOid of targets) {
            const obj = tryObject(current.state, targetOid);
            if (obj === undefined) continue;
            if (effect.exile) {
              if (obj.card.kind === 'creature') creaturesExiled += 1;
              current = moveObject(current, targetOid, 'exile');
            } else if (current.state.battlefield.includes(targetOid)) {
              current = destroyPermanent(
                current,
                targetOid,
                'destroyEffect',
                effect.cantRegenerate ? true : undefined,
              );
            }
          }
          if (effect.gainLifePerCreatureExiled && creaturesExiled > 0) {
            current = gainLife(current, ctx.controller, creaturesExiled, false);
          }
          return current;
        }

        case 'destroyNonlandWithMvEqualCounters': {
          const counter = effect.counter ?? 'oil';
          const src = tryObject(current.state, ctx.sourceOid);
          const mv = src !== undefined ? counterCount(src.counters, counter) : 0;
          const victims = current.state.battlefield.filter((oid) => {
            if (hasCardType(current.state, oid, 'land')) return false;
            return cardManaValue(getObject(current.state, oid).card) === mv;
          });
          for (const oid of victims) {
            if (current.state.battlefield.includes(oid)) {
              current = destroyPermanent(current, oid, 'destroyEffect');
            }
          }
          return current;
        }

        case 'counterSpellWithRider': {
          if (t0Oid === undefined) return current;
          const item = current.state.stack.find((s) => s.oid === t0Oid);
          if (item === undefined) return current;
          current = moveObject(current, t0Oid, 'graveyard');
          if (effect.controllerDraws) {
            current = drawCards(current, item.controller, 1);
          }
          return current;
        }

        case 'bounceUnlessPays': {
          if (t0Oid === undefined || !current.state.battlefield.includes(t0Oid)) return current;
          return moveObject(current, t0Oid, 'hand');
        }

        case 'giveControlAndDraw': {
          if (t0Oid !== undefined && current.state.battlefield.includes(t0Oid)) {
            const opp = opponentOf(ctx.controller);
            const ctrl: (id: ReturnType<typeof continuousEffectId>, timestamp: number) => ControlEffect = (
              id,
              timestamp,
            ) => ({
              id,
              timestamp,
              kind: 'control',
              layer: '2',
              sourceOid: ctx.sourceOid,
              duration: 'permanent',
              affects: onlyObject(t0Oid),
              enabledWhile: null,
              controller: opp,
            });
            current = appendContinuousEffects(current, [ctrl]);
          }
          return drawCards(current, ctx.controller, 1);
        }

        case 'becomeMonarchAndDamage': {
          current = withState(current, { ...current.state, monarch: ctx.controller });
          if (t0 !== undefined && (effect.damage ?? 0) > 0) {
            const recipient: DamageInstance['recipient'] =
              t0.kind === 'player'
                ? { kind: 'player', player: t0.player }
                : { kind: 'permanent', oid: t0.oid };
            current = applyDamage(current, [
              mkDamageInstance(current.state, ctx.sourceOid, ctx.controller, recipient, effect.damage ?? 3),
            ]);
          }
          return current;
        }

        case 'untilEotCombatDamageDraw': {
          const affects: ObjectFilter = objectFilter({
            controller: ctx.controller,
            cardTypes: ['creature'],
            ...(effect.maxPower !== undefined ? { maxPower: effect.maxPower } : {}),
          });
          current = appendContinuousEffects(current, [
            mkAbilityEffect(ctx.sourceOid, affects, 'endOfTurn', {
              addAbilities: [
                {
                  kind: 'triggered',
                  condition: 'selfDealsCombatDamageToPlayer',
                  effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
                },
              ],
            }),
          ]);
          return current;
        }
      }
    },
  },
};
