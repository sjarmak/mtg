import { describe, expect, it } from 'vitest';
import { parseCard, type Card } from '@mtg/dsl';
import {
  abilitiesOf,
  characteristicsOf,
  lookupObject,
  pendingDecision,
  powerOf,
  reduce,
  reduceAll,
  scenario,
  toughnessOf,
  type Action,
  type GameState,
  type ObjectId,
} from '@mtg/kernel';
import { creature, instant, ISLAND, lands } from './cards';
import { handOidOf, oidOf } from './helpers';

const PHANTASMAL_IMAGE = parseCard({
  kind: 'creature',
  id: 'm12-phantasmal-image',
  name: 'Phantasmal Image',
  rarity: 'rare',
  set: { code: 'M12', collectorNumber: 73 },
  manaCost: { generic: 1, U: 1 },
  colors: ['U'],
  subtypes: ['Illusion'],
  power: 0,
  toughness: 0,
  entryReplacement: {
    kind: 'entersAsCopyOfCreature',
    except: {
      addSubtypes: ['Illusion'],
      addTriggeredAbilities: [
        {
          kind: 'triggered',
          condition: 'selfBecomesTarget',
          printedSourceReference: 'thisCreature',
          effects: [{ kind: 'sacrificeSelf', target: { kind: 'selfCreature' } }],
        },
      ],
    },
  },
});

const PLAIN_CLONE = parseCard({
  kind: 'creature',
  id: 'm11-clone',
  name: 'Clone',
  rarity: 'rare',
  set: { code: 'M11', collectorNumber: 49 },
  manaCost: { generic: 1, U: 1 },
  colors: ['U'],
  subtypes: ['Shapeshifter'],
  power: 0,
  toughness: 0,
  entryReplacement: { kind: 'entersAsCopyOfCreature' },
});

const GRIZZLY = creature('Grizzly Bears', 2, 2, { cost: { generic: 2 }, subtypes: ['Bear'] });

const TAPPER = creature('Needle Tapper', 1, 1, {
  cost: { generic: 1 },
  subtypes: ['Human'],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: {}, tapSelf: true },
      effects: [{ kind: 'tapPermanent', target: { kind: 'targetCreature' } }],
    },
  ],
});

const MARSHAL = creature('Frost Marshal', 3, 3, {
  cost: { generic: 3 },
  subtypes: ['Elf', 'Warrior'],
  keywords: ['trample'],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: {}, tapSelf: true },
      effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
    },
  ],
});

const GLANCE = instant('Pinning Glance', [{ kind: 'tapPermanent', target: { kind: 'targetCreature' } }], {
  generic: 1,
});

const PASSES: readonly Action[] = [
  { type: 'passPriority', player: 0 },
  { type: 'passPriority', player: 1 },
];

function setup(copier: Card, battlefield: readonly { card: Card; controller: 0 | 1 }[]): GameState {
  return scenario({
    battlefield: [...battlefield, ...lands(ISLAND, 5).map((card) => ({ card, controller: 0 as const }))],
    hands: [[copier, GLANCE], []],
  }).state;
}

function enterAsCopyOf(
  state: GameState,
  copier: Card,
  source: ObjectId,
): { readonly state: GameState; readonly oid: ObjectId } {
  const cast = reduce(state, {
    type: 'castSpell',
    player: 0,
    oid: handOidOf(state, 0, copier.name),
    targets: [],
  });
  const awaiting = reduceAll(cast.state, PASSES).state;
  const decision = pendingDecision(awaiting);
  const option = decision?.options.find((candidate) => {
    const fields = candidate as unknown as { type?: string; copyOf?: ObjectId | null };
    return fields.type === 'chooseEntryCopy' && fields.copyOf === source;
  });
  if (option === undefined) throw new Error('the entry copy choice did not offer the source');
  const entered = reduce(awaiting, option).state;
  const copy = entered.battlefield.find(
    (oid) => oid !== source && lookupObject(entered.objects, oid)?.card.id === copier.id,
  );
  if (copy === undefined) throw new Error(`${copier.name} did not enter`);
  return { state: entered, oid: copy };
}

function targetWithGlance(state: GameState, target: ObjectId): GameState {
  const cast = reduce(state, {
    type: 'castSpell',
    player: 0,
    oid: handOidOf(state, 0, 'Pinning Glance'),
    targets: [{ kind: 'permanent', oid: target }],
  });
  return reduceAll(cast.state, PASSES).state;
}

function zoneOf(state: GameState, oid: ObjectId): string | undefined {
  return lookupObject(state.objects, oid)?.zone;
}

describe('Phantasmal Image (M12)', () => {
  it('enters as a copy that is also an Illusion, keeping the copied creature otherwise intact', () => {
    const state = setup(PHANTASMAL_IMAGE, [{ card: MARSHAL, controller: 1 }]);
    const marshal = oidOf(state, 'Frost Marshal');
    const { state: entered, oid: image } = enterAsCopyOf(state, PHANTASMAL_IMAGE, marshal);

    expect(characteristicsOf(entered, image)).toMatchObject({
      name: 'Frost Marshal',
      subtypes: ['Elf', 'Warrior', 'Illusion'],
      keywords: ['trample'],
    });
    expect(powerOf(entered, image)).toBe(3);
    expect(toughnessOf(entered, image)).toBe(3);
    expect(abilitiesOf(entered, image)).toEqual([
      ...MARSHAL.abilities,
      expect.objectContaining({ kind: 'triggered', condition: 'selfBecomesTarget' }),
    ]);
  });

  it('is sacrificed when a spell targets it, before that spell resolves', () => {
    const state = setup(PHANTASMAL_IMAGE, [{ card: GRIZZLY, controller: 1 }]);
    const { state: entered, oid: image } = enterAsCopyOf(
      state,
      PHANTASMAL_IMAGE,
      oidOf(state, 'Grizzly Bears'),
    );
    const done = targetWithGlance(entered, image);

    expect(zoneOf(done, image)).toBe('graveyard');
  });

  it('is sacrificed when an activated ability targets it', () => {
    const state = setup(PHANTASMAL_IMAGE, [
      { card: GRIZZLY, controller: 1 },
      { card: TAPPER, controller: 0 },
    ]);
    const { state: entered, oid: image } = enterAsCopyOf(
      state,
      PHANTASMAL_IMAGE,
      oidOf(state, 'Grizzly Bears'),
    );
    const tapper = oidOf(entered, 'Needle Tapper');
    const activated = reduce(entered, {
      type: 'activateAbility',
      player: 0,
      oid: tapper,
      abilityIndex: 0,
      targets: [{ kind: 'permanent', oid: image }],
      sacrifices: [],
    });
    const done = reduceAll(activated.state, PASSES).state;

    expect(zoneOf(done, image)).toBe('graveyard');
  });

  it('leaves the copied creature itself and an ordinary Clone without the exception', () => {
    const state = setup(PLAIN_CLONE, [{ card: GRIZZLY, controller: 1 }]);
    const bears = oidOf(state, 'Grizzly Bears');
    const { state: entered, oid: clone } = enterAsCopyOf(state, PLAIN_CLONE, bears);

    expect(characteristicsOf(entered, clone).subtypes).toEqual(['Bear']);
    expect(abilitiesOf(entered, clone)).toEqual([]);
    const afterOriginalTarget = targetWithGlance(entered, bears);
    expect(zoneOf(afterOriginalTarget, bears)).toBe('battlefield');
    expect(zoneOf(afterOriginalTarget, clone)).toBe('battlefield');
  });

  it('keeps the Illusion type and the targeting trigger when a Clone copies the copy', () => {
    const state = scenario({
      battlefield: [
        { card: GRIZZLY, controller: 1 },
        ...lands(ISLAND, 5).map((card) => ({ card, controller: 0 as const })),
      ],
      hands: [[PHANTASMAL_IMAGE, PLAIN_CLONE, GLANCE], []],
    }).state;
    const imageEntered = enterAsCopyOf(state, PHANTASMAL_IMAGE, oidOf(state, 'Grizzly Bears'));
    const { state: entered, oid: clone } = enterAsCopyOf(imageEntered.state, PLAIN_CLONE, imageEntered.oid);

    expect(characteristicsOf(entered, clone).subtypes).toEqual(['Bear', 'Illusion']);
    expect(zoneOf(targetWithGlance(entered, clone), clone)).toBe('graveyard');
  });
});
