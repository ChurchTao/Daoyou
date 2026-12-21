import { GameIcon } from '@app/components/ui/GameIcon';
import { bodyFontFamily } from '@app/lib/fonts';
import type { CultivatorPortraitRef } from '@daoyou/contracts/player/avatar';
import QRCode from 'qrcode';
import { avatarSource } from '../cultivator/avatarSource';
import forest from './art/forest.webp';
import ice from './art/ice.webp';

type Beast = {
  art: string;
  species: string;
  name: string;
  mutant: boolean;
  filterId?: string;
  owner: string;
};
export type Poster = { date?: string } & (
  | {
      kind: 'cultivator';
      portrait: CultivatorPortraitRef;
      name: string;
      realm: string;
      sect?: string;
      path?: string;
      days?: string;
      title?: string;
      roots?: string[];
    }
  | (Beast & {
      kind: 'aptitude';
      level: number;
      growth: number;
      aptitudes: Record<
        'attack' | 'defense' | 'health' | 'mana' | 'speed',
        number
      >;
      skills: { name: string; icon: string }[];
    })
);

const ink = '#24282a',
  jade = '#365e60',
  red = '#ac4131',
  paper = '#f8f3e7';
const titles = {
  cultivator: '修士名帖',
  aptitude: '灵兽图鉴',
};
const segmenter = new Intl.Segmenter('zh', { granularity: 'grapheme' });
const chars = (s: string) => Array.from(segmenter.segment(s), (p) => p.segment);
function shorten(s: string, limit: number) {
  const parts = chars(s);
  return parts.length > limit ? parts.slice(0, limit - 1).join('') + '…' : s;
}

async function loadArt(src: string) {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.src = src;
  await image.decode();
  return image;
}

function drawCode(c: CanvasRenderingContext2D, url: string) {
  const { modules } = QRCode.create(url, { errorCorrectionLevel: 'Q' });
  const border = 4;
  const size = modules.size + 2 * border;
  const unit = Math.floor(225 / size);
  if (unit < 3) throw new Error('链接过长，请使用短链接');
  const offset = Math.floor((modules.size * unit) / 2);
  c.fillStyle = paper;
  c.fillRect(820, 1216, 225, 224);
  c.fillStyle = '#172d2c';
  for (let row = 0; row < modules.size; row++) {
    for (let col = 0; col < modules.size; col++) {
      if (modules.get(row, col))
        c.fillRect(
          932 - offset + col * unit,
          1328 - offset + row * unit,
          unit,
          unit,
        );
    }
  }
}

async function artwork(post: Poster) {
  if (post.kind !== 'cultivator') return loadArt(post.art);
  const { avatarId, gender } = post.portrait;
  const src = avatarId
    ? avatarSource(avatarId, '1024')
    : GameIcon.resolveSource(
        gender === '女'
          ? 'icon:cultivator-female-avatar'
          : 'icon:cultivator-male-avatar',
      );
  if (!src) throw new Error('未配置角色头像来源');
  try {
    return await loadArt(src);
  } catch {
    throw new Error('暂时无法读取头像，请重试');
  }
}

/** Only accepts display-ready art URLs and the fields chosen for this export. */
export async function renderPoster(post: Poster, destination: string) {
  const heading = document.documentElement.style
    .getPropertyValue('--font-ma-shan-zheng')
    .split(',')[0]
    .trim();
  const body = `"${bodyFontFamily}"`;
  const skills =
    post.kind === 'aptitude'
      ? post.skills.slice(0, post.skills.length > 6 ? 5 : 6)
      : [];
  const texts = [
    post.name,
    titles[post.kind],
    '万界道友扫码查看踏入仙途网页即玩文字修仙0123456789·灵兽变异技能攻击防御体力法力速度资质成长级与同行入道日散修名帖尚未习得还有项扫码看全部技能图鉴灵根主人「」…',
    ...(post.kind === 'cultivator'
      ? [
          post.realm,
          post.sect,
          post.path,
          post.days,
          post.title,
          post.roots?.join(''),
        ]
      : [post.species, post.owner, ...skills.map((s) => s.name)]),
  ].join('');
  const [bg, main, logo, icons] = await Promise.all([
    loadArt(post.kind === 'cultivator' ? ice : forest),
    artwork(post),
    loadArt('/assets/daoyou_logo.webp'),
    Promise.all(
      skills.map(({ icon }) => {
        const src = GameIcon.resolveSource(icon);
        return src ? loadArt(src).catch(() => null) : null;
      }),
    ),
    ...[heading, body].map(async (font) => {
      const faces = await document.fonts.load(`40px ${font}`, texts);
      if (!faces.length) throw new Error('字体未就绪');
    }),
    document.fonts.load(
      '48px "Daoyou Emoji"',
      skills.map((s) => s.icon).join(''),
    ),
  ]);
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = destination ? 1440 : 1220;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('当前浏览器无法绘制图片');
  const c = context;
  c.imageSmoothingQuality = 'high';
  function art(
    a: HTMLImageElement,
    x: number,
    y: number,
    w: number,
    h: number,
  ) {
    const k = Math.min(w / a.width, h / a.height);
    c.drawImage(
      a,
      x - (a.width * k) / 2,
      y - (a.height * k) / 2,
      a.width * k,
      a.height * k,
    );
  }
  function text(
    s: string,
    x: number,
    y: number,
    size: number,
    color = ink,
    face = body,
    width = 1080,
  ) {
    const ctx = c;
    ctx.font = `${size}px ${face}`;
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    const m = ctx.measureText(s);
    ctx.fillText(
      s,
      x,
      y + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2,
      width,
    );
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
    c.fillStyle = red;
    c.fillRect(x - 27, y - 47, 54, 94);
    c.strokeStyle = paper;
    c.lineWidth = 2;
    c.strokeRect(x - 23, y - 43, 46, 86);
    column(s, x, y - 19, 36, 38, paper, heading);
  }
  function title(
    name: string,
    x: number,
    y: number,
    max: number,
    space: number,
  ) {
    if (chars(name).length > 8) {
      const letters = chars(shorten(name, 14));
      const split = Math.ceil(letters.length / 2);
      const step = Math.min(74, space / split);
      for (const [i, part] of [
        letters.slice(0, split),
        letters.slice(split),
      ].entries()) {
        column(
          part.join(''),
          x + 36 - i * 72,
          y,
          step - 8,
          step,
          ink,
          `${heading}, ${body}`,
        );
      }
      return y + (split - 0.5) * step + 64;
    }
    const value = name;
    const step = Math.min(max + 7, space / chars(value).length);
    column(value, x, y, step - 7, step, ink, `${heading}, ${body}`);
    return y + (chars(value).length - 1) * step + step / 2 + 64;
  }
  c.drawImage(bg, 0, 0);
  c.fillStyle = red;
  c.fillRect(74, 80, 3, 151);
  column(titles[post.kind], 113, 97, 31, 39);
  if (post.kind === 'cultivator') {
    // The equipped portrait is square, with transparent head and shoulder margins.
    art(main, 448, 463, 754, 754);
    const end = title(post.name, 910, 151, 130, 490);
    seal(post.sect ? chars(post.sect).slice(0, 2).join('') : '散修', 910, end);
    if (post.title)
      column(
        shorten(post.title, 8),
        post.name.length > 8 ? 786 : 808,
        167,
        37,
        48,
        jade,
      );
    text(post.realm, 540, 902, 76, ink, heading, 780);
    text(
      [post.sect, post.path].filter(Boolean).join(' · ') || '散修',
      540,
      998,
      46,
      jade,
      body,
      880,
    );
    const legend = [
      post.roots?.length ? post.roots.join('、') + '灵根' : '',
      post.days ? '入道 ' + post.days + ' 日' : '',
    ].filter(Boolean);
    if (legend.length) {
      c.fillStyle = 'rgba(54,94,96,.35)';
      c.fillRect(322, 1058, 436, 2);
      text(legend.join('  ·  '), 540, 1120, 39, ink, body, 870);
    }
  } else {
    // Leave a wash of paper behind the numbers without a hard panel edge.
    for (const [dx, dy] of [
      [650, 0],
      [0, 1030],
    ]) {
      const wash = c.createLinearGradient(dx * 0.78, dy * 0.86, dx, dy);
      wash.addColorStop(0, 'rgba(248,243,231,0)');
      wash.addColorStop(1, 'rgba(248,243,231,.85)');
      c.fillStyle = wash;
      c.fillRect(0, 0, 1080, 1220);
    }
    c.save();
    if (post.filterId) {
      if (!('filter' in c) || !document.getElementById(post.filterId))
        throw new Error('无法绘制变异色，请更换浏览器');
      c.filter = 'url(#' + post.filterId + ')';
    }
    art(main, 315, 546, 555, 830);
    c.restore();
    const name = shorten(post.name, 9);
    text(
      name,
      761,
      155,
      Math.min(144, 312 / chars(name).length),
      ink,
      `${heading}, ${body}`,
      314,
    );
    seal(post.mutant ? '变异' : '灵兽', 971, 155);
    const level = `${post.level} 级`;
    text(
      post.name === post.species ? level : `${post.species} · ${level}`,
      810,
      251,
      33,
      jade,
      body,
      390,
    );
    text(`主人 · ${shorten(post.owner, 9)}`, 810, 303, 31, jade, body, 390);
    c.fillStyle = '#97a79e';
    for (const y of [349, 836]) c.fillRect(637, y, 361, 2);
    c.fillRect(67, 1000, 947, 2);
    const { attack, defense, health, mana, speed } = post.aptitudes;
    [attack, defense, health, mana, speed, post.growth.toFixed(3)].forEach(
      (value, i) => {
        const y = 413 + i * 89 + (i === 5 ? 34 : 0),
          color = i === 5 ? red : ink;
        text(
          [
            '攻击资质',
            '防御资质',
            '体力资质',
            '法力资质',
            '速度资质',
            '成　长',
          ][i],
          715,
          y,
          38,
          i === 5 ? red : jade,
        );
        c.font = 'bold 48px ui-monospace, monospace';
        c.textAlign = 'right';
        c.fillStyle = color;
        c.fillText(String(value), 993, y + 16, 176);
      },
    );
    const dense = skills.length > 3;
    text('技能', 125, 1111, 50, ink, heading);
    if (post.skills.length > 6) {
      text(`还有 ${post.skills.length - 5} 项`, 869, 1163, 37, red, body, 212);
    }
    if (!skills.length) text('尚未习得技能', 540, 1110, 38, jade);
    skills.forEach(({ name, icon }, i) => {
      const x = 284 + (i % 3) * 262,
        y = dense ? 1057 + 106 * Math.floor(i / 3) : 1110;
      const side = dense ? 80 : 100;
      if (icons[i]) art(icons[i], x, y, side, side);
      else if (/\p{Extended_Pictographic}/u.test(icon))
        text(icon, x, y, 54, ink, '"Daoyou Emoji",sans-serif');
      const parts = chars(shorten(name, 8));
      if (parts.length <= 4)
        text(name, x + 125, y, parts.length <= 2 ? 40 : 34, ink, body, 143);
      else {
        const split = Math.ceil(parts.length / 2);
        text(parts.slice(0, split).join(''), x + 125, y - 18, 32);
        text(parts.slice(split).join(''), x + 125, y + 18, 32);
      }
    });
  }
  if (!destination) return canvas;
  art(logo, 114, 1328, 100, 106);
  text('万界道友', 297, 1304, 57, ink, heading);
  text(new URL(destination).hostname, 298, 1365, 29, jade, body, 275);
  text(
    post.kind === 'cultivator'
      ? '扫码查看名帖'
      : post.skills.length > 6
        ? '扫码看全部技能'
        : '扫码查看图鉴',
    681,
    1310,
    34,
    jade,
  );
  text(post.date ?? '网页即玩 · 文字修仙', 681, 1360, 24, ink);
  drawCode(c, destination);
  return canvas;
}

export function exportPng(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob ? resolve(blob) : reject(new Error('无法保存图片，请重试')),
      'image/png',
    ),
  );
}
