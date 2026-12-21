import { GameIcon } from '@app/components/ui/GameIcon';
import { avatarSource } from '../../cultivator/avatarSource';
import ice from '../art/ice.webp';
import { body, chars, ink, jade, loadArt, shorten, type Scene } from '../scene';
import { PosterError, type DisplayFor } from '../sharePoster';

type Display = DisplayFor<'cultivator_portrait_v1'>;

export async function cultivator(scene: Scene, post: Display) {
  const { art, heading, column, text, seal, rect } = scene;
  const avatar = post.avatar;
  const src =
    avatar.type === 'custom'
      ? avatarSource(avatar.avatarId, '1024')
      : GameIcon.resolveSource(
          avatar.gender === '女'
            ? 'icon:cultivator-female-avatar'
            : 'icon:cultivator-male-avatar',
        );
  if (!src) throw new PosterError('未配置角色头像来源');
  const [bg, main] = await Promise.all([
    loadArt(ice, '背景'),
    loadArt(src, '修士头像'),
  ]);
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
  scene.background(bg);
  // The equipped portrait is square, with transparent head and shoulder margins.
  art(main, 448, 463, 754, 754);
  const end = title(post.name, 910, 151, 130, 490);
  seal(
    post.sect ? chars(post.sect.name).slice(0, 2).join('') : '散修',
    910,
    end,
  );
  if (post.title)
    column(
      shorten(post.title, 8),
      chars(post.name).length > 8 ? 786 : 808,
      167,
      37,
      48,
      jade,
    );
  text(post.realm + post.realmStage, 540, 902, 76, ink, heading, 780);
  text(
    [post.sect?.name, post.sect?.path].filter(Boolean).join(' · ') || '散修',
    540,
    998,
    46,
    jade,
    body,
    880,
  );
  const legend = [
    post.roots?.length ? post.roots.join('、') + '灵根' : '',
    post.cultivationDays ? '入道 ' + post.cultivationDays + ' 日' : '',
  ].filter(Boolean);
  if (legend.length) {
    rect(322, 1058, 436, 2, 'rgba(54,94,96,.35)');
    text(legend.join('  ·  '), 540, 1120, 39, ink, body, 870);
  }
  return '扫码查看名帖';
}
