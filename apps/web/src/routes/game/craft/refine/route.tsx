import { ForgingRoom } from '@app/components/feature/forging/ForgingRoom';
import { GameSceneFrame } from '@app/components/game-shell/GameSceneFrame';

export default function RefinePage() {
  return (
    <GameSceneFrame variant="workflow">
      <ForgingRoom />
    </GameSceneFrame>
  );
}
