import type {
  FormationId,
  FormationSeat,
} from '@daoyou/game-domain/formations';
import {
  FORMATION_MANUAL_ID,
  FormationIdSchema,
} from '@daoyou/game-domain/formations';

type Formation = {
  name: string;
  purpose: string;
  description: string;
  seats: readonly [FormationSeat, FormationSeat, FormationSeat, FormationSeat];
};
const allDamage = (value: number) => ({
  physicalDamage: value,
  spellDamage: value,
});
const allTaken = (value: number) => ({
  physicalTaken: value,
  spellTaken: value,
});
const sky = { ...allDamage(700), speed: -700 };

export const FORMATIONS = {
  gaitian: {
    name: '盖天阵',
    purpose: '全队以速换伤',
    description:
      '古人观日定四时，画天如覆笠。此阵以二分二至为四标，日轮过处，阵影随之转移。',
    seats: [
      { name: '春分', effects: sky },
      { name: '夏至', effects: sky },
      { name: '秋分', effects: sky },
      { name: '冬至', effects: sky },
    ],
  },
  jiugong: {
    name: '九宫阵',
    purpose: '双守带攻',
    description:
      '相传洛水浮出神龟，背负九数。阵图以中五为心，八方沿龟背纹路排开。',
    seats: [
      { name: '中五', effects: allTaken(-800) },
      { name: '坤二', effects: allTaken(-600) },
      { name: '离九', effects: allDamage(400) },
      { name: '坎一', effects: { speed: 300, healPower: 800 } },
    ],
  },
  xunfeng: {
    name: '巽风阵',
    purpose: '双攻双快',
    description:
      '巽风起于东南，入林无声。阵图上山、雷、风、火沿卦圈相接，宛如一线风势绕山而行。',
    seats: [
      { name: '巽', effects: allDamage(800) },
      { name: '离', effects: allDamage(500) },
      { name: '震', effects: { speed: 500 } },
      { name: '艮', effects: { speed: 400 } },
    ],
  },
  sixiang: {
    name: '四象阵',
    purpose: '一快双攻一守',
    description:
      '阵上四面星旗各绣一象，前朱雀，后玄武，左青龙，右白虎。夜里远望，仿佛四方星野落进营中。',
    seats: [
      { name: '青龙', effects: { speed: 500 } },
      { name: '白虎', effects: { physicalDamage: 700 } },
      { name: '朱雀', effects: { spellDamage: 700 } },
      { name: '玄武', effects: allTaken(-700) },
    ],
  },
  qixing: {
    name: '七星阵',
    purpose: '后手法攻与物理补刀',
    description:
      '阵图照北斗七星绘成。斗柄随四时转向，天权一星恰在斗身与斗柄相接之处。',
    seats: [
      { name: '天枢', effects: { spellTaken: -500 } },
      { name: '玉衡', effects: { speed: 400 } },
      { name: '天权', effects: { spellDamage: 1000, speed: -800 } },
      { name: '开阳', effects: { physicalDamage: 600 } },
    ],
  },
  zhuixing: {
    name: '锥行阵',
    purpose: '一人破阵',
    description:
      '旧兵书载有锥行之阵。自高处望去，两翼自前锋斜展，形如一枚凿入石隙的铁锥。',
    seats: [
      { name: '锋尖', effects: { ...allDamage(1000), speed: -600 } },
      { name: '左翼', effects: { physicalTaken: -600 } },
      { name: '右翼', effects: { spellTaken: -600 } },
      { name: '后队', effects: allDamage(500) },
    ],
  },
  yanxing: {
    name: '雁行阵',
    purpose: '全队提速',
    description:
      '相传阵师于秋江观雁，见领雁破风，两列随后斜展，便把雁群过水时的疏密绘入阵图。',
    seats: [
      { name: '领雁', effects: { speed: 600 } },
      { name: '左雁', effects: { speed: 400 } },
      { name: '右雁', effects: { speed: 400 } },
      { name: '殿雁', effects: { speed: 300 } },
    ],
  },
  xuanwu: {
    name: '玄武阵',
    purpose: '专防法术',
    description:
      '北方七宿合成龟蛇之象。室、壁二宿相倚如城垣，斗与危在阵外勾出蛇形。',
    seats: [
      { name: '室宿', effects: { spellTaken: -1000 } },
      { name: '壁宿', effects: { spellTaken: -800 } },
      { name: '斗宿', effects: { physicalDamage: 500 } },
      { name: '危宿', effects: { spellDamage: 500 } },
    ],
  },
  liuhua: {
    name: '六花阵',
    purpose: '双辅助先动',
    description:
      '相传此图出自李卫公布阵之法。中军居中，外营环列。入夜营火相连，才看得出六瓣花的轮廓。',
    seats: [
      { name: '中军', effects: allTaken(-600) },
      { name: '左翼', effects: { speed: 500 } },
      { name: '右翼', effects: { speed: 500 } },
      { name: '前军', effects: allDamage(500) },
    ],
  },
  wulei: {
    name: '五雷阵',
    purpose: '保关键队员出手',
    description:
      '旧雷法以五色标五方。青、赤、白、黑分列四向，中央压一方黄雷印，像是把未发的雷声封在了印下。',
    seats: [
      { name: '青雷', effects: { sealTaken: -1000 } },
      { name: '黑雷', effects: { sealTaken: -800 } },
      { name: '白雷', effects: { physicalDamage: 600 } },
      { name: '赤雷', effects: { spellDamage: 600 } },
    ],
  },
} satisfies Record<FormationId, Formation>;

export const HUNT_FORMATION_MANUAL_CHANCE = 0.1;
export const HUNT_FORMATION_MANUALS = FormationIdSchema.options.filter(
  (id) => id !== 'gaitian',
);

export function formationManual(formationId: FormationId) {
  return {
    definitionId: FORMATION_MANUAL_ID,
    quantity: 1,
    instanceData: { formationId },
  };
}

type Diagram = {
  positions: readonly [number, number, number, number];
  marks?: Readonly<Record<number, string>>;
};

export const FORMATION_DIAGRAMS: Record<FormationId, Diagram> = {
  gaitian: { positions: [4, 2, 6, 8] },
  jiugong: {
    positions: [5, 3, 2, 8],
    marks: { 1: '四', 4: '三', 6: '七', 7: '八', 9: '六' },
  },
  xunfeng: { positions: [9, 8, 6, 3] },
  sixiang: { positions: [4, 6, 2, 8] },
  qixing: {
    positions: [1, 3, 2, 6],
    marks: { 4: '天璇', 5: '天玑', 9: '摇光' },
  },
  zhuixing: { positions: [2, 4, 6, 8] },
  yanxing: { positions: [2, 4, 6, 9] },
  xuanwu: { positions: [5, 6, 1, 8], marks: { 2: '牛', 3: '女', 4: '虚' } },
  liuhua: { positions: [5, 4, 6, 2], marks: { 7: '·', 8: '·', 9: '·' } },
  wulei: { positions: [6, 2, 4, 8], marks: { 5: '黄雷' } },
};
