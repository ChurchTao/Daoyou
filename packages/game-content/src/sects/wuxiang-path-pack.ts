import { WUXIANG_COMBAT } from './wuxiang-pack.js';
import raw from './data/wuxiang-paths.json' with { type: 'json' };
import { compilePathPack, parsePathPack } from './path-pack.js';

export function loadWuxiangPathsPack(data: unknown) {
  return parsePathPack(data, 'wuxiang', WUXIANG_COMBAT);
}

export function compileWuxiangPaths(pack: ReturnType<typeof loadWuxiangPathsPack>) {
  return compilePathPack(pack, WUXIANG_COMBAT);
}

export const WUXIANG_PATHS = compileWuxiangPaths(loadWuxiangPathsPack(raw));
