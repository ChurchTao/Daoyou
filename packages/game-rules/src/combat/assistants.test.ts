import {
  ASSISTANT_PACK,
  loadAssistantPack,
} from '@daoyou/game-content/combat/assistants';
import { DALEIYIN_SKILL_ID } from '@daoyou/game-content/sects/daleiyin';
import { describe, expect, it } from 'vitest';
import { createExorcismHost, ExorcismHost } from '../dungeon/exorcism/host.js';
import {
  applyExorcismBattle,
  applyExorcismSupply,
  createExorcismRun,
} from '../dungeon/exorcism/state.js';
import { towerReferenceBuild } from '../tower/reference-fixtures.js';
import { projectAssistant, withAssistants } from './assistants.js';
import { createDungeonHost, DungeonHost } from './dungeon/host.js';

const three = ['assistant.qingfeng', 'assistant.huideng', 'assistant.mingjing'];
function encounter() {
  const player = towerReferenceBuild('daleiyin', '筑基', '中期');
  return createDungeonHost(
    player,
    { realm: '筑基', stage: '中期', template: 'elite', tier: 'normal' },
    17,
  ).runtimeSnapshot();
}

function defend(host: DungeonHost | ExorcismHost) {
  host.submitGroup(
    host
      .controlledCommandOptions()
      .map(({ unitId }) => ({ unitId, command: { type: 'defend' } })),
  );
  host.resolveRound();
}

describe('云游助战', () => {
  it('验证模板、宗门与 ID 引用', () => {
    const first = ASSISTANT_PACK.characters[0];
    for (const change of [
      { profile: 'missing' },
      { pathId: 'daleiyin.path.mercy' },
    ]) {
      expect(() =>
        loadAssistantPack({
          ...ASSISTANT_PACK,
          characters: [{ ...first, ...change }],
        }),
      ).toThrow();
    }
    expect(() =>
      loadAssistantPack({ ...ASSISTANT_PACK, characters: [first, first] }),
    ).toThrow(/重复/);
  });
  it('独行兼容旧快照；不接受重名、未知角色、重复组装或超编', () => {
    const { input } = encounter();
    expect(withAssistants(input, [null, null, null])).toBe(input);
    for (const ids of [
      [three[0], three[0]],
      ['missing'],
      [...three, 'assistant.jiyun'],
    ])
      expect(() => withAssistants(input, ids)).toThrow();
    expect(() => withAssistants(withAssistants(input, three), three)).toThrow();
    expect(input.units.some((u) => u.id?.startsWith('assistant.'))).toBe(false);
  });
  it('六种定位均能独立出手，空席不前移，助战不携带灵兽', () => {
    const source = encounter();
    for (const { id } of ASSISTANT_PACK.characters) {
      const input = withAssistants(source.input, [null, id]);
      expect(input.units).toHaveLength(source.input.units.length + 1);
      const host = new DungeonHost({ ...source, input });
      expect(host.state.units.find((u) => u.id === id)).toMatchObject({
        kind: 'player',
        side: 0,
        slot: 2,
      });
      defend(host);
      expect(host.trace().rounds[0].commands.some((c) => c.unitId === id)).toBe(
        true,
      );
    }
  });
  it('同宗同流派可受治疗，不允许真人对助战单独或成组下令', () => {
    const source = encounter();
    const input = withAssistants(source.input, three);
    const ally = input.units.find((u) => u.id === three[1])!;
    ally.attrs!.hp = 1;
    const host = new DungeonHost({ ...source, input });
    expect(host.controlledCommandOptions()).toHaveLength(2);
    expect(
      host
        .currentCommands(host.playerId)
        .skills.find((s) => s.skillId === DALEIYIN_SKILL_ID.Heal)
        ?.selectableTargetIds,
    ).toContain(three[1]);
    expect(() => host.submit(three[1], { type: 'defend' })).toThrow(
      /不由玩家控制/,
    );
    expect(() =>
      host.submitGroup([{ unitId: three[1], command: { type: 'defend' } }]),
    ).toThrow();
    defend(host);
    expect(
      host.trace().rounds[0].commands.filter((c) => three.includes(c.unitId)),
    ).toHaveLength(3);
  });
  it('真人逃跑成功时全队退场，恢复后不会留下无人可控的战局', () => {
    const source = encounter();
    const input = withAssistants(source.input, three);
    for (let seed = 1; seed <= 20; seed++) {
      const host = new DungeonHost({ ...source, input: { ...input, seed } });
      host.submitGroup(
        host.controlledCommandOptions().map(({ unitId }) => ({
          unitId,
          command:
            unitId === host.playerId ? { type: 'flee' } : { type: 'defend' },
        })),
      );
      host.resolveRound();
      const snapshot = host.runtimeSnapshot();
      if (
        !snapshot.state.units.find((u) => u.id === host.playerId)?.flags.escaped
      )
        continue;
      const restored = new DungeonHost(snapshot, snapshot);
      expect(restored.finished).toBe(true);
      expect(restored.trace().outcome).toBe('aborted');
      expect(
        restored.state.units
          .filter((u) => three.includes(u.id))
          .every((u) => u.flags.escaped),
      ).toBe(true);
      return;
    }
    throw new Error('未命中逃跑成功样本');
  });
  it.each([false, true])(
    '倒地真人预选可省略，但首发灵兽仍必须提交（助战 %s）',
    (assisted) => {
      const source = encounter();
      const input = withAssistants(source.input, assisted ? three : []);
      const snapshot = new DungeonHost({ ...source, input }).runtimeSnapshot();
      const actor = snapshot.state.units.find((u) => u.id === source.playerId)!;
      actor.attrs.hp = 0;
      actor.flags.downed = true;
      const restored = () => new DungeonHost(snapshot, snapshot);
      const host = restored();
      const [owner, pet] = host
        .controlledCommandOptions()
        .map(({ unitId }) => ({
          unitId,
          command: { type: 'defend' as const },
        }));
      expect(owner.unitId).toBe(actor.id);
      expect(pet).toBeDefined();
      expect(() => host.resolveRound()).toThrow(/尚未提交/);
      expect(() => host.submitGroup([owner])).toThrow();
      expect(() => host.submitGroup([pet, pet])).toThrow();
      expect(() =>
        host.submitGroup([pet, { ...owner, unitId: three[0] }]),
      ).toThrow();
      host.submitGroup([pet]);
      host.resolveRound();
      const full = restored();
      full.submitGroup([owner, pet]);
      full.resolveRound();
      expect(full.trace().rounds[0].commands).toContainEqual(owner);
    },
  );
  it('真人倒地时道友可自主复活真人，不需要玩家代发技能', () => {
    const player = towerReferenceBuild('lingxiao', '筑基', '中期');
    player.beasts = undefined;
    const source = createDungeonHost(
      player,
      { realm: '筑基', stage: '中期', template: 'boss', tier: 'normal' },
      17,
    ).runtimeSnapshot();
    const input = withAssistants(source.input, ['assistant.huideng']);
    const checkpoint = new DungeonHost({ ...source, input }).runtimeSnapshot();
    const actor = checkpoint.state.units.find((u) => u.id === source.playerId)!;
    actor.attrs.hp = 0;
    actor.flags.downed = true;
    const host = new DungeonHost(checkpoint, checkpoint);
    host.resolveRound();
    expect(host.trace().rounds[0].commands).toContainEqual(
      expect.objectContaining({
        unitId: 'assistant.huideng',
        command: expect.objectContaining({
          type: 'skill',
          skillId: DALEIYIN_SKILL_ID.Revive,
          targets: [actor.id],
        }),
      }),
    );
    expect(
      host.state.units.find((u) => u.id === actor.id)!.attrs.hp,
    ).toBeGreaterThan(0);
  });
  it('更换真人攻击目标不改变助战选择', () => {
    const source = encounter();
    const input = withAssistants(source.input, three);
    const choices = input.units
      .filter((u) => u.side === 1)
      .map((enemy) => {
        const host = new DungeonHost({ ...source, input });
        host.submitGroup(
          host.controlledCommandOptions().map(({ unitId }) => ({
            unitId,
            command:
              unitId === host.playerId
                ? { type: 'attack', target: enemy.id! }
                : { type: 'defend' },
          })),
        );
        host.resolveRound();
        return host
          .trace()
          .rounds[0].commands.filter((c) => three.includes(c.unitId));
      });
    expect(choices).toHaveLength(2);
    expect(choices[0]).toEqual(choices[1]);
  });
  it('除祟四人战中途恢复沿用冻结策略并得到相同战报', () => {
    const player = towerReferenceBuild('bailu', '筑基', '中期');
    const source = createExorcismHost(
      player,
      { realm: '筑基', tier: 'hard' },
      {
        lineageId: 'grass',
        bossId: 'withered_vine',
        wins: 3,
      },
      73,
      three,
    ).runtimeSnapshot();
    const host = new ExorcismHost(source);
    defend(host);
    expect(host.finished).toBe(false);
    const checkpoint = host.runtimeSnapshot();
    const restored = new ExorcismHost(checkpoint, checkpoint);
    for (let n = 0; n < 60 && !host.finished; n++) {
      defend(host);
      defend(restored);
    }
    expect(host.finished).toBe(true);
    expect(restored.trace()).toEqual(host.trace());
  });
});

it.each(['search', 'rest'] as const)(
  '%s 后可重新选人，助战满状态入场，补给不读取上场血蓝',
  (choice) => {
    const player = towerReferenceBuild('daleiyin', '筑基', '中期');
    const setup = { realm: '筑基', tier: 'normal' } as const;
    const run = createExorcismRun({
      seed: 17,
      lineageId: 'grass',
      isCountered: () => false,
    });
    const first = createExorcismHost(player, setup, run, 17, three);
    for (let i = 0; i < 40 && !first.finished; i++) defend(first);
    expect(first.state.result?.winner).toBe(0);
    expect(
      first.state.units.some(
        (u) => three.includes(u.id) && u.attrs.mp < u.attrs.maxMp,
      ),
    ).toBe(true);
    const supply = applyExorcismBattle(run, { victory: true, hpRatio: 0 });
    expect(supply).not.toHaveProperty('assistants');
    expect(supply).not.toHaveProperty('finalHpRatio');
    const next = applyExorcismSupply(supply, choice);
    const battle = createExorcismHost(player, setup, next, 73, [
      three[0],
      null,
      'assistant.jiyun',
    ]);
    const allies = battle.state.units.filter((u) =>
      u.id.startsWith('assistant.'),
    );
    expect(allies.map((u) => u.id)).toEqual([three[0], 'assistant.jiyun']);
    for (const u of allies) {
      expect(u.attrs.hp).toBe(u.attrs.maxHp);
      expect(u.attrs.mp).toBe(u.attrs.maxMp);
      expect(u.flags.downed).toBe(false);
      expect(u.cooldowns).toEqual({});
    }
    expect(battle.state.units.filter((u) => u.side === 1)).toHaveLength(4);
    expect(() => applyExorcismSupply(next, choice)).toThrow();
  },
);
it('开场自选技能使用冻结的 JSON 优先规则', () => {
  const source = encounter();
  const input = withAssistants(source.input, ['assistant.qingyin']);
  const host = new DungeonHost({ ...source, input });
  defend(host);
  expect(
    host
      .trace()
      .rounds[0].commands.find((c) => c.unitId === 'assistant.qingyin')
      ?.command,
  ).toMatchObject({ type: 'skill', skillId: 'wanqiao.skill.harmony' });
});

it.each([
  ['jinglu', 'daleiyin.skill.rain_heal'],
  ['puzhao', 'daleiyin.skill.golden_guard'],
  ['shuyan', 'bailu.skill.dingshen'],
] as const)('首发道友 %s 在满足条件时落实个人策略', (key, skillId) => {
  const source = encounter();
  const id = `assistant.${key}`;
  const input = withAssistants(source.input, [id]);
  const actor = input.units.find((u) => u.id === source.playerId)!;
  actor.attrs.hp = Math.floor(actor.attrs.maxHp! * 0.55);
  const host = new DungeonHost({ ...source, input });
  defend(host);
  expect(
    host.trace().rounds[0].commands.find((c) => c.unitId === id)?.command,
  ).toMatchObject({ type: 'skill', skillId });
});

it('首发全员在低境及目标上限变化点可投影，优先技不越级', () => {
  for (const c of ASSISTANT_PACK.characters) {
    for (const level of [5, 15, 20, 55, 60, 70, 90, 180]) {
      const party = projectAssistant(level, c.id);
      const skills = party.unit.skills!;
      const rules = party.strategy.plan?.character.rules ?? [];
      for (const { action } of rules)
        if (action.type === 'skill')
          expect(skills, c.id).toContain(action.skillId);
      if (level === 180) expect(rules).toHaveLength(c.rules?.length ?? 0);
    }
  }
});
