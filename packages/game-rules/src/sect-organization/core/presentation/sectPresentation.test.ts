import { describe, expect, it } from 'vitest';
import { resolveSectPresentation } from './sectPresentation.js';
import type { SectPresentationTheme } from '@daoyou/game-domain/sects';

describe('sect presentation affairs room', () => {
  it('rejects unknown managed rooms, roles and duplicate actor identifiers', () => {
    expect(() =>
      resolveSectPresentation('sample-sect', {
        sectId: 'sample-sect',
        rooms: { unknown: { description: '未知房间。' } },
      }),
    ).toThrow('未知房间');
    expect(() =>
      resolveSectPresentation('sample-sect', {
        sectId: 'sample-sect',
        rooms: {
          hall: {
            actors: { unknown: { name: '无名' } },
          },
        },
      }),
    ).toThrow('未知角色');
    expect(() =>
      resolveSectPresentation('sample-sect', {
        sectId: 'sample-sect',
        rooms: {
          hall: {
            actors: {
              registry: { id: 'same' },
              stipend: { id: 'same' },
            },
          },
        },
      }),
    ).toThrow('NPC ID 不可重复');
    expect(() =>
      resolveSectPresentation('sample-sect', {
        sectId: 'sample-sect',
        rooms: {
          gate: {
            actors: {
              facility: { id: 'keeper' },
            },
          },
        },
      }),
    ).toThrow('NPC ID 不可重复');
  });

  it('ignores runtime attempts to override canonical NPC role fields', () => {
    const unsafeTheme = {
      sectId: 'sample-sect',
      rooms: {
        affairs: {
          actors: {
            daily: {
              name: '司辰使',
              sigil: '辰',
              identity: '当值算使',
              responsibility: '负责校正地刻。',
            },
          },
        },
      },
      terms: {
        sweepActivity: '校正地刻',
        sweepCanvasLabel: '校正地刻游戏画布',
      },
    } as unknown as SectPresentationTheme;
    const presentation = resolveSectPresentation('sample-sect', unsafeTheme);
    const dailyActor = presentation.rooms.affairs.actors.find(
      (actor) => actor.roleKey === 'daily',
    );

    const defaults = resolveSectPresentation('sample-sect');
    const defaultDaily = defaults.rooms.affairs.actors.find(
      (actor) => actor.roleKey === 'daily',
    )!;
    expect(dailyActor).toMatchObject({
      name: '司辰使',
      sigil: defaultDaily.sigil,
      identity: defaultDaily.identity,
      responsibility: defaultDaily.responsibility,
      appearance: defaultDaily.appearance,
    });
    expect(presentation.terms).toEqual(defaults.terms);
  });
});
