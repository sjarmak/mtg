import type { PrintedFormatRow } from '../../lab/printed-format';

type PlayAvailability = PrintedFormatRow['availability']['play'];

export function printedPlayAvailabilityCopy(availability: PlayAvailability): string {
  const refused = availability.refusedCardNames ?? [];
  if (availability.status === 'supported' && refused.length > 0)
    return `Plays against Forge without ${String(refused.length)} ${refused.length === 1 ? 'card' : 'cards'} it can't run yet: ${refused.join(', ')}. A deck with one of them won't start.`;
  if (availability.status === 'supported') return 'Plays against Forge.';
  if (availability.status === 'experimental') return 'You can try a Forge match, but it may stop.';
  return availability.reason;
}
