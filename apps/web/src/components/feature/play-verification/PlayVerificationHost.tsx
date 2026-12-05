import { PLAY_VERIFICATION_REQUIRED_EVENT } from '@app/lib/api/fetch';
import { realtimeClient } from '@app/lib/realtime/realtimeClient';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

const Dialog = lazy(() =>
  import('./PlayVerificationDialog').then((m) => ({
    default: m.PlayVerificationDialog,
  })),
);

export function PlayVerificationHost() {
  const [open, setOpen] = useState(false);
  const [receipt, setReceipt] = useState('');
  const round = useRef(0);
  const dismissed = useRef(0);
  const passed = useRef(0);
  const close = useCallback(() => {
    dismissed.current = round.current;
    setOpen(false);
  }, []);
  const complete = useCallback((completed: number, gained: number) => {
    passed.current = completed;
    setOpen(false);
    setReceipt(
      gained
        ? `验证通过，天地灵气 +${gained}`
        : '验证通过，本轮天地灵气到账 0 点',
    );
  }, []);

  useEffect(() => {
    let timer: number | undefined;
    const required = () => setOpen(true);
    const clock = realtimeClient.subscribe(
      'play-verification.clock',
      ({ payload }) => {
        clearTimeout(timer);
        if (payload.round <= passed.current) return;
        round.current = payload.round;
        if (payload.remainingMs > 0) setOpen(false);
        if (payload.round === dismissed.current) return;
        timer = window.setTimeout(required, payload.remainingMs);
      },
    );
    const status = realtimeClient.subscribeStatus(({ connection }) => {
      if (connection !== 'online') clearTimeout(timer);
      if (connection === 'idle') {
        round.current = 0;
        passed.current = 0;
        dismissed.current = 0;
        setOpen(false);
        setReceipt('');
      }
    });
    window.addEventListener(PLAY_VERIFICATION_REQUIRED_EVENT, required);
    return () => {
      clock();
      status();
      clearTimeout(timer);
      window.removeEventListener(PLAY_VERIFICATION_REQUIRED_EVENT, required);
    };
  }, []);
  useEffect(() => {
    if (!receipt) return;
    const timer = window.setTimeout(() => setReceipt(''), 3500);
    return () => clearTimeout(timer);
  }, [receipt]);
  return (
    <>
      {open && (
        <Suspense fallback={null}>
          <Dialog onClose={close} onPassed={complete} />
        </Suspense>
      )}
      {receipt && (
        <div
          role="status"
          className="bg-paper text-ink pointer-events-none fixed top-6 left-1/2 z-[9999] -translate-x-1/2 rounded-lg px-4 py-2 text-sm shadow-lg"
        >
          {receipt}
        </div>
      )}
    </>
  );
}
