import { describe, expect, it } from 'vitest';
import { CommandType, EventType, type UnitKind } from '@daoyou/combat-core/enums';
import { createBattle, restoreBattle } from '@daoyou/combat-core/session';
import { type SkillDef } from '@daoyou/combat-core/types';
import { createDaoyouRuleset } from '../combat/daoyou/index.js';
import { LINGXIAO_COMBAT } from '@daoyou/game-content/authoring/sects';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS } from '@daoyou/game-domain/combat';

const skillId = (name: string) => `lingxiao.skill.${name}`;
const ruleset = createDaoyouRuleset({ formulas: {
  physicalHitChance: () => 1, sealHitChance: () => 1,
  fluctuationMin: 1, fluctuationMax: 1,
} });
function setup(hp = 1000, kind: UnitKind = 'npc', extraSkills: SkillDef[] = [], passives: string[] = []) {
  const skills = [...LINGXIAO_COMBAT.baseSkills.map(s => s.definition), ...extraSkills];
  return createBattle({ seed: 12, versions: COMBAT_V6_CHARACTER_BUILD_VERSIONS, ruleset: { ...ruleset, deferredPlayerCommands: true },
    skills, statusDefs: LINGXIAO_COMBAT.statuses,
    units: [{ id: 's', name: '剑修', side: 0, kind: 'player', level: 120,
      skills: skills.map(s => s.id), passives, attrs: { hp, maxHp: 1000, mp: 1000, speed: 500, physicalAtk: 200, critRate: 0 } },
    ...Array.from({ length: 4 }, (_, i) => ({ id: `t${i}`, name: '对手', side: 1, kind,
      attrs: { hp: 10000, physicalDef: 100, speed: 1, critRate: 0 }, slot: i }))],
  });
}
function round(b: ReturnType<typeof setup>, name?: string, targets = ['t0']) {
  b.submit('s', name ? { type: CommandType.Skill, skillId: skillId(name), targets } : { type: CommandType.Defend });
  for (let i = 0; i < 4; i++) if (!b.unit(`t${i}`).flags.dead) b.submit(`t${i}`, { type: CommandType.Defend });
  b.lockAndResolve();
}
const hits = (b: ReturnType<typeof setup>) => b.log().filter(e => e.type === EventType.Damage && e.sourceId === 's');

describe('基础模组状态与回合边界', () => {
  const seal: SkillDef = { id: 'test.seal', name: '封印', tags: ['spell', 'seal'], targeting: { side: 'enemy' },
    effects: [{ type: 'applyStatus', statusId: 'lingxiao.status.confuse', duration: 1, hit: 'seal' }] };
  it('剑息期间免疫封印，休息结束后封印恢复生效', () => {
    const b = setup(1000, 'npc', [seal]); b.unit('t0').skills = [seal.id];
    for (let turn = 0; turn < 3; turn++) {
      b.submit('s', turn === 0 ? { type: 'skill', skillId: skillId('triple'), targets: ['t0'] } : { type: 'defend' });
      b.submit('t0', { type: 'skill', skillId: seal.id, targets: ['s'] });
      for (let i = 1; i < 4; i++) b.submit(`t${i}`, { type: 'defend' });
      b.lockAndResolve();
      expect(b.unit('s').statuses.some(s => s.id === 'lingxiao.status.confuse')).toBe(turn === 2);
    }
  });
  it('惊雷施放回合只有准备状态，下一回合保留原目标并可确定性恢复', () => {
    const b = setup();
    b.submit('s', { type: 'skill', skillId: skillId('waiting'), targets: ['t2'] });
    for (let i = 0; i < 4; i++) b.submit(`t${i}`, { type: 'defend' });
    b.lockAndResolve(state => {
      if (state.units.find(u => u.id === 's')!.statuses.some(s => s.id === 'lingxiao.status.preparing')) {
        expect(state.units.find(u => u.id === 's')!.statuses).toEqual([expect.objectContaining({ id: 'lingxiao.status.preparing', attrMods: {}, speedMod: 0, transitionSkillLevel: 120 })]);
      }
    });
    const restored = restoreBattle({ seed: 12, versions: COMBAT_V6_CHARACTER_BUILD_VERSIONS, ruleset,
      units: [], skills: LINGXIAO_COMBAT.baseSkills.map(s => s.definition), statusDefs: LINGXIAO_COMBAT.statuses }, b.snapshot(), [...b.log()]);
    round(b); round(restored);
    expect(hits(b)).toEqual([expect.objectContaining({ targetId: 't2' })]);
    expect(restored.snapshot()).toEqual(b.snapshot());
    expect(restored.log()).toEqual(b.log());
  });
  it('复活当回合禁止临渊，后续回合可用', () => {
    for (const type of ['revive', 'restoreHp'] as const) {
      const revive: SkillDef = {
        id: 'test.revive',
        name: '复活',
        tags: ['support'],
        targeting: { side: 'ally', includeDowned: true },
        effects: [
          type === 'revive'
            ? { type, hp: 400 }
            : { type, power: 400, revive: true },
        ],
      };
      const b = setup(1000, 'npc', [revive]);
      b.unit('s').attrs.hp = 0;
      b.unit('s').flags.downed = true;
      b.unit('t0').side = 0;
      b.unit('t0').attrs.speed = 1000;
      b.unit('t0').skills = [revive.id];
      b.submit('s', {
        type: 'skill',
        skillId: skillId('formation'),
        targets: ['t1'],
      });
      b.submit('t0', { type: 'skill', skillId: revive.id, targets: ['s'] });
      for (let i = 1; i < 4; i++) b.submit(`t${i}`, { type: 'defend' });
      const revivedRound = b.state.round;
      b.lockAndResolve();
      expect(b.unit('s').flags.revivedRound).toBe(revivedRound);
      expect(hits(b)).toHaveLength(0);
      expect(b.unit('s').attrs.hp).toBe(400);
      expect(b.log()).toContainEqual({
        type: 'actionFailed',
        unitId: 's',
        reason: 'revived-this-round',
      });
      round(b, 'formation', ['t1']);
      expect(hits(b)).toHaveLength(3);
      round(b, 'formation', ['t1']);
      expect(hits(b)).toHaveLength(3);
    }
  });
});
