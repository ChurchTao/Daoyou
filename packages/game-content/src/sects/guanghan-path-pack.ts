import { GUANGHAN_COMBAT } from './guanghan-pack.js';
import raw from './data/guanghan-paths.json' with { type: 'json' };
import { compilePathPack, parsePathPack } from './path-pack.js';
import { SECT_SKILL_LEARNING } from './skill-learning.js';

export function loadGuanghanPaths(data: unknown, combat = GUANGHAN_COMBAT, learning = SECT_SKILL_LEARNING) {
  return compilePathPack(parsePathPack(data, 'guanghan', combat, learning), combat, learning);
}

export const GUANGHAN_PATHS = loadGuanghanPaths(raw);
