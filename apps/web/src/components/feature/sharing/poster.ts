import type { ShareContent } from '@daoyou/contracts/sharing';
import { Shape } from 'konva/lib/Shape';
import QRCode from 'qrcode';
import {
  body,
  createScene,
  ink,
  jade,
  loadArt,
  paper,
  red,
  type Scene,
} from './scene';
import { PosterError, posterTitles, type Poster } from './sharePoster';
import { beast } from './templates/beast';
import { cultivator } from './templates/cultivator';

function drawCode({ root, rect }: Scene, url: string) {
  const { modules } = QRCode.create(url, { errorCorrectionLevel: 'Q' });
  const unit = Math.floor(225 / (modules.size + 8));
  if (unit < 3) throw new PosterError('链接过长，请使用短链接');
  const offset = Math.floor((modules.size * unit) / 2);
  rect(820, 1216, 225, 224, paper);
  // One shape, integer modules and a four-module quiet zone.
  root.add(
    new Shape({
      x: 932 - offset,
      y: 1328 - offset,
      sceneFunc(ctx) {
        ctx.setAttr('fillStyle', '#172d2c');
        for (let row = 0; row < modules.size; row++)
          for (let col = 0; col < modules.size; col++)
            if (modules.get(row, col))
              ctx.fillRect(col * unit, row * unit, unit, unit);
      },
    }),
  );
}

function compose(scene: Scene, content: ShareContent): Promise<string> {
  switch (content.template) {
    case 'cultivator_portrait_v1':
      return cultivator(scene, content.display);
    case 'beast_aptitude_v1':
      return beast(scene, content.display);
  }
}

export async function renderPoster(
  content: Poster,
  url: string,
  signal: AbortSignal,
) {
  const scene = createScene();
  const { root, rect, column, art, text, heading } = scene;
  let canvas: HTMLCanvasElement | undefined;
  try {
    const [caption, logo] = await Promise.all([
      compose(scene, content),
      url
        ? loadArt('/assets/daoyou_logo.webp', '标志').catch(() => null)
        : null,
    ]);
    signal.throwIfAborted();
    rect(74, 80, 3, 151, red);
    column(posterTitles[content.template], 113, 97, 31, 39);
    if (url && 'createdAt' in content) {
      const date = new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'Asia/Shanghai',
      }).format(new Date(content.createdAt));
      if (logo) art(logo, 114, 1328, 100, 106);
      text('万界道友', 297, 1304, 57, ink, heading);
      text(new URL(url).hostname, 298, 1365, 29, jade, body, 275);
      text(caption, 681, 1310, 34, jade);
      text(date, 681, 1360, 24, ink);
      drawCode(scene, url);
    }
    await scene.ready();
    signal.throwIfAborted();
    canvas = root.toCanvas({
      x: 0,
      y: 0,
      width: 1080,
      height: url ? 1440 : 1220,
      pixelRatio: 1,
    });
    const output = canvas;
    return await new Promise<Blob>((resolve, reject) =>
      output.toBlob(
        (blob) =>
          blob
            ? resolve(blob)
            : reject(new PosterError('无法保存图片，请重试')),
        'image/png',
      ),
    );
  } finally {
    root.destroy();
    if (canvas) canvas.width = canvas.height = 0;
  }
}
