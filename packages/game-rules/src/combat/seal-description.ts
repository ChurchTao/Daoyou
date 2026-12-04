import type { SealScope } from '@daoyou/combat-core/enums';

export const sealRestrictions: Record<SealScope, string> = {
  skills: '封印神通：无法施展神通',
  attack: '封印物理攻击：无法普通攻击',
  attackAndSkills: '物法双封：无法普通攻击或施展神通',
  arts: '器诀封印：无法使用器诀',
  all: '全封：无法行动',
};

export function describeSeal(scope: SealScope): string {
  return sealRestrictions[scope];
}
