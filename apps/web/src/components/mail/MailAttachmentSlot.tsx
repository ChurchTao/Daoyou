import { tierColorMap } from '@app/components/design-system/badge-colors';
import { BeastTradeDetails } from '@app/components/feature/beasts/BeastTradePreview';
import { ItemPreviewView } from '@app/components/feature/items/ItemPreviewView';
import { ItemSlot, PreviewSlot } from '@app/components/feature/items/ItemSlot';
import type { ItemPreviewModel } from '@app/components/feature/items/presentation/types';
import { BEAST_SPECIES } from '@daoyou/game-content/beasts';
import { getGameConceptIcon } from '@daoyou/game-content/presentation/concepts';
import type { MailAttachment } from '@daoyou/game-domain/mail';

export function MailAttachmentSlot({
  attachment,
}: {
  attachment: MailAttachment;
}) {
  if (attachment.type === 'inventory_v1' && attachment.inventory) {
    return (
      <ItemSlot
        quantityLabel="奖励"
        item={{
          name: attachment.name,
          definitionId: attachment.inventory.definitionId,
          instanceData: attachment.inventory.instanceData ?? null,
          quantity: attachment.quantity,
        }}
      />
    );
  }

  if (attachment.type === 'beast_v1' && attachment.beastPreview) {
    const beast = attachment.beastPreview;
    const species = BEAST_SPECIES.find((entry) => entry.id === beast.speciesId);
    return (
      <PreviewSlot
        item={{
          name: attachment.name,
          quantity: attachment.quantity,
          icon: species?.icon ?? '🐾',
          color: 'text-ink',
        }}
        badge={
          beast.isMutant ? { text: '变异', tone: 'rare' as const } : undefined
        }
        renderPreview={() => <BeastTradeDetails beast={beast} />}
      />
    );
  }

  const isHistoricalItem = ['material', 'consumable', 'artifact'].includes(
    attachment.type,
  );
  const facts = isHistoricalItem ? attachment.data : undefined;
  const legacySeed =
    attachment.type === 'material' &&
    facts &&
    'type' in facts &&
    facts.type === 'seed';
  const tier = facts && ('rank' in facts ? facts.rank : facts.quality);
  const icon = getGameConceptIcon(attachment.type) || '🎁';
  const color = tier ? tierColorMap[tier] : 'text-ink';
  const model: ItemPreviewModel = {
    title: attachment.name,
    icon,
    titleColor: color,
    header: legacySeed
      ? [
          { kind: 'field', label: '类型', value: `${tier} · 旧灵种` },
          { kind: 'field', label: '状态', value: '无法播种' },
        ]
      : [],
    sections: [],
    description: facts?.description,
  };

  return (
    <PreviewSlot
      item={{
        name: attachment.name,
        quantity: attachment.quantity,
        icon,
        color,
      }}
      renderPreview={() => <ItemPreviewView model={model} />}
    />
  );
}
