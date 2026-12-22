import {
  AssistantIndexSchema,
  AssistantPresetSchema,
  assistantId,
  type ASSISTANT_ROLES,
  type AssistantBook,
} from '@daoyou/game-domain/assistants';
import { z } from 'zod';

export const AssistantPurchaseSchema = z.strictObject({
  requestId: z.uuid(),
  id: assistantId,
  expectedPrice: z.int().positive(),
});
export const AssistantSaveSchema = z.strictObject({
  requestId: z.uuid(),
  expectedRevision: z.int().nonnegative(),
  index: AssistantIndexSchema,
  preset: AssistantPresetSchema,
  activate: z.boolean(),
});
export type AssistantPurchase = z.infer<typeof AssistantPurchaseSchema>;
export type AssistantSave = z.infer<typeof AssistantSaveSchema>;
export type AssistantDirectory = {
  week: string;
  expiresAt: string;
  revision: string;
  reputation: number;
  book: AssistantBook;
  characters: Array<{
    id: string;
    personId: string;
    name: string;
    role: (typeof ASSISTANT_ROLES)[number];
    behavior:string;
    sectName:string;
    pathName:string;
    sectId: string;
    pathId: string;
    owned: boolean;
    weekly: boolean;
    available: boolean;
    price: number | null;
  }>;
};

export type AssistantInfo = {realm:string;realmStage:string;skills:{name:string;description:string}[]};
