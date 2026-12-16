import { expect, it } from 'vitest';
import {
  AutoResetSchema,
  AutoSaveSchema,
  CombatAutoRequestSchema,
} from './combatAuto.js';
it('AUTO 是带回合和版本号的一次性请求，不接受旧开关协议', () => {
  expect(
    CombatAutoRequestSchema.safeParse({
      type: 'AUTO',
      round: 1,
      expectedRevision: 0,
    }).success,
  ).toBe(true);
  for (const input of [
    { enabled: true, expectedRevision: 0 },
    { type: 'AUTO', round: 0, expectedRevision: 0 },
    { type: 'AUTO', round: 1, expectedRevision: -1 },
  ])
    expect(CombatAutoRequestSchema.safeParse(input).success).toBe(false);
});

it('V2 战术一次保存整槽，严格区分启用、恢复与删除', () => {
  const base = { pathId: 'jiujie.path.thunder', expectedRevision: 0 };
  const policy = { rules: [], permissions: {}, fallback: { type: 'smart' } };
  const save = {
    ...base,
    op: 'saveAndActivate',
    slot: 0,
    plan: {
      name: '清宠',
      character: { ...policy, mode: 'customFirst' },
      beasts: { common: { ...policy, mode: 'smart' }, byInstance: {} },
    },
  };
  expect(AutoSaveSchema.parse(save)).toEqual(save);
  expect(
    AutoSaveSchema.safeParse({ ...base, op: 'activate', slot: 2 }).success,
  ).toBe(true);
  for (const patch of [
    { slot: 3 },
    { expectedRevision: -1 },
    { expectedRevision: undefined },
    { cultivatorId: 'other' },
    { op: 'activate' },
    { plan: { version: 1, rules: [] } },
  ])
    expect(AutoSaveSchema.safeParse({ ...save, ...patch }).success).toBe(false);
  expect(AutoResetSchema.safeParse({ ...base, op: 'useDefault' }).success).toBe(
    true,
  );
  expect(
    AutoResetSchema.safeParse({ ...base, op: 'useDefault', slot: 1 }).success,
  ).toBe(false);
  expect(
    AutoResetSchema.safeParse({ ...base, op: 'removeSlot', slot: 1 }).success,
  ).toBe(true);
  expect(AutoResetSchema.safeParse({ ...base, op: 'removeSlot' }).success).toBe(
    false,
  );
});
