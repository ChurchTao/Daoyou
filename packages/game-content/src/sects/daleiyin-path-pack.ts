import { DALEIYIN_COMBAT } from './daleiyin-pack.js';
import raw from './data/daleiyin-paths.json' with { type: 'json' };
import { compilePathPack, parsePathPack } from './path-pack.js';
import { SECT_SKILL_LEARNING } from './skill-learning.js';

export function loadDaleiyinPaths(data: unknown, combat = DALEIYIN_COMBAT, learning = SECT_SKILL_LEARNING) {
  return compilePathPack(parsePathPack(data, 'daleiyin', combat, learning), combat, learning);
}

export const DALEIYIN_PATHS = loadDaleiyinPaths(raw);
