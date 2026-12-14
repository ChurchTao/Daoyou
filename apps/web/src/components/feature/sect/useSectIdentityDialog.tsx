import { Dialog, DialogActions } from '@app/components/design-system/dialog';
import { Button } from '@app/components/design-system/button';
import { DialogSubmit } from '@app/components/design-system/dialog-submit';
import { useCallback, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { LazySectIdentityDialogContent } from './LazySectIdentityDialogContent';

export function useSectIdentityDialog() {
  const navigate = useNavigate();
  const [infoDialog] = useState(() => Dialog.createHandle<ReactNode>());

  return {
    showSectIdentity: useCallback(() => {
      infoDialog.openWithPayload(
        <Dialog.Surface
          title={'宗门玉牒'}
          footer={
            <DialogActions>
              <Dialog.Close render={<Button variant="secondary" />}>
                {'收起'}
              </Dialog.Close>
              <DialogSubmit
                action={() => navigate('/game/sect')}
                onComplete={() => infoDialog.close()}
              >
                {'前往宗门'}
              </DialogSubmit>
            </DialogActions>
          }
        >
          {<LazySectIdentityDialogContent />}
        </Dialog.Surface>,
      );
    }, [navigate, infoDialog]),
    dialogOutlet: (
      <>
        <Dialog.Root handle={infoDialog}>
          {({ payload }) => payload}
        </Dialog.Root>
      </>
    ),
  };
}
