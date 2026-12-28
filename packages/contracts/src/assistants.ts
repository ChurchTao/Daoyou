import {
  AssistantIndexSchema,
  AssistantPresetSchema,
  type ASSISTANT_ROLES,
  type AssistantBook,
} from '@daoyou/game-domain/assistants';
import { z } from 'zod';

const version = {
  requestId: z.uuid(),
  expectedRevision: z.int().nonnegative(),
};
export const AssistantSaveSchema = z.union([
  z.strictObject({
    ...version,
    index: AssistantIndexSchema,
    preset: AssistantPresetSchema,
  }),
  z.strictObject({ ...version, active: AssistantIndexSchema.nullable() }),
]);
export type AssistantSave = z.infer<typeof AssistantSaveSchema>;
export type AssistantDirectory = {
  week: string;
  expiresAt: string;
  revision: string;
  book: AssistantBook;
  characters: Array<{
    id: string;
    personId: string;
    name: string;
    role: (typeof ASSISTANT_ROLES)[number];
    behavior: string;
    avatarIcon: string;
    identity: string;
    owned: boolean;
    weekly: boolean;
    available: boolean;
  }>;
};

export type AssistantInfo = {
  biography?: string;
  realm: string;
  realmStage: string;
  level: number;
  stats: Partial<
    Record<
      | 'maxHp'
      | 'maxMp'
      | 'physicalAtk'
      | 'magicAtk'
      | 'physicalDef'
      | 'magicDef'
      | 'speed'
      | 'healPower'
      | 'sealHit'
      | 'sealResist',
      number
    >
  >;
  skills: Array<{
    id: string;
    kind: 'active' | 'passive';
    icon: string;
    name: string;
    description: string;
    costMp?: string | number;
    costHp?: string | number;
    cooldownRounds?: number;
    initialCooldownRounds?: number;
  }>;
};
