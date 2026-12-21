/**
 * Offline 30-second matchup briefings for featured Play a Classic pairings.
 *
 * Every card name, decklist observation, and tournament note is grounded in the
 * pinned historical decklists (`packages/data/data/play-library/`) and credible
 * period event coverage. Documented event facts are kept strictly separate
 * from strategic advice, Top 8 cohorts are never presented as the entire
 * metagame, win rates are never fabricated, and no runtime model calls occur.
 */

export interface DeckMatchupBriefing {
  readonly deckId: string;
  readonly deckLabel: string;
  readonly keepableOpener: string;
  readonly turnsOneToFour: string;
  readonly keyCards: readonly string[];
  readonly mistakeToAvoid: string;
}

export interface MatchupBriefing {
  readonly entryId: string;
  readonly documentedContext: string;
  readonly whyInteresting: string;
  readonly decks: readonly [DeckMatchupBriefing, DeckMatchupBriefing];
  readonly whatElseWasPopular?: {
    readonly heading: string;
    readonly summary: string;
    readonly archetypes: readonly string[];
  };
}

export const MATCHUP_BRIEFINGS: Readonly<Record<string, MatchupBriefing>> = {
  'historical:gp-miami-2013:finals': {
    entryId: 'historical:gp-miami-2013:finals',
    documentedContext:
      'Documented record: Grand Prix Miami 2013 Finals (June 30, 2013; ISD–RTR + M13 Standard). Reid Duke (#1, Jund Midrange) defeated Josh McClain (#2, Reanimator) to win the event.',
    whyInteresting:
      'A classic attrition-versus-graveyard-engine finals: Jund tries to disrupt early mana and land Ground Seal or Rakdos’s Return before Junk Reanimator chains Mulch and Grisly Salvage into Unburial Rites, Thragtusk, and Angel of Serenity.',
    decks: [
      {
        deckId: 'gp-miami-2013-230045',
        deckLabel: 'Reid Duke — Jund Midrange (#1)',
        keepableOpener:
          '2–3 untapped lands (including black/green/red access), early ramp or removal (Farseek, Pillar of Flame, Abrupt Decay, or Tragic Slip), and a 4- or 5-drop payoff like Huntmaster of the Fells or Thragtusk.',
        turnsOneToFour:
          'Kill their turn-1 Arbor Elf or Avacyn’s Pilgrim with Pillar of Flame/Tragic Slip, cast Farseek on turn 2 to reach 4 mana, and resolve Ground Seal or Huntmaster of the Fells before their Unburial Rites turn.',
        keyCards: ['Ground Seal', 'Huntmaster of the Fells', 'Thragtusk', "Rakdos's Return"],
        mistakeToAvoid:
          'Do not waste Abrupt Decay or Putrefy on a mana dork if you can hold Ground Seal or instant-speed removal for Restoration Angel and Unburial Rites sequences.',
      },
      {
        deckId: 'gp-miami-2013-230039',
        deckLabel: 'Josh McClain — Reanimator (#2)',
        keepableOpener:
          '2–3 lands producing green and white/black, a turn-1 accelerant (Arbor Elf or Avacyn’s Pilgrim), and either Mulch or Grisly Salvage to fill the graveyard and hit land drops.',
        turnsOneToFour:
          'Lead on a turn-1 mana elf, bin Unburial Rites and fatties with Mulch/Grisly Salvage on turn 2–3, and start chaining Thragtusk, Restoration Angel, or Angel of Serenity by turn 4.',
        keyCards: ['Unburial Rites', 'Grisly Salvage', 'Angel of Serenity', 'Restoration Angel'],
        mistakeToAvoid:
          'Do not over-rely on Unburial Rites when Jund has two mana up or Ground Seal in play; save Abrupt Decay for Ground Seal and lean on hard-casting Thragtusk and Restoration Angel.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was popular?',
      summary:
        'GP Miami’s Top 8 is only eight lists rather than the full tournament field, but it reflected broad ISD–RTR diversity: multicolor midrange, aura-stacking aggro, and reactive blue-white-red control all competed alongside Reanimator and Jund.',
      archetypes: [
        'Junk (BWG) Midrange (Brad Nelson, #3–4)',
        'Bant Hexproof (Valentin Mackl, #3–4)',
        'UWr Flash / Midrange (Samuel Tharmaratnam & Matthew Costa, #5–8)',
        'Naya & Gruul Aggro (Peter Ingram & Christoffer Larsen, #5–8)',
      ],
    },
  },
  'historical:gp-miami-2013:junk-vs-hexproof': {
    entryId: 'historical:gp-miami-2013:junk-vs-hexproof',
    documentedContext:
      'App-curated showcase from GP Miami 2013 Top 8 (June 30, 2013; ISD–RTR + M13 Standard). Both Brad Nelson (#3–4, Junk) and Valentin Mackl (#3–4, Bant Hexproof) reached the semifinals.',
    whyInteresting:
      'Explosive Voltron aura racing collides with Lingering Souls chump-blockers and pinpoint life-stabilizing midrange threats.',
    decks: [
      {
        deckId: 'gp-miami-2013-230040',
        deckLabel: 'Brad Nelson — Junk (BWG) (#3-4)',
        keepableOpener:
          '3 lands covering white, black, and green plus early blockers or Lingering Souls to buy time against hexproof threats.',
        turnsOneToFour:
          'Develop mana cleanly, deploy Lingering Souls tokens to absorb pumped Geist of Saint Traft or Invisible Stalker attacks, and stabilize behind life gain and high-value midrange threats.',
        keyCards: ['Lingering Souls', 'Tragic Slip', 'Restoration Angel', 'Thragtusk'],
        mistakeToAvoid:
          'Do not tap out into an uncontested Invisible Stalker or Geist without blockers; Spirit tokens and flashed-in blockers trade for time until your top-end stabilizes.',
      },
      {
        deckId: 'gp-miami-2013-230041',
        deckLabel: 'Valentin Mackl — Bant Hexproof (#3-4)',
        keepableOpener:
          '2–3 lands with blue/green/white fixing, a hexproof creature (Invisible Stalker or Geist of Saint Traft), and at least one aura like Ethereal Armor, Rancor, or Spectral Flight.',
        turnsOneToFour:
          'Stick a hexproof body by turn 2–3, stack Ethereal Armor, Rancor, or Unflinching Courage, and keep Simic Charm ready against sweepers or bounce.',
        keyCards: ['Invisible Stalker', 'Geist of Saint Traft', 'Ethereal Armor', 'Unflinching Courage'],
        mistakeToAvoid:
          'Do not keep aura-only hands with no hexproof creature or early body; without a resilient threat, the auras sit dead in hand.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was popular?',
      summary:
        'Top 8 results do not capture the entire Swiss field, though the Miami bracket showed how Bant Hexproof pressured slower midrange and control lists while Jund and Reanimator dominated the final.',
      archetypes: [
        'Jund Midrange (Reid Duke, #1)',
        'Junk Reanimator (Josh McClain, #2)',
        'UWr Midrange (Samuel Tharmaratnam & Matthew Costa, #5–8)',
      ],
    },
  },
  'historical:caw-blade-2011:pt-paris-finals': {
    entryId: 'historical:caw-blade-2011:pt-paris-finals',
    documentedContext:
      'Documented record: Pro Tour Paris 2011 Finals (February 13, 2011; ZEN–MBS Standard). Ben Stark (#1, Mystic Caw Go) defeated Paul Rietzl (#2, Boros Landfall) to win the Pro Tour.',
    whyInteresting:
      'The tournament that announced Caw-Blade to the world: Stoneforge Mystic fetching Sword of Feast and Famine or Sylvok Lifestaff onto Squadron Hawks versus hyper-efficient fetchland Steppe Lynx aggression.',
    decks: [
      {
        deckId: 'pt-paris-2011-209238',
        deckLabel: 'Ben Stark — Mystic Caw Go (#1)',
        keepableOpener:
          '3 lands (including white and blue sources), early interaction (Spell Pierce, Mana Leak, or Day of Judgment), and either Stoneforge Mystic or Squadron Hawk.',
        turnsOneToFour:
          'Tutor Sylvok Lifestaff or Sword of Feast and Famine with Stoneforge Mystic on turn 2, hold Mana Leak/Spell Pierce for Koth or equipment, and sweep wide Boros starts with Day of Judgment on turn 4.',
        keyCards: [
          'Stoneforge Mystic',
          'Squadron Hawk',
          'Sword of Feast and Famine',
          'Jace, the Mind Sculptor',
        ],
        mistakeToAvoid:
          'Do not automatically tutor Sword of Feast and Famine first when facing a fast Boros draw—Sylvok Lifestaff stabilizes your life total far faster.',
      },
      {
        deckId: 'pt-paris-2011-209239',
        deckLabel: 'Paul Rietzl — Boros Landfall (#2)',
        keepableOpener:
          '2–3 lands with at least one fetchland (Arid Mesa, Scalding Tarn, or Marsh Flats) and 1–2-drop pressure (Steppe Lynx, Goblin Guide, or Plated Geopede).',
        turnsOneToFour:
          'Lead with Goblin Guide or Steppe Lynx, crack fetchlands to deal burst Landfall damage before Day of Judgment lands on turn 4, and follow up with Squadron Hawk or Mirran Crusader.',
        keyCards: ['Steppe Lynx', 'Plated Geopede', 'Goblin Guide', 'Stoneforge Mystic'],
        mistakeToAvoid:
          'Do not overcommit every creature into turn-4 Day of Judgment when a post-sweeper Squadron Hawk or Stoneforge Mystic can rebuild.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was popular?',
      summary:
        'Pro Tour Paris’s Top 8 is a snapshot of the top finishers rather than the full field; alongside four Mystic Caw Go lists and two Boros Landfall lists, green-white Fauna Shaman and Grixis Tezzeret broke through.',
      archetypes: [
        'Tezzeret Control (Patrick Chapin, #5–8)',
        'Fauna Quest (Nico Bohny, #5–8)',
        'RUG / Valakut Ramp (seen across the broader ZEN–MBS Standard field)',
      ],
    },
  },
  'historical:caw-blade-2011:gp-dallas-finals': {
    entryId: 'historical:caw-blade-2011:gp-dallas-finals',
    documentedContext:
      'Documented record: Grand Prix Dallas–Fort Worth 2011 Finals (April 10, 2011; ZEN–MBS Standard). David Shiels (#1, Caw-Blade) defeated Orrin Beasley (#2, RUG Control).',
    whyInteresting:
      'Post-Paris Caw-Blade meets Lotus Cobra + Inferno Titan RUG Control in a battle over Jace, the Mind Sculptor, Tectonic Edge, and mana-explosion turns.',
    decks: [
      {
        deckId: 'gp-dallas-2011-211343',
        deckLabel: 'David Shiels — Caw-Blade (#1)',
        keepableOpener:
          '3 lands including Tectonic Edge or Celestial Colonnade, Stoneforge Mystic or Preordain, and countermagic (Mana Leak or Spell Pierce) to contest Jace or Cobra.',
        turnsOneToFour:
          'Use Preordain to hit land drops, deploy Stoneforge Mystic or Squadron Hawk while holding Spell Pierce/Mana Leak for Explore and Jace, and leverage Tectonic Edge against Raging Ravine.',
        keyCards: ['Stoneforge Mystic', 'Jace, the Mind Sculptor', 'Tumble Magnet', 'Gideon Jura'],
        mistakeToAvoid:
          'Do not tap out into their 4–6 mana turn without checking Inferno Titan or Jace, the Mind Sculptor; keep Tumble Magnet or Mana Leak ready.',
      },
      {
        deckId: 'gp-dallas-2011-211344',
        deckLabel: 'Orrin Beasley — RUG Control (#2)',
        keepableOpener:
          '3 lands (ideally a fetchland + green/blue sources), early ramp (Lotus Cobra or Explore), and Lightning Bolt or Mana Leak to keep Stoneforge Mystic off the board.',
        turnsOneToFour:
          'Bolt turn-2 Stoneforge Mystic if possible, accelerate with Lotus Cobra + fetchlands or Explore, and resolve an early Jace, the Mind Sculptor or turn-4/5 Inferno Titan.',
        keyCards: ['Lotus Cobra', 'Inferno Titan', 'Jace, the Mind Sculptor', 'Explore'],
        mistakeToAvoid:
          'Do not let a Squadron Hawk carry Sword of Feast and Famine freely—your Lightning Bolts are often better saved for Stoneforge Mystic and equipped birds than thrown at face early.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was popular?',
      summary:
        'GP Dallas’s Top 8 consisted exclusively of four Caw-Blade and four RUG Control lists, though a Top 8 bracket does not represent the entire Swiss room.',
      archetypes: [
        'Caw-Blade (4 Top 8 copies)',
        'RUG Control with Lotus Cobra & Inferno Titan (4 Top 8 copies)',
        'Boros, Vampires, and Valakut Ramp in the wider ZEN–MBS Standard era',
      ],
    },
  },
  'historical:caw-blade-2011:nph-caw-vs-twin': {
    entryId: 'historical:caw-blade-2011:nph-caw-vs-twin',
    documentedContext:
      'App-curated showcase from June 2011 post-New Phyrexia Standard metagame snapshots (prior to the June 20, 2011 Standard bannings of Jace, the Mind Sculptor and Stoneforge Mystic).',
    whyInteresting:
      'Peak pre-ban Caw-Blade armed with Batterskull and Dismember squares off against UR Deceiver Exarch + Splinter Twin combo-control.',
    decks: [
      {
        deckId: 'nph-jun-2011-212694',
        deckLabel: 'Paulo Vitor Damo da Rosa — Caw-Blade',
        keepableOpener:
          '3 lands, Preordain or Stoneforge Mystic, and at least one instant answer (Dismember, Mana Leak, Spell Pierce, or Into the Roil) so you never die out of nowhere on turn 4.',
        turnsOneToFour:
          'Set up Stoneforge Mystic for Batterskull or Sword of War and Peace, filter with Preordain, and hold up Dismember/Mana Leak from turn 3 onward to punish Deceiver Exarch + Splinter Twin.',
        keyCards: ['Batterskull', 'Stoneforge Mystic', 'Dismember', 'Jace, the Mind Sculptor'],
        mistakeToAvoid:
          'Do not tap completely out on turn 3 or 4 without Dismember or Into the Roil mana open—Deceiver Exarch taps down a blocker on your end step and wins immediately with Splinter Twin.',
      },
      {
        deckId: 'nph-jun-2011-212699',
        deckLabel: 'Brendan Hurst — UR ExarchTwin',
        keepableOpener:
          '3 lands (red + blue), cantrips (Preordain or Gitaxian Probe), and either a combo piece (Deceiver Exarch / Splinter Twin) or Jace/Mana Leak to play a long game.',
        turnsOneToFour:
          'Peek with Gitaxian Probe before committing, sculpt your hand with Preordain, trade counters early, and either jam end-step Deceiver Exarch into Splinter Twin or pivot to Jace, the Mind Sculptor.',
        keyCards: ['Deceiver Exarch', 'Splinter Twin', 'Gitaxian Probe', 'Jace, the Mind Sculptor'],
        mistakeToAvoid:
          'Do not jam Splinter Twin blindly into open white/black/colorless mana when Dismember or Into the Roil is unspent; wait until Gitaxian Probe confirms the coast is clear or you have Spell Pierce backup.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was popular?',
      summary:
        'Published June 2011 Standard metagame snapshots highlighted several competing archetypes alongside Caw-Blade and UR ExarchTwin.',
      archetypes: [
        'Darkblade (UWb Stoneforge + Inquisition/discard)',
        'Torpor Tezz (UB Tezzeret Control)',
        'BR Vampires & Red Deck Wins',
      ],
    },
  },
  'historical:pt-dka-2012:kibler-vs-finkel': {
    entryId: 'historical:pt-dka-2012:kibler-vs-finkel',
    documentedContext:
      'Documented record: Pro Tour Dark Ascension 2012 Semifinals (February 12, 2012, Honolulu; SOM–DKA Standard). Brian Kibler (#1, Kessig Titan) defeated Jon Finkel (#3–4, UWb Delver) in five games before winning the finals.',
    whyInteresting:
      'One of Magic’s most celebrated Hall of Fame clashes: Jon Finkel’s spirit-tribal UWb Delver tempo deck racing and disrupting Brian Kibler’s Primeval Titan + Huntmaster of the Fells Wolf Run Ramp deck.',
    decks: [
      {
        deckId: 'pt-dka-2012-216333',
        deckLabel: 'Brian Kibler — Kessig Titan (#1)',
        keepableOpener:
          '2–3 green/red lands, turn-2 ramp (Rampant Growth or Sphere of the Suns), and either a sweeper (Slagstorm / Whipflare) or a 4–6 drop threat like Huntmaster of the Fells or Primeval Titan.',
        turnsOneToFour:
          'Ramp on turn 2, clear early Delver/Spirit boards with Whipflare, Slagstorm, or Galvanic Blast on turn 3, and stabilize with Huntmaster of the Fells on turn 4 before Primeval Titan fetches Inkmoth Nexus + Kessig Wolf Run.',
        keyCards: ['Primeval Titan', 'Kessig Wolf Run', 'Huntmaster of the Fells', 'Slagstorm'],
        mistakeToAvoid:
          'Do not rush Primeval Titan into Mana Leak or Phantasmal Image without checking how you answer a copied Titan or Vapor Snag tempo swing.',
      },
      {
        deckId: 'pt-dka-2012-216330',
        deckLabel: 'Jon Finkel — UWb Delver (#3-4)',
        keepableOpener:
          '2–3 lands (white/blue + Evolving Wilds or Darkslick Shores for Lingering Souls), Delver of Secrets or Ponder, and tempo spells (Vapor Snag, Mana Leak, or Lingering Souls).',
        turnsOneToFour:
          'Flip Delver of Secrets with Ponder, build an evasive Spirit clock using Lingering Souls + Drogskol Captain, and keep Mana Leak/Vapor Snag up to bounce Primeval Titan or Sphere of the Suns.',
        keyCards: ['Delver of Secrets', 'Lingering Souls', 'Drogskol Captain', 'Vapor Snag'],
        mistakeToAvoid:
          'Do not tap out completely when Kibler is at 4–6 mana if holding Mana Leak or Vapor Snag can buy an entire extra combat step.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was popular?',
      summary:
        'PT Dark Ascension’s Top 8 is not the full field, though it showcased three Kessig Wolf Run lists, four Delver variants, and Naya Birthing Pod.',
      archetypes: [
        'Kessig Titan (Paulo Vitor Damo da Rosa, #2; Mamoru Nagai, #3–4)',
        'UW Delver & UW Human Delver (Matthew Costa & Denniz Rachid, #5–8)',
        'Naya Pod (Lukas Blohon, #5–8)',
      ],
    },
  },
  'historical:scg-atl-2012:finals': {
    entryId: 'historical:scg-atl-2012:finals',
    documentedContext:
      'Documented record: SCG Invitational Atlanta 2012 Finals (September 23, 2012; final weekend of SOM–M13 Standard). Todd Anderson (#1, UW Delver) defeated Chi Hoi Yim (#2, Solar Flare).',
    whyInteresting:
      'Final-weekend SOM–M13 Standard showdown: Gitaxian Probe + Ponder UW Delver tempo trying to race under Day of Judgment and Unburial Rites Solar Flare.',
    decks: [
      {
        deckId: 'scg-atl-2012-221004',
        deckLabel: 'Todd Anderson — UW Delver (#1)',
        keepableOpener:
          '2–3 lands, an early threat (Delver of Secrets, Geist of Saint Traft, or Snapcaster Mage), and Ponder or Gitaxian Probe to sculpt draws.',
        turnsOneToFour:
          'Apply immediate pressure with Delver of Secrets or turn-3 Geist of Saint Traft (often backed by Spectral Flight), holding Vapor Snag or Mana Leak to push lethal damage past blockers.',
        keyCards: ['Delver of Secrets', 'Geist of Saint Traft', 'Snapcaster Mage', 'Vapor Snag'],
        mistakeToAvoid:
          'Do not overextend extra non-Geist threats into a telegraphed turn-4 Day of Judgment when one protected threat already clocks them.',
      },
      {
        deckId: 'scg-atl-2012-221005',
        deckLabel: 'Chi Hoi Yim — Solar Flare (#2)',
        keepableOpener:
          '3 lands (Esper colors), Forbidden Alchemy or Thought Scour to dig and stock the graveyard, plus Day of Judgment or Go for the Throat.',
        turnsOneToFour:
          'Survive early Delver/Geist pressure with Ratchet Bomb, Lingering Souls, or Day of Judgment, then reanimate Elesh Norn, Grand Cenobite or Sun Titan with Unburial Rites.',
        keyCards: ['Lingering Souls', 'Day of Judgment', 'Unburial Rites', 'Elesh Norn, Grand Cenobite'],
        mistakeToAvoid:
          'Do not tap out at sorcery speed on turn 3 with Lingering Souls if Delver has Spectral Flight + Mana Leak pressure—keep instant interaction or set up Day of Judgment.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was popular?',
      summary:
        'At the close of SOM–M13 Standard, the Atlanta Top 8 (a subset of the event) featured multiple UW/Talrand Delver lists alongside Solar Flare and Ali Aintrazi’s 62-card Esper Control list.',
      archetypes: [
        'UW Talrand Delver (Anthony Eason, #5)',
        'Solar Flare (David Thomas, #7)',
        '62-card Esper Control (Ali Aintrazi, #8)',
      ],
    },
  },
  'historical:pt-gtc-2013:finals': {
    entryId: 'historical:pt-gtc-2013:finals',
    documentedContext:
      'Documented record: Pro Tour Gatecrash 2013 Finals (February 17, 2013, Montreal; ISD–GTC Standard). Tom Martell (#1, The Aristocrats) defeated Joel Larsson (#2, UWR Midrange).',
    whyInteresting:
      'Tom Martell’s breakout Mardu sacrifice synergy deck—turning Doomed Traveler, Boros Reckoner, and Falkenrath Aristocrat into lethal reach—tests Joel Larsson’s flash-speed burn and Sphinx’s Revelation control.',
    decks: [
      {
        deckId: 'pt-gtc-2013-225422',
        deckLabel: 'Tom Martell — The Aristocrats (#1)',
        keepableOpener:
          '2–3 lands (ideally black/white/red), a turn-1/2 sacrifice fodder creature (Doomed Traveler, Champion of the Parish, or Cartel Aristocrat), and a sticky 3–4 drop.',
        turnsOneToFour:
          'Curve out with resilient Humans and Spirits (Doomed Traveler, Cartel Aristocrat, Lingering Souls), protect key pieces with Cartel Aristocrat protection-from-color activations, and close with Falkenrath Aristocrat.',
        keyCards: ['Falkenrath Aristocrat', 'Cartel Aristocrat', 'Boros Reckoner', 'Orzhov Charm'],
        mistakeToAvoid:
          'Do not sacrifice creatures carelessly before seeing if Cartel Aristocrat needs protection from red/white to dodge Azorius Charm, Pillar of Flame, or Searing Spear.',
      },
      {
        deckId: 'pt-gtc-2013-225421',
        deckLabel: 'Joel Larsson — UWR Midrange (#2)',
        keepableOpener:
          '3 lands covering white/blue/red, early interaction (Pillar of Flame, Searing Spear, or Azorius Charm), and Augur of Bolas or Boros Reckoner to stabilize.',
        turnsOneToFour:
          'Exile Doomed Traveler with Pillar of Flame when possible, trade cleanly using Augur of Bolas and Snapcaster Mage, and turn the corner with Restoration Angel + Sphinx’s Revelation.',
        keyCards: ['Boros Reckoner', 'Restoration Angel', "Sphinx's Revelation", 'Azorius Charm'],
        mistakeToAvoid:
          'Do not rely solely on Sorcery-speed burn or bounce when Falkenrath Aristocrat can sacrifice a Human to gain indestructible; keep Pillar of Flame/Azorius Charm sequencing tight.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was popular?',
      summary:
        'PT Gatecrash’s Top 8 (which does not represent the entire Swiss field) spanned UWR Midrange, Esper Control, Saïto Naya Aggro, Jund Control, and Kessig Bant.',
      archetypes: [
        'Esper Control (Ben Stark, #3–4)',
        'Saïto Naya Aggro (Eric Froehlich, #3–4)',
        'Jund Control & Kessig Bant (Owen Turtenwald, Stephen Mann, Melissa DeTora, #5–8)',
      ],
    },
  },
  'historical:pt-ths-2013:devotion-clash': {
    entryId: 'historical:pt-ths-2013:devotion-clash',
    documentedContext:
      'Documented record: Pro Tour Theros 2013 Semifinals (October 13, 2013, Dublin; RTR–THS Standard). Jérémy Dezani (#1, Devotion to Blue) defeated Makihito Mihara (#3–4, Devotion to Green) before winning an all-French finals.',
    whyInteresting:
      'A signature Devotion showcase from the Pro Tour that launched Theros Standard: Tidebinder Mage + Master of Waves swarm pressure versus Nykthos, Shrine to Nyx green mana explosions.',
    decks: [
      {
        deckId: 'pt-ths-2013-233542',
        deckLabel: 'Jérémy Dezani — Devotion to Blue (#1)',
        keepableOpener:
          '2–3 lands (Islands + Mutavault), a turn-1/2 blue-pip permanent (Cloudfin Raptor, Judge’s Familiar, or Frostburn Weird), and either Tidebinder Mage or Thassa/Master of Waves.',
        turnsOneToFour:
          'Stack blue devotion rapidly with Frostburn Weird, Tidebinder Mage (locking down green creatures), and Nightveil Specter, turn on Thassa, God of the Sea, and flood the board with Master of Waves.',
        keyCards: ['Tidebinder Mage', 'Thassa, God of the Sea', 'Master of Waves', 'Nightveil Specter'],
        mistakeToAvoid:
          'Do not waste Tidebinder Mage on an Elvish Mystic if holding it can lock down Polukranos, World Eater or Arbor Colossus on the crucial swing.',
      },
      {
        deckId: 'pt-ths-2013-233545',
        deckLabel: 'Makihito Mihara — Devotion to Green (#3-4)',
        keepableOpener:
          '2–3 lands with green (ideally Nykthos, Shrine to Nyx), a turn-1 Elvish Mystic or turn-2 Sylvan Caryatid/Voyaging Satyr, and a payoff like Polukranos, Domri Rade, or Garruk, Caller of Beasts.',
        turnsOneToFour:
          'Accelerate with Elvish Mystic and Burning-Tree Emissary + Voyaging Satyr to generate massive Nykthos mana by turn 3–4, then deploy Polukranos or Garruk, Caller of Beasts to bury blue’s flyers.',
        keyCards: [
          'Nykthos, Shrine to Nyx',
          'Polukranos, World Eater',
          'Voyaging Satyr',
          'Garruk, Caller of Beasts',
        ],
        mistakeToAvoid:
          'Do not expose untap-sensitive green creatures recklessly into Tidebinder Mage when Sylvan Caryatid (hexproof) can anchor your devotion safely.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was popular?',
      summary:
        'PT Theros’s Top 8 (a subset of the field, not the full metagame) saw three Devotion to Blue lists alongside Devotion to Black, Devotion to Red, Esper Control, and Orzhov Midrange.',
      archetypes: [
        'Devotion to Blue (Pierre Dagen #2, Sam Black #3–4)',
        'Devotion to Black (Kentarou Yamamoto, #5–8)',
        'Devotion to Red, Esper Control, and Orzhov Midrange (#5–8)',
      ],
    },
  },
  'historical:pt-ktk-2014:finals': {
    entryId: 'historical:pt-ktk-2014:finals',
    documentedContext:
      'Documented record: Pro Tour Khans of Tarkir 2014 Finals (October 12, 2014, Honolulu; THS–KTK Standard). Ari Lax (#1, Abzan Midrange) defeated Shaun McLaren (#2, Jeskai Tempo).',
    whyInteresting:
      'The defining THS–KTK Standard finals: Siege Rhino + Thoughtseize + Elspeth grindy Abzan Midrange versus Mantis Rider + Goblin Rabblemaster + Dig Through Time Jeskai Tempo.',
    decks: [
      {
        deckId: 'pt-ktk-2014-247645',
        deckLabel: 'Ari Lax — Abzan Midrange (#1)',
        keepableOpener:
          '3 lands (ideally Sandsteppe Citadel or Temples for Abzan colors), early disruption or ramp (Thoughtseize, Sylvan Caryatid, or Courser of Kruphix), and a 4-drop like Siege Rhino.',
        turnsOneToFour:
          'Strip Mantis Rider, Goblin Rabblemaster, or Dig Through Time with Thoughtseize, block ground pressure with Sylvan Caryatid and Courser of Kruphix, and swing the life race with turn-4 Siege Rhino.',
        keyCards: ['Siege Rhino', 'Courser of Kruphix', 'Abzan Charm', "Elspeth, Sun's Champion"],
        mistakeToAvoid:
          'Do not let your life total drop into double-burn range (Jeskai Charm + Stoke the Flames + Lightning Strike) while tapping low without Siege Rhino or Sorin, Solemn Visitor lifegain.',
      },
      {
        deckId: 'pt-ktk-2014-247650',
        deckLabel: 'Shaun McLaren — Jeskai Tempo (#2)',
        keepableOpener:
          '2–3 lands producing Jeskai colors (Mystic Monastery/Temples), a turn-3 threat (Mantis Rider or Goblin Rabblemaster), and early burn (Lightning Strike or Magma Jet) to clear Caryatid/Mystic or go upstairs.',
        turnsOneToFour:
          'Stick Goblin Rabblemaster or Mantis Rider on turn 3, use burn/Banishing Light to keep Abzan off balance, and refill with Dig Through Time to close with Jeskai Charm and Stoke the Flames.',
        keyCards: ['Mantis Rider', 'Goblin Rabblemaster', 'Jeskai Charm', 'Dig Through Time'],
        mistakeToAvoid:
          'Do not spend burn early on low-impact targets if you will need Stoke the Flames or Jeskai Charm to clear a Siege Rhino or finish the opponent over Elspeth tokens.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was popular?',
      summary:
        'PT Khans of Tarkir’s Top 8 (eight decks, not the whole tournament field) featured three Abzan Midrange and three Jeskai Tempo decks alongside Lee Shi Tian’s Jeskai Ascendancy combo and Ivan Floch’s UB Control.',
      archetypes: [
        'Jeskai Ascendancy Combo (Lee Shi Tian, #5–8)',
        'UB Control with Prognostic Sphinx (Ivan Floch, #5–8)',
        'Abzan Aggro / Midrange variants (Mike Sigrist & Thiago Saporito, #3–4)',
      ],
    },
  },
  'historical:pt-rtr-2012-modern:finals': {
    entryId: 'historical:pt-rtr-2012-modern:finals',
    documentedContext:
      'Documented record: Pro Tour Return to Ravnica 2012 Modern Finals (October 21, 2012, Seattle; 8ED–RTR Modern). Stanislav Cifka (#1, Sunny Side Up) defeated Yuuya Watanabe (#2, Jund).',
    whyInteresting:
      'An unforgettable Modern Pro Tour finals pitting Stanislav Cifka’s Second Sunrise "Eggs" artifact loop against Yuuya Watanabe’s Deathrite Shaman + Bloodbraid Elf + Liliana of the Veil Jund.',
    decks: [
      {
        deckId: 'pt-rtr-2012-221862',
        deckLabel: 'Stanislav Cifka — Sunny Side Up (#1)',
        keepableOpener:
          '2–3 lands (ideally Ghost Quarter + blue source), Lotus Bloom or Reshape, and 1-mana egg cantrips (Chromatic Star, Chromatic Sphere, or Serum Visions).',
        turnsOneToFour:
          'Suspend Lotus Bloom on turn 1, cycle Chromatic Stars/Spheres and Elsewhere Flask to dig for Second Sunrise or Faith’s Reward, and chain Ghost Quarter + Sunrise recursions to draw your deck and win with Pyrite Spellbomb.',
        keyCards: ['Second Sunrise', "Faith's Reward", 'Lotus Bloom', 'Reshape'],
        mistakeToAvoid:
          'Do not forget to float mana and sacrifice Chromatic Stars/Ghost Quarter before casting Second Sunrise or Faith’s Reward—sequence triggers so cards draw before you need the next Sunrise.',
      },
      {
        deckId: 'pt-rtr-2012-221864',
        deckLabel: 'Yuuya Watanabe — Jund (#2)',
        keepableOpener:
          '2–3 lands, turn-1 discard or accelerant (Inquisition of Kozilek, Thoughtseize, or Deathrite Shaman), and a fast clock like Tarmogoyf or Dark Confidant.',
        turnsOneToFour:
          'Attack their hand with Thoughtseize/Inquisition, exile key artifacts or instants with Deathrite Shaman if possible, and apply maximum pressure with Tarmogoyf and Bloodbraid Elf before Lotus Bloom comes off suspend.',
        keyCards: ['Deathrite Shaman', 'Bloodbraid Elf', 'Liliana of the Veil', 'Tarmogoyf'],
        mistakeToAvoid:
          'Do not pass up early Tarmogoyf or Deathrite Shaman clock in favor of slow reactive turns—Eggs punishes slow clocks if given time to sculpt through discard.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was popular?',
      summary:
        'PT RTR’s Modern Top 8 (a subset of the field) showed three Jund decks alongside Scapeshift, Affinity, Caw-Blade, and Infect.',
      archetypes: [
        'Jund (David Ochoa #3–4, Willy Edel #5–8)',
        'Scapeshift (Lee Shi Tian, #3–4)',
        'Affinity, Modern Caw-Blade, and UG Infect (#5–8)',
      ],
    },
  },
  'historical:pt-bng-2014-modern:finals': {
    entryId: 'historical:pt-bng-2014-modern:finals',
    documentedContext:
      'Documented record: Pro Tour Born of the Gods 2014 Modern Finals (February 23, 2014, Valencia; 8ED–BNG Modern). Shaun McLaren (#1, UWr Control) defeated Jacob Wilson (#2, Melira Pod).',
    whyInteresting:
      'Text-book Modern control vs creature-toolbox combo: Lightning Bolt, Electrolyze, Anger of the Gods, and Cryptic Command trying to contain Birthing Pod and Chord of Calling.',
    decks: [
      {
        deckId: 'pt-bng-2014-238473',
        deckLabel: 'Shaun McLaren — UWr Control (#1)',
        keepableOpener:
          '3 lands (including red/white/blue + Celestial Colonnade or Tectonic Edge), cheap removal (Lightning Bolt, Path to Exile, or Electrolyze), and Snapcaster Mage or Mana Leak.',
        turnsOneToFour:
          'Bolt turn-1 Birds of Paradise or Noble Hierarch immediately, keep Mana Leak/Remand or Path to Exile up for Birthing Pod chains, and turn the corner with Ajani Vengeant, Sphinx’s Revelation, and Celestial Colonnade.',
        keyCards: ['Snapcaster Mage', 'Lightning Helix', 'Cryptic Command', 'Celestial Colonnade'],
        mistakeToAvoid:
          'Do not tap out carelessly when Pod is on board—instant-speed Path to Exile or Lightning Bolt can break up the Melira + Kitchen Finks + Viscera Seer loop.',
      },
      {
        deckId: 'pt-bng-2014-238469',
        deckLabel: 'Jacob Wilson — Melira Pod (#2)',
        keepableOpener:
          '2–3 lands, a turn-1 mana dork (Birds of Paradise or Noble Hierarch), and resilient value (Kitchen Finks, Voice of Resurgence, or Birthing Pod).',
        turnsOneToFour:
          'Force UWr to spend removal on early Voice of Resurgence and Kitchen Finks, sneak Birthing Pod or Chord of Calling through shields-down windows, and grind with Gavony Township.',
        keyCards: ['Birthing Pod', 'Kitchen Finks', 'Chord of Calling', 'Voice of Resurgence'],
        mistakeToAvoid:
          'Do not jam Birthing Pod into obvious Mana Leak mana when attacking with Voice of Resurgence and Kitchen Finks already pressures their life total and Planeswalkers.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was popular?',
      summary:
        'PT Born of the Gods’s Top 8 is only eight lists rather than the full field, featuring three Splinter Twin variants alongside Blue Moon, Affinity, and UR Storm.',
      archetypes: [
        'RUG Twin, Twin Exarch, and Patriot Twin (#3–4 & #5–8)',
        'Blue Moon (Lee Shi Tian, #5–8)',
        'Affinity & UR Storm (Christian Seibold & Chris Fennell, #5–8)',
      ],
    },
  },
  'historical:pt-frf-2015-modern:finals': {
    entryId: 'historical:pt-frf-2015-modern:finals',
    documentedContext:
      'Documented record: Pro Tour Fate Reforged 2015 Modern Finals (February 8, 2015, Washington, D.C.; 8ED–FRF Modern). Antonio Del Moral León (#1, Twin Exarch) defeated Justin Cohen (#2, Bloom Titan).',
    whyInteresting:
      'A high-velocity Modern finals between Splinter Twin’s instant-speed disruption + turn-4 combo and Amulet of Vigor + Summer Bloom’s explosive Primeval Titan / Hive Mind mana engine.',
    decks: [
      {
        deckId: 'pt-frf-2015-251632',
        deckLabel: 'Antonio Del Moral León — Twin Exarch (#1)',
        keepableOpener:
          '2–3 lands (blue/red), Remand or Cryptic Command, and either Serum Visions or a flash threat (Deceiver Exarch, Pestermite, or Vendilion Clique).',
        turnsOneToFour:
          'Hold Remand/Dispel/Cryptic Command to punish Summer Bloom, Hive Mind, or Primeval Titan, tap down key bounce lands with Deceiver Exarch, and threaten the Splinter Twin finish as soon as Bloom taps low.',
        keyCards: ['Splinter Twin', 'Deceiver Exarch', 'Remand', 'Cryptic Command'],
        mistakeToAvoid:
          'Do not tap out at sorcery speed on turn 2–3 without Remand or Pestermite/Exarch interaction; Bloom Titan can kill as early as turn 2–3 with Amulet of Vigor + Summer Bloom.',
      },
      {
        deckId: 'pt-frf-2015-251633',
        deckLabel: 'Justin Cohen — Bloom Titan (#2)',
        keepableOpener:
          '2 lands (ideally a bounce land like Simic Growth Chamber + an untapped source), Amulet of Vigor or Summer Bloom, and Ancient Stirrings/Serum Visions/Primeval Titan.',
        turnsOneToFour:
          'Deploy Amulet of Vigor early, use Summer Bloom + bounce lands to hit 6 mana cleanly, and resolve Primeval Titan (fetching Slayers’ Stronghold + Boros Garrison or Tolaria West) or Hive Mind + a Pact.',
        keyCards: ['Amulet of Vigor', 'Summer Bloom', 'Primeval Titan', 'Hive Mind'],
        mistakeToAvoid:
          'Do not cast Summoner’s Pact or Pact of Negation without confirming you have the mana (or Hive Mind lethal trigger) to survive your next upkeep!',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was popular?',
      summary:
        'PT Fate Reforged’s Top 8 (not the full Swiss field) saw three Abzan Midrange decks (boosted by Siege Rhino and Tasigur), two Twin Exarch lists, and two Burn lists alongside Bloom Titan.',
      archetypes: [
        'Abzan Midrange (Jesse Hampton #3–4, Jacob Wilson & Eric Froehlich #5–8)',
        'Burn / Boros Burn (Lee Shi Tian & Seth Manfield, #5–8)',
        'Twin Exarch (Jelger Wiegersma, #3–4)',
      ],
    },
  },
  'historical:gp-la-2016-modern:finals': {
    entryId: 'historical:gp-la-2016-modern:finals',
    documentedContext:
      'Documented record: Grand Prix Los Angeles 2016 Modern Finals (May 22, 2016; 8ED–SOI Modern). Simon Slutsky (#1, Merfolk) defeated Ethan Brown (#2, Affinity).',
    whyInteresting:
      'A classic Modern combat-math race: Aether Vial + Lord of Atlantis + Master of Waves tribal scaling against Mox Opal + Cranial Plating + Arcbound Ravager explosive artifact flyers.',
    decks: [
      {
        deckId: 'gp-la-2016-271903',
        deckLabel: 'Simon Slutsky — Merfolk (#1)',
        keepableOpener:
          '2 lands (Islands/Mutavault), turn-1 Aether Vial or Cursecatcher, and 2-drop Lords (Lord of Atlantis, Master of the Pearl Trident, or Silvergill Adept) plus Dismember/Vapor Snag if on the draw.',
        turnsOneToFour:
          'Tick Aether Vial to 2, build overlapping +1/+1 lords so your team outscales Ornithopter and Signal Pest, use Dismember/Vapor Snag on Cranial Plating carriers or Vault Skirge, and slam Master of Waves on turn 4.',
        keyCards: ['Aether Vial', 'Lord of Atlantis', 'Master of Waves', 'Dismember'],
        mistakeToAvoid:
          'Do not overcommit to an unblocked attack without leaving Mutavault/Aether Vial blockers or Dismember up against Inkmoth Nexus + Cranial Plating lethal.',
      },
      {
        deckId: 'gp-la-2016-271919',
        deckLabel: 'Ethan Brown — Affinity Jr (#2)',
        keepableOpener:
          '2 mana sources (Darksteel Citadel, Glimmervoid, Blinkmoth/Inkmoth Nexus, Mox Opal, or Springleaf Drum), 0-drop artifacts, and a payoff (Cranial Plating, Steel Overseer, Etched Champion, or Arcbound Ravager).',
        turnsOneToFour:
          'Empty your hand on turns 1–2 for Metalcraft, suit up an evasive flyer (Vault Skirge, Blinkmoth Nexus, or Inkmoth Nexus) with Cranial Plating, and use Galvanic Blast to clear key Merfolk Lords or push lethal.',
        keyCards: ['Arcbound Ravager', 'Cranial Plating', 'Mox Opal', 'Etched Champion'],
        mistakeToAvoid:
          'Do not equip Cranial Plating onto a ground creature into Dismember or Merfolk blockers when Inkmoth Nexus or Vault Skirge can fly over for poison or lifelink.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was popular?',
      summary:
        'GP Los Angeles’s Top 8 (a snapshot of eight finalists, not the full field) showcased wide Modern diversity following Eldrazi Winter’s Eye of Ugin ban.',
      archetypes: [
        'Bant Eldrazi Aggro (Pascal Maynard, #3–4)',
        'Jund & Grixis Control (Javier Dominguez #3–4, Corey Burkhart #5–8)',
        'Abzan Company / Creatures Toolbox & UrzaTron (Erik Carson & Joe Lossett, #5–8)',
      ],
    },
  },
  'historical:ori-2015:prague-vs-sandiego': {
    entryId: 'historical:ori-2015:prague-vs-sandiego',
    documentedContext:
      'App-curated cross-event showcase from August 2015 Magic Origins Standard (THS–ORI): Peter Vieren reached #2 at Grand Prix Prague (August 30, 2015) with UB Control, and Artur Villela reached #2 at Grand Prix San Diego (August 9, 2015) with Golgari Constellation.',
    whyInteresting:
      'Two late-summer 2015 Grand Prix finalists collide: Peter Vieren’s patient Languish + Perilous Vault + Dig Through Time control shell tries to keep Starfield of Nyx, Eidolon of Blossoms, and Doomwake Giant off the board.',
    decks: [
      {
        deckId: 'gp-prague-2015-259503',
        deckLabel: 'Peter Vieren — UB Control (#2, GP Prague)',
        keepableOpener:
          '3 lands (including Temple of Deceit or Polluted Delta), early disruption (Bile Blight, Clash of Wills, or Hero’s Downfall), and a draw engine like Jace’s Ingenuity or Dig Through Time.',
        turnsOneToFour:
          'Answer Elvish Mystic and Brain Maggot early with Bile Blight/Hero’s Downfall, hold Dissolve or Clash of Wills for Eidolon of Blossoms and Kruphix’s Insight, and sweep or exile built boards with Languish and Perilous Vault.',
        keyCards: ['Languish', 'Perilous Vault', 'Dig Through Time', 'Silumgar, the Drifting Death'],
        mistakeToAvoid:
          'Do not fire off Perilous Vault prematurely against a lone Courser of Kruphix when saving it answers Starfield of Nyx plus multiple enchantments at once.',
      },
      {
        deckId: 'gp-san-diego-2015-258632',
        deckLabel: 'Artur Villela — Golgari Constellation (#2, GP San Diego)',
        keepableOpener:
          '2–3 lands with green/black access, Elvish Mystic or Herald of the Pantheon, and an enchantment payoff like Courser of Kruphix, Eidolon of Blossoms, or Kruphix’s Insight.',
        turnsOneToFour:
          'Lead on Elvish Mystic or Thoughtseize to clear Dissolve/Perilous Vault, deploy Herald of the Pantheon and Courser of Kruphix, and bury UB Control in card advantage via Eidolon of Blossoms and Starfield of Nyx.',
        keyCards: ['Eidolon of Blossoms', 'Starfield of Nyx', 'Doomwake Giant', 'Courser of Kruphix'],
        mistakeToAvoid:
          'Do not overcommit every enchantment creature into an obvious Perilous Vault or Languish turn when holding one Eidolon of Blossoms lets you rebuild immediately.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was popular?',
      summary:
        'GP Prague and GP San Diego Top 8s reflect only the top finishers of those tournaments rather than the full Swiss fields, which also featured Abzan Midrange, Esper Dragons, Jeskai Midrange, and UR Tutelage Control.',
      archetypes: [
        'Black-Red Dragons (Eliott Boussaud, #1 GP Prague)',
        'UR Sphinx’s Tutelage Control (Michael Majors, #1 GP San Diego)',
        'Abzan Midrange & Esper Dragons (multiple GP Prague & San Diego Top 8s)',
      ],
    },
  },
  'historical:worlds-2017:ramunap-vs-scarab': {
    entryId: 'historical:worlds-2017:ramunap-vs-scarab',
    documentedContext:
      'App-curated showcase from the 2017 Magic World Championship in Boston (October 6–8, 2017; KLD–XLN Standard). Javier Dominguez (#2, Red Deck Wins) reached the finals and Kelvin Chew (#3–4, UB Control) reached the semifinals.',
    whyInteresting:
      'The signature Amonkhet & Hour of Devastation duel at Worlds: Ramunap Ruins + Hazoret the Fervent haste pressure against Fatal Push, Search for Azcanta, and The Scarab God control.',
    decks: [
      {
        deckId: 'worlds-2017-305890',
        deckLabel: 'Javier Dominguez — Red Deck Wins (#2)',
        keepableOpener:
          '2–3 lands (ideally including Ramunap Ruins or Sunscorched Desert), a 1-drop (Bomat Courier or Soul-Scar Mage), and 2–3 drop pressure like Earthshaker Khenra or Ahn-Crop Crasher.',
        turnsOneToFour:
          'Establish early damage with Bomat Courier, Earthshaker Khenra, and Ahn-Crop Crasher exert swings before Essence Scatter or Vraska’s Contempt can stabilize, then empty your hand to attack with Hazoret the Fervent.',
        keyCards: ['Hazoret the Fervent', 'Ramunap Ruins', 'Ahn-Crop Crasher', 'Earthshaker Khenra'],
        mistakeToAvoid:
          'Do not trade off Bomat Courier lightly when holding it back or sacrificing it at the right moment refills your hand to push final burn and Ramunap Ruins reach.',
      },
      {
        deckId: 'worlds-2017-305891',
        deckLabel: 'Kelvin Chew — UB Control (#3-4)',
        keepableOpener:
          '3 lands (including Drowned Catacomb or Fetid Pools), cheap interaction (Fatal Push, Censor, or Essence Scatter), and a 4-mana bridge like Vraska’s Contempt or Glimmer of Genius.',
        turnsOneToFour:
          'Contain early Bomat Courier and Earthshaker Khenra with Fatal Push and Essence Extraction, hold Vraska’s Contempt for Hazoret the Fervent, and turn the corner behind Search for Azcanta, Torrential Gearhulk, and The Scarab God.',
        keyCards: ['The Scarab God', 'Search for Azcanta', 'Fatal Push', 'Torrential Gearhulk'],
        mistakeToAvoid:
          'Do not spend Vraska’s Contempt on a 2-drop if Aether Meltdown or Fatal Push is available—Hazoret the Fervent is indestructible and demands exile.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was popular?',
      summary:
        'The 24-player 2017 World Championship invitational (not an open Swiss GP) revolved around a three-pillar Standard triangle of Temur/4c Energy, Ramunap Red, and UB Control.',
      archetypes: [
        'Temur Energy (William Jensen #1, Reid Duke, Owen Turtenwald, Yuuya Watanabe)',
        '4c Energy (Seth Manfield, Martin Müller)',
        'UB Control (Josh Utter-Leyton #3–4, Gerry Thompson, Samuel Black)',
      ],
    },
  },
  'historical:worlds-2017:finals': {
    entryId: 'historical:worlds-2017:finals',
    documentedContext:
      'Documented record: 2017 Magic World Championship Finals (October 8, 2017, Boston; KLD–XLN Standard). William Jensen (#1, Temur Energy) defeated Javier Dominguez (#2, Red Deck Wins) to win the World Championship.',
    whyInteresting:
      'The flagship KLD–XLN Standard title match: Longtusk Cub, Rogue Refiner, Whirler Virtuoso, and Glorybringer mid-range inevitability trying to hold off Hazoret the Fervent and Ramunap Ruins.',
    decks: [
      {
        deckId: 'worlds-2017-305889',
        deckLabel: 'William Jensen — Temur Energy (#1)',
        keepableOpener:
          '2–3 lands (Aether Hub or Botanical Sanctum/Rootbound Crag), Attune with Aether or Servant of the Conduit, and Harnessed Lightning or Magma Spray for turn-1/2 red attackers.',
        turnsOneToFour:
          'Kill Bomat Courier and Earthshaker Khenra with Magma Spray/Harnessed Lightning, stabilize the ground with Rogue Refiner and Whirler Virtuoso Thopters, and close quickly with Bristling Hydra and Glorybringer.',
        keyCards: ['Glorybringer', 'Rogue Refiner', 'Whirler Virtuoso', 'Harnessed Lightning'],
        mistakeToAvoid:
          'Do not tap out recklessly with zero blockers when Hazoret the Fervent can haste in or Ramunap Ruins can close out the last points of life.',
      },
      {
        deckId: 'worlds-2017-305890',
        deckLabel: 'Javier Dominguez — Red Deck Wins (#2)',
        keepableOpener:
          '2–3 lands with red sources, early 1- and 2-drop creatures (Soul-Scar Mage, Bomat Courier, Earthshaker Khenra), and Abrade or Shock to clear Servant of the Conduit or Whirler Virtuoso.',
        turnsOneToFour:
          'Push combat damage before Whirler Virtuoso floods the skies with Thopters, save Abrade or Shock+Soul-Scar Mage shrink math for Bristling Hydra or Glorybringer, and ride Hazoret + Ramunap Ruins over the finish line.',
        keyCards: ['Hazoret the Fervent', 'Ramunap Ruins', 'Soul-Scar Mage', 'Abrade'],
        mistakeToAvoid:
          'Do not throw Shock or Lightning Strike at face on turn 2 if clearing Servant of the Conduit or Longtusk Cub keeps Temur off turn-4 Glorybringer.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was popular?',
      summary:
        'At the 24-player World Championship invitational, 15 documented lists spanned Temur Energy, 4c Energy, Red Deck Wins, and UB Control.',
      archetypes: [
        'UB Control (Kelvin Chew & Josh Utter-Leyton #3–4, Gerry Thompson, Samuel Black)',
        '4c Energy (Seth Manfield, Martin Müller)',
        'Temur Energy & Red Deck Wins (Yuuya Watanabe, Reid Duke, Shi Tian Lee, Martin Juza)',
      ],
    },
  },
  'historical:wmc-2017:gift-vs-uw-control': {
    entryId: 'historical:wmc-2017:gift-vs-uw-control',
    documentedContext:
      'App-curated showcase from the 2017 World Magic Cup in Nice (December 1–3, 2017; Unified KLD–XLN Standard). Japan (featuring Kenta Harane on UW God-Pharaoh’s Gift) defeated Poland (featuring Piotr Głogowski on UW Control) in the finals.',
    whyInteresting:
      'Two sharply contrasting white-blue Hour of Devastation & Ixalan strategies: Kenta Harane’s Minister of Inquiries + Refurbish graveyard combo versus Piotr Głogowski’s cycling-fueled Drake Haven + Settle the Wreckage control.',
    decks: [
      {
        deckId: 'wmc-2017-309953',
        deckLabel: 'Kenta Harane — God-Pharaoh’s Gift (Japan, #1)',
        keepableOpener:
          '2–3 lands (Glacial Fortress or Irrigated Farmland), a graveyard enabler (Minister of Inquiries, Strategic Planning, or Chart a Course), and Refurbish or Champion of Wits.',
        turnsOneToFour:
          'Stock the graveyard with Angel of Invention and God-Pharaoh’s Gift using Minister of Inquiries and Chart a Course, then bait out Censor/Countervailing Winds before resolving Refurbish or hard-casting Gift.',
        keyCards: ["God-Pharaoh's Gift", 'Refurbish', 'Angel of Invention', 'Champion of Wits'],
        mistakeToAvoid:
          'Do not attack blindly with all Gift tokens into four open white/blue mana—Settle the Wreckage punishes full-team swings when one or two threats already force answers.',
      },
      {
        deckId: 'wmc-2017-309947',
        deckLabel: 'Piotr Głogowski — UW Control (Poland, #2)',
        keepableOpener:
          '3 lands (including Glacial Fortress or cycling duals), Censor/Cast Out/Hieroglyphic Illumination, and either Drake Haven or Search for Azcanta.',
        turnsOneToFour:
          'Cycle aggressively to trigger Drake Haven and flip Search for Azcanta, save Cast Out for resolved God-Pharaoh’s Gift, and use Settle the Wreckage or Fumigate to contain swarm turns.',
        keyCards: ['Drake Haven', 'Settle the Wreckage', 'Cast Out', 'Search for Azcanta'],
        mistakeToAvoid:
          'Do not tap out at sorcery speed on turn 4 when your opponent has Angel of Invention or God-Pharaoh’s Gift in the graveyard and four mana ready for Refurbish.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was popular?',
      summary:
        'WMC 2017 used Unified Standard across 3-player national teams (so teammates could not share nonbasic cards), creating diverse spreads among the Top 8 teams.',
      archetypes: [
        'Red Deck Wins (Shota Yasooka, Radoslaw Kaczmarczyk, Moritz Templin)',
        'Temur Energy & 4c Energy (Yuuya Watanabe, Grzegorz Kowalski, Marc Tobiasch)',
        'Mardu Vehicles & RG Electrostatic Pummeler (Phillip Krieger, Andrea Mengucci)',
      ],
    },
  },
  'historical:pt-xln-2017:finals': {
    entryId: 'historical:pt-xln-2017:finals',
    documentedContext:
      'Documented record: Pro Tour Ixalan 2017 Finals (November 4, 2017, Albuquerque; KLD–XLN Standard). Seth Manfield (#1, Sultai Energy) defeated Pascal Maynard (#2, UW God-Pharaoh’s Gift).',
    whyInteresting:
      'Winding Constrictor + Glint-Sleeve Siphoner + The Scarab God midrange pressure tests an explosive Refurbish + God-Pharaoh’s Gift graveyard reanimation deck.',
    decks: [
      {
        deckId: 'pt-xln-2017-307655',
        deckLabel: 'Seth Manfield — Sultai Energy (#1)',
        keepableOpener:
          '2–3 lands (Aether Hub/Botanical Sanctum/Blooming Marsh), Attune with Aether or Glint-Sleeve Siphoner, and Winding Constrictor or Fatal Push.',
        turnsOneToFour:
          'Curve Attune with Aether into Glint-Sleeve Siphoner and Winding Constrictor, apply pressure alongside Longtusk Cub or Rogue Refiner, and lean on Hostage Taker or The Scarab God to out-value Gift.',
        keyCards: ['The Scarab God', 'Winding Constrictor', 'Glint-Sleeve Siphoner', 'Hostage Taker'],
        mistakeToAvoid:
          'Do not leave The Scarab God mana idle when you can exile Angel of Invention from the opponent’s graveyard before Refurbish resolves.',
      },
      {
        deckId: 'pt-xln-2017-307654',
        deckLabel: "Pascal Maynard — UW God-Pharaoh's Gift (#2)",
        keepableOpener:
          '2–3 lands, an early self-mill/loot card (Minister of Inquiries, Chart a Course, or Strategic Planning), and either Refurbish or Angel of Invention.',
        turnsOneToFour:
          'Fill the graveyard on turns 1–3, use Sacred Cat and Fairgrounds Warden to buy time against Winding Constrictor starts, and slam turn-4 Refurbish targeting God-Pharaoh’s Gift.',
        keyCards: ["God-Pharaoh's Gift", 'Refurbish', 'Angel of Invention', 'Minister of Inquiries'],
        mistakeToAvoid:
          'Do not bin your only God-Pharaoh’s Gift without Refurbish backup if Sultai has three mana up and Deathgorge Scavenger or Scarab God pressure.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was popular?',
      summary:
        'PT Ixalan’s Top 8 (eight lists, not the full Swiss field) featured Temur/4c Energy alongside Ramunap Red, Mardu Vehicles, and Jeskai Approach.',
      archetypes: [
        'Temur & 4c Energy (Christian Hauck, Mike Sigrist, Piotr Głogowski, #5–8)',
        'Ramunap Red & Mardu Vehicles (John Rolf, Samuel Ihlenfeldt, #3–4)',
        'Jeskai Approach (Guillaume Matignon, #5–8)',
      ],
    },
  },
  'historical:pt-xln-2017:red-vs-vehicles': {
    entryId: 'historical:pt-xln-2017:red-vs-vehicles',
    documentedContext:
      'App-curated showcase from Pro Tour Ixalan 2017 Top 4 (November 4, 2017, Albuquerque; KLD–XLN Standard). Both John Rolf (Red Deck Wins) and Samuel Ihlenfeldt (Mardu Vehicles) reached the semifinals.',
    whyInteresting:
      'Two defining 2017 aggro pillars face off: Hazoret + Ramunap Ruins mono-red burn-and-haste against Heart of Kiran + Toolcraft Exemplar + Unlicensed Disintegration Mardu Vehicles.',
    decks: [
      {
        deckId: 'pt-xln-2017-307658',
        deckLabel: 'John Rolf — Red Deck Wins (#3-4)',
        keepableOpener:
          '2–3 lands, Bomat Courier or Soul-Scar Mage, and Abrade or Shock to disrupt Toolcraft Exemplar and Heart of Kiran.',
        turnsOneToFour:
          'Kill Toolcraft Exemplar or Scrapheap Scrounger early, save Abrade for Heart of Kiran or Aethersphere Harvester, and close with Earthshaker Khenra, Hazoret the Fervent, and Ramunap Ruins.',
        keyCards: ['Hazoret the Fervent', 'Abrade', 'Rampaging Ferocidon', 'Ramunap Ruins'],
        mistakeToAvoid:
          'Do not tap out ignoring Heart of Kiran—holding Abrade at instant speed breaks up Mardu’s best flying clock and lifelink defense.',
      },
      {
        deckId: 'pt-xln-2017-307659',
        deckLabel: 'Samuel Ihlenfeldt — Mardu Vehicles (#3-4)',
        keepableOpener:
          '2–3 lands with white/black/red access, a 1-drop artifact creature (Toolcraft Exemplar or Inventor’s Apprentice), and Heart of Kiran or Fatal Push.',
        turnsOneToFour:
          'Deploy Toolcraft Exemplar and Heart of Kiran on curve, save Fatal Push or Unlicensed Disintegration for Hazoret/Khenra, and use Aethersphere Harvester lifelink or Pia Nalaar to swing the damage race.',
        keyCards: [
          'Heart of Kiran',
          'Toolcraft Exemplar',
          'Unlicensed Disintegration',
          'Aethersphere Harvester',
        ],
        mistakeToAvoid:
          'Do not expose Heart of Kiran uncrewed when blocking matters, and watch out for Rampaging Ferocidon turning off Aethersphere Harvester lifegain.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was popular?',
      summary:
        'PT Ixalan’s Top 8 (a snapshot of the top eight pilots, not the full Swiss field) was anchored by Energy decks alongside UW Gift, Red, Mardu Vehicles, and Jeskai Approach.',
      archetypes: [
        'Sultai Energy & UW God-Pharaoh’s Gift (Seth Manfield #1, Pascal Maynard #2)',
        'Temur & 4c Energy (Christian Hauck, Mike Sigrist, Piotr Głogowski, #5–8)',
        'Jeskai Approach (Guillaume Matignon, #5–8)',
      ],
    },
  },
  'historical:pt-rtr-2012-modern:jund-vs-scapeshift': {
    entryId: 'historical:pt-rtr-2012-modern:jund-vs-scapeshift',
    documentedContext:
      'App-curated showcase from Pro Tour Return to Ravnica 2012 Modern Top 4 (October 21, 2012, Seattle; 8ED–RTR Modern). Both David Ochoa (Jund) and Shi Tian Lee (Scapeshift) reached the semifinals.',
    whyInteresting:
      'Classic 2012 Modern attrition versus spell-based combo: Deathrite Shaman + Bloodbraid Elf + Thoughtseize Jund trying to strip and outrace Cryptic Command + Valakut Scapeshift.',
    decks: [
      {
        deckId: 'pt-rtr-2012-221859',
        deckLabel: 'David Ochoa — Jund (#3-4)',
        keepableOpener:
          '2–3 lands, turn-1 discard or Deathrite Shaman, and a fast threat like Tarmogoyf or Dark Confidant.',
        turnsOneToFour:
          'Lead with Thoughtseize/Inquisition of Kozilek to strip Scapeshift or Cryptic Command, pressure life totals with Tarmogoyf and Geralf’s Messenger, and keep them below seven-land lethal.',
        keyCards: ['Thoughtseize', 'Tarmogoyf', 'Bloodbraid Elf', 'Liliana of the Veil'],
        mistakeToAvoid:
          'Do not keep slow removal-heavy hands with no clock or discard—Scapeshift turns every draw step into a live topdeck once it reaches seven lands.',
      },
      {
        deckId: 'pt-rtr-2012-221858',
        deckLabel: 'Shi Tian Lee — Scapeshift (#3-4)',
        keepableOpener:
          '3 lands (blue/green/red), Search for Tomorrow or Sakura-Tribe Elder, and Remand or Izzet Charm to slow Jund’s turn-2/3 threats.',
        turnsOneToFour:
          'Suspend Search for Tomorrow on turn 1, chump-block Tarmogoyf with Sakura-Tribe Elder while ramping to seven lands, and protect your life total with Cryptic Command tap-downs until Scapeshift is lethal.',
        keyCards: ['Scapeshift', 'Valakut, the Molten Pinnacle', 'Cryptic Command', 'Sakura-Tribe Elder'],
        mistakeToAvoid:
          'Do not cast Scapeshift at 7 lands unless your library still has enough Mountains and Valakut triggers to deal lethal damage.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was popular?',
      summary:
        'PT RTR’s Top 8 (a subset of the field) featured three Jund lists alongside Sunny Side Up Eggs, Affinity, Modern Caw-Blade, and UG Infect.',
      archetypes: [
        'Sunny Side Up (Stanislav Cifka, #1) & Jund (Yuuya Watanabe #2, Willy Edel #5–8)',
        'Affinity & UG Infect (Pedro Carvalho & Kelvin Chew, #5–8)',
        'Modern Caw-Blade (Eduardo Sajgalik, #5–8)',
      ],
    },
  },
  'historical:pt-rtr-2012-modern:affinity-vs-infect': {
    entryId: 'historical:pt-rtr-2012-modern:affinity-vs-infect',
    documentedContext:
      'App-curated showcase from Pro Tour Return to Ravnica 2012 Modern Top 8 (October 21, 2012, Seattle). Both Pedro Carvalho (Affinity) and Kelvin Chew (Infect Combo) reached the quarterfinals.',
    whyInteresting:
      'Two of Modern’s fastest linear decks sprint to turn 3–4: Cranial Plating artifact flyers versus Glistener Elf + Might of Old Krosa poison bursts.',
    decks: [
      {
        deckId: 'pt-rtr-2012-221860',
        deckLabel: 'Pedro Carvalho — Affinity (#5-8)',
        keepableOpener:
          '2 mana sources (including Mox Opal or Springleaf Drum), cheap artifact bodies (Ornithopter, Memnite, Signal Pest), and Cranial Plating or Steel Overseer.',
        turnsOneToFour:
          'Dump your hand for Metalcraft on turns 1–2, hold up Welding Jar or Ornithopter/Vault Skirge blockers against Glistener Elf, and close rapidly with Cranial Plating or Arcbound Ravager.',
        keyCards: ['Cranial Plating', 'Arcbound Ravager', 'Mox Opal', 'Vault Skirge'],
        mistakeToAvoid:
          'Do not tap out all your blockers when Infect has green mana and a creature on board—leaving an Ornithopter or Blinkmoth Nexus up forces them to spend pump spells.',
      },
      {
        deckId: 'pt-rtr-2012-221857',
        deckLabel: 'Kelvin Chew — Infect Combo (#5-8)',
        keepableOpener:
          '2 lands (or Noble Hierarch + 1 land), an infect creature (Glistener Elf, Blighted Agent, or Inkmoth Nexus), and 1–2 pump/protection spells like Vines of Vastwood or Might of Old Krosa.',
        turnsOneToFour:
          'Lead with Noble Hierarch or Glistener Elf, push evasive poison through Blighted Agent or Inkmoth Nexus, and hold Apostle’s Blessing or Vines of Vastwood for Galvanic Blast.',
        keyCards: ['Blighted Agent', 'Glistener Elf', 'Might of Old Krosa', 'Vines of Vastwood'],
        mistakeToAvoid:
          'Do not cast Might of Old Krosa on your own main phase if Affinity has open mana—waiting until after blockers are declared avoids blowouts.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was popular?',
      summary:
        'PT RTR’s Top 8 (eight decks, not the full Swiss field) was anchored by three Jund decks plus Sunny Side Up, Scapeshift, Affinity, Caw-Blade, and Infect.',
      archetypes: [
        'Sunny Side Up & Jund (Stanislav Cifka #1, Yuuya Watanabe #2)',
        'Scapeshift (Shi Tian Lee, #3–4)',
        'Modern Caw-Blade (Eduardo Sajgalik, #5–8)',
      ],
    },
  },
  'historical:gp-chicago-2012-modern:jund-vs-cawblade': {
    entryId: 'historical:gp-chicago-2012-modern:jund-vs-cawblade',
    documentedContext:
      'App-curated showcase from Grand Prix Chicago 2012 Modern Top 4 (November 11, 2012). Jacob Wilson (#1, Jund) won the event, while Edgar Flores (#3–4, Caw-Blade) reached the semifinals.',
    whyInteresting:
      'Late-2012 Jund armed with Lingering Souls and Deathrite Shaman tests Edgar Flores’s Geist of Saint Traft + Restoration Angel + Cryptic Command UW tempo-control list.',
    decks: [
      {
        deckId: 'gp-chicago-2012-222386',
        deckLabel: 'Jacob Wilson — Jund (#1)',
        keepableOpener:
          '2–3 lands, turn-1 discard or Deathrite Shaman, and Lingering Souls or Tarmogoyf to contest Geist of Saint Traft.',
        turnsOneToFour:
          'Strip Restoration Angel or Cryptic Command with Thoughtseize, deploy Lingering Souls or Liliana of the Veil edicts to answer hexproof Geist of Saint Traft, and grind out card advantage with Dark Confidant and Bloodbraid Elf.',
        keyCards: ['Lingering Souls', 'Liliana of the Veil', 'Deathrite Shaman', 'Bloodbraid Elf'],
        mistakeToAvoid:
          'Do not waste Liliana of the Veil’s -2 edict on a Wall of Omens or Snapcaster Mage when Geist of Saint Traft can hit the board next turn.',
      },
      {
        deckId: 'gp-chicago-2012-222384',
        deckLabel: 'Edgar Flores — UW Caw-Blade (#3-4)',
        keepableOpener:
          '3 lands (including Tectonic Edge or Celestial Colonnade), cheap interaction (Spell Snare, Path to Exile, or Mana Leak), and Snapcaster Mage or Geist of Saint Traft.',
        turnsOneToFour:
          'Counter Tarmogoyf or Dark Confidant with Spell Snare/Mana Leak, exile Deathrite Shaman with Path to Exile, and turn the corner with Geist of Saint Traft, Restoration Angel, and Celestial Colonnade.',
        keyCards: ['Geist of Saint Traft', 'Restoration Angel', 'Snapcaster Mage', 'Cryptic Command'],
        mistakeToAvoid:
          'Do not tap out at sorcery speed on turn 3 into an open black/green board without checking Liliana of the Veil.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was popular?',
      summary:
        'GP Chicago’s Top 8 (eight lists, not the entire Swiss room) featured an all-Jund finals (Jacob Wilson over Josh Utter-Leyton) alongside Caw-Blade, Affinity, Birthing Pod, Gifts Control, Gr Tron, and Twin.',
      archetypes: [
        'Jund (Jacob Wilson #1, Josh Utter-Leyton #2)',
        'Twin Exarch (Michael Simon, #5–8)',
        'Affinity, Birthing Pod, Gifts Control & Gr Tron (#4 & #5–8)',
      ],
    },
  },
  'historical:gp-antwerp-2013-modern:twin-vs-jund': {
    entryId: 'historical:gp-antwerp-2013-modern:twin-vs-jund',
    documentedContext:
      'App-curated showcase from Grand Prix Antwerp 2013 Modern Top 4 (October 27, 2013). Patrick Dickmann (#1, Twin Exarch) won the event, and Nazar Sotiriadi (#3–4, Jund) reached the semifinals.',
    whyInteresting:
      'One of Modern’s defining rivalries: Patrick Dickmann’s flash tempo-combo UR Splinter Twin dancing around Nazar Sotiriadi’s discard, Abrupt Decay, and Liliana of the Veil Jund.',
    decks: [
      {
        deckId: 'gp-antwerp-2013-234234',
        deckLabel: 'Patrick Dickmann — Twin Exarch (#1)',
        keepableOpener:
          '2–3 lands, Serum Visions or Remand, and either Snapcaster Mage/Vendilion Clique or Lightning Bolt/Grim Lavamancer to control early creatures.',
        turnsOneToFour:
          'Play at instant speed with Snapcaster Mage, Pestermite, and Remand, chip away with Grim Lavamancer and flash flyers, and threaten Deceiver Exarch + Splinter Twin whenever Jund taps low or runs out of Abrupt Decay.',
        keyCards: ['Splinter Twin', 'Snapcaster Mage', 'Pestermite', 'Cryptic Command'],
        mistakeToAvoid:
          'Do not jam Splinter Twin into open BG mana when Jund can hold Abrupt Decay (uncounterable) or Terminate.',
      },
      {
        deckId: 'gp-antwerp-2013-234236',
        deckLabel: 'Nazar Sotiriadi — Jund (#3-4)',
        keepableOpener:
          '2–3 lands, turn-1 discard or Deathrite Shaman, and instant removal (Abrupt Decay, Terminate, or Lightning Bolt) plus Tarmogoyf.',
        turnsOneToFour:
          'Shred Twin’s hand with Inquisition of Kozilek and Thoughtseize, deploy Tarmogoyf or Scavenging Ooze while keeping two mana open for Abrupt Decay/Terminate, and pressure Twin with Raging Ravine.',
        keyCards: ['Abrupt Decay', 'Liliana of the Veil', 'Tarmogoyf', 'Deathrite Shaman'],
        mistakeToAvoid:
          'Do not tap out completely on turn 4+ without instant-speed removal if Twin has three or four mana open.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was popular?',
      summary:
        'GP Antwerp’s Top 8 (eight lists, not the full tournament) saw two UR Twin decks alongside Gr Tron, Jund, Affinity, UG Infect, and two Living End lists.',
      archetypes: [
        'Gr Tron (Fabrizio Anteri, #2) & Twin Exarch (Thomas Hendriks, #5–8)',
        'Living End (Rasmus Björklund #3–4, Alexandre Bonneau #5–8)',
        'Affinity & Infect Combo (Daniel Fior & Hermann Rúnarsson, #5–8)',
      ],
    },
  },
  'historical:pt-bng-2014-modern:affinity-vs-storm': {
    entryId: 'historical:pt-bng-2014-modern:affinity-vs-storm',
    documentedContext:
      'App-curated showcase from Pro Tour Born of the Gods 2014 Modern Top 8 (February 23, 2014, Valencia). Both Christian Seibold (Affinity) and Chris Fennell (UR Storm) reached the quarterfinals.',
    whyInteresting:
      'Two hyper-synergistic Modern engines race head-to-head: Mox Opal + Cranial Plating combat damage before Past in Flames + Grapeshot counts to 20.',
    decks: [
      {
        deckId: 'pt-bng-2014-238470',
        deckLabel: 'Christian Seibold — Affinity (#5-8)',
        keepableOpener:
          '2 mana sources (Darksteel Citadel, Mox Opal, or Springleaf Drum), 0-drop artifacts, and Cranial Plating or Arcbound Ravager.',
        turnsOneToFour:
          'Maximize turn-1/2 board presence for Metalcraft, deploy Cranial Plating or Steel Overseer immediately, and race to lethal before Storm untaps with Goblin Electromancer on turn 4.',
        keyCards: ['Cranial Plating', 'Arcbound Ravager', 'Mox Opal', 'Inkmoth Nexus'],
        mistakeToAvoid:
          'Do not slow-roll artifacts for value—every turn you delay lethal gives Storm another draw step to assemble Desperate Ritual + Past in Flames.',
      },
      {
        deckId: 'pt-bng-2014-238471',
        deckLabel: 'Chris Fennell — UR Storm (#5-8)',
        keepableOpener:
          '2 lands, Goblin Electromancer or Serum Visions/Faithless Looting, and ritual mana (Desperate Ritual / Manamorphose) or Lightning Bolt.',
        turnsOneToFour:
          'Use Lightning Bolt on Steel Overseer or Cranial Plating carriers if needed to survive to turn 4, sculpt with Gitaxian Probe and Serum Visions, and chain Manamorphose + rituals into Past in Flames and Grapeshot.',
        keyCards: ['Past in Flames', 'Grapeshot', 'Goblin Electromancer', 'Manamorphose'],
        mistakeToAvoid:
          'Do not tap out for Goblin Electromancer on turn 2 if Affinity has lethal on turn 3 and you have a Lightning Bolt that buys an entire turn.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was popular?',
      summary:
        'PT Born of the Gods’s Top 8 (eight decks, not the whole field) featured UWr Control, Melira Pod, three Splinter Twin lists, Blue Moon, Affinity, and UR Storm.',
      archetypes: [
        'UWr Control (Shaun McLaren, #1) & Melira Pod (Jacob Wilson, #2)',
        'RUG Twin, Twin Exarch & Patriot Twin (#3–4 & #5–8)',
        'Blue Moon (Lee Shi Tian, #5–8)',
      ],
    },
  },
  'historical:pt-frf-2015-modern:abzan-vs-burn': {
    entryId: 'historical:pt-frf-2015-modern:abzan-vs-burn',
    documentedContext:
      'App-curated showcase from Pro Tour Fate Reforged 2015 Modern Top 8 (February 8, 2015, Washington, D.C.). Jesse Hampton (Abzan) reached the semifinals and Lee Shi Tian (Burn) reached the quarterfinals.',
    whyInteresting:
      'Freshly printed Siege Rhino & Tasigur Abzan Midrange tries to survive Eidolon of the Great Revel and Boros Charm burn damage without getting punished by its own Thoughtseizes and fetch-shocklands.',
    decks: [
      {
        deckId: 'pt-frf-2015-251635',
        deckLabel: 'Jesse Hampton — Abzan (#3-4)',
        keepableOpener:
          '2–3 lands (preserving life by fetching basics when possible), cheap removal (Abrupt Decay or Path to Exile), and Siege Rhino or Scavenging Ooze.',
        turnsOneToFour:
          'Preserve your life total against shocks/Thoughtseize, remove Goblin Guide and Eidolon of the Great Revel cleanly, and stabilize out of burn range with Scavenging Ooze and turn-4 Siege Rhino.',
        keyCards: ['Siege Rhino', 'Scavenging Ooze', 'Abrupt Decay', 'Tarmogoyf'],
        mistakeToAvoid:
          'Do not cast Thoughtseize or fetch untapped shocklands casually—against Burn, 2–3 self-inflicted damage equals a free Lightning Bolt.',
      },
      {
        deckId: 'pt-frf-2015-251637',
        deckLabel: 'Lee Shi Tian — Burn (#5-8)',
        keepableOpener:
          '2 lands, a turn-1 creature (Goblin Guide or Monastery Swiftspear), and 2–3 burn spells (Lava Spike, Rift Bolt, Boros Charm, or Lightning Helix).',
        turnsOneToFour:
          'Push early creature damage before Tarmogoyf walls the ground, punish cheap spells with Eidolon of the Great Revel, and save Skullcrack for Siege Rhino or Scavenging Ooze lifegain.',
        keyCards: ['Goblin Guide', 'Eidolon of the Great Revel', 'Boros Charm', 'Skullcrack'],
        mistakeToAvoid:
          'Do not fire Skullcrack prematurely when Abzan has four mana up—holding two mana up can negate Siege Rhino’s 3-life drain.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was popular?',
      summary:
        'PT Fate Reforged’s Top 8 (eight lists, not the full field) had three Abzan lists, two Twin Exarch lists, two Burn lists, and Bloom Titan.',
      archetypes: [
        'Twin Exarch (Antonio Del Moral León #1, Jelger Wiegersma #3–4)',
        'Bloom Titan (Justin Cohen, #2)',
        'Abzan & Burn (Jacob Wilson, Eric Froehlich, Seth Manfield, #5–8)',
      ],
    },
  },
  'historical:gp-pittsburgh-2015-modern:finals': {
    entryId: 'historical:gp-pittsburgh-2015-modern:finals',
    documentedContext:
      'Documented record: Grand Prix Pittsburgh 2015 Modern Finals (November 22, 2015). Alex Bianchi (#1, UWR Twin) defeated Aaron Webster (#2, Affinity) to win the Grand Prix.',
    whyInteresting:
      'Path to Exile, Lightning Bolt, Electrolyze, and Restoration Angel + Splinter Twin flash control squares off against Mox Opal + Cranial Plating + Arcbound Ravager artifact speed.',
    decks: [
      {
        deckId: 'gp-pittsburgh-2015-262514',
        deckLabel: 'Alex Bianchi — UWR Twin (#1)',
        keepableOpener:
          '3 lands, cheap red/white removal (Lightning Bolt, Path to Exile, or Electrolyze), and Snapcaster Mage or Deceiver Exarch.',
        turnsOneToFour:
          'Sweep early Ornithopter/Signal Pest/Steel Overseer boards with Bolt and Electrolyze, hold Path to Exile for Etched Champion or Ravager, and assemble Deceiver Exarch + Splinter Twin or Restoration Angel once Affinity runs low on gas.',
        keyCards: ['Lightning Bolt', 'Path to Exile', 'Splinter Twin', 'Restoration Angel'],
        mistakeToAvoid:
          'Do not tap out at sorcery speed on turn 3–4 if Affinity still has Cranial Plating and Inkmoth Nexus ready to threaten lethal poison.',
      },
      {
        deckId: 'gp-pittsburgh-2015-262513',
        deckLabel: 'Aaron Webster — Affinity (#2)',
        keepableOpener:
          '2 mana sources (including Mox Opal or Springleaf Drum), early cheap creatures, and Etched Champion or Cranial Plating.',
        turnsOneToFour:
          'Lean on Etched Champion (protection from all colors with Metalcraft) against UWR’s Bolts and Paths, diversify threats around Electrolyze, and keep Spellskite ready to redirect Splinter Twin.',
        keyCards: ['Etched Champion', 'Arcbound Ravager', 'Cranial Plating', 'Spellskite'],
        mistakeToAvoid:
          'Do not sacrifice your board to Arcbound Ravager into open white or red mana—Path to Exile or Lightning Bolt can strand the modular counters.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was popular?',
      summary:
        'GP Pittsburgh’s Top 8 (eight lists, not the entire Swiss field) featured three Twin lists and two Affinity lists alongside Craig Wescoe’s Hatebear, Grixis Control, and Valakut.',
      archetypes: [
        'Affinity (Robert Cucunato, #3–4) & Hatebear (Craig Wescoe, #3–4)',
        'Twin Exarch (Benjamin Nikolich & Robert Long, #5–8)',
        'Grixis Control & Valakut (Corey Burkhart & Thien Nguyen, #5–8)',
      ],
    },
  },
  'historical:gp-la-2016-modern:jund-vs-tron': {
    entryId: 'historical:gp-la-2016-modern:jund-vs-tron',
    documentedContext:
      'App-curated showcase from Grand Prix Los Angeles 2016 Modern Top 8 (May 22, 2016). Javier Dominguez (Jund) reached the semifinals and Joe Lossett (UrzaTron) reached the quarterfinals.',
    whyInteresting:
      'One of Modern’s most iconic polar-opposite matchups: Thoughtseize, Tarmogoyf, and Liliana of the Veil trying to outrace Karn Liberated, Ugin, and Ulamog, the Ceaseless Hunger.',
    decks: [
      {
        deckId: 'gp-la-2016-271918',
        deckLabel: 'Javier Dominguez — Jund (#3-4)',
        keepableOpener:
          '2–3 lands (ideally Raging Ravine), turn-1 discard (Thoughtseize/Inquisition), and a fast clock like Tarmogoyf or Dark Confidant.',
        turnsOneToFour:
          'Strip Expedition Map, Sylvan Scrying, or Karn Liberated early, apply maximum combat pressure with Tarmogoyf and Raging Ravine, and close before Tron stabilizes behind Wurmcoil Engine or Ugin.',
        keyCards: ['Tarmogoyf', 'Thoughtseize', 'Liliana of the Veil', "Kolaghan's Command"],
        mistakeToAvoid:
          'Do not keep slow Terminate/Abrupt Decay hands without a fast clock—Tron punishes passive midrange draws as soon as it hits seven mana.',
      },
      {
        deckId: 'gp-la-2016-271916',
        deckLabel: 'Joe Lossett — UrzaTron (#5-8)',
        keepableOpener:
          '2 Urza lands (or 1 Urza land + Expedition Map/Sylvan Scrying), Chromatic Star/Sphere, and a turn-3/4 payoff like Karn Liberated or Wurmcoil Engine.',
        turnsOneToFour:
          'Assemble Urza’s Mine, Power Plant, and Tower by turn 3–4 using Expedition Map, Ancient Stirrings, and Sylvan Scrying, then take over with Karn Liberated, Wurmcoil Engine, or Ugin, the Spirit Dragon.',
        keyCards: ['Karn Liberated', 'Ugin, the Spirit Dragon', 'Wurmcoil Engine', 'Ancient Stirrings'],
        mistakeToAvoid:
          'Do not expose your lone Tron piece tutor casually into discard when sequencing Chromatic Star + Ancient Stirrings lets you find the missing piece safely.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was popular?',
      summary:
        'GP Los Angeles’s Top 8 (a snapshot of eight finalists, not the full field) showcased wide post-Eldrazi Winter Modern diversity.',
      archetypes: [
        'Merfolk (Simon Slutsky, #1) & Affinity (Ethan Brown #2, Alex To #5–8)',
        'Bant Eldrazi Aggro (Pascal Maynard, #3–4)',
        'Abzan Company & Grixis Control (Erik Carson & Corey Burkhart, #5–8)',
      ],
    },
  },
};

const COMMANDER_ELVEN_VS_PLUNDER: MatchupBriefing = {
  entryId: 'commander:commander-precons',
  documentedContext:
    'Golgari Elves versus Golgari Graveyard recursion in 100-card 1v1 Commander (40 starting life, command zone active).',
  whyInteresting:
    'Both decks share black-green removal and mana acceleration, turning the match into a race between Lathril going wide with Elf lords and Meren locking down the board through repeatable creature recursion.',
  decks: [
    {
      deckId: 'elven-empire',
      deckLabel: 'Elven Empire (Golgari Elves)',
      keepableOpener:
        'Keep 2-3 lands with an early mana Elf such as Elvish Mystic or Jaspera Sentinel plus either a lord or card-flow engine like Beast Whisperer.',
      turnsOneToFour:
        'Deploy mana dorks on turns 1-2, land Lathril, Blade of the Elves or Imperious Perfect on turn 3, and pressure early before Meren reaches four or five experience counters.',
      keyCards: [
        'Lathril, Blade of the Elves',
        'Elvish Archdruid',
        'Imperious Perfect',
        'Beast Whisperer',
        'Binding the Old Gods',
      ],
      mistakeToAvoid:
        'Do not overextend into Eyeblight Massacre or Shriekmaw chains without holding Elven Ambush or card draw to rebuild.',
    },
    {
      deckId: 'plunder-the-graves',
      deckLabel: 'Plunder the Graves (Golgari Graveyard)',
      keepableOpener:
        'Look for green ramp creatures like Sakura-Tribe Elder or Wood Elves alongside an early sacrifice outlet or removal creature.',
      turnsOneToFour:
        'Accelerate your mana while filling the graveyard with Satyr Wayfinder and Viridian Emissary, then stick Meren of Clan Nel Toth once a sacrifice value loop is online.',
      keyCards: [
        'Meren of Clan Nel Toth',
        'Sakura-Tribe Elder',
        'Eternal Witness',
        'Shriekmaw',
        'Butcher of Malakir',
      ],
      mistakeToAvoid:
        'Avoid tapping out for Meren with an empty graveyard when Lathril threatens lethal board scaling on the swing back.',
    },
  ],
};

const COMMANDER_INVENT_VS_MARDU: MatchupBriefing = {
  entryId: 'commander:commander-precons',
  documentedContext:
    'Four-color artifact combo-control against Mardu token aggression in 100-card 1v1 Commander.',
  whyInteresting:
    'Zurgo Stormrender rewards aggressive combat and sacrifice triggers every turn, forcing Breya to stabilize with cheap artifact bodies, sweepers, and Skullclamp value before life totals collapse.',
  decks: [
    {
      deckId: 'invent-superiority',
      deckLabel: 'Invent Superiority (4C Artifacts)',
      keepableOpener:
        'Keep 3 lands with two-color mana fixing or a mana rock like Sol Ring or Everflowing Chalice and early defensive plays such as Baleful Strix.',
      turnsOneToFour:
        'Use Etherium Sculptor and Signets to smooth all four colors while trading Thopters into early attackers, setting up Breya, Etherium Shaper as removal and life-gain stabilization.',
      keyCards: [
        'Breya, Etherium Shaper',
        'Etherium Sculptor',
        'Baleful Strix',
        'Myr Battlesphere',
        'Skullclamp',
      ],
      mistakeToAvoid:
        'Do not tap low for greedy sorcery recursion while Mardu threatens red haste burst or an unanswered Hero of Bladehold.',
    },
    {
      deckId: 'mardu-surge',
      deckLabel: 'Mardu Surge (Mardu Tokens)',
      keepableOpener:
        'Prioritize curving out on turns 1-3 with aggressive token makers like Adeline, Resplendent Cathar or Ophiomancer plus a clean answer to Breya.',
      turnsOneToFour:
        'Push early combat damage with attack triggers and mobilize tokens, using Zurgo Stormrender to convert chump blocks and sacrifice outlets into steady card flow and life drain.',
      keyCards: [
        'Zurgo Stormrender',
        'Adeline, Resplendent Cathar',
        'Hero of Bladehold',
        'Ophiomancer',
        'Swords to Plowshares',
      ],
      mistakeToAvoid:
        'Do not let Breya sit untapped with two artifacts on board when your high-toughness attack threats are vulnerable to -4/-4.',
    },
  ],
};

const COMMANDER_UNDEAD_VS_VELOCI: MatchupBriefing = {
  entryId: 'commander:commander-precons',
  documentedContext:
    'Dimir Zombie attrition versus Naya Dinosaur ramp and discover value in 100-card 1v1 Commander.',
  whyInteresting:
    'Wilhelt turns every Zombie trade and sacrifice into decayed bodies and extra draws, while Pantlaza goes way over the top with discover triggers, cost-reduced Dinosaurs, and Enrage fight chains.',
  decks: [
    {
      deckId: 'undead-unleashed',
      deckLabel: 'Undead Unleashed (Dimir Zombies)',
      keepableOpener:
        'Keep 2-3 lands with blue-black mana, an early Zombie or mana rock, and either Death Baron, Diregraf Colossus, or a clean removal spell.',
      turnsOneToFour:
        'Establish Wilhelt, the Rotcleaver alongside non-decayed Zombies so trades replenish your board, then pivot with Death Baron deathtouch blockers or Empty the Laboratory.',
      keyCards: [
        'Wilhelt, the Rotcleaver',
        'Death Baron',
        'Diregraf Colossus',
        'Empty the Laboratory',
        'Prowling Geistcatcher',
      ],
      mistakeToAvoid:
        'Do not fire Fleshbag Marauder or sacrifice outlets prematurely when holding up deathtouch Zombies can stonewall a massive trample Dinosaur.',
    },
    {
      deckId: 'veloci-ramp-tor',
      deckLabel: 'Veloci-ramp-tor (Naya Dinosaurs)',
      keepableOpener:
        'Keep 3 lands plus turn-2 ramp like Farseek, Cultivate, or Topiary Stomper so you can chain Pantlaza, Sun-Favored into free discover spells.',
      turnsOneToFour:
        'Ramp lands first so Topiary Stomper turns on early and Pantlaza triggers immediately on entry, then deploy Rhythm of the Wild and Temple Altisaur to dominate combat.',
      keyCards: [
        'Pantlaza, Sun-Favored',
        'Topiary Stomper',
        'Rhythm of the Wild',
        'Wayta, Trainer Prodigy',
        'Apex Altisaur',
      ],
      mistakeToAvoid:
        'Do not tap out into open Dimir mana without leaving haste or instant interaction if Aetherspouts or a deathtouch Zombie wall is online.',
    },
  ],
};

const COMMANDER_DRACONIC_VS_ELEMENTS: MatchupBriefing = {
  entryId: 'commander:commander-precons',
  documentedContext:
    'Five-color Dragons versus five-color Elementals in 100-card 1v1 Commander (40 starting life, command zone active).',
  whyInteresting:
    "The Ur-Dragon's Eminence discount turns every mid-game Dragon into an undercosted aerial threat that snowballs into free permanents, while Ashling, the Limitless turns evoke Elementals into explosive enter-the-battlefield chains backed by Yarok and Omnath.",
  decks: [
    {
      deckId: 'draconic-domination',
      deckLabel: 'Draconic Domination (5C Dragons)',
      keepableOpener:
        "Keep 3 lands covering at least three colors plus a ramp piece such as Sol Ring, Cultivate, or Herald's Horn alongside a discounted four- or five-mana Dragon.",
      turnsOneToFour:
        'Fix your five colors and leverage The Ur-Dragon from the command zone to cast Dragons ahead of schedule, setting up Ramos, Dragon Engine or Taigam, Ojutai Master before Elemental engines take over.',
      keyCards: [
        'The Ur-Dragon',
        "Herald's Horn",
        'Ramos, Dragon Engine',
        'Taigam, Ojutai Master',
        'Deathbringer Regent',
      ],
      mistakeToAvoid:
        "Do not tap out into Bane of Progress while leaning on mana rocks, Herald's Horn, and Monastery Siege without flying pressure already on board.",
    },
    {
      deckId: 'dance-of-the-elements',
      deckLabel: 'Dance of the Elements (5C Elementals)',
      keepableOpener:
        'Keep 3 lands with green fixing, an early mana or card-flow piece like Selvala, Heart of the Wilds or Realmwalker, and an impactful Elemental such as Fury or Omnath, Locus of the Roil.',
      turnsOneToFour:
        'Stabilize your mana with green ramp and Springleaf Parade tokens, then stick Ashling, the Limitless or Yarok, the Desecrated to double up evoke and landfall triggers.',
      keyCards: [
        'Ashling, the Limitless',
        'Yarok, the Desecrated',
        'Omnath, Locus of the Roil',
        'Fury',
        'Bane of Progress',
      ],
      mistakeToAvoid:
        'Avoid evoking key Elementals before Ashling, the Limitless is online unless you urgently need Fury or Bane of Progress to clear an opposing threat.',
    },
  ],
};

const COMMANDER_ELDRAZI_VS_VAMPIRES: MatchupBriefing = {
  entryId: 'commander:commander-precons',
  documentedContext:
    'Colorless Eldrazi ramp versus Mardu Vampire go-wide aggro in 100-card 1v1 Commander (40 starting life, command zone active).',
  whyInteresting:
    "Zhulodok, Void Gorger turns seven-mana colorless titans into double-cascade haymakers backed by Forsaken Monument and Ugin, the Ineffable, while Edgar Markov's Eminence floods the board with Vampire tokens to race before the Eldrazi top end takes over.",
  decks: [
    {
      deckId: 'eldrazi-unbound',
      deckLabel: 'Eldrazi Unbound (Colorless Eldrazi)',
      keepableOpener:
        'Keep 3 colorless lands, two pieces of early mana acceleration or cost reduction such as Sol Ring, Forsaken Monument, or Ugin, the Ineffable, and a seven-mana payoff for Zhulodok, Void Gorger.',
      turnsOneToFour:
        'Accelerate colorless mana aggressively, use Endless Atlas or Mystic Forge to smooth draws, and deploy Skittering Cicada or Ancient Stone Idol to blunt early Vampire attacks before chaining cascades.',
      keyCards: [
        'Zhulodok, Void Gorger',
        'Forsaken Monument',
        'Ugin, the Ineffable',
        'Darksteel Monolith',
        'Desecrate Reality',
      ],
      mistakeToAvoid:
        'Do not tap out for a slow utility artifact when Edgar Markov can punish an empty board; hold up Desecrate Reality or All Is Dust to sweep colored threats.',
    },
    {
      deckId: 'vampiric-bloodlust',
      deckLabel: 'Vampiric Bloodlust (Mardu Vampires)',
      keepableOpener:
        'Keep 3 lands producing at least two Mardu colors, two cheap Vampires to trigger Edgar Markov from the command zone immediately, and either interaction or a tribal payoff like Captivating Vampire.',
      turnsOneToFour:
        "Curve out with one- and two-mana Vampires so Eminence builds an early army, then press damage with Bloodsworn Steward, Patron of the Vein, or Mathas, Fiend Seeker while keeping Teferi's Protection ready against sweepers.",
      keyCards: [
        'Edgar Markov',
        "Teferi's Protection",
        'Captivating Vampire',
        'Patron of the Vein',
        'Fell the Mighty',
      ],
      mistakeToAvoid:
        "Avoid overcommitting your entire hand into All Is Dust or Ugin, the Ineffable without Teferi's Protection or Skeletal Scrying to refuel.",
    },
  ],
};

const COMMANDER_HEAVENLY_VS_WORLD_SHAPER: MatchupBriefing = {
  entryId: 'commander:commander-precons',
  documentedContext:
    'Classic Mardu Angels, Demons, and Dragons versus Jund Lands Spacecraft synergy in 100-card 1v1 Commander (40 starting life, command zone active).',
  whyInteresting:
    'Kaalia of the Vast threatens explosive early haymakers like Archangel of Strife, Avatar of Slaughter, and Dread Cacodemon, while Hearthhull, the Worldseed stations up off land-sacrifice engines like Moraug, Fury of Akoum and Baloth Prime to turn every land sacrifice into drain and card draw.',
  decks: [
    {
      deckId: 'heavenly-inferno',
      deckLabel: 'Heavenly Inferno (Mardu Angels/Demons/Dragons)',
      keepableOpener:
        'Keep 3 lands across Mardu colors, early acceleration or protection like Lightning Greaves or Anger, and at least one impactful Angel, Demon, or Dragon to deploy off Kaalia of the Vast.',
      turnsOneToFour:
        'Fix Mardu mana quickly, deploy Kaalia on turn four with haste or protection, and pressure life totals before Jund land engines assemble an overwhelming board.',
      keyCards: [
        'Kaalia of the Vast',
        'Anger',
        'Archangel of Strife',
        'Avatar of Slaughter',
        'Basandra, Battle Seraph',
      ],
      mistakeToAvoid:
        'Do not run Kaalia into open removal without protection when you can develop Stranglehold or setup mana first.',
    },
    {
      deckId: 'world-shaper',
      deckLabel: 'World Shaper (Jund Lands Spacecraft)',
      keepableOpener:
        'Keep 3 lands, early ramp or land-sacrifice enablers like Horizon Explorer or Evendo Brushrazer, and an answer for Kaalia before she connects.',
      turnsOneToFour:
        "Build extra land drops with Exploration Broodship or Augur of Autumn, station Hearthhull, the Worldseed past 2+ for draw and 8+ for drain, and close out with Moraug, Fury of Akoum or Worldsoul's Rage.",
      keyCards: [
        'Hearthhull, the Worldseed',
        'Exploration Broodship',
        'Baloth Prime',
        'Moraug, Fury of Akoum',
        "Worldsoul's Rage",
      ],
      mistakeToAvoid:
        'Do not sacrifice too many lands before Hearthhull or Baloth Prime is on board to convert them into cards, tokens, and damage.',
    },
  ],
};

const COMMANDER_EXPLORERS_VS_WORLD_SHAPER: MatchupBriefing = {
  entryId: 'commander:commander-precons',
  documentedContext:
    'Simic Merfolk explore tempo versus Jund Lands Spacecraft value in 100-card 1v1 Commander (40 starting life, command zone active).',
  whyInteresting:
    'Hakbal of the Surging Soul turns every Merfolk into a scaling explore engine backed by Topography Tracker, Svyelun of Sea and Sky, and Wave Goodbye, racing against Jund land-sacrifice combos and sweepers like Planetary Annihilation.',
  decks: [
    {
      deckId: 'explorers-of-the-deep',
      deckLabel: 'Explorers of the Deep (Simic Merfolk)',
      keepableOpener:
        'Keep 3 Simic lands, two early Merfolk to curve before Hakbal of the Surging Soul, and either protection like Ripples of Potential or Inspiring Call.',
      turnsOneToFour:
        'Deploy cheap Merfolk on turns one through three so Hakbal immediately triggers multiple explores on turn four, then protect your countered board with Inspiring Call, Ripples of Potential, or Svyelun of Sea and Sky.',
      keyCards: [
        'Hakbal of the Surging Soul',
        'Topography Tracker',
        'Svyelun of Sea and Sky',
        'Ripples of Potential',
        'Wave Goodbye',
      ],
      mistakeToAvoid:
        'Hold up protection or flash Merfolk via Singer of Swift Rivers before tapping out into Planetary Annihilation.',
    },
    {
      deckId: 'world-shaper',
      deckLabel: 'World Shaper (Jund Lands Spacecraft)',
      keepableOpener:
        'Keep 3 lands, early creature removal or sweepers like Planetary Annihilation, and a ramp engine to outscale Simic Merfolk.',
      turnsOneToFour:
        'Contain Hakbal early, station Hearthhull, the Worldseed to dig through the deck, and stabilize with God-Eternal Bontu or Baloth Prime.',
      keyCards: [
        'Hearthhull, the Worldseed',
        'Planetary Annihilation',
        'God-Eternal Bontu',
        'Horizon Explorer',
        "Windgrace's Judgment",
      ],
      mistakeToAvoid:
        'Do not let Hakbal untap alongside Topography Tracker without instant-speed interaction.',
    },
  ],
};

const COMMANDER_PAIR_BRIEFINGS: readonly MatchupBriefing[] = [
  COMMANDER_ELVEN_VS_PLUNDER,
  COMMANDER_INVENT_VS_MARDU,
  COMMANDER_UNDEAD_VS_VELOCI,
  COMMANDER_DRACONIC_VS_ELEMENTS,
  COMMANDER_ELDRAZI_VS_VAMPIRES,
  COMMANDER_HEAVENLY_VS_WORLD_SHAPER,
  COMMANDER_EXPLORERS_VS_WORLD_SHAPER,
];

const CLASSIC_LIMITED_BRIEFINGS: Readonly<Record<string, MatchupBriefing>> = {
  'classic-limited:pt-rtr-2012': {
    entryId: 'classic-limited:pt-rtr-2012',
    documentedContext:
      'App-curated 40-card Draft Showcase for Pro Tour Return to Ravnica (2012 · 3× RTR Booster Draft). Built strictly from compiled RTR cards (17 lands + 23 spells per side).',
    whyInteresting:
      'Classic Ravnica guild tension: Rakdos Unleash rushes out oversized early attackers that cannot block, forcing Azorius Skies to race in the air and buy crucial tempo with Detain triggers.',
    decks: [
      {
        deckId: 'rtr-azorius-skies',
        deckLabel: 'Azorius Skies (W/U)',
        keepableOpener:
          '2–3 lands (Plains + Island or Azorius Guildgate), a 2-drop flyer or Azorius Arrester, and one piece of interaction like Dramatic Rescue or Arrest.',
        turnsOneToFour:
          'Stabilize early ground beats with Concordia Pegasus and Azorius Arrester Detain triggers, then curve into Lyev Skyknight and Skymark Roc to close in the air.',
        keyCards: ['Azorius Arrester', 'Lyev Skyknight', 'Detention Sphere', 'Skymark Roc'],
        mistakeToAvoid:
          'Do not trade off early flyers when a single Detain turn lets you race an Unleashed Rakdos board that cannot block back.',
      },
      {
        deckId: 'rtr-rakdos-unleash',
        deckLabel: 'Rakdos Unleash (B/R)',
        keepableOpener:
          '2–3 lands producing black and red, a 1- or 2-drop Unleash threat (Rakdos Cackler or Gore-House Chainwalker), and removal for flyers.',
        turnsOneToFour:
          'Unleash creatures aggressively on turns 1–3, clear Azorius flyers or Detention Sphere targets with Ultimate Price, Dreadbore, or Auger Spree, and push lethal before 4-mana blockers stabilize.',
        keyCards: ['Rakdos Cackler', 'Gore-House Chainwalker', 'Splatter Thug', 'Dreadbore'],
        mistakeToAvoid:
          'Do not hold back Unleash counters passively on early creatures when racing in the air requires maximum clock.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was drafted in RTR?',
      summary:
        'Return to Ravnica featured five guilds rather than ten, creating clean two-color pairs plus occasional Gate-driven splashes.',
      archetypes: [
        'Selesnya Populate (G/W token scaling)',
        'Golgari Scavenge (B/G graveyard +1/+1 counters)',
        'Izzet Overload (U/R spells & Guttersnipe)',
      ],
    },
  },
  'classic-limited:pt-isd-2011': {
    entryId: 'classic-limited:pt-isd-2011',
    documentedContext:
      'App-curated 40-card Draft Showcase for Pro Tour Innistrad (2011 · 3× ISD Booster Draft). Built strictly from compiled ISD cards (17 lands + 23 spells per side).',
    whyInteresting:
      'Innistrad’s defining Limited clash: UW Spirits flies over stalled boards with Flashback tempo and Moorland Haunt tokens, while BG Spider Spawning fills its graveyard to flood the board with Spiders and Morbid payoffs.',
    decks: [
      {
        deckId: 'isd-uw-spirits',
        deckLabel: 'UW Spirits (W/U)',
        keepableOpener:
          '2–3 lands with white/blue access, Doomed Traveler or Chapel Geist, and a tempo spell like Feeling of Dread or Midnight Haunting.',
        turnsOneToFour:
          'Build an evasive Spirit board early, use Feeling of Dread (front and Flashback) to tap down reach blockers, and convert dead creatures into flyers with Moorland Haunt.',
        keyCards: ['Doomed Traveler', 'Geist of Saint Traft', 'Midnight Haunting', 'Moorland Haunt'],
        mistakeToAvoid:
          'Do not fire Feeling of Dread defensively before combat steps where tapping a reach Spider lets Geist of Saint Traft swing cleanly.',
      },
      {
        deckId: 'isd-bg-spider-spawning',
        deckLabel: 'BG Spider Spawning (B/G)',
        keepableOpener:
          '2–3 lands (Swamp + Forest), early self-mill or blockers (Mulch, Typhoid Rats), and a Morbid or graveyard payoff.',
        turnsOneToFour:
          'Trade creatures early to enable Morbid and stock the graveyard with Mulch, gain life back with Gnaw to the Bone, and slam Spider Spawning to shut down Spirits in the air.',
        keyCards: ['Spider Spawning', 'Gnaw to the Bone', 'Splinterfright', 'Morkrut Banshee'],
        mistakeToAvoid:
          'Do not exile or trade away your only creatures unnecessarily if holding a Morbid trigger like Morkrut Banshee can swing the board.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was drafted in ISD?',
      summary:
        'Innistrad supported all ten two-color pairs with deep graveyard, tribal, and Double-Faced Card themes.',
      archetypes: [
        'GW Travel Preparations Humans',
        'BR Vampires aggro',
        'RG Werewolves & UR Burning Vengeance Flashback',
      ],
    },
  },
  'classic-limited:pt-akh-2017': {
    entryId: 'classic-limited:pt-akh-2017',
    documentedContext:
      'App-curated 40-card Draft Showcase for Pro Tour Amonkhet / GP Hour of Devastation (2017 · HOU–HOU–AKH Draft). Built strictly from compiled AKH-HOU cards (17 lands + 23 spells per side).',
    whyInteresting:
      'Fast RW Exert combat pressure challenges UR Spells’ prowess threats, Abrade/Magma Spray interaction, and late-game Cycling card flow.',
    decks: [
      {
        deckId: 'akh-hou-rw-exert',
        deckLabel: 'RW Exert (R/W)',
        keepableOpener:
          '2–3 lands producing red and white, a 2-drop Exert creature (Gust Walker or Glory-Bound Initiate), and a combat trick or burn spell.',
        turnsOneToFour:
          'Curve out aggressively, exert Gust Walker and Ahn-Crop Crasher to push past early blockers, and close out stalled games with Glorybringer or Honored Crop-Captain.',
        keyCards: ['Glory-Bound Initiate', 'Ahn-Crop Crasher', 'Honored Crop-Captain', 'Glorybringer'],
        mistakeToAvoid:
          'Do not exert every attacker automatically when leaving a vigilance-like untap lets you block a Prowess counterattack.',
      },
      {
        deckId: 'akh-hou-ur-spells',
        deckLabel: 'UR Spells (U/R)',
        keepableOpener:
          '2–3 lands, an early 2-drop (Spellweaver Eternal or Firebrand Archer), and cheap burn like Magma Spray or Abrade.',
        turnsOneToFour:
          'Kill early Exert threats with Magma Spray and Abrade, stick Bloodwater Entity or Enigma Drake, and chain Hieroglyphic Illumination and Cycling spells to take over.',
        keyCards: ['Spellweaver Eternal', 'Bloodwater Entity', 'Enigma Drake', 'Abrade'],
        mistakeToAvoid:
          'Do not burn instant removal on low-priority bodies when Glorybringer or Ahn-Crop Crasher must be answered on sight.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was drafted in AKH-HOU?',
      summary:
        'Hour of Devastation slowed Amonkhet’s pace slightly, rewarding Desert payoffs and multicolor Ramp alongside aggressive Exert.',
      archetypes: ['5-Color Green Desert Ramp', 'UB Cycling & Discard', 'WB Zombies'],
    },
  },
  'classic-limited:pt-ktk-2014': {
    entryId: 'classic-limited:pt-ktk-2014',
    documentedContext:
      'App-curated 40-card Draft Showcase for Pro Tour Khans of Tarkir (2014 · 3× KTK Draft). Built strictly from compiled KTK cards (17 lands + 23 spells per side).',
    whyInteresting:
      'Khans of Tarkir wedge warfare: Jeskai Tempo uses Prowess tricks and Mantis Rider to race under Abzan Outlast’s growing +1/+1 counter army and Siege Rhino.',
    decks: [
      {
        deckId: 'ktk-jeskai-tempo',
        deckLabel: 'Jeskai Tempo (U/R/W)',
        keepableOpener:
          '3 lands (ideally a tri-land or dual covering two of Jeskai’s colors), Seeker of the Way or Jeskai Student, and a cheap Prowess spell like Defiant Strike.',
        turnsOneToFour:
          'Deploy early Prowess creatures, trigger Seeker of the Way lifelink swings with Defiant Strike or Force Away, and stick Mantis Rider before Abzan locks up the ground.',
        keyCards: ['Mantis Rider', 'Seeker of the Way', 'Jeskai Charm', 'Flying Crane Technique'],
        mistakeToAvoid:
          'Do not burn Defiant Strike or Jeskai Charm for minor damage when saving a noncreature trigger wins combat via Prowess.',
      },
      {
        deckId: 'ktk-abzan-outlast',
        deckLabel: 'Abzan Outlast (W/B/G)',
        keepableOpener:
          '3 lands covering Abzan colors (Sandsteppe Citadel or gainlands), an Outlast enabler like Ainok Bond-Kin, and a 3–4 drop threat.',
        turnsOneToFour:
          'Establish Ainok Bond-Kin or Abzan Falconer early, layer +1/+1 counters safely so your whole board gains first strike, flying, or trample, and land Siege Rhino on turn 4.',
        keyCards: ['Abzan Falconer', 'Tuskguard Captain', 'Siege Rhino', 'Abzan Charm'],
        mistakeToAvoid:
          'Do not tap your best Outlast lord into Jeskai’s open red/white mana when holding back a blocker preserves your life total.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was drafted in KTK?',
      summary: 'Khans of Tarkir’s dual lands and Morphs enabled five clans plus 5-color control piles.',
      archetypes: [
        'Mardu Raid Tokens (R/W/B)',
        'Sultai Delve Graveyard (B/G/U)',
        'Temur Ferocious & 5-Color Morphs',
      ],
    },
  },
  'classic-limited:gp-roe-2010': {
    entryId: 'classic-limited:gp-roe-2010',
    documentedContext:
      'App-curated 40-card Draft Showcase for Grand Prix Rise of the Eldrazi (2010 · 3× ROE Draft). Built strictly from compiled ROE cards (17 lands + 23 spells per side).',
    whyInteresting:
      'Big-mana Limited at its finest: RG generates waves of Eldrazi Spawn tokens to cast Ulamog’s Crusher and Artisan of Kozilek, while UW races in the air by leveling up Caravan Escort and Knight of Cliffhaven.',
    decks: [
      {
        deckId: 'roe-rg-eldrazi-ramp',
        deckLabel: 'RG Eldrazi Spawn Ramp (R/G)',
        keepableOpener:
          '3 lands, early Spawn/ramp (Nest Invader, Overgrown Battlement, or Growth Spasm), and Flame Slash or Staggershock to clear Levelers.',
        turnsOneToFour:
          'Kill early Levelers with Flame Slash and Staggershock, stack Eldrazi Spawn tokens via Nest Invader and Kozilek’s Predator, and slam an Annihilator titan ahead of schedule.',
        keyCards: ['Nest Invader', 'Overgrown Battlement', "Emrakul's Hatcher", "Ulamog's Crusher"],
        mistakeToAvoid:
          'Do not sacrifice Eldrazi Spawn tokens early for marginal plays when holding them lets you cast Pelakka Wurm or Ulamog’s Crusher two turns early.',
      },
      {
        deckId: 'roe-uw-level-up',
        deckLabel: 'UW Level Up (W/U)',
        keepableOpener:
          '2–3 lands (Plains + Island), a 1- or 2-drop Leveler (Caravan Escort or Knight of Cliffhaven), and Venerated Teacher or Sea Gate Oracle.',
        turnsOneToFour:
          'Deploy Levelers early, jump multiple level steps at once with Venerated Teacher on turn 3, and fly over Spawn blockers before RG reaches 8 mana.',
        keyCards: ['Knight of Cliffhaven', 'Venerated Teacher', 'Sea Gate Oracle', 'Guard Gomazoa'],
        mistakeToAvoid:
          'Do not level up blindly into open red mana when Flame Slash or Staggershock is up—force the interaction first or deploy a second threat.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was drafted in ROE?',
      summary:
        'Rise of the Eldrazi was famously deep and slower than typical sets, supporting unique build-arounds.',
      archetypes: [
        'UR Kiln Fiend / Distortion Strike Spells',
        'GW Aura / Totem Armor',
        'BR Vent Sentinel Defenders',
      ],
    },
  },
  'classic-limited:pt-ori-2015': {
    entryId: 'classic-limited:pt-ori-2015',
    documentedContext:
      'App-curated 40-card Draft Showcase for Pro Tour Magic Origins (2015 · 3× ORI Draft). Built strictly from compiled ORI cards (17 lands + 23 spells per side).',
    whyInteresting:
      'Magic Origins’ two signature synergy archetypes collide: UR Thopters floods the skies with 1/1 flying tokens and Chief of the Foundry pumps, while BG Elves snowballs Shaman of the Pack drain triggers.',
    decks: [
      {
        deckId: 'ori-ur-thopters',
        deckLabel: 'UR Thopters (U/R)',
        keepableOpener:
          '2–3 lands (Island + Mountain), Fiery Impulse, and a Thopter generator like Ghirapur Gearcrafter or Thopter Engineer.',
        turnsOneToFour:
          'Clear early Elf dorks with Fiery Impulse, build a flying army with Thopter Engineer and Whirler Rogue, and boost every token with Chief of the Foundry.',
        keyCards: ['Thopter Engineer', 'Whirler Rogue', 'Pia and Kiran Nalaar', 'Chief of the Foundry'],
        mistakeToAvoid:
          'Do not overcommit 1-toughness Thopters into open 4-mana black when Eyeblight Massacre can sweep non-Elves.',
      },
      {
        deckId: 'ori-bg-elves',
        deckLabel: 'BG Elves (B/G)',
        keepableOpener:
          '2–3 lands (Swamp + Forest), two cheap Elves (Thornbow Archer, Dwynen’s Elite, or Leaf Gilder), and either Shaman of the Pack or removal.',
        turnsOneToFour:
          'Flood the board with Elves on turns 1–3, punish blocking with Eyeblight Assassin and Eyeblight Massacre, and drain big chunks of life with Shaman of the Pack.',
        keyCards: ["Dwynen's Elite", 'Shaman of the Pack', 'Dwynen, Gilt-Leaf Daen', 'Eyeblight Massacre'],
        mistakeToAvoid:
          'Do not trade off Elves recklessly before resolving Shaman of the Pack—every Elf on board adds direct life loss.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was drafted in ORI?',
      summary:
        'Magic Origins rewarded curving out cleanly with Renown and Spell Mastery across all ten pairs.',
      archetypes: ['RW Renown Aggro', 'UW Flyers', 'UB Control & Mill'],
    },
  },
  'classic-limited:gp-m13-2012': {
    entryId: 'classic-limited:gp-m13-2012',
    documentedContext:
      'App-curated 40-card Draft Showcase for Grand Prix Magic 2013 (2012 · 3× M13 Draft). Built strictly from compiled M13 cards (17 lands + 23 spells per side).',
    whyInteresting:
      'Core-set Limited at its sharpest: BR Aggro’s Vampire Nighthawk, Searing Spear, and Murder challenge UW Flyers’ Aven Squire Exalted triggers and Pacifism tempo.',
    decks: [
      {
        deckId: 'm13-br-aggro',
        deckLabel: 'BR Aggro (B/R)',
        keepableOpener:
          '2–3 lands (Swamp + Mountain), an aggressive 2-drop (Crimson Muckwader or Krenko’s Command), and Searing Spear or Murder.',
        turnsOneToFour:
          'Attack early with Tormented Soul + Exalted or Crimson Muckwader, answer Serra Angel and Arctic Aven with Murder/Searing Spear, and dominate combat behind Vampire Nighthawk.',
        keyCards: ['Vampire Nighthawk', 'Searing Spear', 'Murder', "Krenko's Command"],
        mistakeToAvoid:
          'Do not waste Murder on a 2/1 flyer if Serra Angel or Griffin Protector is coming down on turn 4–5.',
      },
      {
        deckId: 'm13-uw-flyers',
        deckLabel: 'UW Flyers (W/U)',
        keepableOpener:
          '2–3 lands (Plains + Island), Aven Squire or Welkin Tern, and Pacifism or Attended Knight.',
        turnsOneToFour:
          'Establish evasive attackers on turns 2–3, lock down Vampire Nighthawk with Pacifism or Unsummon, and close with Serra Angel or Sleep.',
        keyCards: ['Aven Squire', 'Arctic Aven', 'Attended Knight', 'Serra Angel'],
        mistakeToAvoid:
          'Do not walk a lone flyer into open {1}{B}{B} or {1}{R} without testing or holding up Essence Scatter / Sleep.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was drafted in M13?',
      summary:
        'Magic 2013 was praised as one of the deepest Core Set draft formats, balancing aggro, Exalted, and ramp.',
      archetypes: ['WB Exalted Solo Attackers', 'UG Ramp & Acidic Slime', 'RW Token Aggro'],
    },
  },
  'classic-limited:gp-m11-2010': {
    entryId: 'classic-limited:gp-m11-2010',
    documentedContext:
      'App-curated 40-card Draft Showcase for Grand Prix Magic 2011 (2010 · 3× M11 Draft). Built strictly from compiled M11 cards (17 lands + 23 spells per side).',
    whyInteresting:
      'Iconic M11 Limited fundamentals: UW chains Squadron Hawks and Preordain tempo in the air while RG ramps from Llanowar Elves and Cultivate into Lightning Bolt and Primeval Titan.',
    decks: [
      {
        deckId: 'm11-uw-flyers',
        deckLabel: 'UW Flyers (W/U)',
        keepableOpener: '2–3 lands (Plains + Island), Preordain or Squadron Hawk, and Pacifism or Mana Leak.',
        turnsOneToFour:
          'Smooth draws with Preordain, tutor extra copies with Squadron Hawk on turn 2, lock down big green beasts with Pacifism, and close with Serra Angel or Sleep.',
        keyCards: ['Squadron Hawk', 'Preordain', 'Pacifism', 'Serra Angel'],
        mistakeToAvoid:
          'Do not tap out completely when RG hits 6 mana if holding Mana Leak or Aether Adept can answer Primeval Titan.',
      },
      {
        deckId: 'm11-rg-monsters',
        deckLabel: 'RG Monsters (R/G)',
        keepableOpener:
          '2–3 lands (Mountain + Forest), Llanowar Elves or Cultivate, and either Garruk’s Companion or Lightning Bolt.',
        turnsOneToFour:
          'Accelerate with Llanowar Elves and Cultivate, clear flyers with Lightning Bolt or Giant Spider, and overwhelm the board with Primeval Titan and Garruk’s Packleader.',
        keyCards: ['Llanowar Elves', 'Lightning Bolt', 'Cultivate', 'Primeval Titan'],
        mistakeToAvoid:
          'Do not fire Lightning Bolt at face early when UW has Air Servant or Serra Angel coming down.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was drafted in M11?',
      summary: 'Magic 2011 paired classic Core Set Titans with tight two-color Limited fundamentals.',
      archetypes: ['UB Control (Jace & Mind Control)', 'BR Act of Treason + Fling', 'GW Overrun / Beasts'],
    },
  },
  'classic-limited:pt-kld-2016': {
    entryId: 'classic-limited:pt-kld-2016',
    documentedContext:
      'App-curated 40-card Draft Showcase for Pro Tour Kaladesh (2016 · KLD-AER Draft). Built strictly from compiled KLD-AER cards (17 lands + 23 spells per side).',
    whyInteresting:
      'Artifacts vs Energy: RW Crews Vehicles with Toolcraft Exemplar and Veteran Motorist to hit hard early, while UG Energy generates counters with Rogue Refiner and Servant of the Conduit to power up Longtusk Cub and Bristling Hydra.',
    decks: [
      {
        deckId: 'kld-aer-rw-vehicles',
        deckLabel: 'RW Vehicles (R/W)',
        keepableOpener:
          '2–3 lands (Plains + Mountain), a 1–2 drop Pilot or Artificer (Toolcraft Exemplar or Veteran Motorist), and Sky Skiff or Renegade Freighter.',
        turnsOneToFour:
          'Curve Pilots into Sky Skiff and Renegade Freighter, use Veteran Motorist scry + crew buffs to smash through ground blockers, and finish with Depala or Fleetwheel Cruiser.',
        keyCards: ['Toolcraft Exemplar', 'Veteran Motorist', 'Renegade Freighter', 'Depala, Pilot Exemplar'],
        mistakeToAvoid:
          'Do not crew every Vehicle recklessly into instant removal if leaving a Pilot up preserves a block.',
      },
      {
        deckId: 'kld-aer-ug-energy',
        deckLabel: 'UG Energy (U/G)',
        keepableOpener:
          '2–3 lands (Island + Forest) or Attune with Aether, a 2-drop energy threat (Servant of the Conduit or Longtusk Cub), and Rogue Refiner.',
        turnsOneToFour:
          'Build an energy bank with Attune with Aether, Servant of the Conduit, and Rogue Refiner, grow Longtusk Cub or Peema Outrider, and protect Bristling Hydra with hexproof.',
        keyCards: ['Servant of the Conduit', 'Longtusk Cub', 'Rogue Refiner', 'Bristling Hydra'],
        mistakeToAvoid:
          'Do not spend all your energy on minor attacks when holding 3 energy protects Bristling Hydra from removal.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was drafted in KLD-AER?',
      summary:
        'Kaladesh block offered deep artifact, Fabricate, Revolt, and Energy synergies across the color pie.',
      archetypes: ['BR Artifact Aggro', 'BG +1/+1 Counters', 'UW Blink & Flyers'],
    },
  },
  'classic-limited:pt-dom-2018': {
    entryId: 'classic-limited:pt-dom-2018',
    documentedContext:
      'App-curated 40-card Draft Showcase for Pro Tour Dominaria (2018 · 3× DOM Draft). Built strictly from compiled DOM cards (17 lands + 23 spells per side).',
    whyInteresting:
      'Dominaria’s iconic Draft clash: BW Historic grinds value with Sagas, Knights, and D’Avenant Trapper, while UR Wizards chains Adeliz triggers, Wizard’s Lightning, and kicked spells.',
    decks: [
      {
        deckId: 'dom-bw-historic',
        deckLabel: 'BW Historic (W/B)',
        keepableOpener:
          '2–3 lands (Plains + Swamp), Knight of Grace or Knight of Malice, and History of Benalia or Vicious Offering.',
        turnsOneToFour:
          'Establish Knights on turns 2–3, tap down Wizards with D’Avenant Trapper whenever you cast a historic spell, and grind out the mid-game with History of Benalia and Rite of Belzenlok.',
        keyCards: ['Knight of Grace', 'History of Benalia', 'Rite of Belzenlok', 'The Eldest Reborn'],
        mistakeToAvoid:
          'Do not fire Vicious Offering unkicked on a minor threat when UR holds Adeliz or Cloudreader Sphinx.',
      },
      {
        deckId: 'dom-ur-wizards',
        deckLabel: 'UR Wizards (U/R)',
        keepableOpener:
          '2–3 lands (Island + Mountain), Ghitu Lavarunner or Blink of an Eye, and Adeliz, the Cinder Wind or Wizard’s Lightning.',
        turnsOneToFour:
          'Deploy Wizards early to discount Wizard’s Lightning and Wizard’s Retort, trigger Adeliz prowess swings with Opt and Shivan Fire, and kick Blink of an Eye or Fight with Fire late.',
        keyCards: ['Ghitu Lavarunner', 'Adeliz, the Cinder Wind', "Wizard's Lightning", 'Fight with Fire'],
        mistakeToAvoid:
          'Do not cast Wizard’s Lightning before sticking a Wizard if waiting one turn saves 2 mana and triggers Adeliz.',
      },
    ],
    whatElseWasPopular: {
      heading: 'What else was drafted in DOM?',
      summary:
        'Dominaria is celebrated as an all-time great draft set with Kicker scaling, Sagas, and Historic themes.',
      archetypes: ['GB Saproling Sacrifice', 'GU Kicker Ramp', 'UW Historic Flyers'],
    },
  },
};

const EXTRA_MATCHUP_BRIEFINGS: Readonly<Record<string, MatchupBriefing>> = {
  'commander:commander-precons': COMMANDER_ELVEN_VS_PLUNDER,
  ...CLASSIC_LIMITED_BRIEFINGS,
};

export function getMatchupBriefing(
  entryId: string,
  deckId?: string,
  opponentDeckId?: string,
): MatchupBriefing | null {
  if (entryId === 'commander:commander-precons') {
    if (deckId && opponentDeckId) {
      const exactPair = COMMANDER_PAIR_BRIEFINGS.find((briefing) => {
        const [a, b] = briefing.decks;
        return (
          (a.deckId === deckId && b.deckId === opponentDeckId) ||
          (a.deckId === opponentDeckId && b.deckId === deckId)
        );
      });
      if (exactPair !== undefined) return exactPair;
    }
    if (deckId) {
      const byDeck = COMMANDER_PAIR_BRIEFINGS.find((briefing) =>
        briefing.decks.some((deck) => deck.deckId === deckId),
      );
      if (byDeck !== undefined) return byDeck;
    }
  }
  return MATCHUP_BRIEFINGS[entryId] ?? EXTRA_MATCHUP_BRIEFINGS[entryId] ?? null;
}
