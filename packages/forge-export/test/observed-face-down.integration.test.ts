/**
 * Installed-Forge regressions for face-down cards (issue 354, after #349).
 *
 * A face-down spell or permanent is a 2/2 with no name to the table (CR 708.2),
 * and its controller may look at it at any time (CR 708.5). The bridge writes
 * the card it is as `faceDownCard` for a local controller, and the seat
 * projection keeps it only in the controller's view. These games prove that on
 * real Forge, for a morph cast face down and a card manifested by Whisperwood
 * Elemental: the controller reads both, the other seat's whole payload (view,
 * events, decision) and the recorded transcript name neither, and once the
 * morph is turned face up, and the manifested card is put into a graveyard,
 * both seats see each card by name. A third game has the computer manifest,
 * where nothing may carry the card at all, because nobody at the table
 * controls it.
 */
import { expect, it } from 'vitest';
import type { ObjectView, ObservedSession, SeatId, SessionSpec } from '@mtg/engine';
import { seatViewOf } from '@mtg/engine';
import { snapshotForgeScenarioBackend } from './support/snapshot-backend';

const forgeIt = process.env['MTG_REQUIRE_FORGE_BRIDGE'] === '1' ? it : it.skip;

const MORPH = 'Den Protector';
const MANIFESTED = 'Stratus Dancer';
const HIDDEN = [MORPH, MANIFESTED] as const;
const deck = { name: 'face-down-regression', cards: [{ name: 'Forest', count: 40 }] };

function table(seed: string, opponent: 'local' | 'engine'): SessionSpec {
  return {
    content: { kind: 'printed', format: 'legacy-cube-2021-08' },
    seats: [
      { name: 'Local', controller: 'local', deck },
      { name: 'Opponent', controller: opponent, deck },
    ],
    seed,
    maximumTurns: 3,
  };
}

function faceDown(objects: readonly ObjectView[]): readonly ObjectView[] {
  return objects.filter((object) => object.name === '');
}

function battlefield(session: ObservedSession, viewer: SeatId, owner: SeatId): readonly ObjectView[] {
  const view = session.seats === null ? session.view : session.seats.view(viewer);
  return seatViewOf(view, owner).battlefield;
}

/** Everything `seat` is sent, which is what the hidden-information audit searches. */
function payload(session: ObservedSession, seat: SeatId): string {
  if (session.seats === null) throw new Error('Forge declared a per-seat projection');
  return JSON.stringify({
    view: session.seats.view(seat),
    events: session.seats.events(seat),
    decision: session.seats.decision(seat),
  });
}

function expectHidden(text: string, names: readonly string[], where: string): void {
  for (const name of names) expect(text, `${where} names ${name}`).not.toContain(name);
  expect(text, `${where} carries a face-down card`).not.toContain('faceDownCard');
}

class Driver {
  readonly trace: string[] = [];
  constructor(public session: ObservedSession) {}

  async submit(move: string): Promise<void> {
    const decision = this.session.decision;
    this.trace.push(
      `${this.session.view.turn.step} seat=${decision?.seat} ${decision?.kind}: ${move} (${decision?.options.map((o) => o.text).join(' | ')})`,
    );
    const advanced = await this.session.submit(move);
    if (!advanced.ok) throw new Error(`${advanced.error.message}\n${this.trace.join('\n')}`);
    this.session = advanced.session;
  }

  option(pattern: RegExp): string | undefined {
    return this.session.decision?.options.find((option) => pattern.test(option.text))?.id;
  }

  /** The routine answer: keep, play first, pay automatically, declare nothing, pass. */
  async step(): Promise<void> {
    const move =
      this.option(/^(Play first|Keep this hand)$/u) ??
      this.session.play?.automatic?.move ??
      this.option(/^(Attack with no creatures|Declare no blockers|Block with no creatures)/u) ??
      this.session.play?.passPriority ??
      undefined;
    if (move === undefined || move === null) throw new Error(`No routine move\n${this.trace.join('\n')}`);
    await this.submit(move);
  }

  async until(reached: () => boolean, label: string, limit = 60): Promise<void> {
    for (let submitted = 0; submitted < limit; submitted += 1) {
      if (reached()) return;
      if (this.session.status !== 'awaiting') break;
      await this.step();
    }
    if (!reached()) throw new Error(`Forge did not reach ${label}\n${this.trace.join('\n')}`);
  }

  /** Pays every mana payment the last move opened, the way the play surface does. */
  async pay(): Promise<void> {
    while (this.session.decision?.kind === 'mana-payment') {
      const move = this.session.play?.automatic?.move;
      if (move === undefined) throw new Error(`No automatic payment\n${this.trace.join('\n')}`);
      await this.submit(move);
    }
  }
}

forgeIt(
  "shows a morph and a manifested card to their controller only, and to everyone once they're revealed",
  async () => {
    const backend = await snapshotForgeScenarioBackend(
      {
        schemaVersion: 1,
        active: 0,
        phase: 'MAIN1',
        seats: [
          {
            life: 20,
            hand: [MORPH],
            library: [MANIFESTED, ...Array<string>(19).fill('Forest')],
            battlefield: ['Whisperwood Elemental', 'Forest', 'Forest', 'Forest', 'Forest', 'Forest'],
            graveyard: [],
          },
          {
            life: 20,
            hand: ['Lightning Bolt'],
            library: Array<string>(20).fill('Mountain'),
            battlefield: ['Mountain'],
            graveyard: [],
          },
        ],
      },
      { timeoutMs: 180_000 },
    );
    if (backend === null) throw new Error('Required installed Forge is absent');
    const opened = await backend.open(table('face-down-local', 'local'));
    if (!opened.ok) throw new Error(opened.error.message);
    const game = new Driver(opened.session);
    try {
      // Cast the morph face down for {3} (CR 702.37c).
      const faceDownCast = game.option(/cast this card face down/u);
      if (faceDownCast === undefined) throw new Error(`No face-down cast\n${game.trace.join('\n')}`);
      // A transcript records a local hand as it was, so it is searched from the
      // cast on, once the morph is a face-down spell.
      const castFrame = (game.session.transcript.at(-1)?.seq ?? -1) + 1;
      await game.submit(faceDownCast);
      await game.pay();
      const seats = game.session.seats;
      if (seats === null) throw new Error('Forge declared a per-seat projection');
      const spell = seats.view(0).stack[0];
      expect(spell?.name).toBe('');
      expect(spell?.faceDownCard).toEqual({
        name: MORPH,
        typeLine: 'Creature - Human Warrior',
        manaCost: '{1}{G}',
      });
      expect(seats.view(1).stack[0]?.oid).toBe(spell?.oid);
      expect(seats.view(1).stack[0]?.faceDownCard).toBeUndefined();
      expectHidden(payload(game.session, 1), HIDDEN, 'the face-down spell, to the other seat');

      // Whisperwood manifests the top card at the end step (CR 701.34a).
      await game.until(
        () => faceDown(battlefield(game.session, 0, 0)).length === 2 && game.session.decision?.seat === 0,
        'the end-step manifest',
      );
      const own = faceDown(battlefield(game.session, 0, 0));
      expect(own.map((object) => object.faceDownCard?.name).sort()).toEqual([MORPH, MANIFESTED].sort());
      expect(own.every((object) => object.power === 2 && object.toughness === 2)).toBe(true);
      const theirs = faceDown(battlefield(game.session, 1, 0));
      expect(theirs.map((object) => object.oid)).toEqual(own.map((object) => object.oid));
      expect(theirs.every((object) => object.faceDownCard === undefined)).toBe(true);
      expectHidden(payload(game.session, 1), HIDDEN, 'both face-down permanents, to the other seat');
      expectHidden(
        JSON.stringify(game.session.transcript.filter((frame) => frame.seq >= castFrame)),
        HIDDEN,
        'the transcript since the cast',
      );
      const morphOid = own.find((object) => object.faceDownCard?.name === MORPH)?.oid;
      const manifestedOid = own.find((object) => object.faceDownCard?.name === MANIFESTED)?.oid;

      // Turning the morph face up is public (CR 702.37e, 708.8).
      const megamorph = game.option(/Megamorph/u);
      if (megamorph === undefined) throw new Error(`No megamorph\n${game.trace.join('\n')}`);
      await game.submit(megamorph);
      await game.pay();
      for (const viewer of [0, 1] as const) {
        const morph = battlefield(game.session, viewer, 0).find((object) => object.oid === morphOid);
        expect(morph?.name, `seat ${viewer} reads the turned morph`).toBe(MORPH);
        expect(morph?.faceDownCard).toBeUndefined();
      }
      expectHidden(payload(game.session, 1), [MANIFESTED], 'the still face-down manifest, to the other seat');

      // A face-down permanent put into a graveyard is revealed (CR 708.9).
      await game.until(() => game.option(/^Lightning Bolt/u) !== undefined, "the opponent's priority");
      const bolt = game.option(/^Lightning Bolt/u);
      if (bolt === undefined) throw new Error('unreachable');
      await game.submit(bolt);
      const target = game.session.decision?.options.find((option) =>
        option.targets.some((named) => named.oid === manifestedOid),
      );
      if (target === undefined) throw new Error(`No target on the manifest\n${game.trace.join('\n')}`);
      await game.submit(target.id);
      await game.pay();
      await game.until(
        () => game.session.view.seats[0].graveyard.some((object) => object.oid === manifestedOid),
        'the bolted manifest in the graveyard',
      );
      for (const viewer of [0, 1] as const) {
        const view = game.session.seats?.view(viewer);
        const dead = view?.seats[0].graveyard.find((object) => object.oid === manifestedOid);
        expect(dead?.name, `seat ${viewer} reads the dead manifest`).toBe(MANIFESTED);
        expect(dead?.faceDownCard).toBeUndefined();
      }
    } finally {
      await game.session.close();
    }
  },
  600_000,
);

forgeIt(
  "never sends a card the computer manifests to anyone, the controller's seat included",
  async () => {
    const backend = await snapshotForgeScenarioBackend(
      {
        schemaVersion: 1,
        active: 0,
        phase: 'MAIN1',
        seats: [
          {
            life: 20,
            hand: [],
            library: Array<string>(20).fill('Forest'),
            battlefield: ['Forest'],
            graveyard: [],
          },
          {
            life: 20,
            hand: [],
            // The computer draws the top card on its turn and manifests the next.
            library: ['Forest', MANIFESTED, ...Array<string>(18).fill('Forest')],
            battlefield: ['Whisperwood Elemental', 'Forest'],
            graveyard: [],
          },
        ],
      },
      { timeoutMs: 180_000 },
    );
    if (backend === null) throw new Error('Required installed Forge is absent');
    const opened = await backend.open(table('face-down-engine', 'engine'));
    if (!opened.ok) throw new Error(opened.error.message);
    const game = new Driver(opened.session);
    try {
      await game.until(
        () => faceDown(game.session.view.seats[1].battlefield).length === 1,
        "the computer's end-step manifest",
      );
      const manifested = faceDown(game.session.view.seats[1].battlefield)[0];
      expect(manifested?.controller).toBe(1);
      expect(manifested?.faceDownCard).toBeUndefined();
      expectHidden(
        JSON.stringify({
          view: game.session.view,
          events: game.session.events,
          decision: game.session.decision,
        }),
        [MANIFESTED],
        "the local seat's session",
      );
      expectHidden(payload(game.session, 0), [MANIFESTED], 'the local seat');
      expectHidden(JSON.stringify(game.session.transcript), [MANIFESTED], 'the transcript');
    } finally {
      await game.session.close();
    }
  },
  600_000,
);
