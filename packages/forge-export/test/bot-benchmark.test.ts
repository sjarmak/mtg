import { describe, expect, it } from 'vitest';
import {
  parseBotBenchmarkReport,
  validateBotRun,
  botCommandArgs,
  parseRequestedBotReport,
  BOT_REPORT_PREFIX,
} from '../src/bot-benchmark-protocol';
import { botProbeCoverage, botProbeVariants } from '../src/bot-probe-coverage';

const report = {
  protocolVersion: 2,
  forgeVersion: 'installed-forge',
  botFingerprint: 'Default/hybrid-simulation',
  seed: 42,
  games: [{ index: 0, winner: 'Alpha', turns: 12, outcome: 'AllOpponentsLost', log: ['combat'] }],
  challenges: [],
};

describe('installed Forge bot protocol', () => {
  it('rejects missing, duplicated, wrong-seed, wrong-mode, and failed game reports', () => {
    const run = validateBotRun({ deckA: 'a', deckB: 'b', seed: 42 });
    const line = BOT_REPORT_PREFIX + JSON.stringify(report);
    expect(parseRequestedBotReport(line, run)).toEqual(report);
    for (const text of ['', `${line}\n${line}`, BOT_REPORT_PREFIX + '{invalid']) {
      expect(() => parseRequestedBotReport(text, run)).toThrow();
    }
    for (const altered of [
      { ...report, seed: 43 },
      { ...report, botFingerprint: 'Default/full-simulation' },
      { ...report, games: [] },
      { ...report, games: [{ ...report.games[0], outcome: 'ERROR: rules failure' }] },
      { ...report, games: [{ ...report.games[0], outcome: 'no outcome' }] },
    ])
      expect(() => parseRequestedBotReport(BOT_REPORT_PREFIX + JSON.stringify(altered), run)).toThrow();
    const probe = {
      ...report,
      games: [],
      challenges: [
        { id: 'reanimate', variant: 'default', status: 'unproven', evidence: [], scriptedChoices: false },
      ],
    };
    expect(
      parseRequestedBotReport(BOT_REPORT_PREFIX + JSON.stringify(probe), {
        ...run,
        interaction: 'reanimate',
      }),
    ).toEqual(probe);
    expect(() =>
      parseRequestedBotReport(BOT_REPORT_PREFIX + JSON.stringify(probe), {
        ...run,
        interaction: 'blink-etb',
      }),
    ).toThrow();
    expect(() =>
      parseRequestedBotReport(BOT_REPORT_PREFIX + JSON.stringify(probe), {
        ...run,
        interaction: 'reanimate',
        probeVariant: 'alternate',
      }),
    ).toThrow();
    expect(() => parseRequestedBotReport(BOT_REPORT_PREFIX + JSON.stringify(probe), run)).toThrow();
  });
  it('validates actual results, finite coordinates, and bounded invocations', () => {
    expect(parseBotBenchmarkReport(JSON.stringify(report))).toEqual(report);
    expect(() =>
      parseBotBenchmarkReport(
        JSON.stringify({ ...report, games: [{ ...report.games[0], winner: 'invented' }] }),
      ),
    ).toThrow();
    expect(() => validateBotRun({ deckA: 'a', deckB: 'b', seed: NaN })).toThrow();
    expect(() => validateBotRun({ deckA: 'a', deckB: 'b', seed: -1 })).toThrow();
    expect(() => validateBotRun({ deckA: 'a', deckB: 'b', seed: 1, timeoutMs: 0 })).toThrow();
    expect(() => validateBotRun({ deckA: 'a', deckB: 'b', seed: 42, probeVariant: 'default' })).toThrow();
    expect(
      validateBotRun({
        deckA: 'a',
        deckB: 'b',
        seed: 42,
        interaction: 'cheat-threat',
        probeVariant: 'show-and-tell',
      }),
    ).toMatchObject({ interaction: 'cheat-threat', probeVariant: 'show-and-tell' });
  });

  it('reports every card actually exercised across package variants', () => {
    expect(botProbeVariants('cheat-threat')).toEqual([
      'show-and-tell',
      'sneak-attack',
      'arcane-artisan',
      'ilharg',
      'court-of-bounty',
    ]);
    expect(botProbeVariants('spells-density')).toEqual([
      'young-pyromancer',
      'monastery-mentor',
      'snapcaster',
      'murmuring-mystic',
      'talrand',
      'murktide-delve',
      'reveler-discount',
      'spellseeker',
      'augur-bolas',
      'swiftspear',
      'steam-kin',
      'delver',
      'gearhulk',
      'pteramander',
      'drc',
      'birgi',
    ]);
    expect(botProbeVariants('graveyard-value')).toEqual([
      'uro-escape',
      'bloodghast-landfall',
      'kroxa-escape',
      'eternal-witness',
      'tasigur-delve',
      'murktide-delve',
      'reveler-discount',
      'gravecrawler-recast',
      'dread-wanderer',
      'reveillark',
      'gutterbones',
      'crucible-fetch',
      'liliana',
      'lavamancer',
      'skyclave-shade',
      'pteramander',
      'phoenix',
    ]);
    expect(botProbeVariants('tokens-wide')).toEqual([
      'honor-souls',
      'spear-procession',
      'gideon',
      'elesh-procession',
      'hellrider',
      'earthshaker',
      'sublime',
      'paladin-class',
      'trostani',
    ]);
    expect(botProbeVariants('opposition-tokens')).toEqual(['opposition-bitterblossom', 'glare-ophiomancer']);
    expect(botProbeVariants('equipment')).toEqual([
      'wargear-elf',
      'fire-ice-wall',
      'batterskull-germ',
      'jitte-elf',
      'maul-elf',
      'feast-famine-wall',
      'light-shadow-wall',
      'body-mind-wall',
      'hearth-home-wall',
      'kaldra-germ',
      'greaves-elf',
    ]);
    expect(botProbeVariants('creature-toolbox')).toEqual([
      'primal-command',
      'birthing-pod',
      'genesis-wave',
      'gsz-toolbox',
      'fauna-shaman',
      'chord',
      'turntimber',
      'tooth-nail',
      'fiend-artisan',
    ]);
    expect(botProbeVariants('land-recursion')).toEqual(['wasteland-replay', 'fetchland-replay']);
    expect(botProbeVariants('upheaval-mana')).toEqual(['monolith-rebuild', 'powerstone-rebuild']);
    expect(botProbeVariants('lark-value')).toEqual(['wrath-reset', 'evoke-return']);
    expect(botProbeVariants('gifts-rites')).toEqual(['unburial-rites', 'dread-return', 'rites-flashback']);
    expect(botProbeVariants('cobra-fetch')).toEqual(['misty-thragtusk', 'catacombs-titan']);
    expect(botProbeVariants('reanimate')).toEqual([
      'default',
      'necromancy',
      'animate-dead',
      'dread-return',
      'makeshift-mannequin',
      'whip-erebos',
      'unburial-rites',
      'living-death',
      'recurring-nightmare',
    ]);
    expect(botProbeCoverage('cheat-threat')).toEqual([
      'Show and Tell',
      'Emrakul, the Aeons Torn',
      'Sneak Attack',
      'Griselbrand',
      'Arcane Artisan',
      'Ilharg, the Raze-Boar',
      'Court of Bounty',
    ]);
    expect(botProbeCoverage('spells-density')).toEqual([
      'Ponder',
      'Young Pyromancer',
      'Monastery Mentor',
      'Snapcaster Mage',
      'Lightning Bolt',
      'Murmuring Mystic',
      'Talrand, Sky Summoner',
      'Murktide Regent',
      'Bedlam Reveler',
      'Spellseeker',
      'Augur of Bolas',
      'Monastery Swiftspear',
      'Runaway Steam-Kin',
      'Delver of Secrets',
      'Torrential Gearhulk',
      'Pteramander',
      "Dragon's Rage Channeler",
      'Birgi, God of Storytelling',
    ]);
    expect(botProbeCoverage('graveyard-value')).toEqual([
      "Uro, Titan of Nature's Wrath",
      'Swamp',
      'Bloodghast',
      "Kroxa, Titan of Death's Hunger",
      'Eternal Witness',
      'Lightning Bolt',
      'Tasigur, the Golden Fang',
      'Murktide Regent',
      'Bedlam Reveler',
      'Gravecrawler',
      'Dread Wanderer',
      'Reveillark',
      'Mulldrifter',
      'Thraben Inspector',
      'Gutterbones',
      'Crucible of Worlds',
      'Flooded Strand',
      'Island',
      'Liliana, the Last Hope',
      'Llanowar Elves',
      'Grim Lavamancer',
      'Skyclave Shade',
      'Pteramander',
      'Lightning Phoenix',
    ]);
    expect(botProbeCoverage('tokens-wide')).toEqual([
      'Lingering Souls',
      'Honor of the Pure',
      'Spectral Procession',
      'Spear of Heliod',
      'Gideon, Ally of Zendikar',
      'Elesh Norn, Grand Cenobite',
      'Hellrider',
      'Earthshaker Giant',
      'Sublime Archangel',
      'Paladin Class',
      'Llanowar Elves',
      'Trostani Discordant',
    ]);
    expect(botProbeCoverage('opposition-tokens')).toEqual([
      'Opposition',
      'Bitterblossom',
      'Glare of Subdual',
      'Ophiomancer',
    ]);
    expect(botProbeCoverage('equipment')).toEqual([
      'Grafted Wargear',
      'Llanowar Elves',
      'Sword of Fire and Ice',
      'Wall of Omens',
      'Batterskull',
      "Umezawa's Jitte",
      'Maul of the Skyclaves',
      'Sword of Feast and Famine',
      'Sword of Light and Shadow',
      'Sword of Body and Mind',
      'Sword of Hearth and Home',
      'Kaldra Compleat',
      'Lightning Greaves',
    ]);
    expect(botProbeCoverage('creature-toolbox')).toEqual([
      'Primal Command',
      'Craterhoof Behemoth',
      'Birthing Pod',
      'Wall of Blossoms',
      'Llanowar Elves',
      'Genesis Wave',
      'Forest',
      "Green Sun's Zenith",
      'Thragtusk',
      'Fauna Shaman',
      'Chord of Calling',
      'Turntimber Symbiosis',
      'Tooth and Nail',
      'Fiend Artisan',
    ]);
    expect(botProbeCoverage('land-recursion')).toEqual([
      'Crucible of Worlds',
      'Wasteland',
      "Gaea's Cradle",
      'Flooded Strand',
      'Island',
    ]);
    expect(botProbeCoverage('upheaval-mana')).toEqual([
      'Upheaval',
      'Grim Monolith',
      'Coalition Relic',
      'Basalt Monolith',
      'Worn Powerstone',
      'Chromatic Lantern',
      'Coldsteel Heart',
    ]);
    expect(botProbeCoverage('lark-value')).toEqual([
      'Wrath of God',
      'Reveillark',
      'Wall of Omens',
      'Blade Splicer',
      'Mulldrifter',
      'Thraben Inspector',
    ]);
    expect(botProbeCoverage('gifts-rites')).toEqual([
      'Gifts Ungiven',
      'Griselbrand',
      'Archon of Cruelty',
      'Unburial Rites',
      'Elesh Norn, Grand Cenobite',
      'Sheoldred, Whispering One',
      'Dread Return',
    ]);
    expect(botProbeCoverage('cobra-fetch')).toEqual([
      'Misty Rainforest',
      'Lotus Cobra',
      'Thragtusk',
      'Verdant Catacombs',
      'Grave Titan',
    ]);
  });

  it('refuses to confuse scripted choices with autonomous competence', () => {
    const challenge = {
      id: 'reanimate',
      variant: 'default',
      status: 'passed',
      evidence: ['zone transition'],
      scriptedChoices: false,
    };
    expect(
      parseBotBenchmarkReport(JSON.stringify({ ...report, challenges: [challenge] })).challenges[0]!
        .scriptedChoices,
    ).toBe(false);
    expect(() =>
      parseBotBenchmarkReport(
        JSON.stringify({ ...report, challenges: [{ ...challenge, scriptedChoices: true }] }),
      ),
    ).toThrow();
    expect(() =>
      parseBotBenchmarkReport(JSON.stringify({ ...report, challenges: [{ ...challenge, evidence: [] }] })),
    ).toThrow();
  });

  it('passes deck paths as arguments, never shell source, and pins the AI mode', () => {
    const args = botCommandArgs(
      '/jar',
      '/classes',
      validateBotRun({ deckA: '/tmp/a space;name', deckB: '/tmp/b', seed: 42 }),
    );
    expect(args).toContain('/tmp/a space;name');
    expect(args.slice(-4)).toEqual(['42', '1', '5000', 'hybrid']);
    expect(
      botCommandArgs(
        '/jar',
        '/classes',
        validateBotRun({ deckA: 'a', deckB: 'b', seed: 42, interaction: 'reanimate' }),
      ).at(-1),
    ).toBe('probe-reanimate:default');
    expect(
      botCommandArgs(
        '/jar',
        '/classes',
        validateBotRun({
          deckA: 'a',
          deckB: 'b',
          seed: 42,
          interaction: 'cheat-threat',
          probeVariant: 'show-and-tell',
        }),
      ).at(-1),
    ).toBe('probe-cheat-threat:show-and-tell');
  });
});
