import {
  parsePerformanceScript,
  type PerformanceCue,
} from '@daoyou/game-domain/performance';

export const DALEIYIN_GATE_BACKDROP = 'daleiyin-v2.webp';

const bridge: PerformanceCue[] = [
  {
    type: 'narration',
    text: '白水漫过桥上两块石板。第一声钟响时，桥头的横杆还拦着。一担山货翻在桥中央，前篓压住了行人的脚，后篓斜抵在栏上。',
  },
  { type: 'line', speaker: 'guide', text: '师兄，托住后头那篓。前面我来。' },
  {
    type: 'narration',
    text: '同伴抱紧后篓，明心搬开前篓，把那人扶到廊下。等在药廊的白衣菩萨把净瓶往长凳上一搁，伸手接住他的伤腿。',
  },
  {
    type: 'line',
    speaker: 'healer',
    text: '先拿叠布垫着。脚搁稳了，我再解绑带。',
  },
  {
    type: 'narration',
    text: '山货收拢到岸边，明心折回敲了第二声钟，把桥头的横杆抬起来。廊下已有几位行人在等药。',
  },
  {
    type: 'line',
    speaker: 'guide',
    text: '从这儿过，踩没沾水的石板。来问师的话，苦尊者就在廊下那张案前。',
  },
];

const registry: PerformanceCue[] = [
  {
    type: 'narration',
    text: '你穿过药廊。案后的人正在翻名册，见你过来，搁下了笔。',
  },
  { type: 'line', speaker: 'clerk', text: '坐吧。姓名、来处，想清楚了再报。' },
  {
    type: 'line',
    speaker: 'player',
    text: '门里教治伤，也教人挡住刚才那样的险么？',
  },
  {
    type: 'line',
    speaker: 'clerk',
    text: '都教。廊下几个人都等着看伤，得分得出手去照应。桥上那会儿，后篓要是没人托住，先压到的就是弯腰搬前篓的明心。',
  },
  {
    type: 'line',
    speaker: 'clerk',
    text: '想看本门怎么练，去天龙院找镜明。他早课会摆两轮木人。读经去诸天院，拂心会给你拿《侞莱大乘经》。',
  },
];

export function createDaleiyinGateStudy(fromStory = false) {
  const title = fromStory ? '白水边等钟' : '两声钟';
  return parsePerformanceScript({
    id: fromStory ? 'mine-gate-study-daleiyin' : 'mountain-gate-daleiyin',
    title,
    requires: ['gate_guide', 'alchemy_teacher', 'receptionist'],
    cast: {
      player: { name: '你' },
      guide: { name: '{gate_guide}' },
      healer: { name: '{alchemy_teacher}' },
      clerk: { name: '{receptionist}' },
    },
    cues: [
      {
        type: 'scene',
        alt: '雷音岭 · 听钟院',
        src: `/assets/sect/onboarding/${DALEIYIN_GATE_BACKDROP}`,
      },
      { type: 'title', text: title },
      ...bridge,
      ...(fromStory
        ? [
            {
              type: 'narration',
              text: '第二声钟还没散，咪咪的耳朵抖了一下。你把它抱紧些，从横杆底座旁走了过去。',
            },
          ]
        : []),
      {
        type: 'scene',
        alt: '听钟院 · 名册前',
        src: `/assets/sect/onboarding/${DALEIYIN_GATE_BACKDROP}`,
      },
      ...registry,
      { type: 'end', outcome: 'done' },
    ],
  });
}
