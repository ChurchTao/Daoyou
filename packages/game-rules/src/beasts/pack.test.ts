import progression from '@daoyou/game-content/authoring/beasts/progression' with { type: 'json' };
import skills from '@daoyou/game-content/authoring/beasts/skills' with { type: 'json' };
import species from '@daoyou/game-content/authoring/beasts/species' with { type: 'json' };
import { loadBeastCombatPacks } from '@daoyou/game-content/authoring/beasts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateStarterBeast } from './generator.js';

function input() {
  return structuredClone({ species, skills, progression });
}
function load(p: ReturnType<typeof input>) {
  return loadBeastCombatPacks(p.species, p.skills, p.progression);
}

describe('beast content packs', () => {
  it('rejects invalid authored entries and identifies the bad field', () => {
    for (const [_, change, field] of [
      [
        'duplicate species',
        (p) => {
          p.species.species[1].id = p.species.species[0].id;
        },
        'ID 重复',
      ],
      [
        'unknown initial skill',
        (p) => {
          p.species.species[0].birthSkills.core[0] = 'beast.missing';
        },
        '初始技能不存在',
      ],
      [
        'reversed aptitude',
        (p) => {
          p.species.species[0].aptitudes.attack.min = 1200;
        },
        '下界',
      ],
      [
        'aptitude overflow',
        (p) => {
          p.species.species[0].aptitudes.attack.max = 100001;
        },
        'aptitudes.attack.max',
      ],
      [
        'growth overflow',
        (p) => {
          p.species.species[0].growthMilli.max = 3001;
        },
        'growthMilli.max',
      ],
      [
        'duplicate birth skill',
        (p) => {
          p.species.species[0].birthSkills.core[1] =
            p.species.species[0].birthSkills.core[0];
        },
        '重复',
      ],
      [
        'unknown pool skill',
        (p) => {
          p.species.species[0].birthSkills.core[1] = 'beast.missing';
        },
        '技能不存在',
      ],
      [
        'unknown mechanism',
        (p) => {
          p.skills.skills[0].combat.effects[0].type = 'script';
        },
        'effect',
      ],
      [
        'combat identity override',
        (p) => {
          Object.assign(p.skills.skills[0].combat, { id: 'beast.other' });
        },
        'id',
      ],
      [
        'free expression',
        (p) => {
          Object.assign(p.skills.skills[0].combat.effects[0], { power: 'custom()' });
        },
        'effect',
      ],
      [
        'invalid probability',
        (p) => {
          Object.assign(p.skills.skills[1].combat.hooks![0], { chance: 2 });
        },
        'chance',
      ],
      [
        'duplicate skill',
        (p) => {
          p.skills.skills[1].id = p.skills.skills[0].id;
        },
        'ID 重复',
      ],
      [
        'unknown family reference',
        (p) => {
          p.skills.families[0].normal = 'beast.missing';
        },
        '技能不存在',
      ],
      [
        'normal family skill marked advanced',
        (p) => {
          p.skills.skills[1].advanced = true;
        },
        '技能品级与配对不符',
      ],
      [
        'advanced family skill marked normal',
        (p) => {
          p.skills.skills[2].advanced = false;
        },
        '技能品级与配对不符',
      ],
      [
        'cyclic family',
        (p) => {
          p.skills.families.push({
            normal: 'beast.advanced-combo',
            advanced: 'beast.combo',
          });
        },
        '交叉',
      ],
      [
        'capture bounds',
        (p) => {
          p.progression.capture.minChance = 0.9;
        },
        '捕捉下限',
      ],
      [
        'experience overflow',
        (p) => {
          p.progression.experience.perLevel = 100000;
        },
        '修为存储上限',
      ],
      [
        'reversed species growth',
        (p) => {
          p.species.species[0].growthMilli.min = 1100;
        },
        '下界',
      ],
      [
        'zero health at birth',
        (p) => {
          p.progression.panel.health.attributeCoefficient = 0;
        },
        'panel.health',
      ],
      [
        'negative panel coefficient',
        (p) => {
          p.progression.panel.magicDef.attributeCoefficients.magic = -1;
        },
        'attributeCoefficients.magic',
      ],
      [
        'non-finite coefficient',
        (p) => {
          Object.assign(p.skills.skills[0].combat.effects[0], { coeff: Infinity });
        },
        'effects',
      ],
    ] satisfies readonly [
      string,
      (p: ReturnType<typeof input>) => void,
      string,
    ][]) {
      const p = input();
      change(p);
      expect(() => load(p)).toThrow('.json');
      expect(() => load(p)).toThrow(field);
    }
  });
});

afterEach(() => {
  for (const file of [
    '@daoyou/game-content/authoring/beasts/species',
    '@daoyou/game-content/authoring/beasts/skills',
    '@daoyou/game-content/authoring/beasts/progression',
  ])
    vi.doUnmock(file);
  vi.resetModules();
});

it('uses edited points, experience, lifespan and panel parameters consistently', async () => {
  const copy = structuredClone(progression);
  copy.pointsPerLevel = 6;
  copy.experience = {
    base: 50,
    perLevel: 10,
    perLevelSquared: 0,
    victoryPerEnemyLevel: 10,
  };
  copy.lifespan = {
    deathLoss: 20,
    deployMinimum: 30,
  };
  copy.panel.health = { aptitudeCoefficient: 0, attributeCoefficient: 7 };
  vi.resetModules();
  vi.doMock('@daoyou/game-content/authoring/beasts/progression', () => ({
    default: copy,
  }));
  const { generateStarterBeast: generate } = await import('./generator.js');
  const { beastPanel, canDeployBeast } = await import('./projection.js');
  const { gainBeastExp, nextBeastExp, beastRestCost, loseBeastLifespan } =
    await import('./progression.js');
  const id = '00000000-0000-4000-8000-000000000001';
  const born = generate(id, id, species.species[0].id, 42, 10);
  expect(born.allocatedAttributes.magic).toBe(0);
  expect(born.unallocatedPoints).toBe(110);
  expect(nextBeastExp(10)).toBe(150);
  expect(gainBeastExp(born, 150, 180).unallocatedPoints).toBe(116);
  expect(beastPanel(born).maxHp).toBe(Math.floor(20 * born.growth * 7));
  expect(canDeployBeast({ ...born, currentLifespan: 30 }, 180)).toBe(true);
  expect(canDeployBeast({ ...born, currentLifespan: 29 }, 180)).toBe(false);
  expect(loseBeastLifespan(born).currentLifespan).toBe(980);
  expect(beastRestCost({ ...born, currentLifespan: 961 })).toBe(0);
  expect(beastRestCost({ ...born, vitals: { hp: 1, mp: 0 } })).toBe(200);
});

it('rejects invalid generation configurations', () => {
  for (const [_, edit] of [
    [
      'too small native pool',
      (p: ReturnType<typeof input>) => {
        p.species.species[0].birthSkills.candidates = [];
      },
    ],
    [
      'too large native pool',
      (p: ReturnType<typeof input>) => {
        p.species.species[0].birthSkills.candidates = [
          'beast.wisdom',
          'beast.agility',
          'beast.counter',
          'beast.parry',
          'beast.regeneration',
          'beast.strength',
        ];
      },
    ],
    [
      'too many guaranteed skills',
      (p: ReturnType<typeof input>) => {
        p.species.species[0].birthSkills.core = [
          'beast.spirit-flame',
          'beast.wisdom',
          'beast.agility',
        ];
      },
    ],
    [
      'overlapping skills',
      (p: ReturnType<typeof input>) => {
        p.species.species[0].birthSkills.candidates[0] =
          p.species.species[0].birthSkills.core[0];
      },
    ],
    [
      'unknown candidate',
      (p: ReturnType<typeof input>) => {
        p.species.species[0].birthSkills.candidates[0] = 'beast.missing';
      },
    ],
    [
      'mixed family',
      (p: ReturnType<typeof input>) => {
        p.species.species[0].birthSkills.candidates[1] =
          'beast.advanced-wisdom';
      },
    ],
    [
      'realm mismatch',
      (p: ReturnType<typeof input>) => {
        p.species.species[0].carryLevel = 25;
      },
    ],
    [
      'high level starter',
      (p: ReturnType<typeof input>) => {
        p.species.species.find((s) => s.realm === '筑基')!.starter = true;
      },
    ],
  ] as const) {
    const p = input();
    edit(p);
    expect(() => load(p)).toThrow('species.json');
  }
});

it('未发布的旧版本不进行兼容推断', async () => {
  for (const generationVersion of [
    'summoned_beast_v1',
    'summoned_beast_capture_v1',
  ] as const) {
    const { BeastSchema } = await import('./schema.js');
    const id = '00000000-0000-4000-8000-000000000001';
    const current = generateStarterBeast(id, id, species.species[0].id, 42);
    expect(
      BeastSchema.safeParse({ ...current, generationVersion }).success,
    ).toBe(false);
  }
});
