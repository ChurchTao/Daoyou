import { appendMemoryStatuses } from './memory-statuses.js';
import { diffUnits } from './playback.js';
import type {
  CombatV6TrainingUnitViewV1,
  CombatV6PlaybackV1,
} from '@daoyou/game-domain/combat';
import type { BattleEvent, BattleState, SkillDef, StatusDef } from '@daoyou/combat-core/types';
import { barrierRounds, barriersOf, statusesOf, effectiveAttrs, resourceView } from '@daoyou/combat-core/units';
import { combatV6SkillDetails } from './skill-details.js';

/** Keep the generation RNG output in the authority/archive, never in live playback. */
export function combatV6DisplayEvent(event: BattleEvent) {
  if (event.type === 'unitCaptured')
    return { type: event.type, unitId: event.unitId, targetId: event.targetId };
  return event;
}

export function combatV6Display(skills: SkillDef[], statuses: StatusDef[]) {
  return {
    skills: Object.fromEntries(skills.map((s) => [s.id, s.name])),
    skillDetails: combatV6SkillDetails(skills, statuses),
    statuses: Object.fromEntries(statuses.map((s) => [s.id, s.name])),
  };
}

/** Only units that have appeared, or the viewer's own reserves, may be named publicly. */
export function visibleUnitNames(
  state: BattleState,
  events: readonly import('@daoyou/combat-core').BattleEvent[],
  viewerId: string,
) {
  const summoned = new Set(
    events.flatMap((e) =>
      e.type === 'petSummoned' || e.type === 'petRecalled' ? [e.petId] : [],
    ),
  );
  return Object.fromEntries(
    state.units
      .filter(
        (u) =>
          !u.flags.benched ||
          !!u.flags.capturedBy ||
          u.ownerId === viewerId ||
          summoned.has(u.id),
      )
      .map((u) => [u.id, u.name]),
  );
}

/** Whitelist display facts; the server never serializes commands, RNG or private build facts. */
export function combatV6Units(
  state: BattleState,
  statuses: StatusDef[],
): CombatV6TrainingUnitViewV1[] {
  const names = new Map(statuses.map((s) => [s.id, s.name]));
  const descriptions = new Map(statuses.map((s) => [s.id, s.description]));
  const importance = new Map(
    statuses.map((s) => [
      s.id,
      s.sealScope ||
      s.selfRestriction ||
      s.blocksRevive ||
      s.commandPolicy ||
      s.category === 'control'
        ? ('control' as const)
        : s.category === 'debuff' || s.category === 'dot'
          ? ('harmful' as const)
          : undefined,
    ]),
  );
  const permanentIds = new Set(
    statuses.filter((s) => s.untilBattleEnd).map((s) => s.id),
  );
  return state.units
    .filter((u) => !u.flags.benched)
    .map((u) => {
      const attrs = effectiveAttrs(u);
      // Keep the current phase visible ahead of ordinary buffs after each rotation.
      const visible = statusesOf(u);
      const phase = visible.find(s => s.kind === 'guanghan.status.phase');
      const ordered = phase && visible[0] !== phase ? [phase, ...visible.filter(s => s !== phase)] : visible;
      const displayed: CombatV6TrainingUnitViewV1['statuses'] = ordered.map((s) => ({
        id: s.id,
        name: names.get(s.id) ?? '未知状态',
        ...(descriptions.get(s.id)
          ? { description: s.id === 'guanghan.status.mark'
            ? `来自${state.units.find(unit => unit.id === s.sourceId)?.name ?? '广寒宫弟子'}。${descriptions.get(s.id)}`
            : descriptions.get(s.id) }
          : {}),
        importance: importance.get(s.id),
        remainingRounds: s.remainingRounds,
        ...(permanentIds.has(s.id) ? { untilBattleEnd: true } : {}),
        stacks: s.stacks,
      }));
      appendMemoryStatuses(displayed, u, state.round);
      return {
        id: u.id,
        name: u.name,
        side: u.side,
        slot: u.slot,
        kind: u.kind,
        ownerId: u.ownerId,
        hp: u.attrs.hp,
        maxHp: u.attrs.maxHp,
        mp: u.attrs.mp,
        maxMp: u.attrs.maxMp,
        attributes: {
          physicalAtk: attrs.physicalAtk,
          physicalDef: attrs.physicalDef,
          magicAtk: attrs.magicAtk,
          magicDef: attrs.magicDef,
          speed: attrs.speed,
          healPower: attrs.healPower,
        },
        wound: u.wound,
        downed: u.flags.downed,
        dead: u.flags.dead,
        escaped: u.flags.escaped,
        statuses: displayed,
        barriers: barriersOf(u).map((b) => ({
          id: b.id,
          name: b.name,
          current: b.current,
          remainingRounds: barrierRounds(u, b),
          ...(b.untilBattleEnd ? { untilBattleEnd: true } : {}),
        })),
        resources: u.resources.map(resourceView),
      };
    });
}

export function combatV6Playback(
  fromEventSeq: number,
  statuses: StatusDef[],
  initial: BattleState,
) {
  let previous = combatV6Units(initial, statuses);
  const playback: CombatV6PlaybackV1 = {
    format: 'delta-v1',
    fromEventSeq,
    frames: [],
  };
  return {
    playback,
    capture(state: BattleState, afterEventSeq: number) {
      if (
        afterEventSeq <=
        (playback.frames[playback.frames.length - 1]?.afterEventSeq ??
          fromEventSeq)
      )
        return;
      const next = combatV6Units(state, statuses);
      playback.frames.push(
        diffUnits(previous, next, afterEventSeq, state.round),
      );
      previous = next;
    },
  };
}
