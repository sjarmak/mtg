/**
 * The kernel draft route, mounted live with its link held in state the way the
 * app's router holds it, so a rig can pick into the sideboard, move picks, and
 * finish the draft into the builder (issue 343).
 *
 * The route rather than `DraftPackSurface`, because the split is only worth
 * anything if the builder the route opens afterwards reads it.
 */
import { createElement as h, useState } from 'react';
import type { ReactElement } from 'react';
import { parseCard } from '@mtg/dsl';
import { DRAFTMANCER_SIMPLE_BOT_POLICY } from '@mtg/draft-export';
import setJson from '../../../setgen/fixtures/sets/tideglass-reach.set.json';
import { mount } from '../../src/mount';
import { DraftRoute } from '../../src/routes/DraftRoute';

const cards = (setJson as { readonly cards: readonly unknown[] }).cards.map((card) => parseCard(card));

function Host(): ReactElement {
  const [params, setParams] = useState<Readonly<Record<string, string>>>({
    seed: 'ui/pick-split-rig',
    picks: '',
    bot: DRAFTMANCER_SIMPLE_BOT_POLICY,
  });
  // The link as the route last wrote it, for the rig to read the record off.
  (globalThis as { __draftParams?: unknown }).__draftParams = params;
  return h(DraftRoute, {
    set: { status: 'ready', cards },
    params,
    onSetParams: (next) => setParams((current) => ({ ...current, ...next })),
  });
}

mount('root', h('div', { className: 'mtg-shell' }, h('main', { className: 'mtg-shell__main' }, h(Host))));
