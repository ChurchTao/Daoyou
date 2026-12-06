import type { DbTransaction } from '@server/lib/drizzle/db.js';
import { StoryService } from '@server/story/application/StoryService.js';
import {
  isDomainEventType,
  type DomainEventEnvelope,
} from '@daoyou/contracts/events';
import type { ResourceChangeDescriptor } from '@daoyou/contracts/resources';
import { storyMarkForSignal } from '@daoyou/game-rules/story';

export async function projectStoryDomainEvent(
  event: DomainEventEnvelope,
  tx: DbTransaction,
): Promise<{ resourceChanges: ResourceChangeDescriptor[] }> {
  // 成丹已在开炉事务中记入当时的章节，异步重放不能推进后来的教学幕。
  if (!isDomainEventType(event, 'dungeon.run.settled')) return { resourceChanges: [] };
  const fact = storyMarkForSignal({ type: 'dungeon.run.settled', outcome: event.data.outcome });
  if (!fact) return { resourceChanges: [] };
  const noted = await StoryService.noteFact(event.data.cultivatorId, fact, tx);
  return { resourceChanges: noted?.changes ?? [] };
}
