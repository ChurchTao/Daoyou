import { REALM_VALUES, type RealmType } from '@daoyou/constants/realms';
import type { ExorcismGrade } from '@daoyou/game-domain/dungeon/exorcism';
import {
  INVASION_CARDS,
  INVASION_WAVE_NAMES,
} from '@daoyou/game-domain/invasion';
import { planExorcismGradeReward } from '../dungeon/exorcism/rewards.js';

export const INVASION_REST_MS = 30_000;
export { naturalActivityWeek as invasionWeek } from '../weekly-activity/calendar.js';
export { compileInvasionEncounter } from './encounter.js';
export { chooseInvasionEnemyCommands } from './commands.js';

export const INVASION_WAVES_PER_REWARD = INVASION_WAVE_NAMES.length;
export const invasionNextWave = (completedWave: number) => completedWave + 1;
export const invasionFirstClear = (completedWave: number, wave: number) =>
  invasionNextWave(completedWave) === wave;

export function invasionDifficulty(members: readonly { realm: RealmType }[]) {
  return REALM_VALUES[
    Math.max(0, ...members.map(({ realm }) => REALM_VALUES.indexOf(realm)))
  ];
}
export const invasionBossWave = (wave: number) =>
  wave > 0 && wave % INVASION_WAVES_PER_REWARD === 0;

export function invasionWaveName(wave: number) {
  return INVASION_WAVE_NAMES[(wave - 1) % INVASION_WAVES_PER_REWARD];
}

export function invasionBossRewardGrade(wave: number) {
  if (!invasionBossWave(wave)) return null;
  const group = wave / INVASION_WAVES_PER_REWARD;
  return group === 1 ? 'B' : group < 4 ? 'A' : 'S';
}

export function invasionRewardThrough(completedWave: number) {
  return completedWave - (completedWave % INVASION_WAVES_PER_REWARD);
}

export function invasionCardDrop(roll: number, cardRoll: number, wave: number) {
  if (!invasionBossWave(wave) && roll >= 0.5) return undefined;
  return INVASION_CARDS[Math.floor(cardRoll * INVASION_CARDS.length)];
}

export function planInvasionReward(
  realm: RealmType,
  seed: number,
  grade: ExorcismGrade,
) {
  return planExorcismGradeReward(seed, grade, {
    mapRealm: realm,
    playerRealm: realm,
    difficultyTier: 'normal',
  });
}
