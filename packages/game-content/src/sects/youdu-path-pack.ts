import { YOUDU_COMBAT } from './youdu-pack.js';
import raw from './data/youdu-paths.json' with { type: 'json' };
import { compilePathPack, parsePathPack } from './path-pack.js';

export function loadYouduPathsPack(data: unknown) {
  return parsePathPack(data, 'youdu', YOUDU_COMBAT);
}

export function compileYouduPaths(pack: ReturnType<typeof loadYouduPathsPack>) {
  return compilePathPack(pack, YOUDU_COMBAT);
}

export const YOUDU_PATHS = compileYouduPaths(loadYouduPathsPack(raw));
