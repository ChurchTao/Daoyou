import {
  parsePerformanceScript,
  type PerformanceCue,
} from '@daoyou/game-domain/performance';
import type { CombatV6SectId } from '@daoyou/game-domain/combat';
import { DALEIYIN_MAP_IMAGE } from '../sect-organization/daleiyin/definition.js';
import { GUANGHAN_ARENA } from './guanghan-gate.js';
import { getMountainGateBackdrop } from './mountain-gate-arrivals.js';

export const describe = (text: string) => ({ type: 'narration', text } as const);
export const say = (speaker: string, text: string) =>
  ({ type: 'line', speaker, text } as const);

interface MorningLesson {
  method: string;
  moves: string;
  demo: PerformanceCue[];
  practice: PerformanceCue[];
  note: string;
  request: string;
}

export const morningLessons: Record<CombatV6SectId, MorningLesson> = {
  lingxiao: {
    method: '《红尘问心》',
    moves: '断尘',
    demo: [
      describe('你抱着咪咪赶到院门口，钟还没响完。木人一拳打裂了盾，举盾的少年退到红线外，手里只剩半块木板。'),
      say('peer', '到红线就停了。把猫放我边上吧。'),
      describe('木人在红线前站住了。教习叫来两名佩剑的弟子。先下场的等它举盾一撞，侧身让开，一剑递进它肩下。教习喊停时，木拳还悬在他头边。'),
      describe('第二人朝盾沿连递两剑，木人刚把盾抵紧，第三剑已经劈下去，震得它退了一步。'),
      say('teacher', '照头一个那么等，剑什么时候出，得看对方肯露多大的空当。这路叫斩尘证道。想自己把盾逼开，就学万剑归一。'),
    ],
    practice: [
      describe('你刚握紧木剑，引来的气就散了。教习给你指了个齐肩高的木桩。'),
      say('teacher', '手松开些。第一下省一点，劲留到第三下。'),
      describe('头一剑轻得你差点又往手上使劲。等第二剑也落准了，你才敢把剩下那口气全送出去。第三剑劈进旧痕，震得你差点握不住剑。'),
    ],
    note: '第三剑落下去，手都还麻着。对上木人，出完剑记得退开。',
    request: '轮到我，替我看看哪只脚先退。我一退，盾就举偏了。',
  },
  wuxiang: {
    method: '业火三灾',
    moves: '斩业火',
    demo: [
      describe('莲池边，教习给两只木人的肩头各系一条白布。师兄并指一点，两条白布同时卷起焦边，他指间还留着一点白火。'),
      describe('教习把两只木人放近，叫师兄再送出一道火。火沿两只木人铺开，指间那一点这才散了。'),
      describe('轮到师姐时，她只朝抬拳的木人落了两道寒光。第二道过后，霜爬满了木人的肘弯。旁边那只仍迈步向前。'),
      say('teacher', '两只一起过来，留白火在手，一念成佛能铺开。只想让举拳的那只停片刻，迷心障照着它打。这两手你以后都能学。佛心济世先练铺开的，魔心修罗先练打在一处的。'),
    ],
    practice: [
      describe('教习把「业火三灾」里并指的起手给你走了一遍，在你面前放了两块木靶。'),
      say('teacher', '先看准前面那块。'),
      describe('你照着刚才的手势往前一点。前靶响了，侧靶也跟着响了一声。你收回手，一点白火还浮在指间。'),
    ],
    note: '斩业火先选一只，近旁有敌手时还能照到另一只。出过这一指，看看手边的寂念。',
    request: '轮到我时，帮我看看那一点白火还在不在。我头一回忙着躲拳，收手就忘了看。',
  },
  tianyan: {
    method: '《五气朝元》',
    moves: '森罗缚、焚天流火',
    demo: [
      describe('一个少年端着阵石从场边过。前头的木人让藤缠了脚，他还当能过去，后头那只已经从旁边追上来，险些把他手里的盘子撞翻。'),
      describe('放藤的师姐腕上还有道青印。教习给她摆了两块木靶，请她接一手火。她一抬手，两块靶同时冒烟，青印也换成了火色。'),
      describe('轮到另一人，教习给木人罩了层护光。那人也先放藤，再从手里送出一道白芒。护光当场散了，铜箍上留着一道浅印。'),
      say('teacher', '前面那位是衍法天师。执衡真君也能借那道木印，只是这位看木人护得严，先用金法拆了它的护光。'),
    ],
    practice: [
      describe('教习往你手心放了截枯藤。掌心刚有一点热，你就急着往外推，藤梢只动了动。'),
      say('teacher', '等它缠住了，看看手腕。木印出来，再接火。'),
      describe('再试时，枯藤绕住了练功柱的木脚。你松开手，腕上还有一点青色。教习把《草木知春》和《星火燎原》并在案上，叫你翻到画着那道印的地方。'),
    ],
    note: '两只一起来，先拿森罗缚绊住快的那只。等腕上有了木印，再用焚天流火。',
    request: '我想先用火。你在外头替我瞧瞧，哪只木人先钻出来。',
  },
  youdu: {
    method: '《渡黄泉》',
    moves: '摄魂',
    demo: [
      describe('一个少年刚举好盾，就给木人一拳砸得坐在地上。教习扶他起来，压好木人胸口的纸符，叫他站到原来的砖上，再挡一次。'),
      describe('这回木人抬手前，教习先朝它胸口送了一道气。纸符上的墨晕开了，拳头照样落下来。少年退回原来的砖缝，等木人收拳，又用盾沿顶它肩头。上次只留下一道白印，这回护片应声裂了。'),
      describe('另一个弟子用销魂蚀骨打中气血足的木人。退到场边时，他方才挨打的同伴扶着盾站稳了。'),
      say('teacher', '先下场的练拘魂锁命，后一个练蚀魂摧形。你想先练哪手？'),
    ],
    practice: [
      describe('你头一回只顾着往远处够，木人胸前的纸角一抖，墨迹还在原处。教习叫你看准中间那一竖再松手。'),
      describe('再试时，黑墨沿纸纹散开，像一滴水落在了笔画上。你走到它跟前，那团湿痕还在。'),
    ],
    note: '木人中了摄魂照样出拳。等它收拳时再用盾沿顶，破的是它身上的护片。',
    request: '我举起盾就老想多等一拳。下午我要又错过了，出来你跟我说。',
  },
  jiujie: {
    method: '《九劫天书》',
    moves: '万钧雷狱、五雷天罚',
    demo: [
      describe('你还在台阶下，便听院里炸了一声。一个少年捂着发麻的手走出来，回头数了数靶上的焦痕。'),
      say('peer', '我刚才看中了近的那块板，旁边那块却没挨着。'),
      describe('教习重新摆好两具木人，抬手敕了一道雷。前后两具木人的肩头各炸开一团细屑。'),
      say('teacher', '木人挨得近，就练万钧雷狱。若只看准了一个，把雷聚到一处，用五雷天罚。'),
    ],
    practice: [
      describe('你照着教习的手势起诀，前面那具肩上冒了烟，后面的木板只被震得响了一声。'),
      describe('教习把《九劫天书》翻到你方才念过的那一页，指了指末尾。你把最后一笔完整划完，两具木人身上这才都多了一点焦痕。'),
    ],
    note: '对手并排上来时用万钧雷狱。单独挑出一名敌人，用五雷天罚给他留下劫痕，之后他受到的治疗会少一些。',
    request: '我一紧张就收得太早。下午你替我看一眼，后面的木人挨着雷了没有？',
  },
  bailu: {
    method: '《白鹿正学》',
    moves: '失魂、诛邪',
    demo: [
      describe('你绕过松庭的长案，看见木人口中的符纸亮了。案前的少年退了一步，险些撞翻砚台。'),
      say('senior', '失魂！'),
      describe('木人口中的符纸骤然暗下去，手臂却仍在抬。少年趁这工夫从长案边退开。师兄转向右边的木人，喝了一声「诛邪」，两只木人的木架一齐响了。'),
      say('teacher', '见它口中亮符，便先断它的术。两只一齐逼近，就用诛邪，挑近的那只先打。'),
    ],
    practice: [
      describe('你读得响，到后半句却没剩多少气，收尾那个字含在嘴里。教习抽出《正气长歌》，让你照着念「诛邪」。'),
      say('teacher', '第一个字轻些，留到第二个字，再把气吐完。'),
      describe('你朝近处的木牌念了一遍，两块木牌上的纸符先后掉了下来。'),
    ],
    note: '切磋时，诛邪只须选中一只木人。木人还会动，失魂能止住的是它的法术。',
    request: '我若上场，替我听听「邪」字有没有喊出来。刚才木拳一到跟前，我就忘了开口。',
  },
  wanqiao: {
    method: '《听万窍》',
    moves: '裂云',
    demo: [
      describe('你刚到溪边，竹屋里就响了一声磬。一个少年正在纸上记木人的步子，听见三处铜片齐响，提笔就画了三道。'),
      say('teacher', '再看一眼，中间那只动过。其余两片是磬震响的。'),
      describe('另一名弟子举起短笛，只朝一只木人吹了一声。等那木人走出两步，挨过一下的肩窝又闷闷地响了。'),
      say('teacher', '磬是天籁一路的，一声能送出去这么远。你若想让那一声只落在你点的地方，就学入微。'),
    ],
    practice: [
      describe('教习叫你背过身，在篱笆后敲了两下竹管。第一下你指错了，第二下才听出声从溪面折回来，竹管其实在右手。'),
      describe('轮到你送一声，教习用《风入松》压住蒙在练习板上的布。头一回布只颤了颤。你认准绷得最紧的地方再送一声，布裂开一截，短得你几乎没听见尾音。'),
    ],
    note: '想用裂云打矮的那只，先听脚步。它绕到盾后，脚下照样有声。',
    request: '里头回声一大，我分不清打中了没有。待会儿你在外头替我听一耳朵。',
  },
  guanghan: {
    method: '《时之月》',
    moves: '月刃、月影摇光',
    demo: [
      describe('昨晚隔溪看去，木人还没巴掌大。如今站到跟前，光是它那面圆盾就能遮住你半个身子。一个少年挪了挪脚，给咪咪让出一块干地。'),
      describe('教习手腕一翻，盾沿响了两下。木人肩头浮出白痕，刀背上一弯细月亮起半边。'),
      say('teacher', '月刃一招两下。出了两刀，月相只从新月走到上弦。'),
      describe('他转向旁边的矮木人。刀光分出一股，追上了高个儿肩头的白痕。刀背上的月亮圆了。'),
      say('teacher', '这招月影摇光，满月时打得最重。想留住对手呢？看我脚下。'),
      describe('他撤步收刀，刀背的月光缩作一线。矮木人还没转过身，一层冰就裹住了它。'),
      say('teacher', '新月步能让月相回到新月。这时候用月凝最容易冻住它。《月凝》练到二十级，我再教你这一手。'),
    ],
    practice: [
      describe('你照着盾沿连挥两下。铃只响了一声，第二刀擦着空处过去了。'),
      say('teacher', '它会转。盯着白痕，别盯着盾。'),
      describe('你跟着白痕转过身去。再起手，两声铜铃挨得极近。'),
    ],
    note: '月刃连斩同一目标两次，命中留痕三回合。月影摇光通常打三人，会优先追击带痕的目标。',
    request: '我那第二刀也老落空。轮到我，帮我看看木人往哪边转。',
  },
  daleiyin: {
    method: '《侞莱大乘经》',
    moves: '地涌金泉、如来印',
    demo: [
      describe('天龙院里，镜明把咪咪抱到红线外，才压下闸柄。木人横杆一扫，三面盾同时撞上举盾人的肩。三人都退了半步，有一人捂住肋下。'),
      say('teacher', '三个人都乱了气息。看右边的师姐。'),
      describe('师姐双掌往下一按，金泉沿着三人脚边涌出来。捂肋下的弟子松开手，借这口气站稳，另外两人也重新举起了盾。'),
      describe('镜明收起横杆，让一名弟子站到窄桥板上。木人掉过头，脚尖转向桥板，木拳也抬了起来。'),
      say('teacher', '这一拳只冲桥上那人。如来印得赶在拳落下前。'),
      describe('师姐向桥上结了一印。木拳撞在盾面，弟子脚下一沉，仍踩在桥板上。镜明扳回闸柄，木拳停在半空。'),
      say('teacher', '刚才三个人都受了伤，先学金泉的走慈航普济。要练赶在重击前护住一人，就走金刚承厄。两样法术都能学。'),
    ],
    practice: [
      describe('你把手按上盾沿。镜明才推了一下闸柄，你就急着结印，气息在掌心散了。'),
      say('teacher', '等它前脚踩实。看清它冲谁去，手再抬起来。'),
      describe('这回你等到木人转向桥板。印光贴上盾沿时，木拳还在往下落。'),
    ],
    note: '受伤的人多时先看几个人需要照顾。木拳落下来之前，先护住站在最前面的人。',
    request: '下回我站桥边，你帮我看看木人的脚是朝哪边跨的。',
  },
  xiaoyue: {
    method: '《百兽化形》',
    moves: '虎扑',
    demo: [
      describe('有个少年撑着膝盖站起来。老猿把木人搬回原处，替他捡起护臂。你怀里的咪咪探出头，还在看木人晃着的手。'),
      say('teacher', '正好，看看它怎么扑。'),
      describe('教习拎了截旧绳在地上拖。咪咪肚子伏得快贴到地上，等绳头一动，后腿一蹬，前爪已把绳压住。'),
      describe('场里两个弟子各走了一遍。一个腿上浮起兽形，扑得木人双脚离地。另一个扑过去时给身侧留出半步，一头灰背灵兽跟了上去，也一掌拍在木人的胳膊上。'),
      say('teacher', '头一个练百相化形，借的是灵兽的身手。后一个跟自己的灵兽一道练，叫灵兽同契。你想和咪咪一块儿动手，可以先看看这路。'),
    ],
    practice: [
      describe('头一回你学咪咪往前扑，身子还没压低，后脚就蹬了出去。教习叫你重来，等脚掌踩实了再蹬。'),
      describe('这回你一蹬，两手已经推在木桩上。木桩往后滑过一道旧划痕。你回头看咪咪，绳还压在它爪子底下，后腿正抵着台阶。'),
    ],
    note: '后脚踩实了再扑。若带灵兽上场，记得给它留出地方。',
    request: '刚才我险些扑到地上。你待会儿帮我看看，到底是手快了，还是脚快了？',
  },
};

const cast = {
  player: { name: '你' },
  teacher: { name: '{instructor}' },
  senior: { name: '师兄' },
  peer: { name: '隔壁同门' },
};

export function mineLessonScripts(sectId?: CombatV6SectId) {
  const lesson = sectId ? morningLessons[sectId] : undefined;
  const scene = sectId === 'guanghan' ? GUANGHAN_ARENA : {
    type: 'scene',
    alt: sectId === 'daleiyin' ? '雷音岭 · 天龙院' : '山门 · 练功院',
    src: sectId === 'daleiyin'
      ? DALEIYIN_MAP_IMAGE
      : sectId ? getMountainGateBackdrop(sectId) : undefined,
  } as const;
  const morning = parsePerformanceScript({
    id: 'mine-lesson-morning',
    title: '先学哪一路',
    requires: ['instructor'],
    cast,
    cues: [
      scene,
      { type: 'title', kicker: '早课', text: '先学哪一路' },
      ...(lesson?.demo ?? [
        describe('早课的钟响过，教习正在院里等新人。场边一个少年给咪咪让了块空台阶。'),
      ]),
      { type: 'end', outcome: 'done' },
    ],
  });
  const studyBrief = parsePerformanceScript({
    id: 'mine-lesson-study-brief',
    title: '去读本门心法',
    requires: ['instructor', 'archive_name', 'archive_keeper'],
    cast,
    cues: [
      scene,
      { type: 'title', kicker: '早课', text: '去读本门心法' },
      say(
        'teacher',
        sectId === 'guanghan'
          ? '你要学的御风，也得从引气练起。沿西岸往上，到{archive_name}找{archive_keeper}。先读《时之月》，再把《月影摇光》练到十级，试试隔溪见过的那一招。'
          : sectId === 'daleiyin'
          ? '用金泉或结印，都得先把自己的气息定住。下两段石阶，往左去{archive_name}找{archive_keeper}，先跟他读《侞莱大乘经》。'
          : `御风也得先学会运气。去{archive_name}找{archive_keeper}，先拿${lesson?.method ?? '主心法'}。`,
      ),
      describe('教习交代你先把本门六卷心法各练到十级，再回来试招。'),
      { type: 'end', outcome: 'done' },
    ],
  });
  const form = parsePerformanceScript({
    id: 'mine-lesson-form',
    title: '试试起手',
    requires: ['instructor'],
    cast,
    cues: [
      scene,
      { type: 'title', text: '试试起手' },
      ...(lesson
        ? [
            say('teacher', sectId === 'guanghan'
              ? '从望月台回来了？先试月刃。瞧准了，就打圆盾上头那只铃。'
              : sectId === 'daleiyin'
              ? '在诸天院读过运气的法子了？来，到桥板这边试一次。'
              : '来，照你在阁里练的法子运气。等要出手了再用这口气。'),
            ...lesson.practice,
            { type: 'letter', title: lesson.moves, text: lesson.note },
          ]
        : []),
      say(
        'teacher',
        '下午开木人场。你想拿刚才那招试手，就在簿上写个名字。',
      ),
      describe('那个少年先写了名字，把簿子和笔一并递给你。'),
      say('peer', '你住缺角门槛那间吧？我住隔壁。下午你上场，我给你看着。'),
      say('peer', lesson?.request ?? '轮到我时，也替我瞧瞧怎么出的手。'),
      describe('你接过笔，在少年那一行下头写了名字。'),
      { type: 'end', outcome: 'done' },
    ],
  });
  return [morning, studyBrief, form];
}
