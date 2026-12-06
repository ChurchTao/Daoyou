import { StoryChapterSchema } from '@daoyou/game-content/authoring/story';
import { COMBAT_V6_SECT_DEFINITIONS } from '@daoyou/game-content/sects';
import { storyGiftParts } from '@daoyou/game-content/story/gifts';
import { getRealmStageLevel } from '@daoyou/game-domain/progression';
import {
  createEmptySectCombatProgressV6,
  createFreshCombatV6MethodLevels,
} from '../sects/build-state.js';
import { sectV6Change } from '../sects/progression.js';
import { describe, expect, it } from 'vitest';
import { storyArrivalHref } from './location.js';
import { openingStoryProgress } from './progress.js';
import { storyMarkForSignal } from './signals.js';
import {
  getStoryChapter,
  OPENING_STORY_CHAPTER,
} from '@daoyou/game-content/story/catalog';
import {
  acknowledgeBattle,
  acknowledgeGuide,
  acknowledgePerformance,
  acknowledgeStoryPassage,
  noteForgedStoryWeapon,
  noteStoryFact,
  presentStory,
  resolveStory,
  rewindToUnwatchedPerformance,
} from './resolve.js';
import {
  chapterUnlocks,
  emptyStoryFacts,
  MINE_LESSON_METHOD_LEVEL,
  STORY_MARK_FACT_IDS,
  StoryProgressSchema,
  type StoryChapter,
  type StoryProgress,
} from '@daoyou/game-domain/story';
import { storySceneOpen } from '@daoyou/game-domain/story/gates';
import { PRODUCTION_SECT_PRESENTATIONS } from '../sect-organization/production/productionRuntime.js';

describe('地点剧情与通路', () => {
  it('开场连到咪咪，木桥主动进入，断桥后直接迎战', () => {
    const chapter = getStoryChapter();
    const facts = emptyStoryFacts();
    let progress = openingStoryProgress(chapter.id);
    const transitions = [
      [
        'mine-shift-clock-out',
        '/game/story?chapter=mine-shift&beat=work',
        'mine-shed',
      ],
      ['mine-shift-work', 'place=wooden-bridge', 'wooden-bridge'],
      ['mine-shift-bridge', '/game/story/battle?', 'bridge-shoal'],
    ];
    for (const [script, destination, place] of transitions) {
      progress = acknowledgePerformance(
        chapter,
        progress,
        facts,
        script,
        'done',
      ).progress;
      const view = presentStory(chapter, progress, facts);
      expect(storyArrivalHref(view)).toContain(destination);
      expect(view.href).toContain(`place=${place}`);
    }
  });

  it('从旧版早渡演出存档接到新增行程，落点是接引亭', () => {
    const chapter = getStoryChapter('mine-departure');
    const facts = emptyStoryFacts();
    const saved = {
      ...openingStoryProgress(chapter.id),
      beatId: 'morning',
      acks: [
        'mine-departure-care:done',
        'mine-departure-ask:done',
        'mine-departure-routes:done',
      ],
    };
    const onBoard = acknowledgePerformance(
      chapter,
      saved,
      facts,
      'mine-departure-morning',
      'done',
    );
    expect(presentStory(chapter, onBoard.progress, facts)).toMatchObject({
      beatId: 'ferry',
      href: '/game/map-v2?area=TN_MINE_VALLEY&place=village-ferry',
    });
    expect(
      acknowledgeStoryPassage(chapter, onBoard.progress, facts, {
        chapterId: chapter.id,
        beatId: 'ferry',
        passageId: 'village-ferry-to-foothill',
      }).finished,
    ).toBe(true);
    const next = getStoryChapter(chapter.next);
    const landing = presentStory(next, openingStoryProgress(next.id), facts);
    expect(landing.href).toBe(
      '/game/map-v2?area=TN_YUE_01&place=foothill-pavilion',
    );
    expect(storyArrivalHref(landing)).toBe(
      '/game/story?chapter=mine-gate&beat=landing',
    );
  });

  it('从药婆家打开真实灵兽袋，同时保留地图续接入口', () => {
    const chapter = getStoryChapter('mine-departure');
    const facts = emptyStoryFacts();
    const progress = acknowledgePerformance(
      chapter,
      openingStoryProgress(chapter.id),
      facts,
      'mine-departure-care',
      'done',
    ).progress;
    expect(presentStory(chapter, progress, facts)).toMatchObject({
      href: '/game/map-v2?area=TN_MINE_VALLEY&place=herbalist-home',
      playHref:
        '/game/beasts?guide=beast-pouch&chapter=mine-departure&beat=cub',
      guideLesson: 'beast-pouch',
    });
  });

  it('保留第七章旧存档的章幕并结算山门出发', () => {
    const chapter = getStoryChapter('mine-errand');
    const saved = {
      ...openingStoryProgress(chapter.id),
      beatId: 'departure',
      acks: [
        'mine-errand-ask:done',
        'mine-errand-home:done',
        'mine-errand-evening:done',
        'mine-errand-pickup:done',
      ],
    };
    const facts = { ...emptyStoryFacts(), sect_joined: true };
    const current = rewindToUnwatchedPerformance(chapter, saved, facts);
    expect(presentStory(chapter, current, facts).href).toBe(
      '/game/sect?spot=gate',
    );
    const request = {
      chapterId: chapter.id,
      beatId: 'departure',
      passageId: 'sect-gate-to-foothill',
    };
    expect(() =>
      acknowledgeStoryPassage(chapter, current, emptyStoryFacts(), request),
    ).toThrow('当前没有这段行程');
    const completed = acknowledgeStoryPassage(chapter, current, facts, request);
    expect(completed.finished).toBe(true);
    expect(completed.progress.acks).toContain(
      'passage:departure:sect-gate-to-foothill',
    );
  });

  it('先问船，再确认通路，到白水渡接演出并留在现场', () => {
    const chapter = getStoryChapter('mine-baishui');
    const facts = emptyStoryFacts();
    const start = openingStoryProgress(chapter.id);
    const request = {
      chapterId: chapter.id,
      beatId: 'sail',
      passageId: 'foothill-to-baishui',
    };
    expect(() =>
      acknowledgeStoryPassage(chapter, start, facts, request),
    ).toThrow('当前没有这段行程');
    expect(presentStory(chapter, start, facts)).toMatchObject({
      entry: { kind: 'npc', id: 'ahe' },
      playHref: '/game/story?chapter=mine-baishui&beat=ask',
    });
    const asked = acknowledgePerformance(
      chapter,
      start,
      facts,
      'mine-baishui-ask',
      'done',
    ).progress;
    expect(storyArrivalHref(presentStory(chapter, asked, facts))).toContain(
      'from=foothill-pavilion',
    );
    expect(() =>
      acknowledgeStoryPassage(chapter, asked, facts, {
        ...request,
        passageId: 'sect-gate-to-foothill',
      }),
    ).toThrow('当前没有这段行程');
    const arrived = acknowledgeStoryPassage(
      chapter,
      asked,
      facts,
      request,
    ).progress;
    const arrival = presentStory(chapter, arrived, facts);
    expect(arrival).toMatchObject({
      href: '/game/map-v2?area=TN_YUE_01&place=baishui-ferry',
      entry: { kind: 'facility', id: 'ferry-berth' },
    });
    expect(storyArrivalHref(arrival)).toBe(
      '/game/story?chapter=mine-baishui&beat=wait',
    );
    const returned = acknowledgePerformance(
      chapter,
      arrived,
      facts,
      'mine-baishui-wait',
      'done',
    ).progress;
    expect(presentStory(chapter, returned, facts)).toMatchObject({
      beatId: 'returned',
      kind: 'performance',
      location: { placeId: 'baishui-ferry' },
    });
    const resumed = rewindToUnwatchedPerformance(chapter, returned, facts);
    expect(resumed.beatId).toBe('returned');
    expect(
      acknowledgePerformance(chapter, resumed, facts, 'mine-baishui-returned', 'done').finished,
    ).toBe(true);
    const next = getStoryChapter(chapter.next);
    expect(presentStory(next, openingStoryProgress(next.id), facts)).toMatchObject({
      beatId: 'ask-boatman',
      location: { placeId: 'baishui-ferry' },
    });
  });

  it('夜渡停船后，只有胜利和拔旗才能接引船与交药', () => {
    const chapter = getStoryChapter('mine-baishui-night');
    const facts = emptyStoryFacts();
    const warn = acknowledgePerformance(
      chapter,
      openingStoryProgress(chapter.id),
      facts,
      'mine-baishui-warn',
      'done',
    ).progress;
    const flag = acknowledgePerformance(chapter, warn, facts, 'mine-baishui-flag', 'done').progress;
    const battle = 'mine-baishui-rogue';
    const verdict = 'mine-baishui-verdict';
    const lost = acknowledgeBattle(chapter, flag, facts, battle, 'lost').progress;
    expect(() => acknowledgePerformance(chapter, lost, facts, verdict, 'done')).toThrow(
      '胜过这一场才能继续剧情',
    );
    const retry = acknowledgePerformance(chapter, lost, facts, verdict, 'retry').progress;
    expect(retry.beatId).toBe('fight');
    expect(retry.acks).toContain('mine-baishui-flag:done');
    const won = acknowledgeBattle(chapter, retry, facts, battle, 'won').progress;
    expect(acknowledgePerformance(chapter, won, facts, verdict, 'done').finished).toBe(true);

    const next = getStoryChapter(chapter.next);
    const dock = openingStoryProgress(next.id);
    const passage = { chapterId: next.id, beatId: 'cross', passageId: 'baishui-ferry-to-town' };
    expect(() => acknowledgeStoryPassage(next, dock, facts, passage)).toThrow('当前没有这段行程');
    const ready = acknowledgePerformance(next, dock, facts, 'mine-baishui-signal', 'done').progress;
    const arrived = acknowledgeStoryPassage(next, ready, facts, passage).progress;
    expect(presentStory(next, arrived, facts)).toMatchObject({
      location: { placeId: 'baishui-town' },
      entry: { kind: 'npc', id: 'pharmacy-keeper' },
    });
    const delivered = acknowledgePerformance(next, arrived, facts, 'mine-baishui-deliver', 'done').progress;
    expect(presentStory(next, delivered, facts)).toMatchObject({
      beatId: 'delivered',
      kind: 'performance',
      scriptId: 'mine-baishui-morning',
      location: { placeId: 'baishui-town' },
    });
    expect(acknowledgePerformance(next, delivered, facts, 'mine-baishui-morning', 'done').finished).toBe(true);
  });

  it('从白水镇依次返程，气息未恢复时看完指引仍停在泉边', () => {
    const chapter = getStoryChapter('mine-baishui-recovery');
    const facts = emptyStoryFacts();
    facts.sect_joined = true;
    let state = openingStoryProgress(chapter.id);
    const travels = [
      ['return-cross', 'baishui-town-to-ferry'],
      ['return-upstream', 'baishui-to-foothill'],
      ['return-sect', 'foothill-to-own-sect'],
    ] as const;
    for (const [beatId, passageId] of travels) {
      const input = { chapterId: chapter.id, beatId, passageId };
      if (beatId === 'return-sect') {
        expect(() => acknowledgeStoryPassage(chapter, state, { ...facts, sect_joined: false }, input))
          .toThrow('当前没有这段行程');
      }
      state = acknowledgeStoryPassage(chapter, state, facts, input).progress;
    }
    expect(state.beatId).toBe('home');
    const atSpring = acknowledgePerformance(chapter, state, facts, 'mine-baishui-home', 'done').progress;
    expect(storyArrivalHref(presentStory(chapter, atSpring, facts))).toContain('/game/inn');
    expect(acknowledgeGuide(chapter, atSpring, facts, 'baishui-spring').progress.beatId).toBe('recover');
    expect(noteStoryFact(chapter, atSpring, facts, 'spring_recovered').progress.beatId).toBe('reflect');
    expect(resolveStory(chapter, atSpring, { ...facts, condition_restored: true }).progress.beatId).toBe('reflect');
  });

  it('备料只领一次，看教学后仍须实际炼出任意一炉丹', () => {
    const chapter = getStoryChapter('mine-foundation-pill');
    const facts = emptyStoryFacts();
    const asked = acknowledgePerformance(chapter, openingStoryProgress(chapter.id), facts, 'mine-foundation-ask', 'done');
    expect(asked.grants).toEqual(['foundation-furnace-lesson']);
    expect(resolveStory(chapter, asked.progress, facts).grants).toEqual([]);
    const watched = acknowledgeGuide(chapter, asked.progress, facts, 'foundation-first-furnace').progress;
    expect(watched.beatId).toBe('furnace');
    expect(() => acknowledgePerformance(chapter, watched, facts, 'mine-foundation-ready', 'done'))
      .toThrow('当前没有这场演出');
    const made = noteStoryFact(chapter, watched, facts, 'alchemy_crafted');
    expect(made.progress.beatId).toBe('pill-ready');
    expect(acknowledgePerformance(chapter, made.progress, facts, 'mine-foundation-ready', 'done').progress.beatId)
      .toBe('prepared');
  });

  it('旧教学炉存档按本章成丹记录续接长老，不重复发料', () => {
    const chapter = getStoryChapter('mine-foundation-pill');
    const facts = emptyStoryFacts();
    const asked = acknowledgePerformance(chapter, openingStoryProgress(chapter.id), facts, 'mine-foundation-ask', 'done');
    for (const mark of ['alchemy_crafted', 'foundation_pill_crafted']) {
      const saved = { ...asked.progress, marks: [mark] };
      const resumed = rewindToUnwatchedPerformance(chapter, saved, facts);
      expect(presentStory(chapter, resumed, facts).beatId).toBe('pill-ready');
      const ready = acknowledgePerformance(chapter, resumed, facts, 'mine-foundation-ready', 'done');
      expect(ready.progress.beatId).toBe('prepared');
      expect(ready.grants).toEqual([]);
    }
    const early = { ...openingStoryProgress(chapter.id), marks: ['alchemy_crafted'] };
    expect(acknowledgePerformance(chapter, early, facts, 'mine-foundation-ask', 'done').progress.beatId)
      .toBe('furnace');
  });

  it('旧筑基丹章末存档可续读，认炉后才开放洞府和宗门的炼器入口', () => {
    const foundation = getStoryChapter('mine-foundation-pill');
    const facts = emptyStoryFacts();
    const saved = {
      ...openingStoryProgress(foundation.id),
      beatId: 'prepared',
      acks: ['mine-foundation-ask:done', 'mine-foundation-ready:done'],
      grants: ['foundation-furnace-lesson'],
      marks: ['foundation_pill_crafted'],
    };
    const resumed = rewindToUnwatchedPerformance(foundation, saved, facts);
    const invitation = presentStory(foundation, resumed, facts);
    expect(invitation).toMatchObject({
      href: '/game',
      playHref: '/game/story?chapter=mine-foundation-pill&beat=prepared',
    });
    expect(storySceneOpen(invitation.unlocked, 'alchemy')).toBe(true);
    expect(storySceneOpen(invitation.unlocked, 'refine')).toBe(false);
    const leaving = acknowledgePerformance(
      foundation,
      resumed,
      facts,
      'mine-forge-invitation',
      'done',
    );
    expect(leaving.finished).toBe(true);
    expect(leaving.grants).toEqual([]);

    const forge = getStoryChapter(foundation.next);
    const atRefinery = openingStoryProgress(forge.id);
    const opened = chapterUnlocks(foundation);
    const visit = presentStory(forge, atRefinery, facts, [], opened);
    expect(storyArrivalHref(visit)).toBe('/game/sect?spot=refinery');
    expect(visit.playHref).toBe('/game/story?chapter=mine-forge&beat=register');
    const facilities = ['refine', 'equipment-codex', 'sect-refinery'];
    expect(facilities.map((scene) => storySceneOpen(visit.unlocked, scene)))
      .toEqual([false, false, false]);

    const registered = acknowledgePerformance(
      forge,
      atRefinery,
      facts,
      'mine-forge-register',
      'done',
    );
    const home = presentStory(forge, registered.progress, facts, [], opened);
    expect(home).toMatchObject({ kind: 'life', href: '/game' });
    expect(facilities.map((scene) => storySceneOpen(home.unlocked, scene)))
      .toEqual([true, true, true]);
    expect(
      acknowledgePerformance(
        forge,
        registered.progress,
        facts,
        'mine-forge-register',
        'done',
      ).progress,
    ).toEqual(registered.progress);
  });
});

const chapter: StoryChapter = {
  id: 'sample',
  track: 'main',
  title: '试章',
  beats: [
    {
      id: 'watch',
      kind: 'performance',
      script: 'sample-play',
      outcome: 'go',
      scene: 'story',
      prompt: '先看完。',
      href: '/game/story',
    },
    {
      id: 'craft',
      kind: 'practice',
      accept: [{ type: 'fact', fact: 'alchemy_crafted' }],
      scene: 'alchemy',
      prompt: '去开炉。',
      href: '/game/craft/alchemy',
      grant: 'herbs',
      reward: 'thanks',
    },
    {
      id: 'stay',
      kind: 'life',
      scene: 'cave',
      prompt: '',
      href: '/game',
      when: {
        fact: 'breakthrough_available',
        prompt: '该破境了。',
        href: '/game/tasks',
      },
    },
  ],
};

function progress(
  beatId: string,
  extra: Partial<StoryProgress> = {},
): StoryProgress {
  return {
    track: 'main',
    storyId: 'sample',
    beatId,
    status: 'active',
    acks: [],
    grants: [],
    marks: [],
    ...extra,
  };
}

describe('story resolver', () => {
  it('loads the arrival chapter and opens on the first performance', () => {
    const arrival = getStoryChapter('arrival');
    const opening = openingStoryProgress('arrival');
    const view = presentStory(arrival, opening, emptyStoryFacts());
    expect(opening.track).toBe('main');
    expect(view.track).toBe('main');
    expect(view.kind).toBe('performance');
    expect(view.scriptId).toBe('arrival-fall');
    expect(view.href).toBe('/game/story');
    expect(view.guideLesson).toBeNull();
  });

  it('advances a performance into a practice and grants once', () => {
    const facts = emptyStoryFacts();
    const first = acknowledgePerformance(
      chapter,
      progress('watch', { marks: ['alchemy_crafted'] }),
      facts,
      'sample-play',
      'go',
    );
    expect(first.progress.beatId).toBe('stay');
    expect(first.grants).toEqual(['herbs', 'thanks']);
    const again = resolveStory(chapter, first.progress, facts);
    expect(again.grants).toEqual([]);
    expect(again.progress.beatId).toBe('stay');
  });

  it('gives the opening bundle when the practice starts, and the reward when it is done', () => {
    const facts = emptyStoryFacts();
    const opened = acknowledgePerformance(
      chapter,
      progress('watch'),
      facts,
      'sample-play',
      'go',
    );
    expect(opened.progress.beatId).toBe('craft');
    expect(opened.grants).toEqual(['herbs']);
    expect(
      presentStory(chapter, opened.progress, facts).guideLesson,
    ).toBeNull();
    const finished = noteStoryFact(
      chapter,
      opened.progress,
      facts,
      'alchemy_crafted',
    );
    expect(finished.progress.beatId).toBe('stay');
    expect(finished.grants).toEqual(['thanks']);
    expect(finished.progress.marks).toEqual(['alchemy_crafted']);
  });

  it('accepts either a watched lesson or the world fact, and can require both', () => {
    const guided: StoryChapter = {
      ...chapter,
      beats: [
        chapter.beats[0]!,
        {
          id: 'craft',
          kind: 'practice',
          accept: [
            { type: 'guide', lesson: 'alchemy-first-furnace' },
            { type: 'fact', fact: 'alchemy_crafted' },
          ],
          scene: 'alchemy',
          prompt: '去开炉。',
          href: '/game/craft/alchemy?guide=alchemy-first-furnace',
        },
        chapter.beats[2]!,
      ],
    };
    const opened = acknowledgePerformance(
      guided,
      progress('watch'),
      emptyStoryFacts(),
      'sample-play',
      'go',
    );
    expect(
      presentStory(guided, opened.progress, emptyStoryFacts()).guideLesson,
    ).toBe('alchemy-first-furnace');
    const watched = acknowledgeGuide(
      guided,
      opened.progress,
      emptyStoryFacts(),
      'alchemy-first-furnace',
    );
    expect(watched.progress.beatId).toBe('stay');
    expect(watched.progress.marks).toEqual(['guide:alchemy-first-furnace']);

    const both: StoryChapter = {
      ...guided,
      beats: [
        guided.beats[0]!,
        { ...guided.beats[1]!, mode: 'all' as const },
        guided.beats[2]!,
      ],
    };
    const waiting = acknowledgeGuide(
      both,
      opened.progress,
      emptyStoryFacts(),
      'alchemy-first-furnace',
    );
    expect(waiting.progress.beatId).toBe('craft');
    expect(
      presentStory(both, waiting.progress, emptyStoryFacts()).guideLesson,
    ).toBeNull();
    const crafted = noteStoryFact(
      both,
      waiting.progress,
      emptyStoryFacts(),
      'alchemy_crafted',
    );
    expect(crafted.progress.beatId).toBe('stay');
  });

  it('lets a beat wait on a world fact without a lesson', () => {
    const parsed = StoryChapterSchema.parse({
      id: 'sample',
      track: 'main',
      title: '试章',
      beats: [
        {
          id: 'fight',
          kind: 'practice',
          accept: [{ type: 'fact', fact: 'dungeon_settled' }],
          scene: 'wild',
          prompt: '外面还有一段路。',
          href: '/game/map-v2',
        },
        {
          id: 'stay',
          kind: 'life',
          scene: 'cave',
          prompt: '',
          href: '/game',
        },
      ],
    });
    expect(
      presentStory(parsed, progress('fight'), emptyStoryFacts()).guideLesson,
    ).toBe(null);
    const won = noteStoryFact(
      parsed,
      progress('fight'),
      emptyStoryFacts(),
      'dungeon_settled',
    );
    expect(won.progress.beatId).toBe('stay');
  });

  it('requires a configured lesson to be a real one, and the link to carry it', () => {
    const fight = {
      id: 'sample',
      track: 'main',
      title: '试章',
      beats: [
        {
          id: 'learn',
          kind: 'practice',
          accept: [{ type: 'guide', lesson: 'missing-lesson' }],
          scene: 'alchemy',
          prompt: '去看看。',
          href: '/game/craft/alchemy?guide=missing-lesson',
        },
      ],
    };
    expect(StoryChapterSchema.safeParse(fight).success).toBe(false);
    expect(
      StoryChapterSchema.safeParse({
        ...fight,
        beats: [
          {
            ...fight.beats[0],
            accept: [{ type: 'guide', lesson: 'alchemy-first-furnace' }],
            href: '/game/craft/alchemy',
          },
        ],
      }).success,
    ).toBe(false);
  });

  it('rejects a lesson the current beat did not ask for', () => {
    expect(() =>
      acknowledgeGuide(
        chapter,
        progress('craft'),
        emptyStoryFacts(),
        'alchemy-first-furnace',
      ),
    ).toThrow('当前没有这场教学');
  });

  it('keeps a life beat in place and only changes its prompt', () => {
    const stayed = progress('stay');
    expect(presentStory(chapter, stayed, emptyStoryFacts()).prompt).toBe('');
    expect(
      presentStory(chapter, stayed, {
        ...emptyStoryFacts(),
        breakthrough_available: true,
      }).href,
    ).toBe('/game/tasks');
    expect(
      resolveStory(chapter, stayed, emptyStoryFacts()).progress.beatId,
    ).toBe('stay');
  });

  it('sends an unstarted arrival record to the opening', () => {
    const arrival = getStoryChapter('arrival');
    const unwatched = progress('entered', { storyId: 'arrival' });
    const rewound = rewindToUnwatchedPerformance(
      arrival,
      unwatched,
      emptyStoryFacts(),
    );
    expect(rewound.beatId).toBe('fall');
    expect(presentStory(arrival, rewound, emptyStoryFacts()).scriptId).toBe(
      'arrival-fall',
    );
  });

  it.each([
    'scent',
    'mouth',
    'lodge',
    'grass',
    'prints',
    'satchel',
    'wound',
    'spring',
    'steady',
    'grip',
  ])('migrates the removed arrival beat %s without losing progress', (beatId) => {
    const arrival = getStoryChapter('arrival');
    const old = progress(beatId, {
      storyId: 'arrival',
      acks: ['arrival-fall:entered', 'arrival-scent:stayed'],
      grants: ['first-herbs'],
      marks: ['guide:cave-layout', 'alchemy_crafted'],
    });
    const migrated = rewindToUnwatchedPerformance(
      arrival,
      old,
      emptyStoryFacts(),
    );
    expect(migrated.beatId).toBe('identity');
    expect(migrated.acks).toEqual(old.acks);
    expect(migrated.grants).toEqual(old.grants);
    expect(migrated.marks).toEqual([...old.marks, 'arrival-v2']);
    expect(presentStory(arrival, old, emptyStoryFacts()).beatId).toBe('identity');
    const continued = acknowledgeGuide(
      arrival,
      old,
      emptyStoryFacts(),
      'cultivator-basics',
    );
    expect(continued.progress.beatId).toBe('pack');
    expect(continued.grants).toEqual([]);
  });

  it('preserves the completed old arrival endpoint without replaying new lessons', () => {
    const arrival = getStoryChapter('arrival');
    for (const status of ['active', 'completed'] as const) {
      const old = progress('entered', {
        storyId: 'arrival',
        status,
        acks: ['arrival-remain:remained'],
        grants: ['first-herbs', 'first-weapon'],
        marks: ['alchemy_crafted', 'weapon_forged'],
      });
      const normalized = rewindToUnwatchedPerformance(
        arrival,
        old,
        emptyStoryFacts(),
      );
      expect(normalized.beatId).toBe('entered');
      expect(normalized.status).toBe(status);
      const resolved = resolveStory(arrival, normalized, emptyStoryFacts());
      expect(resolved.progress.beatId).toBe('entered');
      expect(resolved.grants).toEqual([]);
      expect(presentStory(arrival, resolved.progress, emptyStoryFacts()).kind).toBe(
        'life',
      );
    }
  });

  it('migrates an old active record to the first missing real action', () => {
    const arrival = getStoryChapter('arrival');
    const old = progress('grip', {
      storyId: 'arrival',
      acks: arrival.beats.flatMap((beat) =>
        beat.kind === 'performance' ? [`${beat.script}:${beat.outcome}`] : [],
      ),
      grants: ['first-herbs', 'first-weapon'],
      marks: arrival.beats.flatMap((beat) =>
        beat.kind === 'practice'
          ? beat.accept.flatMap((acceptance) =>
              acceptance.type === 'guide' ? [`guide:${acceptance.lesson}`] : [],
            )
          : [],
      ),
    });
    const facts = emptyStoryFacts();
    const notJoined = resolveStory(arrival, old, facts);
    expect(notJoined.progress.beatId).toBe('door');
    expect(notJoined.grants).toEqual([]);
    facts.sect_joined = true;
    expect(resolveStory(arrival, old, facts).progress.beatId).toBe('hearth');
    const crafted = resolveStory(
      arrival,
      { ...old, marks: [...old.marks, 'alchemy_crafted'] },
      facts,
    );
    expect(crafted.progress.beatId).toBe('forge');
    expect(crafted.grants).toEqual([]);
  });

  it('does not recheck passed live facts after the arrival revision is recorded', () => {
    const arrival = getStoryChapter('arrival');
    const active = progress('seek', {
      storyId: 'arrival',
      acks: arrival.beats
        .slice(0, arrival.beats.findIndex((beat) => beat.id === 'seek'))
        .flatMap((beat) =>
          beat.kind === 'performance' ? [`${beat.script}:${beat.outcome}`] : [],
        ),
      marks: ['arrival-v2'],
    });
    expect(
      rewindToUnwatchedPerformance(arrival, active, emptyStoryFacts()).beatId,
    ).toBe('seek');
    const resolved = resolveStory(arrival, active, emptyStoryFacts());
    expect(resolved.progress.beatId).toBe('seek');
    expect(resolved.grants).toEqual([]);
    const met = noteStoryFact(arrival, active, emptyStoryFacts(), 'qingxi_met');
    expect(met.progress.beatId).toBe('remain');
  });

  it('accepts a Qingxi meeting without requiring a victory or a captured beast', () => {
    const arrival = getStoryChapter('arrival');
    const fact = storyMarkForSignal({ type: 'wild.met', nodeId: 'SAT_TN_08' });
    expect(fact).toBe('qingxi_met');
    const current = progress('seek', {
      storyId: 'arrival',
      marks: ['arrival-v2'],
    });
    const met = noteStoryFact(arrival, current, emptyStoryFacts(), 'qingxi_met');
    expect(met.progress.beatId).toBe('remain');
  });

  it('validates the migration mark without persisting live world facts as marks', () => {
    expect(
      StoryProgressSchema.safeParse(
        progress('home', { storyId: 'arrival', marks: ['arrival-v2'] }),
      ).success,
    ).toBe(true);
    for (const fact of ['weapon_equipped', 'sect_ready']) {
      expect(
        StoryProgressSchema.safeParse(
          progress('home', { storyId: 'arrival', marks: [fact] }),
        ).success,
      ).toBe(false);
    }
  });

  it('requires a real sect membership while allowing its introductory lesson to be optional', () => {
    const arrival = getStoryChapter('arrival');
    const current = progress('door', {
      storyId: 'arrival',
      marks: ['arrival-v2'],
    });
    const facts = emptyStoryFacts();
    expect(
      acknowledgeGuide(arrival, current, facts, 'sect-door').progress.beatId,
    ).toBe('door');
    expect(
      resolveStory(arrival, current, { ...facts, sect_joined: true }).progress
        .beatId,
    ).toBe('ember');
  });

  it('waits for actual path activation before continuing chapter four', () => {
    const chapter = getStoryChapter('mountain-foothill');
    const current = progress('path', { storyId: chapter.id });
    const facts = emptyStoryFacts();
    expect(resolveStory(chapter, current, facts).progress.beatId).toBe('path');
    const view = presentStory(chapter, current, facts);
    expect(view.href).toBe('/game/sect/onboarding?entry=path&from=story');
    expect(view.guideLesson).toBeNull();
    const ready = { ...facts, sect_ready: true };
    const afterClass = resolveStory(chapter, current, ready);
    expect(presentStory(chapter, afterClass.progress, ready)).toMatchObject({
      beatId: 'meal',
      scriptId: 'mountain-chopsticks',
      href: '/game/story',
      guideLesson: null,
      goals: [],
    });
  });

  it.each(['roots', 'errand'])(
    'resumes from dinner for a chapter-four save at the removed %s beat',
    (beatId) => {
      const chapter = getStoryChapter('mountain-foothill');
      const facts = emptyStoryFacts();
      const saved = progress(beatId, {
        storyId: chapter.id,
        acks: [
          'mountain-bamboo:done',
          'mountain-letter-home:done',
          'mountain-register:done',
          'mountain-address:done',
        ],
        marks: beatId === 'errand' ? ['guide:first-attributes'] : [],
      });
      const resumed = rewindToUnwatchedPerformance(chapter, saved, facts);
      expect(resumed).toEqual({ ...saved, beatId: 'meal' });
      expect(presentStory(chapter, saved, facts).scriptId).toBe(
        'mountain-chopsticks',
      );
      const ending = acknowledgePerformance(
        chapter,
        saved,
        facts,
        'mountain-chopsticks',
        'done',
      );
      expect(ending.finished).toBe(true);
      expect(ending.progress.marks).toEqual(saved.marks);
      expect(ending.grants).toEqual([]);
    },
  );

  it.each(['hearth', 'forge', 'equip', 'bag'])(
    'requires the lesson as well as the real action at %s',
    (beatId) => {
      const arrival = getStoryChapter('arrival');
      const beat = arrival.beats.find((entry) => entry.id === beatId)!;
      if (beat.kind !== 'practice') throw new Error('教学幕不是实操');
      const current = progress(beatId, {
        storyId: 'arrival',
        marks: ['arrival-v2'],
      });
      const facts = emptyStoryFacts();
      for (const acceptance of beat.accept) {
        if (acceptance.type !== 'fact') continue;
        if ((STORY_MARK_FACT_IDS as readonly string[]).includes(acceptance.fact)) {
          current.marks.push(acceptance.fact);
        } else {
          facts[acceptance.fact] = true;
        }
      }
      expect(resolveStory(arrival, current, facts).progress.beatId).toBe(beatId);
      const lesson = presentStory(arrival, current, facts).guideLesson!;
      expect(
        acknowledgeGuide(arrival, current, facts, lesson).progress.beatId,
      ).not.toBe(beatId);
    },
  );

  it.each([
    ['hearth', 'first-furnace-lesson'],
    ['forge', 'first-weapon'],
  ])('issues a missing arrival bundle at %s exactly once', (beatId, grant) => {
    const arrival = getStoryChapter('arrival');
    const current = progress(beatId, {
      storyId: 'arrival',
      marks: ['arrival-v2'],
    });
    const first = resolveStory(arrival, current, emptyStoryFacts());
    expect(first.progress.beatId).toBe(beatId);
    expect(first.grants).toEqual([grant]);
    const repeated = resolveStory(arrival, first.progress, emptyStoryFacts());
    expect(repeated.grants).toEqual([]);
    expect(repeated.progress.grants).toEqual([grant]);
  });

  it('funds the new furnace lesson once for an old player who only watched alchemy', () => {
    const arrival = getStoryChapter('arrival');
    const facts = emptyStoryFacts();
    const old = progress('hearth', {
      storyId: 'arrival',
      acks: ['arrival-fall:entered', 'arrival-ember:hearth'],
      grants: ['first-herbs'],
      marks: ['guide:alchemy-first-furnace'],
    });
    let current = rewindToUnwatchedPerformance(arrival, old, facts);
    expect(current.beatId).toBe('home');
    for (const lesson of [
      'cave-layout',
      'cultivator-basics',
      'inventory-basics',
    ]) {
      current = acknowledgeGuide(arrival, current, facts, lesson).progress;
    }
    current = acknowledgePerformance(
      arrival,
      current,
      facts,
      'arrival-creek',
      'slope',
    ).progress;
    current = acknowledgeGuide(arrival, current, facts, 'map-qingxi').progress;
    current = acknowledgePerformance(
      arrival,
      current,
      facts,
      'arrival-gate',
      'gate',
    ).progress;
    facts.sect_joined = true;
    const classroom = resolveStory(arrival, current, facts);
    expect(classroom.progress.beatId).toBe('hearth');
    expect(classroom.grants).toEqual(['first-furnace-lesson']);
    expect(classroom.progress.grants).toEqual([
      'first-herbs',
      'first-furnace-lesson',
    ]);
    expect(resolveStory(arrival, classroom.progress, facts).grants).toEqual([]);
    expect(
      noteStoryFact(arrival, classroom.progress, facts, 'alchemy_crafted')
        .progress.beatId,
    ).toBe('empty-hand');
  });

  it('walks the complete arrival chain through real actions before the first outing', () => {
    const arrival = getStoryChapter('arrival');
    const facts = emptyStoryFacts();
    const issued: string[] = [];
    let current = openingStoryProgress('arrival');
    const accept = (resolution: ReturnType<typeof resolveStory>, beatId: string) => {
      current = resolution.progress;
      issued.push(...resolution.grants);
      expect(current.beatId).toBe(beatId);
    };
    const play = (script: string, outcome: string, beatId: string) =>
      accept(acknowledgePerformance(arrival, current, facts, script, outcome), beatId);
    const guide = (lesson: string, beatId: string) =>
      accept(acknowledgeGuide(arrival, current, facts, lesson), beatId);

    play('arrival-fall', 'entered', 'home');
    guide('cave-layout', 'identity');
    guide('cultivator-basics', 'pack');
    guide('inventory-basics', 'creek');
    play('arrival-creek', 'slope', 'slope');
    guide('map-qingxi', 'gate');
    play('arrival-gate', 'gate', 'door');
    guide('sect-door', 'door');
    expect(presentStory(arrival, current, facts).guideLesson).toBeNull();
    facts.sect_joined = true;
    accept(resolveStory(arrival, current, facts), 'ember');

    play('arrival-ember', 'hearth', 'hearth');
    expect(issued).toEqual(['first-furnace-lesson']);
    guide('alchemy-first-furnace', 'hearth');
    guide('alchemy-first-furnace', 'hearth');
    expect(issued).toEqual(['first-furnace-lesson']);
    accept(noteStoryFact(arrival, current, facts, 'alchemy_crafted'), 'empty-hand');

    play('arrival-handy', 'forge', 'forge');
    expect(issued).toEqual(['first-furnace-lesson', 'first-weapon']);
    guide('forge-first-weapon', 'forge');
    accept(noteStoryFact(arrival, current, facts, 'weapon_forged'), 'equip');
    guide('weapon-equip', 'equip');
    facts.weapon_equipped = true;
    accept(resolveStory(arrival, current, facts), 'pouch');

    play('arrival-pouch', 'pouch', 'path');
    expect(presentStory(arrival, current, facts).href).toBe(
      '/game/sect/onboarding?entry=path&from=story',
    );
    facts.sect_ready = true;
    accept(resolveStory(arrival, current, facts), 'attributes');
    guide('first-attributes', 'bag');
    guide('beast-pouch', 'bag');
    facts.starter_beast = true;
    accept(resolveStory(arrival, current, facts), 'tracks');
    play('arrival-tracks', 'tracks', 'seek');
    accept(noteStoryFact(arrival, current, facts, 'qingxi_met'), 'remain');
    play('arrival-remain', 'remained', 'entered');
    expect(issued).toEqual([
      'first-furnace-lesson',
      'first-weapon',
      'starter-beast',
    ]);
    expect(resolveStory(arrival, current, facts).grants).toEqual([]);
    expect(
      rewindToUnwatchedPerformance(arrival, current, emptyStoryFacts()).beatId,
    ).toBe('entered');
  });

  it('still rejects an unknown arrival beat instead of treating it as legacy', () => {
    const arrival = getStoryChapter('arrival');
    const unknown = progress('not-an-arrival-beat', { storyId: 'arrival' });
    expect(() => resolveStory(arrival, unknown, emptyStoryFacts())).toThrow(
      '剧情幕不存在：not-an-arrival-beat',
    );
    expect(() => presentStory(arrival, unknown, emptyStoryFacts())).toThrow(
      '剧情幕不存在：not-an-arrival-beat',
    );
  });

  it('rejects an outcome that does not belong to the current beat', () => {
    expect(() =>
      acknowledgePerformance(
        chapter,
        progress('watch'),
        emptyStoryFacts(),
        'sample-play',
        'other',
      ),
    ).toThrow('演出结果不属于这一幕');
  });
});

describe('chapters that hand over', () => {
  const linked: StoryChapter = {
    id: 'linked',
    track: 'main',
    title: '接章',
    next: 'arrival',
    beats: [
      {
        id: 'talk',
        kind: 'performance',
        script: 'linked-play',
        outcome: 'go',
        scene: 'story',
        prompt: '先看完。',
        href: '/game/story',
      },
      {
        id: 'grow',
        kind: 'wait',
        until: { type: 'realm', realm: '炼气', stage: '后期' },
        scene: 'retreat',
        prompt: '修至炼气后期。',
        href: '/game/retreat',
      },
    ],
  };
  const at = (beatId: string, extra: Partial<StoryProgress> = {}) =>
    progress(beatId, { storyId: 'linked', ...extra });
  const standing = (realm: '炼气' | '筑基', stage: '初期' | '后期') => ({
    ...emptyStoryFacts(),
    standing: { realm, stage },
  });

  it('holds on a wait beat until the realm is reached', () => {
    const held = acknowledgePerformance(
      linked,
      at('talk'),
      standing('炼气', '初期'),
      'linked-play',
      'go',
    );
    expect(held.progress.beatId).toBe('grow');
    expect(held.finished).toBe(false);
    expect(
      presentStory(linked, held.progress, standing('炼气', '初期')),
    ).toMatchObject({ kind: 'wait', prompt: '修至炼气后期。' });
    expect(resolveStory(linked, held.progress, emptyStoryFacts()).finished).toBe(
      false,
    );
  });

  it('finishes the chapter once the last beat is satisfied', () => {
    for (const facts of [standing('炼气', '后期'), standing('筑基', '初期')]) {
      const done = resolveStory(linked, at('grow'), facts);
      expect(done.finished).toBe(true);
      expect(done.progress.status).toBe('completed');
    }
  });

  it('keeps the flags a performance was allowed to set', () => {
    const kept = acknowledgePerformance(
      linked,
      at('talk'),
      emptyStoryFacts(),
      'linked-play',
      'go',
      { flags: ['note.street', 'note.street'], allowed: ['note.street'] },
    );
    expect(kept.progress.marks).toEqual(['flag:note.street']);
    expect(StoryProgressSchema.safeParse(kept.progress).success).toBe(true);
    expect(
      presentStory(linked, kept.progress, emptyStoryFacts(), ['old.flag']).flags,
    ).toEqual(['old.flag', 'note.street']);
  });

  it('refuses a flag the performance never offers', () => {
    expect(() =>
      acknowledgePerformance(
        linked,
        at('talk'),
        emptyStoryFacts(),
        'linked-play',
        'go',
        { flags: ['made.up'], allowed: ['note.street'] },
      ),
    ).toThrow('演出里没有这个选择');
  });

  it('wants a chapter without a successor to rest on a life beat', () => {
    const { next: _next, ...loose } = linked;
    expect(StoryChapterSchema.safeParse(loose).success).toBe(false);
  });
});

describe('objectives that count', () => {
  const drill: StoryChapter = {
    id: 'drill',
    track: 'main',
    title: '攒本事',
    next: 'arrival',
    beats: [
      {
        id: 'talk',
        kind: 'performance',
        script: 'drill-play',
        outcome: 'go',
        scene: 'story',
        prompt: '先看完。',
        href: '/game/story',
      },
      {
        id: 'work',
        kind: 'objective',
        goals: [
          {
            label: '完成 3 次宗门日常',
            need: { type: 'count', count: 'sect_dailies', atLeast: 3 },
          },
          {
            label: '闭关 1 次',
            need: { type: 'count', count: 'retreats', atLeast: 1 },
          },
        ],
        scene: 'sect-affairs',
        prompt: '为考校做准备。',
        href: '/game/sect/affairs',
      },
    ],
  };
  const at = (beatId: string, extra: Partial<StoryProgress> = {}) =>
    progress(beatId, { storyId: 'drill', ...extra });
  const counted = (dailies: number, retreats: number) => ({
    ...emptyStoryFacts(),
    counts: { sect_dailies: dailies, retreats },
  });

  it('counts only what is done after the beat begins', () => {
    const entered = acknowledgePerformance(
      drill,
      at('talk'),
      counted(10, 4),
      'drill-play',
      'go',
    );
    expect(entered.progress.beatId).toBe('work');
    expect(entered.progress.marks).toEqual([
      'base:work:sect_dailies=10',
      'base:work:retreats=4',
    ]);
    expect(StoryProgressSchema.safeParse(entered.progress).success).toBe(true);
    expect(presentStory(drill, entered.progress, counted(12, 4)).goals).toEqual([
      { label: '完成 3 次宗门日常', done: false, current: 2, target: 3 },
      { label: '闭关 1 次', done: false, current: 0, target: 1 },
    ]);
    expect(resolveStory(drill, entered.progress, counted(13, 4)).finished).toBe(
      false,
    );
    const done = resolveStory(drill, entered.progress, counted(15, 5));
    expect(done.finished).toBe(true);
    expect(presentStory(drill, done.progress, counted(15, 5)).goals).toEqual([
      { label: '完成 3 次宗门日常', done: true, current: 3, target: 3 },
      { label: '闭关 1 次', done: true, current: 1, target: 1 },
    ]);
  });

  it('starts from zero when the beat has no baseline yet', () => {
    expect(presentStory(drill, at('work'), counted(8, 2)).goals).toEqual([
      { label: '完成 3 次宗门日常', done: false, current: 0, target: 3 },
      { label: '闭关 1 次', done: false, current: 0, target: 1 },
    ]);
    const settled = resolveStory(drill, at('work'), counted(8, 2));
    expect(settled.finished).toBe(false);
    expect(settled.progress.marks).toContain('base:work:sect_dailies=8');
  });

  it('leaves other beats without goals', () => {
    expect(presentStory(drill, at('talk'), emptyStoryFacts()).goals).toEqual([]);
  });
});

describe('entries that open along the way', () => {
  const gated: StoryChapter = {
    id: 'gated',
    track: 'main',
    title: '入山',
    next: 'arrival',
    gated: true,
    beats: [
      {
        id: 'talk',
        kind: 'performance',
        script: 'gated-play',
        outcome: 'go',
        scene: 'story',
        prompt: '先看完。',
        href: '/game/story',
        unlocks: ['cave', 'cultivator'],
      },
      {
        id: 'grow',
        kind: 'wait',
        until: { type: 'fact', fact: 'market_bought' },
        scene: 'market',
        prompt: '去坊市买一样东西。',
        href: '/game/market',
        unlocks: ['market'],
      },
    ],
  };
  const at = (beatId: string, extra: Partial<StoryProgress> = {}) =>
    progress(beatId, { storyId: 'gated', ...extra });

  it('lists what has opened up to the current beat', () => {
    expect(
      presentStory(gated, at('talk'), emptyStoryFacts(), [], ['inventory'])
        .unlocked,
    ).toEqual(['inventory', 'cave', 'cultivator']);
    expect(presentStory(gated, at('grow'), emptyStoryFacts()).unlocked).toEqual([
      'cave',
      'cultivator',
      'market',
    ]);
  });

  it('sets no limit outside a gated chapter', () => {
    expect(
      presentStory(chapter, progress('watch'), emptyStoryFacts(), [], ['cave'])
        .unlocked,
    ).toBeNull();
  });

  it('moves on once a noted one-off fact is in', () => {
    const bought = noteStoryFact(
      gated,
      at('grow'),
      emptyStoryFacts(),
      'market_bought',
    );
    expect(bought.finished).toBe(true);
  });
});

describe('volume one', () => {
  it('covers all methods through level 10 at each sect from the four opening chapter rewards', () => {
    const chapterIds = [
      'mine-shift',
      'mine-crossing',
      'mine-departure',
      'mine-gate',
    ];
    const rewards = chapterIds.map((id) =>
      storyGiftParts(getStoryChapter(id).completionGift!).find(
        (part) => part.type === 'resources',
      )!,
    );
    for (const [index, reward] of rewards.slice(1).entries()) {
      expect(reward.cultivationExp).toBeGreaterThan(rewards[index].cultivationExp);
      expect(reward.spiritStones).toBeGreaterThan(rewards[index].spiritStones);
    }
    const cultivationExp = rewards.reduce(
      (total, reward) => total + reward.cultivationExp,
      0,
    );
    const spiritStones = rewards.reduce(
      (total, reward) => total + reward.spiritStones,
      0,
    );
    const characterLevel = getRealmStageLevel('炼气', '初期');
    for (const sect of Object.values(COMBAT_V6_SECT_DEFINITIONS)) {
      let progress = createEmptySectCombatProgressV6(
        sect.id,
        sect.paths[0].id,
        createFreshCombatV6MethodLevels(sect.id),
      );
      let remainingExp = cultivationExp;
      let remainingStones = spiritStones;
      const methods = [...sect.methods].sort(
        (left, right) => Number(right.isPrimary) - Number(left.isPrimary),
      );
      for (const method of methods) {
        const training = sectV6Change(progress, characterLevel, {
          action: 'train',
          membershipId: '00000000-0000-4000-8000-000000000001',
          expectedRevision: 0,
          methodId: method.id,
          targetLevel: MINE_LESSON_METHOD_LEVEL,
        });
        progress = training.progress;
        remainingExp -= training.cost.cultivationExp;
        remainingStones -= training.cost.spiritStones;
        expect(training.cost.comprehensionInsight, sect.id).toBe(0);
      }
      expect(remainingExp, sect.id).toBeGreaterThanOrEqual(0);
      expect(remainingStones, sect.id).toBeGreaterThanOrEqual(0);
      expect(
        Object.values(progress.methods).every(
          (level) => level === MINE_LESSON_METHOD_LEVEL,
        ),
        sect.id,
      ).toBe(true);
    }
  });

  it('routes unfinished lessons through the archive until all sect methods are at the required level', () => {
    const chapter = getStoryChapter('mine-lesson');
    const facts = { ...emptyStoryFacts(), sect_ready: true };
    const saved = progress('form', {
      storyId: chapter.id,
      acks: ['mine-lesson-morning:done'],
      marks: ['sect_trained'],
    });
    const briefing = rewindToUnwatchedPerformance(chapter, saved, facts);
    expect(briefing.beatId).toBe('study-brief');
    const study = acknowledgePerformance(chapter, briefing, facts, 'mine-lesson-study-brief', 'done');
    expect(presentStory(chapter, study.progress, facts)).toMatchObject({
      beatId: 'study',
      href: '/game/sect?spot=archive',
      playHref: '/game/sect/archive?npc=keeper&chapter=mine-lesson&beat=study',
      indicatorFrom: ['/game/sect/archive'],
      entry: { kind: 'npc', id: 'keeper' },
    });
    const practiceFacts = {
      ...facts,
      factProgress: { sect_methods_at_lesson_level: { current: 5, target: 6 } },
    };
    expect(presentStory(chapter, study.progress, practiceFacts).goals).toEqual([
      { label: '已达十级', done: false, current: 5, target: 6 },
    ]);
    expect(noteStoryFact(chapter, study.progress, facts, 'sect_trained').progress.beatId)
      .toBe('study');
    const trainedFacts = {
      ...facts,
      sect_methods_at_lesson_level: true,
    };
    const trained = resolveStory(chapter, study.progress, trainedFacts);
    expect(presentStory(chapter, trained.progress, trainedFacts)).toMatchObject(
      { beatId: 'form', indicatorFrom: ['/game/sect/archive'], goals: [] },
    );
    const skipped = { ...study.progress, beatId: 'form' };
    expect(presentStory(chapter, skipped, facts).beatId).toBe('study');
    expect(() =>
      acknowledgePerformance(chapter, skipped, facts, 'mine-lesson-form', 'done'),
    ).toThrow('当前没有这场演出');
    const finished = { ...saved, acks: [...saved.acks, 'mine-lesson-form:done'] };
    expect(rewindToUnwatchedPerformance(chapter, finished, facts).beatId).toBe('form');
    expect(resolveStory(chapter, finished, facts).finished).toBe(true);
  });

  it('can locate every shared story spot on each sect atlas', () => {
    const spots = new Set<string>();
    let chapter: StoryChapter | undefined = getStoryChapter(OPENING_STORY_CHAPTER);
    while (chapter) {
      for (const beat of chapter.beats) {
        if (beat.location?.kind === 'sect') spots.add(beat.location.spotId);
      }
      chapter = chapter.next ? getStoryChapter(chapter.next) : undefined;
    }
    for (const [id, presentation] of Object.entries(PRODUCTION_SECT_PRESENTATIONS)) {
      const mapped = presentation.map.hotspots.map(({ id: spotId }) => spotId);
      for (const spotId of spots) expect(mapped, id).toContain(spotId);
    }
  });

  it('runs from the opening chapter to a resting beat', () => {
    const seen: string[] = [];
    let current = getStoryChapter(OPENING_STORY_CHAPTER);
    while (current.next && !seen.includes(current.id)) {
      seen.push(current.id);
      current = getStoryChapter(current.next);
    }
    expect(seen).toEqual([
      'mine-shift',
      'mine-crossing',
      'mine-departure',
      'mine-gate',
      'mine-lesson',
      'mine-sparring',
      'mine-errand',
      'mine-baishui',
      'mine-baishui-lamp',
      'mine-baishui-night',
      'mine-baishui-medicine',
      'mine-baishui-recovery',
      'mine-foundation-pill',
    ]);
    expect(seen.slice(0, 4).every((id) => getStoryChapter(id).gated)).toBe(
      true,
    );
    expect(getStoryChapter('mine-gate').beats[0]).toMatchObject({
      id: 'landing',
      kind: 'performance',
      script: 'mine-gate-landing',
    });
    expect(current.gated).toBeUndefined();
    expect(current.id).toBe('mine-forge');
    expect(current.beats.at(-1)?.kind).toBe('life');
  });

  it('takes the player from unlocking the cave to the actual morning lesson', () => {
    const gate = getStoryChapter('mine-gate');
    const facts = emptyStoryFacts();
    const home = acknowledgePerformance(
      gate,
      progress('home', { storyId: gate.id }),
      facts,
      'mine-gate-home',
      'done',
    );
    expect(home.finished).toBe(false);
    expect(presentStory(gate, home.progress, facts)).toMatchObject({
      beatId: 'settle-in',
      guideLesson: 'cave-first-steps',
      href: '/game?guide=cave-first-steps',
      actionLabel: '去上早课',
    });
    expect(
      acknowledgeGuide(gate, home.progress, facts, 'cave-first-steps').finished,
    ).toBe(true);
    expect(gate.next).toBe('mine-lesson');
  });

  it('opens the rest of the map after moving in while the crafting facilities wait for their lessons', () => {
    const facilities = ['alchemy', 'refine', 'sect-alchemy', 'sect-refinery'];
    for (const id of ['mine-lesson', 'mine-sparring', 'mine-errand']) {
      const chapter = getStoryChapter(id);
      const at = openingStoryProgress(id);
      const unlocked = presentStory(chapter, at, emptyStoryFacts()).unlocked;
      expect(storySceneOpen(unlocked, 'sect-onboarding')).toBe(true);
      expect(storySceneOpen(unlocked, 'map')).toBe(true);
      expect(
        facilities.map((scene) => storySceneOpen(unlocked, scene)),
      ).toEqual([false, false, false, false]);
      expect(
        presentStory(chapter, at, emptyStoryFacts(), [], facilities).unlocked,
      ).toBeNull();
    }
    const chapter = getStoryChapter('mine-errand');
    const home = presentStory(
      chapter,
      progress('home', { storyId: chapter.id }),
      emptyStoryFacts(),
    );
    expect(home).toMatchObject({
      arrival: 'activity',
      scriptId: 'mine-errand-home',
    });
  });

  it('plays the end of the shift before sending the player to find Mimi', () => {
    const opening = openingStoryProgress();
    const chapter = getStoryChapter(opening.storyId);
    const facts = emptyStoryFacts();
    expect(opening).toMatchObject({
      storyId: 'mine-shift',
      beatId: 'clock-out',
      status: 'active',
    });
    expect(presentStory(chapter, opening, facts)).toMatchObject({
      href: '/game/map-v2?area=TN_MINE_VALLEY&place=mine-shed',
      resumeHref: '/game/story?chapter=mine-shift&beat=clock-out',
      entry: { kind: 'facility', id: 'weighing-station' },
    });
    const outside = acknowledgePerformance(
      chapter,
      opening,
      facts,
      'mine-shift-clock-out',
      'done',
    );
    expect(outside.grants).toEqual([]);
    const view = presentStory(chapter, outside.progress, facts);
    expect(view).toMatchObject({
      beatId: 'work',
      href: '/game/map-v2?area=TN_MINE_VALLEY&place=mine-shed',
      entry: { kind: 'npc', id: 'mimi' },
    });
    expect(view.resumeHref).toBeUndefined();
    expect(rewindToUnwatchedPerformance(chapter, outside.progress, facts)).toEqual(
      outside.progress,
    );
  });

  it('shows the opening to unwatched saves and keeps completed scenes passed', () => {
    const chapter = getStoryChapter();
    const facts = emptyStoryFacts();
    const unstarted = progress('work', { storyId: chapter.id });
    expect(rewindToUnwatchedPerformance(chapter, unstarted, facts).beatId).toBe(
      'clock-out',
    );
    const atBridge = progress('bridge', {
      storyId: chapter.id,
      acks: ['mine-shift-work:done'],
      grants: ['starter-beast'],
    });
    const current = rewindToUnwatchedPerformance(chapter, atBridge, facts);
    expect(current.beatId).toBe('bridge');
    expect(resolveStory(chapter, current, facts).grants).toEqual([]);
  });

  it('supplies one furnace and requires the actual forged weapon to be worn', () => {
    const chapter = getStoryChapter('mountain-forge');
    const oldWeaponId = 'c73d5efe-a644-4326-97e0-fa8d87f078ca';
    const newWeaponId = 'f509aa35-5bea-49d2-90a9-c7f1161d29b9';
    const facts = { ...emptyStoryFacts(), weapon_equipped: true, equippedWeaponId: oldWeaponId };
    const early = noteForgedStoryWeapon(chapter, openingStoryProgress(chapter.id), facts, oldWeaponId);
    expect(early.progress.marks).toEqual([]);
    let current = early.progress;
    for (const scene of ['ladle', 'grip', 'borrow']) {
      const next = acknowledgePerformance(chapter, current, facts, 'mountain-forge-' + scene, 'done');
      expect(next.grants).toEqual(scene === 'borrow' ? ['first-weapon'] : []);
      current = next.progress;
    }
    expect(current.beatId).toBe('forge');
    expect(acknowledgePerformance(chapter, current, facts, 'mountain-forge-borrow', 'done').grants).toEqual([]);
    expect(acknowledgeGuide(chapter, current, facts, 'forge-first-weapon').progress.beatId).toBe('forge');
    const forged = noteForgedStoryWeapon(chapter, current, facts, newWeaponId);
    expect(forged.progress.beatId).toBe('cool');
    expect(presentStory(chapter, forged.progress, facts)).toMatchObject({
      actionLabel: '听执事说话',
      href: '/game/story',
      indicatorFrom: ['/game/sect/refinery?workspace=craft'],
    });
    expect(StoryProgressSchema.safeParse(forged.progress).success).toBe(true);
    const equip = acknowledgePerformance(chapter, forged.progress, facts, 'mountain-forge-cool', 'done');
    expect(presentStory(chapter, equip.progress, facts)).toMatchObject({
      beatId: 'equip',
      href: `/game/inventory?guide=weapon-equip&item=${newWeaponId}`,
      targetItem: {
        id: newWeaponId,
        missingAction: { href: '/game/sect/refinery?workspace=craft' },
      },
    });
    expect(acknowledgeGuide(chapter, equip.progress, facts, 'weapon-equip').progress.beatId).toBe('equip');
    const ready = { ...facts, equippedWeaponId: newWeaponId };
    const worn = resolveStory(chapter, equip.progress, ready);
    expect(presentStory(chapter, worn.progress, ready)).toMatchObject({
      beatId: 'try',
      actionLabel: '回院里试手',
      indicatorFrom: ['/game/inventory', '/game/cave/storage/new?location=bag'],
    });
  });
});
