import { expect, it } from 'vitest';
import { beginTrace, getObject, scenario } from '@mtg/kernel';
import { sourcePowerAmount } from '../src/amount-evaluation';
import { moveObject } from '../src/zones';
import { creature } from './cards';
import { withCounters } from './continuous-helpers';
import { oidOf } from './helpers';

it('reads layered power while the source is present and departure power after a blink', () => {
  const body = creature('Amount Witness', 2, 3);
  const start = scenario({ battlefield: [{ card: body, controller: 0 }] }).state;
  const source = oidOf(start, body.name);
  const incarnation = getObject(start, source).incarnation ?? 0;
  const pumped = withCounters(start, source, 'plusOnePlusOne', 5);
  expect(sourcePowerAmount(pumped, source, incarnation)).toBe(7);

  const departed = moveObject(beginTrace(pumped), source, 'exile');
  const departure = departed.events.find((event) => event.type === 'zoneChanged' && event.oid === source);
  expect(departure).toMatchObject({
    departingBattlefieldIncarnation: incarnation,
    departingCreaturePower: 7,
  });
  if (departure?.type !== 'zoneChanged') throw new Error('source did not leave');
  const returned = moveObject(departed, source, 'battlefield').state;
  expect(sourcePowerAmount(returned, source, incarnation, departure.departingCreaturePower)).toBe(7);
  expect(sourcePowerAmount(returned, source, getObject(returned, source).incarnation ?? 0)).toBe(2);
  expect(() => sourcePowerAmount(returned, source, incarnation)).toThrow(/departure power/);
});
