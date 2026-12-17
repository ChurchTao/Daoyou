import { allowedDuringRest } from './units.js';
import type { Command, SkillDef, SkillDomain, StatusDef } from './types.js';
import type { SealScope } from './enums.js';

type ActionDomain = 'attack' | SkillDomain;

const domains = {
  attack: 'attack', defend: 'other', protect: 'other', item: 'other', catch: 'other',
  summon: 'other', recall: 'other', flee: 'other', auto: 'other',
} as const satisfies Record<Exclude<Command['type'], 'skill'>, ActionDomain>;

export function skillDomain(skill?: SkillDef): SkillDomain {
  if (skill?.tags.includes('art')) return 'art';
  return skill?.capture?.asCommand ? 'other' : 'skill';
}

export function sealBlocks(scope: SealScope | undefined, domain: ActionDomain): boolean {
  switch (scope) {
    case 'all': return true;
    case 'attackAndSkills': return domain === 'attack' || domain === 'skill';
    case 'attack': return domain === 'attack';
    case 'skills': return domain === 'skill';
    case 'arts': return domain === 'art';
    case undefined: return false;
  }
}

export function sealRestriction(def: StatusDef, type: Command['type'], skill?: SkillDef): string | undefined {
  const domain = type === 'skill' ? skillDomain(skill) : domains[type];
  return sealBlocks(def.sealScope, domain) ? `seal-${def.sealScope}` : undefined;
}

export function selfRestriction(def: StatusDef, type: Command['type'], skill?: SkillDef): string | undefined {
  const domain = type === 'skill' ? skillDomain(skill) : domains[type];
  switch (def.selfRestriction) {
    case 'rest': return allowedDuringRest(type) ? undefined : 'rest';
    case 'defendOnly': return type === 'defend' ? undefined : 'command-restricted';
    case 'skills': return type === 'skill' && domain !== 'art' ? 'command-restricted' : undefined;
    case 'schoolSkills': return skill?.school && skill.school === def.school ? 'command-restricted' : undefined;
    case 'spells': return skill?.tags.includes('spell') && domain !== 'art' ? 'stealth-spell' : undefined;
  }
}
