import { createElement, useState } from 'react';
import type { Card } from '@mtg/dsl';
import { greedyBot } from '@mtg/sim/bot';
import { strongBot } from '@mtg/sim/strong';
import type { UiRouter } from '../../app/router';
import { colorToIdentity } from '../../card/identity';
import { registryPip } from '../../card/ManaPips';
import { DEFAULT_SYMBOL_SET } from '../../card/symbols';
import type { ArtResolver } from '../../lab/art-manifest';
import { seatedCommander, type CommanderTable } from '../../lab/commander-table';
import { LiveGame } from './LiveGame';
import { useOpponent } from './opponent';
import { playBlurb, playButton, playSection } from './PlayLanding';
import { newSeed } from './seed';

function deckTitle(card: Card): string {
  const comma = card.name.indexOf(',');
  return comma > 0 ? card.name.slice(0, comma).trim() : card.name;
}

function commanderOptionLabel(card: Card, title: string): string {
  const prefix = `${title},`;
  if (card.name.startsWith(prefix)) return card.name.slice(prefix.length).trim();
  return card.name;
}

function commanderKindLabel(card: Card): string {
  return card.kind.charAt(0).toUpperCase() + card.kind.slice(1);
}

export function LocalCommander({
  table,
  router,
  artFor,
}: {
  readonly table: CommanderTable;
  readonly router: UiRouter;
  readonly artFor: ArtResolver;
}) {
  const botPreference = useOpponent();
  const [chosenByDeck, setChosenByDeck] = useState<Readonly<Record<string, string>>>({});
  const { commander, seed } = router.route.params;
  const deck = table.decks.find((entry) =>
    [entry.commander, ...entry.alternativeCommanders].some((card) => card.id === commander),
  );
  if (deck !== undefined && seed !== undefined) {
    const you = seatedCommander(deck, commander ?? null);
    const other = deck === table.decks[0] ? table.decks[1] : table.decks[0];
    const opponent = seatedCommander(other, null);
    const policy = botPreference.kind;
    const agent =
      policy === 'strong'
        ? strongBot(opponent.name, {
            ownDeck: [...opponent.cards, opponent.commander],
            opponentPool: [...you.cards, you.commander],
          })
        : greedyBot(opponent.name);
    return createElement(LiveGame, {
      key: `${you.commander.id}/${seed}`,
      report: null,
      artFor,
      gameUtilities: playButton('Back to commander decks', null, () =>
        router.setParams({ commander: '', seed: '' }),
      ),
      config: {
        setup: { seed, decks: [you, opponent] },
        seats: [
          { kind: 'human', name: 'You' },
          { kind: 'bot', agent },
        ],
        names: ['You', opponent.name],
        viewer: 0,
        botPolicy: policy,
        ...(policy === 'strong' ? { botThinks: true } : {}),
      },
    });
  }
  return playSection(
    { label: 'Commander', titled: true, boxed: true },
    playBlurb('Offline vs. bot · Pick a deck and commander'),
    createElement(
      'div',
      { className: 'mtg-cmd-decks' },
      ...table.decks.map((entry) => {
        const leaders = [entry.commander, ...entry.alternativeCommanders];
        const selectedId = chosenByDeck[entry.id] ?? entry.commander.id;
        const active = leaders.find((card) => card.id === selectedId) ?? entry.commander;
        const title = deckTitle(entry.commander);
        const colors = active.colors.length > 0 ? active.colors : entry.commander.colors;
        return createElement(
          'div',
          { key: entry.id, className: 'mtg-cmd-deck' },
          createElement(
            'div',
            { className: 'mtg-cmd-deck__head' },
            createElement('h3', { className: 'mtg-cmd-deck__title' }, title),
            createElement(
              'span',
              { className: 'mtg-cmd-deck__colors', 'aria-hidden': true },
              ...colors.map((color) =>
                registryPip(color, color, colorToIdentity(color), DEFAULT_SYMBOL_SET, color),
              ),
            ),
          ),
          leaders.length > 1
            ? createElement(
                'div',
                { className: 'mtg-cmd-deck__picks', role: 'group', 'aria-label': `${title} commander` },
                ...leaders.map((card) =>
                  createElement(
                    'button',
                    {
                      key: card.id,
                      type: 'button',
                      className: 'mtg-btn mtg-cmd-deck__pick',
                      'aria-pressed': card.id === active.id,
                      'aria-label': card.name,
                      onClick: () =>
                        setChosenByDeck((prev) => ({
                          ...prev,
                          [entry.id]: card.id,
                        })),
                    },
                    createElement('span', null, commanderOptionLabel(card, title)),
                    createElement('span', { className: 'mtg-cmd-deck__kind' }, commanderKindLabel(card)),
                  ),
                ),
              )
            : null,
          createElement(
            'button',
            {
              type: 'button',
              className: 'mtg-btn',
              'data-variant': 'primary',
              'aria-label': `Play ${active.name}`,
              onClick: () =>
                router.setParams({
                  source: 'local-commander',
                  commander: active.id,
                  seed: newSeed('commander'),
                }),
            },
            `Play ${title}`,
          ),
        );
      }),
    ),
  );
}
