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
          ASSISTANT_PACK.characters.find((c) => c.id === id)!.activeSkillIds,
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
      input.units[0].attrs.hp = 450;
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
  it('法攻按敌人数切换，群攻最多三人，圣皇经实际减少一成耗蓝', () => {
    for (const n of [1, 2, 4]) {
      const host = hostFor(trial(['magical'], n));
      round(host);
      expect(command(host, 'magical')).toEqual(
        cast(n === 1 ? 'fire_seed' : 'vermilion'),
      );
      expect(
        host.state.units.filter((u) => u.side === 1 && u.attrs.hp < 1000),
      ).toHaveLength(Math.min(n, 3));
      const mage = unit(host, samples.magical);
      expect(mage.attrs.maxMp - mage.attrs.mp).toBe(n === 1 ? 9 : 27);
    }
  });
  it('低于六成或有两人受伤时治疗，轮末回复五点法力', () => {
    for (const [hp, self, heal] of [
      [599, 829, true],
      [600, 829, false],
      [800, 800, true],
    ] as const) {
      const input = trial(['healer']);
      input.units[0].attrs.hp = hp;
      input.units.at(-1)!.attrs.hp = self;
      const host = hostFor(input);
      round(host);
      const medic = unit(host, samples.healer);
      expect(medic.attrs.maxMp - medic.attrs.mp).toBe(heal ? 15 : 0);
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
  it('保护五成半血的队友，不重复加盾，转为雷音八式降攻', () => {
    const input = trial(['defender']);
    input.units[0].attrs.hp = 550;
    const host = hostFor(input);
    round(host);
    expect(barriersOf(unit(host, 'leader'))).toHaveLength(1);
    round(host);
    expect(command(host, 'defender')).toEqual(cast('thunder_fist'));
    expect(effectiveAttrs(unit(host, 'foe0')).physicalAtk).toBe(95);
  });
});
