import { Toast } from '@base-ui/react/toast';
import type { ReactNode } from 'react';
import { PaperSurface } from './paper-surface';
import styles from './toast.module.css';

export { Toast };

function ToastList() {
  const { toasts } = Toast.useToastManager();
  return toasts.map((toast) => (
    <Toast.Root
      key={toast.id}
      toast={toast}
      swipeDirection={['up', 'right']}
      render={<PaperSurface />}
      className={styles.toast}
    >
      <Toast.Content className={styles.content}>
        <div className={styles.message}>
          <Toast.Title className={styles.title} />
          <Toast.Description className={styles.description} />
          {toast.actionProps && <Toast.Action className={styles.action} />}
        </div>
        <Toast.Close aria-label="关闭通知" className={styles.close}>
          <span aria-hidden="true">×</span>
        </Toast.Close>
      </Toast.Content>
    </Toast.Root>
  ));
}

export function AppToasts({ children }: { children: ReactNode }) {
  return (
    <Toast.Provider>
      {children}
      <Toast.Portal>
        <Toast.Viewport aria-label="通知（F6）" className={styles.viewport}>
          <ToastList />
        </Toast.Viewport>
      </Toast.Portal>
    </Toast.Provider>
  );
}
