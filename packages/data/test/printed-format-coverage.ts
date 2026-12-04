import { readFileSync } from 'node:fs';
import { expect } from 'vitest';
import { parsePrintedCardCatalog } from '@mtg/printed-card';
import { buildPrintedScriptCoveragePlan } from '@mtg/printed-card/node';
import { FORGE_TOKEN_SCRIPTS_PATH, readForgeScriptArchive } from '../src/printed-card/forge-install';
import { buildPrintedDecisionInventory } from '../src/printed-card/printed-decision-inventory';
import { buildPrintedCompleteCoveragePlan } from '../src/printed-card/printed-coverage-plan';
import contractTable from '../data/printed-controller-contracts-v1.json';
import registry from '../data/printed-formats-v1.json';

const installedAdmissionCards = registry.formats.flatMap((entry) => {
  const admission = JSON.parse(
    readFileSync(
      new URL(`../data/${entry.id}/${entry.admissionDirectory}/admission.json`, import.meta.url),
      'utf8',
    ),
  ) as { cards: { id: string; review: string }[]; unreviewedCostPolicy?: string };
  return admission.cards.map((card) => ({
    ...card,
    computerCosts:
      ['commander-precons', 'scd'].includes(entry.id) && admission.unreviewedCostPolicy === 'computer',
  }));
});

type ExpectedCoverage = Readonly<{
  physicalCards: number;
  scripts: number;
  additionalRefusedScripts?: readonly string[];
}>;

export function expectPrintedCoverageClosed(catalogInputs: unknown[], expected?: ExpectedCoverage): void {
  const archive = readForgeScriptArchive();
  const readScript = (path: string) => {
    const bytes = archive.get(path);
    if (bytes === undefined) throw new Error(`Missing Forge script: ${path}`);
    return bytes;
  };
  const byName = new Map<string, Uint8Array>();
  for (const [, bytes] of [...archive].sort(([left], [right]) => left.localeCompare(right))) {
    const name = /^Name:(.*)$/mu.exec(new TextDecoder().decode(bytes))?.[1]?.trim();
    if (name !== undefined && !byName.has(name)) byName.set(name, bytes);
  }
  const inventory = buildPrintedDecisionInventory(
    catalogInputs,
    readScript,
    (name) => {
      try {
        return readFileSync(`${FORGE_TOKEN_SCRIPTS_PATH}/${name}.txt`);
      } catch {
        return undefined;
      }
    },
    (name) => byName.get(name),
  );
  expect(inventory.residual).toEqual({
    unknownRootSyntax: [],
    unknownDependencySyntax: [],
    missingGeneratedDependencies: [],
  });
  if (expected !== undefined) {
    expect(inventory.summary).toMatchObject({
      physicalCards: expected.physicalCards,
      rootScripts: expected.scripts,
      qualifiedScripts: 0,
    });
  }

  const contractsByFamily = Object.fromEntries(
    contractTable.contracts.flatMap((contract) =>
      contract.decisionFamilies.map((family) => [family, contract.id] as const),
    ),
  );
  const families = new Set(inventory.scripts.flatMap((script) => script.families));
  expect([...families].filter((family) => contractsByFamily[family] === undefined)).toEqual([]);

  const prior = buildPrintedScriptCoveragePlan(catalogInputs, readScript, []);
  const plan = buildPrintedCompleteCoveragePlan(inventory.scripts, prior, {
    controllerContracts: contractsByFamily,
  });
  if (expected !== undefined) expect(plan.scripts).toHaveLength(expected.scripts);
  // Refused costs stay strict-partial, including Commander cards admitted under the computer policy.
  const refused = inventory.scripts
    .filter((script) => script.refusedCostParts.length > 0)
    .map((script) => script.sourceScript.path)
    .sort();
  expect(
    plan.scripts
      .filter((script) => script.review !== 'complete')
      .map((script) => script.sourceScript.path)
      .sort(),
  ).toEqual(refused);
  const cards = catalogInputs.flatMap((input) => parsePrintedCardCatalog(input).cards);
  const catalogCardIds = new Set(cards.map((card) => card.physicalId));
  const refusedForPlay = new Set([...refused, ...(expected?.additionalRefusedScripts ?? [])]);
  const refusedCardIds = new Set(
    cards.filter((card) => refusedForPlay.has(card.forgeScript)).map((card) => card.physicalId),
  );
  expect(
    installedAdmissionCards.filter(
      (card) =>
        catalogCardIds.has(card.id) &&
        (refusedCardIds.has(card.id)
          ? card.review !== 'excluded' && !(card.computerCosts && card.review === 'computer-answered')
          : card.review !== 'reviewed'),
    ),
  ).toEqual([]);
  expect(plan.scripts.flatMap((script) => script.obligations).some((o) => o.proof === 'scenario')).toBe(true);
}
