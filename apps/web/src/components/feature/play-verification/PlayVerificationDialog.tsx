import { Button } from '@app/components/design-system/button';
import { Dialog, DialogActions } from '@app/components/design-system/dialog';
import { loadCapWidget } from '@app/components/ui/captcha/capLoader';
import { apiFetch } from '@app/lib/api/fetch';
import { resolveApiUrl } from '@app/lib/api/url';
import type {
  PlayAnswerResponse,
  PlayChallenge,
  PlayChallengeResponse,
} from '@daoyou/contracts/play-verification';
import { useCallback, useEffect, useRef, useState } from 'react';
import { SealPair } from './SealPair';

const puzzles = { 'seal-pair.v1': { title: '辨符', Screen: SealPair } };
async function request<T>(
  action: string,
  signal: AbortSignal,
  body?: unknown,
): Promise<T> {
  const response = await apiFetch('/api/play-verification/' + action, {
    method: 'POST',
    cache: 'no-store',
    signal,
    ...(body
      ? {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : {}),
  });
  const result = await response.json();
  if (response.status === 429)
    throw new Error('验证请求过于频繁，请稍候再试。');
  if (!response.ok) throw new Error(result.error ?? '验证暂不可用，请稍后重试');
  return result as T;
}

async function verifyBrowser(id: string, signal: AbortSignal) {
  const { default: Cap } = await loadCapWidget();
  signal.throwIfAborted();
  const cap = new Cap({
    apiEndpoint: resolveApiUrl(`/api/play-verification/cap/${id}/`),
  });
  const remove = () => cap.widget.remove();
  signal.addEventListener('abort', remove, { once: true });
  try {
    return (await cap.solve())?.success;
  } finally {
    signal.removeEventListener('abort', remove);
    remove();
  }
}

export function PlayVerificationDialog({
  onClose,
  onPassed,
}: {
  onClose(): void;
  onPassed(round: number, gained: number): void;
}) {
  const active = useRef<AbortController | null>(null);
  const [challenge, setChallenge] = useState<
    (PlayChallenge & { capRequired: boolean }) | null
  >(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(true);
  const [retryAt, setRetryAt] = useState(0);

  const load = useCallback(
    async (notice = '') => {
      active.current?.abort();
      const controller = new AbortController();
      active.current = controller;
      setBusy(true);
      setChallenge(null);
      setMessage(notice);
      setRetryAt(0);
      try {
        const result = await request<PlayChallengeResponse>(
          'challenge',
          controller.signal,
        );
        if (controller.signal.aborted) return;
        if (result.state === 'ready') onClose();
        else if (result.state === 'cooldown') {
          setMessage('尝试较多，请稍候，冷却结束后将自动换题。');
          setRetryAt(result.retryAt);
        } else
          setChallenge({
            ...result.challenge,
            capRequired: result.capRequired,
          });
      } catch (error) {
        if (!controller.signal.aborted)
          setMessage(error instanceof Error ? error.message : '验证暂不可用');
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    },
    [onClose],
  );

  useEffect(() => {
    const start = window.setTimeout(() => void load(), 0);
    return () => {
      clearTimeout(start);
      active.current?.abort();
    };
  }, [load]);

  useEffect(() => {
    if (!retryAt) return;
    const timer = window.setTimeout(
      () => void load(),
      Math.max(100, retryAt - Date.now() + 100),
    );
    return () => clearTimeout(timer);
  }, [retryAt, load]);

  async function submit(answer: number[]) {
    if (!challenge || busy) return;
    const controller = new AbortController();
    active.current?.abort();
    active.current = controller;
    setBusy(true);
    setMessage('');
    try {
      if (challenge.capRequired) {
        const passed = await verifyBrowser(
          challenge.id,
          controller.signal,
        ).catch(() => false);
        if (controller.signal.aborted) return;
        if (!passed) {
          setChallenge(null);
          setMessage(
            '浏览器核验未完成，请重试。若多次失败，请换用普通浏览器。',
          );
          return;
        }
      }
      const result = await request<PlayAnswerResponse>(
        'answer',
        controller.signal,
        { id: challenge.id, answer },
      );
      if (controller.signal.aborted) return;
      if (result.state === 'passed') onPassed(challenge.round, result.gained);
      else if (result.state === 'cooldown') {
        setChallenge(null);
        setMessage('请稍候再试，冷却结束后将自动换题。');
        setRetryAt(result.retryAt);
      } else
        await load(
          result.state === 'incorrect'
            ? '这一题未通过，请再试一次。'
            : '上一题已结束，已重新取题。',
        );
    } catch (error) {
      if (!controller.signal.aborted)
        setMessage(error instanceof Error ? error.message : '验证暂不可用');
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const game = challenge && puzzles[challenge.puzzle.kind];
  const Puzzle = game?.Screen;
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      disablePointerDismissal
    >
      <Dialog.Surface
        footer={
          <DialogActions>
            <Dialog.Close render={<Button variant="secondary" />}>
              稍后验证
            </Dialog.Close>
            {!challenge && !busy && !retryAt && (
              <Button onClick={() => void load()}>重新连接验证</Button>
            )}
          </DialogActions>
        }
        title={game?.title ?? '在线验证'}
      >
        {challenge && Puzzle ? (
          <Puzzle
            key={challenge.id}
            challenge={challenge}
            disabled={busy}
            onAnswer={submit}
          />
        ) : null}
        <p role="status" className="text-ink-secondary mt-3 text-sm">
          {message || (busy ? '正在核验…' : '通过后最多恢复 2 点天地灵气。')}
        </p>
      </Dialog.Surface>
    </Dialog.Root>
  );
}
