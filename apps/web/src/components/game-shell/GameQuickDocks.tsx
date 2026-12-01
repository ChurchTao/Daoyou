import { BeastQuickDock } from '@app/components/feature/beasts/BeastQuickDock';
import { CharacterQuickDock } from '@app/components/feature/cultivator/CharacterQuickDock';
import { useStory } from '@app/lib/story/useStory';
import { storySceneOpen } from '@daoyou/game-domain/story/gates';
import type { ComponentProps } from 'react';

export function GameQuickDocks({
  sceneId,
  beast,
  foodBlockedReason,
  onFoodUsed,
}: {
  sceneId?: string;
  beast?: ComponentProps<typeof BeastQuickDock>;
  foodBlockedReason?: string;
  onFoodUsed?: () => void;
}) {
  const { story } = useStory();
  if (
    !story ||
    !storySceneOpen(story.unlocked, 'beasts') ||
    !storySceneOpen(story.unlocked, sceneId)
  )
    return null;
  return (
    <>
      <BeastQuickDock {...beast} />
      <CharacterQuickDock
        blockedReason={foodBlockedReason}
        onUsed={onFoodUsed}
      />
    </>
  );
}
