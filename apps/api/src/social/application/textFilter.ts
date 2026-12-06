import { createTextFilter } from '@daoyou/game-domain/social/text-filter';
import dictionary from '@server/config/text-filter.dictionary.json' with { type: 'json' };
import worldDictionary from '@server/config/world-chat-text-filter.dictionary.json' with { type: 'json' };

// Imported JSON is bundled into dist; invalid dictionaries fail at module startup.
export const textFilter = createTextFilter(dictionary);

const worldChatTextFilter = createTextFilter({
  blockedWords: [...dictionary.blockedWords, ...worldDictionary.blockedWords],
  allowedPhrases: [
    ...dictionary.allowedPhrases,
    ...worldDictionary.allowedPhrases,
  ],
});

export function chatTextFilter(channel: 'world' | 'sect') {
  return channel === 'world' ? worldChatTextFilter : textFilter;
}
