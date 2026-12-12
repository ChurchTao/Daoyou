import { Dialog } from '@app/components/design-system/dialog';
import { Button } from '@app/components/design-system/button';
import { InputField } from '@app/components/design-system/input';

import {
  BEAST_NAME_MAX_LENGTH,
  BeastNameSchema,
} from '@daoyou/contracts/beasts';
import { useState } from 'react';

export function BeastRenameModal({
  name,
  pending,
  close,
  save,
}: {
  name: string;
  pending: boolean;
  close: () => void;
  save: (name: string) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState(name);
  const parsed = BeastNameSchema.safeParse(draft);
  return (
    <Dialog.Root
      busy={pending}
      open={true}
      onOpenChange={(open) => {
        if (!open)
          (() => {
            if (!pending) close();
          })();
      }}
    >
      <Dialog.Surface
        title="灵兽改名"
        footer={
          <div className="flex flex-wrap justify-end gap-3">
            <Button variant="secondary" disabled={pending} onClick={close}>
              取消
            </Button>
            <Button
              variant="primary"
              loading={pending}
              loadingLabel="保存中…"
              disabled={!parsed.success}
              onClick={async () => {
                if (parsed.success && (await save(parsed.data))) close();
              }}
            >
              保存
            </Button>
          </div>
        }
      >
        <InputField
          label="灵兽名字"
          value={draft}
          onValueChange={setDraft}
          disabled={pending}
          error={parsed.success ? undefined : parsed.error.issues[0]?.message}
        />
        <div className="text-ink-secondary mt-2 flex items-center justify-between gap-3 text-xs">
          <span>最多 7 字，敏感词将自动替换为 *</span>
          <span className="font-mono">
            {Array.from(draft.trim()).length}/{BEAST_NAME_MAX_LENGTH}
          </span>
        </div>
      </Dialog.Surface>
    </Dialog.Root>
  );
}
