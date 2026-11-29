// SPDX-License-Identifier: GPL-3.0-only
// Original companion. Forge is linked only in this separately executed JVM.

import forge.GuiDesktop;
import forge.ai.LobbyPlayerAi;
import forge.card.CardRarity;
import forge.card.CardRules;
import forge.card.ColorSet;
import forge.deck.Deck;
import forge.game.Game;
import forge.game.GameEntity;
import forge.game.GameRules;
import forge.game.GameStage;
import forge.game.GameType;
import forge.game.Match;
import forge.game.ability.AbilityUtils;
import forge.game.card.Card;
import forge.game.card.CounterType;
import forge.game.keyword.KeywordInterface;
import forge.game.phase.PhaseType;
import forge.game.player.Player;
import forge.game.player.RegisteredPlayer;
import forge.game.spellability.SpellAbility;
import forge.game.zone.ZoneType;
import forge.gui.GuiBase;
import forge.item.IPaperCard;
import forge.item.PaperCard;
import forge.localinstance.properties.ForgePreferences.FPref;
import forge.model.FModel;

import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * The CR 613 parity oracle ADR-0001 §11 authorizes: builds each case of a
 * fixed corpus programmatically against forge-game and prints every
 * battlefield object's resolved characteristics. Not a board-state loader and
 * not a play surface: the operations are exactly the constructors the corpus
 * uses, and nothing here takes a decision for a player.
 *
 * Input is one tab-separated file. A case opens with {@code case<TAB>id} and
 * closes with {@code end}; between them, in order, each line is one of
 *
 *   put     ref seat name          a printed card onto the battlefield, next timestamp
 *   script  ref seat lineCount     a card built from the next lineCount script lines
 *   counter ref type count         counters of a Forge counter type onto ref
 *   choose  ref creatureType       ref's chosen creature type, as its ETB would set it
 *   cast    seat name target...    resolves a printed spell's first ability; a
 *                                  target is a ref or seat0 / seat1
 *
 * Output is one line on stdout, {@code @@MTG_FORGE_LAYER_PARITY@@} then JSON.
 * Every other byte Forge writes goes to stderr.
 */
public final class ForgeLayerParity {
    private static final String PREFIX = "@@MTG_FORGE_LAYER_PARITY@@";

    public static void main(String[] args) throws Exception {
        if (args.length != 1) throw new IllegalArgumentException("Expected one corpus path");
        List<String> lines = Files.readAllLines(Path.of(args[0]), StandardCharsets.UTF_8);
        PrintStream protocol = System.out;
        System.setOut(System.err);
        GuiBase.setInterface(new GuiDesktop());
        FModel.initialize(null, preferences -> {
            preferences.setPref(FPref.LOAD_CARD_SCRIPTS_LAZILY, false);
            preferences.setPref(FPref.UI_LANGUAGE, "en-US");
            return null;
        });

        StringBuilder out = new StringBuilder("{\"cases\":[");
        int index = 0;
        boolean first = true;
        while (index < lines.size()) {
            String line = lines.get(index);
            if (line.isBlank()) {
                index++;
                continue;
            }
            String[] head = line.split("\t", -1);
            if (!head[0].equals("case") || head.length != 2) throw new IllegalArgumentException("Expected case at line " + (index + 1));
            int close = index + 1;
            while (close < lines.size() && !lines.get(close).equals("end")) close++;
            if (close == lines.size()) throw new IllegalArgumentException("Case " + head[1] + " has no end");
            if (!first) out.append(',');
            first = false;
            out.append(runCase(head[1], lines.subList(index + 1, close)));
            index = close + 1;
        }
        out.append("]}");
        protocol.println(PREFIX + out);
        protocol.flush();
        System.exit(0);
    }

    private static String runCase(String id, List<String> body) {
        Map<String, Card> refs = new LinkedHashMap<>();
        try {
            Game game = newGame();
            for (int index = 0; index < body.size(); index++) {
                String[] op = body.get(index).split("\t", -1);
                switch (op[0]) {
                    case "put" -> put(game, refs, op[1], seat(game, op[2]), printed(op[3]));
                    case "script" -> {
                        int count = Integer.parseInt(op[3]);
                        List<String> script = body.subList(index + 1, index + 1 + count);
                        index += count;
                        PaperCard paper = new PaperCard(CardRules.fromScript(script), "PARITY", CardRarity.Common);
                        put(game, refs, op[1], seat(game, op[2]), paper);
                    }
                    case "counter" -> ref(refs, op[1]).addCounterInternal(
                            CounterType.getType(op[2]), Integer.parseInt(op[3]),
                            ref(refs, op[1]).getController(), false, null, null);
                    case "choose" -> ref(refs, op[1]).setChosenType(op[2]);
                    case "cast" -> cast(game, refs, seat(game, op[1]), printed(op[2]),
                            java.util.Arrays.asList(op).subList(3, op.length));
                    default -> throw new IllegalArgumentException("Unknown operation " + op[0]);
                }
                game.getAction().checkStaticAbilities();
            }
            StringBuilder objects = new StringBuilder();
            for (Map.Entry<String, Card> entry : refs.entrySet()) {
                if (objects.length() > 0) objects.append(',');
                objects.append(object(game, entry.getKey(), entry.getValue()));
            }
            return "{\"id\":" + json(id) + ",\"objects\":[" + objects + "]}";
        } catch (Throwable error) {
            return "{\"id\":" + json(id) + ",\"error\":" + json(error.toString()) + "}";
        }
    }

    private static Game newGame() {
        List<RegisteredPlayer> players = new ArrayList<>();
        players.add(new RegisteredPlayer(new Deck()).setPlayer(new LobbyPlayerAi("Seat 0", null)));
        players.add(new RegisteredPlayer(new Deck()).setPlayer(new LobbyPlayerAi("Seat 1", null)));
        GameRules rules = new GameRules(GameType.Constructed);
        Match match = new Match(rules, players, "CR 613 parity");
        Game game = new Game(players, rules, match);
        game.setAge(GameStage.Play);
        game.getPhaseHandler().devModeSet(PhaseType.MAIN1, game.getPlayers().get(0));
        return game;
    }

    private static Player seat(Game game, String seat) {
        if (seat.equals("0") || seat.equals("1")) return game.getPlayers().get(Integer.parseInt(seat));
        throw new IllegalArgumentException("Unknown seat " + seat);
    }

    private static PaperCard printed(String name) {
        PaperCard card = FModel.getMagicDb().getCommonCards().getCard(name);
        if (card == null) throw new IllegalArgumentException("No Forge card named " + name);
        return card;
    }

    private static Card ref(Map<String, Card> refs, String ref) {
        Card card = refs.get(ref);
        if (card == null) throw new IllegalArgumentException("Unknown ref " + ref);
        return card;
    }

    private static void put(Game game, Map<String, Card> refs, String ref, Player seat, IPaperCard paper) {
        if (refs.containsKey(ref)) throw new IllegalArgumentException("Duplicate ref " + ref);
        Card card = Card.fromPaperCard(paper, seat);
        card.setSickness(false);
        card.setGameTimestamp(game.getNextTimestamp());
        seat.getZone(ZoneType.Battlefield).add(card);
        refs.put(ref, card);
    }

    private static void cast(Game game, Map<String, Card> refs, Player caster, PaperCard paper, List<String> targets) {
        Card card = Card.fromPaperCard(paper, caster);
        caster.getZone(ZoneType.Hand).add(card);
        SpellAbility spell = card.getFirstSpellAbility();
        if (spell == null) throw new IllegalArgumentException(paper.getName() + " has no spell ability");
        spell.setActivatingPlayer(caster);
        for (String target : targets) {
            GameEntity entity = target.startsWith("seat") ? seat(game, target.substring(4)) : ref(refs, target);
            spell.getTargets().add(entity);
        }
        AbilityUtils.resolve(spell);
    }

    private static String object(Game game, String ref, Card card) {
        Map<String, String> fields = new LinkedHashMap<>();
        fields.put("ref", json(ref));
        fields.put("name", json(card.getName()));
        fields.put("typeLine", json(card.getType().toString()));
        fields.put("power", card.isCreature() ? String.valueOf(card.getNetPower()) : "null");
        fields.put("toughness", card.isCreature() ? String.valueOf(card.getNetToughness()) : "null");
        fields.put("controller", String.valueOf(game.getPlayers().indexOf(card.getController())));
        ColorSet color = card.getColor();
        List<String> colors = new ArrayList<>();
        if (color.hasWhite()) colors.add(json("W"));
        if (color.hasBlue()) colors.add(json("U"));
        if (color.hasBlack()) colors.add(json("B"));
        if (color.hasRed()) colors.add(json("R"));
        if (color.hasGreen()) colors.add(json("G"));
        fields.put("colors", "[" + String.join(",", colors) + "]");
        // The bridge's own spelling of a keyword: unhidden, printed title, lowercase.
        Set<String> keywords = new LinkedHashSet<>();
        for (KeywordInterface keyword : card.getUnhiddenKeywords()) {
            String title = keyword.getTitle().toLowerCase(Locale.ROOT).strip();
            if (!title.isEmpty()) keywords.add(json(title));
        }
        fields.put("keywords", "[" + String.join(",", keywords) + "]");
        StringBuilder body = new StringBuilder("{");
        for (Map.Entry<String, String> field : fields.entrySet()) {
            if (body.length() > 1) body.append(',');
            body.append(json(field.getKey())).append(':').append(field.getValue());
        }
        return body.append('}').toString();
    }

    private static String json(String value) {
        StringBuilder out = new StringBuilder("\"");
        for (char c : value.toCharArray()) {
            switch (c) {
                case '"' -> out.append("\\\"");
                case '\\' -> out.append("\\\\");
                case '\n' -> out.append("\\n");
                case '\r' -> out.append("\\r");
                case '\t' -> out.append("\\t");
                default -> {
                    if (c < 0x20) out.append(String.format("\\u%04x", (int) c));
                    else out.append(c);
                }
            }
        }
        return out.append('"').toString();
    }
}
