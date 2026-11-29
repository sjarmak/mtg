import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import type { BotRunInput, InstalledBotResult } from '@mtg/forge-export';
import { createInstalledGameplay } from '../src/legacy-cube-calibration/installed';
import {
  parseLegacyCubeCalibrationArgs,
  planLegacyCubeCampaign,
} from '../src/legacy-cube-calibration/campaign';
import { parsePrintedCardCatalog } from '@mtg/printed-card';

it.each(['unproven', 'passed', 'failed', 'incomplete', 'wrong-bot'] as const)(
  'runs fresh two-seed probes and retains %s outcomes',
  async (probeOutcome) => {
    const out = await mkdtemp(join(tmpdir(), 'mtg-installed-calibration-test-'));
    const calls: BotRunInput[] = [];
    let disposed = false;
    try {
      const catalog = parsePrintedCardCatalog(
        JSON.parse(
          await readFile(
            new URL('../../data/data/legacy-cube-2021-card-catalog-v1.json', import.meta.url),
            'utf8',
          ),
        ) as unknown,
      );
      const options = parseLegacyCubeCalibrationArgs([
        '--out',
        out,
        '--seed',
        'installed',
        '--split',
        'tuning',
        '--policies',
        'power',
      ]);
      const plan = planLegacyCubeCampaign(catalog, options);
      const gameplay = await createInstalledGameplay(options, plan, () => ({
        botFingerprint: 'fixture-exact-binary',
        forgeVersion: 'fixture',
        dispose: () => {
          disposed = true;
        },
        run: async (input: BotRunInput): Promise<InstalledBotResult> => {
          calls.push(input);
          return {
            status: probeOutcome === 'incomplete' ? 'incomplete' : 'completed',
            botFingerprint: probeOutcome === 'wrong-bot' ? 'different-binary' : 'fixture-exact-binary',
            forgeVersion: 'fixture',
            stdout: '',
            stderr: '',
            error: null,
            report: {
              protocolVersion: 2,
              seed: input.seed,
              forgeVersion: 'fixture',
              botFingerprint: 'Default/hybrid-simulation',
              games: input.interaction
                ? []
                : [{ index: 0, winner: 'Beta', turns: 12, outcome: 'win', log: [] }],
              challenges: input.interaction
                ? [
                    {
                      id: input.interaction,
                      variant: input.probeVariant ?? 'default',
                      status:
                        probeOutcome === 'failed'
                          ? 'failed'
                          : input.seed === 43 && probeOutcome === 'unproven'
                            ? 'unproven'
                            : 'passed',
                      evidence: ['actual events'],
                      scriptedChoices: false,
                    },
                  ]
                : [],
            },
          };
        },
      }));
      expect(calls.filter((c) => c.interaction === 'fundamentals').map((c) => c.seed)).toEqual([42, 43]);
      expect(
        calls.filter((c) => c.interaction === 'cheat-threat').map((c) => [c.probeVariant, c.seed]),
      ).toEqual([
        ['show-and-tell', 42],
        ['show-and-tell', 43],
        ['sneak-attack', 42],
        ['sneak-attack', 43],
        ['arcane-artisan', 42],
        ['arcane-artisan', 43],
        ['ilharg', 42],
        ['ilharg', 43],
        ['court-of-bounty', 42],
        ['court-of-bounty', 43],
      ]);
      expect(
        calls.filter((c) => c.interaction === 'spells-density').map((c) => [c.probeVariant, c.seed]),
      ).toEqual([
        ['young-pyromancer', 42],
        ['young-pyromancer', 43],
        ['monastery-mentor', 42],
        ['monastery-mentor', 43],
        ['snapcaster', 42],
        ['snapcaster', 43],
        ['murmuring-mystic', 42],
        ['murmuring-mystic', 43],
        ['talrand', 42],
        ['talrand', 43],
        ['murktide-delve', 42],
        ['murktide-delve', 43],
        ['reveler-discount', 42],
        ['reveler-discount', 43],
        ['spellseeker', 42],
        ['spellseeker', 43],
        ['augur-bolas', 42],
        ['augur-bolas', 43],
        ['swiftspear', 42],
        ['swiftspear', 43],
        ['steam-kin', 42],
        ['steam-kin', 43],
        ['delver', 42],
        ['delver', 43],
        ['gearhulk', 42],
        ['gearhulk', 43],
        ['pteramander', 42],
        ['pteramander', 43],
        ['drc', 42],
        ['drc', 43],
        ['birgi', 42],
        ['birgi', 43],
      ]);
      expect(
        calls.filter((c) => c.interaction === 'graveyard-value').map((c) => [c.probeVariant, c.seed]),
      ).toEqual([
        ['uro-escape', 42],
        ['uro-escape', 43],
        ['bloodghast-landfall', 42],
        ['bloodghast-landfall', 43],
        ['kroxa-escape', 42],
        ['kroxa-escape', 43],
        ['eternal-witness', 42],
        ['eternal-witness', 43],
        ['tasigur-delve', 42],
        ['tasigur-delve', 43],
        ['murktide-delve', 42],
        ['murktide-delve', 43],
        ['reveler-discount', 42],
        ['reveler-discount', 43],
        ['gravecrawler-recast', 42],
        ['gravecrawler-recast', 43],
        ['dread-wanderer', 42],
        ['dread-wanderer', 43],
        ['reveillark', 42],
        ['reveillark', 43],
        ['gutterbones', 42],
        ['gutterbones', 43],
        ['crucible-fetch', 42],
        ['crucible-fetch', 43],
        ['liliana', 42],
        ['liliana', 43],
        ['lavamancer', 42],
        ['lavamancer', 43],
        ['skyclave-shade', 42],
        ['skyclave-shade', 43],
        ['pteramander', 42],
        ['pteramander', 43],
        ['phoenix', 42],
        ['phoenix', 43],
      ]);
      expect(
        calls.filter((c) => c.interaction === 'tokens-wide').map((c) => [c.probeVariant, c.seed]),
      ).toEqual([
        ['honor-souls', 42],
        ['honor-souls', 43],
        ['spear-procession', 42],
        ['spear-procession', 43],
        ['gideon', 42],
        ['gideon', 43],
        ['elesh-procession', 42],
        ['elesh-procession', 43],
        ['hellrider', 42],
        ['hellrider', 43],
        ['earthshaker', 42],
        ['earthshaker', 43],
        ['sublime', 42],
        ['sublime', 43],
        ['paladin-class', 42],
        ['paladin-class', 43],
        ['trostani', 42],
        ['trostani', 43],
      ]);
      expect(
        calls.filter((c) => c.interaction === 'opposition-tokens').map((c) => [c.probeVariant, c.seed]),
      ).toEqual([
        ['opposition-bitterblossom', 42],
        ['opposition-bitterblossom', 43],
        ['glare-ophiomancer', 42],
        ['glare-ophiomancer', 43],
      ]);
      expect(calls.filter((c) => c.interaction === 'equipment').map((c) => [c.probeVariant, c.seed])).toEqual(
        [
          ['wargear-elf', 42],
          ['wargear-elf', 43],
          ['fire-ice-wall', 42],
          ['fire-ice-wall', 43],
          ['batterskull-germ', 42],
          ['batterskull-germ', 43],
          ['jitte-elf', 42],
          ['jitte-elf', 43],
          ['maul-elf', 42],
          ['maul-elf', 43],
          ['feast-famine-wall', 42],
          ['feast-famine-wall', 43],
          ['light-shadow-wall', 42],
          ['light-shadow-wall', 43],
          ['body-mind-wall', 42],
          ['body-mind-wall', 43],
          ['hearth-home-wall', 42],
          ['hearth-home-wall', 43],
          ['kaldra-germ', 42],
          ['kaldra-germ', 43],
          ['greaves-elf', 42],
          ['greaves-elf', 43],
        ],
      );
      expect(
        calls.filter((c) => c.interaction === 'creature-toolbox').map((c) => [c.probeVariant, c.seed]),
      ).toEqual([
        ['primal-command', 42],
        ['primal-command', 43],
        ['birthing-pod', 42],
        ['birthing-pod', 43],
        ['genesis-wave', 42],
        ['genesis-wave', 43],
        ['gsz-toolbox', 42],
        ['gsz-toolbox', 43],
        ['fauna-shaman', 42],
        ['fauna-shaman', 43],
        ['chord', 42],
        ['chord', 43],
        ['turntimber', 42],
        ['turntimber', 43],
        ['tooth-nail', 42],
        ['tooth-nail', 43],
        ['fiend-artisan', 42],
        ['fiend-artisan', 43],
      ]);
      expect(
        calls.filter((c) => c.interaction === 'land-recursion').map((c) => [c.probeVariant, c.seed]),
      ).toEqual([
        ['wasteland-replay', 42],
        ['wasteland-replay', 43],
        ['fetchland-replay', 42],
        ['fetchland-replay', 43],
      ]);
      expect(
        calls.filter((c) => c.interaction === 'upheaval-mana').map((c) => [c.probeVariant, c.seed]),
      ).toEqual([
        ['monolith-rebuild', 42],
        ['monolith-rebuild', 43],
        ['powerstone-rebuild', 42],
        ['powerstone-rebuild', 43],
      ]);
      expect(
        calls.filter((c) => c.interaction === 'lark-value').map((c) => [c.probeVariant, c.seed]),
      ).toEqual([
        ['wrath-reset', 42],
        ['wrath-reset', 43],
        ['evoke-return', 42],
        ['evoke-return', 43],
      ]);
      expect(
        calls.filter((c) => c.interaction === 'gifts-rites').map((c) => [c.probeVariant, c.seed]),
      ).toEqual([
        ['unburial-rites', 42],
        ['unburial-rites', 43],
        ['dread-return', 42],
        ['dread-return', 43],
        ['rites-flashback', 42],
        ['rites-flashback', 43],
      ]);
      expect(
        calls.filter((c) => c.interaction === 'cobra-fetch').map((c) => [c.probeVariant, c.seed]),
      ).toEqual([
        ['misty-thragtusk', 42],
        ['misty-thragtusk', 43],
        ['catacombs-titan', 42],
        ['catacombs-titan', 43],
      ]);
      expect(new Set(calls.flatMap((c) => (c.interaction ? [c.interaction] : []))).size).toBe(21);
      const fundamentals = gameplay.evidence.find((e) => e.interaction === 'fundamentals');
      const reanimation = gameplay.evidence.find((e) => e.interaction === 'reanimate');
      const reanimationCoverage = [
        'Reanimate',
        'Griselbrand',
        'Necromancy',
        'Animate Dead',
        'Dread Return',
        'Makeshift Mannequin',
        'Whip of Erebos',
        'Unburial Rites',
        'Living Death',
        'Recurring Nightmare',
      ];
      expect(reanimation?.coverage).toEqual(reanimationCoverage);
      expect(JSON.parse(await readFile(reanimation!.artifact, 'utf8'))).toHaveProperty(
        'coverage',
        reanimationCoverage,
      );
      expect(fundamentals?.status).toBe(
        probeOutcome === 'passed' ? 'passed' : probeOutcome === 'failed' ? 'failed' : 'unproven',
      );
      expect(gameplay.evidence.some((e) => e.seeds.length === 0 && e.status === 'unproven')).toBe(false);
      const result = await gameplay.play(plan.games[0]!);
      expect(result).toMatchObject({
        status: probeOutcome === 'incomplete' ? 'incomplete' : 'completed',
        winner: 1,
      });
      expect(JSON.parse(await readFile(result.artifact, 'utf8'))).toHaveProperty(
        'result.botFingerprint',
        probeOutcome === 'wrong-bot' ? 'different-binary' : 'fixture-exact-binary',
      );
      expect(await readFile(calls.at(-1)!.deckA, 'utf8')).toContain('[main]');
      await gameplay.dispose();
      expect(disposed).toBe(true);
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  },
);
