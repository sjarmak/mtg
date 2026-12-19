import { existsSync, globSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import ts from 'typescript';

function uncertain(node: ts.Node): boolean {
  if (ts.isImportEqualsDeclaration(node) || ts.isMetaProperty(node) || ts.isModuleDeclaration(node))
    return true;
  if (
    node.kind === ts.SyntaxKind.ImportKeyword ||
    (ts.isIdentifier(node) && ['eval', 'require'].includes(node.text))
  )
    return true;
  return ts.forEachChild(node, uncertain) === true;
}

function imports(file: string, text: string): string[] | undefined {
  const parsed = ts.createSourceFile(file, text, ts.ScriptTarget.Latest);
  if (!ts.isExternalModule(parsed) || parsed.referencedFiles.length || uncertain(parsed)) return;
  if (
    !('parseDiagnostics' in parsed) ||
    !Array.isArray(parsed.parseDiagnostics) ||
    parsed.parseDiagnostics.length
  )
    return;
  const local: string[] = [];
  for (const statement of parsed.statements) {
    if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) continue;
    const target = statement.moduleSpecifier;
    if (!target) continue;
    if (!ts.isStringLiteral(target)) return;
    if (['@mtg/dsl', '@mtg/engine', 'node:crypto', 'zod'].includes(target.text)) continue;
    if (!target.text.startsWith('.')) return;
    local.push(join(dirname(file), `${target.text}.ts`));
  }
  return local;
}

export function unusedProofModules(src: string): ReadonlySet<string> {
  const manifest = join(src, '../package.json');
  if (!existsSync(manifest)) return new Set();
  const pkg = JSON.parse(readFileSync(manifest, 'utf8')) as { exports?: Record<string, unknown> };
  if (pkg.exports?.['.'] !== './src/index.ts' || Object.keys(pkg.exports).length !== 1) return new Set();
  const files = globSync('**/*.ts', { cwd: src });
  const modules = new Map(files.map((file) => [file, readFileSync(join(src, file), 'utf8')]));
  const reachable = new Set(['index.ts']);
  for (const file of reachable) {
    const text = modules.get(file);
    if (text === undefined) return new Set();
    for (const match of text.matchAll(/['"](\.\.?\/[^'"\n]+)['"]/g)) {
      const path = join(dirname(file), `${match[1]}.ts`);
      if (modules.has(path)) reachable.add(path);
    }
  }
  if (reachable.size === modules.size) return new Set();
  const graph = new Map<string, string[]>();
  for (const [file, text] of modules) {
    if (file.endsWith('.d.ts')) return new Set();
    const edges = imports(file, text);
    if (!edges || edges.some((edge) => !modules.has(edge))) return new Set();
    graph.set(file, edges);
  }
  const used = new Set(['index.ts']);
  for (const file of used) {
    for (const edge of graph.get(file)!) used.add(edge);
  }
  return new Set(files.filter((file) => !used.has(file)));
}
