import { COMBAT_V6_SECT_DEFINITIONS } from '@daoyou/game-content/sects';
import {
  getRealmStageLevel,
  LEVELS_PER_REALM_STAGE,
} from '@daoyou/game-domain/progression';

const realm = getRealmStageLevel('筑基', '初期');
const explanations: Record<string, string> = {
  境界等级: `由大境界和小境界换算，用于计算技能效果。炼气初期为${getRealmStageLevel('炼气', '初期')}，每提升1个小境界增加${LEVELS_PER_REALM_STAGE}。例如筑基初期为${realm}，其800%为${realm * 8}。`,
  心法等级: '该神通所属心法的修习等级。提升对应心法可增强神通。',
  物理伤害: '通常按物攻与目标物防结算，使用物理暴击率，受物理增伤与减伤影响。',
  法术伤害: '通常按法攻与目标法防结算，使用法术暴击率，受法术增伤与减伤影响。',
  固定伤害: '不扣除物防或法防，不能暴击。具体数值由技能或状态决定。',
  持续伤害: '由状态按指定时机反复造成的伤害，如魂毒、流血。',
  直接伤害: '攻击直接命中造成的伤害，不含后续状态扣血或溅射。',
  伤害结果: '攻击结算后的伤害数值。提高伤害结果不会增加面板攻击力。',
  首目标: '本次施放优先作用的目标，通常是你选中的对象。',
  副目标: '除首目标外，本次施放额外作用的目标。',
  战意: '战斗中积累的资源，施放绝技或器诀时消耗。',
  器诀: '由道装提供的主动招式，使用时受装备和战意限制。',
  法术连击: '同次行动中再次施放符合条件的法术，追加次数和伤害由该神通决定。',
  追击: '满足指定条件后自动追加攻击，无需再次选择指令。',
  调息: '暂时无法主动出手，持续时间以技能说明为准。',
  休息: '跳过指定回合的主动行动。',
  抗封: '抵抗封印的能力，影响敌方封印命中的概率。',
  封印: '限制行动的控制效果。具体禁止的行动取决于施加的状态。',
  单封: '以1个敌人为目标施放的封印神通。',
  驱散: '移除符合技能条件的状态。标明不可驱散的状态无法这样移除。',
  隐身: '敌方通常无法选中你。拥有看破隐身效果的敌人仍可选中你。',
  降疗: '降低目标受到的治疗量。',
  受疗: '目标实际获得的治疗量。',
  神佑: '受到致死伤害时，有概率复活。',
  重创: '受到的治疗降低30%。长驱直入施加的重创还会在回合末造成固定伤害。',
  流血: '回合末受到固定伤害，数值取决于施放时的心法等级。',
  格挡: '挡下符合条件的攻击段，多段攻击的其余段仍会结算。',
  月相: '新月、上弦月、满月、下弦月依次轮转，影响物理伤害和冰冻命中率。',
  弦月: '包括上弦月与下弦月，处于新月和满月之间。',
  冰冻: '无法行动。冰块封存部分气血，伤害消耗冰量，治疗将冰量转回气血。',
  冰块: '冰冻时封存的气血。冰量耗尽时解除冰冻。',
  破冰: '攻击耗尽冰量，使目标解除冰冻。',
  窍息: '施放万窍山神通积攒的资源，最多7点。蓄满后进入聚声。',
  溢伤: '击倒目标后，超出其剩余气血的部分按神通比例溅射给其他敌人，不再独立判定暴击。',
  心念: '寂念与烈念共用的位置，基础上限为2枚。位置已满时，新心念挤出最早的心念并触发追击。',
  寂念: '斩业火积攒的心念。一念成佛消耗寂念以增加目标和法术伤害。',
  烈念: '迷心障积攒的心念。一劫为魔消耗烈念以增加攻击段数和法术伤害。',
  法印: '普通五行神通留下的属性印记，决定下次施放五行神通时触发的效果。',
  相生: '当前法印生出本次神通的属性时触发。顺序为木→火→土→金→水→木。',
  相克: '本次神通的属性克制当前法印时触发。木克土、土克水、水克火、火克金、金克木。',
  连生: '连续触发相生，可激活对应经脉的额外效果。',
  燎原: '持木印施放焚天流火，增加攻击目标，无法补选时提高首目标伤害。',
  烬垒: '持火印施放山河倾覆，有效命中后为自身和气血比例最低的其他友方施加护盾。',
  凝露: '持金印施放沧海横流，有效命中后立即治疗气血比例最低的伤员。',
  淬锋: '持土印施放天锋一线，忽视目标部分法防。',
  断枝: '持木印施放天锋一线，命中首目标时先驱散1项普通增益，再结算伤害。',
  蒸腾: '持火印施放沧海横流，提高直接法术伤害。',
  灵魂体:
    '灵兽被动。免疫控制、减益和持续伤害，无法接受普通气血恢复。通常在倒地后第5回合开始时复活。',
  冰层: '冰封时形成的屏障。受到伤害或治疗会消耗冰层，耗尽时解除冰封。',
  青霆: '阴阳双霆的起手攻击。造成的伤害为偶数时追加紫霆。',
  紫霆: '青霆之后的追加攻击。造成的伤害为奇数时再追加青霆。',
  保护: '由保护者替目标分担符合条件的物理攻击伤害。',
  排速: '每回合确定行动先后顺序。速度越高，通常越早出手。',
  护盾: '在气血扣除前吸收符合条件的伤害，盾值耗尽或持续时间结束时消失。',
  法防穿透: '计算法术伤害时忽视目标部分法防，不改变目标面板属性。',
  常驻速度: '不计战斗中临时增减效果时的速度。',
  压伤: '降低目标下次符合条件的直接物理或法术伤害。',
};

// 仅收录在其他说明中被点名的经脉，避免将普通动词识别为节点名。
const referencedNodes = new Set([
  '沧海明月',
  '风翼',
  '执念',
  '应敕',
  '雷云覆野',
  '重挫',
  '折敌',
  '无敌',
  '暗影迷心',
  '业焰焚心',
  '清音远度',
  '一啸穿云',
  '惊锋',
  '回狮',
  '叠威',
  '余韵',
  '共鸣',
]);
const terms = new Map<string, string>();
const statusTexts = new Map<string, Set<string>>();
for (const sect of Object.values(COMBAT_V6_SECT_DEFINITIONS)) {
  const skills = [...sect.skills];
  for (const path of sect.paths) {
    skills.push(...(path.grantSkills ?? []));
    for (const node of path.nodes) {
      skills.push(...(node.grantSkills ?? []));
      if (referencedNodes.has(node.name))
        terms.set(node.name, node.description);
    }
  }
  for (const {
    definition: { name, description },
  } of skills) {
    if (description) terms.set(name.replace(/！$/, ''), description);
  }
  for (const { name, description } of sect.statuses) {
    if (!description) continue;
    const variants = statusTexts.get(name) ?? new Set<string>();
    variants.add(description);
    statusTexts.set(name, variants);
  }
}
// 状态优先于同名经脉。存在多种数值的同名状态由显式 ID 或通用释义区分。
for (const [name, variants] of statusTexts) {
  if (variants.size === 1) terms.set(name, [...variants][0]);
}
for (const [name, explanation] of Object.entries(explanations))
  terms.set(name, explanation);
for (const element of '金木水火土') {
  terms.set(
    element + '印',
    element + '行法印，决定下次五行神通能否触发相生或相克。',
  );
}

export const skillTerms = terms;
export const skillToken = new RegExp(
  String.raw`\[\[([a-z0-9_.]+)\]\]|` +
    [...terms.keys()]
      .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .sort((a, b) => b.length - a.length)
      .join('|') +
    String.raw`|\d+(?:\.\d+)?%?`,
  'g',
);
