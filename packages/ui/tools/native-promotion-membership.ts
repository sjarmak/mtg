#!/usr/bin/env -S npx tsx
/**
 * Native-promotion staged membership: stages `<root>/out/reference` through the
 * launcher's own `readSetLibrary` + `stageSetBundles` into `<publicDir>/sets`,
 * then reports, per shard report, which proven identities reached a staged
 * bundle (the `npf` pool and any printing).
 *
 *   npx tsx packages/ui/tools/native-promotion-membership.ts <root> <publicDir> <repoRoot> <report.json>...
 *
 * Point `<publicDir>` at a scratch directory: staging replaces `<publicDir>/sets`.
 */
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { referenceSetCandidates } from './set-candidates';
import { readSetDocument } from './resolve-set';
import { readSetLibrary, stageSetBundles } from './stage-set-bundles';
const [root, publicDir, repoRoot, ...reports] = process.argv.slice(2) as [
  string,
  string,
  string,
  ...string[],
];
const candidates = referenceSetCandidates(root);
const first = readSetDocument(candidates[0]!.path, candidates[0]!.what);
if (!first.ok) throw new Error(first.message);
const library = readSetLibrary(candidates, first);
const staged = await stageSetBundles(library, publicDir, repoRoot);
const setsDir = join(publicDir, 'sets');
const stagedNames = new Map<string, Set<string>>();
for (const stem of readdirSync(setsDir)) {
  const path = join(setsDir, stem, 'set.json');
  if (!existsSync(path)) continue;
  stagedNames.set(
    stem,
    new Set(JSON.parse(readFileSync(path, 'utf8')).cards.map((c: { name: string }) => c.name)),
  );
}
for (const reportPath of reports) {
  const report = JSON.parse(readFileSync(reportPath, 'utf8'));
  const names = [...new Set(report.proven.map((p: { name: string }) => p.name))] as string[];
  const played = new Set(
    report.proven
      .filter((p: { played: string[] }) => p.played.length > 0)
      .map((p: { name: string }) => p.name),
  );
  const where = Object.fromEntries(
    names.map((n) => [n, [...stagedNames].filter(([, s]) => s.has(n)).map(([stem]) => stem)]),
  );
  const unstaged = names.filter((n) => where[n]!.length === 0);
  console.log(
    JSON.stringify({
      report: reportPath,
      provenIdentities: names.length,
      playedProven: played.size,
      stagedIdentities: names.length - unstaged.length,
      unstaged,
      printingMembership: Object.fromEntries(
        Object.entries(where).filter(([, s]) => s.some((x) => !x.startsWith('npf'))),
      ),
    }),
  );
}
console.log(
  JSON.stringify({
    stagedStems: [...stagedNames.keys()],
    refused: library.refused,
    bundles: staged.bundles.length,
    indexKeys: Object.keys(staged.index),
  }),
);
