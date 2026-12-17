import type { CharacterPanelV1 } from '@daoyou/game-domain/combat';
import type { Attributes } from "@daoyou/game-domain/character"


/** 已通过投影校验的永久六维，编译为 character_panel_v3 裸身面板。 */
export function compileCharacterPanelV1(attributes: Attributes): CharacterPanelV1 {
  const { vitality, strength, spirit, endurance, speed, willpower } = attributes
  return {
    physicalAtk: Math.floor(40 + strength),
    magicAtk: Math.floor(40 + spirit),
    physicalDef: Math.floor(10 + endurance * 2.2),
    magicDef: Math.floor(10 + vitality * 0.4 + strength * 0.6 + spirit * 0.4 + endurance * 0.4 + willpower * 1.6),
    maxHp: Math.floor(400 + vitality * 8),
    maxMp: Math.floor(200 + spirit * 5 + willpower * 5),
    speed: Math.floor(vitality * 0.2 + strength * 0.2 + endurance * 0.2 + speed * 1.5),
    hit: Math.floor(80 + speed),
    dodge: Math.floor(speed),
    healPower: Math.floor((3 * vitality + 13 * willpower) / 20),
    sealHit: Math.floor(spirit / 5),
    sealResist: Math.floor(willpower / 5),
    critRate: 0.05,
    spellCritRate: 0.05,
    physicalFuryRate: 0,
  }
}
