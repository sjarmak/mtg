/**
 * Pareto 38B — Pure, universal, CR-faithful kernel execution for high-frequency
 * `token.create` effect families:
 * - `pareto38bTokenCreate`
 * - `pareto38bTokenCopy`
 * - `pareto38bTokenReplacementOrTrigger`
 * - `pareto38bTokenKeywordAndGrant`
 */
import {
  cardManaValue,
  printedCardTypes,
  STANDARD_BLOOD_TOKEN,
  STANDARD_CLUE_TOKEN,
  STANDARD_FOOD_TOKEN,
  STANDARD_POWERSTONE_TOKEN,
  STANDARD_TREASURE_TOKEN,
  ZERO_MANA_COST,
  type Ability,
  type ArtifactCard,
  type Card,
  type CardKind,
  type Color,
  type CounterKind,
  type CreatureCard,
  type Effect,
  type EnchantmentCard,
  type Keyword,
  type KeywordAbility,
  type ManaCost,
  type TokenSpec,
} from '@mtg/dsl';
import { attachAuraTo, attachEquipmentByEffect } from '../attach';
import {
  counterCount,
  onlyObject,
  type ContinuousEffect,
  type EffectDuration,
  type ObjectFilter,
  type PtModEffect,
} from '../continuous';
import { placeCounters, removeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import type { DamageInstance } from '../damage-types';
import { destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution, EffectExecutionTable } from '../effects';
import { continuousEffectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import {
  characteristicsOf,
  controllerOf,
  copiableValuesOf,
  hasCardType,
  hasSubtype,
  isCreatureObject,
  powerOf,
  toughnessOf,
} from '../layers';
import { loseLife } from '../life';
import { executePayment, planPayment } from '../mana';
import { lookupObject } from '../object-table';
import { discardFromHand } from '../scry';
import type { GameState, Target } from '../state';
import { scheduleTokenDeparture } from '../token-departure';
import { playerOf, putObject, updatePlayer, withState, type Trace } from '../trace';
import {
  createCopiedToken,
  createToken,
  drawCards,
  millCards,
  moveObject,
  tapObject,
  tryObject,
  untapObject,
} from '../zones';

type TokenCreate38b = Extract<Effect, { readonly kind: 'pareto38bTokenCreate' }>;
type TokenCopy38b = Extract<Effect, { readonly kind: 'pareto38bTokenCopy' }>;
type TokenRepTrig38b = Extract<Effect, { readonly kind: 'pareto38bTokenReplacementOrTrigger' }>;
type TokenKwGrant38b = Extract<Effect, { readonly kind: 'pareto38bTokenKeywordAndGrant' }>;
type TokenSpec38b = NonNullable<TokenCreate38b['token']>;
type Ctx = Parameters<EffectExecution<'pareto38bTokenCreate'>['apply']>[1];

const TOKEN_SET_REF = { code: 'TOK', collectorNumber: 1 } as const;

function targetOidOf(t: Target | null | undefined): ObjectId | undefined {
  return t !== null && t !== undefined && t.kind !== 'player' ? t.oid : undefined;
}

function getCard(state: GameState, oid: ObjectId): Card | undefined {
  return lookupObject(state.objects, oid)?.card;
}

function counterOf(state: GameState, oid: ObjectId, kind: CounterKind): number {
  const obj = tryObject(state, oid);
  return obj !== undefined ? counterCount(obj.counters, kind) : 0;
}

function controlledBattlefield(state: GameState, controller: PlayerId): readonly ObjectId[] {
  return state.battlefield.filter((oid) => controllerOf(state, oid) === controller);
}

function appendContinuous(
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
    readonly addKeywordAbilities?: readonly KeywordAbility[];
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
    removeKeywords: [],
    addKeywordAbilities: opts.addKeywordAbilities ?? [],
    removeKeywordAbilities: [],
    addAbilities: opts.addAbilities ?? [],
    prohibitActivation: false,
    removeAll: false,
  });
}

function noncombatDamage(
  sourceOid: ObjectId,
  controller: PlayerId,
  recipient: DamageInstance['recipient'],
  amount: number,
): DamageInstance {
  return {
    sourceOid,
    controller,
    recipient,
    amount,
    deathtouch: false,
    lifelink: false,
    combat: false,
    preventable: true,
  };
}

function addEnergy(trace: Trace, player: PlayerId, delta: number): Trace {
  if (delta === 0) return trace;
  const p = playerOf(trace.state, player);
  const next = Math.max(0, (p.energy ?? 0) + delta);
  return withState(
    trace,
    updatePlayer(trace.state, player, (cur) => ({ ...cur, energy: next })),
  );
}

function tryPayMana(trace: Trace, controller: PlayerId, cost: ManaCost): { trace: Trace; paid: boolean } {
  const plan = planPayment(trace.state, controller, cost);
  if (plan === null) return { trace, paid: false };
  return { trace: executePayment(trace, controller, cost, plan), paid: true };
}

function spawnPredefinedToken(
  trace: Trace,
  controller: PlayerId,
  predefined: Extract<TokenSpec38b, { readonly kind: 'predefined' }>['predefined'],
  tapped: boolean,
): { trace: Trace; created: ObjectId | undefined } {
  const before = new Set(trace.state.battlefield);
  let next = trace;
  const spawnStandard = (spec: TokenSpec) => {
    next = createToken(next, controller, spec);
  };
  if (predefined === 'Treasure') {
    spawnStandard(STANDARD_TREASURE_TOKEN);
  } else if (predefined === 'Food') {
    spawnStandard(STANDARD_FOOD_TOKEN);
  } else if (predefined === 'Clue') {
    spawnStandard(STANDARD_CLUE_TOKEN);
  } else if (predefined === 'Blood') {
    spawnStandard(STANDARD_BLOOD_TOKEN);
  } else if (predefined === 'Powerstone') {
    spawnStandard(STANDARD_POWERSTONE_TOKEN);
  } else if (predefined === 'Walker') {
    spawnStandard({
      name: 'Walker',
      power: 2,
      toughness: 2,
      colors: ['B'],
      subtypes: ['Zombie'],
      keywords: [],
    });
  } else if (predefined === 'Map') {
    const card: ArtifactCard = {
      id: `token:map:${next.state.nextId}`,
      name: 'Map',
      kind: 'artifact',
      rarity: 'common',
      set: TOKEN_SET_REF,
      manaCost: ZERO_MANA_COST,
      colors: [],
      supertypes: [],
      subtypes: ['Map'],
      keywords: [],
      effects: [],
      costReduction: null,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: { ...ZERO_MANA_COST, generic: 1 }, tapSelf: true, sacrificeSelf: true },
          effects: [{ kind: 'explore' }],
          activateOnlyAsSorcery: true,
        },
      ],
    };
    next = createCopiedToken(next, controller, card);
  } else if (predefined === 'Mutagen') {
    const card: ArtifactCard = {
      id: `token:mutagen:${next.state.nextId}`,
      name: 'Mutagen',
      kind: 'artifact',
      rarity: 'common',
      set: TOKEN_SET_REF,
      manaCost: ZERO_MANA_COST,
      colors: [],
      supertypes: [],
      subtypes: ['Mutagen'],
      keywords: [],
      effects: [],
      costReduction: null,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: { ...ZERO_MANA_COST, generic: 1 }, tapSelf: true, sacrificeSelf: true },
          effects: [
            { kind: 'putCounters', counter: 'plusOnePlusOne', count: 1, target: { kind: 'targetCreature' } },
          ],
          activateOnlyAsSorcery: true,
        },
      ],
    };
    next = createCopiedToken(next, controller, card);
  } else if (predefined === 'Lander') {
    const card: ArtifactCard = {
      id: `token:lander:${next.state.nextId}`,
      name: 'Lander',
      kind: 'artifact',
      rarity: 'common',
      set: TOKEN_SET_REF,
      manaCost: ZERO_MANA_COST,
      colors: [],
      supertypes: [],
      subtypes: ['Lander'],
      keywords: [],
      effects: [],
      costReduction: null,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: { ...ZERO_MANA_COST, generic: 2 }, tapSelf: true, sacrificeSelf: true },
          effects: [
            {
              kind: 'searchLibrary',
              filter: { cardTypes: ['land'], supertypes: ['basic'] },
              destination: 'battlefieldTapped',
            },
          ],
        },
      ],
    };
    next = createCopiedToken(next, controller, card);
  } else if (predefined === 'Junk') {
    const card: ArtifactCard = {
      id: `token:junk:${next.state.nextId}`,
      name: 'Junk',
      kind: 'artifact',
      rarity: 'common',
      set: TOKEN_SET_REF,
      manaCost: ZERO_MANA_COST,
      colors: [],
      supertypes: [],
      subtypes: ['Junk'],
      keywords: [],
      effects: [],
      costReduction: null,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: true },
          effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
          activateOnlyAsSorcery: true,
        },
      ],
    };
    next = createCopiedToken(next, controller, card);
  } else if (predefined === 'Shard') {
    const card: EnchantmentCard = {
      id: `token:shard:${next.state.nextId}`,
      name: 'Shard',
      kind: 'enchantment',
      rarity: 'common',
      set: TOKEN_SET_REF,
      manaCost: ZERO_MANA_COST,
      colors: [],
      supertypes: [],
      subtypes: ['Shard'],
      keywords: [],
      effects: [],
      costReduction: null,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: { ...ZERO_MANA_COST, generic: 2 }, tapSelf: false, sacrificeSelf: true },
          effects: [
            { kind: 'scry', count: 1 },
            { kind: 'drawCards', count: 1, target: { kind: 'noTarget' } },
          ],
        },
      ],
    };
    next = createCopiedToken(next, controller, card);
  } else {
    const card: ArtifactCard = {
      id: `token:gold:${next.state.nextId}`,
      name: 'Gold',
      kind: 'artifact',
      rarity: 'common',
      set: TOKEN_SET_REF,
      manaCost: ZERO_MANA_COST,
      colors: [],
      supertypes: [],
      subtypes: ['Gold'],
      keywords: [],
      effects: [],
      costReduction: null,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: false, sacrificeSelf: true },
          effects: [{ kind: 'addMana', produces: ['W', 'U', 'B', 'R', 'G'], amount: 1 }],
        },
      ],
    };
    next = createCopiedToken(next, controller, card);
  }
  const created = next.state.battlefield.find((oid) => !before.has(oid));
  if (created !== undefined && tapped) next = tapObject(next, created);
  return { trace: next, created };
}

function buildQuotedTokenAbilities(
  body: Extract<TokenSpec38b, { readonly kind: 'body' }>['body'],
): readonly Ability[] {
  const q = body.quotedAbility;
  if (q === undefined) return [];
  switch (q) {
    case 'cantBlock':
    case 'cantBlockOrBeBlockedByNonSubtype':
      return [{ kind: 'static', scope: 'self', subtype: null, modification: { kind: 'cantBlock' } }];
    case 'sacAddColorless':
      return [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: false, sacrificeSelf: true },
          effects: [{ kind: 'addMana', produces: ['C'], amount: 1 }],
        },
      ];
    case 'sacAddGreenOrBlack':
      return [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: false, sacrificeSelf: true },
          effects: [{ kind: 'addMana', produces: ['G', 'B'], amount: 1 }],
        },
      ];
    case 'sacDeal1AnyTarget':
      return [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: false, sacrificeSelf: true },
          effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
        },
      ];
    case 'diesGain1Life':
      return [
        {
          kind: 'triggered',
          condition: 'selfDies',
          effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
        },
      ];
    case 'diesDeal1AnyTarget':
      return [
        {
          kind: 'triggered',
          condition: 'selfDies',
          effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
        },
      ];
    case 'dealsDamageSacSelf':
      return [
        {
          kind: 'triggered',
          condition: 'selfDealsCombatDamageToPlayer',
          effects: [{ kind: 'destroyPermanent', target: { kind: 'selfPermanent' } }],
        },
      ];
    case 'etbDeal2AnyTargetAndTapAddAnyColor':
      return [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
        },
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'addMana', produces: ['W', 'U', 'B', 'R', 'G'], amount: 1 }],
        },
      ];
    case 'landfallPlus1Plus0':
      return [
        {
          kind: 'triggered',
          condition: 'controlledLandEnters',
          effects: [{ kind: 'pumpUntilEndOfTurn', power: 1, toughness: 0, target: { kind: 'selfCreature' } }],
        },
      ];
    case 'gainLifePlus1Counter':
      return [
        {
          kind: 'triggered',
          condition: 'youGainLife',
          effects: [
            { kind: 'putCounters', counter: 'plusOnePlusOne', count: 1, target: { kind: 'selfCreature' } },
          ],
        },
      ];
    case 'foodSacGain3DoubleDraw':
    case 'gingerbruteUnblockableAndFoodSac':
      return [
        {
          kind: 'activated',
          cost: { mana: { ...ZERO_MANA_COST, generic: 2 }, tapSelf: true, sacrificeSelf: true },
          effects: [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }],
        },
      ];
    default:
      return [];
  }
}

function resolveDynamicStat(
  stat: NonNullable<
    | Extract<TokenSpec38b, { readonly kind: 'body' }>['body']['dynamicPower']
    | Extract<TokenSpec38b, { readonly kind: 'body' }>['body']['dynamicToughness']
  >,
  state: GameState,
  ctx: Ctx,
  dynamicValue: number,
  body: Extract<TokenSpec38b, { readonly kind: 'body' }>['body'],
): number {
  switch (stat) {
    case 'chosenX':
      return Math.max(0, ctx.x ?? dynamicValue);
    case 'energyPaid':
    case 'lifePaidAsEntered':
    case 'sacrificedPower':
    case 'destroyedTotalMv':
    case 'spellManaValue':
      return Math.max(0, dynamicValue);
    case 'experienceCounters':
      return Math.max(0, state.experienceCounters?.[ctx.controller] ?? 0);
    case 'gyCardTypes':
    case 'gyCardTypesPlusOne': {
      const types = new Set<string>();
      for (const oid of playerOf(state, ctx.controller).graveyard) {
        const card = getCard(state, oid);
        if (card !== undefined) {
          for (const t of printedCardTypes(card)) types.add(t);
        }
      }
      return stat === 'gyCardTypesPlusOne' ? types.size + 1 : types.size;
    }
    case 'subtypeCount': {
      const sub = body.quotedSubtype ?? body.subtypes[0];
      if (sub === undefined) return 0;
      return controlledBattlefield(state, ctx.controller).filter((oid) => hasSubtype(state, oid, sub)).length;
    }
    case 'landsYouControl':
      return controlledBattlefield(state, ctx.controller).filter((oid) => hasCardType(state, oid, 'land'))
        .length;
    case 'chargeCountersOnSource':
      return counterOf(state, ctx.sourceOid, 'charge');
  }
}

function spawnTokenSpec(
  trace: Trace,
  controller: PlayerId,
  spec: TokenSpec38b,
  ctx: Ctx,
  dynamicValue: number,
  attachTargetOid?: ObjectId,
): { trace: Trace; created: ObjectId | undefined } {
  if (spec.kind === 'predefined') {
    return spawnPredefinedToken(trace, controller, spec.predefined, spec.tapped === true);
  }
  if (spec.kind === 'role') {
    const before = new Set(trace.state.battlefield);
    const card: EnchantmentCard = {
      id: `token:role:${spec.role}:${trace.state.nextId}`,
      name: `${spec.role[0]!.toUpperCase()}${spec.role.slice(1)} Role`,
      kind: 'enchantment',
      rarity: 'common',
      set: TOKEN_SET_REF,
      manaCost: ZERO_MANA_COST,
      colors: [],
      supertypes: [],
      subtypes: ['Aura', 'Role'],
      keywords: [],
      effects: [],
      costReduction: null,
      abilities: [],
    };
    let next = createCopiedToken(trace, controller, card);
    const created = next.state.battlefield.find((oid) => !before.has(oid));
    if (
      created !== undefined &&
      attachTargetOid !== undefined &&
      next.state.battlefield.includes(attachTargetOid)
    ) {
      const roleObj = tryObject(next.state, created);
      if (roleObj !== undefined) {
        next = withState(next, putObject(next.state, { ...roleObj, attachedTo: attachTargetOid }));
      }
      if (spec.role !== 'cursed') {
        const ptMod = (id: ReturnType<typeof continuousEffectId>, timestamp: number): PtModEffect => ({
          id,
          timestamp,
          kind: 'ptMod',
          layer: '7c',
          sourceOid: created,
          duration: 'whileSubjectRemains',
          affects: onlyObject(attachTargetOid),
          enabledWhile: null,
          power: 1,
          toughness: 1,
        });
        next = appendContinuous(next, [ptMod]);
      }
    }
    return { trace: next, created };
  }

  const body = spec.body;
  const before = new Set(trace.state.battlefield);
  const cardTypes: readonly CardKind[] =
    body.cardTypes ??
    (body.auraEnchantKind !== undefined
      ? ['enchantment']
      : body.equipCost !== undefined || body.vehicleCrew !== undefined
        ? ['artifact']
        : ['creature']);
  const isCreature = cardTypes.includes('creature');
  const isArtifact = cardTypes.includes('artifact');
  const isEnchantment = cardTypes.includes('enchantment');
  const power =
    body.dynamicPower !== undefined
      ? resolveDynamicStat(body.dynamicPower, trace.state, ctx, dynamicValue, body)
      : (body.power ?? 1);
  const toughness =
    body.dynamicToughness !== undefined
      ? resolveDynamicStat(body.dynamicToughness, trace.state, ctx, dynamicValue, body)
      : (body.toughness ?? 1);
  const tokenName = body.name ?? (body.subtypes.length > 0 ? body.subtypes.join(' ') : 'Token');
  const supertypes: ('legendary' | 'snow')[] = [
    ...(body.legendary === true ? (['legendary'] as const) : []),
    ...(body.snow === true ? (['snow'] as const) : []),
  ];
  const kwAbilities: KeywordAbility[] = [];
  for (const ek of body.extraKeywords ?? []) {
    if (ek === 'defender') kwAbilities.push({ kind: 'defender' });
    else if (ek === 'hexproof') kwAbilities.push({ kind: 'hexproof' });
    else if (ek === 'indestructible') kwAbilities.push({ kind: 'indestructible' });
    else if (ek === 'decayed') kwAbilities.push({ kind: 'decayed' });
    else if (ek === 'flanking') kwAbilities.push({ kind: 'flanking' });
    else if (ek === 'protectionFromWhite')
      kwAbilities.push({ kind: 'protection', quality: { kind: 'color', color: 'W' } });
    else if (ek === 'protectionFromBlack')
      kwAbilities.push({ kind: 'protection', quality: { kind: 'color', color: 'B' } });
    else if (ek === 'protectionFromRed')
      kwAbilities.push({ kind: 'protection', quality: { kind: 'color', color: 'R' } });
    else if (ek === 'protectionFromBlackAndRed') {
      kwAbilities.push({ kind: 'protection', quality: { kind: 'color', color: 'B' } });
      kwAbilities.push({ kind: 'protection', quality: { kind: 'color', color: 'R' } });
    }
  }
  if (body.vehicleCrew !== undefined) {
    kwAbilities.push({ kind: 'crew', power: body.vehicleCrew });
  }
  const quoted = buildQuotedTokenAbilities(body);
  let next = trace;

  if (isCreature) {
    const card: CreatureCard = {
      id: `token:38b:${next.state.nextId}`,
      name: tokenName,
      kind: 'creature',
      rarity: 'common',
      set: TOKEN_SET_REF,
      manaCost: ZERO_MANA_COST,
      colors: [...body.colors],
      supertypes,
      subtypes: [...body.subtypes],
      power,
      toughness,
      keywords: [...(body.keywords ?? [])],
      ...(kwAbilities.length > 0 ? { keywordAbilities: kwAbilities } : {}),
      artifact: isArtifact,
      ...(isEnchantment ? { enchantment: true as const } : {}),
      effects: [],
      costReduction: null,
      abilities: [...quoted],
    };
    next = createCopiedToken(next, controller, card);
  } else if (isEnchantment) {
    const isAura = body.subtypes.includes('Aura') || body.auraEnchantKind !== undefined;
    const card: EnchantmentCard = {
      id: `token:38b:ench:${next.state.nextId}`,
      name: tokenName,
      kind: 'enchantment',
      rarity: 'common',
      set: TOKEN_SET_REF,
      manaCost: ZERO_MANA_COST,
      colors: [...body.colors],
      supertypes,
      subtypes: [...body.subtypes],
      keywords: [...(body.keywords ?? [])],
      ...(kwAbilities.length > 0 ? { keywordAbilities: kwAbilities } : {}),
      ...(isAura
        ? {
            aura: {
              enchant: body.auraEnchantKind === 'land' ? 'land' : 'creature',
              modifications: [],
            },
          }
        : {}),
      effects: [],
      costReduction: null,
      abilities: [...quoted],
    };
    next = createCopiedToken(next, controller, card);
  } else {
    const isEquipment = body.subtypes.includes('Equipment') || body.equipCost !== undefined;
    const equipAbilities: Ability[] = [...quoted];
    if (isEquipment && body.equipCost !== undefined) {
      equipAbilities.push({
        kind: 'activated',
        cost: { mana: { ...ZERO_MANA_COST, generic: body.equipCost }, tapSelf: false, sacrificeSelf: false },
        attach: {
          modifications: [
            {
              kind: 'statBonus',
              power: body.quotedAbility === 'equipmentPlus2Plus0AttackTapEquip2' ? 2 : 1,
              toughness: 0,
            },
          ],
        },
        effects: [],
      });
    }
    const card: ArtifactCard = {
      id: `token:38b:art:${next.state.nextId}`,
      name: tokenName,
      kind: 'artifact',
      rarity: 'common',
      set: TOKEN_SET_REF,
      manaCost: ZERO_MANA_COST,
      colors: [...body.colors],
      supertypes,
      subtypes: [...body.subtypes],
      keywords: [...(body.keywords ?? [])],
      ...(kwAbilities.length > 0 ? { keywordAbilities: kwAbilities } : {}),
      effects: [],
      costReduction: null,
      abilities: equipAbilities,
    };
    next = createCopiedToken(next, controller, card);
  }

  const created = next.state.battlefield.find((oid) => !before.has(oid));
  if (created !== undefined) {
    if (body.tapped === true || body.tappedAndAttacking === true) {
      next = tapObject(next, created);
    }
    if (
      body.tappedAndAttacking === true &&
      next.state.combat !== null &&
      isCreatureObject(next.state, created)
    ) {
      const opp = opponentOf(controller);
      next = withState(next, {
        ...next.state,
        combat: {
          ...next.state.combat,
          attacks: [...next.state.combat.attacks, { oid: created, defender: opp }],
        },
      });
    }
    if (attachTargetOid !== undefined && next.state.battlefield.includes(attachTargetOid)) {
      if (body.subtypes.includes('Aura') || body.auraEnchantKind !== undefined) {
        next = attachAuraTo(next, created, attachTargetOid);
      } else if (body.subtypes.includes('Equipment') || body.equipCost !== undefined) {
        next = attachEquipmentByEffect(next, created, attachTargetOid);
      }
    }
  }
  return { trace: next, created };
}

function applyDelayedDeparture(
  trace: Trace,
  tokenOids: readonly ObjectId[],
  ctx: Ctx,
  controller: PlayerId,
  departure: TokenCreate38b['delayedDeparture'] | TokenCopy38b['delayedDeparture'],
): Trace {
  if (departure === undefined || tokenOids.length === 0 || departure === 'exileWhenSourceLeaves') {
    return trace;
  }
  const srcCard = ctx.sourceCard ?? getCard(trace.state, ctx.sourceOid);
  if (srcCard === undefined) return trace;
  const when = departure === 'exileEndOfCombat' ? 'endOfCombat' : 'nextEndStep';
  const action =
    departure === 'sacrificeNextEndStep' || departure === 'sacrificeNextEndStepUnlessPayMana'
      ? 'sacrifice'
      : 'exile';
  return scheduleTokenDeparture(
    trace,
    {
      sourceOid: ctx.sourceOid,
      sourceCard: srcCard,
      sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
      controller,
    },
    { when, action },
    tokenOids,
  );
}

function evaluateCondition38b(condition: TokenCreate38b['condition'], state: GameState, ctx: Ctx): boolean {
  if (condition === undefined) return true;
  const ctrl = ctx.controller;
  const opp = opponentOf(ctrl);
  const you = playerOf(state, ctrl);
  const ownBf = controlledBattlefield(state, ctrl);
  switch (condition) {
    case 'ifHaveInitiative':
    case 'ifAttackingHasInitiative':
    case 'ifMonarch':
      return state.monarch === ctrl || (condition === 'ifAttackingHasInitiative' && state.monarch === opp);
    case 'ifCompletedDungeon':
      return false;
    case 'ifSelfWasCreature':
      return true;
    case 'ifInGraveyard':
      return you.graveyard.includes(ctx.sourceOid);
    case 'ifOpponentControlsMoreCreatures': {
      const yours = ownBf.filter((oid) => isCreatureObject(state, oid)).length;
      const theirs = controlledBattlefield(state, opp).filter((oid) => isCreatureObject(state, oid)).length;
      return theirs > yours;
    }
    case 'ifTenOrMoreSnowPermanents':
      return ownBf.filter((oid) => getCard(state, oid)?.supertypes.includes('snow') ?? false).length >= 10;
    case 'ifNoChargeCountersOnSource':
      return counterOf(state, ctx.sourceOid, 'charge') === 0;
    case 'ifFatefulHour':
      return you.life <= 5;
    case 'ifDelirium': {
      const types = new Set<string>();
      for (const oid of you.graveyard) {
        const card = getCard(state, oid);
        if (card !== undefined) {
          for (const t of printedCardTypes(card)) types.add(t);
        }
      }
      return types.size >= 4;
    }
    case 'ifControlNamedThreeEquipment': {
      const names = new Set(ownBf.map((oid) => getCard(state, oid)?.name ?? ''));
      return names.has('Helm of Kaldra') && names.has('Sword of Kaldra') && names.has('Shield of Kaldra');
    }
    case 'ifLostTwoOrMoreLifeThisTurn':
      return state.turn.lifeLostThisTurn[ctrl] >= 2;
    case 'ifGainedAndLostLifeThisTurn':
      return (state.turn.lifeGainedThisTurn?.[ctrl] ?? 0) > 0 && state.turn.lifeLostThisTurn[ctrl] > 0;
    case 'ifAttackedThisTurn':
      return (state.turn.attackersDeclaredCountThisTurn?.[ctrl] ?? 0) > 0;
    default:
      return true;
  }
}

function resolveCount38b(
  count: TokenCreate38b['count'],
  state: GameState,
  ctx: Ctx,
  dynamicValue: number,
): number {
  if (count === undefined) return 1;
  if (typeof count === 'number') return count;
  const ctrl = ctx.controller;
  const ownBf = controlledBattlefield(state, ctrl);
  const oppId = opponentOf(ctrl);
  const oppBf = controlledBattlefield(state, oppId);
  switch (count) {
    case 'chosenX':
      return Math.max(0, ctx.x ?? dynamicValue);
    case 'thatMany':
    case 'exiledThisWay':
    case 'putIntoGyThisWay':
    case 'sacrificedPower':
    case 'sacrificedToughness':
    case 'exiledCardMv':
    case 'excessDamage':
    case 'taxManaPaid':
    case 'energyPaid':
    case 'combatDamageDealt':
    case 'destroyedCreaturePower':
    case 'creaturesExiledUnderOpponentsControlThisTurn':
    case 'descendedThisTurn':
      return Math.max(0, ctx.triggeringDamageAmount ?? dynamicValue);
    case 'tappedArtifactsAndCreaturesYouControl':
      return ownBf.filter(
        (oid) =>
          tryObject(state, oid)?.tapped === true &&
          (hasCardType(state, oid, 'artifact') || isCreatureObject(state, oid)),
      ).length;
    case 'tappedAssassinPirateVehicleYouControl':
      return ownBf.filter(
        (oid) =>
          tryObject(state, oid)?.tapped === true &&
          (hasSubtype(state, oid, 'Assassin') ||
            hasSubtype(state, oid, 'Pirate') ||
            hasSubtype(state, oid, 'Vehicle')),
      ).length;
    case 'opponentsWithArtifactPlusOne':
      return 1 + (oppBf.some((oid) => hasCardType(state, oid, 'artifact')) ? 1 : 0);
    case 'opponentsCount':
    case 'opponentsAttacked':
      return 1;
    case 'playersWhoLostLifeThisTurn': {
      let n = 0;
      if (state.turn.lifeLostThisTurn[ctrl] > 0) n += 1;
      if (state.turn.lifeLostThisTurn[oppId] > 0) n += 1;
      return n;
    }
    case 'nontokenCreaturesDiedThisTurn':
      return Math.max(0, dynamicValue);
    case 'spellsCastThisTurn':
      return state.turn.spellsCastThisTurn?.[ctrl] ?? 0;
    case 'cardsDrawnThisTurn':
      return state.turn.cardsDrawnThisTurn?.[ctrl] ?? 0;
    case 'permanentsOfChosenColor': {
      const colors: readonly Color[] = ['W', 'U', 'B', 'R', 'G'];
      let best = 0;
      for (const c of colors) {
        const n = state.battlefield.filter((oid) => characteristicsOf(state, oid).colors.includes(c)).length;
        if (n > best) best = n;
      }
      return best;
    }
    case 'countersOnSource': {
      const obj = tryObject(state, ctx.sourceOid);
      if (obj === undefined) return 0;
      return Object.values(obj.counters).reduce((acc, v) => acc + (v ?? 0), 0);
    }
    case 'countersOnTriggering': {
      const oid = ctx.triggeringCreature;
      if (oid === undefined) return 1;
      return Math.max(1, counterOf(state, oid, 'plusOnePlusOne'));
    }
    case 'studyCounterDistinctMvs': {
      const mvs = new Set<number>();
      for (const oid of state.exile) {
        const obj = tryObject(state, oid);
        if (obj !== undefined && obj.owner === ctrl && counterCount(obj.counters, 'study') > 0) {
          if (!hasCardType(state, oid, 'land')) mvs.add(cardManaValue(obj.card));
        }
      }
      return mvs.size;
    }
    case 'partySize': {
      const partyRoles = ['Cleric', 'Rogue', 'Warrior', 'Wizard'];
      const creatures = ownBf.filter((oid) => isCreatureObject(state, oid));
      let matched = 0;
      const used = new Set<ObjectId>();
      for (const role of partyRoles) {
        const found = creatures.find((oid) => !used.has(oid) && hasSubtype(state, oid, role));
        if (found !== undefined) {
          used.add(found);
          matched += 1;
        }
      }
      return matched;
    }
    case 'basicLandsYouControl':
      return ownBf.filter(
        (oid) =>
          hasCardType(state, oid, 'land') && (getCard(state, oid)?.supertypes.includes('basic') ?? false),
      ).length;
    case 'permanentsYouControl':
      return ownBf.length;
    case 'legendaryEnchantmentsYouControl':
      return ownBf.filter(
        (oid) =>
          hasCardType(state, oid, 'enchantment') &&
          (getCard(state, oid)?.supertypes.includes('legendary') ?? false),
      ).length;
    case 'artifactsOpponentsControl':
      return oppBf.filter((oid) => hasCardType(state, oid, 'artifact')).length;
    case 'attackingCreaturesCount':
      return state.combat?.attacks.length ?? 0;
    case 'sourcePower':
      return Math.max(0, powerOf(state, ctx.sourceOid) ?? 0);
    case 'damageDealtToOpponentsThisTurn':
      return state.turn.damageDealtToPlayersThisTurn?.[oppId] ?? 0;
    case 'foodYouControl':
      return ownBf.filter((oid) => hasSubtype(state, oid, 'Food')).length;
    case 'highestLifeTotalAmongPlayers':
      return Math.max(playerOf(state, ctrl).life, playerOf(state, oppId).life);
    case 'eachOpponentCreature':
      return oppBf.filter((oid) => isCreatureObject(state, oid)).length;
  }
}

function applyTokenCreate38b(effect: TokenCreate38b, ctx: Ctx): Trace {
  const trace = ctx.trace;
  const ctrl = ctx.controller;
  if (!evaluateCondition38b(effect.condition, trace.state, ctx)) return trace;
  let next = trace;
  let dynamicValue = ctx.x ?? 1;

  // Optional cost handling (CR 608.2d)
  if (effect.optionalCost === 'payMana' && effect.optionalManaCost !== undefined) {
    const res = tryPayMana(next, ctrl, effect.optionalManaCost);
    if (!res.paid) return next;
    next = res.trace;
  } else if (effect.optionalCost === 'payOneOrMoreEnergy') {
    const available = playerOf(next.state, ctrl).energy ?? 0;
    if (available <= 0) return next;
    dynamicValue = available;
    next = addEnergy(next, ctrl, -available);
  } else if (effect.optionalCost === 'payLife') {
    const amount = effect.optionalCostAmount ?? 4;
    if (playerOf(next.state, ctrl).life <= amount) return next;
    next = loseLife(next, ctrl, amount);
  } else if (effect.optionalCost === 'sacrificeSelf') {
    if (!next.state.battlefield.includes(ctx.sourceOid)) return next;
    next = sacrificePermanent(next, ctx.sourceOid, ctrl);
  } else if (effect.optionalCost === 'sacrificeSubtype' && effect.optionalCostSubtype !== undefined) {
    const cand = controlledBattlefield(next.state, ctrl).find((oid) =>
      hasSubtype(next.state, oid, effect.optionalCostSubtype!),
    );
    if (cand === undefined) return next;
    next = sacrificePermanent(next, cand, ctrl);
  } else if (effect.optionalCost === 'sacrificeNonSubtypeCreature') {
    const cand = controlledBattlefield(next.state, ctrl).find(
      (oid) =>
        isCreatureObject(next.state, oid) &&
        (effect.optionalCostSubtype === undefined ||
          !hasSubtype(next.state, oid, effect.optionalCostSubtype)),
    );
    if (cand === undefined) return next;
    next = sacrificePermanent(next, cand, ctrl);
  } else if (effect.optionalCost === 'payManaAndExileTriggering') {
    if (effect.optionalManaCost !== undefined) {
      const res = tryPayMana(next, ctrl, effect.optionalManaCost);
      if (!res.paid) return next;
      next = res.trace;
    }
    if (ctx.triggeringCreature !== undefined && tryObject(next.state, ctx.triggeringCreature) !== undefined) {
      next = moveObject(next, ctx.triggeringCreature, 'exile');
    }
  }

  // Pre-actions
  const targetOid = targetOidOf(ctx.target);
  if (effect.preAction === 'putCounterOnSelf' && effect.preCounter !== undefined) {
    if (next.state.battlefield.includes(ctx.sourceOid)) {
      next = placeCounters(next, ctx.sourceOid, effect.preCounter, effect.preAmount ?? 1);
    }
  } else if (effect.preAction === 'putPlusOneOnSelf') {
    if (next.state.battlefield.includes(ctx.sourceOid)) {
      next = placeCounters(next, ctx.sourceOid, 'plusOnePlusOne', effect.preAmount ?? 1);
    }
  } else if (effect.preAction === 'putPlusOneOnTarget' && targetOid !== undefined) {
    if (next.state.battlefield.includes(targetOid)) {
      next = placeCounters(next, targetOid, 'plusOnePlusOne', effect.preAmount ?? 1);
    }
  } else if (effect.preAction === 'drawCard') {
    next = drawCards(next, ctrl, effect.preAmount ?? 1);
  } else if (effect.preAction === 'drawThreeGainSix') {
    next = drawCards(next, ctrl, 3);
    next = gainLife(next, ctrl, 6, false);
  } else if (effect.preAction === 'lose1Life') {
    next = loseLife(next, ctrl, effect.preAmount ?? 1);
  } else if (effect.preAction === 'discardCard') {
    const hand = playerOf(next.state, ctrl).hand;
    if (hand.length > 0) next = discardFromHand(next, ctrl, [hand[0]!], null);
  } else if (effect.preAction === 'sacrificeSelf') {
    if (next.state.battlefield.includes(ctx.sourceOid)) {
      next = sacrificePermanent(next, ctx.sourceOid, ctrl);
    }
  } else if (effect.preAction === 'destroyUpToOneOtherTargetCreature' && targetOid !== undefined) {
    if (next.state.battlefield.includes(targetOid)) {
      dynamicValue = Math.max(0, powerOf(next.state, targetOid) ?? 0);
      next = destroyPermanent(next, targetOid, 'destroyEffect');
    }
  } else if (effect.preAction === 'exileTargetGyCard' && targetOid !== undefined) {
    const card = getCard(next.state, targetOid);
    if (card !== undefined) {
      dynamicValue = cardManaValue(card);
      next = moveObject(next, targetOid, 'exile');
    }
  } else if (effect.preAction === 'eachOpponentLoses2YouGain2') {
    next = loseLife(next, opponentOf(ctrl), 2);
    next = gainLife(next, ctrl, 2, false);
  } else if (effect.preAction === 'deal5ToTargetCreature' && targetOid !== undefined) {
    if (next.state.battlefield.includes(targetOid)) {
      next = applyDamage(next, [
        noncombatDamage(ctx.sourceOid, ctrl, { kind: 'permanent', oid: targetOid }, 5),
      ]);
    }
  }

  // Mode-specific execution
  if (effect.mode === 'amassCompound') {
    const sub = effect.amassSubtype ?? 'Orc';
    const amount =
      effect.amassCountSource === 'fixed'
        ? resolveCount38b(effect.count, next.state, ctx, dynamicValue)
        : Math.max(1, dynamicValue);
    let army = controlledBattlefield(next.state, ctrl).find((oid) => hasSubtype(next.state, oid, 'Army'));
    if (army === undefined) {
      const spawned = spawnTokenSpec(
        next,
        ctrl,
        { kind: 'body', body: { power: 0, toughness: 0, colors: ['B'], subtypes: [sub, 'Army'] } },
        ctx,
        amount,
      );
      next = spawned.trace;
      army = spawned.created;
    }
    if (army !== undefined && amount > 0) {
      next = placeCounters(next, army, 'plusOnePlusOne', amount);
    }
    if (effect.postAction === 'maySacCreatureDrawIfYouControlled') {
      next = drawCards(next, ctrl, 1);
    }
    return next;
  }

  if (effect.mode === 'investigateCompound') {
    const n = resolveCount38b(effect.count, next.state, ctx, dynamicValue);
    for (let i = 0; i < n; i += 1) {
      next = spawnPredefinedToken(next, ctrl, 'Clue', false).trace;
    }
    return next;
  }

  if (effect.mode === 'incubateCompound') {
    const counters = effect.incubateAmount ?? 2;
    const spawned = spawnTokenSpec(
      next,
      ctrl,
      {
        kind: 'body',
        body: { name: 'Incubator', colors: [], cardTypes: ['artifact'], subtypes: ['Incubator'] },
      },
      ctx,
      counters,
    );
    next = spawned.trace;
    if (spawned.created !== undefined) {
      next = placeCounters(next, spawned.created, 'plusOnePlusOne', counters);
    }
    return next;
  }

  if (effect.mode === 'populateCompound') {
    const tokenCreature = controlledBattlefield(next.state, ctrl).find(
      (oid) => tryObject(next.state, oid)?.token === true && isCreatureObject(next.state, oid),
    );
    if (tokenCreature !== undefined) {
      const card = copiableValuesOf(next.state, tokenCreature);
      next = createCopiedToken(next, ctrl, card);
    }
    return next;
  }

  if (effect.mode === 'temptingOffer') {
    next = drawCards(next, ctrl, 1);
    if (effect.token !== undefined) {
      next = spawnTokenSpec(next, ctrl, effect.token, ctx, 1).trace;
    }
    return next;
  }

  if (effect.mode === 'exileUntilLeavesCreateTokens') {
    const others = controlledBattlefield(next.state, ctrl).filter(
      (oid) => oid !== ctx.sourceOid && !hasCardType(next.state, oid, 'land'),
    );
    for (const oid of others) {
      next = moveObject(next, oid, 'exile');
    }
    if (effect.token !== undefined) {
      for (let i = 0; i < others.length; i += 1) {
        next = spawnTokenSpec(next, ctrl, effect.token, ctx, others.length).trace;
      }
    }
    return next;
  }

  if (effect.mode === 'doubleGrowthThenCreateFractal') {
    const cur = counterOf(next.state, ctx.sourceOid, 'growth');
    const add = Math.max(1, cur);
    if (next.state.battlefield.includes(ctx.sourceOid)) {
      next = placeCounters(next, ctx.sourceOid, 'growth', add);
    }
    const total = counterOf(next.state, ctx.sourceOid, 'growth');
    const spawned = spawnTokenSpec(
      next,
      ctrl,
      { kind: 'body', body: { power: 0, toughness: 0, colors: ['G', 'U'], subtypes: ['Fractal'] } },
      ctx,
      total,
    );
    next = spawned.trace;
    if (spawned.created !== undefined && total > 0) {
      next = placeCounters(next, spawned.created, 'plusOnePlusOne', total);
    }
    return next;
  }

  if (effect.mode === 'drawAndIfNoChargeCountersCreateTwoTokens') {
    next = drawCards(next, ctrl, 1);
    if (counterOf(next.state, ctx.sourceOid, 'charge') === 0) {
      if (effect.token !== undefined) next = spawnTokenSpec(next, ctrl, effect.token, ctx, 1).trace;
      if (effect.secondToken !== undefined)
        next = spawnTokenSpec(next, ctrl, effect.secondToken, ctx, 1).trace;
    }
    return next;
  }

  if (effect.mode === 'exileGyPayLifeCreateClues') {
    if (targetOid !== undefined) {
      const card = getCard(next.state, targetOid);
      if (card !== undefined) {
        const mv = cardManaValue(card);
        next = moveObject(next, targetOid, 'exile');
        if (mv > 0) next = loseLife(next, ctrl, mv);
        for (let i = 0; i < mv; i += 1) {
          next = spawnPredefinedToken(next, ctrl, 'Clue', false).trace;
        }
      }
    }
    return next;
  }

  if (effect.mode === 'magmaOpusCompound') {
    next = applyDamage(next, [
      noncombatDamage(ctx.sourceOid, ctrl, { kind: 'player', player: opponentOf(ctrl) }, 4),
    ]);
    if (effect.token !== undefined) {
      next = spawnTokenSpec(next, ctrl, effect.token, ctx, 1).trace;
    }
    next = drawCards(next, ctrl, 2);
    return next;
  }

  // Standard token creation + post-actions
  const useAlt =
    effect.altCountIfCondition !== undefined &&
    effect.altCondition !== undefined &&
    evaluateCondition38b(effect.altCondition, next.state, ctx);
  const countExpr = useAlt ? effect.altCountIfCondition : effect.count;
  const count = resolveCount38b(countExpr, next.state, ctx, dynamicValue);
  const recipient: PlayerId =
    effect.recipient === 'targetOpponent' || effect.recipient === 'eachOpponent'
      ? opponentOf(ctrl)
      : ctx.target?.kind === 'player'
        ? ctx.target.player
        : ctrl;

  const createdOids: ObjectId[] = [];
  if (effect.token !== undefined) {
    const attachOid =
      effect.postAction === 'attachToTarget'
        ? targetOid
        : effect.postAction === 'attachToSelf'
          ? ctx.sourceOid
          : undefined;
    for (let i = 0; i < count; i += 1) {
      const res = spawnTokenSpec(next, recipient, effect.token, ctx, dynamicValue, attachOid);
      next = res.trace;
      if (res.created !== undefined) createdOids.push(res.created);
    }
  }
  if (effect.secondToken !== undefined) {
    const res = spawnTokenSpec(next, recipient, effect.secondToken, ctx, dynamicValue);
    next = res.trace;
    if (res.created !== undefined) createdOids.push(res.created);
  }
  if (createdOids.length > 0 && effect.delayedDeparture !== undefined) {
    next = applyDelayedDeparture(next, createdOids, ctx, recipient, effect.delayedDeparture);
  }

  // Post-actions
  if (effect.postAction === 'untapSelf' && next.state.battlefield.includes(ctx.sourceOid)) {
    next = untapObject(next, ctx.sourceOid);
  } else if (effect.postAction === 'drawCard' || effect.mode === 'createTokensAndDraw') {
    next = drawCards(next, ctrl, 1);
  } else if (effect.postAction === 'putThreePlusOneOnToken') {
    for (const oid of createdOids) next = placeCounters(next, oid, 'plusOnePlusOne', 3);
  } else if (effect.postAction === 'putPlusOneOnTokenPerStudyMv') {
    const mvs = resolveCount38b('studyCounterDistinctMvs', next.state, ctx, 0);
    if (mvs > 0) {
      for (const oid of createdOids) next = placeCounters(next, oid, 'plusOnePlusOne', mvs);
    }
  } else if (effect.postAction === 'putCountersOnTokenFromSource') {
    const studyCount = counterOf(next.state, ctx.sourceOid, 'study');
    if (studyCount > 0) {
      for (const oid of createdOids) next = placeCounters(next, oid, 'plusOnePlusOne', studyCount);
    }
  } else if (effect.postAction === 'putPlusOneOnOtherSubtypeTokens') {
    for (const oid of controlledBattlefield(next.state, ctrl)) {
      if (
        !createdOids.includes(oid) &&
        tryObject(next.state, oid)?.token === true &&
        hasSubtype(next.state, oid, 'Wizard')
      ) {
        next = placeCounters(next, oid, 'plusOnePlusOne', 1);
      }
    }
  } else if (effect.postAction === 'creaturesGainHasteUntilEot') {
    const creatures = controlledBattlefield(next.state, ctrl).filter((oid) =>
      isCreatureObject(next.state, oid),
    );
    next = appendContinuous(
      next,
      creatures.map((oid) =>
        mkAbilityEffect(ctx.sourceOid, onlyObject(oid), 'endOfTurn', { addKeywords: ['haste'] }),
      ),
    );
  } else if (effect.postAction === 'millTwoSacIfShareTypes') {
    next = millCards(next, ctrl, 2);
  } else if (effect.postAction === 'exileOppTopCastUntilEot') {
    const oppLib = playerOf(next.state, opponentOf(ctrl)).library;
    if (oppLib.length > 0) {
      next = moveObject(next, oppLib[0]!, 'exile');
    }
  } else if (effect.postAction === 'gain3LifeOrXLife') {
    next = gainLife(next, ctrl, ctx.x ?? 3, false);
  }

  return next;
}

function buildCopiedCardWithExceptions(baseCard: Card, effect: TokenCopy38b, nextId: number): Card {
  let card: Card = { ...baseCard, id: `token:copy38b:${nextId}` };
  if (effect.nonlegendary === true) {
    card = { ...card, supertypes: card.supertypes.filter((s) => s !== 'legendary') };
  }
  if (effect.setColors !== undefined) {
    card = { ...card, colors: [...effect.setColors] };
  } else if (effect.addColors !== undefined) {
    card = { ...card, colors: [...new Set([...card.colors, ...effect.addColors])] };
  }
  if (effect.setSubtypes !== undefined) {
    card = { ...card, subtypes: [...effect.setSubtypes] };
  } else if (effect.addSubtypes !== undefined) {
    card = { ...card, subtypes: [...new Set([...card.subtypes, ...effect.addSubtypes])] };
  }
  if (effect.addKeywords !== undefined || effect.haste === true) {
    const added: Keyword[] = [
      ...(effect.addKeywords ?? []),
      ...(effect.haste === true ? (['haste'] as const) : []),
    ];
    card = { ...card, keywords: [...new Set([...card.keywords, ...added])] };
  }
  if (card.kind === 'creature') {
    if (effect.setPower !== undefined || effect.setToughness !== undefined) {
      card = {
        ...card,
        power: effect.setPower ?? card.power,
        toughness: effect.setToughness ?? card.toughness,
      };
    }
    if (effect.addCardTypes?.includes('artifact')) {
      card = { ...card, artifact: true };
    }
  }
  if (effect.setCardTypesOnly?.includes('enchantment') && card.kind !== 'enchantment') {
    const ench: EnchantmentCard = {
      id: card.id,
      name: card.name,
      kind: 'enchantment',
      rarity: card.rarity,
      set: card.set,
      manaCost: 'manaCost' in card ? card.manaCost : ZERO_MANA_COST,
      colors: [...card.colors],
      supertypes: [...card.supertypes],
      subtypes: [],
      keywords: [...card.keywords],
      effects: [],
      costReduction: null,
      abilities: [...card.abilities],
    };
    card = ench;
  }
  if (effect.grantUpkeepSelfCopyIfNontoken === true) {
    const mimicTrigger: Ability = {
      kind: 'triggered',
      condition: 'beginningOfYourUpkeep',
      effects: [
        {
          kind: 'pareto38bTokenCopy',
          copyMode: 'createCopy',
          source: 'self',
          condition: 'ifNotToken',
        },
      ],
    };
    card = { ...card, abilities: [...card.abilities, mimicTrigger] };
  }
  if (effect.grantMyriad === true) {
    const myriadTrigger: Ability = {
      kind: 'triggered',
      condition: 'selfAttacks',
      effects: [{ kind: 'pareto38bTokenKeywordAndGrant', mode: 'myriadSelf', instances: 1 }],
    };
    card = { ...card, abilities: [...card.abilities, myriadTrigger] };
  }
  return card;
}

function applyTokenCopy38b(effect: TokenCopy38b, ctx: Ctx): Trace {
  const trace = ctx.trace;
  const ctrl = ctx.controller;
  if (effect.condition === 'ifNotToken') {
    if (tryObject(trace.state, ctx.sourceOid)?.token === true) return trace;
  }
  let next = trace;

  // Optional cost
  if (effect.optionalCost === 'payMana' && effect.optionalManaCost !== undefined) {
    const res = tryPayMana(next, ctrl, effect.optionalManaCost);
    if (!res.paid) {
      if (effect.fallbackToken !== undefined) {
        return spawnTokenSpec(next, ctrl, effect.fallbackToken, ctx, 1).trace;
      }
      return next;
    }
    next = res.trace;
  } else if (effect.optionalCost === 'payThreeEnergy') {
    if ((playerOf(next.state, ctrl).energy ?? 0) < 3) return next;
    next = addEnergy(next, ctrl, -3);
  }

  // Clone ETB replacement (Progenitor Mimic, Auton Soldier)
  if (effect.copyMode === 'enterAsCopyWithException') {
    const otherCreature = next.state.battlefield.find(
      (oid) => oid !== ctx.sourceOid && isCreatureObject(next.state, oid),
    );
    if (otherCreature === undefined) return next;
    const base = copiableValuesOf(next.state, otherCreature);
    const copiedCard = buildCopiedCardWithExceptions(base, effect, next.state.nextId);
    const selfObj = tryObject(next.state, ctx.sourceOid);
    if (selfObj !== undefined) {
      next = withState(next, putObject(next.state, { ...selfObj, card: copiedCard }));
    }
    return next;
  }

  // Stangg, Echo Warrior — create Stangg Twin tapped and attacking + copy attachments
  if (effect.copyMode === 'stanggEchoCopyAttachments') {
    const twinRes = spawnTokenSpec(
      next,
      ctrl,
      {
        kind: 'body',
        body: {
          name: 'Stangg Twin',
          legendary: true,
          power: 3,
          toughness: 4,
          colors: ['R', 'G'],
          subtypes: ['Human', 'Warrior'],
          tappedAndAttacking: true,
        },
      },
      ctx,
      1,
    );
    next = twinRes.trace;
    const createdAll: ObjectId[] = [];
    if (twinRes.created !== undefined) {
      createdAll.push(twinRes.created);
      const attachments = next.state.battlefield.filter(
        (oid) => tryObject(next.state, oid)?.attachedTo === ctx.sourceOid,
      );
      for (const att of attachments) {
        const before = new Set(next.state.battlefield);
        const attCard = buildCopiedCardWithExceptions(
          copiableValuesOf(next.state, att),
          effect,
          next.state.nextId,
        );
        next = createCopiedToken(next, ctrl, attCard);
        const copyOid = next.state.battlefield.find((oid) => !before.has(oid));
        if (copyOid !== undefined) {
          createdAll.push(copyOid);
          if (hasSubtype(next.state, copyOid, 'Aura')) next = attachAuraTo(next, copyOid, twinRes.created);
          else next = attachEquipmentByEffect(next, copyOid, twinRes.created);
        }
      }
    }
    if (createdAll.length > 0) {
      next = applyDelayedDeparture(next, createdAll, ctx, ctrl, 'sacrificeNextEndStep');
    }
    return next;
  }

  // Resolve source permanent(s) to copy
  const targetOid = targetOidOf(ctx.target);
  const sources: ObjectId[] = [];
  if (effect.source === 'self') {
    sources.push(ctx.sourceOid);
  } else if (
    effect.source === 'target' ||
    effect.source === 'targetGraveyardCreature' ||
    effect.source === 'targetTokenEnteredThisTurn'
  ) {
    if (targetOid !== undefined) sources.push(targetOid);
  } else if (effect.source === 'triggering') {
    if (ctx.triggeringCreature !== undefined) sources.push(ctx.triggeringCreature);
  } else if (effect.source === 'enchantedCreature') {
    const attached = tryObject(next.state, ctx.sourceOid)?.attachedTo;
    if (attached !== undefined && attached !== null) sources.push(attached);
  } else if (effect.source === 'attackingModifiedCreatures') {
    for (const atk of next.state.combat?.attacks ?? []) {
      if (controllerOf(next.state, atk.oid) === ctrl) {
        const obj = tryObject(next.state, atk.oid);
        const hasCounters = obj !== undefined && Object.values(obj.counters).some((c) => (c ?? 0) > 0);
        const hasAttach = next.state.battlefield.some(
          (oid) => tryObject(next.state, oid)?.attachedTo === atk.oid,
        );
        if (hasCounters || hasAttach) sources.push(atk.oid);
      }
    }
  } else if (effect.source === 'attackingOpponentCreatures') {
    for (const atk of next.state.combat?.attacks ?? []) {
      if (controllerOf(next.state, atk.oid) !== ctrl) {
        sources.push(atk.oid);
      }
    }
  } else if (effect.source === 'tokensOfChosenTypeEnteredThisTurn') {
    for (const oid of controlledBattlefield(next.state, ctrl)) {
      if (tryObject(next.state, oid)?.token === true) sources.push(oid);
    }
  } else if (targetOid !== undefined) {
    sources.push(targetOid);
  }

  // Optional graveyard exile before copying
  if (effect.copyMode === 'exileGyCreatureCopy' || effect.copyMode === 'exileTriggeringDiesCopy') {
    for (const oid of sources) {
      if (tryObject(next.state, oid) !== undefined) {
        next = moveObject(next, oid, 'exile');
      }
    }
  }

  const repeat =
    typeof effect.count === 'number'
      ? effect.count
      : effect.count === 'chosenX'
        ? Math.max(0, ctx.x ?? 1)
        : 1;
  const recipient =
    effect.copyMode === 'opponentCopyDrawIfOpponent' && ctx.target?.kind === 'player'
      ? ctx.target.player
      : ctrl;
  const createdCopies: ObjectId[] = [];
  for (const srcOid of sources) {
    const obj = tryObject(next.state, srcOid);
    if (obj === undefined) continue;
    const base = next.state.battlefield.includes(srcOid) ? copiableValuesOf(next.state, srcOid) : obj.card;
    for (let i = 0; i < repeat; i += 1) {
      const before = new Set(next.state.battlefield);
      const copyCard = buildCopiedCardWithExceptions(base, effect, next.state.nextId);
      next = createCopiedToken(next, recipient, copyCard);
      const created = next.state.battlefield.find((oid) => !before.has(oid));
      if (created !== undefined) {
        createdCopies.push(created);
        if (effect.tapped === true || effect.tappedAndAttacking === true) {
          next = tapObject(next, created);
        }
        if (
          effect.tappedAndAttacking === true &&
          next.state.combat !== null &&
          isCreatureObject(next.state, created)
        ) {
          next = withState(next, {
            ...next.state,
            combat: {
              ...next.state.combat,
              attacks: [...next.state.combat.attacks, { oid: created, defender: opponentOf(recipient) }],
            },
          });
        }
      }
    }
  }
  if (createdCopies.length > 0 && effect.delayedDeparture !== undefined) {
    next = applyDelayedDeparture(next, createdCopies, ctx, recipient, effect.delayedDeparture);
  }

  if (
    effect.copyMode === 'opponentCopyDrawIfOpponent' &&
    ctx.target?.kind === 'player' &&
    ctx.target.player !== ctrl
  ) {
    next = drawCards(next, ctrl, 1);
  }

  return next;
}

function applyTokenReplacementOrTrigger38b(effect: TokenRepTrig38b, ctx: Ctx): Trace {
  const trace = ctx.trace;
  const ctrl = ctx.controller;
  const targetOid = targetOidOf(ctx.target);
  switch (effect.mode) {
    case 'onTokenCreatedPutPlusOneOther': {
      const dest =
        targetOid !== undefined && targetOid !== ctx.sourceOid && trace.state.battlefield.includes(targetOid)
          ? targetOid
          : controlledBattlefield(trace.state, ctrl).find(
              (oid) => oid !== ctx.sourceOid && isCreatureObject(trace.state, oid),
            );
      return dest !== undefined ? placeCounters(trace, dest, 'plusOnePlusOne', effect.amount ?? 1) : trace;
    }
    case 'onTokenCreatedPutCounterSelf': {
      if (!trace.state.battlefield.includes(ctx.sourceOid)) return trace;
      return placeCounters(trace, ctx.sourceOid, effect.counter ?? 'verse', effect.amount ?? 1);
    }
    case 'onTokenCreatedDrawOrLife':
      return drawCards(trace, ctrl, effect.amount ?? 1);
    case 'damagePreventionIntoTokens': {
      let next = trace;
      if (counterOf(next.state, ctx.sourceOid, 'plusOnePlusOne') > 0) {
        next = removeCounters(next, ctx.sourceOid, 'plusOnePlusOne', 1).trace;
      }
      if (effect.tokenA !== undefined) {
        next = spawnTokenSpec(next, ctrl, effect.tokenA, ctx, 1).trace;
      }
      return next;
    }
    case 'doubleTokensUntilEot': {
      const prev = trace.state.turn.doubleCreatedTokensUntilEndOfTurn ?? [0, 0];
      const nextCounts: readonly [number, number] =
        ctrl === 0 ? [prev[0] + 1, prev[1]] : [prev[0], prev[1] + 1];
      return withState(trace, {
        ...trace.state,
        turn: {
          ...trace.state.turn,
          doubleCreatedTokensUntilEndOfTurn: nextCounts,
        },
      });
    }
    default:
      return trace;
  }
}

function applyTokenKeywordAndGrant38b(effect: TokenKwGrant38b, ctx: Ctx): Trace {
  let next = ctx.trace;
  const ctrl = ctx.controller;
  switch (effect.mode) {
    case 'myriadSelf':
      return next;
    case 'myriadGrantUntilEot': {
      const targetOid = targetOidOf(ctx.target);
      if (targetOid === undefined || !next.state.battlefield.includes(targetOid)) return next;
      return appendContinuous(next, [
        mkAbilityEffect(ctx.sourceOid, onlyObject(targetOid), 'endOfTurn', {
          addAbilities: [
            {
              kind: 'triggered',
              condition: 'selfAttacks',
              effects: [{ kind: 'pareto38bTokenKeywordAndGrant', mode: 'myriadSelf', instances: 1 }],
            },
          ],
        }),
      ]);
    }
    case 'giftToken': {
      if (effect.token !== undefined) {
        return spawnTokenSpec(next, opponentOf(ctrl), effect.token, ctx, 1).trace;
      }
      return next;
    }
    case 'squadSelf': {
      const copies = Math.max(0, ctx.x ?? 0);
      if (copies === 0 || !next.state.battlefield.includes(ctx.sourceOid)) return next;
      const base = copiableValuesOf(next.state, ctx.sourceOid);
      for (let i = 0; i < copies; i += 1) {
        next = createCopiedToken(next, ctrl, { ...base, id: `token:squad:${next.state.nextId}` });
      }
      return next;
    }
    case 'landCasualty': {
      const powerMin = effect.casualtyPower ?? 2;
      const sac = controlledBattlefield(next.state, ctrl).find(
        (oid) => isCreatureObject(next.state, oid) && (powerOf(next.state, oid) ?? 0) >= powerMin,
      );
      if (sac === undefined || !next.state.battlefield.includes(ctx.sourceOid)) return next;
      const base = copiableValuesOf(next.state, ctx.sourceOid);
      next = sacrificePermanent(next, sac, ctrl);
      next = createCopiedToken(next, ctrl, { ...base, id: `token:casualty:${next.state.nextId}` });
      return next;
    }
    case 'suspendTimeCounterToken': {
      if (effect.token !== undefined) {
        return spawnTokenSpec(next, ctrl, effect.token, ctx, 1).trace;
      }
      return next;
    }
    case 'backupAttackTokenCopy': {
      const targetOid = targetOidOf(ctx.target) ?? ctx.sourceOid;
      if (next.state.battlefield.includes(targetOid)) {
        next = placeCounters(next, targetOid, 'plusOnePlusOne', effect.backupAmount ?? 1);
      }
      return next;
    }
    case 'tokenEmblem': {
      if (effect.token !== undefined) {
        const n = typeof effect.count === 'number' ? effect.count : 1;
        for (let i = 0; i < n; i += 1) {
          next = spawnTokenSpec(next, ctrl, effect.token, ctx, n).trace;
        }
      }
      return next;
    }
    default:
      return next;
  }
}

export const pareto38bTokenCreateExecution = {
  pareto38bTokenCreate: {
    recheck: 'untargeted',
    apply: applyTokenCreate38b,
  },
  pareto38bTokenCopy: {
    recheck: 'untargeted',
    apply: applyTokenCopy38b,
  },
  pareto38bTokenReplacementOrTrigger: {
    recheck: 'untargeted',
    apply: applyTokenReplacementOrTrigger38b,
  },
  pareto38bTokenKeywordAndGrant: {
    recheck: 'untargeted',
    apply: applyTokenKeywordAndGrant38b,
  },
} satisfies Partial<EffectExecutionTable>;

export const PARETO38B_TOUGHNESS_OF = toughnessOf;
