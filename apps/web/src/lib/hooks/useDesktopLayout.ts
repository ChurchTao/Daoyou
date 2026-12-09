import { useSyncExternalStore } from 'react';

const desktopQuery = '(min-width: 768px)';

function subscribe(notify: () => void) {
  const query = window.matchMedia(desktopQuery);
  query.addEventListener('change', notify);
  return () => query.removeEventListener('change', notify);
}

function getSnapshot() {
  return window.matchMedia(desktopQuery).matches;
}

export function useDesktopLayout() {
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}
