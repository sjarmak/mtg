import { mana, parseCard, ZERO_MANA_COST, type ArtifactCard, type CreatureCard } from '@mtg/dsl';
import {
  attachmentOf,
  legalActions,
  lookupObject,
  pendingDecision,
  powerOf,
  scenario,
  simpleAgent,
  toughnessOf,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { creature, PLAINS } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const SET = { code: 'TST', collectorNumber: 1 };

function makeStoneforge(opts?: {
  readonly returnSelfToHandIfDo?: true;
  readonly sacrificeNextEndStep?: true;
  readonly mvEqualsX?: true;
  readonly creatureFilter?: true;
}): CreatureCard {
  return parseCard({
    kind: 'creature',
    id: `tst-sfm-${String(Boolean(opts?.returnSelfToHandIfDo))}-${String(Boolean(opts?.sacrificeNextEndStep))}`,
    name: 'Stoneforge Mystic',
    rarity: 'rare',
    set: SET,
    manaCost: mana({ generic: 1, W: 1 }),
    colors: ['W'],
    subtypes: ['Kor', 'Artificer'],
    power: 1,
    toughness: 2,
    abilities: [
      {
        kind: 'activated',
        cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
        effects: [
          {
            kind: 'activatedCardZoneAction',
            mode: 'putCardFromHandOntoBattlefield',
            cardFilter:
              opts?.creatureFilter === true ? { cardTypes: ['creature'] } : { subtypes: ['Equipment'] },
            ...(opts?.returnSelfToHandIfDo === true ? { returnSelfToHandIfDo: true } : {}),
            ...(opts?.sacrificeNextEndStep === true ? { sacrificeNextEndStep: true } : {}),
            ...(opts?.mvEqualsX === true ? { mvEqualsX: true } : {}),
          },
        ],
      },
    ],
  }) as CreatureCard;
}

function makeBatterskull(): ArtifactCard {
  return parseCard({
    kind: 'artifact',
    id: 'tst-batterskull',
    name: 'Batterskull',
    rarity: 'mythic',
    set: SET,
    manaCost: mana({ generic: 5 }),
    colors: [],
    subtypes: ['Equipment'],
    keywordAbilities: [{ kind: 'livingWeapon' }],
    abilities: [
      {
        kind: 'activated',
        cost: { mana: mana({ generic: 5 }), tapSelf: false, sacrificeSelf: false },
        effects: [],
        attach: {
          modifications: [
            { kind: 'statBonus', power: 4, toughness: 4 },
            { kind: 'grantKeyword', keyword: 'vigilance' },
            { kind: 'grantKeyword', keyword: 'lifelink' },
          ],
        },
      },
    ],
  }) as ArtifactCard;
}

function makeSwordOfWarAndPeace(): ArtifactCard {
  return parseCard({
    kind: 'artifact',
    id: 'tst-sword-wap',
    name: 'Sword of War and Peace',
    rarity: 'mythic',
    set: SET,
    manaCost: mana({ generic: 3 }),
    colors: [],
    subtypes: ['Equipment'],
    abilities: [
      {
        kind: 'activated',
        cost: { mana: mana({ generic: 2 }), tapSelf: false, sacrificeSelf: false },
        effects: [],
        attach: {
          modifications: [
            { kind: 'statBonus', power: 2, toughness: 2 },
            {
              kind: 'grantKeywordAbilities',
              grants: [
                { kind: 'protection', quality: { kind: 'color', color: 'W' } },
                { kind: 'protection', quality: { kind: 'color', color: 'R' } },
              ],
            },
          ],
        },
      },
    ],
  }) as ArtifactCard;
}

function activateAndResolveToChoice(res: ReduceResult): ReduceResult {
  const sfmOid = oidOf(res.state, 'Stoneforge Mystic');
  const act = legalActions(res.state).find(
    (a) => a.type === 'activateAbility' && a.oid === sfmOid && a.abilityIndex === 0,
  );
  expect(act).toBeDefined();
  let cur = apply(res, act!);
  for (let i = 0; i < 10 && cur.state.stack.length > 0; i += 1) {
    const pass = legalActions(cur.state).find((a) => a.type === 'passPriority');
    if (pass === undefined) break;
    cur = apply(cur, pass);
  }
  return cur;
}

function passStackToEmpty(res: ReduceResult): ReduceResult {
  let cur = res;
  for (let i = 0; i < 20 && cur.state.stack.length > 0; i += 1) {
    const pass = legalActions(cur.state).find((a) => a.type === 'passPriority');
    if (pass === undefined) break;
    cur = apply(cur, pass);
  }
  return cur;
}

describe('activatedCardZoneAction putCardFromHandOntoBattlefield interactive choice', () => {
  it('pauses with Equipment options in hand plus decline, and puts Sword of War and Peace when chosen', () => {
    const stoneforge = makeStoneforge();
    const batterskull = makeBatterskull();
    const sword = makeSwordOfWarAndPeace();
    const bear = creature('Alpine Grizzly', 4, 2);

    const start = scenario({
      seed: 'sfm-choice-sword',
      active: 0,
      step: 'precombatMain',
      battlefield: [{ card: stoneforge, controller: 0 }],
      hands: [[batterskull, sword, bear, PLAINS], []],
    });

    const paused = activateAndResolveToChoice(start);
    const decision = pendingDecision(paused.state);
    expect(decision?.kind).toBe('resolutionChoice');
    if (decision?.kind !== 'resolutionChoice') return;

    const batterskullOid = handOidOf(paused.state, 0, 'Batterskull');
    const swordOid = handOidOf(paused.state, 0, 'Sword of War and Peace');
    expect(decision.prompt).toBe(
      'Choose an Equipment card from your hand to put onto the battlefield, or decline',
    );
    expect(decision.options).toEqual([
      { type: 'answerResolutionChoice', player: 0, option: `put:${batterskullOid}` },
      { type: 'answerResolutionChoice', player: 0, option: `put:${swordOid}` },
      { type: 'answerResolutionChoice', player: 0, option: 'decline' },
    ]);

    const afterChoice = apply(paused, {
      type: 'answerResolutionChoice',
      player: 0,
      option: `put:${swordOid}`,
    });
    expect(lookupObject(afterChoice.state.objects, swordOid)?.zone).toBe('battlefield');
    expect(lookupObject(afterChoice.state.objects, batterskullOid)?.zone).toBe('hand');
    expect(afterChoice.state.turn.awaiting).toBeNull();
  });

  it('puts Batterskull onto the battlefield when chosen and triggers Living Weapon', () => {
    const stoneforge = makeStoneforge();
    const batterskull = makeBatterskull();
    const sword = makeSwordOfWarAndPeace();

    const start = scenario({
      seed: 'sfm-choice-batterskull',
      active: 0,
      step: 'precombatMain',
      battlefield: [{ card: stoneforge, controller: 0 }],
      hands: [[sword, batterskull], []],
    });

    const paused = activateAndResolveToChoice(start);
    const batterskullOid = handOidOf(paused.state, 0, 'Batterskull');
    const swordOid = handOidOf(paused.state, 0, 'Sword of War and Peace');

    const afterChoice = apply(paused, {
      type: 'answerResolutionChoice',
      player: 0,
      option: `put:${batterskullOid}`,
    });
    expect(lookupObject(afterChoice.state.objects, batterskullOid)?.zone).toBe('battlefield');
    expect(lookupObject(afterChoice.state.objects, swordOid)?.zone).toBe('hand');
    // Living Weapon trigger should be on the stack and resolve into a 0/0 Germ attached to Batterskull.
    expect(afterChoice.state.stack.length).toBe(1);

    const afterLivingWeapon = passStackToEmpty(afterChoice);
    const germOid = afterLivingWeapon.state.battlefield.find(
      (oid) => lookupObject(afterLivingWeapon.state.objects, oid)?.card.name === 'Phyrexian Germ',
    );
    expect(germOid).toBeDefined();
    expect(attachmentOf(afterLivingWeapon.state, batterskullOid)).toBe(germOid);
    expect(powerOf(afterLivingWeapon.state, germOid!)).toBe(4);
    expect(toughnessOf(afterLivingWeapon.state, germOid!)).toBe(4);
  });

  it('allows declining even when Equipment cards are in hand and does not bounce self on decline', () => {
    const stoneforge = makeStoneforge({ returnSelfToHandIfDo: true });
    const batterskull = makeBatterskull();

    const start = scenario({
      seed: 'sfm-decline',
      active: 0,
      step: 'precombatMain',
      battlefield: [{ card: stoneforge, controller: 0 }],
      hands: [[batterskull], []],
    });

    const sfmOid = oidOf(start.state, 'Stoneforge Mystic');
    const batterskullOid = handOidOf(start.state, 0, 'Batterskull');

    const paused = activateAndResolveToChoice(start);
    const afterDecline = apply(paused, {
      type: 'answerResolutionChoice',
      player: 0,
      option: 'decline',
    });
    expect(lookupObject(afterDecline.state.objects, batterskullOid)?.zone).toBe('hand');
    expect(lookupObject(afterDecline.state.objects, sfmOid)?.zone).toBe('battlefield');
  });

  it('bounces source when returnSelfToHandIfDo is set and a card is put onto the battlefield', () => {
    const stoneforge = makeStoneforge({ returnSelfToHandIfDo: true, creatureFilter: true });
    const bear = creature('Alpine Grizzly', 4, 2);

    const start = scenario({
      seed: 'sfm-bounce-self',
      active: 0,
      step: 'precombatMain',
      battlefield: [{ card: stoneforge, controller: 0 }],
      hands: [[bear], []],
    });

    const sfmOid = oidOf(start.state, 'Stoneforge Mystic');
    const bearOid = handOidOf(start.state, 0, 'Alpine Grizzly');
    const paused = activateAndResolveToChoice(start);
    const afterPut = apply(paused, {
      type: 'answerResolutionChoice',
      player: 0,
      option: `put:${bearOid}`,
    });
    expect(lookupObject(afterPut.state.objects, bearOid)?.zone).toBe('battlefield');
    expect(lookupObject(afterPut.state.objects, sfmOid)?.zone).toBe('hand');
  });

  it('simpleAgent picks the highest-value matching card (Batterskull over Sword of War and Peace)', () => {
    const stoneforge = makeStoneforge();
    const sword = makeSwordOfWarAndPeace();
    const batterskull = makeBatterskull();

    const start = scenario({
      seed: 'sfm-simple-agent',
      active: 0,
      step: 'precombatMain',
      battlefield: [{ card: stoneforge, controller: 0 }],
      // Put Sword first so enumeration order alone would have picked Sword.
      hands: [[sword, batterskull], []],
    });

    const paused = activateAndResolveToChoice(start);
    const state = paused.state as GameState;
    const decision = pendingDecision(state)!;
    const action = simpleAgent('p0').decide({
      state: state as never,
      player: 0,
      decision,
    });
    const batterskullOid = handOidOf(state, 0, 'Batterskull');
    expect(action).toEqual({
      type: 'answerResolutionChoice',
      player: 0,
      option: `put:${batterskullOid}`,
    });
  });
});
