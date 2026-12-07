import { describe, expect, it } from 'vitest';
import { manualJadeCost } from './action.js';
import { compileCharacterPanelV1 } from '../combat/projection/character-panel-v1.js';
import { resolveCombatCapabilitiesV1 } from './capabilities.js';
import {
  compileCharacterManualsV1,
  validateManualStateV1,
  withManualAttributes,
} from './compiler.js';
import { changeManual } from './state.js';
import type { CultivatorManualStateV1 } from '@daoyou/game-domain/manuals';

const id = 'character_manual.changchun';
const empty = (): CultivatorManualStateV1 => ({
  version: 1,
  revision: 0,
  learned: [],
  build: { slots: [] },
});
function act(
  state: CultivatorManualStateV1,
  action: 'learn' | 'train' | 'unlock' | 'activate',
  manualId = id,
) {
  return changeManual({
    state,
    action,
    manualId,
    slot: 1,
    realm: '炼气',
    expectedRevision: state.revision,
    resources: { experience: 100000, insight: 100 },
  });
}
function success(result: ReturnType<typeof act>) {
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.diagnostics[0].message);
  return result.state;
}
describe('境界功法培养', () => {
  it('六本玉简与八次修炼完成九层，瓶颈只解锁不跳层', () => {
    const original = empty();
    let state = success(act(original, 'learn'));
    expect(original).toEqual(empty());
    let jades = 1;
    for (let target = 2; target <= 9; target++) {
      const p = state.learned[0];
      if (p.level === p.unlockedLevel) {
        expect(act(state, 'train').ok).toBe(false);
        const before = p.level;
        jades += manualJadeCost(state, { action: 'unlock', manualId: id });
        state = success(act(state, 'unlock'));
        expect(state.learned[0].level).toBe(before);
        expect(act(state, 'unlock').ok).toBe(false);
      }
      const result = act(state, 'train');
      expect(result.ok && result.cost.experience).toBeGreaterThan(0);
      state = success(result);
      expect(state.learned[0].level).toBe(target);
    }
    expect(jades).toBe(6);
    expect(act(state, 'train').ok).toBe(false);
    expect(act(state, 'unlock').ok).toBe(false);
  });
  it('拒绝伪造层数、提前解锁、重复槽位和未学激活', () => {
    const state = success(act(empty(), 'learn'));
    for (const invalid of [
      { ...state, learned: [{ manualId: id, level: 10, unlockedLevel: 9 }] },
      { ...state, learned: [{ manualId: id, level: 1, unlockedLevel: 9 }] },
      {
        ...state,
        build: { slots: [...state.build.slots, ...state.build.slots] },
      },
      { ...state, learned: [] },
    ])
      expect(validateManualStateV1(invalid, '炼气').length).toBeGreaterThan(0);
  });
  it('属性与机制从一层生效，未激活功法不贡献，属性只在投影中累加一次', () => {
    let state = success(act(empty(), 'learn', 'character_manual.qingmu'));
    state = success(act(state, 'learn'));
    const result = compileCharacterManualsV1({ state, realm: '炼气' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.projection.attributeBonuses).toEqual({
      willpower: 12,
    });
    expect(result.projection.passiveSkillIds).toHaveLength(1);
    const character = {
      id: 'c',
      name: 'c',
      realm: '炼气' as const,
      realm_stage: '初期' as const,
      attributes: {
        vitality: 10,
        strength: 10,
        spirit: 10,
        endurance: 10,
        speed: 10,
        willpower: 10,
      },
    };
    const derived = withManualAttributes(character, result.projection);
    expect(character.attributes.vitality).toBe(10);
    expect(compileCharacterPanelV1(derived.attributes).maxHp).toBe(480);
    expect(compileCharacterPanelV1(derived.attributes).maxMp).toBe(360);
  });
});
describe('通用能力解析仍独立工作', () => {
  it('stack 累加，highest 取强度更高项，混合策略拒绝', () => {
    const a = {
      capabilityKey: 'x',
      sourceType: 'manual' as const,
      sourceId: 'a',
      stackPolicy: 'stack' as const,
      priority: 0,
      passiveIds: ['a'],
    };
    const b = { ...a, sourceId: 'b', passiveIds: ['b'] };
    expect(resolveCombatCapabilitiesV1([a, b])).toMatchObject({
      ok: true,
      passiveIds: ['a', 'b'],
    });
    expect(
      resolveCombatCapabilitiesV1([
        { ...a, stackPolicy: 'highest', strength: 1 },
        { ...b, stackPolicy: 'highest', strength: 2 },
      ]),
    ).toMatchObject({ ok: true, passiveIds: ['b'] });
    expect(
      resolveCombatCapabilitiesV1([a, { ...b, stackPolicy: 'unique' }]).ok,
    ).toBe(false);
  });
});
