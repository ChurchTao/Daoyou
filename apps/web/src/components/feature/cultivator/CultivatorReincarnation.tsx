import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { DialogSubmit } from '@app/components/design-system/dialog-submit';
import type { ReactNode } from 'react';
import { Toast } from '@app/components/design-system/toast';
import { Button } from '@app/components/design-system/button';
import { apiFetch } from '@app/lib/api/fetch';
import { useResourceMutation } from '@app/lib/resources/mutations';
import { useState } from 'react';
import { useNavigate } from 'react-router';

export function CultivatorReincarnation() {
  const navigate = useNavigate();
  const { add: addToast } = Toast.useToastManager();
  const { mutate } = useResourceMutation();
  const [dialog] = useState(() => AlertDialog.createHandle<ReactNode>());
  const handleReincarnate = async () => {
    try {
      await mutate(
        apiFetch('/api/cultivator/active-reincarnate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        }),
      );
      navigate('/game/reincarnate');
    } catch (err) {
      addToast({
        title: err instanceof Error ? err.message : '兵解失败',
        type: 'danger',
      });
    }
  };

  const openReincarnateDialog = () => {
    dialog.openWithPayload(
      <AlertDialog.Surface
        title={'轮回重修'}
        footer={
          <DialogActions>
            <AlertDialog.Close render={<Button variant="secondary" />}>
              {'不可'}
            </AlertDialog.Close>
            <DialogSubmit
              action={handleReincarnate}
              onComplete={() => dialog.close()}
            >
              {'轮回'}
            </DialogSubmit>
          </DialogActions>
        }
      >
        {
          <div className="space-y-2">
            <p className="text-crimson text-lg font-bold">
              道友当真要轮回重修？
            </p>
            <p>
              轮回后，当前修为将尽数散去，
              <span className="text-crimson">角色状态变为「已陨落」</span>。
            </p>
            <p>但可保留部分前世记忆（名字、故事）进入轮回，开启新的一世。</p>
            <p className="text-sm opacity-60">此操作不可撤销。</p>
          </div>
        }
      </AlertDialog.Surface>,
    );
  };

  return (
    <>
      <div className="bg-ink/3 flex flex-wrap items-center justify-between gap-3 rounded-sm p-4">
        <p className="text-ink-secondary text-sm leading-7">
          若此身道途已尽，可舍去此生，重入轮回。
        </p>
        <Button className="text-sm" onClick={openReincarnateDialog}>
          转世重修
        </Button>
      </div>
      <AlertDialog.Root handle={dialog}>
        {({ payload }) => payload}
      </AlertDialog.Root>
    </>
  );
}
