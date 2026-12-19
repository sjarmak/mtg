/** CR 118.8 tolls attached to a resolving spell or triggered ability. */
import type {
  ActivatedAbility,
  Card,
  CounterTriggeringSpellOrAbilityAbility,
  ManaCost,
  ReturnOwnedCreatureUnlessOpponentPaysLifeAbility,
  SacrificeSelfUnlessControllerPaysAbility,
  SacrificeEnchantedPermanentUnlessControllerPaysManaValueAbility,
  TriggeredAbility,
  UnlessClause,
} from '@mtg/dsl';
import {
  cardManaValue,
  isCounterTargetSpellUnlessAbility,
  isCounterTriggeringSpellOrAbilityAbility,
  isReturnOwnedCreatureUnlessOpponentPaysLifeAbility,
  isSacrificeSelfUnlessControllerPaysAbility,
  isSacrificeEnchantedPermanentUnlessControllerPaysManaValueAbility,
  spellEffectsFor,
  ZERO_MANA_COST,
} from '@mtg/dsl';
import { stackedAbilityAt } from './abilities';
import { conditionHolds } from './characteristics';
import type { ObjectId, PlayerId } from './ids';
import { canPay } from './mana';
import type { GameState, StackEntry } from './state';
import { getObject } from './zones';
import { controllerOf, copiableValuesOf, derivedCharacteristics, hasCardType, hasSubtype } from './layers';
import { spellCard } from './stack-spell';
import { lookupObject } from './object-table';

interface StackUnlessBase {
  /** The object currently resolving and printing the toll. */
  readonly entry: StackEntry;
  readonly cost: ManaCost;
  readonly payer: PlayerId;
}

export type TolledStackObject =
  | (StackUnlessBase & {
      readonly kind: 'spell';
      readonly card: Card;
      readonly clause: UnlessClause;
    })
  | (StackUnlessBase & {
      readonly kind: 'counterTriggeringSpellOrAbility';
      readonly ability: CounterTriggeringSpellOrAbilityAbility;
      /** The spell or ability the resolving trigger will counter if unpaid. */
      readonly triggeringEntry: StackEntry;
      readonly discardCards?: number;
    })
  | (StackUnlessBase & {
      readonly kind: 'counterTargetSpell';
      readonly ability: ActivatedAbility | TriggeredAbility;
      readonly targetEntry: StackEntry;
    })
  | (StackUnlessBase & {
      readonly kind: 'echo';
      readonly sourceOid: ObjectId;
      readonly incarnation: number;
    })
  | (StackUnlessBase & {
      readonly kind: 'sacrificeSelf';
      readonly ability: SacrificeSelfUnlessControllerPaysAbility;
    })
  | (StackUnlessBase & {
      readonly kind: 'sacrificeEnchantedPermanent';
      readonly ability: SacrificeEnchantedPermanentUnlessControllerPaysManaValueAbility;
      readonly permanent: ObjectId;
    })
  | (StackUnlessBase & {
      readonly kind: 'returnOwnedCreatureUnlessOpponentPaysLife';
      readonly ability: ReturnOwnedCreatureUnlessOpponentPaysLifeAbility;
      readonly lifeCost: number;
      readonly returningOid: ObjectId;
      readonly returningGraveyardIncarnation: number;
    })
  | (StackUnlessBase & {
      readonly kind: 'ward';
      readonly triggeringEntry: StackEntry;
      readonly lifeCost: number;
      readonly discardCards: number;
      readonly sacrificePermanent?: {
        readonly kind: 'creature' | 'permanent' | 'nonlandPermanent' | 'food';
        readonly count: number;
      };
    });

/** The seat an ordinary spell's payer word names. */
export function unlessPayer(state: GameState, entry: StackEntry, clause: UnlessClause): PlayerId | null {
  const target = entry.targets[0];
  if (target === undefined || target === null) return null;
  if (clause.payer === 'targetPlayer') return target.kind === 'player' ? target.player : null;
  if (target.kind === 'permanent') return getObject(state, target.oid).controller;
  if (target.kind !== 'spell') return null;
  return (
    state.stack.find((candidate) => candidate.oid === target.oid && candidate.ability === null)?.controller ??
    null
  );
}

function spellUnless(state: GameState, entry: StackEntry): TolledStackObject | null {
  if (entry.ability !== null) return null;
  const card = spellCard(state, entry);
  if (card === null) return null;
  const selected = spellEffectsFor(card, entry.mode, 'ordinary', entry.kicked);
  const counter =
    selected[0]?.kind === 'counterSpell' &&
    selected[0].unlessCost !== undefined &&
    (selected.length === 1 ||
      (selected.length === 2 &&
        (selected[1]?.kind === 'clashWithOpponent' ||
          selected[1]?.kind === 'scry' ||
          selected[1]?.kind === 'drawCards' ||
          selected[1]?.kind === 'gainLife')) ||
      selected.slice(1).every((e) => 'onlyIf' in e && e.onlyIf !== undefined))
      ? selected[0]
      : undefined;
  const counterUnconditional =
    counter?.unconditionalIf !== undefined &&
    conditionHolds(
      { state, battlefield: state.battlefield, map: derivedCharacteristics(state) },
      counter.unconditionalIf.condition,
      entry.oid,
      entry.controller,
    );
  const clause =
    card.unless ??
    (counter?.unlessCost === undefined || counterUnconditional
      ? undefined
      : ({
          payer: 'targetController',
          cost:
            'kind' in counter.unlessCost
              ? { generic: entry.x ?? 0, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false }
              : counter.unlessCost,
        } satisfies UnlessClause));
  if (clause === undefined) return null;
  const payer = unlessPayer(state, entry, clause);
  return payer === null ? null : { kind: 'spell', entry, card, clause, cost: clause.cost, payer };
}

function triggeredCounterUnless(state: GameState, entry: StackEntry): TolledStackObject | null {
  const reference = entry.ability;
  if (reference === null) return null;
  const printed = stackedAbilityAt(state, entry);
  if (printed === undefined || !isCounterTriggeringSpellOrAbilityAbility(printed)) return null;
  const context = entry.triggerContext;
  if (context?.kind !== 'selfBecomesTargetByOpponent') return null;
  const triggeringEntry = state.stack.find((candidate) => candidate.oid === context.triggeringStackObject);
  if (triggeringEntry === undefined) return null;
  if (printed.counterTriggeringSpellOrAbilityUnless.spellsOnly === true && triggeringEntry.ability !== null) {
    return null;
  }
  return {
    kind: 'counterTriggeringSpellOrAbility',
    entry,
    ability: printed,
    triggeringEntry,
    cost: printed.counterTriggeringSpellOrAbilityUnless.cost,
    ...(printed.counterTriggeringSpellOrAbilityUnless.discardCards === undefined
      ? {}
      : { discardCards: printed.counterTriggeringSpellOrAbilityUnless.discardCards }),
    payer: triggeringEntry.controller,
  };
}

function activatedCounterUnless(state: GameState, entry: StackEntry): TolledStackObject | null {
  if (entry.ability === null) return null;
  const printed = stackedAbilityAt(state, entry);
  if (printed === undefined) return null;
  if (isCounterTargetSpellUnlessAbility(printed)) {
    const target = entry.targets[0];
    if (target?.kind !== 'spell') return null;
    const targetEntry = state.stack.find((candidate) => candidate.oid === target.oid);
    if (targetEntry === undefined) return null;
    return {
      kind: 'counterTargetSpell',
      entry,
      ability: printed,
      targetEntry,
      cost: printed.counterTargetSpellUnless.cost,
      payer: targetEntry.controller,
    };
  }
  if (
    printed.kind === 'activated' &&
    entry.mode !== null &&
    entry.mode !== undefined &&
    printed.modes !== undefined
  ) {
    const modeEffect = printed.modes[entry.mode]?.effects[0];
    if (modeEffect?.kind === 'counterSpell' && modeEffect.unlessCost !== undefined) {
      const target = entry.targets[0];
      if (target?.kind !== 'spell') return null;
      const targetEntry = state.stack.find((candidate) => candidate.oid === target.oid);
      if (targetEntry === undefined) return null;
      const cost =
        'kind' in modeEffect.unlessCost
          ? { generic: entry.x ?? 0, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false }
          : modeEffect.unlessCost;
      return {
        kind: 'counterTargetSpell',
        entry,
        ability: printed,
        targetEntry,
        cost,
        payer: targetEntry.controller,
      };
    }
  }
  if (
    printed.kind === 'triggered' &&
    printed.effects.length === 1 &&
    printed.effects[0]?.kind === 'counterSpell' &&
    printed.effects[0].unlessCost !== undefined &&
    !('kind' in printed.effects[0].unlessCost)
  ) {
    const target = entry.targets[0];
    if (target?.kind !== 'spell') return null;
    const targetEntry = state.stack.find((candidate) => candidate.oid === target.oid);
    if (targetEntry === undefined) return null;
    return {
      kind: 'counterTargetSpell',
      entry,
      ability: printed,
      targetEntry,
      cost: printed.effects[0].unlessCost,
      payer: targetEntry.controller,
    };
  }
  return null;
}

/** A source controller's fixed price to stop its self-entry sacrifice. */
function triggeredSacrificeSelfUnless(state: GameState, entry: StackEntry): TolledStackObject | null {
  if (entry.ability === null) return null;
  const printed = stackedAbilityAt(state, entry);
  if (printed === undefined || !isSacrificeSelfUnlessControllerPaysAbility(printed)) return null;
  return {
    kind: 'sacrificeSelf',
    entry,
    ability: printed,
    cost: printed.sacrificeSelfUnlessControllerPays.cost,
    payer: entry.controller,
  };
}

/** Soul Tithe's live host, with the trigger-time host as source-LKI fallback. */
function triggeredSacrificeEnchantedPermanentUnless(
  state: GameState,
  entry: StackEntry,
): TolledStackObject | null {
  if (entry.ability === null) return null;
  const printed = stackedAbilityAt(state, entry);
  if (printed === undefined || !isSacrificeEnchantedPermanentUnlessControllerPaysManaValueAbility(printed)) {
    return null;
  }
  const context = entry.triggerContext;
  if (context?.kind !== 'beginningOfEachPlayersUpkeep') return null;
  const source = lookupObject(state.objects, entry.ability.sourceOid);
  const liveHost =
    source?.zone === 'battlefield' && (source.incarnation ?? 0) === entry.sourceBattlefieldIncarnation
      ? source.attachedTo
      : undefined;
  const permanent = liveHost ?? context.enchantedPermanent;
  if (permanent === undefined) return null;
  const object = lookupObject(state.objects, permanent);
  const expectedIncarnation =
    liveHost === undefined ? context.enchantedPermanentIncarnation : (object?.incarnation ?? 0);
  if (
    object?.zone !== 'battlefield' ||
    expectedIncarnation === undefined ||
    (object.incarnation ?? 0) !== expectedIncarnation
  ) {
    return null;
  }
  return {
    kind: 'sacrificeEnchantedPermanent',
    entry,
    ability: printed,
    permanent,
    cost: {
      generic: cardManaValue(copiableValuesOf(state, permanent)),
      W: 0,
      U: 0,
      B: 0,
      R: 0,
      G: 0,
      hasX: false,
    },
    payer: context.triggeringPlayer,
  };
}

function triggeredReturnOwnedCreatureUnless(state: GameState, entry: StackEntry): TolledStackObject | null {
  if (entry.ability === null) return null;
  const printed = stackedAbilityAt(state, entry);
  if (printed === undefined || !isReturnOwnedCreatureUnlessOpponentPaysLifeAbility(printed)) return null;
  const context = entry.triggerContext;
  if (context?.kind !== 'controlledCreatureDies') return null;
  const target = entry.targets[0];
  if (target?.kind !== 'player' || target.player === entry.controller) return null;
  return {
    kind: 'returnOwnedCreatureUnlessOpponentPaysLife',
    entry,
    ability: printed,
    cost: ZERO_MANA_COST,
    lifeCost: printed.returnOwnedCreatureUnlessOpponentPaysLife.payLife,
    payer: target.player,
    returningOid: context.triggeringCreature,
    returningGraveyardIncarnation: context.triggeringCreatureIncarnation + 1,
  };
}

function triggeredEchoUnless(state: GameState, entry: StackEntry): TolledStackObject | null {
  if (entry.ability === null || entry.echoTrigger === undefined) return null;
  const source = lookupObject(state.objects, entry.ability.sourceOid);
  if (source?.zone !== 'battlefield' || (source.incarnation ?? 0) !== entry.echoTrigger.incarnation) {
    return null;
  }
  return {
    kind: 'echo',
    entry,
    sourceOid: entry.ability.sourceOid,
    incarnation: entry.echoTrigger.incarnation,
    cost: entry.echoTrigger.cost,
    payer: entry.controller,
  };
}

function wardUnless(state: GameState, entry: StackEntry): TolledStackObject | null {
  if (entry.ward === undefined) return null;
  const triggeringEntry = state.stack.find(
    (candidate) => candidate.oid === entry.ward!.triggeringStackObject,
  );
  if (triggeringEntry === undefined) return null;
  return {
    kind: 'ward',
    entry,
    triggeringEntry,
    cost: entry.ward.mana ?? ZERO_MANA_COST,
    lifeCost: entry.ward.payLife ?? 0,
    discardCards: entry.ward.discardCards ?? 0,
    ...(entry.ward.sacrificePermanent === undefined
      ? {}
      : { sacrificePermanent: entry.ward.sacrificePermanent }),
    payer: triggeringEntry.controller,
  };
}

/** The semantic toll on top, whether or not its payer can currently afford it. */
export function stackUnless(state: GameState): TolledStackObject | null {
  const entry = state.stack[state.stack.length - 1];
  if (entry === undefined) return null;
  return (
    spellUnless(state, entry) ??
    wardUnless(state, entry) ??
    triggeredCounterUnless(state, entry) ??
    activatedCounterUnless(state, entry) ??
    triggeredEchoUnless(state, entry) ??
    triggeredSacrificeSelfUnless(state, entry) ??
    triggeredSacrificeEnchantedPermanentUnless(state, entry) ??
    triggeredReturnOwnedCreatureUnless(state, entry)
  );
}

/** The toll decision currently worth asking; unaffordable prices are automatic declines. */
export function stackAwaitingUnless(state: GameState): TolledStackObject | null {
  const pending = stackUnless(state);
  if (pending === null) return null;
  if (pending.kind === 'returnOwnedCreatureUnlessOpponentPaysLife') {
    return state.players[pending.payer].life >= pending.lifeCost ? pending : null;
  }
  if (pending.kind === 'ward') {
    if (pending.lifeCost > 0 && state.players[pending.payer].life < pending.lifeCost) return null;
    if (pending.discardCards > 0 && state.players[pending.payer].hand.length < pending.discardCards) {
      return null;
    }
    if (pending.sacrificePermanent !== undefined) {
      const { kind, count } = pending.sacrificePermanent;
      const matches = state.battlefield.filter((oid) => {
        if (controllerOf(state, oid) !== pending.payer) return false;
        if (kind === 'permanent') return true;
        if (kind === 'nonlandPermanent') return !hasCardType(state, oid, 'land');
        if (kind === 'creature') return hasCardType(state, oid, 'creature');
        return hasSubtype(state, oid, 'Food');
      });
      if (matches.length < count) return null;
    }
    return canPay(state, pending.payer, pending.cost) ? pending : null;
  }
  if (
    pending.kind === 'counterTriggeringSpellOrAbility' &&
    (pending.discardCards ?? 0) > 0 &&
    state.players[pending.payer].hand.length < (pending.discardCards ?? 0)
  ) {
    return null;
  }
  return canPay(state, pending.payer, pending.cost) ? pending : null;
}

/** Compatibility for callers interested only in ordinary spell-level tolls. */
export function spellAwaitingUnless(
  state: GameState,
): Extract<TolledStackObject, { readonly kind: 'spell' }> | null {
  const pending = stackAwaitingUnless(state);
  return pending?.kind === 'spell' ? pending : null;
}
