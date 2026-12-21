import { Button } from '@app/components/design-system/button';
import { GameIcon } from '@app/components/ui/GameIcon';
import { trackGame } from '@app/lib/analytics';
import { clientEnv } from '@app/lib/env';
import { lazy, Suspense, useState } from 'react';

const ShareDialog = lazy(() => import('./ShareDialog'));

export function ShareButton({
  beastId,
  disabled,
}: {
  beastId?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (!(beastId ? clientEnv.shareBeast : clientEnv.shareCultivator))
    return null;
  const label = beastId ? '分享灵兽图鉴' : '分享修士名帖';
  return (
    <>
      <Button
        variant="icon"
        className="text-teal size-11 shrink-0 p-0"
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={() => {
          trackGame(
            beastId
              ? 'share_beast_aptitude_v1_opened'
              : 'share_cultivator_portrait_v1_opened',
          );
          setOpen(true);
        }}
      >
        <GameIcon value="icon:share" monochrome className="text-xl" />
      </Button>
      {open && (
        <Suspense fallback={<span role="status">载入中…</span>}>
          <ShareDialog beastId={beastId} onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  );
}
