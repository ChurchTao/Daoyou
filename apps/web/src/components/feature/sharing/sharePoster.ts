import type { ShareContent, ShareSnapshot } from '@daoyou/contracts/sharing';

export type Poster = ShareContent | ShareSnapshot;
type Template = ShareContent['template'];
export type DisplayFor<T extends Template> = Extract<
  ShareContent,
  { template: T }
>['display'];

export const posterTitles = {
  cultivator_portrait_v1: '修士名帖',
  beast_aptitude_v1: '灵兽图鉴',
} satisfies Record<Template, string>;

// Only intentional, player-facing messages should reach the dialog.
export class PosterError extends Error {}
