import { collectGrowth } from '@server/growth/collection.js';
import type { CompleteStoryPassage } from '@daoyou/contracts/story';
import type { StoryView } from '@daoyou/game-domain/story';
import { playerCommandExecutor } from '@server/player/application/state/CommandExecutors.js';
import { StoryService } from '@server/story/application/StoryService.js';

export function completeStoryPassageCommand(args: {
  userId: string;
  cultivatorId: string;
  input: CompleteStoryPassage;
}) {
  return playerCommandExecutor.executeWithLock({
    userId: args.userId,
    cultivatorId: args.cultivatorId,
    source: 'story_passage_complete',
    allowEmpty: true,
    command: async (tx) => {
      const settled = await StoryService.completePassage(
        args.cultivatorId,
        args.input,
        tx,
      );
      return { result: settled.view, resourceChanges: settled.changes };
    },
  });
}

export function completeStoryPerformanceCommand(args: {
  userId: string;
  cultivatorId: string;
  scriptId: string;
  outcome: string;
  chosen: readonly string[];
}) {
  return playerCommandExecutor.executeWithLock({
    userId: args.userId,
    cultivatorId: args.cultivatorId,
    source: 'story_performance_complete',
    command: async (tx) => {
      const settled = await StoryService.completePerformance(
        args.cultivatorId,
        args.scriptId,
        args.outcome,
        args.chosen,
        tx,
      );
      if (args.scriptId === 'mine-shift-clock-out' || args.scriptId === 'mine-gate-home') {
        await collectGrowth(tx, args, {
          milestone: args.scriptId === 'mine-shift-clock-out' ? 'first_story_passage' : 'first_residence',
        });
      }
      return {
        result: settled.view,
        resourceChanges: settled.changes,
      };
    },
  });
}

export function completeStoryGuideCommand(args: {
  userId: string;
  cultivatorId: string;
  lessonId: string;
}) {
  return playerCommandExecutor.executeWithLock({
    userId: args.userId,
    cultivatorId: args.cultivatorId,
    source: 'story_guide_complete',
    command: async (tx) => {
      const settled = await StoryService.completeGuide(
        args.cultivatorId,
        args.lessonId,
        tx,
      );
      return {
        result: settled.view,
        resourceChanges: settled.changes,
      };
    },
  });
}

export type CompletedStoryPerformance = StoryView;
