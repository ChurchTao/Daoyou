import { describe, expect, it } from 'vitest';
import raw from './data/tianyan-foundation.json' with { type: 'json' };
import { loadTianyanFoundation } from './tianyan-foundation.js';

describe('天衍生克状态配置', () => {
  it('拒绝重复组合、反转的克制方向和可驱散法印', () => {
    const duplicate = structuredClone(raw);
    Object.assign(duplicate.reactions[1], {
      oldElement: duplicate.reactions[0].oldElement,
      newElement: duplicate.reactions[0].newElement,
    });
    expect(() => loadTianyanFoundation(duplicate)).toThrow('反应有序组合');
    const reverse = structuredClone(raw);
    const r = reverse.reactions[5];
    [r.oldElement, r.newElement] = [r.newElement, r.oldElement];
    expect(() => loadTianyanFoundation(reverse)).toThrow('生克方向错误');
    const mark = structuredClone(raw);
    mark.statuses[0].dispellable = true;
    expect(() => loadTianyanFoundation(mark)).toThrow('持久且不可驱散');
  });
});
