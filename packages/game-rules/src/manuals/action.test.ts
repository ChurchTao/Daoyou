import { expect, it } from 'vitest';
import {
  ManualActionSchema,
  type ManualAction,
} from '@daoyou/game-domain/manuals';
import type { CultivatorManualStateV1 } from '@daoyou/game-domain/manuals';
import type { InventoryItem } from '@daoyou/game-domain/inventory';
import {
  FORGOTTEN_MANUAL_JADE_QUANTITY,
  forgottenManualJade,
  manualJadeCost,
  previewManualAction,
} from './action.js';

const state: CultivatorManualStateV1 = {
  version: 1,
  revision: 0,
  learned: [],
  build: { slots: [] },
};
const manualId = 'character_manual.changchun';
const item: InventoryItem = {
  id: 'jade',
  definitionId: 'jade.' + manualId,
  quantity: 1,
  revision: 0,
  location: 'bag',
  slotIndex: 0,
  instanceData: null,
  stackKey: 'definition.v1:jade.' + manualId,
};
const action: ManualAction = {
  action: 'learn',
  manualId,
  slot: 1,
  expectedRevision: 0,
  item: { id: 'jade', revision: 0 },
};
const resources = { experience: 0, insight: 0 };
it('学习接受储物袋或储藏室中版本一致的同名玉简', () => {
  expect(previewManualAction(state, '炼气', action, resources, item).ok).toBe(
    true,
  );
  expect(
    previewManualAction(state, '炼气', action, resources, {
      ...item,
      location: 'storage',
      slotIndex: null,
    }).ok,
  ).toBe(true);
  for (const bad of [
    undefined,
    { ...item, revision: 1 },
    { ...item, quantity: 0 },
    { ...item, definitionId: 'jade.character_manual.qingmu' },
    { ...item, location: 'warehouse' as InventoryItem['location'] },
  ])
    expect(previewManualAction(state, '炼气', action, resources, bad).ok).toBe(
      false,
    );
  expect(item.quantity).toBe(1);
});
it('严格请求拒绝旧改修协议、非法槽位和客户端自报费用', () => {
  expect(ManualActionSchema.safeParse(action).success).toBe(true);
  for (const slot of [0, 7, 8, 9])
    expect(ManualActionSchema.safeParse({ ...action, slot }).success).toBe(false);
  expect(ManualActionSchema.safeParse({ ...action, cost: 0 }).success).toBe(
    false,
  );
  expect(
    ManualActionSchema.safeParse({ ...action, action: 'forget' }).success,
  ).toBe(false);
  const forget: ManualAction = {
    action: 'forget',
    manualId,
    slot: 1,
    expectedRevision: 0,
  };
  expect(ManualActionSchema.safeParse(forget).success).toBe(true);
  expect(ManualActionSchema.safeParse({ ...forget, item }).success).toBe(false);
});
it('功法突破校验同名玉简数量和最新版本', () => {
  for (const [level, quantity, unlockedLevel] of [
    [3, 2, 6],
    [6, 3, 9],
  ] as const) {
    const learned: CultivatorManualStateV1 = {
      version: 1,
      revision: 1,
      learned: [{ manualId, level, unlockedLevel: level }],
      build: { slots: [{ slot: 1, manualId }] },
    };
    const unlock = {
      ...action,
      action: 'unlock' as const,
      expectedRevision: 1,
    };
    expect(manualJadeCost(learned, unlock)).toBe(quantity);
    for (const bad of [
      { ...item, quantity: quantity - 1 },
      { ...item, quantity, definitionId: 'jade.character_manual.qingmu' },
      { ...item, quantity, revision: 1 },
      { ...item, quantity, location: 'warehouse' as InventoryItem['location'] },
    ])
      expect(
        previewManualAction(learned, '炼气', unlock, resources, bad).ok,
      ).toBe(false);
    for (const count of [quantity, quantity + 1]) {
      expect(
        previewManualAction(learned, '炼气', unlock, resources, {
          ...item,
          quantity: count,
        }),
      ).toMatchObject({
        ok: true,
        cost: { experience: 0, insight: 0 },
        state: { learned: [{ level, unlockedLevel }] },
      });
    }
    expect(learned.learned[0].unlockedLevel).toBe(level);
  }
});
it('学习消耗一本，修炼、切换与遗忘不额外消耗玉简', () => {
  expect(manualJadeCost(state, action)).toBe(1);
  expect(manualJadeCost(state, { ...action, action: 'train' })).toBe(0);
  expect(manualJadeCost(state, { ...action, action: 'activate' })).toBe(0);
  expect(
    manualJadeCost(state, {
      action: 'forget',
      manualId,
      slot: 1,
      expectedRevision: 0,
    }),
  ).toBe(0);
});
it('遗忘只计划返还一本同名玉简，与层数无关', () => {
  expect(FORGOTTEN_MANUAL_JADE_QUANTITY).toBe(1);
  const learned: CultivatorManualStateV1 = {
    version: 1,
    revision: 4,
    learned: [{ manualId, level: 9, unlockedLevel: 9 }],
    build: { slots: [{ slot: 1, manualId }] },
  };
  const forget: ManualAction = {
    action: 'forget',
    manualId,
    slot: 1,
    expectedRevision: 4,
  };
  expect(previewManualAction(state, '炼气', forget, resources).ok).toBe(false);
  expect(previewManualAction(learned, '炼气', forget, resources)).toMatchObject({
    ok: true,
    cost: { experience: 0, insight: 0 },
    state: { revision: 5, learned: [], build: { slots: [] } },
  });
  expect(learned.learned[0]).toMatchObject({ level: 9, unlockedLevel: 9 });
  expect(forgottenManualJade(manualId)).toEqual({
    definitionId: `jade.${manualId}`,
    quantity: 1,
  });
  const advanced = 'character_manual.yuanshi_zhenjie';
  expect(forgottenManualJade(advanced)).toEqual({
    definitionId: `jade.${advanced}`,
    quantity: 1,
  });
  expect(forgottenManualJade('missing')).toBeUndefined();
});
