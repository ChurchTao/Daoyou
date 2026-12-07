import { describe, expect, it } from 'vitest';
import { CommandType, EventType } from '@daoyou/combat-core/enums';
import { createBattle } from '@daoyou/combat-core/session';
import { type LineupUnit } from '@daoyou/combat-core/types';
import { createDaoyouRuleset } from '../combat/daoyou/index.js';
import { COMBAT_V6_SEAL_CURVE_TRAINING_VERSIONS } from '@daoyou/game-domain/combat';
import { BEAST_SKILLS, BEAST_SKILL_FAMILIES, BEAST_SPECIES } from '@daoyou/game-content/beasts';
import { generateStarterBeast } from './generator.js';
import {
  activeBeastSkills,
  projectBeastRoster,
} from './projection.js';

const id = '00000000-0000-4000-8000-000000000001';
function beast(skills: string[]) {
  return {
    ...generateStarterBeast(id, id, BEAST_SPECIES[0].id, 42, 10),
    skills,
    skillSlotCapacity: skills.length,
  };
}
const ruleset = createDaoyouRuleset({
  formulas: {
    physicalHitChance: () => 1,
    spellHitChance: () => 1,
    fluctuationMin: 1,
    fluctuationMax: 1,
    physicalFluctuationMin: 1,
    physicalFluctuationMax: 1,
  },
});
function battle(
  passives: string[] = [],
  seed = 1,
  overrides: Partial<LineupUnit> = {},
  enemyPassives: string[] = [],
) {
  return createBattle({
    seed,
    versions: COMBAT_V6_SEAL_CURVE_TRAINING_VERSIONS,
    ruleset,
    skills: BEAST_SKILLS,
    units: [
      {
        id: 'pet',
        name: 'pet',
        kind: 'player',
        side: 0,
        level: 10,
        skills: [
          'beast.spirit-flame',
          'beast.thunder',
          'beast.falling-rock',
          'beast.water-attack',
        ],
        passives: activeBeastSkills(beast(passives)),
        attrs: {
          hp: 500,
          maxHp: 1000,
          mp: 50,
          maxMp: 100,
          speed: 100,
          physicalAtk: 100,
          magicAtk: 100,
        },
        ...overrides,
      },
      {
        id: 'enemy',
        name: 'enemy',
        kind: 'npc',
        side: 1,
        skills: ['beast.spirit-flame'],
        passives: enemyPassives,
        attrs: {
          hp: 10000,
          mp: 100,
          maxMp: 100,
          speed: 1,
          physicalAtk: 100,
          magicAtk: 100,
        },
      },
    ],
  });
}

describe('经典传承灵印首批', () => {
  it('个人投影中高级技能覆盖同系普通技能', () => {
    for (const { normal, advanced } of BEAST_SKILL_FAMILIES) {
      const b = beast([normal, advanced]);
      expect(activeBeastSkills(b)).toEqual([advanced]);
      const projected = projectBeastRoster(
        {
          beasts: [b],
          lineup: { carriedBeastIds: [id], leadBeastId: id, revision: 0 },
        },
        id,
        0,
        0,
      )[0];
      expect(projected.passives).toEqual([advanced]);
    }
  });

  it('反扑不递归且不响应法术', () => {
    for (const skill of ['beast.counter', 'beast.advanced-counter']) {
      let counters = 0;
      for (let seed = 1; seed <= 32; seed++) {
        for (const spell of [false, true]) {
          const b = battle([skill], seed, {}, [skill]);
          b.submit('pet', { type: CommandType.Defend });
          b.submit(
            'enemy',
            spell
              ? {
                  type: CommandType.Skill,
                  skillId: 'beast.spirit-flame',
                  targets: ['pet'],
                }
              : { type: CommandType.Attack, target: 'pet' },
          );
          b.lockAndResolve();
          const hits = b.log().filter((e) => e.type === EventType.Hit);
          expect(hits.length).toBeLessThanOrEqual(spell ? 1 : 2);
          counters += hits.filter((e) => e.sourceId === 'pet').length;
        }
      }
      expect(counters).toBeGreaterThan(0);
    }
  });
});
