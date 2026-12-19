/**
 * Attachment: which permanent an Equipment is attached to, and what being
 * attached is worth.
 *
 * Four rules and no subsystem, which is Decision 12 of
 * the set design document ("attachment is for the named weapons
 * only, roughly eight cards") written as code.
 *
 *  - CR 702.6b: `Equip [cost]` attaches its source to target creature you
 *    control, at sorcery speed. `legal.ts` enumerates and refuses it; the
 *    attaching itself is `attachTo` below, called when the ability resolves.
 *  - CR 613: each layered modification becomes one `ContinuousEffect` with
 *    `affects` naming that creature, built by `effectForModification` — the same
 *    function a printed static ability goes through. Combat restrictions stay
 *    live on the attachment relation and are read by `combat.ts`; they are not
 *    characteristics and have no layer to register in. A weapon
 *    granting a keyword *and* a stat bonus therefore registers a layer-6 record
 *    and a layer-7c one, and the walk applies them in that order whatever order
 *    the card listed them in, because `computeAll` iterates `LAYER_ORDER` and
 *    never `state.continuous`.
 *  - CR 701.3c: attaching to a new permanent unattaches from the old one, so
 *    `attachTo` starts by unattaching.
 *  - CR 301.5c and 704.5m: an Equipment attached to something that is not a
 *    creature it can legally be attached to becomes unattached and stays on the
 *    battlefield. `illegalAttachments` is the predicate; `sba.ts` runs it.
 *
 * ## Why the effect is rewritten rather than made dynamic
 *
 * `ObjectFilter` is evaluated against the characteristics computed so far and
 * is handed no state (`characteristics.ts`), so it cannot ask "whatever this
 * source is currently attached to". Registering a fresh record on each
 * attachment is the alternative, and it is also what CR 613.7d asks for: an
 * Equipment receives a new timestamp each time it becomes attached, which is
 * exactly what a record minted from `nextId` at that moment carries.
 *
 * ## Why no event is emitted when a weapon is equipped
 *
 * `registerStatics` emits none either: a continuous effect appearing because a
 * permanent's printed text says so is not a game event, and the replay already
 * carries the `activateAbility` that caused it, with its chosen target. The
 * unattachment does emit `continuousEffectsExpired`, because that is what
 * happened and the event already exists for it.
 */
import type { AttachModification, AttachingAbility, AuraModification, Card } from '@mtg/dsl';
import {
  BASIC_LAND_COLOR,
  cardManaValue,
  COLORS,
  isAttachingAbility,
  isAuraCard,
  isGrantableKeywordAbilityKind,
  isLayeredStaticModification,
  isStaticAuraModification,
  ZERO_MANA_COST,
} from '@mtg/dsl';
import { effectForModification } from './abilities';
import type {
  AbilityChangeEffect,
  ColorChangeEffect,
  ContinuousEffect,
  ControlEffect,
  PtControllerGraveyardScaledModEffect,
  PtControllerHandScaledModEffect,
  PtModEffect,
  PtSetEffect,
  TypeChangeEffect,
} from './continuous';
import { objectFilter, onlyObject } from './continuous';
import type { ObjectId, PlayerId } from './ids';
import { continuousEffectId } from './ids';
import {
  characteristicsOf,
  controllerOf,
  copiableValuesOf,
  hasCardType,
  hasKeyword,
  hasSubtype,
  isCreatureObject,
  powerOf,
  toughnessOf,
} from './layers';
import { canBeTargetedBy, isProtectedFrom } from './keyword-abilities';
import type { GameObject, GameState } from './state';
import type { Trace } from './trace';
import { emit, putObject, withState } from './trace';
import { pruneExpiredControlledSourceUntapHolds } from './untap-holds';
import { lookupObject } from './object-table';
import { bestowAuraOf, withoutBestow } from './bestow';

/**
 * Deliberately not `zones.getObject`: `zones.ts` clears an attachment on every
 * zone change and therefore imports this module, so reading the object record
 * directly is what keeps that a one-directional dependency instead of a cycle.
 * `layers.ts` does the same thing for the same reason.
 */
function objectAt(state: GameState, oid: ObjectId): GameObject {
  const object = lookupObject(state.objects, oid);
  if (object === undefined) throw new Error(`unknown game object: ${oid}`);
  return object;
}

/** What this permanent is attached to, or `undefined` when it is attached to nothing. */
export function attachmentOf(state: GameState, oid: ObjectId): ObjectId | undefined {
  return lookupObject(state.objects, oid)?.attachedTo;
}

/**
 * The same object attached to nothing.
 *
 * The one owner of dropping the key rather than writing `undefined` into it:
 * `exactOptionalPropertyTypes` treats those as different objects, and a stored
 * `undefined` would canonicalize as a field that a state written before
 * attachment existed does not have.
 */
export function detached(object: GameObject): GameObject {
  if (object.attachedTo === undefined && object.attachedToPlayer === undefined) return object;
  const { attachedTo: _attached, attachedToPlayer: _attachedPlayer, ...rest } = object;
  return rest;
}

/** Effects one source registered that end when its attachment does. */
function attachmentEffects(state: GameState, equipment: ObjectId): readonly ContinuousEffect[] {
  return state.continuous.filter(
    (effect) => effect.sourceOid === equipment && effect.duration === 'whileAttached',
  );
}

/**
 * CR 301.5c: the Equipment becomes unattached and remains on the battlefield.
 *
 * A no-op when it was attached to nothing and registered nothing, so every
 * caller can call it unconditionally — the state-based action sweep, the second
 * equip of the same weapon, and `attachTo` itself.
 */
export function unattach(trace: Trace, equipment: ObjectId): Trace {
  const object = objectAt(trace.state, equipment);
  const expired = attachmentEffects(trace.state, equipment);
  if (
    object.attachedTo === undefined &&
    object.attachedToPlayer === undefined &&
    expired.length === 0 &&
    object.bestowed !== true
  )
    return trace;
  const state: GameState = pruneExpiredControlledSourceUntapHolds({
    ...putObject(trace.state, withoutBestow(detached(object))),
    continuous: trace.state.continuous.filter((effect) => !expired.includes(effect)),
  });
  const next = withState(trace, state);
  if (expired.length === 0) return next;
  return emit(next, { type: 'continuousEffectsExpired', ids: expired.map((effect) => effect.id) });
}

/** Drops every attachment from a host the moment that host leaves the battlefield. */
export function unattachFromHost(trace: Trace, host: ObjectId): Trace {
  return trace.state.battlefield
    .filter((oid) => lookupObject(trace.state.objects, oid)?.attachedTo === host)
    .reduce((current, oid) => unattach(current, oid), trace);
}

/**
 * CR 701.3a: the Equipment becomes attached to the creature, and CR 701.3c
 * unattaches it from whatever it was attached to before.
 *
 * The timestamps and the effect ids come from `nextId` at this moment, which is
 * CR 613.7d's "a new timestamp each time it becomes attached". One board can
 * currently tell: layer 6 orders a grant against a "loses all abilities" by
 * timestamp, so a weapon equipped after the removal keeps granting and one
 * stamped when it entered would not. Layer 7c cannot tell, because both P/T
 * modifications DSL v1 expresses are additive.
 *
 * A clause with two layered modifications mints one id and one timestamp per record,
 * the way `staticEffectsFor` does for a permanent entering with two static
 * abilities. Consecutive rather than shared, because an id has to be unique and
 * the two are minted from the same counter; consecutive timestamps a moment
 * apart order the same way a shared one would against anything registered
 * before or after the equip, and the two records are in different layers, so
 * nothing compares them to each other.
 *
 * Registration order is the card's printed order and it decides nothing. Which
 * record applies first is `LAYER_ORDER` in `layers.ts`, so a granted keyword
 * (layer 6) lands before a stat bonus (layer 7c) even on a card that prints the
 * bonus first.
 */
export function attachTo(
  trace: Trace,
  equipment: ObjectId,
  host: ObjectId,
  ability: AttachingAbility,
): Trace {
  const dropped = unattach(trace, equipment);
  let counter = dropped.state.nextId;
  const effects: ContinuousEffect[] = [];
  for (const modification of ability.attach.modifications) {
    if (modification.kind === 'grantSacrificeDamageAbility') {
      const equipSacrifice = modification.tapAndSacrificeEquipment === true;
      effects.push({
        id: continuousEffectId(counter),
        timestamp: counter,
        sourceOid: equipment,
        duration: 'whileAttached',
        affects: onlyObject(host),
        enabledWhile: null,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        addKeywordAbilities: [],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [
          {
            kind: 'activated',
            cost: {
              mana: { generic: 0, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false },
              tapSelf: equipSacrifice,
              sacrificeSelf: !equipSacrifice,
              ...(equipSacrifice
                ? { sacrificeMatching: { count: 1, filter: { subtypes: ['Equipment'] } } }
                : {}),
            },
            effects: [{ kind: 'dealDamage', amount: modification.amount, target: { kind: 'anyTarget' } }],
            printedSourceReference: 'thisCreature',
          },
        ],
        prohibitActivation: false,
        removeAll: false,
      });
      counter += 1;
      continue;
    }
    if (modification.kind === 'asLongAsEquippedCreatureIsSubtype') {
      effects.push(
        effectForModification(modification.modification, {
          id: continuousEffectId(counter),
          timestamp: counter,
          sourceOid: equipment,
          duration: 'whileAttached',
          affects: { ...onlyObject(host), subtypes: [modification.subtype] },
          enabledWhile: null,
        }),
      );
      counter += 1;
      continue;
    }
    if (
      modification.kind === 'cantBeBlockedBySubtypes' ||
      modification.kind === 'doubleEquippedCombatDamage'
    ) {
      continue;
    }
    if (modification.kind === 'grantPowerTeamPumpAbility') {
      effects.push({
        id: continuousEffectId(counter),
        timestamp: counter,
        sourceOid: equipment,
        duration: 'whileAttached',
        affects: onlyObject(host),
        enabledWhile: null,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        addKeywordAbilities: modification.grantDefender === true ? [{ kind: 'defender' }] : [],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [
          {
            kind: 'activated',
            cost: {
              mana: modification.manaCost,
              tapSelf: true,
              sacrificeSelf: false,
            },
            effects: [
              {
                kind: 'pumpUntilEndOfTurn',
                power: { kind: 'sourcePower' },
                toughness: { kind: 'sourcePower' },
                keyword: modification.keyword,
                target: { kind: 'noTarget' },
                scope: 'permanentsYouControl',
                scopeFilter: { cardTypes: ['creature'] },
                excludeSource: true,
              },
            ],
            printedSourceReference: 'thisCreature',
          },
        ],
        prohibitActivation: false,
        removeAll: false,
      });
      counter += 1;
      continue;
    }
    if (modification.kind === 'grantUpkeepDrawAbility') {
      effects.push({
        id: continuousEffectId(counter),
        timestamp: counter,
        sourceOid: equipment,
        duration: 'whileAttached',
        affects: onlyObject(host),
        enabledWhile: null,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        addKeywordAbilities: [],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [
          {
            kind: 'triggered',
            condition: 'beginningOfYourUpkeep',
            effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
          },
        ],
        prohibitActivation: false,
        removeAll: false,
      });
      counter += 1;
      continue;
    }
    if (modification.kind === 'grantKeywordIfHostHasSubtype') continue;
    if (modification.kind === 'loseKeyword') {
      effects.push({
        id: continuousEffectId(counter),
        timestamp: counter,
        sourceOid: equipment,
        duration: 'whileAttached',
        affects: onlyObject(host),
        enabledWhile: null,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        addKeywordAbilities: [],
        removeKeywords: [modification.keyword],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
      });
      counter += 1;
      continue;
    }
    if (modification.kind === 'grantScryAbility') {
      effects.push({
        id: continuousEffectId(counter),
        timestamp: counter,
        sourceOid: equipment,
        duration: 'whileAttached',
        affects: onlyObject(host),
        enabledWhile: null,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        addKeywordAbilities: [],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [
          {
            kind: 'activated',
            cost: { mana: modification.manaCost, tapSelf: true, sacrificeSelf: false },
            effects: [{ kind: 'scry', count: modification.count }],
          },
        ],
        prohibitActivation: false,
        removeAll: false,
      });
      counter += 1;
      continue;
    }
    if (modification.kind === 'equippedSubtypeStatBonus') {
      effects.push({
        id: continuousEffectId(counter),
        timestamp: counter,
        sourceOid: equipment,
        duration: 'whileAttached',
        affects: objectFilter({ oids: [host], subtypes: [modification.subtype] }),
        enabledWhile: null,
        kind: 'ptMod',
        layer: '7c',
        power: modification.power,
        toughness: modification.toughness,
      });
      counter += 1;
      continue;
    }
    if (modification.kind === 'grantTapDamageAbilities') {
      effects.push({
        id: continuousEffectId(counter),
        timestamp: counter,
        sourceOid: equipment,
        duration: 'whileAttached',
        affects: onlyObject(host),
        enabledWhile: null,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        addKeywordAbilities: [],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: modification.abilities.map((ab) => ({
          kind: 'activated' as const,
          cost: {
            mana: { generic: 0, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false },
            tapSelf: true,
            sacrificeSelf: false,
          },
          printedSourceReference: 'thisCreature' as const,
          effects: [
            {
              kind: 'dealDamage' as const,
              amount: ab.amount,
              target:
                ab.targetSubtype === undefined
                  ? ({ kind: 'anyTarget' } as const)
                  : ({ kind: 'targetCreature', filter: { subtypes: [ab.targetSubtype] } } as const),
            },
          ],
        })),
        prohibitActivation: false,
        removeAll: false,
      });
      counter += 1;
      continue;
    }
    if (modification.kind === 'addColorsAndCreatureType') {
      effects.push({
        id: continuousEffectId(counter),
        timestamp: counter,
        sourceOid: equipment,
        duration: 'whileAttached',
        affects: onlyObject(host),
        enabledWhile: null,
        kind: 'typeChange',
        layer: '4',
        addTypes: [],
        removeTypes: [],
        addSubtypes: [modification.subtype],
        removeAllSubtypes: false,
      });
      counter += 1;
      effects.push({
        id: continuousEffectId(counter),
        timestamp: counter,
        sourceOid: equipment,
        duration: 'whileAttached',
        affects: onlyObject(host),
        enabledWhile: null,
        kind: 'colorChange',
        layer: '5',
        setColors: null,
        addColors: modification.colors,
      });
      counter += 1;
      continue;
    }
    if (
      modification.kind === 'preventAllNoncombatDamage' ||
      modification.kind === 'cantBeBlockedExceptBySubtype'
    ) {
      continue;
    }
    if (modification.kind === 'grantTapDamageAbility') {
      effects.push({
        id: continuousEffectId(counter),
        timestamp: counter,
        sourceOid: equipment,
        duration: 'whileAttached',
        affects: onlyObject(host),
        enabledWhile: null,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        addKeywordAbilities: [],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [
          {
            kind: 'activated',
            cost: {
              mana: { generic: 0, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false },
              tapSelf: true,
              sacrificeSelf: false,
            },
            effects: [
              {
                kind: 'dealDamage',
                amount: modification.amount,
                target: { kind: modification.target ?? 'anyTarget' },
                ...(modification.subtypeBonus === undefined
                  ? {}
                  : {
                      insteadIf: {
                        condition: { kind: 'sourceHasSubtype', subtype: modification.subtypeBonus.subtype },
                        amount: modification.subtypeBonus.amount,
                      },
                    }),
              },
            ],
            printedSourceReference: 'thisCreature',
          },
        ],
        prohibitActivation: false,
        removeAll: false,
      });
      counter += 1;
      continue;
    }
    if (modification.kind === 'allCreatureTypes') {
      effects.push({
        id: continuousEffectId(counter),
        timestamp: counter,
        sourceOid: equipment,
        duration: 'whileAttached',
        affects: onlyObject(host),
        enabledWhile: null,
        kind: 'typeChange',
        layer: '4',
        addTypes: [],
        removeTypes: [],
        addSubtypes: [],
        addAllCreatureTypes: true,
        removeAllSubtypes: false,
      });
      counter += 1;
      continue;
    }
    if (modification.kind === 'preventDamageToEquipped') continue;
    if (
      modification.kind === 'redirectControllerDamageToEquipped' ||
      modification.kind === 'opponentsCantCastDuringYourTurnWhileAttached'
    ) {
      continue;
    }
    if (modification.kind === 'grantDefender') {
      effects.push({
        id: continuousEffectId(counter),
        timestamp: counter,
        sourceOid: equipment,
        duration: 'whileAttached',
        affects: onlyObject(host),
        enabledWhile: null,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        addKeywordAbilities: [{ kind: 'defender' }],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
      });
      counter += 1;
      continue;
    }
    if (modification.kind === 'addCreatureType') {
      effects.push({
        id: continuousEffectId(counter),
        timestamp: counter,
        sourceOid: equipment,
        duration: 'whileAttached',
        affects: onlyObject(host),
        enabledWhile: null,
        kind: 'typeChange',
        layer: '4',
        addTypes: [],
        removeTypes: [],
        addSubtypes: [modification.subtype],
        removeAllSubtypes: false,
      });
      counter += 1;
      continue;
    }
    if (modification.kind === 'yourTurnStatBonus') {
      effects.push({
        id: continuousEffectId(counter),
        timestamp: counter,
        sourceOid: equipment,
        duration: 'whileAttached',
        affects: onlyObject(host),
        enabledWhile: { kind: 'duringYourTurn' },
        kind: 'ptMod',
        layer: '7c',
        power: modification.power,
        toughness: modification.toughness,
      });
      counter += 1;
      continue;
    }
    if (modification.kind === 'asLongAsEquippedHost') {
      const baseCommon = {
        id: continuousEffectId(counter),
        timestamp: counter,
        sourceOid: equipment,
        duration: 'whileAttached' as const,
        affects: onlyObject(host),
        enabledWhile: null,
        ...(modification.condition === 'untapped' ? { requiresUntapped: true as const } : {}),
        ...(modification.condition === 'tapped' ? { requiresTapped: true as const } : {}),
        ...(modification.condition === 'legendary' ? { attachmentGate: 'hostLegendary' as const } : {}),
        ...(modification.condition === 'twoOrMoreEquipment'
          ? { attachmentGate: 'hostTwoOrMoreEquipment' as const }
          : {}),
      };
      effects.push(effectForModification(modification.modification, baseCommon));
      counter += 1;
      continue;
    }
    if (modification.kind === 'statBonusPerSelfCounter') {
      effects.push({
        id: continuousEffectId(counter),
        timestamp: counter,
        sourceOid: equipment,
        duration: 'whileAttached',
        affects: onlyObject(host),
        enabledWhile: null,
        kind: 'ptAttachmentScaledMod',
        layer: '7c',
        power: modification.power,
        toughness: modification.toughness,
        basis: 'sourceCounter',
        counter: modification.counter,
      });
      counter += 1;
      continue;
    }
    if (modification.kind === 'statBonusPerControlledColors') {
      effects.push({
        id: continuousEffectId(counter),
        timestamp: counter,
        sourceOid: equipment,
        duration: 'whileAttached',
        affects: onlyObject(host),
        enabledWhile: null,
        kind: 'ptAttachmentScaledMod',
        layer: '7c',
        power: modification.power,
        toughness: modification.toughness,
        basis: 'controlledColors',
      });
      counter += 1;
      continue;
    }
    if (modification.kind === 'statBonusPerEquipmentAttached') {
      effects.push({
        id: continuousEffectId(counter),
        timestamp: counter,
        sourceOid: equipment,
        duration: 'whileAttached',
        affects: onlyObject(host),
        enabledWhile: null,
        kind: 'ptAttachmentScaledMod',
        layer: '7c',
        power: modification.power,
        toughness: modification.toughness,
        basis: 'equipmentAttached',
      });
      counter += 1;
      continue;
    }
    if (modification.kind === 'statBonusPerDynamicCount') {
      const basisMap = {
        artifactsYouControl: 'artifactsYouControl',
        equipmentYouControl: 'equipmentYouControl',
        swampsYouControl: 'swampsYouControl',
        basicLandTypesYouControl: 'domain',
        sharedCreatureType: 'sharedCreatureType',
        opponents: 'opponents',
        commanderMaxMv: 'commanderMaxMv',
        partySize: 'partySize',
      } as const;
      effects.push({
        id: continuousEffectId(counter),
        timestamp: counter,
        sourceOid: equipment,
        duration: 'whileAttached',
        affects: onlyObject(host),
        enabledWhile: null,
        kind: 'ptAttachmentScaledMod',
        layer: '7c',
        power: modification.power,
        toughness: modification.toughness,
        basis: basisMap[modification.countKind],
        ...(modification.flatPower !== undefined ? { flatPower: modification.flatPower } : {}),
        ...(modification.flatToughness !== undefined ? { flatToughness: modification.flatToughness } : {}),
      });
      counter += 1;
      continue;
    }
    if (modification.kind === 'addSubtypes') {
      effects.push({
        id: continuousEffectId(counter),
        timestamp: counter,
        sourceOid: equipment,
        duration: 'whileAttached',
        affects: onlyObject(host),
        enabledWhile: null,
        kind: 'typeChange',
        layer: '4',
        addTypes: [],
        removeTypes: [],
        addSubtypes: [...modification.subtypes],
        removeAllSubtypes: false,
      });
      counter += 1;
      continue;
    }
    if (modification.kind === 'setBasePt') {
      effects.push({
        id: continuousEffectId(counter),
        timestamp: counter,
        sourceOid: equipment,
        duration: 'whileAttached',
        affects: onlyObject(host),
        enabledWhile: null,
        kind: 'ptSet',
        layer: '7b',
        power: modification.power,
        toughness: modification.toughness,
      });
      counter += 1;
      continue;
    }
    if (modification.kind === 'yourTurnOrOtherKeyword') {
      effects.push(
        effectForModification(
          { kind: 'grantKeyword', keyword: modification.yourTurnKeyword },
          {
            id: continuousEffectId(counter),
            timestamp: counter,
            sourceOid: equipment,
            duration: 'whileAttached',
            affects: onlyObject(host),
            enabledWhile: { kind: 'duringYourTurn' },
          },
        ),
      );
      counter += 1;
      effects.push(
        effectForModification(
          { kind: 'grantKeyword', keyword: modification.otherTurnKeyword },
          {
            id: continuousEffectId(counter),
            timestamp: counter,
            sourceOid: equipment,
            duration: 'whileAttached',
            affects: onlyObject(host),
            enabledWhile: { kind: 'duringOtherPlayersTurns' },
          },
        ),
      );
      counter += 1;
      continue;
    }
    if (modification.kind === 'conditionalOpponentGraveyardBonus') {
      effects.push({
        id: continuousEffectId(counter),
        timestamp: counter,
        sourceOid: equipment,
        duration: 'whileAttached',
        affects: onlyObject(host),
        enabledWhile: null,
        kind: 'ptMod',
        layer: '7c',
        power: modification.basePower,
        toughness: modification.baseToughness,
      });
      counter += 1;
      continue;
    }
    if (modification.kind === 'grantTapManaAnyColor') {
      effects.push({
        id: continuousEffectId(counter),
        timestamp: counter,
        sourceOid: equipment,
        duration: 'whileAttached',
        affects: onlyObject(host),
        enabledWhile: null,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        addKeywordAbilities: [],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [
          {
            kind: 'activated',
            cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
            effects: [{ kind: 'addMana', produces: [...COLORS], amount: 1 }],
          },
        ],
        prohibitActivation: false,
        removeAll: false,
      });
      counter += 1;
      continue;
    }
    if (modification.kind === 'grantTapSacrificeThreeMana') {
      effects.push({
        id: continuousEffectId(counter),
        timestamp: counter,
        sourceOid: equipment,
        duration: 'whileAttached',
        affects: onlyObject(host),
        enabledWhile: null,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        addKeywordAbilities: [],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [
          {
            kind: 'activated',
            cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: true },
            effects: [{ kind: 'addMana', produces: [...COLORS], amount: 3 }],
          },
        ],
        prohibitActivation: false,
        removeAll: false,
      });
      counter += 1;
      continue;
    }
    if (modification.kind === 'grantUnattachActivatedAbility') {
      const targetSpec =
        modification.action === 'tapTargetCreature' || modification.action === 'destroyTargetCreature'
          ? { kind: 'targetCreature' as const }
          : modification.action === 'dealOneAndReturnToHand'
            ? { kind: 'anyTarget' as const }
            : undefined;
      effects.push({
        id: continuousEffectId(counter),
        timestamp: counter,
        sourceOid: equipment,
        duration: 'whileAttached',
        affects: onlyObject(host),
        enabledWhile: null,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        addKeywordAbilities: [],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [
          {
            kind: 'activated',
            cost: {
              mana: modification.manaCost ?? ZERO_MANA_COST,
              tapSelf: modification.tapSelf === true,
              sacrificeSelf: false,
            },
            effects: [
              {
                kind: 'unattachAttachmentAndEffect',
                action: modification.action,
                ...(targetSpec !== undefined ? { target: targetSpec } : {}),
              },
            ],
          },
        ],
        prohibitActivation: false,
        removeAll: false,
      });
      counter += 1;
      continue;
    }
    if (modification.kind === 'grantSacrificeEquipmentActivatedAbility') {
      effects.push({
        id: continuousEffectId(counter),
        timestamp: counter,
        sourceOid: equipment,
        duration: 'whileAttached',
        affects: onlyObject(host),
        enabledWhile: null,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        addKeywordAbilities: [],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [
          {
            kind: 'activated',
            cost: {
              mana: modification.manaCost,
              tapSelf: modification.tapSelf === true,
              sacrificeSelf: false,
              sacrificeMatching: { count: 1, filter: { subtypes: ['Equipment'] } },
            },
            effects:
              modification.action === 'destroyArtifactOrEnchantment'
                ? [{ kind: 'destroyPermanent', target: { kind: 'targetArtifactOrEnchantment' } }]
                : [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
          },
        ],
        prohibitActivation: false,
        removeAll: false,
      });
      counter += 1;
      continue;
    }
    if (modification.kind === 'protectionOutsideCommanderIdentity') {
      const ctrl = controllerOf(dropped.state, equipment);
      const idColors = dropped.state.commander?.colorIdentities?.[ctrl] ?? [];
      const protectedColors = COLORS.filter((c) => !idColors.includes(c));
      if (protectedColors.length > 0) {
        effects.push({
          id: continuousEffectId(counter),
          timestamp: counter,
          sourceOid: equipment,
          duration: 'whileAttached',
          affects: onlyObject(host),
          enabledWhile: null,
          kind: 'abilityChange',
          layer: '6',
          addKeywords: [],
          addKeywordAbilities: protectedColors.map((color) => ({
            kind: 'protection' as const,
            quality: { kind: 'color' as const, color },
          })),
          removeKeywords: [],
          removeKeywordAbilities: [],
          addAbilities: [],
          prohibitActivation: false,
          removeAll: false,
        });
        counter += 1;
      }
      continue;
    }
    if (
      modification.kind === 'mustBeBlockedByAll' ||
      modification.kind === 'cantBeBlockedByMoreThanOne' ||
      modification.kind === 'cantBeBlockedByPowerRange' ||
      modification.kind === 'preventDamageAndPutPlusCounters' ||
      modification.kind === 'cantLoseAndOpponentsCantWin' ||
      modification.kind === 'playFromTopOfLibraryWhileAttached' ||
      modification.kind === 'equippedCreaturesYouControlBonus' ||
      modification.kind === 'otherEquipCostsLess'
    ) {
      continue;
    }
    if (!isLayeredStaticModification(modification)) continue;
    effects.push(
      effectForModification(modification, {
        id: continuousEffectId(counter),
        timestamp: counter,
        sourceOid: equipment,
        duration: 'whileAttached',
        affects: onlyObject(host),
        // CR 611.2c: equip grants may be scoped to your turn (e.g., Jousting Lance).
        enabledWhile:
          modification.kind === 'grantKeyword' && modification.activeDuring === 'yourTurn'
            ? { kind: 'duringYourTurn' }
            : null,
      }),
    );
    counter += 1;
  }
  const eqCard = copiableValuesOf(dropped.state, equipment);
  if (
    (eqCard.kind === 'artifact' || eqCard.kind === 'creature') &&
    eqCard.equippedGrantedAbilities !== undefined
  ) {
    effects.push({
      id: continuousEffectId(counter),
      timestamp: counter,
      sourceOid: equipment,
      duration: 'whileAttached',
      affects: onlyObject(host),
      enabledWhile: null,
      kind: 'abilityChange',
      layer: '6',
      addKeywords: [],
      addKeywordAbilities: [],
      removeKeywords: [],
      removeKeywordAbilities: [],
      addAbilities: [...eqCard.equippedGrantedAbilities],
      prohibitActivation: false,
      removeAll: false,
    });
    counter += 1;
  }
  // CR 702.151b: While attached to a creature, a permanent with Reconfigure isn't a creature.
  if (ability.attach.reconfigure === true) {
    effects.push({
      id: continuousEffectId(counter),
      timestamp: counter,
      sourceOid: equipment,
      duration: 'whileAttached',
      affects: onlyObject(equipment),
      enabledWhile: null,
      kind: 'typeChange',
      layer: '4',
      addTypes: [],
      removeTypes: ['creature'],
      addSubtypes: [],
      removeAllSubtypes: false,
      removeAllCreatureTypes: true,
    });
    counter += 1;
  }
  const attached: GameObject = { ...objectAt(dropped.state, equipment), attachedTo: host };
  const state: GameState = {
    ...putObject(dropped.state, attached),
    nextId: counter,
    continuous: [...dropped.state.continuous, ...effects],
  };
  return withState(dropped, state);
}

export function attachEquipmentByEffect(trace: Trace, equipment: ObjectId, host: ObjectId): Trace {
  const source = lookupObject(trace.state.objects, equipment);
  const target = lookupObject(trace.state.objects, host);
  if (source === undefined || source.zone !== 'battlefield') return trace;
  if (target === undefined || target.zone !== 'battlefield' || !isCreatureObject(trace.state, host)) {
    return trace;
  }
  if (source.attachedTo === host) return trace;
  const ability = source.card.abilities.find(isAttachingAbility);
  if (ability === undefined) return trace;
  return attachTo(trace, equipment, host, ability);
}

/** Whether this card's bounded Aura restriction permits this host right now. */
export function isLegalAuraHost(
  state: GameState,
  aura: Card,
  host: ObjectId,
  controller?: PlayerId,
): boolean {
  if (!isAuraCard(aura)) return false;
  const object = lookupObject(state.objects, host);
  if (object === undefined || object.zone !== 'battlefield') return false;
  if (
    aura.aura.enchantExcludeColors !== undefined &&
    characteristicsOf(state, host).colors.some((color) => aura.aura.enchantExcludeColors!.includes(color))
  ) {
    return false;
  }
  if (
    aura.aura.enchantColors !== undefined &&
    !characteristicsOf(state, host).colors.some((color) => aura.aura.enchantColors!.includes(color))
  ) {
    return false;
  }
  if (
    aura.aura.enchantMaxManaValue !== undefined &&
    cardManaValue(copiableValuesOf(state, host)) > aura.aura.enchantMaxManaValue
  ) {
    return false;
  }
  if (
    aura.aura.enchantMaxPower !== undefined &&
    (powerOf(state, host) ?? Infinity) > aura.aura.enchantMaxPower
  ) {
    return false;
  }
  if (
    aura.aura.enchantExcludeKeyword !== undefined &&
    hasKeyword(state, host, aura.aura.enchantExcludeKeyword)
  ) {
    return false;
  }
  if (
    aura.aura.enchantExcludeSubtype !== undefined &&
    hasSubtype(state, host, aura.aura.enchantExcludeSubtype)
  ) {
    return false;
  }
  switch (aura.aura.enchant) {
    case 'creature':
      return isCreatureObject(state, host);
    case 'artifactOrCreature':
      return isCreatureObject(state, host) || hasCardType(state, host, 'artifact');
    case 'land':
      return hasCardType(state, host, 'land');
    case 'nonlandPermanent':
      return !hasCardType(state, host, 'land');
    case 'permanent':
      return true;
    case 'artifact':
      return hasCardType(state, host, 'artifact');
    case 'equipment':
      return (
        hasCardType(state, host, 'artifact') && characteristicsOf(state, host).subtypes.includes('Equipment')
      );
    case 'mountain':
      return hasCardType(state, host, 'land') && characteristicsOf(state, host).subtypes.includes('Mountain');
    case 'forest':
      return hasCardType(state, host, 'land') && characteristicsOf(state, host).subtypes.includes('Forest');
    case 'plains':
      return hasCardType(state, host, 'land') && characteristicsOf(state, host).subtypes.includes('Plains');
    case 'island':
      return hasCardType(state, host, 'land') && characteristicsOf(state, host).subtypes.includes('Island');
    case 'swamp':
      return hasCardType(state, host, 'land') && characteristicsOf(state, host).subtypes.includes('Swamp');
    case 'enchantment':
      return hasCardType(state, host, 'enchantment');
    case 'planeswalker':
      return hasCardType(state, host, 'planeswalker');
    case 'artifactYouControl':
      return (
        controller !== undefined &&
        hasCardType(state, host, 'artifact') &&
        controllerOf(state, host) === controller
      );
    case 'creatureOrLand':
      return isCreatureObject(state, host) || hasCardType(state, host, 'land');
    case 'creatureOrVehicle':
      return isCreatureObject(state, host) || hasSubtype(state, host, 'Vehicle');
    case 'creatureOrEnchantment':
      return isCreatureObject(state, host) || hasCardType(state, host, 'enchantment');
    case 'creatureOrPlaneswalker':
      return isCreatureObject(state, host) || hasCardType(state, host, 'planeswalker');
    case 'artifactOrCreatureYouControl':
      return (
        controller !== undefined &&
        controllerOf(state, host) === controller &&
        (isCreatureObject(state, host) || hasCardType(state, host, 'artifact'))
      );
    case 'artifactCreatureOrPlaneswalker':
      return (
        isCreatureObject(state, host) ||
        hasCardType(state, host, 'artifact') ||
        hasCardType(state, host, 'planeswalker')
      );
    case 'modifiedCreature':
      return isCreatureObject(state, host) && isModifiedPermanent(state, host);
    case 'artifactCreature':
      return isCreatureObject(state, host) && hasCardType(state, host, 'artifact');
    case 'forestOrPlains':
      return (
        hasCardType(state, host, 'land') &&
        (hasSubtype(state, host, 'Forest') || hasSubtype(state, host, 'Plains'))
      );
    case 'tappedCreature':
      return isCreatureObject(state, host) && object.tapped;
    case 'creatureYouControl':
      return (
        controller !== undefined && isCreatureObject(state, host) && controllerOf(state, host) === controller
      );
    case 'mountainYouControl':
      return (
        controller !== undefined &&
        hasSubtype(state, host, 'Mountain') &&
        controllerOf(state, host) === controller
      );
    case 'landYouControl':
      return (
        controller !== undefined &&
        hasCardType(state, host, 'land') &&
        controllerOf(state, host) === controller
      );
    case 'basicLandYouControl':
      return (
        controller !== undefined &&
        hasCardType(state, host, 'land') &&
        characteristicsOf(state, host).supertypes.includes('basic') &&
        controllerOf(state, host) === controller
      );
    case 'nonbasicLand':
      return hasCardType(state, host, 'land') && !characteristicsOf(state, host).supertypes.includes('basic');
    case 'player':
    case 'opponent':
      return false;
    case 'creatureYouDontControl':
      return (
        controller !== undefined && isCreatureObject(state, host) && controllerOf(state, host) !== controller
      );
  }
}

/** CR 303.4: attaches a player-enchanting Aura (e.g. a Curse) to `hostPlayer`. */
export function attachAuraToPlayer(trace: Trace, auraOid: ObjectId, hostPlayer: PlayerId): Trace {
  const card = copiableValuesOf(trace.state, auraOid);
  if (!isAuraCard(card) || (card.aura.enchant !== 'player' && card.aura.enchant !== 'opponent')) {
    throw new Error(`${card.name} is not a player-enchanting Aura`);
  }
  const dropped = unattach(trace, auraOid);
  let counter = dropped.state.nextId;
  const effects: ContinuousEffect[] = [];
  for (const modification of card.aura.modifications) {
    if (modification.kind === 'enchantedPlayerCreaturesStatBonus') {
      effects.push({
        id: continuousEffectId(counter),
        timestamp: counter,
        sourceOid: auraOid,
        duration: 'whileAttached',
        affects: objectFilter({ cardTypes: ['creature'], controller: hostPlayer }),
        enabledWhile: null,
        kind: 'ptMod',
        layer: '7c',
        power: modification.power,
        toughness: modification.toughness,
      });
      counter += 1;
    } else if (modification.kind === 'enchantedPlayerCreaturesLoseAbilitiesAndBasePt') {
      const affects = objectFilter({
        cardTypes: ['creature'],
        controller: hostPlayer,
        ...(modification.nonlegendaryOnly === true ? { excludeSupertypes: ['legendary'] } : {}),
      });
      if (modification.loseCreatureTypes === true) {
        effects.push({
          id: continuousEffectId(counter),
          timestamp: counter,
          sourceOid: auraOid,
          duration: 'whileAttached',
          affects,
          enabledWhile: null,
          kind: 'typeChange',
          layer: '4',
          addTypes: [],
          removeTypes: [],
          addSubtypes: [],
          removeAllSubtypes: true,
        });
        counter += 1;
      } else {
        effects.push({
          id: continuousEffectId(counter),
          timestamp: counter,
          sourceOid: auraOid,
          duration: 'whileAttached',
          affects,
          enabledWhile: null,
          kind: 'abilityChange',
          layer: '6',
          addKeywords: [],
          addKeywordAbilities: [],
          removeKeywords: [],
          removeKeywordAbilities: [],
          addAbilities: [],
          prohibitActivation: false,
          removeAll: true,
        });
        counter += 1;
      }
      effects.push({
        id: continuousEffectId(counter),
        timestamp: counter,
        sourceOid: auraOid,
        duration: 'whileAttached',
        affects,
        enabledWhile: null,
        kind: 'ptSet',
        layer: '7b',
        power: modification.power,
        toughness: modification.toughness,
      });
      counter += 1;
    }
  }
  const attached: GameObject = {
    ...objectAt(dropped.state, auraOid),
    attachedToPlayer: hostPlayer,
  };
  return withState(
    dropped,
    pruneExpiredControlledSourceUntapHolds({
      ...putObject(dropped.state, attached),
      nextId: counter,
      continuous: [...dropped.state.continuous, ...effects],
    }),
  );
}

/** True when any battlefield Aura attached to `player` carries the named modification. */
export function playerHasAuraModification(
  state: GameState,
  player: PlayerId,
  kind: AuraModification['kind'],
): boolean {
  return state.battlefield.some((oid) => {
    const object = lookupObject(state.objects, oid);
    if (object?.attachedToPlayer !== player) return false;
    const card = copiableValuesOf(state, oid);
    return isAuraCard(card) && card.aura.modifications.some((modification) => modification.kind === kind);
  });
}

/** CR 509.1b: whether Equipment attached to `attacker` forbids `blocker` by subtype. */
export function equipmentForbidsBlocker(state: GameState, attacker: ObjectId, blocker: ObjectId): boolean {
  return attachedSources(state, attacker).some((oid) => {
    const card = copiableValuesOf(state, oid);
    return card.abilities.some(
      (ability) =>
        ability.kind === 'activated' &&
        ability.attach !== undefined &&
        ability.attach.modifications.some(
          (modification) =>
            modification.kind === 'cantBeBlockedBySubtypes' &&
            modification.subtypes.some((subtype) => hasSubtype(state, blocker, subtype)),
        ),
    );
  });
}

/** CR 303.4f's non-targeted as-entry attachment legality. */
export function isLegalAuraEntryHost(
  state: GameState,
  aura: Card,
  host: ObjectId,
  controller?: PlayerId,
): boolean {
  return isLegalAuraHost(state, aura, host, controller) && !isProtectedFrom(state, host, aura);
}

/**
 * Resolves a creature Aura onto its chosen host. Static changes reuse the same
 * continuous-effect compiler as Equipment; combat restrictions stay on the
 * card and are queried from the attachment relation.
 */
export function attachAuraTo(trace: Trace, auraOid: ObjectId, host: ObjectId): Trace {
  const bestowed = objectAt(trace.state, auraOid).bestowed === true;
  const copied = copiableValuesOf(trace.state, auraOid);
  const card = bestowed ? (bestowAuraOf(copied) ?? copied) : copied;
  if (!isAuraCard(card)) throw new Error(`${card.name} is not an Aura`);
  const dropped = unattach(trace, auraOid);
  let counter = dropped.state.nextId;
  const effects: ContinuousEffect[] = [];
  for (const modification of card.aura.modifications) {
    const common = {
      id: continuousEffectId(counter),
      timestamp: counter,
      sourceOid: auraOid,
      duration: 'whileAttached' as const,
      affects: onlyObject(host),
      // CR 611.2c: `AuraModificationSchema` carries no condition either, so an
      // Aura's granted effects are unconditional for the same reason an equip
      // clause's are.
      enabledWhile: null,
    };
    if (isStaticAuraModification(modification)) {
      effects.push(effectForModification(modification, common));
    } else if (modification.kind === 'grantKeywordAbilities') {
      effects.push(effectForModification(modification, common));
    } else if (modification.kind === 'hostSubtypeBonusOrNoCombat') {
      const effect: PtModEffect = {
        ...common,
        kind: 'ptMod',
        layer: '7c',
        power: modification.power,
        toughness: modification.toughness,
        affects: objectFilter({ oids: [host], subtypes: [modification.subtype] }),
      };
      effects.push(effect);
    } else if (modification.kind === 'addCreatureType') {
      const effect: TypeChangeEffect = {
        ...common,
        kind: 'typeChange',
        layer: '4',
        addTypes: [],
        removeTypes: [],
        addSubtypes: [modification.subtype],
        removeAllSubtypes: false,
      };
      effects.push(effect);
    } else if (modification.kind === 'addColorsAndCreatureType') {
      effects.push({
        ...common,
        kind: 'typeChange',
        layer: '4',
        addTypes: [],
        removeTypes: [],
        addSubtypes: [modification.subtype],
        removeAllSubtypes: false,
      });
      counter += 1;
      effects.push({
        ...common,
        id: continuousEffectId(counter),
        timestamp: counter,
        kind: 'colorChange',
        layer: '5',
        setColors: null,
        addColors: modification.colors,
      });
    } else if (modification.kind === 'everyBasicLandType') {
      const effect: TypeChangeEffect = {
        ...common,
        kind: 'typeChange',
        layer: '4',
        addTypes: [],
        removeTypes: [],
        addSubtypes: ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'],
        removeAllSubtypes: false,
      };
      effects.push(effect);
    } else if (modification.kind === 'loseKeyword') {
      effects.push({
        ...common,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        addKeywordAbilities: [],
        removeKeywords: [modification.keyword],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
      });
    } else if (
      modification.kind === 'preventAllDamageByHost' ||
      modification.kind === 'grantKeywordIfHostControllerAlone' ||
      modification.kind === 'nontokenControlledCreaturesEnterAsCopyOfHost'
    ) {
      continue;
    } else if (modification.kind === 'addSupertype') {
      const effect: TypeChangeEffect = {
        ...common,
        kind: 'typeChange',
        layer: '4',
        addTypes: [],
        removeTypes: [],
        addSupertypes: [modification.supertype],
        addSubtypes: [],
        removeAllSubtypes: false,
      };
      effects.push(effect);
    } else if (modification.kind === 'setBaseCharacteristics') {
      if (modification.addSubtypes.length > 0) {
        effects.push({
          ...common,
          kind: 'typeChange',
          layer: '4',
          addTypes: [],
          removeTypes: [],
          addSubtypes: modification.addSubtypes,
          removeAllSubtypes: false,
        });
      }
      if (modification.addColors.length > 0) {
        counter += 1;
        effects.push({
          ...common,
          id: continuousEffectId(counter),
          timestamp: counter,
          kind: 'colorChange',
          layer: '5',
          setColors: null,
          addColors: modification.addColors,
        });
      }
      if (modification.loseAllAbilities === true || modification.addKeywordAbilities.length > 0) {
        counter += 1;
        effects.push({
          ...common,
          id: continuousEffectId(counter),
          timestamp: counter,
          kind: 'abilityChange',
          layer: '6',
          addKeywords: [],
          removeKeywords: [],
          addKeywordAbilities: modification.addKeywordAbilities,
          removeKeywordAbilities: [],
          addAbilities: [],
          prohibitActivation: false,
          removeAll: modification.loseAllAbilities === true,
        });
      }
      counter += 1;
      effects.push({
        ...common,
        id: continuousEffectId(counter),
        timestamp: counter,
        kind: 'ptSet',
        layer: '7b',
        power: modification.power,
        toughness: modification.toughness,
      });
    } else if (modification.kind === 'attacksEachCombatIfAble') {
      continue;
    } else if (
      modification.kind === 'cantBeBlockedExceptBySubtype' ||
      modification.kind === 'blockOnlyCreaturesWithKeyword' ||
      modification.kind === 'cantAttackOrBlockAlone'
    ) {
      continue;
    } else if (
      modification.kind === 'cantBeBlockedByMoreThanOne' ||
      modification.kind === 'cantBeBlockedWhileControlsSubtype'
    ) {
      continue;
    } else if (modification.kind === 'statBonusPerHostControllerGraveyard') {
      const effect: PtControllerGraveyardScaledModEffect = {
        ...common,
        kind: 'ptControllerGraveyardScaledMod',
        layer: '7c',
        power: modification.power,
        toughness: modification.toughness,
        cardType: modification.cardType,
      };
      effects.push(effect);
    } else if (modification.kind === 'grantAnnihilator') {
      effects.push({
        ...common,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        removeKeywords: [],
        addKeywordAbilities: [{ kind: 'annihilator', count: modification.count }],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
      });
    } else if (modification.kind === 'grantDefender') {
      effects.push({
        ...common,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        removeKeywords: [],
        addKeywordAbilities: [{ kind: 'defender' }],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
      });
    } else if (modification.kind === 'becomesCreature') {
      if (modification.onlyIfVehicle === true) {
        if (!hasSubtype(dropped.state, host, 'Vehicle')) continue;
        const typeEffect: TypeChangeEffect = {
          ...common,
          kind: 'typeChange',
          layer: '4',
          addTypes: ['creature'],
          removeTypes: [],
          addSubtypes: [],
          removeAllSubtypes: false,
        };
        effects.push(typeEffect);
        continue;
      }
      // CR 613.1d: the type is added in layer 4, optional color in layer 5,
      // optional keywords in layer 6, and CR 613.4b sets the base P/T in layer 7b.
      const typeEffect: TypeChangeEffect = {
        ...common,
        kind: 'typeChange',
        layer: '4',
        addTypes: ['creature'],
        removeTypes: [],
        addSubtypes: [...(modification.subtypes ?? [])],
        removeAllSubtypes: false,
      };
      effects.push(typeEffect);
      if (modification.colors !== undefined) {
        counter += 1;
        const colorEffect: ColorChangeEffect = {
          ...common,
          id: continuousEffectId(counter),
          timestamp: counter,
          kind: 'colorChange',
          layer: '5',
          setColors: [...modification.colors],
          addColors: [],
        };
        effects.push(colorEffect);
      }
      if (
        (modification.keywords !== undefined && modification.keywords.length > 0) ||
        (modification.keywordAbilities !== undefined && modification.keywordAbilities.length > 0)
      ) {
        counter += 1;
        const kwEffect: AbilityChangeEffect = {
          ...common,
          id: continuousEffectId(counter),
          timestamp: counter,
          kind: 'abilityChange',
          layer: '6',
          addKeywords: [...(modification.keywords ?? [])],
          addKeywordAbilities: (modification.keywordAbilities ?? []).map((kind) => ({ kind })),
          removeKeywords: [],
          removeKeywordAbilities: [],
          addAbilities: [],
          removeAll: false,
          prohibitActivation: false,
        };
        effects.push(kwEffect);
      }
      counter += 1;
      const setEffect: PtSetEffect = {
        ...common,
        id: continuousEffectId(counter),
        timestamp: counter,
        kind: 'ptSet',
        layer: '7b',
        power: modification.power ?? 0,
        toughness: modification.toughness ?? 0,
      };
      effects.push(setEffect);
    } else if (modification.kind === 'setCreatureCharacteristics') {
      const typeEffect: TypeChangeEffect = {
        ...common,
        kind: 'typeChange',
        layer: '4',
        addTypes: [],
        removeTypes: [],
        addSubtypes: [...modification.subtypes],
        removeAllSubtypes: true,
      };
      counter += 1;
      const abilityEffect: AbilityChangeEffect = {
        ...common,
        id: continuousEffectId(counter),
        timestamp: counter,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        addKeywordAbilities: [],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: true,
      };
      counter += 1;
      const setEffect: PtSetEffect = {
        ...common,
        id: continuousEffectId(counter),
        timestamp: counter,
        kind: 'ptSet',
        layer: '7b',
        power: modification.power,
        toughness: modification.toughness,
      };
      effects.push(typeEffect, abilityEffect, setEffect);
    } else if (modification.kind === 'setChosenBasicLandType') {
      const chosen = lookupObject(dropped.state.objects, auraOid)?.chosenBasicLandType;
      if (chosen === undefined) continue;
      // CR 305.7: replacing land subtypes with a basic land type sets only that subtype,
      // removes abilities from the land's rules text, and grants the intrinsic mana ability.
      const color = BASIC_LAND_COLOR[chosen];
      const typeEffect: TypeChangeEffect = {
        ...common,
        kind: 'typeChange',
        layer: '4',
        addTypes: [],
        removeTypes: [],
        addSubtypes: [chosen],
        removeAllSubtypes: true,
      };
      counter += 1;
      const abilityEffect: AbilityChangeEffect = {
        ...common,
        id: continuousEffectId(counter),
        timestamp: counter,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        addKeywordAbilities: [],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [
          {
            kind: 'activated',
            cost: {
              mana: { generic: 0, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false },
              tapSelf: true,
              sacrificeSelf: false,
            },
            effects: [{ kind: 'addMana', produces: [color], amount: 1 }],
          },
        ],
        prohibitActivation: false,
        removeAll: true,
      };
      effects.push(typeEffect, abilityEffect);
    } else if (modification.kind === 'setBasePt') {
      const setEffect: PtSetEffect = {
        ...common,
        kind: 'ptSet',
        layer: '7b',
        power: modification.power,
        toughness: modification.toughness,
      };
      effects.push(setEffect);
    } else if (modification.kind === 'protectionFromEachColorKeepingAuras') {
      const effect: AbilityChangeEffect = {
        ...common,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        addKeywordAbilities: COLORS.map((color) => ({
          kind: 'protection',
          quality: { kind: 'color', color },
        })),
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
        keepsAuras: true,
      };
      effects.push(effect);
    } else if (modification.kind === 'protectionFromChosenColorKeepingSelf') {
      const chosen = lookupObject(dropped.state.objects, auraOid)?.chosenColors?.[0];
      if (chosen !== undefined) {
        effects.push({
          ...common,
          kind: 'abilityChange',
          layer: '6',
          addKeywords: [],
          addKeywordAbilities: [{ kind: 'protection', quality: { kind: 'color', color: chosen } }],
          removeKeywords: [],
          removeKeywordAbilities: [],
          addAbilities: [],
          prohibitActivation: false,
          removeAll: false,
          keepsAuras: true,
        });
      }
    } else if (modification.kind === 'hostEnchantmentConditional') {
      if (modification.ifEnchantment === 'doubleStrike') {
        effects.push({
          ...common,
          attachmentGate: 'hostIsEnchantment',
          kind: 'abilityChange',
          layer: '6',
          addKeywords: [],
          addKeywordAbilities: [{ kind: 'doubleStrike' }],
          removeKeywords: [],
          removeKeywordAbilities: [],
          addAbilities: [],
          prohibitActivation: false,
          removeAll: false,
        });
      } else {
        effects.push({
          ...common,
          attachmentGate: 'hostIsEnchantment',
          kind: 'ptMod',
          layer: '7c',
          power: 2,
          toughness: 2,
        });
        counter += 1;
        effects.push({
          ...common,
          id: continuousEffectId(counter),
          timestamp: counter,
          attachmentGate: 'hostNotEnchantment',
          kind: 'ptMod',
          layer: '7c',
          power: -2,
          toughness: -2,
        });
      }
    } else if (modification.kind === 'statBonusPerHostColors') {
      effects.push({
        ...common,
        kind: 'ptAttachmentScaledMod',
        layer: '7c',
        power: modification.power,
        toughness: modification.toughness,
        basis: 'hostColors',
      });
    } else if (modification.kind === 'statBonusPerAttachedToHost') {
      effects.push({
        ...common,
        kind: 'ptAttachmentScaledMod',
        layer: '7c',
        power: modification.power,
        toughness: modification.toughness,
        basis: 'attachedToHost',
      });
    } else if (modification.kind === 'asLongAsHostIsCreature') {
      effects.push({
        ...common,
        attachmentGate: 'hostIsCreature',
        kind: 'ptMod',
        layer: '7c',
        power: modification.power,
        toughness: modification.toughness,
      });
      if (modification.keyword !== undefined) {
        counter += 1;
        const kw = modification.keyword;
        effects.push({
          ...common,
          id: continuousEffectId(counter),
          timestamp: counter,
          attachmentGate: 'hostIsCreature',
          kind: 'abilityChange',
          layer: '6',
          addKeywords: isGrantableKeywordAbilityKind(kw) ? [] : [kw],
          addKeywordAbilities: isGrantableKeywordAbilityKind(kw) ? [{ kind: kw }] : [],
          removeKeywords: [],
          removeKeywordAbilities: [],
          addAbilities: [],
          prohibitActivation: false,
          removeAll: false,
        });
      }
    } else if (modification.kind === 'becomesColorlessForest') {
      effects.push({
        ...common,
        kind: 'typeChange',
        layer: '4',
        addTypes: ['land'],
        removeTypes: ['creature', 'artifact', 'enchantment', 'planeswalker', 'battle'],
        addSubtypes: ['Forest'],
        removeAllSubtypes: true,
      });
      counter += 1;
      effects.push({
        ...common,
        id: continuousEffectId(counter),
        timestamp: counter,
        kind: 'colorChange',
        layer: '5',
        setColors: [],
        addColors: [],
      });
      counter += 1;
      effects.push({
        ...common,
        id: continuousEffectId(counter),
        timestamp: counter,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        addKeywordAbilities: [],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [
          {
            kind: 'activated',
            cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
            effects: [{ kind: 'addMana', produces: ['G'], amount: 1 }],
          },
        ],
        prohibitActivation: false,
        removeAll: true,
      });
    } else if (modification.kind === 'becomesBasicLandTypes') {
      effects.push({
        ...common,
        kind: 'typeChange',
        layer: '4',
        addTypes: [],
        removeTypes: [],
        addSubtypes: [...modification.landTypes],
        removeAllSubtypes: true,
      });
      counter += 1;
      effects.push({
        ...common,
        id: continuousEffectId(counter),
        timestamp: counter,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        addKeywordAbilities: [],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: modification.landTypes.map((lt) => ({
          kind: 'activated' as const,
          cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'addMana' as const, produces: [BASIC_LAND_COLOR[lt]], amount: 1 }],
        })),
        prohibitActivation: false,
        removeAll: true,
      });
    } else if (modification.kind === 'becomesDarksteelInsect') {
      effects.push({
        ...common,
        kind: 'typeChange',
        layer: '4',
        addTypes: ['artifact', 'creature'],
        removeTypes: ['enchantment', 'land', 'planeswalker', 'battle'],
        addSubtypes: ['Insect'],
        removeAllSubtypes: true,
      });
      counter += 1;
      effects.push({
        ...common,
        id: continuousEffectId(counter),
        timestamp: counter,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        addKeywordAbilities: [{ kind: 'indestructible' }],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: true,
      });
      counter += 1;
      effects.push({
        ...common,
        id: continuousEffectId(counter),
        timestamp: counter,
        kind: 'ptSet',
        layer: '7b',
        power: 0,
        toughness: 1,
      });
    } else if (modification.kind === 'enchantedCreaturesYouControlBonus') {
      const affects = objectFilter({
        cardTypes: ['creature'],
        controllerIsSource: true,
        enchantedOnly: true,
      });
      effects.push({
        ...common,
        affects,
        kind: 'ptMod',
        layer: '7c',
        power: modification.power,
        toughness: modification.toughness,
      });
      if (modification.keyword !== undefined) {
        counter += 1;
        const kw = modification.keyword;
        effects.push({
          ...common,
          id: continuousEffectId(counter),
          timestamp: counter,
          affects,
          kind: 'abilityChange',
          layer: '6',
          addKeywords: isGrantableKeywordAbilityKind(kw) ? [] : [kw],
          addKeywordAbilities: isGrantableKeywordAbilityKind(kw) ? [{ kind: kw }] : [],
          removeKeywords: [],
          removeKeywordAbilities: [],
          addAbilities: [],
          prohibitActivation: false,
          removeAll: false,
        });
      }
    } else if (modification.kind === 'hellbentStatBonus') {
      effects.push({
        ...common,
        attachmentGate: 'controllerHellbent',
        kind: 'ptMod',
        layer: '7c',
        power: modification.power,
        toughness: modification.toughness,
      });
    } else if (modification.kind === 'domainStatBonus') {
      effects.push({
        ...common,
        kind: 'ptAttachmentScaledMod',
        layer: '7c',
        power: modification.power,
        toughness: modification.toughness,
        basis: 'domain',
      });
    } else if (modification.kind === 'loseAllAbilities') {
      effects.push({
        ...common,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        addKeywordAbilities: [],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: true,
      });
    } else if (modification.kind === 'protectionFromColors') {
      effects.push({
        ...common,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        addKeywordAbilities: modification.colors.map((color) => ({
          kind: 'protection' as const,
          quality: { kind: 'color' as const, color },
        })),
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
        ...(modification.doesntRemoveSelf === true ? { keepsAuras: true as const } : {}),
      });
    } else if (modification.kind === 'protectionFromCreatures') {
      effects.push({
        ...common,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        addKeywordAbilities: [{ kind: 'protection', quality: { kind: 'cardType', cardType: 'creature' } }],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
      });
    } else if (modification.kind === 'allCreatureTypes') {
      effects.push({
        ...common,
        kind: 'typeChange',
        layer: '4',
        addTypes: [],
        removeTypes: [],
        addSubtypes: [],
        addAllCreatureTypes: true,
        removeAllSubtypes: false,
      });
    } else if (modification.kind === 'becomesEnchantmentOnly') {
      effects.push({
        ...common,
        kind: 'typeChange',
        layer: '4',
        addTypes: ['enchantment'],
        removeTypes: ['artifact', 'creature', 'land', 'planeswalker'],
        addSubtypes: [],
        removeAllSubtypes: false,
        removeAllCreatureTypes: true,
      });
    } else if (modification.kind === 'setCreatureTypeOnly') {
      effects.push({
        ...common,
        kind: 'typeChange',
        layer: '4',
        addTypes: [],
        removeTypes: [],
        addSubtypes: [modification.subtype],
        removeAllSubtypes: false,
        removeAllCreatureTypes: true,
      });
      if (modification.color !== undefined) {
        counter += 1;
        effects.push({
          ...common,
          id: continuousEffectId(counter),
          timestamp: counter,
          kind: 'colorChange',
          layer: '5',
          setColors: [modification.color],
          addColors: [],
        });
      }
    } else if (modification.kind === 'setColor') {
      effects.push({
        ...common,
        kind: 'colorChange',
        layer: '5',
        setColors: [modification.color],
        addColors: [],
      });
    } else if (modification.kind === 'statBonusPerBoardCount') {
      const basisMap = {
        yourHand: 'yourHand',
        yourGraveyard: 'yourGraveyard',
        allGraveyardCreatures: 'allGraveyardCreatures',
        otherEnchantments: 'otherEnchantments',
        attachedAuras: 'attachedAuras',
        attachedAurasAndEquipment: 'attachedToHost',
      } as const;
      effects.push({
        ...common,
        kind: 'ptAttachmentScaledMod',
        layer: '7c',
        power: modification.power,
        toughness: modification.toughness,
        basis: basisMap[modification.countKind],
      });
    } else if (modification.kind === 'grantOutlawManaAbility') {
      effects.push({
        ...common,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        addKeywordAbilities: [],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [
          {
            kind: 'activated',
            cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
            effects: [{ kind: 'addMana', produces: [...COLORS], amount: 2 }],
          },
        ],
        prohibitActivation: false,
        removeAll: false,
      });
    } else if (modification.kind === 'runePermanentGrant') {
      const kw = modification.keyword;
      effects.push({
        ...common,
        attachmentGate: 'hostIsCreature',
        kind: 'abilityChange',
        layer: '6',
        addKeywords: isGrantableKeywordAbilityKind(kw) ? [] : [kw],
        addKeywordAbilities: isGrantableKeywordAbilityKind(kw) ? [{ kind: kw }] : [],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
      });
    } else if (modification.kind === 'asLongAsHostIsCreatureLoseFlying') {
      effects.push({
        ...common,
        attachmentGate: 'hostIsCreature',
        kind: 'ptMod',
        layer: '7c',
        power: modification.power,
        toughness: modification.toughness,
      });
      counter += 1;
      effects.push({
        ...common,
        id: continuousEffectId(counter),
        timestamp: counter,
        attachmentGate: 'hostIsCreature',
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        addKeywordAbilities: [],
        removeKeywords: ['flying'],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
      });
    } else if (modification.kind === 'conditionalHostBonusOrPenalty') {
      const hostChar = characteristicsOf(dropped.state, host);
      const auraCtrl = controllerOf(dropped.state, auraOid);
      const condHolds =
        (modification.condition === 'white' && hostChar.colors.includes('W')) ||
        (modification.condition === 'zombie' && hostChar.subtypes.includes('Zombie')) ||
        (modification.condition === 'vampire' && hostChar.subtypes.includes('Vampire')) ||
        (modification.condition === 'pirate' && hostChar.subtypes.includes('Pirate')) ||
        (modification.condition === 'human' && hostChar.subtypes.includes('Human')) ||
        (modification.condition === 'youControl' && hostChar.controller === auraCtrl) ||
        (modification.condition === 'untapped' && !objectAt(dropped.state, host).tapped);
      if (condHolds) {
        if (modification.ifTruePower !== undefined && modification.ifTrueToughness !== undefined) {
          effects.push({
            ...common,
            kind: 'ptMod',
            layer: '7c',
            power: modification.ifTruePower,
            toughness: modification.ifTrueToughness,
          });
        } else if (modification.ifTrueKeyword !== undefined) {
          const kw = modification.ifTrueKeyword;
          effects.push({
            ...common,
            kind: 'abilityChange',
            layer: '6',
            addKeywords: isGrantableKeywordAbilityKind(kw) ? [] : [kw],
            addKeywordAbilities: isGrantableKeywordAbilityKind(kw) ? [{ kind: kw }] : [],
            removeKeywords: [],
            removeKeywordAbilities: [],
            addAbilities: [],
            prohibitActivation: false,
            removeAll: false,
          });
        } else if (modification.ifTrueShroud === true) {
          effects.push({
            ...common,
            requiresUntapped: true,
            kind: 'abilityChange',
            layer: '6',
            addKeywords: [],
            addKeywordAbilities: [{ kind: 'shroud' }],
            removeKeywords: [],
            removeKeywordAbilities: [],
            addAbilities: [],
            prohibitActivation: false,
            removeAll: false,
          });
        }
      } else if (modification.otherwisePower !== undefined && modification.otherwiseToughness !== undefined) {
        effects.push({
          ...common,
          kind: 'ptMod',
          layer: '7c',
          power: modification.otherwisePower,
          toughness: modification.otherwiseToughness,
        });
      }
    } else if (modification.kind === 'runemarkKeyword') {
      const auraCtrl = controllerOf(dropped.state, auraOid);
      const hasColor = dropped.state.battlefield.some((oid) => {
        if (controllerOf(dropped.state, oid) !== auraCtrl) return false;
        const c = characteristicsOf(dropped.state, oid);
        return modification.colors.some((col) => c.colors.includes(col));
      });
      if (hasColor) {
        const kw = modification.keyword;
        effects.push({
          ...common,
          kind: 'abilityChange',
          layer: '6',
          addKeywords: isGrantableKeywordAbilityKind(kw) ? [] : [kw],
          addKeywordAbilities: isGrantableKeywordAbilityKind(kw) ? [{ kind: kw }] : [],
          removeKeywords: [],
          removeKeywordAbilities: [],
          addAbilities: [],
          prohibitActivation: false,
          removeAll: false,
        });
      }
    } else if (
      modification.kind === 'cantAttackOrBlockUnlessPay' ||
      modification.kind === 'activatedAbilitiesCostMore' ||
      modification.kind === 'cantBeBlockedExceptByFlyingOrReach' ||
      modification.kind === 'cantBlockCreaturesYouControl' ||
      modification.kind === 'goaded' ||
      modification.kind === 'preventAllCombatDamageToAndByHost' ||
      modification.kind === 'redirectControllerDamageToHost' ||
      modification.kind === 'assignCombatDamageByToughness' ||
      modification.kind === 'assignCombatDamageAsThoughUnblocked' ||
      modification.kind === 'conditionalUmbraOrPacifism' ||
      modification.kind === 'canBlockAnyNumber' ||
      modification.kind === 'canBlockAdditional' ||
      modification.kind === 'cantBeBlockedByFlying' ||
      modification.kind === 'cantBeBlockedBySubtypes' ||
      modification.kind === 'cantBeBlockedExceptByArtifactOrColor' ||
      modification.kind === 'cantAttackUnlessPay' ||
      modification.kind === 'preventAllDamageToHost' ||
      modification.kind === 'redirectHostDamageToHostController' ||
      modification.kind === 'cantBeTargetOfSpells' ||
      modification.kind === 'statBonusPerCreaturesAndAurasYouControl' ||
      modification.kind === 'blocksEachCombatIfAble'
    ) {
      continue;
    } else if (modification.kind === 'sacrificeWhenTargeted') {
      effects.push({
        ...common,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        addKeywordAbilities: [],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [
          {
            kind: 'triggered',
            condition: 'structured',
            event: { kind: 'becomesTarget', subject: { self: true, filter: {} } },
            effects: [{ kind: 'sacrificeSelf', target: { kind: 'selfCreature' } }],
          },
        ],
        prohibitActivation: false,
        removeAll: false,
      });
    } else if (modification.kind === 'becomesBasicLandType') {
      const typeChange: TypeChangeEffect = {
        ...common,
        kind: 'typeChange',
        layer: '4',
        addTypes: [],
        removeTypes: [],
        addSubtypes: [modification.landType],
        removeAllSubtypes: true,
      };
      const abilityReset: AbilityChangeEffect = {
        ...common,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        addKeywordAbilities: [],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [
          {
            kind: 'activated',
            cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
            effects: [{ kind: 'addMana', produces: [BASIC_LAND_COLOR[modification.landType]], amount: 1 }],
          },
        ],
        prohibitActivation: false,
        removeAll: true,
      };
      effects.push(typeChange, abilityReset);
    } else if (modification.kind === 'grantLandwalk') {
      const effect: AbilityChangeEffect = {
        ...common,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        addKeywordAbilities: [{ kind: 'landwalk', landType: modification.landType }],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
      };
      effects.push(effect);
    } else if (
      modification.kind === 'grantTriggeredAbility' ||
      modification.kind === 'grantActivatedAbility'
    ) {
      const effect: AbilityChangeEffect = {
        ...common,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        addKeywordAbilities: [],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [modification.ability],
        prohibitActivation: false,
        removeAll: false,
      };
      effects.push(effect);
    } else if (modification.kind === 'cantActivateAbilities') {
      const effect: AbilityChangeEffect = {
        ...common,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        addKeywordAbilities: [],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: modification.exceptManaAbilities !== true,
        prohibitNonManaActivation: modification.exceptManaAbilities === true,
        removeAll: false,
      };
      effects.push(effect);
    } else if (modification.kind === 'gainControl') {
      // CR 613.1b, and the layer walk needed nothing for it: `ControlEffect`
      // has existed since `continuous.ts` was written and `controllerOf` is
      // already the one reader every control-sensitive question in the kernel
      // goes through. What was missing was a card that could say it.
      //
      // The controller is read once, here, and that is a known bound rather
      // than the rule: Magic's "you" on Mind Control means the Aura's
      // controller continuously, so an effect that took control of the *Aura*
      // would move the creature too, and this record would not follow. Nothing
      // in this vocabulary takes control of an enchantment - `gainControl` is
      // an Aura clause and an Aura is not a legal host for one - so the case
      // is unreachable from any card the DSL can build today, and a record
      // that re-derived its controller every layer walk would be a second
      // mechanism for a case no card reaches.
      const effect: ControlEffect = {
        ...common,
        kind: 'control',
        layer: '2',
        controller: controllerOf(dropped.state, auraOid),
      };
      effects.push(effect);
    } else {
      continue;
    }
    counter += 1;
  }
  if (card.aura.enchantedControllerHandSizeBonus === true) {
    const effect: PtControllerHandScaledModEffect = {
      id: continuousEffectId(counter),
      timestamp: counter,
      sourceOid: auraOid,
      duration: 'whileAttached',
      affects: onlyObject(host),
      enabledWhile: null,
      kind: 'ptControllerHandScaledMod',
      layer: '7c',
      power: 1,
      toughness: 1,
    };
    effects.push(effect);
    counter += 1;
  }
  const attached: GameObject = {
    ...objectAt(dropped.state, auraOid),
    attachedTo: host,
    ...(bestowed ? { bestowed: true as const } : {}),
  };
  return withState(
    dropped,
    pruneExpiredControlledSourceUntapHolds({
      ...putObject(dropped.state, attached),
      nextId: counter,
      continuous: [...dropped.state.continuous, ...effects],
    }),
  );
}

const ATTACHED_SOURCES = new WeakMap<GameState, ReadonlyMap<ObjectId, readonly ObjectId[]>>();

/**
 * The battlefield permanents attached to `host`, in battlefield order.
 *
 * Combat asks about every creature's attachments, and each question used to
 * walk the whole battlefield, so an attack declaration on a board of thousands
 * paid the creatures times the board (#309). The index is a pure function of an
 * immutable state, so it is built once per state.
 */
export function attachedSources(state: GameState, host: ObjectId): readonly ObjectId[] {
  let index = ATTACHED_SOURCES.get(state);
  if (index === undefined) {
    const built = new Map<ObjectId, ObjectId[]>();
    for (const oid of state.battlefield) {
      const attachedTo = lookupObject(state.objects, oid)?.attachedTo;
      if (attachedTo === undefined) continue;
      const sources = built.get(attachedTo);
      if (sources === undefined) built.set(attachedTo, [oid]);
      else sources.push(oid);
    }
    index = built;
    ATTACHED_SOURCES.set(state, index);
  }
  return index.get(host) ?? [];
}

/** True when a battlefield Aura attached to `host` prints this restriction. */
export function hasAuraModification(
  state: GameState,
  host: ObjectId,
  kind: AuraModification['kind'],
): boolean {
  return attachedSources(state, host).some((oid) => {
    const source = lookupObject(state.objects, oid);
    const copied = copiableValuesOf(state, oid);
    const card = source?.bestowed === true ? (bestowAuraOf(copied) ?? copied) : copied;
    return isAuraCard(card) && card.aura.modifications.some((modification) => modification.kind === kind);
  });
}

/** Whether the attached Aura grants Urban Burgeoning's extra untap action. */
export function hasAuraOtherPlayerUntap(state: GameState, host: ObjectId): boolean {
  return attachedSources(state, host).some((oid) => {
    const card = copiableValuesOf(state, oid);
    return isAuraCard(card) && card.aura.untapsDuringEachOtherPlayersUntapStep === true;
  });
}

export function auraRestrictsHostToSubtype(state: GameState, host: ObjectId): boolean {
  return attachedSources(state, host).some((oid) => {
    const card = copiableValuesOf(state, oid);
    return (
      isAuraCard(card) &&
      card.aura.modifications.some(
        (modification) =>
          modification.kind === 'hostSubtypeBonusOrNoCombat' &&
          !hasSubtype(state, host, modification.subtype),
      )
    );
  });
}

/** CR 700.9: Equipment, Auras its controller controls, and counters are modifications. */
export function isModifiedPermanent(state: GameState, oid: ObjectId): boolean {
  const obj = lookupObject(state.objects, oid);
  if (obj === undefined || obj.zone !== 'battlefield') return false;
  if (obj.counters !== undefined && Object.values(obj.counters).some((n) => (n ?? 0) > 0)) {
    return true;
  }
  const hostCtrl = controllerOf(state, oid);
  return attachedSources(state, oid).some((attOid) => {
    const c = characteristicsOf(state, attOid);
    if (c.subtypes.includes('Equipment')) return true;
    return c.subtypes.includes('Aura') && c.controller === hostCtrl;
  });
}

/** Live Auras attached to `host` that currently have Umbra armor in layer 6. */
export function umbraArmorAurasOn(state: GameState, host: ObjectId): readonly ObjectId[] {
  return attachedSources(state, host).filter((oid) => {
    const object = lookupObject(state.objects, oid);
    if (object === undefined || object.zone !== 'battlefield' || object.attachedTo !== host) return false;
    const traits = characteristicsOf(state, oid);
    if (!traits.subtypes.includes('Aura')) return false;
    if (traits.umbraArmor) return true;
    const card = copiableValuesOf(state, oid);
    // Dog Umbra: has umbra armor when you control enchanted creature (not another player).
    if (
      isAuraCard(card) &&
      card.aura.modifications.some((m) => m.kind === 'conditionalUmbraOrPacifism') &&
      controllerOf(state, host) === controllerOf(state, oid)
    ) {
      return true;
    }
    return false;
  });
}

export function umbraArmorAuraOn(state: GameState, host: ObjectId): ObjectId | undefined {
  return umbraArmorAurasOn(state, host)[0];
}

/** True when any battlefield Aura or Equipment attached to `host` grants `kind`. */
/**
 * CR 509.1b from the attacker's side: whether an Aura on `attacker` that lets
 * only creatures of one subtype block it forbids `blocker`.
 */
export function auraForbidsBlocker(state: GameState, attacker: ObjectId, blocker: ObjectId): boolean {
  return attachedSources(state, attacker).some((oid) => {
    const card = copiableValuesOf(state, oid);
    if (!isAuraCard(card)) return false;
    const auraController = controllerOf(state, oid);
    return card.aura.modifications.some(
      (modification) =>
        (modification.kind === 'cantBeBlockedExceptBySubtype' &&
          !hasSubtype(state, blocker, modification.subtype)) ||
        (modification.kind === 'cantBeBlockedWhileControlsSubtype' &&
          state.battlefield.some(
            (perm) =>
              controllerOf(state, perm) === auraController && hasSubtype(state, perm, modification.subtype),
          )),
    );
  });
}

export function hasAttachmentModification(
  state: GameState,
  host: ObjectId,
  kind: AuraModification['kind'] | AttachModification['kind'],
): boolean {
  return countAttachmentModifications(state, host, kind) > 0;
}

export function countAttachmentModifications(
  state: GameState,
  host: ObjectId,
  kind: AuraModification['kind'] | AttachModification['kind'],
): number {
  let count = 0;
  for (const oid of attachedSources(state, host)) {
    const card = copiableValuesOf(state, oid);
    if (isAuraCard(card)) {
      for (const modification of card.aura.modifications) {
        if (modification.kind === kind) count += 1;
      }
    } else {
      for (const ability of card.abilities) {
        if (ability.kind !== 'activated' || ability.attach === undefined) continue;
        for (const modification of ability.attach.modifications) {
          if (modification.kind === kind) count += 1;
        }
      }
    }
  }
  return count;
}

/**
 * CR 704.5m's protection test for an Aura already attached to `host`: protection
 * granted by an effect that "doesn't remove Auras" is left out of the host's
 * keyword abilities, and every other protection still counts.
 */
function auraRemovedByProtection(state: GameState, host: ObjectId, aura: ObjectId): boolean {
  if (!state.continuous.some((effect) => effect.kind === 'abilityChange' && effect.keepsAuras === true)) {
    return isProtectedFrom(state, host, aura);
  }
  const continuous = state.continuous.filter(
    (effect) => !(effect.kind === 'abilityChange' && effect.keepsAuras === true),
  );
  return isProtectedFrom({ ...state, continuous }, host, aura);
}

/**
 * Whether a permanent is a legal thing for this player to equip.
 *
 * CR 702.6b names a creature its controller controls, and both halves are read
 * through the layer system: an animated artifact is a legal host and a creature
 * whose type was stripped is not, and a control-change effect moves the answer
 * with the permanent. One owner, because the enumeration, the legality check
 * and the resolution recheck (CR 608.2b) all have to agree about it.
 */
export function isLegalHost(
  state: GameState,
  controller: PlayerId,
  host: ObjectId,
  sourceOid?: ObjectId,
): boolean {
  if (sourceOid !== undefined && host === sourceOid) return false;
  const object = lookupObject(state.objects, host);
  if (object === undefined || object.zone !== 'battlefield') return false;
  if (sourceOid !== undefined) {
    const srcCard = copiableValuesOf(state, sourceOid);
    const eqAb = srcCard.abilities.find(isAttachingAbility);
    if (eqAb !== undefined) {
      if (
        eqAb.attach.hostMinPower !== undefined &&
        (powerOf(state, host) ?? -999) < eqAb.attach.hostMinPower
      ) {
        return false;
      }
      if (
        eqAb.attach.hostMinToughness !== undefined &&
        (toughnessOf(state, host) ?? -999) < eqAb.attach.hostMinToughness
      ) {
        return false;
      }
    }
  }
  return (
    isCreatureObject(state, host) &&
    controllerOf(state, host) === controller &&
    (sourceOid === undefined || canBeTargetedBy(state, host, sourceOid, controller))
  );
}

/**
 * Every Equipment on the battlefield whose attachment has become illegal.
 *
 * CR 704.5m is one predicate over the host and one over the Equipment itself.
 * The host must still be there and must still be a creature, which is CR 301.5c
 * ("a permanent that stops being a creature") and the dead-creature case
 * together: both are "the thing it is attached to is not a creature on the
 * battlefield", asked through the layer system rather than the printed card.
 * Control is deliberately not part of it — an Equipment stays attached to a
 * creature whose control changed, and only the equip ability names a
 * controller.
 *
 * The Equipment being a creature itself is CR 301.5e, and it is here rather
 * than only in the activation check because a layer-4 effect can animate a
 * weapon that is already attached, which no activation runs through.
 */
export function illegalAttachments(state: GameState): readonly ObjectId[] {
  return state.battlefield.filter((oid) => {
    const source = lookupObject(state.objects, oid);
    if (source === undefined) return false;
    const host = attachmentOf(state, oid);
    const copied = copiableValuesOf(state, oid);
    const card = source.bestowed === true ? (bestowAuraOf(copied) ?? copied) : copied;
    if (isAuraCard(card)) {
      if (card.aura.enchant === 'player' || card.aura.enchant === 'opponent') {
        return source.attachedToPlayer === undefined;
      }
      return (
        host === undefined ||
        !isLegalAuraHost(state, card, host, controllerOf(state, oid)) ||
        auraRemovedByProtection(state, host, oid)
      );
    }
    if (host === undefined) return false;
    if (isCreatureObject(state, oid)) return true;
    const object = lookupObject(state.objects, host);
    const eqAb = card.abilities.find(isAttachingAbility);
    const failsHostStat =
      eqAb !== undefined &&
      ((eqAb.attach.hostMinPower !== undefined &&
        (powerOf(state, host) ?? -999) < eqAb.attach.hostMinPower) ||
        (eqAb.attach.hostMinToughness !== undefined &&
          (toughnessOf(state, host) ?? -999) < eqAb.attach.hostMinToughness));
    return (
      object === undefined ||
      object.zone !== 'battlefield' ||
      !isCreatureObject(state, host) ||
      failsHostStat ||
      isProtectedFrom(state, host, oid)
    );
  });
}

/** CR 508.1c / 509.1c: generic mana tax imposed by attached Auras (Oppressive Rays). */
export function auraAttackBlockTaxFor(state: GameState, creatureOid: ObjectId): number {
  let tax = 0;
  for (const oid of state.battlefield) {
    const obj = lookupObject(state.objects, oid);
    if (obj?.attachedTo !== creatureOid) continue;
    const card = copiableValuesOf(state, oid);
    if (!isAuraCard(card)) continue;
    for (const mod of card.aura.modifications) {
      if (mod.kind === 'cantAttackOrBlockUnlessPay') tax += mod.generic;
    }
  }
  return tax;
}

/** CR 602.2b: generic mana increase on activated abilities of enchanted creature (Oppressive Rays). */
export function auraActivationCostIncreaseFor(state: GameState, sourceOid: ObjectId): number {
  let increase = 0;
  for (const oid of state.battlefield) {
    const obj = lookupObject(state.objects, oid);
    if (obj?.attachedTo !== sourceOid) continue;
    const card = copiableValuesOf(state, oid);
    if (!isAuraCard(card)) continue;
    for (const mod of card.aura.modifications) {
      if (mod.kind === 'activatedAbilitiesCostMore') increase += mod.generic;
    }
  }
  return increase;
}

/** CR 509.1b: Aura blocking restrictions (Canopy Cover, Spectral Grasp, Infiltrator's Magemark). */
export function auraForbidsBlock(state: GameState, attacker: ObjectId, blocker: ObjectId): boolean {
  for (const oid of state.battlefield) {
    const obj = lookupObject(state.objects, oid);
    if (obj === undefined) continue;
    const card = copiableValuesOf(state, oid);
    if (!isAuraCard(card)) continue;
    if (obj.attachedTo === attacker) {
      for (const mod of card.aura.modifications) {
        if (
          mod.kind === 'cantBeBlockedExceptByFlyingOrReach' &&
          !hasKeyword(state, blocker, 'flying') &&
          !hasKeyword(state, blocker, 'reach')
        ) {
          return true;
        }
      }
    }
    if (obj.attachedTo === blocker) {
      const auraCtrl = controllerOf(state, oid);
      for (const mod of card.aura.modifications) {
        if (mod.kind === 'cantBlockCreaturesYouControl' && controllerOf(state, attacker) === auraCtrl) {
          return true;
        }
      }
    }
    // Infiltrator's Magemark: creatures you control that are enchanted can't be blocked except by creatures with defender.
    if (
      card.aura.modifications.some(
        (m) => m.kind === 'enchantedCreaturesYouControlBonus' && m.cantBeBlockedExceptByDefender === true,
      ) &&
      controllerOf(state, attacker) === controllerOf(state, oid) &&
      state.battlefield.some((cand) => {
        const cObj = lookupObject(state.objects, cand);
        return cObj?.attachedTo === attacker && hasSubtype(state, cand, 'Aura');
      }) &&
      !characteristicsOf(state, blocker).keywordAbilities.some((kw) => kw.kind === 'defender')
    ) {
      return true;
    }
  }
  return false;
}

/** CR 101.2: Conqueror's Flail — while attached, opponents can't cast spells during controller's turn. */
export function equipmentOpponentsCantCastDuringYourTurn(state: GameState, caster: PlayerId): boolean {
  return state.battlefield.some((oid) => {
    const obj = lookupObject(state.objects, oid);
    if (obj?.attachedTo === undefined) return false;
    const eqCtrl = controllerOf(state, oid);
    if (eqCtrl === caster || state.turn.active !== eqCtrl) return false;
    const card = copiableValuesOf(state, oid);
    return card.abilities.some(
      (ab) =>
        ab.kind === 'activated' &&
        ab.attach !== undefined &&
        ab.attach.modifications.some((m) => m.kind === 'opponentsCantCastDuringYourTurnWhileAttached'),
    );
  });
}
