import { Button } from '@app/components/design-system/button';
import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { DialogSubmit } from '@app/components/design-system/dialog-submit';
import { apiFetch } from '@app/lib/api/fetch';
import { useResourceMutation } from '@app/lib/resources/mutations';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { useNavigate } from 'react-router';

export function CultivatorReincarnation() {
  const navigate = useNavigate();
  const { mutate } = useResourceMutation();
  const [dialog] = useState(() => AlertDialog.createHandle<ReactNode>());
  const handleReincarnate = async () => {
    await mutate(
      apiFetch('/api/cultivator/active-reincarnate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }),
    );
    navigate('/game/reincarnate');
  };

  const openReincarnateDialog = () => {
    dialog.openWithPayload(
      <AlertDialog.Surface
        title={'轮回重修'}
        footer={
          <DialogActions>
            <AlertDialog.Close render={<Button variant="secondary" />}>
              {'取消'}
            </AlertDialog.Close>
            <DialogSubmit
              action={handleReincarnate}
              onComplete={() => dialog.close()}
            >
              {'确认轮回'}
            </DialogSubmit>
          </DialogActions>
        }
      >
        {
          <div className="space-y-2">
            <p>
              轮回后，当前修为将尽数散去，
              <span className="text-crimson">角色状态变为「已陨落」</span>。
            </p>
            <p>但可保留部分前世记忆（名字、故事）进入轮回，开启新的一世。</p>
            <p className="text-crimson">此操作不可撤销。</p>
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
