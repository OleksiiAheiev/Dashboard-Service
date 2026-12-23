import { z } from 'zod';

const booleanFromEnv = z.preprocess((value) => {
  if (typeof value === 'string') return value.toLowerCase() === 'true';
  return value;
}, z.boolean());

export const envSchema = z.object({
  NODE_ENV: z.enum(['local', 'dev', 'qa', 'prod', 'test']).default('local'),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  DASHBOARD_ORIGINS: z.string().default('http://localhost:5173,http://127.0.0.1:5173'),
  DASHBOARD_URL: z.string().url().default('http://localhost:5173'),
  DATABASE_URL: z.string().min(1),
  FACTORY_API_URL: z.string().url().default('http://localhost:8000'),
  FACTORY_API_TOKEN: z.string().optional(),
  SESSION_COOKIE_NAME: z.string().default('dashboard_session'),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(168).default(12),
  REMEMBER_SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  COOKIE_SECURE: booleanFromEnv.default(false),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_CALLBACK_URL: z.string().url(),
  TELEGRAM_CLIENT_ID: z.string().optional(),
  TELEGRAM_CLIENT_SECRET: z.string().optional(),
  TELEGRAM_CALLBACK_URL: z.string().url(),
}).superRefine((environment, context) => {
  if (environment.NODE_ENV === 'prod' && !environment.COOKIE_SECURE) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['COOKIE_SECURE'],
      message: 'COOKIE_SECURE must be true in production',
    });
  }
  if (environment.NODE_ENV === 'prod' && !environment.FACTORY_API_TOKEN) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['FACTORY_API_TOKEN'],
      message: 'FACTORY_API_TOKEN must be configured in production',
    });
  }
  if (Boolean(environment.GOOGLE_CLIENT_ID) !== Boolean(environment.GOOGLE_CLIENT_SECRET)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['GOOGLE_CLIENT_SECRET'],
      message: 'Configure both Google OAuth client credentials',
    });
  }
  if (Boolean(environment.TELEGRAM_CLIENT_ID) !== Boolean(environment.TELEGRAM_CLIENT_SECRET)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['TELEGRAM_CLIENT_SECRET'],
      message: 'Configure both Telegram OIDC client credentials',
    });
  }
});

export type AppEnvironment = z.infer<typeof envSchema>;
