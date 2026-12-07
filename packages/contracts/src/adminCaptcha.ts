export interface AdminCaptchaCounts {
  issued: number;
  passed: number;
  rejected: number;
  unavailable: number;
}

export interface AdminCaptchaScene {
  id: string;
  label: string;
  interaction: 'checkbox' | 'invisible';
  protocols: string[];
  hashwxDifficulty: number;
  hashwxChallengeCount: number;
  hashwxNoncesPerHash: number;
  challengeTtlMs: number;
  tokenTtlMs: number;
  blockAutomatedBrowsers: boolean;
  blockAutomatedBehavior: boolean;
  automatedInteractions: 'off' | 'observe' | 'block';
  blockAgents: false | 'identified' | 'all';
  counts: AdminCaptchaCounts | null;
}

export interface AdminCaptchaOverview {
  enabled: boolean;
  fromDate: string;
  toDate: string;
  scenes: AdminCaptchaScene[];
}

export const CAP_REJECTION_REASONS = [
  'automated_browser',
  'agent',
  'interaction',
  'browser_check',
  'expired',
  'already_redeemed',
  'invalid',
  'other',
] as const;

export type AdminCaptchaRejectionReason =
  (typeof CAP_REJECTION_REASONS)[number];

export const CAP_EVENT_STAGES = ['challenge', 'redeem'] as const;
export const CAP_EVENT_OUTCOMES = [
  'issued',
  'passed',
  'rejected',
  'unavailable',
] as const;
export type AdminCaptchaStage = (typeof CAP_EVENT_STAGES)[number];
export type AdminCaptchaOutcome = (typeof CAP_EVENT_OUTCOMES)[number];

export interface AdminCaptchaSignals {
  flags: string[];
  blockedBy: string[];
  behavior?: { score: number | null; verdict: string };
  agent?: { name: string | null; confidence: string; verified: boolean };
}

export interface AdminCaptchaEvent {
  id: string;
  scene: string;
  occurredAt: number;
  stage: AdminCaptchaStage;
  outcome: AdminCaptchaOutcome;
  reason: AdminCaptchaRejectionReason | null;
  browser: string | null;
  os: string | null;
  device: string | null;
  ipNetwork: string | null;
  serverMs: number | null;
  challengeAgeMs: number | null;
  flagged: boolean;
}

export interface AdminCaptchaEventDetail extends AdminCaptchaEvent {
  reasonCode: string | null;
  policyVersion: string;
  challengeRef: string | null;
  ipSource: 'proxy' | 'local' | null;
  signals: AdminCaptchaSignals | null;
  accountId: string | null;
  matchWeek: string | null;
  questionPosition: number | null;
  canReadSensitive: boolean;
}

export interface AdminCaptchaSensitiveDetail {
  userAgent: string | null;
  ip: string | null;
  expiresAt: number;
}

export interface AdminCaptchaEventsPage {
  items: AdminCaptchaEvent[];
  newerCursor: string | null;
  olderCursor: string | null;
  retentionDays: number;
  fromDate: string;
  toDate: string;
}
