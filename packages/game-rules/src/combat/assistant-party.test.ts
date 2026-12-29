import { expect, it } from 'vitest';
import { createExorcismHost } from '../dungeon/exorcism/host.js';
import { towerReferenceBuild } from '../tower/reference-fixtures.js';
import { automaticCommands } from './auto.js';
import { createDungeonHost, DungeonHost } from './dungeon/host.js';

const teams = {
  破甲追击: ['nvzhanshen', 'dayan', 'sumuzhe'],
  法术压制: ['bingfeng', 'qingyi_yuechan', 'huolinger'],
  低血反击: ['xuanyuan_jingcheng', 'xuangu', 'yuanyao'],
  双辅护阵: ['gaijiuyou', 'maye', 'dayan'],
  封术续航: ['longzi', 'sipopo', 'xiaoyixian'],
  先手收割: ['aliang', 'qingshui', 'jiangtaixu'],
  双盾救援: ['maye', 'jiangtaixu', 'yaoshi'],
  三重治疗: ['yaoshi', 'xiaoyixian', 'yuanyao'],
};
type Host = DungeonHost | ReturnType<typeof createExorcismHost>;

function playTurn(host: Host) {
  const { skills, statusDefs } = host.trace();
  const group = automaticCommands(
    host.state,
    host.playerId,
    skills,
    (id) => host.currentCommands(id),
    { statusDefs, strategies: { [host.playerId]: host.playerAutoStrategy } },
  );
  expect(group.some((c) => c.unitId.startsWith('assistant.'))).toBe(false);
  if (group.length) host.submitGroup(group);
  host.resolveRound();
}

function finish(host: Host) {
  const initial = host.state.units.filter((u) => u.id.startsWith('assistant.'));
  expect(initial).toHaveLength(3);
  for (let i = 0; i < 80 && !host.finished; i++) playTurn(host);
  expect(host.finished).toBe(true);
  const { rounds, events } = host.trace();
  let healing = 0,
    absorbed = 0;
  for (const event of events) {
    if (event.type === 'heal' && event.sourceId.startsWith('assistant.'))
      healing += event.amount;
    if (
      event.type === 'barrierChanged' &&
      event.reason === 'absorbed' &&
      event.sourceId.startsWith('assistant.')
    )
      absorbed += event.before - event.after;
  }
  const actions = rounds
    .flatMap((r) => r.commands)
    .filter((c) => c.unitId.startsWith('assistant.'));
  expect(actions.some((c) => c.command.type === 'skill')).toBe(true);
  for (const { command, unitId } of actions) {
    if (command.type === 'skill')
      expect(initial.find((u) => u.id === unitId)!.skills).toContain(
        command.skillId,
      );
  }
  for (const u of host.state.units.filter((u) =>
    u.id.startsWith('assistant.'),
  )) {
    expect(u.attrs.mp).toBeGreaterThanOrEqual(0);
    expect(u.attrs.mp).toBeLessThanOrEqual(u.attrs.maxMp);
  }
  return {
    winner: host.state.result?.winner,
    rounds: rounds.length,
    actions: actions.length,
    healing,
    absorbed,
  };
}

it.each(Object.entries(teams))(
  '%s 在探秘群敌、独敌与除祟首领中完成战局',
  (name, team) => {
    const ids = team.map((k) => 'assistant.' + k);
    const player = towerReferenceBuild('lingxiao', '金丹', '中期');
    const encounters = (['normal', 'boss'] as const).map((template) =>
      createDungeonHost(
        player,
        { realm: '金丹', stage: '中期', template, tier: 'normal' },
        73,
        ids,
      ),
    );
    const boss = createExorcismHost(
      player,
      { realm: '金丹', tier: 'normal' },
      { lineageId: 'grass', bossId: 'withered_vine', wins: 3 },
      17,
      ids,
    );
    const results = [...encounters, boss].map(finish);
    expect(
      results.map((r) => r.winner),
      name,
    ).toEqual([0, 0, 0]);
    if (team.some((k) => ['yaoshi', 'yuanyao', 'xiaoyixian'].includes(k)))
      expect(results[2].healing).toBeGreaterThan(0);
    if (team.some((k) => ['maye', 'jiangtaixu'].includes(k)))
      expect(results[2].absorbed).toBeGreaterThan(0);
  },
);

it('带强化、减益和冷却的战局从中途恢复，逐回合战报与结局一致', () => {
  const player = towerReferenceBuild('bailu', '筑基', '中期');
  const host = createDungeonHost(
    player,
    { realm: '筑基', stage: '中期', template: 'boss', tier: 'hard' },
    73,
    ['assistant.aliang', 'assistant.gaijiuyou', 'assistant.maye'],
  );
  playTurn(host);
  playTurn(host);
  expect(host.finished).toBe(false);
  const checkpoint = JSON.parse(JSON.stringify(host.runtimeSnapshot()));
  const restored = new DungeonHost(checkpoint, checkpoint);
  expect(finish(restored)).toEqual(finish(host));
  expect(restored.trace().rounds).toEqual(host.trace().rounds);
  expect(restored.trace().events).toEqual(host.trace().events);
});
