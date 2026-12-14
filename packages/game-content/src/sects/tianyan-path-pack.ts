import { TIANYAN_COMBAT } from './tianyan-pack.js';
import raw from './data/tianyan-paths.json' with { type: 'json' };
import { compilePathPack, parsePathPack } from './path-pack.js';

export function loadTianyanPaths(data: unknown) {
  return parsePathPack(data, 'tianyan', TIANYAN_COMBAT);
}

export function compileTianyanPaths(pack: ReturnType<typeof loadTianyanPaths>) {
  return compilePathPack(pack, TIANYAN_COMBAT);
}

export const TIANYAN_PATHS = compileTianyanPaths(loadTianyanPaths(raw));
