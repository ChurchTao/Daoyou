export interface AdminCaptchaCounts {
  issued: number;
  passed: number;
  rejected: number;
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
  blockAgents: false | 'identified' | 'all';
  counts: AdminCaptchaCounts | null;
}

export interface AdminCaptchaOverview {
  enabled: boolean;
  fromDate: string;
  toDate: string;
  scenes: AdminCaptchaScene[];
}
