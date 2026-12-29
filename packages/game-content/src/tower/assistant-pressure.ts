import { loadCombatDefinitions } from '../sects/asset-combat.js';

// 周阵中的主敌维持蜃雾。仅给助战战局附加，主敌倒地即停止，原行动顺序不变。
function mist(start: number) {
  const name = '蜃雾侵心';
  const description = `第${start}回合起，主敌每回合开始对我方全体造成逐渐增加的固定伤害，并使治疗效果降低25%。击倒主敌可停止蜃雾。`;
  const statusId = 'tower.mist';
  const { skills, statuses } = loadCombatDefinitions(
    {
      formatVersion: 1,
      skills: [
        {
          id: 'tower.mist-aura',
          name,
          description,
          tags: ['passive'],
          targeting: { side: 'self' },
          effects: [],
          hooks: [
            {
              on: 'onRoundStart',
              when: { sourceStanding: true, expression: `round >= ${start}` },
              targeting: { side: 'enemy', mode: 'all', count: 8 },
              effects: [
                {
                  type: 'strike',
                  kind: 'fixed',
                  power: `floor((skillLevel + 30) * (2 + (round - ${start}) * 0.75))`,
                },
                { type: 'applyStatus', statusId, duration: 1 },
              ],
            },
          ],
        },
      ],
      statuses: [
        {
          id: statusId,
          kind: statusId,
          name,
          description: '受到的治疗降低25%，持续至本回合结束。',
          category: 'debuff',
          healTaken: 0.75,
          expireSameRound: true,
          dispellable: false,
          extendable: false,
        },
      ],
    },
    'tower/assistant-pressure.ts',
    'tower',
  );
  return { skill: skills[0], status: statuses[0], description };
}
// 每五层为一段，第四层预演，最后一层为完整周阵。
const stages = [
  { normal: mist(16), preview: mist(13), key: mist(12) },
  { normal: mist(14), preview: mist(12), key: mist(11) },
  { normal: mist(12), preview: mist(11), key: mist(10) },
  { normal: mist(10), preview: mist(9), key: mist(8) },
];
export function towerAssistantPressure(
  floor: number,
  originalSize: number,
  assistants: number,
) {
  const stage = stages[Math.floor((floor - 1) / 5)];
  if (!stage || !Number.isInteger(floor)) throw new Error('蜃楼层数无效');
  // 未满编队伍缺少行动位，独体楼主独占整场气血。缓冲回合不叠加。
  if (floor === 20 && assistants < 3) return stage.normal;
  if (floor === 20 && originalSize === 1) return stage.preview;
  return floor % 5 === 0
    ? stage.key
    : floor % 5 === 4
      ? stage.preview
      : stage.normal;
}
