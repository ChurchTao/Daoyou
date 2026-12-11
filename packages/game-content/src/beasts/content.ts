import progressionData from './data/progression.json' with { type: 'json' };
import skillsData from './data/skills.json' with { type: 'json' };
import speciesData from './data/species.json' with { type: 'json' };
import { loadBeastCombatPacks } from './combat-pack.js';

const packs = loadBeastCombatPacks(speciesData, skillsData, progressionData);
export const BEAST_SPECIES_REVISION = packs.species.contentRevision;
export const BEAST_SPECIES = packs.species.species;
export const BEAST_RARE_SPECIES_IDS: ReadonlySet<string> = new Set(
  BEAST_SPECIES.filter((s) => s.rare).map(
    (s) => s.id,
  ),
);
export const BEAST_STARTER_SPECIES = BEAST_SPECIES.filter((s) => s.starter);
export const BEAST_SKILL_CONTENT = packs.skills.skills;
export const BEAST_GENERATION = packs.species.generation;
export const BEAST_SKILLS = packs.definitions;
export const BEAST_SKILL_FAMILIES = packs.skills.families;
export const BEAST_BOOK_SKILLS = packs.skills.skills.filter((s) => s.book);
export const BEAST_ADVANCED_SKILL_IDS = new Set(
  BEAST_SKILL_CONTENT.filter((skill) => skill.advanced).map(
    (skill) => skill.id,
  ),
);
export const BEAST_SUPERIOR_BOOK_SKILL_IDS = new Set(
  BEAST_BOOK_SKILLS.filter((skill) => skill.advanced).map((skill) => skill.id),
);
export const BEASTMASTER_EXCLUSIVE_SKILL_IDS: ReadonlySet<string> = new Set([
  'beast.sweeping-strike',
  'beast.mind-shatter',
  'beast.bloodthirsty-pursuit',
  'beast.barrier-breaker',
  'beast.karmic-retribution',
  'beast.spirit-guard',
  'beast.wind-strike',
]);
export const STANDARD_SUPERIOR_BOOK_IDS = [...BEAST_SUPERIOR_BOOK_SKILL_IDS]
  .filter((id) => !BEASTMASTER_EXCLUSIVE_SKILL_IDS.has(id))
  .sort()
  .map((id) => `book.${id}`);

export const BEAST_PROGRESSION = packs.progression;

export const BEAST_STATUS_DEFS = packs.statuses;
