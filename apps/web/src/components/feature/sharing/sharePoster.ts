import type { ShareContent } from '@daoyou/contracts/sharing';
import { BEAST_SPECIES } from '@daoyou/game-content/beasts';
import { beastSkillPresentation } from '@daoyou/game-rules/beasts/presentation';
import type { Poster } from './poster';

const paintings = import.meta.glob<string>('./art/*.webp', {
  eager: true,
  import: 'default',
});
export function speciesIcon(id: string) {
  return BEAST_SPECIES.find((s) => s.id === id)?.icon;
}

export function posterFromContent(
  content: ShareContent,
  filterId: string,
  createdAt?: string,
): Poster | undefined {
  const date = createdAt
    ? new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(
        new Date(createdAt),
      )
    : undefined;
  if (content.template === 'beast_aptitude_v1') {
    const d = content.display;
    const art = paintings['./art/' + d.speciesId.split('.').at(-1) + '.webp'];
    if (!art) return;
    return {
      kind: 'aptitude',
      date,
      art,
      mutant: d.isMutant,
      filterId: d.isMutant ? filterId : undefined,
      name: d.name,
      species: d.speciesName,
      owner: d.ownerName,
      level: d.level,
      growth: Number(d.growth),
      aptitudes: d.aptitudes,
      skills: d.skills.map(({ id, name }) => ({
        name,
        icon: beastSkillPresentation(id).icon,
      })),
    };
  }
  const d = content.display;
  return {
    kind: 'cultivator',
    date,
    name: d.name,
    portrait: d.avatar,
    realm: d.realm + d.realmStage,
    sect: d.sect?.name,
    path: d.sect?.path,
    days: d.cultivationDays?.toString(),
    title: d.title,
    roots: d.roots,
  };
}
