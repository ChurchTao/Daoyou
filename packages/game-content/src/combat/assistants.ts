import { loadAssistantModel } from './assistant-model.js';
import definitions from './data/assistant-skills.json' with { type: 'json' };
import roster from './data/assistants.json' with { type: 'json' };

export function loadAssistantPack(data: unknown) {
  return loadAssistantModel(data, definitions);
}

/** 名册、独立神通或成长曲线修改时，一并更新名册 revision。 */
export const ASSISTANT_PACK = loadAssistantPack(roster);
