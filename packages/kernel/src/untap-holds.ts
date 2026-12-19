import { controllerOf } from './layers';
import { lookupObject, withObjects } from './object-table';
import type { GameState } from './state';

export function pruneExpiredControlledSourceUntapHolds(state: GameState): GameState {
  let changed = false;
  let objects = state.objects;
  for (const oid of state.battlefield) {
    const object = lookupObject(objects, oid);
    const holds = object?.controlledSourceUntapHolds;
    if (object === undefined || holds === undefined) continue;
    const active = holds.filter((hold) => {
      const source = lookupObject(state.objects, hold.sourceOid);
      return (
        source !== undefined &&
        source.zone === 'battlefield' &&
        (source.incarnation ?? 0) === hold.sourceIncarnation &&
        controllerOf(state, hold.sourceOid) === hold.controller
      );
    });
    if (active.length === holds.length) continue;
    changed = true;
    if (active.length === 0) {
      const { controlledSourceUntapHolds: _removed, ...rest } = object;
      objects = withObjects(objects, { [oid]: rest });
    } else {
      objects = withObjects(objects, { [oid]: { ...object, controlledSourceUntapHolds: active } });
    }
  }
  return changed ? { ...state, objects } : state;
}
