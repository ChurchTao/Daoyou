import { ATTR_NAMES } from '@daoyou/combat-core/constants';
import { ASSISTANT_GROWTH } from '@daoyou/game-content/combat/assistant-growth';
import { ASSISTANT_ROLES } from '@daoyou/game-domain/assistants';
import { describe, expect, it } from 'vitest';
import { assistantPanel, compileAssistantModel } from './assistant-model.js';

function fixture() {
  const skills = ['cut', 'finish'].map((name) => ({
    id: `assistant.skill.${name}`,
    name,
    description: '攻击一敌',
    tags: ['physical'],
    targeting: { side: 'enemy', count: 1 },
    costMp: 6,
    effects: [{ type: 'strike', kind: 'physical', power: 'skillLevel' }],
  }));
  const passive = {
    id: 'assistant.passive.steady',
    name: '稳',
    description: '降低暴击额外伤害',
    tags: ['passive'],
    targeting: { side: 'self' },
    effects: [],
    innate: { criticalExtraTakenFactor: 0.8 },
  };
  const other = {
    ...passive,
    id: 'assistant.passive.guard',
    innate: { sealHitTakenFactor: 0.9 },
  };
  const characters = [...ASSISTANT_ROLES, 'physical', 'magical'].map(
    (role, i) => ({
      id: `assistant.test${i}`,
      personId: `test${i}`,
      name: `测试${i}`,
      avatarIcon: 'icon:cultivator-male-avatar',
      specialty: '单体强攻',
      summary: '集中攻击一人。',
      role,
      profile: 'physical',
      status: 'active',
      price: 300,
      behavior: '单攻',
      activeSkillIds: skills.map((s) => s.id),
      passiveSkillIds: [passive.id, other.id],
      rules: skills.map((s, j) => ({
        id: `rule${j}`,
        enabled: true,
        action: { type: 'skill', skillId: s.id },
        when: j
          ? { always: true }
          : {
              any: [{ all: [{ type: 'round', test: { op: 'eq', value: 1 } }] }],
            },
        target: {
          scope: { relation: 'enemy', kind: 'any', life: 'standing' },
          where: [],
          order: [],
        },
      })),
    }),
  );
  const roster = {
    formatVersion: 2,
    revision: 'test',
    characters,
    weekly: { size: 8, pinned: [], fallback: characters.map((c) => c.id) },
  };
  const library = {
    formatVersion: 1,
    skills: [...skills, passive, other],
    statuses: [],
  };
  return { roster, library, first: characters[0], attack: skills[0], passive };
}

describe('独立助战面板', () => {
  it('所有定位的炼体随大境界递增，渡劫封顶 45 级', () => {
    expect(assistantPanel(181, 'physical').attrs.attackCultivate).toBe(45);
    const trainingByRealm = [5, 7, 11, 15, 22, 28, 34, 40, 45];
    for (const role of ASSISTANT_ROLES) {
      for (const [index, training] of trainingByRealm.entries()) {
        for (const level of [index * 20 + 5, index * 20 + 20]) {
          const { attrs } = assistantPanel(level, role);
          expect(attrs).toMatchObject({
            attackCultivate: training,
            defenseCultivate: training,
            spellCultivate: training,
            resistSpellCultivate: training,
          });
        }
      }
    }
  });

  it('六种定位的入战属性在全部 36 档中保持非递减', () => {
    for (const role of ASSISTANT_ROLES) {
      let previous = assistantPanel(5, role).attrs;
      for (let level = 10; level <= 180; level += 5) {
        const { attrs } = assistantPanel(level, role);
        for (const key of ATTR_NAMES) {
          if (attrs[key] < previous[key])
            throw new Error(`${role} 在 ${level} 级的 ${key} 低于上一档`);
        }
        previous = attrs;
      }
    }
  });

  it('按境界向上取档，超出上限封顶，每次生成独立满状态', () => {
    for (const [actor, expected] of [
      [1, 5],
      [5, 5],
      [6, 10],
      [15, 15],
      [181, 180],
    ])
      expect(assistantPanel(actor, 'physical').level).toBe(expected);
    for (const role of ASSISTANT_ROLES)
      for (let level = 5; level <= 180; level += 5) {
        const { attrs } = assistantPanel(level, role);
        expect(Object.keys(attrs).sort()).toEqual([...ATTR_NAMES].sort());
        expect(attrs.hp).toBe(attrs.maxHp);
        expect(attrs.mp).toBe(attrs.maxMp);
        attrs.hp = 0;
        attrs.mp = 0;
        expect(assistantPanel(level, role).attrs).toMatchObject({
          hp: attrs.maxHp,
          mp: attrs.maxMp,
        });
      }
    expect(assistantPanel(15, 'physical').attrs).toMatchObject({
      hp: 962,
      physicalDef: 127,
      magicDef: 138,
      healPower: 50,
      mp: 419,
      physicalAtk: 266,
      speed: 87,
    });
    expect(assistantPanel(10, 'magical').attrs.sealResist).toBe(6);
    for (const n of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])
      expect(() => assistantPanel(n, 'control')).toThrow();
  });
  it('战斗定位和图标仅用于展示，战斗定义不携带图标', () => {
    const { roster, library, first, attack, passive } = fixture();
    Object.assign(first, { summary: '  集中攻击一人。  ' });
    Object.assign(attack, { icon: '🗡️' });
    const model = compileAssistantModel(roster, library);
    expect(model.characters[0].summary).toBe('集中攻击一人。');
    expect(model.characters[0].specialty).toBe('单体强攻');
    expect(model.skillIcons[attack.id]).toBe('🗡️');
    expect(model.skillIcons[passive.id]).toBe('✨');
    expect(model.skills.every((s) => !('icon' in s))).toBe(true);
    Object.assign(attack, { icon: ' ' });
    expect(() => compileAssistantModel(roster, library)).toThrow();
    Object.assign(attack, { icon: '🗡️' });
    first.specialty = '单体·强攻';
    expect(() => compileAssistantModel(roster, library)).toThrow();
  });
  it('验证独立策略与定义，职责和成长档可不同', () => {
    const { roster, library } = fixture();
    const model = compileAssistantModel(roster, library);
    expect(model.characters[1]).toMatchObject({
      role: 'magical',
      profile: 'physical',
    });
    expect(Object.isFrozen(model.skills[0])).toBe(true);
  });
  it('只解析库内状态，拒绝未注册的护盾与立即自触发循环', () => {
    const { roster, library, attack, passive } = fixture();
    const status = { id: 'assistant.status.mark', kind: 'mark', name: '印记' };
    const apply = { type: 'applyStatus', statusId: status.id, duration: 2 };
    Object.assign(attack, { effects: [apply] });
    const compile = (definition: unknown) =>
      compileAssistantModel(roster, { ...library, statuses: [definition] });
    expect(() => compileAssistantModel(roster, library)).toThrow(
      /assistant\.status\.mark/,
    );
    expect(compile(status).statuses[0]).toEqual(status);
    expect(() =>
      compile({
        ...status,
        physicalGuard: { chance: 1, barrierId: 'missing' },
      }),
    ).toThrow(/护盾/);
    Reflect.deleteProperty(passive, 'innate');
    Object.assign(passive, {
      hooks: [
        {
          on: 'onHitCalc',
          sourceIsSelf: true,
          requireKind: 'physical',
          when: { targetHpRatioBelow: 0.4 },
          effects: [{ type: 'modifyStrike', factor: 1.1 }],
        },
      ],
    });
    expect(compile(status).skills[2].hooks).toHaveLength(1);
    Object.assign(passive, {
      hooks: [
        {
          on: 'onStatusResolved',
          aim: 'self',
          targetIsSelf: true,
          effects: [apply],
        },
      ],
    });
    expect(() => compile(status)).toThrow(/状态响应循环/);
  });
  it('拒绝旧投影字段、错误引用、无效被动、不可支付的费用和不合法选敌', () => {
    const changes: Array<(f: ReturnType<typeof fixture>) => void> = [
      (f) => Object.assign(f.first, { sectId: 'bailu' }),
      (f) => (f.first.profile = 'absent'),
      (f) => (f.first.id = f.roster.characters[1].id),
      (f) => (f.first.personId = f.roster.characters[1].personId),
      (f) => f.library.skills.push(f.attack),
      (f) => f.first.activeSkillIds.reverse().fill(f.attack.id),
      (f) => (f.first.activeSkillIds[0] = f.passive.id),
      (f) => f.first.passiveSkillIds.fill(f.passive.id),
      (f) => f.first.passiveSkillIds.pop(),
      (f) => (f.first.passiveSkillIds[0] = f.attack.id),
      (f) => Reflect.deleteProperty(f.passive, 'innate'),
      (f) => (f.attack.effects = []),
      (f) => (f.attack.costMp = -1),
      (f) => (f.attack.costMp = ASSISTANT_GROWTH.physical[5].maxMp + 1),
      (f) => (f.attack.effects[0].power = 'hpDamage'),
      (f) => (f.attack.effects[0].power = 'known.lingxiao.skill.triple'),
      (f) => (f.attack.effects[0].power = 'fact.strength'),
      (f) =>
        Object.assign(f.attack, { costHp: ASSISTANT_GROWTH.physical[5].maxHp }),
      (f) => Object.assign(f.attack, { costMp: 'skillLevel' }),
      (f) => Object.assign(f.attack, { resourceCosts: [] }),
      (f) => Object.assign(f.attack.targeting, { requireOwnedPet: true }),
      (f) => (f.attack.effects[0].power = 'resource.absent'),
      (f) => (f.attack.effects[0].power = 'paidBarrier.absent'),
      (f) => (f.first.rules[0].id = f.first.rules[1].id),
      (f) => f.roster.weekly.fallback.pop(),
      (f) => (f.first.rules[0].enabled = false),
      (f) => (f.first.rules[0].action.skillId = 'assistant.skill.missing'),
      (f) => (f.first.rules[0].target.scope.relation = 'ally'),
    ];
    for (const change of changes) {
      const f = fixture();
      change(f);
      expect(
        () => compileAssistantModel(f.roster, f.library),
        String(change),
      ).toThrow();
    }
  });
});
