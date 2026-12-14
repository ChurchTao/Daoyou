import { Dialog } from '@app/components/design-system/dialog';
import { BeastTradeDetails } from '@app/components/feature/beasts/BeastTradePreview';
import { ItemPreview } from '@app/components/feature/items/ItemPreview';
import { itemPresentation } from '@app/components/feature/items/itemPresentation';
import { cn } from '@app/lib/cn';
import type {
  ChatShowcase,
  WorldChatPayload,
} from '@daoyou/contracts/world-chat';
import { isInventoryShowcase } from '@daoyou/game-domain/items/catalog';
import { BeastTradePreviewSchema } from '@daoyou/game-rules/beasts/trade';
import { useState } from 'react';

export function ChatShowcaseMessage({
  messageType,
  payload,
  fallback,
}: {
  messageType: ChatShowcase['messageType'];
  payload: WorldChatPayload;
  fallback?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  let name: string;
  let color: string;
  let detail;
  if (messageType === 'item_showcase' && isInventoryShowcase(payload)) {
    const item = payload.snapshot;
    try {
      color = itemPresentation(item).color;
    } catch {
      return fallback || '道具详情暂不可查看';
    }
    name = item.name;
    detail = <ItemPreview item={item} context="发送时的物品状态" />;
  } else if (
    messageType === 'beast_showcase' &&
    'beast' in payload &&
    payload.version === 1 &&
    BeastTradePreviewSchema.safeParse(payload.beast).success
  ) {
    name = payload.beast.name;
    color = 'text-teal';
    detail = <BeastTradeDetails beast={payload.beast} tradeNotice={false} />;
  } else {
    return fallback || '展示详情暂不可查看';
  }
  return (
    <>
      <button
        type="button"
        className={cn(
          'cursor-pointer font-semibold underline-offset-2 hover:underline',
          color,
        )}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
      >
        ［{name}］
      </button>
      {payload.text ? ` ${payload.text}` : ''}
      {open && (
        <Dialog.Root
          open={true}
          onOpenChange={(open) => {
            if (!open) close();
          }}
        >
          <Dialog.Surface
            title={
              messageType === 'beast_showcase' ? (
                name
              ) : (
                <span className="sr-only">{name}</span>
              )
            }
          >
            {detail}
          </Dialog.Surface>
        </Dialog.Root>
      )}
    </>
  );
}
