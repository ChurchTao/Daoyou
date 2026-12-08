import { Dialog, DialogActions } from '@app/components/design-system/dialog';
import { Button } from '@app/components/design-system/button';
import { InkNotice } from '@app/components/ui';
import type { SectOutcomeRendererProps } from '@app/lib/sect/presentation/core/registry';
import type {
  SectTaskRewardReceipt,
} from '@daoyou/contracts/sect';
import { createSectRoomNpcHref } from './sectRoomNavigation';
import { useSectTaskInteraction } from './SectTaskInteractionProvider';

export function SweepSessionOutcome({
  task,
}: SectOutcomeRendererProps<unknown>) {
  const interaction = useSectTaskInteraction();
  return (
    <InkNotice className="mt-4">
      「{task.presentation.title}」勤务场已在山门开启。
      <Button
        variant="secondary"
        onClick={() =>
          interaction.navigate(
            createSectRoomNpcHref('/game/sect/gate', 'facility'),
          )
        }
      >
        前往山门
      </Button>
    </InkNotice>
  );
}

export function MiningSessionOutcome({
  task,
}: SectOutcomeRendererProps<unknown>) {
  const interaction = useSectTaskInteraction();
  return (
    <InkNotice className="mt-4">
      「{task.presentation.title}」采掘场已在灵脉开启。
      <Button
        variant="secondary"
        onClick={() =>
          interaction.navigate(
            createSectRoomNpcHref('/game/sect/spirit-vein', 'facility'),
          )
        }
      >
        前往灵脉
      </Button>
    </InkNotice>
  );
}

export function MiningResultOutcome({
  task,
  data,
}: SectOutcomeRendererProps<unknown>) {
  const result = data as {
    score: number;
    maxScore: number;
    tier?: string;
    qualified: boolean;
  };
  return (
    <InkNotice className="mt-4">
      「{task.presentation.title}」得分 {result.score}/{result.maxScore}
      {result.qualified ? `，评定为 ${result.tier} 档。` : '，尚未达到验收线。'}
    </InkNotice>
  );
}

export function CompletedOutcome({ task }: SectOutcomeRendererProps<unknown>) {
  const { clearOutcome } = useSectTaskInteraction();
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) clearOutcome();
      }}
    >
      <Dialog.Surface
        title={task.state === 'claimable' ? '委托回执已成' : '告示已经揭下'}
        footer={
          <DialogActions>
            <Dialog.Close render={<Button variant="primary" />}>
              {'知道了'}
            </Dialog.Close>
          </DialogActions>
        }
      >
        {
          <p className="text-sm leading-7">
            {task.state === 'claimable'
              ? '任务已经达成，赏赐尚未发放。请在告示榜领取结算。'
              : '委托已经登记，可按告示要求开始执行。'}
          </p>
        }
      </Dialog.Surface>
    </Dialog.Root>
  );
}

export function RewardClaimedOutcome({
  task,
  data,
}: SectOutcomeRendererProps<unknown>) {
  const { clearOutcome } = useSectTaskInteraction();
  const receipt = data as SectTaskRewardReceipt;
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) clearOutcome();
      }}
    >
      <Dialog.Surface
        title={'委托已结清'}
        footer={
          <DialogActions>
            <Dialog.Close render={<Button variant="primary" />}>
              {'收下赏赐'}
            </Dialog.Close>
          </DialogActions>
        }
      >
        {
          <div className="space-y-2 text-sm leading-7">
            <p className="font-semibold">{task.presentation.title}</p>
            {receipt.lines.map((line) => (
              <p key={line}>{line}</p>
            ))}
            <p className="pt-2 text-ink-secondary">以上奖励已经入账</p>
          </div>
        }
      </Dialog.Surface>
    </Dialog.Root>
  );
}
