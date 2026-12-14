import { WANQIAO_COMBAT } from './wanqiao-pack.js';
import raw from './data/wanqiao-paths.json' with { type: 'json' };
import { compilePathPack, parsePathPack } from './path-pack.js';

export function loadWanqiaoPathsPack(data: unknown) {
  return parsePathPack(data, 'wanqiao', WANQIAO_COMBAT);
}

export function compileWanqiaoPathsPack(pack: ReturnType<typeof loadWanqiaoPathsPack>) {
  return compilePathPack(pack, WANQIAO_COMBAT);
}

export const WANQIAO_PATHS = compileWanqiaoPathsPack(loadWanqiaoPathsPack(raw));
