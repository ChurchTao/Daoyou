import { INVASION_WAVE_NAMES } from '@daoyou/game-domain/invasion';
import {
  ACTIVITY_WEEK_MS,
  naturalActivityWeek,
} from '../weekly-activity/calendar.js';

export const invasionWeek = naturalActivityWeek;

export function invasionFormation(week: string, wave: number) {
  const weekNumber = Math.floor(Date.parse(week) / ACTIVITY_WEEK_MS);
  const group = Math.floor((wave - 1) / INVASION_WAVE_NAMES.length);
  const offset = group === 9 ? 2 : group + Math.floor(group / 3);
  return (((weekNumber + offset) % 3) + 3) % 3;
}
