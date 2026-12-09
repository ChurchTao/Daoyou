import {
  EffectType,
  SkillTag,
  StatusCategory,
  TargetMode,
  TargetSide,
  UnitKind,
} from '@daoyou/combat-core/enums';
import type { AttrName, SkillDef, StatusDef } from '@daoyou/combat-core/types';
import type {
  MeridianNodeDefV6,
  SectDefinitionV6,
  SectPathDefV6,
  SectSkillDefV6,
  SkillPatchV6,
} from '@daoyou/game-domain/combat';
import { DAO_RAGE_RESOURCE_ID } from '../equipment/special-content.js';
import { SECT_METHODS } from './method-pack.js';
import { sectSkillLearning } from './skill-learning.js';

export const DALEIYIN_V6_ID = 'daleiyin';
export const DALEIYIN_PATH_ID = {
  Mercy: 'daleiyin.path.mercy',
  Vigil: 'daleiyin.path.vigil',
} as const;
export const DALEIYIN_SKILL_ID = {
  Heal: 'daleiyin.skill.rain_heal',
  Bell: 'daleiyin.skill.bell_strike',
  Guard: 'daleiyin.skill.golden_guard',
  Revive: 'daleiyin.skill.relight',
  Speed: 'daleiyin.skill.cloud_step',
  Cleanse: 'daleiyin.skill.wake',
  Ultimate: 'daleiyin.skill.last_lamp',
  Rain: 'daleiyin.skill.dharma_rain',
  Transfer: 'daleiyin.skill.take_burdens',
} as const;
export const DALEIYIN_STATUS_ID = {
  Bell: 'daleiyin.status.bell',
  StrongBell: 'daleiyin.status.strong_bell',
  Guard: 'daleiyin.status.guard',
  Speed: 'daleiyin.status.speed',
  Revive: 'daleiyin.status.relight',
  Share: 'daleiyin.status.share',
  Ward: 'daleiyin.status.ward',
  Rest: 'daleiyin.status.rest',
} as const;

const Skill = DALEIYIN_SKILL_ID;
const Status = DALEIYIN_STATUS_ID;
const ally = { side: TargetSide.Ally };
const player = { ...ally, requireKind: UnitKind.Player };
const fill = { mode: TargetMode.Fill, maxSelected: 1 };

function active(
  id: string,
  name: string,
  description: string,
  spec: Pick<SkillDef, 'tags' | 'targeting'> & Partial<SkillDef>,
): SectSkillDefV6 {
  return {
    ...sectSkillLearning(id),
    kind: 'active',
    definition: {
      id,
      name,
      description,
      school: DALEIYIN_V6_ID,
      effects: [
        {
          type: EffectType.Rule,
          rule: id,
          ...(id === DALEIYIN_SKILL_ID.Bell ? { dealsDirectDamage: true } : {}),
        },
      ],
      ...spec,
    },
  };
}

const baseSkills = [
  active(
    Skill.Heal,
    '地涌金泉',
    '金泉自脚下涌出，回复友方气血。目标越多，每名目标回复越少。优先补足伤势允许恢复的气血，心法60级和90级时扩展目标数。',
    {
      tags: [SkillTag.Support],
      costMp: '35 + 23 * targets',
      failWithoutFallback: true,
      targeting: {
        ...ally,
        ...fill,
        count: '3+(skillLevel >= 60) * 1+(skillLevel >= 90) * 1',
        fillPriority: 'recoverableHp',
      },
    },
  ),
  active(
    Skill.Bell,
    '寂灭雷音',
    '一声雷音扫过数名敌人。首目标实际失去气血且仍存活时，本回合的直接物理伤害降低8%。',
    {
      tags: [SkillTag.Spell],
      costMp: '28 + 16 * targets',
      targeting: {
        side: TargetSide.Enemy,
        ...fill,
        count: '2+(skillLevel >= 60) * 1+(skillLevel >= 90) * 1',
        requireSelectedPrimary: true,
      },
    },
  ),
  active(
    Skill.Guard,
    '如来印',
    '为存活友方结印护身，提高物理防御4回合，施放当回合计入。心法90级起最多保护4名。',
    {
      tags: [SkillTag.Support],
      costMp: '40 + 18 * targets',
      failWithoutFallback: true,
      targeting: {
        ...ally,
        ...fill,
        count: '3+(skillLevel >= 90) * 1',
        fillPriority: 'playerThenRecoverableHp',
        requireSelectedPrimary: true,
      },
    },
  ),
  active(
    Skill.Revive,
    '三世往生',
    '以自身气息接回一名倒地的友方人物。本回合施法者存活时，该队友承受每段敌方主动直接伤害的50%，施法者代受30%。',
    {
      tags: [SkillTag.Support],
      costMp: 95,
      failWithoutFallback: true,
      targeting: {
        ...player,
        count: 1,
        includeDowned: true,
        onlyDowned: true,
        requireRevivable: true,
      },
    },
  ),
  active(
    Skill.Speed,
    '九龙驭风',
    '提高最多两名友方人物的速度。副目标优先高速且没有驭风的队友。从下回合起影响五次排速。',
    {
      tags: [SkillTag.Support],
      costMp: 65,
      targeting: {
        ...player,
        ...fill,
        count: 2,
        fillPriority: 'speed',
        excludeFillStatusKinds: [Status.Speed],
        requireSelectedPrimary: true,
      },
    },
  ),
  active(
    Skill.Cleanse,
    '二十诸天',
    '以诸天法音为一名友方人物解除一项敌方负面，优先解除普通封印。解除后目标失去少量气血，至少保留1点。',
    {
      tags: [SkillTag.Support],
      costMp: 80,
      failWithoutFallback: true,
      targeting: { ...ally, count: 1 },
    },
  ),
  active(
    Skill.Ultimate,
    '返本归源',
    '引一名其他友方人物的气息归于本源，恢复其可恢复气血，也可复活倒地人物。恢复受伤势与战斗倍率影响。目标获得战意，施法者下一回合调息。',
    {
      tags: [SkillTag.Support],
      failWithoutFallback: true,
      resourceCosts: [{ resourceId: DAO_RAGE_RESOURCE_ID, amount: 130 }],
      targeting: { ...player, excludeSelf: true, includeDowned: true },
    },
  ),
];

const rain = active(
  Skill.Rain,
  '天降莲花',
  '莲花自天而落，回复所有气血尚可补足的存活友方。按自身最大气血20%计算，受目标等级上限影响，灵兽获得75%的回复。冷却8回合。',
  {
    tags: [SkillTag.Support],
    failWithoutFallback: true,
    costMp: 195,
    cooldownRounds: 8,
    targeting: { ...ally, mode: TargetMode.All },
  },
);
const transfer = active(
  Skill.Transfer,
  '我入地狱',
  '从另一名友方人物身上承接最多三项可迁移的负面，可对倒地队友使用。保留原来源、层数与剩余时长。冷却8回合。',
  {
    tags: [SkillTag.Support],
    failWithoutFallback: true,
    costMp: 125,
    cooldownRounds: 8,
    targeting: { ...player, excludeSelf: true, includeDowned: true },
  },
);

const statuses: StatusDef[] = [
  ...([Status.Bell, Status.StrongBell] as const).map((id, i) => ({
    id,
    name: '春雷余响',
    kind: Status.Bell,
    school: DALEIYIN_V6_ID,
    category: StatusCategory.Debuff,
    description: `本回合主动直接物理伤害结果降低${i ? 12 : 8}%。`,
    expireSameRound: true,
    priority: i + 1,
  })),
  {
    id: Status.Guard,
    name: '如来印',
    kind: Status.Guard,
    category: StatusCategory.Buff,
    school: DALEIYIN_V6_ID,
    description: '提高物理防御，重复施放保留最高强度与最长剩余时间。',
    attrMods: { physicalDef: 'skillLevel' },
    priority: 'skillLevel',
    keepLongestDuration: true,
    expireSameRound: true,
    extendable: false,
  },
  {
    id: Status.Speed,
    name: '驭风',
    kind: Status.Speed,
    category: StatusCategory.Buff,
    school: DALEIYIN_V6_ID,
    description: '提高下一轮起的排速，同类仅保留最高强度和最长时间。',
    speedMod: 'skillLevel',
    priority: 'skillLevel',
    keepLongestDuration: true,
    extendable: false,
  },
  ...([Status.Revive, Status.Share] as const).map((id, i) => ({
    id,
    name: '借命',
    kind: Status.Revive,
    category: StatusCategory.Buff,
    school: DALEIYIN_V6_ID,
    description: '当回合有部分主动直接伤害由存活的施法者代受。',
    redirectTaken: {
      keep: i ? 0.45 : 0.5,
      toCaster: i ? 0.35 : 0.3,
      activeHostileOnly: true,
    },
    expireSameRound: true,
    extendable: false,
  })),
  {
    id: Status.Ward,
    name: '顿心护念',
    kind: Status.Ward,
    category: StatusCategory.Buff,
    school: DALEIYIN_V6_ID,
    description: '抵挡接下来一次普通门派封印，持续至下一轮结束。',
    consumeToBlockSeal: true,
    consumeToBlockOrdinarySealOnly: true,
    expireSameRound: true,
    extendable: false,
  },
  {
    id: Status.Rest,
    name: '调息',
    kind: Status.Rest,
    selfRestriction: 'rest',
    category: StatusCategory.Debuff,
    description: '下一回合需要调息。',
    dispellable: false,
  },
];

type NodeOptions = Pick<
  MeridianNodeDefV6,
  'panel' | 'patches' | 'passives' | 'grantSkills'
>;
type NodeRow = [name: string, description: string, options?: NodeOptions];
const panel = (attr: AttrName, value: number): NodeOptions => ({
  panel: [{ attr, mode: 'add', value }],
});
const patch = (
  skillId: string,
  operation: 'setTargetCount' | 'setCostMp',
  value: number | string,
): NodeOptions => ({
  patches: [{ skillId, operation, value } satisfies SkillPatchV6],
});
const grant = (skill: SectSkillDefV6): NodeOptions => ({
  grantSkills: [skill],
});
const mark = (key: string): NodeOptions => {
  const id = 'daleiyin.passive.' + key;
  return {
    passives: [
      {
        ...sectSkillLearning(id),
        kind: 'internal',
        definition: {
          id,
          name: '大雷音经脉',
          tags: [SkillTag.Passive],
          targeting: { side: TargetSide.Self },
          effects: [],
        },
      },
    ],
  };
};

function path(
  id: string,
  name: string,
  description: string,
  nodes: NodeRow[],
): SectPathDefV6 {
  const key = id.split('.').at(-1);
  return {
    id,
    name,
    description,
    requiresConnectedNodes: true,
    nodes: nodes.map(([name, description, options], index) => {
      const layer = (1 + Math.floor(index / 3)) as MeridianNodeDefV6['layer'];
      const slot = (1 + (index % 3)) as MeridianNodeDefV6['slot'];
      return {
        id: `daleiyin.meridian.${key}.${layer}.${slot}`,
        pathId: id,
        name,
        description,
        layer,
        slot,
        ...(layer === 7 && slot !== 2 ? { automatic: true } : {}),
        ...options,
      };
    }),
  };
}

export const DALEIYIN_V6_DEFINITION: SectDefinitionV6 = {
  id: DALEIYIN_V6_ID,
  name: '大雷音宗',
  methods: SECT_METHODS.daleiyin,
  skills: baseSkills,
  statuses,
  paths: [
    path(
      DALEIYIN_PATH_ID.Mercy,
      '慈航普济',
      '专精群体治疗与伤后续战，终点天降莲花能回复全队存活单位。',
      [
        [
          '观创',
          '地涌金泉的主目标血线不高于35%时，基础回复提高15%。',
          mark('triage'),
        ],
        [
          '蕴泉',
          '地涌金泉锁定至少3名目标时，所有目标基础回复提高6%。',
          mark('group_heal'),
        ],
        [
          '省念',
          '地涌金泉每名目标的法力费用降至19，固定费用仍为35。',
          patch(Skill.Heal, 'setCostMp', '35 + 19 * targets'),
        ],
        [
          '护羸',
          '三世往生的基础复活气血比例增加5个百分点。',
          mark('revive_health'),
        ],
        ['澄明', '治疗强度提高18点。', panel('healPower', 18)],
        ['暖脉', '地涌金泉对灵兽的基础回复提高15%。', mark('pet_heal')],
        [
          '同沐',
          '地涌金泉目标上限增加1名，5或6名目标沿用同一治疗衰减。',
          patch(
            Skill.Heal,
            'setTargetCount',
            '4+(skillLevel >= 60) * 1+(skillLevel >= 90) * 1',
          ),
        ],
        [
          '止渴',
          '地涌金泉实际回复至少3名人物后返还12点法力，每回合一次。',
          mark('group_mana'),
        ],
        [
          '留灯',
          '三世往生的法力费用降至80。',
          patch(Skill.Revive, 'setCostMp', 80),
        ],
        [
          '济急',
          '地涌金泉主目标受治疗后血线仍不高于35%时，追加相当于0.6倍心法等级的基础回复。',
          mark('followup_heal'),
        ],
        [
          '照骨',
          '返本归源成功后，解除目标的一项普通减益。',
          mark('ultimate_dispel'),
        ],
        [
          '安座',
          '二十诸天造成的气血损失减半，向下取整。',
          mark('gentle_cleanse'),
        ],
        [
          '归流',
          '天降莲花的基础回复提高10%，仍受受术者等级上限约束。',
          mark('rain_strength'),
        ],
        [
          '摄息',
          '天降莲花的法力费用降至165。',
          patch(Skill.Rain, 'setCostMp', 165),
        ],
        [
          '应钟',
          '天降莲花实回至少4个单位时，冷却降至7回合。',
          mark('rain_cooldown'),
        ],
        [
          '照生',
          '地涌金泉仅锁定1～2名目标时，基础回复提高12%。',
          mark('small_group'),
        ],
        [
          '延灯',
          '被三世往生复活的目标本轮首次在主动直接伤害中损失气血且存活时，回复相当于1.5倍心法等级的气血。',
          mark('relight_heal'),
        ],
        ['回澜', '天降莲花为自己实回气血后返还10点法力。', mark('rain_mana')],
        ['清愿', '最大气血提高120点。', panel('maxHp', 120)],
        ['天降莲花', rain.definition.description!, grant(rain)],
        ['续愿', '治疗强度提高24点。', panel('healPower', 24)],
      ],
    ),
    path(
      DALEIYIN_PATH_ID.Vigil,
      '金刚承厄',
      '专精物理防守和关键解封，终点我入地狱能替一名队友承担减益。',
      [
        [
          '铭身',
          '人物对战时，如来印额外提高首目标10%、其他目标5%的入战物防。',
          mark('pvp_guard'),
        ],
        ['持戒', '物理防御提高30点。', panel('physicalDef', 30)],
        [
          '轻仪',
          '如来印固定费用降至28，每名目标费用仍为18。',
          patch(Skill.Guard, 'setCostMp', '28 + 18 * targets'),
        ],
        [
          '共舟',
          '九龙驭风额外提供0.2倍心法等级的速度，总量上限为12加受术者入战速度的16%。',
          mark('more_speed'),
        ],
        ['守戒', '抵抗封印提高12点。', panel('sealResist', 12)],
        ['钟定', '如来印首目标的持续时间延长至5回合。', mark('long_guard')],
        [
          '扶正',
          '如来印施加或增强首目标人物的印记时，按0.7倍心法等级加0.2倍治疗强度回复气血。',
          mark('guard_heal'),
        ],
        [
          '顿心',
          '二十诸天解除本轮普通封印时，有20%概率为目标抵挡下一次普通封印，持续至下一轮结束。',
          mark('seal_ward'),
        ],
        [
          '并力',
          '三世往生的分摊改为目标承受45%，施法者承受35%。',
          mark('deeper_share'),
        ],
        ['闻警', '寂灭雷音的物理压制从8%提高至12%。', mark('bell_suppression')],
        [
          '迅渡',
          '九龙驭风的法力费用降至50。',
          patch(Skill.Speed, 'setCostMp', 50),
        ],
        ['宽律', '二十诸天也可为存活的友方灵兽解除状态。', mark('pet_cleanse')],
        [
          '承露',
          '我入地狱每承接一项状态，额外为自身提供相当于地涌金泉单体基础量15%的回复。',
          mark('transfer_heal'),
        ],
        [
          '依岸',
          '我入地狱的法力费用降至100。',
          patch(Skill.Transfer, 'setCostMp', 100),
        ],
        [
          '断缚',
          '我入地狱承接普通门派封印后，冷却降至7回合。',
          mark('transfer_cooldown'),
        ],
        [
          '守一',
          '本人携带自己施加的如来印时，受到敌方主动直接物理伤害的结果降低6%。',
          mark('self_guard'),
        ],
        [
          '应戒',
          '我入地狱同时承接至少两项状态后，回12点战意。',
          mark('transfer_rage'),
        ],
        [
          '照渡',
          '九龙驭风对拥有自己所施如来印的目标额外影响一次排速。',
          mark('long_speed'),
        ],
        ['坚律', '物理防御提高35点。', panel('physicalDef', 35)],
        ['我入地狱', transfer.definition.description!, grant(transfer)],
        ['静坛', '抵抗封印提高12点。', panel('sealResist', 12)],
      ],
    ),
  ],
};
