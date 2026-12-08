import { Dialog } from '@app/components/design-system/dialog';
import { ItemSlot } from '@app/components/feature/items/ItemSlot';
import { SpiritStones } from '@app/components/ui/SpiritStones';
import { SYSTEM_MAIL_HREF } from '@app/lib/social/mailNavigation';
import { usePolledJson } from '@app/lib/hooks/usePolledJson';
import type { HuntBattleReward } from '@daoyou/contracts/hunts';
import { dungeonRewardItemName } from '@daoyou/game-rules/rewards/dungeon';
import { useState } from 'react';
import { Link } from 'react-router';

const isRewardSettled = (response: { data: HuntBattleReward }) =>
  response.data.status !== 'pending';

export function HuntResult({
  battleId,
  onClose,
}: {
  battleId: string;
  onClose: () => void;
}) {
  const { data: response, error, refresh } = usePolledJson<{ data: HuntBattleReward }>(
    `/api/hunts/battles/${battleId}/reward`,
    5000,
    isRewardSettled,
  );
  const data = response?.data;
  const [showRewards, setShowRewards] = useState(false);
  return (
    <div className="min-w-0 space-y-2 text-sm">
      <p role="status">
        {error
          ? '暂未查到此次所得，请稍后再看'
          : !data || data.status === 'pending'
            ? '正在清点此次所得……'
            : data.status === 'assisting'
              ? '助战得胜。你已领过此次报酬，不再另赠。'
              : data.status === 'no-reward'
                ? data.reason === 'fallen'
                  ? '你在此战中倒下，未能完成讨伐，也未领取报酬。养好伤后仍可再战。'
                  : '此战未能得胜，行踪消失前还可再战。'
                : '此次所得已收妥'}
      </p>
      {data?.status === 'rewarded' && data.reward ? (
        <Dialog.Root
          open={showRewards}
          onOpenChange={(open) => {
            if (!open) (() => setShowRewards(false))();
          }}
        >
          <Dialog.Surface title="讨伐所得">
            <div className="space-y-4">
              <p className="flex flex-wrap justify-center gap-3">
                <span>
                  修为{' '}
                  <span className="font-mono">+{data.reward.experience}</span>
                </span>
                <span>
                  +<SpiritStones amount={data.reward.spiritStones} />
                </span>
                <span>
                  感悟 <span className="font-mono">+{data.reward.insight}</span>
                </span>
              </p>
              {data.reward.items.length ? (
                <>
                  <div className="flex flex-wrap justify-center gap-2">
                    {data.reward.items.map((item, index) => (
                      <ItemSlot
                        key={index}
                        className="w-20"
                        quantityLabel="奖励"
                        item={{
                          ...item,
                          instanceData: item.instanceData ?? null,
                          name: dungeonRewardItemName(item),
                        }}
                      />
                    ))}
                  </div>
                  <p className="text-ink-secondary">
                    寻得的物品已随信送来。
                    <Link to={SYSTEM_MAIL_HREF} className="text-teal underline">
                      查看邮件
                    </Link>
                  </p>
                </>
              ) : null}
            </div>
          </Dialog.Surface>
        </Dialog.Root>
      ) : null}
      <div className="flex flex-wrap justify-center gap-3">
        {data?.status === 'rewarded' ? (
          <button onClick={() => setShowRewards(true)}>查看所得</button>
        ) : null}
        {error ? <button onClick={refresh}>重试</button> : null}
        <button onClick={onClose}>返回讨伐</button>
      </div>
    </div>
  );
}
