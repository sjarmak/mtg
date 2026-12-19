/** Source-only observed entry that can prepare custom sets for Forge. */
import { rulesOf } from '@mtg/engine';
import type { ObservedBackend, SessionSpec } from '@mtg/engine';
import type { Card } from '@mtg/dsl';
import type { ForgeSetExport } from '../transpile';
import { isStockCard, transpileSet } from '../transpile';
import { forgeObservedBackend as createBackend } from './stock-backend';
import type { ForgeObservedBackendOptions as StockOptions, PreparedContent } from './stock-backend';

export {
  AUDITED_FORGE_CARD_NAMES,
  forgeObservedAdmittedBackend,
  forgeObservedDiagnosticBackend,
} from './stock-backend';
export type { ForgeGeneratedObjectPolicy } from './stock-backend';

export type ForgeCustomSetResolver = (
  setCode: string,
) => readonly Card[] | null | Promise<readonly Card[] | null>;

export interface ForgeObservedBackendOptions extends StockOptions {
  /** Resolves a backend-neutral custom-set reference without putting DSL values in @mtg/engine. */
  readonly resolveCustomSet?: ForgeCustomSetResolver;
  /** Complete printed-card name inventory for the pinned Forge installation. */
  readonly printedCardNames?: ReadonlySet<string>;
}

export function forgeObservedBackend(options: ForgeObservedBackendOptions): ObservedBackend {
  const preparations = new Map<string, Promise<PreparedContent>>();
  return createBackend(options, (table) => {
    const key = sessionPreparationKey(table);
    const existing = preparations.get(key);
    if (existing !== undefined) return existing;
    const prepared = prepareMixedContent(table, options.resolveCustomSet, options.printedCardNames);
    preparations.set(key, prepared);
    return prepared;
  });
}

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function sessionPreparationKey(table: SessionSpec): string {
  const content =
    table.content.kind === 'dsl-set'
      ? { kind: table.content.kind, setCode: table.content.setCode }
      : table.content.kind === 'printed'
        ? { kind: table.content.kind, format: table.content.format }
        : {
            kind: table.content.kind,
            format: table.content.format,
            customSetCodes: [...table.content.customSetCodes],
          };
  return JSON.stringify({
    content,
    seats: table.seats.map((seat) => ({
      name: seat.name,
      controller: seat.controller,
      deck: {
        name: seat.deck.name,
        cards: seat.deck.cards.map((slot) => ({
          name: slot.name,
          count: slot.count,
          ...(slot.origin === undefined ? {} : { origin: slot.origin }),
        })),
        sideboard: (seat.deck.sideboard ?? []).map((slot) => ({
          name: slot.name,
          count: slot.count,
          ...(slot.origin === undefined ? {} : { origin: slot.origin }),
        })),
        commanders: (seat.deck.commanders ?? []).map((slot) => ({
          name: slot.name,
          count: slot.count,
          ...(slot.origin === undefined ? {} : { origin: slot.origin }),
        })),
      },
    })),
    rules: rulesOf(table),
    seed: table.seed,
    maximumTurns: table.maximumTurns,
  });
}

function customDecisionRefusal(setCode: string, card: Card): string | null {
  if (isStockCard(card)) return null;
  const subject = `custom set ${JSON.stringify(setCode)} card ${JSON.stringify(card.name)} (${card.id})`;
  let path: string;
  if (card.kind !== 'instant' && card.kind !== 'sorcery') path = 'kind';
  else if (card.alternativeCost !== undefined) path = 'alternativeCost';
  else if (card.castingRestriction !== undefined) path = 'castingRestriction';
  else if (card.additionalCost !== undefined) path = 'additionalCost';
  else if (card.targetCostIncrease !== undefined) path = 'targetCostIncrease';
  else if (card.selfCostReduction !== undefined) path = 'selfCostReduction';
  else if (card.conditionalFlash !== undefined) path = 'conditionalFlash';
  else if (card.overload !== undefined) path = 'overload';
  else if (card.modes !== undefined) path = 'modes';
  else if (card.may !== undefined) path = 'may';
  else if (card.unless !== undefined) path = 'unless';
  else if (card.effects.length !== 1) path = 'effects';
  else {
    const effect = card.effects[0]!;
    if ('target' in effect && effect.target !== undefined && effect.target.kind !== 'noTarget') {
      path = 'effects[0].target.kind';
    } else if (effect.kind !== 'loseLife') path = 'effects[0].kind';
    else if (effect.players !== 'eachOpponent') path = 'effects[0].players';
    else if (typeof effect.amount !== 'number') path = 'effects[0].amount';
    else return null;
  }
  return `${subject} rejected bridge decision surface at ${path}: only the audited target-free fixed opponent life-loss spell family is supported`;
}

async function prepareMixedContent(
  table: SessionSpec,
  resolver: ForgeCustomSetResolver | undefined,
  printedCardNames: ReadonlySet<string> | undefined,
): Promise<PreparedContent> {
  if (table.content.kind !== 'mixed') {
    return { exports: [], customCardNames: new Set(), reasons: [], customNamesKnown: true };
  }
  if (table.content.customSetCodes.length === 0) {
    return {
      exports: [],
      customCardNames: new Set(),
      reasons: ['mixed content requires at least one custom set reference'],
      customNamesKnown: true,
    };
  }
  if (resolver === undefined) {
    return {
      exports: [],
      customCardNames: new Set(),
      reasons: ['mixed content requires an injected custom-set resolver'],
      customNamesKnown: false,
    };
  }
  if (printedCardNames === undefined) {
    return {
      exports: [],
      customCardNames: new Set(),
      reasons: ['mixed content requires an authoritative printed-card name inventory'],
      customNamesKnown: false,
    };
  }

  const exports: ForgeSetExport[] = [];
  const customCardNames = new Set<string>();
  const reasons: string[] = [];
  const seenCodes = new Set<string>();
  const resolvedCodes = new Set<string>();
  const customNameOwner = new Map<string, string>();
  const cardsBySet = new Map<string, Map<string, Card[]>>();
  let customNamesKnown = true;
  for (const setCode of table.content.customSetCodes) {
    if (seenCodes.has(setCode)) {
      reasons.push(`custom set ${JSON.stringify(setCode)} is referenced more than once`);
      continue;
    }
    seenCodes.add(setCode);
    let cards: readonly Card[] | null;
    try {
      cards = await resolver(setCode);
    } catch (cause) {
      reasons.push(`custom set ${JSON.stringify(setCode)} resolver failed: ${messageOf(cause)}`);
      customNamesKnown = false;
      continue;
    }
    if (cards === null) {
      reasons.push(`custom set ${JSON.stringify(setCode)} could not be resolved`);
      customNamesKnown = false;
      continue;
    }
    if (cards.length === 0) {
      reasons.push(`custom set ${JSON.stringify(setCode)} resolved with no cards`);
      continue;
    }
    resolvedCodes.add(setCode);
    const byId = new Map<string, Card[]>();
    for (const card of cards) {
      const sameId = byId.get(card.id) ?? [];
      sameId.push(card);
      byId.set(card.id, sameId);
      customCardNames.add(card.name);
      if (printedCardNames.has(card.name) && !isStockCard(card)) {
        reasons.push(
          `custom card ${JSON.stringify(card.name)} (${card.id}) collides with a printed card of the same name`,
        );
      }
      const owner = customNameOwner.get(card.name);
      if (owner !== undefined && owner !== setCode) {
        const owners = [owner, setCode].sort((left, right) => left.localeCompare(right));
        reasons.push(
          `custom card ${JSON.stringify(card.name)} is ambiguous between custom sets ${JSON.stringify(owners[0])} and ${JSON.stringify(owners[1])}`,
        );
      } else {
        customNameOwner.set(card.name, setCode);
      }
    }
    cardsBySet.set(setCode, byId);

    const transpiled = transpileSet(cards, { name: setCode, date: '1970-01-01' });
    if (!transpiled.ok) {
      for (const rejection of transpiled.rejections) {
        const card = cards.find((candidate) => candidate.id === rejection.cardId);
        const subject =
          rejection.cardId.length === 0
            ? `custom set ${JSON.stringify(setCode)}`
            : `custom set ${JSON.stringify(setCode)} card ${JSON.stringify(card?.name ?? rejection.cardId)} (${rejection.cardId})`;
        reasons.push(
          `${subject} rejected ${rejection.code} at ${rejection.path || '<set>'}: ${rejection.message}`,
        );
      }
    }
    if (transpiled.ok && transpiled.value.setCode !== setCode) {
      reasons.push(
        `custom set ${JSON.stringify(setCode)} resolved cards for set ${JSON.stringify(transpiled.value.setCode)}`,
      );
    }
    if (transpiled.ok) {
      for (const card of cards) {
        const refusal = customDecisionRefusal(setCode, card);
        if (refusal !== null) reasons.push(refusal);
      }
    }
    if (transpiled.ok && transpiled.value.setCode === setCode) exports.push(transpiled.value);
  }
  for (const slot of table.seats.flatMap(({ deck }) => [
    ...deck.cards,
    ...(deck.sideboard ?? []),
    ...(deck.commanders ?? []),
  ])) {
    if (slot.origin === undefined) {
      reasons.push(`mixed deck slot ${JSON.stringify(slot.name)} has no explicit printed or custom origin`);
      continue;
    }
    if (slot.origin.kind === 'printed') {
      if (!printedCardNames.has(slot.name)) {
        reasons.push(
          `printed deck slot ${JSON.stringify(slot.name)} is absent from the installed Forge card inventory`,
        );
      }
      continue;
    }
    if (!seenCodes.has(slot.origin.setCode)) {
      reasons.push(
        `custom deck slot ${JSON.stringify(slot.name)} names undeclared set ${JSON.stringify(slot.origin.setCode)}`,
      );
      continue;
    }
    if (!resolvedCodes.has(slot.origin.setCode)) continue;
    const matching = cardsBySet.get(slot.origin.setCode)?.get(slot.origin.cardId) ?? [];
    if (matching.length === 0) {
      reasons.push(
        `custom deck slot ${JSON.stringify(slot.name)} names unknown card id ${JSON.stringify(slot.origin.cardId)} in set ${JSON.stringify(slot.origin.setCode)}`,
      );
      continue;
    }
    if (matching.length > 1) {
      reasons.push(
        `custom deck slot ${JSON.stringify(slot.name)} names duplicate card id ${JSON.stringify(slot.origin.cardId)} in set ${JSON.stringify(slot.origin.setCode)}`,
      );
      continue;
    }
    if (matching[0]!.name !== slot.name) {
      reasons.push(
        `custom deck slot ${JSON.stringify(slot.name)} resolves card id ${JSON.stringify(slot.origin.cardId)} as ${JSON.stringify(matching[0]!.name)}`,
      );
    }
  }
  const scriptOwners = new Map<string, { readonly cardName: string; readonly setCode: string }>();
  for (const exported of exports) {
    for (const script of exported.scripts) {
      if (script.stock) continue;
      const owner = scriptOwners.get(script.fileName);
      if (owner !== undefined && owner.cardName !== script.cardName) {
        reasons.push(
          `Forge custom script ${JSON.stringify(script.fileName)} collides between ${JSON.stringify(owner.cardName)} in ${JSON.stringify(owner.setCode)} and ${JSON.stringify(script.cardName)} in ${JSON.stringify(exported.setCode)}`,
        );
      } else {
        scriptOwners.set(script.fileName, { cardName: script.cardName, setCode: exported.setCode });
      }
    }
  }
  return {
    exports: reasons.length === 0 ? exports : [],
    customCardNames,
    reasons,
    customNamesKnown,
  };
}
