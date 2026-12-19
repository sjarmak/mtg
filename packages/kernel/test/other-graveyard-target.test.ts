import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, type CardInput } from '@mtg/dsl';
import {
  getObject,
  legalActions,
  pendingDecision,
  reduce,
  reduceAll,
  scenario,
  type GameState,
  type PlayerId,
} from '@mtg/kernel';
import { artifact, instant, lands, MOUNTAIN } from './cards';

const assistant = (): CardInput =>
  ({
    kind: 'creature',
    id: 'tst-workshop-assistant',
    name: 'Workshop Assistant',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 23 },
    manaCost: { generic: 4 },
    colors: [],
    subtypes: ['Construct'],
    artifact: true,
    power: 3,
    toughness: 3,
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfDies',
        printedSourceReference: 'thisCreature',
        effects: [
          {
            kind: 'returnToHand',
            target: {
              kind: 'targetCardInYourGraveyard',
              filter: { cardTypes: ['artifact'] },
              excludeSource: true,
            },
          },
        ],
      },
    ],
  }) as unknown as CardInput;

const killAssistant = (graveyard: ReturnType<typeof artifact>[]): GameState => {
  const bolt = instant('Lightning Blast', [
    { kind: 'dealDamage', amount: 3, target: { kind: 'targetCreature' } },
  ]);
  const start = scenario({
    active: 1,
    battlefield: [
      ...lands(MOUNTAIN, 2).map((c) => ({ card: c, controller: 1 as PlayerId })),
      { card: parseCard(assistant()), controller: 0 },
    ],
    hands: [[], [bolt]],
    graveyards: [graveyard, []],
  }).state;
  let state = reduce(
    start,
    legalActions(start).find((a) => a.type === 'castSpell' && a.targets[0]?.kind === 'permanent')!,
  ).state;
  for (let guard = 0; guard < 12; guard += 1) {
    const decision = pendingDecision(state);
    if (decision === null) break;
    if (decision.kind === 'priority') {
      state = reduceAll(state, [{ type: 'passPriority', player: decision.player }]).state;
    } else {
      const option = legalActions(state)[0];
      if (option === undefined) break;
      state = reduce(state, option).state;
    }
  }
  return state;
};

const handNames = (state: GameState) =>
  state.players[0].hand.map((oid) => getObject(state, oid).card.name).sort();

describe('"return another target artifact card from your graveyard to your hand" (Workshop Assistant)', () => {
  it('prints the Oracle sentence', () => {
    expect(renderOracleText(parseCard(assistant()))).toContain(
      'When this creature dies, return another target artifact card from your graveyard to your hand.',
    );
  });

  it('returns the other artifact and never the dying card itself', () => {
    const done = killAssistant([artifact('Old Gear')]);
    expect(handNames(done)).toEqual(['Old Gear']);
    expect(done.players[0].graveyard.map((oid) => getObject(done, oid).card.name)).toContain(
      'Workshop Assistant',
    );
  });

  it('returns nothing when the dying card is the only artifact card', () => {
    const done = killAssistant([]);
    expect(handNames(done)).toEqual([]);
  });
});
