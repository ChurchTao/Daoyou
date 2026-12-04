import type { SealScope } from '@daoyou/combat-core/enums';

export const sealRestrictions: Record<SealScope, string> = {
  skills: '封印技能：无法使用技能',
  attack: '封印物理攻击：无法普通攻击',
  attackAndSkills: '物法双封：无法普通攻击或使用技能',
  arts: '器诀封印：无法使用器诀',
  all: '全封：无法行动',
};

export function describeSeal(scope: SealScope): string {
  const permissions: Partial<Record<SealScope, string>> = {
    skills: '仍可普通攻击或使用器诀',
    attack: '仍可使用技能和器诀',
    attackAndSkills: '仍可使用器诀',
  };
  const permission = permissions[scope];
  return permission ? `${sealRestrictions[scope]}，${permission}` : sealRestrictions[scope];
}
