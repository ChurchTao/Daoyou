import { isIP } from 'node:net';
import { z } from 'zod';

const positiveInteger = (fallback: string, max = Number.MAX_SAFE_INTEGER) =>
  z
    .string()
    .default(fallback)
    .refine(
      (value) =>
        /^\d+$/.test(value) && Number(value) > 0 && Number(value) <= max,
      'must be a positive integer within the allowed range',
    );

const environmentSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'production', 'test'])
      .default('development'),
    APP_ENV: z.enum(['local', 'staging', 'production']).optional(),
    HOST: z.string().min(1).default('0.0.0.0'),
    PORT: positiveInteger('3000', 65535),
    DATABASE_URL: z
      .url()
      .refine(
        (value) => /^postgres(?:ql)?:/.test(value),
        'must be a PostgreSQL URL',
      ),
    DB_MAX_CONNECTIONS: positiveInteger('20'),
    BETTER_AUTH_SECRET: z.string().min(32),
    BETTER_AUTH_URL: z.url(),
    BETTER_AUTH_ALLOWED_HOSTS: z.string().optional(),
    REDIS_URL: z
      .union([
        z.literal(''),
        z
          .url()
          .refine((value) => /^rediss?:/.test(value), 'must be a Redis URL'),
      ])
      .optional(),
    NATS_SERVERS: z.string().trim().min(1),
    NATS_USER: z.string().trim().min(1),
    NATS_PASSWORD: z.string().min(1),
    CRON_SECRET: z.string().optional(),
    CAP_SECRET: z.string().trim()
      .refine((value) => value.length === 0 || value.length >= 16, 'must be at least 16 characters when configured')
      .optional(),
    CAP_EVENT_IP_HEADER: z.string().trim().regex(/^[A-Za-z0-9-]{1,64}$/).optional(),
    CAP_EVENT_TRUSTED_PROXIES: z.string().refine(
      (value) => value.split(',').every((ip) => isIP(ip.trim()) !== 0),
      'must be a comma-separated list of proxy IP addresses',
    ).optional(),
    PLAY_VERIFICATION: z.enum(['on', 'off']).default('on'),
    /** 后台模型任务（剧本库、材料库生成）：缺省时只在 production 运行，其他环境须显式设为 on。 */
    BACKGROUND_LLM_JOBS: z.enum(['on', 'off']).optional(),
    ARK_AVATAR_API_KEY: z.string().trim().optional(),
    AVATAR_COS_BUCKET: z.string().trim().optional(),
    AVATAR_COS_REGION: z.string().trim().optional(),
    AVATAR_COS_SECRET_ID: z.string().trim().optional(),
    AVATAR_COS_SECRET_KEY: z.string().trim().optional(),
    TRANSFER_SERVER_ID: z.string().trim().regex(/^[A-Za-z0-9._-]{1,160}$/).optional(),
    TRANSFER_SIGNING_PRIVATE_KEY_B64: z.string().optional(),
    TRANSFER_ENCRYPTION_PRIVATE_KEY_B64: z.string().optional(),
    SMTP_PORT: positiveInteger('465', 65535),
  })
  .catchall(z.string().optional())
  .superRefine((env, ctx) => {
    if (Boolean(env.CAP_EVENT_IP_HEADER) !== Boolean(env.CAP_EVENT_TRUSTED_PROXIES)) {
      ctx.addIssue({
        code: 'custom',
        path: ['CAP_EVENT_IP_HEADER'],
        message: 'configure the header and trusted proxy IP addresses together',
      });
    }
    const transferValues = [env.TRANSFER_SERVER_ID, env.TRANSFER_SIGNING_PRIVATE_KEY_B64, env.TRANSFER_ENCRYPTION_PRIVATE_KEY_B64];
    if (transferValues.some(Boolean) && !transferValues.every(Boolean)) {
      ctx.addIssue({ code: 'custom', path: ['TRANSFER_SERVER_ID'], message: 'transfer identity and both private keys must be configured together' });
    }
    if (env.NODE_ENV === 'production' && !env.REDIS_URL) {
      ctx.addIssue({
        code: 'custom',
        path: ['REDIS_URL'],
        message: 'is required in production',
      });
    }
    if (env.NODE_ENV === 'production' && !env.CRON_SECRET?.trim()) {
      ctx.addIssue({
        code: 'custom',
        path: ['CRON_SECRET'],
        message: 'is required in production',
      });
    }
    if (env.NODE_ENV === 'production' && env.APP_ENV === 'local') {
      ctx.addIssue({
        code: 'custom',
        path: ['APP_ENV'],
        message: 'local is forbidden in production',
      });
    }
  });

export type RuntimeEnvironment = z.infer<typeof environmentSchema>;

/**
 * 没有玩家在等、也没有人逐次确认的模型调用是否允许运行。这类任务一旦启动就会清空队列并持续花钱，
 * 所以开发和预发布调试默认关闭；单本生成脚本是逐次确认的，不受此开关限制。
 */
export function isBackgroundLlmEnabled(): boolean {
  const env = getRuntimeEnvironment();
  return env.BACKGROUND_LLM_JOBS
    ? env.BACKGROUND_LLM_JOBS === 'on'
    : env.NODE_ENV === 'production';
}
let environment: RuntimeEnvironment | undefined;

// Also used by framework-independent repositories and maintenance commands.
// One immutable startup snapshot; no implicit dotenv files or secret logging.
export function getRuntimeEnvironment(): RuntimeEnvironment {
  if (environment) return environment;
  const result = environmentSchema.safeParse(process.env);
  if (!result.success) {
    throw new Error(
      `Invalid server configuration: ${result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`,
    );
  }
  environment = Object.freeze(result.data);
  return environment;
}
