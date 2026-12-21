import { useEffect, useState } from 'react';

import { PosterError, posterTitles, type Poster } from './sharePoster';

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
    const controller = new AbortController();
    let src: string | undefined;
    const request = { post, url, attempt };
    async function draw(input: Poster) {
      const { renderPoster } = await import('./poster');
      if (controller.signal.aborted) return;
      const blob = await renderPoster(input, url, controller.signal);
      if (controller.signal.aborted) return;
      const file = new File([blob], posterTitles[input.template] + '.png', {
        type: blob.type,
      });
      src = URL.createObjectURL(file);
      setResult({ ...request, image: { src, file } });
    }
    draw(post).catch((reason) => {
      if (!controller.signal.aborted)
        setResult({
          ...request,
          error:
            reason instanceof PosterError
              ? reason.message
              : '图片绘制失败，仍可复制链接',
        });
    });
    return () => {
      controller.abort();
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
