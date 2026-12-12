import { Button } from '@app/components/design-system/button';
import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';

import { BreakthroughChanceDetails } from './BreakthroughChanceDetails';
import type { BreakthroughChancePreviewData } from './useRetreatViewModel';

interface BreakthroughConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  chancePreview?: BreakthroughChancePreviewData | null;
  isMajorBreakthrough?: boolean;
  qiCost: number;
}

/**
 * 突破确认弹窗
 */
export function BreakthroughConfirmModal({
  isOpen,
  onClose,
  onConfirm,
  chancePreview,
  isMajorBreakthrough = false,
  qiCost,
}: BreakthroughConfirmModalProps) {
  return (
    <AlertDialog.Root
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <AlertDialog.Surface
        title="突破确认"
        footer={
          <DialogActions>
            <Button variant="secondary" onClick={onClose}>
              再做准备
            </Button>
            <Button onClick={onConfirm} variant="primary">
              确认突破
            </Button>
          </DialogActions>
        }
      >
        <div className="space-y-3">
          <p className="text-ink-secondary">
            道友确定要尝试突破吗？此举关乎道途，不可不慎重。
          </p>
          <p className="text-ink">本次突破将消耗 {qiCost} 天地灵气。</p>

          <div className="border-wood/35 bg-bgpaper space-y-2 border border-dashed p-3">
            <p className="text-crimson font-medium">突破风险</p>
            {isMajorBreakthrough ? (
              <>
                <p className="text-ink-secondary text-sm">
                  • 大境界失败会重创根基，经脉、丹田或识海都会承压
                </p>
                <p className="text-ink-secondary text-sm">
                  • 元婴及以上失败更易抬升心魔与走火入魔风险
                </p>
                <p className="text-ink-secondary text-sm">
                  • 护脉与清心准备只会减轻代价，不会替你稳过此关
                </p>
              </>
            ) : (
              <>
                <p className="text-ink-secondary text-sm">
                  • 若冲关失败，修为将有所损耗，法力涣散
                </p>
                <p className="text-ink-secondary text-sm">
                  • 道行感悟将有所降低，心生迷惘
                </p>
                <p className="text-ink-secondary text-sm">
                  • 连续失败三次将生心魔，影响后续突破
                </p>
              </>
            )}
          </div>

          {chancePreview && (
            <div className="border-teal/35 bg-bgpaper space-y-3 border border-dashed p-3">
              <p className="text-teal font-medium">【当前成功率推演】</p>
              <BreakthroughChanceDetails presentation={chancePreview} />
            </div>
          )}
        </div>
      </AlertDialog.Surface>
    </AlertDialog.Root>
  );
}
