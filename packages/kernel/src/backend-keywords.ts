/**
 * A permanent's current keywords, spelled the way the projection states them.
 *
 * `ObjectView.keywords` is printed English, lowercase, one entry per distinct
 * ability. The kernel keeps a permanent's keywords in two lists because their
 * rules consequences differ (`Characteristics.keywords` are the nine layer-6
 * names, `keywordAbilities` are the ones that carry a parameter or a state-based
 * consequence), and a board label wants neither split, so this reads both and
 * spells them from the DSL's own tables rather than a second copy of the words.
 */
import {
  COLOR_WORDS,
  KEYWORD_PRINT_NAMES,
  assertNever,
  formatCumulativeUpkeepLine,
  formatDevourLine,
  formatForetellLine,
  formatManaCost,
  formatPartnerLine,
  formatWardLine,
} from '@mtg/dsl';
import type { KeywordAbility } from '@mtg/dsl';
import type { Characteristics } from './characteristics';

export function keywordsOf(
  current: Pick<Characteristics, 'keywords' | 'keywordAbilities'>,
): readonly string[] {
  const spelled = [
    ...current.keywords.map((keyword) => KEYWORD_PRINT_NAMES[keyword]),
    ...current.keywordAbilities.map(spellKeywordAbility),
  ];
  return [...new Set(spelled)];
}

function spellKeywordAbility(ability: KeywordAbility): string {
  switch (ability.kind) {
    case 'defender':
    case 'hexproof':
    case 'indestructible':
    case 'shroud':
    case 'flash':
    case 'intimidate':
    case 'fear':
    case 'unleash':
    case 'infect':
    case 'wither':
    case 'changeling':
    case 'cascade':
    case 'persist':
    case 'undying':
    case 'haunt':
      return ability.kind;
    case 'echo':
      return 'echo';
    case 'vanishing':
      return `vanishing ${String(ability.count)}`;
    case 'ninjutsu':
      return 'ninjutsu';
    case 'suspend':
      return `suspend ${String(ability.time)}`;
    case 'evoke':
      return 'evoke';
    case 'livingWeapon':
      return 'living weapon';
    case 'artifactAffinity':
      return 'affinity for artifacts';
    case 'evolve':
      return 'evolve';
    case 'renown':
      return `renown ${String(ability.count)}`;
    case 'annihilator':
      return `annihilator ${String(ability.count)}`;
    case 'dredge':
      return `dredge ${String(ability.count)}`;
    case 'tribute':
      return `tribute ${String(ability.count)}`;
    case 'afflict':
      return `afflict ${String(ability.count)}`;
    case 'crew':
      return `crew ${String(ability.power)}`;
    case 'morph':
      return 'morph';
    case 'graft':
      return `graft ${String(ability.count)}`;
    case 'hexproofFrom':
      return ability.color === 'eachColor' ? 'hexproof from each color' : `hexproof from ${ability.color}`;
    case 'ward':
      return formatWardLine(ability).toLowerCase();
    case 'champion':
      return `champion ${ability.filter}`;
    case 'hideaway':
      return `hideaway ${String(ability.count)}`;
    case 'bushido':
      return `bushido ${String(ability.count)}`;
    case 'toxic':
      return `toxic ${String(ability.count)}`;
    case 'soulshift':
      return `soulshift ${String(ability.count)}`;
    case 'flanking':
    case 'shadow':
    case 'horsemanship':
    case 'skulk':
    case 'mentor':
    case 'training':
      return ability.kind;
    case 'splitSecond':
      return 'split second';
    case 'forMirrodin':
      return 'for mirrodin!';
    case 'jobSelect':
      return 'job select';
    case 'daybound':
    case 'nightbound':
      return ability.kind;
    case 'ascend':
      return 'ascend';
    case 'afterlife':
      return `afterlife ${String(ability.count)}`;
    case 'myriad':
      return 'myriad';
    case 'mobilize':
      return `mobilize ${String(ability.count)}`;
    case 'offspring':
      return 'offspring';
    case 'squad':
      return 'squad';
    case 'partner':
      return formatPartnerLine(ability).toLowerCase();
    case 'cumulativeUpkeep':
      return formatCumulativeUpkeepLine(ability).toLowerCase();
    case 'devour':
      return formatDevourLine(ability).toLowerCase();
    case 'exploit':
      return 'exploit';
    case 'foretell':
      return formatForetellLine(ability).toLowerCase();
    case 'startYourEngines':
      return 'start your engines!';
    case 'decayed':
      return 'decayed';
    case 'madness':
      return `madness ${formatManaCost(ability.cost).toLowerCase()}`;
    case 'disturb':
      return `disturb ${formatManaCost(ability.cost).toLowerCase()}`;
    case 'dash':
      return `dash ${formatManaCost(ability.cost).toLowerCase()}`;
    case 'mutate':
      return `mutate ${formatManaCost(ability.cost).toLowerCase()}`;
    case 'saddle':
      return `saddle ${String(ability.power)}`;
    case 'doubleStrike':
      return 'double strike';
    case 'landwalk':
      return `${ability.landType.toLowerCase()}walk`;
    case 'protection': {
      const q = ability.quality;
      const phrase =
        q.kind === 'color'
          ? COLOR_WORDS[q.color]
          : q.kind === 'subtype'
            ? q.subtype.toLowerCase()
            : q.kind === 'chosenCreatureType'
              ? 'creatures of the chosen type'
              : q.kind === 'coloredSpells'
                ? 'spells that are one or more colors'
                : q.kind === 'multicolored'
                  ? 'multicolored'
                  : q.kind === 'monocolored'
                    ? 'monocolored'
                    : q.kind === 'colorless'
                      ? 'colorless'
                      : q.kind === 'everything'
                        ? 'everything'
                        : `${q.cardType}s`;
      return `protection from ${phrase}`;
    }
    default:
      return assertNever(ability, 'keywordsOf');
  }
}
