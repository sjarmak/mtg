import { BASIC_LAND_TYPES, basicLand, parseCard } from '@mtg/dsl';
import {
  availableMana,
  characteristicsOf,
  choose,
  createSession,
  hasCardType,
  hasSubtype,
  humanSeat,
  landProducesOnBattlefield,
  legalActions,
  lookupObject,
  playerOf,
  powerOf,
  reduce,
  replaySession,
  scenario,
  stateFingerprint,
  toughnessOf,
  validateAction,
  type Action,
  type GameSession,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { creature, FOREST } from './cards';
import { handOidOf } from './helpers';

const DRYAD_ARBOR = parseCard({
  id: 'momir-dryad-arbor',
  name: 'Dryad Arbor',
  rarity: 'rare',
  set: { code: 'MOM', collectorNumber: 0 },
  kind: 'creature',
  land: true,
  colors: ['G'],
  manaCost: {},
  supertypes: [],
  subtypes: ['Forest', 'Dryad'],
  keywords: [],
  effects: [],
  abilities: [],
  costReduction: null,
  power: 1,
  toughness: 1,
});

const LLANOWAR_ELVES = creature('Llanowar Elves', 1, 1, {
  cost: { G: 1 },
  subtypes: ['Elf', 'Druid'],
});

const MOMIR_BASICS = BASIC_LAND_TYPES.map((type, index) => basicLand(type, 'MOM', index + 1));
const MOMIR_DECK = MOMIR_BASICS.flatMap((card) => Array.from({ length: 12 }, () => card));
const DECKS = [
  { name: 'You', cards: MOMIR_DECK },
  { name: 'Opponent', cards: MOMIR_DECK },
] as const;
const HUMANS = [humanSeat('You'), humanSeat('Opponent')] as const;

const options = (session: GameSession) => session.pending!.options;

function pick(session: GameSession, match: (action: Action) => boolean): GameSession {
  const index = options(session).findIndex(match);
  expect(index, `${session.state.turn.step}, ${session.pending?.kind}`).toBeGreaterThanOrEqual(0);
  return choose(session, index);
}

function reach(session: GameSession, match: (session: GameSession) => boolean): GameSession {
  for (let i = 0; i < 400; i += 1) {
    if (match(session)) return session;
    session = pick(
      session,
      (action) =>
        action.type === 'keepHand' ||
        action.type === 'passPriority' ||
        action.type === 'discard' ||
        (action.type === 'declareAttackers' && action.attackers.length === 0) ||
        (action.type === 'declareBlockers' && action.blocks.length === 0),
    );
  }
  throw new Error('Did not reach the expected Momir decision');
}

describe('Dryad Arbor in native Momir and kernel play', () => {
  it('selects Dryad Arbor from the MV 0 bucket, obeys summoning sickness, taps for {G}, funds X=1 Momir, and attacks', () => {
    const setup = {
      seed: 'dryad-arbor-momir-mv0',
      decks: DECKS,
      momirPool: [DRYAD_ARBOR, LLANOWAR_ELVES],
    };

    let game = reach(
      createSession(setup, HUMANS),
      (position) =>
        position.state.turn.number === 1 &&
        position.state.turn.active === 0 &&
        position.state.turn.step === 'precombatMain',
    );

    // Turn 1 with zero lands in play: activate Momir at X = 0 to hit Dryad Arbor.
    const x0 = options(game).find((action) => action.type === 'activateMomir' && action.x === 0);
    expect(x0).toBeDefined();
    game = pick(game, (action) => action === x0);
    game = pick(game, (action) => action.type === 'passPriority');
    game = pick(game, (action) => action.type === 'passPriority');

    const created = game.events.filter((event) => event.type === 'tokenCreated');
    expect(created).toHaveLength(1);
    const arborOid = created[0]!.oid;
    const arborObj = lookupObject(game.state.objects, arborOid);
    expect(arborObj?.card.name).toBe('Dryad Arbor');
    expect(arborObj?.zone).toBe('battlefield');
    expect(arborObj?.summoningSick).toBe(true);

    // Live characteristics: both Land and Creature, Forest and Dryad, green 1/1, intrinsic {G}.
    expect(hasCardType(game.state, arborOid, 'land')).toBe(true);
    expect(hasCardType(game.state, arborOid, 'creature')).toBe(true);
    expect(hasSubtype(game.state, arborOid, 'Forest')).toBe(true);
    expect(hasSubtype(game.state, arborOid, 'Dryad')).toBe(true);
    expect(characteristicsOf(game.state, arborOid).colors).toEqual(['G']);
    expect(powerOf(game.state, arborOid)).toBe(1);
    expect(toughnessOf(game.state, arborOid)).toBe(1);
    expect(landProducesOnBattlefield(game.state, arborOid)).toEqual(['G']);

    // CR 302.6: summoning-sick Dryad Arbor cannot tap for {G} on its entry turn.
    expect(availableMana(game.state, 0)).toBe(0);
    expect(
      options(game).some((action) => action.type === 'activateManaAbility' && action.oid === arborOid),
    ).toBe(false);
    expect(
      validateAction(game.state, {
        type: 'activateManaAbility',
        player: 0,
        oid: arborOid,
        color: 'G',
      }),
    ).toContain('not been under your control');

    // Advance to Player 0's next main phase (turn 3): summoning sickness clears.
    game = reach(
      game,
      (position) =>
        position.state.turn.number === 3 &&
        position.state.turn.active === 0 &&
        position.state.turn.step === 'precombatMain',
    );
    expect(lookupObject(game.state.objects, arborOid)?.summoningSick).toBe(false);
    expect(availableMana(game.state, 0)).toBe(1);
    expect(
      options(game).some(
        (action) => action.type === 'activateManaAbility' && action.oid === arborOid && action.color === 'G',
      ),
    ).toBe(true);

    // Tap Dryad Arbor for {G} manually, then spend that {G} to activate Momir at X = 1.
    game = pick(
      game,
      (action) => action.type === 'activateManaAbility' && action.oid === arborOid && action.color === 'G',
    );
    expect(lookupObject(game.state.objects, arborOid)?.tapped).toBe(true);
    expect(playerOf(game.state, 0).pool.G).toBe(1);

    const x1 = options(game).find((action) => action.type === 'activateMomir' && action.x === 1);
    expect(x1).toBeDefined();
    game = pick(game, (action) => action === x1);
    game = pick(game, (action) => action.type === 'passPriority');
    game = pick(game, (action) => action.type === 'passPriority');
    expect(
      game.events
        .filter((event) => event.type === 'tokenCreated')
        .map((event) => lookupObject(game.state.objects, event.oid)?.card.name),
    ).toEqual(['Dryad Arbor', 'Llanowar Elves']);

    // Next turn for Player 0 (turn 5): Dryad Arbor untaps and can attack for 1 damage.
    game = reach(
      game,
      (position) =>
        position.state.turn.number === 5 &&
        position.state.turn.active === 0 &&
        position.pending?.kind === 'declareAttackers',
    );
    const attackWithArbor = options(game).find(
      (action) =>
        action.type === 'declareAttackers' &&
        action.attackers.length === 1 &&
        action.attackers[0]?.oid === arborOid,
    );
    expect(attackWithArbor).toBeDefined();
    game = pick(game, (action) => action === attackWithArbor);
    game = reach(
      game,
      (position) =>
        position.state.turn.number === 5 &&
        position.state.turn.active === 0 &&
        position.state.turn.step === 'postcombatMain',
    );
    expect(playerOf(game.state, 1).life).toBe(23);

    // Deterministic replay reproduces the exact final state.
    const replayed = replaySession(setup, HUMANS, game.choices);
    expect(stateFingerprint(replayed.state)).toBe(stateFingerprint(game.state));
  });

  it('plays Dryad Arbor from hand as a land, refuses casting it as a spell, and gives it summoning sickness', () => {
    const { state } = scenario({
      hands: [[DRYAD_ARBOR, FOREST], [FOREST]],
      step: 'precombatMain',
    });
    const arborOid = handOidOf(state, 0, 'Dryad Arbor');
    const actions = legalActions(state);

    expect(actions.some((action) => action.type === 'playLand' && action.oid === arborOid)).toBe(true);
    expect(actions.some((action) => action.type === 'castSpell' && action.oid === arborOid)).toBe(false);
    expect(
      validateAction(state, {
        type: 'castSpell',
        player: 0,
        oid: arborOid,
        targets: [],
      }),
    ).toBe('lands are played, not cast');

    const played = reduce(state, { type: 'playLand', player: 0, oid: arborOid }).state;
    expect(played.turn.landsPlayed).toBe(1);
    expect(lookupObject(played.objects, arborOid)?.zone).toBe('battlefield');
    expect(lookupObject(played.objects, arborOid)?.summoningSick).toBe(true);
    expect(availableMana(played, 0)).toBe(0);
    expect(
      legalActions(played).some(
        (action) => action.type === 'activateManaAbility' && action.oid === arborOid,
      ),
    ).toBe(false);
  });
});
