import {
  COLORS,
  mana,
  manaValue,
  STANDARD_BLOOD_TOKEN,
  STANDARD_CLUE_TOKEN,
  STANDARD_ELDRAZI_SCION_TOKEN,
  STANDARD_ELDRAZI_SPAWN_TOKEN,
  STANDARD_FOOD_TOKEN,
  STANDARD_POWERSTONE_TOKEN,
  STANDARD_TREASURE_TOKEN,
  ZERO_MANA_COST,
  type ArtifactCard,
  type Card,
  type CreatureCard,
  type LandCard,
  type ManaColor,
  type Pareto29aDynamicCount,
  type Pareto29aManaAmount,
  type Pareto29aTokenBody,
  type Pareto29aTokenCondition,
  type Pareto29aTokenKind,
  type TokenSpec,
} from '@mtg/dsl';
import { attachAuraTo } from '../attach';
import { counterCount, onlyObject, type AbilityChangeEffect, type ControlEffect } from '../continuous';
import { placeCounters } from '../counters';
import { sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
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
import {
  addManaToPool,
  commanderColorIdentityOf,
  executePayment,
  planPayment,
  resolveManaProduces,
} from '../mana';
import { lookupObject } from '../object-table';
import { scheduleTokenDeparture } from '../token-departure';
import type { Trace } from '../trace';
import { updatePlayer, withState } from '../trace';
import { createCopiedToken, createToken, drawCards, moveObject, tapObject, tryObject } from '../zones';

/** CR 111.10r: Map artifact token. */
const MAP_TOKEN_SPEC: TokenSpec = {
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

function buildDecayedZombieCard(): CreatureCard {
  return {
    id: 'token-decayed-zombie',
    kind: 'creature',
    name: 'Zombie',
    rarity: 'common',
    set: { code: 'TKN', collectorNumber: 0 },
    manaCost: ZERO_MANA_COST,
    colors: ['B'],
    supertypes: [],
    subtypes: ['Zombie'],
    artifact: false,
    power: 2,
    toughness: 2,
    keywords: [],
    effects: [],
    costReduction: null,
    abilities: [
      { kind: 'static', scope: 'self', subtype: null, modification: { kind: 'cantBlock' } },
      {
        kind: 'triggered',
        condition: 'selfAttacks',
        effects: [{ kind: 'scheduleSelfSacrificeAtEndOfCombat' }],
      },
    ],
  };
}

function buildIncubatorCard(): ArtifactCard {
  return {
    id: 'token-incubator',
    kind: 'artifact',
    name: 'Incubator',
    rarity: 'common',
    set: { code: 'TKN', collectorNumber: 0 },
    manaCost: ZERO_MANA_COST,
    colors: [],
    supertypes: [],
    subtypes: ['Incubator'],
    keywords: [],
    effects: [],
    costReduction: null,
    abilities: [
      {
        kind: 'activated',
        cost: { mana: mana({ generic: 2 }), tapSelf: false, sacrificeSelf: false },
        transformSelf: true,
        effects: [],
      },
    ],
    backFace: {
      kind: 'creature',
      name: 'Phyrexian',
      colors: [],
      supertypes: [],
      subtypes: ['Phyrexian'],
      artifact: true,
      power: 0,
      toughness: 0,
      keywords: [],
      effects: [],
      abilities: [],
      costReduction: null,
    },
  };
}

function buildWizardPingCard(body: Pareto29aTokenBody): CreatureCard {
  return {
    id: 'token-wizard-ping',
    kind: 'creature',
    name: body.name ?? body.subtypes.join(' '),
    rarity: 'common',
    set: { code: 'TKN', collectorNumber: 0 },
    manaCost: ZERO_MANA_COST,
    colors: [...body.colors],
    supertypes: body.legendary === true ? ['legendary'] : [],
    subtypes: [...body.subtypes],
    artifact: body.artifact === true,
    power: typeof body.power === 'number' ? body.power : 0,
    toughness: typeof body.toughness === 'number' ? body.toughness : 1,
    keywords: [...body.keywords],
    effects: [],
    costReduction: null,
    abilities: [
      {
        kind: 'triggered',
        condition: 'youCastNoncreatureSpell',
        effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'noTarget' }, players: 'eachOpponent' }],
      },
    ],
  };
}

function buildSparkElementalCard(body: Pareto29aTokenBody): CreatureCard {
  return {
    id: 'token-spark-elemental',
    kind: 'creature',
    name: body.name ?? 'Spark Elemental',
    rarity: 'common',
    set: { code: 'TKN', collectorNumber: 0 },
    manaCost: ZERO_MANA_COST,
    colors: [...body.colors],
    supertypes: [],
    subtypes: [...body.subtypes],
    artifact: body.artifact === true,
    power: typeof body.power === 'number' ? body.power : 3,
    toughness: typeof body.toughness === 'number' ? body.toughness : 1,
    keywords: [...body.keywords],
    effects: [],
    costReduction: null,
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'phase', step: 'end' },
        effects: [{ kind: 'sacrificeSelf', target: { kind: 'selfCreature' } }],
      },
    ],
  };
}

function buildNewPlanetLandCard(): LandCard {
  return {
    id: 'token-new-planet',
    kind: 'land',
    name: 'New Planet',
    rarity: 'common',
    set: { code: 'TKN', collectorNumber: 0 },
    colors: [],
    supertypes: [],
    subtypes: ['Planet'],
    producesMana: [...COLORS],
    keywords: [],
    effects: [],
    abilities: [],
    costReduction: null,
  };
}

function buildNamedManaArtifactCard(kind: 'Lotus' | 'ReplicatedRing'): ArtifactCard {
  if (kind === 'Lotus') {
    return {
      id: 'token-lotus',
      kind: 'artifact',
      name: 'Lotus',
      rarity: 'common',
      set: { code: 'TKN', collectorNumber: 0 },
      manaCost: ZERO_MANA_COST,
      colors: [],
      supertypes: [],
      subtypes: [],
      keywords: [],
      effects: [],
      costReduction: null,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: true },
          effects: [{ kind: 'addMana', produces: [...COLORS], amount: 3 }],
        },
      ],
    };
  }
  return {
    id: 'token-replicated-ring',
    kind: 'artifact',
    name: 'Replicated Ring',
    rarity: 'common',
    set: { code: 'TKN', collectorNumber: 0 },
    manaCost: ZERO_MANA_COST,
    colors: [],
    supertypes: ['snow'],
    subtypes: [],
    keywords: [],
    effects: [],
    costReduction: null,
    abilities: [
      {
        kind: 'activated',
        cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
        effects: [{ kind: 'addMana', produces: [...COLORS], amount: 1 }],
      },
    ],
  };
}

function tokenSpecFromBody(body: Pareto29aTokenBody, xVal: number): TokenSpec {
  const power = body.power === 'X' ? Math.max(0, xVal) : body.power;
  const toughness = body.toughness === 'X' ? Math.max(0, xVal) : body.toughness;
  if (body.ability === 'eldraziSpawn') return STANDARD_ELDRAZI_SPAWN_TOKEN;
  if (body.ability === 'eldraziScion') return STANDARD_ELDRAZI_SCION_TOKEN;

  let abilities: TokenSpec['abilities'];
  let keywordAbilities: TokenSpec['keywordAbilities'] =
    body.extraKeywords !== undefined
      ? body.extraKeywords.map((kw) =>
          kw === 'islandwalk'
            ? { kind: 'landwalk', landType: 'Island' }
            : kw === 'swampwalk'
              ? { kind: 'landwalk', landType: 'Swamp' }
              : kw === 'forestwalk'
                ? { kind: 'landwalk', landType: 'Forest' }
                : { kind: kw },
        )
      : undefined;
  switch (body.ability) {
    case 'devilDiesPing':
      abilities = [
        {
          kind: 'triggered',
          condition: 'selfDies',
          effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
        },
      ];
      break;
    case 'pestDiesLife':
      abilities = [
        {
          kind: 'triggered',
          condition: 'selfDies',
          effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
        },
      ];
      break;
    case 'pestAttacksLife':
      abilities = [
        {
          kind: 'triggered',
          condition: 'selfAttacks',
          effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
        },
      ];
      break;
    case 'ratCantBlock':
      abilities = [{ kind: 'static', scope: 'self', subtype: null, modification: { kind: 'cantBlock' } }];
      break;
    case 'mercenaryPump':
      abilities = [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'pumpUntilEndOfTurn',
              power: 1,
              toughness: 0,
              target: { kind: 'targetCreatureYouControl' },
            },
          ],
        },
      ];
      break;
    case 'karnstruct':
      abilities = [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: {
            kind: 'statBonusPer',
            power: 1,
            toughness: 1,
            each: { kind: 'countMatching', filter: { cardTypes: ['artifact'] }, whose: 'you' },
          },
        },
      ];
      break;
    case 'firebending1':
      abilities = [
        {
          kind: 'triggered',
          condition: 'selfAttacks',
          effects: [{ kind: 'addMana', produces: ['R'], amount: 1 }],
        },
      ];
      break;
    case 'elfManaG':
      abilities = [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'addMana', produces: ['G'], amount: 1 }],
        },
      ];
      break;
    case 'dragonEgg':
      keywordAbilities = [{ kind: 'defender' }];
      abilities = [
        {
          kind: 'triggered',
          condition: 'selfDies',
          effects: [
            {
              kind: 'createToken',
              count: 1,
              token: {
                name: 'Dragon',
                subtypes: ['Dragon'],
                power: 2,
                toughness: 2,
                colors: ['R'],
                keywords: ['flying'],
                abilities: [
                  {
                    kind: 'activated',
                    cost: { mana: mana({ R: 1 }), tapSelf: false, sacrificeSelf: false },
                    effects: [
                      {
                        kind: 'pumpUntilEndOfTurn',
                        power: 1,
                        toughness: 0,
                        target: { kind: 'selfCreature' },
                      },
                    ],
                  },
                ],
              },
            },
          ],
        },
      ];
      break;
    default:
      break;
  }

  return {
    name: body.name ?? body.subtypes.join(' '),
    subtypes: [...body.subtypes],
    power,
    toughness,
    colors: [...body.colors],
    keywords: [...body.keywords],
    ...(body.artifact === true ? { artifact: true as const } : {}),
    ...(body.enchantment === true ? { enchantment: true as const } : {}),
    ...(body.legendary === true ? { legendary: true as const } : {}),
    ...(body.tapped === true ? { entersTapped: true as const } : {}),
    ...(body.tappedAndAttacking === true ? { entersTappedAndAttacking: true as const } : {}),
    ...(keywordAbilities !== undefined ? { keywordAbilities } : {}),
    ...(abilities !== undefined ? { abilities, quoteAbilities: true as const } : {}),
  };
}

function createSingleDynamicToken(
  trace: Trace,
  controller: PlayerId,
  token: Pareto29aTokenKind,
  tapped: boolean,
  xVal: number,
  setCode?: string,
): Trace {
  if (typeof token === 'string') {
    if (token === 'Map') {
      const spec = tapped ? { ...MAP_TOKEN_SPEC, entersTapped: true as const } : MAP_TOKEN_SPEC;
      return createToken(trace, controller, spec, setCode);
    }
    if (token === 'NewPlanet') {
      const start = trace.events.length;
      let next = createCopiedToken(trace, controller, buildNewPlanetLandCard());
      const oid = next.events.slice(start).find((e) => e.type === 'tokenCreated')?.oid;
      if (oid !== undefined) next = tapObject(next, oid);
      return next;
    }
    if (token === 'Lotus' || token === 'ReplicatedRing') {
      const start = trace.events.length;
      let next = createCopiedToken(trace, controller, buildNamedManaArtifactCard(token));
      if (tapped) {
        const oid = next.events.slice(start).find((e) => e.type === 'tokenCreated')?.oid;
        if (oid !== undefined) next = tapObject(next, oid);
      }
      return next;
    }
    const baseSpec =
      token === 'Treasure'
        ? STANDARD_TREASURE_TOKEN
        : token === 'Food'
          ? STANDARD_FOOD_TOKEN
          : token === 'Clue'
            ? STANDARD_CLUE_TOKEN
            : token === 'Blood'
              ? STANDARD_BLOOD_TOKEN
              : STANDARD_POWERSTONE_TOKEN;
    const spec = tapped ? { ...baseSpec, entersTapped: true as const } : baseSpec;
    return createToken(trace, controller, spec, setCode);
  }
  if (token.ability === 'wizardPing' || token.ability === 'sparkElemental') {
    const start = trace.events.length;
    const card = token.ability === 'wizardPing' ? buildWizardPingCard(token) : buildSparkElementalCard(token);
    let next = createCopiedToken(trace, controller, card);
    if (tapped || token.tapped === true) {
      const oid = next.events.slice(start).find((e) => e.type === 'tokenCreated')?.oid;
      if (oid !== undefined) next = tapObject(next, oid);
    }
    return next;
  }
  const spec = tokenSpecFromBody(token, xVal);
  const finalSpec = tapped && !spec.entersTapped ? { ...spec, entersTapped: true as const } : spec;
  const start = trace.events.length;
  let next = createToken(trace, controller, finalSpec, setCode);
  if (token.tappedAndAttacking === true && next.state.combat !== null) {
    const createdOids = next.events.slice(start).flatMap((e) => (e.type === 'tokenCreated' ? [e.oid] : []));
    const defender = opponentOf(controller);
    next = withState(next, {
      ...next.state,
      combat: {
        ...next.state.combat,
        attacks: [...next.state.combat.attacks, ...createdOids.map((oid) => ({ oid, defender }))],
      },
    });
  }
  return next;
}

function addPoisonCounters(trace: Trace, player: PlayerId, amount: number): Trace {
  return withState(
    trace,
    updatePlayer(trace.state, player, (seat) => ({
      ...seat,
      poison: (seat.poison ?? 0) + amount,
    })),
  );
}

function adjustLife(trace: Trace, player: PlayerId, delta: number): Trace {
  return withState(
    trace,
    updatePlayer(trace.state, player, (seat) => ({
      ...seat,
      life: seat.life + delta,
    })),
  );
}

function evaluateDynamicManaAmount(
  amount: Pareto29aManaAmount,
  ctx: Parameters<EffectExecution<'addManaWithSpendRule'>['apply']>[1],
): number {
  const state = ctx.trace.state;
  if (typeof amount === 'number') return amount;
  switch (amount) {
    case 'sourcePower':
      return Math.max(0, powerOf(state, ctx.sourceOid) ?? 0);
    case 'sourceToughness':
      return Math.max(0, toughnessOf(state, ctx.sourceOid) ?? 0);
    case 'cardsDrawnThisTurn':
      return state.turn.cardsDrawnThisTurn?.[ctx.controller] ?? 0;
    case 'cardsInGraveyardCreatures':
      return state.players[ctx.controller].graveyard.filter(
        (oid) => lookupObject(state.objects, oid)?.card.kind === 'creature',
      ).length;
    case 'greatestCreaturePower': {
      let best = 0;
      for (const oid of state.battlefield) {
        if (controllerOf(state, oid) === ctx.controller && isCreatureObject(state, oid)) {
          best = Math.max(best, powerOf(state, oid) ?? 0);
        }
      }
      return best;
    }
    case 'greatestCreaturePowerEnteredThisTurn': {
      let best = 0;
      for (const oid of state.battlefield) {
        const obj = lookupObject(state.objects, oid);
        if (
          obj !== undefined &&
          obj.enteredTurn === state.turn.number &&
          controllerOf(state, oid) === ctx.controller &&
          isCreatureObject(state, oid)
        ) {
          best = Math.max(best, powerOf(state, oid) ?? 0);
        }
      }
      return best;
    }
    case 'greatestOtherCreatureToughness': {
      let best = 0;
      for (const oid of state.battlefield) {
        if (
          oid !== ctx.sourceOid &&
          controllerOf(state, oid) === ctx.controller &&
          isCreatureObject(state, oid)
        ) {
          best = Math.max(best, toughnessOf(state, oid) ?? 0);
        }
      }
      return best;
    }
    case 'lifeGainedThisTurn':
      return state.turn.lifeGainedThisTurn?.[ctx.controller] ?? 0;
    case 'greatestCommanderManaValue': {
      const cmdOid = state.commander?.cards[ctx.controller];
      if (cmdOid === undefined || !state.battlefield.includes(cmdOid)) return 0;
      if (controllerOf(state, cmdOid) !== ctx.controller) return 0;
      const obj = lookupObject(state.objects, cmdOid);
      if (obj === undefined || !('manaCost' in obj.card) || obj.card.manaCost === undefined) return 0;
      return manaValue(obj.card.manaCost);
    }
    case 'mostCommonCreatureType': {
      const counts = new Map<string, number>();
      for (const oid of state.battlefield) {
        if (controllerOf(state, oid) !== ctx.controller || !isCreatureObject(state, oid)) continue;
        for (const sub of characteristicsOf(state, oid).subtypes) {
          counts.set(sub, (counts.get(sub) ?? 0) + 1);
        }
      }
      let best = 0;
      for (const c of counts.values()) best = Math.max(best, c);
      return best;
    }
    case 'controlledFoodCount':
      return state.battlefield.filter(
        (oid) => controllerOf(state, oid) === ctx.controller && hasSubtype(state, oid, 'Food'),
      ).length;
    case 'controlledPowerAtLeast4Count':
      return state.battlefield.filter(
        (oid) =>
          controllerOf(state, oid) === ctx.controller &&
          isCreatureObject(state, oid) &&
          (powerOf(state, oid) ?? 0) >= 4,
      ).length;
    case 'sourceCounters': {
      const obj = lookupObject(state.objects, ctx.sourceOid);
      if (obj === undefined) return 0;
      let total = 0;
      for (const n of Object.values(obj.counters)) {
        if (typeof n === 'number') total += n;
      }
      return total;
    }
    case 'controlledUrzasLands':
      return state.battlefield.filter(
        (oid) =>
          controllerOf(state, oid) === ctx.controller &&
          hasCardType(state, oid, 'land') &&
          hasSubtype(state, oid, "Urza's"),
      ).length;
  }
}

export function pareto29aManaConditionMet(
  state: Parameters<typeof controllerOf>[0],
  controller: PlayerId,
  sourceOid: ObjectId,
  cond: NonNullable<Parameters<EffectExecution<'addManaWithSpendRule'>['apply']>[0]['activateCondition']>,
): boolean {
  if (cond === 'opponentTurnOnly') return state.turn.active !== controller;
  if (cond === 'metalcraft') {
    const count = state.battlefield.filter(
      (oid) => controllerOf(state, oid) === controller && hasCardType(state, oid, 'artifact'),
    ).length;
    return count >= 3;
  }
  if (cond === 'threeLandsSameName') {
    const names = new Map<string, number>();
    for (const oid of state.battlefield) {
      if (controllerOf(state, oid) !== controller || !hasCardType(state, oid, 'land')) continue;
      const n = characteristicsOf(state, oid).name;
      const next = (names.get(n) ?? 0) + 1;
      if (next >= 3) return true;
      names.set(n, next);
    }
    return false;
  }
  if (cond === 'playedLandThisTurnSwap') return true;
  if (typeof cond === 'object' && cond.kind === 'controlsLandSubtype') {
    return state.battlefield.some(
      (oid) => controllerOf(state, oid) === controller && hasSubtype(state, oid, cond.subtype),
    );
  }
  if (typeof cond === 'object' && cond.kind === 'selfHasCountersAtLeast') {
    const obj = lookupObject(state.objects, sourceOid);
    if (obj === undefined) return false;
    const count =
      (obj.counters as unknown as Readonly<Record<string, number | undefined>>)[cond.counter] ?? 0;
    return count >= cond.count;
  }
  return true;
}

function evaluateDynamicCount(
  count: Pareto29aDynamicCount,
  ctx: Parameters<EffectExecution<'createDynamicToken'>['apply']>[1],
): number {
  const state = ctx.trace.state;
  const opp = opponentOf(ctx.controller);
  if (typeof count === 'number') return count;
  if (typeof count === 'object' && count.kind === 'controlledSubtypesOr') {
    const [s1, s2] = count.subtypes;
    return state.battlefield.filter(
      (oid) =>
        controllerOf(state, oid) === ctx.controller &&
        isCreatureObject(state, oid) &&
        (hasSubtype(state, oid, s1) || hasSubtype(state, oid, s2)),
    ).length;
  }
  switch (count) {
    case 'chosenX':
      return Math.max(0, ctx.x ?? 0);
    case 'twiceChosenX':
      return Math.max(0, (ctx.x ?? 0) * 2);
    case 'creaturesDiedThisTurn':
      return (state.turn.battlefieldDeparturesThisTurn ?? []).filter((d) => d.creature && d.died).length;
    case 'otherCreaturesYouControl':
      return state.battlefield.filter(
        (oid) =>
          oid !== ctx.sourceOid &&
          controllerOf(state, oid) === ctx.controller &&
          isCreatureObject(state, oid),
      ).length;
    case 'creaturesOnBattlefield':
      return state.battlefield.filter((oid) => isCreatureObject(state, oid)).length;
    case 'creaturesOpponentsControl':
      return state.battlefield.filter(
        (oid) => controllerOf(state, oid) === opp && isCreatureObject(state, oid),
      ).length;
    case 'opponentsYouHave':
      return 1;
    case 'creaturesAttackingYou':
      return state.combat === null
        ? 0
        : state.combat.attacks.filter((a) => a.defender === ctx.controller).length;
    case 'landsInYourGraveyard':
      return state.players[ctx.controller].graveyard.filter(
        (oid) => lookupObject(state.objects, oid)?.card.kind === 'land',
      ).length;
    case 'creaturesInYourGraveyard':
      return state.players[ctx.controller].graveyard.filter(
        (oid) => lookupObject(state.objects, oid)?.card.kind === 'creature',
      ).length;
    case 'sourcePlusOneCounters': {
      const obj = lookupObject(state.objects, ctx.sourceOid);
      return obj === undefined ? 0 : counterCount(obj.counters, 'plusOnePlusOne');
    }
    case 'sacrificedCreaturePower':
      return Math.max(0, ctx.referentPower ?? ctx.number({ kind: 'paidSacrificePower' }));
    case 'castSpellManaValue':
      return Math.max(0, ctx.referentManaValue ?? 0);
    case 'nontokenCreaturesEnteredYourControlThisTurn':
      return state.battlefield.filter((oid) => {
        const obj = lookupObject(state.objects, oid);
        return (
          obj !== undefined &&
          !obj.token &&
          obj.enteredTurn === state.turn.number &&
          controllerOf(state, oid) === ctx.controller &&
          isCreatureObject(state, oid)
        );
      }).length;
    case 'defendingPlayerArtifacts':
      return state.battlefield.filter(
        (oid) => controllerOf(state, oid) === opp && hasCardType(state, oid, 'artifact'),
      ).length;
    case 'triggeringDamageAmount':
      return Math.max(0, ctx.triggeringDamageAmount ?? 0);
    case 'opponentsControllingMoreCreatures': {
      const yours = state.battlefield.filter(
        (oid) => controllerOf(state, oid) === ctx.controller && isCreatureObject(state, oid),
      ).length;
      const theirs = state.battlefield.filter(
        (oid) => controllerOf(state, oid) === opp && isCreatureObject(state, oid),
      ).length;
      return theirs > yours ? 1 : 0;
    }
    case 'opponentsFourPlusHand':
      return state.players[opp].hand.length >= 4 ? 1 : 0;
    case 'twoPlusNamedInGraveyard': {
      const cardName = ctx.sourceCard?.name ?? lookupObject(state.objects, ctx.sourceOid)?.card.name;
      const gyCount =
        cardName === undefined
          ? 0
          : state.players[ctx.controller].graveyard.filter(
              (oid) => lookupObject(state.objects, oid)?.card.name === cardName,
            ).length;
      return 2 + gyCount;
    }
    case 'controlledLands':
      return state.battlefield.filter(
        (oid) => controllerOf(state, oid) === ctx.controller && hasCardType(state, oid, 'land'),
      ).length;
    case 'nontokenCreaturesDiedThisTurn':
      return (state.turn.battlefieldDeparturesThisTurn ?? []).filter((d) => d.creature && d.died).length;
    case 'sacrificedCreatureToughness':
      return Math.max(0, ctx.referentToughness ?? ctx.number({ kind: 'paidSacrificeToughness' }));
    case 'colorsAmongControlledPermanents': {
      const seen = new Set<string>();
      for (const oid of state.battlefield) {
        if (controllerOf(state, oid) !== ctx.controller) continue;
        for (const c of characteristicsOf(state, oid).colors) seen.add(c);
      }
      return seen.size;
    }
    case 'manaSpentToCast': {
      const card = ctx.sourceCard ?? lookupObject(state.objects, ctx.sourceOid)?.card;
      if (card === undefined || !('manaCost' in card) || card.manaCost === undefined) return 0;
      return manaValue(card.manaCost);
    }
    default:
      return 0;
  }
}

function tokenConditionHolds(
  cond: Pareto29aTokenCondition,
  token: Pareto29aTokenKind,
  ctx: Parameters<EffectExecution<'createDynamicToken'>['apply']>[1],
): boolean {
  const state = ctx.trace.state;
  const opp = opponentOf(ctx.controller);
  switch (cond) {
    case 'yourTurn':
      return state.turn.active === ctx.controller;
    case 'targetWasTapped': {
      const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : ctx.referentOid;
      if (targetOid === undefined) return false;
      return lookupObject(state.objects, targetOid)?.tapped === true;
    }
    case 'noMatchingToken': {
      const wantedSubtype = typeof token === 'string' ? token : token.subtypes[0];
      if (wantedSubtype === undefined) return true;
      return !state.battlefield.some((oid) => {
        const obj = lookupObject(state.objects, oid);
        return (
          obj !== undefined &&
          obj.token &&
          controllerOf(state, oid) === ctx.controller &&
          hasSubtype(state, oid, wantedSubtype)
        );
      });
    }
    case 'targetMvAtMost2':
      return (ctx.referentManaValue ?? 99) <= 2;
    case 'creatureDiedThisTurn':
      return (state.turn.battlefieldDeparturesThisTurn ?? []).some((d) => d.creature && d.died);
    case 'opponentMoreLands': {
      const yours = state.battlefield.filter(
        (oid) => controllerOf(state, oid) === ctx.controller && hasCardType(state, oid, 'land'),
      ).length;
      const theirs = state.battlefield.filter(
        (oid) => controllerOf(state, oid) === opp && hasCardType(state, oid, 'land'),
      ).length;
      return theirs > yours;
    }
    case 'opponentMoreCreatures': {
      const yours = state.battlefield.filter(
        (oid) => controllerOf(state, oid) === ctx.controller && isCreatureObject(state, oid),
      ).length;
      const theirs = state.battlefield.filter(
        (oid) => controllerOf(state, oid) === opp && isCreatureObject(state, oid),
      ).length;
      return theirs > yours;
    }
    case 'castFromHand':
    case 'paidColorless':
    case 'adamantW':
    case 'adamantU':
    case 'adamantB':
    case 'adamantR':
    case 'adamantG':
      return true;
  }
}

function grantHasteEot(trace: Trace, sourceOid: ObjectId, oids: readonly ObjectId[]): Trace {
  if (oids.length === 0) return trace;
  let counter = trace.state.nextId;
  const added: AbilityChangeEffect[] = [];
  for (const oid of oids) {
    counter += 1;
    added.push({
      id: continuousEffectId(counter),
      sourceOid,
      duration: 'endOfTurn',
      timestamp: counter,
      affects: onlyObject(oid),
      enabledWhile: null,
      kind: 'abilityChange',
      layer: '6',
      addKeywords: ['haste'],
      removeKeywords: [],
      addKeywordAbilities: [],
      removeKeywordAbilities: [],
      addAbilities: [],
      prohibitActivation: false,
      removeAll: false,
    });
  }
  return withState(trace, {
    ...trace.state,
    nextId: counter,
    continuous: [...trace.state.continuous, ...added],
  });
}

function amassForPlayer(
  trace: Trace,
  sourceOid: ObjectId,
  player: PlayerId,
  subtype: string,
  amount: number,
): Trace {
  if (amount <= 0) return trace;
  let current = trace;
  let armyOid = current.state.battlefield.find(
    (oid) => controllerOf(current.state, oid) === player && hasSubtype(current.state, oid, 'Army'),
  );
  if (armyOid === undefined) {
    const start = current.events.length;
    current = createToken(current, player, {
      name: `${subtype} Army`,
      power: 0,
      toughness: 0,
      colors: ['B'],
      subtypes: [subtype, 'Army'],
      keywords: [],
    });
    armyOid = current.events.slice(start).find((e) => e.type === 'tokenCreated')?.oid;
  } else if (!hasSubtype(current.state, armyOid, subtype)) {
    const oid = armyOid;
    current = withState(current, {
      ...current.state,
      nextId: current.state.nextId + 1,
      continuous: [
        ...current.state.continuous,
        {
          id: `pareto29a:amass:${oid}:${String(current.state.nextId)}`,
          kind: 'typeChange',
          layer: '4',
          duration: 'permanent',
          affects: onlyObject(oid),
          timestamp: current.state.nextId,
          sourceOid,
          enabledWhile: null,
          addTypes: [],
          removeTypes: [],
          addSubtypes: [subtype],
          removeAllSubtypes: false,
        },
      ],
    });
  }
  if (armyOid !== undefined) {
    current = placeCounters(current, armyOid, 'plusOnePlusOne', amount, player);
  }
  return current;
}

export const pareto29aTokensManaExecution = {
  addManaWithSpendRule: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      if (
        effect.activateCondition !== undefined &&
        !pareto29aManaConditionMet(current.state, ctx.controller, ctx.sourceOid, effect.activateCondition)
      ) {
        return current;
      }

      let produces: readonly ManaColor[] = effect.produces;
      if (effect.landCouldProduceBasic === true) {
        const found = new Set<ManaColor>();
        for (const oid of current.state.battlefield) {
          if (controllerOf(current.state, oid) !== ctx.controller) continue;
          const obj = lookupObject(current.state.objects, oid);
          if (obj === undefined || !hasCardType(current.state, oid, 'land')) continue;
          if (!obj.card.supertypes.includes('basic')) continue;
          for (const c of resolveManaProduces(
            current.state,
            ctx.controller,
            { kind: 'landCouldProduce', controller: 'you', includeColorless: false },
            new Set(),
            oid,
          )) {
            if (c !== 'C') found.add(c);
          }
        }
        produces = [...found];
      } else if (effect.commanderColorIdentity === true) {
        produces = commanderColorIdentityOf(current.state, ctx.controller);
      } else if (
        effect.activateCondition === 'playedLandThisTurnSwap' &&
        effect.swapProduces !== undefined &&
        current.state.turn.landsPlayed > 0
      ) {
        produces = effect.swapProduces;
      }

      const amount = evaluateDynamicManaAmount(effect.amount, ctx);
      if (amount > 0 && produces.length > 0) {
        if (effect.distribution === 'fixed') {
          for (const pip of produces) {
            current = addManaToPool(current, ctx.controller, ctx.sourceOid, pip, 1);
          }
        } else {
          const chosen: ManaColor = produces[0]!;
          current = addManaToPool(current, ctx.controller, ctx.sourceOid, chosen, amount);
        }
      }

      if (effect.sideEffect === 'eachPlayerLoses1Life') {
        current = adjustLife(current, 0, -1);
        current = adjustLife(current, 1, -1);
      } else if (effect.sideEffect === 'eachOpponentGains1Life') {
        current = adjustLife(current, opponentOf(ctx.controller), 1);
      } else if (effect.sideEffect === 'getTwoPoisonCounters') {
        current = addPoisonCounters(current, ctx.controller, 2);
      } else if (effect.sideEffect === 'getOnePoisonCounter') {
        current = addPoisonCounters(current, ctx.controller, 1);
      } else if (effect.sideEffect === 'targetOpponentGainsControl') {
        const opp = opponentOf(ctx.controller);
        const id = current.state.nextId + 1;
        const ctrl: ControlEffect = {
          id: continuousEffectId(id),
          sourceOid: ctx.sourceOid,
          duration: 'permanent',
          timestamp: id,
          affects: onlyObject(ctx.sourceOid),
          enabledWhile: null,
          kind: 'control',
          layer: '2',
          controller: opp,
        };
        current = withState(current, {
          ...current.state,
          nextId: id,
          continuous: [...current.state.continuous, ctrl],
        });
      } else if (typeof effect.sideEffect === 'object' && effect.sideEffect.kind === 'putSelfCounter') {
        const obj = lookupObject(current.state.objects, ctx.sourceOid);
        if (obj !== undefined && obj.zone === 'battlefield') {
          const prev =
            (obj.counters as unknown as Readonly<Record<string, number | undefined>>)[
              effect.sideEffect.counter
            ] ?? 0;
          current = withState(current, {
            ...current.state,
            objects: {
              ...current.state.objects,
              [ctx.sourceOid]: {
                ...obj,
                counters: {
                  ...obj.counters,
                  [effect.sideEffect.counter]: prev + 1,
                },
              },
            },
          });
        }
      } else if (
        typeof effect.sideEffect === 'object' &&
        effect.sideEffect.kind === 'gainLifeIfControlOtherSubtype'
      ) {
        const sub = effect.sideEffect.subtype;
        const hasOther = current.state.battlefield.some(
          (oid) =>
            oid !== ctx.sourceOid &&
            controllerOf(current.state, oid) === ctx.controller &&
            hasSubtype(current.state, oid, sub),
        );
        if (hasOther) {
          current = adjustLife(current, ctx.controller, effect.sideEffect.amount);
        }
      }

      return current;
    },
  },

  createDecayedToken: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const count =
        typeof effect.count === 'number'
          ? effect.count
          : effect.count === 'twiceChosenX'
            ? Math.max(0, (ctx.x ?? 0) * 2)
            : Math.max(0, ctx.x ?? 0);
      const zombie = buildDecayedZombieCard();
      let current = ctx.trace;
      for (let i = 0; i < count; i += 1) {
        current = createCopiedToken(current, ctx.controller, zombie);
      }
      return current;
    },
  },

  scheduleSelfSacrificeAtEndOfCombat: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const sourceCard =
        ctx.delayedSourceCard ?? ctx.sourceCard ?? tryObject(ctx.trace.state, ctx.sourceOid)?.card;
      return scheduleTokenDeparture(
        ctx.trace,
        {
          sourceOid: ctx.sourceOid,
          sourceCard,
          sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
          controller: ctx.controller,
        },
        { when: 'endOfCombat', action: 'sacrifice' },
        [ctx.sourceOid],
      );
    },
  },

  createDynamicToken: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      if (effect.tokenGate !== undefined && !tokenConditionHolds(effect.tokenGate, effect.token, ctx)) {
        return ctx.trace;
      }
      const count = evaluateDynamicCount(effect.count, ctx);
      if (count <= 0) return ctx.trace;
      const xVal = effect.count === 'sacrificedCreaturePower' ? count : Math.max(0, ctx.x ?? count);
      const recipients: PlayerId[] =
        effect.who === 'youAndTargetOpponent'
          ? [ctx.controller, opponentOf(ctx.controller)]
          : effect.who === 'eachOpponent' || effect.who === 'targetOpponent'
            ? [opponentOf(ctx.controller)]
            : [ctx.controller];
      let current = ctx.trace;
      const eventStart = current.events.length;
      for (const player of recipients) {
        for (let i = 0; i < count; i += 1) {
          current = createSingleDynamicToken(
            current,
            player,
            effect.token,
            effect.tapped === true,
            xVal,
            ctx.sourceCard?.set.code,
          );
        }
      }
      const created = current.events
        .slice(eventStart)
        .flatMap((e) => (e.type === 'tokenCreated' ? [e.oid] : []));
      if (effect.grantHasteUntilEndOfTurn === true) {
        current = grantHasteEot(current, ctx.sourceOid, created);
      }
      if (effect.delayedDeparture !== undefined && created.length > 0) {
        const sourceCard =
          ctx.delayedSourceCard ?? ctx.sourceCard ?? tryObject(current.state, ctx.sourceOid)?.card;
        current = scheduleTokenDeparture(
          current,
          {
            sourceOid: ctx.sourceOid,
            sourceCard,
            sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
            controller: ctx.controller,
          },
          effect.delayedDeparture === 'sacrificeAtNextEndStep'
            ? { when: 'nextEndStep', action: 'sacrifice' }
            : effect.delayedDeparture === 'exileAtNextEndStep'
              ? { when: 'nextEndStep', action: 'exile' }
              : { when: 'endOfCombat', action: 'exile' },
          created,
        );
      }
      return current;
    },
  },

  investigateDynamic: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      if (
        effect.investigateGate === 'creatureDiedThisTurn' &&
        !(ctx.trace.state.turn.battlefieldDeparturesThisTurn ?? []).some((d) => d.creature && d.died)
      ) {
        return ctx.trace;
      }
      if (effect.investigateGate === 'youControlledTarget') {
        const oid = ctx.target?.kind === 'permanent' ? ctx.target.oid : ctx.referentOid;
        if (oid === undefined || controllerOf(ctx.trace.state, oid) !== ctx.controller) return ctx.trace;
      }
      const state = ctx.trace.state;
      let count = 1;
      if (effect.count === 'chosenX') count = Math.max(0, ctx.x ?? 0);
      else if (effect.count === 'opponentsYouHave') count = 1;
      else if (effect.count === 'triggeringDamageAmount')
        count = Math.max(0, ctx.triggeringDamageAmount ?? 0);
      else if (effect.count === 'nontokenAttackingCreatures') {
        count =
          state.combat === null
            ? 0
            : state.combat.attacks.filter((a) => {
                const obj = lookupObject(state.objects, a.oid);
                return obj !== undefined && !obj.token;
              }).length;
      }
      const recipient =
        effect.who === 'targetController'
          ? ctx.target?.kind === 'permanent'
            ? controllerOf(state, ctx.target.oid)
            : opponentOf(ctx.controller)
          : ctx.controller;
      let current = ctx.trace;
      for (let i = 0; i < count; i += 1) {
        current = createToken(current, recipient, STANDARD_CLUE_TOKEN, ctx.sourceCard?.set.code);
      }
      return current;
    },
  },

  createTokenCopyExtended: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      if (effect.onlyIfXAtLeast !== undefined && (ctx.x ?? 0) < effect.onlyIfXAtLeast) {
        return current;
      }
      if (effect.mayPayMana !== undefined) {
        const plan = planPayment(current.state, ctx.controller, effect.mayPayMana);
        if (plan === null) return current;
        current = executePayment(current, ctx.controller, effect.mayPayMana, plan);
      }

      const cardsToCopy: Card[] = [];
      const count = effect.count ?? 1;

      if (effect.subject === 'self') {
        const card = ctx.sourceCard ?? tryObject(current.state, ctx.sourceOid)?.card;
        if (card !== undefined) {
          for (let i = 0; i < count; i += 1) cardsToCopy.push(card);
        }
      } else if (effect.subject === 'triggeringObject') {
        const oid = ctx.triggeringCreature ?? ctx.referentOid;
        if (oid !== undefined) {
          const obj = tryObject(current.state, oid);
          if (obj !== undefined) {
            const card = obj.zone === 'battlefield' ? copiableValuesOf(current.state, oid) : obj.card;
            for (let i = 0; i < count; i += 1) cardsToCopy.push(card);
          }
        }
      } else if (effect.subject === 'target') {
        if (ctx.target?.kind === 'permanent') {
          const obj = tryObject(current.state, ctx.target.oid);
          if (obj?.zone === 'battlefield') {
            const copied = copiableValuesOf(current.state, obj.oid);
            for (let i = 0; i < count; i += 1) cardsToCopy.push(copied);
          }
        }
      } else if (effect.subject === 'graveyardTarget') {
        if (ctx.target?.kind === 'permanent') {
          const obj = lookupObject(current.state.objects, ctx.target.oid);
          if (obj?.zone === 'graveyard') {
            for (let i = 0; i < count; i += 1) cardsToCopy.push(obj.card);
          }
        }
      } else if (
        effect.subject === 'eachCreatureTargetPlayerControls' ||
        effect.subject === 'eachCreatureTargetOpponentControls' ||
        effect.subject === 'eachCreatureOpponentsControl'
      ) {
        const seat: PlayerId =
          effect.subject === 'eachCreatureTargetPlayerControls' && ctx.target?.kind === 'player'
            ? ctx.target.player
            : opponentOf(ctx.controller);
        for (const oid of current.state.battlefield) {
          if (controllerOf(current.state, oid) === seat && isCreatureObject(current.state, oid)) {
            cardsToCopy.push(copiableValuesOf(current.state, oid));
          }
        }
      }

      if (cardsToCopy.length === 0) return current;

      const eventStart = current.events.length;
      for (const baseCard of cardsToCopy) {
        const nextSupertypes =
          effect.notLegendary === true
            ? baseCard.supertypes.filter((s) => s !== 'legendary')
            : baseCard.supertypes;
        const nextKeywords = [...baseCard.keywords];
        if (effect.grantHaste === true && !nextKeywords.includes('haste')) nextKeywords.push('haste');
        if (effect.addKeyword !== undefined && !nextKeywords.includes(effect.addKeyword)) {
          nextKeywords.push(effect.addKeyword);
        }
        const existingSubs = baseCard.subtypes ?? [];
        const extraSubs = (effect.addSubtypes ?? []).filter((s) => !existingSubs.includes(s));
        const mergedSubs = [...existingSubs, ...extraSubs];
        const copyCard: Card =
          baseCard.kind === 'creature'
            ? {
                ...baseCard,
                supertypes: [...nextSupertypes],
                keywords: nextKeywords,
                subtypes: mergedSubs,
                ...(effect.addArtifact === true ? { artifact: true as const } : {}),
                ...(effect.addEnchantment === true ? { enchantment: true as const } : {}),
                ...(effect.overridePower !== undefined ? { power: effect.overridePower } : {}),
                ...(effect.overrideToughness !== undefined ? { toughness: effect.overrideToughness } : {}),
              }
            : ({
                ...baseCard,
                supertypes: [...nextSupertypes],
                keywords: nextKeywords,
                subtypes: mergedSubs,
              } as Card);
        current = createCopiedToken(current, ctx.controller, copyCard);
      }

      const created = current.events
        .slice(eventStart)
        .flatMap((e) => (e.type === 'tokenCreated' ? [e.oid] : []));

      if (effect.tappedAndAttacking === true && created.length > 0) {
        for (const oid of created) {
          current = tapObject(current, oid);
        }
        if (current.state.combat !== null) {
          const defender = opponentOf(ctx.controller);
          current = withState(current, {
            ...current.state,
            combat: {
              ...current.state.combat,
              attacks: [...current.state.combat.attacks, ...created.map((oid) => ({ oid, defender }))],
            },
          });
        }
      }

      if (effect.copySelfPlusOneCounters === true) {
        const srcObj = lookupObject(current.state.objects, ctx.sourceOid);
        const counters = srcObj === undefined ? 0 : counterCount(srcObj.counters, 'plusOnePlusOne');
        if (counters > 0) {
          for (const oid of created) {
            current = placeCounters(current, oid, 'plusOnePlusOne', counters, ctx.controller);
          }
        }
      }

      if (effect.hasteUntilEndOfTurn === true) {
        current = grantHasteEot(current, ctx.sourceOid, created);
      }

      if (effect.delayedDeparture !== undefined && created.length > 0) {
        const sourceCard =
          ctx.delayedSourceCard ?? ctx.sourceCard ?? tryObject(current.state, ctx.sourceOid)?.card;
        current = scheduleTokenDeparture(
          current,
          {
            sourceOid: ctx.sourceOid,
            sourceCard,
            sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
            controller: ctx.controller,
          },
          effect.delayedDeparture === 'sacrificeAtNextEndStep'
            ? { when: 'nextEndStep', action: 'sacrifice' }
            : effect.delayedDeparture === 'exileAtNextEndStep'
              ? { when: 'nextEndStep', action: 'exile' }
              : { when: 'endOfCombat', action: 'exile' },
          created,
        );
      }

      return current;
    },
  },

  incubateDynamic: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const state = ctx.trace.state;
      let counters = 0;
      if (effect.count === 'controlledLands') {
        counters = state.battlefield.filter(
          (oid) => controllerOf(state, oid) === ctx.controller && hasCardType(state, oid, 'land'),
        ).length;
      } else if (effect.count === 'castSpellManaValue') {
        counters = Math.max(0, ctx.referentManaValue ?? 0);
      } else if (effect.count === 'creaturesInYourGraveyard') {
        counters = state.players[ctx.controller].graveyard.filter(
          (oid) => lookupObject(state.objects, oid)?.card.kind === 'creature',
        ).length;
      }
      let current = ctx.trace;
      const card = buildIncubatorCard();
      for (let i = 0; i < effect.times; i += 1) {
        const start = current.events.length;
        current = createCopiedToken(current, ctx.controller, card);
        const createdOid = current.events.slice(start).find((e) => e.type === 'tokenCreated')?.oid;
        if (createdOid !== undefined && counters > 0) {
          current = placeCounters(current, createdOid, 'plusOnePlusOne', counters, ctx.controller);
        }
      }
      return current;
    },
  },

  amassDynamic: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const state = ctx.trace.state;
      let amount = 0;
      if (effect.count === 'attachedEquipment') {
        amount = state.battlefield.filter((oid) => {
          const obj = lookupObject(state.objects, oid);
          return obj?.attachedTo === ctx.sourceOid && hasSubtype(state, oid, 'Equipment');
        }).length;
      } else if (effect.count === 'excessDamage') {
        amount = Math.max(0, ctx.triggeringDamageAmount ?? 0);
      } else if (effect.count === 'targetGraveyardInstantsSorceries') {
        const seat = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
        amount = state.players[seat].graveyard.filter((oid) => {
          const k = lookupObject(state.objects, oid)?.card.kind;
          return k === 'instant' || k === 'sorcery';
        }).length;
      } else if (effect.count === 'targetCreaturePower') {
        amount = Math.max(0, ctx.referentPower ?? 0);
      }
      const recipient =
        effect.who === 'targetController' && ctx.target?.kind === 'permanent'
          ? controllerOf(state, ctx.target.oid)
          : ctx.controller;
      return amassForPlayer(ctx.trace, ctx.sourceOid, recipient, effect.subtype, amount);
    },
  },

  mayPayCreateToken: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      if (effect.manaCost !== undefined) {
        const plan = planPayment(current.state, ctx.controller, effect.manaCost);
        if (plan === null) return current;
        current = executePayment(current, ctx.controller, effect.manaCost, plan);
      }
      if (effect.sacrificeKind !== undefined) {
        const victim = current.state.battlefield.find((oid) => {
          const obj = lookupObject(current.state.objects, oid);
          if (obj === undefined || controllerOf(current.state, oid) !== ctx.controller) return false;
          if (effect.sacrificeKind === 'token') return obj.token;
          if (effect.sacrificeKind === 'anotherPermanent') return oid !== ctx.sourceOid;
          return oid !== ctx.sourceOid && isCreatureObject(current.state, oid);
        });
        if (victim === undefined) return ctx.trace;
        current = sacrificePermanent(current, victim, ctx.controller);
      }
      if (effect.role !== undefined) {
        const targetOid =
          ctx.target?.kind === 'permanent' ? ctx.target.oid : (ctx.referentOid ?? ctx.sourceOid);
        const targetObj = tryObject(current.state, targetOid);
        if (targetObj?.zone === 'battlefield' && isCreatureObject(current.state, targetOid)) {
          for (const oid of [...current.state.battlefield]) {
            const existing = lookupObject(current.state.objects, oid);
            if (
              existing !== undefined &&
              existing.attachedTo === targetOid &&
              controllerOf(current.state, oid) === ctx.controller &&
              existing.card.subtypes.includes('Role')
            ) {
              current = moveObject(current, oid, 'graveyard');
            }
          }
          const start = current.events.length;
          current = createCopiedToken(current, ctx.controller, {
            id: `token-role-${effect.role}`,
            kind: 'enchantment',
            name:
              effect.role === 'youngHero'
                ? 'Young Hero'
                : `${effect.role[0]!.toUpperCase()}${effect.role.slice(1)}`,
            rarity: 'common',
            set: { code: 'TKN', collectorNumber: 0 },
            manaCost: ZERO_MANA_COST,
            colors: [],
            supertypes: [],
            subtypes: ['Aura', 'Role'],
            keywords: [],
            effects: [],
            abilities: [],
            costReduction: null,
            aura: {
              enchant: 'creature',
              modifications:
                effect.role === 'cursed' || effect.role === 'youngHero'
                  ? []
                  : [{ kind: 'statBonus', power: 1, toughness: 1 }],
            },
          });
          const createdOid = current.events.slice(start).find((e) => e.type === 'tokenCreated')?.oid;
          if (createdOid !== undefined) current = attachAuraTo(current, createdOid, targetOid);
        }
        return current;
      }
      if (effect.token !== undefined) {
        const count = effect.count ?? 1;
        for (let i = 0; i < count; i += 1) {
          current = createSingleDynamicToken(
            current,
            ctx.controller,
            effect.token,
            effect.tapped === true,
            1,
            ctx.sourceCard?.set.code,
          );
        }
      }
      return current;
    },
  },

  parleyCreateTokenAndDraw: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      let nonlandCount = 0;
      for (const seat of [ctx.controller, opponentOf(ctx.controller)] as const) {
        const topOid = current.state.players[seat].library[0];
        if (topOid !== undefined) {
          const topObj = lookupObject(current.state.objects, topOid);
          if (topObj !== undefined && topObj.card.kind !== 'land') nonlandCount += 1;
        }
      }
      for (let i = 0; i < nonlandCount; i += 1) {
        current = createSingleDynamicToken(
          current,
          ctx.controller,
          effect.token,
          effect.tapped === true,
          1,
          ctx.sourceCard?.set.code,
        );
      }
      current = drawCards(current, ctx.controller, 1);
      current = drawCards(current, opponentOf(ctx.controller), 1);
      return current;
    },
  },

  temptWithToken: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const x = Math.max(0, ctx.x ?? 0);
      if (x <= 0) return ctx.trace;
      let current = ctx.trace;
      const spec = tokenSpecFromBody(effect.token, x);
      for (let i = 0; i < x; i += 1) {
        current = createToken(current, ctx.controller, spec, ctx.sourceCard?.set.code);
      }
      return current;
    },
  },
} satisfies {
  readonly addManaWithSpendRule: EffectExecution<'addManaWithSpendRule'>;
  readonly createDecayedToken: EffectExecution<'createDecayedToken'>;
  readonly scheduleSelfSacrificeAtEndOfCombat: EffectExecution<'scheduleSelfSacrificeAtEndOfCombat'>;
  readonly createDynamicToken: EffectExecution<'createDynamicToken'>;
  readonly investigateDynamic: EffectExecution<'investigateDynamic'>;
  readonly createTokenCopyExtended: EffectExecution<'createTokenCopyExtended'>;
  readonly incubateDynamic: EffectExecution<'incubateDynamic'>;
  readonly amassDynamic: EffectExecution<'amassDynamic'>;
  readonly mayPayCreateToken: EffectExecution<'mayPayCreateToken'>;
  readonly parleyCreateTokenAndDraw: EffectExecution<'parleyCreateTokenAndDraw'>;
  readonly temptWithToken: EffectExecution<'temptWithToken'>;
};
