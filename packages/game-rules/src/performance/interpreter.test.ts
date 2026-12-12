import {
  createMountainGateArrival,
  createSectFirstPath,
  getMineGateStudy,
  getPerformanceScript,
  MINE_ROAD_SCRIPT,
  mineRoadFlag,
} from '@daoyou/game-content/performance/catalog';
import { SECT_ORGANIZATION_DEFINITIONS } from '@daoyou/game-content/sect-organization/definitions';
import { GUANGHAN_V6_DEFINITION } from '@daoyou/game-content/sects/guanghan';
import {
  fillPerformanceScript,
  parsePerformanceScript,
  type PerformanceScript,
} from '@daoyou/game-domain/performance';
import { describe, expect, it } from 'vitest';
import { PRODUCTION_SECT_PRESENTATIONS } from '../sect-organization/production/productionRuntime.js';
import {
  createPerformanceState,
  currentPerformanceCue,
  reducePerformance,
} from './interpreter.js';

const script = parsePerformanceScript({
  id: 'sample',
  title: '试演',
  requires: ['name'],
  cast: { guide: { name: '引路人' } },
  cues: [
    {
      type: 'scene',
      src: '/assets/maps/world-overview-v1.webp',
      alt: '山河',
      tone: 'mist',
    },
    { type: 'narration', text: '{name}停下脚步。' },
    { type: 'mark', id: 'ask' },
    { type: 'line', speaker: 'guide', text: '要入山吗？' },
    {
      type: 'choice',
      options: [
        { label: '入山', jump: 'enter' },
        { label: '离开', outcome: 'leave' },
      ],
    },
    { type: 'mark', id: 'enter' },
    {
      type: 'narration',
      text: '山门开了。',
      when: { path: 'name', equals: '别人' },
    },
    { type: 'end', outcome: 'entered' },
  ],
});

function playToChoice(filled: PerformanceScript) {
  const context = { name: '阿青' };
  let state = createPerformanceState(filled, context);
  for (
    let step = 0;
    step < 2 * filled.cues.length &&
    currentPerformanceCue(filled, state)?.type !== 'choice';
    step += 1
  ) {
    state = reducePerformance(filled, context, state, { type: 'advance' });
  }
  return state;
}

describe('主线的宗门问路和到访', () => {
  const sects = Object.values(SECT_ORGANIZATION_DEFINITIONS);

  it('问过一家能折回问另一家，只有收下路帖才记录去处', () => {
    const road = getPerformanceScript(MINE_ROAD_SCRIPT);
    const menu = playToChoice(road);
    const firstChoice = currentPerformanceCue(road, menu);
    if (firstChoice?.type !== 'choice') throw new Error('渡口缺少问路选项');
    expect(firstChoice.options).toHaveLength(sects.length);
    for (const [index, sect] of sects.entries()) {
      let state = reducePerformance(road, {}, menu, { type: 'choose', index });
      for (
        let step = 0;
        step < 10 && currentPerformanceCue(road, state)?.type !== 'choice';
        step++
      ) {
        state = reducePerformance(road, {}, state, { type: 'advance' });
      }
      const question = firstChoice.options[index].label;
      expect(question).toContain(sect.name);
      expect(state.log.slice(menu.log.length)).toEqual([
        expect.objectContaining({ kind: 'said', text: question }),
        expect.objectContaining({ kind: 'line', speaker: '阿禾' }),
      ]);
      const back = reducePerformance(road, {}, state, {
        type: 'choose',
        index: 1,
      });
      expect(currentPerformanceCue(road, back)).toEqual(firstChoice);
      expect(back.log.at(-1)?.text).toBe('（再问一家）');
      expect(back.flags).toEqual([]);
      const chosen = reducePerformance(road, {}, state, {
        type: 'choose',
        index: 0,
      });
      expect(chosen.outcome).toBe('done');
      expect(chosen.flags).toEqual([mineRoadFlag(sect.id)]);
    }
  });

  it('广寒宫两条访宗路径共用接引人，主线携猫，受限访客只能返回', () => {
    const { rooms, map } = PRODUCTION_SECT_PRESENTATIONS.guanghan;
    const context = {
      gate_guide: rooms.gate.actors.find((a) => a.roleKey === 'keeper')!.name,
      receptionist: rooms.hall.actors.find((a) => a.roleKey === 'registry')!
        .name,
    };
    expect(
      map.hotspots.filter((s) => s.visitor?.admission).map((s) => s.id),
    ).toEqual(['gate']);
    const study = getMineGateStudy('guanghan');
    for (const mainStory of [true, false]) {
      for (const admission of ['join', 'member', 'visit'] as const) {
        const arrival = fillPerformanceScript(
          createMountainGateArrival('guanghan', admission, '回山门舆图', {
            study: mainStory ? study : undefined,
            admissionBlock: '暂不可拜入',
          }),
          context,
        );
        const state = playToChoice(arrival);
        const dialogue = state.log
          .filter((e) => e.kind === 'line')
          .map((e) => e.speaker);
        expect(dialogue).toEqual(expect.arrayContaining(['闻溪', '陆砚秋']));
        expect(state.log.some((e) => e.text.includes('咪咪'))).toBe(mainStory);
        expect(state.log.some((e) => e.text === '暂不可拜入')).toBe(
          admission === 'visit',
        );
        const choice = currentPerformanceCue(arrival, state);
        expect(
          choice?.type === 'choice' && choice.options.map((o) => o.outcome),
        ).toEqual(admission === 'visit' ? ['back'] : ['enter', 'back']);
      }
    }
  });

  it('广寒宫投名后入住临溪居，早课与观弦阁分别由教习和引道长老选派', () => {
    const { rooms, scenes } = PRODUCTION_SECT_PRESENTATIONS.guanghan;
    const context = {
      name: '阿青',
      receptionist: rooms.hall.actors.find((a) => a.roleKey === 'registry')!
        .name,
      instructor: rooms.arena.actors.find((a) => a.roleKey === 'instructor')!
        .name,
      path_teacher: rooms.paths.actors.find((a) => a.roleKey === 'guide')!.name,
    };
    const register = fillPerformanceScript(
      getPerformanceScript('mine-gate-register', 'guanghan'),
      context,
    );
    expect(register.cues).toContainEqual(
      expect.objectContaining({ text: expect.stringContaining('沈砺') }),
    );
    const home = fillPerformanceScript(
      getPerformanceScript('mine-gate-home', 'guanghan'),
      context,
    );
    expect(playToChoice(home).log.some((e) => e.text.includes('临溪居'))).toBe(
      true,
    );
    const paths = GUANGHAN_V6_DEFINITION.paths;
    for (const morning of [true, false]) {
      const place = morning ? scenes.arena.title : scenes.paths.title;
      const script = fillPerformanceScript(
        createSectFirstPath('guanghan', place, paths, morning),
        context,
      );
      expect(script.cast.teacher.name).toBe(morning ? '沈砺' : '顾清商');
      expect(script.cues[0]).toMatchObject({
        alt: place,
        src: expect.stringContaining(
          morning ? 'guanghan-shiren' : 'guanghan-guanxian',
        ),
      });
      const choice = currentPerformanceCue(script, playToChoice(script));
      expect(
        choice?.type === 'choice' && choice.options.map((o) => o.outcome),
      ).toEqual(paths.map((p) => p.id));
    }
  });

  it('keeps both Daleiyin visits and their admission decisions connected', () => {
    const study = getMineGateStudy('daleiyin');
    expect(study.id).toBe('mine-gate-study-daleiyin');
    const context = {
      receptionist: '苦尊者',
      gate_guide: '明心',
      alchemy_teacher: '白衣菩萨',
    };
    for (const [admission, mainStory] of [
      ['join', true],
      ['join', false],
      ['visit', false],
      ['member', true],
    ] as const) {
      const arrival = fillPerformanceScript(
        createMountainGateArrival(
          'daleiyin',
          admission,
          '回山门舆图',
          mainStory ? { study } : undefined,
        ),
        context,
      );
      expect(arrival.id).toBe(mainStory ? study.id : 'mountain-gate-daleiyin');
      expect(arrival.cast.guide?.name).toBe('明心');
      expect(arrival.cast.healer?.name).toBe('白衣菩萨');
      expect(arrival.cast.clerk?.name).toBe('苦尊者');
      let state = createPerformanceState(arrival, context);
      for (
        let step = 0;
        step < 2 * arrival.cues.length &&
        currentPerformanceCue(arrival, state)?.type !== 'choice';
        step++
      ) {
        state = reducePerformance(arrival, context, state, { type: 'advance' });
      }
      const choice = currentPerformanceCue(arrival, state);
      expect(
        state.log
          .filter(({ kind }) => kind === 'line')
          .map(({ speaker }) => speaker),
      ).toEqual(expect.arrayContaining(['明心', '白衣菩萨', '苦尊者']));
      expect(
        choice?.type === 'choice' &&
          choice.options.map(({ outcome }) => outcome),
      ).toEqual(admission === 'visit' ? ['back'] : ['enter', 'back']);
    }
  });
});

describe('performance interpreter', () => {
  it('fills declared actor names and rejects undeclared actor tokens', () => {
    const input = {
      id: 'teacher',
      title: '丹房',
      requires: ['teacher'],
      cast: { teacher: { name: '{teacher}' } },
      cues: [
        { type: 'scene', alt: '丹房' },
        { type: 'line', speaker: 'teacher', text: '开炉前先看清药材。' },
        { type: 'end', outcome: 'ready' },
      ],
    };
    const script = parsePerformanceScript(input);
    expect(
      fillPerformanceScript(script, { teacher: '程晚照' }).cast.teacher?.name,
    ).toBe('程晚照');
    expect(script.cast.teacher?.name).toBe('{teacher}');
    expect(() => fillPerformanceScript(script, {})).toThrow(
      '演出缺少填词：teacher',
    );
    expect(() => parsePerformanceScript({ ...input, requires: [] })).toThrow(
      '演出填词未声明：teacher',
    );
  });

  it('returns an outcome from a choice and can restart', () => {
    const filled = fillPerformanceScript(script, { name: '阿青' });
    const choosing = playToChoice(filled);
    const left = reducePerformance(filled, { name: '阿青' }, choosing, {
      type: 'choose',
      index: 1,
    });
    expect(left.finished).toBe(true);
    expect(left.outcome).toBe('leave');
    const restarted = reducePerformance(filled, { name: '阿青' }, left, {
      type: 'restart',
    });
    expect(restarted.finished).toBe(false);
    expect(restarted.cursor).toBe(1);
  });

  describe('page, memory and branches', () => {
    const play = parsePerformanceScript({
      id: 'page',
      title: '纸页',
      requires: [],
      cast: { elder: { name: '许伯', portrait: 'icon:portrait-elder-m' } },
      cues: [
        { type: 'scene', alt: '溪边' },
        { type: 'title', kicker: '太岳山', text: '溪边' },
        { type: 'line', speaker: 'elder', text: '学过？' },
        {
          type: 'choice',
          options: [
            {
              label: '没有。',
              set: 'said-no',
              then: [{ type: 'line', speaker: 'elder', text: '嗯。' }],
            },
            { label: '（摇头）' },
          ],
        },
        { type: 'aside', text: '不是梦。' },
        { type: 'narration', text: '他记得。', when: { flag: 'said-no' } },
        {
          type: 'narration',
          text: '他没看见。',
          when: { flag: 'said-no', absent: true },
        },
        { type: 'scene', alt: '洞府' },
        { type: 'letter', title: '告示', text: '月末考校。' },
        { type: 'recall', lines: ['学过？', '嗯。'] },
        { type: 'end', outcome: 'done' },
      ],
    });

    function run(choice: number, flags: string[] = []) {
      let state = createPerformanceState(play, {}, flags);
      for (let step = 0; step < 40 && !state.ending; step += 1) {
        state =
          currentPerformanceCue(play, state)?.type === 'choice'
            ? reducePerformance(play, {}, state, {
                type: 'choose',
                index: choice,
              })
            : reducePerformance(play, {}, state, { type: 'advance' });
      }
      return state;
    }

    it('skips the other branch and reads flags both ways', () => {
      const state = run(1);
      expect(state.flags).toEqual([]);
      expect(state.log.map((entry) => entry.text)).toEqual([
        '溪边',
        '学过？',
        '（摇头）',
        '不是梦。',
        '他没看见。',
        '月末考校。',
        '学过？\n嗯。',
      ]);
    });
  });
});
