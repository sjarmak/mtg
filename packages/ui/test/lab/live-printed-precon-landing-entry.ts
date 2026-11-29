/**
 * A printed format's decks on the Play landing, inside the real shell.
 *
 * `./live-printed-precon-entry.ts` mounts the route on its own, which is enough
 * for a question about the deck pane and blind to the two things that decided
 * whether an open deck could be read on a phone: the landing's furniture over
 * it (set name, source chips, opponent cells) and the shell's bottom tab row
 * under it. This mounts both, the way `../../src/dev/LabApp.ts` wires them, for
 * one sixty-card format (Innistrad, on Constructed) and one Commander format
 * (Starter Commander Decks 2022, on Commander).
 */
import { createElement as h, useState } from 'react';
import isdFormat from '../../../data/data/isd/isd-constructed-format-v1.json';
import isdCatalog from '../../../data/data/isd/isd-printed-catalog-v1.json';
import isdDisplay from '../../../data/data/isd/isd-display-metadata-v1.json';
import isdTokens from '../../../data/data/isd/isd-token-printings-v1.json';
import scdFormat from '../../../data/data/scd/scd-constructed-format-v1.json';
import scdCatalog from '../../../data/data/scd/scd-printed-catalog-v1.json';
import scdDisplay from '../../../data/data/scd/scd-display-metadata-v1.json';
import scdTokens from '../../../data/data/scd/scd-token-printings-v1.json';
import { App } from '../../src/app/App';
import type { UiRouter } from '../../src/app/router';
import { loadPrintedConstructedFormat } from '../../src/lab/printed-constructed-format';
import { mount } from '../../src/mount';
import type { Opponent } from '../../src/routes/play/availability';
import { PlayLanding } from '../../src/routes/play/PlayLanding';
import type { PlaySource } from '../../src/routes/play/sources';
import { PrintedPreconRoute } from '../../src/routes/printed/PrintedPreconRoute';
import { LAN_PRECON_LABEL } from '../../src/routes/printed/lan-precon';

type Loaded = Awaited<ReturnType<typeof loadPrintedConstructedFormat>>;

const availability = {
  browse: 'available',
  draft: 'unavailable',
  sealed: 'unavailable',
  play: { status: 'supported', reason: 'Verified admission is installed.' },
} as const;

// A sixty-card deck rides on a limited row as its second format, the way the
// lab's index stages Innistrad; a Commander format is a constructed row of its
// own. Only the constructed documents are read.
function row(id: string, name: string, variant: 'commander' | null) {
  return {
    id,
    name,
    ...(variant === null
      ? {
          formatUrl: `${id}/limited.json`,
          constructedFormatUrl: `${id}/format.json`,
          constructedAdmissionUrl: `${id}/admission.json`,
        }
      : { kind: 'constructed', variant, formatUrl: `${id}/format.json` }),
    displayMetadataUrl: `${id}/display.json`,
    tokenPrintingsUrl: `${id}/tokens.json`,
    catalogs: [{ code: id.toUpperCase(), name, url: `${id}/catalog.json` }],
    availability,
  };
}

const ROWS = [row('isd', 'Innistrad', null), row('scd', 'Starter Commander Decks 2022', 'commander')];

const documents: Readonly<Record<string, unknown>> = {
  'isd/format.json': isdFormat,
  'isd/catalog.json': isdCatalog,
  'isd/display.json': isdDisplay,
  'isd/tokens.json': isdTokens,
  'scd/format.json': scdFormat,
  'scd/catalog.json': scdCatalog,
  'scd/display.json': scdDisplay,
  'scd/tokens.json': scdTokens,
};

const SOURCES: readonly PlaySource[] = ROWS.map((entry) => ({
  kind: 'printed',
  stem: `printed:${entry.id}`,
  name: entry.name,
}));

const noTable = () => Promise.resolve('No table server in this page.');

function Landing(props: { readonly router: UiRouter; readonly loaded: ReadonlyMap<string, Loaded> }) {
  const [playing, setPlaying] = useState(false);
  const [opponent, setOpponent] = useState<Opponent>('bot');
  const commander = props.router.route.sub === 'commander';
  const id = commander ? 'scd' : 'isd';
  const loaded = props.loaded.get(id)!;
  const entry = ROWS.find((candidate) => candidate.id === id)!;
  return h(PlayLanding, {
    setName: entry.name,
    setLabel: 'Magic set',
    setKind: 'printed',
    format: commander ? 'commander' : 'constructed',
    sources: SOURCES,
    selected: `printed:${id}`,
    onSource: () => undefined,
    opponent,
    onOpponent: setOpponent,
    facts: { printed: availability, lan: { status: 'ready' } },
    playing,
    cells: !commander,
    bot: h(PrintedPreconRoute, {
      loaded,
      title: entry.name,
      sourceCode: undefined,
      page: commander ? 'commander' : 'constructed',
      route: props.router.route,
      onSetParams: props.router.setParams,
      onPlayingChange: setPlaying,
      // The lab's Commander page draws the network press beside Play, so the
      // band measured here is the band the lab draws.
      ...(commander ? { lanPlay: { label: LAN_PRECON_LABEL, refusal: null, onPress: noTable } } : {}),
    }),
    lan: null,
  });
}

void Promise.all(
  ROWS.map((entry) =>
    loadPrintedConstructedFormat(entry, (url) => Promise.resolve(documents[url])).then(
      (loaded) => [entry.id, loaded] as const,
    ),
  ),
).then(
  (pairs) => {
    const loaded = new Map(pairs);
    const empty = () => null;
    mount(
      'root',
      h(App, {
        withStyles: false,
        withFeedback: false,
        views: {
          play: (router: UiRouter) => h(Landing, { router, loaded }),
          customize: empty,
          cards: empty,
          analysis: empty,
        },
      }),
    );
  },
  (cause: unknown) => mount('root', h('p', { role: 'alert' }, String(cause))),
);
