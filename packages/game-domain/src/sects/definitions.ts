export type PlayerRaceId = 'human';
export type SectId = string;

export interface SectTrainingCost {
  cultivationExp: number;
  comprehensionInsight: number;
  spiritStones: number;
}

export interface SectDefinition {
  id: SectId;
  name: string;
  description: string;
  raceIds: PlayerRaceId[];
  configVersion: number;
  onboarding: { initialContribution: number };
}
