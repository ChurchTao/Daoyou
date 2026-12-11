export const lotteryCellCount = 5 ** 2;
export const lotteryScanDelay = 48;

export function fillLotteryGrid<T>(tiles: readonly T[], seed: string): T[] {
  if (tiles.length === 0) throw new Error('宫格至少需要一种奖品图案');
  let state = 2166136261;
  for (const char of seed) {
    state = Math.imul(state ^ char.charCodeAt(0), 16777619);
  }
  const randomIndex = (length: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 2 ** 32) * length);
  };

  const grid = tiles.slice(0, lotteryCellCount);
  while (grid.length < lotteryCellCount) {
    grid.push(tiles[randomIndex(tiles.length)]!);
  }
  for (let i = grid.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [grid[i], grid[j]] = [grid[j]!, grid[i]!];
  }
  return grid;
}

export function lotteryStopDelays(
  position: number,
  winningIndex: number,
): number[] {
  const brakeSteps = 16 + Math.floor(Math.random() * 5);
  const minSteps = 17 + Math.floor(Math.random() * 8) + brakeSteps;
  const distance =
    (winningIndex - position + lotteryCellCount) % lotteryCellCount;
  // Extend the route by whole laps so the fast sweep has time to turn into a full brake.
  const steps =
    distance +
    lotteryCellCount * Math.ceil((minSteps - distance) / lotteryCellCount);
  const cruiseSteps = steps - brakeSteps;
  const finalDelay = 275 + Math.random() * 85;

  return Array.from({ length: steps }, (_, step) => {
    const progress = Math.max(0, (step - cruiseSteps + 1) / brakeSteps);
    // Step intervals meet the constant sweep gently and level out near the winner.
    const easing = progress ** 3 * (4 - 3 * progress);
    return Math.round(
      lotteryScanDelay + (finalDelay - lotteryScanDelay) * easing,
    );
  });
}
