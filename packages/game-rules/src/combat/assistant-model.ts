import { ASSISTANT_GROWTH } from '@daoyou/game-content/combat/assistant-growth';
import {
  assistantStatusDefs,
  loadAssistantModel,
} from '@daoyou/game-content/combat/assistant-model';
import { freezeAutoV2, type AutoRuleV2 } from '@daoyou/game-domain/combat/auto';
import {
  getLevelRealmStage,
  getRealmStageLevel,
} from '@daoyou/game-domain/progression';
import { autoCatalogV2, validateAutoPolicyV2 } from './auto-v2-catalog.js';
import { characterBattleSkills } from './projection/character-battle-skills.js';

export function assistantPanel(
  actorLevel: number,
  profile: keyof typeof ASSISTANT_GROWTH,
) {
  if (!Number.isSafeInteger(actorLevel) || actorLevel < 1)
    throw new Error('助战等级须为正的安全整数');
  const { realm, stage } = getLevelRealmStage(actorLevel);
  const level = getRealmStageLevel(realm, stage);
  const row = ASSISTANT_GROWTH[profile]?.[level];
  if (!row) throw new Error(`助战成长档不存在 ${profile} ${level}`);
  return { level, attrs: { ...row, hp: row.maxHp, mp: row.maxMp } };
}

function policy(rules: AutoRuleV2[]) {
  return {
    mode: 'custom' as const,
    rules,
    permissions: {},
    fallback: { type: 'attack' as const },
  };
}

export function assistantProjector(
  model: ReturnType<typeof compileAssistantModel>,
) {
  return (actorLevel: number, id: string, slot = 1) => {
    const entry = model.characters.find((c) => c.id === id);
    if (!entry || entry.status === 'disabled')
      throw new Error(`助战不可用：${id}`);
    if (!Number.isInteger(slot) || slot < 1 || slot > 3)
      throw new Error('助战席位无效');
    const { level, attrs } = assistantPanel(actorLevel, entry.profile);
    const ids = [...entry.activeSkillIds, ...entry.passiveSkillIds];
    const skills = model.skills.filter((s) => ids.includes(s.id));
    const unit = characterBattleSkills(
      {
        id,
        name: entry.name,
        level,
        attrs,
        slot,
        side: 0,
        kind: 'player',
        skills: [...entry.activeSkillIds],
        passives: [...entry.passiveSkillIds],
        skillLevels: Object.fromEntries(ids.map((key) => [key, level])),
      },
      skills,
      new Map(),
    );
    const strategy = freezeAutoV2(id, {
      name: entry.name,
      character: policy(entry.rules),
      beasts: {
        common: {
          mode: 'defend',
          rules: [],
          permissions: {},
          fallback: { type: 'defend' },
        },
        byInstance: {},
      },
    });
    return {
      personId: entry.personId,
      unit,
      strategy,
      statusDefs: assistantStatusDefs(skills, model.statuses),
    };
  };
}

/** 在内容加载时校验一次，不在逐场投影时重复扫描。 */
export function compileAssistantModel(roster: unknown, library: unknown) {
  return validateAssistantModel(loadAssistantModel(roster, library));
}

export function validateAssistantModel(
  model: ReturnType<typeof loadAssistantModel>,
) {
  for (const c of model.characters) {
    const active = model.skills.filter((s) => c.activeSkillIds.includes(s.id));
    const catalog = autoCatalogV2('character', active, [], model.statuses);
    const used = new Set<string>();
    for (const { action, enabled } of c.rules) {
      if (action.type === 'attack' || action.type === 'defend') continue;
      if (action.type !== 'skill' || !c.activeSkillIds.includes(action.skillId))
        throw new Error(`${c.id} 不可用的自动行动`);
      if (enabled) used.add(action.skillId);
    }
    const issues = validateAutoPolicyV2(policy(c.rules), catalog);
    if (issues.length)
      throw new Error(`${c.id} ${issues[0].path} ${issues[0].message}`);
    for (const skill of active) {
      if (!used.has(skill.id))
        throw new Error(`${c.id} 缺少启用规则 ${skill.id}`);
      for (const [level, row] of Object.entries(ASSISTANT_GROWTH[c.profile])) {
        if (
          Number(skill.costMp ?? 0) > row.maxMp ||
          Number(skill.costHp ?? 0) >= row.maxHp
        )
          throw new Error(`${c.id} 在 ${level} 级无法支付 ${skill.id}`);
      }
    }
  }
  return model;
}
