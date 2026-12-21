import { COLORS, KeywordAbilitySchema, parseCard } from '@mtg/dsl';
import type { Ability, KeywordAbility } from '@mtg/dsl';
import {
  applyDamage,
  beginTrace,
  choose,
  controllerOf,
  createSession,
  eventsOfType,
  hasKeyword,
  humanSeat,
  legalActions,
  lookupObject,
  moveObject,
  onlyObject,
  pendingDecision,
  placeCounters,
  powerOf,
  removeCounters,
  replaySession,
  scenario,
  serializeEvents,
  settle,
  stateFingerprint,
  toughnessOf,
  type Action,
  type DamageInstance,
  type ObjectId,
  type PlayerId,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { creature, instant, planeswalker, PLAINS } from './cards';
import {
  abilities,
  controlledBy,
  damageToPlayer,
  replacement,
  withContinuous,
  withReplacements,
} from './continuous-helpers';
import { apply, handOidOf, oidOf, playCombat } from './helpers';

const BOUNCE = instant('Renown Response', [{ kind: 'returnToHand', target: { kind: 'targetCreature' } }], {});

function renown(count: number): KeywordAbility {
  return KeywordAbilitySchema.parse({ kind: 'renown', count });
}

function board(player: PlayerId, count = 2, extra: readonly KeywordAbility[] = []): ReduceResult {
  return scenario({
    active: player,
    step: 'precombatMain',
    hands: [[BOUNCE], [BOUNCE]],
    battlefield: [
      {
        card: creature('Renown Probe', 3, 5, { keywordAbilities: [renown(count), ...extra] }),
        controller: player,
        summoningSick: false,
      },
    ],
  });
}

function untilAttackers(current: ReduceResult): ReduceResult {
  for (let i = 0; i < 20; i += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind === 'declareAttackers') return current;
    if (decision?.kind !== 'priority') throw new Error('expected priority before combat');
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  throw new Error('did not reach declare attackers');
}

function resolveNext(current: ReduceResult): ReduceResult {
  for (let i = 0; i < 2; i += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority') throw new Error('expected a response window');
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

function hit(
  current: ReduceResult,
  sourceOid: ObjectId,
  recipient: DamageInstance['recipient'],
  amount = 3,
  combat = true,
): ReduceResult {
  const damaged = applyDamage(beginTrace(current.state), [
    {
      sourceOid,
      controller: controllerOf(current.state, sourceOid),
      recipient,
      amount,
      combat,
      preventable: true,
      lifelink: false,
      deathtouch: false,
    },
  ]);
  const settled = settle(damaged);
  return { state: settled.state, events: [...current.events, ...settled.events] };
}

describe('Renown', () => {
  it.each([0, -1, 1.5, Infinity])('rejects an invalid Renown count %s', (count) => {
    expect(KeywordAbilitySchema.safeParse({ kind: 'renown', count }).success).toBe(false);
  });

  it.each([0, 1] as const)('resolves once through real double-strike combat for seat %s', (player) => {
    const start = board(player, 2, [{ kind: 'doubleStrike' }]);
    const oid = oidOf(start.state, 'Renown Probe');
    const finished = playCombat(untilAttackers(start), { attackers: [oid] });
    expect(lookupObject(finished.state.objects, oid)).toMatchObject({
      renowned: true,
      counters: { plusOnePlusOne: 2 },
    });
    expect(finished.state.players[player === 0 ? 1 : 0].life).toBe(12);
    expect(
      eventsOfType(finished.events, 'abilityTriggered').filter((event) => event.source === oid),
    ).toHaveLength(1);
  });

  it.each(
    ([0, 1] as const).flatMap((player) =>
      [1, 2, 6].flatMap((count) => [0, 3].map((existing) => ({ player, count, existing }))),
    ),
  )(
    'adds exactly N to existing counters only on resolution (seat $player, N $count, existing $existing)',
    ({ player, count, existing }) => {
      const start = board(player, count);
      const oid = oidOf(start.state, 'Renown Probe');
      const seeded = placeCounters(beginTrace(start.state), oid, 'plusOnePlusOne', existing);
      const triggered = hit({ state: seeded.state, events: start.events }, oid, {
        kind: 'player',
        player: player === 0 ? 1 : 0,
      });
      expect(triggered.state.stack).toHaveLength(1);
      expect(pendingDecision(triggered.state)?.kind).toBe('priority');
      expect(lookupObject(triggered.state.objects, oid)).toMatchObject({
        counters: { plusOnePlusOne: existing },
      });
      expect(lookupObject(triggered.state.objects, oid)).not.toHaveProperty('renowned');
      const resolved = resolveNext(triggered);
      expect(lookupObject(resolved.state.objects, oid)).toMatchObject({
        renowned: true,
        counters: { plusOnePlusOne: existing + count },
      });
      const again = hit(resolved, oid, { kind: 'player', player: player === 0 ? 1 : 0 });
      expect(again.state.stack).toHaveLength(0);
      expect(lookupObject(again.state.objects, oid)?.counters.plusOnePlusOne).toBe(existing + count);
    },
  );

  it.each([0, 1] as const)(
    'allows a real response to return the source before resolution for seat %s',
    (player) => {
      const start = board(player);
      const oid = oidOf(start.state, 'Renown Probe');
      const triggered = hit(start, oid, { kind: 'player', player: player === 0 ? 1 : 0 });
      const responder = pendingDecision(triggered.state)?.player;
      if (responder === undefined) throw new Error('missing response player');
      const cast = apply(triggered, {
        type: 'castSpell',
        player: responder,
        oid: handOidOf(triggered.state, responder, BOUNCE.name),
        targets: [{ kind: 'permanent', oid }],
      });
      const bounced = resolveNext(cast);
      expect(lookupObject(bounced.state.objects, oid)?.zone).toBe('hand');
      const returned = moveObject(beginTrace(bounced.state), oid, 'battlefield');
      const resolved = resolveNext({ state: returned.state, events: bounced.events });
      expect(lookupObject(resolved.state.objects, oid)).toMatchObject({ counters: { plusOnePlusOne: 0 } });
      expect(lookupObject(resolved.state.objects, oid)).not.toHaveProperty('renowned');
      const nextHit = resolveNext(hit(resolved, oid, { kind: 'player', player: player === 0 ? 1 : 0 }));
      expect(lookupObject(nextHit.state.objects, oid)).toMatchObject({
        renowned: true,
        counters: { plusOnePlusOne: 2 },
      });
    },
  );

  it.each([0, 1] as const)(
    'keeps status through counter removal and control changes, but not zone changes for seat %s',
    (player) => {
      const start = board(player);
      const oid = oidOf(start.state, 'Renown Probe');
      const opponent = player === 0 ? 1 : 0;
      const resolved = resolveNext(hit(start, oid, { kind: 'player', player: opponent }));
      const removed = removeCounters(beginTrace(resolved.state), oid, 'plusOnePlusOne', 2).trace;
      const stolen = withContinuous(removed.state, [controlledBy(onlyObject(oid), opponent)]);
      expect(controllerOf(stolen, oid)).toBe(opponent);
      const again = hit({ state: stolen, events: resolved.events }, oid, { kind: 'player', player });
      expect(again.state.stack).toHaveLength(0);
      expect(lookupObject(again.state.objects, oid)).toMatchObject({
        renowned: true,
        counters: { plusOnePlusOne: 0 },
      });
      const left = moveObject(beginTrace(again.state), oid, 'exile');
      const returned = moveObject(left, oid, 'battlefield');
      expect(lookupObject(returned.state.objects, oid)).not.toHaveProperty('renowned');
      const nextHit = resolveNext(
        hit({ state: returned.state, events: again.events }, oid, { kind: 'player', player: opponent }),
      );
      expect(lookupObject(nextHit.state.objects, oid)).toMatchObject({
        renowned: true,
        counters: { plusOnePlusOne: 2 },
      });
    },
  );

  it.each([0, 1] as const)(
    'retains its controller and count after losing the ability for seat %s',
    (player) => {
      const start = board(player);
      const oid = oidOf(start.state, 'Renown Probe');
      const opponent = player === 0 ? 1 : 0;
      const triggered = hit(start, oid, { kind: 'player', player: opponent });
      const changed = withContinuous(triggered.state, [
        controlledBy(onlyObject(oid), opponent),
        abilities(onlyObject(oid), { removeAll: true }),
      ]);
      expect(changed.stack[0]?.controller).toBe(player);
      const resolved = resolveNext({ state: changed, events: triggered.events });
      expect(controllerOf(resolved.state, oid)).toBe(opponent);
      expect(lookupObject(resolved.state.objects, oid)).toMatchObject({
        renowned: true,
        counters: { plusOnePlusOne: 2 },
      });
    },
  );

  it.each(([0, 1] as const).flatMap((player) => [0, 2].map((factor) => ({ player, factor }))))(
    'becomes renowned even when a counter replacement multiplies by $factor for seat $player',
    ({ player, factor }) => {
      const start = board(player);
      const oid = oidOf(start.state, 'Renown Probe');
      const triggered = hit(start, oid, { kind: 'player', player: player === 0 ? 1 : 0 });
      const state = withReplacements(triggered.state, [
        replacement(
          { kind: 'counterPlacement', controller: player, counter: 'plusOnePlusOne', creatureOnly: true },
          { kind: 'multiplyCounterPlacement', factor },
          { controller: player },
        ),
      ]);
      const resolved = resolveNext({ state, events: triggered.events });
      expect(lookupObject(resolved.state.objects, oid)).toMatchObject({
        renowned: true,
        counters: { plusOnePlusOne: 2 * factor },
      });
      expect(hit(resolved, oid, { kind: 'player', player: player === 0 ? 1 : 0 }).state.stack).toHaveLength(
        0,
      );
    },
  );

  it.each([0, 1] as const)(
    'rechecks not-renowned when multiple damage events trigger before resolution for seat %s',
    (player) => {
      const start = board(player);
      const oid = oidOf(start.state, 'Renown Probe');
      const target = { kind: 'player' as const, player: player === 0 ? (1 as const) : (0 as const) };
      const twice = hit(hit(start, oid, target), oid, target);
      expect(twice.state.stack).toHaveLength(2);
      const first = resolveNext(twice);
      const both = resolveNext(first);
      expect(lookupObject(both.state.objects, oid)).toMatchObject({
        renowned: true,
        counters: { plusOnePlusOne: 2 },
      });
    },
  );

  it.each([0, 1] as const)(
    'ignores noncombat, zero and prevented damage, permanent recipients, and another source for seat %s',
    (player) => {
      const opponent = player === 0 ? 1 : 0;
      const base = board(player);
      const source = lookupObject(base.state.objects, oidOf(base.state, 'Renown Probe'))!.card;
      const start = scenario({
        active: player,
        battlefield: [
          { card: source, controller: player },
          { card: creature('Renown Control', 2, 9), controller: opponent },
          { card: planeswalker('Renown Walker', 7, []), controller: opponent },
        ],
      });
      const oid = oidOf(start.state, source.name);
      const playerTarget: DamageInstance['recipient'] = { kind: 'player', player: opponent };
      const samples = [
        hit(start, oid, playerTarget, 2, false),
        hit(start, oid, playerTarget, 0),
        hit(start, oid, { kind: 'permanent', oid: oidOf(start.state, 'Renown Control') }),
        hit(start, oid, { kind: 'permanent', oid: oidOf(start.state, 'Renown Walker') }),
        hit(start, oidOf(start.state, 'Renown Control'), { kind: 'player', player }),
        hit(
          {
            ...start,
            state: withReplacements(start.state, [
              replacement(damageToPlayer(opponent), { kind: 'preventDamage', amount: 'all' }),
            ]),
          },
          oid,
          playerTarget,
        ),
        hit(
          { ...start, state: withContinuous(start.state, [abilities(onlyObject(oid), { removeAll: true })]) },
          oid,
          playerTarget,
        ),
      ];
      for (const sample of samples) {
        expect(sample.state.stack).toHaveLength(0);
        expect(lookupObject(sample.state.objects, oid)).not.toHaveProperty('renowned');
        expect(lookupObject(sample.state.objects, oid)?.counters.plusOnePlusOne).toBe(0);
      }
      expect(eventsOfType(samples[5]!.events, 'damagePrevented')).toHaveLength(1);
    },
  );

  it.each([0, 1] as const)('uses a layer-granted Renown count for seat %s', (player) => {
    const start = scenario({
      active: player,
      battlefield: [{ card: creature('Renown Probe', 3, 5), controller: player }],
    });
    const oid = oidOf(start.state, 'Renown Probe');
    const state = withContinuous(start.state, [
      abilities(onlyObject(oid), { addKeywordAbilities: [renown(6)] }),
    ]);
    const resolved = resolveNext(
      hit({ ...start, state }, oid, { kind: 'player', player: player === 0 ? 1 : 0 }),
    );
    expect(lookupObject(resolved.state.objects, oid)).toMatchObject({
      renowned: true,
      counters: { plusOnePlusOne: 6 },
    });
  });

  it.each([0, 1] as const)(
    'triggers at combat damage even if its source dies to simultaneous damage for seat %s',
    (player) => {
      const start = scenario({
        active: player,
        step: 'declareAttackers',
        battlefield: [
          {
            card: creature('Renown Probe', 3, 2, { keywords: ['trample'], keywordAbilities: [renown(2)] }),
            controller: player,
            summoningSick: false,
          },
          { card: creature('Renown Blocker', 2, 1), controller: player === 0 ? 1 : 0 },
        ],
      });
      const oid = oidOf(start.state, 'Renown Probe');
      const finished = playCombat(start, {
        attackers: [oid],
        blocks: [{ attacker: oid, blocker: oidOf(start.state, 'Renown Blocker') }],
      });
      expect(finished.state.players[player === 0 ? 1 : 0].life).toBe(18);
      expect(
        eventsOfType(finished.events, 'abilityTriggered').filter((event) => event.source === oid),
      ).toHaveLength(1);
      expect(lookupObject(finished.state.objects, oid)?.zone).toBe('graveyard');
      expect(lookupObject(finished.state.objects, oid)).not.toHaveProperty('renowned');
      expect(lookupObject(finished.state.objects, oid)?.counters.plusOnePlusOne).toBe(0);
    },
  );

  it.each([0, 1] as const)(
    'does not become renowned when blocked without player damage for seat %s',
    (player) => {
      const base = board(player);
      const source = lookupObject(base.state.objects, oidOf(base.state, 'Renown Probe'))!.card;
      const start = scenario({
        active: player,
        step: 'declareAttackers',
        battlefield: [
          { card: source, controller: player, summoningSick: false },
          { card: creature('Renown Blocker', 1, 9), controller: player === 0 ? 1 : 0 },
        ],
      });
      const oid = oidOf(start.state, source.name);
      const finished = playCombat(start, {
        attackers: [oid],
        blocks: [{ attacker: oid, blocker: oidOf(start.state, 'Renown Blocker') }],
      });
      expect(eventsOfType(finished.events, 'damageDealt')).toHaveLength(2);
      expect(lookupObject(finished.state.objects, oid)).not.toHaveProperty('renowned');
      expect(lookupObject(finished.state.objects, oid)?.counters.plusOnePlusOne).toBe(0);
    },
  );

  it.each([0, 1] as const)(
    'replays the normal indexed decision seam byte-identically for seat %s',
    (player) => {
      const source = creature('Renown Replay', 3, 5, {
        cost: {},
        keywords: ['haste'],
        keywordAbilities: [renown(2)],
      });
      const own = { name: 'Renown deck', cards: Array.from({ length: 16 }, () => source) };
      const other = { name: 'Control deck', cards: Array.from({ length: 16 }, () => PLAINS) };
      const setup = {
        seed: `renown/${String(player)}`,
        decks: player === 0 ? ([own, other] as const) : ([other, own] as const),
        startingPlayer: player,
        maximumTurns: 4,
      };
      const seats = [humanSeat('North'), humanSeat('South')] as const;
      let session = createSession(setup, seats);
      for (let i = 0; i < 400; i += 1) {
        const renowned = session.state.battlefield.find(
          (oid) => lookupObject(session.state.objects, oid)?.renowned === true,
        );
        if (renowned !== undefined) {
          expect(lookupObject(session.state.objects, renowned)?.counters.plusOnePlusOne).toBe(2);
          break;
        }
        const decision = session.pending;
        if (decision === null) throw new Error('game ended without Renown');
        const hasCreature = session.state.battlefield.some(
          (oid) => lookupObject(session.state.objects, oid)?.card.name === source.name,
        );
        const index = decision.options.findIndex(
          (action) =>
            (action.type === 'castSpell' && !hasCreature) ||
            (action.type === 'declareAttackers' && action.attackers.length === 1),
        );
        const fallback = decision.options.findIndex(
          (action) =>
            action.type === 'keepHand' || action.type === 'passPriority' || action.type === 'declareBlockers',
        );
        session = choose(session, index >= 0 ? index : Math.max(0, fallback));
      }
      expect(
        eventsOfType(session.events, 'countersChanged').some((event) => event.plusOnePlusOne === 2),
      ).toBe(true);
      const replayed = replaySession(setup, seats, session.choices);
      expect(stateFingerprint(replayed.state)).toBe(stateFingerprint(session.state));
      expect(serializeEvents(replayed.events)).toBe(serializeEvents(session.events));
    },
  );

  it.each([0, 1] as const)(
    'enables selfIsRenowned static keyword only while renowned, persisting across counter removal and control change but resetting on zone change (seat %s)',
    (player) => {
      const opponent = player === 0 ? 1 : 0;
      const menaceWhileRenowned: Ability = {
        kind: 'static',
        scope: 'self',
        subtype: null,
        printedSubjectReference: 'thisCreature',
        printedReminder: true,
        enabledWhile: { kind: 'selfIsRenowned' },
        modification: { kind: 'grantKeyword', keyword: 'menace' },
      };
      const start = scenario({
        active: player,
        step: 'precombatMain',
        battlefield: [
          {
            card: creature('Renown Probe', 1, 1, {
              keywordAbilities: [renown(1)],
              abilities: [menaceWhileRenowned],
            }),
            controller: player,
            summoningSick: false,
          },
        ],
      });
      const oid = oidOf(start.state, 'Renown Probe');
      expect(hasKeyword(start.state, oid, 'menace')).toBe(false);

      const resolved = resolveNext(hit(start, oid, { kind: 'player', player: opponent }, 1));
      expect(eventsOfType(resolved.events, 'becameRenowned')).toEqual([
        { type: 'becameRenowned', oid, count: 1 },
      ]);
      expect(hasKeyword(resolved.state, oid, 'menace')).toBe(true);

      const stripped = removeCounters(beginTrace(resolved.state), oid, 'plusOnePlusOne', 1).trace;
      const stolen = withContinuous(stripped.state, [controlledBy(onlyObject(oid), opponent)]);
      expect(hasKeyword(stolen, oid, 'menace')).toBe(true);

      const returned = moveObject(moveObject(beginTrace(stolen), oid, 'exile'), oid, 'battlefield');
      expect(hasKeyword(returned.state, oid, 'menace')).toBe(false);
    },
  );

  it.each([0, 1] as const)(
    'enables selfIsRenowned vigilance and any-color mana ability only while renowned (seat %s)',
    (player) => {
      const opponent = player === 0 ? 1 : 0;
      const start = scenario({
        active: player,
        step: 'precombatMain',
        battlefield: [
          {
            card: creature('Renown Probe', 1, 1, {
              keywordAbilities: [renown(1)],
              abilities: [
                {
                  kind: 'static',
                  scope: 'self',
                  subtype: null,
                  printedSubjectReference: 'thisCreature',
                  enabledWhile: { kind: 'selfIsRenowned' },
                  modification: { kind: 'grantKeyword', keyword: 'vigilance' },
                  printedStaticRunLength: 2,
                  printedConditionalStaticRun: true,
                },
                {
                  kind: 'static',
                  scope: 'self',
                  subtype: null,
                  printedSubjectReference: 'thisCreature',
                  enabledWhile: { kind: 'selfIsRenowned' },
                  modification: { kind: 'grantManaAbility', produces: [...COLORS] },
                },
              ],
            }),
            controller: player,
            summoningSick: false,
          },
        ],
      });
      const oid = oidOf(start.state, 'Renown Probe');
      expect(hasKeyword(start.state, oid, 'vigilance')).toBe(false);
      expect(
        legalActions(start.state, player).some(
          (action) => action.type === 'activateManaAbility' && action.oid === oid,
        ),
      ).toBe(false);

      const resolved = resolveNext(hit(start, oid, { kind: 'player', player: opponent }, 1));
      expect(hasKeyword(resolved.state, oid, 'vigilance')).toBe(true);
      const manaActions = legalActions(resolved.state, player).filter(
        (action): action is Extract<Action, { type: 'activateManaAbility' }> =>
          action.type === 'activateManaAbility' && action.oid === oid,
      );
      expect(manaActions).toHaveLength(5);
      const blueAction = manaActions.find((action) => action.color === 'U');
      if (blueAction === undefined) throw new Error('expected blue mana action');
      const tappedForBlue = apply(resolved, blueAction);
      expect(tappedForBlue.state.players[player].pool.U).toBe(1);
    },
  );

  it.each([0, 1] as const)(
    'gates selfIsRenowned attack trigger with intervening-if and honors LKI on departure (seat %s)',
    (player) => {
      const lieutenant = creature('Renown Probe', 2, 1, {
        keywords: ['firstStrike'],
        keywordAbilities: [renown(1)],
        abilities: [
          {
            kind: 'triggered',
            condition: 'selfAttacks',
            interveningIf: { kind: 'selfIsRenowned' },
            effects: [
              {
                kind: 'pumpUntilEndOfTurn',
                power: 1,
                toughness: 1,
                target: { kind: 'noTarget' },
                scope: 'permanentsYouControl',
                scopeFilter: { cardTypes: ['creature'], combat: 'attacking' },
                excludeSource: true,
              },
            ],
          },
        ],
      });
      const ally = creature('Renown Control', 2, 2);
      const bystander = creature('Renown Blocker', 1, 1);

      const unrenowned = scenario({
        active: player,
        step: 'declareAttackers',
        battlefield: [
          { card: lieutenant, controller: player, summoningSick: false },
          { card: ally, controller: player, summoningSick: false },
        ],
      });
      const unrenownedLieut = oidOf(unrenowned.state, 'Renown Probe');
      const unrenownedAlly = oidOf(unrenowned.state, 'Renown Control');
      const opponent = player === 0 ? 1 : 0;
      const declaredBefore = apply(unrenowned, {
        type: 'declareAttackers',
        player,
        attackers: [
          { oid: unrenownedLieut, defender: opponent },
          { oid: unrenownedAlly, defender: opponent },
        ],
      });
      expect(declaredBefore.state.stack).toHaveLength(0);
      expect(powerOf(declaredBefore.state, unrenownedAlly)).toBe(2);

      const renownedStart = scenario({
        active: player,
        step: 'precombatMain',
        hands: [[BOUNCE], [BOUNCE]],
        battlefield: [
          { card: lieutenant, controller: player, summoningSick: false },
          { card: ally, controller: player, summoningSick: false },
          { card: bystander, controller: player, summoningSick: false },
        ],
      });
      const oid = oidOf(renownedStart.state, 'Renown Probe');
      const allyOid = oidOf(renownedStart.state, 'Renown Control');
      const bystanderOid = oidOf(renownedStart.state, 'Renown Blocker');
      const afterRenown = resolveNext(
        hit(renownedStart, oid, { kind: 'player', player: player === 0 ? 1 : 0 }, 2),
      );
      const attacked = apply(untilAttackers(afterRenown), {
        type: 'declareAttackers',
        player,
        attackers: [
          { oid, defender: opponent },
          { oid: allyOid, defender: opponent },
        ],
      });
      expect(attacked.state.stack).toHaveLength(1);

      // Even if the renowned source is bounced before resolution (CR 608.2h LKI), the trigger still pumps.
      const responder = pendingDecision(attacked.state)?.player;
      if (responder === undefined) throw new Error('missing response player');
      const bounced = resolveNext(
        apply(attacked, {
          type: 'castSpell',
          player: responder,
          oid: handOidOf(attacked.state, responder, BOUNCE.name),
          targets: [{ kind: 'permanent', oid }],
        }),
      );
      expect(lookupObject(bounced.state.objects, oid)?.zone).toBe('hand');
      const resolved = resolveNext(bounced);
      expect(powerOf(resolved.state, allyOid)).toBe(3);
      expect(toughnessOf(resolved.state, allyOid)).toBe(3);
      expect(powerOf(resolved.state, bystanderOid)).toBe(1);
    },
  );

  it.each([0, 1] as const)(
    'triggers selfIsRenowned opponent noncreature spell ping only while renowned and only for opponents (seat %s)',
    (player) => {
      const opponent = player === 0 ? 1 : 0;
      const berserker = creature('Renown Probe', 2, 2, {
        keywords: ['haste'],
        keywordAbilities: [renown(1)],
        abilities: [
          {
            kind: 'triggered',
            condition: 'structured',
            printedSourceReference: 'thisCreature',
            event: {
              kind: 'casts',
              subject: { controller: 'opponent', filter: { excludeCardTypes: ['creature'] } },
            },
            interveningIf: { kind: 'selfIsRenowned' },
            effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'triggeringPlayer' } }],
          },
        ],
      });
      const spell = instant(
        'Renown Response',
        [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
        {},
      );
      const start = scenario({
        active: opponent,
        step: 'precombatMain',
        hands: [
          [spell, spell],
          [spell, spell],
        ],
        battlefield: [{ card: berserker, controller: player, summoningSick: false }],
      });
      const oid = oidOf(start.state, 'Renown Probe');

      // Opponent casts noncreature spell before renown -> no trigger.
      const before = resolveNext(
        apply(start, {
          type: 'castSpell',
          player: opponent,
          oid: handOidOf(start.state, opponent, spell.name),
          targets: [null],
        }),
      );
      expect(before.state.players[opponent].life).toBe(21);

      // Become renowned.
      const renowned = resolveNext(hit(before, oid, { kind: 'player', player: opponent }, 2));
      expect(renowned.state.players[opponent].life).toBe(19);

      // Opponent casts noncreature spell after renown -> triggers and deals 2 damage to opponent.
      const castAfter = apply(renowned, {
        type: 'castSpell',
        player: opponent,
        oid: handOidOf(renowned.state, opponent, spell.name),
        targets: [null],
      });
      expect(castAfter.state.stack).toHaveLength(2);
      const afterPing = resolveNext(castAfter);
      expect(afterPing.state.players[opponent].life).toBe(17);
      const afterSpell = resolveNext(afterPing);
      expect(afterSpell.state.players[opponent].life).toBe(18);
    },
  );

  it.each([0, 1] as const)(
    'fires controlledCreatureBecomesRenowned (CR 702.112c) once per renown transition, including zero-counter replacement and zone reset, but not for opponents (seat %s)',
    (player) => {
      const opponent = player === 0 ? 1 : 0;
      const wardens = creature('Renown Probe', 1, 3, {
        keywordAbilities: [renown(2)],
        abilities: [
          {
            kind: 'triggered',
            condition: 'controlledCreatureBecomesRenowned',
            effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
          },
        ],
      });
      const ally = creature('Renown Control', 2, 2, { keywordAbilities: [renown(1)] });
      const foe = creature('Renown Blocker', 2, 2, { keywordAbilities: [renown(1)] });
      const start = scenario({
        active: player,
        step: 'precombatMain',
        libraries: [
          [PLAINS, PLAINS, PLAINS, PLAINS],
          [PLAINS, PLAINS, PLAINS, PLAINS],
        ],
        battlefield: [
          { card: wardens, controller: player, summoningSick: false },
          { card: ally, controller: player, summoningSick: false },
          { card: foe, controller: opponent, summoningSick: false },
        ],
      });
      const wardensOid = oidOf(start.state, 'Renown Probe');
      const allyOid = oidOf(start.state, 'Renown Control');
      const foeOid = oidOf(start.state, 'Renown Blocker');

      // 1. Wardens itself becomes renowned -> draws 1 card.
      const selfRenowned = resolveNext(
        resolveNext(hit(start, wardensOid, { kind: 'player', player: opponent }, 1)),
      );
      expect(selfRenowned.state.players[player].hand).toHaveLength(1);

      // 2. Subsequent combat damage while already renowned -> no trigger, no draw.
      const repeatHit = hit(selfRenowned, wardensOid, { kind: 'player', player: opponent }, 1);
      expect(repeatHit.state.stack).toHaveLength(0);
      expect(repeatHit.state.players[player].hand).toHaveLength(1);

      // 3. Another controlled creature becomes renowned under 0x counter replacement -> STILL triggers (CR 702.112b/c).
      const zeroState = withReplacements(repeatHit.state, [
        replacement(
          { kind: 'counterPlacement', controller: player, counter: 'plusOnePlusOne', creatureOnly: true },
          { kind: 'multiplyCounterPlacement', factor: 0 },
          { controller: player },
        ),
      ]);
      const allyRenowned = resolveNext(
        resolveNext(
          hit({ ...repeatHit, state: zeroState }, allyOid, { kind: 'player', player: opponent }, 2),
        ),
      );
      expect(lookupObject(allyRenowned.state.objects, allyOid)).toMatchObject({
        renowned: true,
        counters: { plusOnePlusOne: 0 },
      });
      expect(allyRenowned.state.players[player].hand).toHaveLength(2);

      // 4. Opponent's creature becomes renowned -> does NOT trigger controller's Wardens.
      const foeRenowned = resolveNext(hit(allyRenowned, foeOid, { kind: 'player', player }, 2));
      expect(foeRenowned.state.stack).toHaveLength(0);
      expect(foeRenowned.state.players[player].hand).toHaveLength(2);

      // 5. Controlled creature leaves and re-enters, then becomes renowned again -> draws another card.
      const flickered = moveObject(
        moveObject(beginTrace(foeRenowned.state), allyOid, 'exile'),
        allyOid,
        'battlefield',
      );
      const afterFlicker = resolveNext(
        resolveNext(
          hit(
            { state: flickered.state, events: foeRenowned.events },
            allyOid,
            {
              kind: 'player',
              player: opponent,
            },
            2,
          ),
        ),
      );
      expect(afterFlicker.state.players[player].hand).toHaveLength(3);
    },
  );

  it.each([0, 1] as const)(
    'fires selfBecomesRenowned optional Equipment search only when itself becomes renowned (seat %s)',
    (player) => {
      const opponent = player === 0 ? 1 : 0;
      const seeker = creature('Renown Probe', 2, 2, {
        keywordAbilities: [renown(1)],
        abilities: [
          {
            kind: 'triggered',
            condition: 'selfBecomesRenowned',
            optional: true,
            effects: [
              {
                kind: 'searchLibrary',
                filter: { subtypes: ['Equipment'] },
                destination: 'hand',
                reveal: true,
              },
            ],
          },
        ],
      });
      const ally = creature('Renown Control', 2, 2, { keywordAbilities: [renown(1)] });
      const gear = parseCard({
        kind: 'artifact',
        id: 'renown-test-equipment',
        name: 'Renown Response',
        rarity: 'common',
        set: { code: 'TST', collectorNumber: 901 },
        subtypes: ['Equipment'],
        manaCost: { generic: 1 },
        abilities: [
          {
            kind: 'activated',
            cost: { mana: { generic: 1 } },
            attach: { modifications: [{ kind: 'statBonus', power: 1, toughness: 0 }] },
            effects: [],
          },
        ],
      });
      const start = scenario({
        active: player,
        step: 'precombatMain',
        libraries: [
          [PLAINS, gear],
          [PLAINS, gear],
        ],
        battlefield: [
          { card: seeker, controller: player, summoningSick: false },
          { card: ally, controller: player, summoningSick: false },
        ],
      });
      const seekerOid = oidOf(start.state, 'Renown Probe');
      const allyOid = oidOf(start.state, 'Renown Control');

      // Another creature becoming renowned does NOT trigger selfBecomesRenowned.
      const allyResolved = resolveNext(hit(start, allyOid, { kind: 'player', player: opponent }, 2));
      expect(allyResolved.state.stack).toHaveLength(0);

      // Seeker becoming renowned triggers its optional search.
      const seekerRenowned = resolveNext(
        hit(allyResolved, seekerOid, { kind: 'player', player: opponent }, 2),
      );
      expect(seekerRenowned.state.stack).toHaveLength(1);
      const triggerOid = seekerRenowned.state.stack[0]!.oid;
      const prompting = resolveNext(seekerRenowned);
      expect(pendingDecision(prompting.state)?.kind).toBe('optionalTrigger');
      const accepted = apply(prompting, {
        type: 'answerOptionalTrigger',
        player,
        oid: triggerOid,
        accept: true,
      });
      expect(pendingDecision(accepted.state)?.kind).toBe('searchLibrary');
      const gearOid = accepted.state.players[player].library.find(
        (oid) => lookupObject(accepted.state.objects, oid)?.card.name === gear.name,
      );
      if (gearOid === undefined) throw new Error('expected Equipment in library');
      const found = apply(accepted, { type: 'searchLibrary', player, found: gearOid });
      expect(
        found.state.players[player].hand.some(
          (oid) => lookupObject(found.state.objects, oid)?.card.name === gear.name,
        ),
      ).toBe(true);
    },
  );
});
