/** Compile the bridge and check the boundary between unsafe lookahead and real failures. */
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { expect, it } from 'vitest';
import { compileInstalledForgeBridge, findForgeInstall } from '@mtg/forge-export';

const forgeIt = process.env['MTG_REQUIRE_FORGE_BRIDGE'] === '1' ? it : it.skip;

forgeIt(
  'recognizes only the pinned land-play, simulated-combat and token-copy failures',
  () => {
    const install = findForgeInstall();
    const compiled = compileInstalledForgeBridge();
    if (install === null || compiled === null) throw new Error('Required installed Forge is absent');
    try {
      const source = join(compiled.classDirectory, 'LkiLandSimulationProbe.java');
      writeFileSync(
        source,
        `
import java.lang.reflect.Method;
public class LkiLandSimulationProbe {
  private static final String MESSAGE =
      "Cannot invoke \\"forge.game.card.CardState.getName()\\" because \\"source\\" is null";

  private static StackTraceElement frame(String owner, String name) {
    return new StackTraceElement(owner, name, owner.substring(owner.lastIndexOf('.') + 1) + ".java", 1);
  }

  private static NullPointerException failure(boolean combat, boolean includeLandFilter) {
    NullPointerException error = new NullPointerException(MESSAGE);
    var frames = new java.util.ArrayList<StackTraceElement>();
    frames.add(frame("forge.game.card.CardState", "copyFrom"));
    frames.add(frame("forge.game.card.CardCopyService", "getLKICopy"));
    if (combat) {
      frames.add(frame("forge.game.combat.CombatUtil", "checkDeclaredAttacker"));
      frames.add(frame("forge.ai.simulation.GameStateEvaluator", "simulateUpcomingCombatThisTurn"));
    } else {
      frames.add(frame("forge.game.player.Player", "playLand"));
    }
    frames.add(frame("forge.ai.simulation.OnePlaySafetyChecker", "isAcceptable"));
    if (includeLandFilter) frames.add(frame("forge.ai.AiController", "filterLandsToPlay"));
    error.setStackTrace(frames.toArray(StackTraceElement[]::new));
    return error;
  }

  private static RuntimeException tokenFailure(boolean keyword) {
    RuntimeException error = keyword
        ? new RuntimeException("Error in Keyword ETBReplacement:Other:Counter for card Test Wizard",
            new RuntimeException("AbilityFactory : getAbility -- no API in Test Wizard: "))
        : new NullPointerException("Cannot invoke \\"forge.item.IPaperCard.getRules()\\" because \\"paperCard\\" is null");
    var frames = new java.util.ArrayList<StackTraceElement>();
    if (keyword) {
      frames.add(frame("forge.game.keyword.KeywordInstance", "createTraits"));
      frames.add(frame("forge.game.card.token.TokenInfo", "makeOneToken"));
      frames.add(frame("forge.ai.simulation.GameCopier", "createCardCopy"));
    } else {
      frames.add(frame("forge.game.card.CardFactory", "readCard"));
      frames.add(frame("forge.game.ability.effects.CopyPermanentEffect", "getProtoType"));
      frames.add(frame("forge.ai.simulation.GameSimulator", "resolveStack"));
    }
    frames.add(frame("forge.ai.simulation.OnePlaySafetyChecker", "isAcceptable"));
    frames.add(frame("forge.ai.AiController", "filterLandsToPlay"));
    error.setStackTrace(frames.toArray(StackTraceElement[]::new));
    return error;
  }

  public static void main(String[] args) throws Exception {
    Method classifier = Class.forName("ForgeBridge").getDeclaredMethod(
        "isUnsafeLandSimulationFailure", RuntimeException.class);
    classifier.setAccessible(true);
    System.out.println("land=" + classifier.invoke(null, failure(false, true)));
    System.out.println("combat=" + classifier.invoke(null, failure(true, true)));
    System.out.println("unrelated=" + classifier.invoke(null, failure(false, false)));
    for (boolean keyword : new boolean[] {true, false}) {
      RuntimeException error = tokenFailure(keyword);
      System.out.println("token=" + classifier.invoke(null, error));
      StackTraceElement[] frames = error.getStackTrace();
      // Every required frame matters: a real resolution, or a different simulator failure, stays fatal.
      for (int missing = 0; missing < frames.length; missing++) {
        var reduced = new java.util.ArrayList<>(java.util.List.of(frames));
        reduced.remove(missing);
        error.setStackTrace(reduced.toArray(StackTraceElement[]::new));
        if ((boolean) classifier.invoke(null, error)) throw new AssertionError("missing frame " + frames[missing]);
      }
      RuntimeException unrelated = new RuntimeException("different failure", error.getCause());
      unrelated.setStackTrace(frames);
      if ((boolean) classifier.invoke(null, unrelated)) throw new AssertionError("unrelated message");
    }
    RuntimeException missingSVarCause = new RuntimeException(tokenFailure(true).getMessage(),
        new RuntimeException("different keyword failure"));
    missingSVarCause.setStackTrace(tokenFailure(true).getStackTrace());
    if ((boolean) classifier.invoke(null, missingSVarCause)) throw new AssertionError("unrelated cause");
  }
}
`,
      );
      const output = execFileSync(
        'java',
        ['-cp', `${compiled.classDirectory}${delimiter}${install.jar}`, source],
        { cwd: install.home, encoding: 'utf8', timeout: 120_000 },
      );
      expect(output.trim().split('\n')).toEqual([
        'land=true',
        'combat=true',
        'unrelated=false',
        'token=true',
        'token=true',
      ]);
    } finally {
      compiled.dispose();
    }
  },
  180_000,
);
