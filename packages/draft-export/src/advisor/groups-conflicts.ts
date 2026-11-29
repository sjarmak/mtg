import { members } from './groups';

/**
 * Tags that conflict and narrow-combination recipes read. They add no archetype
 * membership: a victim tag says what a card does, never which lane it is in.
 */
export const CONFLICT_GROUPS = [
  // Each of these puts a nontoken creature onto the battlefield without casting it.
  members(
    `Reanimate | Animate Dead | Necromancy | Exhume | Living Death | Unburial Rites | Dread Return | Recurring Nightmare | Whip of Erebos | Makeshift Mannequin | Priest of Fell Rites | Agadeem's Awakening | Sheoldred, Whispering One | Sneak Attack | Show and Tell | Through the Breach | Court of Bounty | Ilharg, the Raze-Boar | Natural Order | Magus of the Order | Green Sun's Zenith | Chord of Calling | Birthing Pod | Fiend Artisan | Tooth and Nail | Genesis Wave | Elspeth Conquers Death | Sun Titan | Reveillark | Restoration Angel | Flickerwisp | Charming Prince | Yorion, Sky Nomad | Bloodghast | Dread Wanderer`,
    ['noncast-entry'],
    ['support/glue'],
  ),
  members(
    `Batterskull | Kitchen Finks | Vampire Nighthawk | Baneslayer Angel | Lyra Dawnbringer | Thragtusk | Lightning Helix | Ajani Vengeant | Whip of Erebos | Wurmcoil Engine | Sword of Light and Shadow | Gray Merchant of Asphodel | Collective Brutality | Courser of Kruphix | Scavenging Ooze | Kalitas, Traitor of Ghet | Archon of Cruelty | Griselbrand`,
    ['lifegain'],
    ['support/glue'],
  ),
  members(`Sulfuric Vortex`, ['lifegain-lock'], ['interaction']),
  members(`Thalia, Guardian of Thraben`, ['noncreature-tax'], ['interaction']),
  members(`Gifts Ungiven`, ['gifts'], ['enabler']),
  members(`Unburial Rites | Dread Return`, ['flashback-reanimation'], ['enabler']),
  members(`Lotus Cobra`, ['landfall-mana'], ['accelerator']),
  members(`Reveillark`, ['lark'], ['payoff']),
  members(`Recurring Nightmare`, ['nightmare'], ['build-around']),
  // Power 2 or less with a useful enters ability: what Reveillark returns.
  members(
    `Thraben Inspector | Charming Prince | Wall of Omens | Blade Splicer | Skyclave Apparition | Recruiter of the Guard | Augur of Bolas | Snapcaster Mage | Champion of Wits | Deceiver Exarch | Man-o'-War | Pestermite | Fblthp, the Lost | Spellseeker | Sower of Temptation | Venser, Shaper Savant | Mulldrifter | Riftwing Cloudskate | Bone Shredder | Gonti, Lord of Luxury | Nekrataal | Ravenous Chupacabra | Gray Merchant of Asphodel | Abbot of Keral Keep | Seasoned Pyromancer | Imperial Recruiter | Pia Nalaar | Flametongue Yearling | Pia and Kiran Nalaar | Siege-Gang Commander | Avalanche Riders | Satyr Wayfinder | Wall of Blossoms | Reclamation Sage | Jadelight Ranger | Acidic Slime | Biogenic Ooze | Deranged Hermit | Deep Forest Hermit | Hornet Queen | Eternal Witness | Baleful Strix | Shardless Agent | Knight of Autumn | Trostani Discordant | Solemn Simulacrum | Duplicant`,
    ['lark-target'],
    ['support/glue'],
  ),
] as const;
