import { manaValue, printedCardTypes, type CardFilter, type ManaCost } from '@mtg/dsl';
import type { GameObject, GameState } from './state';
import type { ObjectId, PlayerId } from './ids';
import { staticPlayerRuleInstances } from './player-rules';
import { putObject, withState, type Trace } from './trace';
import { cardMatchesCardFilter } from './zone-filter';
import { getObject, moveObject, tryObject } from './zones';

function exilePlayPermissionActive(state: GameState, player: PlayerId, object: GameObject): boolean {
  const permission = object.exilePlayPermission;
  if (object.zone !== 'exile' || permission?.player !== player) return false;
  if (permission.whileExiled === true || permission.turn === null || permission.indefinite === true)
    return true;
  if (permission.indefiniteUntilSourceLeaves !== undefined) {
    const source = tryObject(state, permission.indefiniteUntilSourceLeaves.oid);
    return (
      source?.zone === 'battlefield' &&
      (source.incarnation ?? 0) === permission.indefiniteUntilSourceLeaves.incarnation
    );
  }
  if (permission.throughTurn !== undefined) {
    return (
      state.turn.number < permission.throughTurn ||
      (state.turn.number === permission.throughTurn && state.turn.step !== 'cleanup')
    );
  }
  return permission.turn === state.turn.number && state.turn.step !== 'cleanup';
}

export function canSpendManaOfAnyTypeOnExiledCast(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
): boolean {
  const object = tryObject(state, oid);
  return (
    object !== undefined &&
    exilePlayPermissionActive(state, player, object) &&
    object.exilePlayPermission?.anyManaType === true
  );
}

/** CR 609.4: "mana of any type can be spent" converts colored/hybrid pips into generic mana. */
export function manaCostAsAnyType(cost: ManaCost): ManaCost {
  return {
    generic: manaValue(cost),
    W: 0,
    U: 0,
    B: 0,
    R: 0,
    G: 0,
    hasX: cost.hasX,
  };
}

export function mayCastExiledCardWithoutMana(state: GameState, player: PlayerId, oid: ObjectId): boolean {
  const object = getObject(state, oid);
  return (
    object.zone === 'exile' &&
    object.exileCastPermission?.player === player &&
    (object.exileCastPermission.turn === null ||
      (object.exileCastPermission.turn === state.turn.number && state.turn.step !== 'cleanup'))
  );
}

export function grantExileCastsIndefinitely(
  trace: Trace,
  player: PlayerId,
  oids: readonly ObjectId[],
): Trace {
  return oids.reduce((current, oid) => {
    const object = getObject(current.state, oid);
    if (object.zone !== 'exile') throw new Error('exile casting permission needs a card in exile');
    return withState(
      current,
      putObject(current.state, {
        ...object,
        exileCastPermission: { player, turn: null },
      }),
    );
  }, trace);
}

export function grantExileCastsThisTurn(trace: Trace, player: PlayerId, oids: readonly ObjectId[]): Trace {
  return oids.reduce((current, oid) => {
    const object = getObject(current.state, oid);
    if (object.zone !== 'exile') throw new Error('exile casting permission needs a card in exile');
    return withState(
      current,
      putObject(current.state, {
        ...object,
        exileCastPermission: { player, turn: current.state.turn.number },
      }),
    );
  }, trace);
}

function hasLinkedExilePlayPermission(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  landPlay: boolean,
): boolean {
  const object = getObject(state, oid);
  if (object.zone !== 'exile' || object.linkedExileId === undefined) return false;
  if (
    staticPlayerRuleInstances(state, player, 'playLandsAndCastSpellsFromLinkedExile').some((instance) => {
      const source = getObject(state, instance.sourceOid);
      return (source.linkedExile ?? []).some(
        (reference) => reference.oid === oid && reference.linkId === object.linkedExileId,
      );
    })
  ) {
    return true;
  }
  if (!landPlay) {
    return state.battlefield.some((sourceOid) => {
      const source = tryObject(state, sourceOid);
      if (source === undefined || source.controller !== player) return false;
      const hasRule =
        'abilities' in source.card &&
        source.card.abilities.some(
          (ability) =>
            ability.kind === 'staticGameRule' &&
            (ability.rule === 'castSpellsExiledWithSource' || ability.rule === 'playCardsExiledWithSource'),
        );
      if (!hasRule) return false;
      return (source.linkedExile ?? []).some(
        (reference) => reference.oid === oid && reference.linkId === object.linkedExileId,
      );
    });
  }
  return false;
}

export function mayCastExiledCard(state: GameState, player: PlayerId, oid: ObjectId): boolean {
  const object = getObject(state, oid);
  if (object.zone !== 'exile') return false;
  if (exilePlayPermissionActive(state, player, object)) return true;
  if (
    object.owner === player &&
    'castFromGraveyard' in object.card &&
    object.card.castFromGraveyard?.alsoFromExile === true
  ) {
    return true;
  }
  if (object.card.kind === 'creature' && object.card.mayCastFromExile === true && object.owner === player) {
    return true;
  }
  if (
    object.exilePlayPermission?.player === player &&
    (object.exilePlayPermission.turn === null ||
      (object.exilePlayPermission.turn === state.turn.number && state.turn.step !== 'cleanup'))
  ) {
    return true;
  }
  return hasLinkedExilePlayPermission(state, player, oid, false);
}

export function maySpendAnyColorForExiledCard(state: GameState, player: PlayerId, oid: ObjectId): boolean {
  const object = getObject(state, oid);
  return (
    object.zone === 'exile' &&
    object.exilePlayPermission?.player === player &&
    object.exilePlayPermission.anyColorMana === true &&
    (object.exilePlayPermission.whileExiled === true ||
      (object.exilePlayPermission.turn === state.turn.number && state.turn.step !== 'cleanup'))
  );
}

export function mayPlayExiledLand(state: GameState, player: PlayerId, oid: ObjectId): boolean {
  const object = getObject(state, oid);
  if (object.zone !== 'exile') return false;
  if (object.adventureCaster === player) return true;
  if (exilePlayPermissionActive(state, player, object) && object.exilePlayPermission?.castOnly !== true) {
    return true;
  }
  return hasLinkedExilePlayPermission(state, player, oid, true);
}

export function exileTopCardsMayPlayThisTurn(
  trace: Trace,
  player: PlayerId,
  count: number,
  castOnly: boolean,
  withoutPayingManaCost = false,
  filter?: CardFilter,
): Trace {
  const top = trace.state.players[player].library.slice(0, count);
  return top.reduce((current, oid) => {
    const moved = moveObject(current, oid, 'exile');
    const object = getObject(moved.state, oid);
    if (object.zone !== 'exile') return moved;
    if (filter !== undefined && !cardMatchesCardFilter(object.card, player, filter)) return moved;
    if (withoutPayingManaCost) {
      if (printedCardTypes(object.card).includes('land')) return moved;
      return withState(
        moved,
        putObject(moved.state, {
          ...object,
          exileCastPermission: { player, turn: moved.state.turn.number },
        }),
      );
    }
    return withState(
      moved,
      putObject(moved.state, {
        ...object,
        exilePlayPermission: {
          player,
          turn: moved.state.turn.number,
          ...(castOnly ? { castOnly: true as const } : {}),
        },
      }),
    );
  }, trace);
}
