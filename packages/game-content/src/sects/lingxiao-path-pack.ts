import { LINGXIAO_COMBAT } from './lingxiao-pack.js';
import raw from './data/lingxiao-paths.json' with { type: 'json' };
import { compilePathPack, parsePathPack } from './path-pack.js';

export function loadLingxiaoPathsPack(data: unknown) {
  return parsePathPack(data, 'lingxiao', LINGXIAO_COMBAT);
}

export function compileLingxiaoPaths(pack: ReturnType<typeof loadLingxiaoPathsPack>) {
  return compilePathPack(pack, LINGXIAO_COMBAT);
}

export const LINGXIAO_PATHS = compileLingxiaoPaths(loadLingxiaoPathsPack(raw));
