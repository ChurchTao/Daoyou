import { bodyFontFamily } from '@app/lib/fonts';
import { Group } from 'konva/lib/Group';
import { Shape } from 'konva/lib/Shape';
import { Image as Picture } from 'konva/lib/shapes/Image';
import { Rect } from 'konva/lib/shapes/Rect';
import { PosterError } from './sharePoster';

export const ink = '#24282a',
  jade = '#365e60',
  red = '#ac4131',
  paper = '#f8f3e7';
export const body = `"${bodyFontFamily}"`;
const segmenter = new Intl.Segmenter('zh', { granularity: 'grapheme' });
export const chars = (s: string) =>
  Array.from(segmenter.segment(s), (p) => p.segment);
export function shorten(s: string, limit: number) {
  const parts = chars(s);
  return parts.length > limit ? parts.slice(0, limit - 1).join('') + '…' : s;
}

export async function loadArt(src: string, label: string) {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const timer = window.setTimeout(() => finish(false), 12000);
    function finish(ok: boolean) {
      clearTimeout(timer);
      image.onload = image.onerror = null;
      if (ok) resolve(image);
      else {
        image.removeAttribute('src');
        reject(new PosterError(`暂时无法读取${label}，请重试`));
      }
    }
    image.onload = () => {
      if (!image.decode) return finish(true);
      image.decode().then(
        () => finish(true),
        () => finish(false),
      );
    };
    image.onerror = () => finish(false);
    image.src = src;
  });
}

// A detached Group exports once, without a Stage, event canvas or animation loop.
export function createScene() {
  const root = new Group({ listening: false });
  const heading =
    document.documentElement.style
      .getPropertyValue('--font-ma-shan-zheng')
      .split(',')[0]
      .trim() || body;
  const glyphs = new Map<string, string>();
  function rect(
    x: number,
    y: number,
    width: number,
    height: number,
    fill: string,
  ) {
    root.add(new Rect({ x, y, width, height, fill }));
  }
  function art(
    image: HTMLImageElement,
    x: number,
    y: number,
    w: number,
    h: number,
  ) {
    const k = Math.min(w / image.naturalWidth, h / image.naturalHeight);
    const width = image.naturalWidth * k,
      height = image.naturalHeight * k;
    const node = new Picture({
      image,
      x: x - width / 2,
      y: y - height / 2,
      width,
      height,
    });
    root.add(node);
    return node;
  }
  // Use actual ink bounds for vertical calligraphy, including rare glyphs.
  function text(
    s: string,
    x: number,
    y: number,
    size: number,
    color = ink,
    face = body,
    width = 1080,
  ) {
    glyphs.set(face, (glyphs.get(face) ?? '') + s);
    root.add(
      new Shape({
        x,
        y,
        sceneFunc(ctx) {
          ctx.setAttr('font', `${size}px ${face}, serif`);
          ctx.setAttr('fillStyle', color);
          ctx.setAttr('textAlign', 'center');
          const m = ctx.measureText(s);
          ctx.fillText(
            s,
            0,
            (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2,
            width,
          );
        },
      }),
    );
  }
  async function ready() {
    // Missing fonts fall back to the system face. Never block sharing on a font.
    let timer: number | undefined;
    try {
      await Promise.race([
        Promise.allSettled(
          Array.from(glyphs, ([font, s]) =>
            document.fonts.load(`40px ${font}`, s),
          ),
        ),
        new Promise<void>((resolve) => {
          timer = window.setTimeout(resolve, 4000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
  function column(
    s: string,
    x: number,
    y: number,
    size: number,
    step: number,
    color = jade,
    face = body,
  ) {
    chars(s).forEach((k, i) =>
      text(k, x, y + step * i, size, color, face, size + 3),
    );
  }
  function seal(s: string, x: number, y: number) {
    rect(x - 27, y - 47, 54, 94, red);
    root.add(
      new Rect({
        x: x - 23,
        y: y - 43,
        width: 46,
        height: 86,
        stroke: paper,
        strokeWidth: 2,
      }),
    );
    column(s, x, y - 19, 36, 38, paper, heading);
  }
  function background(image: HTMLImageElement) {
    root.add(new Picture({ image }));
  }
  return { root, heading, background, rect, art, text, column, seal, ready };
}
export type Scene = ReturnType<typeof createScene>;
