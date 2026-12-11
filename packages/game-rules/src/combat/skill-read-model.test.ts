import { createBattle, restoreBattle } from '@daoyou/combat-core';
import { prepareBattleDefinition } from '@daoyou/combat-core/definitions';
import { skillReadModel } from '@daoyou/combat-core/read-model';
import type { SkillDef } from '@daoyou/combat-core/types';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS } from '@daoyou/game-domain/combat';
import { describe, expect, it } from 'vitest';
import { observeAutoBattle } from './auto-observation.js';
import { rankAutoActions } from './auto-utility.js';
import { daoyouRulesetV6 } from './daoyou/index.js';
import { withCombatV6SkillPreviews } from './skill-previews.js';

describe('compiled combat read model', () => {
  it('shares the current build’s fixed-strike cap between the command preview and AUTO estimate', () => {
    const definition: SkillDef = {
      id: 'fixed-cap',
      name: '试炼',
      tags: ['spell'],
      targeting: { side: 'enemy' },
      effects: [{
        type: 'strike',
        kind: 'fixed',
        targetHpFraction: { basis: 'current', ratio: 0.2, cap: 'skillLevel * 2' },
      }],
    };
    const skill = prepareBattleDefinition(definition);
    expect(skillReadModel(skill)).toBe(skillReadModel(skill));
    for (const skillLevel of [12, 32]) {
      const input: Parameters<typeof createBattle>[0] = {
        seed: 11, skills: [skill], ruleset: daoyouRulesetV6, versions: COMBAT_V6_CHARACTER_BUILD_VERSIONS,
        units: [
          { id: 'owner', name: '施术者', kind: 'player', side: 0, level: 60, attrs: { hp: 2000, speed: 30 },
            skills: [skill.id], skillLevels: { [skill.id]: skillLevel }, skillOverrides: [skill] },
          { id: 'target', name: '木桩', kind: 'npc', side: 1, level: 60, attrs: { hp: 10000, speed: 1 } },
        ],
      };
      const original = createBattle(input);
      const battle = skillLevel === 12 ? original : restoreBattle(input, original.snapshot(), [...original.log()]);
      const observation = observeAutoBattle(battle.state, 'owner', []);
      const observedOverride = observation.units.find(unit => unit.id === 'owner')!.skillOverrides[skill.id];
      const liveOverride = battle.unit('owner').skillOverrides[skill.id];
      expect(skillReadModel(observedOverride)).toBe(skillReadModel(liveOverride));
      const options = battle.queryCommands('owner');
      const view = withCombatV6SkillPreviews(battle.state, [skill], [], options);
      expect(view.skillPreviews?.[skill.id]?.effects[0]).toContain(`最多 ${skillLevel * 2}`);
      const candidate = rankAutoActions(observation, 'owner', [skill], [], options)
        .find(entry => entry.command.type === 'skill' && entry.command.skillId === skill.id);
      expect(candidate?.intents).toContainEqual(expect.objectContaining({ targetId: 'target', damage: skillLevel * 2 }));
      battle.submit('owner', { type: 'skill', skillId: skill.id, targets: ['target'] });
      battle.submit('target', { type: 'defend' });
      battle.lockAndResolve();
      expect(battle.unit('target').attrs.hp).toBe(10000 - skillLevel * 2);
    }
  });

  it('does not keep a stale read index on an unfinished mutable definition', () => {
    const skill: SkillDef = {
      id: 'draft', name: '施术', tags: ['spell'], targeting: { side: 'enemy' },
      effects: [{ type: 'strike', kind: 'spell', power: 10 }],
    };
    expect(skillReadModel(skill).action.first('strike')?.power).toBe(10);
    skill.effects = [{ type: 'strike', kind: 'spell', power: 80 }];
    expect(skillReadModel(skill).action.first('strike')?.power).toBe(80);
  });
});
