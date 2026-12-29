import type { StatusDef } from '@daoyou/combat-core/types';
import {
  appendStatusInstance,
  barriersOf,
  emptyStatusMods,
  statusesOf,
} from '@daoyou/combat-core/units';
import { ASSISTANT_PACK } from '@daoyou/game-content/combat/assistants';
import type { EnemyBattleInput } from '@daoyou/game-domain/combat';
import { describe, expect, it } from 'vitest';
import { projectAssistant, withAssistants } from './assistants.js';
import { DUNGEON_VERSIONS, DungeonHost } from './dungeon/host.js';

const aid = (person: string) => 'assistant.' + person;
const skill = (key: string) => 'assistant.skill.' + key;
const get = (host: DungeonHost, id: string) =>
  host.state.units.find((u) => u.id === id)!;
const actor = (host: DungeonHost, key: string) => get(host, aid(key));
const order = (host: DungeonHost, key: string) =>
  host
    .trace()
    .rounds.at(-1)!
    .commands.find((c) => c.unitId === aid(key))?.command;
function advance(host: DungeonHost) {
  host.submitGroup(
    host
      .controlledCommandOptions()
      .map(({ unitId }) => ({ unitId, command: { type: 'defend' } })),
  );
  host.resolveRound();
}
function cast(host: DungeonHost, key: string, move: string) {
  advance(host);
  expect(order(host, key), key).toMatchObject({
    type: 'skill',
    skillId: skill(move),
  });
}
function setup(team: string[], count = 1, level = 65) {
  const attrs = {
    hp: 1000,
    maxHp: 1000,
    mp: 500,
    maxMp: 500,
    physicalAtk: 110,
    physicalDef: 50,
    magicAtk: 110,
    magicDef: 50,
    speed: 10,
  };
  const base: EnemyBattleInput = {
    versions: { ...DUNGEON_VERSIONS },
    seed: 17,
    units: [
      {
        id: 'leader',
        name: '领队',
        kind: 'player',
        side: 0,
        slot: 0,
        level,
        attrs: { ...attrs },
      },
    ],
    enemyPlans: {},
    enemySources: {},
  };
  for (let slot = 0; slot < count; slot++) {
    const id = `foe${slot}`;
    base.units.push({
      id,
      name: '试阵敌',
      kind: 'npc',
      side: 1,
      slot,
      level,
      attrs: { ...attrs },
    });
    base.enemyPlans[id] = {
      version: 1,
      bindings: {},
      actions: [{ priority: 1, defend: true, target: { side: 'self' } }],
    };
  }
  const input = withAssistants(base, team.map(aid));
  for (const u of input.units.filter((u) => u.side === 1)) {
    Object.assign(u.attrs, {
      maxHp: 50000,
      hp: 50000,
      physicalAtk: 1465,
      magicAtk: 1031,
      physicalDef: 265,
      magicDef: 215,
      speed: 157,
    });
  }
  return input;
}
function hostFor(input: EnemyBattleInput) {
  return new DungeonHost({
    version: 'dungeon-v6-v2',
    playerId: 'leader',
    input,
  });
}
type Scenario = {
  hp?: Record<string, number>;
  mp?: Record<string, number>;
  speed?: Record<string, number>;
};
function arena(
  names: string,
  count = 1,
  level = 65,
  { hp = {}, mp = {}, speed = {} }: Scenario = {},
) {
  const input = setup(names.split(' '), count, level);
  for (const u of input.units) {
    const key = u.id!.replace('assistant.', '');
    if (key in hp) u.attrs.hp = Math.floor((u.attrs.maxHp! * hp[key]) / 100);
    if (key in mp) u.attrs.mp = mp[key];
    if (key in speed) u.attrs.speed = speed[key];
  }
  return hostFor(input);
}
function marked(person: string, id: string, def: StatusDef) {
  const input = setup([person]);
  input.statusDefs!.push(def);
  const snapshot = hostFor(input).runtimeSnapshot();
  appendStatusInstance(
    snapshot.state.units.find((u) => u.id === id)!,
    {
      ...emptyStatusMods(),
      id: def.id,
      kind: def.kind,
      sourceId: 'foe0',
      remainingRounds: 4,
      appliedRound: 1,
      stacks: 1,
    },
  );
  return new DungeonHost(snapshot, snapshot);
}
const mark = {
  id: 'test.mark',
  kind: 'test.mark',
  name: '印记',
  dispellable: true,
};
const status = (host: DungeonHost, id: string, kind: string) =>
  statusesOf(get(host, id)).find((s) => s.kind === 'assistant_' + kind);

describe('名册投影与首轮决策', () => {
  it('59 主动和 36 被动覆盖全册，各境界的预览不会参加实战', () => {
    const { characters, skills } = ASSISTANT_PACK;
    expect(characters).toHaveLength(18);
    expect(skills.filter((s) => s.tags.includes('passive'))).toHaveLength(36);
    expect(skills).toHaveLength(95);
    for (const c of characters)
      for (let level = 5; level <= 180; level += 5) {
        const { unit, strategy, previews, behavior } = projectAssistant(
          level,
          c.id,
        );
        const unlocked = c.activeSkillIds.filter(
          (id) => (ASSISTANT_PACK.growth[id]?.unlockLevel ?? 0) <= level,
        );
        expect(unit.skills).toEqual(unlocked);
        expect(unit.passives).toEqual(c.passiveSkillIds);
        expect(previews.map((s) => s.id)).toEqual(
          c.activeSkillIds.filter((id) => !unlocked.includes(id)),
        );
        expect(
          new Set(
            strategy.plan!.character.rules.flatMap((r) =>
              r.action.type === 'skill' ? [r.action.skillId] : [],
            ),
          ),
        ).toEqual(new Set(unlocked));
        expect(behavior).not.toMatch(/[{}]/);
        for (const s of [...unit.skillOverrides!, ...previews])
          expect(s.description).not.toMatch(/[{}]/);
      }
  });
  it.each([
    ['sumuzhe', 'mountains', 'chart'],
    ['xuanyuan_jingcheng', 'snow_peak', 'weather'],
    ['nvzhanshen', 'knock', 'knock'],
    ['aliang', 'drinker', 'bamboo'],
    ['xuangu', 'soul_fire', 'asura'],
    ['huolinger', 'fire_seed', 'vermilion'],
    ['bingfeng', 'rift', 'winter'],
    ['qingshui', 'dragon', 'black_wind'],
    ['yaoshi', 'silver_dart', 'silver_dart'],
    ['xiaoyixian', 'powder', 'powder'],
    ['yuanyao', 'soul_wisp', 'soul_wisp'],
    ['sipopo', 'needle', 'needle'],
    ['qingyi_yuechan', 'reflection', 'reflection'],
    ['longzi', 'hell_scroll', 'hell_scroll'],
    ['dayan', 'joint', 'joint'],
    ['gaijiuyou', 'weapon', 'crossing'],
    ['maye', 'thunder_fist', 'thunder_fist'],
    ['jiangtaixu', 'battle_art', 'battle_art'],
  ])('%s 在独敌、群敌和枯蓝时选招', (key, single, many) => {
    for (const level of [5, 30, 45, 65, 105, 180]) {
      for (const n of [1, 4, 6]) {
        const h = arena(key, n, level);
        const before = actor(h, key).attrs.mp;
        cast(h, key, n === 1 ? single : many);
        expect(actor(h, key).attrs.mp).toBeLessThan(before);
        expect(actor(h, key).attrs.mp).toBeGreaterThanOrEqual(0);
      }
    }
    const h = arena(key, 1, 65, { mp: { [key]: 0 } });
    advance(h);
    expect(order(h, key)).toMatchObject({ type: 'attack' });
  });
});
describe('回合末持续伤害', () => {
  it.each([
    ['xiaoyixian', 'powder', '七彩毒粉', 2, [20000, 84]],
    ['xuangu', 'soul_fire', '玄魂阴火', 3, [30001]],
  ] as const)(
    '%s 按各目标气血上限结算，重施只刷新持续时间',
    (person, move, name, percent, amounts) => {
      for (const level of [5, 180]) {
        const input = setup([person], amounts.length, level);
        const foes = input.units.filter((u) => u.side === 1);
        foes.forEach((foe, i) => {
          const maxHp = i === 0 ? 1_000_037 : 4_240;
          Object.assign(foe.attrs, { maxHp, hp: Math.floor(maxHp * 0.8) });
        });
        const caster = input.units.find((u) => u.id === aid(person))!;
        // 低境只够施放一次，高境连续两次，随后普攻以观察自然到期。
        const casts = level === 5 ? 1 : 2;
        caster.attrs.mp =
          50 * amounts.length * casts + (person === 'xiaoyixian' ? 100 : 0);
        const description = caster.skillOverrides!.find(
          (s) => s.id === skill(move),
        )!.description;
        expect(description, name).toContain('气血上限 ' + percent + '%');
        expect(description).toContain('持续 2 回合');
        const h = hostFor(input);
        for (let turn = 1; turn <= casts + 2; turn++) {
          const before = h.trace().events.length;
          if (turn <= casts) cast(h, person, move);
          else advance(h);
          const ticks = h
            .trace()
            .events.slice(before)
            .flatMap((e) =>
              e.type === 'damage' &&
              e.kind === 'fixed' &&
              e.sourceId === aid(person)
                ? [[e.targetId, e.amount]]
                : [],
            );
          expect(ticks, name + ' 第 ' + turn + ' 回合').toEqual(
            turn <= casts + 1
              ? amounts.map((amount, i) => [foes[i].id, amount])
              : [],
          );
        }
      }
    },
  );
});

describe('比例减益与先后手', () => {
  it.each([
    ['maye', 1, 'weaken', 'physicalAtk', -117],
    ['gaijiuyou', 1, 'weaken', 'physicalAtk', -175],
    ['gaijiuyou', 4, 'discord', 'magicAtk', -61],
    ['nvzhanshen', 1, 'sunder', 'physicalDef', -21],
    ['dayan', 1, 'sunder', 'physicalDef', -31],
    ['bingfeng', 4, 'frost', 'speed', -15],
  ] as const)(
    '%s 对相同属性施加 %s 敌减益，不受等级限制',
    (name, n, kind, attr, delta) => {
      for (const level of [5, 180]) {
        const h = arena(name, n, level);
        advance(h);
        expect(status(h, 'foe0', kind)?.attrMods[attr]).toBe(delta);
      }
    },
  );
  it.each([true, false])('折锋同回合强弱覆盖，马王爷先手 %s', (first) => {
    const h = arena('maye gaijiuyou', 1, 65, {
      speed: { maye: first ? 999 : 1 },
    });
    advance(h);
    const debuff = () =>
      statusesOf(get(h, 'foe0')).filter((s) => s.kind === 'assistant_weaken');
    expect(debuff()).toHaveLength(1);
    expect(debuff()[0].attrMods.physicalAtk).toBe(-175);
    const remaining = debuff()[0].remainingRounds;
    advance(h);
    expect(debuff()[0].remainingRounds).toBe(remaining - 1);
    expect(debuff()[0].attrMods.physicalAtk).toBe(-175);
  });
  it('马王爷放过濒死敌人，重复折锋排除旧值并向下取整', () => {
    const input = setup(['maye'], 2);
    Object.assign(input.units[1].attrs, { hp: 10000, physicalAtk: 7 });
    const h = hostFor(input);
    advance(h);
    expect(status(h, 'foe1', 'weaken')?.attrMods.physicalAtk).toBe(-117);
    advance(h);
    expect(Math.abs(status(h, 'foe0', 'weaken')!.attrMods.physicalAtk!)).toBe(
      0,
    );
    const solo = arena('maye');
    for (let n = 0; n < 4; n++) {
      advance(solo);
      expect(status(solo, 'foe0', 'weaken')?.attrMods.physicalAtk).toBe(-117);
    }
  });
  it.each([
    ['qingyi_yuechan', 'azure', 'mirror', 'magicDef', -17],
    ['longzi', 'ink', 'frost', 'speed', -7],
  ] as const)('%s 遇免封首领直接攻击', (person, move, kind, attr, delta) => {
    const h = marked(person, 'foe0', { ...mark, immuneToSeal: true });
    cast(h, person, move);
    expect(status(h, 'foe0', kind)?.attrMods[attr]).toBe(delta);
  });
});

describe('主动强化与护持', () => {
  it.each([
    ['sumuzhe', 'chart', 'critRate', 0.1],
    ['aliang', 'draw', 'critRate', 0.12],
    ['huolinger', 'summon', 'magicAtk', 0.08],
    ['bingfeng', 'wings', 'speed', 0.12],
    ['qingshui', 'gale', 'spellCritRate', 0.1],
    ['nvzhanshen', 'banner', 'physicalAtk', 0.08],
  ] as const)('%s 强化只施加一次，冷却中回到原招', (key, move, attr, rate) => {
    const h = arena(key, key === 'sumuzhe' ? 2 : 1);
    if (key !== 'sumuzhe') advance(h);
    cast(h, key, move);
    const buff = status(h, aid(key), move)!;
    expect(buff.attrMods[attr]).toBe(
      attr.endsWith('Rate')
        ? rate
        : Math.floor(actor(h, key).attrs[attr] * rate),
    );
    expect(buff.remainingRounds).toBe(2);
    advance(h);
    expect(order(h, key)).not.toMatchObject({ skillId: skill(move) });
    expect(status(h, aid(key), move)?.remainingRounds).toBe(1);
    advance(h);
    expect(status(h, aid(key), move)).toBeUndefined();
  });
  it('老剑神收割优先于开图，黑风仙君收割优先于群攻', () => {
    for (const [key, move] of [
      ['sumuzhe', 'mountains'],
      ['qingshui', 'dragon'],
    ]) {
      const h = arena(key, 4, 65, { hp: { foe3: 25 } });
      cast(h, key, move);
      expect(get(h, 'foe3').attrs.hp).toBeLessThan(12500);
      expect(get(h, 'foe0').attrs.hp).toBe(50000);
    }
  });
  it('风雨书生半血自护，危急时改用群攻', () => {
    const h = arena('xuanyuan_jingcheng', 2, 65, {
      hp: { xuanyuan_jingcheng: 50 },
    });
    cast(h, 'xuanyuan_jingcheng', 'storm');
    expect(
      status(h, aid('xuanyuan_jingcheng'), 'storm')?.damageTakenPhysical,
    ).toBe(0.88);
    cast(
      arena('xuanyuan_jingcheng', 2, 65, { hp: { xuanyuan_jingcheng: 25 } }),
      'xuanyuan_jingcheng',
      'weather',
    );
  });
  it('极阴祖师半血时摄火自保，冷却时不用耗血群攻', () => {
    const h = arena('xuangu', 3, 65, { hp: { xuangu: 50 } });
    cast(h, 'xuangu', 'siphon');
    expect(barriersOf(actor(h, 'xuangu'))[0]?.current).toBe(
      Math.floor(actor(h, 'xuangu').attrs.maxHp * 0.1),
    );
    cast(h, 'xuangu', 'soul_fire');
  });
  it.each([
    ['maye', 'nine_dragons', 510],
    ['jiangtaixu', 'pure_land', 286],
    ['dayan', 'decoy', 120],
  ] as const)('%s 危急护盾与被动倍率', (key, move, amount) => {
    const h = arena(key, 1, 65, { hp: { leader: 30 } });
    cast(h, key, move);
    expect(barriersOf(get(h, 'leader'))[0]?.current).toBe(amount);
    advance(h);
    expect(order(h, key)).not.toMatchObject({ skillId: skill(move) });
  });
  it('替身傀与单盾同时决策时不重复扣费', () => {
    const h = arena('dayan maye', 1, 65, { hp: { leader: 25 } });
    advance(h);
    expect(barriersOf(get(h, 'leader'))).toHaveLength(1);
    expect(
      ['dayan', 'maye'].filter(
        (k) => actor(h, k).attrs.maxMp - actor(h, k).attrs.mp === 100,
      ),
    ).toHaveLength(1);
  });
  it('破甲后的引灵傀提升两位修士双攻', () => {
    const h = arena('dayan');
    cast(h, 'dayan', 'joint');
    cast(h, 'dayan', 'guide');
    for (const id of ['leader', aid('dayan')]) {
      const u = get(h, id);
      expect(status(h, id, 'guide')?.attrMods).toMatchObject({
        physicalAtk: Math.floor(u.attrs.physicalAtk * 0.06),
        magicAtk: Math.floor(u.attrs.magicAtk * 0.06),
      });
    }
  });
  it('两名半血者触发护道余音', () => {
    const h = arena('gaijiuyou', 2, 65, { hp: { leader: 50, gaijiuyou: 48 } });
    cast(h, 'gaijiuyou', 'song');
    for (const id of ['leader', aid('gaijiuyou')])
      expect(status(h, id, 'song')?.damageTakenSpell).toBe(0.9);
  });
});
describe('治疗、净化和封印决策', () => {
  it.each([
    ['yaoshi', 'antidote', 'leader', { category: 'dot' }],
    ['sipopo', 'shift', 'leader', { isSeal: true, category: 'control' }],
    ['gaijiuyou', 'interrupt', 'foe0', { category: 'buff' }],
  ] as const)('%s 只在存在可驱散目标时使用 %s', (key, move, id, flags) => {
    const h = marked(key, id, { ...mark, ...flags });
    cast(h, key, move);
    expect(statusesOf(get(h, id)).some((s) => s.id === mark.id)).toBe(false);
    const other = marked(key, id, { ...mark, ...flags, dispellable: false });
    advance(other);
    expect(order(other, key)).not.toMatchObject({ skillId: skill(move) });
  });
  it('同伴被封时月华保护未封者', () => {
    const h = marked('qingyi_yuechan', 'leader', {
      ...mark,
      isSeal: true,
      category: 'control',
    });
    cast(h, 'qingyi_yuechan', 'moonlight');
    expect(status(h, aid('qingyi_yuechan'), 'moonlight')).toBeDefined();
  });
  it('老聋子双封冷却时优先保护伤者', () => {
    const h = arena('longzi', 1, 65, { hp: { leader: 50 } });
    cast(h, 'longzi', 'hell_scroll');
    cast(h, 'longzi', 'scroll');
    expect(status(h, 'leader', 'scroll')?.damageTakenPhysical).toBe(0.88);
  });
  it('三人重伤仅需三份法力，未解锁万药回春时改用山谷伤药', () => {
    for (const level of [45, 65]) {
      const h = arena('xiaoyixian sumuzhe aliang', 1, level, {
        hp: { leader: 20, sumuzhe: 25, aliang: 30 },
        mp: { xiaoyixian: 300 },
      });
      cast(h, 'xiaoyixian', level === 45 ? 'valley' : 'spring');
      expect(actor(h, 'xiaoyixian').attrs.mp).toBe(0);
      expect(get(h, 'leader').attrs.hp).toBeGreaterThan(200);
    }
  });
  it('轻伤时药谷春生持续治疗，安魂灯提供护盾', () => {
    const h = arena('xiaoyixian', 1, 65, { hp: { leader: 70 } });
    cast(h, 'xiaoyixian', 'garden');
    advance(h);
    advance(h);
    expect(get(h, 'leader').attrs.hp).toBe(960);
    const lamp = arena('yuanyao', 1, 65, { hp: { leader: 70 } });
    cast(lamp, 'yuanyao', 'lamp');
    expect(barriersOf(get(lamp, 'leader'))[0]?.current).toBe(100);
  });
  it.each([
    ['yaoshi', 'rescue', 300],
    ['yuanyao', 'recall', 400],
  ] as const)('%s 领队倒地后还能自主施救', (key, move, hp) => {
    const snapshot = arena(key).runtimeSnapshot();
    const leader = snapshot.state.units.find((u) => u.id === 'leader')!;
    leader.attrs.hp = 0;
    leader.flags.downed = true;
    const h = new DungeonHost(snapshot, snapshot);
    cast(h, key, move);
    expect(get(h, 'leader').attrs.hp).toBe(hp);
  });
});

describe('双被动结算与资源边界', () => {
  it.each([
    ['sumuzhe', 'break_form', 'mountains'],
    ['aliang', 'hidden', 'drinker'],
    ['xuangu', 'erosion', 'soul_fire'],
    ['bingfeng', 'fissure', 'rift'],
    ['xiaoyixian', 'poison_body', 'powder'],
  ])('%s 在同种子单挑中确实忽视防御', (key, passive, move) => {
    function damage(enabled: boolean) {
      const input = setup([key]);
      const u = input.units.at(-1)!;
      if (!enabled)
        u.passives = u.passives!.filter(
          (p) => p !== 'assistant.passive.' + passive,
        );
      const h = hostFor(input);
      cast(h, key, move);
      return 50000 - get(h, 'foe0').attrs.hp;
    }
    expect(damage(true)).toBeGreaterThan(damage(false));
  });
  it.each([
    ['yaoshi', 'silver_dart', 150],
    ['yuanyao', 'soul_wisp', 150],
    ['xiaoyixian', 'powder', 100],
  ] as const)('%s 闲时按人数留蓝', (key, move, reserve) => {
    for (const count of [1, 2]) {
      const h = arena(key, count, 65, { mp: { [key]: reserve + 50 * count } });
      cast(h, key, move);
      expect(actor(h, key).attrs.mp).toBe(reserve);
      advance(h);
      expect(order(h, key)?.type).toBe('attack');
      expect(actor(h, key).attrs.mp).toBe(reserve);
    }
  });
  it.each([
    ['yaoshi', 'remedy', 30],
    ['yuanyao', 'soul_wood', 40],
  ] as const)('%s 急救被动只在限定血线上触发', (key, move, limit) => {
    function restored(p: number) {
      const h = arena(key, 1, 30, { hp: { leader: p } });
      cast(h, key, move);
      return get(h, 'leader').attrs.hp - p * 10;
    }
    expect(restored(limit)).toBeGreaterThan(restored(limit + 1));
  });
  it.each([
    ['maye', 'thunder_guard', 3],
    ['jiangtaixu', 'bloom', 4],
  ] as const)('%s 群盾遵守解锁境界、人数上限和实际费用', (key, move, cap) => {
    for (const level of [40, 45, 65]) {
      const h = arena(key + ' sumuzhe aliang', 1, level, {
        hp: { leader: 50, sumuzhe: 50, aliang: 50, [key]: 50 },
      });
      const before = actor(h, key).attrs.mp;
      advance(h);
      if (level === 40) {
        expect(order(h, key)).not.toMatchObject({ skillId: skill(move) });
        continue;
      }
      expect(order(h, key)).toMatchObject({ skillId: skill(move) });
      const n = Math.min(cap, Math.ceil(level / 20));
      expect(h.state.units.filter((u) => barriersOf(u).length)).toHaveLength(n);
      expect(before - actor(h, key).attrs.mp).toBe(n * 100);
    }
  });
  it.each([true, false])('同类破甲不相加，女战神先手 %s', (first) => {
    const h = arena('nvzhanshen dayan', 1, 65, {
      speed: { nvzhanshen: first ? 999 : 1 },
    });
    advance(h);
    const defs = statusesOf(get(h, 'foe0')).filter(
      (s) => s.kind === 'assistant_sunder',
    );
    expect(defs).toHaveLength(1);
    expect(defs[0].attrMods.physicalDef).toBe(-31);
  });
});

it('重压下领队倒地，老药师花掉最后的法力复活，枯蓝后不再施救', () => {
  const input = setup(['yaoshi', 'maye', 'sumuzhe']);
  const foe = input.units[1];
  const attack = 'trial.overwhelm';
  // 与元婴助战的防御修炼持平，维持重压场景的伤害。
  foe.attrs.attackCultivate = 15;
  foe.skills = [attack];
  foe.skillLevels = { [attack]: 65 };
  foe.attrs.speed = 1;
  input.skills!.push({
    id: attack,
    name: '重击',
    tags: ['physical'],
    targeting: { side: 'enemy', count: 1 },
    effects: [{ type: 'strike', kind: 'physical', power: 5000 }],
  });
  input.enemyPlans.foe0 = {
    version: 1,
    bindings: { leader: 'leader' },
    actions: [
      {
        priority: 1,
        skill: attack,
        target: { side: 'enemy', binding: 'leader' },
      },
    ],
  };
  input.units.find((u) => u.id === aid('yaoshi'))!.attrs.mp = 150;
  const h = hostFor(input);
  advance(h);
  expect(get(h, 'leader').flags.downed).toBe(true);
  expect(actor(h, 'yaoshi').attrs.mp).toBe(150);
  cast(h, 'yaoshi', 'rescue');
  expect(actor(h, 'yaoshi').attrs.mp).toBe(0);
  expect(get(h, 'leader').flags.downed).toBe(false);
  advance(h);
  expect(order(h, 'yaoshi')).toMatchObject({ type: 'attack' });
  // 新面板能支撑更久，持续核对耗尽法力后的行动直到战局结束。
  for (let i = 0; i < 30 && !h.finished; i++) {
    advance(h);
    expect(order(h, 'yaoshi')).not.toMatchObject({ skillId: skill('rescue') });
  }
  expect(h.state.result?.winner).toBe(1);
});
