import { INVASION_CARD_COPY, INVASION_CARDS } from '@daoyou/game-domain/invasion';
import { bindCombatParameters, loadCombatDefinitions } from '../sects/asset-combat.js';
import cards from './data/cards.json' with { type: 'json' };

const filename = 'invasion/data/cards.json';
const names = Object.fromEntries(INVASION_CARDS.map(id => [id, INVASION_CARD_COPY[id].name]));
const combat = loadCombatDefinitions({
  ...cards,
  skills: cards.skills.map(skill => ({ ...skill, name: bindCombatParameters(skill.name, names) })),
}, filename, 'invasion');
const cardIds = INVASION_CARDS.map(id => 'invasion.card.' + id);
if (combat.skills.length !== cardIds.length || combat.skills.some((skill, index) => skill.id !== cardIds[index])) {
  throw new Error(`${filename} · 侵袭卡战斗能力与卡牌目录不一致`);
}

export const INVASION_CARD_SKILLS = combat.skills;
export const INVASION_CARD_STATUSES = combat.statuses;
export { INVASION_ENEMY_CONTENT } from './enemies.js';
