import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, type CardInput } from '@mtg/dsl';
import {
  beginTrace,
  legalActions,
  moveObject,
  reduce,
  reduceAll,
  scenario,
  type GameState,
  type PlayerId,
} from '@mtg/kernel';
import { artifact, SWAMP } from './cards';
import { oidOf } from './helpers';

const revolt = { kind: 'controllerPermanentLeftThisTurn' };

const scrapCrew = (): CardInput =>
  ({
    kind: 'sorcery',
    id: 'tst-scrap-crew',
    name: 'Scrap Crew',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 1, B: 1 },
    colors: ['B'],
    printedEffectParagraphBreaks: [1],
    effects: [
      { kind: 'destroyPermanent', target: { kind: 'targetArtifactOrEnchantment' } },
      {
        kind: 'gainLife',
        amount: 3,
        target: { kind: 'noTarget' },
        onlyIf: { condition: revolt, abilityWord: 'Revolt' },
      },
    ],
  }) as unknown as CardInput;

function lifeGained(targetName: string, earlierDeparture: boolean): number {
  const base = scenario({
    active: 0,
    battlefield: [
      { card: SWAMP, controller: 0 },
      { card: SWAMP, controller: 0 },
      { card: artifact('Mine Cog'), controller: 0 },
      { card: artifact('Their Cog'), controller: 1 },
      { card: artifact('Spare Cog'), controller: 0 },
    ],
    hands: [[parseCard(scrapCrew())], []],
  }).state;
  const state: GameState = earlierDeparture
    ? moveObject(beginTrace(base), oidOf(base, 'Spare Cog'), 'graveyard').state
    : base;
  const target = oidOf(state, targetName);
  const cast = legalActions(state).find(
    (a) => a.type === 'castSpell' && a.targets[0]?.kind === 'permanent' && a.targets[0].oid === target,
  )!;
  const done = reduceAll(reduce(state, cast).state, [
    { type: 'passPriority', player: 0 as PlayerId },
    { type: 'passPriority', player: 1 as PlayerId },
  ]).state;
  return done.players[0].life - state.players[0].life;
}

describe('"Revolt — If a permanent left the battlefield under your control this turn, you gain 3 life."', () => {
  it('prints on its own line after the destroy', () => {
    expect(renderOracleText(parseCard(scrapCrew()))).toBe(
      'Destroy target artifact or enchantment.\nRevolt — If a permanent left the battlefield under your control this turn, you gain 3 life.',
    );
  });

  it('gains nothing when only an opponent permanent was destroyed', () => {
    expect(lifeGained('Their Cog', false)).toBe(0);
  });

  it('gains 3 when the destroyed artifact was yours (it left under your control before the check)', () => {
    expect(lifeGained('Mine Cog', false)).toBe(3);
  });

  it('gains 3 when one of your permanents left earlier this turn', () => {
    expect(lifeGained('Their Cog', true)).toBe(3);
  });
});
