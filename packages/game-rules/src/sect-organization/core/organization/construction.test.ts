import { applySectFacilityConstruction } from './construction.js';

describe('sect facility construction', () => {
  it('carries overflow progress into the next level', () => {
    expect(
      applySectFacilityConstruction({
        level: 1,
        progress: 245,
        maxLevel: 5,
        upgradeable: true,
        constructionPoints: 40,
      }),
    ).toEqual({ level: 2, progress: 35, upgraded: true });
  });

  it('rejects locked and max-level facilities', () => {
    expect(() =>
      applySectFacilityConstruction({
        level: 0,
        progress: 0,
        maxLevel: 0,
        upgradeable: false,
        constructionPoints: 1,
      }),
    ).toThrow('该设施不可建设');
    expect(() =>
      applySectFacilityConstruction({
        level: 5,
        progress: 0,
        maxLevel: 5,
        upgradeable: true,
        constructionPoints: 1,
      }),
    ).toThrow('该设施已满级');
  });
});
