import { BAILU_COMBAT } from './bailu-pack.js';
import raw from './data/bailu-paths.json' with { type: 'json' };
import { compilePathPack, parsePathPack } from './path-pack.js';

export function loadBailuPathsPack(data: unknown) {
  return parsePathPack(data, 'bailu', BAILU_COMBAT);
}

export function compileBailuPathsPack(pack: ReturnType<typeof loadBailuPathsPack>) {
  return compilePathPack(pack, BAILU_COMBAT);
}

export const BAILU_PATHS = compileBailuPathsPack(loadBailuPathsPack(raw));
