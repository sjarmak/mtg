import { cardManaValue, COLORS, printedCardTypes, type Color, type SpellFilter } from '@mtg/dsl';
import { devotionAmount } from '../amount-evaluation';
import { objectFilter } from '../continuous';
import { counterStackEntry } from '../counter';
import { applyDamage, gainLife } from '../damage';
import type { ReplacementEffect, ReplacementTrigger } from '../replacement-effects';
type DamageReplacementTrigger = Extract<ReplacementTrigger, { readonly kind: 'damage' }>;
import { addManaToPool } from '../mana';
import { continuousEffectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import { characteristicsOf, controllerOf } from '../layers';
import { lookupObject } from '../object-table';
import { playersInSweep } from '../player-sweep';
import { linkExileToSource } from '../source-linked-exile';
import type { EffectExecution } from '../effects';
import type { GameState } from '../state';
import { putObject, withState, type Trace } from '../trace';
import { createToken, drawCards, getObject, moveObject, putOnLibrary, tryObject } from '../zones';

function addPreventionShield(
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
  trigger: DamageReplacementTrigger,
  amount: number | 'all',
): Trace {
  const id = trace.state.nextId;
  const shield: ReplacementEffect = {
    id: `prevention-${String(id)}`,
    sourceOid,
    controller,
    timestamp: id,
    duration: 'endOfTurn',
    selfReplacement: false,
    trigger,
    modification: { kind: 'preventDamage', amount },
  };
  return withState(trace, {
    ...trace.state,
    nextId: id + 1,
    replacements: [...trace.state.replacements, shield],
  });
}

function permanentOfTarget(
  target: { readonly kind: string; readonly oid?: ObjectId } | null,
): ObjectId | null {
  if (target === null) return null;
  return target.kind === 'permanent' || target.kind === 'card' ? (target.oid ?? null) : null;
}

function playerOfTarget(
  target: { readonly kind: string; readonly player?: PlayerId } | null,
  fallback: PlayerId,
): PlayerId {
  return target !== null && target.kind === 'player' && target.player !== undefined
    ? target.player
    : fallback;
}

function chooseBestDevotionColor(state: GameState, controller: PlayerId): Color {
  let best: Color = 'W';
  let bestCount = -1;
  for (const color of COLORS) {
    const count = devotionAmount(state, controller, color);
    if (count > bestCount) {
      bestCount = count;
      best = color;
    }
  }
  return best;
}

function spellMatchesFilter(state: GameState, oid: ObjectId, filter: SpellFilter): boolean {
  const obj = lookupObject(state.objects, oid);
  if (obj === undefined) return false;
  const types = printedCardTypes(obj.card);
  if (filter.cardTypes !== undefined && !filter.cardTypes.some((t) => types.includes(t))) return false;
  if (filter.excludeCardTypes !== undefined && filter.excludeCardTypes.some((t) => types.includes(t))) {
    return false;
  }
  return true;
}

function makeTargetList(
  target: { readonly kind: string; readonly oid?: ObjectId } | null,
  multiTarget: readonly { readonly kind: string; readonly oid?: ObjectId }[] | undefined,
): readonly ObjectId[] {
  const raw = multiTarget ?? (target === null ? [] : [target]);
  return raw.flatMap((entry) => {
    const oid = permanentOfTarget(entry);
    return oid === null ? [] : [oid];
  });
}

export const wave18eThsExecution = {
  preventCombatDamageToPlayers: {
    recheck: 'untargeted',
    apply: (_effect, ctx) =>
      ([0, 1] as const).reduce(
        (current, player) =>
          addPreventionShield(
            current,
            ctx.sourceOid,
            ctx.controller,
            {
              kind: 'damage',
              toPlayer: player,
              toPermanent: null,
              toController: null,
              toPermanentCardType: null,
              fromSource: null,
              fromSpellSource: null,
              combatOnly: true,
            },
            'all',
          ),
        ctx.trace,
      ),
  },
  preventNextCombatDamageToYou: {
    recheck: 'untargeted',
    apply: (effect, ctx) =>
      addPreventionShield(
        ctx.trace,
        ctx.sourceOid,
        ctx.controller,
        {
          kind: 'damage',
          toPlayer: ctx.controller,
          toPermanent: null,
          toController: null,
          toPermanentCardType: null,
          fromSource: null,
          fromSpellSource: null,
          combatOnly: true,
        },
        effect.amount,
      ),
  },
  creaturesAttackThisTurnIfAble: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const opponents = playersInSweep(ctx.trace.state, 'eachOpponent', ctx.controller);
      return withState(ctx.trace, {
        ...ctx.trace.state,
        turnCombatRules: [
          ...ctx.trace.state.turnCombatRules,
          ...opponents.map((player) => ({ rule: 'creaturesAttackThisTurnIfAble' as const, player })),
        ],
      });
    },
  },
  returnCreatureFromGraveyardHasteExile: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const oid = permanentOfTarget(ctx.target);
      if (oid === null) return ctx.trace;
      const obj = tryObject(ctx.trace.state, oid);
      if (obj === undefined || obj.zone !== 'graveyard' || !printedCardTypes(obj.card).includes('creature')) {
        return ctx.trace;
      }
      const current = moveObject(ctx.trace, oid, 'battlefield', { controller: ctx.controller });
      const entered = tryObject(current.state, oid);
      if (entered === undefined || entered.zone !== 'battlefield') return current;
      const effectId = current.state.nextId;
      return withState(current, {
        ...putObject(current.state, {
          ...entered,
          exileOnLeaveOrEndStep: { turn: current.state.turn.number, owner: entered.owner },
        }),
        nextId: effectId + 1,
        continuous: [
          ...current.state.continuous,
          {
            id: continuousEffectId(effectId),
            sourceOid: ctx.sourceOid,
            layer: '6' as const,
            timestamp: effectId,
            duration: 'permanent' as const,
            affects: objectFilter({ oids: [oid] }),
            enabledWhile: null,
            kind: 'abilityChange' as const,
            addKeywords: ['haste' as const],
            removeKeywords: [],
            addKeywordAbilities: [],
            removeKeywordAbilities: [],
            addAbilities: [],
            prohibitActivation: false,
            removeAll: false,
          },
        ],
      });
    },
  },
  putTargetGraveyardCardsOnBottomOfLibrary: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const oids = makeTargetList(ctx.target, ctx.multiTarget);
      let current = ctx.trace;
      for (const oid of oids) {
        const obj = tryObject(current.state, oid);
        if (obj === undefined || obj.zone !== 'graveyard') continue;
        current = putOnLibrary(current, oid, 'bottom');
      }
      return current;
    },
  },
  addManaDevotionChosenColor: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const color = chooseBestDevotionColor(ctx.trace.state, ctx.controller);
      const count = devotionAmount(ctx.trace.state, ctx.controller, color);
      if (count <= 0) return ctx.trace;
      return addManaToPool(ctx.trace, ctx.controller, ctx.sourceOid, color, count);
    },
  },
  revealHandDevotionChooseDiscard: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const player = playerOfTarget(ctx.target, opponentOf(ctx.controller));
      const devotion = devotionAmount(ctx.trace.state, ctx.controller, effect.color);
      if (devotion <= 0) return ctx.trace;
      const hand = ctx.trace.state.players[player].hand.slice(0, devotion);
      if (hand.length === 0) return ctx.trace;
      const chosen = [...hand].sort(
        (a, b) =>
          cardManaValue(getObject(ctx.trace.state, b).card) -
          cardManaValue(getObject(ctx.trace.state, a).card),
      )[0]!;
      return moveObject(ctx.trace, chosen, 'graveyard');
    },
  },
  tapBlockedByAtEndOfCombat: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const oids = makeTargetList(ctx.target, ctx.multiTarget);
      const blockers = oids.flatMap((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        return obj?.zone === 'battlefield' ? [{ oid, incarnation: obj.incarnation ?? 0 }] : [];
      });
      if (blockers.length === 0) return ctx.trace;
      return withState(ctx.trace, {
        ...ctx.trace.state,
        turn: {
          ...ctx.trace.state.turn,
          delayedEndOfCombatTapBlockedBy: [
            ...(ctx.trace.state.turn.delayedEndOfCombatTapBlockedBy ?? []),
            { blockers },
          ],
        },
      });
    },
  },
  grantTriggeredAbilityUntilEndOfTurn: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const oids = makeTargetList(ctx.target, ctx.multiTarget);
      const additions = oids.flatMap((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        return obj?.zone === 'battlefield' ? [{ oid, incarnation: obj.incarnation ?? 0 }] : [];
      });
      if (additions.length === 0) return ctx.trace;
      return withState(ctx.trace, {
        ...ctx.trace.state,
        turn: {
          ...ctx.trace.state.turn,
          grantedCombatDrawTriggers: [
            ...(ctx.trace.state.turn.grantedCombatDrawTriggers ?? []),
            ...additions,
          ],
        },
      });
    },
  },
  becomeBasicLandType: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const oid = permanentOfTarget(ctx.target);
      if (oid === null || tryObject(ctx.trace.state, oid)?.zone !== 'battlefield') return ctx.trace;
      const id = ctx.trace.state.nextId;
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: id + 1,
        continuous: [
          ...ctx.trace.state.continuous,
          {
            id: continuousEffectId(id),
            sourceOid: ctx.sourceOid,
            layer: '4' as const,
            timestamp: id,
            duration: 'permanent' as const,
            affects: objectFilter({ oids: [oid] }),
            enabledWhile: null,
            kind: 'typeChange' as const,
            addTypes: [],
            removeTypes: [],
            addSubtypes: [effect.landType],
            removeAllSubtypes: false,
          },
        ],
      });
    },
  },
  becomeCopyOfTargetCreature: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const targetOid = permanentOfTarget(ctx.target);
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      const target = targetOid === null ? undefined : tryObject(ctx.trace.state, targetOid);
      if (source?.zone !== 'battlefield' || target?.zone !== 'battlefield') return ctx.trace;
      const copyBase = target.copiableCard ?? target.card;
      const heroicAbility =
        source.card.kind === 'creature'
          ? source.card.abilities.find(
              (a) => a.kind === 'triggered' && a.effects.some((e) => e.kind === 'becomeCopyOfTargetCreature'),
            )
          : undefined;
      const mergedCard =
        heroicAbility !== undefined && copyBase.kind === 'creature'
          ? { ...copyBase, abilities: [...copyBase.abilities, heroicAbility] }
          : copyBase;
      return withState(ctx.trace, putObject(ctx.trace.state, { ...source, copiableCard: mergedCard }));
    },
  },
  dealDamageToEachOpponentEqualToHandSize: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const opponents = playersInSweep(ctx.trace.state, 'eachOpponent', ctx.controller);
      const instances = opponents.flatMap((player) => {
        const amount = ctx.trace.state.players[player].hand.length;
        return amount > 0
          ? [
              {
                sourceOid: ctx.sourceOid,
                controller: ctx.controller,
                recipient: { kind: 'player' as const, player },
                amount,
                deathtouch: false,
                lifelink: false,
                combat: false,
                preventable: true,
              },
            ]
          : [];
      });
      return instances.length === 0 ? ctx.trace : applyDamage(ctx.trace, instances);
    },
  },
  exileTargetAndControllerDraws: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const oid = permanentOfTarget(ctx.target);
      if (oid === null) return ctx.trace;
      const obj = tryObject(ctx.trace.state, oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const recipient = controllerOf(ctx.trace.state, oid);
      const exiled = moveObject(ctx.trace, oid, 'exile');
      return drawCards(exiled, recipient, effect.count);
    },
  },
  giveControlToOpponent: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const obj = tryObject(ctx.trace.state, ctx.sourceOid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const opponent = opponentOf(ctx.controller);
      const id = ctx.trace.state.nextId;
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: id + 1,
        continuous: [
          ...ctx.trace.state.continuous,
          {
            id: continuousEffectId(id),
            sourceOid: ctx.sourceOid,
            layer: '2' as const,
            timestamp: id,
            duration: 'permanent' as const,
            affects: objectFilter({ oids: [ctx.sourceOid] }),
            enabledWhile: null,
            kind: 'control' as const,
            controller: opponent,
          },
        ],
      });
    },
  },
  exileTopLibraryFaceDownLinked: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const sourceIncarnation = tryObject(ctx.trace.state, ctx.sourceOid)?.incarnation ?? 0;
      let current = ctx.trace;
      const movedOids: ObjectId[] = [];
      for (const player of [0, 1] as const) {
        const top = current.state.players[player].library[0];
        if (top === undefined) continue;
        current = moveObject(current, top, 'exile');
        const exiled = tryObject(current.state, top);
        if (exiled?.zone === 'exile') {
          current = withState(current, putObject(current.state, { ...exiled, faceDownInExile: true }));
          movedOids.push(top);
        }
      }
      return linkExileToSource(current, ctx.sourceOid, sourceIncarnation, movedOids);
    },
  },
  turnFaceUpPutPermanentsFromLinkedExile: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      const links = source?.linkedExile ?? source?.lastKnownLinkedExile ?? [];
      let current = ctx.trace;
      for (const ref of links) {
        const exiled = tryObject(current.state, ref.oid);
        if (exiled?.zone !== 'exile' || exiled.linkedExileId !== ref.linkId) continue;
        const { faceDownInExile: _fd, ...faceUp } = exiled;
        current = withState(current, putObject(current.state, faceUp));
        const types = printedCardTypes(faceUp.card);
        const isPermanent = types.some((t) => t !== 'instant' && t !== 'sorcery');
        if (isPermanent) {
          current = moveObject(current, ref.oid, 'battlefield', { controller: faceUp.owner });
        }
      }
      return current;
    },
  },
  putLinkedExiledCreatureOntoBattlefield: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      const links = source?.linkedExile ?? [];
      const x = ctx.x ?? 0;
      for (const ref of links) {
        const exiled = tryObject(ctx.trace.state, ref.oid);
        if (exiled?.zone !== 'exile' || exiled.linkedExileId !== ref.linkId) continue;
        if (!printedCardTypes(exiled.card).includes('creature') || cardManaValue(exiled.card) !== x) continue;
        const current = moveObject(ctx.trace, ref.oid, 'battlefield', { controller: ctx.controller });
        const id = current.state.nextId;
        return withState(current, {
          ...current.state,
          nextId: id + 1,
          continuous: [
            ...current.state.continuous,
            {
              id: continuousEffectId(id),
              sourceOid: ctx.sourceOid,
              layer: '4' as const,
              timestamp: id,
              duration: 'permanent' as const,
              affects: objectFilter({ oids: [ref.oid] }),
              enabledWhile: null,
              kind: 'typeChange' as const,
              addTypes: [],
              removeTypes: [],
              addSubtypes: [effect.subtype],
              removeAllSubtypes: false,
            },
          ],
        });
      }
      return ctx.trace;
    },
  },
  exileTopAndCastAnyColorGainLife: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const victim = playerOfTarget(ctx.target, opponentOf(ctx.controller));
      const top = ctx.trace.state.players[victim].library[0];
      if (top === undefined) return ctx.trace;
      let current = moveObject(ctx.trace, top, 'exile');
      const exiled = tryObject(current.state, top);
      if (exiled?.zone !== 'exile') return current;
      const mv = cardManaValue(exiled.card);
      if (mv > 0) current = gainLife(current, ctx.controller, mv, false);
      const refreshed = tryObject(current.state, top);
      if (refreshed?.zone !== 'exile') return current;
      return withState(
        current,
        putObject(current.state, {
          ...refreshed,
          exilePlayPermission: {
            player: ctx.controller,
            turn: current.state.turn.number,
            castOnly: true,
            anyColorMana: true,
          },
        }),
      );
    },
  },
  chooseNonlandFromOpponentGraveyardOrHandExileCastAnyColor: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const opponent = playerOfTarget(ctx.target, opponentOf(ctx.controller));
      const candidates = [
        ...ctx.trace.state.players[opponent].hand,
        ...ctx.trace.state.players[opponent].graveyard,
      ].filter((oid) => !printedCardTypes(getObject(ctx.trace.state, oid).card).includes('land'));
      if (candidates.length === 0) return ctx.trace;
      const chosen = [...candidates].sort(
        (a, b) =>
          cardManaValue(getObject(ctx.trace.state, b).card) -
          cardManaValue(getObject(ctx.trace.state, a).card),
      )[0]!;
      const moved = moveObject(ctx.trace, chosen, 'exile');
      const exiled = tryObject(moved.state, chosen);
      if (exiled?.zone !== 'exile') return moved;
      return withState(
        moved,
        putObject(moved.state, {
          ...exiled,
          exilePlayPermission: {
            player: ctx.controller,
            turn: moved.state.turn.number,
            castOnly: true,
            anyColorMana: true,
            whileExiled: true,
          },
        }),
      );
    },
  },
  returnEnchantedAndSelfAtEndStep: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      const hostOid = source?.attachedTo;
      if (hostOid === undefined) return ctx.trace;
      const host = tryObject(ctx.trace.state, hostOid);
      if (host?.zone !== 'graveyard' || !printedCardTypes(host.card).includes('creature')) return ctx.trace;
      const current = moveObject(ctx.trace, hostOid, 'battlefield', { controller: host.owner });
      const returnedHost = tryObject(current.state, hostOid);
      const auraNow = tryObject(current.state, ctx.sourceOid);
      if (returnedHost?.zone !== 'battlefield' || auraNow?.zone !== 'graveyard') return current;
      return withState(current, {
        ...current.state,
        delayedReturnAuraAtEndStep: [
          ...(current.state.delayedReturnAuraAtEndStep ?? []),
          {
            auraOid: ctx.sourceOid,
            auraIncarnation: auraNow.incarnation ?? 0,
            creatureOid: hostOid,
            creatureIncarnation: returnedHost.incarnation ?? 0,
            turn: current.state.turn.number,
          },
        ],
      });
    },
  },
  returnAllCreatureCardsFromEachGraveyardToHand: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      let current = ctx.trace;
      const selfObj = tryObject(current.state, ctx.sourceOid);
      if (selfObj?.zone === 'graveyard') {
        current = moveObject(current, ctx.sourceOid, 'exile');
      }
      for (const player of [0, 1] as const) {
        const creatures = [...current.state.players[player].graveyard].filter((oid) =>
          printedCardTypes(getObject(current.state, oid).card).includes('creature'),
        );
        for (const oid of creatures) {
          current = moveObject(current, oid, 'hand');
        }
      }
      return current;
    },
  },
  pumpSelfOrEnchantedUntilEndOfTurn: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (source?.zone !== 'battlefield') return ctx.trace;
      const isAura = characteristicsOf(ctx.trace.state, ctx.sourceOid).subtypes.includes('Aura');
      const subject = isAura ? source.attachedTo : ctx.sourceOid;
      if (subject === undefined || tryObject(ctx.trace.state, subject)?.zone !== 'battlefield') {
        return ctx.trace;
      }
      const id = ctx.trace.state.nextId;
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: id + 1,
        continuous: [
          ...ctx.trace.state.continuous,
          {
            id: continuousEffectId(id),
            sourceOid: ctx.sourceOid,
            layer: '7c' as const,
            timestamp: id,
            duration: 'endOfTurn' as const,
            affects: objectFilter({ oids: [subject] }),
            enabledWhile: null,
            kind: 'ptMod' as const,
            power: effect.power,
            toughness: effect.toughness,
          },
        ],
      });
    },
  },
  exileTargetsCreateTokenPerController: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const oids = makeTargetList(ctx.target, ctx.multiTarget);
      let current = ctx.trace;
      const counts = new Map<PlayerId, number>();
      for (const oid of oids) {
        const obj = tryObject(current.state, oid);
        if (obj?.zone !== 'battlefield') continue;
        const ownerController = controllerOf(current.state, oid);
        current = moveObject(current, oid, 'exile');
        const after = tryObject(current.state, oid);
        if (after?.zone === 'exile') {
          counts.set(ownerController, (counts.get(ownerController) ?? 0) + 1);
        }
      }
      for (const [player, count] of counts) {
        for (let i = 0; i < count; i += 1) {
          current = createToken(current, player, effect.token);
        }
      }
      return current;
    },
  },
  counterSpellCreateToken: {
    recheck: 'spellOnStack',
    apply: (effect, ctx) => {
      const oid = ctx.target?.kind === 'spell' ? ctx.target.oid : null;
      if (oid === null) return ctx.trace;
      const entry = ctx.trace.state.stack.find((item) => item.oid === oid);
      if (entry === undefined || !spellMatchesFilter(ctx.trace.state, oid, effect.spellFilter)) {
        return ctx.trace;
      }
      const victim = entry.controller;
      const countered = counterStackEntry(ctx.trace, oid, ctx.sourceOid);
      return createToken(countered, victim, effect.token);
    },
  },
  createTokenEachOpponent: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const opponents = playersInSweep(ctx.trace.state, 'eachOpponent', ctx.controller);
      let current = ctx.trace;
      for (const player of opponents) {
        for (let i = 0; i < effect.count; i += 1) {
          current = createToken(current, player, effect.token);
        }
      }
      return current;
    },
  },
} satisfies {
  readonly [
    K in
      | 'preventCombatDamageToPlayers'
      | 'preventNextCombatDamageToYou'
      | 'creaturesAttackThisTurnIfAble'
      | 'returnCreatureFromGraveyardHasteExile'
      | 'putTargetGraveyardCardsOnBottomOfLibrary'
      | 'addManaDevotionChosenColor'
      | 'revealHandDevotionChooseDiscard'
      | 'tapBlockedByAtEndOfCombat'
      | 'grantTriggeredAbilityUntilEndOfTurn'
      | 'becomeBasicLandType'
      | 'becomeCopyOfTargetCreature'
      | 'dealDamageToEachOpponentEqualToHandSize'
      | 'exileTargetAndControllerDraws'
      | 'giveControlToOpponent'
      | 'exileTopLibraryFaceDownLinked'
      | 'turnFaceUpPutPermanentsFromLinkedExile'
      | 'putLinkedExiledCreatureOntoBattlefield'
      | 'exileTopAndCastAnyColorGainLife'
      | 'chooseNonlandFromOpponentGraveyardOrHandExileCastAnyColor'
      | 'returnEnchantedAndSelfAtEndStep'
      | 'returnAllCreatureCardsFromEachGraveyardToHand'
      | 'pumpSelfOrEnchantedUntilEndOfTurn'
      | 'exileTargetsCreateTokenPerController'
      | 'counterSpellCreateToken'
      | 'createTokenEachOpponent'
  ]: EffectExecution<K>;
};
