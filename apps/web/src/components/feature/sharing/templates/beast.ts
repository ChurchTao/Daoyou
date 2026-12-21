import { GameIcon } from '@app/components/ui/GameIcon';
import { BEAST_SPECIES } from '@daoyou/game-content/beasts';
import { beastSkillPresentation } from '@daoyou/game-rules/beasts/presentation';
import { Rect } from 'konva/lib/shapes/Rect';
import { Text } from 'konva/lib/shapes/Text';
import { mutantHue } from '../../beasts/mutantHue';
import forest from '../art/forest.webp';
import { mutantFilter } from '../mutant';
import {
  body,
  chars,
  ink,
  jade,
  loadArt,
  red,
  shorten,
  type Scene,
} from '../scene';
import { PosterError, type DisplayFor } from '../sharePoster';

const paintings = import.meta.glob<string>('../art/*.webp', {
  eager: true,
  import: 'default',
});
type Display = DisplayFor<'beast_aptitude_v1'>;

export async function beast(scene: Scene, post: Display) {
  const { root, art, heading, text, seal, rect } = scene;
  const src = paintings['../art/' + post.speciesId.split('.').at(-1) + '.webp'];
  if (!src) throw new PosterError('缺少灵兽画像');
  const skills = post.skills.slice(0, post.skills.length > 6 ? 5 : 6);
  const [bg, main, icons] = await Promise.all([
    loadArt(forest, '背景'),
    loadArt(src, '灵兽画像'),
    Promise.all(
      skills.map(({ id }) => {
        const icon = GameIcon.posterSource(beastSkillPresentation(id).icon);
        return icon ? loadArt(icon, '技能图标').catch(() => null) : null;
      }),
    ),
  ]);
  scene.background(bg);
  for (const [dx, dy] of [
    [650, 0],
    [0, 1030],
  ]) {
    root.add(
      new Rect({
        width: 1080,
        height: 1220,
        fillLinearGradientStartPoint: { x: dx * 0.78, y: dy * 0.86 },
        fillLinearGradientEndPoint: { x: dx, y: dy },
        fillLinearGradientColorStops: [
          0,
          'rgba(248,243,231,0)',
          1,
          'rgba(248,243,231,.85)',
        ],
      }),
    );
  }
  const portrait = art(main, 315, 546, 555, 830);
  if (post.isMutant) {
    const species = BEAST_SPECIES.find((s) => s.id === post.speciesId);
    const hue = species && mutantHue(species.icon);
    if (hue == null) throw new PosterError('缺少变异配色');
    portrait.cache({ pixelRatio: 1, hitCanvasPixelRatio: 1 });
    portrait.filters([mutantFilter(hue)]);
  }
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
  seal(post.isMutant ? '变异' : '灵兽', 971, 155);
  const level = `${post.level} 级`;
  text(
    post.name === post.speciesName ? level : `${post.speciesName} · ${level}`,
    810,
    251,
    33,
    jade,
    body,
    390,
  );
  text(`主人 · ${shorten(post.ownerName, 9)}`, 810, 303, 31, jade, body, 390);
  for (const y of [349, 836]) rect(637, y, 361, 2, '#97a79e');
  rect(67, 1000, 947, 2, '#97a79e');
  const { attack, defense, health, mana, speed } = post.aptitudes;
  [attack, defense, health, mana, speed, post.growth].forEach((value, i) => {
    const y = 413 + i * 89 + (i === 5 ? 34 : 0),
      color = i === 5 ? red : ink;
    text(
      ['攻击资质', '防御资质', '体力资质', '法力资质', '速度资质', '成　长'][i],
      715,
      y,
      38,
      i === 5 ? red : jade,
    );
    root.add(
      new Text({
        text: String(value),
        x: 817,
        y: y - 24,
        width: 176,
        align: 'right',
        fontFamily: 'ui-monospace, monospace',
        fontStyle: 'bold',
        fontSize: 48,
        wrap: 'none',
        fill: color,
      }),
    );
  });
  const dense = skills.length > 3;
  text('技能', 125, 1088, 48, ink, heading);
  text('共 ' + post.skills.length + ' 项', 125, 1147, 30, jade, body, 158);
  if (post.skills.length > 6)
    text(
      '另有 ' + (post.skills.length - skills.length) + ' 项',
      883,
      1163,
      37,
      red,
      body,
      212,
    );
  if (!skills.length) text('尚未习得技能', 540, 1110, 38, jade);
  skills.forEach(({ name }, i) => {
    const x = 284 + (i % 3) * 262,
      y = dense ? 1057 + 106 * Math.floor(i / 3) : 1110;
    const image = icons[i];
    if (image) art(image, x, y, dense ? 80 : 100, dense ? 80 : 100);
    const center = x + (image ? 125 : 78);
    const parts = chars(shorten(name, 8));
    if (parts.length <= 4)
      text(name, center, y, parts.length <= 2 ? 40 : 34, ink, body, 143);
    else {
      const split = Math.ceil(parts.length / 2);
      text(parts.slice(0, split).join(''), center, y - 18, 32, ink, body, 143);
      text(parts.slice(split).join(''), center, y + 18, 32, ink, body, 143);
    }
  });
  return post.skills.length > 6 ? '扫码看全部技能' : '扫码查看图鉴';
}
