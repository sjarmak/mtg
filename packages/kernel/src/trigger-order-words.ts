export function triggerOrderWords(condition: string): string {
  return condition === 'evoke'
    ? 'evoke sacrifice'
    : condition === 'echo'
      ? 'echo'
      : condition === 'cumulativeUpkeep'
        ? 'cumulative upkeep'
        : condition === 'exploit'
          ? 'exploit'
          : condition === 'partnerWith'
            ? 'partner with'
            : condition === 'vanishingTick'
              ? 'vanishing time counter'
              : condition === 'vanishingSacrifice'
                ? 'vanishing sacrifice'
                : condition === 'haunt'
                  ? 'haunt'
                  : 'triggered ability';
}
