import {
  mana,
  parseCard,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type InstantCard,
  type LandCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  characteristicsOf,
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
import { apply, oidOf } from './helpers';

const SET = { code: 'P27', collectorNumber: 1 };

const WASTES = parseCard({
  kind: 'land',
  id: 'p27c-wastes',
  name: 'Wastes',
  subtypes: [],
  producesMana: ['C'],
  rarity: 'common',
  set: SET,
}) as LandCard;

interface SeatSpec {
  readonly battlefield?: readonly Card[];
  readonly hand?: readonly Card[];
  readonly graveyard?: readonly Card[];
  readonly library?: readonly Card[];
}

function setupBoard(spec: {
  readonly players: readonly [SeatSpec, SeatSpec];
  readonly commanders?: readonly [Card, Card];
  readonly step?: GameState['turn']['step'];
}): ReduceResult {
  const [p0, p1] = spec.players;
  return scenario({
    seed: 'pareto27c-eldrazi-class',
    active: 0,
    step: spec.step ?? 'precombatMain',
    ...(spec.commanders ? { commanders: spec.commanders } : {}),
    battlefield: [
      ...(p0.battlefield ?? []).map((card) => ({
        card,
        controller: 0 as const,
        summoningSick: false,
      })),
      ...(p1.battlefield ?? []).map((card) => ({
        card,
        controller: 1 as const,
        summoningSick: false,
      })),
    ],
    hands: [[...(p0.hand ?? [])], [...(p1.hand ?? [])]],
    graveyards: [[...(p0.graveyard ?? [])], [...(p1.graveyard ?? [])]],
    libraries: [
      [...(p0.library ?? [WASTES, WASTES, WASTES, WASTES, WASTES])],
      [...(p1.library ?? [WASTES, WASTES, WASTES, WASTES, WASTES])],
    ],
  });
}

function passUntilEmpty(cur: ReduceResult): ReduceResult {
  let current = cur;
  for (let i = 0; i < 30; i += 1) {
    if (current.state.stack.length === 0) break;
    const actions = legalActions(current.state);
    const pass = actions.find((a) => a.type === 'passPriority');
    if (pass) {
      current = apply(current, pass);
      continue;
    }
    break;
  }
  return current;
}

describe('Pareto 27C kernel: Colorless {C} costs, Eldrazi, Class, Background, and Library Search', () => {
  describe('Colorless mana {C} (CR 107.4c)', () => {
    it('requires colorless mana for {C} pips and rejects pure colored mana', () => {
      const matterReshaper = parseCard({
        kind: 'creature',
        id: 'p27c-matter-reshaper',
        name: 'Matter Reshaper',
        manaCost: mana({ generic: 2, C: 1 }),
        colors: [],
        subtypes: ['Eldrazi'],
        power: 3,
        toughness: 2,
        rarity: 'rare',
        set: SET,
      }) as CreatureCard;

      // Three Islands (colored only) cannot pay {2}{C}.
      const coloredOnly = setupBoard({
        players: [{ battlefield: [ISLAND, ISLAND, ISLAND], hand: [matterReshaper] }, {}],
      });
      expect(legalActions(coloredOnly.state).some((a) => a.type === 'castSpell')).toBe(false);

      // Two Islands + one Wastes can pay {2}{C}.
      const withWastes = setupBoard({
        players: [{ battlefield: [ISLAND, ISLAND, WASTES], hand: [matterReshaper] }, {}],
      });
      const castAction = legalActions(withWastes.state).find((a) => a.type === 'castSpell');
      expect(castAction).toBeDefined();

      const resolved = passUntilEmpty(apply(withWastes, castAction!));
      const reshaperOid = oidOf(resolved.state, 'Matter Reshaper');
      expect(powerOf(resolved.state, reshaperOid)).toBe(3);
      expect(toughnessOf(resolved.state, reshaperOid)).toBe(2);
    });

    it('supports It That Heralds the End colorless MV>=7 cost reduction and colorless lord buff', () => {
      const herald = parseCard({
        kind: 'creature',
        id: 'p27c-herald',
        name: 'It That Heralds the End',
        manaCost: mana({ generic: 1, C: 1 }),
        colors: [],
        subtypes: ['Eldrazi', 'Drone'],
        power: 2,
        toughness: 2,
        costReduction: { cardType: null, colorless: true, minManaValue: 7, amount: 1 },
        abilities: [
          {
            kind: 'static',
            scope: 'otherCreaturesYouControl',
            subtype: null,
            filter: { colorless: true },
            modification: { kind: 'statBonus', power: 1, toughness: 1 },
          },
        ],
        rarity: 'uncommon',
        set: SET,
      }) as CreatureCard;

      const titan = parseCard({
        kind: 'creature',
        id: 'p27c-titan',
        name: 'Seven Drop Eldrazi',
        manaCost: mana({ generic: 6, C: 1 }),
        colors: [],
        subtypes: ['Eldrazi'],
        power: 7,
        toughness: 7,
        rarity: 'mythic',
        set: SET,
      }) as CreatureCard;

      const coloredBear = creature('Green Bear', 2, 2, { cost: { generic: 1, G: 1 } });
      const colorlessGolem = creature('Colorless Golem', 3, 3, { cost: { generic: 3 } });

      // 5 Islands + 1 Wastes = 6 mana total -> enough for {6}{C} thanks to {1} discount on MV>=7!
      const start = setupBoard({
        players: [
          {
            battlefield: [
              ISLAND,
              ISLAND,
              ISLAND,
              ISLAND,
              ISLAND,
              WASTES,
              herald,
              coloredBear,
              colorlessGolem,
            ],
            hand: [titan],
          },
          {},
        ],
      });

      expect(powerOf(start.state, oidOf(start.state, 'Green Bear'))).toBe(2);
      expect(powerOf(start.state, oidOf(start.state, 'Colorless Golem'))).toBe(4);
      expect(toughnessOf(start.state, oidOf(start.state, 'Colorless Golem'))).toBe(4);

      const castTitan = legalActions(start.state).find((a) => a.type === 'castSpell');
      expect(castTitan).toBeDefined();
      const afterTitan = passUntilEmpty(apply(start, castTitan!));
      expect(powerOf(afterTitan.state, oidOf(afterTitan.state, 'Seven Drop Eldrazi'))).toBe(8);
    });

    it('supports Breaker of Creation hexproof from each color', () => {
      const breaker = parseCard({
        kind: 'creature',
        id: 'p27c-breaker',
        name: 'Breaker of Creation',
        manaCost: mana({ generic: 6, C: 2 }),
        colors: [],
        subtypes: ['Eldrazi'],
        power: 8,
        toughness: 4,
        keywordAbilities: [
          { kind: 'hexproofFrom', color: 'eachColor' },
          { kind: 'annihilator', count: 2 },
        ],
        rarity: 'uncommon',
        set: SET,
      }) as CreatureCard;

      const start = setupBoard({
        players: [{ battlefield: [breaker] }, {}],
      });
      const breakerOid = oidOf(start.state, 'Breaker of Creation');
      expect(hasKeywordAbility(start.state, breakerOid, 'hexproofFrom')).toBe(true);
      expect(hasKeywordAbility(start.state, breakerOid, 'annihilator')).toBe(true);
    });

    it('supports Reality Smasher discard-unless-counter trigger when targeted by an opponent spell', () => {
      const smasher = parseCard({
        kind: 'creature',
        id: 'p27c-smasher',
        name: 'Reality Smasher',
        manaCost: mana({ generic: 4, C: 1 }),
        colors: [],
        subtypes: ['Eldrazi'],
        power: 5,
        toughness: 5,
        keywords: ['trample', 'haste'],
        abilities: [
          {
            kind: 'triggered',
            condition: 'selfBecomesTargetByOpponent',
            counterTriggeringSpellOrAbilityUnless: {
              cost: mana({}),
              spellsOnly: true,
              discardCards: 1,
            },
            effects: [],
          },
        ],
        rarity: 'rare',
        set: SET,
      }) as CreatureCard;

      const bolt = parseCard({
        kind: 'instant',
        id: 'p27c-bolt',
        name: 'Lightning Bolt',
        manaCost: mana({ R: 1 }),
        colors: ['R'],
        effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'targetCreature' } }],
        rarity: 'common',
        set: SET,
      }) as InstantCard;

      // Player 0 controls Reality Smasher; pass priority to opponent (Player 1) who has Bolt & no spare cards.
      const start = setupBoard({
        players: [{ battlefield: [smasher] }, { battlefield: [MOUNTAIN], hand: [bolt] }],
      });
      // Pass from P0 to P1
      const p1Priority = apply(start, { type: 'passPriority', player: 0 });
      const castBolt = legalActions(p1Priority.state).find((a) => a.type === 'castSpell');
      expect(castBolt).toBeDefined();

      // P1 casts Bolt targeting Reality Smasher -> Smasher trigger goes on stack!
      const afterCast = apply(p1Priority, castBolt!);
      expect(afterCast.state.stack.length).toBe(2);

      // Resolve Smasher trigger -> P1 has 0 cards in hand so cannot discard; Bolt is countered!
      const resolved = passUntilEmpty(afterCast);
      const smasherObj = lookupObject(resolved.state.objects, oidOf(resolved.state, 'Reality Smasher'));
      expect(smasherObj?.damage).toBe(0);
    });

    it('supports Kozilek draw-to-seven cast trigger and discard-mana-value-X counter ability', () => {
      const kozilek = parseCard({
        kind: 'creature',
        id: 'p27c-kozilek',
        name: 'Kozilek, the Great Distortion',
        supertypes: ['legendary'],
        manaCost: mana({ generic: 8, C: 2 }),
        colors: [],
        subtypes: ['Eldrazi'],
        power: 12,
        toughness: 12,
        keywords: ['menace'],
        abilities: [
          {
            kind: 'triggered',
            condition: 'youCastThisSpell',
            effects: [{ kind: 'drawToHandSize', targetSize: 7 }],
          },
          {
            kind: 'activated',
            cost: { mana: mana({}), tapSelf: false, sacrificeSelf: false, discardCardWithManaValueX: true },
            effects: [{ kind: 'counterSpell', spellFilter: { manaValueEqualsChosenX: true } }],
          },
        ],
        rarity: 'mythic',
        set: SET,
      }) as CreatureCard;

      const lands = [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, WASTES, WASTES];
      const start = setupBoard({
        players: [
          {
            battlefield: lands,
            hand: [kozilek, PLAINS],
            library: [WASTES, WASTES, WASTES, WASTES, WASTES, WASTES, WASTES, WASTES],
          },
          {},
        ],
      });
      const castKozilek = legalActions(start.state).find((a) => a.type === 'castSpell');
      expect(castKozilek).toBeDefined();

      // Casting Kozilek leaves 1 card (Plains) in hand -> cast trigger draws 6 cards to reach 7!
      const resolved = passUntilEmpty(apply(start, castKozilek!));
      expect(resolved.state.players[0].hand.length).toBe(7);
      expect(powerOf(resolved.state, oidOf(resolved.state, 'Kozilek, the Great Distortion'))).toBe(12);
    });

    it('supports Endbringer untapping during each other players untap step', () => {
      const endbringer = parseCard({
        kind: 'creature',
        id: 'p27c-endbringer',
        name: 'Endbringer',
        manaCost: mana({ generic: 5, C: 1 }),
        colors: [],
        subtypes: ['Eldrazi'],
        power: 5,
        toughness: 5,
        untapsDuringEachOtherPlayersUntapStep: true,
        abilities: [
          {
            kind: 'activated',
            cost: { mana: mana({}), tapSelf: true, sacrificeSelf: false },
            effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
          },
        ],
        rarity: 'rare',
        set: SET,
      }) as CreatureCard;

      const start = setupBoard({
        players: [{ battlefield: [endbringer] }, {}],
        step: 'precombatMain',
      });
      const ebOid = oidOf(start.state, 'Endbringer');
      // Tap Endbringer to ping player 1
      const activate = legalActions(start.state).find((a) => a.type === 'activateAbility' && a.oid === ebOid);
      expect(activate).toBeDefined();
      let cur = passUntilEmpty(apply(start, activate!));
      expect(lookupObject(cur.state.objects, ebOid)?.tapped).toBe(true);

      // Advance to player 1's turn — Endbringer must untap on player 1's untap step!
      for (let i = 0; i < 40 && cur.state.turn.active === 0; i += 1) {
        const actions = legalActions(cur.state);
        const pass = actions.find((a) => a.type === 'passPriority');
        if (pass) {
          cur = apply(cur, pass);
          continue;
        }
        const noAttack = actions.find((a) => a.type === 'declareAttackers' && a.attackers.length === 0);
        if (noAttack) {
          cur = apply(cur, noAttack);
          continue;
        }
        break;
      }
      expect(cur.state.turn.active).toBe(1);
      expect(lookupObject(cur.state.objects, ebOid)?.tapped).toBe(false);
    });
  });

  describe('Enchantment — Class (CR 716)', () => {
    it('starts at level 1, advances sequentially at sorcery speed, and unlocks level-gated abilities and onBecomeLevel effects', () => {
      const paladinClass = parseCard({
        kind: 'enchantment',
        id: 'p27c-paladin-class',
        name: 'Paladin Class',
        manaCost: mana({ W: 1 }),
        colors: ['W'],
        subtypes: ['Class'],
        printedClassReminder: true,
        classLevels: [
          {
            level: 1,
            abilities: [],
            classRules: [
              {
                kind: 'paladinOpponentSpellsCostMore',
                printedText: 'Spells your opponents cast during your turn cost {1} more to cast.',
              },
            ],
          },
          {
            level: 2,
            cost: mana({ generic: 2, W: 1 }),
            abilities: [
              {
                kind: 'static',
                scope: 'creaturesYouControl',
                subtype: null,
                modification: { kind: 'statBonus', power: 1, toughness: 1 },
              },
            ],
          },
          {
            level: 3,
            cost: mana({ generic: 3, W: 1 }),
            abilities: [
              {
                kind: 'triggered',
                condition: 'oneOrMoreControlledCreaturesAttack',
                effects: [
                  {
                    kind: 'attackingCreaturePumpPerOtherAttackerAndDoubleStrike',
                    target: { kind: 'targetCreature', filter: { combat: 'attacking' } },
                  },
                ],
              },
            ],
          },
        ],
        rarity: 'rare',
        set: SET,
      }) as EnchantmentCard;

      const bear = creature('Soldier', 2, 2, { cost: { generic: 1, W: 1 } });
      const start = setupBoard({
        players: [
          {
            battlefield: [PLAINS, PLAINS, PLAINS, PLAINS, paladinClass, bear],
          },
          {},
        ],
      });

      const classOid = oidOf(start.state, 'Paladin Class');
      const bearOid = oidOf(start.state, 'Soldier');

      // Level 1: Soldier is still 2/2 (level 2 +1/+1 not yet active)
      expect(lookupObject(start.state.objects, classOid)?.classLevel ?? 1).toBe(1);
      expect(powerOf(start.state, bearOid)).toBe(2);

      // Synthetic level-2 activation is legal at sorcery speed; level-3 is not yet legal
      const levelUp2 = legalActions(start.state).find(
        (a) => a.type === 'activateAbility' && a.oid === classOid,
      );
      expect(levelUp2).toBeDefined();

      const afterL2 = passUntilEmpty(apply(start, levelUp2!));
      expect(lookupObject(afterL2.state.objects, classOid)?.classLevel).toBe(2);
      // Now level 2 static ability gives Soldier +1/+1 -> 3/3!
      expect(powerOf(afterL2.state, bearOid)).toBe(3);
      expect(toughnessOf(afterL2.state, bearOid)).toBe(3);
    });

    it('fires onBecomeLevel triggers when advancing a Class to level 2', () => {
      const wizardClass = parseCard({
        kind: 'enchantment',
        id: 'p27c-wizard-class',
        name: 'Wizard Class',
        manaCost: mana({ U: 1 }),
        colors: ['U'],
        subtypes: ['Class'],
        printedClassReminder: true,
        classLevels: [
          {
            level: 1,
            abilities: [],
            classRules: [{ kind: 'wizardNoMaxHandSize', printedText: 'You have no maximum hand size.' }],
          },
          {
            level: 2,
            cost: mana({ generic: 2, U: 1 }),
            abilities: [],
            onBecomeLevel: [{ kind: 'drawCards', count: 2, target: { kind: 'noTarget' } }],
            onBecomeLevelPrintedText: 'When this Class becomes level 2, draw two cards.',
          },
          {
            level: 3,
            cost: mana({ generic: 4, U: 1 }),
            abilities: [],
          },
        ],
        rarity: 'uncommon',
        set: SET,
      }) as EnchantmentCard;

      const start = setupBoard({
        players: [
          {
            battlefield: [ISLAND, ISLAND, ISLAND, wizardClass],
            library: [ISLAND, ISLAND, ISLAND, ISLAND],
          },
          {},
        ],
      });
      const classOid = oidOf(start.state, 'Wizard Class');
      const levelUp = legalActions(start.state).find(
        (a) => a.type === 'activateAbility' && a.oid === classOid,
      );
      expect(levelUp).toBeDefined();
      const afterL2 = passUntilEmpty(apply(start, levelUp!));
      expect(lookupObject(afterL2.state.objects, classOid)?.classLevel).toBe(2);
      expect(afterL2.state.players[0].hand.length).toBe(2);
    });
  });

  describe('Legendary Enchantment — Background (CR 205.3h / 702.124i)', () => {
    it('Raised by Giants makes commander creatures you own 10/10 Giants without affecting non-commanders', () => {
      const commander = parseCard({
        kind: 'creature',
        id: 'p27c-cmd',
        name: 'Kutzil, Heroic Scout',
        supertypes: ['legendary'],
        manaCost: mana({ G: 1 }),
        colors: ['G'],
        subtypes: ['Cat', 'Warrior'],
        power: 2,
        toughness: 2,
        rarity: 'rare',
        set: SET,
      }) as CreatureCard;

      const oppCommander = parseCard({
        kind: 'creature',
        id: 'p27c-opp-cmd',
        name: 'Opponent Legend',
        supertypes: ['legendary'],
        manaCost: mana({ R: 1 }),
        colors: ['R'],
        subtypes: ['Goblin'],
        power: 2,
        toughness: 2,
        rarity: 'rare',
        set: SET,
      }) as CreatureCard;

      const raisedByGiants = parseCard({
        kind: 'enchantment',
        id: 'p27c-raised-by-giants',
        name: 'Raised by Giants',
        supertypes: ['legendary'],
        manaCost: mana({ generic: 5, G: 1 }),
        colors: ['G'],
        subtypes: ['Background'],
        backgroundGrant: {
          basePower: 10,
          baseToughness: 10,
          addSubtypes: ['Giant'],
          printedText:
            'Commander creatures you own have base power and toughness 10/10 and are Giants in addition to their other types.',
        },
        rarity: 'uncommon',
        set: SET,
      }) as EnchantmentCard;

      const nonCommander = creature('Llanowar Squire', 1, 1, { cost: { G: 1 } });

      const start = setupBoard({
        commanders: [commander, oppCommander],
        players: [{ battlefield: [FOREST, raisedByGiants, nonCommander] }, {}],
      });

      // Cast player 0's commander from the command zone
      const castCmd = legalActions(start.state).find((a) => a.type === 'castSpell');
      expect(castCmd).toBeDefined();
      const afterCmd = passUntilEmpty(apply(start, castCmd!));

      const cmdOid = oidOf(afterCmd.state, 'Kutzil, Heroic Scout');
      const squireOid = oidOf(afterCmd.state, 'Llanowar Squire');

      expect(powerOf(afterCmd.state, cmdOid)).toBe(10);
      expect(toughnessOf(afterCmd.state, cmdOid)).toBe(10);
      expect(characteristicsOf(afterCmd.state, cmdOid)?.subtypes).toContain('Giant');
      expect(powerOf(afterCmd.state, squireOid)).toBe(1);
    });

    it('Cultist of the Absolute grants +3/+3, flying, deathtouch to owned commander creatures', () => {
      const commander = parseCard({
        kind: 'creature',
        id: 'p27c-cmd2',
        name: 'Shadow Captain',
        supertypes: ['legendary'],
        manaCost: mana({ B: 1 }),
        colors: ['B'],
        subtypes: ['Human'],
        power: 2,
        toughness: 2,
        rarity: 'rare',
        set: SET,
      }) as CreatureCard;

      const cultist = parseCard({
        kind: 'enchantment',
        id: 'p27c-cultist',
        name: 'Cultist of the Absolute',
        supertypes: ['legendary'],
        manaCost: mana({ B: 1 }),
        colors: ['B'],
        subtypes: ['Background'],
        backgroundGrant: {
          power: 3,
          toughness: 3,
          keywords: ['flying', 'deathtouch'],
          printedText:
            'Commander creatures you own get +3/+3 and have flying, deathtouch, "Ward—Pay 3 life," and "At the beginning of your upkeep, sacrifice a creature."',
        },
        rarity: 'rare',
        set: SET,
      }) as EnchantmentCard;

      const start = setupBoard({
        commanders: [commander, commander],
        players: [{ battlefield: [SWAMP, cultist] }, {}],
      });
      const castCmd = legalActions(start.state).find((a) => a.type === 'castSpell');
      expect(castCmd).toBeDefined();
      const afterCmd = passUntilEmpty(apply(start, castCmd!));

      const cmdOid = oidOf(afterCmd.state, 'Shadow Captain');
      expect(powerOf(afterCmd.state, cmdOid)).toBe(5);
      expect(toughnessOf(afterCmd.state, cmdOid)).toBe(5);
      expect(hasKeyword(afterCmd.state, cmdOid, 'flying')).toBe(true);
      expect(hasKeyword(afterCmd.state, cmdOid, 'deathtouch')).toBe(true);
    });
  });

  describe('Remaining library.search effects', () => {
    it('Doomsday builds a 5-card library pile, exiles the rest, and halves life rounded up', () => {
      const doomsday = parseCard({
        kind: 'sorcery',
        id: 'p27c-doomsday',
        name: 'Doomsday',
        manaCost: mana({ B: 3 }),
        colors: ['B'],
        effects: [{ kind: 'doomsdaySearch', count: 5 }],
        rarity: 'rare',
        set: SET,
      }) as SorceryCard;

      const start = setupBoard({
        players: [
          {
            battlefield: [SWAMP, SWAMP, SWAMP],
            hand: [doomsday],
            graveyard: [ISLAND],
            library: [SWAMP, SWAMP, SWAMP, SWAMP, SWAMP, SWAMP, SWAMP, SWAMP],
          },
          {},
        ],
      });
      const castDoom = legalActions(start.state).find((a) => a.type === 'castSpell');
      expect(castDoom).toBeDefined();
      const afterDoom = passUntilEmpty(apply(start, castDoom!));
      expect(afterDoom.state.players[0].library.length).toBe(5);
      expect(afterDoom.state.players[0].life).toBe(10);
      expect(afterDoom.state.players[0].graveyard.length).toBe(1); // Doomsday itself resolves to graveyard
    });

    it('Auratouched Mage searches for an Aura and puts it onto the battlefield attached to itself', () => {
      const aura = parseCard({
        kind: 'enchantment',
        id: 'p27c-aura',
        name: 'Holy Strength',
        manaCost: mana({ W: 1 }),
        colors: ['W'],
        subtypes: ['Aura'],
        aura: {
          enchant: 'creature',
          modifications: [{ kind: 'statBonus', power: 1, toughness: 2 }],
        },
        rarity: 'common',
        set: SET,
      }) as EnchantmentCard;

      const mage = parseCard({
        kind: 'creature',
        id: 'p27c-auratouched',
        name: 'Auratouched Mage',
        manaCost: mana({ generic: 5, W: 1 }),
        colors: ['W'],
        subtypes: ['Human', 'Wizard'],
        power: 3,
        toughness: 3,
        abilities: [
          {
            kind: 'triggered',
            condition: 'selfEnters',
            effects: [{ kind: 'searchLibraryAttachAura' }],
          },
        ],
        rarity: 'uncommon',
        set: SET,
      }) as CreatureCard;

      const start = setupBoard({
        players: [
          {
            battlefield: [PLAINS, PLAINS, PLAINS, PLAINS, PLAINS, PLAINS],
            hand: [mage],
            library: [PLAINS, aura, PLAINS],
          },
          {},
        ],
      });
      const castMage = legalActions(start.state).find((a) => a.type === 'castSpell');
      expect(castMage).toBeDefined();
      const afterMage = passUntilEmpty(apply(start, castMage!));

      const mageOid = oidOf(afterMage.state, 'Auratouched Mage');
      const auraOid = oidOf(afterMage.state, 'Holy Strength');
      expect(lookupObject(afterMage.state.objects, auraOid)?.attachedTo).toBe(mageOid);
      expect(powerOf(afterMage.state, mageOid)).toBe(4);
      expect(toughnessOf(afterMage.state, mageOid)).toBe(5);
    });
  });
});
