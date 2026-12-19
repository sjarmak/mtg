import {
  COLORS,
  mana,
  STANDARD_TREASURE_TOKEN,
  ZERO_MANA_COST,
  type ArtifactCard,
  type Card,
  type EnchantmentCard,
  type ManaColor,
  type Pareto26cTokenProfile,
  type RoleTokenKind,
  type TokenSpec,
} from '@mtg/dsl';
import { attachAuraTo } from '../attach';
import { conditionHolds } from '../characteristics';
import { onlyObject, type CopyEffect } from '../continuous';
import { placeCounters } from '../counters';
import type { EffectExecution } from '../effects';
import { continuousEffectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import { controllerOf, derivedCharacteristics, hasCardType, isCreatureObject } from '../layers';
import { addManaToPool, executePayment, planPayment, resolveManaProduces } from '../mana';
import { lookupObject } from '../object-table';
import { scheduleTokenDeparture } from '../token-departure';
import type { Trace } from '../trace';
import { withState } from '../trace';
import { createCopiedToken, createToken, drawCards, moveObject, tapObject, tryObject } from '../zones';

export function tokenSpecFromProfile(profile: Pareto26cTokenProfile): TokenSpec {
  return {
    name: profile.subtypes.join(' '),
    subtypes: [...profile.subtypes],
    power: profile.power,
    toughness: profile.toughness,
    colors: [...profile.colors],
    keywords: [...profile.keywords],
    ...(profile.artifact === true ? { artifact: true as const } : {}),
    ...(profile.tapped === true ? { entersTapped: true as const } : {}),
  };
}

function buildRoleAuraCard(role: RoleTokenKind): EnchantmentCard {
  const base = {
    id: `token-role-${role}`,
    kind: 'enchantment' as const,
    name: role === 'youngHero' ? 'Young Hero' : `${role[0]!.toUpperCase()}${role.slice(1)}`,
    rarity: 'common' as const,
    set: { code: 'TKN', collectorNumber: 0 },
    manaCost: ZERO_MANA_COST,
    colors: [],
    supertypes: [],
    subtypes: ['Aura', 'Role'],
    keywords: [],
    effects: [],
    costReduction: null,
  };
  switch (role) {
    case 'wicked':
      return {
        ...base,
        aura: {
          enchant: 'creature',
          modifications: [{ kind: 'statBonus', power: 1, toughness: 1 }],
        },
        abilities: [
          {
            kind: 'triggered',
            condition: 'structured',
            event: { kind: 'selfPutIntoGraveyardFromAnywhere' },
            effects: [{ kind: 'loseLife', amount: 1, target: { kind: 'noTarget' }, players: 'eachOpponent' }],
          },
        ],
      };
    case 'monster':
      return {
        ...base,
        aura: {
          enchant: 'creature',
          modifications: [
            { kind: 'statBonus', power: 1, toughness: 1 },
            { kind: 'grantKeyword', keyword: 'trample' },
          ],
        },
        abilities: [],
      };
    case 'royal':
      return {
        ...base,
        aura: {
          enchant: 'creature',
          modifications: [{ kind: 'statBonus', power: 1, toughness: 1 }],
        },
        abilities: [],
      };
    case 'sorcerer':
      return {
        ...base,
        aura: {
          enchant: 'creature',
          modifications: [{ kind: 'statBonus', power: 1, toughness: 1 }],
        },
        abilities: [
          {
            kind: 'triggered',
            condition: 'structured',
            event: { kind: 'attacks', subject: { orEnchanted: true, filter: { cardTypes: ['creature'] } } },
            effects: [{ kind: 'scry', count: 1 }],
          },
        ],
      };
    case 'youngHero':
      return {
        ...base,
        aura: {
          enchant: 'creature',
          modifications: [],
        },
        abilities: [
          {
            kind: 'triggered',
            condition: 'structured',
            event: { kind: 'attacks', subject: { orEnchanted: true, filter: { cardTypes: ['creature'] } } },
            effects: [
              { kind: 'putCounters', counter: 'plusOnePlusOne', count: 1, target: { kind: 'thatCreature' } },
            ],
          },
        ],
      };
    case 'cursed':
      return {
        ...base,
        aura: {
          enchant: 'creature',
          modifications: [],
        },
        abilities: [],
      };
  }
}

function buildIncubatorTokenCard(): ArtifactCard {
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

function buildExtendedArtifactTokenCard(tokenKind: 'lander' | 'mutagen' | 'junk'): ArtifactCard {
  const base = {
    kind: 'artifact' as const,
    rarity: 'common' as const,
    set: { code: 'TKN', collectorNumber: 0 },
    manaCost: ZERO_MANA_COST,
    colors: [],
    supertypes: [],
    keywords: [],
    effects: [],
    costReduction: null,
  };
  switch (tokenKind) {
    case 'lander':
      return {
        ...base,
        id: 'token-lander',
        name: 'Lander',
        subtypes: ['Lander'],
        abilities: [
          {
            kind: 'activated',
            cost: { mana: mana({ generic: 2 }), tapSelf: true, sacrificeSelf: true },
            effects: [
              {
                kind: 'searchLibrary',
                filter: { supertypes: ['basic'], cardTypes: ['land'] },
                destination: 'battlefieldTapped',
              },
            ],
          },
        ],
      };
    case 'mutagen':
      return {
        ...base,
        id: 'token-mutagen',
        name: 'Mutagen',
        subtypes: ['Mutagen'],
        abilities: [
          {
            kind: 'activated',
            cost: { mana: mana({ generic: 1 }), tapSelf: true, sacrificeSelf: true },
            activateOnlyAsSorcery: true,
            effects: [
              {
                kind: 'putCounters',
                counter: 'plusOnePlusOne',
                count: 1,
                target: { kind: 'targetCreature' },
              },
            ],
          },
        ],
      };
    case 'junk':
      return {
        ...base,
        id: 'token-junk',
        name: 'Junk',
        subtypes: ['Junk'],
        abilities: [
          {
            kind: 'activated',
            cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: true },
            activateOnlyAsSorcery: true,
            effects: [{ kind: 'exileTopCardPlayUntilNextEndStep' }],
          },
        ],
      };
  }
}

/** CR 702.135a: Afterlife N — when this creature dies, create N 1/1 W/B Spirit tokens with flying. */
export function resolveAfterlifeDeath(trace: Trace, controller: PlayerId, count: number): Trace {
  const spec: TokenSpec = {
    name: 'Spirit',
    subtypes: ['Spirit'],
    power: 1,
    toughness: 1,
    colors: ['W', 'B'],
    keywords: ['flying'],
  };
  let current = trace;
  for (let i = 0; i < count; i += 1) {
    current = createToken(current, controller, spec);
  }
  return current;
}

/** CR 702.181a: Mobilize N — create N tapped and attacking 1/1 red Warrior tokens, sacrificed at next end step. */
export function resolveMobilizeAttack(
  trace: Trace,
  sourceOid: ObjectId,
  sourceCard: Card,
  controller: PlayerId,
  count: number,
): Trace {
  const start = trace.events.length;
  const spec: TokenSpec = {
    name: 'Warrior',
    subtypes: ['Warrior'],
    power: 1,
    toughness: 1,
    colors: ['R'],
    keywords: [],
    entersTappedAndAttacking: true,
  };
  let current = trace;
  for (let i = 0; i < count; i += 1) {
    current = createToken(current, controller, spec, sourceCard.set.code);
  }
  const created = current.events
    .slice(start)
    .flatMap((event) => (event.type === 'tokenCreated' ? [event.oid] : []));
  if (created.length > 0 && current.state.combat !== null) {
    const defendingPlayer = opponentOf(controller);
    const addedAttacks = created.map((oid) => ({
      oid,
      defender: defendingPlayer,
    }));
    current = withState(current, {
      ...current.state,
      combat: {
        ...current.state.combat,
        attacks: [...current.state.combat.attacks, ...addedAttacks],
      },
    });
  }
  return scheduleTokenDeparture(
    current,
    { sourceOid, sourceCard, sourceAbilityIndex: 0, controller },
    { when: 'nextEndStep', action: 'sacrifice' },
    created,
  );
}

/** CR 702.175a / 702.157a: Offspring / Squad ETB token copy creation. */
export function resolveOffspringOrSquadEntry(
  trace: Trace,
  sourceCard: Card,
  controller: PlayerId,
  count: number,
  asOneOne: boolean,
): Trace {
  let current = trace;
  const copyCard: Card =
    asOneOne && sourceCard.kind === 'creature' ? { ...sourceCard, power: 1, toughness: 1 } : sourceCard;
  for (let i = 0; i < count; i += 1) {
    current = createCopiedToken(current, controller, copyCard);
  }
  return current;
}

export const pareto26cTokensManaExecution = {
  addManaConditional: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const upgraded = conditionHolds(
        {
          state: ctx.trace.state,
          battlefield: ctx.trace.state.battlefield,
          map: derivedCharacteristics(ctx.trace.state),
        },
        effect.condition,
        ctx.sourceOid,
        ctx.controller,
      );
      if (effect.landCouldProduce === true) {
        const available = resolveManaProduces(
          ctx.trace.state,
          ctx.controller,
          { kind: 'landCouldProduce', controller: 'you', includeColorless: true },
          new Set(),
          ctx.sourceOid,
        );
        const chosen: ManaColor = available[0] ?? 'G';
        const amount = upgraded ? effect.bonusAmount : effect.baseAmount;
        return addManaToPool(ctx.trace, ctx.controller, ctx.sourceOid, chosen, amount);
      }
      const produces = upgraded ? effect.bonusProduces : effect.baseProduces;
      const amount = upgraded ? effect.bonusAmount : effect.baseAmount;
      const chosen: ManaColor = produces[0] ?? 'C';
      return addManaToPool(ctx.trace, ctx.controller, ctx.sourceOid, chosen, amount);
    },
  },

  addManaDifferentColors: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      for (let i = 0; i < effect.amount && i < COLORS.length; i += 1) {
        current = addManaToPool(current, ctx.controller, ctx.sourceOid, COLORS[i]!, 1);
      }
      return current;
    },
  },

  becomeCopyOfTargetNontokenArtifactMvX: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      const target = tryObject(ctx.trace.state, ctx.target.oid);
      if (source?.zone !== 'battlefield' || target?.zone !== 'battlefield') return ctx.trace;
      if (target.token || !hasCardType(ctx.trace.state, target.oid, 'artifact')) return ctx.trace;
      const counter = ctx.trace.state.nextId + 1;
      const copyEffect: CopyEffect = {
        id: continuousEffectId(counter),
        sourceOid: ctx.sourceOid,
        duration: 'permanent',
        timestamp: counter,
        affects: onlyObject(ctx.sourceOid),
        enabledWhile: null,
        kind: 'copy',
        layer: '1',
        copyOf: target.oid,
      };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: counter,
        continuous: [...ctx.trace.state.continuous, copyEffect],
      });
    },
  },

  createRoleToken: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : (ctx.referentOid ?? null);
      if (targetOid === null) return ctx.trace;
      const targetObj = tryObject(ctx.trace.state, targetOid);
      if (targetObj?.zone !== 'battlefield' || !isCreatureObject(ctx.trace.state, targetOid)) {
        return ctx.trace;
      }
      let current = ctx.trace;
      // CR 704.5y: if controller already controls another Role Aura on this creature, put it into the graveyard.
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
      const roleCard = buildRoleAuraCard(effect.role);
      const eventStart = current.events.length;
      current = createCopiedToken(current, ctx.controller, roleCard);
      const createdOid = current.events.slice(eventStart).find((event) => event.type === 'tokenCreated')?.oid;
      if (createdOid !== undefined) {
        current = attachAuraTo(current, createdOid, targetOid);
      }
      return current;
    },
  },

  mayDiscardDrawCards: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const hand = ctx.trace.state.players[ctx.controller].hand;
      if (hand.length < effect.discardCount) return ctx.trace;
      let current = ctx.trace;
      for (let i = 0; i < effect.discardCount; i += 1) {
        const cardOid = current.state.players[ctx.controller].hand[0];
        if (cardOid === undefined) break;
        current = moveObject(current, cardOid, 'graveyard');
      }
      return drawCards(current, ctx.controller, effect.drawCount);
    },
  },

  incubate: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let counters = 0;
      if (typeof effect.count === 'number') {
        counters = effect.count;
      } else if (effect.count === 'chosenX') {
        counters = ctx.number({ kind: 'chosenX' });
      } else {
        counters = ctx.number({ kind: 'sourcePower' });
      }
      const start = ctx.trace.events.length;
      let current = createCopiedToken(ctx.trace, ctx.controller, buildIncubatorTokenCard());
      const createdOid = current.events.slice(start).find((event) => event.type === 'tokenCreated')?.oid;
      if (createdOid !== undefined && counters > 0) {
        current = placeCounters(current, createdOid, 'plusOnePlusOne', counters, ctx.controller);
      }
      return current;
    },
  },

  endure: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const sourceObj = tryObject(ctx.trace.state, ctx.sourceOid);
      if (sourceObj?.zone === 'battlefield' && isCreatureObject(ctx.trace.state, ctx.sourceOid)) {
        return placeCounters(ctx.trace, ctx.sourceOid, 'plusOnePlusOne', effect.count, ctx.controller);
      }
      return createToken(
        ctx.trace,
        ctx.controller,
        {
          name: 'Spirit',
          subtypes: ['Spirit'],
          power: effect.count,
          toughness: effect.count,
          colors: ['W'],
          keywords: [],
        },
        ctx.sourceCard?.set.code,
      );
    },
  },

  createPredefinedArtifactToken: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const card = buildExtendedArtifactTokenCard(effect.tokenKind);
      let current = ctx.trace;
      for (let i = 0; i < effect.count; i += 1) {
        const start = current.events.length;
        current = createCopiedToken(current, ctx.controller, card);
        if (effect.tapped === true) {
          const createdOid = current.events.slice(start).find((event) => event.type === 'tokenCreated')?.oid;
          if (createdOid !== undefined) {
            current = tapObject(current, createdOid);
          }
        }
      }
      return current;
    },
  },

  createTokenUnlessControllerPays: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const payer = opponentOf(ctx.controller);
      const plan = planPayment(ctx.trace.state, payer, effect.unlessMana);
      if (plan !== null) {
        return executePayment(ctx.trace, payer, effect.unlessMana, plan);
      }
      const spec = effect.token === 'Treasure' ? STANDARD_TREASURE_TOKEN : tokenSpecFromProfile(effect.token);
      let current = ctx.trace;
      for (let i = 0; i < effect.count; i += 1) {
        current = createToken(current, ctx.controller, spec, ctx.sourceCard?.set.code);
      }
      return current;
    },
  },

  createTokenWithCounters: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const counters = ctx.number(effect.counterCount);
      const start = ctx.trace.events.length;
      let current = createToken(
        ctx.trace,
        ctx.controller,
        tokenSpecFromProfile(effect.token),
        ctx.sourceCard?.set.code,
      );
      const createdOid = current.events.slice(start).find((event) => event.type === 'tokenCreated')?.oid;
      if (createdOid !== undefined && counters > 0) {
        current = placeCounters(current, createdOid, effect.counter, counters, ctx.controller);
      }
      return current;
    },
  },

  whenTargetDiesThisTurnCreateToken: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const watchedOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : (ctx.referentOid ?? null);
      if (watchedOid === null) return ctx.trace;
      const watched = tryObject(ctx.trace.state, watchedOid);
      if (watched?.zone !== 'battlefield') return ctx.trace;
      const sourceCard =
        ctx.delayedSourceCard ?? ctx.sourceCard ?? tryObject(ctx.trace.state, ctx.sourceOid)?.card;
      if (sourceCard === undefined) return ctx.trace;
      const id = ctx.trace.state.nextId;
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: id + 1,
        delayedCreatureDeaths: [
          ...(ctx.trace.state.delayedCreatureDeaths ?? []),
          {
            id,
            sourceOid: ctx.sourceOid,
            sourceCard,
            sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
            controller: ctx.controller,
            watchedOid,
            watchedIncarnation: watched.incarnation ?? 0,
            delayedEffect: { kind: 'gainLife', amount: 1 },
            createTokenOnDeath: { token: effect.token, count: effect.count },
            turn: ctx.trace.state.turn.number,
          },
        ],
      });
    },
  },
} satisfies {
  readonly addManaConditional: EffectExecution<'addManaConditional'>;
  readonly addManaDifferentColors: EffectExecution<'addManaDifferentColors'>;
  readonly becomeCopyOfTargetNontokenArtifactMvX: EffectExecution<'becomeCopyOfTargetNontokenArtifactMvX'>;
  readonly createRoleToken: EffectExecution<'createRoleToken'>;
  readonly mayDiscardDrawCards: EffectExecution<'mayDiscardDrawCards'>;
  readonly incubate: EffectExecution<'incubate'>;
  readonly endure: EffectExecution<'endure'>;
  readonly createPredefinedArtifactToken: EffectExecution<'createPredefinedArtifactToken'>;
  readonly createTokenUnlessControllerPays: EffectExecution<'createTokenUnlessControllerPays'>;
  readonly createTokenWithCounters: EffectExecution<'createTokenWithCounters'>;
  readonly whenTargetDiesThisTurnCreateToken: EffectExecution<'whenTargetDiesThisTurnCreateToken'>;
};
