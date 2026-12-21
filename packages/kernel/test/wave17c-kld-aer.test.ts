import { mana, type Card } from '@mtg/dsl';
import {
  abilitiesOf,
  concealedFrom,
  counterCount,
  hasCardType,
  hasKeyword,
  isCreatureObject,
  legalActions,
  lookupObject,
  pendingDecision,
  powerOf,
  scenario,
  toughnessOf,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, MOUNTAIN, PLAINS, SWAMP, creature } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const set = { code: 'W17', collectorNumber: 1 };

const aethersphereHarvester: Card = {
  id: 'w17-harvester',
  name: 'Aethersphere Harvester',
  kind: 'artifact',
  manaCost: mana({ generic: 3 }),
  colors: [],
  supertypes: [],
  subtypes: ['Vehicle'],
  power: 3,
  toughness: 5,
  keywords: ['flying'],
  keywordAbilities: [{ kind: 'crew', power: 1, printedReminder: true, printedLast: true }],
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      printedSourceReference: 'thisVehicle',
      effects: [{ kind: 'getEnergy', amount: 2, printedReminder: true }],
    },
    {
      kind: 'activated',
      cost: { mana: mana({}), tapSelf: false, sacrificeSelf: false, payEnergy: 1 },
      printedSourceReference: 'thisVehicle',
      effects: [
        { kind: 'grantKeywordUntilEndOfTurn', keyword: 'lifelink', target: { kind: 'selfPermanent' } },
      ],
    },
  ],
  effects: [],
  costReduction: null,
  set,
  rarity: 'rare',
};

const fleetwheelCruiser: Card = {
  id: 'w17-cruiser',
  name: 'Fleetwheel Cruiser',
  kind: 'artifact',
  manaCost: mana({ generic: 4 }),
  colors: [],
  supertypes: [],
  subtypes: ['Vehicle'],
  power: 5,
  toughness: 3,
  keywords: ['trample', 'haste'],
  keywordAbilities: [{ kind: 'crew', power: 2, printedReminder: true, printedLast: true }],
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      printedSourceReference: 'thisVehicle',
      effects: [{ kind: 'becomeArtifactCreatureUntilEndOfTurn' }],
    },
  ],
  effects: [],
  costReduction: null,
  set,
  rarity: 'rare',
};

const veteranMotorist: Card = {
  ...creature('Veteran Motorist', 3, 1, { cost: { R: 1, W: 1 } }),
  id: 'w17-motorist',
  subtypes: ['Dwarf', 'Pilot'],
  abilities: [
    { kind: 'triggered', condition: 'selfEnters', effects: [{ kind: 'scry', count: 2 }] },
    {
      kind: 'triggered',
      condition: 'structured',
      event: { kind: 'crewsVehicle' },
      printedSourceReference: 'thisCreature',
      effects: [
        { kind: 'pumpUntilEndOfTurn', power: 1, toughness: 1, target: { kind: 'triggeringCreature' } },
      ],
    },
  ],
};

const depala: Card = {
  ...creature('Depala, Pilot Exemplar', 3, 3, { cost: { generic: 1, R: 1, W: 1 } }),
  id: 'w17-depala',
  supertypes: ['legendary'],
  subtypes: ['Dwarf', 'Pilot'],
  abilities: [
    {
      kind: 'static',
      scope: 'otherCreaturesYouControl',
      subtype: 'Dwarf',
      modification: { kind: 'statBonus', power: 1, toughness: 1 },
    },
    {
      kind: 'static',
      scope: 'permanentsYouControl',
      subtype: 'Vehicle',
      filter: { cardTypes: ['creature'] },
      modification: { kind: 'statBonus', power: 1, toughness: 1 },
    },
    {
      kind: 'triggered',
      condition: 'structured',
      event: { kind: 'taps', subject: { self: true, filter: {} } },
      printedSourceReference: 'cardNameBeforeComma',
      effects: [{ kind: 'payXRevealMatchingToHand', subtypes: ['Dwarf', 'Vehicle'] }],
    },
  ],
};

const windingConstrictor: Card = {
  ...creature('Winding Constrictor', 2, 3, { cost: { B: 1, G: 1 } }),
  id: 'w17-constrictor',
  subtypes: ['Snake'],
  abilities: [
    {
      kind: 'static',
      scope: 'self',
      subtype: null,
      modification: {
        kind: 'addCountersOnControlledPermanents',
        cardTypes: ['artifact', 'creature'],
        extra: 1,
      },
    },
    {
      kind: 'static',
      scope: 'self',
      subtype: null,
      modification: { kind: 'addCountersOnYou', extra: 1 },
    },
  ],
};

const bomatCourier: Card = {
  ...creature('Bomat Courier', 1, 1, { cost: { generic: 1 }, artifact: true }),
  id: 'w17-bomat',
  subtypes: ['Construct'],
  keywords: ['haste'],
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfAttacks',
      effects: [{ kind: 'exileTopCardFaceDownLinked', printedReminder: true }],
    },
    {
      kind: 'activated',
      cost: { mana: mana({ R: 1 }), tapSelf: false, sacrificeSelf: true, discardHand: true },
      printedSourceReference: 'thisCreature',
      effects: [{ kind: 'returnLinkedExileToOwnersHands', printedSourceReference: 'thisCreature' }],
    },
  ],
};

const rishkar: Card = {
  ...creature('Rishkar, Peema Renegade', 2, 2, { cost: { generic: 2, G: 1 } }),
  id: 'w17-rishkar',
  supertypes: ['legendary'],
  subtypes: ['Elf', 'Druid'],
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      printedSourceReference: 'cardNameBeforeCommaEnters',
      effects: [
        {
          kind: 'putCounters',
          counter: 'plusOnePlusOne',
          count: 1,
          target: { kind: 'targetCreature', count: 2 },
        },
      ],
    },
    {
      kind: 'static',
      scope: 'creaturesYouControl',
      subtype: null,
      filter: { anyCounter: true },
      modification: { kind: 'grantManaAbility', produces: ['G'] },
    },
  ],
};

const verdurousGearhulk: Card = {
  ...creature('Verdurous Gearhulk', 4, 4, { cost: { generic: 3, G: 2 }, artifact: true }),
  id: 'w17-gearhulk',
  subtypes: ['Construct'],
  keywords: ['trample'],
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      effects: [
        {
          kind: 'putCounters',
          counter: 'plusOnePlusOne',
          count: 4,
          target: { kind: 'targetCreatureYouControl', anyNumber: true },
          division: { kind: 'asYouChoose' },
        },
      ],
    },
  ],
};

const dieYoung: Card = {
  id: 'w17-die-young',
  name: 'Die Young',
  kind: 'sorcery',
  manaCost: mana({ generic: 1, B: 1 }),
  colors: ['B'],
  supertypes: [],
  subtypes: [],
  keywords: [],
  abilities: [],
  effects: [
    {
      kind: 'payEnergy',
      mode: 'anyAmountTargetStat',
      target: { kind: 'targetCreature' },
      powerPerEnergy: -1,
      toughnessPerEnergy: -1,
      grantEnergyFirst: 2,
      printedReminder: true,
    },
  ],
  costReduction: null,
  set,
  rarity: 'common',
};

const lathnuHellion: Card = {
  ...creature('Lathnu Hellion', 4, 4, { cost: { generic: 2, R: 1 } }),
  id: 'w17-hellion',
  subtypes: ['Hellion'],
  keywords: ['haste'],
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      effects: [{ kind: 'getEnergy', amount: 2, printedReminder: true }],
    },
    {
      kind: 'triggered',
      condition: 'structured',
      event: { kind: 'phase', step: 'end', controller: 'you' },
      effects: [
        {
          kind: 'payEnergy',
          mode: 'unlessSacrificeSelf',
          cost: 2,
          printedSourceReference: 'thisCreature',
        },
      ],
    },
  ],
};

const unlicensedDisintegration: Card = {
  id: 'w17-unlicensed',
  name: 'Unlicensed Disintegration',
  kind: 'instant',
  manaCost: mana({ generic: 1, B: 1, R: 1 }),
  colors: ['B', 'R'],
  supertypes: [],
  subtypes: [],
  keywords: [],
  abilities: [],
  effects: [
    { kind: 'destroyPermanent', target: { kind: 'targetCreature' } },
    {
      kind: 'dealDamage',
      amount: 3,
      target: { kind: 'thatCreaturesController' },
      onlyIf: {
        condition: {
          kind: 'countComparison',
          count: {
            kind: 'filteredCount',
            zone: 'battlefield',
            filter: { cardTypes: ['artifact'] },
            whose: 'you',
          },
          comparison: 'GE',
          threshold: 1,
        },
      },
    },
  ],
  costReduction: null,
  set,
  rarity: 'uncommon',
};

const dwarfAlly: Card = {
  ...creature('Dwarf Scout', 1, 1, { cost: { W: 1 } }),
  id: 'w17-dwarf',
  subtypes: ['Dwarf'],
};

const bear: Card = {
  ...creature('Grizzly Bear', 4, 4, { cost: { generic: 2 } }),
  id: 'w17-bear',
  subtypes: ['Bear'],
};

function resolveAll(start: ReduceResult): ReduceResult {
  let cur = start;
  let guard = 0;
  while ((cur.state.stack.length > 0 || cur.state.turn.awaiting !== null) && guard++ < 40) {
    const dec = pendingDecision(cur.state);
    if (!dec) break;
    if (dec.kind === 'priority') {
      cur = apply(cur, { type: 'passPriority', player: dec.player });
    } else {
      break;
    }
  }
  return cur;
}

describe('wave 17c kernel execution (KLD/AER Vehicles, Energy, Counters & Artifacts)', () => {
  it('crews Vehicles (CR 702.122), fires Veteran Motorist before Crew resolves, buffs via Depala, activates lifelink, and pays X to reveal Dwarves/Vehicles', () => {
    let cur = scenario({
      seed: 'w17c-vehicles',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: aethersphereHarvester, controller: 0 },
        { card: veteranMotorist, controller: 0 },
        { card: depala, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: SWAMP, controller: 1 },
      ],
      libraries: [
        [dwarfAlly, MOUNTAIN, fleetwheelCruiser, PLAINS, PLAINS],
        [SWAMP, SWAMP],
      ],
    });

    const vehicleOid = oidOf(cur.state, 'Aethersphere Harvester');
    const motoristOid = oidOf(cur.state, 'Veteran Motorist');
    const depalaOid = oidOf(cur.state, 'Depala, Pilot Exemplar');

    // Noncreature Vehicle has no creature type yet; Depala buffs Veteran Motorist (+1/+1) to 4/2.
    expect(isCreatureObject(cur.state, vehicleOid)).toBe(false);
    expect(powerOf(cur.state, motoristOid)).toBe(4);
    expect(toughnessOf(cur.state, motoristOid)).toBe(2);

    // Crew Harvester with Veteran Motorist.
    cur = apply(cur, { type: 'crewVehicle', player: 0, oid: vehicleOid, crewOids: [motoristOid] });
    // Veteran Motorist trigger fires above Crew; resolve both.
    cur = resolveAll(cur);
    expect(isCreatureObject(cur.state, vehicleOid)).toBe(true);
    expect(hasCardType(cur.state, vehicleOid, 'artifact')).toBe(true);
    expect(hasKeyword(cur.state, vehicleOid, 'flying')).toBe(true);
    // 3/5 base + 1/1 Veteran Motorist + 1/1 Depala = 5/7!
    expect(powerOf(cur.state, vehicleOid)).toBe(5);
    expect(toughnessOf(cur.state, vehicleOid)).toBe(7);

    // Give p0 1 energy and activate Harvester's Pay {E}: gains lifelink until EOT.
    cur = {
      ...cur,
      state: {
        ...cur.state,
        players: [{ ...cur.state.players[0], energy: 2 }, cur.state.players[1]],
      },
    };
    const lifelinkAct = legalActions(cur.state).find(
      (a) => a.type === 'activateAbility' && a.oid === vehicleOid,
    );
    expect(lifelinkAct).toBeDefined();
    cur = resolveAll(apply(cur, lifelinkAct!));
    expect(hasKeyword(cur.state, vehicleOid, 'lifelink')).toBe(true);
    expect(cur.state.players[0].energy).toBe(1);

    // Crew Harvester again using Depala to trigger payXRevealMatchingToHand with X=3.
    cur = apply(cur, { type: 'crewVehicle', player: 0, oid: vehicleOid, crewOids: [depalaOid] });
    let guard = 0;
    while ((cur.state.stack.length > 0 || cur.state.turn.awaiting !== null) && guard++ < 40) {
      const dec = pendingDecision(cur.state)!;
      if (dec.kind === 'payXReveal') {
        cur = apply(cur, { type: 'payXReveal', player: 0, x: 3 });
      } else if (dec.kind === 'priority') {
        cur = apply(cur, { type: 'passPriority', player: dec.player });
      } else {
        cur = apply(cur, dec.options[0]!);
      }
    }
    const handNames = cur.state.players[0].hand.map((oid) => lookupObject(cur.state.objects, oid)!.card.name);
    expect(handNames).toContain('Dwarf Scout');
    expect(handNames).toContain('Fleetwheel Cruiser');
    expect(handNames).not.toContain('Mountain');
  });

  it('applies Winding Constrictor replacement to permanent counters and player energy counters, Die Young variable pay, and Rishkar any-counter mana grant', () => {
    let cur = scenario({
      seed: 'w17c-constrictor',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: windingConstrictor, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: bear, controller: 1 },
      ],
      hands: [[dieYoung, rishkar], []],
      libraries: [
        [FOREST, FOREST],
        [SWAMP, SWAMP],
      ],
    });

    const constrictorOid = oidOf(cur.state, 'Winding Constrictor');
    const bearOid = oidOf(cur.state, 'Grizzly Bear');
    const dieYoungOid = handOidOf(cur.state, 0, 'Die Young');
    const rishkarOid = handOidOf(cur.state, 0, 'Rishkar, Peema Renegade');

    // Die Young grants {E}{E} -> Winding Constrictor replaces to 3 energy!
    cur = resolveAll(
      apply(cur, {
        type: 'castSpell',
        player: 0,
        oid: dieYoungOid,
        targets: [{ kind: 'permanent', oid: bearOid }],
      }),
    );
    expect(pendingDecision(cur.state)?.kind).toBe('payEnergy');
    expect(cur.state.players[0].energy).toBe(3);
    cur = resolveAll(apply(cur, { type: 'payEnergy', player: 0, amount: 3 }));
    expect(cur.state.players[0].energy).toBeUndefined();
    expect(powerOf(cur.state, bearOid)).toBe(1);
    expect(toughnessOf(cur.state, bearOid)).toBe(1);

    // Rishkar enters with Winding Constrictor out: puts 2 +1/+1 counters instead of 1 and grants {T}: Add {G}.
    cur = apply(cur, { type: 'castSpell', player: 0, oid: rishkarOid, targets: [] });
    cur = resolveAll(cur);
    const rishkarDec = pendingDecision(cur.state)!;
    if (rishkarDec.kind === 'triggerTargets') {
      cur = apply(cur, rishkarDec.options[0]!);
    }
    const rishkarPlural = pendingDecision(cur.state);
    if (rishkarPlural?.kind === 'pluralTargets') {
      const pick = rishkarPlural.options.find(
        (o) =>
          o.type === 'choosePluralTarget' &&
          o.target?.kind === 'permanent' &&
          o.target.oid === constrictorOid,
      );
      expect(pick).toBeDefined();
      cur = apply(cur, pick!);
      const done = pendingDecision(cur.state)!.options.find(
        (o) => o.type === 'choosePluralTarget' && o.target === null,
      );
      expect(done).toBeDefined();
      cur = apply(cur, done!);
    }
    cur = resolveAll(cur);
    expect(counterCount(lookupObject(cur.state.objects, constrictorOid)!.counters, 'plusOnePlusOne')).toBe(2);
    expect(
      abilitiesOf(cur.state, constrictorOid).some(
        (ab) => ab.kind === 'activated' && ab.effects.some((e) => e.kind === 'addMana'),
      ),
    ).toBe(true);
  });

  it('exiles face-down linked cards with Bomat Courier (concealed from both players) and returns them after sacrificing', () => {
    let cur = scenario({
      seed: 'w17c-bomat',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: bomatCourier, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
      hands: [[], []],
      libraries: [
        [PLAINS, SWAMP, FOREST],
        [SWAMP, SWAMP],
      ],
    });

    const bomatOid = oidOf(cur.state, 'Bomat Courier');
    const topCard = cur.state.players[0].library[0]!;

    while (cur.state.turn.step !== 'declareAttackers') {
      const dec = pendingDecision(cur.state)!;
      cur = apply(
        cur,
        dec.kind === 'priority' ? { type: 'passPriority', player: dec.player } : dec.options[0]!,
      );
    }
    cur = apply(cur, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: bomatOid, defender: 1 }],
    });
    cur = resolveAll(cur);
    expect(cur.state.exile).toContain(topCard);
    expect(lookupObject(cur.state.objects, topCard)!.faceDown).toBe(true);
    expect(concealedFrom(cur.state, 0).has(topCard)).toBe(true);
    expect(concealedFrom(cur.state, 1).has(topCard)).toBe(true);

    // Activate Bomat Courier: {R}, Discard your hand, Sacrifice this creature -> returns topCard to hand face up.
    const act = legalActions(cur.state).find((a) => a.type === 'activateAbility' && a.oid === bomatOid);
    expect(act).toBeDefined();
    cur = resolveAll(apply(cur, act!));
    expect(cur.state.players[0].hand).toEqual([topCard]);
    expect(lookupObject(cur.state.objects, topCard)!.faceDown).toBeUndefined();
  });

  it('handles Lathnu Hellion end-step energy toll, Unlicensed Disintegration artifact burn, and Verdurous Gearhulk distribution', () => {
    let cur = scenario({
      seed: 'w17c-hellion-disintegration',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: lathnuHellion, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: bear, controller: 1 },
      ],
      hands: [[unlicensedDisintegration], []],
      libraries: [
        [MOUNTAIN, MOUNTAIN],
        [SWAMP, SWAMP],
      ],
    });

    const hellionOid = oidOf(cur.state, 'Lathnu Hellion');
    const bearOid = oidOf(cur.state, 'Grizzly Bear');
    const udOid = handOidOf(cur.state, 0, 'Unlicensed Disintegration');

    // Cast Unlicensed Disintegration with NO artifact: destroys bear, deals 0 damage to p1.
    cur = resolveAll(
      apply(cur, {
        type: 'castSpell',
        player: 0,
        oid: udOid,
        targets: [{ kind: 'permanent', oid: bearOid }, null],
      }),
    );
    expect(cur.state.battlefield).not.toContain(bearOid);
    expect(cur.state.players[1].life).toBe(20);

    // Move to end step: Lathnu Hellion with 0 energy auto-declines and sacrifices itself.
    while (cur.state.turn.step !== 'end') {
      const dec = pendingDecision(cur.state)!;
      cur = apply(
        cur,
        dec.kind === 'priority' ? { type: 'passPriority', player: dec.player } : dec.options[0]!,
      );
    }
    let guard = 0;
    while ((cur.state.stack.length > 0 || cur.state.turn.awaiting !== null) && guard++ < 20) {
      const dec = pendingDecision(cur.state)!;
      if (dec.kind === 'payEnergy') {
        cur = apply(cur, { type: 'payEnergy', player: 0, amount: 0 });
      } else if (dec.kind === 'priority') {
        cur = apply(cur, { type: 'passPriority', player: dec.player });
      } else {
        cur = apply(cur, dec.options[0]!);
      }
    }
    expect(cur.state.battlefield).not.toContain(hellionOid);

    // Verdurous Gearhulk enters and distributes 4 +1/+1 counters among any number of controlled creatures.
    let gCur = scenario({
      seed: 'w17c-gearhulk',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: dwarfAlly, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      hands: [[verdurousGearhulk], []],
      libraries: [
        [FOREST, FOREST],
        [SWAMP, SWAMP],
      ],
    });
    const dwarfOid = oidOf(gCur.state, 'Dwarf Scout');
    const gearhulkHandOid = handOidOf(gCur.state, 0, 'Verdurous Gearhulk');
    gCur = resolveAll(apply(gCur, { type: 'castSpell', player: 0, oid: gearhulkHandOid, targets: [] }));
    const ghOid = oidOf(gCur.state, 'Verdurous Gearhulk');
    const ghDec = pendingDecision(gCur.state)!;
    if (ghDec.kind === 'triggerTargets') {
      gCur = apply(gCur, ghDec.options[0]!);
    }
    if (pendingDecision(gCur.state)?.kind === 'pluralTargets') {
      const pickDwarf = pendingDecision(gCur.state)!.options.find(
        (o) => o.type === 'choosePluralTarget' && o.target?.kind === 'permanent' && o.target.oid === dwarfOid,
      );
      expect(pickDwarf).toBeDefined();
      gCur = apply(gCur, pickDwarf!);
      const pickGh = pendingDecision(gCur.state)!.options.find(
        (o) => o.type === 'choosePluralTarget' && o.target?.kind === 'permanent' && o.target.oid === ghOid,
      );
      expect(pickGh).toBeDefined();
      gCur = apply(gCur, pickGh!);
      const done = pendingDecision(gCur.state)!.options.find(
        (o) => o.type === 'choosePluralTarget' && o.target === null,
      );
      if (done) gCur = apply(gCur, done);
    }
    while (pendingDecision(gCur.state)?.kind === 'damageAllocation') {
      const allocDec = pendingDecision(gCur.state)!;
      const pick =
        allocDec.options.find((o) => o.type === 'allocateDividedDamage' && o.amount === 1) ??
        allocDec.options[0]!;
      gCur = apply(gCur, pick);
    }
    gCur = resolveAll(gCur);
    const totalCounters =
      counterCount(lookupObject(gCur.state.objects, dwarfOid)!.counters, 'plusOnePlusOne') +
      counterCount(lookupObject(gCur.state.objects, ghOid)!.counters, 'plusOnePlusOne');
    expect(totalCounters).toBe(4);
    expect(
      counterCount(lookupObject(gCur.state.objects, dwarfOid)!.counters, 'plusOnePlusOne'),
    ).toBeGreaterThanOrEqual(1);
    expect(
      counterCount(lookupObject(gCur.state.objects, ghOid)!.counters, 'plusOnePlusOne'),
    ).toBeGreaterThanOrEqual(1);

    // Unlicensed Disintegration WITH an artifact deals 3 damage to target's controller.
    let udCur = scenario({
      seed: 'w17c-ud-artifact',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: aethersphereHarvester, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: bear, controller: 1 },
      ],
      hands: [[unlicensedDisintegration], []],
      libraries: [
        [MOUNTAIN, MOUNTAIN],
        [SWAMP, SWAMP],
      ],
    });
    const udBearOid = oidOf(udCur.state, 'Grizzly Bear');
    const udHandOid = handOidOf(udCur.state, 0, 'Unlicensed Disintegration');
    udCur = resolveAll(
      apply(udCur, {
        type: 'castSpell',
        player: 0,
        oid: udHandOid,
        targets: [{ kind: 'permanent', oid: udBearOid }, null],
      }),
    );
    expect(udCur.state.battlefield).not.toContain(udBearOid);
    expect(udCur.state.players[1].life).toBe(17);
  });
});
