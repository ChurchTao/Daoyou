import type { ReactNode } from 'react';
import styles from './content-state.module.css';

type ContentStateProps = {
  kind: 'empty' | 'no-results' | 'error';
  children: ReactNode;
  action?: ReactNode;
};

export function ContentState({ kind, children, action }: ContentStateProps) {
  return (
    <div className={styles.root} data-kind={kind}>
      <div
        className={styles.message}
        role={kind === 'error' ? 'alert' : 'status'}
      >
        {children}
      </div>
      {action && <div className={styles.action}>{action}</div>}
    </div>
  );
}
