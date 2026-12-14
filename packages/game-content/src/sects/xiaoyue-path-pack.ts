import { XIAOYUE_COMBAT } from './xiaoyue-pack.js';
import raw from './data/xiaoyue-paths.json' with { type: 'json' };
import { compilePathPack, parsePathPack } from './path-pack.js';

export function loadXiaoyuePathsPack(data: unknown) {
  return parsePathPack(data, 'xiaoyue', XIAOYUE_COMBAT);
}

export function compileXiaoyuePathsPack(pack: ReturnType<typeof loadXiaoyuePathsPack>) {
  return compilePathPack(pack, XIAOYUE_COMBAT);
}

export const XIAOYUE_PATHS = compileXiaoyuePathsPack(loadXiaoyuePathsPack(raw));
