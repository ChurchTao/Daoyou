import { BEAST_SPECIES } from '@daoyou/game-content/beasts';
import { findItemDefinition } from '@daoyou/game-content/items';
import type { SummonedBeast } from '@daoyou/game-domain/beasts';
import { expect, it } from 'vitest';
import { learnBeastSkill } from '../inventory/index.js';
import { fuseBeasts } from './fusion.js';
import { generateCapturedBeast } from './generator.js';
import { projectBeastRoster } from './projection.js';

const id = '00000000-0000-4000-8000-000000000001';
function beast(name: string, skills: string[], level = 60): SummonedBeast {
  const species = BEAST_SPECIES.find((entry) => entry.name === name)!;
  return {
    ...generateCapturedBeast(id, id, species.id, level, 42),
    skills,
    skillSlotCapacity: skills.length,
  };
}

it('特殊技能不能通过伪造灵印领悟', () => {
  for (const skillId of [
    'beast.all-seeing',
    'beast.mountain-breaker',
    'beast.radiant-barrier',
    'beast.auspicious-vitality',
    'beast.surprise-spell',
    'beast.innate-wisdom',
    'beast.overwhelming-might',
    'beast.unanticipated',
  ]) {
    const definitionId = `book.${skillId}`;
    expect(findItemDefinition(definitionId)).toBeUndefined();
    expect(() =>
      learnBeastSkill(beast('鸣蛇', [], 0), definitionId, 180, 0),
    ).toThrow();
  }
});

it('可遗传的特殊技能在其他物种正常投影', () => {
  for (const skillId of [
    'beast.innate-wisdom',
    'beast.overwhelming-might',
    'beast.spirit-guard',
    'beast.wind-strike',
    'beast.barrier-breaker',
    'beast.mind-shatter',
    'beast.unanticipated',
  ]) {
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
        result.speciesId === second.speciesId &&
        result.skills.includes(skillId),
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
    expect([...(unit.skills ?? []), ...(unit.passives ?? [])]).toContain(
      skillId,
    );
  }
});

it('御兽师灵印可在其他物种上领悟', () => {
  for (const name of [
    'sweeping-strike',
    'mind-shatter',
    'bloodthirsty-pursuit',
    'barrier-breaker',
    'karmic-retribution',
    'spirit-guard',
    'wind-strike',
  ]) {
    const skill = `beast.${name}`;
    expect(
      learnBeastSkill(beast('钢背猪', [], 0), `book.${skill}`, 180, 0).skills,
    ).toEqual([skill]);
  }
});
