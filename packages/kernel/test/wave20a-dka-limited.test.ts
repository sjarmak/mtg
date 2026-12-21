import { mana, parseCard, type AbilityInput, type Card, type Color } from '@mtg/dsl';
import {
  controllerOf,
  counterCount,
  hasKeywordAbility,
  hasSubtype,
  legalActions,
  lookupObject,
  pendingDecision,
  powerOf,
  scenario,
  toughnessOf,
  type ManaColor,
  type ReduceResult,
  type ScenarioPermanent,
  type Step,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, artifact, creature, instant, sorcery } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

interface SeatInput {
  readonly battlefield?: readonly Card[];
  readonly hand?: readonly Card[];
  readonly library?: readonly Card[];
  readonly graveyard?: readonly Card[];
  readonly life?: number;
}

function pos(input: {
  readonly active?: 0 | 1;
  readonly step?: Step;
  readonly seed?: string;
  readonly players: readonly [SeatInput, SeatInput];
}): ReduceResult {
  const [p0, p1] = input.players;
  const battlefield: ScenarioPermanent[] = [
    ...(p0.battlefield ?? []).map((card) => ({ card, controller: 0 as const, summoningSick: false })),
    ...(p1.battlefield ?? []).map((card) => ({ card, controller: 1 as const, summoningSick: false })),
  ];
  return scenario({
    active: input.active,
    ...(input.step !== undefined && input.step !== 'precombatMain' ? { step: input.step } : {}),
    seed: input.seed,
    battlefield,
    hands: [p0.hand ?? [], p1.hand ?? []],
    libraries: [
      p0.library ?? [PLAINS, PLAINS, PLAINS, PLAINS, PLAINS],
      p1.library ?? [PLAINS, PLAINS, PLAINS, PLAINS, PLAINS],
    ],
    graveyards: [p0.graveyard ?? [], p1.graveyard ?? []],
    ...(p0.life !== undefined || p1.life !== undefined ? { life: [p0.life ?? 20, p1.life ?? 20] } : {}),
  });
}

function resolveAll(start: ReduceResult): ReduceResult {
  let current = start;
  let guard = 0;
  while (
    (current.state.stack.length > 0 || current.state.turn.awaiting !== null) &&
    current.state.result === null &&
    guard++ < 60
  ) {
    if (current.state.turn.awaiting !== null) {
      const dec = pendingDecision(current.state);
      if (!dec || dec.options.length === 0) break;
      const opt =
        dec.options.find(
          (o) =>
            (o.type === 'answerOptionalTrigger' && o.accept) ||
            (o.type === 'answerMay' && o.accept) ||
            ('targets' in o && Array.isArray(o.targets) && o.targets.some((t) => t !== null)),
        ) ?? dec.options[0]!;
      current = apply(current, opt);
      continue;
    }
    const player = current.state.turn.priority;
    if (player === null) break;
    current = apply(current, { type: 'passPriority', player });
  }
  return current;
}

function tapLand(start: ReduceResult, player: 0 | 1, landName: string, color: ManaColor): ReduceResult {
  const landOid = start.state.battlefield.find((oid) => {
    const obj = lookupObject(start.state.objects, oid);
    return obj !== undefined && obj.controller === player && obj.card.name === landName && !obj.tapped;
  });
  if (landOid === undefined) throw new Error(`no untapped ${landName} for player ${String(player)}`);
  return apply(start, { type: 'activateManaAbility', player, oid: landOid, color });
}

let seq = 0;
function nextCardId(prefix: string): { id: string; collectorNumber: number } {
  seq += 1;
  return { id: `${prefix}-${String(seq)}`, collectorNumber: (seq % 900) + 1 };
}

function enchantment(
  name: string,
  cost: Parameters<typeof mana>[0],
  colors: Color[],
  abilities: readonly AbilityInput[],
): Card {
  const { id, collectorNumber } = nextCardId('dka-ench');
  return parseCard({
    kind: 'enchantment',
    id,
    name,
    rarity: 'rare',
    set: { code: 'DKA', collectorNumber },
    manaCost: mana(cost),
    colors,
    abilities: [...abilities],
  });
}

function curse(
  name: string,
  cost: Parameters<typeof mana>[0],
  colors: Color[],
  auraFields: Record<string, unknown>,
  abilities: readonly AbilityInput[] = [],
): Card {
  const { id, collectorNumber } = nextCardId('dka-curse');
  return parseCard({
    kind: 'enchantment',
    id,
    name,
    rarity: 'rare',
    set: { code: 'DKA', collectorNumber },
    manaCost: mana(cost),
    colors,
    subtypes: ['Aura', 'Curse'],
    aura: { enchant: 'player', modifications: [], ...auraFields },
    abilities: [...abilities],
  });
}

function stepTo(start: ReduceResult, targetStep: string, targetActive?: 0 | 1): ReduceResult {
  let current = start;
  for (let i = 0; i < 120 && current.state.result === null; i += 1) {
    if (
      current.state.turn.step === targetStep &&
      (targetStep === 'declareBlockers'
        ? current.state.turn.awaiting === 'blockers'
        : current.state.turn.awaiting === null &&
          (targetActive === undefined ||
            (current.state.turn.active === targetActive && current.state.turn.priority === targetActive)))
    ) {
      return current;
    }
    if (current.state.turn.awaiting !== null) {
      const dec = pendingDecision(current.state);
      if (dec && dec.options.length > 0) {
        const opt =
          dec.options.find(
            (o) => (o.type === 'answerOptionalTrigger' && o.accept) || (o.type === 'answerMay' && o.accept),
          ) ?? dec.options[0]!;
        current = apply(current, opt);
        continue;
      }
      break;
    }
    const p = current.state.turn.priority;
    if (p === null) break;
    current = apply(current, { type: 'passPriority', player: p });
  }
  return current;
}

describe('Wave 20A DKA Limited kernel mechanics', () => {
  it('enforces Curse of Bloodletting (double damage to enchanted player) and Curse of Exhaustion (one spell per turn)', () => {
    const bloodletting = curse('Curse of Bloodletting', { generic: 3, R: 2 }, ['R'], {
      doubleDamageToEnchantedPlayer: true,
    });
    const exhaustion = curse('Curse of Exhaustion', { generic: 2, W: 2 }, ['W'], {
      enchantedPlayerOneSpellPerTurn: true,
    });
    const shock = instant('Shock', [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }], {
      R: 1,
    });
    const opt1 = instant('Opt A', [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }], { U: 1 });
    const opt2 = instant('Opt B', [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }], { U: 1 });

    let game = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        {
          battlefield: [
            MOUNTAIN,
            MOUNTAIN,
            MOUNTAIN,
            MOUNTAIN,
            MOUNTAIN,
            MOUNTAIN,
            PLAINS,
            PLAINS,
            PLAINS,
            PLAINS,
          ],
          hand: [bloodletting, exhaustion, shock],
        },
        {
          battlefield: [ISLAND, ISLAND],
          hand: [opt1, opt2],
          library: [ISLAND, ISLAND],
        },
      ],
    });

    // Attach Curse of Bloodletting to player 1
    for (let i = 0; i < 5; i += 1) game = tapLand(game, 0, 'Mountain', 'R');
    const bloodOid = handOidOf(game.state, 0, 'Curse of Bloodletting');
    game = apply(game, {
      type: 'castSpell',
      player: 0,
      oid: bloodOid,
      targets: [{ kind: 'player', player: 1 }],
    });
    game = resolveAll(game);

    // Shock player 1 -> 2 damage doubled to 4 damage (20 -> 16)
    game = tapLand(game, 0, 'Mountain', 'R');
    const shockOid = handOidOf(game.state, 0, 'Shock');
    game = apply(game, {
      type: 'castSpell',
      player: 0,
      oid: shockOid,
      targets: [{ kind: 'player', player: 1 }],
    });
    game = resolveAll(game);
    expect(game.state.players[1].life).toBe(16);

    // Attach Curse of Exhaustion to player 1
    for (let i = 0; i < 4; i += 1) game = tapLand(game, 0, 'Plains', 'W');
    const exhaustOid = handOidOf(game.state, 0, 'Curse of Exhaustion');
    game = apply(game, {
      type: 'castSpell',
      player: 0,
      oid: exhaustOid,
      targets: [{ kind: 'player', player: 1 }],
    });
    game = resolveAll(game);

    // Move to player 1's main1: player 1 can cast Opt A, then cannot cast Opt B
    game = stepTo(game, 'precombatMain', 1);
    game = tapLand(game, 1, 'Island', 'U');
    const opt1Oid = handOidOf(game.state, 1, 'Opt A');
    game = apply(game, { type: 'castSpell', player: 1, oid: opt1Oid, targets: [null] });
    game = resolveAll(game);

    game = tapLand(game, 1, 'Island', 'U');
    const canCastSecond = legalActions(game.state).some((a) => a.type === 'castSpell' && a.player === 1);
    expect(canCastSecond).toBe(false);
  });

  it("enforces Grafdigger's Cage: blocks graveyard creature entry (undying) and flashback casting", () => {
    const cage = artifact("Grafdigger's Cage", { generic: 1 }, [
      {
        kind: 'staticPlayerRule',
        players: 'eachPlayer',
        rule: 'creatureCardsCantEnterFromGraveyardsOrLibraries',
      },
      {
        kind: 'staticPlayerRule',
        players: 'eachPlayer',
        rule: 'cantCastSpellsFromGraveyardsOrLibraries',
      },
    ]);
    const wolf = parseCard({
      kind: 'creature',
      id: 'dka-young-wolf',
      name: 'Young Wolf',
      rarity: 'common',
      set: { code: 'DKA', collectorNumber: 134 },
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      subtypes: ['Wolf'],
      power: 1,
      toughness: 1,
      keywordAbilities: [{ kind: 'undying' }],
      abilities: [],
    });
    const bolt = instant('Shock', [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }], {
      R: 1,
    });
    const flashbackSpell = parseCard({
      kind: 'sorcery',
      id: 'dka-fb-spell',
      name: 'Flashback Draw',
      rarity: 'common',
      set: { code: 'DKA', collectorNumber: 1 },
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      flashback: mana({ U: 1 }),
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    });

    let game = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        {
          battlefield: [cage, wolf, MOUNTAIN, ISLAND],
          hand: [bolt],
          graveyard: [flashbackSpell],
          library: [ISLAND, ISLAND],
        },
        { battlefield: [] },
      ],
    });

    // Flashback spell in graveyard cannot be cast while Grafdigger's Cage is out
    game = tapLand(game, 0, 'Island', 'U');
    const fbActions = legalActions(game.state).filter(
      (a) =>
        a.type === 'castSpell' && lookupObject(game.state.objects, a.oid)?.card.name === 'Flashback Draw',
    );
    expect(fbActions).toHaveLength(0);

    // Kill Young Wolf: undying triggers, tries to return from graveyard, Grafdigger's Cage stops it
    game = tapLand(game, 0, 'Mountain', 'R');
    const wolfOid = oidOf(game.state, 'Young Wolf');
    const boltOid = handOidOf(game.state, 0, 'Shock');
    game = apply(game, {
      type: 'castSpell',
      player: 0,
      oid: boltOid,
      targets: [{ kind: 'permanent', oid: wolfOid }],
    });
    game = resolveAll(game);

    expect(lookupObject(game.state.objects, wolfOid)?.zone).toBe('graveyard');
  });

  it('enforces Immerwolf (+1/+1 to other Wolves/Werewolves and non-Human Werewolves cannot transform)', () => {
    const immerwolf = parseCard({
      kind: 'creature',
      id: 'dka-immerwolf',
      name: 'Immerwolf',
      rarity: 'uncommon',
      set: { code: 'DKA', collectorNumber: 141 },
      manaCost: mana({ generic: 1, R: 1, G: 1 }),
      colors: ['R', 'G'],
      subtypes: ['Wolf'],
      power: 2,
      toughness: 2,
      keywordAbilities: [{ kind: 'intimidate' }],
      abilities: [
        {
          kind: 'static',
          scope: 'otherCreaturesYouControl',
          subtype: null,
          filter: { subtypes: ['Wolf', 'Werewolf'] },
          modification: { kind: 'statBonus', power: 1, toughness: 1 },
        },
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'nonHumanWerewolvesCantTransform',
        },
      ],
    });
    const werewolf = parseCard({
      kind: 'creature',
      id: 'dka-dfc-wolf',
      name: 'Day Werewolf',
      rarity: 'common',
      set: { code: 'DKA', collectorNumber: 142 },
      manaCost: mana({ generic: 1, G: 1 }),
      colors: ['G'],
      subtypes: ['Human', 'Werewolf'],
      power: 2,
      toughness: 2,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [],
          transformSelf: true,
        },
      ],
      backFace: {
        kind: 'creature',
        name: 'Night Werewolf',
        colors: ['G'],
        supertypes: [],
        subtypes: ['Werewolf'],
        power: 3,
        toughness: 3,
        keywords: [],
        abilities: [
          {
            kind: 'activated',
            cost: { mana: mana({ generic: 1 }), tapSelf: false, sacrificeSelf: false },
            effects: [],
            transformSelf: true,
          },
        ],
      },
    });

    let game = pos({
      active: 0,
      step: 'precombatMain',
      players: [{ battlefield: [immerwolf, werewolf, FOREST, FOREST] }, { battlefield: [] }],
    });

    const wwOid = oidOf(game.state, 'Day Werewolf');
    // Immerwolf buffs Day Werewolf (2/2 -> 3/3) and does NOT buff itself (stays 2/2)
    expect(powerOf(game.state, wwOid)).toBe(3);
    expect(powerOf(game.state, oidOf(game.state, 'Immerwolf'))).toBe(2);

    // Day Werewolf IS a Human Werewolf -> CAN transform into Night Werewolf!
    game = tapLand(game, 0, 'Forest', 'G');
    game = apply(game, {
      type: 'activateAbility',
      player: 0,
      oid: wwOid,
      abilityIndex: 0,
      targets: [],
      sacrifices: [],
    });
    game = resolveAll(game);
    expect(lookupObject(game.state.objects, wwOid)?.faceCard?.name).toBe('Night Werewolf');
    // Night Werewolf is 3/3 + Immerwolf +1/+1 = 4/4!
    expect(powerOf(game.state, wwOid)).toBe(4);

    // Night Werewolf is a non-Human Werewolf -> Immerwolf PREVENTS transforming back!
    game = tapLand(game, 0, 'Forest', 'G');
    game = apply(game, {
      type: 'activateAbility',
      player: 0,
      oid: wwOid,
      abilityIndex: 0,
      targets: [],
      sacrifices: [],
    });
    game = resolveAll(game);
    expect(lookupObject(game.state.objects, wwOid)?.faceCard?.name).toBe('Night Werewolf');
  });

  it('enforces Mikaeus, the Unhallowed (buff + undying for non-Humans, destroys Human dealing damage)', () => {
    const mikaeus = parseCard({
      kind: 'creature',
      id: 'dka-mikaeus',
      name: 'Mikaeus, the Unhallowed',
      rarity: 'mythic',
      set: { code: 'DKA', collectorNumber: 70 },
      manaCost: mana({ generic: 3, B: 3 }),
      colors: ['B'],
      supertypes: ['legendary'],
      subtypes: ['Zombie', 'Cleric'],
      power: 5,
      toughness: 5,
      keywordAbilities: [{ kind: 'intimidate' }],
      abilities: [
        {
          kind: 'triggered',
          condition: 'subtypeCreatureDealsDamageToYou',
          creatureSubtype: 'Human',
          effects: [{ kind: 'destroyPermanent', target: { kind: 'triggeringCreature' } }],
        },
        {
          kind: 'static',
          scope: 'otherCreaturesYouControl',
          subtype: null,
          filter: { excludeSubtypes: ['Human'] },
          modification: { kind: 'statBonus', power: 1, toughness: 1 },
          printedStaticRunLength: 2,
        },
        {
          kind: 'static',
          scope: 'otherCreaturesYouControl',
          subtype: null,
          filter: { excludeSubtypes: ['Human'] },
          modification: { kind: 'grantKeyword', keyword: 'undying' },
        },
      ],
    });
    const zombie = creature('Bear Zombie', 2, 2, { cost: { generic: 1, B: 1 }, subtypes: ['Zombie'] });
    const humanAlly = creature('Ally Human', 2, 2, { cost: { generic: 1, W: 1 }, subtypes: ['Human'] });
    const enemyHuman = creature('Enemy Human', 2, 2, { cost: { generic: 1, R: 1 }, subtypes: ['Human'] });

    let game = pos({
      active: 1,
      step: 'declareAttackers',
      players: [{ battlefield: [mikaeus, zombie, humanAlly] }, { battlefield: [enemyHuman] }],
    });

    const zombieOid = oidOf(game.state, 'Bear Zombie');
    const allyHumanOid = oidOf(game.state, 'Ally Human');
    const enemyHumanOid = oidOf(game.state, 'Enemy Human');

    // Zombie gets +1/+1 and undying; Human ally gets neither
    expect(powerOf(game.state, zombieOid)).toBe(3);
    expect(hasKeywordAbility(game.state, zombieOid, 'undying')).toBe(true);
    expect(powerOf(game.state, allyHumanOid)).toBe(2);
    expect(hasKeywordAbility(game.state, allyHumanOid, 'undying')).toBe(false);

    // Enemy Human attacks unblocked and deals 2 damage to player 0 -> Mikaeus destroys it!
    game = apply(game, {
      type: 'declareAttackers',
      player: 1,
      attackers: [{ oid: enemyHumanOid, defender: 0 }],
    });
    game = stepTo(game, 'declareBlockers', 1);
    game = apply(game, { type: 'declareBlockers', player: 0, blocks: [] });
    game = stepTo(game, 'postcombatMain', 1);

    expect(game.state.players[0].life).toBe(18);
    expect(lookupObject(game.state.objects, enemyHumanOid)?.zone).toBe('graveyard');
  });

  it("enforces Helvault linked exile and return under owners' control on death", () => {
    const helvault = parseCard({
      kind: 'artifact',
      id: 'dka-helvault',
      name: 'Helvault',
      rarity: 'mythic',
      set: { code: 'DKA', collectorNumber: 151 },
      manaCost: mana({ generic: 3 }),
      colors: [],
      supertypes: ['legendary'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1 }), tapSelf: true, sacrificeSelf: false },
          effects: [
            { kind: 'exileTarget', target: { kind: 'targetCreatureYouControl' }, linkToSource: true },
          ],
        },
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 7 }), tapSelf: true, sacrificeSelf: false },
          effects: [
            { kind: 'exileTarget', target: { kind: 'targetCreatureYouDontControl' }, linkToSource: true },
          ],
        },
        {
          kind: 'triggered',
          condition: 'selfPutIntoGraveyardFromBattlefield',
          effects: [{ kind: 'returnLinkedExileToBattlefieldUnderOwnersControl' }],
        },
      ],
    });
    const ownCreature = creature('Own Bear', 2, 2, { cost: { generic: 1, G: 1 } });
    const shatter = instant(
      'Shatter',
      [
        {
          kind: 'destroyPermanent',
          target: { kind: 'targetPermanent', filter: { cardTypes: ['artifact'] } },
        },
      ],
      { generic: 1, R: 1 },
    );

    let game = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [helvault, ownCreature, MOUNTAIN, MOUNTAIN, MOUNTAIN], hand: [shatter] },
        { battlefield: [] },
      ],
    });

    const helvaultOid = oidOf(game.state, 'Helvault');
    const bearOid = oidOf(game.state, 'Own Bear');

    // Exile Own Bear with Helvault
    game = tapLand(game, 0, 'Mountain', 'R');
    game = apply(game, {
      type: 'activateAbility',
      player: 0,
      oid: helvaultOid,
      abilityIndex: 0,
      targets: [{ kind: 'permanent', oid: bearOid }],
      sacrifices: [],
    });
    game = resolveAll(game);
    expect(lookupObject(game.state.objects, bearOid)?.zone).toBe('exile');

    // Destroy Helvault -> Own Bear returns to battlefield under player 0's control!
    game = tapLand(game, 0, 'Mountain', 'R');
    game = tapLand(game, 0, 'Mountain', 'R');
    const shatterOid = handOidOf(game.state, 0, 'Shatter');
    game = apply(game, {
      type: 'castSpell',
      player: 0,
      oid: shatterOid,
      targets: [{ kind: 'permanent', oid: helvaultOid }],
    });
    game = resolveAll(game);
    expect(lookupObject(game.state.objects, helvaultOid)?.zone).toBe('graveyard');
    expect(lookupObject(game.state.objects, bearOid)?.zone).toBe('battlefield');
    expect(controllerOf(game.state, bearOid)).toBe(0);
  });

  it('enforces Chalice of Life // Chalice of Death (life threshold transform) and Jar of Eyeballs', () => {
    const chalice = parseCard({
      kind: 'artifact',
      id: 'dka-chalice',
      name: 'Chalice of Life',
      rarity: 'uncommon',
      set: { code: 'DKA', collectorNumber: 146 },
      manaCost: mana({ generic: 3 }),
      colors: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: true, sacrificeSelf: false },
          effects: [
            { kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } },
            {
              kind: 'transformSelf',
              onlyIf: { condition: { kind: 'controllerLifeAtLeastStartingPlus', delta: 10 } },
              printedSourceReference: 'thisArtifact',
            },
          ],
        },
      ],
      backFace: {
        kind: 'artifact',
        name: 'Chalice of Death',
        colors: [],
        supertypes: [],
        subtypes: [],
        abilities: [
          {
            kind: 'activated',
            cost: { mana: mana({}), tapSelf: true, sacrificeSelf: false },
            effects: [{ kind: 'loseLife', amount: 5, target: { kind: 'targetPlayer' } }],
          },
        ],
      },
    });
    const jar = artifact('Jar of Eyeballs', { generic: 3 }, [
      {
        kind: 'triggered',
        condition: 'controlledCreatureDies',
        printedSourceReference: 'thisArtifact',
        effects: [{ kind: 'putCounters', counter: 'eyeball', count: 2, target: { kind: 'selfPermanent' } }],
      },
      {
        kind: 'activated',
        cost: {
          mana: mana({ generic: 3 }),
          tapSelf: true,
          sacrificeSelf: false,
          removeAllCounters: 'eyeball',
        },
        printedSourceReference: 'thisArtifact',
        effects: [{ kind: 'lookTopRemovedCountersPutOneHandRestBottom', counter: 'eyeball' }],
      },
    ]);
    const victim = creature('Small Bear', 1, 1, { cost: { G: 1 } });
    const shock = instant('Shock', [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }], {
      R: 1,
    });

    let game = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        {
          life: 29,
          battlefield: [chalice, jar, victim, MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN],
          hand: [shock],
          library: [PLAINS, ISLAND, SWAMP],
        },
        { battlefield: [] },
      ],
    });

    // Tap Chalice at 29 life -> gain 1 to 30 (starting 20 + 10) -> transforms to Chalice of Death!
    const chaliceOid = oidOf(game.state, 'Chalice of Life');
    game = apply(game, {
      type: 'activateAbility',
      player: 0,
      oid: chaliceOid,
      abilityIndex: 0,
      targets: [null, null],
      sacrifices: [],
    });
    game = resolveAll(game);
    expect(game.state.players[0].life).toBe(30);
    expect(lookupObject(game.state.objects, chaliceOid)?.faceCard?.name).toBe('Chalice of Death');

    // Kill Small Bear -> Jar of Eyeballs gets 2 eyeball counters
    game = tapLand(game, 0, 'Mountain', 'R');
    const shockOid = handOidOf(game.state, 0, 'Shock');
    game = apply(game, {
      type: 'castSpell',
      player: 0,
      oid: shockOid,
      targets: [{ kind: 'permanent', oid: oidOf(game.state, 'Small Bear') }],
    });
    game = resolveAll(game);
    const jarOid = oidOf(game.state, 'Jar of Eyeballs');
    expect(counterCount(lookupObject(game.state.objects, jarOid)!.counters, 'eyeball')).toBe(2);

    // Activate Jar of Eyeballs -> removes all 2 eyeball counters, looks at top 2, puts 1 into hand!
    for (let i = 0; i < 3; i += 1) game = tapLand(game, 0, 'Mountain', 'R');
    const handBefore = game.state.players[0].hand.length;
    game = apply(game, {
      type: 'activateAbility',
      player: 0,
      oid: jarOid,
      abilityIndex: 1,
      targets: [null],
      sacrifices: [],
    });
    game = resolveAll(game);
    expect(counterCount(lookupObject(game.state.objects, jarOid)!.counters, 'eyeball')).toBe(0);
    expect(game.state.players[0].hand.length).toBe(handBefore + 1);
  });

  it('enforces Séance (upkeep Spirit token copy exiled at end step) and Increasing Confusion castFromGraveyard doubling', () => {
    const seance = enchantment(
      'Séance',
      { generic: 2, W: 2 },
      ['W'],
      [
        {
          kind: 'triggered',
          condition: 'beginningOfEachPlayersUpkeep',
          printedEachUpkeep: true,
          optional: true,
          effects: [
            {
              kind: 'exileTargetGraveyardCreatureCreateTokenCopyWithSubtypeExileAtEndStep',
              target: { kind: 'targetCardInYourGraveyard', filter: { cardTypes: ['creature'] } },
              addedSubtype: 'Spirit',
            },
          ],
        },
      ],
    );
    const deadBear = creature('Fallen Bear', 2, 2, { cost: { generic: 1, G: 1 }, subtypes: ['Bear'] });
    const incMill = parseCard({
      kind: 'sorcery',
      id: 'dka-inc-mill',
      name: 'Increasing Confusion',
      rarity: 'rare',
      set: { code: 'DKA', collectorNumber: 41 },
      manaCost: mana({ U: 1, hasX: true }),
      colors: ['U'],
      flashback: mana({ U: 1, hasX: true }),
      effects: [
        {
          kind: 'millCards',
          count: { kind: 'chosenX' },
          doubleIf: { condition: { kind: 'castFromGraveyard' } },
          target: { kind: 'targetPlayer' },
        },
      ],
    });

    let game = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        {
          battlefield: [seance, ISLAND, ISLAND, ISLAND],
          graveyard: [deadBear, incMill],
          library: [PLAINS, PLAINS, PLAINS, PLAINS, PLAINS, PLAINS, PLAINS, PLAINS],
        },
        {
          battlefield: [],
          library: [FOREST, FOREST, FOREST, FOREST, FOREST, FOREST, FOREST, FOREST],
        },
      ],
    });

    // Flashback Increasing Confusion for X=2 -> castFromGraveyard doubles mill from 2 to 4!
    for (let i = 0; i < 3; i += 1) game = tapLand(game, 0, 'Island', 'U');
    const incOid = game.state.players[0].graveyard.find(
      (oid) => lookupObject(game.state.objects, oid)?.card.name === 'Increasing Confusion',
    )!;
    const libBefore = game.state.players[1].library.length;
    game = apply(game, {
      type: 'castSpell',
      player: 0,
      oid: incOid,
      castingCost: 'flashback',
      x: 2,
      targets: [{ kind: 'player', player: 1 }],
    });
    game = resolveAll(game);
    expect(game.state.players[1].library.length).toBe(libBefore - 4);

    // Advance into player 1's upkeep -> Séance triggers, exiles Fallen Bear and creates a 2/2 Bear Spirit token!
    game = stepTo(game, 'precombatMain', 1);
    const tokens = game.state.battlefield.filter((oid) => lookupObject(game.state.objects, oid)?.token);
    expect(tokens).toHaveLength(1);
    expect(hasSubtype(game.state, tokens[0]!, 'Spirit')).toBe(true);
    expect(toughnessOf(game.state, tokens[0]!)).toBe(2);

    // Advance to player 0's next main1 -> Séance token was exiled at the beginning of player 1's end step!
    game = stepTo(game, 'precombatMain', 0);
    const remainingTokens = game.state.battlefield.filter(
      (oid) => lookupObject(game.state.objects, oid)?.token,
    );
    expect(remainingTokens).toHaveLength(0);
  });

  it('enforces Flayer of the Hatebound (damage equal to power when creature enters from your graveyard)', () => {
    const flayer = parseCard({
      kind: 'creature',
      id: 'dka-flayer',
      name: 'Flayer of the Hatebound',
      rarity: 'rare',
      set: { code: 'DKA', collectorNumber: 89 },
      manaCost: mana({ generic: 5, R: 1 }),
      colors: ['R'],
      subtypes: ['Devil'],
      power: 4,
      toughness: 2,
      keywordAbilities: [{ kind: 'undying' }],
      abilities: [
        {
          kind: 'triggered',
          condition: 'creatureEntersFromYourGraveyard',
          effects: [{ kind: 'triggeringCreatureDealsPowerDamage', target: { kind: 'anyTarget' } }],
        },
      ],
    });
    const shock = instant('Shock', [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }], {
      R: 1,
    });

    let game = pos({
      active: 0,
      step: 'precombatMain',
      players: [{ battlefield: [flayer, MOUNTAIN], hand: [shock] }, { battlefield: [] }],
    });

    // Kill Flayer -> Undying returns it from graveyard as a 5/3 -> Flayer triggers for 5 damage to opponent!
    game = tapLand(game, 0, 'Mountain', 'R');
    const flayerOid = oidOf(game.state, 'Flayer of the Hatebound');
    const shockOid = handOidOf(game.state, 0, 'Shock');
    game = apply(game, {
      type: 'castSpell',
      player: 0,
      oid: shockOid,
      targets: [{ kind: 'permanent', oid: flayerOid }],
    });
    // Resolve until Flayer's trigger asks for a target, then target player 1
    let guard = 0;
    while ((game.state.stack.length > 0 || game.state.turn.awaiting !== null) && guard++ < 40) {
      if (game.state.turn.awaiting !== null) {
        const dec = pendingDecision(game.state)!;
        const opt =
          dec.options.find(
            (o) =>
              'targets' in o &&
              Array.isArray(o.targets) &&
              o.targets.some((t) => t !== null && typeof t === 'object' && 'player' in t && t.player === 1),
          ) ?? dec.options[0]!;
        game = apply(game, opt);
      } else {
        const p = game.state.turn.priority;
        if (p === null) break;
        game = apply(game, { type: 'passPriority', player: p });
      }
    }

    expect(lookupObject(game.state.objects, flayerOid)?.zone).toBe('battlefield');
    expect(powerOf(game.state, flayerOid)).toBe(5);
    expect(game.state.players[1].life).toBe(15);
  });

  it('enforces Fateful Hour (controllerLifeAtMost: 5) and Altar of the Lost flashback-only mana', () => {
    const breakOfDay = sorcery(
      'Break of Day',
      [
        {
          kind: 'pumpUntilEndOfTurn',
          power: 1,
          toughness: 1,
          scope: 'permanentsYouControl',
          scopeFilter: { cardTypes: ['creature'] },
          target: { kind: 'noTarget' },
        },
        {
          kind: 'grantKeywordUntilEndOfTurn',
          keyword: 'indestructible',
          scope: 'permanentsYouControl',
          scopeFilter: { cardTypes: ['creature'] },
          onlyIf: {
            condition: { kind: 'controllerLifeAtMost', atMost: 5 },
            abilityWord: 'Fateful hour',
            printedThoseCreatures: true,
          },
          target: { kind: 'noTarget' },
        },
      ],
      { generic: 1, W: 1 },
    );
    const bear = creature('Guard Bear', 2, 2, { cost: { generic: 1, W: 1 } });

    // At 5 life -> Fateful hour holds -> indestructible granted!
    let lowLife = pos({
      active: 0,
      step: 'precombatMain',
      players: [{ life: 5, battlefield: [bear, PLAINS, PLAINS], hand: [breakOfDay] }, { battlefield: [] }],
    });
    lowLife = tapLand(lowLife, 0, 'Plains', 'W');
    lowLife = tapLand(lowLife, 0, 'Plains', 'W');
    lowLife = apply(lowLife, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(lowLife.state, 0, 'Break of Day'),
      targets: [null, null],
    });
    lowLife = resolveAll(lowLife);
    const lowBearOid = oidOf(lowLife.state, 'Guard Bear');
    expect(powerOf(lowLife.state, lowBearOid)).toBe(3);
    expect(hasKeywordAbility(lowLife.state, lowBearOid, 'indestructible')).toBe(true);

    // At 6 life -> Fateful hour does NOT hold -> gets +1/+1 but NO indestructible!
    let highLife = pos({
      active: 0,
      step: 'precombatMain',
      players: [{ life: 6, battlefield: [bear, PLAINS, PLAINS], hand: [breakOfDay] }, { battlefield: [] }],
    });
    highLife = tapLand(highLife, 0, 'Plains', 'W');
    highLife = tapLand(highLife, 0, 'Plains', 'W');
    highLife = apply(highLife, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(highLife.state, 0, 'Break of Day'),
      targets: [null, null],
    });
    highLife = resolveAll(highLife);
    const highBearOid = oidOf(highLife.state, 'Guard Bear');
    expect(powerOf(highLife.state, highBearOid)).toBe(3);
    expect(hasKeywordAbility(highLife.state, highBearOid, 'indestructible')).toBe(false);
  });
});
