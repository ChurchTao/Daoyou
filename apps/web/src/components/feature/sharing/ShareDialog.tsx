import { Button } from '@app/components/design-system/button';
import {
  Dialog,
  DialogActions,
  DialogDismiss,
} from '@app/components/design-system/dialog';
import { Toast } from '@app/components/design-system/toast';
import { trackGame } from '@app/lib/analytics';
import { apiFetch } from '@app/lib/api/fetch';
import { clientEnv } from '@app/lib/env';
import type {
  CreateShareResponse,
  SharePreviewResponse,
  ShareSelection,
} from '@daoyou/contracts/sharing';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { posterTitles } from './sharePoster';
import { usePosterImage } from './usePosterImage';

type Published = CreateShareResponse['data'];
type Preview = SharePreviewResponse['data'];
type Action = 'save' | 'generate' | 'copy';

function prefersLongPressSave() {
  // iPadOS may report a desktop Mac, even with a trackpad attached.
  return (
    /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ||
    window.matchMedia('(pointer: coarse) and (hover: none)').matches
  );
}

class RequestFailure extends Error {
  constructor(readonly status: number) {
    super(
      status === 409
        ? '资料已变动或已下架，请重新预览。'
        : status === 429
          ? '操作过于频繁，请稍后重试。'
          : '暂时无法分享，请稍后重试。',
    );
  }
}

async function request(
  selection: ShareSelection,
  signal: AbortSignal,
  previewVersion?: string,
) {
  const response = await apiFetch(
    previewVersion ? '/api/shares' : '/api/shares/preview',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({ ...selection, previewVersion }),
    },
  );
  if (!response.ok) throw new RequestFailure(response.status);
  return response.json();
}

function address(result: Published) {
  const { hostname } = window.location;
  const defaultSite =
    hostname === 'idaoyou.cn' || hostname.endsWith('.idaoyou.cn')
      ? 'https://www.idaoyou.cn'
      : 'https://www.daoyou.org';
  return `${clientEnv.shareSiteUrl || defaultSite}/s/#${result.token}`;
}

export default function ShareDialog({
  beastId,
  onClose,
}: {
  beastId?: string;
  onClose: () => void;
}) {
  const [attempt, retry] = useState(0);
  const [busy, setBusy] = useState(false);
  const selection = useMemo<ShareSelection>(
    () =>
      beastId
        ? {
            template: 'beast_aptitude_v1',
            beastId,
          }
        : { template: 'cultivator_portrait_v1', includeProfile: true },
    [beastId],
  );
  return (
    <Dialog.Root
      open
      busy={busy}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <ShareSheet
        key={JSON.stringify([selection, attempt])}
        selection={selection}
        busy={busy}
        setBusy={setBusy}
        reload={() => retry((n) => n + 1)}
      />
    </Dialog.Root>
  );
}

function ShareSheet({
  selection,
  busy,
  setBusy,
  reload,
}: {
  selection: ShareSelection;
  busy: boolean;
  setBusy: (pending: boolean) => void;
  reload: () => void;
}) {
  const [preview, setPreview] = useState<Preview>();
  const [result, setResult] = useState<Published>();
  const [failure, setFailure] = useState('');
  const [manual, setManual] = useState(false);
  const saving = useRef(false);
  const [longPress] = useState(prefersLongPressSave);
  const toast = Toast.useToastManager();
  const title = posterTitles[selection.template];
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 15000);
    let active = true;
    request(selection, controller.signal)
      .then(({ data }: SharePreviewResponse) => {
        if (data.content.template !== selection.template) throw new Error();
        if (active) setPreview(data);
      })
      .catch((e) => {
        if (active)
          setFailure(
            e instanceof RequestFailure ? e.message : '未能读取分享资料。',
          );
      })
      .finally(() => window.clearTimeout(timer));
    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [selection]);
  const content = result?.snapshot ?? preview?.content;
  const link = result ? address(result) : '';
  const { image, error, retry } = usePosterImage(content, link);
  const problem = failure || error;
  // The system share sheet requires a fresh gesture with a ready, published PNG.
  const canShareFile =
    result &&
    image &&
    typeof navigator.share === 'function' &&
    navigator.canShare?.({ files: [image.file] });
  async function shareFile() {
    if (!image || !canShareFile || busy) return;
    try {
      setBusy(true);
      await navigator.share({ files: [image.file] });
      trackGame(`share_${selection.template}_exported`);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) {
        toast.add({ title: '可长按图片保存或复制链接', type: 'error' });
      }
    } finally {
      setBusy(false);
    }
  }
  const download = useCallback(
    (file: NonNullable<typeof image>) => {
      const a = document.createElement('a');
      a.href = file.src;
      a.download = file.file.name;
      a.click();
      trackGame(`share_${selection.template}_exported`);
    },
    [selection.template],
  );
  useEffect(() => {
    if (!saving.current || (!image && !problem) || !result) return;
    saving.current = false;
    setBusy(false);
    if (image) download(image);
  }, [download, image, problem, result, setBusy]);

  async function act(action: Action) {
    if (!preview || busy || failure) return;
    if (action !== 'copy' && !image) return;
    if (action === 'save' && result && image) {
      download(image);
      return;
    }
    setBusy(true);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 30000);
    try {
      const publish = async () => {
        if (result) return result;
        const { data }: CreateShareResponse = await request(
          selection,
          controller.signal,
          preview.previewVersion,
        );
        if (
          data.snapshot.template !== selection.template ||
          !/^[A-Za-z0-9_-]{22}$/.test(data.token)
        )
          throw new Error();
        saving.current = action === 'save';
        setResult(data);
        return data;
      };
      const published = publish();
      if (action === 'copy') {
        // WebKit requires the clipboard operation to start inside the click.
        const copy = async () => {
          if (
            typeof ClipboardItem !== 'undefined' &&
            navigator.clipboard?.write
          ) {
            const text = published.then(
              (r) => new Blob([address(r)], { type: 'text/plain' }),
            );
            await navigator.clipboard.write([
              new ClipboardItem({ 'text/plain': text }),
            ]);
          } else await navigator.clipboard.writeText(address(await published));
        };
        const copied = copy().then(
          () => true,
          () => false,
        );
        await published;
        if (await copied) {
          setManual(false);
          trackGame(`share_${selection.template}_copied`);
          toast.add({ title: '链接已复制', type: 'success' });
        } else setManual(true);
      } else await published;
    } catch (e) {
      setFailure(
        e instanceof RequestFailure ? e.message : '未收到分享结果，请重试。',
      );
    } finally {
      window.clearTimeout(timer);
      if (!saving.current) setBusy(false);
    }
  }
  return (
    <Dialog.Surface
      title={title}
      headerAction={<DialogDismiss>关闭</DialogDismiss>}
      footer={
        <div className="space-y-1">
          {selection.template === 'beast_aptitude_v1' && !result && (
            <p className="text-ink-secondary text-center text-sm leading-5">
              {longPress ? '生成分享图或复制链接' : '保存或复制'}
              即公开，任何人可转发，无法撤销。
            </p>
          )}
          {selection.template === 'beast_aptitude_v1' &&
            longPress &&
            result &&
            image && (
              <p
                className="text-ink-secondary text-center text-sm leading-5"
                role="status"
              >
                长按图片保存
              </p>
            )}
          <DialogActions>
            <Button
              disabled={busy || !preview || !!failure}
              onClick={() => act('copy')}
            >
              复制链接
            </Button>
            {(!longPress || !result) && (
              <Button
                variant="primary"
                disabled={busy || !image || !!failure}
                onClick={() => act(longPress ? 'generate' : 'save')}
              >
                {longPress ? '生成分享图' : '保存图片'}
              </Button>
            )}
            {canShareFile && (
              <Button
                variant={longPress ? 'primary' : undefined}
                disabled={busy || !!failure}
                onClick={shareFile}
              >
                分享
              </Button>
            )}
          </DialogActions>
        </div>
      }
    >
      <div className="space-y-2 text-center">
        <div
          className="mx-auto grid w-full max-w-[min(47dvh,23rem)] place-items-center"
          style={{ aspectRatio: link ? '3/4' : '1080/1220' }}
        >
          {problem ? (
            <div role="alert">
              {problem}
              <Button onClick={error && !failure ? retry : reload}>重试</Button>
            </div>
          ) : image ? (
            link ? (
              <img
                className="w-full select-auto [-webkit-touch-callout:default]"
                src={image.src}
                alt={title}
              />
            ) : (
              <div
                role="img"
                aria-label={title + '预览'}
                className="size-full bg-contain bg-center bg-no-repeat"
                style={{ backgroundImage: 'url(' + image.src + ')' }}
              />
            )
          ) : (
            <span role="status">
              {busy || result ? '正在生成分享图…' : '正在绘制…'}
            </span>
          )}
        </div>
        {manual && link && (
          <p className="break-all select-all" role="status">
            请手动复制
            <br />
            {link}
          </p>
        )}
      </div>
    </Dialog.Surface>
  );
}
