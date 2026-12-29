import { AUTH_CAP_ACTIONS, type AuthCapAction } from '@daoyou/contracts/http';
import type {
  BehaviorOptions,
  GenerateChallengeOptions,
  InstrumentationOptions,
} from 'capjs-core';

type CapChallengePolicy = Required<
  Pick<
    GenerateChallengeOptions,
    | 'protocols'
    | 'hashwxDifficulty'
    | 'hashwxChallengeCount'
    | 'hashwxNoncesPerHash'
  >
> & {
  instrumentation: InstrumentationOptions;
  behavior: false | BehaviorOptions;
};

interface CapScenePolicy {
  label: string;
  interaction: 'checkbox' | 'invisible';
  challengeTtlMs: number;
  tokenTtlMs: number;
  challenge: CapChallengePolicy;
  authPath?: string;
}

const DEFAULT_CHALLENGE: CapChallengePolicy = {
  protocols: ['hashwx', 'instrumentation'],
  hashwxDifficulty: 1_000_000,
  hashwxChallengeCount: 4,
  hashwxNoncesPerHash: 65_536,
  instrumentation: { blockAutomatedBrowsers: false },
  behavior: false,
};

const ACCOUNT_POLICY = {
  interaction: 'checkbox',
  challengeTtlMs: 5 * 60_000,
  tokenTtlMs: 5 * 60_000,
  challenge: DEFAULT_CHALLENGE,
} as const;

const INVISIBLE_POLICY = {
  interaction: 'invisible',
  challengeTtlMs: 2 * 60_000,
  tokenTtlMs: 5 * 60_000,
  challenge: {
    ...DEFAULT_CHALLENGE,
    hashwxDifficulty: 500_000,
    instrumentation: {
      blockAutomatedBrowsers: true,
      detectAutomatedInteractions: true,
      blockAutomatedInteractions: true,
    },
    behavior: {
      block: true,
      requireInteraction: false,
      blockAgents: 'all',
      allowVerifiedAgents: false,
    },
  },
} as const satisfies Omit<CapScenePolicy, 'label'>;

export const CAP_SCENES = {
  'sign-in': {
    ...ACCOUNT_POLICY,
    label: '密码登录',
    authPath: '/api/auth/sign-in/email',
  },
  'sign-up': {
    ...ACCOUNT_POLICY,
    label: '密码注册',
    authPath: '/api/auth/sign-up/email',
  },
  'password-reset': {
    ...ACCOUNT_POLICY,
    label: '申请重置密码',
    authPath: '/api/auth/request-password-reset',
  },
  'email-otp': {
    ...ACCOUNT_POLICY,
    label: '发送邮箱验证码',
    authPath: '/api/auth/email-otp/send-verification-otp',
  },
  'baixiao-meet': {
    label: '百晓盛会赛中抽检',
    ...INVISIBLE_POLICY,
  },
  'play-verification': {
    label: '在线玩法验证',
    ...INVISIBLE_POLICY,
  },
} satisfies Record<string, CapScenePolicy> &
  Record<AuthCapAction, CapScenePolicy & { authPath: string }>;

export type CapScene = keyof typeof CAP_SCENES;

export interface CapContext {
  scene: CapScene;
  scope: string;
  accountId?: string;
  matchWeek?: string;
  questionPosition?: number;
}

export const AUTH_CAP_ACTION_BY_PATH = new Map<string, AuthCapAction>(
  AUTH_CAP_ACTIONS.map((action) => [CAP_SCENES[action].authPath, action]),
);

export function authCapContext(action: AuthCapAction): CapContext {
  return { scene: action, scope: `auth:${action}` };
}
