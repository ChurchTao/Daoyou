import { useEffect, useState } from 'react';
import { exportPng, renderPoster, type Poster } from './poster';

type PrintResult = {
  post: Poster;
  url: string;
  attempt: number;
  image?: { src: string; file: File };
  error?: string;
};

export function usePosterImage(post: Poster | undefined, url: string) {
  const [result, setResult] = useState<PrintResult>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!post) return;
    let disposed = false;
    let src: string | undefined;
    const request = { post, url, attempt };
    async function draw(input: Poster) {
      const canvas = await renderPoster(input, url);
      if (disposed) return;
      const blob = await exportPng(canvas);
      if (disposed) return;
      const file = new File(
        [blob],
        input.kind === 'cultivator' ? '修士名帖.png' : '灵兽图鉴.png',
        { type: blob.type },
      );
      src = URL.createObjectURL(file);
      setResult({ ...request, image: { src, file } });
    }
    draw(post).catch((reason) => {
      if (!disposed)
        setResult({
          ...request,
          error:
            reason instanceof Error && !(reason instanceof DOMException)
              ? reason.message
              : '名帖绘制失败，请重试',
        });
    });
    return () => {
      disposed = true;
      if (src) URL.revokeObjectURL(src);
    };
  }, [post, url, attempt]);
  // A changed selection must invalidate the previous download before effects run.
  const current =
    result &&
    result.post === post &&
    result.url === url &&
    result.attempt === attempt
      ? result
      : undefined;
  return {
    image: current?.image,
    error: current?.error,
    retry: () => setAttempt((n) => n + 1),
  };
}
