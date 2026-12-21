import { passiveIds } from '@daoyou/combat-core';
import { readMemory } from '@daoyou/combat-core/memory';
import type { Unit } from '@daoyou/combat-core/types';
import { CHARACTER_MANUALS_V1, manualPassiveId } from '@daoyou/game-content/manuals';
import type { CombatV6TrainingUnitViewV1 } from '@daoyou/game-domain/combat';
import { manualMechanismValue } from '../manuals/mechanism-value.js';

const jingzhe = CHARACTER_MANUALS_V1.find(m => m.id === 'character_manual.jingzhe')!;
const ids = {
  thunder: 'jiujie.passive.thunder_rework.stack_repeats',
  judgment: 'jiujie.passive.thunder_rework.stack_attack',
  chant: 'jiujie.passive.thunder_rework.resonance',
  keen: 'lingxiao.passive.zhanchen.keen_edge',
  blade: 'lingxiao.passive.guiyi.mad_blade',
  answer: 'wanqiao.passive.resonance.answer',
  blood: 'wanqiao.passive.subtlety.blood_saver',
  penalty: 'bailu.dingshen.penalty',
  adapted: manualPassiveId(jingzhe.id),
};

// 这些提示可能暴露经脉选择、实际耗血量和功法等级，仅供操作者查看。
export const privateMemoryStatusIds: ReadonlySet<string> = new Set(Object.values(ids));

/** 仅投影已生效的战斗记忆，不写入引擎状态，不参与[[驱散]]、选敌或状态计数。 */
export function appendMemoryStatuses(
  displayed: CombatV6TrainingUnitViewV1['statuses'], unit: Unit, round: number,
) {
  if (!unit.memory?.unit) return;
  const lasting = (id: string, name: string, description: string, stacks = 1) => {
    displayed.push({ id, name, description, stacks, untilBattleEnd: true, remainingRounds: 0 });
  };
  const thunder = readMemory(unit, 'jiujie_thunder_stacks');
  if (thunder) lasting(ids.thunder, '叠威',
    `当前${thunder}层，[[法术连击]]概率提高${3 * thunder}%。[[万钧雷狱]]击倒敌人时每回合最多获得1层，最多5层，倒地清空。`, thunder);
  const judgment = readMemory(unit, 'jiujie_judgment_stacks');
  if (judgment) lasting(ids.judgment, '余韵',
    `当前${judgment}层，法攻提高${unit.level * 3 * judgment / 10}点。[[五雷天罚]]击倒敌人时每回合最多获得1层，最多5层，倒地清空。`, judgment);
  const chant = readMemory(unit, 'jiujie_chant_stacks');
  if (chant) lasting(ids.chant, '共鸣',
    `当前${chant}层，[[法术伤害]]结果增加${unit.level * chant / 10}点。成功施展[[震霄雷音]]时每回合最多获得1层，最多5层，倒地清空。`, chant);
  const keen = readMemory(unit, 'lingxiao_keen_edge');
  if (keen) lasting(ids.keen, '惊锋',
    `当前${keen}层，主动直接物理攻击的暴击率提高${2 * keen}%。以此击倒敌人时每回合最多获得1层，最多3层，倒地清空。`, keen);
  const blade = readMemory(unit, 'lingxiao_mad_blade');
  if (blade) lasting(ids.blade, '狂戈',
    `当前${blade}层，主动直接物理攻击时物攻提高${Math.max(1, Math.floor(unit.level * 0.2)) * blade}点。以物理神通击倒敌人时每回合最多获得1层，最多5层，倒地清空。`, blade);

  if (readMemory(unit, 'wanqiao_answer')) lasting(ids.answer, '相答',
    '下次施放[[万壑生潮]]时，[[伤害结果]]提高15%。使用后或倒地时清除。');
  const blood = readMemory(unit, 'wanqiao_blood_attack');
  if (blood) lasting(ids.blood, '舍血',
    `[[聚声]]后，下次施放[[鲲翻沧海]]或[[鹏啸九霄]]时，法攻提高${blood}点。使用后或倒地时清除。`);

  if (readMemory(unit, 'bailu_still_penalty') === round) {
    const penalty = passiveIds(unit).includes('bailu.passive.edict.steady') ? 15 : 20;
    displayed.push({
      id: ids.penalty, name: '定身反噬', importance: 'harmful', stacks: 1, remainingRounds: 1,
      description: `上回合施放了[[定身]]，本回合[[封印]]基础命中率降低${penalty}个百分点。`,
    });
  }
  const adapted = readMemory(unit, `${jingzhe.id}.adapted`);
  const level = unit.skillLevels[ids.adapted];
  if ((adapted === 1 || adapted === 2) && level) {
    const percent = Number((manualMechanismValue(jingzhe.mechanism, level) * 100).toFixed(6));
    displayed.push({
      id: ids.adapted, name: jingzhe.name, stacks: 1, remainingRounds: 1,
      description: `本回合受到敌方主动攻击的直接${adapted === 1 ? '物理' : '法术'}伤害降低${percent}%。`,
    });
  }
}
