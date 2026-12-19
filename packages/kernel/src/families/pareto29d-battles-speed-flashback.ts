/**
 * Pareto 29D kernel execution and Speed (CR 702.179 / CR 724) engine for:
 * - Start your engines! & Max speed (`speedOf`, `hasMaxSpeed`, `speedEngineAction`)
 * - Transforming Battles / Sieges (`siegeFrontAction`, `siegeBackAction`)
 * - Commander Planeswalkers (`commanderWalkerAction`)
 * - Extended Flashback spells (`visionsSpellAction`, `flashbackGraveyardBonusAction`,
 *   `flashbackBoardSpellAction`, `flashbackLibraryAndCombatAction`)
 */
import {
  BASIC_LAND_TYPES,
  cardManaValue,
  printedCardTypes,
  type Color,
  type EffectOf,
  type Keyword,
  type KeywordAbility,
  type ManaColor,
  type TokenSpec,
} from '@mtg/dsl';
import { addMana } from '../mana';
import { counterCount, onlyObject, type ContinuousEffect, type EffectDuration } from '../continuous';
import { placeCounters, removeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import { destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { continuousEffectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import {
  characteristicsOf,
  controllerOf,
  copiableValuesOf,
  hasCardType,
  hasKeyword,
  hasSubtype,
  isCreatureObject,
  powerOf,
} from '../layers';
import { loseLife } from '../life';
import { lookupObject } from '../object-table';
import { discardFromHand } from '../scry';
import { copiableCardOf, type GameState, type Target } from '../state';
import { playerOf, putObject, withState, type Trace } from '../trace';
import {
  createToken,
  drawCards,
  millCards,
  moveObject,
  putOnLibrary,
  shuffleLibrary,
  skipNextUntap,
  tapObject,
  tryObject,
  untapObject,
} from '../zones';

/** CR 724.1: current speed of `player` (0 = no speed, 1..4 = speed, 4 = max speed). */
export function speedOf(state: GameState, player: PlayerId): number {
  return state.speed?.[player] ?? 0;
}

/** CR 724.4: true when `player` has max speed (speed === 4). */
export function hasMaxSpeed(state: GameState, player: PlayerId): boolean {
  return speedOf(state, player) >= 4;
}

const GOBLIN_1_1_TOKEN: TokenSpec = {
  name: 'Goblin',
  power: 1,
  toughness: 1,
  colors: ['R'],
  subtypes: ['Goblin'],
  keywords: [],
};

const ZOMBIE_2_2_TOKEN: TokenSpec = {
  name: 'Zombie',
  power: 2,
  toughness: 2,
  colors: ['B'],
  subtypes: ['Zombie'],
  keywords: [],
};

const DECAYED_ZOMBIE_TOKEN: TokenSpec = {
  name: 'Zombie',
  power: 2,
  toughness: 2,
  colors: ['B'],
  subtypes: ['Zombie'],
  keywords: [],
  keywordAbilities: [{ kind: 'decayed' }],
};

const TREASURE_TOKEN: TokenSpec = {
  name: 'Treasure',
  colors: [],
  subtypes: ['Treasure'],
  keywords: [],
  artifact: true,
};

const KNIGHT_2_2_VIGILANCE_TOKEN: TokenSpec = {
  name: 'Knight',
  power: 2,
  toughness: 2,
  colors: ['W', 'U'],
  subtypes: ['Knight'],
  keywords: ['vigilance'],
};

const ELEMENTAL_1_1_UR_TOKEN: TokenSpec = {
  name: 'Elemental',
  power: 1,
  toughness: 1,
  colors: ['U', 'R'],
  subtypes: ['Elemental'],
  keywords: [],
};

const WARRIOR_3_2_RW_TOKEN: TokenSpec = {
  name: 'Warrior',
  power: 3,
  toughness: 2,
  colors: ['R', 'W'],
  subtypes: ['Warrior'],
  keywords: [],
};

const ELF_DRUID_MANA_TOKEN: TokenSpec = {
  name: 'Elf Druid',
  power: 1,
  toughness: 1,
  colors: ['G'],
  subtypes: ['Elf', 'Druid'],
  keywords: [],
  abilities: [
    {
      kind: 'activated',
      cost: {
        mana: { generic: 0, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false },
        tapSelf: true,
        sacrificeSelf: false,
      },
      effects: [{ kind: 'addMana', produces: ['G'], amount: 1 }],
    },
  ],
};

const KOR_SOLDIER_TOKEN: TokenSpec = {
  name: 'Kor Soldier',
  power: 1,
  toughness: 1,
  colors: ['W'],
  subtypes: ['Kor', 'Soldier'],
  keywords: [],
};

const WIZARD_1_1_R_TOKEN: TokenSpec = {
  name: 'Wizard',
  power: 1,
  toughness: 1,
  colors: ['R'],
  subtypes: ['Wizard'],
  keywords: [],
};

const BOO_HAMSTER_TOKEN: TokenSpec = {
  name: 'Boo',
  power: 1,
  toughness: 1,
  colors: ['R'],
  subtypes: ['Hamster'],
  keywords: ['trample', 'haste'],
};

const CAT_WARRIOR_2_2_TOKEN: TokenSpec = {
  name: 'Cat Warrior',
  power: 2,
  toughness: 2,
  colors: ['G'],
  subtypes: ['Cat', 'Warrior'],
  keywords: [],
  keywordAbilities: [{ kind: 'landwalk', landType: 'Forest' }],
};

const FAERIE_DRAGON_1_1_TOKEN: TokenSpec = {
  name: 'Faerie Dragon',
  power: 1,
  toughness: 1,
  colors: ['U'],
  subtypes: ['Faerie', 'Dragon'],
  keywords: ['flying'],
};

const KAVU_3_3_ALL_COLORS_TOKEN: TokenSpec = {
  name: 'Kavu',
  power: 3,
  toughness: 3,
  colors: ['W', 'U', 'B', 'R', 'G'],
  subtypes: ['Kavu'],
  keywords: ['trample'],
};

const OTTER_1_1_PROWESS_TOKEN: TokenSpec = {
  name: 'Otter',
  power: 1,
  toughness: 1,
  colors: ['U', 'R'],
  subtypes: ['Otter'],
  keywords: [],
  abilities: [
    {
      kind: 'triggered',
      condition: 'youCastNoncreatureSpell',
      effects: [{ kind: 'pumpUntilEndOfTurn', power: 1, toughness: 1, target: { kind: 'selfCreature' } }],
    },
  ],
};

const CADET_2_2_TOKEN: TokenSpec = {
  name: 'Cadet',
  power: 2,
  toughness: 2,
  colors: [],
  subtypes: ['Wizard', 'Soldier'],
  keywords: [],
};

const HORROR_2_2_TOKEN: TokenSpec = {
  name: 'Horror',
  power: 2,
  toughness: 2,
  colors: ['B'],
  subtypes: ['Horror'],
  keywords: [],
};

const PLANT_WARRIOR_4_2_TOKEN: TokenSpec = {
  name: 'Plant Warrior',
  power: 4,
  toughness: 2,
  colors: ['G'],
  subtypes: ['Plant', 'Warrior'],
  keywords: ['reach'],
};

const ELEMENTAL_CAT_1_1_TOKEN: TokenSpec = {
  name: 'Elemental Cat',
  power: 1,
  toughness: 1,
  colors: ['R'],
  subtypes: ['Elemental', 'Cat'],
  keywords: ['haste'],
};

const DRAGON_6_6_BR_TOKEN: TokenSpec = {
  name: 'Dragon',
  power: 6,
  toughness: 6,
  colors: ['B', 'R'],
  subtypes: ['Dragon'],
  keywords: ['flying', 'menace'],
};

function dealDamageTo(
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
  recipient:
    | { readonly kind: 'player'; readonly player: PlayerId }
    | { readonly kind: 'permanent'; readonly oid: ObjectId },
  amount: number,
): Trace {
  if (amount <= 0) return trace;
  return applyDamage(trace, [
    {
      sourceOid,
      controller,
      recipient,
      amount,
      deathtouch: false,
      lifelink: false,
      combat: false,
      preventable: true,
    },
  ]);
}

function addContinuous(
  trace: Trace,
  build: (id: ReturnType<typeof continuousEffectId>, ts: number) => ContinuousEffect,
): Trace {
  const ts = trace.state.nextId;
  const effect = build(continuousEffectId(ts), ts);
  return withState(trace, {
    ...trace.state,
    nextId: ts + 1,
    continuous: [...trace.state.continuous, effect],
  });
}

function grantAbilityEffect(
  trace: Trace,
  sourceOid: ObjectId,
  oids: readonly ObjectId[],
  options: {
    readonly keywords?: readonly Keyword[];
    readonly keywordAbilities?: readonly KeywordAbility[];
    readonly removeAll?: boolean;
    readonly duration?: EffectDuration;
  },
): Trace {
  let current = trace;
  for (const oid of oids) {
    current = addContinuous(current, (id, timestamp) => ({
      id,
      kind: 'abilityChange',
      layer: '6',
      affects: onlyObject(oid),
      addKeywords: options.keywords ?? [],
      removeKeywords: [],
      addKeywordAbilities: options.keywordAbilities ?? [],
      removeKeywordAbilities: [],
      addAbilities: [],
      prohibitActivation: false,
      removeAll: options.removeAll === true,
      duration: options.duration ?? 'endOfTurn',
      timestamp,
      sourceOid,
      enabledWhile: null,
    }));
  }
  return current;
}

function pumpOids(
  trace: Trace,
  sourceOid: ObjectId,
  oids: readonly ObjectId[],
  power: number,
  toughness: number,
  duration: EffectDuration = 'endOfTurn',
): Trace {
  let current = trace;
  for (const oid of oids) {
    current = addContinuous(current, (id, timestamp) => ({
      id,
      kind: 'ptMod',
      layer: '7c',
      affects: onlyObject(oid),
      power,
      toughness,
      duration,
      timestamp,
      sourceOid,
      enabledWhile: null,
    }));
  }
  return current;
}

function setPtOids(
  trace: Trace,
  sourceOid: ObjectId,
  oids: readonly ObjectId[],
  power: number,
  toughness: number,
  duration: EffectDuration,
): Trace {
  let current = trace;
  for (const oid of oids) {
    current = addContinuous(current, (id, timestamp) => ({
      id,
      kind: 'ptSet',
      layer: '7b',
      affects: onlyObject(oid),
      power,
      toughness,
      duration,
      timestamp,
      sourceOid,
      enabledWhile: null,
    }));
  }
  return current;
}

function createTappedToken(trace: Trace, controller: PlayerId, spec: TokenSpec): Trace {
  const before = new Set(trace.state.battlefield);
  const created = createToken(trace, controller, spec);
  const tokenOid = created.state.battlefield.find((oid) => !before.has(oid));
  return tokenOid !== undefined ? tapObject(created, tokenOid) : created;
}

function permanentTargetOf(target: Target | null): ObjectId | undefined {
  return target?.kind === 'permanent' ? target.oid : undefined;
}

function cardTargetOf(target: Target | null): ObjectId | undefined {
  return target?.kind === 'card' ? target.oid : undefined;
}

function playerTargetOf(target: Target | null, fallback: PlayerId): PlayerId {
  return target?.kind === 'player' ? target.player : fallback;
}

function allPermanentTargetsOf(target: Target | null, targets: readonly Target[]): ObjectId[] {
  const out: ObjectId[] = [];
  if (target?.kind === 'permanent') out.push(target.oid);
  for (const t of targets) {
    if (t.kind === 'permanent' && !out.includes(t.oid)) out.push(t.oid);
  }
  return out;
}

function allCardTargetsOf(target: Target | null, targets: readonly Target[]): ObjectId[] {
  const out: ObjectId[] = [];
  if (target?.kind === 'card') out.push(target.oid);
  for (const t of targets) {
    if (t.kind === 'card' && !out.includes(t.oid)) out.push(t.oid);
  }
  return out;
}

function isBasicLandCard(state: GameState, oid: ObjectId): boolean {
  const card = lookupObject(state.objects, oid)?.card;
  if (card === undefined || card.kind !== 'land') return false;
  return card.supertypes.includes('basic') || card.basicLandType !== undefined;
}

function wasCastFromGraveyard(state: GameState, sourceOid: ObjectId): boolean {
  return lookupObject(state.objects, sourceOid)?.flashbackCast === true;
}

function wasCastFromNonHand(state: GameState, sourceOid: ObjectId): boolean {
  const obj = lookupObject(state.objects, sourceOid);
  return obj !== undefined && obj.castFromHand !== true;
}

function manaSpentForSpell(state: GameState, sourceOid: ObjectId, chosenX: number): number {
  const obj = lookupObject(state.objects, sourceOid);
  return (obj !== undefined ? cardManaValue(obj.card) : 0) + chosenX;
}

function addManaOfColor(trace: Trace, player: PlayerId, color: ManaColor, count = 1): Trace {
  let current = trace;
  for (let i = 0; i < count; i += 1) {
    const pool = addMana(playerOf(current.state, player).pool, color, 1);
    const players: [(typeof current.state.players)[0], (typeof current.state.players)[1]] = [
      current.state.players[0],
      current.state.players[1],
    ];
    players[player] = { ...players[player], pool };
    current = withState(current, { ...current.state, players });
  }
  return current;
}

function createCopyOfPermanent(
  trace: Trace,
  controller: PlayerId,
  templateOid: ObjectId,
  options: {
    readonly haste?: boolean;
    readonly power?: number;
    readonly toughness?: number;
    readonly subtypes?: readonly string[];
    readonly colors?: readonly Color[];
  } = {},
): Trace {
  const template = lookupObject(trace.state.objects, templateOid);
  if (template === undefined) return trace;
  const copied = copiableValuesOf(trace.state, templateOid);
  const cardTypes = printedCardTypes(copied);
  const copiedKeywords = 'keywords' in copied ? copied.keywords : [];
  const spec: TokenSpec = {
    name: copied.name,
    colors: [...(options.colors ?? copied.colors)],
    subtypes: [...(options.subtypes ?? copied.subtypes)],
    keywords: options.haste ? [...new Set([...copiedKeywords, 'haste' as const])] : [...copiedKeywords],
    ...(cardTypes.includes('artifact') ? { artifact: true as const } : {}),
    ...(cardTypes.includes('enchantment') ? { enchantment: true as const } : {}),
    ...(cardTypes.includes('creature')
      ? {
          power: options.power ?? ('power' in copied && typeof copied.power === 'number' ? copied.power : 1),
          toughness:
            options.toughness ??
            ('toughness' in copied && typeof copied.toughness === 'number' ? copied.toughness : 1),
        }
      : {}),
  };
  return createToken(trace, controller, spec);
}

function safeChosenX(ctx: { number: (amount: { readonly kind: 'chosenX' }) => number }): number {
  try {
    return Math.max(0, ctx.number({ kind: 'chosenX' }));
  } catch {
    return 0;
  }
}

export const pareto29dBattlesSpeedFlashbackExecution: {
  readonly speedEngineAction: EffectExecution<'speedEngineAction'>;
  readonly siegeFrontAction: EffectExecution<'siegeFrontAction'>;
  readonly siegeBackAction: EffectExecution<'siegeBackAction'>;
  readonly commanderWalkerAction: EffectExecution<'commanderWalkerAction'>;
  readonly visionsSpellAction: EffectExecution<'visionsSpellAction'>;
  readonly flashbackGraveyardBonusAction: EffectExecution<'flashbackGraveyardBonusAction'>;
  readonly flashbackBoardSpellAction: EffectExecution<'flashbackBoardSpellAction'>;
  readonly flashbackLibraryAndCombatAction: EffectExecution<'flashbackLibraryAndCombatAction'>;
} = {
  speedEngineAction: {
    recheck: 'printedMode',
    apply(effect: EffectOf<'speedEngineAction'>, ctx) {
      const { trace, controller, sourceOid, target } = ctx;
      const opp = opponentOf(controller);
      switch (effect.mode) {
        case 'momentumBreakerEtb': {
          const sac = trace.state.battlefield.find(
            (oid) =>
              controllerOf(trace.state, oid) === opp &&
              (isCreatureObject(trace.state, oid) || hasSubtype(trace.state, oid, 'Vehicle')),
          );
          if (sac !== undefined) return sacrificePermanent(trace, sac, opp);
          const handCard = playerOf(trace.state, opp).hand[0];
          return handCard !== undefined ? discardFromHand(trace, opp, [handCard], null) : trace;
        }
        case 'pointTheWay': {
          const limit = speedOf(trace.state, controller);
          let current = trace;
          let found = 0;
          for (const oid of [...playerOf(current.state, controller).library]) {
            if (found >= limit) break;
            if (!isBasicLandCard(current.state, oid)) continue;
            current = moveObject(current, oid, 'battlefield', { controller, tapped: true });
            found += 1;
          }
          return shuffleLibrary(current, controller);
        }
        case 'outpaceOblivionSac': {
          let current = trace;
          for (const p of [0, 1] as const) {
            if (!hasMaxSpeed(current.state, p)) {
              current = dealDamageTo(current, sourceOid, controller, { kind: 'player', player: p }, 2);
            }
          }
          return current;
        }
        case 'outpaceOblivionEtb': {
          const oid = permanentTargetOf(target);
          return oid !== undefined
            ? dealDamageTo(trace, sourceOid, controller, { kind: 'permanent', oid }, 5)
            : trace;
        }
        case 'speedDemonEndStep': {
          const x = speedOf(trace.state, controller);
          if (x <= 0) return trace;
          return loseLife(drawCards(trace, controller, x), controller, x);
        }
        case 'kickoffCelebrationsHaste': {
          const oids = trace.state.battlefield.filter(
            (oid) =>
              controllerOf(trace.state, oid) === controller &&
              (isCreatureObject(trace.state, oid) || hasSubtype(trace.state, oid, 'Vehicle')),
          );
          return grantAbilityEffect(trace, sourceOid, oids, { keywords: ['haste'] });
        }
        case 'howlsquadCreateGoblin':
          return createToken(trace, controller, GOBLIN_1_1_TOKEN);
        case 'howlsquadAddRedPerGoblin': {
          const goblins = trace.state.battlefield.filter(
            (oid) => controllerOf(trace.state, oid) === controller && hasSubtype(trace.state, oid, 'Goblin'),
          ).length;
          return addManaOfColor(trace, controller, 'R', goblins);
        }
        case 'prideOfTheRoadDoubleStrike': {
          const oid = permanentTargetOf(target);
          return oid !== undefined
            ? grantAbilityEffect(trace, sourceOid, [oid], { keywordAbilities: [{ kind: 'doubleStrike' }] })
            : trace;
        }
        case 'perilousSnareCounter': {
          const oid = permanentTargetOf(target);
          return oid !== undefined ? placeCounters(trace, oid, 'plusOnePlusOne', 1) : trace;
        }
        case 'gastalRaiderDiscard': {
          const p = playerTargetOf(target, opp);
          const cardOid = playerOf(trace.state, p).hand.find((oid) => {
            const k = lookupObject(trace.state.objects, oid)?.card.kind;
            return k === 'instant' || k === 'sorcery';
          });
          return cardOid !== undefined ? discardFromHand(trace, p, [cardOid], null) : trace;
        }
        case 'hazoretUnblockable':
        case 'mendicantCopyArtifact':
        case 'copyTargetSpellYouControl':
          return trace;
        case 'tsaganAttackPump': {
          const myCreatures = trace.state.battlefield.filter(
            (oid) => controllerOf(trace.state, oid) === controller && isCreatureObject(trace.state, oid),
          );
          const strikers = myCreatures.filter(
            (oid) =>
              hasKeyword(trace.state, oid, 'firstStrike') ||
              characteristicsOf(trace.state, oid).keywordAbilities.some((k) => k.kind === 'doubleStrike'),
          ).length;
          return strikers > 0 ? pumpOids(trace, sourceOid, myCreatures, strikers, 0) : trace;
        }
        case 'gastalThrillseekerPing': {
          const p = playerTargetOf(target, opp);
          return gainLife(
            dealDamageTo(trace, sourceOid, controller, { kind: 'player', player: p }, 1),
            controller,
            1,
            false,
          );
        }
        case 'zahurCreateTappedZombie':
          return createTappedToken(trace, controller, ZOMBIE_2_2_TOKEN);
        case 'aetherSyphonMill':
          return millCards(trace, opp, 2);
        case 'embalmedAscendantDrain':
          return gainLife(loseLife(trace, opp, 1), controller, 1, false);
        case 'farFortuneAttackPing':
          return dealDamageTo(trace, sourceOid, controller, { kind: 'player', player: opp }, 1);
        case 'drawTwoDiscardOne': {
          const drawn = drawCards(trace, controller, 2);
          const disc = playerOf(drawn.state, controller).hand[0];
          return disc !== undefined ? discardFromHand(drawn, controller, [disc], null) : drawn;
        }
        case 'mayDiscardDrawTwo': {
          const disc = playerOf(trace.state, controller).hand[0];
          return disc !== undefined
            ? drawCards(discardFromHand(trace, controller, [disc], null), controller, 2)
            : trace;
        }
      }
    },
  },

  siegeFrontAction: {
    recheck: 'printedMode',
    apply(effect: EffectOf<'siegeFrontAction'>, ctx) {
      const { trace, controller, sourceOid, target, multiTarget } = ctx;
      const targets = multiTarget ?? [];
      const opp = opponentOf(controller);
      switch (effect.mode) {
        case 'azgol': {
          const p = playerTargetOf(target, opp);
          const sac = trace.state.battlefield.find(
            (oid) =>
              controllerOf(trace.state, oid) === p &&
              (isCreatureObject(trace.state, oid) || hasCardType(trace.state, oid, 'planeswalker')),
          );
          const afterSac = sac !== undefined ? sacrificePermanent(trace, sac, p) : trace;
          return loseLife(afterSac, p, 1);
        }
        case 'ixalan': {
          const top = playerOf(trace.state, controller).library.slice(0, 5);
          const pick = top.find((oid) => {
            const k = lookupObject(trace.state.objects, oid)?.card.kind;
            return k !== undefined && k !== 'instant' && k !== 'sorcery';
          });
          let current = trace;
          for (const oid of top) {
            current = oid === pick ? moveObject(current, oid, 'hand') : putOnLibrary(current, oid, 'bottom');
          }
          return current;
        }
        case 'ikoria': {
          const maxMv = safeChosenX(ctx);
          const fromLib = playerOf(trace.state, controller).library.find((oid) => {
            const card = lookupObject(trace.state.objects, oid)?.card;
            return (
              card?.kind === 'creature' && !card.subtypes.includes('Human') && cardManaValue(card) <= maxMv
            );
          });
          if (fromLib !== undefined) {
            return shuffleLibrary(moveObject(trace, fromLib, 'battlefield', { controller }), controller);
          }
          const fromGy = playerOf(trace.state, controller).graveyard.find((oid) => {
            const card = lookupObject(trace.state.objects, oid)?.card;
            return (
              card?.kind === 'creature' && !card.subtypes.includes('Human') && cardManaValue(card) <= maxMv
            );
          });
          return fromGy !== undefined ? moveObject(trace, fromGy, 'battlefield', { controller }) : trace;
        }
        case 'karsus': {
          let current = trace;
          for (const oid of [...current.state.battlefield]) {
            if (isCreatureObject(current.state, oid) || hasCardType(current.state, oid, 'planeswalker')) {
              current = dealDamageTo(current, sourceOid, controller, { kind: 'permanent', oid }, 3);
            }
          }
          return current;
        }
        case 'muraganda': {
          const permTargets = allPermanentTargetsOf(target, targets);
          const mine = permTargets[0];
          if (mine === undefined) return trace;
          let current = placeCounters(trace, mine, 'plusOnePlusOne', 1);
          const theirs = permTargets[1];
          if (theirs !== undefined) {
            const myPow = Math.max(0, powerOf(current.state, mine));
            const theirPow = Math.max(0, powerOf(current.state, theirs));
            if (myPow > 0)
              current = dealDamageTo(current, mine, controller, { kind: 'permanent', oid: theirs }, myPow);
            if (theirPow > 0)
              current = dealDamageTo(
                current,
                theirs,
                controllerOf(current.state, theirs),
                { kind: 'permanent', oid: mine },
                theirPow,
              );
          }
          return current;
        }
        case 'pyrulea': {
          const top = playerOf(trace.state, controller).library[0];
          if (top === undefined) return trace;
          const card = lookupObject(trace.state.objects, top)?.card;
          if (
            card !== undefined &&
            (card.kind === 'land' || ('backFace' in card && card.backFace !== undefined))
          ) {
            return drawCards(trace, controller, 1);
          }
          return trace;
        }
        case 'kamigawa': {
          const oid = permanentTargetOf(target);
          if (oid === undefined) return trace;
          return placeCounters(tapObject(trace, oid), oid, 'stun', 1);
        }
        case 'zendikar': {
          let current = trace;
          let count = 0;
          for (const oid of [...playerOf(current.state, controller).library]) {
            if (count >= 2) break;
            if (!isBasicLandCard(current.state, oid)) continue;
            current = moveObject(current, oid, 'battlefield', { controller, tapped: true });
            count += 1;
          }
          return shuffleLibrary(current, controller);
        }
        case 'regatha': {
          let current =
            target?.kind === 'player' || target?.kind === 'permanent'
              ? dealDamageTo(trace, sourceOid, controller, target, 4)
              : dealDamageTo(trace, sourceOid, controller, { kind: 'player', player: opp }, 4);
          const second = targets.find((t) => t.kind === 'permanent' && t !== target);
          if (second?.kind === 'permanent') {
            current = dealDamageTo(current, sourceOid, controller, second, 1);
          }
          return current;
        }
        case 'newCapenna': {
          const sac = trace.state.battlefield.find(
            (oid) =>
              controllerOf(trace.state, oid) === controller &&
              oid !== sourceOid &&
              (isCreatureObject(trace.state, oid) || hasCardType(trace.state, oid, 'artifact')),
          );
          const exileTarget = permanentTargetOf(target);
          if (sac === undefined || exileTarget === undefined) return trace;
          return moveObject(sacrificePermanent(trace, sac, controller), exileTarget, 'exile');
        }
        case 'tarkir': {
          const dragons = playerOf(trace.state, controller).hand.filter((oid) =>
            lookupObject(trace.state.objects, oid)?.card.subtypes.includes('Dragon'),
          ).length;
          const dmg = dragons + 2;
          const recipient =
            target?.kind === 'permanent' || target?.kind === 'player'
              ? target
              : ({ kind: 'player', player: opp } as const);
          return dealDamageTo(trace, sourceOid, controller, recipient, dmg);
        }
        case 'kaldheim': {
          const hand = [...playerOf(trace.state, controller).hand];
          let current = trace;
          for (const oid of hand) current = moveObject(current, oid, 'exile');
          return hand.length > 0 ? drawCards(current, controller, hand.length) : current;
        }
        case 'ravnica': {
          const oid = permanentTargetOf(target);
          return oid !== undefined ? moveObject(trace, oid, 'exile') : trace;
        }
        case 'tolvada': {
          const oid = cardTargetOf(target);
          return oid !== undefined ? moveObject(trace, oid, 'battlefield', { controller }) : trace;
        }
        case 'gobakhan': {
          const p = playerTargetOf(target, opp);
          const pick = playerOf(trace.state, p).hand.find(
            (oid) => lookupObject(trace.state.objects, oid)?.card.kind !== 'land',
          );
          return pick !== undefined ? moveObject(trace, pick, 'exile') : trace;
        }
        case 'xerex': {
          const oid = permanentTargetOf(target);
          return oid !== undefined ? moveObject(trace, oid, 'hand') : trace;
        }
        case 'innistrad': {
          const oid = permanentTargetOf(target);
          return oid !== undefined ? pumpOids(trace, sourceOid, [oid], -13, -13) : trace;
        }
        case 'shandalar': {
          let current = trace;
          for (const oid of allCardTargetsOf(target, targets).slice(0, 3)) {
            current = moveObject(current, oid, 'hand');
          }
          return current;
        }
        case 'theros': {
          const pick = playerOf(trace.state, controller).library.find((oid) => {
            const subs = lookupObject(trace.state.objects, oid)?.card.subtypes ?? [];
            return subs.includes('Aura') || subs.includes('God') || subs.includes('Demigod');
          });
          return shuffleLibrary(pick !== undefined ? moveObject(trace, pick, 'hand') : trace, controller);
        }
        case 'lorwyn': {
          const oid = permanentTargetOf(target);
          return oid !== undefined ? destroyPermanent(trace, oid, 'destroyEffect') : trace;
        }
        case 'dominaria':
          return drawCards(gainLife(trace, controller, 4, false), controller, 1);
        case 'ulgrotha': {
          const recipient =
            target?.kind === 'permanent' || target?.kind === 'player'
              ? target
              : ({ kind: 'player', player: opp } as const);
          return gainLife(dealDamageTo(trace, sourceOid, controller, recipient, 3), controller, 3, false);
        }
        case 'amonkhet': {
          let current = millCards(millCards(trace, controller, 3), opp, 3);
          const oppCard = playerOf(current.state, opp).hand[0];
          if (oppCard !== undefined) current = discardFromHand(current, opp, [oppCard], null);
          return drawCards(current, controller, 1);
        }
        case 'ergamon': {
          let current = createToken(trace, controller, TREASURE_TOKEN);
          const handCard = playerOf(current.state, controller).hand[0];
          if (handCard !== undefined) {
            current = drawCards(discardFromHand(current, controller, [handCard], null), controller, 1);
          }
          return current;
        }
        case 'kylem': {
          const oids = allPermanentTargetsOf(target, targets).slice(0, 2);
          return grantAbilityEffect(pumpOids(trace, sourceOid, oids, 2, 0), sourceOid, oids, {
            keywords: ['vigilance', 'haste'],
          });
        }
        case 'newPhyrexia': {
          let current = trace;
          const count = safeChosenX(ctx);
          for (let i = 0; i < count; i += 1) {
            current = createToken(current, controller, KNIGHT_2_2_VIGILANCE_TOKEN);
          }
          return current;
        }
        case 'arcavios': {
          const pick = playerOf(trace.state, controller).library.find((oid) => {
            const k = lookupObject(trace.state.objects, oid)?.card.kind;
            return k === 'instant' || k === 'sorcery';
          });
          return shuffleLibrary(pick !== undefined ? moveObject(trace, pick, 'hand') : trace, controller);
        }
        case 'alara': {
          const lib = [...playerOf(trace.state, controller).library];
          let current = trace;
          const hits: ObjectId[] = [];
          const rest: ObjectId[] = [];
          for (const oid of lib) {
            const card = lookupObject(current.state.objects, oid)?.card;
            if (card !== undefined && card.kind !== 'land' && cardManaValue(card) <= 4) {
              hits.push(oid);
              if (hits.length >= 2) break;
            } else {
              rest.push(oid);
            }
          }
          for (const oid of hits) current = moveObject(current, oid, 'hand');
          for (const oid of rest) current = putOnLibrary(current, oid, 'bottom');
          return current;
        }
        case 'fioraModal': {
          let current = trace;
          for (const oid of [...current.state.battlefield]) {
            if (isCreatureObject(current.state, oid))
              current = destroyPermanent(current, oid, 'destroyEffect');
          }
          return current;
        }
      }
    },
  },

  siegeBackAction: {
    recheck: 'printedMode',
    apply(effect: EffectOf<'siegeBackAction'>, ctx) {
      const { trace, controller, sourceOid, target, multiTarget } = ctx;
      const targets = multiTarget ?? [];
      const opp = opponentOf(controller);
      switch (effect.mode) {
        case 'primordialPlasm': {
          const oid = permanentTargetOf(target);
          if (oid === undefined) return trace;
          return grantAbilityEffect(pumpOids(trace, sourceOid, [oid], 2, 2), sourceOid, [oid], {
            removeAll: true,
          });
        }
        case 'holyFrazzleCannon': {
          const equipHost = lookupObject(trace.state.objects, sourceOid)?.attachedTo;
          if (equipHost === undefined) return trace;
          const hostTypes = new Set(characteristicsOf(trace.state, equipHost).subtypes);
          let current = placeCounters(trace, equipHost, 'plusOnePlusOne', 1);
          for (const oid of current.state.battlefield) {
            if (oid === equipHost || controllerOf(current.state, oid) !== controller) continue;
            if (!isCreatureObject(current.state, oid)) continue;
            if (characteristicsOf(current.state, oid).subtypes.some((s) => hostTypes.has(s))) {
              current = placeCounters(current, oid, 'plusOnePlusOne', 1);
            }
          }
          return current;
        }
        case 'defiantThundermaw': {
          const recipient =
            target?.kind === 'permanent' || target?.kind === 'player'
              ? target
              : ({ kind: 'player', player: opp } as const);
          return dealDamageTo(trace, sourceOid, controller, recipient, 2);
        }
        case 'marchesaRemoveCounters': {
          const oid = permanentTargetOf(target);
          if (oid === undefined) return trace;
          const obj = lookupObject(trace.state.objects, oid);
          if (obj === undefined) return trace;
          let current = trace;
          for (const [kind, count] of Object.entries(obj.counters)) {
            if (typeof count === 'number' && count > 0) {
              current = removeCounters(
                current,
                oid,
                kind as Parameters<typeof removeCounters>[2],
                count,
              ).trace;
            }
          }
          return current;
        }
        case 'marchesaDrawLoseLife':
          return loseLife(drawCards(trace, controller, 1), controller, 1);
        case 'guildpactParagonLookSix': {
          const top = playerOf(trace.state, controller).library.slice(0, 6);
          const pick = top.find(
            (oid) => (lookupObject(trace.state.objects, oid)?.card.colors.length ?? 0) === 2,
          );
          let current = trace;
          for (const oid of top) {
            current = oid === pick ? moveObject(current, oid, 'hand') : putOnLibrary(current, oid, 'bottom');
          }
          return current;
        }
        case 'lightshieldCounters': {
          let current = trace;
          for (const oid of current.state.battlefield) {
            if (
              isCreatureObject(current.state, oid) &&
              current.state.combat.attacks.some((a) => a.oid === oid)
            ) {
              current = placeCounters(current, oid, 'plusOnePlusOne', 1);
            }
          }
          return current;
        }
        case 'lightshieldSacProtect': {
          const myCreatures = trace.state.battlefield.filter(
            (oid) => controllerOf(trace.state, oid) === controller && isCreatureObject(trace.state, oid),
          );
          return grantAbilityEffect(trace, sourceOid, myCreatures, {
            keywordAbilities: [{ kind: 'hexproof' }, { kind: 'indestructible' }],
          });
        }
        case 'delugeExileGy': {
          const oid = cardTargetOf(target);
          if (oid === undefined) return trace;
          const wasCreature = lookupObject(trace.state.objects, oid)?.card.kind === 'creature';
          const exiled = moveObject(trace, oid, 'exile');
          return wasCreature ? createToken(exiled, controller, ZOMBIE_2_2_TOKEN) : exiled;
        }
        case 'leylineSurgeUpkeep': {
          const pick = playerOf(trace.state, controller).hand.find((oid) => {
            const k = lookupObject(trace.state.objects, oid)?.card.kind;
            return k !== undefined && k !== 'instant' && k !== 'sorcery';
          });
          return pick !== undefined ? moveObject(trace, pick, 'battlefield', { controller }) : trace;
        }
        case 'kyrenFlamewright': {
          const current = createToken(
            createToken(trace, controller, ELEMENTAL_1_1_UR_TOKEN),
            controller,
            ELEMENTAL_1_1_UR_TOKEN,
          );
          const myCreatures = current.state.battlefield.filter(
            (oid) => controllerOf(current.state, oid) === controller && isCreatureObject(current.state, oid),
          );
          return grantAbilityEffect(pumpOids(current, sourceOid, myCreatures, 1, 0), sourceOid, myCreatures, {
            keywords: ['haste'],
          });
        }
        case 'grandmotherRavi':
          return gainLife(placeCounters(trace, sourceOid, 'plusOnePlusOne', 1), controller, 1, false);
        case 'trugaCliffcharger': {
          const handCard = playerOf(trace.state, controller).hand[0];
          if (handCard === undefined) return trace;
          let current = discardFromHand(trace, controller, [handCard], null);
          const pick = playerOf(current.state, controller).library.find((oid) => {
            const k = lookupObject(current.state.objects, oid)?.card.kind;
            return k === 'land' || k === 'battle';
          });
          if (pick !== undefined) current = moveObject(current, pick, 'hand');
          return shuffleLibrary(current, controller);
        }
        case 'invocationCopySpell':
        case 'teferiAkosaMinusTwo':
          return trace;
        case 'caetusUntapFour': {
          let current = trace;
          for (const oid of allPermanentTargetsOf(target, targets).slice(0, 4)) {
            current = untapObject(current, oid);
          }
          return current;
        }
        case 'teferiAkosaPlus': {
          const current = drawCards(trace, controller, 2);
          const hand = playerOf(current.state, controller).hand;
          const creature = hand.find(
            (oid) => lookupObject(current.state.objects, oid)?.card.kind === 'creature',
          );
          if (creature !== undefined) return discardFromHand(current, controller, [creature], null);
          const pair = hand.slice(0, 2);
          return pair.length > 0 ? discardFromHand(current, controller, pair, null) : current;
        }
        case 'teferiAkosaMinusThree': {
          const oid = permanentTargetOf(target);
          return oid !== undefined ? shuffleLibrary(putOnLibrary(trace, oid, 'top'), opp) : trace;
        }
        case 'valorReachTagTeam':
          return createToken(
            createToken(trace, controller, WARRIOR_3_2_RW_TOKEN),
            controller,
            WARRIOR_3_2_RW_TOKEN,
          );
        case 'awakenTheMaelstrom': {
          const p = playerTargetOf(target, controller);
          let current = drawCards(trace, p, 2);
          const art = playerOf(current.state, controller).hand.find(
            (oid) => lookupObject(current.state.objects, oid)?.card.kind === 'artifact',
          );
          if (art !== undefined) current = moveObject(current, art, 'battlefield', { controller });
          const myPerm = current.state.battlefield.find(
            (oid) => controllerOf(current.state, oid) === controller,
          );
          if (myPerm !== undefined) current = createCopyOfPermanent(current, controller, myPerm);
          const myCreature = current.state.battlefield.find(
            (oid) => controllerOf(current.state, oid) === controller && isCreatureObject(current.state, oid),
          );
          if (myCreature !== undefined) current = placeCounters(current, myCreature, 'plusOnePlusOne', 3);
          const oppPerm = current.state.battlefield.find((oid) => controllerOf(current.state, oid) === opp);
          if (oppPerm !== undefined) current = destroyPermanent(current, oppPerm, 'destroyEffect');
          return current;
        }
        case 'pyreExileTopPlay': {
          const top = playerOf(trace.state, controller).library[0];
          return top !== undefined ? moveObject(trace, top, 'exile') : trace;
        }
        case 'refractionPingOpponents':
          return dealDamageTo(trace, sourceOid, controller, { kind: 'player', player: opp }, 2);
        case 'belligerentIndestructible':
          return grantAbilityEffect(trace, sourceOid, [sourceOid], {
            keywordAbilities: [{ kind: 'indestructible' }],
          });
        case 'prickleFaeriesUpkeep':
          return dealDamageTo(trace, sourceOid, controller, { kind: 'player', player: opp }, 2);
        case 'rooftopSaboteursDraw':
          return drawCards(trace, controller, 1);
        case 'ashenReaperEndStep': {
          const died = (trace.state.turn.battlefieldDeparturesThisTurn ?? []).some((d) => d.died);
          return died ? placeCounters(trace, sourceOid, 'plusOnePlusOne', 1) : trace;
        }
        case 'drawThreeDiscardOne': {
          const drawn = drawCards(trace, controller, 3);
          const disc = playerOf(drawn.state, controller).hand[0];
          return disc !== undefined ? discardFromHand(drawn, controller, [disc], null) : drawn;
        }
      }
    },
  },

  commanderWalkerAction: {
    recheck: 'printedMode',
    apply(effect: EffectOf<'commanderWalkerAction'>, ctx) {
      const { trace, controller, sourceOid, target, multiTarget } = ctx;
      const targets = multiTarget ?? [];
      const opp = opponentOf(controller);
      switch (effect.mode) {
        case 'llanowarFuryPlus':
          return createToken(trace, controller, ELF_DRUID_MANA_TOKEN);
        case 'llanowarFuryUlt': {
          const greenCreatures = trace.state.battlefield.filter(
            (oid) =>
              controllerOf(trace.state, oid) === controller &&
              isCreatureObject(trace.state, oid) &&
              characteristicsOf(trace.state, oid).colors.includes('G'),
          ).length;
          return greenCreatures > 0 ? drawCards(trace, controller, greenCreatures) : trace;
        }
        case 'darettiPlus': {
          const toDiscard = playerOf(trace.state, controller).hand.slice(0, 2);
          if (toDiscard.length === 0) return trace;
          return drawCards(discardFromHand(trace, controller, toDiscard, null), controller, toDiscard.length);
        }
        case 'darettiMinus': {
          const art = trace.state.battlefield.find(
            (oid) =>
              controllerOf(trace.state, oid) === controller && hasCardType(trace.state, oid, 'artifact'),
          );
          const gyArt = cardTargetOf(target);
          if (art === undefined || gyArt === undefined) return trace;
          return moveObject(sacrificePermanent(trace, art, controller), gyArt, 'battlefield', { controller });
        }
        case 'nahiriPlus':
          return createToken(trace, controller, KOR_SOLDIER_TOKEN);
        case 'nahiriMinus': {
          const fromHand = playerOf(trace.state, controller).hand.find((oid) =>
            lookupObject(trace.state.objects, oid)?.card.subtypes.includes('Equipment'),
          );
          const fromGy = playerOf(trace.state, controller).graveyard.find((oid) =>
            lookupObject(trace.state.objects, oid)?.card.subtypes.includes('Equipment'),
          );
          const pick = fromHand ?? fromGy;
          return pick !== undefined ? moveObject(trace, pick, 'battlefield', { controller }) : trace;
        }
        case 'nahiriUlt':
          return createToken(trace, controller, {
            name: 'Stoneforged Blade',
            colors: [],
            subtypes: ['Equipment'],
            keywords: [],
            artifact: true,
            keywordAbilities: [{ kind: 'indestructible' }],
          });
        case 'teferiUntapFour': {
          let current = trace;
          for (const oid of allPermanentTargetsOf(target, targets).slice(0, 4)) {
            current = untapObject(current, oid);
          }
          return current;
        }
        case 'guffEndStep': {
          const oid = permanentTargetOf(target);
          return oid !== undefined ? placeCounters(trace, oid, 'loyalty', 1) : trace;
        }
        case 'guffPlus':
          return createToken(trace, controller, WIZARD_1_1_R_TOKEN);
        case 'guffMinus': {
          const walkers = trace.state.battlefield.filter(
            (oid) =>
              controllerOf(trace.state, oid) === controller && hasCardType(trace.state, oid, 'planeswalker'),
          ).length;
          if (walkers <= 0) return trace;
          return dealDamageTo(
            drawCards(trace, controller, walkers),
            sourceOid,
            controller,
            { kind: 'player', player: opp },
            walkers,
          );
        }
        case 'minscBooToken':
          return createToken(trace, controller, BOO_HAMSTER_TOKEN);
        case 'minscBooPlus': {
          const oid = permanentTargetOf(target);
          return oid !== undefined ? placeCounters(trace, oid, 'plusOnePlusOne', 3) : trace;
        }
        case 'minscBooMinus': {
          const sac = trace.state.battlefield.find(
            (oid) => controllerOf(trace.state, oid) === controller && isCreatureObject(trace.state, oid),
          );
          if (sac === undefined) return trace;
          const pow = Math.max(0, powerOf(trace.state, sac));
          const isHamster = hasSubtype(trace.state, sac, 'Hamster');
          let current = sacrificePermanent(trace, sac, controller);
          if (pow > 0) {
            const recipient =
              target?.kind === 'permanent' || target?.kind === 'player'
                ? target
                : ({ kind: 'player', player: opp } as const);
            current = dealDamageTo(current, sourceOid, controller, recipient, pow);
            if (isHamster) current = drawCards(current, controller, pow);
          }
          return current;
        }
        case 'saheeliUltCopyArtifacts': {
          const arts = trace.state.battlefield.filter(
            (oid) =>
              controllerOf(trace.state, oid) === controller && hasCardType(trace.state, oid, 'artifact'),
          );
          let current = trace;
          for (const oid of arts) current = createCopyOfPermanent(current, controller, oid, { haste: true });
          return current;
        }
        case 'windgracePlus': {
          const handCard = playerOf(trace.state, controller).hand[0];
          if (handCard === undefined) return drawCards(trace, controller, 1);
          const isLand = lookupObject(trace.state.objects, handCard)?.card.kind === 'land';
          return drawCards(discardFromHand(trace, controller, [handCard], null), controller, isLand ? 2 : 1);
        }
        case 'windgraceMinus': {
          let current = trace;
          for (const oid of allCardTargetsOf(target, targets).slice(0, 2)) {
            current = moveObject(current, oid, 'battlefield', { controller });
          }
          return current;
        }
        case 'windgraceUlt': {
          let current = trace;
          for (const oid of allPermanentTargetsOf(target, targets).slice(0, 6)) {
            current = destroyPermanent(current, oid, 'destroyEffect');
          }
          for (let i = 0; i < 6; i += 1) current = createToken(current, controller, CAT_WARRIOR_2_2_TOKEN);
          return current;
        }
        case 'aminatouPlus': {
          const drawn = drawCards(trace, controller, 1);
          const putBack = playerOf(drawn.state, controller).hand[0];
          return putBack !== undefined ? putOnLibrary(drawn, putBack, 'top') : drawn;
        }
        case 'aminatouMinus': {
          const oid = permanentTargetOf(target);
          return oid !== undefined
            ? moveObject(moveObject(trace, oid, 'exile'), oid, 'battlefield', { controller })
            : trace;
        }
        case 'sivitriMinus': {
          const pick = playerOf(trace.state, controller).library.find((oid) =>
            lookupObject(trace.state.objects, oid)?.card.subtypes.includes('Dragon'),
          );
          return shuffleLibrary(pick !== undefined ? moveObject(trace, pick, 'hand') : trace, controller);
        }
        case 'sivitriUlt': {
          let current = trace;
          for (const oid of [...current.state.battlefield]) {
            if (isCreatureObject(current.state, oid) && !hasSubtype(current.state, oid, 'Dragon')) {
              current = destroyPermanent(current, oid, 'destroyEffect');
            }
          }
          return current;
        }
        case 'dihadaPlus': {
          const oid = permanentTargetOf(target);
          if (oid === undefined) return trace;
          return grantAbilityEffect(trace, sourceOid, [oid], {
            keywords: ['vigilance', 'lifelink'],
            keywordAbilities: [{ kind: 'indestructible' }],
            duration: { untilNextTurnOf: controller },
          });
        }
        case 'dihadaMinus': {
          const top = playerOf(trace.state, controller).library.slice(0, 4);
          let current = trace;
          let milled = 0;
          for (const oid of top) {
            const isLeg = lookupObject(current.state.objects, oid)?.card.supertypes.includes('legendary');
            if (isLeg) {
              current = moveObject(current, oid, 'hand');
            } else {
              current = moveObject(current, oid, 'graveyard');
              milled += 1;
            }
          }
          for (let i = 0; i < milled; i += 1) current = createToken(current, controller, TREASURE_TOKEN);
          return current;
        }
        case 'dihadaUlt': {
          let current = trace;
          for (const oid of [...current.state.battlefield]) {
            if (hasCardType(current.state, oid, 'land')) continue;
            current = addContinuous(untapObject(current, oid), (id, timestamp) => ({
              id,
              kind: 'control',
              layer: '2',
              affects: onlyObject(oid),
              controller,
              duration: 'endOfTurn',
              timestamp,
              sourceOid,
              enabledWhile: null,
            }));
            current = grantAbilityEffect(current, sourceOid, [oid], { keywords: ['haste'] });
          }
          return current;
        }
        case 'teveshPlusOne': {
          const sac = trace.state.battlefield.find(
            (oid) =>
              controllerOf(trace.state, oid) === controller &&
              oid !== sourceOid &&
              (isCreatureObject(trace.state, oid) || hasCardType(trace.state, oid, 'planeswalker')),
          );
          if (sac === undefined) return trace;
          const wasCmd = trace.state.commander?.cards[0] === sac || trace.state.commander?.cards[1] === sac;
          return drawCards(sacrificePermanent(trace, sac, controller), controller, wasCmd ? 3 : 2);
        }
        case 'estridPlus': {
          let current = trace;
          const enchantedHosts = new Set<ObjectId>();
          for (const oid of current.state.battlefield) {
            const host = lookupObject(current.state.objects, oid)?.attachedTo;
            if (host !== undefined && hasSubtype(current.state, oid, 'Aura')) enchantedHosts.add(host);
          }
          for (const oid of current.state.battlefield) {
            if (controllerOf(current.state, oid) === controller && enchantedHosts.has(oid)) {
              current = untapObject(current, oid);
            }
          }
          return current;
        }
        case 'estridUlt': {
          let current = millCards(trace, controller, 7);
          for (const oid of [...playerOf(current.state, controller).graveyard]) {
            const card = lookupObject(current.state.objects, oid)?.card;
            if (card?.kind === 'enchantment') {
              current = moveObject(current, oid, 'battlefield', { controller });
            }
          }
          return current;
        }
        case 'tashaPlus': {
          let current = drawCards(trace, controller, 1);
          const gyCard = cardTargetOf(target);
          if (gyCard !== undefined) current = moveObject(current, gyCard, 'exile');
          return current;
        }
        case 'elminsterPlus':
          return drawCards(trace, controller, 1);
        case 'elminsterMinus': {
          const top = playerOf(trace.state, controller).library[0];
          if (top === undefined) return trace;
          const mv = cardManaValue(lookupObject(trace.state.objects, top)!.card);
          let current = moveObject(trace, top, 'exile');
          for (let i = 0; i < mv; i += 1) current = createToken(current, controller, FAERIE_DRAGON_1_1_TOKEN);
          return current;
        }
        case 'jaredPlus':
          return createToken(trace, controller, KAVU_3_3_ALL_COLORS_TOKEN);
        case 'jaredMinusThree': {
          let current = trace;
          for (const oid of allPermanentTargetsOf(target, targets).slice(0, 2)) {
            const colors = characteristicsOf(current.state, oid).colors.length;
            if (colors > 0) current = placeCounters(current, oid, 'plusOnePlusOne', colors);
          }
          return current;
        }
        case 'jaredMinusSix': {
          const oid = cardTargetOf(target);
          if (oid === undefined) return trace;
          const allFive = (lookupObject(trace.state.objects, oid)?.card.colors.length ?? 0) >= 5;
          let current = moveObject(trace, oid, 'hand');
          if (allFive) {
            current = createToken(
              createToken(drawCards(current, controller, 1), controller, TREASURE_TOKEN),
              controller,
              TREASURE_TOKEN,
            );
          }
          return current;
        }
        case 'willPlus': {
          const oids = allPermanentTargetsOf(target, targets).slice(0, 2);
          const dur: EffectDuration = { untilNextTurnOf: controller };
          return setPtOids(
            grantAbilityEffect(trace, sourceOid, oids, { removeAll: true, duration: dur }),
            sourceOid,
            oids,
            0,
            3,
            dur,
          );
        }
        case 'willMinus': {
          const p = playerTargetOf(target, controller);
          return drawCards(trace, p, 2);
        }
        case 'rowanMinus': {
          const p = playerTargetOf(target, opp);
          let current = trace;
          for (const oid of [...current.state.battlefield]) {
            const obj = lookupObject(current.state.objects, oid);
            if (
              controllerOf(current.state, oid) === p &&
              isCreatureObject(current.state, oid) &&
              obj?.tapped === true
            ) {
              current = dealDamageTo(current, sourceOid, controller, { kind: 'permanent', oid }, 3);
            }
          }
          return current;
        }
        case 'sifaMinus': {
          let current = trace;
          for (const oid of playerOf(current.state, opp).library.slice(0, 2)) {
            current = moveObject(current, oid, 'exile');
          }
          return current;
        }
        case 'quintoriusPlus': {
          const handCard = playerOf(trace.state, controller).hand[0];
          if (handCard === undefined) return trace;
          return millCards(
            drawCards(discardFromHand(trace, controller, [handCard], null), controller, 2),
            controller,
            1,
          );
        }
        case 'quintoriusMinus': {
          const spirits = trace.state.battlefield.filter(
            (oid) => controllerOf(trace.state, oid) === controller && hasSubtype(trace.state, oid, 'Spirit'),
          );
          return grantAbilityEffect(trace, sourceOid, spirits, {
            keywords: ['vigilance'],
            keywordAbilities: [{ kind: 'doubleStrike' }],
          });
        }
        case 'venserPlus': {
          const oid = permanentTargetOf(target);
          return oid !== undefined ? moveObject(trace, oid, 'exile') : trace;
        }
        case 'venserMinus': {
          const oid = permanentTargetOf(target);
          return oid !== undefined ? moveObject(trace, oid, 'hand') : trace;
        }
        case 'jeskaMinusX': {
          const x = safeChosenX(ctx);
          if (x <= 0) return trace;
          let current = trace;
          const list = targets.length > 0 ? targets : target !== null ? [target] : [];
          for (const t of list.slice(0, 3)) {
            if (t.kind === 'permanent' || t.kind === 'player') {
              current = dealDamageTo(current, sourceOid, controller, t, x);
            }
          }
          return current;
        }
        case 'darettiUlt':
        case 'teferiUlt':
        case 'obNixilisUlt':
        case 'saheeliPlusAffinity':
        case 'aminatouUlt':
        case 'sivitriPlus':
        case 'teveshUlt':
        case 'estridMinus':
        case 'tashaMinus':
        case 'elminsterScryTrigger':
        case 'willUlt':
        case 'rowanPlus':
        case 'rowanUlt':
        case 'sifaPlus':
        case 'jeskaZero':
          return trace;
      }
    },
  },

  visionsSpellAction: {
    recheck: 'printedMode',
    apply(effect: EffectOf<'visionsSpellAction'>, ctx) {
      const { trace, controller, sourceOid, target, multiTarget } = ctx;
      const targets = multiTarget ?? [];
      const opp = opponentOf(controller);
      switch (effect.mode) {
        case 'dominance': {
          const oid = permanentTargetOf(target);
          if (oid === undefined) return trace;
          const afterOne = placeCounters(trace, oid, 'plusOnePlusOne', 1);
          const afterObj = lookupObject(afterOne.state.objects, oid);
          const now = afterObj !== undefined ? counterCount(afterObj.counters, 'plusOnePlusOne') : 0;
          return now > 0 ? placeCounters(afterOne, oid, 'plusOnePlusOne', now) : afterOne;
        }
        case 'dread': {
          const p = playerTargetOf(target, opp);
          const pick = playerOf(trace.state, p).graveyard.find(
            (oid) => lookupObject(trace.state.objects, oid)?.card.kind === 'creature',
          );
          return pick !== undefined ? moveObject(trace, pick, 'battlefield', { controller }) : trace;
        }
        case 'ruin': {
          const art = trace.state.battlefield.find(
            (oid) => controllerOf(trace.state, oid) === opp && hasCardType(trace.state, oid, 'artifact'),
          );
          if (art === undefined) return trace;
          return createToken(sacrificePermanent(trace, art, opp), controller, TREASURE_TOKEN);
        }
        case 'duplicity': {
          const oids = allPermanentTargetsOf(target, targets);
          const a = oids[0];
          const b = oids[1];
          if (a === undefined || b === undefined) return trace;
          const ca = controllerOf(trace.state, a);
          const cb = controllerOf(trace.state, b);
          if (ca === cb) return trace;
          const current = addContinuous(trace, (id, timestamp) => ({
            id,
            kind: 'control',
            layer: '2',
            affects: onlyObject(a),
            controller: cb,
            duration: 'permanent',
            timestamp,
            sourceOid,
            enabledWhile: null,
          }));
          return addContinuous(current, (id, timestamp) => ({
            id,
            kind: 'control',
            layer: '2',
            affects: onlyObject(b),
            controller: ca,
            duration: 'permanent',
            timestamp,
            sourceOid,
            enabledWhile: null,
          }));
        }
      }
    },
  },

  flashbackGraveyardBonusAction: {
    recheck: 'printedMode',
    apply(effect: EffectOf<'flashbackGraveyardBonusAction'>, ctx) {
      const { trace, controller, sourceOid, target } = ctx;
      const opp = opponentOf(controller);
      const fromGy = wasCastFromGraveyard(trace.state, sourceOid);
      const fromNonHand = wasCastFromNonHand(trace.state, sourceOid);
      switch (effect.mode) {
        case 'otterballAntics': {
          const before = new Set(trace.state.battlefield);
          let current = createToken(trace, controller, OTTER_1_1_PROWESS_TOKEN);
          if (fromNonHand) {
            const created = current.state.battlefield.find((oid) => !before.has(oid));
            if (created !== undefined) current = placeCounters(current, created, 'plusOnePlusOne', 1);
          }
          return current;
        }
        case 'tidingsOfWar': {
          const n = fromGy ? 3 : 1;
          let army = trace.state.battlefield.find(
            (oid) => controllerOf(trace.state, oid) === controller && hasSubtype(trace.state, oid, 'Army'),
          );
          let current = trace;
          if (army === undefined) {
            const before = new Set(current.state.battlefield);
            current = createToken(current, controller, {
              name: 'Goblin Army',
              power: 0,
              toughness: 0,
              colors: ['B'],
              subtypes: ['Goblin', 'Army'],
              keywords: [],
            });
            army = current.state.battlefield.find((oid) => !before.has(oid));
          }
          return army !== undefined ? placeCounters(current, army, 'plusOnePlusOne', n) : current;
        }
        case 'igniteTheFuture': {
          let current = trace;
          for (const oid of playerOf(current.state, controller).library.slice(0, 3)) {
            current = moveObject(current, oid, 'exile');
          }
          return current;
        }
        case 'ruthlessNegotiation': {
          const p = playerTargetOf(target, opp);
          const cardOid = playerOf(trace.state, p).hand[0];
          let current = cardOid !== undefined ? moveObject(trace, cardOid, 'exile') : trace;
          if (fromGy) current = drawCards(current, controller, 1);
          return current;
        }
        case 'recursiveRecruitment': {
          const before = new Set(trace.state.battlefield);
          let current = createToken(
            createToken(trace, controller, CADET_2_2_TOKEN),
            controller,
            CADET_2_2_TOKEN,
          );
          if (fromGy) {
            const counters = Math.floor(playerOf(current.state, controller).graveyard.length / 3);
            if (counters > 0) {
              for (const oid of current.state.battlefield) {
                if (!before.has(oid)) current = placeCounters(current, oid, 'plusOnePlusOne', counters);
              }
            }
          }
          return current;
        }
        case 'nibelheimAflame': {
          const chosen = permanentTargetOf(target);
          let current = trace;
          if (chosen !== undefined) {
            const pow = Math.max(0, powerOf(current.state, chosen));
            if (pow > 0) {
              for (const oid of [...current.state.battlefield]) {
                if (oid !== chosen && isCreatureObject(current.state, oid)) {
                  current = dealDamageTo(current, chosen, controller, { kind: 'permanent', oid }, pow);
                }
              }
            }
          }
          if (fromGy) {
            const hand = [...playerOf(current.state, controller).hand];
            if (hand.length > 0) current = discardFromHand(current, controller, hand, null);
            current = drawCards(current, controller, 4);
          }
          return current;
        }
        case 'theFinalDays': {
          const count = fromGy
            ? playerOf(trace.state, controller).graveyard.filter(
                (oid) => lookupObject(trace.state.objects, oid)?.card.kind === 'creature',
              ).length
            : 2;
          let current = trace;
          for (let i = 0; i < count; i += 1) {
            current = createTappedToken(current, controller, HORROR_2_2_TOKEN);
          }
          return current;
        }
      }
    },
  },

  flashbackBoardSpellAction: {
    recheck: 'printedMode',
    apply(effect: EffectOf<'flashbackBoardSpellAction'>, ctx) {
      const { trace, controller, sourceOid, target, multiTarget } = ctx;
      const targets = multiTarget ?? [];
      const opp = opponentOf(controller);
      switch (effect.mode) {
        case 'generousRevival': {
          const oid = cardTargetOf(target);
          if (oid === undefined) return trace;
          return placeCounters(
            moveObject(trace, oid, 'battlefield', { controller }),
            oid,
            'plusOnePlusOne',
            1,
          );
        }
        case 'cantStayAway': {
          const oid = cardTargetOf(target);
          if (oid === undefined) return trace;
          const returned = moveObject(trace, oid, 'battlefield', { controller });
          const obj = tryObject(returned.state, oid);
          return obj !== undefined
            ? withState(
                returned,
                putObject(returned.state, { ...obj, exileInsteadOfLeavingBattlefield: true as const }),
              )
            : returned;
        }
        case 'riteOfTheMoth': {
          const oid = cardTargetOf(target);
          if (oid === undefined) return trace;
          return placeCounters(moveObject(trace, oid, 'battlefield', { controller }), oid, 'finality', 1);
        }
        case 'vengefulRegrowth': {
          let current = trace;
          const lands = allCardTargetsOf(target, targets).slice(0, 3);
          for (const oid of lands) {
            current = moveObject(current, oid, 'battlefield', { controller, tapped: true });
          }
          for (let i = 0; i < lands.length; i += 1) {
            current = createToken(current, controller, PLANT_WARRIOR_4_2_TOKEN);
          }
          return current;
        }
        case 'sorceressSchemes': {
          const oid = cardTargetOf(target);
          const returned = oid !== undefined ? moveObject(trace, oid, 'hand') : trace;
          return addManaOfColor(returned, controller, 'R', 1);
        }
        case 'inspirationFromBeyond': {
          const milled = millCards(trace, controller, 3);
          const pick = playerOf(milled.state, controller).graveyard.find((oid) => {
            const k = lookupObject(milled.state.objects, oid)?.card.kind;
            return k === 'instant' || k === 'sorcery';
          });
          return pick !== undefined ? moveObject(milled, pick, 'hand') : milled;
        }
        case 'turnTheEarth': {
          let current = trace;
          const owners = new Set<PlayerId>();
          for (const oid of allCardTargetsOf(target, targets).slice(0, 3)) {
            const obj = lookupObject(current.state.objects, oid);
            if (obj !== undefined) {
              owners.add(obj.owner);
              current = putOnLibrary(current, oid, 'top');
            }
          }
          for (const owner of owners) current = shuffleLibrary(current, owner);
          return gainLife(current, controller, 2, false);
        }
        case 'winterthornBlessing': {
          const oids = allPermanentTargetsOf(target, targets);
          let current = trace;
          if (oids[0] !== undefined) current = placeCounters(current, oids[0], 'plusOnePlusOne', 1);
          if (oids[1] !== undefined) current = skipNextUntap(tapObject(current, oids[1]), oids[1]);
          return current;
        }
        case 'massDiminish': {
          const p = playerTargetOf(target, opp);
          const oids = trace.state.battlefield.filter(
            (oid) => controllerOf(trace.state, oid) === p && isCreatureObject(trace.state, oid),
          );
          return setPtOids(trace, sourceOid, oids, 1, 1, { untilNextTurnOf: controller });
        }
        case 'direStrainRampage': {
          const oid = permanentTargetOf(target);
          if (oid === undefined) return trace;
          const targetCtrl = controllerOf(trace.state, oid);
          const wasLand = hasCardType(trace.state, oid, 'land');
          let current = destroyPermanent(trace, oid, 'destroyEffect');
          const maxSearch = wasLand ? 2 : 1;
          let found = 0;
          for (const libOid of [...playerOf(current.state, targetCtrl).library]) {
            if (found >= maxSearch) break;
            if (!isBasicLandCard(current.state, libOid)) continue;
            current = moveObject(current, libOid, 'battlefield', { controller: targetCtrl, tapped: true });
            found += 1;
          }
          return shuffleLibrary(current, targetCtrl);
        }
        case 'practicedOffense': {
          const p = playerTargetOf(target, controller);
          let current = trace;
          for (const oid of current.state.battlefield) {
            if (controllerOf(current.state, oid) === p && isCreatureObject(current.state, oid)) {
              current = placeCounters(current, oid, 'plusOnePlusOne', 1);
            }
          }
          const creature = permanentTargetOf(target);
          if (creature !== undefined) {
            current = grantAbilityEffect(current, sourceOid, [creature], { keywords: ['lifelink'] });
          }
          return current;
        }
        case 'pathToTheFestival': {
          let current = trace;
          const basic = playerOf(current.state, controller).library.find((oid) =>
            isBasicLandCard(current.state, oid),
          );
          if (basic !== undefined) {
            current = moveObject(current, basic, 'battlefield', { controller, tapped: true });
          }
          return shuffleLibrary(current, controller);
        }
        case 'temporalTribulation': {
          let current = trace;
          for (const oid of allPermanentTargetsOf(target, targets).slice(0, 2)) {
            current = moveObject(current, oid, 'exile');
          }
          return current;
        }
        case 'unnaturalNight': {
          let current = withState(trace, { ...trace.state, dayNight: 'night' });
          const oid = permanentTargetOf(target);
          if (oid !== undefined) {
            current = grantAbilityEffect(pumpOids(current, sourceOid, [oid], 1, 0), sourceOid, [oid], {
              keywords: ['trample'],
            });
          }
          return current;
        }
        case 'welcomeTheDead': {
          let current = drawCards(trace, controller, 2);
          const disc = playerOf(current.state, controller).hand[0];
          if (disc !== undefined) current = discardFromHand(current, controller, [disc], null);
          current = loseLife(current, controller, 2);
          return createTappedToken(current, controller, {
            name: 'Zombie Druid',
            power: 2,
            toughness: 2,
            colors: ['B'],
            subtypes: ['Zombie', 'Druid'],
            keywords: [],
          });
        }
        case 'riteOfHarmony':
          return trace;
        case 'wreckAndRebuildMill': {
          const milled = millCards(trace, controller, 5);
          const land = playerOf(milled.state, controller).graveyard.find(
            (oid) => lookupObject(milled.state.objects, oid)?.card.kind === 'land',
          );
          return land !== undefined
            ? moveObject(milled, land, 'battlefield', { controller, tapped: true })
            : milled;
        }
        case 'wakeToSlaughter': {
          const cards = allCardTargetsOf(target, targets).slice(0, 2);
          let current = trace;
          if (cards[0] !== undefined) current = moveObject(current, cards[0], 'hand');
          if (cards[1] !== undefined) {
            current = moveObject(current, cards[1], 'battlefield', { controller });
            current = grantAbilityEffect(current, sourceOid, [cards[1]], { keywords: ['haste'] });
          }
          return current;
        }
        case 'rottenReunion': {
          const oid = cardTargetOf(target);
          const afterExile = oid !== undefined ? moveObject(trace, oid, 'exile') : trace;
          return createToken(afterExile, controller, DECAYED_ZOMBIE_TOKEN);
        }
        case 'electroduplicate': {
          const oid = permanentTargetOf(target);
          return oid !== undefined ? createCopyOfPermanent(trace, controller, oid, { haste: true }) : trace;
        }
        case 'croakingCounterpart': {
          const oid = permanentTargetOf(target);
          return oid !== undefined
            ? createCopyOfPermanent(trace, controller, oid, {
                power: 1,
                toughness: 1,
                colors: ['G'],
                subtypes: ['Frog'],
              })
            : trace;
        }
        case 'parallelEvolution': {
          const tokens = trace.state.battlefield.filter(
            (oid) =>
              isCreatureObject(trace.state, oid) && lookupObject(trace.state.objects, oid)?.token === true,
          );
          let current = trace;
          for (const oid of tokens) {
            current = createCopyOfPermanent(current, controllerOf(current.state, oid), oid);
          }
          return current;
        }
        case 'corpseCobble': {
          const x = safeChosenX(ctx);
          return createToken(trace, controller, {
            name: 'Zombie',
            power: x,
            toughness: x,
            colors: ['U', 'B'],
            subtypes: ['Zombie'],
            keywords: ['menace'],
          });
        }
        case 'firecatBlitz': {
          let current = trace;
          const x = safeChosenX(ctx);
          for (let i = 0; i < x; i += 1) current = createToken(current, controller, ELEMENTAL_CAT_1_1_TOKEN);
          return current;
        }
        case 'ghoulcallersHarvest': {
          const gyCreatures = playerOf(trace.state, controller).graveyard.filter(
            (oid) => lookupObject(trace.state.objects, oid)?.card.kind === 'creature',
          ).length;
          const count = Math.ceil(gyCreatures / 2);
          let current = trace;
          for (let i = 0; i < count; i += 1) current = createToken(current, controller, DECAYED_ZOMBIE_TOKEN);
          return current;
        }
        case 'wurmquake': {
          const x = Math.max(1, manaSpentForSpell(trace.state, sourceOid, safeChosenX(ctx)));
          const spec: TokenSpec = {
            name: 'Phyrexian Wurm',
            power: x,
            toughness: x,
            colors: ['G'],
            subtypes: ['Phyrexian', 'Wurm'],
            keywords: ['trample'],
            keywordAbilities: [{ kind: 'toxic', count: 1 }],
          };
          let current = createToken(trace, controller, spec);
          if ((playerOf(current.state, opp).poison ?? 0) >= 3) {
            current = createToken(current, controller, spec);
          }
          return current;
        }
        case 'seizeTheStorm': {
          const gySpells = playerOf(trace.state, controller).graveyard.filter((oid) => {
            const k = lookupObject(trace.state.objects, oid)?.card.kind;
            return k === 'instant' || k === 'sorcery';
          }).length;
          const exiledFlashback = trace.state.exile.filter((oid) => {
            const obj = lookupObject(trace.state.objects, oid);
            return (
              obj?.owner === controller &&
              (obj.card.kind === 'instant' || obj.card.kind === 'sorcery') &&
              obj.card.flashback !== undefined
            );
          }).length;
          const pt = gySpells + exiledFlashback;
          return createToken(trace, controller, {
            name: 'Elemental',
            power: pt,
            toughness: pt,
            colors: ['R'],
            subtypes: ['Elemental'],
            keywords: ['trample'],
          });
        }
        case 'flashPhotography': {
          const oid = permanentTargetOf(target);
          return oid !== undefined ? createCopyOfPermanent(trace, controller, oid) : trace;
        }
        case 'wakeTheDragon':
          return createToken(trace, controller, DRAGON_6_6_BR_TOKEN);
      }
    },
  },

  flashbackLibraryAndCombatAction: {
    recheck: 'printedMode',
    apply(effect: EffectOf<'flashbackLibraryAndCombatAction'>, ctx) {
      const { trace, controller, sourceOid, target, multiTarget } = ctx;
      const targets = multiTarget ?? [];
      const opp = opponentOf(controller);
      switch (effect.mode) {
        case 'memoryDeluge': {
          const x = Math.max(0, manaSpentForSpell(trace.state, sourceOid, safeChosenX(ctx)));
          const top = playerOf(trace.state, controller).library.slice(0, x);
          let current = trace;
          for (const [idx, oid] of top.entries()) {
            current = idx < 2 ? moveObject(current, oid, 'hand') : putOnLibrary(current, oid, 'bottom');
          }
          return current;
        }
        case 'tappingAtTheWindow': {
          const top = playerOf(trace.state, controller).library.slice(0, 3);
          const pick = top.find((oid) => lookupObject(trace.state.objects, oid)?.card.kind === 'creature');
          let current = trace;
          for (const oid of top) {
            current = oid === pick ? moveObject(current, oid, 'hand') : moveObject(current, oid, 'graveyard');
          }
          return current;
        }
        case 'siphonInsight': {
          const p = playerTargetOf(target, opp);
          const top = playerOf(trace.state, p).library.slice(0, 2);
          let current = trace;
          if (top[0] !== undefined) current = moveObject(current, top[0], 'exile');
          if (top[1] !== undefined) current = putOnLibrary(current, top[1], 'bottom');
          return current;
        }
        case 'calibratedBlast': {
          const lib = [...playerOf(trace.state, controller).library];
          let current = trace;
          let mv = 0;
          for (const oid of lib) {
            const card = lookupObject(current.state.objects, oid)?.card;
            current = putOnLibrary(current, oid, 'bottom');
            if (card !== undefined && card.kind !== 'land') {
              mv = cardManaValue(card);
              break;
            }
          }
          if (mv > 0) {
            const recipient =
              target?.kind === 'permanent' || target?.kind === 'player'
                ? target
                : ({ kind: 'player', player: opp } as const);
            current = dealDamageTo(current, sourceOid, controller, recipient, mv);
          }
          return current;
        }
        case 'lidlessGaze': {
          let current = trace;
          for (const p of [0, 1] as const) {
            const top = playerOf(current.state, p).library[0];
            if (top !== undefined) current = moveObject(current, top, 'exile');
          }
          return current;
        }
        case 'solsticeRevelations': {
          const lib = [...playerOf(trace.state, controller).library];
          let current = trace;
          for (const oid of lib) {
            const card = lookupObject(current.state.objects, oid)?.card;
            if (card !== undefined && card.kind !== 'land') {
              current = moveObject(current, oid, 'hand');
              break;
            }
            current = moveObject(current, oid, 'exile');
          }
          return current;
        }
        case 'randomEncounter': {
          let current = shuffleLibrary(trace, controller);
          const top = playerOf(current.state, controller).library.slice(0, 4);
          current = millCards(current, controller, 4);
          for (const oid of top) {
            if (
              playerOf(current.state, controller).graveyard.includes(oid) &&
              lookupObject(current.state.objects, oid)?.card.kind === 'creature'
            ) {
              current = moveObject(current, oid, 'battlefield', { controller });
              current = grantAbilityEffect(current, sourceOid, [oid], { keywords: ['haste'] });
            }
          }
          return current;
        }
        case 'flashOfInsight': {
          const x = safeChosenX(ctx);
          const top = playerOf(trace.state, controller).library.slice(0, x);
          let current = trace;
          for (const [idx, oid] of top.entries()) {
            current = idx === 0 ? moveObject(current, oid, 'hand') : putOnLibrary(current, oid, 'bottom');
          }
          return current;
        }
        case 'seizeTheDay': {
          const oid = permanentTargetOf(target);
          return oid !== undefined ? untapObject(trace, oid) : trace;
        }
        case 'spiritFlare': {
          const oids = allPermanentTargetsOf(target, targets);
          const mine = oids[0];
          const theirs = oids[1];
          if (mine === undefined) return trace;
          const tapped = tapObject(trace, mine);
          if (theirs === undefined) return tapped;
          const pow = Math.max(0, powerOf(tapped.state, mine));
          return dealDamageTo(tapped, mine, controller, { kind: 'permanent', oid: theirs }, pow);
        }
        case 'moltenNote': {
          const oid = permanentTargetOf(target);
          const dmg = manaSpentForSpell(trace.state, sourceOid, safeChosenX(ctx));
          let current =
            oid !== undefined && dmg > 0
              ? dealDamageTo(trace, sourceOid, controller, { kind: 'permanent', oid }, dmg)
              : trace;
          for (const myOid of current.state.battlefield) {
            if (controllerOf(current.state, myOid) === controller && isCreatureObject(current.state, myOid)) {
              current = untapObject(current, myOid);
            }
          }
          return current;
        }
        case 'kaleidoscorch': {
          const colors = lookupObject(trace.state.objects, sourceOid)?.manaColorsSpent?.length ?? 1;
          const recipient =
            target?.kind === 'permanent' || target?.kind === 'player'
              ? target
              : ({ kind: 'player', player: opp } as const);
          return dealDamageTo(trace, sourceOid, controller, recipient, colors);
        }
        case 'lightningSurge': {
          const threshold = playerOf(trace.state, controller).graveyard.length >= 7;
          const recipient =
            target?.kind === 'permanent' || target?.kind === 'player'
              ? target
              : ({ kind: 'player', player: opp } as const);
          return dealDamageTo(trace, sourceOid, controller, recipient, threshold ? 6 : 4);
        }
        case 'isengardUnleashed':
        case 'prismaticStrands':
          return trace;
        case 'snort': {
          const hand = [...playerOf(trace.state, controller).hand];
          const discarded = hand.length > 0 ? discardFromHand(trace, controller, hand, null) : trace;
          return drawCards(discarded, controller, 5);
        }
        case 'conflagrate': {
          const x = safeChosenX(ctx);
          const recipient =
            target?.kind === 'permanent' || target?.kind === 'player'
              ? target
              : ({ kind: 'player', player: opp } as const);
          return dealDamageTo(trace, sourceOid, controller, recipient, x);
        }
        case 'lightUpTheNight': {
          const x = safeChosenX(ctx);
          const isCreatureOrPw =
            target?.kind === 'permanent' &&
            (isCreatureObject(trace.state, target.oid) ||
              hasCardType(trace.state, target.oid, 'planeswalker'));
          const dmg = isCreatureOrPw ? x + 1 : x;
          const recipient =
            target?.kind === 'permanent' || target?.kind === 'player'
              ? target
              : ({ kind: 'player', player: opp } as const);
          return dealDamageTo(trace, sourceOid, controller, recipient, dmg);
        }
        case 'summonsOfSaruman': {
          const x = safeChosenX(ctx);
          let current = trace;
          if (x > 0) {
            let army = current.state.battlefield.find(
              (oid: ObjectId) =>
                controllerOf(current.state, oid) === controller && hasSubtype(current.state, oid, 'Army'),
            );
            if (army === undefined) {
              const before = new Set(current.state.battlefield);
              current = createToken(current, controller, {
                name: 'Orc Army',
                power: 0,
                toughness: 0,
                colors: ['B'],
                subtypes: ['Orc', 'Army'],
                keywords: [],
              });
              army = current.state.battlefield.find((oid: ObjectId) => !before.has(oid));
            }
            if (army !== undefined) current = placeCounters(current, army, 'plusOnePlusOne', x);
            current = millCards(current, controller, x);
          }
          return current;
        }
        case 'recoup': {
          const oid = cardTargetOf(target);
          if (oid === undefined) return trace;
          const obj = tryObject(trace.state, oid);
          if (obj === undefined || obj.card.kind !== 'sorcery') return trace;
          return withState(
            trace,
            putObject(trace.state, {
              ...obj,
              flashbackGrant: { turn: trace.state.turn.number, cost: obj.card.manaCost },
            }),
          );
        }
        case 'engulfingFlames': {
          const oid = permanentTargetOf(target);
          return oid !== undefined
            ? dealDamageTo(trace, sourceOid, controller, { kind: 'permanent', oid }, 1)
            : trace;
        }
        case 'pursueThePast': {
          let current = gainLife(trace, controller, 2, false);
          const handCard = playerOf(current.state, controller).hand[0];
          if (handCard !== undefined) {
            current = drawCards(discardFromHand(current, controller, [handCard], null), controller, 2);
          }
          return current;
        }
      }
    },
  },
};

export function checkBasicLandTypesCount(state: GameState, controller: PlayerId): number {
  const seen = new Set<string>();
  for (const oid of state.battlefield) {
    if (controllerOf(state, oid) !== controller || !hasCardType(state, oid, 'land')) continue;
    for (const sub of copiableCardOf(lookupObject(state.objects, oid)!).subtypes) {
      if ((BASIC_LAND_TYPES as readonly string[]).includes(sub)) seen.add(sub);
    }
  }
  return seen.size;
}
