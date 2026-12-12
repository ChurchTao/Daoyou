import { JIUJIE_SKILL_ID } from '../sects/jiujie.js';
import { StoryBattleSchema, type StoryBattle } from '@daoyou/game-domain/story';
import raw from './data/battles.json' with { type: 'json' };

import { loadEnemyCatalog } from '../combat/enemies/catalog.js';
import { DUEL_DEFINITIONS, DUEL_KITS } from '../combat/enemies/duel-arts.js';
import characters from './data/battle-characters.json' with { type: 'json' };

export const STORY_CHARACTERS = loadEnemyCatalog(
  { ...characters, kits: DUEL_KITS },
  DUEL_DEFINITIONS,
  '剧情战角色',
);
const battles = new Map<string, StoryBattle>();
for (const entry of raw) {
  const battle = StoryBattleSchema.parse(entry);
  const seen = new Set<string>();
  for (const { characterId, presetId } of battle.opponents) {
    const character = STORY_CHARACTERS.characters?.find(
      (row) => row.id === characterId,
    );
    if (
      !character ||
      !Object.hasOwn(character.presets, presetId ?? character.defaultPreset) ||
      seen.has(characterId)
    )
      throw new Error(`剧情战 ${battle.id} 的角色预设无效：${characterId}`);
    seen.add(characterId);
  }
  if (battles.has(battle.id)) throw new Error(`剧情战重复：${battle.id}`);
  battles.set(battle.id, battle);
}

export function hasStoryBattle(id: string): boolean {
  return battles.has(id);
}

export function getStoryBattle(id: string): StoryBattle {
  const battle = battles.get(id);
  if (!battle) throw new Error(`没有这场剧情战：${id}`);
  return battle;
}

export const MINE_SPARRING_BATTLE = 'mine-sparring';
export const MINE_BAISHUI_ROGUE_BATTLE = 'mine-baishui-rogue';

export const MINE_SPARRING_MOVES = {
  triple: 'lingxiao.skill.triple',
  pierce: 'wuxiang.skill.pierce',
  wood: 'tianyan.skill.wood',
  fire: 'tianyan.skill.fire',
  siphon: 'youdu.skill.siphon',
  thunder: JIUJIE_SKILL_ID.FivefoldJudgment,
  storm: JIUJIE_SKILL_ID.ThunderPrison,
  rumble: JIUJIE_SKILL_ID.SkyRumble,
  zhuxie: 'bailu.skill.zhuxie',
  rift: 'wanqiao.skill.pierce',
  pounce: 'xiaoyue.skill.lion_strike',
  blade: 'guanghan.skill.blade',
  bell: 'daleiyin.skill.bell_strike',
} as const;

export type MineSparringEffect =
  | keyof typeof MINE_SPARRING_MOVES
  | 'wood-fire'
  | 'fire-both'
  | 'thunder-both'
  | 'tribulation-mark'
  // Keep already earned story facts independent of the skill definition.
  | 'poxie'
  | 'poxie-both'
  | 'beast-followup';

export function mineSparringFlag(effect: MineSparringEffect) {
  return `battle.${MINE_SPARRING_BATTLE}.${effect}`;
}
