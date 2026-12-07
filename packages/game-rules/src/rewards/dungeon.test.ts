import { describe, expect, it } from 'vitest';
import { findItemDefinition } from '@daoyou/game-content/items';
import {
  appendDungeonReward,
  planDungeonReward,
  planDungeonStepResources,
} from './dungeon.js';
import { DUNGEON_REWARD_PACK } from '@daoyou/game-content/rewards/dungeon';

const originalPack = structuredClone(DUNGEON_REWARD_PACK);
for (const source of Object.values(originalPack.sources)) {
  source.bonusChances = {
    originDew: 0,
    superiorOriginDew: 0,
    superiorBook: 0,
    blueprint: 0,
  };
}

describe('副本混合物品奖励', () => {
  it('材料品质跟随副本等级，不受图纸开放上限影响', () => {
    for (const [level, realm] of [
      [5, '炼气'],
      [25, '筑基'],
      [45, '金丹'],
      [65, '元婴'],
      [85, '化神'],
      [105, '炼虚'],
      [125, '合体'],
      [145, '大乘'],
      [165, '渡劫'],
    ] as const) {
      const pack = structuredClone(originalPack);
      pack.sources.completion.weights = { material: 1, blueprint: 0, book: 0 };
      const plan = planDungeonReward(
        1,
        'completion',
        'completion',
        level as number,
        pack,
      );
      expect(plan.materialRealm).toBe(realm);
      expect(plan.materialCount).toBe(1);
      expect(plan.items).toEqual([]);
    }
  });

  it('多个名额逐件抽取，不因新品类增加总量，且固定种子可复现', () => {
    const pack = structuredClone(originalPack);
    pack.sources.completion.quantity = 8;
    const kinds = new Set<string>();
    let mixed = false;
    for (let seed = 0; seed < 128; seed++) {
      const result = planDungeonReward(
        seed,
        'completion',
        'completion',
        25,
        pack,
      );
      expect(result).toEqual(
        planDungeonReward(seed, 'completion', 'completion', 25, pack),
      );
      expect(
        result.materialCount +
          result.items.reduce((sum, item) => sum + item.quantity, 0),
      ).toBe(8);
      const currentKinds = result.items.map(
        (item) => findItemDefinition(item.definitionId)!.kind,
      );
      if (result.materialCount > 0) currentKinds.push('material');
      currentKinds.forEach((kind) => kinds.add(kind));
      mixed ||= new Set(currentKinds).size > 1;
    }
    expect(kinds).toEqual(new Set(['material', 'blueprint', 'beast_book']));
    expect(mixed).toBe(true);
  });

  it('未命中不产物，已记录的奖励重试不替换', () => {
    const pack = structuredClone(originalPack);
    pack.sources.battle.chance = 0;
    expect(planDungeonReward(1, 'battle:1', 'battle', 25, pack).items).toEqual(
      [],
    );
    const before = [planDungeonReward(1, 'completion', 'completion', 25)];
    expect(
      appendDungeonReward(
        before,
        planDungeonReward(2, 'completion', 'completion', 25),
      ),
    ).toBe(before);
  });
});

describe('秘境额外养成奖励', () => {
  it('额外奖励与基础奖励的随机流隔离', () => {
    const samples = [
      ['exploration', [3, 60, 61, 101]],
      ['battle', [0, 6, 15, 120]],
      ['completion', [0, 1, 6, 17]],
    ] as const;
    for (const [source, seeds] of samples) {
      const seen = new Set<string>();
      let missed = false;
      for (const seed of seeds) {
        const before = planDungeonReward(
          seed,
          source,
          source,
          65,
          originalPack,
        );
        const after = planDungeonReward(seed, source, source, 65);
        expect(after).toEqual(planDungeonReward(seed, source, source, 65));
        expect({ ...after, items: [] }).toEqual({ ...before, items: [] });
        const remainder = new Map(
          after.items.map((item) => [item.definitionId, item.quantity]),
        );
        for (const item of before.items) {
          expect(remainder.get(item.definitionId)).toBeGreaterThanOrEqual(
            item.quantity,
          );
          remainder.set(
            item.definitionId,
            remainder.get(item.definitionId)! - item.quantity,
          );
        }
        const bonus = [...remainder].filter(([, quantity]) => quantity > 0);
        expect(
          bonus.reduce((sum, [, quantity]) => sum + quantity, 0),
        ).toBeLessThanOrEqual(1);
        missed ||= bonus.length === 0;
        for (const [id] of bonus) {
          const definition = findItemDefinition(id)!;
          if (definition.kind === 'blueprint') {
            seen.add('blueprint');
          } else if (definition.kind === 'beast_book') {
            expect(DUNGEON_REWARD_PACK.superiorBooks).toContain(id);
            seen.add('superiorBook');
          } else seen.add(id);
        }
      }
      expect(missed, source).toBe(true);
      expect(seen, source).toEqual(
        new Set([
          'superiorBook',
          'beast.refinement.origin-dew',
          'beast.refinement.superior-origin-dew',
        ]),
      );
    }
  });
});

describe('秘境分环节资源奖励', () => {
  const context = {
    mapRealm: '炼气' as const,
    playerRealm: '炼气' as const,
    dangerScore: 0,
    difficultyTier: 'easy' as const,
  };

  it('探索和胜战按同一境界预算计算，通关节点不重复发放评级资源', () => {
    const exploration = planDungeonStepResources(
      1,
      'exploration:1',
      'exploration',
      context,
    );
    const battle = planDungeonStepResources(1, 'battle:1', 'battle', context);
    expect(exploration.experience).toBe(80);
    expect(battle.experience).toBe(180);
    expect(exploration.spiritStones).toBeGreaterThanOrEqual(52);
    expect(exploration.spiritStones).toBeLessThanOrEqual(130);
    expect(battle.spiritStones).toBeGreaterThanOrEqual(104);
    expect(battle.spiritStones).toBeLessThanOrEqual(260);
    expect(
      planDungeonStepResources(1, 'completion', 'completion', context),
    ).toEqual({
      experience: 0,
      spiritStones: 0,
    });
  });

  it('高境界、危险度和地图难度提高收益，同一种子与来源保持确定', () => {
    const high = {
      mapRealm: '渡劫' as const,
      playerRealm: '渡劫' as const,
      dangerScore: 100,
      difficultyTier: 'boss' as const,
    };
    const first = planDungeonStepResources(9, 'battle:1', 'battle', high);
    const lowDanger = planDungeonStepResources(9, 'battle:1', 'battle', {
      ...high,
      dangerScore: 0,
      difficultyTier: 'easy',
    });
    const highDanger = planDungeonStepResources(9, 'battle:1', 'battle', {
      ...high,
      difficultyTier: 'easy',
    });
    expect(first).toEqual(
      planDungeonStepResources(9, 'battle:1', 'battle', high),
    );
    expect(first.experience).toBe(12474);
    expect(lowDanger.experience).toBeGreaterThan(
      planDungeonStepResources(9, 'battle:1', 'battle', context).experience,
    );
    expect(highDanger.experience).toBeGreaterThan(lowDanger.experience);
    expect(first.experience).toBeGreaterThan(highDanger.experience);
    expect(highDanger.spiritStones).toBeGreaterThan(lowDanger.spiritStones);
    expect(first.spiritStones).toBeGreaterThan(highDanger.spiritStones);
  });
});
