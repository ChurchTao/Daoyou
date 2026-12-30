import {
  readActivityViewportState,
  type ActivityViewportState,
} from '@app/lib/gameActivityImmersive';
import { observeDisplayMode } from '@app/lib/platform';
import { useEffect, useState } from 'react';

export function useGameActivityViewport(): ActivityViewportState {
  const [viewport, setViewport] = useState(readActivityViewportState);

  useEffect(() => {
    const coarsePointer = window.matchMedia('(pointer: coarse)');
    const landscape = window.matchMedia('(orientation: landscape)');
    const update = () => setViewport(readActivityViewportState());

    coarsePointer.addEventListener('change', update);
    landscape.addEventListener('change', update);
    const stopObservingDisplay = observeDisplayMode(update);
    window.addEventListener('orientationchange', update);
    window.addEventListener('resize', update);
    document.addEventListener('fullscreenchange', update);

    return () => {
      coarsePointer.removeEventListener('change', update);
      landscape.removeEventListener('change', update);
      stopObservingDisplay();
      window.removeEventListener('orientationchange', update);
      window.removeEventListener('resize', update);
      document.removeEventListener('fullscreenchange', update);
    };
  }, []);

  return viewport;
}
