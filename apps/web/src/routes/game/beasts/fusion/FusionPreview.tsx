import { Button } from '@app/components/design-system/button';
import { Checkbox } from '@app/components/design-system/choices';
import {
  AlertDialog,
  DialogActions,
  DialogDismiss,
} from '@app/components/design-system/dialog';
import { Drawer } from '@app/components/design-system/drawer';
import { BeastIcon } from '@app/components/feature/beasts/BeastIcon';
import { updateGameSettings, useGameSettings } from '@app/lib/game-setting';

import { BEAST_SPECIES } from '@daoyou/game-content/beasts';
import { type SummonedBeast } from '@daoyou/game-domain/beasts';
import { fusionPreview } from '@daoyou/game-rules/beasts/fusion';

export function FusionPreview({
  first,
  second,
  reason,
  pending,
  note,
  onClose,
  onConfirm,
}: {
  first: SummonedBeast;
  second: SummonedBeast;
  reason: string;
  pending: boolean;
  note: string;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { directBeastFusionResult } = useGameSettings();
  const outcomes = fusionPreview(first, second);
  return (
    <Drawer.Root
      busy={pending}
      open={true}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Drawer.Surface
        title="融合预览"
        size="lg"
        layout="workspace"
        description="看看这次融合可能迎来哪位新伙伴。"
        footer={
          <div className="space-y-3">
            <p className="text-ink-secondary text-sm leading-6">{note}</p>
            {reason && (
              <p role="alert" className="text-crimson text-sm">
                {reason}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <AlertDialog.Root busy={pending}>
                <AlertDialog.Trigger
                  render={
                    <Button variant="primary" disabled={!!reason || pending} />
                  }
                >
                  融合
                </AlertDialog.Trigger>
                <AlertDialog.Surface
                  title="确认融合"
                  footer={
                    <DialogActions>
                      <DialogDismiss>取消</DialogDismiss>
                      <Button
                        variant="primary"
                        disabled={!!reason}
                        loading={pending}
                        loadingLabel="正在融合……"
                        onClick={onConfirm}
                      >
                        消耗两只并融合
                      </Button>
                    </DialogActions>
                  }
                >
                  <p className="text-crimson text-sm leading-6">
                    {first.name}与{second.name}
                    将永久消耗，获得一只新灵兽。不额外收取灵石。
                  </p>
                  <label className="mt-2 flex min-h-11 cursor-pointer items-center gap-2 text-sm">
                    <Checkbox
                      checked={directBeastFusionResult}
                      disabled={pending}
                      onCheckedChange={(checked) =>
                        updateGameSettings({ directBeastFusionResult: checked })
                      }
                    />
                    直接显示融合结果
                  </label>
                </AlertDialog.Surface>
              </AlertDialog.Root>
            </div>
          </div>
        }
      >
        <div className="space-y-6 text-sm">
          <section>
            <h3 className="mb-3 font-semibold">可能的新生灵兽</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              {outcomes.map((outcome) => (
                <div key={outcome.speciesId} className="bg-ink/[0.025] p-4">
                  <div className="flex items-center gap-3">
                    <BeastIcon
                      speciesId={outcome.speciesId}
                      className="text-6xl"
                    />
                    <div>
                      <p>
                        {
                          BEAST_SPECIES.find((s) => s.id === outcome.speciesId)
                            ?.name
                        }
                      </p>
                      <p className="text-teal font-mono">
                        {outcomes.length === 1 ? '100%' : '50%'}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
          <section className="border-ink/10 space-y-2 border-t pt-4 leading-7">
            <h3 className="font-semibold">技能和资质会怎么变？</h3>
            <p>
              新灵兽必定带有自己的必带技能。两只灵兽的其他技能有机会留下；两只都会的技能，只留一次。
            </p>
            <p className="text-ink-secondary">
              资质和成长会参考两只灵兽重新生成，可能变好，也可能变差，不保证比原来更强。
            </p>
          </section>
        </div>
      </Drawer.Surface>
    </Drawer.Root>
  );
}
