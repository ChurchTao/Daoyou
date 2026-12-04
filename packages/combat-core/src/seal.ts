import type { Command, CommandQueryMode, SkillDef, StatusDef } from './types.js';
import type { SealScope } from './enums.js';

type ActionDomain = 'attack' | 'skill' | 'art' | 'other';

const domains = {
  attack: 'attack', defend: 'other', protect: 'other', item: 'other', catch: 'other',
  summon: 'other', recall: 'other', flee: 'other', auto: 'other',
} as const satisfies Record<Exclude<Command['type'], 'skill'>, ActionDomain>;

export function skillDomain(skill?: SkillDef): ActionDomain {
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

export function isDeferredControlReason(reason: string): boolean {
  return reason.startsWith('seal-') || reason === 'forced-attack';
}

export function statusCommandRestriction(def: StatusDef, type: Command['type'], skill?: SkillDef, mode: CommandQueryMode = 'current'): string | undefined {
  const domain = type === 'skill' ? skillDomain(skill) : domains[type];
  if (mode === 'current' && sealBlocks(def.sealScope, domain)) return `seal-${def.sealScope}`;
  switch (def.selfRestriction) {
    case 'rest': return 'blocks-action';
    case 'defendOnly': return type === 'defend' ? undefined : 'command-restricted';
    case 'skills': return type === 'skill' && domain !== 'art' ? 'command-restricted' : undefined;
    case 'schoolSkills': return skill?.school && skill.school === def.school ? 'command-restricted' : undefined;
    case 'spells': return skill?.tags.includes('spell') && domain !== 'art' ? 'stealth-spell' : undefined;
  }
}
