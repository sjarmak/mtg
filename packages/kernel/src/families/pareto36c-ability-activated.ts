/**
 * Pareto 36C — Pure, universal, CR-faithful kernel execution for high-frequency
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
  type CounterKind,
  type GrantableKeyword,
  type Keyword,
  type KeywordAbility,
} from '@mtg/dsl';
import { attachAuraTo, attachEquipmentByEffect } from '../attach';
import {
  counterCount,
  objectFilter,
  onlyObject,
  type ColorChangeEffect,
  type ContinuousEffect,
  type ControlEffect,
  type CopyEffect,
  type EffectDuration,
  type ObjectFilter,
  type PtModEffect,
  type PtSetEffect,
  type TypeChangeEffect,
} from '../continuous';
import { placeCounters, removeAllCounters, removeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import type { DamageInstance } from '../damage-types';
import { destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecutionTable } from '../effects';
import {
  continuousEffectId,
  objectId,
  opponentOf,
  preventionEffectId,
  type ObjectId,
  type PlayerId,
} from '../ids';
import {
  characteristicsOf,
  controllerOf,
  hasCardType,
  hasSubtype,
  isCreatureObject,
  powerOf,
  toughnessOf,
} from '../layers';
import { loseLife } from '../life';
import { addManaToPool } from '../mana';
import { withObjects } from '../object-table';
import type { ReplacementEffect } from '../replacement-effects';
import type { GameObject, GameState, Target } from '../state';
import { scheduleTokenDeparture } from '../token-departure';
import { playerOf, withState, type Trace } from '../trace';
import { flippedPermanent } from '../transform';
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

const KEYWORD_SET = new Set<string>(KEYWORDS);

function targetOidOf(t: Target | null | undefined): ObjectId | undefined {
  if (t === null || t === undefined || t.kind === 'player') return undefined;
  return t.oid;
}

function resolveDuration(
  dur: 'untilEndOfTurn' | 'indefinite' | 'whileSourceRemainsTapped' | 'untilYourNextTurn',
  controller: PlayerId,
): EffectDuration {
  if (dur === 'indefinite') return 'whileSubjectRemains';
  if (dur === 'whileSourceRemainsTapped') return 'whileSourceRemainsTapped';
  if (dur === 'untilYourNextTurn') return { untilNextTurnOf: controller };
  return 'endOfTurn';
}

function appendContinuousEffects(
  trace: Trace,
  builders: readonly ((id: ReturnType<typeof continuousEffectId>, timestamp: number) => ContinuousEffect)[],
): Trace {
  if (builders.length === 0) return trace;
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

function removeKeywordGrant(
  sourceOid: ObjectId,
  affects: ObjectFilter,
  duration: EffectDuration,
  keywords: readonly (GrantableKeyword | 'defender')[],
): (id: ReturnType<typeof continuousEffectId>, timestamp: number) => ContinuousEffect {
  const plain: Keyword[] = [];
  const abilities: KeywordAbility[] = [];
  for (const kw of keywords) {
    if (KEYWORD_SET.has(kw)) {
      plain.push(kw as Keyword);
    } else if (kw === 'defender') {
      abilities.push({ kind: 'defender' });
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
    ...(plain.length > 0 ? { removeKeywords: plain } : {}),
    ...(abilities.length > 0 ? { removeKeywordAbilities: abilities } : {}),
  });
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
  if (filter.supertypes !== undefined) {
    const supers = 'supertypes' in card ? card.supertypes : [];
    if (!filter.supertypes.some((s) => supers.includes(s))) return false;
  }
  if (filter.maxManaValue !== undefined && cardManaValue(card) > filter.maxManaValue) return false;
  if (filter.minManaValue !== undefined && cardManaValue(card) < filter.minManaValue) return false;
  if (filter.maxPower !== undefined) {
    if (card.kind !== 'creature' || card.power > filter.maxPower) return false;
  }
  return true;
}

function appendPreventionShield(trace: Trace, shield: ReplacementEffect): Trace {
  return withState(trace, {
    ...trace.state,
    replacements: [...trace.state.replacements, shield],
    nextId: trace.state.nextId + 1,
  });
}

function countHandCardsOfColor(state: GameState, player: PlayerId, color: Color | undefined): number {
  let count = 0;
  for (const oid of playerOf(state, player).hand) {
    const obj = getObject(state, oid);
    if (color === undefined) {
      count += 1;
    } else if (obj.card.kind !== 'land' && obj.card.colors.includes(color)) {
      count += 1;
    }
  }
  return count;
}

function resolvePluralTargets(
  target: Target | null,
  multiTarget: readonly Target[] | undefined,
): readonly ObjectId[] {
  if (multiTarget !== undefined && multiTarget.length > 0) {
    return multiTarget
      .filter((t): t is { readonly kind: 'permanent'; readonly oid: ObjectId } => t.kind === 'permanent')
      .map((t) => t.oid);
  }
  const single = targetOidOf(target);
  return single !== undefined ? [single] : [];
}

function updateObject(trace: Trace, oid: ObjectId, patch: Partial<GameObject>): Trace {
  const obj = tryObject(trace.state, oid);
  if (obj === undefined) return trace;
  return withState(trace, {
    ...trace.state,
    objects: withObjects(trace.state.objects, { [oid]: { ...obj, ...patch } }),
  });
}

function replaceObject(trace: Trace, oid: ObjectId, nextObj: GameObject): Trace {
  return withState(trace, {
    ...trace.state,
    objects: withObjects(trace.state.objects, { [oid]: nextObj }),
  });
}

function millN(
  trace: Trace,
  player: PlayerId,
  count: number,
): { readonly trace: Trace; readonly milled: readonly ObjectId[] } {
  let current = trace;
  const milled: ObjectId[] = [];
  for (let i = 0; i < count; i += 1) {
    const lib = playerOf(current.state, player).library;
    if (lib.length === 0) break;
    const top = lib[0]!;
    milled.push(top);
    current = moveObject(current, top, 'graveyard');
  }
  return { trace: current, milled };
}

function resolveBestKeywordChoice(choices: readonly GrantableKeyword[]): GrantableKeyword {
  const priority: readonly GrantableKeyword[] = [
    'indestructible',
    'hexproof',
    'doubleStrike',
    'flying',
    'lifelink',
    'deathtouch',
    'trample',
    'vigilance',
    'firstStrike',
    'menace',
    'haste',
    'shroud',
    'reach',
  ];
  for (const kw of priority) {
    if (choices.includes(kw)) return kw;
  }
  return choices[0]!;
}

export const pareto36cAbilityActivatedExecution: Pick<
  EffectExecutionTable,
  | 'pareto36cActivatedBuffAndCombat'
  | 'pareto36cActivatedAnimateAndTransform'
  | 'pareto36cActivatedDamageLifeAndStack'
  | 'pareto36cActivatedZoneTapAndCounters'
> = {
  // -------------------------------------------------------------------------
  // 1. pareto36cActivatedBuffAndCombat
  // -------------------------------------------------------------------------
  pareto36cActivatedBuffAndCombat: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const duration = resolveDuration(effect.duration, ctx.controller);
      const tOids = resolvePluralTargets(ctx.target, ctx.multiTarget);
      const t0Oid = tOids[0];

      const affectedOids: ObjectId[] = [];
      const bf = current.state.battlefield;

      switch (effect.buffScope) {
        case 'self':
          if (bf.includes(ctx.sourceOid)) affectedOids.push(ctx.sourceOid);
          break;
        case 'target':
          for (const oid of tOids) {
            if (bf.includes(oid) && (!effect.excludeSourceTarget || oid !== ctx.sourceOid))
              affectedOids.push(oid);
          }
          break;
        case 'selfAndUpToOneOtherTarget':
          if (bf.includes(ctx.sourceOid)) affectedOids.push(ctx.sourceOid);
          for (const oid of tOids) {
            if (bf.includes(oid) && oid !== ctx.sourceOid) affectedOids.push(oid);
          }
          break;
        case 'allCreatures':
          for (const oid of bf) {
            if (isCreatureObject(current.state, oid)) affectedOids.push(oid);
          }
          break;
        case 'allOtherCreatures':
          for (const oid of bf) {
            if (oid !== ctx.sourceOid && isCreatureObject(current.state, oid)) affectedOids.push(oid);
          }
          break;
        case 'controlledCreatures':
          for (const oid of bf) {
            if (controllerOf(current.state, oid) === ctx.controller && isCreatureObject(current.state, oid)) {
              affectedOids.push(oid);
            }
          }
          break;
        case 'otherControlledCreatures':
          for (const oid of bf) {
            if (
              oid !== ctx.sourceOid &&
              controllerOf(current.state, oid) === ctx.controller &&
              isCreatureObject(current.state, oid)
            ) {
              affectedOids.push(oid);
            }
          }
          break;
        case 'attackingCreatures': {
          const atk = current.state.combat?.attacks.map((a) => a.oid) ?? [];
          for (const oid of bf) {
            if (isCreatureObject(current.state, oid) && atk.includes(oid)) affectedOids.push(oid);
          }
          break;
        }
        case 'blockedCreatures': {
          const blocks = current.state.combat?.blocks ?? [];
          const blockedSet = new Set<ObjectId>(blocks.map((b) => b.attacker));
          for (const oid of blockedSet) {
            if (bf.includes(oid)) affectedOids.push(oid);
          }
          break;
        }
        case 'unblockedCreatures': {
          const atk = current.state.combat?.attacks.map((a) => a.oid) ?? [];
          const blockedSet = new Set<ObjectId>((current.state.combat?.blocks ?? []).map((b) => b.attacker));
          for (const oid of atk) {
            if (bf.includes(oid) && !blockedSet.has(oid)) {
              affectedOids.push(oid);
            }
          }
          break;
        }
        case 'controlledWithKeyword': {
          const kw = effect.filterKeyword;
          for (const oid of bf) {
            if (
              oid !== ctx.sourceOid &&
              controllerOf(current.state, oid) === ctx.controller &&
              isCreatureObject(current.state, oid) &&
              (kw === undefined || characteristicsOf(current.state, oid).keywords.includes(kw as Keyword))
            ) {
              affectedOids.push(oid);
            }
          }
          break;
        }
        case 'allWithAndWithoutKeyword': {
          const kw = effect.filterKeyword;
          const withOids: ObjectId[] = [];
          const withoutOids: ObjectId[] = [];
          for (const oid of bf) {
            if (!isCreatureObject(current.state, oid)) continue;
            const hasKw =
              kw !== undefined &&
              (characteristicsOf(current.state, oid).keywords.includes(kw as Keyword) ||
                characteristicsOf(current.state, oid).keywordAbilities.some((ka) => ka.kind === kw));
            if (hasKw) withOids.push(oid);
            else withoutOids.push(oid);
          }
          const builders: ((
            id: ReturnType<typeof continuousEffectId>,
            timestamp: number,
          ) => ContinuousEffect)[] = [];
          if (
            withOids.length > 0 &&
            (effect.powerDelta !== undefined || effect.toughnessDelta !== undefined)
          ) {
            builders.push((id, timestamp): PtModEffect => ({
              id,
              timestamp,
              kind: 'ptMod',
              layer: '7c',
              sourceOid: ctx.sourceOid,
              duration,
              affects: objectFilter({ oids: withOids }),
              enabledWhile: null,
              power: effect.powerDelta ?? 0,
              toughness: effect.toughnessDelta ?? 0,
            }));
          }
          if (
            withoutOids.length > 0 &&
            (effect.altPowerDelta !== undefined || effect.altToughnessDelta !== undefined)
          ) {
            builders.push((id, timestamp): PtModEffect => ({
              id,
              timestamp,
              kind: 'ptMod',
              layer: '7c',
              sourceOid: ctx.sourceOid,
              duration,
              affects: objectFilter({ oids: withoutOids }),
              enabledWhile: null,
              power: effect.altPowerDelta ?? 0,
              toughness: effect.altToughnessDelta ?? 0,
            }));
          }
          return appendContinuousEffects(current, builders);
        }
        case 'controlledOneOne':
          for (const oid of bf) {
            if (
              controllerOf(current.state, oid) === ctx.controller &&
              isCreatureObject(current.state, oid) &&
              powerOf(current.state, oid) === 1 &&
              toughnessOf(current.state, oid) === 1
            ) {
              affectedOids.push(oid);
            }
          }
          break;
        case 'controlledSameName': {
          const srcName = tryObject(current.state, ctx.sourceOid)?.card.name;
          for (const oid of bf) {
            if (
              controllerOf(current.state, oid) === ctx.controller &&
              isCreatureObject(current.state, oid) &&
              srcName !== undefined &&
              getObject(current.state, oid).card.name === srcName
            ) {
              affectedOids.push(oid);
            }
          }
          break;
        }
        case 'blockingSelfWithoutKeyword': {
          const blockers = (current.state.combat?.blocks ?? [])
            .filter((b) => b.attacker === ctx.sourceOid)
            .flatMap((b) => b.blockers);
          for (const oid of blockers) {
            if (bf.includes(oid)) affectedOids.push(oid);
          }
          break;
        }
        case 'controlledSubtype': {
          const sub = effect.subtype;
          for (const oid of bf) {
            if (
              controllerOf(current.state, oid) === ctx.controller &&
              isCreatureObject(current.state, oid) &&
              (sub === undefined || hasSubtype(current.state, oid, sub))
            ) {
              affectedOids.push(oid);
            }
          }
          break;
        }
        case 'chosenSubtype': {
          const opp = opponentOf(ctx.controller);
          for (const oid of bf) {
            if (controllerOf(current.state, oid) === opp && isCreatureObject(current.state, oid)) {
              affectedOids.push(oid);
            }
          }
          break;
        }
      }

      if (effect.tapTarget && t0Oid !== undefined && current.state.battlefield.includes(t0Oid)) {
        current = tapObject(current, t0Oid);
      }
      if (effect.putPlusOneCounter !== undefined) {
        for (const oid of affectedOids) {
          current = placeCounters(current, oid, 'plusOnePlusOne', effect.putPlusOneCounter);
        }
      }

      let scale = 1;
      if (effect.scaleBy !== undefined) {
        switch (effect.scaleBy) {
          case 'enchantmentsYouControl':
            scale = bf.filter(
              (oid) =>
                controllerOf(current.state, oid) === ctx.controller &&
                hasCardType(current.state, oid, 'enchantment'),
            ).length;
            break;
          case 'subtypesYouControl':
            scale = bf.filter(
              (oid) =>
                controllerOf(current.state, oid) === ctx.controller &&
                (effect.subtype === undefined || hasSubtype(current.state, oid, effect.subtype)),
            ).length;
            break;
          case 'snowPermanentsYouControl':
            scale = bf.filter((oid) => {
              if (controllerOf(current.state, oid) !== ctx.controller) return false;
              const c = getObject(current.state, oid).card;
              return 'supertypes' in c && (c.supertypes as readonly string[]).includes('snow');
            }).length;
            break;
          case 'cardsInHand':
            scale = playerOf(current.state, ctx.controller).hand.length;
            break;
          case 'sourceToughness':
            scale = toughnessOf(current.state, ctx.sourceOid) ?? 0;
            break;
          case 'discardedCardManaValue':
            scale = ctx.referentManaValue ?? 0;
            break;
          case 'revealedHandColorCount':
            scale = countHandCardsOfColor(current.state, ctx.controller, effect.revealHandColor);
            break;
          case 'colorsAmongControlledSubtype': {
            const seen = new Set<Color>();
            for (const oid of affectedOids) {
              for (const c of characteristicsOf(current.state, oid).colors) seen.add(c);
            }
            scale = seen.size;
            break;
          }
        }
      }

      if (affectedOids.length > 0) {
        const affects = objectFilter({ oids: affectedOids });
        const builders: ((
          id: ReturnType<typeof continuousEffectId>,
          timestamp: number,
        ) => ContinuousEffect)[] = [];

        if (effect.powerDelta !== undefined || effect.toughnessDelta !== undefined) {
          const p = (effect.powerDelta ?? 0) * scale;
          const t = (effect.toughnessDelta ?? 0) * scale;
          if (p !== 0 || t !== 0) {
            builders.push((id, timestamp): PtModEffect => ({
              id,
              timestamp,
              kind: 'ptMod',
              layer: '7c',
              sourceOid: ctx.sourceOid,
              duration,
              affects,
              enabledWhile: null,
              power: p,
              toughness: t,
            }));
          }
        }

        if (effect.basePower !== undefined || effect.baseToughness !== undefined) {
          for (const oid of affectedOids) {
            const curP = powerOf(current.state, oid) ?? 0;
            const curT = toughnessOf(current.state, oid) ?? 0;
            builders.push((id, timestamp): PtSetEffect => ({
              id,
              timestamp,
              kind: 'ptSet',
              layer: '7b',
              sourceOid: ctx.sourceOid,
              duration,
              affects: onlyObject(oid),
              enabledWhile: null,
              power: effect.basePower ?? curP,
              toughness: effect.baseToughness ?? curT,
            }));
          }
        }

        if (effect.keywords !== undefined && effect.keywords.length > 0) {
          builders.push(addKeywordGrant(ctx.sourceOid, affects, duration, effect.keywords));
        }

        if (effect.loseKeywords !== undefined && effect.loseKeywords.length > 0) {
          builders.push(removeKeywordGrant(ctx.sourceOid, affects, duration, effect.loseKeywords));
        }

        if (effect.chooseOneKeyword !== undefined && effect.chooseOneKeyword.length > 0) {
          const chosen = resolveBestKeywordChoice(effect.chooseOneKeyword);
          builders.push(addKeywordGrant(ctx.sourceOid, affects, duration, [chosen]));
        }

        if (effect.grantPersist) {
          builders.push(
            mkAbilityEffect(ctx.sourceOid, affects, duration, {
              addKeywordAbilities: [{ kind: 'persist' }],
            }),
          );
        }

        if (effect.grantToxic !== undefined) {
          builders.push(
            mkAbilityEffect(ctx.sourceOid, affects, duration, {
              addKeywordAbilities: [{ kind: 'toxic', count: effect.grantToxic }],
            }),
          );
        }

        if (effect.landwalk !== undefined) {
          builders.push(
            mkAbilityEffect(ctx.sourceOid, affects, duration, {
              addKeywordAbilities: [{ kind: 'landwalk', landType: effect.landwalk }],
            }),
          );
        }

        if (effect.protectionColors !== undefined && effect.protectionColors.length > 0) {
          builders.push(
            mkAbilityEffect(ctx.sourceOid, affects, duration, {
              addKeywordAbilities: effect.protectionColors.map((color) => ({
                kind: 'protection' as const,
                quality: { kind: 'color' as const, color },
              })),
            }),
          );
        }

        if (effect.protectionFromTargetColors && t0Oid !== undefined && bf.includes(t0Oid)) {
          const cols = characteristicsOf(current.state, t0Oid).colors;
          if (cols.length > 0) {
            builders.push(
              mkAbilityEffect(ctx.sourceOid, affects, duration, {
                addKeywordAbilities: cols.map((color) => ({
                  kind: 'protection' as const,
                  quality: { kind: 'color' as const, color },
                })),
              }),
            );
          }
        }

        if (effect.cantBeBlocked) {
          builders.push(
            mkAbilityEffect(ctx.sourceOid, affects, duration, {
              addAbilities: [
                { kind: 'static', scope: 'self', subtype: null, modification: { kind: 'cantBeBlocked' } },
              ],
            }),
          );
        }

        if (effect.cantBlock) {
          builders.push(
            mkAbilityEffect(ctx.sourceOid, affects, duration, {
              addAbilities: [
                { kind: 'static', scope: 'self', subtype: null, modification: { kind: 'cantBlock' } },
              ],
            }),
          );
        }

        if (effect.grantQuotedAbility !== undefined) {
          if (effect.grantQuotedAbility === 'firebreathing') {
            builders.push(
              mkAbilityEffect(ctx.sourceOid, affects, duration, {
                addAbilities: [
                  {
                    kind: 'activated',
                    cost: {
                      mana: { generic: 0, W: 0, U: 0, B: 0, R: 1, G: 0, C: 0, hasX: false },
                      tapSelf: false,
                      sacrificeSelf: false,
                    },
                    effects: [
                      {
                        kind: 'pareto36cActivatedBuffAndCombat',
                        buffScope: 'self',
                        powerDelta: 1,
                        toughnessDelta: 0,
                        duration: 'untilEndOfTurn',
                      },
                    ],
                  },
                ],
              }),
            );
          } else if (effect.grantQuotedAbility === 'doublePlusOneCounters') {
            builders.push(
              mkAbilityEffect(ctx.sourceOid, affects, duration, {
                addAbilities: [
                  {
                    kind: 'activated',
                    cost: {
                      mana: { generic: 2, W: 0, U: 1, B: 0, R: 0, G: 1, C: 0, hasX: false },
                      tapSelf: false,
                      sacrificeSelf: false,
                    },
                    effects: [{ kind: 'doubleEachCounterKind', target: { kind: 'selfPermanent' } }],
                  },
                ],
              }),
            );
          } else if (
            effect.grantQuotedAbility === 'combatDamageCreatureDestroyAtEndOfCombat' ||
            effect.grantQuotedAbility === 'combatDamageCreatureDestroy'
          ) {
            builders.push(
              mkAbilityEffect(ctx.sourceOid, affects, duration, {
                addKeywords: ['deathtouch'],
              }),
            );
          } else if (effect.grantQuotedAbility === 'combatDamageSacrificeSelf') {
            builders.push(
              mkAbilityEffect(ctx.sourceOid, affects, duration, {
                addAbilities: [
                  {
                    kind: 'triggered',
                    condition: 'selfDealsCombatDamageToPlayer',
                    effects: [{ kind: 'sacrificeSelf', target: { kind: 'selfCreature' } }],
                  },
                ],
              }),
            );
          }
        }

        current = appendContinuousEffects(current, builders);

        for (const oid of affectedOids) {
          if (effect.goad) {
            current = updateObject(current, oid, { goadedUntilNextTurnBy: ctx.controller });
          }
        }

        if (
          effect.grantQuotedAbility === 'whenPowerBecomes20Deal20' &&
          (powerOf(current.state, ctx.sourceOid) ?? 0) === 20
        ) {
          const opp = opponentOf(ctx.controller);
          current = applyDamage(current, [
            mkDamageInstance(
              current.state,
              ctx.sourceOid,
              ctx.controller,
              { kind: 'player', player: opp },
              20,
            ),
          ]);
        }
      }

      if (effect.opponentGainsLife !== undefined) {
        current = gainLife(current, opponentOf(ctx.controller), effect.opponentGainsLife, false);
      }
      if (effect.opponentMayDraw) {
        current = drawCards(current, opponentOf(ctx.controller), 1);
      }

      if (effect.becomesBlocked && t0Oid !== undefined && current.state.combat !== null) {
        const combat = current.state.combat;
        const isAtk = combat.attacks.some((a) => a.oid === t0Oid);
        const alreadyBlocked = combat.blocks.some((b) => b.attacker === t0Oid);
        if (isAtk && !alreadyBlocked) {
          current = withState(current, {
            ...current.state,
            combat: {
              ...combat,
              blocks: [...combat.blocks, { attacker: t0Oid, blockers: [ctx.sourceOid] }],
            },
          });
        }
      }

      return current;
    },
  },

  // -------------------------------------------------------------------------
  // 2. pareto36cActivatedAnimateAndTransform
  // -------------------------------------------------------------------------
  pareto36cActivatedAnimateAndTransform: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const duration = resolveDuration(effect.duration, ctx.controller);
      const tOids = resolvePluralTargets(ctx.target, ctx.multiTarget);
      const t0Oid = tOids[0];

      switch (effect.mode) {
        case 'animatePermanent': {
          let targets: ObjectId[] = [];
          if (effect.animateScope === 'self') {
            if (current.state.battlefield.includes(ctx.sourceOid)) targets = [ctx.sourceOid];
          } else if (effect.animateScope === 'targetPlayerLands') {
            const p = ctx.target?.kind === 'player' ? ctx.target.player : ctx.controller;
            targets = current.state.battlefield.filter(
              (oid) => controllerOf(current.state, oid) === p && hasCardType(current.state, oid, 'land'),
            );
          } else {
            targets = tOids.filter(
              (oid) =>
                current.state.battlefield.includes(oid) &&
                (!effect.excludeSourceTarget || oid !== ctx.sourceOid),
            );
          }
          if (targets.length === 0) return current;

          for (const oid of targets) {
            if (effect.untapFirst) current = untapObject(current, oid);
            if (effect.counter !== undefined && effect.counterCount !== undefined) {
              current = placeCounters(current, oid, effect.counter, effect.counterCount);
            }
          }

          const builders: ((
            id: ReturnType<typeof continuousEffectId>,
            timestamp: number,
          ) => ContinuousEffect)[] = [];
          for (const oid of targets) {
            const affects = onlyObject(oid);
            let p = effect.basePower ?? 1;
            let t = effect.baseToughness ?? 1;
            if (effect.scaleBy === 'discardedCardManaValue') {
              p = ctx.referentManaValue ?? 0;
              t = ctx.referentManaValue ?? 0;
            } else if (effect.scaleBy === 'targetManaValue') {
              const mv = cardManaValue(getObject(current.state, oid).card);
              p = mv;
              t = mv;
            }
            builders.push((id, timestamp): TypeChangeEffect => ({
              id,
              timestamp,
              kind: 'typeChange',
              layer: '4',
              sourceOid: ctx.sourceOid,
              duration,
              affects,
              enabledWhile: null,
              addTypes: effect.addCardTypes ?? ['creature'],
              removeTypes: [],
              addSubtypes: effect.subtypes ?? [],
              ...(effect.allCreatureTypes ? { addAllCreatureTypes: true } : {}),
              removeAllSubtypes: false,
            }));
            if (effect.colors !== undefined && effect.colors.length > 0) {
              const cols = [...effect.colors];
              builders.push((id, timestamp): ColorChangeEffect => ({
                id,
                timestamp,
                kind: 'colorChange',
                layer: '5',
                sourceOid: ctx.sourceOid,
                duration,
                affects,
                enabledWhile: null,
                setColors: effect.inAddition ? null : cols,
                addColors: effect.inAddition ? cols : [],
              }));
            }
            if (effect.keywords !== undefined && effect.keywords.length > 0) {
              builders.push(addKeywordGrant(ctx.sourceOid, affects, duration, effect.keywords));
            }
            builders.push((id, timestamp): PtSetEffect => ({
              id,
              timestamp,
              kind: 'ptSet',
              layer: '7b',
              sourceOid: ctx.sourceOid,
              duration,
              affects,
              enabledWhile: null,
              power: p,
              toughness: t,
            }));
          }
          return appendContinuousEffects(current, builders);
        }

        case 'evolveSelf': {
          if (!current.state.battlefield.includes(ctx.sourceOid)) return current;
          if (
            effect.ifSelfSubtype !== undefined &&
            !hasSubtype(current.state, ctx.sourceOid, effect.ifSelfSubtype)
          ) {
            return current;
          }
          if (effect.counter !== undefined && effect.counterCount !== undefined) {
            current = placeCounters(current, ctx.sourceOid, effect.counter, effect.counterCount);
          }
          const affects = onlyObject(ctx.sourceOid);
          const dur: EffectDuration = 'whileSubjectRemains';
          const builders: ((
            id: ReturnType<typeof continuousEffectId>,
            timestamp: number,
          ) => ContinuousEffect)[] = [];
          if (effect.subtypes !== undefined && effect.subtypes.length > 0) {
            const subs = [...effect.subtypes];
            builders.push((id, timestamp): TypeChangeEffect => ({
              id,
              timestamp,
              kind: 'typeChange',
              layer: '4',
              sourceOid: ctx.sourceOid,
              duration: dur,
              affects,
              enabledWhile: null,
              addTypes: [],
              removeTypes: [],
              addSubtypes: subs,
              removeAllSubtypes: effect.inAddition !== true,
            }));
          }
          if (effect.colors !== undefined && effect.colors.length > 0) {
            const cols = [...effect.colors];
            builders.push((id, timestamp): ColorChangeEffect => ({
              id,
              timestamp,
              kind: 'colorChange',
              layer: '5',
              sourceOid: ctx.sourceOid,
              duration: dur,
              affects,
              enabledWhile: null,
              setColors: effect.inAddition ? null : cols,
              addColors: effect.inAddition ? cols : [],
            }));
          }
          if (effect.keywords !== undefined && effect.keywords.length > 0) {
            builders.push(addKeywordGrant(ctx.sourceOid, affects, dur, effect.keywords));
          }
          if (effect.basePower !== undefined && effect.baseToughness !== undefined) {
            const bp = effect.basePower;
            const bt = effect.baseToughness;
            builders.push((id, timestamp): PtSetEffect => ({
              id,
              timestamp,
              kind: 'ptSet',
              layer: '7b',
              sourceOid: ctx.sourceOid,
              duration: dur,
              affects,
              enabledWhile: null,
              power: bp,
              toughness: bt,
            }));
          }
          current = appendContinuousEffects(current, builders);
          if (effect.drawCount !== undefined) {
            current = drawCards(current, ctx.controller, effect.drawCount);
          }
          return current;
        }

        case 'setBasePtDynamic': {
          if (!current.state.battlefield.includes(ctx.sourceOid)) return current;
          const curP = powerOf(current.state, ctx.sourceOid) ?? 0;
          const curT = toughnessOf(current.state, ctx.sourceOid) ?? 0;
          let newP = effect.basePower ?? curP;
          let newT = effect.baseToughness ?? curT;
          if (effect.scaleBy === 'subtypesYouControl') {
            const sub = effect.subtypes?.[0];
            newP = current.state.battlefield.filter(
              (oid) =>
                controllerOf(current.state, oid) === ctx.controller &&
                (sub === undefined || hasSubtype(current.state, oid, sub)),
            ).length;
          } else if (effect.scaleBy === 'targetPower' && t0Oid !== undefined) {
            newP = powerOf(current.state, t0Oid) ?? curP;
          } else if (effect.scaleBy === 'targetPowerPlusOne' && t0Oid !== undefined) {
            newT = (powerOf(current.state, t0Oid) ?? 0) + 1;
          } else if (effect.scaleBy === 'swornDefender' && t0Oid !== undefined) {
            newP = Math.max(0, (toughnessOf(current.state, t0Oid) ?? 1) - 1);
            newT = (powerOf(current.state, t0Oid) ?? 0) + 1;
          }
          const builders: ((
            id: ReturnType<typeof continuousEffectId>,
            timestamp: number,
          ) => ContinuousEffect)[] = [
            (id, timestamp): PtSetEffect => ({
              id,
              timestamp,
              kind: 'ptSet',
              layer: '7b',
              sourceOid: ctx.sourceOid,
              duration,
              affects: onlyObject(ctx.sourceOid),
              enabledWhile: null,
              power: newP,
              toughness: newT,
            }),
          ];
          if (effect.keywords !== undefined && effect.keywords.length > 0) {
            builders.push(
              addKeywordGrant(ctx.sourceOid, onlyObject(ctx.sourceOid), duration, effect.keywords),
            );
          }
          return appendContinuousEffects(current, builders);
        }

        case 'changeColorOrType': {
          let targets: ObjectId[] = [];
          if (effect.animateScope === 'self') {
            if (current.state.battlefield.includes(ctx.sourceOid)) targets = [ctx.sourceOid];
          } else if (effect.animateScope === 'controlledCreatures') {
            targets = current.state.battlefield.filter(
              (oid) =>
                controllerOf(current.state, oid) === ctx.controller && isCreatureObject(current.state, oid),
            );
          } else {
            targets = tOids.filter(
              (oid) =>
                current.state.battlefield.includes(oid) &&
                (!effect.excludeSourceTarget || oid !== ctx.sourceOid),
            );
          }
          if (targets.length === 0) return current;
          const affects = objectFilter({ oids: targets });
          const builders: ((
            id: ReturnType<typeof continuousEffectId>,
            timestamp: number,
          ) => ContinuousEffect)[] = [];

          if (effect.colorChangeKind === 'allColors') {
            builders.push((id, timestamp): ColorChangeEffect => ({
              id,
              timestamp,
              kind: 'colorChange',
              layer: '5',
              sourceOid: ctx.sourceOid,
              duration,
              affects,
              enabledWhile: null,
              setColors: ['W', 'U', 'B', 'R', 'G'],
              addColors: [],
            }));
          } else if (effect.colorChangeKind === 'colorless') {
            builders.push((id, timestamp): ColorChangeEffect => ({
              id,
              timestamp,
              kind: 'colorChange',
              layer: '5',
              sourceOid: ctx.sourceOid,
              duration,
              affects,
              enabledWhile: null,
              setColors: [],
              addColors: [],
            }));
          } else if (
            effect.colorChangeKind === 'chosenColor' ||
            effect.colorChangeKind === 'chosenColorWithHexproof'
          ) {
            const chosenColor: Color = 'U';
            builders.push((id, timestamp): ColorChangeEffect => ({
              id,
              timestamp,
              kind: 'colorChange',
              layer: '5',
              sourceOid: ctx.sourceOid,
              duration,
              affects,
              enabledWhile: null,
              setColors: [chosenColor],
              addColors: [],
            }));
            if (effect.colorChangeKind === 'chosenColorWithHexproof') {
              builders.push(addKeywordGrant(ctx.sourceOid, affects, duration, ['hexproof']));
            }
          } else if (effect.colorChangeKind === 'chosenCreatureType') {
            builders.push((id, timestamp): TypeChangeEffect => ({
              id,
              timestamp,
              kind: 'typeChange',
              layer: '4',
              sourceOid: ctx.sourceOid,
              duration,
              affects,
              enabledWhile: null,
              addTypes: [],
              removeTypes: [],
              addSubtypes: ['Wizard'],
              removeAllSubtypes: false,
            }));
          }

          if (effect.basicLandTypes !== undefined && effect.basicLandTypes.length > 0) {
            const chosenLand: BasicLandType = effect.basicLandTypes[0]!;
            builders.push((id, timestamp): TypeChangeEffect => ({
              id,
              timestamp,
              kind: 'typeChange',
              layer: '4',
              sourceOid: ctx.sourceOid,
              duration,
              affects,
              enabledWhile: null,
              addTypes: [],
              removeTypes: [],
              addSubtypes: [chosenLand],
              removeAllSubtypes: false,
              replaceLandTypesWithBasic: chosenLand,
            }));
          }

          if (effect.addCardTypes !== undefined && effect.addCardTypes.length > 0) {
            const addTypes = [...effect.addCardTypes];
            builders.push((id, timestamp): TypeChangeEffect => ({
              id,
              timestamp,
              kind: 'typeChange',
              layer: '4',
              sourceOid: ctx.sourceOid,
              duration,
              affects,
              enabledWhile: null,
              addTypes,
              removeTypes: [],
              addSubtypes: [],
              removeAllSubtypes: false,
            }));
          }

          return appendContinuousEffects(current, builders);
        }

        case 'becomeCopy': {
          if (!current.state.battlefield.includes(ctx.sourceOid)) return current;
          let copyOf: ObjectId | undefined;
          if (effect.copySource === 'sacrificed') {
            copyOf = ctx.paidSacrificeGraveyardCard?.oid;
          } else if (effect.copySource === 'linkedExileMvX') {
            const wantMv = ctx.x ?? 0;
            const match = (ctx.sourceLinkedExile ?? []).find((ref) => {
              const obj = tryObject(current.state, ref.oid);
              return (
                obj !== undefined &&
                obj.zone === 'exile' &&
                obj.card.kind === 'creature' &&
                cardManaValue(obj.card) === wantMv
              );
            });
            copyOf = match?.oid;
          } else {
            copyOf = t0Oid;
          }
          if (copyOf === undefined || tryObject(current.state, copyOf) === undefined) return current;
          const resolvedCopyOf = copyOf;
          const builders: ((
            id: ReturnType<typeof continuousEffectId>,
            timestamp: number,
          ) => ContinuousEffect)[] = [
            (id, timestamp): CopyEffect => ({
              id,
              timestamp,
              kind: 'copy',
              layer: '1',
              sourceOid: ctx.sourceOid,
              duration,
              affects: onlyObject(ctx.sourceOid),
              enabledWhile: null,
              copyOf: resolvedCopyOf,
              ...(effect.exceptName !== undefined ? { exceptName: effect.exceptName } : {}),
              ...(effect.exceptLegendary ? { exceptAddSupertype: 'legendary' } : {}),
            }),
          ];
          if (effect.basePower !== undefined && effect.baseToughness !== undefined) {
            const bp = effect.basePower;
            const bt = effect.baseToughness;
            builders.push((id, timestamp): PtSetEffect => ({
              id,
              timestamp,
              kind: 'ptSet',
              layer: '7b',
              sourceOid: ctx.sourceOid,
              duration,
              affects: onlyObject(ctx.sourceOid),
              enabledWhile: null,
              power: bp,
              toughness: bt,
            }));
          }
          return appendContinuousEffects(current, builders);
        }

        case 'turnFaceOrTransform': {
          const kind = effect.transformKind ?? 'transformSelf';
          if (
            kind === 'turnOtherFace' ||
            kind === 'revealFaceDownMayTurnUp' ||
            kind === 'turnFaceUpSacrificeEndStep'
          ) {
            const oid = t0Oid ?? ctx.sourceOid;
            const obj = tryObject(current.state, oid);
            if (obj === undefined || !current.state.battlefield.includes(oid)) return current;
            if (obj.faceDown) {
              const { faceDown: _fd, ...rest } = obj;
              current = replaceObject(current, oid, rest);
            } else {
              const flipped = flippedPermanent(obj);
              if (flipped !== null) {
                current = replaceObject(current, oid, flipped);
              }
            }
            if (kind === 'turnFaceUpSacrificeEndStep') {
              const sourceCard = ctx.sourceCard ?? tryObject(current.state, ctx.sourceOid)?.card;
              current = scheduleTokenDeparture(
                current,
                {
                  sourceOid: ctx.sourceOid,
                  sourceCard,
                  sourceAbilityIndex: 0,
                  controller: ctx.controller,
                },
                { action: 'sacrifice', when: 'nextEndStep' },
                [oid],
              );
            }
            return current;
          }
          if (kind === 'transformTargetAndDoubleCounters') {
            const oid = t0Oid;
            if (oid === undefined || !current.state.battlefield.includes(oid)) return current;
            const obj = getObject(current.state, oid);
            const flipped = flippedPermanent(obj);
            if (flipped !== null) {
              current = replaceObject(current, oid, flipped);
            }
            const curCounters = counterCount(getObject(current.state, oid).counters, 'plusOnePlusOne');
            if (curCounters > 0) {
              current = placeCounters(current, oid, 'plusOnePlusOne', curCounters);
            }
            return current;
          }
          if (kind === 'millThenTransformIfColorlessCreatureInGy') {
            const { trace: afterMill } = millN(current, ctx.controller, effect.millCount ?? 2);
            current = afterMill;
            const hasColorlessCreature = playerOf(current.state, ctx.controller).graveyard.some((oid) => {
              const c = getObject(current.state, oid).card;
              return c.kind === 'creature' && c.colors.length === 0;
            });
            if (hasColorlessCreature && current.state.battlefield.includes(ctx.sourceOid)) {
              const flipped = flippedPermanent(getObject(current.state, ctx.sourceOid));
              if (flipped !== null) {
                current = replaceObject(current, ctx.sourceOid, flipped);
              }
            }
            return current;
          }
          if (kind === 'indestructibleTapThenTransformIfFourCreaturesInGy') {
            if (current.state.battlefield.includes(ctx.sourceOid)) {
              current = appendContinuousEffects(current, [
                addKeywordGrant(ctx.sourceOid, onlyObject(ctx.sourceOid), 'endOfTurn', ['indestructible']),
              ]);
              current = tapObject(current, ctx.sourceOid);
              const gyCreatures = playerOf(current.state, ctx.controller).graveyard.filter(
                (oid) => getObject(current.state, oid).card.kind === 'creature',
              ).length;
              if (gyCreatures >= 4) {
                const flipped = flippedPermanent(getObject(current.state, ctx.sourceOid));
                if (flipped !== null) {
                  current = replaceObject(current, ctx.sourceOid, flipped);
                }
              }
            }
            return current;
          }
          if (kind === 'ritualCounterDrawMillTransform') {
            current = drawCards(current, ctx.controller, 1);
            current = millN(current, ctx.controller, 1).trace;
            if (current.state.battlefield.includes(ctx.sourceOid)) {
              current = placeCounters(current, ctx.sourceOid, 'charge', 1);
              if (counterCount(getObject(current.state, ctx.sourceOid).counters, 'charge') >= 3) {
                current = removeAllCounters(current, ctx.sourceOid);
                const flipped = flippedPermanent(getObject(current.state, ctx.sourceOid));
                if (flipped !== null) {
                  current = replaceObject(current, ctx.sourceOid, flipped);
                }
              }
            }
            return current;
          }
          if (current.state.battlefield.includes(ctx.sourceOid)) {
            const flipped = flippedPermanent(getObject(current.state, ctx.sourceOid));
            if (flipped !== null) {
              current = replaceObject(current, ctx.sourceOid, flipped);
            }
          }
          return current;
        }
      }
    },
  },

  // -------------------------------------------------------------------------
  // 3. pareto36cActivatedDamageLifeAndStack
  // -------------------------------------------------------------------------
  pareto36cActivatedDamageLifeAndStack: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const t0 = ctx.target;
      const t0Oid = targetOidOf(t0);

      const computeAmount = (): number => {
        const mult = effect.multiplier ?? 1;
        switch (effect.amountSource) {
          case 'chosenX':
            return (ctx.x ?? 0) * mult;
          case 'removedCounters':
            return (ctx.removedCounterCount ?? ctx.x ?? 0) * mult;
          case 'sourcePower':
            return (powerOf(current.state, ctx.sourceOid) ?? 0) * mult;
          case 'sacrificedPower':
            return (ctx.referentPower ?? 0) * mult;
          case 'sacrificedHalfPower':
            return Math.floor((ctx.referentPower ?? 0) / 2);
          case 'sacrificedManaValue':
            return (ctx.referentManaValue ?? 0) * mult;
          case 'discardedManaValue':
            return (ctx.referentManaValue ?? 0) * mult;
          case 'subtypesYouControl':
            return (
              current.state.battlefield.filter(
                (oid) =>
                  controllerOf(current.state, oid) === ctx.controller &&
                  (effect.subtype === undefined || hasSubtype(current.state, oid, effect.subtype)),
              ).length * mult
            );
          case 'untappedSubtypeYouControl':
            return (
              current.state.battlefield.filter(
                (oid) =>
                  controllerOf(current.state, oid) === ctx.controller &&
                  !getObject(current.state, oid).tapped &&
                  (effect.subtype === undefined || hasSubtype(current.state, oid, effect.subtype)),
              ).length * mult
            );
          case 'revealedHandColorCount':
            return countHandCardsOfColor(current.state, ctx.controller, effect.revealHandColor) * mult;
          case 'battlefieldSubtypeCount':
            return (
              current.state.battlefield.filter(
                (oid) => effect.subtype === undefined || hasSubtype(current.state, oid, effect.subtype),
              ).length * mult
            );
          case 'sourceChargeCounters': {
            const src = tryObject(current.state, ctx.sourceOid);
            return (src !== undefined ? counterCount(src.counters, 'charge') : 0) * mult;
          }
          default:
            return (effect.amount ?? 1) * mult;
        }
      };

      switch (effect.mode) {
        case 'dealDamage': {
          const amt = computeAmount();
          if (effect.tapTargetFirst && t0Oid !== undefined && current.state.battlefield.includes(t0Oid)) {
            current = tapObject(current, t0Oid);
          }
          if (amt <= 0) return current;

          const scope = effect.damageScope ?? 'target';
          if (scope === 'eachCreatureAndPlayer') {
            const instances: DamageInstance[] = [];
            for (const oid of current.state.battlefield) {
              if (isCreatureObject(current.state, oid)) {
                instances.push(
                  mkDamageInstance(
                    current.state,
                    ctx.sourceOid,
                    ctx.controller,
                    { kind: 'permanent', oid },
                    amt,
                  ),
                );
              }
            }
            for (const p of [0, 1] as const) {
              instances.push(
                mkDamageInstance(
                  current.state,
                  ctx.sourceOid,
                  ctx.controller,
                  { kind: 'player', player: p },
                  amt,
                ),
              );
            }
            return applyDamage(current, instances);
          }

          if (scope === 'eachCreatureWithoutFlying') {
            const instances: DamageInstance[] = [];
            for (const oid of current.state.battlefield) {
              if (
                isCreatureObject(current.state, oid) &&
                !characteristicsOf(current.state, oid).keywords.includes('flying')
              ) {
                instances.push(
                  mkDamageInstance(
                    current.state,
                    ctx.sourceOid,
                    ctx.controller,
                    { kind: 'permanent', oid },
                    amt,
                  ),
                );
              }
            }
            return instances.length > 0 ? applyDamage(current, instances) : current;
          }

          if (scope === 'eachOpponent') {
            const opp = opponentOf(ctx.controller);
            current = applyDamage(current, [
              mkDamageInstance(
                current.state,
                ctx.sourceOid,
                ctx.controller,
                { kind: 'player', player: opp },
                amt,
              ),
            ]);
            if (effect.gainLifeEqual) current = gainLife(current, ctx.controller, amt, false);
            return current;
          }

          if (t0 === null) return current;
          const prevToughness =
            t0.kind === 'permanent' && current.state.battlefield.includes(t0.oid)
              ? toughnessOf(current.state, t0.oid)
              : undefined;
          const recipient: DamageInstance['recipient'] =
            t0.kind === 'player' ? { kind: 'player', player: t0.player } : { kind: 'permanent', oid: t0.oid };
          current = applyDamage(current, [
            mkDamageInstance(current.state, ctx.sourceOid, ctx.controller, recipient, amt),
          ]);
          if (effect.gainLifeEqual) {
            current = gainLife(current, ctx.controller, amt, false);
          }
          if (effect.goadTarget && t0Oid !== undefined && current.state.battlefield.includes(t0Oid)) {
            current = updateObject(current, t0Oid, { goadedUntilNextTurnBy: ctx.controller });
          }
          if (effect.drawIfExcessDamage && prevToughness !== undefined && amt > prevToughness) {
            current = drawCards(current, ctx.controller, 1);
          }
          return current;
        }

        case 'lifeDelta': {
          const lm = effect.lifeMode ?? 'gainLifeFixed';
          switch (lm) {
            case 'eachPlayerLosesPerControlledSubtype': {
              for (const p of [0, 1] as const) {
                const cnt = current.state.battlefield.filter(
                  (oid) =>
                    controllerOf(current.state, oid) === p &&
                    (effect.subtype === undefined || hasSubtype(current.state, oid, effect.subtype)),
                ).length;
                if (cnt > 0) current = loseLife(current, p, cnt);
              }
              return current;
            }
            case 'eachPlayerLosesPerBattlefieldSubtype': {
              const cnt = current.state.battlefield.filter(
                (oid) => effect.subtype === undefined || hasSubtype(current.state, oid, effect.subtype),
              ).length;
              if (cnt > 0) {
                current = loseLife(current, 0, cnt);
                current = loseLife(current, 1, cnt);
              }
              return current;
            }
            case 'targetLosesAndMillsPerControlledSubtype': {
              const targetPlayer = t0?.kind === 'player' ? t0.player : opponentOf(ctx.controller);
              const cnt = current.state.battlefield.filter(
                (oid) =>
                  controllerOf(current.state, oid) === ctx.controller &&
                  (effect.subtype === undefined || hasSubtype(current.state, oid, effect.subtype)),
              ).length;
              if (cnt > 0) {
                current = loseLife(current, targetPlayer, cnt);
                current = millN(current, targetPlayer, cnt).trace;
              }
              return current;
            }
            case 'eachOpponentLosesYouGainTotal': {
              const amt = effect.amount ?? 1;
              const opp = opponentOf(ctx.controller);
              current = loseLife(current, opp, amt);
              current = gainLife(current, ctx.controller, amt, false);
              return current;
            }
            case 'targetLosesAndYouGainDynamic': {
              const targetPlayer = t0?.kind === 'player' ? t0.player : opponentOf(ctx.controller);
              const amt = computeAmount();
              if (amt > 0) {
                current = loseLife(current, targetPlayer, amt);
                current = gainLife(current, ctx.controller, amt, false);
              }
              return current;
            }
            case 'gainLifePerRevealedColor': {
              const amt = computeAmount();
              return amt > 0 ? gainLife(current, ctx.controller, amt, false) : current;
            }
            case 'gainLifeFixed':
              return gainLife(current, ctx.controller, effect.amount ?? 1, false);
            case 'targetLosesLifeIfLegendaryAmass': {
              const targetPlayer = t0?.kind === 'player' ? t0.player : opponentOf(ctx.controller);
              return loseLife(current, targetPlayer, effect.amount ?? 1);
            }
            case 'drawXGainXAndCounters': {
              const targetPlayer = t0?.kind === 'player' ? t0.player : ctx.controller;
              const amt = computeAmount();
              if (amt > 0) {
                current = drawCards(current, targetPlayer, amt);
                current = gainLife(current, targetPlayer, amt, false);
                if (effect.putPlusOneCounters && current.state.battlefield.includes(ctx.sourceOid)) {
                  current = placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', amt);
                }
              }
              return current;
            }
          }
          return current;
        }

        case 'preventOrRedirectDamage': {
          if (effect.returnOppGyToHandFirst && t0Oid !== undefined) {
            const opp = opponentOf(ctx.controller);
            if (playerOf(current.state, opp).graveyard.includes(t0Oid)) {
              current = moveObject(current, t0Oid, 'hand');
            }
          }
          const pm = effect.preventMode ?? 'preventAllToTarget';
          const amt: number | 'all' = effect.amount !== undefined ? effect.amount : 'all';

          if (pm === 'preventNextToSelf') {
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
                toPermanent: ctx.sourceOid,
                toController: null,
                toPermanentCardType: null,
                fromSource: null,
                fromSpellSource: null,
                combatOnly: false,
              },
              modification: { kind: 'preventDamage', amount: amt },
            };
            return appendPreventionShield(current, shield);
          }

          if (pm === 'preventAllToTarget' && t0 !== null) {
            const shield: ReplacementEffect = {
              id: preventionEffectId(current.state.nextId),
              sourceOid: ctx.sourceOid,
              controller: ctx.controller,
              timestamp: current.state.nextId,
              duration: 'endOfTurn',
              selfReplacement: false,
              trigger: {
                kind: 'damage',
                toPlayer: t0.kind === 'player' ? t0.player : null,
                toPermanent: t0.kind === 'permanent' ? t0.oid : null,
                toController: null,
                toPermanentCardType: null,
                fromSource: null,
                fromSpellSource: null,
                combatOnly: false,
              },
              modification: { kind: 'preventDamage', amount: amt },
            };
            return appendPreventionShield(current, shield);
          }

          if (pm === 'preventAllCombatIfSharesColor' && t0Oid !== undefined) {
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
                fromSource: t0Oid,
                fromSpellSource: null,
                combatOnly: true,
              },
              modification: { kind: 'preventDamage', amount: 'all' },
            };
            return appendPreventionShield(current, shield);
          }

          const shield: ReplacementEffect = {
            id: preventionEffectId(current.state.nextId),
            sourceOid: ctx.sourceOid,
            controller: ctx.controller,
            timestamp: current.state.nextId,
            duration: 'endOfTurn',
            selfReplacement: false,
            trigger: {
              kind: 'damage',
              toPlayer:
                pm === 'preventNextFromChosenSource' || pm === 'redirectCombatUnblockedToSelf'
                  ? ctx.controller
                  : null,
              toPermanent: pm === 'redirectNextFromSelfToTarget' ? ctx.sourceOid : (t0Oid ?? null),
              toController: null,
              toPermanentCardType: null,
              fromSource: null,
              fromSpellSource: null,
              combatOnly: pm === 'redirectCombatUnblockedToSelf',
            },
            modification: { kind: 'preventDamage', amount: amt },
          };
          return appendPreventionShield(current, shield);
        }

        case 'stackAction': {
          const sm = effect.stackMode ?? 'counterSpell';
          const matchesSpell = (entry: GameState['stack'][number]): boolean => {
            if (entry.ability !== null) return false;
            const obj = tryObject(current.state, entry.oid);
            if (obj === undefined) return false;
            const f = effect.spellFilter ?? 'any';
            if (f === 'noncreature') return obj.card.kind !== 'creature';
            if (f === 'black') return obj.card.kind !== 'land' && obj.card.colors.includes('B');
            if (f === 'instantOrSorcery') return obj.card.kind === 'instant' || obj.card.kind === 'sorcery';
            if (f === 'artifact') {
              return (
                obj.card.kind === 'artifact' || (obj.card.kind === 'creature' && obj.card.artifact === true)
              );
            }
            return true;
          };

          if (sm === 'targetSpellCantBeCountered') {
            const idx = [...current.state.stack].reverse().findIndex((e) => matchesSpell(e));
            if (idx < 0) return current;
            const realIdx = current.state.stack.length - 1 - idx;
            const entry = current.state.stack[realIdx]!;
            return updateObject(current, entry.oid, { cantBeCountered: true });
          }

          if (sm === 'counterSpell' || sm === 'counterSpellUnlessPays' || sm === 'counterSpellOrAbility') {
            const idx = [...current.state.stack]
              .reverse()
              .findIndex((e) =>
                sm === 'counterSpellOrAbility' ? e.controller !== ctx.controller : matchesSpell(e),
              );
            if (idx < 0) return current;
            const realIdx = current.state.stack.length - 1 - idx;
            const entry = current.state.stack[realIdx]!;
            if (entry.ability === null) {
              const obj = tryObject(current.state, entry.oid);
              if (obj?.cantBeCountered) return current;
              current = moveObject(current, entry.oid, 'graveyard');
              if (effect.controllerDraws) {
                current = drawCards(current, entry.controller, 1);
              }
            } else {
              current = withState(current, {
                ...current.state,
                stack: current.state.stack.filter((_, i) => i !== realIdx),
              });
            }
            return current;
          }

          if (sm === 'copySpell') {
            const idx = [...current.state.stack]
              .reverse()
              .findIndex((e) => e.controller === ctx.controller && matchesSpell(e));
            if (idx < 0) return current;
            const realIdx = current.state.stack.length - 1 - idx;
            const entry = current.state.stack[realIdx]!;
            if (entry.ability !== null) return current;
            const orig = getObject(current.state, entry.oid);
            const copyOid = objectId(current.state.nextId);
            const copyObj: GameObject = {
              ...orig,
              oid: copyOid,
              controller: ctx.controller,
              owner: ctx.controller,
              token: true,
            };
            const copyEntry = { ...entry, oid: copyOid, controller: ctx.controller };
            return withState(current, {
              ...current.state,
              nextId: current.state.nextId + 1,
              objects: withObjects(current.state.objects, { [copyOid]: copyObj }),
              stack: [...current.state.stack, copyEntry],
            });
          }

          if (sm === 'copyAbility') {
            const idx = [...current.state.stack]
              .reverse()
              .findIndex((e) => e.controller === ctx.controller && e.ability !== null);
            if (idx < 0) return current;
            const realIdx = current.state.stack.length - 1 - idx;
            const entry = current.state.stack[realIdx]!;
            const times = effect.amountSource === 'chosenX' ? Math.max(1, ctx.x ?? 1) : 1;
            let state = current.state;
            for (let i = 0; i < times; i += 1) {
              const copyOid = objectId(state.nextId);
              state = {
                ...state,
                nextId: state.nextId + 1,
                stack: [...state.stack, { ...entry, oid: copyOid }],
              };
            }
            return withState(current, state);
          }

          return current;
        }

        case 'addActivatedMana': {
          const recipient = effect.choosePlayerAddsMana && t0?.kind === 'player' ? t0.player : ctx.controller;
          const kind = effect.manaKind ?? 'fixed';
          let count = 1;
          if (typeof effect.manaCount === 'number') {
            count = effect.manaCount;
          } else if (effect.manaCount === 'removedCountersPlusOne') {
            count = (ctx.removedCounterCount ?? ctx.x ?? 0) + 1;
          } else if (effect.manaCount === 'sacrificedManaValue') {
            count = ctx.referentManaValue ?? 0;
          } else if (effect.manaCount === 'revealedHandArtifactsTwice') {
            const arts = playerOf(current.state, ctx.controller).hand.filter((oid) => {
              const c = getObject(current.state, oid).card;
              return c.kind === 'artifact' || (c.kind === 'creature' && c.artifact === true);
            }).length;
            count = arts * 2;
          }

          if (kind === 'colorless') {
            return count > 0 ? addManaToPool(current, recipient, ctx.sourceOid, 'C', count) : current;
          }
          if (kind === 'fixed' && effect.manaColors !== undefined && effect.manaColors.length > 0) {
            for (const c of effect.manaColors) {
              current = addManaToPool(current, recipient, ctx.sourceOid, c, count);
            }
            return current;
          }
          const chosenColor: Color = effect.manaColors?.[0] ?? 'G';
          return count > 0 ? addManaToPool(current, recipient, ctx.sourceOid, chosenColor, count) : current;
        }

        case 'fightCreatures': {
          const tOids = resolvePluralTargets(ctx.target, ctx.multiTarget);
          const aOid = effect.fightMode === 'twoTargets' ? tOids[0] : ctx.sourceOid;
          const bOid = effect.fightMode === 'twoTargets' ? tOids[1] : tOids[0];
          if (
            aOid === undefined ||
            bOid === undefined ||
            !current.state.battlefield.includes(aOid) ||
            !current.state.battlefield.includes(bOid)
          ) {
            return current;
          }
          const pA = powerOf(current.state, aOid) ?? 0;
          const pB = powerOf(current.state, bOid) ?? 0;
          const instances: DamageInstance[] = [];
          if (pA > 0) {
            instances.push(
              mkDamageInstance(
                current.state,
                aOid,
                controllerOf(current.state, aOid),
                { kind: 'permanent', oid: bOid },
                pA,
              ),
            );
          }
          if (pB > 0) {
            instances.push(
              mkDamageInstance(
                current.state,
                bOid,
                controllerOf(current.state, bOid),
                { kind: 'permanent', oid: aOid },
                pB,
              ),
            );
          }
          if (instances.length > 0) current = applyDamage(current, instances);
          return current;
        }
      }
    },
  },

  // -------------------------------------------------------------------------
  // 4. pareto36cActivatedZoneTapAndCounters
  // -------------------------------------------------------------------------
  pareto36cActivatedZoneTapAndCounters: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const t0 = ctx.target;
      const tOids = resolvePluralTargets(ctx.target, ctx.multiTarget);
      const t0Oid = tOids[0];

      switch (effect.mode) {
        case 'tapOrUntap': {
          const op = effect.tapOp ?? 'tap';
          let targets: ObjectId[] = [];
          if (effect.massTapFilter === 'withoutFlying') {
            targets = current.state.battlefield.filter(
              (oid) =>
                isCreatureObject(current.state, oid) &&
                !characteristicsOf(current.state, oid).keywords.includes('flying'),
            );
          } else if (effect.massTapFilter === 'maxToughness') {
            const maxT = effect.maxToughness ?? 2;
            targets = current.state.battlefield.filter(
              (oid) =>
                isCreatureObject(current.state, oid) && (toughnessOf(current.state, oid) ?? 99) <= maxT,
            );
          } else {
            targets = tOids.filter(
              (oid) =>
                current.state.battlefield.includes(oid) &&
                (!effect.excludeSourceTarget || oid !== ctx.sourceOid),
            );
          }

          for (const oid of targets) {
            if (op === 'untap') {
              current = untapObject(current, oid);
            } else if (op === 'mayTapOrUntap') {
              const obj = getObject(current.state, oid);
              current = obj.tapped ? untapObject(current, oid) : tapObject(current, oid);
            } else {
              current = tapObject(current, oid);
            }
            if (effect.stunCounterOnBoth) {
              current = placeCounters(current, oid, 'stun', 1);
            }
          }
          if (effect.stunCounterOnBoth && current.state.battlefield.includes(ctx.sourceOid)) {
            current = placeCounters(current, ctx.sourceOid, 'stun', 1);
          }
          return current;
        }

        case 'countersAction': {
          if (effect.returnOppGyToHandFirst && t0Oid !== undefined) {
            const opp = opponentOf(ctx.controller);
            if (playerOf(current.state, opp).graveyard.includes(t0Oid)) {
              current = moveObject(current, t0Oid, 'hand');
            }
          }
          const op = effect.counterOp ?? 'putOnTarget';
          const counter: CounterKind = effect.counter ?? 'plusOnePlusOne';
          const cnt =
            effect.count === 'chosenX'
              ? (ctx.x ?? 0)
              : effect.count === 'planeswalkerTypes'
                ? current.state.battlefield.filter(
                    (oid) =>
                      controllerOf(current.state, oid) === ctx.controller &&
                      hasCardType(current.state, oid, 'planeswalker'),
                  ).length
                : (effect.count ?? 1);

          switch (op) {
            case 'putOnTarget': {
              const targetOid = effect.returnOppGyToHandFirst ? tOids[1] : t0Oid;
              if (targetOid !== undefined && current.state.battlefield.includes(targetOid) && cnt > 0) {
                current = placeCounters(current, targetOid, counter, cnt);
                if (
                  effect.ifSubtypeGrantKeyword !== undefined &&
                  hasSubtype(current.state, targetOid, effect.ifSubtypeGrantKeyword.subtype)
                ) {
                  current = appendContinuousEffects(current, [
                    addKeywordGrant(ctx.sourceOid, onlyObject(targetOid), 'endOfTurn', [
                      effect.ifSubtypeGrantKeyword.keyword,
                    ]),
                  ]);
                }
              }
              return current;
            }
            case 'putOnSelf': {
              if (current.state.battlefield.includes(ctx.sourceOid) && cnt > 0) {
                current = placeCounters(current, ctx.sourceOid, counter, cnt);
                if (effect.alsoGrantKeyword !== undefined) {
                  current = appendContinuousEffects(current, [
                    addKeywordGrant(ctx.sourceOid, onlyObject(ctx.sourceOid), 'endOfTurn', [
                      effect.alsoGrantKeyword,
                    ]),
                  ]);
                }
              }
              if (effect.alsoDraw !== undefined) {
                current = drawCards(current, ctx.controller, effect.alsoDraw);
              }
              return current;
            }
            case 'putOnSelfAndTarget': {
              if (current.state.battlefield.includes(ctx.sourceOid) && cnt > 0) {
                current = placeCounters(current, ctx.sourceOid, counter, cnt);
              }
              for (const oid of tOids) {
                if (current.state.battlefield.includes(oid) && cnt > 0) {
                  current = placeCounters(current, oid, counter, cnt);
                }
              }
              return current;
            }
            case 'putOnEachControlledMatching': {
              for (const oid of current.state.battlefield) {
                if (controllerOf(current.state, oid) !== ctx.controller) continue;
                const matchesType =
                  effect.matchingTypes !== undefined &&
                  effect.matchingTypes.every((t) => hasCardType(current.state, oid, t));
                const matchesSub =
                  effect.matchingSubtypes !== undefined &&
                  effect.matchingSubtypes.some((s) => hasSubtype(current.state, oid, s));
                if (matchesType || matchesSub) {
                  current = placeCounters(current, oid, counter, cnt);
                }
              }
              return current;
            }
            case 'putOnEachWithPlusOne': {
              for (const oid of current.state.battlefield) {
                if (
                  controllerOf(current.state, oid) === ctx.controller &&
                  isCreatureObject(current.state, oid) &&
                  counterCount(getObject(current.state, oid).counters, 'plusOnePlusOne') > 0
                ) {
                  current = placeCounters(current, oid, counter, cnt);
                }
              }
              return current;
            }
            case 'putOnEachEnteredThisTurn': {
              const turn = current.state.turn.number;
              for (const oid of current.state.battlefield) {
                if (
                  controllerOf(current.state, oid) === ctx.controller &&
                  isCreatureObject(current.state, oid) &&
                  getObject(current.state, oid).enteredTurn === turn
                ) {
                  current = placeCounters(current, oid, counter, cnt);
                }
              }
              return current;
            }
            case 'putOnEachTokenAndTrample': {
              const tokenOids: ObjectId[] = [];
              for (const oid of current.state.battlefield) {
                if (
                  controllerOf(current.state, oid) === ctx.controller &&
                  isCreatureObject(current.state, oid) &&
                  getObject(current.state, oid).token === true
                ) {
                  current = placeCounters(current, oid, 'plusOnePlusOne', cnt);
                  tokenOids.push(oid);
                }
              }
              if (tokenOids.length > 0) {
                current = appendContinuousEffects(current, [
                  addKeywordGrant(ctx.sourceOid, objectFilter({ oids: tokenOids }), 'endOfTurn', ['trample']),
                ]);
              }
              return current;
            }
            case 'putOnEachOtherControlled': {
              for (const oid of current.state.battlefield) {
                if (
                  oid !== ctx.sourceOid &&
                  controllerOf(current.state, oid) === ctx.controller &&
                  isCreatureObject(current.state, oid)
                ) {
                  current = placeCounters(current, oid, counter, cnt);
                }
              }
              return current;
            }
            case 'removeAllAndPutX': {
              if (!current.state.battlefield.includes(ctx.sourceOid)) return current;
              const existing = counterCount(getObject(current.state, ctx.sourceOid).counters, counter);
              if (existing > 0) {
                current = removeCounters(current, ctx.sourceOid, counter, existing).trace;
              }
              if (cnt > 0) {
                current = placeCounters(current, ctx.sourceOid, counter, cnt);
              }
              return current;
            }
            case 'moveOneBetweenTargets': {
              const fromOid = tOids[0];
              const toOid = tOids[1];
              if (
                fromOid === undefined ||
                toOid === undefined ||
                !current.state.battlefield.includes(fromOid) ||
                !current.state.battlefield.includes(toOid)
              ) {
                return current;
              }
              const fromObj = getObject(current.state, fromOid);
              const kind = Object.entries(fromObj.counters).find(([, n]) => (n ?? 0) > 0)?.[0] as
                CounterKind | undefined;
              if (kind !== undefined) {
                current = removeCounters(current, fromOid, kind, 1).trace;
                current = placeCounters(current, toOid, kind, 1);
              }
              return current;
            }
            case 'moveUniqueKindsToSelf': {
              if (
                t0Oid === undefined ||
                !current.state.battlefield.includes(t0Oid) ||
                !current.state.battlefield.includes(ctx.sourceOid)
              ) {
                return current;
              }
              const srcObj = getObject(current.state, ctx.sourceOid);
              const fromObj = getObject(current.state, t0Oid);
              for (const [k, n] of Object.entries(fromObj.counters)) {
                const ck = k as CounterKind;
                if ((n ?? 0) > 0 && counterCount(srcObj.counters, ck) === 0) {
                  current = removeCounters(current, t0Oid, ck, 1).trace;
                  current = placeCounters(current, ctx.sourceOid, ck, 1);
                }
              }
              return current;
            }
            case 'adapt': {
              if (!current.state.battlefield.includes(ctx.sourceOid)) return current;
              if (counterCount(getObject(current.state, ctx.sourceOid).counters, 'plusOnePlusOne') === 0) {
                current = placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', cnt);
              }
              return current;
            }
            case 'proliferate': {
              for (let i = 0; i < cnt; i += 1) {
                for (const oid of current.state.battlefield) {
                  if (controllerOf(current.state, oid) !== ctx.controller) continue;
                  const obj = getObject(current.state, oid);
                  for (const [k, n] of Object.entries(obj.counters)) {
                    if ((n ?? 0) > 0) {
                      current = placeCounters(current, oid, k as CounterKind, 1);
                    }
                  }
                }
              }
              return current;
            }
            case 'suspectOrCounter': {
              if (!current.state.battlefield.includes(ctx.sourceOid)) return current;
              const obj = getObject(current.state, ctx.sourceOid);
              if (obj.suspected) {
                current = placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', 1);
              } else {
                current = updateObject(current, ctx.sourceOid, { suspected: true });
              }
              return current;
            }
            case 'untilEotCreaturesEnterWithCounter':
              return current;
            case 'addOrRemoveTimeCounter': {
              if (t0Oid === undefined) return current;
              const obj = tryObject(current.state, t0Oid);
              if (obj !== undefined && counterCount(obj.counters, 'time') > 0) {
                current = removeCounters(current, t0Oid, 'time', 1).trace;
              }
              return current;
            }
          }
          return current;
        }

        case 'drawLootOrLibrary': {
          const op = effect.libraryOp ?? 'drawCards';
          const cnt = typeof effect.count === 'number' ? effect.count : (ctx.x ?? 1);
          switch (op) {
            case 'drawCards':
              return drawCards(current, ctx.controller, cnt);
            case 'drawPerDiscardedThisTurn': {
              const turn = current.state.turn.number;
              const disc = playerOf(current.state, ctx.controller).graveyard.filter((oid) => {
                const info = getObject(current.state, oid).putIntoGraveyardFromZoneTurn;
                return info !== undefined && info.turn === turn && info.from === 'hand';
              }).length;
              return drawCards(current, ctx.controller, Math.max(1, disc));
            }
            case 'drawPerNontokenEnteredThisTurn': {
              const turn = current.state.turn.number;
              const n = current.state.battlefield.filter(
                (oid) =>
                  controllerOf(current.state, oid) === ctx.controller &&
                  getObject(current.state, oid).token !== true &&
                  getObject(current.state, oid).enteredTurn === turn,
              ).length;
              return n > 0 ? drawCards(current, ctx.controller, n) : current;
            }
            case 'drawLoseLifeWinIfEmpty': {
              current = drawCards(current, ctx.controller, 1);
              current = loseLife(current, ctx.controller, 1);
              return current;
            }
            case 'drawAndScry':
              return drawCards(current, ctx.controller, 1);
            case 'drawThenPutOnTop': {
              current = drawCards(current, ctx.controller, cnt);
              const hand = playerOf(current.state, ctx.controller).hand;
              if (hand.length > 0) {
                current = putOnLibrary(current, hand[hand.length - 1]!, 'top');
              }
              return current;
            }
            case 'eachPlayerMayDrawAndGainLife': {
              for (const p of [0, 1] as const) {
                if (playerOf(current.state, p).library.length > 0) {
                  current = drawCards(current, p, 1);
                  current = gainLife(current, p, 1, false);
                }
              }
              return current;
            }
            case 'lootWithBonus': {
              const p = t0?.kind === 'player' ? t0.player : ctx.controller;
              current = drawCards(current, p, 1);
              const hand = playerOf(current.state, p).hand;
              if (hand.length > 0) {
                const discOid = hand[hand.length - 1]!;
                const discCard = getObject(current.state, discOid).card;
                current = moveObject(current, discOid, 'graveyard');
                if (
                  effect.bonusMode === 'instantOrSorceryDrain' &&
                  (discCard.kind === 'instant' || discCard.kind === 'sorcery')
                ) {
                  current = loseLife(current, opponentOf(ctx.controller), 1);
                  current = gainLife(current, ctx.controller, 1, false);
                } else if (
                  effect.bonusMode === 'artifactUntapSelf' &&
                  (discCard.kind === 'artifact' ||
                    (discCard.kind === 'creature' && discCard.artifact === true)) &&
                  current.state.battlefield.includes(ctx.sourceOid)
                ) {
                  current = untapObject(current, ctx.sourceOid);
                }
              }
              return current;
            }
            case 'targetPlayerRevealsTop':
              return current;
            case 'revealTopIfFilterDraw': {
              const lib = playerOf(current.state, ctx.controller).library;
              if (
                lib.length > 0 &&
                cardMatchesFilter(getObject(current.state, lib[0]!).card, effect.cardFilter)
              ) {
                current = drawCards(current, ctx.controller, 1);
              }
              return current;
            }
            case 'revealTopIfFilterHandOrGy':
            case 'revealTopIfChosenSubtypeHandOrGy': {
              const lib = playerOf(current.state, ctx.controller).library;
              if (lib.length === 0) return current;
              const top = lib[0]!;
              const matches = cardMatchesFilter(getObject(current.state, top).card, effect.cardFilter);
              return moveObject(current, top, matches ? 'hand' : 'graveyard');
            }
            case 'revealTopIfFilterBfOrGy': {
              const lib = playerOf(current.state, ctx.controller).library;
              if (lib.length === 0) return current;
              const top = lib[0]!;
              const matches = cardMatchesFilter(getObject(current.state, top).card, effect.cardFilter);
              return moveObject(current, top, matches ? 'battlefield' : 'graveyard');
            }
            case 'exileTopIfLandDebuffElsePump': {
              const lib = playerOf(current.state, ctx.controller).library;
              if (lib.length === 0) return current;
              const top = lib[0]!;
              const isLand = getObject(current.state, top).card.kind === 'land';
              current = moveObject(current, top, 'exile');
              if (current.state.battlefield.includes(ctx.sourceOid)) {
                current = appendContinuousEffects(current, [
                  (id, timestamp): PtModEffect => ({
                    id,
                    timestamp,
                    kind: 'ptMod',
                    layer: '7c',
                    sourceOid: ctx.sourceOid,
                    duration: 'endOfTurn',
                    affects: onlyObject(ctx.sourceOid),
                    enabledWhile: null,
                    power: isLand ? -4 : 2,
                    toughness: 0,
                  }),
                ]);
              }
              return current;
            }
            case 'revealUntilNonlandPumpByMv': {
              const lib = [...playerOf(current.state, ctx.controller).library];
              let mv = 0;
              const revealed: ObjectId[] = [];
              for (const oid of lib) {
                revealed.push(oid);
                const c = getObject(current.state, oid).card;
                if (c.kind !== 'land') {
                  mv = cardManaValue(c);
                  break;
                }
              }
              for (const oid of revealed) {
                current = putOnLibrary(current, oid, 'bottom');
              }
              if (mv > 0 && current.state.battlefield.includes(ctx.sourceOid)) {
                current = appendContinuousEffects(current, [
                  (id, timestamp): PtModEffect => ({
                    id,
                    timestamp,
                    kind: 'ptMod',
                    layer: '7c',
                    sourceOid: ctx.sourceOid,
                    duration: 'endOfTurn',
                    affects: onlyObject(ctx.sourceOid),
                    enabledWhile: null,
                    power: mv,
                    toughness: 0,
                  }),
                ]);
              }
              return current;
            }
            case 'revealUntilMatchingCastFree': {
              const lib = [...playerOf(current.state, ctx.controller).library];
              const missed: ObjectId[] = [];
              let found: ObjectId | undefined;
              for (const oid of lib) {
                const c = getObject(current.state, oid).card;
                if (cardMatchesFilter(c, effect.cardFilter)) {
                  found = oid;
                  break;
                }
                missed.push(oid);
              }
              if (found !== undefined) {
                const c = getObject(current.state, found).card;
                current = moveObject(
                  current,
                  found,
                  c.kind === 'creature' || c.kind === 'artifact' || c.kind === 'enchantment'
                    ? 'battlefield'
                    : 'hand',
                );
              }
              for (const oid of missed) {
                current = putOnLibrary(current, oid, 'bottom');
              }
              return current;
            }
            case 'revealUntilMatchingBfAndSelfDamage': {
              const lib = [...playerOf(current.state, ctx.controller).library];
              const missed: ObjectId[] = [];
              let found: ObjectId | undefined;
              let revealedCount = 0;
              for (const oid of lib) {
                revealedCount += 1;
                const c = getObject(current.state, oid).card;
                if (cardMatchesFilter(c, effect.cardFilter)) {
                  found = oid;
                  break;
                }
                missed.push(oid);
              }
              if (found !== undefined) {
                current = moveObject(current, found, 'battlefield');
              }
              for (const oid of missed) {
                current = putOnLibrary(current, oid, 'bottom');
              }
              if (revealedCount > 0) {
                current = applyDamage(current, [
                  mkDamageInstance(
                    current.state,
                    ctx.sourceOid,
                    ctx.controller,
                    { kind: 'player', player: ctx.controller },
                    revealedCount,
                  ),
                ]);
              }
              return current;
            }
            case 'lookTopCards':
            case 'lookTopReorderBySubtypeCount':
              return current;
            case 'exileTopPlayable': {
              const lib = playerOf(current.state, ctx.controller).library;
              const n = typeof effect.count === 'number' ? effect.count : 1;
              for (let i = 0; i < n && i < lib.length; i += 1) {
                const top = playerOf(current.state, ctx.controller).library[0];
                if (top === undefined) break;
                const card = getObject(current.state, top).card;
                current = moveObject(current, top, 'exile');
                if (effect.bonusMode === 'nonlandDealMvDamage' && card.kind !== 'land' && t0 !== null) {
                  const mv = cardManaValue(card);
                  if (mv > 0) {
                    const recipient: DamageInstance['recipient'] =
                      t0.kind === 'player'
                        ? { kind: 'player', player: t0.player }
                        : { kind: 'permanent', oid: t0.oid };
                    current = applyDamage(current, [
                      mkDamageInstance(current.state, ctx.sourceOid, ctx.controller, recipient, mv),
                    ]);
                  }
                }
              }
              return current;
            }
            case 'millTargetByDefenderCount': {
              const targetPlayer = t0?.kind === 'player' ? t0.player : opponentOf(ctx.controller);
              const defCount = current.state.battlefield.filter(
                (oid) =>
                  controllerOf(current.state, oid) === ctx.controller &&
                  isCreatureObject(current.state, oid) &&
                  characteristicsOf(current.state, oid).keywordAbilities.some((ka) => ka.kind === 'defender'),
              ).length;
              return defCount > 0 ? millN(current, targetPlayer, defCount).trace : current;
            }
            case 'millSelfIfLandUnblockable': {
              const { trace: afterMill, milled } = millN(current, ctx.controller, 1);
              current = afterMill;
              if (
                milled.length > 0 &&
                getObject(current.state, milled[0]!).card.kind === 'land' &&
                current.state.battlefield.includes(ctx.sourceOid)
              ) {
                current = appendContinuousEffects(current, [
                  mkAbilityEffect(ctx.sourceOid, onlyObject(ctx.sourceOid), 'endOfTurn', {
                    addAbilities: [
                      {
                        kind: 'static',
                        scope: 'self',
                        subtype: null,
                        modification: { kind: 'cantBeBlocked' },
                      },
                    ],
                  }),
                ]);
              }
              return current;
            }
            case 'millAndPickToHand': {
              const { trace: afterMill, milled } = millN(current, ctx.controller, cnt);
              current = afterMill;
              const pick = milled.find((oid) =>
                cardMatchesFilter(getObject(current.state, oid).card, effect.cardFilter),
              );
              if (pick !== undefined) {
                current = moveObject(current, pick, 'hand');
              }
              return current;
            }
            case 'bottomToGyIfCreatureBf': {
              const lib = playerOf(current.state, ctx.controller).library;
              if (lib.length === 0) return current;
              const bottom = lib[lib.length - 1]!;
              current = moveObject(current, bottom, 'graveyard');
              const c = getObject(current.state, bottom).card;
              const srcP = powerOf(current.state, ctx.sourceOid) ?? 0;
              if (c.kind === 'creature' && c.power <= srcP) {
                current = moveObject(current, bottom, 'battlefield');
              }
              return current;
            }
            case 'surveilRevealArtifactDrawOrCounters': {
              const lib = playerOf(current.state, ctx.controller).library;
              if (lib.length > 0) {
                const topCard = getObject(current.state, lib[0]!).card;
                if (
                  topCard.kind === 'artifact' ||
                  (topCard.kind === 'creature' && topCard.artifact === true)
                ) {
                  return drawCards(current, ctx.controller, 1);
                }
              }
              if (current.state.battlefield.includes(ctx.sourceOid)) {
                current = placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', 2);
              }
              return current;
            }
            case 'surveilOrDraw':
              return current;
            case 'exileTopLandHandElseStudyCounter': {
              const lib = playerOf(current.state, ctx.controller).library;
              if (lib.length === 0) return current;
              const top = lib[0]!;
              const c = getObject(current.state, top).card;
              current = moveObject(current, top, 'exile');
              if (c.kind === 'land') {
                current = moveObject(current, top, 'hand');
              }
              return current;
            }
          }
          return current;
        }

        case 'searchLibrary': {
          const lib = playerOf(current.state, ctx.controller).library;
          const found = lib.find((oid) => {
            const c = getObject(current.state, oid).card;
            if (effect.searchCardName !== undefined) return c.name === effect.searchCardName;
            return cardMatchesFilter(c, effect.searchFilter);
          });
          if (found !== undefined) {
            const dest = effect.searchDestination ?? 'hand';
            if (dest === 'battlefield' || dest === 'battlefieldTapped') {
              current = moveObject(current, found, 'battlefield');
              if (dest === 'battlefieldTapped') current = tapObject(current, found);
            } else if (dest === 'battlefieldTappedIfOppMoreLandsElseHand') {
              const opp = opponentOf(ctx.controller);
              const myLands = current.state.battlefield.filter(
                (oid) =>
                  controllerOf(current.state, oid) === ctx.controller &&
                  hasCardType(current.state, oid, 'land'),
              ).length;
              const oppLands = current.state.battlefield.filter(
                (oid) => controllerOf(current.state, oid) === opp && hasCardType(current.state, oid, 'land'),
              ).length;
              if (oppLands > myLands) {
                current = moveObject(current, found, 'battlefield');
                current = tapObject(current, found);
              } else {
                current = moveObject(current, found, 'hand');
              }
            } else {
              current = moveObject(current, found, 'hand');
            }
          }
          return shuffleLibrary(current, ctx.controller);
        }

        case 'bounceOrTuck': {
          const op = effect.bounceOp ?? 'bounceTarget';
          switch (op) {
            case 'bounceTarget':
              for (const oid of tOids) {
                if (current.state.battlefield.includes(oid)) current = moveObject(current, oid, 'hand');
              }
              return current;
            case 'bounceSelfAndTarget':
              if (current.state.battlefield.includes(ctx.sourceOid)) {
                current = moveObject(current, ctx.sourceOid, 'hand');
              }
              for (const oid of tOids) {
                if (current.state.battlefield.includes(oid)) current = moveObject(current, oid, 'hand');
              }
              return current;
            case 'putSelfOnTopOfLibrary':
              return current.state.battlefield.includes(ctx.sourceOid)
                ? putOnLibrary(current, ctx.sourceOid, 'top')
                : current;
            case 'putSelfThirdFromTop':
              return putOnLibrary(current, ctx.sourceOid, 'top');
            case 'putTargetGyOnBottom':
              return t0Oid !== undefined ? putOnLibrary(current, t0Oid, 'bottom') : current;
            case 'shuffleSelfAndDraw': {
              const owner = tryObject(current.state, ctx.sourceOid)?.owner ?? ctx.controller;
              if (current.state.battlefield.includes(ctx.sourceOid)) {
                current = putOnLibrary(current, ctx.sourceOid, 'top');
                current = shuffleLibrary(current, owner);
              }
              return drawCards(current, owner, typeof effect.count === 'number' ? effect.count : 3);
            }
            case 'shuffleSelfAndTarget': {
              const owners = new Set<PlayerId>();
              for (const oid of [ctx.sourceOid, ...tOids]) {
                if (current.state.battlefield.includes(oid)) {
                  const own = getObject(current.state, oid).owner;
                  owners.add(own);
                  current = putOnLibrary(current, oid, 'top');
                }
              }
              for (const own of owners) current = shuffleLibrary(current, own);
              return current;
            }
          }
          return current;
        }

        case 'reanimateOrPutFromZone': {
          const op = effect.reanimateOp ?? 'returnTargetGyToBf';
          switch (op) {
            case 'returnTargetGyToBf': {
              if (t0Oid === undefined) return current;
              current = moveObject(current, t0Oid, 'battlefield', { controller: ctx.controller });
              if (effect.tapped) current = tapObject(current, t0Oid);
              if (effect.finalityCounter) current = placeCounters(current, t0Oid, 'finality', 1);
              if (effect.plusOneCounters !== undefined) {
                current = placeCounters(current, t0Oid, 'plusOnePlusOne', effect.plusOneCounters);
              }
              if (effect.gainHaste) {
                current = appendContinuousEffects(current, [
                  addKeywordGrant(ctx.sourceOid, onlyObject(t0Oid), 'endOfTurn', ['haste']),
                ]);
              }
              const card = getObject(current.state, t0Oid).card;
              if (card.kind === 'enchantment' && card.aura !== null) {
                const host = current.state.battlefield.find(
                  (oid) =>
                    controllerOf(current.state, oid) === ctx.controller &&
                    isCreatureObject(current.state, oid),
                );
                if (host !== undefined) current = attachAuraTo(current, t0Oid, host);
              }
              if (effect.millTargetX && (ctx.x ?? 0) > 0) {
                current = millN(current, opponentOf(ctx.controller), ctx.x ?? 0).trace;
              }
              return current;
            }
            case 'returnTargetGyToHand':
              return t0Oid !== undefined ? moveObject(current, t0Oid, 'hand') : current;
            case 'returnSelfFromGy': {
              const dest = effect.searchDestination === 'hand' ? 'hand' : 'battlefield';
              current = moveObject(current, ctx.sourceOid, dest);
              if (dest === 'battlefield') {
                if (effect.tapped || effect.tappedAndAttacking) current = tapObject(current, ctx.sourceOid);
                if (effect.finalityCounter) current = placeCounters(current, ctx.sourceOid, 'finality', 1);
                if (effect.plusOneCounters !== undefined) {
                  current = placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', effect.plusOneCounters);
                }
                if (effect.sacrificeCreatureAfter) {
                  const sac = current.state.battlefield.find(
                    (oid) =>
                      controllerOf(current.state, oid) === ctx.controller &&
                      isCreatureObject(current.state, oid),
                  );
                  if (sac !== undefined) current = sacrificePermanent(current, sac, ctx.controller);
                }
              }
              return current;
            }
            case 'putFromHandToBf': {
              const hand = playerOf(current.state, ctx.controller).hand;
              const match = hand.find((oid) =>
                cardMatchesFilter(getObject(current.state, oid).card, effect.cardFilter),
              );
              if (match !== undefined) {
                current = moveObject(current, match, 'battlefield');
                if (effect.tapped) current = tapObject(current, match);
                if (effect.gainHaste) {
                  current = appendContinuousEffects(current, [
                    addKeywordGrant(ctx.sourceOid, onlyObject(match), 'endOfTurn', ['haste']),
                  ]);
                }
                if (effect.sacrificeAtEndStep) {
                  const sourceCard = ctx.sourceCard ?? tryObject(current.state, ctx.sourceOid)?.card;
                  current = scheduleTokenDeparture(
                    current,
                    {
                      sourceOid: ctx.sourceOid,
                      sourceCard,
                      sourceAbilityIndex: 0,
                      controller: ctx.controller,
                    },
                    { action: 'sacrifice', when: 'nextEndStep' },
                    [match],
                  );
                }
              }
              return current;
            }
            case 'putLandFromHandRepeatIfEight': {
              const step = (tr: Trace): Trace => {
                let c = drawCards(tr, ctx.controller, 1);
                const land = playerOf(c.state, ctx.controller).hand.find(
                  (oid) => getObject(c.state, oid).card.kind === 'land',
                );
                if (land !== undefined) {
                  c = moveObject(c, land, 'battlefield');
                  c = tapObject(c, land);
                }
                return c;
              };
              current = step(current);
              const lands = current.state.battlefield.filter(
                (oid) =>
                  controllerOf(current.state, oid) === ctx.controller &&
                  hasCardType(current.state, oid, 'land'),
              ).length;
              if (lands >= 8) current = step(current);
              return current;
            }
            case 'castTargetGyThisTurn':
              return current;
            case 'castLinkedExileFree': {
              const wantMv = ctx.x;
              const match = (ctx.sourceLinkedExile ?? []).find((ref) => {
                const obj = tryObject(current.state, ref.oid);
                if (obj === undefined || obj.zone !== 'exile') return false;
                return wantMv === null || cardManaValue(obj.card) === wantMv;
              });
              if (match !== undefined) {
                const c = getObject(current.state, match.oid).card;
                current = moveObject(
                  current,
                  match.oid,
                  c.kind === 'creature' || c.kind === 'artifact' || c.kind === 'enchantment'
                    ? 'battlefield'
                    : 'graveyard',
                );
              }
              return current;
            }
            case 'putTopGyCreatureOnTopOfLibrary': {
              const p = t0?.kind === 'player' ? t0.player : ctx.controller;
              const gy = playerOf(current.state, p).graveyard;
              if (gy.length > 0) {
                const top = gy[gy.length - 1]!;
                if (getObject(current.state, top).card.kind === 'creature') {
                  current = putOnLibrary(current, top, 'top');
                }
              }
              return current;
            }
            case 'nextSpellPayLifeInstead':
              return current;
          }
          return current;
        }

        case 'exileDestroyOrControl': {
          const op = effect.exileOp ?? 'destroyTarget';
          switch (op) {
            case 'exileSelfAndTarget':
              if (current.state.battlefield.includes(ctx.sourceOid)) {
                current = moveObject(current, ctx.sourceOid, 'exile');
              }
              for (const oid of tOids) {
                if (current.state.battlefield.includes(oid)) current = moveObject(current, oid, 'exile');
              }
              return current;
            case 'exileAllMatching': {
              const toExile = current.state.battlefield.filter((oid) => {
                if (!isCreatureObject(current.state, oid)) return false;
                if (effect.filterColors !== undefined && effect.filterColors.length > 0) {
                  const cols = characteristicsOf(current.state, oid).colors;
                  return effect.filterColors.some((c) => cols.includes(c));
                }
                return true;
              });
              for (const oid of toExile) current = moveObject(current, oid, 'exile');
              return current;
            }
            case 'exileUpToXFromGy': {
              for (const oid of tOids) {
                current = moveObject(current, oid, 'exile');
              }
              return current;
            }
            case 'blinkSelf':
              if (current.state.battlefield.includes(ctx.sourceOid)) {
                current = moveObject(current, ctx.sourceOid, 'exile');
                current = moveObject(current, ctx.sourceOid, 'battlefield');
              }
              return current;
            case 'blinkSelfFaceDown':
              if (current.state.battlefield.includes(ctx.sourceOid)) {
                current = moveObject(current, ctx.sourceOid, 'exile');
                current = moveObject(current, ctx.sourceOid, 'battlefield');
                current = updateObject(current, ctx.sourceOid, { faceDown: true });
              }
              return current;
            case 'blinkTargetEndStep':
              if (t0Oid !== undefined && current.state.battlefield.includes(t0Oid)) {
                current = moveObject(current, t0Oid, 'exile');
                current = moveObject(current, t0Oid, 'battlefield');
              }
              return current;
            case 'blinkSacrificedEndStep': {
              const sacOid = ctx.paidSacrificeGraveyardCard?.oid;
              if (sacOid !== undefined) {
                current = moveObject(current, sacOid, 'battlefield');
              }
              return current;
            }
            case 'destroyTarget':
              for (const oid of tOids) {
                if (current.state.battlefield.includes(oid)) {
                  current = destroyPermanent(current, oid, 'destroyEffect');
                }
              }
              return current;
            case 'destroySelfAndTarget':
              if (current.state.battlefield.includes(ctx.sourceOid)) {
                current = destroyPermanent(current, ctx.sourceOid, 'destroyEffect');
              }
              for (const oid of tOids) {
                if (current.state.battlefield.includes(oid)) {
                  current = destroyPermanent(current, oid, 'destroyEffect');
                }
              }
              return current;
            case 'destroyAllMatchingMvLeX': {
              const maxMv = ctx.x ?? 0;
              const types = effect.matchingTypes ?? ['artifact'];
              const victims = current.state.battlefield.filter((oid) => {
                if (!types.some((t) => hasCardType(current.state, oid, t))) return false;
                return cardManaValue(getObject(current.state, oid).card) <= maxMv;
              });
              for (const oid of victims) current = destroyPermanent(current, oid, 'destroyEffect');
              return current;
            }
            case 'oppLostLifeSacGreatestPower': {
              const opp = opponentOf(ctx.controller);
              const oppCreatures = current.state.battlefield.filter(
                (oid) => controllerOf(current.state, oid) === opp && isCreatureObject(current.state, oid),
              );
              if (oppCreatures.length > 0) {
                let best = oppCreatures[0]!;
                let bestP = powerOf(current.state, best) ?? -99;
                for (const oid of oppCreatures.slice(1)) {
                  const p = powerOf(current.state, oid) ?? -99;
                  if (p > bestP) {
                    best = oid;
                    bestP = p;
                  }
                }
                current = sacrificePermanent(current, best, opp);
              }
              return current;
            }
            case 'flipCoinDestroyOrSac': {
              const win = (current.state.nextId + current.state.turn.number) % 2 === 0;
              if (win && t0Oid !== undefined && current.state.battlefield.includes(t0Oid)) {
                current = destroyPermanent(current, t0Oid, 'destroyEffect');
                if (current.state.battlefield.includes(ctx.sourceOid)) {
                  current = untapObject(current, ctx.sourceOid);
                }
              } else if (!win && current.state.battlefield.includes(ctx.sourceOid)) {
                current = sacrificePermanent(current, ctx.sourceOid, ctx.controller);
              }
              return current;
            }
            case 'gainControlIndefinite':
            case 'threatenTarget': {
              if (t0Oid === undefined || !current.state.battlefield.includes(t0Oid)) return current;
              const dur: EffectDuration = op === 'threatenTarget' ? 'endOfTurn' : 'whileSubjectRemains';
              if (op === 'threatenTarget') current = untapObject(current, t0Oid);
              const builders: ((
                id: ReturnType<typeof continuousEffectId>,
                timestamp: number,
              ) => ContinuousEffect)[] = [
                (id, timestamp): ControlEffect => ({
                  id,
                  timestamp,
                  kind: 'control',
                  layer: '2',
                  sourceOid: ctx.sourceOid,
                  duration: dur,
                  affects: onlyObject(t0Oid),
                  enabledWhile: null,
                  controller: ctx.controller,
                }),
              ];
              if (op === 'threatenTarget') {
                builders.push(addKeywordGrant(ctx.sourceOid, onlyObject(t0Oid), 'endOfTurn', ['haste']));
              }
              return appendContinuousEffects(current, builders);
            }
            case 'exchangeControlWithSelf': {
              if (
                t0Oid === undefined ||
                !current.state.battlefield.includes(t0Oid) ||
                !current.state.battlefield.includes(ctx.sourceOid)
              ) {
                return current;
              }
              const myCtrl = controllerOf(current.state, ctx.sourceOid);
              const theirCtrl = controllerOf(current.state, t0Oid);
              if (myCtrl === theirCtrl) return current;
              return appendContinuousEffects(current, [
                (id, timestamp): ControlEffect => ({
                  id,
                  timestamp,
                  kind: 'control',
                  layer: '2',
                  sourceOid: ctx.sourceOid,
                  duration: 'whileSubjectRemains',
                  affects: onlyObject(ctx.sourceOid),
                  enabledWhile: null,
                  controller: theirCtrl,
                }),
                (id, timestamp): ControlEffect => ({
                  id,
                  timestamp,
                  kind: 'control',
                  layer: '2',
                  sourceOid: ctx.sourceOid,
                  duration: 'whileSubjectRemains',
                  affects: onlyObject(t0Oid),
                  enabledWhile: null,
                  controller: myCtrl,
                }),
              ]);
            }
            case 'attachEquipmentToCreature': {
              const eqOid = tOids[0];
              const hostOid = tOids[1];
              if (
                eqOid !== undefined &&
                hostOid !== undefined &&
                current.state.battlefield.includes(eqOid) &&
                current.state.battlefield.includes(hostOid)
              ) {
                return attachEquipmentByEffect(current, eqOid, hostOid);
              }
              return current;
            }
            case 'ventureIntoDungeon':
              return current;
            case 'flipCoinPhaseOutOrSac': {
              const win = (current.state.nextId + current.state.turn.number) % 2 === 0;
              if (!win && current.state.battlefield.includes(ctx.sourceOid)) {
                current = sacrificePermanent(current, ctx.sourceOid, ctx.controller);
              }
              return current;
            }
          }
        }
      }
    },
  },
};
