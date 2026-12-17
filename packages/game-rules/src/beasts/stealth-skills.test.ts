import { statusesOf } from '@daoyou/combat-core/units';
import { CommandType, EventType, TargetMode } from '@daoyou/combat-core/enums';
import { createBattle, restoreBattle } from '@daoyou/combat-core/session';
import { BEAST_SKILLS, BEAST_STATUS_DEFS } from '@daoyou/game-content/beasts';
import { YOUDU_V6_DEFINITION } from '@daoyou/game-content/sects/youdu';
import { COMBAT_V6_SEAL_CURVE_TRAINING_VERSIONS } from '@daoyou/game-domain/combat';
import { expect, it } from 'vitest';
import { validateArenaCommand } from '../combat/arena.js';
import { createDaoyouRuleset } from '../combat/daoyou/index.js';
const ruleset = createDaoyouRuleset({
  formulas: {
    normalAttackHitChance: () => 1,
    physicalFluctuationMin: 1,
    physicalFluctuationMax: 1,
    fluctuationMin: 1,
    fluctuationMax: 1,
    defendPhysicalFactor: 1,
    baseDamage: () => 100,
  },
});
function input(
  stealth = 'beast.stealth',
  perception: string[] = [],
  reserve = false,
  seed = 1,
) {
  return {
    seed,
    versions: COMBAT_V6_SEAL_CURVE_TRAINING_VERSIONS,
    ruleset,
    skills: BEAST_SKILLS,
    statusDefs: [...BEAST_STATUS_DEFS, ...YOUDU_V6_DEFINITION.statuses],
    units: [
      {
        id: 'pet',
        name: '灵兽',
        side: 0 as const,
        kind: 'pet' as const,
        ownerId: 'owner',
        benched: reserve,
        passives: [stealth],
        skills: ['beast.spirit-flame'],
        attrs: { hp: 1000, mp: 100, maxMp: 100, speed: 100 },
      },
      {
        id: 'owner',
        name: '主人',
        side: 0 as const,
        kind: 'player' as const,
        attrs: { hp: 1000, speed: 80 },
      },
      {
        id: 'enemy',
        name: '敌人',
        side: 1 as const,
        kind: 'npc' as const,
        level: 60,
        passives: perception,
        skills: ['beast.spirit-flame', 'beast.thunderstorm'],
        attrs: { hp: 10000, mp: 1000, speed: 1 },
      },
    ],
  };
}
function defend(b: ReturnType<typeof createBattle>) {
  for (const u of b.snapshot().units)
    if (!u.flags.benched && !u.flags.dead)
      b.submit(u.id, { type: CommandType.Defend });
  b.lockAndResolve();
}
it('隐身计入入场回合，禁法与物理代价随之结束', () => {
  for (const [id, min, max, damage] of [
    ['beast.stealth', 2, 3, 80],
    ['beast.advanced-stealth', 3, 5, 85],
  ] as const) {
    const b = createBattle(input(id));
    const duration = statusesOf(b.unit('pet'))[0].remainingRounds;
    expect(duration).toBeGreaterThanOrEqual(min);
    expect(duration).toBeLessThanOrEqual(max);
    expect(b.queryCommands('pet').skills[0].canExecuteNow).toBe(false);
    b.submit('pet', { type: CommandType.Attack, target: 'enemy' });
    b.submit('owner', { type: CommandType.Defend });
    b.submit('enemy', { type: CommandType.Defend });
    b.lockAndResolve();
    expect(b.unit('enemy').attrs.hp).toBe(10000 - damage);
    for (let i = 1; i < duration; i++) defend(b);
    expect(statusesOf(b.unit('pet'))).toHaveLength(0);
    expect(b.queryCommands('pet').skills[0].canExecuteNow).toBe(true);
  }
});

it('竞技场允许点选隐身灵兽，普通攻击和单法在出手时转向主人', () => {
  for (const command of [
    { type: CommandType.Attack, target: 'pet' },
    { type: CommandType.Skill, skillId: 'beast.spirit-flame', targets: ['pet'] },
  ]) {
    const data = input();
    const b = createBattle({ ...data, units: data.units.map(u => u.id === 'enemy' ? { ...u, kind: 'player' } : u) });
    validateArenaCommand(b, 'enemy', command);
    b.submit('enemy', command);
    b.lockAndResolve();
    expect(b.log()).toContainEqual({ type: EventType.Retarget, unitId: 'enemy', from: 'pet', to: 'owner' });
    expect(b.unit('pet').attrs.hp).toBe(1000);
    expect(b.unit('owner').attrs.hp).toBe(900);
  }
});

it.each(['beast.perception', 'beast.advanced-perception', 'youdu.status.insight'])('%s 在出手时看破隐身，群攻命中原目标', reveal => {
  const b = createBattle(input('beast.advanced-stealth', reveal.startsWith('beast.') ? [reveal] : []));
  expect(b.queryCommands('enemy', 'preselect').attackTargetIds).toContain('pet');
  b.submit('enemy', { type: CommandType.Skill, skillId: 'beast.thunderstorm', targets: ['pet'] });
  if (reveal === 'youdu.status.insight') b.applyStatus('enemy', reveal, 3);
  b.lockAndResolve();
  expect(b.unit('pet').attrs.hp).toBe(900);
  expect(b.unit('owner').attrs.hp).toBe(900);
});

it('群法选敌的各类目标模式均不能绕过隐身', () => {
  for (const mode of Object.values(TargetMode)) {
    const data = input();
    data.skills = data.skills.map((skill) =>
      skill.id === 'beast.thunderstorm'
        ? { ...skill, targeting: { ...skill.targeting, mode, count: 2 } }
        : skill,
    );
    const b = createBattle(data);
    expect(
      b
        .queryCommands('enemy')
        .skills.find((s) => s.skillId === 'beast.thunderstorm')!
        .selectableTargetIds,
    ).toEqual(['owner']);
    b.submit('enemy', {
      type: CommandType.Skill,
      skillId: 'beast.thunderstorm',
      targets: ['pet', 'owner'],
    });
    b.submit('pet', { type: CommandType.Defend });
    b.submit('owner', { type: CommandType.Defend });
    b.lockAndResolve();
    expect(b.unit('pet').attrs.hp).toBe(1000);
    expect(b.unit('owner').attrs.hp).toBe(900);
  }
});

it('后备首次召出才隐身，召回再出战不重复触发，恢复快照不重抽', () => {
  const data = input('beast.stealth', [], true);
  const b = createBattle(data);
  expect(statusesOf(b.unit('pet'))).toHaveLength(0);
  b.submit('owner', { type: CommandType.Summon, petId: 'pet' });
  b.submit('enemy', { type: CommandType.Defend });
  b.lockAndResolve();
  expect(statusesOf(b.unit('pet'))).toHaveLength(1);
  const restored = restoreBattle(data, b.snapshot(), b.log());
  expect(restored.snapshot()).toEqual(b.snapshot());
  expect(restored.log()).toEqual(b.log());
  for (const session of [b, restored]) {
    session.submit('owner', { type: CommandType.Recall });
    session.submit('pet', { type: CommandType.Defend });
    session.submit('enemy', { type: CommandType.Defend });
    session.lockAndResolve();
    session.submit('owner', { type: CommandType.Summon, petId: 'pet' });
    session.submit('enemy', { type: CommandType.Defend });
    session.lockAndResolve();
    expect(statusesOf(session.unit('pet'))).toHaveLength(0);
    expect(
      session
        .log()
        .filter(
          (e) => e.type === EventType.StatusApplied && e.unitId === 'pet',
        ),
    ).toHaveLength(1);
  }
  expect(restored.snapshot()).toEqual(b.snapshot());
});
