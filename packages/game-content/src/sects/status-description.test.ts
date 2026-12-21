import { describe, expect, it } from 'vitest';
import {
  combatDescriptionText,
  combatStatusTerm,
  combatTerm,
  parseCombatDescription,
} from '../combat/terms.js';
import { SECT_METHODS } from './method-pack.js';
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
        ...[...sect.paths, ...nodes].flatMap(
          (entry) => entry.grantSkills ?? [],
        ),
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

  it('仅拆分显式引用并保留数值、标点和未知引用', () => {
    expect(
      parseCombatDescription('[[新月步]]5回合，12.5%[[unknown.status]]'),
    ).toEqual([
      { kind: 'term', term: combatTerm('新月步') },
      { kind: 'number', text: '5' },
      { kind: 'text', text: '回合，' },
      { kind: 'number', text: '12.5%' },
      { kind: 'text', text: '[[unknown.status]]' },
    ]);
  });

  it('同名普通词、部分词和未知引用均不触发术语', () => {
    const text = SECT_METHODS.wanqiao.find(
      (m) => m.id === 'wanqiao.method.canon',
    )!.description!;
    expect(text).toContain('人的心念也须留出空处');
    expect(parseCombatDescription(text)).toEqual([{ kind: 'text', text }]);
    expect(
      parseCombatDescription('抵抗封印和心念[[心念上限]]，[[心念]]'),
    ).toEqual([
      { kind: 'text', text: '抵抗封印和心念' },
      { kind: 'text', text: '[[心念上限]]' },
      { kind: 'text', text: '，' },
      { kind: 'term', term: combatTerm('心念') },
    ]);
    expect(combatDescriptionText('[[寂念]][[烈念]]共用2枚[[心念]]')).toBe(
      '寂念烈念共用2枚心念',
    );
    expect(
      parseCombatDescription(combatTerm('心念')!.description),
    ).toContainEqual({
      kind: 'term',
      term: combatTerm('寂念'),
    });
  });

  it('同名状态按显式 ID 区分，简称复用指定状态', () => {
    const variants = COMBAT_V6_SECT_DEFINITIONS.lingxiao.statuses.filter(
      (s) => s.name === '重创',
    );
    expect(variants.length).toBeGreaterThan(1);
    for (const { id, name, description } of variants) {
      expect(combatDescriptionText(`[[${id}]]`)).toBe(name);
      expect(parseCombatDescription(`[[${id}]]`)).toEqual([
        { kind: 'term', term: { name, description } },
      ]);
    }
    expect(combatTerm('冰冻')).toEqual({
      name: '冰冻',
      description: combatStatusTerm('guanghan.status.ice')!.description,
    });
  });

  it('宗门内容及其引用的释义不残留未解析标记', () => {
    const checked = new Set<string>();
    function check(text: string | undefined) {
      if (!text || checked.has(text)) return;
      checked.add(text);
      for (const part of parseCombatDescription(text)) {
        if (part.kind === 'term') check(part.term.description);
        else expect(part.text, text).not.toMatch(/\[|\]/);
      }
    }
    for (const sect of Object.values(COMBAT_V6_SECT_DEFINITIONS)) {
      const nodes = sect.paths.flatMap((path) => path.nodes);
      for (const entry of [
        ...SECT_METHODS[sect.id],
        ...sect.statuses,
        ...sect.paths,
        ...nodes,
      ])
        check(entry.description);
      for (const skill of [
        ...sect.skills,
        ...[...sect.paths, ...nodes].flatMap((e) => e.grantSkills ?? []),
      ])
        check(skill.definition.description);
    }
    for (const { name } of Object.values(TIANYAN_REACTIONS).flat())
      expect(combatTerm(name), name).toBeDefined();
  });
});
