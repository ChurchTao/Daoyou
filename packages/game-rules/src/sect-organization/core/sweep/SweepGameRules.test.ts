import { describe, expect, it } from 'vitest';
import {
  createSweepBoard,
  createSweepGameState,
  simulateSweepMoves,
  sweepDirectionsForPath,
  SWEEP_GRID_COLUMNS,
  SWEEP_GRID_ROWS,
  SWEEP_LEAF_COUNT,
  SWEEP_MAX_MOVES,
} from './SweepGameRules.js';
import type {
  SweepBoard,
  SweepCell,
  SweepDirection,
} from './SweepGameRules.js';

const key = (cell: SweepCell) => `${cell.x}:${cell.y}`;

function isBoundary(cell: SweepCell) {
  return (
    cell.x === 0 ||
    cell.y === 0 ||
    cell.x === SWEEP_GRID_COLUMNS - 1 ||
    cell.y === SWEEP_GRID_ROWS - 1
  );
}

function turns(path: readonly SweepCell[]) {
  const directions = sweepDirectionsForPath(path);
  return directions.reduce(
    (sum, direction, index) =>
      index > 0 && directions[index - 1] !== direction ? sum + 1 : sum,
    0,
  );
}

function passableNeighbors(board: SweepBoard, cell: SweepCell) {
  return board.cells.filter(
    (candidate) =>
      candidate.kind === 'passable' &&
      Math.abs(candidate.x - cell.x) + Math.abs(candidate.y - cell.y) === 1,
  );
}

function decisionPoints(board: SweepBoard, path: readonly SweepCell[]): number {
  const visited = new Set<string>([key(path[0]!)]);
  let count = 0;
  for (let index = 0; index < path.length - 1; index += 1) {
    const choices = passableNeighbors(board, path[index]!).filter(
      (cell) => !visited.has(key(cell)),
    );
    if (choices.length >= 2) count += 1;
    visited.add(key(path[index + 1]!));
  }
  return count;
}

describe('SweepGameRules', () => {
  it('generates solvable, non-trivial boards across representative seeds', () => {
    for (let index = 0; index < 40; index += 1) {
      const board = createSweepBoard(`batch-seed-${index}`);
      const solutionKeys = new Set(board.solution.map(key));
      const leafKeys = board.leaves.map(key);

      expect(isBoundary(board.start)).toBe(true);
      expect(isBoundary(board.end)).toBe(true);
      expect(board.leaves).toHaveLength(SWEEP_LEAF_COUNT);
      expect(new Set(leafKeys).size).toBe(SWEEP_LEAF_COUNT);
      expect(leafKeys).not.toContain(key(board.start));
      expect(leafKeys).not.toContain(key(board.end));
      expect(leafKeys.every((leaf) => solutionKeys.has(leaf))).toBe(true);
      expect(board.solution.length - 1).toBeGreaterThanOrEqual(14);
      expect(turns(board.solution)).toBeGreaterThanOrEqual(5);
      expect(decisionPoints(board, board.solution)).toBeGreaterThanOrEqual(3);
      expect(
        simulateSweepMoves(
          `batch-seed-${index}`,
          sweepDirectionsForPath(board.solution),
        ).success,
      ).toBe(true);
    }
  });

  it('replays a solution to collect every leaf and finish at the end', () => {
    const board = createSweepBoard('sweep-success');
    const result = simulateSweepMoves(
      'sweep-success',
      sweepDirectionsForPath(board.solution),
    );

    expect(result.success).toBe(true);
    expect(result.state.phase).toBe('completed');
    expect(result.state.collectedLeaves).toHaveLength(SWEEP_LEAF_COUNT);
    expect(result.state.player).toEqual(result.state.board.end);
  });

  it('rejects illegal, repeated, oversized, and incomplete server traces', () => {
    const state = createSweepGameState('server-validation');
    const first = sweepDirectionsForPath(state.board.solution)[0]!;
    const reverse = {
      up: 'down',
      right: 'left',
      down: 'up',
      left: 'right',
    }[first] as SweepDirection;

    expect(simulateSweepMoves('server-validation', ['diagonal']).reason).toBe(
      'invalid_move',
    );
    expect(
      simulateSweepMoves('server-validation', [first, reverse]).reason,
    ).toBe('revisited_cell');
    expect(
      simulateSweepMoves(
        'server-validation',
        Array.from({ length: SWEEP_MAX_MOVES + 1 }, () => first),
      ).reason,
    ).toBe('too_many_moves');
    expect(simulateSweepMoves('server-validation', [first]).reason).toBe(
      'leaves_remaining',
    );
  });
});
