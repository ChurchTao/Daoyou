import { DamageKind, DamageOrigin, UnitKind } from '@daoyou/combat-core/enums';
import type {
  CombatModifier,
  LineupUnit,
  SkillDef,
} from '@daoyou/combat-core/types';
import { FORMATIONS } from '@daoyou/game-content/formations';
import {
  FORMATION_MANUAL_ID,
  FormationManualFactsSchema,
  FormationSelectionSchema,
  type FormationEffects,
  type FormationId,
  type FormationSelection,
  type FormationSnapshot,
} from '@daoyou/game-domain/formations';
import type { InventoryItem } from '@daoyou/game-domain/inventory';

export function formationStudy(
  item: InventoryItem,
  known: readonly FormationId[],
) {
  const facts = FormationManualFactsSchema.safeParse(item.instanceData);
  if (
    item.location !== 'bag' ||
    item.definitionId !== FORMATION_MANUAL_ID ||
    !facts.success
  )
    return { ok: false, reason: '请使用随身物品中的阵法秘籍' } as const;
  const { formationId } = facts.data;
  if (known.includes(formationId))
    return { ok: false, reason: '你已学会此阵' } as const;
  const remaining =
    item.quantity === 1
      ? []
      : [{ ...item, quantity: item.quantity - 1, revision: item.revision + 1 }];
  return { ok: true, formationId, remaining } as const;
}

export function orderedFormationMembers(
  memberIds: readonly string[],
  savedSeats: readonly string[],
) {
  const vacancies = memberIds.filter((id) => !savedSeats.includes(id));
  if (!savedSeats.length) return [...memberIds];
  return savedSeats.flatMap((id) => {
    const occupant = memberIds.includes(id) ? id : vacancies.shift();
    return occupant ? [occupant] : [];
  });
}

export function canEditFormation(
  leaderId: string,
  actor: { userId: string; cultivatorId: string },
  members: readonly { userId: string; cultivatorId: string }[],
) {
  return (
    actor.userId === leaderId &&
    members.some(
      (member) =>
        member.userId === actor.userId &&
        member.cultivatorId === actor.cultivatorId,
    )
  );
}

export function validateFormationSelection(
  selection: FormationSelection,
  memberIds: readonly string[],
  known: readonly FormationId[],
): boolean {
  return (
    FormationSelectionSchema.safeParse(selection).success &&
    memberIds.length === 4 &&
    selection.seats.every((id) => memberIds.includes(id)) &&
    (selection.formationId === null || known.includes(selection.formationId))
  );
}

export function freezeFormation(
  selection: FormationSelection | null,
  memberIds: readonly string[],
  known: readonly FormationId[],
): FormationSnapshot | undefined {
  if (
    !selection?.formationId ||
    !validateFormationSelection(selection, memberIds, known)
  )
    return undefined;
  const { name, seats } = FORMATIONS[selection.formationId];
  return {
    version: 1,
    id: selection.formationId,
    name,
    seats: seats.map((seat, index) => ({
      ...seat,
      effects: { ...seat.effects },
      cultivatorId: selection.seats[index],
    })),
  };
}

function formationSkill(
  id: string,
  name: string,
  effects: FormationEffects,
): SkillDef {
  const modifiers: CombatModifier[] = [];
  for (const [requireKind, dealt, taken] of [
    [DamageKind.Physical, effects.physicalDamage, effects.physicalTaken],
    [DamageKind.Spell, effects.spellDamage, effects.spellTaken],
  ] as const) {
    if (dealt === undefined && taken === undefined) continue;
    modifiers.push({
      when: {
        requireKind,
        damageOrigins: [DamageOrigin.ActionDirect],
        excludePercentageDamage: true,
        targetEnemy: true,
      },
      ...(dealt === undefined
        ? {}
        : { damageResultFactor: (10000 + dealt) / 10000 }),
      ...(taken === undefined ? {} : { damageTakenBonus: taken / 10000 }),
    });
  }
  return {
    id,
    name,
    tags: ['passive'],
    targeting: { side: 'self' },
    effects: [],
    modifiers,
    ...(effects.sealTaken === undefined
      ? {}
      : {
          innate: { sealHitTakenFactor: (10000 + effects.sealTaken) / 10000 },
        }),
  };
}

export function compileFormation(
  snapshot: FormationSnapshot,
  units: readonly LineupUnit[],
  side: LineupUnit['side'],
) {
  const seatByOwner = new Map(
    snapshot.seats.map((seat, index) => [seat.cultivatorId, { seat, index }]),
  );
  const skills = snapshot.seats.map(({ name, effects }, index) =>
    formationSkill(
      `formation.${snapshot.id}.${index}`,
      `${snapshot.name} · ${name}`,
      effects,
    ),
  );
  return {
    skills,
    units: units.map((unit) => {
      if (unit.side !== side) return unit;
      const owner =
        unit.kind === UnitKind.Player
          ? unit.id
          : unit.kind === UnitKind.Pet
            ? unit.ownerId
            : undefined;
      const match = owner && seatByOwner.get(owner);
      if (!match) return unit;
      const { speed = 0, healPower = 0 } = match.seat.effects;
      return {
        ...unit,
        attrs: {
          ...unit.attrs,
          speed: Math.floor((unit.attrs.speed * (10000 + speed)) / 10000),
          healPower: Math.floor(
            ((unit.attrs.healPower ?? 0) * (10000 + healPower)) / 10000,
          ),
        },
        passives: [...(unit.passives ?? []), skills[match.index].id],
      };
    }),
  };
}

const effectNames: Record<keyof FormationEffects, string> = {
  physicalDamage: '物理直伤',
  spellDamage: '法术直伤',
  physicalTaken: '物理承伤',
  spellTaken: '法术承伤',
  speed: '速度',
  healPower: '治疗强度',
  sealTaken: '被封概率',
};

export function formationEffectLabels(effects: FormationEffects) {
  return (
    Object.entries(effectNames) as Array<[keyof FormationEffects, string]>
  ).flatMap(([key, label]) => {
    const value = effects[key];
    if (!value) return [];
    if (key === 'sealTaken')
      return [`${label} ×${((10000 + value) / 10000).toFixed(2)}`];
    return [`${label} ${value > 0 ? '+' : '−'}${Math.abs(value) / 100}%`];
  });
}

export function formationManualName(data: unknown) {
  const { formationId } = FormationManualFactsSchema.parse(data);
  return FORMATIONS[formationId].name;
}
