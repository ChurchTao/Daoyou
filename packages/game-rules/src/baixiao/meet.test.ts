import type {
  BaixiaoAnswer,
  BaixiaoBankQuestion,
} from '@daoyou/game-domain/baixiao/meet';
import { BaixiaoQuestionSchema } from '@daoyou/game-domain/baixiao/question';
import { describe, expect, it } from 'vitest';
import {
  planExorcismSettlement,
  planExorcismWinReward,
} from '../dungeon/exorcism/rewards.js';
import { getRealmStageLevel } from '@daoyou/game-domain/progression';
import {
  baixiaoQuotaStatus,
  baixiaoRewardBudget,
  baixiaoRewardsEarned,
  createBaixiaoPaper,
  decideBaixiaoAnswer,
  finishBaixiao,
  scoreBaixiao,
} from './meet.js';

describe('百晓盛会', () => {
  it('按分类、难度及题型抽题，避免重复知识点并固定选项排列', () => {
    const bank = baixiaoQuotaStatus([]).flatMap((quota) => {
      const members: BaixiaoBankQuestion[] = [];
      for (let index = 0; index < quota.count + 5; index++) {
        const key = `${quota.category}-${quota.difficulty}-${index}`;
        const kind = index >= quota.count ? 'choice' : 'judgment';
        members.push({
          id: key,
          knowledgeKey: key,
          category: quota.category,
          difficulty: quota.difficulty,
          kind,
          prompt: '题干',
          options: kind === 'choice' ? ['甲', '乙', '丙', '丁'] : ['是', '否'],
          correct: 0,
          source: '测试',
          explanation: '解析',
        });
      }
      return members;
    });
    expect(
      createBaixiaoPaper(
        bank.filter((question) => question.kind === 'judgment'),
        () => 0,
      ),
    ).toBeNull();
    // Enough single-choice candidates per quota with judgment candidates still in the draw.
    const extra = bank
      .filter((question) => question.kind === 'choice')
      .map((question) => ({
        ...question,
        id: question.id + '-extra',
        knowledgeKey: question.knowledgeKey + '-extra',
      }));
    const available = [...bank, ...extra, { ...bank[0], id: 'same-knowledge' }];
    const paper = createBaixiaoPaper(available, () => 0);
    expect(paper).toHaveLength(25);
    const chosen = paper!.map((slot) =>
      available.find(({ id }) => id === slot.questionId)!,
    );
    expect(new Set(chosen.map((question) => question.knowledgeKey)).size).toBe(
      25,
    );
    expect(
      chosen.filter(({ category }) => category === 'literature'),
    ).toHaveLength(8);
    expect(
      chosen.filter(({ category }) => category === 'history'),
    ).toHaveLength(6);
    expect(chosen.filter(({ category }) => category === 'riddle')).toHaveLength(
      4,
    );
    expect(
      chosen.filter(({ difficulty }) => difficulty === 'easy'),
    ).toHaveLength(6);
    expect(
      chosen.filter(({ difficulty }) => difficulty === 'medium'),
    ).toHaveLength(13);
    expect(
      chosen.filter(({ difficulty }) => difficulty === 'hard'),
    ).toHaveLength(6);
    expect(
      chosen.filter(({ kind }) => kind === 'judgment').length,
    ).toBeLessThanOrEqual(5);
    paper!.forEach(({ order }, index) => {
      expect(order.toSorted()).toEqual(
        chosen[index].options.map((_, option) => option),
      );
    });

    const withoutGame = available.filter(({ category }) => category !== 'game');
    expect(createBaixiaoPaper(withoutGame, () => 0)).toBeNull();
    expect(
      baixiaoQuotaStatus(withoutGame).filter(
        ({ category, available }) => category === 'game' && available === 0,
      ),
    ).toHaveLength(3);

    const website = BaixiaoQuestionSchema.parse({
      knowledgeKey: 'game-easy',
      category: 'game',
      difficulty: 'easy',
      kind: 'choice',
      prompt: '《万界道友》的官方网站是？',
      options: ['idaoyou.cn', 'daoyou.org', '全部都是'],
      correct: 2,
      explanation: '两个域名均为官方网站。',
      source: '项目资料',
    });
    expect(
      BaixiaoQuestionSchema.safeParse({
        ...website,
        options: website.options.slice(0, 2),
        correct: 0,
      }).success,
    ).toBe(false);
    const fullBank = [
      ...available.filter(
        (q) => q.category !== 'game' || q.difficulty !== 'easy',
      ),
      { ...website, id: website.knowledgeKey },
    ];
    const fullPaper = createBaixiaoPaper(fullBank, () => 0, {
      preservePoolOrder: true,
    });
    expect(fullPaper).toHaveLength(25);
    expect(
      fullPaper!.find((slot) => slot.questionId === website.knowledgeKey),
    ).toMatchObject({ order: [1, 2, 0] });
    const fullQuestions = fullPaper!.map(({ questionId }) =>
      fullBank.find(({ id }) => id === questionId)!,
    );
    expect(
      ['literature', 'history', 'riddle', 'science', 'game'].map(
        (category) =>
          fullQuestions.filter((question) => question.category === category)
            .length,
      ),
    ).toEqual([8, 6, 4, 4, 3]);
    expect(
      fullQuestions
        .filter((question) => question.category === 'game')
        .map((question) => question.difficulty)
        .sort(),
    ).toEqual(['easy', 'hard', 'medium']);
    expect(
      ['easy', 'medium', 'hard'].map(
        (difficulty) =>
          fullQuestions.filter((question) => question.difficulty === difficulty)
            .length,
      ),
    ).toEqual([6, 13, 6]);
  });

  it('第 45 秒截止，惩罚只计入成绩，且第 10 次失败优先淘汰', () => {
    const correct = decideBaixiaoAnswer(1000, 45_999, 0, 0);
    const timeout = decideBaixiaoAnswer(1000, 46_000, 0, 0);
    const focus: BaixiaoAnswer = { verdict: 'focus', elapsedMs: 5000 };
    const wrong = decideBaixiaoAnswer(1000, 1500, 1, 0);
    expect(correct).toEqual({ verdict: 'correct', elapsedMs: 44_999 });
    expect(timeout).toEqual({ verdict: 'timeout', elapsedMs: 45_000 });
    const answers = [correct, timeout, focus, wrong];
    expect(scoreBaixiao(answers)).toEqual({
      correct: 1,
      mistakes: 3,
      focus: 1,
      timeout: 1,
      wrong: 1,
      elapsedMs: 95_499,
      penaltyMs: 60_000,
      totalMs: 155_499,
    });
    const result = (count: number, misses: number) =>
      scoreBaixiao([
        ...Array<BaixiaoAnswer>(count).fill(correct),
        ...Array<BaixiaoAnswer>(misses).fill(wrong),
      ]);
    expect(finishBaixiao(result(15, 10))).toBe('eliminated');
    expect(finishBaixiao(result(16, 9))).toBe('cleared');
    expect(finishBaixiao(result(15, 9))).toBeNull();
  });

  it('全对修为等于两局同境普通难度除祟 S，逐题发完完整预算', () => {
    const context = {
      mapRealm: '金丹',
      playerRealm: '金丹',
      difficultyTier: 'normal',
    } as const;
    const level = getRealmStageLevel('金丹', '初期');
    const wins = [1, 2, 3, 4].map((wave) =>
      planExorcismWinReward(1, wave, level, context),
    );
    const settlement = planExorcismSettlement(1, 'S', 'cleared', level, context);
    const expected = 2 * [...wins, settlement].reduce(
      (total, reward) => total + reward.experience,
      0,
    );
    const budget = baixiaoRewardBudget('金丹');
    expect(budget).toEqual({ cultivationExp: expected, spiritStones: 0, insight: 0 });
    expect(baixiaoRewardsEarned(budget, 20).cultivationExp).toBe(Math.floor(expected * 0.8));
    expect(baixiaoRewardsEarned(budget, 25)).toEqual(budget);
  });
});
