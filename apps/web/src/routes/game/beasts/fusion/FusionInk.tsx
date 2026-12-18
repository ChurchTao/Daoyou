import { Button } from '@app/components/design-system/button';
import { GameIcon } from '@app/components/ui/GameIcon';
import { GameArtwork } from '@app/components/ui/GameImage';
import { BEAST_SPECIES } from '@daoyou/game-content/beasts';
import type { SummonedBeast } from '@daoyou/game-domain/beasts';
import { useEffect, useRef } from 'react';

function smooth(value: number) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

// 预先计算纸纹，显形过程中同一个位置的墨边不会抖动。
function inkFields(width: number, height: number) {
  const grain = Float32Array.from({ length: 65536 }, () => Math.random() - 0.5);
  function noise(x: number, y: number) {
    const i = Math.floor(x),
      j = Math.floor(y),
      a = smooth(x - i),
      b = smooth(y - j),
      k = (i + j * 256) & 65535;
    return (
      (grain[k] * (1 - a) + grain[(k + 1) & 65535] * a) * (1 - b) +
      (grain[(k + 256) & 65535] * (1 - a) + grain[(k + 257) & 65535] * a) * b
    );
  }
  const size = width * height;
  const edge = new Float32Array(size),
    bloom = new Float32Array(size),
    mist = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const x = (i % width) / width,
      y = Math.floor(i / width) / height,
      u = (x * width) / height;
    const q =
      noise(4 * u, 4 * y) * 0.44 +
      noise(11 * u, 11 * y) * 0.2 +
      noise(31 * u, 31 * y) * 0.1 +
      noise(84 * u, 84 * y) * 0.07 +
      grain[i & 65535] * 0.035;
    edge[i] = 0.3 * (1 - Math.abs(2 * x - 1)) + 0.36 * (1 - y) + q * 0.8;
    bloom[i] =
      Math.hypot(((x - 0.49) * width) / height, y - 0.42) * 0.85 + q * 0.66;
    mist[i] =
      Math.max(
        0,
        1 - Math.hypot((x - 0.5) * 1.82, (y - 0.55) * 2.25) + q * 1.25,
      ) *
      (0.65 + q) *
      smooth(Math.min(x, y, 1 - x, 1 - y) * 8);
  }
  return { edge, bloom, mist };
}

function inkPainter(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  images: HTMLImageElement[],
) {
  const scale = Math.min(
    window.devicePixelRatio,
    600 / canvas.clientWidth,
    255 / canvas.clientHeight,
  );
  const w = (canvas.width = Math.max(
    1,
    Math.round(canvas.clientWidth * scale),
  ));
  const h = (canvas.height = Math.max(
    1,
    Math.round(canvas.clientHeight * scale),
  ));
  function paint(image: HTMLImageElement, center: number, size: number) {
    const factor = size / Math.max(image.naturalWidth, image.naturalHeight);
    const width = image.naturalWidth * factor,
      height = image.naturalHeight * factor;
    ctx.drawImage(image, center - width / 2, (h - height) / 2, width, height);
  }
  paint(images[0], w * 0.19, Math.min(w * 0.37, h * 0.82));
  paint(images[1], w * 0.81, Math.min(w * 0.37, h * 0.82));
  paint(images[2], w * 0.5, Math.min(w * 0.19, h * 0.64));
  const old = ctx.getImageData(0, 0, w, h).data;
  ctx.clearRect(0, 0, w, h);
  paint(images[3], w * 0.5, h);
  const child = ctx.getImageData(0, 0, w, h).data;
  const { edge, bloom, mist } = inkFields(w, h);
  const image = ctx.createImageData(w, h),
    out = image.data;
  return (t: number) => {
    const soak = smooth(t / 0.64) * 1.45 - 0.33,
      spread = smooth((t - 0.31) / 0.67) * 1.34 - 0.28,
      veil = smooth(t / 0.48) * (1 - smooth((t - 0.48) / 0.5));
    for (let i = 0, k = 0; i < edge.length; i++, k += 4) {
      const a = (old[k + 3] / 255) * smooth((edge[i] - soak + 0.13) * 3.8);
      const b = (child[k + 3] / 255) * smooth((spread - bloom[i] + 0.15) * 3.5);
      const c = mist[i] * veil * 0.46 * (1 - b),
        d = a * (1 - b) * (1 - c),
        alpha = b + c + d;
      if (alpha < 0.002) {
        out[k + 3] = 0;
        continue;
      }
      out[k] = (old[k] * d + child[k] * b + 79 * c) / alpha;
      out[k + 1] = (old[k + 1] * d + child[k + 1] * b + 88 * c) / alpha;
      out[k + 2] = (old[k + 2] * d + child[k + 2] * b + 76 * c) / alpha;
      out[k + 3] = 255 * alpha;
    }
    ctx.putImageData(image, 0, 0);
  };
}

export function FusionInk({
  parents,
  beast,
  onFinish,
}: {
  parents: [SummonedBeast, SummonedBeast];
  beast: SummonedBeast;
  onFinish: (playing: false) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d', { willReadFrequently: true });
    if (!canvas || !ctx) {
      onFinish(false);
      return;
    }
    let cancelled = false,
      frame = 0;
    const finish = () => onFinish(false);
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    reduced.addEventListener('change', finish);
    const timeout = window.setTimeout(finish, 2100);
    const icon = (b: SummonedBeast) =>
      BEAST_SPECIES.find((s) => s.id === b.speciesId)?.icon ?? '';
    const sources = [
      ...parents.map(icon),
      'icon:beast-fusion-cauldron',
      icon(beast),
    ];
    void Promise.all(
      sources.map(async (value) => {
        const src = GameIcon.resolveSource(value);
        if (!src) throw new Error('缺少融合立绘');
        const image = new Image();
        image.src = src;
        await image.decode();
        return image;
      }),
    )
      .then((images) => {
        if (cancelled) return;
        const draw = inkPainter(canvas, ctx, images);
        const start = performance.now();
        function tick(now: number) {
          const t = (now - start) / 1760;
          if (t >= 1) {
            finish();
            return;
          }
          draw(t);
          frame = requestAnimationFrame(tick);
        }
        tick(start);
      })
      .catch(() => {
        if (!cancelled) finish();
      });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      clearTimeout(timeout);
      reduced.removeEventListener('change', finish);
    };
  }, [parents, beast, onFinish]);
  return (
    <div className="mx-auto w-full max-w-xl text-center">
      <GameArtwork className="block">
        <canvas
          ref={ref}
          aria-hidden
          className="h-[clamp(110px,20dvh,184px)] w-full"
        />
      </GameArtwork>
      <Button
        variant="secondary"
        className="mt-4 min-h-11"
        onClick={() => onFinish(false)}
      >
        跳过动画
      </Button>
    </div>
  );
}
