import { GameIcon } from '@app/components/ui/GameIcon';
import type { SectRoomActorDefinition } from '@daoyou/game-rules/sect-organization';

const portraitsByRole: Readonly<Record<string, string>> = {
  'affairs.daily': 'noble-m',
  'affairs.weekly': 'merchant-f',
  'affairs.promotion': 'elder-m',
  'hall.registry': 'noble-m',
  'hall.stipend': 'merchant-f',
  'treasury.keeper': 'merchant-m',
  'industries.construction': 'servant-m',
  'industries.donation': 'merchant-f',
  'archive.keeper': 'elder-f',
  'paths.guide': 'elder-m',
  'arena.instructor': 'disciple-m',
  'arena.marshal': 'disciple-f',
  'cultivation.keeper': 'elder-f',
  'alchemy.keeper': 'elder-m',
  'refinery.keeper': 'servant-m',
  'spiritVein.keeper': 'wanderer-m',
  'herbGarden.keeper': 'servant-f',
  'gate.keeper': 'disciple-m',
  'formation.warden': 'elder-m',
};

const sharedPortraits: Readonly<Record<string, string>> = {
  'youdu-bai-shoubu': 'elder-m',
  'youdu-fafeng': 'elder-f',
  'jiujie-weekly': 'elder-m',
  'daleiyin-treasury': 'monk-clerk',
  'wuxiang-mingchen': 'monk-clerk',
  'wuxiang-zhaoye': 'monk-healer',
  'wuxiang-mingji': 'monk-clerk',
  'wuxiang-mingzhu': 'monk-worker',
  'wuxiang-xingcang': 'monk-clerk',
  'wuxiang-huiwu': 'monk-novice',
  'wuxiang-faming-yaoshi': 'monk-healer',
  'wuxiang-huoyuan': 'monk-worker',
  'wuxiang-shouyu': 'monk-worker',
  'wuxiang-huilian': 'monk-novice',
};

export function getSectRoomPortrait(
  roomKey: string,
  actor: SectRoomActorDefinition,
) {
  if (actor.appearance === 'facility') return undefined;
  // 主要人物用宗门角色 ID，次要角色按指定形象或房间职责复用。
  const dedicated = `icon:portrait-${actor.id}`;
  if (GameIcon.resolveSource(dedicated)) return dedicated;
  const key =
    sharedPortraits[actor.id] ?? portraitsByRole[`${roomKey}.${actor.roleKey}`];
  return key ? `icon:portrait-${key}` : undefined;
}
