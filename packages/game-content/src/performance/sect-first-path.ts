import {
  parsePerformanceScript,
  type PerformanceCue,
} from '@daoyou/game-domain/performance';
import type { SectCombatPathView } from '@daoyou/game-domain/sects';
import { DALEIYIN_MAP_IMAGE } from '../sect-organization/daleiyin/definition.js';
import { GUANGHAN_ARENA } from './guanghan-gate.js';
import { getMountainGateBackdrop } from './mountain-gate-arrivals.js';

const lessons: Record<string, string> = {
  'lingxiao.path.zhanchen':
    '斩尘证道讲究先出剑。借「惊鸿掠影」抢一步，再用「断尘」逼他接招。练到「无敌」，一口气能出四剑，下一回合仍要调息。',
  'lingxiao.path.guiyi':
    '万剑归一讲究接住来剑。用「惊雷」护住周身，他先动手，你便有机会回剑。练到「山河」，使过「断尘」偶尔可以省去调息。',
  'wuxiang.path.compassion':
    '斩业火收手时，看看指尖。那点白火就是寂念，留着它，一念成佛就能多打一人。若同伴来不及退，先用佛心度厄护住他。',
  'wuxiang.path.wrath': '想叫举拳的那只慢下来，迷心障就照着它打。两道寒光落过再看它身上结没结霜。你若攒起了烈念，一劫为魔还能多打几下。',
  'tianyan.path.hetu':
    '衍法天师讲究相生。木法用过，留一股木气在身上，再用它催火，火便能烧到旁边的敌手。这一路也学护身和疗伤。',
  'tianyan.path.luoshu':
    '执衡真君擅长拆别人的法术。譬如施过木法，再以金法接上，就能破去敌手身上的护持。',
  'youdu.path.soul_judge':
    '对手身上有护持，先用涤魂诀拆。要是同伴眼看要挨重手，魂契共鸣得赶在他倒下以前用。',
  'youdu.path.poison_master':
    '销魂蚀骨往气血足的敌人身上放，伤得越深，队友回得越多。队友要用刀剑抢攻，你先用摄魂拆对手的防备。',
  'jiujie.path.law':
    '霹雳真君善用万钧雷狱同时击打多名敌人。先引雷入体，接下来的法术更容易连击。参透霆威不息后，气血越充足，法连加成越高。',
  'jiujie.path.thunder':
    '踏雷天尊用震霄雷音消耗敌方的法力，五雷天罚压住单个敌人的疗伤。参透断脉雷敕后，可在同伴集火前先下雷敕，让那名敌人受击时多耗法力。',
  'bailu.path.edict':
    '先止住对手的法术，给同伴留个出手的机会。修到光风霁月，身中可解的封印，也能用清心应对。',
  'bailu.path.song':
    '诛邪先取一人，其势可及旁人。修到运转乾坤，首敌气血过半时雷威更重，低于一半时则更容易封住他的法术。',
  'wanqiao.path.resonance':
    '天籁起手用万壑生潮，先压住一片。窍息越足，潮声越重。等潮起得够高，再找那个站不稳的。',
  'wanqiao.path.subtlety':
    '入微先把声收成一线。裂云打得准，窍息也就攒下了。满息时挑个气血见底的，鲲翻沧海击倒他，余势才传得到旁人。',
  'guanghan.path.haoyue':
    '看左边冰壁上这几道刀痕。皓月凌空用月刃留痕，再使月影摇光追着打。修成沧海明月，趁满月使这一招，十有九回能多打一人。',
  'guanghan.path.yanshuang':
    '右边这朵霜花，是练偃月云霜留下的。新月时最容易冻住人。碎玉击破冰后，对手若还站着，就能再试一次月凝。修成敛月清辉，同伴破冰也能让你下次月凝更准。',
  'daleiyin.path.mercy':
    '几个人一同受伤，就先让金泉涌出来，稳住众人的气息。这是慈航普济。修到天降莲花时，只要还有同伴需要救治，一场法雨就能照应全队。',
  'daleiyin.path.vigil':
    '看准谁会挨下一击，在他受伤前结印，这一路叫金刚承厄。修到深处，若同伴被封住手脚，你还能把能承接的封缚移到自己身上。',
  'xiaoyue.path.blood':
    '百相化形以鹏击压住敌阵。再往深处练，合息能暂借你出战灵兽的本领。',
  'xiaoyue.path.bond':
    '灵兽同契先用狮搏、连环击积势，再以鹏击打出这股力。击倒敌方灵兽时，也有机会借到它的本领。',
};

export function createSectFirstPath(
  sectId: string,
  place: string,
  paths: readonly SectCombatPathView[],
  afterMorningDemo = false,
) {
  const teacher = afterMorningDemo ? 'instructor' : 'path_teacher';
  const conversation: PerformanceCue[] = afterMorningDemo
    ? [
        {
          type: 'line',
          speaker: 'teacher',
          text:
            sectId === 'guanghan'
              ? '追着月痕打，选皓月凌空。想练新月凝冰，选偃月云霜。往后想换路，就过石桥去观弦阁找顾清商。'
              : sectId === 'daleiyin'
              ? '一边是救伤，一边是赶在木拳前护人。选一路先练。往后换路，到金顶东边的心禅院找老侞莱。'
              : '看好了就挑一路先练。想换路时，再来找我。',
        },
        {
          type: 'letter',
          text: '换流派不花灵石，心法照用。两路分别修炼经脉，换回来可以接着练。',
        },
      ]
    : [
        {
          type: 'line',
          speaker: 'player',
          text: '先生，听说门里有两种练法。我要怎么挑？',
        },
        ...paths.map((path): PerformanceCue => ({
          type: 'line',
          speaker: 'teacher',
          text: lessons[path.id] ?? path.name + '。' + path.description,
        })),
        {
          type: 'line',
          speaker: 'player',
          text: '我要是先学一路，过些日子想换呢？',
        },
        {
          type: 'line',
          speaker: 'teacher',
          text: '来找我就能换。灵石免了，心法照旧能用。两路的经脉各练各的，日后换回去，你还能接着练。',
        },
      ];
  const cues: PerformanceCue[] = [
    {
      type: 'scene',
      alt: place,
      src:
        sectId === 'guanghan'
          ? afterMorningDemo ? GUANGHAN_ARENA.src : '/assets/sect/onboarding/guanghan-guanxian-v1.webp'
          : sectId === 'daleiyin'
          ? DALEIYIN_MAP_IMAGE
          : getMountainGateBackdrop(sectId),
    },
    { type: 'title', kicker: place, text: '先从哪一路学' },
    ...conversation,
    {
      type: 'choice',
      options: paths.map((path) => ({
        label: '先修' + path.name,
        outcome: path.id,
      })),
    },
    { type: 'end', outcome: 'done' },
  ];
  return parsePerformanceScript({
    id: 'sect-first-path-' + sectId,
    title: '先从哪一路学',
    requires: [teacher],
    cast: { player: { name: '你' }, teacher: { name: `{${teacher}}` } },
    cues,
  });
}
