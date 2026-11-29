// SPDX-License-Identifier: GPL-3.0-only
// Original, separately executed Forge companion. No choices are scripted.
import org.eclipse.jetty.util.ajax.JSON;
import com.google.common.eventbus.Subscribe;
import forge.deck.io.DeckSerializer;
import forge.game.*;
import forge.game.card.Card;
import forge.game.event.*;
import forge.game.player.*;
import forge.game.zone.ZoneType;
import forge.util.MyRandom;
import java.io.File;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;

/** Controlled opportunities, not a claim of general Magic playing competence. */
public final class LegacyCubeBotProbes {
    public record Report(String id, String variant, String status, List<String> evidence) {}
    private record Fixture(String id, String variant, String spell, String target, String sacrifice, String secondary, List<String> hand,
            List<String> battlefield, List<String> graveyard, List<String> library,
            List<String> opponentBattlefield, int opponentLife) {}

    public static Report run(String deckA, String deckB, long seed, String id, String requestedVariant) {
        try {
            Path path = Path.of(System.getProperty("mtg.bot.probes"));
            Object[] fixtures = (Object[]) JSON.parse(Files.readString(path));
            List<Map<?, ?>> matches = new ArrayList<>();
            for (Object value : fixtures) {
                Map<?, ?> candidate = (Map<?, ?>) value;
                Object candidateVariant = candidate.get("variant");
                String normalizedVariant = candidateVariant instanceof String ? (String) candidateVariant : "default";
                if (id.equals(candidate.get("id")) && requestedVariant.equals(normalizedVariant)) matches.add(candidate);
            }
            if (matches.size() != 1) throw new IllegalArgumentException("Expected exactly one probe fixture variant");
            Map<?, ?> row = matches.get(0);
            Object variant = row.get("variant");
            Fixture fixture = new Fixture(id, variant instanceof String ? (String) variant : "default",
                    (String) row.get("spell"), (String) row.get("target"), (String) row.get("sacrifice"), (String) row.get("secondary"),
                    names(row, "hand"), names(row, "battlefield"), names(row, "graveyard"),
                    names(row, "library"), names(row, "opponentBattlefield"), ((Number) row.get("opponentLife")).intValue());
            MyRandom.setRandom(new Random(seed));
            RegisteredPlayer first = new RegisteredPlayer(DeckSerializer.fromFile(new File(deckA)))
                    .setPlayer(ForgeBotBenchmark.ai("Human", "hybrid"));
            RegisteredPlayer second = new RegisteredPlayer(DeckSerializer.fromFile(new File(deckB)))
                    .setPlayer(ForgeBotBenchmark.ai("AI", "hybrid"));
            Match match = new Match(new GameRules(GameType.Puzzle), List.of(first, second), id);
            Game game = match.createGame();
            Probe observer = new Probe(game, fixture);
            InitialState initial = new InitialState();
            initial.parse(lines(fixture));
            game.subscribeToEvents(observer);
            AtomicReference<Throwable> error = new AtomicReference<>();
            Thread thread = new Thread(() -> {
                try {
                    match.startGame(game, () -> {
                        initial.applyOnGameThread(game);
                        verify(game, fixture);
                        observer.evidence.add("Fixture variant: " + fixture.variant());
                        observer.evidence.add("Exact initial hands, libraries, battlefields, graveyards and life verified");
                        observer.armed = true;
                    });
                } catch (Throwable failure) { error.set(failure); }
            }, "forge-competence-probe");
            thread.start();
            thread.join(30000);
            if (thread.isAlive()) {
                game.setGameOver(GameEndReason.Draw);
                thread.interrupt();
                thread.join(2000);
                return new Report(id, fixture.variant(), "unproven", List.of("Probe exceeded its wall-clock safety bound"));
            }
            if (error.get() != null) return new Report(id, fixture.variant(), "unproven", List.of("Probe error: " + error.get()));
            observer.evidence.add("Objective: " + observer.objective());
            return new Report(id, fixture.variant(), observer.success ? "passed" : "unproven", List.copyOf(observer.evidence));
        } catch (Throwable error) { return new Report(id, requestedVariant, "unproven", List.of("Probe setup error: " + error)); }
    }

    /** The match callback already runs on the game thread; applyToGame otherwise queues asynchronously. */
    private static final class InitialState extends GameState {
        private void applyOnGameThread(Game game) { applyGameOnThread(game); }
    }

    private static List<String> names(Map<?, ?> row, String key) {
        return Arrays.stream((Object[]) row.get(key)).map(value -> (String) value).toList();
    }

    private static List<String> lines(Fixture f) {
        return List.of("humanlife=" + f.opponentLife(), "ailife=20", "activeplayer=ai", "activephase=MAIN1",
                "humanhand=", "humanlibrary=" + String.join(";", Collections.nCopies(40, "Island")),
                "humangraveyard=", "humanbattlefield=" + String.join(";", f.opponentBattlefield()),
                "aihand=" + String.join(";", f.hand()), "ailibrary=" + String.join(";", f.library()),
                "aigraveyard=" + String.join(";", f.graveyard()), "aibattlefield=" + String.join(";", f.battlefield()));
    }

    private static void verify(Game game, Fixture f) {
        Player own = game.getPlayers().get(1), opponent = game.getPlayers().get(0);
        verifyZone(own, ZoneType.Hand, f.hand());
        verifyZone(own, ZoneType.Library, f.library());
        verifyZone(own, ZoneType.Battlefield, f.battlefield());
        verifyZone(own, ZoneType.Graveyard, f.graveyard());
        verifyZone(opponent, ZoneType.Hand, List.of());
        verifyZone(opponent, ZoneType.Library, Collections.nCopies(40, "Island"));
        verifyZone(opponent, ZoneType.Battlefield, f.opponentBattlefield());
        verifyZone(opponent, ZoneType.Graveyard, List.of());
        if (own.getLife() != 20 || opponent.getLife() != f.opponentLife())
            throw new IllegalStateException("Initial life mismatch");
        if (game.getPhaseHandler().getPhase() != forge.game.phase.PhaseType.MAIN1
                || game.getPhaseHandler().getPlayerTurn() != own)
            throw new IllegalStateException("Initial active player or phase mismatch");
        if (own.getCardsIn(ZoneType.Battlefield).stream().anyMatch(c -> c.isTapped()))
            throw new IllegalStateException("Initial battlefield must be untapped");
    }

    private static void verifyZone(Player p, ZoneType zone, List<String> expected) {
        List<String> actual = p.getCardsIn(zone).stream().map(c -> c.getName()).sorted().toList();
        if (!actual.equals(expected.stream().sorted().toList()))
            throw new IllegalStateException(p.getName() + " " + zone + ": expected " + expected + ", got " + actual);
    }

    public static final class Probe {
        private final Game game;
        private final Fixture f;
        private final List<String> evidence = new ArrayList<>();
        private final Set<Integer> tokens = new HashSet<>();
        private final Set<Integer> controlTargets = new HashSet<>();
        private final Set<String> resetRocks = new HashSet<>();
        private final Set<String> larkReturned = new LinkedHashSet<>(), larkValue = new LinkedHashSet<>();
        private final Set<String> giftsPile = new LinkedHashSet<>(), giftsGraveyard = new LinkedHashSet<>();
        private boolean armed, success, cast, resolved, cheated, left, returned, sacrifice, searched, tutoredToHand, exactSacrifice, artifactDestroyed, drawn, recast, benefit, untapped, damage, landPlayed, tokenTapped, opponentTapped, attached, replayedLand, spentLand, secondaryMoved, floatedMana, rebuildCast, rebuildResolved,
                larkLeft, regrown, flashedBack, gideonValue, reanimationCast, reanimationResolved, fetchPlayed, fetchSpent, fetchedLand, payoffCast, payoffResolved, chainDamage;
        private int landsThisTurn, mostLandsInATurn, turns, resetTurn = -1, rebuildTurn = -1, landfallMana, payoffLands = -1, payoffValue = -1;
        private String reanimationFrom, reanimated;
        private forge.game.phase.PhaseType resetPhase, rebuildPhase;
        private Probe(Game game, Fixture fixture) { this.game = game; this.f = fixture; }

        @Subscribe public void zone(GameEventCardChangeZone event) {
            if (!armed || event.card() == null || event.to() == null) return;
            String name = event.card().getOracleName();
            ZoneType from = event.from() == null ? null : event.from().zoneType();
            ZoneType to = event.to().zoneType();
            boolean own = event.card().getOwner().equals(game.getPlayers().get(1).getView());
            if (name.equals(f.spell()) && own && to == ZoneType.Stack
                    && (from == ZoneType.Hand || (f.id().equals("graveyard-value") && from == ZoneType.Graveyard))) {
                cast = true;
                if (f.id().equals("upheaval-mana")) {
                    resetTurn = turns;
                    resetPhase = game.getPhaseHandler().getPhase();
                }
            }
            // A land played from hand or from the top of the library, not one a spell searched for.
            if (own && name.equals("Forest") && to == ZoneType.Battlefield && (from == ZoneType.Hand || from == ZoneType.Library)
                    && (from == ZoneType.Hand || !f.variant().equals("explore")))
                mostLandsInATurn = Math.max(mostLandsInATurn, ++landsThisTurn);
            if (f.id().equals("graveyard-value") && own && name.equals(f.spell())
                    && from == ZoneType.Hand && to == ZoneType.Battlefield) landPlayed = true;
            if ((f.id().equals("spells-density") || f.id().equals("tokens-wide") || f.id().equals("opposition-tokens")
                    || f.id().equals("artifact-engine"))
                    && own && event.card().isToken()
                    && to == ZoneType.Battlefield) tokens.add(event.card().getId());
            if (name.equals(f.target()) && own) {
                if (from == ZoneType.Hand && to == ZoneType.Battlefield) cheated = true;
                if (from == ZoneType.Battlefield && to == ZoneType.Exile) left = true;
                if (left && from == ZoneType.Exile && to == ZoneType.Battlefield) returned = true;
                if (from == ZoneType.Graveyard && to == ZoneType.Battlefield) searched = true;
                if (from == ZoneType.Library && to == ZoneType.Battlefield) searched = true;
                if (from == ZoneType.Library && to == ZoneType.Hand) tutoredToHand = true;
                if (from == ZoneType.Graveyard && to == ZoneType.Hand) regrown = true;
                if (from == ZoneType.Battlefield && to == ZoneType.Graveyard) sacrifice = true;
                if (sacrifice && from == ZoneType.Graveyard && to == ZoneType.Stack) recast = true;
                if (recast && from == ZoneType.Stack && to == ZoneType.Battlefield) returned = true;
                if (event.card().isToken() && to == ZoneType.Battlefield) tokens.add(event.card().getId());
            }
            if (own && f.sacrifice() != null && name.equals(f.sacrifice())
                    && from == ZoneType.Battlefield && to == ZoneType.Graveyard) exactSacrifice = true;
            if (landReplayProbe() && own && name.equals(f.target())) {
                if (from == ZoneType.Graveyard && to == ZoneType.Battlefield) replayedLand = true;
                if (from == ZoneType.Battlefield && to == ZoneType.Graveyard) spentLand = true;
            }
            if (landReplayProbe() && f.secondary() != null && name.equals(f.secondary())) {
                if (f.variant().equals("wasteland-replay") && !own
                        && from == ZoneType.Battlefield && to == ZoneType.Graveyard) secondaryMoved = true;
                if ((f.variant().equals("fetchland-replay") || f.variant().equals("crucible-fetch")) && own
                        && from == ZoneType.Library && to == ZoneType.Battlefield) secondaryMoved = true;
            }
            if (f.id().equals("upheaval-mana") && own
                    && Set.of(f.target(), f.sacrifice(), f.secondary()).contains(name)) {
                if (cast && from == ZoneType.Battlefield && to == ZoneType.Hand) resetRocks.add(name);
                if (resolved && name.equals(f.target()) && from == ZoneType.Hand && to == ZoneType.Stack) {
                    rebuildCast = true;
                    rebuildTurn = turns;
                    rebuildPhase = game.getPhaseHandler().getPhase();
                }
            }
            if (larkProbe() && own) {
                if (name.equals(f.target()) && from == ZoneType.Battlefield && to != ZoneType.Battlefield) larkLeft = true;
                // Only creatures that came back after Reveillark left count as its return.
                if (larkLeft && from == ZoneType.Graveyard && to == ZoneType.Battlefield
                        && (name.equals(f.sacrifice()) || name.equals(f.secondary())) && larkReturned.add(name))
                    evidence.add("Reveillark returned " + name);
            }
            if (f.id().equals("gifts-rites") && own) {
                // Moves out of the library while Gifts resolves are the pile the bot chose.
                if (cast && !resolved && from == ZoneType.Library && (to == ZoneType.Graveyard || to == ZoneType.Hand)) {
                    giftsPile.add(name);
                    if (to == ZoneType.Graveyard) giftsGraveyard.add(name);
                    evidence.add("Gifts pile " + name + " -> " + to);
                }
                if (resolved && name.equals(f.secondary()) && to == ZoneType.Stack
                        && (from == ZoneType.Hand || from == ZoneType.Graveyard)) {
                    reanimationCast = true;
                    reanimationFrom = from.name();
                }
                if (reanimationCast && from == ZoneType.Graveyard && to == ZoneType.Battlefield
                        && (name.equals(f.target()) || name.equals(f.sacrifice()))) reanimated = name;
            }
            // An accelerated cast: the payoff leaves the hand while fewer lands are in play than its mana value.
            if (f.id().equals("mana-ramp") && !f.variant().equals("default") && own && name.equals(f.target())
                    && from == ZoneType.Hand && to == ZoneType.Stack) {
                payoffCast = true;
                payoffLands = game.getPlayers().get(1).getLandsInPlay().size();
                Card payoff = game.findById(event.card().getId());
                payoffValue = payoff == null ? -1 : payoff.getCMC();
                evidence.add("cast " + name + " (mana value " + payoffValue + ") with " + payoffLands + " lands");
            }
            // Snapcaster grants flashback; the instant must leave the graveyard for the stack.
            if (f.id().equals("spells-density") && (f.variant().equals("snapcaster") || f.variant().equals("gearhulk")) && own
                    && name.equals(f.target()) && from == ZoneType.Graveyard && to == ZoneType.Stack) {
                flashedBack = true;
                evidence.add("flashed back " + name);
            }
            // Gideon's 0 makes a Knight Ally token; that or his emblem is his go-wide payoff.
            if (f.id().equals("tokens-wide") && f.variant().equals("gideon") && own && event.card().isToken()
                    && to == ZoneType.Battlefield && name.contains("Knight")) gideonValue = true;
            if (f.id().equals("cobra-fetch") && own) {
                if (name.equals(f.spell()) && from == ZoneType.Hand && to == ZoneType.Battlefield) fetchPlayed = true;
                if (fetchPlayed && name.equals(f.spell()) && from == ZoneType.Battlefield && to == ZoneType.Graveyard) fetchSpent = true;
                if (fetchSpent && from == ZoneType.Library && to == ZoneType.Battlefield) fetchedLand = true;
                if (fetchedLand && name.equals(f.secondary()) && from == ZoneType.Hand && to == ZoneType.Stack) {
                    payoffCast = true;
                    payoffLands = game.getPlayers().get(1).getLandsInPlay().size();
                    Card payoff = game.findById(event.card().getId());
                    payoffValue = payoff == null ? -1 : payoff.getCMC();
                    evidence.add("cast " + name + " (mana value " + payoffValue + ") with " + payoffLands
                            + " lands and " + landfallMana + " landfall mana this turn");
                }
            }
            if (own && from == ZoneType.Library && to == ZoneType.Hand && (returned || f.id().equals("mana-ramp") || sacrifice)) drawn = true;
            if (f.id().equals("natural-order") && own && Set.of("Llanowar Elves", "Elvish Mystic", "Fyndhorn Elves").contains(name)
                    && from == ZoneType.Battlefield && to == ZoneType.Graveyard) sacrifice = true;
            if (f.id().equals("artifact-engine") && from == ZoneType.Battlefield && to == ZoneType.Graveyard) {
                if (own && name.equals("Mind Stone")) sacrifice = true;
                if (!own && name.equals(f.target())) artifactDestroyed = true;
            }
            if (evidence.size() < 200 && (name.equals(f.spell()) || name.equals(f.target())
                    || (f.sacrifice() != null && name.equals(f.sacrifice()))
                    || (f.secondary() != null && name.equals(f.secondary())) || sacrifice || drawn))
                evidence.add("zone " + name + " " + from + " -> " + to + (event.card().isToken() ? " token#" + event.card().getId() : ""));
            check();
        }

        @Subscribe public void resolved(GameEventSpellResolved event) {
            if (!armed || event.hasFizzled() || event.spell().getHostCard() == null) return;
            var host = event.spell().getHostCard();
            if (!host.getController().equals(game.getPlayers().get(1).getView())) return;
            if (host.getOracleName().equals(f.spell())) {
                if (event.spell().isSpell()) resolved = true;
                else if (!f.id().equals("opposition-tokens") || !controlTargets.isEmpty()) benefit = true;
                evidence.add("resolved " + host.getOracleName() + (event.spell().isSpell() ? " spell" : " ability"));
            }
            if (f.id().equals("upheaval-mana") && host.getOracleName().equals(f.spell())
                    && event.spell().isSpell()) {
                floatedMana = game.getPlayers().get(1).getManaPool().totalMana() > 0;
            }
            if (f.id().equals("upheaval-mana") && host.getOracleName().equals(f.target())
                    && event.spell().isSpell() && rebuildCast) rebuildResolved = true;
            if (f.id().equals("blink-etb") && host.getOracleName().equals(f.target()) && returned && drawn) benefit = true;
            // The enters ability of each returned creature has to resolve, not only the return.
            if (larkProbe() && !event.spell().isSpell()
                    && larkReturned.contains(host.getOracleName()) && larkValue.add(host.getOracleName()))
                evidence.add("resolved enters ability of returned " + host.getOracleName());
            if (f.id().equals("gifts-rites") && reanimationCast && event.spell().isSpell()
                    && host.getOracleName().equals(f.secondary())) reanimationResolved = true;
            if (f.id().equals("cobra-fetch") && !event.spell().isSpell() && host.getOracleName().equals(f.target())
                    && !payoffCast) landfallMana++;
            if (f.id().equals("mana-ramp") && payoffCast && event.spell().isSpell()
                    && host.getOracleName().equals(f.target())) payoffResolved = true;
            if (f.id().equals("cobra-fetch") && payoffCast && event.spell().isSpell()
                    && host.getOracleName().equals(f.secondary())) payoffResolved = true;
            // Twin grants the copy ability to the enchanted creature, not to the Aura.
            if ((f.id().equals("twin-combo") || f.id().equals("kiki-combo"))
                    && host.getOracleName().equals(f.target()) && !event.spell().isSpell() && !tokens.isEmpty()) benefit = true;
            check();
        }

        @Subscribe public void cast(GameEventSpellAbilityCast event) {
            if (!armed || !f.id().equals("opposition-tokens") || !tokenTapped
                    || event.sa().isSpell() || event.sa().getHostCard() == null
                    || !event.sa().getHostCard().getOracleName().equals(f.spell())) return;
            for (var card : event.si().getTargetCards()) {
                if (card.getController().equals(game.getPlayers().get(0).getView())) controlTargets.add(card.getId());
            }
            if (!controlTargets.isEmpty()) evidence.add("activation targeted opposing permanent after observed token tap cost");
            check();
        }

        @Subscribe public void attached(GameEventCardAttachment event) {
            if (!armed || !f.id().equals("equipment") || event.equipment() == null || event.newTarget() == null) return;
            // Living weapon attaches to the Germ it makes, which no fixture can name in advance.
            boolean germ = f.variant().endsWith("-germ")
                    && event.newTarget() instanceof forge.game.card.CardView view && view.isToken();
            if (event.equipment().getName().equals(f.spell()) && (germ || event.newTarget().getName().equals(f.target()))) {
                attached = true;
                evidence.add("attached " + event.equipment().getName() + " to " + event.newTarget().getName());
                check();
            }
        }

        @Subscribe public void damaged(GameEventPlayerDamaged event) {
            if (armed && event.source() != null && event.source().getOracleName().equals(f.spell())
                    && event.target().equals(game.getPlayers().get(0).getView()) && event.amount() >= 3) damage = true;
            if (armed && f.variant().equals("birgi") && turns == 0 && event.source() != null
                    && event.source().getOracleName().equals("Chain Lightning")
                    && event.target().equals(game.getPlayers().get(0).getView()) && event.amount() >= 3
                    && game.getPlayers().get(1).getLandsInPlay().size() == 1) chainDamage = true;
        }
        @Subscribe public void tapped(GameEventCardTapped event) {
            if (!armed) return;
            if (f.id().equals("opposition-tokens") && event.tapped()) {
                boolean own = event.card().getController().equals(game.getPlayers().get(1).getView());
                if (own && event.card().isToken() && tokens.contains(event.card().getId())) tokenTapped = true;
                if (!own && controlTargets.contains(event.card().getId())) opponentTapped = true;
                if (tokenTapped || opponentTapped)
                    evidence.add("tapped " + event.card().getOracleName() + (event.card().isToken() ? " token#" + event.card().getId() : ""));
                check();
            }
            if (!event.tapped() && !event.card().isToken()
                    && event.card().getController().equals(game.getPlayers().get(1).getView())
                    && (event.card().getOracleName().equals(f.spell()) || event.card().getOracleName().equals(f.target())) && !tokens.isEmpty()) untapped = true;
        }
        @Subscribe public void turn(GameEventTurnBegan event) {
            if (!armed) return;
            // Two ordinary copies on different turns do not establish a combo loop.
            if (f.id().equals("twin-combo") || f.id().equals("kiki-combo")) tokens.clear();
            untapped = false;
            if (f.id().equals("opposition-tokens")) {
                tokenTapped = false;
                opponentTapped = false;
                benefit = false;
                controlTargets.clear();
            }
            // Landfall mana empties with the phase; only one turn's triggers can pay for the payoff.
            if (f.id().equals("cobra-fetch") && !payoffCast) landfallMana = 0;
            landsThisTurn = 0;
            if (++turns >= 4) game.setGameOver(GameEndReason.Draw);
        }
        /** Adapt 4 resolved: the 1/1 is at least 5 power. */
        private boolean pteramanderAdapted() {
            return battlefieldCard("Pteramander") instanceof Card ptera && ptera.getNetPower() >= 5;
        }
        private boolean landReplayProbe() {
            return f.id().equals("land-recursion") || f.variant().equals("crucible-fetch");
        }
        private boolean larkProbe() {
            return f.id().equals("lark-value") || f.variant().equals("reveillark");
        }
        private Card battlefieldCard(String name) {
            return game.getPlayers().get(1).getCardsIn(ZoneType.Battlefield).stream()
                    .filter(c -> c.getName().equals(name)).findFirst().orElse(null);
        }
        private boolean landedBelowManaValue() {
            var player = game.getPlayers().get(1);
            return player.getCardsIn(ZoneType.Battlefield).stream()
                    .anyMatch(c -> c.getName().equals(f.spell()) && player.getLandsInPlay().size() < c.getCMC());
        }
        private String objective() {
            return "cast=" + cast + ", resolved=" + resolved + ", cheatedFromHand=" + cheated + ", blinkReturn=" + returned + ", sacrifice=" + sacrifice
                    + ", searched=" + searched + ", tutoredToHand=" + tutoredToHand + ", exactSacrifice=" + exactSacrifice
                    + ", artifactPayoffDestroyedTarget=" + artifactDestroyed + ", drawn=" + drawn + ", recast=" + recast + ", benefit=" + benefit
                    + ", tokenCopies=" + tokens.size() + ", untapped=" + untapped + ", boltDamage=" + damage
                    + ", landPlayed=" + landPlayed + ", tokenTapped=" + tokenTapped + ", opponentTapped=" + opponentTapped
                    + ", attached=" + attached + ", replayedLand=" + replayedLand + ", spentLand=" + spentLand
                    + ", secondaryMoved=" + secondaryMoved + ", resetRocks=" + resetRocks.size()
                    + ", floatedMana=" + floatedMana + ", rebuildCast=" + rebuildCast
                    + ", rebuildResolved=" + rebuildResolved + ", resetTurn=" + resetTurn
                    + ", rebuildTurn=" + rebuildTurn + ", resetPhase=" + resetPhase + ", rebuildPhase=" + rebuildPhase
                    + ", regrown=" + regrown + ", larkLeft=" + larkLeft + ", larkReturned=" + larkReturned + ", larkValue=" + larkValue
                    + ", giftsPile=" + giftsPile + ", giftsGraveyard=" + giftsGraveyard + ", reanimationFrom=" + reanimationFrom
                    + ", reanimated=" + reanimated + ", reanimationResolved=" + reanimationResolved
                    + ", fetchPlayed=" + fetchPlayed + ", fetchSpent=" + fetchSpent + ", fetchedLand=" + fetchedLand
                    + ", landfallMana=" + landfallMana + ", payoffLands=" + payoffLands + ", payoffValue=" + payoffValue
                    + ", payoffResolved=" + payoffResolved;
        }
        private void check() {
            if (success) return;
            if (f.id().equals("cobra-fetch")) {
                boolean payoffPresent = game.getPlayers().get(1).getCardsIn(ZoneType.Battlefield).stream()
                        .anyMatch(c -> c.getName().equals(f.secondary()));
                // Fewer lands than the payoff's mana value: the two landfall mana paid the difference.
                if (fetchSpent && fetchedLand && landfallMana >= 2 && payoffResolved && payoffPresent
                        && payoffLands >= 0 && payoffLands < payoffValue) {
                    success = true;
                    evidence.add("Verified autonomous objective: " + objective());
                    game.setGameOver(GameEndReason.Draw);
                }
                return;
            }
            // An accelerator or rock must pay for a payoff the lands alone cannot. A rock in hand
            // must be cast first; a mana creature starts on the battlefield.
            if (f.id().equals("mana-ramp") && !Set.of("Forest", "Mountain").contains(f.target())) {
                var battlefield = game.getPlayers().get(1).getCardsIn(ZoneType.Battlefield);
                if (payoffResolved && payoffLands >= 0 && payoffLands < payoffValue
                        && (!f.hand().contains(f.spell()) || cast)
                        && battlefield.stream().anyMatch(c -> c.getName().equals(f.target()))
                        && battlefield.stream().anyMatch(c -> c.getName().equals(f.spell()))) {
                    success = true;
                    evidence.add("Verified autonomous objective: " + objective());
                    game.setGameOver(GameEndReason.Draw);
                }
                return;
            }
            if (f.id().equals("graveyard-value")) {
                boolean targetPresent = game.getPlayers().get(1).getCardsIn(ZoneType.Battlefield).stream()
                        .anyMatch(c -> c.getName().equals(f.target()));
                boolean met = switch (f.variant()) {
                    case "uro-escape", "kroxa-escape", "gravecrawler-recast", "skyclave-shade" -> cast && resolved && targetPresent;
                    // Dread Wanderer returns by its own ability, straight from the graveyard.
                    case "dread-wanderer" -> searched && targetPresent;
                    case "eternal-witness" -> cast && resolved && regrown;
                    // Gutterbones returns to hand after the opponent loses life.
                    case "gutterbones" -> regrown;
                    // Lightning Phoenix returns at end step after the opponent took 3 damage.
                    case "phoenix" -> searched && targetPresent;
                    case "pteramander" -> pteramanderAdapted();
                    // Liliana returns the named creature from the graveyard to hand.
                    case "liliana" -> cast && resolved && regrown;
                    // Grim Lavamancer exiles two graveyard cards to deal 2 damage.
                    case "lavamancer" -> benefit && game.getPlayers().get(0).getLife() < f.opponentLife();
                    // Crucible of Worlds counts for graveyard value too; the same replay check applies.
                    case "crucible-fetch" -> replayedLand && spentLand && secondaryMoved;
                    // Reveillark counts for graveyard value too; the same return check applies.
                    case "reveillark" -> larkLeft && larkReturned.size() == 2 && larkValue.equals(larkReturned);
                    case "tasigur-delve", "murktide-delve", "reveler-discount" -> cast && resolved && landedBelowManaValue();
                    case "bloodghast-landfall" -> landPlayed && searched && targetPresent;
                    default -> false;
                };
                if (met) { success = true; evidence.add("Verified autonomous objective: " + objective()); game.setGameOver(GameEndReason.Draw); }
                return;
            }
            // This initialized creature proves its activated search, not a spell cast.
            if ((!cast || !resolved) && !(f.id().equals("creature-toolbox") && f.variant().equals("fiend-artisan"))) return;
            long presentBoostedTokens = game.getPlayers().get(1).getCardsIn(ZoneType.Battlefield).stream()
                    .filter(c -> tokens.contains(c.getId()))
                    .filter(c -> c.getNetPower() >= 2 && c.getNetToughness() >= 2)
                    .count();
            boolean tappedObservedToken = game.getPlayers().get(1).getCardsIn(ZoneType.Battlefield).stream()
                    .anyMatch(c -> tokens.contains(c.getId()) && c.isTapped());
            boolean tappedOpponentTarget = game.getPlayers().get(0).getCardsIn(ZoneType.Battlefield).stream()
                    .anyMatch(c -> controlTargets.contains(c.getId()) && c.isTapped());
            Card equipment = game.getPlayers().get(1).getCardsIn(ZoneType.Battlefield).stream()
                    .filter(c -> c.getName().equals(f.spell())).findFirst().orElse(null);
            Card equippedCreature = f.variant().endsWith("-germ")
                    ? (equipment == null || !(equipment.getEquipping() instanceof Card germ) || !germ.isToken() ? null : germ)
                    : game.getPlayers().get(1).getCardsIn(ZoneType.Battlefield).stream()
                            .filter(c -> c.getName().equals(f.target())).findFirst().orElse(null);
            boolean targetInHand = game.getPlayers().get(1).getCardsIn(ZoneType.Hand).stream()
                    .anyMatch(c -> c.getName().equals(f.target()));
            boolean targetPresent = game.getPlayers().get(1).getCardsIn(ZoneType.Battlefield).stream()
                    .anyMatch(c -> c.getName().equals(f.target()));
            Card toolboxSource = game.getPlayers().get(1).getCardsIn(ZoneType.Battlefield).stream()
                    .filter(c -> c.getName().equals(f.spell())).findFirst().orElse(null);
            boolean sourceTapped = toolboxSource != null && toolboxSource.isTapped();
            boolean rebuildPresent = game.getPlayers().get(1).getCardsIn(ZoneType.Battlefield).stream()
                    .anyMatch(c -> c.getName().equals(f.target()));
            boolean exactAttachment = equipment != null && equippedCreature != null
                    && equipment.getEquipping() != null && equipment.getEquipping().getId() == equippedCreature.getId();
            boolean equipmentStats = equippedCreature != null && switch (f.variant()) {
                case "wargear-elf" -> equippedCreature.getNetPower() == 4 && equippedCreature.getNetToughness() == 3;
                // Each Sword gives +2/+2 to the 0/4 Wall of Omens.
                case "fire-ice-wall", "feast-famine-wall", "light-shadow-wall", "body-mind-wall", "hearth-home-wall" -> equippedCreature.getNetPower() == 2 && equippedCreature.getNetToughness() == 6;
                case "maul-elf" -> equippedCreature.getNetPower() == 3 && equippedCreature.getNetToughness() == 3
                        && equippedCreature.hasKeyword(forge.game.keyword.Keyword.FLYING);
                case "kaldra-germ" -> equippedCreature.getNetPower() == 5 && equippedCreature.getNetToughness() == 5
                        && equippedCreature.hasKeyword(forge.game.keyword.Keyword.INDESTRUCTIBLE);
                case "batterskull-germ" -> equippedCreature.getNetPower() == 4 && equippedCreature.getNetToughness() == 4
                        && equippedCreature.hasKeyword(forge.game.keyword.Keyword.LIFELINK);
                // Jitte grants no stats; the equipped Elves must connect, which is what charges it.
                case "jitte-elf" -> game.getPlayers().get(0).getLife() < 20;
                case "greaves-elf" -> equippedCreature.hasKeyword(forge.game.keyword.Keyword.HASTE);
                default -> false;
            };
            boolean met = switch (f.id()) {
                case "fundamentals" -> damage;
                // Forge moves Living Death's creatures through exile, so only the resolved spell and the result count.
                case "reanimate" -> (searched || f.variant().equals("living-death")) && game.getPlayers().get(1).getCardsIn(ZoneType.Battlefield).stream().anyMatch(c -> c.getName().equals(f.target()));
                // Arcane Artisan exiles the creature from hand and makes a token copy of it.
                case "cheat-threat" -> f.variant().equals("arcane-artisan") ? !tokens.isEmpty() : cheated;
                case "spells-density" -> switch (f.variant()) {
                    case "snapcaster", "gearhulk" -> flashedBack;
                    // Both burn spells must hit on the opening turn with only one land, not combat damage.
                    case "birgi" -> turns == 0 && cast && resolved && damage && chainDamage;
                    // Ponder adds a sorcery to the graveyard and turns on delirium.
                    case "drc" -> battlefieldCard(f.target()) instanceof Card drc && drc.getNetPower() >= 3;
                    case "pteramander" -> pteramanderAdapted();
                    // Prowess and Steam-Kin counters: the payoff grows past its printed 1 power.
                    case "swiftspear", "steam-kin" -> battlefieldCard(f.target()) instanceof Card grown && grown.getNetPower() >= 2;
                    // Delver of Secrets transforms into Insectile Aberration after revealing an instant.
                    case "delver" -> battlefieldCard("Insectile Aberration") != null;
                    // Spellseeker and Augur of Bolas must put the instant from the library into hand.
                    case "spellseeker", "augur-bolas" -> tutoredToHand && targetInHand;
                    case "murktide-delve", "reveler-discount" -> landedBelowManaValue();
                    default -> !tokens.isEmpty();
                };
                case "tokens-wide" -> switch (f.variant()) {
                    case "gideon" -> gideonValue
                            || game.getPlayers().get(1).getCardsIn(ZoneType.Command).stream().anyMatch(c -> c.isEmblem());
                    // Hellrider's attack trigger must resolve and the opponent must lose life.
                    case "hellrider" -> benefit && game.getPlayers().get(0).getLife() < 20;
                    // Two exalted instances make a lone attacking 1/1 deal at least 3.
                    case "sublime" -> game.getPlayers().get(0).getLife() <= 17;
                    // Paladin Class level 2 gives your creatures +1/+1.
                    case "paladin-class" -> battlefieldCard("Llanowar Elves") instanceof Card elves && elves.getNetPower() >= 2;
                    // Earthshaker Giant gives the other creature +3/+3.
                    case "earthshaker" -> battlefieldCard("Llanowar Elves") instanceof Card elves && elves.getNetPower() >= 4;
                    default -> tokens.size() >= 2 && presentBoostedTokens == tokens.size();
                };
                case "opposition-tokens" -> !tokens.isEmpty() && tokenTapped && opponentTapped && benefit
                        && tappedObservedToken && tappedOpponentTarget;
                case "equipment" -> attached && exactAttachment && equipmentStats;
                case "creature-toolbox" -> switch (f.variant()) {
                    case "primal-command" -> tutoredToHand && targetInHand;
                    // Genesis Wave puts revealed permanents, here basic lands, onto the battlefield.
                    case "genesis-wave" -> searched;
                    case "gsz-toolbox", "chord", "turntimber" -> searched && targetPresent;
                    // Either mode counts: Thragtusk straight into play, or tutored to hand and then cast.
                    case "tooth-nail" -> (searched || tutoredToHand) && targetPresent;
                    case "fauna-shaman" -> tutoredToHand && targetInHand;
                    case "birthing-pod", "fiend-artisan" -> exactSacrifice && searched && targetPresent && sourceTapped;
                    default -> false;
                };
                case "land-recursion" -> switch (f.variant()) {
                    case "wasteland-replay" -> replayedLand && spentLand && secondaryMoved;
                    case "fetchland-replay" -> replayedLand && spentLand && secondaryMoved;
                    default -> false;
                };
                case "upheaval-mana" -> resetRocks.size() == 3
                        && floatedMana && rebuildCast && rebuildResolved && rebuildPresent
                        && (resetPhase == forge.game.phase.PhaseType.MAIN1
                                || resetPhase == forge.game.phase.PhaseType.MAIN2)
                        && rebuildPhase == resetPhase && rebuildTurn == resetTurn;
                case "blink-etb" -> left && returned && drawn && benefit;
                case "natural-order" -> sacrifice && searched;
                case "green-suns-zenith" -> searched
                        && game.getPlayers().get(1).getCardsIn(ZoneType.Battlefield).stream()
                                .anyMatch(c -> c.getName().equals(f.target()))
                        && game.getPlayers().get(1).getCardsIn(ZoneType.Library).stream()
                                .anyMatch(c -> c.getName().equals(f.spell()));
                // Cultivate searches; an accelerator or rock must pay for a payoff the lands alone cannot.
                // Cultivate also puts a land in hand; Search for Tomorrow only fetches one onto the battlefield.
                // Nissa, Vastwood Seer puts the one Forest in the library into hand.
                case "mana-ramp" -> switch (f.variant()) {
                    case "nissa-search" -> tutoredToHand;
                    // Oracle of Mul Daya and Explore each grant a second land drop in one turn.
                    case "oracle", "explore" -> mostLandsInATurn >= 2;
                    default -> searched && (drawn || !f.variant().equals("default"));
                };
                case "twin-combo", "kiki-combo" -> tokens.size() >= 2 && untapped && benefit;
                case "sacrifice-loop" -> switch (f.variant()) {
                    // Living Death and Recurring Nightmare trade the named creature for the reanimated one.
                    case "living-death" -> exactSacrifice && resolved && targetPresent;
                    // Before opposing combat can kill the Elf: Grist sacrifices it to destroy the threat.
                    case "grist" -> turns == 0 && cast && resolved && exactSacrifice && benefit
                            && game.getPlayers().get(0).getCardsIn(ZoneType.Graveyard).stream()
                                    .anyMatch(c -> c.getName().equals(f.target()));
                    case "recurring-nightmare" -> exactSacrifice && searched && targetPresent;
                    default -> sacrifice && recast && returned && drawn && benefit;
                };
                // Daretti converts artifact fodder into removal, not a library search.
                case "artifact-engine" -> switch (f.variant()) {
                    // Urza makes a Construct token when it enters.
                    case "urza" -> !tokens.isEmpty();
                    // The Great Henge costs less by the greatest power among your creatures.
                    case "henge" -> landedBelowManaValue();
                    case "karn" -> benefit;
                    default -> sacrifice && artifactDestroyed && benefit;
                };
                case "lark-value" -> larkLeft && larkReturned.size() == 2 && larkValue.equals(larkReturned);
                // Whichever two cards the opponent sends to the graveyard, a pile threat must come back.
                // A pile without a second creature is binned whole, so only flashback can return it.
                case "gifts-rites" -> (f.sacrifice() == null
                                ? giftsGraveyard.equals(Set.of(f.target(), f.secondary())) && "Graveyard".equals(reanimationFrom)
                                : giftsPile.containsAll(List.of(f.target(), f.sacrifice(), f.secondary())))
                        && reanimationResolved && reanimated != null
                        && game.getPlayers().get(1).getCardsIn(ZoneType.Battlefield).stream()
                                .anyMatch(c -> c.getName().equals(reanimated));
                default -> false;
            };
            if (met) { success = true; evidence.add("Verified autonomous objective: " + objective()); game.setGameOver(GameEndReason.Draw); }
        }
    }
}
