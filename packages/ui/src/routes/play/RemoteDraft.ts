import { createElement, Fragment, useState } from 'react';
import type { ReactElement } from 'react';
import type { Card as DslCard } from '@mtg/dsl';
import type { RoomView } from '@mtg/netplay';
import { DraftPackSurface, dslPresentation } from '../draft/DraftPack';
import { sendPick } from '../../net/room';
import { LanInvite } from './LanInvite';
import type { PositionArt } from './position';

export const DRAFT_WAITING_TITLE = 'Waiting for the other player';
export const DRAFT_PACK_LABEL = 'Your pack';

export interface RemoteDraftProps {
  readonly base: string;
  readonly token: string;
  readonly view: RoomView;
  readonly pool: readonly DslCard[];
  readonly pack: readonly DslCard[] | null;
  readonly onPending: (view: RoomView | null) => void;
  readonly problem?: string;
  readonly artFor?: PositionArt;
}

export function roomDraftSplitKey(view: RoomView): string {
  return `lan:${view.room}:${String(view.seat)}`;
}

export function draftProgressLabel(view: RoomView): string {
  const pack = view.pack;
  if (pack === null) return `${String(view.pool.length)} drafted`;
  const rounds = view.rounds > 0 ? ` of ${String(view.rounds)}` : '';
  return `Pack ${String(pack.round)}${rounds} · Pick ${String(pack.pickNumber)}`;
}

export function RemoteDraft(props: RemoteDraftProps): ReactElement {
  const { base, token, view, pack, pool, onPending } = props;
  const [sending, setSending] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [pickedAt, setPickedAt] = useState<number | null>(null);
  const taken = pool.length;
  const waiting = pack === null || sending || pickedAt === taken;

  const commit = (index: number, accepted: () => void): void => {
    if (waiting) return;
    setSending(true);
    setRefusal(null);
    onPending(view);
    void sendPick(base, token, index).then((answer) => {
      if (answer.ok) {
        accepted();
        setPickedAt(taken);
      } else {
        setRefusal(answer.message);
      }
      setSending(false);
      onPending(null);
    });
  };

  const header = createElement(
    Fragment,
    null,
    createElement(LanInvite, { base, token }),
    props.problem === undefined
      ? null
      : createElement('p', { className: 'mtg-page-note', role: 'status' }, props.problem),
    refusal === null ? null : createElement('p', { className: 'mtg-page-note', role: 'alert' }, refusal),
    createElement(
      'div',
      { className: 'mtg-strip', 'aria-live': 'polite' },
      createElement('span', { className: 'mtg-strip__title' }, draftProgressLabel(view)),
      createElement('span', { className: 'mtg-strip__note' }, `${String(taken)} drafted`),
      createElement('span', { className: 'mtg-strip__spacer' }),
    ),
  );
  return createElement(DraftPackSurface<DslCard>, {
    draft: { picks: pool },
    next: {
      round: view.pack?.round ?? 0,
      pickNumber: view.pack?.pickNumber ?? 0,
      packSize: pack?.length ?? 0,
      cards: waiting ? [] : pack,
    },
    pool,
    splitKey: roomDraftSplitKey(view),
    presentation: dslPresentation(props.artFor, undefined),
    remote: {
      header,
      emptyPack: createElement(
        'div',
        { className: 'mtg-empty', role: 'status' },
        createElement('span', { className: 'mtg-empty__title' }, sending ? 'Picking' : DRAFT_WAITING_TITLE),
      ),
      packLabel: DRAFT_PACK_LABEL,
      onPick: commit,
    },
  });
}
