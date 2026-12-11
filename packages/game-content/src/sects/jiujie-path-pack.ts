import { JIUJIE_COMBAT } from './jiujie-pack.js';
import raw from './data/jiujie-paths.json' with { type: 'json' };
import { compilePathPack, parsePathPack } from './path-pack.js';
import { SECT_SKILL_LEARNING } from './skill-learning.js';

export function loadJiujiePaths(data: unknown, combat = JIUJIE_COMBAT, learning = SECT_SKILL_LEARNING) {
  return parsePathPack(data, 'jiujie', combat, learning);
}

export function compileJiujiePaths(pack: ReturnType<typeof loadJiujiePaths>, combat = JIUJIE_COMBAT, learning = SECT_SKILL_LEARNING) {
  return compilePathPack(pack, combat, learning);
}

export const JIUJIE_PATHS = compileJiujiePaths(loadJiujiePaths(raw));
