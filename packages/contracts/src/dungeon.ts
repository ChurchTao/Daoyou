import type { DungeonRewardEntry } from '@daoyou/game-domain/dungeon';
import type { ResourceOperation } from '@daoyou/game-domain/resources';
import { z } from 'zod';

export const QuickDungeonQuerySchema = z.strictObject({
  mapNodeId: z.string().min(1).max(100),
  mode: z.enum(['mystery', 'exorcism']),
});
export const QuickDungeonRequestSchema = QuickDungeonQuerySchema.extend({
  count: z.number().int().positive(),
  requestId: z.uuid(),
});
export type QuickDungeonQuery = z.infer<typeof QuickDungeonQuerySchema>;
export type QuickDungeonRequest = z.infer<typeof QuickDungeonRequestSchema>;

export interface QuickDungeonStatus {
  eligible: boolean;
  qi: number;
  talismans: number;
  unitQi: number;
  maxCount: number;
}

export interface QuickDungeonResult {
  count: number;
  qiCost: number;
  gains: ResourceOperation[];
  capped: ResourceOperation['type'][];
  sentToStorage: boolean;
  items: DungeonRewardEntry['items'];
  status: QuickDungeonStatus;
}
