import { describe, expect, it } from 'vitest';
import {
  combatStatusTerm,
  combatTerm,
  parseCombatDescription,
} from '../combat/terms.js';
import { COMBAT_V6_SECT_DEFINITIONS } from './registry.js';
import { TIANYAN_REACTIONS } from './tianyan-foundation.js';

describe('战斗术语解析', () => {
  it('炼体影响统一在通用术语解释，不在宗门描述中单独列举', () => {
    for (const name of ['物理伤害', '法术伤害', '固定伤害', '治疗', '封印']) {
      const description = combatTerm(name)?.description ?? '';
      expect(description, name).toContain('炼体·');
      for (const [track] of description.matchAll(/炼体·../g))
        expect(combatTerm(track), track).toBeDefined();
    }
    for (const sect of Object.values(COMBAT_V6_SECT_DEFINITIONS)) {
      const nodes = sect.paths.flatMap((path) => path.nodes);
      const skills = [
        ...sect.skills,
        ...[...sect.paths, ...nodes].flatMap((entry) => entry.grantSkills ?? []),
      ];
      for (const entry of [
        ...skills.map((skill) => skill.definition),
        ...sect.statuses,
        ...sect.paths,
        ...nodes,
      ]) {
        expect(entry.description ?? '', entry.id).not.toMatch(
          /炼体|法修|物修|法术修炼|攻法修炼|抗法修炼|防御修炼|人物等级|百分点|选靶|合法对象|主行动|\d倍/,
        );
      }
    }
  });

  it('按最长术语拆分并保留数值、标点和未知引用', () => {
    expect(
      parseCombatDescription('新月步5回合，12.5%[[unknown.status]]'),
    ).toEqual([
      { kind: 'term', term: combatTerm('新月步') },
      { kind: 'number', text: '5' },
      { kind: 'text', text: '回合，' },
      { kind: 'number', text: '12.5%' },
      { kind: 'text', text: '[[unknown.status]]' },
    ]);
  });

  it('同名状态按显式 ID 区分，简称复用指定状态', () => {
    const variants = COMBAT_V6_SECT_DEFINITIONS.lingxiao.statuses.filter(
      (s) => s.name === '重创',
    );
    expect(variants.length).toBeGreaterThan(1);
    for (const { id, name, description } of variants) {
      expect(parseCombatDescription(`[[${id}]]`)).toEqual([
        { kind: 'term', term: { name, description } },
      ]);
    }
    expect(combatTerm('冰冻')).toEqual({
      name: '冰冻',
      description: combatStatusTerm('guanghan.status.ice')!.description,
    });
  });

  it('所有宗门技能的状态引用及天衍生克分支均可解析', () => {
    const ids = Object.values(COMBAT_V6_SECT_DEFINITIONS)
      .flatMap((sect) => [
        ...sect.skills,
        ...sect.paths.flatMap((path) => [
          ...(path.grantSkills ?? []),
          ...path.nodes.flatMap((node) => node.grantSkills ?? []),
        ]),
      ])
      .flatMap(({ definition }) =>
        [
          ...(definition.description ?? '').matchAll(/\[\[([a-z0-9_.]+)\]\]/g),
        ].map((match) => match[1]),
      );
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) expect(combatStatusTerm(id), id).toBeDefined();
    for (const { name } of Object.values(TIANYAN_REACTIONS).flat())
      expect(combatTerm(name), name).toBeDefined();
  });
});
