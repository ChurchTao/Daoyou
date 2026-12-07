import { describe, expect, it } from 'vitest';
import { storyArrivalHref } from './location.js';
import { openingStoryProgress } from './progress.js';
import { getStoryChapter } from '@daoyou/game-content/story/catalog';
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
  StoryProgressSchema,
  type StoryProgress,
} from '@daoyou/game-domain/story';
import { storySceneOpen } from '@daoyou/game-domain/story/gates';

describe('地点剧情与通路', () => {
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

  it('resumes older chapter-four saves at dinner', () => {
    for (const beatId of ['roots', 'errand']) {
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
    }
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
});

describe('volume one', () => {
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
