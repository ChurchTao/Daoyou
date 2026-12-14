import type { CombatV6SectId } from '@daoyou/game-domain/combat';
import {
  getRealmStageLevel,
  LEVELS_PER_REALM_STAGE,
} from '@daoyou/game-domain/progression';
import { EXORCISM_STATUS_DEFS } from '../dungeon/exorcism/skills.js';
import sectTerms from '../sects/data/terms.json' with { type: 'json' };
import {
  COMBAT_V6_SECT_DEFINITIONS,
  sectStatusDetails,
} from '../sects/registry.js';
import { STANDARD_ENEMY_STATUSES } from './enemies/abilities.js';

const realm = getRealmStageLevel('筑基', '初期');
const commonTerms = {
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
  格挡: '挡下符合条件的攻击段，多段攻击的其余段仍会结算。',
  灵魂体:
    '灵兽被动。免疫控制、减益和持续伤害，无法接受普通气血恢复。通常在倒地后第5回合开始时复活。',
  保护: '由保护者替目标分担符合条件的物理攻击伤害。',
  排速: '每回合确定行动先后顺序。速度越高，通常越早出手。',
  护盾: '在气血扣除前吸收符合条件的伤害，盾值耗尽或持续时间结束时消失。',
  法防穿透: '计算法术伤害时忽视目标部分法防，不改变目标面板属性。',
  常驻速度: '不计战斗中临时增减效果时的速度。',
};

export type CombatTerm = Readonly<{ name: string; description: string }>;
type SectTerms = {
  mechanics?: Record<string, string>;
  statusAliases?: Record<string, string>;
  nodeIds?: string[];
};
const config: Partial<Record<CombatV6SectId, SectTerms>> = sectTerms;
const statuses = new Map<string, CombatTerm>(
  Object.entries(sectStatusDetails()),
);

function buildTerms() {
  const terms = new Map<string, CombatTerm>();
  const statusNames = new Map<string, CombatTerm | null>();
  const explicit = new Map(Object.entries(commonTerms));
  for (const id of Object.keys(config)) {
    if (!Object.hasOwn(COMBAT_V6_SECT_DEFINITIONS, id))
      throw new Error(`战斗术语所属宗门不存在：${id}`);
  }

  for (const sect of Object.values(COMBAT_V6_SECT_DEFINITIONS)) {
    const { mechanics, nodeIds, statusAliases } = config[sect.id] ?? {};
    const referenced = new Set(nodeIds);
    const skills = [...sect.skills];
    for (const path of sect.paths) {
      skills.push(...(path.grantSkills ?? []));
      for (const node of path.nodes) {
        skills.push(...(node.grantSkills ?? []));
        if (referenced.delete(node.id)) {
          terms.set(node.name, {
            name: node.name,
            description: node.description,
          });
        }
      }
    }
    if (referenced.size)
      throw new Error(`经脉术语引用不存在：${[...referenced].join('、')}`);
    for (const { definition } of skills) {
      const name = definition.name.replace(/！$/, '');
      if (definition.description)
        terms.set(name, { name, description: definition.description });
    }
    for (const [name, id] of Object.entries(statusAliases ?? {})) {
      const status = statuses.get(id);
      if (!status || !sect.statuses.some((entry) => entry.id === id))
        throw new Error(`${sect.id} 的术语「${name}」引用了无效状态：${id}`);
      if (explicit.has(name)) throw new Error(`重复定义战斗术语：${name}`);
      explicit.set(name, status.description);
    }
    for (const [name, description] of Object.entries(mechanics ?? {})) {
      if (explicit.has(name)) throw new Error(`重复定义战斗术语：${name}`);
      explicit.set(name, description);
    }
  }
  // 同名状态存在不同数值时只按 ID 解析，正文可使用单独的通用释义。
  for (const status of statuses.values()) {
    const previous = statusNames.get(status.name);
    statusNames.set(
      status.name,
      previous === undefined || previous?.description === status.description
        ? status
        : null,
    );
  }
  for (const status of statusNames.values()) {
    if (status) terms.set(status.name, status);
  }
  for (const [name, description] of explicit)
    terms.set(name, { name, description });
  return terms;
}

const terms = buildTerms();
// 敌人和副本状态仅按 ID 引用，避免同名状态覆盖宗门解释。
for (const { id, name, description } of [
  ...EXORCISM_STATUS_DEFS,
  ...STANDARD_ENEMY_STATUSES,
]) {
  if (description) statuses.set(id, { name, description });
}

export function combatTerm(name: string) {
  return terms.get(name);
}

export function combatStatusTerm(id: string) {
  return statuses.get(id);
}

const names = [...terms.keys()]
  .sort((a, b) => b.length - a.length)
  .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
const tokenPattern = new RegExp(
  String.raw`\[\[([a-z0-9_.]+)\]\]|` +
    names.join('|') +
    String.raw`|\d+(?:\.\d+)?%?`,
  'g',
);

type Part =
  | { kind: 'text' | 'number'; text: string }
  | { kind: 'term'; term: CombatTerm };

/** 显式状态 ID 优先于名称，名称按最长匹配。未知标记保留原文。 */
export function parseCombatDescription(text: string): Part[] {
  const parts: Part[] = [];
  let last = 0;
  for (const match of text.matchAll(tokenPattern)) {
    const [token, id] = match;
    if (match.index > last)
      parts.push({ kind: 'text', text: text.slice(last, match.index) });
    const term = id ? combatStatusTerm(id) : combatTerm(token);
    if (term) parts.push({ kind: 'term', term });
    else parts.push({ kind: id ? 'text' : 'number', text: token });
    last = match.index + token.length;
  }
  if (last < text.length) parts.push({ kind: 'text', text: text.slice(last) });
  return parts;
}
