import { BEAST_SPECIES } from '@daoyou/game-content/beasts';
import { findItemDefinition } from '@daoyou/game-content/items';
import type { SummonedBeast } from '@daoyou/game-domain/beasts';
import { expect, it } from 'vitest';
import { learnBeastSkill } from '../inventory/index.js';
import { fuseBeasts } from './fusion.js';
import { generateCapturedBeast } from './generator.js';
import {
  beastAttributes,
  beastCombatFacts,
  beastPanel,
  projectBeastRoster,
} from './projection.js';

const id = '00000000-0000-4000-8000-000000000001';
function beast(name: string, skills: string[], level = 60): SummonedBeast {
  const species = BEAST_SPECIES.find((entry) => entry.name === name)!;
  return {
    ...generateCapturedBeast(id, id, species.id, level, 42),
    skills,
    skillSlotCapacity: skills.length,
  };
}
function project(input: SummonedBeast) {
  return projectBeastRoster(
    {
      beasts: [input],
      lineup: { carriedBeastIds: [id], leadBeastId: id, revision: 0 },
    },
    id,
    0,
    0,
  )[0];
}

it.each([0, 60, 180])(
  '瑞气盈身在 %d 级使用完整体质与成长，只增加气血面板',
  (level) => {
    const base = beast('麒麟', [], level);
    base.allocatedAttributes.constitution = 57;
    const enhanced = {
      ...base,
      skills: ['beast.auspicious-vitality'],
      skillSlotCapacity: 1,
    };
    const hp = Math.floor(beastAttributes(base).constitution * base.growth * 2);
    const panel = beastPanel(base);
    expect(beastPanel(enhanced)).toEqual({
      ...panel,
      hp: panel.hp + hp,
      maxHp: panel.maxHp + hp,
    });
    expect(project(enhanced).attrs).toEqual(beastPanel(enhanced));
  },
);

it.each(['鸣蛇', '烛尾狐', '九尾狐'])(
  '出奇制胜在%s中均正常投影为被动',
  (name) => {
    const unit = project(beast(name, ['beast.surprise-spell'], 0));
    expect(unit.passives).toEqual(['beast.surprise-spell']);
  },
);

it('观照万象在其他物种中仍正常投影为主动技能', () => {
  const unit = project(beast('鸣蛇', ['beast.all-seeing'], 0));
  expect(unit.skills).toEqual(['beast.all-seeing']);
  expect(unit.passives).toEqual([]);
});

it.each([
  'beast.all-seeing',
  'beast.mountain-breaker',
  'beast.karmic-retribution',
  'beast.radiant-barrier',
  'beast.auspicious-vitality',
  'beast.surprise-spell',
  'beast.innate-wisdom',
  'beast.overwhelming-might',
  'beast.spirit-guard',
  'beast.wind-strike',
  'beast.unanticipated',
])('特殊技能%s不注册灵印，不能通过伪造灵印ID领悟', (skillId) => {
  const definitionId = `book.${skillId}`;
  expect(findItemDefinition(definitionId)).toBeUndefined();
  expect(() =>
    learnBeastSkill(beast('鸣蛇', [], 0), definitionId, 180, 0),
  ).toThrow();
});

it.each([0, 60, 180])(
  '灵慧与凶威在%d级按完整属性进入同一展示／战斗面板',
  (level) => {
    const base = beast('鸣蛇', [], level);
    base.allocatedAttributes.strength = 41;
    base.allocatedAttributes.magic = 23;
    const attributes = beastAttributes(base);
    const panel = beastPanel(base);
    const enhanced = {
      ...base,
      skills: ['beast.innate-wisdom', 'beast.overwhelming-might'],
      skillSlotCapacity: 2,
    };
    expect(beastPanel(enhanced)).toEqual({
      ...panel,
      physicalAtk:
        panel.physicalAtk + Math.floor(attributes.strength * base.growth * 0.2),
      physicalDef: Math.max(
        0,
        panel.physicalDef - Math.floor(attributes.strength * 0.2),
      ),
      magicAtk: panel.magicAtk + Math.floor(attributes.magic * 0.4),
    });
    expect(project(enhanced).attrs).toEqual(beastPanel(enhanced));
    expect(base.allocatedAttributes).toMatchObject({ strength: 41, magic: 23 });
  },
);

it('战斗事实保留完整力量，只记录实际生效铁骨的防御贡献', () => {
  const input = beast('鸣蛇', ['beast.defense', 'beast.advanced-defense'], 60);
  expect(beastCombatFacts(input)).toEqual({
    isBeast: 1,
    strength: beastAttributes(input).strength,
    magic: beastAttributes(input).magic,
    defenseTraining: 48,
  });
  expect(project(input).combatFacts).toEqual(beastCombatFacts(input));
});

it.each([
  'beast.innate-wisdom',
  'beast.overwhelming-might',
  'beast.spirit-guard',
  'beast.wind-strike',
  'beast.barrier-breaker',
  'beast.mind-shatter',
  'beast.unanticipated',
])('%s可以融合到其他物种并正常投影', (skillId) => {
  const first = beast('鸣蛇', [skillId]);
  const second = {
    ...beast('钢背猪', []),
    id: '00000000-0000-4000-8000-000000000002',
  };
  const resultId = '00000000-0000-4000-8000-000000000003';
  const results = Array.from({ length: 32 }, (_, seed) =>
    fuseBeasts(first, second, resultId, seed),
  );
  const inherited = results.find(
    (result) =>
      result.speciesId === second.speciesId && result.skills.includes(skillId),
  );
  expect(inherited).toBeDefined();
  const unit = projectBeastRoster(
    {
      beasts: [inherited!],
      lineup: {
        carriedBeastIds: [resultId],
        leadBeastId: resultId,
        revision: 0,
      },
    },
    id,
    0,
    0,
  )[0];
  expect([...(unit.skills ?? []), ...(unit.passives ?? [])]).toContain(skillId);
});

it.each([
  'sweeping-strike',
  'mind-shatter',
  'bloodthirsty-pursuit',
  'barrier-breaker',
])('御兽师灵印 %s 可以在其他物种上领悟', (name) => {
  const skill = `beast.${name}`;
  expect(
    learnBeastSkill(beast('鸣蛇', [], 0), `book.${skill}`, 180, 0).skills,
  ).toEqual([skill]);
});
