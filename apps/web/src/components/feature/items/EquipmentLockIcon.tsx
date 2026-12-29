import { GameIcon } from '@app/components/ui/GameIcon';
import styles from './equipment-lock.module.css';

export function EquipmentLockIcon({ locked }: { locked: boolean }) {
  return (
    <span className={styles.lock} data-locked={locked} aria-hidden="true">
      <GameIcon value="icon:equipment-lock-shackle" monochrome className={styles.shackle} />
      <GameIcon value="icon:equipment-lock-outline" monochrome className={styles.outline} />
      <GameIcon value="icon:equipment-lock-solid" monochrome className={styles.solid} />
    </span>
  );
}
