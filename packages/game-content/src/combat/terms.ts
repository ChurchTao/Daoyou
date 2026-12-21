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
const restDescription = '仅可防御、召唤或召还灵兽。不可[[驱散]]，免疫[[封印]]。';
const commonTerms = {
  境界等级: `由大境界和小境界换算，用于计算技能效果。炼气初期为${getRealmStageLevel('炼气', '初期')}，每提升1个小境界增加${LEVELS_PER_REALM_STAGE}。例如筑基初期为${realm}，其800%为${realm * 8}。`,
  心法等级: '该神通所属心法的修习等级。提升对应心法可增强神通。',
  物理伤害: '通常取决于物攻与目标物防，使用物理暴击率，受物理增伤和减伤影响。攻击者[[炼体·筋骨]]与目标[[炼体·皮肤]]的等级差也会影响伤害。',
  法术伤害: '通常取决于法攻与目标法防，使用法术暴击率，受法术增伤和减伤影响。攻击者[[炼体·脏腑]]与目标[[炼体·元神]]的等级差也会影响伤害。',
  固定伤害: '不扣除物防或法防，不能暴击。部分固定伤害还受攻击者[[炼体·脏腑]]和目标[[炼体·元神]]的等级差影响。',
  持续伤害: '由状态按指定时机反复造成的伤害，如[[魂毒]]、[[流血]]。',
  直接伤害: '攻击直接命中造成的伤害，不含后续状态扣血或溅射。',
  伤害结果: '攻击结算后的伤害数值。提高伤害结果不会增加面板攻击力。',
  首目标: '本次施放优先作用的目标，通常是你选中的对象。',
  副目标: '除[[首目标]]外，本次施放额外作用的目标。',
  战意: '战斗中积累的资源，施放绝技或[[器诀]]时消耗。',
  器诀: '由道装提供的主动招式，使用时受装备和[[战意]]限制。',
  法术连击: '同次行动中再次施放符合条件的法术，追加次数和伤害由该神通决定。',
  追击: '满足指定条件后自动追加攻击，无需再次选择指令。',
  调息: restDescription,
  休息: restDescription,
  抗封: '抵抗封印的能力，影响敌方[[封印]]命中的概率。',
  封印: '限制行动的控制效果。禁止的行动取决于具体状态。封印命中率还受施法者[[炼体·脏腑]]与目标[[炼体·元神]]的等级差影响。',
  单封: '以1个敌人为目标施放的[[封印]]神通。',
  驱散: '移除符合技能条件的状态。标明不可驱散的状态无法这样移除。',
  隐身: '可以被选中。出手时，未看破隐身的普攻和单体技能会转向其他合法目标，群体技能会跳过你。',
  降疗: '降低目标受到的[[治疗]]量。',
  受疗: '目标实际获得的[[治疗]]量。',
  神佑: '受到致死伤害时，有概率复活。',
  格挡: '挡下符合条件的攻击段，多段攻击的其余段仍会结算。',
  灵魂体:
    '灵兽被动。免疫控制、减益和[[持续伤害]]，无法接受普通气血恢复。通常在倒地后第5回合开始时复活。',
  保护: '由保护者替目标分担符合条件的物理攻击伤害。',
  排速: '每回合确定行动先后顺序。速度越高，通常越早出手。',
  护盾: '在气血扣除前吸收符合条件的伤害，盾值耗尽或持续时间结束时消失。',
  法防穿透: '计算[[法术伤害]]时忽视目标部分法防，不改变目标面板属性。',
  '炼体·脏腑': '肉身炼体中的脏腑。提升后可提高[[法术伤害]]和[[封印]]命中率，也能增强部分[[固定伤害]]和[[治疗]]效果。',
  '炼体·元神': '肉身炼体中的元神。提升后可减少受到的[[法术伤害]]，降低被[[封印]]的概率，也能减少部分[[固定伤害]]。',
  治疗强度: '影响施放[[治疗]]时的回复量，具体加成随招式而异。提升[[炼体·气血]]也能增加治疗强度。',
  常驻法攻: '不计战斗中临时增减效果时的法攻。',
  主动直接伤害: '主动出手时由招式直接造成的伤害，不包括后续的[[持续伤害]]。',
  治疗: '恢复目标的气血。部分治疗受[[治疗强度]]和施法者[[炼体·脏腑]]等级影响。实际回复量还受目标的伤势和[[受疗]]效果影响。',
  '炼体·筋骨': '肉身炼体中的筋骨。提升后可提高造成的[[物理伤害]]。',
  '炼体·皮肤': '肉身炼体中的皮肤。提升后可减少受到的[[物理伤害]]。',
  '炼体·气血': '肉身炼体中的气血。提升后可提高气血上限和[[治疗强度]]。',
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

const tokenPattern = /\[\[([^\][\r\n]+)\]\]|\d+(?:\.\d+)?%?/g;

type Part =
  | { kind: 'text' | 'number'; text: string }
  | { kind: 'term'; term: CombatTerm };

/** 只有 [[术语名]] 或 [[状态ID]] 产生引用。未知标记保留原文。 */
export function parseCombatDescription(text: string): Part[] {
  const parts: Part[] = [];
  let last = 0;
  for (const match of text.matchAll(tokenPattern)) {
    const [token, key] = match;
    if (match.index > last)
      parts.push({ kind: 'text', text: text.slice(last, match.index) });
    const term = key && (combatStatusTerm(key) ?? combatTerm(key));
    if (term) parts.push({ kind: 'term', term });
    else parts.push({ kind: key ? 'text' : 'number', text: token });
    last = match.index + token.length;
  }
  if (last < text.length) parts.push({ kind: 'text', text: text.slice(last) });
  return parts;
}

/** 纯文本展示与浮窗共用解析结果，状态 ID 同样显示为名称。 */
export function combatDescriptionText(text: string) {
  return parseCombatDescription(text)
    .map((part) => (part.kind === 'term' ? part.term.name : part.text))
    .join('');
}
