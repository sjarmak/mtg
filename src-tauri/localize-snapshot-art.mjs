#!/usr/bin/env node
import { Buffer } from 'node:buffer';
import console from 'node:console';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { clearTimeout, setTimeout } from 'node:timers';
import { URLSearchParams } from 'node:url';
import { parseArgs } from 'node:util';
import process from 'node:process';

const DEFAULT_SNAPSHOT_DIR = join(homedir(), '.mtg-lab', 'native-snapshot');
const DEFAULT_SETS = ['m10', 'm11', 'm12', 'm13', 'm14', 'm15', 'ori', 'dgm', 'som', 'rtr', 'jou', 'scd'];
const SCRYFALL_API_ART_CROP =
  /^https:\/\/api\.scryfall\.com\/cards\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\?(.+)$/i;
const PROBE_URL = 'https://cards.scryfall.io/art_crop/front/a/c/ac754820-343e-4c01-bcfa-89fa5c8c7e1d.jpg';

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function stableFilename(canonicalUrl) {
  const bare = canonicalUrl.split('?')[0] ?? canonicalUrl;
  const hash = createHash('sha256').update(bare).digest('hex').slice(0, 16);
  const ext = bare.toLowerCase().endsWith('.webp') ? '.webp' : '.jpg';
  return `${hash}${ext}`;
}

function toCdnUrl(href) {
  const match = SCRYFALL_API_ART_CROP.exec(href);
  if (match === null) return href;
  const uuid = match[1].toLowerCase();
  const params = new URLSearchParams(match[2]);
  if (params.get('format') !== 'image' || params.get('version') !== 'art_crop') return href;
  const face = params.get('face') === 'back' ? 'back' : 'front';
  return `https://cards.scryfall.io/art_crop/${face}/${uuid[0]}/${uuid[1]}/${uuid}.jpg`;
}

function bareUrl(url) {
  return url.split('?')[0] ?? url;
}

async function probeScryfall() {
  const controller = new globalThis.AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await globalThis.fetch(PROBE_URL, {
      method: 'HEAD',
      signal: controller.signal,
      headers: { 'User-Agent': 'MTG-Lab-Snapshot-Localizer/1.0' },
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function downloadWithRetry(url, attempts = 3) {
  let lastError;
  for (let i = 0; i < attempts; i++) {
    const controller = new globalThis.AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await globalThis.fetch(url, {
        signal: controller.signal,
        headers: { 'User-Agent': 'MTG-Lab-Snapshot-Localizer/1.0' },
      });
      if (res.ok) {
        const bytes = Buffer.from(await res.arrayBuffer());
        if (bytes.length > 0) return bytes;
        lastError = new Error(`empty body for ${url}`);
      } else {
        lastError = new Error(`HTTP ${String(res.status)} for ${url}`);
      }
    } catch (error) {
      lastError = error;
    } finally {
      clearTimeout(timer);
    }
    await new Promise((r) => setTimeout(r, 400 * (i + 1)));
  }
  throw lastError;
}

async function collectCatalogUris(resourcesDir, stem) {
  const formatDir = join(resourcesDir, 'formats', stem);
  const byBare = new Map();
  if (!existsSync(formatDir)) return byBare;

  const walk = async (dir) => {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.name.endsWith('-printed-catalog-v1.json') || entry.name.startsWith('tokens-')) {
        const doc = JSON.parse(await readFile(full, 'utf8'));
        const list = Array.isArray(doc.cards) ? doc.cards : Array.isArray(doc.tokens) ? doc.tokens : [];
        for (const item of list) {
          for (const image of item?.art?.images ?? []) {
            const crop = image?.uris?.art_crop;
            if (typeof crop === 'string' && crop.startsWith('https://')) {
              const bare = bareUrl(crop);
              const existing = byBare.get(bare) ?? new Set();
              existing.add(crop);
              existing.add(bare);
              byBare.set(bare, existing);
            }
          }
        }
      }
    }
  };
  await walk(formatDir);
  return byBare;
}

/**
 * The sets whose art the app needs offline: the defaults plus every official set the snapshot index
 * lists with a native Constructed inventory or native Limited modes, so a new native format never
 * leaves its art remote.
 */
async function nativeSetStems(resourcesDir) {
  const stems = new Set(DEFAULT_SETS);
  const indexPath = join(resourcesDir, 'sets', 'index.json');
  if (existsSync(indexPath)) {
    const index = JSON.parse(await readFile(indexPath, 'utf8'));
    for (const row of index.sets ?? []) {
      if (row.origin !== 'official' || typeof row.stem !== 'string') continue;
      if (row.nativeConstructedInventoryUrl || row.nativeLimitedModes || row.commanderTableUrl) {
        stems.add(row.stem.toLowerCase());
      }
    }
  }
  return [...stems];
}

async function main() {
  const { values } = parseArgs({
    options: {
      snapshot: { type: 'string', default: process.env['MTG_NATIVE_SNAPSHOT'] ?? DEFAULT_SNAPSHOT_DIR },
      sets: { type: 'string' },
      tokens: { type: 'boolean', default: true },
      'no-tokens': { type: 'boolean', default: false },
      'dry-run': { type: 'boolean', default: false },
      probe: { type: 'boolean', default: false },
    },
  });

  if (values.probe) {
    const ok = await probeScryfall();
    console.log(JSON.stringify({ reachable: ok, probeUrl: PROBE_URL }));
    process.exit(ok ? 0 : 2);
  }

  const snapshotDir = resolve(values.snapshot);
  const resourcesDir = join(snapshotDir, 'resources');
  const assetsPath = join(snapshotDir, 'assets.json');

  if (!existsSync(assetsPath) || !existsSync(resourcesDir)) {
    throw new Error(`Native snapshot not found at ${snapshotDir}`);
  }
  const stems =
    values.sets === undefined
      ? await nativeSetStems(resourcesDir)
      : values.sets
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean);

  function localizeArtMap(artMap, stem, aliasByBare, catalogAliases, seenBare, jobs) {
    let updated = false;
    for (const [cardId, href] of Object.entries(artMap)) {
      if (typeof href !== 'string' || !href.startsWith('http')) continue;
      const cdn = toCdnUrl(href);
      const bare = bareUrl(cdn);
      const existingLocal = aliasByBare.get(bare);
      const relPath = existingLocal ?? `sets/${stem}/art/${stableFilename(bare)}`;
      artMap[cardId] = relPath;
      updated = true;
      const aliasKeys = new Set([href, cdn, bare, ...(catalogAliases.get(bare) ?? [])]);
      if (!seenBare.has(bare)) {
        seenBare.add(bare);
        jobs.push({ stem, downloadUrl: cdn, relPath, aliasKeys });
      }
    }
    return updated;
  }

  const assets = JSON.parse(await readFile(assetsPath, 'utf8'));
  const aliases = { ...(assets.printedArtAliases ?? {}) };
  const aliasByBare = new Map();
  for (const [k, v] of Object.entries(aliases)) {
    aliasByBare.set(bareUrl(k), v);
  }

  /** @type {Array<{ stem: string; downloadUrl: string; relPath: string; aliasKeys: Set<string>; artEntry?: { href: string } }>} */
  const jobs = [];
  const artDocs = new Map();
  const cmdTableDocs = new Map();
  const existingCmdTables = new Set();

  for (const stem of stems) {
    const catalogAliases = await collectCatalogUris(resourcesDir, stem);
    const seenBare = new Set();

    // 1. Set art.json entries (cards)
    const artJsonRel = `sets/${stem}/art.json`;
    const artJsonPath = join(resourcesDir, artJsonRel);
    if (existsSync(artJsonPath)) {
      const doc = JSON.parse(await readFile(artJsonPath, 'utf8'));
      artDocs.set(stem, { rel: artJsonRel, path: artJsonPath, doc });
      for (const variants of Object.values(doc.art ?? {})) {
        for (const entry of variants) {
          if (typeof entry?.href !== 'string' || !entry.href.startsWith('http')) continue;
          const cdn = toCdnUrl(entry.href);
          const bare = bareUrl(cdn);
          const existingLocal = aliasByBare.get(bare);
          const relPath = existingLocal ?? `sets/${stem}/art/${stableFilename(bare)}`;
          const aliasKeys = new Set([entry.href, cdn, bare, ...(catalogAliases.get(bare) ?? [])]);
          entry.href = relPath;
          if (!seenBare.has(bare)) {
            seenBare.add(bare);
            jobs.push({ stem, downloadUrl: cdn, relPath, aliasKeys });
          }
        }
      }
    }

    // 1c. Commander table art and backArt map entries (sets/<stem>/commander-table.json)
    const cmdTableRel = `sets/${stem}/commander-table.json`;
    const cmdTablePath = join(resourcesDir, cmdTableRel);
    if (existsSync(cmdTablePath)) {
      existingCmdTables.add(cmdTableRel);
      const cmdTable = JSON.parse(await readFile(cmdTablePath, 'utf8'));
      let cmdTableUpdated = false;
      if (cmdTable.art && typeof cmdTable.art === 'object') {
        cmdTableUpdated =
          localizeArtMap(cmdTable.art, stem, aliasByBare, catalogAliases, seenBare, jobs) || cmdTableUpdated;
      }
      if (cmdTable.backArt && typeof cmdTable.backArt === 'object') {
        cmdTableUpdated =
          localizeArtMap(cmdTable.backArt, stem, aliasByBare, catalogAliases, seenBare, jobs) ||
          cmdTableUpdated;
      }
      if (cmdTableUpdated && !values['dry-run']) {
        cmdTableDocs.set(cmdTableRel, { rel: cmdTableRel, path: cmdTablePath, doc: cmdTable });
      }
    }

    // 1b. Native constructed inventory entries (read-only; preserves qualification SHA-256)
    const invPath = join(resourcesDir, `sets/${stem}/native-constructed-inventory.json`);
    if (existsSync(invPath)) {
      const inv = JSON.parse(await readFile(invPath, 'utf8'));
      for (const format of inv.formats ?? []) {
        for (const deck of format.decks ?? []) {
          for (const card of deck.cards ?? []) {
            for (const image of card?.art?.images ?? []) {
              const crop = image?.uris?.art_crop;
              if (typeof crop !== 'string' || !crop.startsWith('https://')) continue;
              const cdn = toCdnUrl(crop);
              const bare = bareUrl(cdn);
              if (seenBare.has(bare)) continue;
              seenBare.add(bare);
              const existingLocal = aliasByBare.get(bare);
              const relPath = existingLocal ?? `sets/${stem}/art/${stableFilename(bare)}`;
              const aliasKeys = new Set([crop, cdn, bare, ...(catalogAliases.get(bare) ?? [])]);
              jobs.push({ stem, downloadUrl: cdn, relPath, aliasKeys });
            }
          }
        }
      }
    }

    // 2. Official token sheet entries (formats/<stem>/tokens-*.json)
    const formatDir = join(resourcesDir, 'formats', stem);
    if (existsSync(formatDir)) {
      const files = await readdir(formatDir);
      for (const file of files) {
        if (!file.startsWith('tokens-') || !file.endsWith('.json')) continue;
        const sheet = JSON.parse(await readFile(join(formatDir, file), 'utf8'));
        for (const tok of sheet.tokens ?? []) {
          for (const image of tok?.art?.images ?? []) {
            const crop = image?.uris?.art_crop;
            if (typeof crop !== 'string' || !crop.startsWith('https://')) continue;
            const bare = bareUrl(crop);
            if (seenBare.has(bare)) continue;
            seenBare.add(bare);
            const existingLocal = aliasByBare.get(bare);
            const relPath = existingLocal ?? `sets/${stem}/art/${stableFilename(bare)}`;
            const aliasKeys = new Set([crop, bare, ...(catalogAliases.get(bare) ?? [])]);
            jobs.push({ stem, downloadUrl: crop, relPath, aliasKeys });
          }
        }
      }
    }
  }


  // 3d. Jumpstart Half-Deck bundle art (read-only bundle URIs -> offline aliases)
  const jumpstartBundlePath = join(repoRoot, 'packages/ui/src/lab/jumpstart-bundle.json');
  if (existsSync(jumpstartBundlePath)) {
    const jumpstart = JSON.parse(await readFile(jumpstartBundlePath, 'utf8'));
    const seenJumpstart = new Set(jobs.map((job) => bareUrl(job.downloadUrl)));
    for (const crop of [...Object.values(jumpstart.art ?? {}), ...Object.values(jumpstart.backArt ?? {})]) {
      if (typeof crop !== 'string' || !crop.startsWith('https://')) continue;
      const cdn = toCdnUrl(crop);
      const bare = bareUrl(cdn);
      if (seenJumpstart.has(bare)) continue;
      seenJumpstart.add(bare);
      const existingLocal = aliasByBare.get(bare);
      const relPath = existingLocal ?? `sets/jumpstart/art/${stableFilename(bare)}`;
      const aliasKeys = new Set([crop, cdn, bare]);
      jobs.push({ stem: 'jumpstart', downloadUrl: cdn, relPath, aliasKeys });
    }
  }

  // 4. Unified official token sheet + full token localization across all formats & DSL/Momir producers
  const includeTokens = values.tokens && !values['no-tokens'];
  let unifiedTokenDoc = null;
  if (includeTokens) {
    const { tokenCard } = await import('@mtg/dsl');
    const { parsePrintedTokenPrintings } = await import('@mtg/printed-card');
    const { OFFICIAL_TOKENS_URL, tokenPrintingArt } = await import('../packages/ui/src/lab/token-art.ts');

    const sheetPaths = [];
    const unifiedPath = join(resourcesDir, OFFICIAL_TOKENS_URL);
    if (existsSync(unifiedPath)) sheetPaths.push(unifiedPath);
    const lcPath = join(resourcesDir, 'legacy-cube-2021-token-printings-v1.json');
    if (existsSync(lcPath)) sheetPaths.push(lcPath);
    const formatsRoot = join(resourcesDir, 'formats');
    if (existsSync(formatsRoot)) {
      const formatDirs = (await readdir(formatsRoot, { withFileTypes: true }))
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
        .sort();
      for (const dir of formatDirs) {
        const files = (await readdir(join(formatsRoot, dir)))
          .filter((f) => f.startsWith('tokens-') && f.endsWith('.json'))
          .sort();
        for (const f of files) sheetPaths.push(join(formatsRoot, dir, f));
      }
    }

    const setMetaByCode = new Map();
    const tokenByPhysicalId = new Map();
    let engine = { name: 'forge', version: '2.0.14' };
    for (const sheetPath of sheetPaths) {
      const parsed = parsePrintedTokenPrintings(JSON.parse(await readFile(sheetPath, 'utf8')));
      engine = parsed.engine;
      for (const s of parsed.sets) {
        if (!setMetaByCode.has(s.code)) setMetaByCode.set(s.code, s);
      }
      for (const t of parsed.tokens) {
        if (!tokenByPhysicalId.has(t.physicalId)) tokenByPhysicalId.set(t.physicalId, t);
      }
    }

    // Check every createToken spec across compiled Momir + all official DSL sets
    const collectCreateTokens = (cards) => {
      const specs = [];
      const walk = (node) => {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) {
          for (const item of node) walk(item);
          return;
        }
        if (node.kind === 'createToken' && node.token) specs.push(node.token);
        for (const v of Object.values(node)) walk(v);
      };
      walk(cards);
      return specs;
    };

    const producerSpecs = [];
    if (existsSync(jumpstartBundlePath)) {
      const jumpstart = JSON.parse(await readFile(jumpstartBundlePath, 'utf8'));
      if (Array.isArray(jumpstart.cards)) {
        producerSpecs.push(...collectCreateTokens(jumpstart.cards));
      }
    }
    const setsRoot = join(resourcesDir, 'sets');
    if (existsSync(setsRoot)) {
      const setDirs = (await readdir(setsRoot, { withFileTypes: true }))
        .filter((d) => d.isDirectory() && d.name !== 'dcc' && d.name !== 'xmp')
        .map((d) => d.name)
        .sort();
      for (const s of setDirs) {
        for (const fname of ['set.json', 'native-limited-set.json', 'native-constructed-set.json']) {
          const p = join(setsRoot, s, fname);
          if (!existsSync(p)) continue;
          const doc = JSON.parse(await readFile(p, 'utf8'));
          if (Array.isArray(doc.cards)) producerSpecs.push(...collectCreateTokens(doc.cards));
        }
        const cmdPath = join(setsRoot, s, 'commander-table.json');
        if (existsSync(cmdPath)) {
          const doc = JSON.parse(await readFile(cmdPath, 'utf8'));
          for (const deck of doc.decks ?? []) {
            if (deck.commander) producerSpecs.push(...collectCreateTokens([deck.commander]));
            if (Array.isArray(deck.alternativeCommanders)) {
              producerSpecs.push(...collectCreateTokens(deck.alternativeCommanders));
            }
            if (Array.isArray(deck.cards)) producerSpecs.push(...collectCreateTokens(deck.cards));
          }
        }
      }
    }

    const fetchScryfallToken = async (dslTok) => {
      const words = dslTok.name.trim().split(/\s+/u).filter(Boolean);
      const queries = [`is:token !"${dslTok.name}"`, `t:token "${dslTok.name}"`];
      if (words.length > 1) {
        queries.push(`is:token ${words.map((w) => `t:${w}`).join(' ')}`);
        queries.push(`is:token !"${words.at(-1)}"`);
      }
      let candidates = [];
      for (const rawQuery of queries) {
        const url = `https://api.scryfall.com/cards/search?q=${encodeURIComponent(rawQuery)}&unique=prints`;
        let body = null;
        for (let attempt = 0; attempt < 3; attempt++) {
          const res = await globalThis.fetch(url, {
            headers: { 'User-Agent': 'MTG-Lab-Snapshot-Localizer/1.0', Accept: 'application/json' },
          });
          if (res.ok) {
            body = await res.json();
            break;
          }
          if (res.status === 404) break;
          await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
        }
        candidates = (body?.data ?? []).filter(
          (c) =>
            typeof c?.type_line === 'string' &&
            /^Token\b/u.test(c.type_line) &&
            typeof c?.image_uris?.art_crop === 'string' &&
            typeof c?.set === 'string' &&
            /^t[a-z0-9]+$/i.test(c.set) &&
            typeof c?.id === 'string' &&
            typeof c?.oracle_id === 'string',
        );
        if (candidates.length > 0) break;
        await new Promise((r) => setTimeout(r, 250));
      }
      if (candidates.length === 0) return null;
      const colorKey = [...(dslTok.colors ?? [])].sort().join('');
      const wantCreature = dslTok.kind === 'creature';
      let narrowed = candidates;
      const byColor = narrowed.filter((c) => [...(c.colors ?? [])].sort().join('') === colorKey);
      if (byColor.length > 0) narrowed = byColor;
      const byKind = narrowed.filter((c) => /\bCreature\b/i.test(c.type_line) === wantCreature);
      if (byKind.length > 0) narrowed = byKind;
      if (wantCreature) {
        const byPt = narrowed.filter(
          (c) =>
            String(c.power ?? '') === String(dslTok.power) &&
            String(c.toughness ?? '') === String(dslTok.toughness),
        );
        if (byPt.length > 0) narrowed = byPt;
      }
      const chosen = narrowed[0];
      const setCode = chosen.set.toUpperCase();
      const posNum = Number.parseInt(String(chosen.collector_number ?? '1').replace(/\D/g, ''), 10) || 1;
      const paddedPos = String(posNum).padStart(4, '0');
      const physicalId = `${chosen.set.toLowerCase()}-token:${paddedPos}:${chosen.id}`;
      const WUBRG = ['W', 'U', 'B', 'R', 'G'];
      const colors = WUBRG.filter((c) => (chosen.colors ?? []).includes(c));
      const oracleText = typeof chosen.oracle_text === 'string' ? chosen.oracle_text : '';
      const observedNames = [...new Set([`${chosen.name} Token`, `${dslTok.name} Token`])];
      return {
        setMeta: {
          code: setCode,
          sourceUrl: `https://api.scryfall.com/cards/${chosen.id}`,
          sourceSha256: sha256(Buffer.from(JSON.stringify(chosen))),
          fetchedAt: new Date().toISOString(),
        },
        printing: {
          physicalId,
          position: posNum,
          setCode,
          name: chosen.name,
          observedNames,
          oracleId: chosen.oracle_id,
          scryfallId: chosen.id,
          typeLine: chosen.type_line,
          power: chosen.power ?? null,
          toughness: chosen.toughness ?? null,
          loyalty: chosen.loyalty ?? null,
          colors,
          faces: [
            {
              name: chosen.name,
              manaCost: chosen.mana_cost && chosen.mana_cost.length > 0 ? chosen.mana_cost : null,
              typeLine: chosen.type_line,
              oracleText,
              power: chosen.power ?? null,
              toughness: chosen.toughness ?? null,
              loyalty: chosen.loyalty ?? null,
              colors,
            },
          ],
          art: {
            status: 'available',
            source: 'scryfall',
            scryfallId: chosen.id,
            images: [{ face: null, uris: { art_crop: chosen.image_uris.art_crop } }],
          },
        },
      };
    };

    const checkedMissingKeys = new Set();
    for (const spec of producerSpecs) {
      const tc = tokenCard(spec);
      const currentList = [...tokenByPhysicalId.values()];
      if (tokenPrintingArt(tc, currentList, 'official') !== null) continue;
      const dedupeKey = `${tc.name}|${tc.kind}|${[...tc.colors].sort().join('')}|${tc.kind === 'creature' ? `${tc.power}/${tc.toughness}` : ''}`;
      if (checkedMissingKeys.has(dedupeKey)) continue;
      checkedMissingKeys.add(dedupeKey);
      if (!values['dry-run']) {
        const fetched = await fetchScryfallToken(tc);
        await new Promise((r) => setTimeout(r, 120));
        if (fetched !== null) {
          if (!setMetaByCode.has(fetched.setMeta.code))
            setMetaByCode.set(fetched.setMeta.code, fetched.setMeta);
          if (!tokenByPhysicalId.has(fetched.printing.physicalId)) {
            tokenByPhysicalId.set(fetched.printing.physicalId, fetched.printing);
            console.log(
              `Added missing official token from Scryfall: ${fetched.printing.name} (${fetched.printing.setCode})`,
            );
          } else {
            const existing = tokenByPhysicalId.get(fetched.printing.physicalId);
            const mergedNames = [
              ...new Set([...(existing.observedNames ?? []), ...(fetched.printing.observedNames ?? [])]),
            ];
            tokenByPhysicalId.set(fetched.printing.physicalId, { ...existing, observedNames: mergedNames });
            console.log(`Added observed token alias for ${existing.name} (${existing.setCode}): ${tc.name}`);
          }
        } else {
          console.warn(`Could not find Scryfall official token for: ${dedupeKey}`);
        }
      }
    }

    if (tokenByPhysicalId.size > 0) {
      unifiedTokenDoc = parsePrintedTokenPrintings({
        schemaVersion: 1,
        sets: [...setMetaByCode.values()].sort((a, b) => a.code.localeCompare(b.code)),
        engine,
        tokens: [...tokenByPhysicalId.values()].sort((a, b) => a.physicalId.localeCompare(b.physicalId)),
      });

      const seenAll = new Set(jobs.map((job) => bareUrl(job.downloadUrl)));
      const allowedTokenReuse = new RegExp(
        `^sets/(?:${[...stems, 'momir', 'battle-box', 'jumpstart', 'tokens'].join('|')})/art/`,
      );
      for (const tok of unifiedTokenDoc.tokens) {
        for (const image of tok?.art?.images ?? []) {
          const crop = image?.uris?.art_crop;
          if (typeof crop !== 'string' || !crop.startsWith('https://')) continue;
          const cdn = toCdnUrl(crop);
          const bare = bareUrl(cdn);
          if (seenAll.has(bare)) continue;
          seenAll.add(bare);
          const existingLocal = aliasByBare.get(bare);
          const relPath =
            existingLocal && allowedTokenReuse.test(existingLocal)
              ? existingLocal
              : `sets/tokens/art/${stableFilename(bare)}`;
          const aliasKeys = new Set([crop, cdn, bare]);
          jobs.push({ stem: 'tokens', downloadUrl: cdn, relPath, aliasKeys });
        }
      }
    }
  }

  const toFetch = jobs.filter((job) => !existsSync(join(resourcesDir, job.relPath)));
  console.log(
    JSON.stringify(
      {
        snapshotDir,
        sets: stems,
        totalArtTargets: jobs.length,
        alreadyLocal: jobs.length - toFetch.length,
        toDownload: toFetch.length,
        dryRun: values['dry-run'],
      },
      null,
      2,
    ),
  );

  if (values['dry-run']) return;

  if (toFetch.length > 0) {
    const reachable = await probeScryfall();
    if (!reachable) {
      console.error('cards.scryfall.io is currently unreachable; snapshot left unchanged.');
      process.exit(2);
    }
  }

  // Download missing images politely (concurrency 4, 120ms spacing)
  const queue = [...toFetch];
  let downloaded = 0;
  const worker = async () => {
    while (queue.length > 0) {
      const job = queue.shift();
      if (!job) break;
      const dest = join(resourcesDir, job.relPath);
      await mkdir(join(resourcesDir, `sets/${job.stem}/art`), { recursive: true });
      const bytes = await downloadWithRetry(job.downloadUrl);
      await writeFile(dest, bytes);
      downloaded++;
      if (downloaded % 25 === 0 || downloaded === toFetch.length) {
        console.log(`Downloaded ${String(downloaded)}/${String(toFetch.length)} images...`);
      }
      await new Promise((r) => setTimeout(r, 120));
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));

  // Update sets/<stem>/art.json
  const touchedFiles = new Set();
  for (const job of jobs) {
    touchedFiles.add(job.relPath);
    for (const key of job.aliasKeys) {
      aliases[key] = job.relPath;
    }
  }
  for (const { rel, path, doc } of artDocs.values()) {
    await writeFile(path, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
    touchedFiles.add(rel);
  }
  for (const { rel, path, doc } of cmdTableDocs.values()) {
    await writeFile(path, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
    touchedFiles.add(rel);
  }
  if (unifiedTokenDoc !== null) {
    const { OFFICIAL_TOKENS_URL } = await import('../packages/ui/src/lab/token-art.ts');
    const unifiedPath = join(resourcesDir, OFFICIAL_TOKENS_URL);
    await writeFile(unifiedPath, `${JSON.stringify(unifiedTokenDoc, null, 2)}\n`, 'utf8');
    touchedFiles.add(OFFICIAL_TOKENS_URL);
  }

  // Refresh sha256 entries in assets.json
  const fileMap = new Map((assets.files ?? []).map((entry) => [entry.path, entry.sha256]));
  for (const rel of existingCmdTables) {
    if (fileMap.has(rel)) {
      touchedFiles.add(rel);
    }
  }
  for (const rel of touchedFiles) {
    const bytes = await readFile(join(resourcesDir, rel));
    fileMap.set(rel, sha256(bytes));
  }
  assets.files = [...fileMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([path, hash]) => ({ path, sha256: hash }));
  assets.printedArtAliases = Object.fromEntries(
    Object.entries(aliases).sort(([a], [b]) => a.localeCompare(b)),
  );

  await writeFile(assetsPath, `${JSON.stringify(assets, null, 2)}\n`, 'utf8');
  console.log(
    JSON.stringify(
      {
        status: 'ok',
        downloaded,
        totalFiles: assets.files.length,
        totalAliases: Object.keys(assets.printedArtAliases).length,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
