import {
  parsePerformanceScript,
  type PerformanceCue,
  type PerformanceScript,
} from '@daoyou/game-domain/performance';
import { GUANGHAN_MAP_IMAGE } from '../sect-organization/guanghan/definition.js';

export const GUANGHAN_GATE_BACKDROP = 'guanghan-v1.webp';
export const GUANGHAN_ARENA = {
  type: 'scene',
  alt: '广寒宫 · 试刃崖',
  src: '/assets/sect/onboarding/guanghan-shiren-v1.webp',
} as const;
const gate = {
  type: 'scene',
  alt: '广寒宫 · 照水亭',
  src: `/assets/sect/onboarding/${GUANGHAN_GATE_BACKDROP}`,
} as const;

const home = {
  type: 'scene',
  alt: '广寒宫 · 临溪居',
  src: '/assets/sect/onboarding/guanghan-linxi-v1.webp',
} as const;

export function createGuanghanGateStudy(fromStory = false) {
  const title = '哪只铃没响';
  const cues: PerformanceCue[] = [
    gate,
    { type: 'title', text: title },
    {
      type: 'narration',
      text: '桥头一盏纸灯低下来，照出石阶上一层薄冰。提灯的姑娘让你踩着她的脚印进亭。',
    },
    {
      type: 'line',
      speaker: 'guide',
      text: '嘘。看对岸那四只铃。待会儿听听，哪只没响？',
    },
    {
      type: 'narration',
      text: '崖上立着四具木人，肩头各悬一只铜铃。一个白衣弟子连出两刀，最远那具木人肩上亮起一道白痕。',
    },
    {
      type: 'narration',
      text: '她转身朝左一挥。三只铃一齐响起来，连最远的那只也在晃。挨着她手边的那只纹丝不动。',
    },
  ];
  if (fromStory) {
    cues.push({
      type: 'narration',
      text: '铃声都散了，咪咪还伸着脖子，等第四声。',
    });
  }
  return parsePerformanceScript({
    id: fromStory ? 'mine-gate-study-guanghan' : 'mountain-gate-guanghan',
    title,
    requires: ['gate_guide', 'receptionist'],
    cast: {
      player: { name: '你' },
      guide: { name: '{gate_guide}' },
      clerk: { name: '{receptionist}' },
    },
    cues: [
      ...cues,
      {
        type: 'line',
        speaker: 'player',
        text: '手边那只离她最近，怎么偏偏漏了它？',
      },
      {
        type: 'line',
        speaker: 'guide',
        text: '你再瞧最远那具。刚才那两下叫月刃，白痕还在吧？接着使月影摇光，分出去的刀光会先追那道痕。',
      },
      {
        type: 'narration',
        text: '亭里有人搁下笔，把一只旧铜铃推到案边。铃舌上缠着一圈棉线。',
      },
      {
        type: 'line',
        speaker: 'clerk',
        text: '我头一回来，赌那只铃是哑的。特地爬上去拆下来，摇了半宿。',
      },
      { type: 'line', speaker: 'player', text: '那这线呢？' },
      {
        type: 'line',
        speaker: 'clerk',
        text: '隔壁屋的师兄给缠的。他还得睡觉呢。',
      },
      {
        type: 'line',
        speaker: 'clerk',
        text: '咱们练刀，满月时下手最重。月缺时，倒更容易把人冻住。想学这两手，先去望月台读《时之月》。',
      },
      { type: 'end', outcome: 'done' },
    ],
  });
}

const guanghanAfterAdmission = [
  parsePerformanceScript({
    id: 'mine-gate-register',
    title: '投名',
    requires: ['name', 'receptionist', 'instructor'],
    cast: { player: { name: '你' }, clerk: { name: '{receptionist}' } },
    cues: [
      gate,
      { type: 'title', text: '投名' },
      { type: 'narration', text: '那只缠着棉线的铜铃压住了名册一角。' },
      {
        type: 'line',
        speaker: 'clerk',
        text: '往后这册子就收在桂华殿。你叫什么？',
      },
      { type: 'line', speaker: 'player', text: '{name}。' },
      {
        type: 'narration',
        text: '笔尖在纸上停了停。他把册子转过来，等你看过自己的名字才合上。',
      },
      {
        type: 'line',
        speaker: 'clerk',
        text: '过桥往东，去试刃崖找{instructor}。听见铃响就到了。',
      },
      { type: 'end', outcome: 'done' },
    ],
  }),
  parsePerformanceScript({
    id: 'mine-gate-home',
    title: '领洞府钥匙',
    requires: ['instructor'],
    cast: { player: { name: '你' }, teacher: { name: '{instructor}' } },
    cues: [
      GUANGHAN_ARENA,
      { type: 'title', text: '领洞府钥匙' },
      {
        type: 'narration',
        text: '你赶到试刃崖时，最后一串铃声也停了。教习正将两具木人推回棚里。',
      },
      {
        type: 'line',
        speaker: 'player',
        text: '先生，我想学御风。明早上哪儿找你？',
      },
      {
        type: 'line',
        speaker: 'teacher',
        text: '试刃崖。御风先学引气，明早拿木人练。今夜别练，隔溪都听得见。',
      },
      { type: 'narration', text: '他从腰间解下一把钥匙，指向溪边的一排屋子。' },
      {
        type: 'line',
        speaker: 'teacher',
        text: '临溪居，门槛缺了一角的那间归你。',
      },
      { type: 'line', speaker: 'player', text: '咪咪也能住么？' },
      {
        type: 'line',
        speaker: 'teacher',
        text: '当然。明早带它来，给咱们数铃声。',
      },
      home,
      {
        type: 'narration',
        text: '咪咪从门槛的缺口上跳过去，挨着石榻上那卷草席趴下。你把包袱和钥匙搁在矮几上。',
      },
      {
        type: 'narration',
        text: '窗外看得见照水亭的灯。你等了一会儿，只听见溪水从桥洞里流过去。',
      },
      {
        type: 'choice',
        options: [{ label: '（在洞府歇下）', outcome: 'done' }],
      },
      { type: 'end', outcome: 'done' },
    ],
  }),
];

const alchemy = {
  alt: '广寒宫 · 桂下丹房',
  src: '/assets/sect/onboarding/guanghan-danfang-v1.webp',
};
const forge = {
  alt: '广寒宫 · 淬冰坊',
  src: '/assets/sect/onboarding/guanghan-cuibing-v1.webp',
};
const archive = {
  alt: '广寒宫 · 望月台',
  src: '/assets/sect/onboarding/guanghan-wangyue-v1.webp',
};
const grounds = { src: GUANGHAN_MAP_IMAGE };

// 共用章幕只替换场景，保留原有选项、行动结果和对白。多场景按转场顺序排列。
const backdrops: Record<string, { src: string; alt?: string }[]> = {
  'mine-errand-ask': [alchemy],
  'mine-errand-home': [grounds, home],
  'mine-errand-evening': [grounds, GUANGHAN_ARENA, grounds, home],
  'mine-errand-pickup': [alchemy, grounds],
  'mine-baishui-home': [gate],
  'mine-baishui-ask-foundation': [archive],
  'mine-foundation-ask': [alchemy],
  'mine-foundation-ready': [alchemy],
  'mine-forge-invitation': [home],
  'mine-forge-register': [forge],
  'mountain-register': [gate],
  'mountain-address': [gate],
  'mountain-forge-ladle': [forge],
  'mountain-forge-grip': [forge],
  'mountain-forge-borrow': [forge],
  'mountain-forge-cool': [forge],
  'mountain-forge-try': [GUANGHAN_ARENA],
  'mountain-sparring-tooth': [GUANGHAN_ARENA],
  'mountain-sparring-footwork': [GUANGHAN_ARENA],
  'mountain-sparring-watch': [GUANGHAN_ARENA],
};

export function guanghanStoryScripts(
  scripts: ReadonlyMap<string, PerformanceScript>,
) {
  return [
    ...guanghanAfterAdmission,
    ...Object.entries(backdrops).map(([id, scenes]) => {
      const script = scripts.get(id);
      if (
        !script ||
        script.cues.filter((cue) => cue.type === 'scene').length !==
          scenes.length
      ) {
        throw new Error(`广寒宫演出场景与脚本不符：${id}`);
      }
      let index = 0;
      return {
        ...script,
        cues: script.cues.map((cue) =>
          cue.type === 'scene' ? { ...cue, ...scenes[index++] } : cue,
        ),
      };
    }),
  ];
}
