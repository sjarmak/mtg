/**
 * Pareto 29D general CR-faithful effect family for:
 * 1. CR 702.179 / CR 724 Start your engines! & Max speed (Momentum Breaker, Burnout Bashtronaut,
 *    Point the Way, Outpace Oblivion, The Speed Demon, Kickoff Celebrations, Howlsquad Heavy,
 *    Pride of the Road, Perilous Snare, Gastal Raider, Hazoret Godseeker, Tsagan, Mendicant Core,
 *    Slick Imitator, Gastal Thrillseeker, Zahur, Aether Syphon, Embalmed Ascendant, etc.)
 * 2. CR 310 / CR 712 Transforming Battles / Sieges (Invasion of Azgol // Ashen Reaper,
 *    Invasion of Ixalan // Belligerent Regisaur, Invasion of Ikoria // Zilortha, Invasion of Karsus,
 *    Invasion of Muraganda, Invasion of Pyrulea, Invasion of Kamigawa, Invasion of Zendikar,
 *    Invasion of Regatha, Invasion of New Capenna, Invasion of Tarkir, Invasion of Kaldheim,
 *    Invasion of Ravnica, Invasion of Tolvada, Invasion of Gobakhan, Invasion of Xerex,
 *    Invasion of Innistrad, Invasion of Shandalar, Invasion of Theros, Invasion of Lorwyn,
 *    Invasion of Dominaria, Invasion of Ulgrotha, Invasion of Amonkhet, Invasion of Ergamon,
 *    Invasion of Kylem, Invasion of New Phyrexia, Invasion of Arcavios, Invasion of Alara,
 *    Invasion of Fiora, Invasion of Vryn, Invasion of Segovia, Invasion of Mercadia,
 *    Invasion of Kaladesh, Invasion of Belenon, Invasion of Moag, Invasion of Eldraine)
 * 3. CR 903.3d `canBeYourCommander` Planeswalkers (all 7 pinned: Llanowar's Fury, Daretti, Nahiri,
 *    Teferi Temporal Archmage, Ob Nixilis of the Black Oath, Commodore Guff, Minsc & Boo; plus
 *    Saheeli, Lord Windgrace, Aminatou, Sivitri, Dihada, Tevesh Szat, Estrid, Tasha, Elminster,
 *    Jared Carthalion, Will Kenrith, Rowan Kenrith, Sifa Grent, Quintorius, Venser)
 * 4. Remaining CR 702.34 `keyword.flashback` spells (Visions cycle with commander flashback
 *    discount, cast-from-graveyard bonuses, finality/decayed reanimation & tokens, library/exile
 *    and combat/damage flashback spells)
 */
import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { defineEffectKind } from './family';

const noParams = () => [];

const HAND_TARGETS = [
  'noTarget',
  'anyTarget',
  'targetPlayer',
  'targetOpponent',
  'targetCreature',
  'targetCreatureYouControl',
  'targetCreatureOpponentControls',
  'targetCreatureYouDontControl',
  'targetPermanent',
  'targetPermanentYouControl',
  'targetPermanentOpponentControls',
  'targetNonlandPermanentOpponentControls',
  'targetPermanentYouOwn',
  'targetPlayerOrPlaneswalker',
  'targetCardInAGraveyard',
  'targetCardInYourGraveyard',
  'targetArtifactOrEnchantment',
] as const;

export const SPEED_ENGINE_MODES = [
  'momentumBreakerEtb',
  'pointTheWay',
  'outpaceOblivionSac',
  'outpaceOblivionEtb',
  'speedDemonEndStep',
  'kickoffCelebrationsHaste',
  'howlsquadCreateGoblin',
  'howlsquadAddRedPerGoblin',
  'prideOfTheRoadDoubleStrike',
  'perilousSnareCounter',
  'gastalRaiderDiscard',
  'hazoretUnblockable',
  'tsaganAttackPump',
  'mendicantCopyArtifact',
  'copyTargetSpellYouControl',
  'gastalThrillseekerPing',
  'zahurCreateTappedZombie',
  'aetherSyphonMill',
  'embalmedAscendantDrain',
  'farFortuneAttackPing',
  'drawTwoDiscardOne',
  'mayDiscardDrawTwo',
] as const;

export const SIEGE_FRONT_MODES = [
  'azgol',
  'ixalan',
  'ikoria',
  'karsus',
  'muraganda',
  'pyrulea',
  'kamigawa',
  'zendikar',
  'regatha',
  'newCapenna',
  'tarkir',
  'kaldheim',
  'ravnica',
  'tolvada',
  'gobakhan',
  'xerex',
  'innistrad',
  'shandalar',
  'theros',
  'lorwyn',
  'dominaria',
  'ulgrotha',
  'amonkhet',
  'ergamon',
  'kylem',
  'newPhyrexia',
  'arcavios',
  'alara',
  'fioraModal',
] as const;

export const SIEGE_BACK_MODES = [
  'primordialPlasm',
  'holyFrazzleCannon',
  'defiantThundermaw',
  'marchesaRemoveCounters',
  'marchesaDrawLoseLife',
  'guildpactParagonLookSix',
  'lightshieldCounters',
  'lightshieldSacProtect',
  'delugeExileGy',
  'leylineSurgeUpkeep',
  'kyrenFlamewright',
  'grandmotherRavi',
  'trugaCliffcharger',
  'invocationCopySpell',
  'caetusUntapFour',
  'teferiAkosaPlus',
  'teferiAkosaMinusTwo',
  'teferiAkosaMinusThree',
  'valorReachTagTeam',
  'awakenTheMaelstrom',
  'pyreExileTopPlay',
  'refractionPingOpponents',
  'belligerentIndestructible',
  'prickleFaeriesUpkeep',
  'rooftopSaboteursDraw',
  'ashenReaperEndStep',
  'drawThreeDiscardOne',
] as const;

export const COMMANDER_WALKER_MODES = [
  'llanowarFuryPlus',
  'llanowarFuryUlt',
  'darettiPlus',
  'darettiMinus',
  'darettiUlt',
  'nahiriPlus',
  'nahiriMinus',
  'nahiriUlt',
  'teferiUntapFour',
  'teferiUlt',
  'obNixilisUlt',
  'guffEndStep',
  'guffPlus',
  'guffMinus',
  'minscBooToken',
  'minscBooPlus',
  'minscBooMinus',
  'saheeliPlusAffinity',
  'saheeliUltCopyArtifacts',
  'windgracePlus',
  'windgraceMinus',
  'windgraceUlt',
  'aminatouPlus',
  'aminatouMinus',
  'aminatouUlt',
  'sivitriPlus',
  'sivitriMinus',
  'sivitriUlt',
  'dihadaPlus',
  'dihadaMinus',
  'dihadaUlt',
  'teveshPlusOne',
  'teveshUlt',
  'estridPlus',
  'estridMinus',
  'estridUlt',
  'tashaPlus',
  'tashaMinus',
  'elminsterScryTrigger',
  'elminsterPlus',
  'elminsterMinus',
  'jaredPlus',
  'jaredMinusThree',
  'jaredMinusSix',
  'willPlus',
  'willMinus',
  'willUlt',
  'rowanPlus',
  'rowanMinus',
  'rowanUlt',
  'sifaPlus',
  'sifaMinus',
  'quintoriusPlus',
  'quintoriusMinus',
  'venserPlus',
  'venserMinus',
  'jeskaZero',
  'jeskaMinusX',
] as const;

export const VISIONS_SPELL_MODES = ['dominance', 'dread', 'ruin', 'duplicity'] as const;

export const FLASHBACK_GY_BONUS_MODES = [
  'otterballAntics',
  'tidingsOfWar',
  'igniteTheFuture',
  'ruthlessNegotiation',
  'recursiveRecruitment',
  'nibelheimAflame',
  'theFinalDays',
] as const;

export const FLASHBACK_BOARD_MODES = [
  'generousRevival',
  'cantStayAway',
  'riteOfTheMoth',
  'vengefulRegrowth',
  'sorceressSchemes',
  'inspirationFromBeyond',
  'turnTheEarth',
  'winterthornBlessing',
  'massDiminish',
  'direStrainRampage',
  'practicedOffense',
  'pathToTheFestival',
  'temporalTribulation',
  'unnaturalNight',
  'welcomeTheDead',
  'riteOfHarmony',
  'wreckAndRebuildMill',
  'wakeToSlaughter',
  'rottenReunion',
  'electroduplicate',
  'croakingCounterpart',
  'parallelEvolution',
  'corpseCobble',
  'firecatBlitz',
  'ghoulcallersHarvest',
  'wurmquake',
  'seizeTheStorm',
  'flashPhotography',
  'wakeTheDragon',
] as const;

export const FLASHBACK_LIBRARY_COMBAT_MODES = [
  'memoryDeluge',
  'tappingAtTheWindow',
  'siphonInsight',
  'calibratedBlast',
  'lidlessGaze',
  'solsticeRevelations',
  'randomEncounter',
  'flashOfInsight',
  'seizeTheDay',
  'spiritFlare',
  'moltenNote',
  'kaleidoscorch',
  'lightningSurge',
  'isengardUnleashed',
  'prismaticStrands',
  'snort',
  'conflagrate',
  'lightUpTheNight',
  'summonsOfSaruman',
  'recoup',
  'engulfingFlames',
  'pursueThePast',
] as const;

function renderSpeedEngineAction(mode: (typeof SPEED_ENGINE_MODES)[number], cardName: string): string {
  switch (mode) {
    case 'momentumBreakerEtb':
      return "Each opponent sacrifices a creature or Vehicle of their choice. Each opponent who can't discards a card.";
    case 'pointTheWay':
      return 'Search your library for up to X basic land cards, where X is your speed. Put those cards onto the battlefield tapped, then shuffle.';
    case 'outpaceOblivionSac':
      return "It deals 2 damage to each player who doesn't have max speed.";
    case 'outpaceOblivionEtb':
      return 'It deals 5 damage to up to one target creature or planeswalker.';
    case 'speedDemonEndStep':
      return 'You draw X cards and lose X life, where X is your speed.';
    case 'kickoffCelebrationsHaste':
      return 'Creatures and Vehicles you control gain haste until end of turn.';
    case 'howlsquadCreateGoblin':
      return 'Create a 1/1 red Goblin creature token. That token attacks this combat if able.';
    case 'howlsquadAddRedPerGoblin':
      return 'Add {R} for each Goblin you control.';
    case 'prideOfTheRoadDoubleStrike':
      return 'Target creature or Vehicle you control gains double strike until end of turn.';
    case 'perilousSnareCounter':
      return 'Put a +1/+1 counter on target creature or Vehicle you control.';
    case 'gastalRaiderDiscard':
      return 'Target opponent reveals their hand. You choose an instant or sorcery card from it. That player discards that card.';
    case 'hazoretUnblockable':
      return "Target creature with power 2 or less can't be blocked this turn.";
    case 'tsaganAttackPump':
      return 'Creatures you control get +1/+0 until end of turn for each creature you control with first strike or double strike.';
    case 'mendicantCopyArtifact':
      return 'You may pay {1}. If you do, copy it. (The copy becomes a token.)';
    case 'copyTargetSpellYouControl':
      return 'Copy target spell you control. You may choose new targets for the copy. (A copy of a permanent spell becomes a token.)';
    case 'gastalThrillseekerPing':
      return 'It deals 1 damage to target opponent and you gain 1 life.';
    case 'zahurCreateTappedZombie':
      return 'Create a tapped 2/2 black Zombie creature token.';
    case 'aetherSyphonMill':
      return 'Each opponent mills two cards. (Each opponent puts the top two cards of their library into their graveyard.)';
    case 'embalmedAscendantDrain':
      return 'Each opponent loses 1 life and you gain 1 life.';
    case 'farFortuneAttackPing': {
      const shortName = cardName.split(',')[0] ?? cardName;
      return `${shortName} deals 1 damage to each opponent.`;
    }
    case 'drawTwoDiscardOne':
      return 'Draw two cards, then discard a card.';
    case 'mayDiscardDrawTwo':
      return 'You may discard a card. If you do, draw two cards.';
  }
}

function renderSiegeFrontAction(mode: (typeof SIEGE_FRONT_MODES)[number]): string {
  switch (mode) {
    case 'azgol':
      return 'Target player sacrifices a creature or planeswalker of their choice and loses 1 life.';
    case 'ixalan':
      return 'Look at the top five cards of your library. You may reveal a permanent card from among them and put it into your hand. Put the rest on the bottom of your library in a random order.';
    case 'ikoria':
      return 'Search your library and/or graveyard for a non-Human creature card with mana value X or less and put it onto the battlefield. If you search your library this way, shuffle.';
    case 'karsus':
      return 'It deals 3 damage to each creature and each planeswalker.';
    case 'muraganda':
      return "Put a +1/+1 counter on target creature you control. Then that creature fights up to one target creature you don't control.";
    case 'pyrulea':
      return "Scry 3, then reveal the top card of your library. If it's a land or double-faced card, draw a card.";
    case 'kamigawa':
      return 'Tap target artifact or creature an opponent controls and put a stun counter on it. (If a permanent with a stun counter would become untapped, remove one from it instead.)';
    case 'zendikar':
      return 'Search your library for up to two basic land cards, put them onto the battlefield tapped, then shuffle.';
    case 'regatha':
      return 'It deals 4 damage to another target battle or opponent and 1 damage to up to one target creature.';
    case 'newCapenna':
      return 'You may sacrifice an artifact or creature. When you do, exile target artifact or creature an opponent controls.';
    case 'tarkir':
      return 'Reveal any number of Dragon cards from your hand. When you do, this Siege deals X plus 2 damage to any other target, where X is the number of cards revealed this way. (X can be 0.)';
    case 'kaldheim':
      return 'Exile all cards from your hand, then draw that many cards. Until the end of your next turn, you may play cards exiled this way.';
    case 'ravnica':
      return "Exile target nonland permanent an opponent controls that isn't exactly two colors.";
    case 'tolvada':
      return 'Return target nonbattle permanent card from your graveyard to the battlefield.';
    case 'gobakhan':
      return "Look at target opponent's hand. You may exile a nonland card from it. For as long as that card remains exiled, its owner may play it. A spell cast this way costs {2} more to cast.";
    case 'xerex':
      return "Return up to one target creature to its owner's hand.";
    case 'innistrad':
      return 'Target creature an opponent controls gets -13/-13 until end of turn.';
    case 'shandalar':
      return 'Return up to three target permanent cards from your graveyard to your hand.';
    case 'theros':
      return 'Search your library for an Aura, God, or Demigod card, reveal it, put it into your hand, then shuffle.';
    case 'lorwyn':
      return 'Destroy target non-Elf creature an opponent controls with power X or less, where X is the number of lands you control.';
    case 'dominaria':
      return 'You gain 4 life and draw a card.';
    case 'ulgrotha':
      return 'It deals 3 damage to any other target and you gain 3 life.';
    case 'amonkhet':
      return 'Each player mills three cards, then each opponent discards a card and you draw a card. (To mill three cards, a player puts the top three cards of their library into their graveyard.)';
    case 'ergamon':
      return 'Create a Treasure token. Then you may discard a card. If you do, draw a card.';
    case 'kylem':
      return 'Up to two target creatures each get +2/+0 and gain vigilance and haste until end of turn.';
    case 'newPhyrexia':
      return 'Create X 2/2 white and blue Knight creature tokens with vigilance.';
    case 'arcavios':
      return 'Search your library, graveyard, and/or outside the game for an instant or sorcery card you own, reveal it, and put it into your hand. If you search your library this way, shuffle.';
    case 'alara':
      return 'Exile cards from the top of your library until you exile two nonland cards with mana value 4 or less. You may cast one of those two cards without paying its mana cost. Put one of them into your hand. Then put the other cards exiled this way on the bottom of your library in a random order.';
    case 'fioraModal':
      return 'Choose one or both —\n• Destroy all legendary creatures.\n• Destroy all nonlegendary creatures.';
  }
}

function renderSiegeBackAction(mode: (typeof SIEGE_BACK_MODES)[number]): string {
  switch (mode) {
    case 'primordialPlasm':
      return 'Another target creature gets +2/+2 and loses all abilities until end of turn.';
    case 'holyFrazzleCannon':
      return 'Put a +1/+1 counter on that creature and each other creature you control that shares a creature type with it.';
    case 'defiantThundermaw':
      return 'It deals 2 damage to any target.';
    case 'marchesaRemoveCounters':
      return 'Remove all counters from up to one target permanent.';
    case 'marchesaDrawLoseLife':
      return 'You draw a card and you lose 1 life.';
    case 'guildpactParagonLookSix':
      return "Look at the top six cards of your library. You may reveal a card that's exactly two colors from among them and put it into your hand. Put the rest on the bottom of your library in a random order.";
    case 'lightshieldCounters':
      return 'Put a +1/+1 counter on each creature that attacked this turn.';
    case 'lightshieldSacProtect':
      return 'Creatures you control gain hexproof and indestructible until end of turn.';
    case 'delugeExileGy':
      return 'Exile target card from a graveyard. If it was a creature card, create a 2/2 black Zombie creature token.';
    case 'leylineSurgeUpkeep':
      return 'You may put a permanent card from your hand onto the battlefield.';
    case 'kyrenFlamewright':
      return 'Create two 1/1 blue and red Elemental creature tokens. Creatures you control get +1/+0 and gain haste until end of turn.';
    case 'grandmotherRavi':
      return 'Put a +1/+1 counter on Grandmother Ravi Sengir and you gain 1 life.';
    case 'trugaCliffcharger':
      return 'You may discard a card. If you do, search your library for a land or battle card, reveal it, put it into your hand, then shuffle.';
    case 'invocationCopySpell':
      return 'You may copy that spell. You may choose new targets for the copy.';
    case 'caetusUntapFour':
      return 'Untap up to four target creatures.';
    case 'teferiAkosaPlus':
      return 'Draw two cards. Then discard two cards unless you discard a creature card.';
    case 'teferiAkosaMinusTwo':
      return 'You get an emblem with "Knights you control get +1/+0 and have ward {1}."';
    case 'teferiAkosaMinusThree':
      return "Tap any number of untapped creatures you control. When you do, shuffle target nonland permanent an opponent controls with mana value X or less into its owner's library, where X is the number of creatures tapped this way.";
    case 'valorReachTagTeam':
      return 'Create two 3/2 red and white Warrior creature tokens with "Whenever this token and at least one other creature token attack, put a +1/+1 counter on this token."';
    case 'awakenTheMaelstrom':
      return "Target player draws two cards. You may put an artifact card from your hand onto the battlefield. Create a token that's a copy of a permanent you control. Distribute three +1/+1 counters among one, two, or three creatures you control. Destroy target permanent an opponent controls.";
    case 'pyreExileTopPlay':
      return 'Exile the top card of your library. You may play that card this turn.';
    case 'refractionPingOpponents':
      return 'This creature deals 2 damage to each opponent.';
    case 'belligerentIndestructible':
      return 'This creature gains indestructible until end of turn.';
    case 'prickleFaeriesUpkeep':
      return 'This creature deals 2 damage to them.';
    case 'rooftopSaboteursDraw':
      return 'Draw a card.';
    case 'ashenReaperEndStep':
      return 'Put a +1/+1 counter on this creature if a permanent was put into a graveyard from the battlefield this turn.';
    case 'drawThreeDiscardOne':
      return 'Draw three cards, then discard a card.';
  }
}

function renderCommanderWalkerAction(mode: (typeof COMMANDER_WALKER_MODES)[number]): string {
  switch (mode) {
    case 'llanowarFuryPlus':
      return 'Create a 1/1 green Elf Druid creature token with "{T}: Add {G}."';
    case 'llanowarFuryUlt':
      return 'Draw a card for each green creature you control.';
    case 'darettiPlus':
      return 'Discard up to two cards, then draw that many cards.';
    case 'darettiMinus':
      return 'Sacrifice an artifact. If you do, return target artifact card from your graveyard to the battlefield.';
    case 'darettiUlt':
      return 'You get an emblem with "Whenever an artifact is put into your graveyard from the battlefield, return that card to the battlefield at the beginning of the next end step."';
    case 'nahiriPlus':
      return 'Create a 1/1 white Kor Soldier creature token. You may attach an Equipment you control to it.';
    case 'nahiriMinus':
      return 'You may put an Equipment card from your hand or graveyard onto the battlefield.';
    case 'nahiriUlt':
      return 'Create a colorless Equipment artifact token named Stoneforged Blade. It has indestructible, "Equipped creature gets +5/+5 and has double strike," and equip {0}.';
    case 'teferiUntapFour':
      return 'Untap up to four target permanents.';
    case 'teferiUlt':
      return 'You get an emblem with "You may activate loyalty abilities of planeswalkers you control on any player\'s turn any time you could cast an instant."';
    case 'obNixilisUlt':
      return 'You get an emblem with "{1}{B}, Sacrifice a creature: You gain X life and draw X cards, where X is the sacrificed creature\'s power."';
    case 'guffEndStep':
      return 'Put a loyalty counter on another target planeswalker you control.';
    case 'guffPlus':
      return 'Create a 1/1 red Wizard creature token with "{T}: Add {R}. Spend this mana only to cast a planeswalker spell."';
    case 'guffMinus':
      return 'You draw X cards and Commodore Guff deals X damage to each opponent, where X is the number of planeswalkers you control.';
    case 'minscBooToken':
      return 'You may create Boo, a legendary 1/1 red Hamster creature token with trample and haste.';
    case 'minscBooPlus':
      return 'Put three +1/+1 counters on up to one target creature with trample or haste.';
    case 'minscBooMinus':
      return "Sacrifice a creature. When you do, Minsc & Boo deals X damage to any target, where X is that creature's power. If the sacrificed creature was a Hamster, draw X cards.";
    case 'saheeliPlusAffinity':
      return 'The next spell you cast this turn has affinity for artifacts. (It costs {1} less to cast for each artifact you control as you cast it.)';
    case 'saheeliUltCopyArtifacts':
      return "For each artifact you control, create a token that's a copy of it. Those tokens gain haste. Exile those tokens at the beginning of the next end step.";
    case 'windgracePlus':
      return 'Discard a card, then draw a card. If a land card is discarded this way, draw an additional card.';
    case 'windgraceMinus':
      return 'Return up to two target land cards from your graveyard to the battlefield.';
    case 'windgraceUlt':
      return 'Destroy up to six target nonland permanents, then create six 2/2 green Cat Warrior creature tokens with forestwalk.';
    case 'aminatouPlus':
      return 'Draw a card, then put a card from your hand on top of your library.';
    case 'aminatouMinus':
      return 'Exile another target permanent you own, then return it to the battlefield under your control.';
    case 'aminatouUlt':
      return 'Choose left or right. Each player gains control of all nonland permanents other than Aminatou controlled by the next player in the chosen direction.';
    case 'sivitriPlus':
      return "Until your next turn, creatures can't attack you or planeswalkers you control unless their controller pays 2 life for each of those creatures.";
    case 'sivitriMinus':
      return 'Search your library for a Dragon card, reveal it, put it into your hand, then shuffle.';
    case 'sivitriUlt':
      return 'Destroy all non-Dragon creatures.';
    case 'dihadaPlus':
      return 'Up to one target legendary creature gains vigilance, lifelink, and indestructible until your next turn.';
    case 'dihadaMinus':
      return 'Reveal the top four cards of your library. Put any number of legendary cards from among them into your hand and the rest into your graveyard. Create a Treasure token for each card put into your graveyard this way.';
    case 'dihadaUlt':
      return 'Gain control of all nonland permanents until end of turn. Untap them. They gain haste until end of turn.';
    case 'teveshPlusOne':
      return 'You may sacrifice another creature or planeswalker. If you do, draw two cards, then draw another card if the sacrificed permanent was a commander.';
    case 'teveshUlt':
      return 'Gain control of all commanders. Put all commanders from the command zone onto the battlefield under your control.';
    case 'estridPlus':
      return 'Untap each enchanted permanent you control.';
    case 'estridMinus':
      return 'Create a white Aura enchantment token named Mask attached to another target permanent. The token has enchant permanent and umbra armor.';
    case 'estridUlt':
      return 'Mill seven cards. Return all non-Aura enchantment cards from your graveyard to the battlefield, then do the same for Aura cards.';
    case 'tashaPlus':
      return "Draw a card. For each opponent, exile up to one target instant or sorcery card from that player's graveyard and put a page counter on it.";
    case 'tashaMinus':
      return 'You may cast a spell from among cards in exile with page counters on them without paying its mana cost.';
    case 'elminsterScryTrigger':
      return 'The next instant or sorcery spell you cast this turn costs {X} less to cast, where X is the number of cards looked at while scrying this way.';
    case 'elminsterPlus':
      return 'Draw a card, then scry 2.';
    case 'elminsterMinus':
      return "Exile the top card of your library. Create a number of 1/1 blue Faerie Dragon creature tokens with flying equal to that card's mana value.";
    case 'jaredPlus':
      return "Create a 3/3 Kavu creature token with trample that's all colors.";
    case 'jaredMinusThree':
      return 'Choose up to two target creatures. For each of them, put a number of +1/+1 counters on it equal to the number of colors it is.';
    case 'jaredMinusSix':
      return 'Return target multicolored card from your graveyard to your hand. If that card was all colors, draw a card and create two Treasure tokens.';
    case 'willPlus':
      return 'Until your next turn, up to two target creatures each have base power and toughness 0/3 and lose all abilities.';
    case 'willMinus':
      return 'Target player draws two cards. Until your next turn, instant, sorcery, and planeswalker spells that player casts cost {2} less to cast.';
    case 'willUlt':
      return 'Target player gets an emblem with "Whenever you cast an instant or sorcery spell, copy it. You may choose new targets for the copy."';
    case 'rowanPlus':
      return "During target player's next turn, each creature that player controls attacks if able.";
    case 'rowanMinus':
      return 'Rowan Kenrith deals 3 damage to each tapped creature target player controls.';
    case 'rowanUlt':
      return 'Target player gets an emblem with "Whenever you activate an ability that isn\'t a mana ability, copy it. You may choose new targets for the copy."';
    case 'sifaPlus':
      return 'Goad up to two target creatures.';
    case 'sifaMinus':
      return 'Each opponent exiles the top two cards of their library. Until end of turn, you may play those cards without paying their mana costs.';
    case 'quintoriusPlus':
      return 'You may discard a card. If you do, draw two cards, then mill a card.';
    case 'quintoriusMinus':
      return 'Spirits you control gain double strike and vigilance until end of turn.';
    case 'venserPlus':
      return "Exile up to one other target permanent you control. At the beginning of the next end step, return that card to the battlefield under its owner's control.";
    case 'venserMinus':
      return "For each opponent, return up to one target nonland permanent that player controls to its owner's hand.";
    case 'jeskaZero':
      return 'Choose target creature. Until your next turn, if that creature would deal combat damage to one of your opponents, it deals triple that damage to that player instead.';
    case 'jeskaMinusX':
      return 'Jeska deals X damage to each of up to three targets.';
  }
}

function renderVisionsSpellAction(mode: (typeof VISIONS_SPELL_MODES)[number]): string {
  switch (mode) {
    case 'dominance':
      return 'Put a +1/+1 counter on target creature, then double the number of +1/+1 counters on it.';
    case 'dread':
      return 'Target opponent puts a creature card of their choice from their graveyard onto the battlefield under your control.';
    case 'ruin':
      return 'Each opponent sacrifices an artifact. For each artifact sacrificed this way, you create a Treasure token.';
    case 'duplicity':
      return "Exchange control of two target creatures you don't control.";
  }
}

function renderFlashbackGyBonusAction(mode: (typeof FLASHBACK_GY_BONUS_MODES)[number]): string {
  switch (mode) {
    case 'otterballAntics':
      return 'Create a 1/1 blue and red Otter creature token with prowess. If this spell was cast from anywhere other than your hand, put a +1/+1 counter on that creature. (Whenever you cast a noncreature spell, a creature with prowess gets +1/+1 until end of turn.)';
    case 'tidingsOfWar':
      return "Amass Goblins 1. If this spell was cast from a graveyard, amass Goblins 3 instead. (To amass Goblins X, put X +1/+1 counters on an Army you control. It's also a Goblin. If you don't control an Army, create a 0/0 black Goblin Army creature token first.)";
    case 'igniteTheFuture':
      return 'Exile the top three cards of your library. Until the end of your next turn, you may play those cards. If this spell was cast from a graveyard, you may play cards this way without paying their mana costs.';
    case 'ruthlessNegotiation':
      return 'Target opponent exiles a card from their hand. If this spell was cast from a graveyard, draw a card.';
    case 'recursiveRecruitment':
      return 'Create two 2/2 colorless Wizard Soldier creature tokens named Cadet. If this spell was cast from a graveyard, put a +1/+1 counter on each of them for every three cards in your graveyard.';
    case 'nibelheimAflame':
      return 'Choose target creature you control. It deals damage equal to its power to each other creature. If this spell was cast from a graveyard, discard your hand and draw four cards.';
    case 'theFinalDays':
      return 'Create two tapped 2/2 black Horror creature tokens. If this spell was cast from a graveyard, instead create X of those tokens, where X is the number of creature cards in your graveyard.';
  }
}

function renderFlashbackBoardAction(mode: (typeof FLASHBACK_BOARD_MODES)[number]): string {
  switch (mode) {
    case 'generousRevival':
      return 'Return target creature card with mana value 3 or less from your graveyard to the battlefield with an additional +1/+1 counter on it.';
    case 'cantStayAway':
      return 'Return target creature card with mana value 3 or less from your graveyard to the battlefield. It gains "If this creature would die, exile it instead."';
    case 'riteOfTheMoth':
      return 'Return target creature card from your graveyard to the battlefield with a finality counter on it. (If a creature with a finality counter on it would die, exile it instead.)';
    case 'vengefulRegrowth':
      return 'Return up to three target land cards from your graveyard to the battlefield tapped. Create that many 4/2 green Plant Warrior creature tokens with reach.';
    case 'sorceressSchemes':
      return 'Return target instant or sorcery card from your graveyard or exiled card with flashback you own to your hand. Add {R}.';
    case 'inspirationFromBeyond':
      return 'Mill three cards, then return an instant or sorcery card from your graveyard to your hand.';
    case 'turnTheEarth':
      return 'Choose up to three target cards in graveyards. The owners of those cards shuffle them into their libraries. You gain 2 life.';
    case 'winterthornBlessing':
      return "Put a +1/+1 counter on up to one target creature you control. Tap up to one target creature you don't control, and that creature doesn't untap during its controller's next untap step.";
    case 'massDiminish':
      return 'Until your next turn, creatures target player controls have base power and toughness 1/1.';
    case 'direStrainRampage':
      return 'Destroy target artifact, enchantment, or land. If a land was destroyed this way, its controller may search their library for up to two basic land cards, put them onto the battlefield tapped, then shuffle. Otherwise, its controller may search their library for a basic land card, put it onto the battlefield tapped, then shuffle.';
    case 'practicedOffense':
      return 'Put a +1/+1 counter on each creature target player controls. Target creature gains your choice of double strike or lifelink until end of turn.';
    case 'pathToTheFestival':
      return 'Search your library for a basic land card, put that card onto the battlefield tapped, then shuffle. Then if there are three or more basic land types among lands you control, scry 1. (Look at the top card of your library. You may put that card on the bottom.)';
    case 'temporalTribulation':
      return "Exile two target permanents you control. Return those cards to the battlefield under their owner's control at the beginning of the next end step.";
    case 'unnaturalNight':
      return 'It becomes night. Until end of turn, target creature gets +1/+0 and gains trample and "Whenever this creature deals combat damage to a player, draw a card."';
    case 'welcomeTheDead':
      return 'Draw two cards, then discard a card and you lose 2 life. Create X tapped 2/2 black Zombie Druid creature tokens, where X is the number of cards that were put into your graveyard from your hand or library this turn.';
    case 'riteOfHarmony':
      return 'Whenever a creature or enchantment you control enters this turn, draw a card.';
    case 'wreckAndRebuildMill':
      return 'Mill five cards, then you may put a land card from your graveyard onto the battlefield tapped.';
    case 'wakeToSlaughter':
      return 'Choose up to two target creature cards in your graveyard. An opponent chooses one of them. Return that card to your hand. Return the other to the battlefield under your control. It gains haste. Exile it at the beginning of the next end step.';
    case 'rottenReunion':
      return "Exile up to one target card from a graveyard. Create a 2/2 black Zombie creature token with decayed. (It can't block. When it attacks, sacrifice it at end of combat.)";
    case 'electroduplicate':
      return 'Create a token that\'s a copy of target creature you control, except it has haste and "At the beginning of the end step, sacrifice this token."';
    case 'croakingCounterpart':
      return "Create a token that's a copy of target non-Frog creature, except it's a 1/1 green Frog.";
    case 'parallelEvolution':
      return "For each creature token on the battlefield, its controller creates a token that's a copy of that creature.";
    case 'corpseCobble':
      return 'Create an X/X blue and black Zombie creature token with menace, where X is the total power of the sacrificed creatures.';
    case 'firecatBlitz':
      return 'Create X 1/1 red Elemental Cat creature tokens with haste. Exile them at the beginning of the next end step.';
    case 'ghoulcallersHarvest':
      return "Create X 2/2 black Zombie creature tokens with decayed, where X is half the number of creature cards in your graveyard, rounded up. (A creature with decayed can't block. When it attacks, sacrifice it at end of combat.)";
    case 'wurmquake':
      return 'Corrupted — Create an X/X green Phyrexian Wurm creature token with trample and toxic 1, where X is the amount of mana spent to cast this spell. Then for each opponent with three or more poison counters, you create another one of those tokens.';
    case 'seizeTheStorm':
      return 'Create a red Elemental creature token with trample and "This token\'s power and toughness are each equal to the number of instant and sorcery cards in your graveyard plus the number of cards with flashback you own in exile."';
    case 'flashPhotography':
      return "Create a token that's a copy of target permanent.";
    case 'wakeTheDragon':
      return 'Create a 6/6 black and red Dragon creature token with flying, menace, and "Whenever this token deals combat damage to a player, gain control of target artifact that player controls."';
  }
}

function renderFlashbackLibraryCombatAction(
  mode: (typeof FLASHBACK_LIBRARY_COMBAT_MODES)[number],
  cardName: string,
): string {
  switch (mode) {
    case 'memoryDeluge':
      return 'Look at the top X cards of your library, where X is the amount of mana spent to cast this spell. Put two of them into your hand and the rest on the bottom of your library in a random order.';
    case 'tappingAtTheWindow':
      return 'Look at the top three cards of your library. You may reveal a creature card from among them and put it into your hand. Put the rest into your graveyard.';
    case 'siphonInsight':
      return "Look at the top two cards of target opponent's library. Exile one of them face down and put the other on the bottom of that library. You may play the exiled card for as long as it remains exiled, and you may spend mana as though it were mana of any color to cast that spell.";
    case 'calibratedBlast':
      return `Reveal cards from the top of your library until you reveal a nonland card. Put the revealed cards on the bottom of your library in a random order. When you reveal a nonland card this way, ${cardName} deals damage equal to that card's mana value to any target.`;
    case 'lidlessGaze':
      return "Exile the top card of each player's library. Until the end of your next turn, you may play those cards, and mana of any type can be spent to cast those spells.";
    case 'solsticeRevelations':
      return "Exile cards from the top of your library until you exile a nonland card. You may cast that card without paying its mana cost if the spell's mana value is less than the number of Mountains you control. If you don't cast that card this way, put it into your hand.";
    case 'randomEncounter':
      return "Shuffle your library, then mill four cards. Put each creature card milled this way onto the battlefield. They gain haste. At the beginning of the next end step, return those creatures to their owner's hand.";
    case 'flashOfInsight':
      return 'Look at the top X cards of your library. Put one of them into your hand and the rest on the bottom of your library in any order.';
    case 'seizeTheDay':
      return 'Untap target creature. After this main phase, there is an additional combat phase followed by an additional main phase.';
    case 'spiritFlare':
      return 'Tap target untapped creature you control. If you do, it deals damage equal to its power to target attacking or blocking creature an opponent controls.';
    case 'moltenNote':
      return `${cardName} deals damage to target creature equal to the amount of mana spent to cast this spell. Untap all creatures you control.`;
    case 'kaleidoscorch':
      return `Converge — ${cardName} deals X damage to any target, where X is the number of colors of mana spent to cast this spell.`;
    case 'lightningSurge':
      return `${cardName} deals 4 damage to any target.\nThreshold — If there are seven or more cards in your graveyard, instead ${cardName} deals 6 damage to that permanent or player and the damage can't be prevented.`;
    case 'isengardUnleashed':
      return "Damage can't be prevented this turn. If a source you control would deal damage this turn to an opponent or a permanent an opponent controls, it deals triple that damage instead.";
    case 'prismaticStrands':
      return 'Prevent all damage that sources of the color of your choice would deal this turn.';
    case 'snort':
      return `Each player may discard their hand and draw five cards. Then ${cardName} deals 5 damage to each opponent who discarded their hand this way.`;
    case 'conflagrate':
      return `${cardName} deals X damage divided as you choose among any number of targets.`;
    case 'lightUpTheNight':
      return `${cardName} deals X damage to any target. It deals X plus 1 damage instead if that target is a creature or planeswalker.`;
    case 'summonsOfSaruman':
      return "Amass Orcs X. Mill X cards. You may cast an instant or sorcery spell with mana value X or less from among them without paying its mana cost. (To amass Orcs X, put X +1/+1 counters on an Army you control. It's also an Orc. If you don't control an Army, create a 0/0 black Orc Army creature token first.)";
    case 'recoup':
      return 'Target sorcery card in your graveyard gains flashback until end of turn. The flashback cost is equal to its mana cost. (Mana cost includes color.)';
    case 'engulfingFlames':
      return `${cardName} deals 1 damage to target creature. It can't be regenerated this turn.`;
    case 'pursueThePast':
      return 'You gain 2 life. You may discard a card. If you do, draw two cards.';
  }
}

export const pareto29dBattlesSpeedFlashbackFamily = [
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('speedEngineAction'),
      mode: z.enum(SPEED_ENGINE_MODES),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) => renderSpeedEngineAction(effect.mode, ctx.cardName),
    rules: {
      generatableTargets: [],
      handAuthoredTargets: HAND_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('siegeFrontAction'),
      mode: z.enum(SIEGE_FRONT_MODES),
      target: TargetSpecSchema,
    }),
    render: (effect) => renderSiegeFrontAction(effect.mode),
    rules: {
      generatableTargets: [],
      handAuthoredTargets: HAND_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('siegeBackAction'),
      mode: z.enum(SIEGE_BACK_MODES),
      target: TargetSpecSchema,
    }),
    render: (effect) => renderSiegeBackAction(effect.mode),
    rules: {
      generatableTargets: [],
      handAuthoredTargets: HAND_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('commanderWalkerAction'),
      mode: z.enum(COMMANDER_WALKER_MODES),
      target: TargetSpecSchema,
    }),
    render: (effect) => renderCommanderWalkerAction(effect.mode),
    rules: {
      generatableTargets: [],
      handAuthoredTargets: HAND_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('visionsSpellAction'),
      mode: z.enum(VISIONS_SPELL_MODES),
      target: TargetSpecSchema,
    }),
    render: (effect) => renderVisionsSpellAction(effect.mode),
    rules: {
      generatableTargets: [],
      handAuthoredTargets: HAND_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('flashbackGraveyardBonusAction'),
      mode: z.enum(FLASHBACK_GY_BONUS_MODES),
      target: TargetSpecSchema,
    }),
    render: (effect) => renderFlashbackGyBonusAction(effect.mode),
    rules: {
      generatableTargets: [],
      handAuthoredTargets: HAND_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('flashbackBoardSpellAction'),
      mode: z.enum(FLASHBACK_BOARD_MODES),
      target: TargetSpecSchema,
    }),
    render: (effect) => renderFlashbackBoardAction(effect.mode),
    rules: {
      generatableTargets: [],
      handAuthoredTargets: HAND_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('flashbackLibraryAndCombatAction'),
      mode: z.enum(FLASHBACK_LIBRARY_COMBAT_MODES),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) => renderFlashbackLibraryCombatAction(effect.mode, ctx.cardName),
    rules: {
      generatableTargets: [],
      handAuthoredTargets: HAND_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
