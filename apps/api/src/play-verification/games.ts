import type { PlayChallenge } from '@daoyou/contracts/play-verification';
import { randomInt } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

type Puzzle = PlayChallenge['puzzle'];
type Game = {
  create(): Promise<{ puzzle: Puzzle; solution: number[] }>;
  matches(solution: number[], answer: number[]): boolean;
};

function shuffled<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return items;
}

const sealPool = ['seals.webp', 'seals-objects.webp'].flatMap((name) => {
  const atlas = fileURLToPath(new URL('./art/' + name, import.meta.url));
  return Array.from({ length: 9 }, (_, index) => ({ atlas, index }));
});

// Only the rendered board leaves the API. Target and candidate stamps are rendered independently.
const sealPair: Game = {
  async create() {
    const options = shuffled([...sealPool]).slice(0, 6);
    const solution = shuffled([0, 1, 2, 3, 4, 5]).slice(0, 2);
    const symbols = [...solution.map((index) => options[index]!), ...options];
    const stamps = await Promise.all(
      symbols.map(async ({ atlas, index }, i) => {
        const crop = await sharp(atlas)
          .extract({
            left: (index % 3) * 128,
            top: Math.floor(index / 3) * 128,
            width: 128,
            height: 128,
          })
          .png()
          .toBuffer();
        const transformed = await sharp(crop)
          .flop(randomInt(2) === 1)
          .rotate(randomInt(360), { background: '#00000000' })
          .png()
          .toBuffer();
        // Fit the ink itself so diagonal rotations do not shrink the symbol into its padding.
        const stamp = await sharp(transformed)
          .trim({ background: '#00000000', threshold: 8 })
          .resize(60, 60, { fit: 'contain', background: '#00000000' })
          .png()
          .toBuffer();
        return {
          input: stamp,
          left: i < 2 ? 70 + i * 100 : 20 + ((i - 2) % 3) * 100,
          top: i < 2 ? 13 : 114 + Math.floor((i - 2) / 3) * 88,
        };
      }),
    );
    const board = await sharp({
      create: { width: 300, height: 276, channels: 4, background: '#00000000' },
    })
      .composite(stamps)
      .webp()
      .toBuffer();
    return {
      puzzle: {
        kind: 'seal-pair.v1',
        image: 'data:image/webp;base64,' + board.toString('base64'),
      },
      solution,
    };
  },
  matches(solution, answer) {
    return (
      solution.length === answer.length &&
      solution.every((index, i) => index === answer[i])
    );
  },
};

export const verificationGames = { 'seal-pair.v1': sealPair } satisfies Record<
  Puzzle['kind'],
  Game
>;
export function chooseGame(): Game {
  const games = Object.values(verificationGames);
  return games[randomInt(games.length)]!;
}
