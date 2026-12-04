/** #387: exercise the compiled split-mana callback with the installed card scripts. */
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { expect, it } from 'vitest';
import { compileInstalledForgeBridge, findForgeInstall } from '@mtg/forge-export';

const forgeIt = process.env['MTG_REQUIRE_FORGE_BRIDGE'] === '1' ? it : it.skip;

forgeIt(
  "splits Flamebraider mana without giving it Smokebraider's battlefield-only spending restriction",
  () => {
    const install = findForgeInstall();
    const compiled = compileInstalledForgeBridge();
    if (install === null || compiled === null) throw new Error('Required installed Forge is absent');
    try {
      const source = join(compiled.classDirectory, 'FlamebraiderProbe.java');
      writeFileSync(
        source,
        `
import forge.card.ColorSet;
import forge.card.MagicColor;
import forge.game.Game;
import forge.game.GameRules;
import forge.game.GameType;
import forge.game.card.Card;
import forge.game.player.Player;
import forge.game.spellability.SpellAbility;
import forge.game.zone.ZoneType;
import forge.model.FModel;
import java.lang.reflect.Field;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

public class FlamebraiderProbe {
  private static final java.io.PrintStream diagnostics = System.err;
  private static Field field(Class<?> owner, String name) throws Exception {
    Field field = owner.getDeclaredField(name);
    field.setAccessible(true);
    return field;
  }
  private static Card card(String name, Player player, ZoneType zone) {
    Card card = Card.fromPaperCard(FModel.getMagicDb().getCommonCards().getCard(name), player);
    card.setZone(player.getZone(zone));
    return card;
  }
  public static void main(String[] args) {
    try {
      run();
      System.exit(0);
    } catch (Throwable failure) {
      failure.printStackTrace(diagnostics);
      System.exit(1);
    }
  }
  private static void run() throws Exception {
    var initialize = Class.forName("ForgeBridge").getDeclaredMethod("initializeForge");
    initialize.setAccessible(true);
    initialize.invoke(null);
    Game game = new forge.game.Match(new GameRules(GameType.Commander), List.of(), "Flamebraider probe").createGame();
    Player player = new Player("Payer", game, 0);
    Class<?> sessionType = Class.forName("ForgeBridge$BridgeSession");
    var sessionConstructor = sessionType.getDeclaredConstructor(Integer.class);
    sessionConstructor.setAccessible(true);
    Object session = sessionConstructor.newInstance((Object) null);
    field(sessionType, "game").set(session, game);
    field(sessionType, "seats").set(session, List.of(player));
    Class<?> controllerType = Class.forName("ForgeBridge$BridgeController");
    var constructor = controllerType.getDeclaredConstructor(Game.class, Player.class, forge.LobbyPlayer.class, sessionType);
    constructor.setAccessible(true);
    var lobby = new forge.ai.LobbyPlayerAi("Payer", java.util.Set.of());
    var controller = (forge.game.player.PlayerController) constructor.newInstance(game, player, lobby, session);
    player.setFirstController(controller);
    var split = controllerType.getDeclaredMethod("specifyManaCombo", SpellAbility.class, ColorSet.class, int.class, boolean.class);
    split.setAccessible(true);
    Object monitor = field(sessionType, "monitor").get(session);
    Field pending = field(sessionType, "pending");
    Field selected = field(sessionType, "selected");

    for (String name : List.of("Flamebraider", "Smokebraider")) {
      SpellAbility mana = card(name, player, ZoneType.Battlefield).getManaAbilities().get(0);
      mana.setActivatingPlayer(player);
      if (mana.getRestrictions().getZone() != ZoneType.Battlefield)
        throw new AssertionError("mana ability itself must remain battlefield-only");
      Card elemental = card("Lava Serpent", player, ZoneType.Hand);
      SpellAbility cycling = elemental.getAllPossibleAbilities(player, false).stream()
          .filter(SpellAbility::isActivatedAbility).findFirst().orElseThrow();
      cycling.setActivatingPlayer(player);
      System.out.println("restriction:" + name + ":hand=" + mana.getManaPart().meetsManaRestrictions(cycling));
      elemental.setZone(player.getZone(ZoneType.Battlefield));
      System.out.println("restriction:" + name + ":battlefield=" + mana.getManaPart().meetsManaRestrictions(cycling));
      elemental.setZone(player.getZone(ZoneType.Command));
      System.out.println("restriction:" + name + ":command=" + mana.getManaPart().meetsManaRestrictions(cycling));

      var executor = Executors.newSingleThreadExecutor();
      try {
        var result = executor.submit(() -> split.invoke(controller, mana, ColorSet.WUBRG, 2, false));
        Object previous = null;
        for (String color : List.of("W", "G")) {
          long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
          synchronized (monitor) {
            while ((pending.get(session) == null || pending.get(session) == previous) && !result.isDone()) {
              if (System.nanoTime() > deadline) throw new AssertionError("split did not ask for a color");
              monitor.wait(50);
            }
            if (result.isDone()) result.get();
            previous = pending.get(session);
            selected.set(session, "color-choice-" + color);
            monitor.notifyAll();
          }
        }
        Object actual = result.get(5, TimeUnit.SECONDS);
        if (!Map.of(MagicColor.WHITE, 1, MagicColor.GREEN, 1).equals(actual))
          throw new AssertionError("wrong mana split: " + actual);
        System.out.println("split:" + name + "=W G");
      } finally {
        executor.shutdownNow();
      }
    }
  }
}
`,
      );
      const result = spawnSync(
        'xvfb-run',
        ['-a', 'java', '-Xmx1024m', '-cp', `${compiled.classDirectory}${delimiter}${install.jar}`, source],
        {
          cwd: install.home,
          encoding: 'utf8',
          timeout: 120_000,
        },
      );
      expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
      const output = result.stdout;
      expect(output.split('\n').filter((line) => /^(restriction|split):/u.test(line))).toEqual([
        'restriction:Flamebraider:hand=true',
        'restriction:Flamebraider:battlefield=true',
        'restriction:Flamebraider:command=true',
        'split:Flamebraider=W G',
        'restriction:Smokebraider:hand=false',
        'restriction:Smokebraider:battlefield=true',
        'restriction:Smokebraider:command=false',
        'split:Smokebraider=W G',
      ]);
    } finally {
      compiled.dispose();
    }
  },
  180_000,
);
