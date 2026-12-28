import {
  barriersOf,
  effectiveAttrs,
  statusesOf,
} from '@daoyou/combat-core/units';
import { ASSISTANT_PACK } from '@daoyou/game-content/combat/assistants';
import { ASSISTANT_ROLES } from '@daoyou/game-domain/assistants';
import { describe, expect, it } from 'vitest';
import {
  command,
  hostFor,
  round,
  samples,
  trial,
} from './assistant-build-fixtures.js';
import { projectAssistant, withAssistants } from './assistants.js';
import { DungeonHost } from './dungeon/host.js';

function unit(host: DungeonHost, id: string) {
  return host.state.units.find((u) => u.id === id)!;
}
const cast = (key: string) =>
  expect.objectContaining({ type: 'skill', skillId: `assistant.skill.${key}` });

describe('独立助战入场与恢复', () => {
  it('六职责代表全境界使用正式名册神通，最低境界均能行动', () => {
    for (const role of ASSISTANT_ROLES) {
      const id = samples[role];
      for (let level = 5; level <= 180; level += 5) {
        const { unit: u, strategy } = projectAssistant(level, id, 3);
        expect(u).toMatchObject({
          id,
          level,
          kind: 'player',
          side: 0,
          slot: 3,
        });
        expect(u.ownerId).toBeUndefined();
        expect(u.tags).toBeUndefined();
        expect(u.resources).toBeUndefined();
        expect(u.skills).toEqual(
          ASSISTANT_PACK.characters
            .find((c) => c.id === id)!
            .activeSkillIds.filter(
              (key) => (ASSISTANT_PACK.growth[key]?.unlockLevel ?? 0) <= level,
            ),
        );
        expect(u.passives).toHaveLength(1);
        const ids = [...u.skills!, ...u.passives!];
        expect(u.skillLevels).toEqual(
          Object.fromEntries(ids.map((k) => [k, level])),
        );
        expect(u.skillOverrides?.map((s) => s.id).sort()).toEqual(ids.sort());
        expect(u.skillOverrides?.every((s) => Object.isFrozen(s))).toBe(true);
        expect(strategy).toMatchObject({
          pathId: id,
          plan: {
            character: { mode: 'custom', fallback: { type: 'attack' } },
            beasts: { common: { mode: 'defend' } },
          },
        });
      }
      const input = trial([null, null, role], 2, 5);
      input.units[0].attrs.hp = 400;
      const host = hostFor(input);
      round(host);
      expect(command(host, role)?.type, role).toBe('skill');
      expect(unit(host, id).attrs.mp).toBeLessThan(unit(host, id).attrs.maxMp);
    }
  });
  it('共用定义去重、拒绝冲突及重复人物，稀疏席位保持独立', () => {
    const input = trial([]);
    input.skills = [
      ...projectAssistant(15, samples.physical).unit.skillOverrides!,
    ];
    const pair = withAssistants(input, [
      samples.physical,
      null,
      samples.magical,
    ]);
    expect(pair.skills).toHaveLength(6);
    expect(pair.statusDefs).toEqual([]);
    expect(pair.units.filter((u) => u.side === 0).map((u) => u.slot)).toEqual([
      0, 1, 3,
    ]);
    expect(() =>
      withAssistants(input, [samples.physical, samples.physical]),
    ).toThrow(/重复/);
    expect(() =>
      withAssistants(
        { ...input, skills: [{ ...pair.skills![0], costMp: 1 }] },
        [samples.physical],
      ),
    ).toThrow(/技能定义冲突/);
    expect(trial(['control']).statusDefs?.map((s) => s.id)).toEqual([
      'assistant.status.silence',
    ]);
  });
  it('无法手动指挥，真人预选不影响决策，序列化恢复后战报一致', () => {
    const input = trial(['physical', 'healer', 'support'], 2);
    const play = (target: string) => {
      const host = hostFor(input);
      expect(host.controlledCommandOptions().map((o) => o.unitId)).toEqual([
        'leader',
      ]);
      expect(() => host.submit(samples.physical, { type: 'defend' })).toThrow();
      host.submit('leader', { type: 'attack', target });
      host.resolveRound();
      return host;
    };
    const host = play('foe0');
    const other = play('foe1');
    for (const role of ['physical', 'healer', 'support'] as const)
      expect(command(host, role)).toEqual(command(other, role));
    const snap: ReturnType<DungeonHost['runtimeSnapshot']> = JSON.parse(
      JSON.stringify(host.runtimeSnapshot()),
    );
    const restored = new DungeonHost(snap, snap);
    expect(round(host)).toEqual(round(restored));
    expect(host.trace().rounds).toEqual(restored.trace().rounds);
  });
});

/** 用冻结敌方方案锁定受击者，比较相同种子下有无被动的结算。 */
function incoming(
  role: 'support' | 'defender' | 'control' | 'physical',
  kind: 'physical' | 'spell' | 'seal',
  passive: boolean,
  seed = 17,
) {
  const input = trial([role]);
  input.seed = seed;
  const target = input.units.at(-1)!;
  if (!passive) target.passives = [];
  const foe = input.units[1];
  Object.assign(foe.attrs, { physicalAtk: 220, magicAtk: 220, speed: 300 });
  const id = 'trial.cast';
  foe.skills = [id];
  foe.skillLevels = { [id]: 15 };
  input.skills!.push(
    kind === 'seal'
      ? {
          ...projectAssistant(15, samples.control).unit.skillOverrides!.find(
            (s) => s.id === 'assistant.skill.needle',
          )!,
          id,
          cooldownRounds: undefined,
        }
      : {
          id,
          name: '试击',
          tags: [kind],
          targeting: { side: 'enemy', count: 1 },
          effects: [{ type: 'strike', kind, power: 20 }],
        },
  );
  if (kind === 'seal' && role !== 'control')
    input.statusDefs!.push(...projectAssistant(15, samples.control).statusDefs);
  input.enemyPlans.foe0 = {
    version: 1,
    bindings: { victim: target.id! },
    actions: [
      { priority: 1, skill: id, target: { side: 'enemy', binding: 'victim' } },
    ],
  };
  const host = hostFor(input);
  round(host);
  return host;
}

describe('独立助战实际回合', () => {
  it('大衍诀只减法伤，招架只减首次物理伤害', () => {
    for (const role of ['support', 'defender'] as const) {
      const id = samples[role];
      const kind = role === 'support' ? 'spell' : 'physical';
      const a = incoming(role, kind, true),
        b = incoming(role, kind, false);
      const hp = (host: DungeonHost) => unit(host, id).attrs.hp;
      const gap = hp(a) - hp(b);
      expect(gap, role).toBeGreaterThan(0);
      round(a);
      round(b);
      if (role === 'defender') expect(hp(a) - hp(b)).toBe(gap);
      else expect(hp(a) - hp(b)).toBeGreaterThan(gap);
      const other = kind === 'spell' ? 'physical' : 'spell';
      expect(hp(incoming(role, other, true))).toBe(
        hp(incoming(role, other, false)),
      );
    }
  });
  it('天魔造化功降低受封概率，禁术中退回普攻', () => {
    const sealed = (host: DungeonHost) =>
      statusesOf(unit(host, samples.control)).some(
        (s) => s.id === 'assistant.status.silence',
      );
    let resisted = 0;
    for (let seed = 1; seed <= 64; seed++) {
      const without = sealed(incoming('control', 'seal', false, seed));
      const withPassive = sealed(incoming('control', 'seal', true, seed));
      if (withPassive) expect(without).toBe(true);
      if (without && !withPassive) resisted++;
    }
    expect(resisted).toBeGreaterThan(0);
    const host = incoming('physical', 'seal', true);
    expect(
      statusesOf(unit(host, samples.physical)).some(
        (s) => s.id === 'assistant.status.silence',
      ),
    ).toBe(true);
    round(host);
    expect(command(host, 'physical')).toMatchObject({ type: 'attack' });
  });
  it('剑图只在四成以下增伤，同种子同一剑履山河对比', () => {
    function damage(hp: number, passive: boolean) {
      const input = trial(['physical']);
      input.units[1].attrs.hp = hp;
      if (!passive) input.units.at(-1)!.passives = [];
      const host = hostFor(input);
      round(host);
      expect(command(host, 'physical')).toEqual(cast('mountains'));
      return hp - unit(host, 'foe0').attrs.hp;
    }
    expect(damage(399, true)).toBeGreaterThan(damage(399, false));
    expect(damage(400, true)).toBe(damage(400, false));
  });
  it('预选目标被领队击倒后转火剩余站立敌人', () => {
    const input = trial(['physical'], 2);
    Object.assign(input.units[0].attrs, {
      speed: 500,
      physicalAtk: 500,
      hit: 1000,
    });
    input.units[1].attrs.hp = 1;
    const host = hostFor(input);
    host.submit('leader', { type: 'attack', target: 'foe0' });
    host.resolveRound();
    expect(command(host, 'physical')).toMatchObject({ targets: ['foe0'] });
    expect(unit(host, 'foe0').attrs.hp).toBe(0);
    expect(unit(host, 'foe1').attrs.hp).toBeLessThan(1000);
  });
  it('旧策略版本恢复走通用兜底，不执行过期的强制防御规则', () => {
    const snap = hostFor(trial(['physical'])).runtimeSnapshot();
    const policy =
      snap.input.assistantStrategies![samples.physical].plan!.character;
    policy.rules = [
      {
        id: 'guard',
        enabled: true,
        when: { always: true },
        action: { type: 'defend' },
      },
    ];
    const current = new DungeonHost(snap, snap);
    round(current);
    expect(command(current, 'physical')).toMatchObject({ type: 'defend' });
    snap.state.versions.autoPolicyVersion = 'combat_auto_rules_v22';
    const old = new DungeonHost(snap, snap);
    round(old);
    expect(command(old, 'physical')?.type).toMatch(/^(attack|skill)$/);
  });
  it('39.9% 重击，40% 元气运剑，独敌直接重击，冷却降级，无蓝普攻', () => {
    for (const [hp, n, expected] of [
      [399, 2, 'mountains'],
      [400, 2, 'qi_sword'],
      [1000, 1, 'mountains'],
    ] as const) {
      const input = trial(['physical'], n);
      input.units[1].attrs.hp = hp;
      const host = hostFor(input);
      round(host);
      expect(command(host, 'physical')).toEqual(cast(expected));
      expect(unit(host, 'foe0').attrs.hp).toBeLessThan(hp);
      if (n === 1) {
        round(host);
        expect(command(host, 'physical')).toEqual(cast('qi_sword'));
      }
    }
    const input = trial(['physical']);
    input.units.at(-1)!.attrs.mp = 0;
    const host = hostFor(input);
    round(host);
    expect(command(host, 'physical')).toMatchObject({ type: 'attack' });
  });
  it('炼气群攻最多 2 人，按实际选中人数付费', () => {
    for (const n of [1, 2, 4]) {
      const host = hostFor(trial(['magical'], n));
      round(host);
      expect(command(host, 'magical')).toEqual(
        cast(n === 1 ? 'fire_seed' : 'vermilion'),
      );
      expect(
        host.state.units.filter((u) => u.side === 1 && u.attrs.hp < 1000),
      ).toHaveLength(Math.min(n, 2));
      const mage = unit(host, samples.magical);
      expect(mage.attrs.maxMp - mage.attrs.mp).toBe(50 * Math.min(n, 2));
    }
  });
  it('药师按 60% 单救、80% 双救，按实际人数扣费', () => {
    for (const [hp, self, heal] of [
      [599, 829, true],
      [600, 829, true],
      [601, 829, false],
      [800, 650, true],
    ] as const) {
      const input = trial(['healer']);
      input.units[0].attrs.hp = hp;
      input.units.at(-1)!.attrs.hp = self;
      const host = hostFor(input);
      round(host);
      const medic = unit(host, samples.healer);
      expect(medic.attrs.maxMp - medic.attrs.mp).toBe(
        heal ? (self < 829 ? 200 : 100) : 50,
      );
      expect(unit(host, 'leader').attrs.hp > hp).toBe(heal);
      if (self < 829) expect(medic.attrs.hp).toBeGreaterThan(self);
    }
  });
  it('领队倒地时无需代发指令，救起后仍只控制领队', () => {
    const snap = hostFor(trial(['healer'])).runtimeSnapshot();
    const down = snap.state.units.find((u) => u.id === 'leader')!;
    down.attrs.hp = 0;
    down.flags.downed = true;
    const host = new DungeonHost(snap, snap);
    host.resolveRound();
    expect(command(host, 'healer')).toMatchObject({
      skillId: 'assistant.skill.rescue',
      targets: ['leader'],
    });
    expect(unit(host, 'leader').attrs.hp).toBe(300);
    expect(host.controlledCommandOptions().map((o) => o.unitId)).toEqual([
      'leader',
    ]);
    round(host);
    expect(command(host, 'healer')).toEqual(cast('remedy'));
  });
  it('倒地优先复活，获救助战下一轮恢复自动行动', () => {
    const snap = hostFor(trial(['physical', 'healer'])).runtimeSnapshot();
    const down = snap.state.units.find((u) => u.id === samples.physical)!;
    down.attrs.hp = 0;
    down.flags.downed = true;
    const host = new DungeonHost(snap, snap);
    round(host);
    expect(command(host, 'healer')).toEqual(cast('rescue'));
    expect(unit(host, down.id).attrs.hp).toBeGreaterThan(0);
    round(host);
    expect(command(host, 'physical')).toEqual(cast('mountains'));
  });
  it('单封后改用低耗攻击', () => {
    const host = hostFor(trial(['control']));
    round(host);
    expect(command(host, 'control')).toEqual(cast('needle'));
    expect(
      statusesOf(unit(host, 'foe0')).some(
        (s) => s.id === 'assistant.status.silence',
      ),
    ).toBe(true);
    round(host);
    expect(command(host, 'control')).toEqual(cast('thread'));
  });
  it('先削弱高血敌人物防，已覆盖时改用群攻', () => {
    const input = trial(['support'], 2);
    input.units[1].attrs.hp = 800;
    const host = hostFor(input);
    round(host);
    expect(command(host, 'support')).toMatchObject({ targets: ['foe1'] });
    expect(effectiveAttrs(unit(host, 'foe1')).physicalDef).toBe(35);
    round(host);
    expect(effectiveAttrs(unit(host, 'foe0')).physicalDef).toBe(35);
    round(host);
    expect(command(host, 'support')).toEqual(cast('puppets'));
  });
  it('保护 40% 气血的队友，不重复加盾，转为雷音八式降攻', () => {
    const input = trial(['defender']);
    input.units[0].attrs.hp = 400;
    const host = hostFor(input);
    round(host);
    expect(barriersOf(unit(host, 'leader'))).toHaveLength(1);
    round(host);
    expect(command(host, 'defender')).toEqual(cast('thunder_fist'));
    expect(effectiveAttrs(unit(host, 'foe0')).physicalAtk).toBe(95);
  });
});

describe('分境神通与救援预算', () => {
  it('朱雀真火按实际目标分灵，法力缩编和相同敌数结算一致', () => {
    function burst(level: number, enemies: number, mp: number, passive = true) {
      const input = trial(['magical'], enemies, level);
      const mage = input.units.at(-1)!;
      mage.attrs.mp = mp;
      if (!passive) mage.passives = [];
      const host = hostFor(input);
      round(host);
      const hits = host.state.units.filter(
        (u) => u.side === 1 && u.attrs.hp < 1000,
      );
      expect(mp - unit(host, samples.magical).attrs.mp).toBe(hits.length * 50);
      return hits.map((u) => 1000 - u.attrs.hp);
    }
    // 固定种子 17，含首轮圣皇经。5、6 人均触及 50% 分灵下限。
    expect(burst(65, 4, 300)).toEqual([453, 451, 480, 469]);
    const four = burst(105, 4, 300);
    expect(four).toEqual([721, 720, 764, 747]);
    expect(burst(105, 6, 200)).toEqual(four);
    expect(burst(105, 4, 300, false)).toEqual([601, 600, 637, 623]);
    const six = burst(105, 6, 300);
    expect(six).toEqual([602, 600, 637, 624, 632, 608]);
    expect(burst(105, 5, 300)).toEqual(six.slice(0, 5));
  });
  it('修罗圣火按实际人数分灵，每次只支付 1 次气血', () => {
    function cast(count: number) {
      const id = 'assistant.xuangu';
      const host = hostFor(withAssistants(trial([], count, 45), [id]));
      round(host);
      const { hp, maxHp, mp, maxMp } = unit(host, id).attrs;
      expect(maxHp - hp).toBe(Math.floor(maxHp * 0.12));
      expect(maxMp - mp).toBe(50 * count);
      return 1000 - unit(host, 'foe0').attrs.hp;
    }
    const two = cast(2),
      three = cast(3);
    expect(two).toBeGreaterThan(three);
    expect(Math.abs(two * 0.875 - three)).toBeLessThanOrEqual(2);
  });
  it.each([
    [5, 2],
    [40, 2],
    [45, 3],
    [65, 4],
    [85, 5],
    [105, 6],
    [180, 6],
  ])('等级 %i 的朱雀真火人数、威力与实扣一致', (level, count) => {
    const input = trial(['magical'], 6, level);
    const mage = input.units.at(-1)!;
    const skill = mage.skillOverrides!.find(
      (s) => s.id === 'assistant.skill.vermilion',
    )!;
    expect(skill.description).toContain(`至多 ${count} 个`);
    expect(skill.description).toContain('基础威力为 100%');
    expect(skill.splash).toEqual({ perTarget: 0.1, floor: 0.5 });
    expect(skill.effects[0]).toMatchObject({ coeff: 1 });
    const host = hostFor(input);
    round(host);
    expect(
      host.state.units.filter((u) => u.side === 1 && u.attrs.hp < 1000),
    ).toHaveLength(count);
    const a = unit(host, samples.magical).attrs;
    expect(a.maxMp - a.mp).toBe(50 * count);
  });
  it('朱雀真火按可支付范围缩小，低于门槛改用单攻，圣皇经只增强首轮', () => {
    for (const [mp, spent] of [
      [199, 50],
      [200, 200],
      [249, 200],
      [250, 250],
    ]) {
      const input = trial(['magical'], 5, 85);
      input.units.at(-1)!.attrs.mp = mp;
      const host = hostFor(input);
      round(host);
      expect(unit(host, samples.magical).attrs.mp).toBe(mp - spent);
    }
    function attacks(passive: boolean) {
      const input = trial(['magical']);
      if (!passive) input.units.at(-1)!.passives = [];
      const host = hostFor(input);
      round(host);
      const after = unit(host, 'foe0').attrs.hp;
      round(host);
      return [1000 - after, after - unit(host, 'foe0').attrs.hp];
    }
    const boosted = attacks(true),
      normal = attacks(false);
    expect(boosted[0]).toBeGreaterThan(normal[0]);
    expect(boosted[1]).toBe(normal[1]);
  });
  it('药师限制治疗人数保留复活法力，危急时释放预留且只为危急目标追加治疗', () => {
    for (const [hp, mp, spent, healed] of [
      [300, 200, 200, 129],
      [301, 249, 50, 0],
      [301, 250, 100, 99],
      [400, 350, 200, 99],
    ]) {
      const input = trial(['healer']);
      input.units[0].attrs.hp = hp;
      Object.assign(input.units.at(-1)!.attrs, { hp: 600, mp });
      const host = hostFor(input);
      round(host);
      const medic = unit(host, samples.healer);
      expect(medic.attrs.mp).toBe(mp - spent);
      expect(unit(host, 'leader').attrs.hp).toBe(hp + healed);
      expect(medic.attrs.hp).toBe(spent === 200 ? 699 : 600);
    }
  });
  it.each([
    ['xiaoyixian', 40, 'valley', 2],
    ['xiaoyixian', 45, 'valley', 3],
    ['xiaoyixian', 65, 'spring', 4],
    ['maye', 45, 'thunder_guard', 3],
    ['jiangtaixu', 40, 'pure_land', 2],
    ['jiangtaixu', 45, 'bloom', 3],
    ['jiangtaixu', 65, 'bloom', 4],
  ] as const)('%s 等级 %i 依境界群救', (key, level, skill, count) => {
    const id = `assistant.${key}`;
    const input = withAssistants(trial([], 1, level), [
      id,
      samples.physical,
      samples.control,
    ]);
    for (const u of input.units)
      if (u.side === 0) u.attrs.hp = Math.floor(u.attrs.maxHp! * 0.5);
    const host = hostFor(input);
    round(host);
    expect(
      host.trace().rounds[0].commands.find((c) => c.unitId === id)?.command,
    ).toMatchObject({ skillId: `assistant.skill.${skill}` });
    const caster = unit(host, id).attrs;
    expect(caster.maxMp - caster.mp).toBe(count * 100);
    expect(
      host.state.units.filter(
        (u) =>
          u.side === 0 &&
          (key === 'xiaoyixian'
            ? u.attrs.hp > u.attrs.maxHp * 0.5
            : barriersOf(u).length),
      ),
    ).toHaveLength(count);
  });
  it('聋子以泼墨成军攻击 2 个目标时分别施加凝霜', () => {
    const id = 'assistant.longzi';
    const input = withAssistants(trial([], 2), [id]);
    const snapshot = hostFor(input).runtimeSnapshot();
    snapshot.state.units.find((u) => u.id === id)!.cooldowns = {
      'assistant.skill.hell_scroll': 3,
    };
    const host = new DungeonHost(snapshot, snapshot);
    round(host);
    for (const foe of host.state.units.filter((u) => u.side === 1))
      expect(effectiveAttrs(foe).speed).toBeLessThan(foe.attrs.speed);
  });
});

it('同回合先加的单盾不会被后手群盾重复覆盖或收费', () => {
  const input = withAssistants(trial([], 1, 65), [
    'assistant.maye',
    'assistant.jiangtaixu',
    samples.physical,
  ]);
  for (const u of input.units)
    if (u.side === 0)
      u.attrs.hp = Math.floor(u.attrs.maxHp! * (u.id === 'leader' ? 0.3 : 0.6));
  input.units.find((u) => u.id === 'assistant.maye')!.attrs.speed = 999;
  const host = hostFor(input);
  round(host);
  expect(barriersOf(unit(host, 'leader')).map((b) => b.id)).toEqual([
    'assistant.barrier.dragons',
  ]);
  const attrs = unit(host, 'assistant.jiangtaixu').attrs;
  expect(attrs.maxMp - attrs.mp).toBe(300);
});
it('全员各阶段展示与实装一致，未到境界的神通仅供预览', () => {
  for (const c of ASSISTANT_PACK.characters)
    for (let level = 5; level <= 180; level += 5) {
      const { unit, behavior, previews } = projectAssistant(level, c.id);
      expect(behavior).not.toMatch(/[{}]/);
      expect([...unit.skills!, ...previews.map((s) => s.id)].sort()).toEqual(
        [...c.activeSkillIds].sort(),
      );
      for (const s of [...unit.skillOverrides!, ...previews])
        expect(s.description).not.toMatch(/[{}]|NaN|百分点|HP|MP/);
      for (const s of previews)
        expect(s.description).toMatch(/^(金丹|元婴)期可用/);
    }
});

it('玄骨选中圣火后先受击跌破一半气血，出手时不再支付圣火费用', () => {
  const id = 'assistant.xuangu';
  const input = withAssistants(trial([], 2), [id]);
  input.units.at(-1)!.attrs.hp = 380;
  const foe = input.units[1];
  foe.attrs.speed = 999;
  foe.skills = ['test.hit'];
  foe.skillLevels = { 'test.hit': 15 };
  input.skills!.push({
    id: 'test.hit',
    name: '试击',
    tags: ['spell'],
    targeting: { side: 'enemy', count: 1 },
    effects: [{ type: 'strike', kind: 'fixed', power: 50 }],
  });
  input.enemyPlans!.foe0 = {
    version: 1,
    bindings: { victim: id },
    actions: [
      {
        priority: 1,
        skill: 'test.hit',
        target: { side: 'enemy', binding: 'victim' },
      },
    ],
  };
  const host = hostFor(input);
  round(host);
  expect(
    host.trace().rounds[0].commands.find((c) => c.unitId === id)?.command,
  ).toEqual(cast('asura'));
  const { attrs } = unit(host, id);
  expect(attrs.hp).toBe(330);
  expect(attrs.mp).toBe(attrs.maxMp);
});
