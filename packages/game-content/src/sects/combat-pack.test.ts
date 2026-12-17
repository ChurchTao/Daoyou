import { expect, it } from 'vitest';
import { normalizeCombatAuthoring } from './combat-authoring.js';
import { createCombatEditorSchema } from './combat-editor-schema.js';
import { compileCombatPack, normalizedCombatPackShape, parseCombatPack } from './combat-pack.js';
import combatEditorSchema from './data/combat-pack.schema.json' with { type: 'json' };
import jiujiePathData from './data/jiujie-paths.json' with { type: 'json' };
import pathEditorSchema from './data/path-pack.schema.json' with { type: 'json' };
import { JIUJIE_COMBAT } from './jiujie-pack.js';
import { normalizedPathPackShape, parsePathPack } from './path-pack.js';

const skillId = 'practice.skill.group';
const statusId = 'practice.status.guard';
const learning = {
  formatVersion: 1 as const,
  contentRevision: 1,
  skills: { [skillId]: { sourceMethodId: 'practice.method.first', unlockMethodLevel: 1 } },
};

function pack(effect: unknown, effectBlocks: Record<string, unknown> = {}) {
  return {
    formatVersion: 3,
    contentRevision: 1,
    baseSkillIds: [skillId],
    skills: [{ id: skillId, name: '试式', tags: ['spell'], targeting: { side: 'enemy' }, effects: [effect] }],
    statuses: [{ id: statusId, kind: statusId, name: '守势', category: 'buff' }],
    effectBlocks,
  };
}

it('休息默认倒地保留，拒绝倒地清除和旧白名单配置', () => {
  const data = pack({ type: 'applyStatus', statusId, duration: 1 });
  const rest = { ...data.statuses[0], kind: 'rest', category: 'control', selfRestriction: 'rest', immuneToSeal: true, dispellable: false };
  const parse = (fields: Record<string, unknown>) => parseCombatPack({ ...data, statuses: [{ ...rest, ...fields }] }, 'practice', learning);
  expect(() => parse({})).not.toThrow();
  expect(() => parse({ defeatPolicy: 'removeOnDowned' })).toThrow('倒地保留');
  expect(() => parse({ persistWhenDowned: true })).toThrow();
});

it('受术间隔仅接受正整数，可与技能冷却并存', () => {
  const data = pack({ type: 'applyStatus', statusId, duration: 1 });
  const parse = (targetCooldownRounds: number) => parseCombatPack({ ...data,
    skills: [{ ...data.skills[0], cooldownRounds: 2, targetCooldownRounds }] }, 'practice', learning);
  expect(() => parse(4)).not.toThrow();
  for (const invalid of [0, -1, 1.5]) expect(() => parse(invalid)).toThrow();
});

it('技能与嵌套选靶不得绕过出手时的看破判定', () => {
  const strike = { type: 'strike', kind: 'spell', power: 10 };
  const data = pack(strike);
  const targeting = { side: 'enemy', mode: 'all', includeUntargetable: true };
  expect(() => parseCombatPack({ ...data, skills: [{ ...data.skills[0], targeting }] }, 'practice', learning)).toThrow();
  expect(() => parseCombatPack(pack({ type: 'withTargets', select: targeting, effects: [strike] }), 'practice', learning)).toThrow();
});

it('拒绝已退役的原选主目标表达式和无触发点的目标丢失钩子', () => {
  const strike = { type: 'strike', kind: 'spell', power: 10 };
  const data = pack(strike);
  const withHook = (on: string) => ({ ...data, skills: [{ ...data.skills[0],
    hooks: [{ on, aim: 'self', effects: [strike] }] }] });
  expect(() => parseCombatPack(withHook('afterAction'), 'practice', learning)).not.toThrow();
  expect(() => parseCombatPack(withHook('onTargetLost'), 'practice', learning)).toThrow();
  expect(() => parseCombatPack(pack({ ...strike, power: 'targetMatchesRequestedPrimary' }), 'practice', learning)).toThrow();
});

it('治疗强度显式写入表达式，拒绝旧的隐式加成开关', () => {
  const heal = { type: 'heal', power: '100 + 0.6 * effective.healPower' };
  expect(() => parseCombatPack(pack(heal), 'practice', learning)).not.toThrow();
  expect(() => parseCombatPack(pack({ ...heal, includeHealPower: false }), 'practice', learning)).toThrow();
});

it('持续扣血明确普通护盾规则，快照与资源类型一致', () => {
  const data = pack({ type: 'strike', kind: 'fixed', power: 10 });
  const onTick = { type: 'dot', hpPower: 10, snapshot: 'hp' };
  Object.assign(data.statuses[0], { ticks: 'roundEnd', onTick });
  const parse = () => parseCombatPack(data, 'practice', learning);
  expect(parse).toThrow('affectsBarriers');
  Object.assign(onTick, { affectsBarriers: false });
  expect(parse).not.toThrow();
  onTick.snapshot = 'mp';
  expect(parse).toThrow('snapshot');
});

it('固伤只用打击类型声明，拒绝退役公式和旧附伤字段', () => {
  const strike = { type: 'strike', kind: 'fixed', power: 10 };
  const parse = (data: unknown) => parseCombatPack(data, 'practice', learning);
  expect(() => parse(pack(strike))).not.toThrow();
  const capped = { ...strike, spellCultivationCap: '15 * skillLevel' };
  expect(() => parse(pack(capped))).not.toThrow();
  for (const extra of [{ origin: 'hook-derived' }, { origin: 'status' }, { percentageDamage: true }])
    expect(() => parse(pack({ ...capped, ...extra }))).toThrow();
  for (const formula of ['fixed', 'judge']) {
    const data = pack(strike);
    Object.assign(data.skills[0], { formula });
    expect(() => parse(data)).toThrow();
  }
  for (const extra of [{ formula: 'fixed' }, { trueDamage: true }, { coeff: 1 },
    { targetHpFraction: { basis: 'current', ratio: 1 } }])
    expect(() => parse(pack({ ...strike, ...extra }))).toThrow();
  for (const kind of ['physical', 'spell']) {
    expect(() => parse(pack({ ...strike, kind, resultAddBeforeMitigation: 5 }))).not.toThrow();
    expect(() => parse(pack({ ...strike, kind, finalDamageAdd: 5 }))).toThrow();
  }
});

it('技能配置不能开启普攻闪避判定', () => {
  const strike = { type: 'strike', kind: 'physical', power: 10 };
  expect(() => parseCombatPack(pack(strike), 'practice', learning)).not.toThrow();
  expect(() => parseCombatPack(pack({ ...strike, checkHit: true }), 'practice', learning)).toThrow();
});

it.each(['physical', 'spell', 'fixed'])('为 %s 打击展开共享效果块并按位置校验打击时点', kind => {
  const applied = { type: 'applyStatus', statusId, duration: '1 + (hpDamage > 0)' };
  const notice = { type: 'emitMechanic', mechanicId: 'practice.mark', name: '试式', when: { expression: 'attackHitCount > 0' } };
  const strike = { type: 'strike', kind, power: 20, afterStrike: [{ use: 'guard' }], afterAttempt: [{ use: 'notice' }] };
  const content = pack({ use: 'attack' }, { attack: strike, guard: applied, notice });
  const compiled = compileCombatPack(parseCombatPack(content, 'practice', learning), learning);
  const skill = compiled.skill(skillId);
  expect(skill.definition.effects).toEqual([{ type: 'strike', kind, power: 20, afterStrike: [applied], afterAttempt: [notice] }]);
  expect(compiled.baseSkills[0]).toBe(skill);
  expect(content.effectBlocks.attack).toBe(strike);
});

it('道装折扣资格在作者配置声明，只随主动战意费用编译', () => {
  const content = pack({ type: 'strike', kind: 'fixed', power: 10 });
  const skill = { ...content.skills[0], equipmentRageDiscount: true };
  expect(() => parseCombatPack({ ...content, skills: [skill] }, 'practice', learning))
    .toThrow(/skills\.0\.equipmentRageDiscount/);
  const discounted = { ...skill, resourceCosts: [{ resourceId: 'combat.resource.rage', amount: 60 }] };
  const compiled = compileCombatPack(parseCombatPack({ ...content, skills: [discounted] }, 'practice', learning), learning);
  expect(compiled.skill(skillId).equipmentRageDiscount).toBe(true);
  expect(compiled.skill(skillId).definition).not.toHaveProperty('equipmentRageDiscount');
});

it('心法事实只在所属宗门可读', () => {
  const content = pack({ type: 'strike', kind: 'fixed', power: 'fact.bailu_still_level' });
  expect(() => parseCombatPack(content, 'practice', learning))
    .toThrow(/skills\.0\.effects\.0\.power.*未声明的战斗事实/);
});

it('在效果块的实际使用位置检查阶段变量', () => {
  const content = pack({ use: 'guard' }, {
    guard: { type: 'applyStatus', statusId, duration: '1 + (hpDamage > 0)' },
  });
  expect(() => parseCombatPack(content, 'practice', learning)).toThrow(/skills\.0\.effects\.0\.duration.*当前阶段无法读取 hpDamage/);
});

it('按声明的公式字段和钩子阶段校验同名结果', () => {
  const modifier = { type: 'modifyStrike', add: 'hpDamage' };
  expect(() => parseCombatPack(pack(modifier), 'practice', learning))
    .toThrow(/skills\.0\.effects\.0\.add.*当前阶段无法读取 hpDamage/);

  const content = pack({ type: 'strike', kind: 'fixed', power: 10 });
  const hook = { on: 'afterDamage', effects: [{ type: 'restoreMp', power: 'floor(hpDamage / 2)' }] };
  const withHook = (on: string) => ({
    ...content, skills: [{ ...content.skills[0], hooks: [{ ...hook, on }] }],
  });
  expect(() => parseCombatPack(withHook('afterDamage'), 'practice', learning)).not.toThrow();
  expect(() => parseCombatPack(withHook('beforeSkillEffects'), 'practice', learning))
    .toThrow(/skills\.0\.hooks\.0\.effects\.0\.power.*当前阶段无法读取 hpDamage/);
});

it('仅在对应的抽样和目标组内开放快照', () => {
  const read = { type: 'restoreMp', power: 'sampleValue.roll + targetGroupValue.gain' };
  const sample = { type: 'sampleCount', trials: 2, chance: 1, snapshots: { roll: 'sampleCount' }, effects: [read] };
  const group = {
    type: 'withTargets', snapshots: { base: 1 }, memberSnapshots: { gain: 'targetGroupValue.base + 1' }, effects: [sample],
  };
  expect(() => parseCombatPack(pack(group), 'practice', learning)).not.toThrow();
  expect(() => parseCombatPack(pack({ ...sample, snapshots: { roll: 'sampleValue.roll' } }), 'practice', learning))
    .toThrow(/skills\.0\.effects\.0\.snapshots\.roll.*未知抽样快照引用/);
  expect(() => parseCombatPack(pack({ ...group, memberSnapshots: { gain: 'targetGroupValue.gain' } }), 'practice', learning))
    .toThrow(/skills\.0\.effects\.0\.memberSnapshots\.gain.*未知目标组快照引用/);
});

it('经脉补丁按操作字段区分数值表达式和普通文字', () => {
  const withPatch = (operation: string) => ({
    ...jiujiePathData,
    paths: jiujiePathData.paths.map((path, index) => index === 0 ? {
      ...path, patches: [{ skillId: 'jiujie.skill.thunder_prison', operation, value: 'hpDamage' }],
    } : path),
  });
  expect(() => parsePathPack(withPatch('setDescription'), 'jiujie', JIUJIE_COMBAT)).not.toThrow();
  expect(() => parsePathPack(withPatch('setCostMp'), 'jiujie', JIUJIE_COMBAT))
    .toThrow(/paths\.0\.patches\.0\.value.*当前阶段无法读取 hpDamage/);
});

it('校验记忆槽的作用域、期限、类型与同名声明', () => {
  const write = { type: 'modifyFact', key: 'practice.opened', value: 1, valueType: 'flag', lifetime: 2 };
  expect(() => parseCombatPack(pack(write), 'practice', learning)).not.toThrow();
  expect(() => parseCombatPack(pack({ ...write, lifetime: 'action' }), 'practice', learning)).toThrow('记忆期限与作用域不一致');
  expect(() => parseCombatPack(pack({ ...write, value: 2 }), 'practice', learning)).toThrow('记忆值与声明类型不一致');
  expect(() => parseCombatPack(pack({
    type: 'withTargets', effects: [write, { ...write, lifetime: 1 }],
  }), 'practice', learning)).toThrow('同一作用域的记忆槽声明冲突');
});

it('拒绝悬空、循环和携带覆盖参数的效果块引用', () => {
  const inputs = [
    [pack({ use: 'missing' }), '未知效果块'],
    [pack({ use: 'guard', duration: 2 }, { guard: { type: 'applyStatus', statusId, duration: 1 } }), '额外字段'],
    [pack({ type: 'strike', kind: 'spell', power: 20 }, { first: { use: 'second' }, second: { use: 'first' } }), 'first → second → first'],
  ] as const;
  for (const [content, reason] of inputs)
    expect(() => parseCombatPack(content, 'practice', learning)).toThrow(reason);
});

it('统一打击声明，拒绝内核操作名、未知打击类型和不适用的字段', () => {
  const inputs = [
    [{ type: 'spellHit', power: 20 }, 'skills.0.effects.0'],
    [{ type: 'strike', kind: 'fire', power: 20 }, 'skills.0.effects.0'],
    [{ type: 'strike', kind: 'fixed', power: 20, magicAttackAdd: 2 }, 'skills.0.effects.0'],
  ] as const;
  for (const [effect, reason] of inputs)
    expect(() => parseCombatPack(pack(effect), 'practice', learning)).toThrow(reason);
});

it('在本地效果块和导入的库之间转发参数，并保留原始资料', () => {
  const libraries = {
    status: {
      effectBlocks: {
        guard: {
          params: { id: 'string', duration: 'expression' },
          effect: { type: 'applyStatus', duration: { param: 'duration' }, statusId: { param: 'id' } },
        },
      },
    },
    counters: {
      effectImports: ['status'],
      effectBlocks: {
        guard: {
          params: { id: 'string', rounds: 'number' },
          effect: { use: 'status.guard', args: { id: { param: 'id' }, duration: { param: 'rounds' } } },
        },
      },
    },
  };
  const effect = { use: 'local', args: { id: statusId } };
  const data = {
    ...pack(effect, {
      local: {
        params: { id: 'string' },
        effect: { use: 'counters.guard', args: { id: { param: 'id' }, rounds: 2 } },
      },
    }),
    effectImports: ['counters'],
  };
  const normalized = normalizeCombatAuthoring(data, { libraries });
  expect(normalized).toMatchObject({
    skills: [{ effects: [{ type: 'applyStatus', duration: 2, statusId }] }],
  });
  expect(normalized).not.toHaveProperty('effectImports');
  expect(normalized).not.toHaveProperty('effectBlocks');
  expect(data.skills[0].effects[0]).toBe(effect);
});

it('将共享库的实参绑定后按实际结算位置检查', () => {
  const mp = { use: 'common.restoreMp', args: { power: 'hpDamage' } };
  const imported = { effectImports: ['common'] };
  expect(() => parseCombatPack({ ...pack(mp), ...imported }, 'practice', learning))
    .toThrow(/skills\.0\.effects\.0\.power.*当前阶段无法读取 hpDamage/);
  const effect = { type: 'strike', kind: 'spell', power: 20, afterStrike: [mp] };
  const normalized = parseCombatPack({ ...pack(effect), ...imported }, 'practice', learning);
  expect(normalized.skills[0].effects[0]).toMatchObject({
    afterStrike: [{ type: 'restoreMp', power: 'hpDamage' }],
  });
});

it('拒绝未导入的库、未知或缺少的实参、错误类型与循环导入', () => {
  const inputs = [
    [pack({ use: 'common.restoreMp', args: { power: 5 } }), '未知效果块'],
    [{ ...pack({ use: 'common.restoreMp' }), effectImports: ['common'] }, '缺少效果块参数：power'],
    [{ ...pack({ use: 'common.restoreMp', args: { power: true } }), effectImports: ['common'] }, '需要 expression'],
    [{ ...pack({ use: 'common.restoreMp', args: { power: 5, extra: 1 } }), effectImports: ['common'] }, '未知效果块实参：extra'],
    [{ ...pack({ use: 'common.restoreMp' }), effectImports: ['common', 'common'] }, '重复导入效果库'],
    [{ ...pack({ use: 'common.restoreMp' }), effectImports: ['missing'] }, '未知效果库'],
    [{ ...pack({ type: 'strike', kind: 'spell', power: { param: 'none' } }) }, '未声明效果块参数'],
  ] as const;
  for (const [data, message] of inputs) expect(() => normalizeCombatAuthoring(data)).toThrow(message);
  const libraries = {
    first: { effectImports: ['second'], effectBlocks: {} },
    second: { effectImports: ['first'], effectBlocks: {} },
  };
  expect(() => normalizeCombatAuthoring({ effectImports: ['first'] }, { libraries }))
    .toThrow('效果库循环：first → second → first');
});

it('检查未引用效果块中的确定字段，并限制块的展开深度和规模', () => {
  const effect = { type: 'strike', kind: 'spell', power: 20 };
  expect(() => parseCombatPack(pack(effect, {
    unused: { params: { amount: 'number' }, effect: { type: 'restoreMp', power: false } },
  }), 'practice', learning)).toThrow('effectBlocks.unused');
  const deep = Object.fromEntries(Array.from({ length: 50 }, (_, index) =>
    [`deep${index}`, index === 49 ? effect : { use: `deep${index + 1}` }]));
  expect(() => normalizeCombatAuthoring(pack(effect, deep))).toThrow('超过大小或深度限制');
  const wide = Object.fromEntries(Array.from({ length: 10 }, (_, index) =>
    [`wide${index}`, index === 9 ? effect : {
      type: 'withTargets',
      effects: Array.from({ length: 4 }, () => ({ use: `wide${index + 1}` })),
    }]));
  expect(() => normalizeCombatAuthoring(pack(effect, wide))).toThrow('超过大小或深度限制');
});

it('以共同声明校验状态变更、承伤前选择及整组回执', () => {
  const selection = { match: { statusIds: [statusId] }, order: 'category', maxCount: 1 };
  const after = [{ type: 'restoreMp', power: 'changedStatusCount' }];
  const change = { type: 'changeStatuses', selection, afterStatusGroup: after };
  const parse = (effect: unknown) => parseCombatPack(pack(effect), 'practice', learning);
  expect(parse(change).skills[0]!.effects).toEqual([change]);
  const spell = { type: 'strike', kind: 'spell', power: 20 };
  expect(parse({ ...spell, beforeImpact: { changes: [{ selection, report: true }] } }).skills[0]!.effects).toHaveLength(1);
  for (const invalid of [
    { type: 'dispel', categories: ['buff'] },
    { type: 'removeStatus', statusIds: [statusId] },
    { type: 'changeStatuses', operation: 'dispel', maxCount: 1 },
    { ...change, selection: { ...selection, maxCount: -1 } },
    { ...change, selection: { ...selection, categoryPriority: ['buff', 'buff'] } },
    { ...change, selection: { ...selection, choices: [{ take: [selection] }] } },
    { ...change, afterChanged: after },
    { ...change, change: { operation: 'copy' } },
    { ...change, change: { operation: 'transfer' }, selfCleanseWhen: 1 },
    { ...spell, beforeImpact: { dispel: { maxCount: 1 } } },
    { ...spell, beforeImpact: { changes: [{ selection, change: { operation: 'transfer' } }] } },
  ]) expect(() => parse(invalid)).toThrow();
  expect(() => parse({ ...change, selection: { match: { statusIds: ['practice.status.missing'] } } }))
    .toThrow('状态引用不存在');
});

it('编辑器 Schema 由两种内容包的实际验证结构生成', () => {
  expect(combatEditorSchema).toEqual(createCombatEditorSchema(normalizedCombatPackShape, '宗门战斗配置'));
  expect(pathEditorSchema).toEqual(createCombatEditorSchema(normalizedPathPackShape, '宗门流派配置', './combat-pack.schema.json'));
});
