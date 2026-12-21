import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createFixtureProvider } from '@mtg/llm';
import type { CritiqueRecord, CritiqueRevision, GenerationReport } from '@mtg/setgen';
import { allocateSlots, formatReport, generateSet, parseBrief } from '@mtg/setgen';
import { scriptedTransport, TEST_BRIEF } from './helpers';

/**
 * What the report says about the one pass that makes a judgment.
 *
 * the flagship set's `report.json` recorded a reviewer that opened "the set
 * does not yet read as the set the brief describes", and in the same file
 * `enforceable: true` and `findings: []`. Nothing read the critique: the
 * enforceable flag counts parses, slots and legality, and one of that run's nine
 * major revisions was reverted with no trace anywhere a reader looks
 * (`mtg-rz5h`).
 *
 * The fix splits authority rather than merging it. The reviewer's per-slot asks
 * are structured and severity-labeled by the reviewer itself, so an ask the set
 * does not carry lands in `findings` as a warning. The reviewer's prose is
 * judgment with no gate behind it, so it is printed in full and labeled
 * unenforced. `enforceable` keeps its own meaning and stops being read as the
 * whole verdict.
 */

const REVERTED_SLOT = 'CB01';
const APPLIED_SLOT = 'CU01';
const ABSENT_SLOT = 'CZ99';

const revisions: readonly CritiqueRevision[] = [
  {
    slotId: APPLIED_SLOT,
    category: 'flavor',
    severity: 'major',
    observation: 'The name repeats the same noun as three other blue cards.',
    instruction: 'Rename it around tide and glass without reusing "Warden".',
  },
  {
    slotId: REVERTED_SLOT,
    category: 'powerLevel',
    severity: 'major',
    observation: 'This body outclasses everything else at its cost.',
    instruction: 'Shrink the creature or raise its cost.',
  },
  {
    slotId: ABSENT_SLOT,
    category: 'cohesion',
    severity: 'major',
    observation: 'The set mints a currency it never lets anyone spend.',
    instruction: 'Print a card that spends a Key.',
  },
  {
    slotId: APPLIED_SLOT,
    category: 'cohesion',
    severity: 'minor',
    observation: 'A minor note that should never spend a regeneration.',
    instruction: 'Consider a different creature type.',
  },
];

async function runWithCritique(): Promise<GenerationReport> {
  const brief = parseBrief(TEST_BRIEF);
  const allocation = allocateSlots(brief);
  const provider = createFixtureProvider({
    dir: mkdtempSync(join(tmpdir(), 'setgen-critique-standing-')),
    record: true,
    delegate: scriptedTransport({
      slots: allocation.slots,
      breakRevisionFor: [REVERTED_SLOT],
      revisions,
    }),
  });
  const result = await generateSet({ provider, brief, flavor: false });
  return result.report;
}

function unresolved(report: GenerationReport) {
  return report.findings.filter((item) => item.code === 'CRITIQUE_UNRESOLVED');
}

describe('a critique ask the set does not carry lands in the findings', () => {
  it('reports the reverted revision and the one that named a slot the set never printed', async () => {
    const report = await runWithCritique();

    const codes = unresolved(report).map((item) => item.slotIds.join(','));
    expect(codes.sort()).toStrictEqual([REVERTED_SLOT, ABSENT_SLOT].sort());
    for (const item of unresolved(report)) expect(item.severity).toBe('warning');

    const reverted = unresolved(report).find((item) => item.slotIds.includes(REVERTED_SLOT));
    expect(reverted?.message).toContain('reverted');
    expect(reverted?.message).toContain('Shrink the creature');

    const absent = unresolved(report).find((item) => item.slotIds.includes(ABSENT_SLOT));
    expect(absent?.message).toContain('dropped');
    expect(absent?.message).toContain('which this set did not print');
  });

  it('says nothing about the revision the set does carry, and nothing about a minor note', async () => {
    const report = await runWithCritique();

    expect(unresolved(report).some((item) => item.slotIds.includes(APPLIED_SLOT))).toBe(false);
    const applied = report.critique.revisions.filter((item) => item.outcome === 'applied');
    expect(applied.map((item) => item.slotId)).toStrictEqual([APPLIED_SLOT]);
    // Four revisions, three of them major: the minor one never becomes a record.
    expect(report.critique.revisions).toHaveLength(3);
  });

  it('records the dropped ask with its reason instead of discarding it', async () => {
    const report = await runWithCritique();

    const dropped = report.critique.revisions.find((item) => item.slotId === ABSENT_SLOT);
    expect(dropped?.outcome).toBe('dropped');
    expect(dropped?.reason).toContain(ABSENT_SLOT);
    expect(dropped?.instruction).toBe('Print a card that spends a Key.');
  });

  it('annotates the run rather than failing it: every deterministic gate still passed', async () => {
    const report = await runWithCritique();

    expect(report.enforceable).toBe(true);
    expect(report.findings.filter((item) => item.severity === 'error')).toStrictEqual([]);
    expect(unresolved(report).length).toBeGreaterThan(0);
  });
});

function reportWithCritique(critique: CritiqueRecord): GenerationReport {
  return {
    setCode: 'XMP',
    setName: 'the flagship set',
    seed: 'seed-1',
    targetSize: 249,
    profile: { name: 'test-profile', version: 1, derivedFrom: 'fixture' },
    slots: 249,
    cardsPrinted: 249,
    authoredCards: 0,
    legalCards: 249,
    attemptsPerSlot: {},
    slotsNeedingRetry: [],
    duplicateEffectsDropped: 0,
    triggerConditions: {
      selfEnters: 0,
      selfMutates: 0,
      selfPutIntoHandFromGraveyard: 0,
      selfAttacks: 0,
      selfDies: 0,
      selfLeavesBattlefield: 0,
      selfPutIntoGraveyardFromBattlefield: 0,
      selfPutIntoGraveyardFromAnywhere: 0,
      youCreatureCardsPutIntoGraveyardFromLibrary: 0,
      enchantedCreatureDies: 0,
      enchantedLandBecomesTapped: 0,
      controlledCreatureDealsCombatDamageToPlayer: 0,
      selfBecomesTarget: 0,
      enchantedCreatureBecomesTarget: 0,
      selfBecomesTargetByOpponent: 0,
      selfDiesNotSacrificed: 0,
      controlledCreatureAttacksAlone: 0,
      selfAttacksAlone: 0,
      selfAndThreeOthersAttack: 0,
      selfAndTwoOthersAttack: 0,
      selfBecomesUntapped: 0,
      selfDealsCombatDamageToCreature: 0,
      beginningOfYourUpkeep: 0,
      beginningOfEachPlayersUpkeep: 0,
      beginningOfEachPlayersDrawStep: 0,
      beginningOfYourEndStep: 0,
      anotherControlledPermanentEnters: 0,
      controlledLandEnters: 0,
      controlledLandSubtypeEnters: 0,
      controlledCreatureEnters: 0,
      controlledCreatureWithPowerFourOrGreaterEnters: 0,
      anotherControlledCreatureSubtypeEnters: 0,
      anotherControlledCreatureEnters: 0,
      anotherCreatureEnters: 0,
      controlledCreatureDies: 0,
      youCastSpell: 0,
      youCastThisSpell: 0,
      youCastSpellTargetingSelf: 0,
      youCastInstantOrSorcery: 0,
      youCastNoncreatureSpell: 0,
      selfDealsCombatDamageToPlayer: 0,
      selfBlocks: 0,
      enchantedCreatureAttacksOrBlocks: 0,
      enchantedCreatureAttacks: 0,
      selfSacrificed: 0,
      selfBlocksCreature: 0,
      selfBlocksOrIsBlockedByGreaterPower: 0,
      selfBlocksOrIsBlockedByCreature: 0,
      youGainLife: 0,
      youDrawCard: 0,
      opponentDrawsCard: 0,
      selfEntersOrAttacks: 0,
      selfTransformsInto: 0,
      selfEntersOrTransformsInto: 0,
      aPlayerCastsWhiteSpell: 0,
      aPlayerCastsBlueSpell: 0,
      aPlayerCastsBlackSpell: 0,
      aPlayerCastsRedSpell: 0,
      aPlayerCastsGreenSpell: 0,
      opponentDealtNoncombatDamage: 0,
      oneOrMoreControlledCreaturesAttack: 0,
      opponentDealtDamageByControlledSource: 0,
      opponentDiscardsCard: 0,
      aPlayerTapsLandForMana: 0,
      selfPlusOnePlusOneCounterRemoved: 0,
      creatureAttacksYouOrPlaneswalkerYouControl: 0,
      selfIsDealtDamage: 0,
      selfBecomesMonstrous: 0,
      selfBecomesRenowned: 0,
      controlledCreatureBecomesRenowned: 0,
      equippedCreatureDealsCombatDamageToPlayer: 0,
      equippedCreatureIsDealtDamage: 0,
      equippedCreatureDies: 0,
      anotherControlledCreatureWithPowerThreeOrGreaterEnters: 0,
      beginningOfEndStep: 0,
      selfIsCycled: 0,
      youExertACreature: 0,
      enchantedPermanentBecomesTapped: 0,
      combatDamageDealtToYouOrPlaneswalkerYouControl: 0,
      opponentDealtDamageBySpellOrPlaneswalkerYouControl: 0,
      selfEntersFromGraveyard: 0,
      selfBecomesBlockedByCreature: 0,
      selfAttacksOrBlocks: 0,
      controlledCreatureAttacks: 0,
      opponentLosesLife: 0,
      controlledCreatureBecomesTargetOfInstantOrSorcerySpell: 0,
      equippedCreatureAttacks: 0,
      enchantedCreatureBecomesTargetOfSpell: 0,
      permanentDealsDamageToYou: 0,
      opponentCastsSpell: 0,
      youSacrificeAnotherPermanent: 0,
      artifactPutIntoOpponentGraveyardFromBattlefield: 0,
      nontokenCreatureDies: 0,
      nontokenCreaturePutIntoYourGraveyardFromBattlefield: 0,
      opponentLandEnters: 0,
      equippedCreatureBecomesBlocked: 0,
      equipmentBecomesUnattached: 0,
      aPlayerCastsInstantOrSorceryTargetingSingleSubtype: 0,
      selfDiesDuringCombat: 0,
      opponentShufflesLibrary: 0,
      enchantedPermanentPutIntoGraveyard: 0,
      beginningOfEnchantedPermanentsControllersUpkeep: 0,
      landWithLinkedExileNameEntersUnderOpponent: 0,
      youTapLandForMana: 0,
      opponentTapsLandForMana: 0,
      landAbilityAddsChosenColorMana: 0,
      youCastPhyrexianSpell: 0,
      youAreDealtDamage: 0,
      youBecomeTargetOfSpell: 0,
      opponentSacrificesNontokenPermanent: 0,
      playerSacrificesCreature: 0,
      playerCastsSpellOfChosenColor: 0,
      creatureWithFlyingAttacks: 0,
      oneOrMoreCreaturesAttack: 0,
      controlledCreatureWithPowerAtMostAttacks: 0,
      controlledSpellOrAbilityCountersSpell: 0,
      cardPutIntoYourGraveyardFromAnywhere: 0,
      cardPutIntoOpponentsGraveyardFromAnywhere: 0,
      controlledSourceDealsDamageToOpponent: 0,
      selfDealsDamageToOpponent: 0,
      controlledCreatureDealsCombatDamageToCreature: 0,
      beginningOfEachOpponentsEndStep: 0,
      beginningOfEachPlayersEndStep: 0,
      enchantedCreatureDealsCombatDamageToPlayer: 0,
      enchantedCreatureIsDealtDamage: 0,
      controlledInstantOrSorcerySameNameInGraveyard: 0,
      enchantedCreatureBlocks: 0,
      enchantedPlayerUpkeep: 0,
      enchantedPlayerCastsInstantOrSorcery: 0,
      aPlayerLosesTheGame: 0,
      subtypeCreatureDealsDamageToYou: 0,
      creatureEntersFromYourGraveyard: 0,
      enchantedPermanentLeavesBattlefield: 0,
      selfPutIntoGraveyardFromLibrary: 0,
      equippedCreatureAttacksAlone: 0,
    },
    retryRounds: [],
    critique,
    archetypes: [],
    findings: [],
    enforceable: true,
    usage: {
      calls: 1,
      failedCalls: 0,
      usage: {
        inputTokens: 0,
        outputTokens: 0,
        cacheCreationInputTokens: 0,
        cacheReadInputTokens: 0,
      },
      costUsd: 0,
      costSource: 'reported',
      durationMs: 1,
    },
    notes: [],
  };
}

const VERDICT = 'The set does not yet read as the set the brief describes.';

describe('the printed report states the critique as an opinion nothing enforces', () => {
  it('prints the reviewer prose that used to reach the JSON and no reader', () => {
    const output = formatReport(
      reportWithCritique({
        ran: true,
        revisions: [],
        critique: {
          cohesion: VERDICT,
          archetypeSupport: 'WG (fuse everything onto one creature): starved.',
          flavorConsistency: 'Names stay inside the stated world.',
          powerOutliers: 'Nothing is outside the Limited power band.',
          revisions: [],
        },
      }),
    );

    expect(output).toContain(VERDICT);
    expect(output).toContain('WG (fuse everything onto one creature): starved.');
    expect(output).toMatch(/critique verdict.*nothing here fails the run/);
  });

  it('scopes the enforceable line to the gates it actually covers', () => {
    const output = formatReport(reportWithCritique({ ran: false, revisions: [] }));
    const line = output.split('\n').find((item) => item.startsWith('enforceable:'));

    expect(line).toBe('enforceable: yes (deterministic gates only; the design critique is not one of them)');
    expect(output).toContain('critique: skipped');
  });

  it('counts the asks the set does not carry beside the ones it does', () => {
    const output = formatReport(
      reportWithCritique({
        ran: true,
        critique: {
          cohesion: VERDICT,
          archetypeSupport: 'starved',
          flavorConsistency: 'fine',
          powerOutliers: 'fine',
          revisions: [],
        },
        revisions: [
          { slotId: 'CU01', category: 'flavor', observation: 'o', instruction: 'i', outcome: 'applied' },
          {
            slotId: 'CB01',
            category: 'powerLevel',
            observation: 'o',
            instruction: 'i',
            outcome: 'reverted',
            reason: 'SLOT_MANA_VALUE_MISS',
          },
        ],
      }),
    );

    expect(output).toContain('critique: 1/2 major revision(s) applied, 1 unresolved');
  });
});
