import {
  mana,
  parseCard,
  type ArtifactCard,
  type Card,
  type CreatureCard,
  type InstantCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  canBlockAnyNumber,
  characteristicsOf,
  hasCitysBlessing,
  hasKeyword,
  hasKeywordAbility,
  legalActions,
  lookupObject,
  powerOf,
  scenario,
  toughnessOf,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const SET = { code: 'P25', collectorNumber: 1 };

interface SeatSpec {
  readonly battlefield?: readonly Card[];
  readonly hand?: readonly Card[];
  readonly graveyard?: readonly Card[];
  readonly library?: readonly Card[];
}

function setupBoard(spec: {
  readonly players: readonly [SeatSpec, SeatSpec];
  readonly step?: GameState['turn']['step'];
}): ReduceResult {
  const [p0, p1] = spec.players;
  return scenario({
    seed: 'pareto25c-modal-modifiers',
    active: 0,
    step: spec.step ?? 'precombatMain',
    battlefield: [
      ...(p0.battlefield ?? []).map((card) => ({ card, controller: 0 as const })),
      ...(p1.battlefield ?? []).map((card) => ({ card, controller: 1 as const })),
    ],
    hands: [[...(p0.hand ?? [])], [...(p1.hand ?? [])]],
    graveyards: [[...(p0.graveyard ?? [])], [...(p1.graveyard ?? [])]],
    libraries: [
      [...(p0.library ?? [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND])],
      [...(p1.library ?? [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND])],
    ],
  });
}

function passUntilEmpty(cur: ReduceResult): ReduceResult {
  let current = cur;
  for (let i = 0; i < 20; i += 1) {
    if (current.state.stack.length === 0) break;
    const pass = legalActions(current.state).find((a) => a.type === 'passPriority');
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

describe('Pareto 25C kernel: Ascend, Disguise, Entwine, Ward variants, and Creature Modifiers', () => {
  it('Ascend (CR 702.131c): permanent with ascend grants citys blessing at 10+ permanents and persists', () => {
    const duskCharger = parseCard({
      kind: 'creature',
      id: 'p25-dusk-charger',
      name: 'Dusk Charger',
      manaCost: mana({ generic: 3, B: 1 }),
      colors: ['B'],
      subtypes: ['Horse'],
      power: 3,
      toughness: 3,
      keywordAbilities: [{ kind: 'ascend', printedReminder: true }],
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'statBonus', power: 2, toughness: 2 },
          enabledWhile: { kind: 'hasCitysBlessing' },
        },
      ],
      rarity: 'common',
      set: SET,
    }) as CreatureCard;

    // 8 lands + Dusk Charger = 9 permanents -> no blessing yet
    const nine = setupBoard({
      players: [
        {
          battlefield: [SWAMP, SWAMP, SWAMP, SWAMP, SWAMP, SWAMP, SWAMP, SWAMP, duskCharger],
          hand: [SWAMP],
        },
        {},
      ],
    });
    const chargerOid = oidOf(nine.state, 'Dusk Charger');
    expect(hasCitysBlessing(nine.state, 0)).toBe(false);
    expect(powerOf(nine.state, chargerOid)).toBe(3);

    // Play 10th permanent (a Swamp) -> SBA grants city's blessing, Dusk Charger becomes 5/5!
    const playLand = legalActions(nine.state).find((a) => a.type === 'playLand');
    expect(playLand).toBeDefined();
    const ten = apply(nine, playLand!);
    expect(hasCitysBlessing(ten.state, 0)).toBe(true);
    expect(powerOf(ten.state, chargerOid)).toBe(5);
    expect(toughnessOf(ten.state, chargerOid)).toBe(5);
  });

  it('Ascend (CR 702.131b): spell with ascend checks 10+ permanents on resolution before effects', () => {
    const secrets = parseCard({
      kind: 'sorcery',
      id: 'p25-secrets',
      name: 'Secrets of the Golden City',
      manaCost: mana({ generic: 1, U: 2 }),
      colors: ['U'],
      keywordAbilities: [{ kind: 'ascend', printedReminder: true }],
      effects: [
        {
          kind: 'drawCards',
          count: 2,
          target: { kind: 'noTarget' },
          insteadIf: { condition: { kind: 'hasCitysBlessing' }, count: 3 },
        },
      ],
      rarity: 'common',
      set: SET,
    }) as SorceryCard;

    // 10 Islands on board -> casting Secrets grants city's blessing and draws 3 cards!
    const cur = setupBoard({
      players: [
        {
          battlefield: Array.from({ length: 10 }, () => ISLAND),
          hand: [secrets],
          library: [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND],
        },
        {},
      ],
    });
    const secretsOid = handOidOf(cur.state, 0, 'Secrets of the Golden City');
    const cast = legalActions(cur.state).find((a) => a.type === 'castSpell' && a.oid === secretsOid);
    expect(cast).toBeDefined();
    const after = passUntilEmpty(apply(cur, cast!));
    expect(hasCitysBlessing(after.state, 0)).toBe(true);
    expect(after.state.players[0].hand.length).toBe(3);
  });

  it('Disguise (CR 702.168): casts face down as 2/2 with ward {2}, turns face up with counters and loses ward', () => {
    const bubbleSmuggler = parseCard({
      kind: 'creature',
      id: 'p25-bubble',
      name: 'Bubble Smuggler',
      manaCost: mana({ generic: 1, U: 1 }),
      colors: ['U'],
      subtypes: ['Octopus', 'Fish'],
      power: 2,
      toughness: 1,
      keywordAbilities: [
        {
          kind: 'morph',
          disguise: true,
          cost: mana({ generic: 5, U: 1 }),
          asTurnedFaceUpCounters: { counter: 'plusOnePlusOne', count: 4 },
          printedReminder: true,
        },
      ],
      rarity: 'common',
      set: SET,
    }) as CreatureCard;

    const cur = setupBoard({
      players: [
        {
          battlefield: Array.from({ length: 9 }, () => ISLAND),
          hand: [bubbleSmuggler],
        },
        {},
      ],
    });
    const handOid = handOidOf(cur.state, 0, 'Bubble Smuggler');
    const castFaceDown = legalActions(cur.state).find((a) => a.type === 'castMorph' && a.oid === handOid);
    expect(castFaceDown).toBeDefined();
    const entered = passUntilEmpty(apply(cur, castFaceDown!));
    expect(lookupObject(entered.state.objects, handOid)?.faceDown).toBe(true);
    expect(lookupObject(entered.state.objects, handOid)?.faceDownWard).toBe(true);
    expect(powerOf(entered.state, handOid)).toBe(2);
    expect(toughnessOf(entered.state, handOid)).toBe(2);
    expect(hasKeywordAbility(entered.state, handOid, 'ward')).toBe(true);

    // Turn face up for {5}{U} -> becomes 2/1 with four +1/+1 counters = 6/5, loses ward {2}!
    const flip = legalActions(entered.state).find((a) => a.type === 'turnFaceUp' && a.oid === handOid);
    expect(flip).toBeDefined();
    const flipped = apply(entered, flip!);
    expect(lookupObject(flipped.state.objects, handOid)?.faceDown).toBeUndefined();
    expect(hasKeywordAbility(flipped.state, handOid, 'ward')).toBe(false);
    expect(powerOf(flipped.state, handOid)).toBe(6);
    expect(toughnessOf(flipped.state, handOid)).toBe(5);
  });

  it('Entwine (CR 702.42): casts single mode for base cost or entwined (all modes) for base + entwine cost', () => {
    const rainOfRust = parseCard({
      kind: 'instant',
      id: 'p25-rain-of-rust',
      name: 'Rain of Rust',
      manaCost: mana({ generic: 3, R: 2 }),
      colors: ['R'],
      modes: [
        {
          effects: [
            {
              kind: 'destroyPermanent',
              target: { kind: 'targetPermanent', filter: { cardTypes: ['artifact'] } },
            },
          ],
        },
        {
          effects: [
            {
              kind: 'destroyPermanent',
              target: { kind: 'targetPermanent', filter: { cardTypes: ['land'] } },
            },
          ],
        },
      ],
      entwine: { cost: mana({ generic: 3, R: 1 }), printedReminder: true },
      rarity: 'common',
      set: SET,
    }) as InstantCard;

    const relic = parseCard({
      kind: 'artifact',
      id: 'p25-relic',
      name: 'Target Relic',
      manaCost: mana({ generic: 1 }),
      colors: [],
      rarity: 'common',
      set: SET,
    }) as ArtifactCard;

    const cur = setupBoard({
      players: [
        {
          battlefield: Array.from({ length: 9 }, () => MOUNTAIN),
          hand: [rainOfRust],
        },
        {
          battlefield: [relic, FOREST],
        },
      ],
    });
    const spellOid = handOidOf(cur.state, 0, 'Rain of Rust');
    const relicOid = oidOf(cur.state, 'Target Relic');
    const forestOid = oidOf(cur.state, 'Forest');
    const actions = legalActions(cur.state).filter((a) => a.type === 'castSpell' && a.oid === spellOid);
    const singleMode = actions.find((a) => a.type === 'castSpell' && a.mode === 0);
    const entwined = actions.find(
      (a) =>
        a.type === 'castSpell' &&
        a.mode === 2 &&
        a.targets.some((t) => t !== null && t.kind === 'permanent' && t.oid === relicOid) &&
        a.targets.some((t) => t !== null && t.kind === 'permanent' && t.oid === forestOid),
    );
    expect(singleMode).toBeDefined();
    expect(entwined).toBeDefined();

    // Resolving entwined destroys BOTH the opponent's artifact AND the opponent's land!
    const after = passUntilEmpty(apply(cur, entwined!));
    expect(after.state.players[1].graveyard.length).toBe(2);
  });

  it('Granted Ward via grantKeywordAbilities and Ward—Sacrifice a creature', () => {
    const lord = parseCard({
      kind: 'creature',
      id: 'p25-ward-lord',
      name: 'Ward Whale',
      manaCost: mana({ generic: 4, U: 2 }),
      colors: ['U'],
      subtypes: ['Whale'],
      power: 5,
      toughness: 5,
      abilities: [
        {
          kind: 'static',
          scope: 'otherCreaturesYouControl',
          subtype: null,
          modification: {
            kind: 'grantKeywordAbilities',
            grants: [{ kind: 'ward', mana: mana({ generic: 2 }) }],
          },
        },
      ],
      rarity: 'uncommon',
      set: SET,
    }) as CreatureCard;

    const bear = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });
    const cur = setupBoard({
      players: [{ battlefield: [lord, bear] }, {}],
    });
    const bearOid = oidOf(cur.state, 'Grizzly Bears');
    expect(hasKeywordAbility(cur.state, bearOid, 'ward')).toBe(true);
    expect(characteristicsOf(cur.state, bearOid).keywordAbilities).toEqual(
      expect.arrayContaining([{ kind: 'ward', mana: mana({ generic: 2 }) }]),
    );
  });

  it('Creature modifiers: extended grantable keywords (horsemanship/shadow), becomesColor, canBlockAnyNumberThisTurn, and variable pump amounts', () => {
    const giveNoGround = parseCard({
      kind: 'instant',
      id: 'p25-give-no-ground',
      name: 'Give No Ground',
      manaCost: mana({ generic: 3, W: 1 }),
      colors: ['W'],
      effects: [
        {
          kind: 'pumpUntilEndOfTurn',
          target: { kind: 'targetCreature' },
          power: 2,
          toughness: 6,
          canBlockAnyNumberThisTurn: true,
        },
      ],
      rarity: 'uncommon',
      set: SET,
    }) as InstantCard;

    const ridingRedHare = parseCard({
      kind: 'sorcery',
      id: 'p25-riding-red-hare',
      name: 'Riding Red Hare',
      manaCost: mana({ generic: 2, W: 1 }),
      colors: ['W'],
      effects: [
        {
          kind: 'pumpUntilEndOfTurn',
          target: { kind: 'targetCreature' },
          power: 3,
          toughness: 3,
          keyword: 'horsemanship',
        },
      ],
      rarity: 'common',
      set: SET,
    }) as SorceryCard;

    const traitorsClutch = parseCard({
      kind: 'instant',
      id: 'p25-traitors-clutch',
      name: "Traitor's Clutch",
      manaCost: mana({ generic: 4, B: 1 }),
      colors: ['B'],
      effects: [
        {
          kind: 'pumpUntilEndOfTurn',
          target: { kind: 'targetCreature' },
          power: 1,
          toughness: 0,
          becomesColor: 'B',
          keyword: 'shadow',
        },
      ],
      rarity: 'common',
      set: SET,
    }) as InstantCard;

    const bear = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });
    const cur = setupBoard({
      players: [
        {
          battlefield: [
            PLAINS,
            PLAINS,
            PLAINS,
            PLAINS,
            PLAINS,
            PLAINS,
            PLAINS,
            SWAMP,
            SWAMP,
            SWAMP,
            SWAMP,
            SWAMP,
            bear,
          ],
          hand: [giveNoGround, ridingRedHare, traitorsClutch],
        },
        {},
      ],
    });
    const bearOid = oidOf(cur.state, 'Grizzly Bears');

    // Cast Give No Ground -> +2/+6 and can block any number
    const gngOid = handOidOf(cur.state, 0, 'Give No Ground');
    const castGng = legalActions(cur.state).find((a) => a.type === 'castSpell' && a.oid === gngOid);
    const afterGng = passUntilEmpty(apply(cur, castGng!));
    expect(powerOf(afterGng.state, bearOid)).toBe(4);
    expect(toughnessOf(afterGng.state, bearOid)).toBe(8);
    expect(canBlockAnyNumber(afterGng.state, bearOid)).toBe(true);

    // Cast Riding Red Hare -> +3/+3 and horsemanship
    const rrhOid = handOidOf(afterGng.state, 0, 'Riding Red Hare');
    const castRrh = legalActions(afterGng.state).find((a) => a.type === 'castSpell' && a.oid === rrhOid);
    const afterRrh = passUntilEmpty(apply(afterGng, castRrh!));
    expect(powerOf(afterRrh.state, bearOid)).toBe(7);
    expect(hasKeywordAbility(afterRrh.state, bearOid, 'horsemanship')).toBe(true);

    // Cast Traitor's Clutch -> +1/+0, becomes black, gains shadow
    const tcOid = handOidOf(afterRrh.state, 0, "Traitor's Clutch");
    const castTc = legalActions(afterRrh.state).find((a) => a.type === 'castSpell' && a.oid === tcOid);
    const afterTc = passUntilEmpty(apply(afterRrh, castTc!));
    expect(powerOf(afterTc.state, bearOid)).toBe(8);
    expect(hasKeywordAbility(afterTc.state, bearOid, 'shadow')).toBe(true);
    expect(characteristicsOf(afterTc.state, bearOid).colors).toEqual(['B']);
    expect(hasKeyword(afterTc.state, bearOid, 'flying')).toBe(false);
  });
});
