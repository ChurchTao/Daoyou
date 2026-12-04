import type { SealScope, UnitKind } from '@daoyou/combat-core/enums';

export function combatSkillLabel(kind?: UnitKind) {
  return kind === 'pet' ? '技能' : '神通';
}

export function describeSeal(scope: SealScope): string {
  switch (scope) {
    case 'skills': return '封印神通：无法施展神通';
    case 'attack': return '封印物理攻击：无法普通攻击';
    case 'attackAndSkills': return '物法双封：无法普通攻击或施展神通';
    case 'arts': return '器诀封印：无法使用器诀';
    case 'all': return '全封：无法行动';
  }
}
