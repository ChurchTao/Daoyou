import type { RealmType } from '@daoyou/constants/realms';
import type { InventoryView } from '@daoyou/contracts/inventory';
import type { CultivatorCondition } from '@daoyou/game-domain/condition';
import type { ItemDefinition } from '@daoyou/game-domain/inventory';

export type DisplayItem = Pick<
  InventoryView['items'][number],
  'name' | 'definitionId' | 'instanceData' | 'quantity' | 'formationLearned'
> & { equipped?: boolean };
export type PreviewTone =
  'normal' | 'accent' | 'positive' | 'warning' | 'muted';
export type PreviewLine = {
  label?: string;
  value: string | number;
  comparison?: { value: string; tone: PreviewTone };
  layout?: 'spread';
  numeric?: boolean;
  valueColor?: string;
  tone?: PreviewTone;
};
/** 展开内容只能包含普通行，不允许继续嵌套详情。 */
export type PreviewLineEntry = { kind: 'line' } & PreviewLine;
export type PreviewEntry =
  | PreviewLineEntry
  | {
      kind: 'disclosure';
      title: string;
      tone?: PreviewTone;
      rows: PreviewLine[];
    };
export type PreviewSection = {
  title: string;
  tone?: PreviewTone;
} & (
  | { collapsible: true; entries: PreviewLineEntry[] }
  | { collapsible?: false; entries: PreviewEntry[] }
);
export type HeaderEntry =
  | { kind: 'field'; label: string; value: string | number }
  | { kind: 'quantity'; label: string; value: number }
  | { kind: 'status'; value: string };
export type PreviewOptions = {
  equipmentComparison?: import('@daoyou/game-rules/equipment/projection').EquipmentReplacementPreview;
  quantityLabel?: string;
  hideQuantity?: boolean;
  beastFeeding?: boolean;
  realm?: RealmType;
  condition?: CultivatorCondition;
};
export type ItemSummary = {
  name?: string;
  subtype?: string;
  icon: string;
  color: string;
  type: string;
  tier: string;
};
export type PreviewContent = {
  header: HeaderEntry[];
  sections: PreviewSection[];
  description?: string;
};
export type ItemPreviewModel = PreviewContent & {
  title: string;
  icon: string;
  titleColor: string;
};
/** resolve 只读取事实和轻量信息；详细效果延迟到 preview 调用。 */
export type ItemAdapter = (
  item: DisplayItem,
  definition: ItemDefinition,
) => {
  summary: ItemSummary;
  preview: (options: PreviewOptions) => PreviewContent;
};
