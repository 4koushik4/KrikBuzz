import { randomBytes } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import { z } from 'zod'

const here = path.dirname(fileURLToPath(import.meta.url))
const backendRoot = path.resolve(here, '../..')
const projectRoot = path.resolve(backendRoot, '..')

dotenv.config({ path: path.join(projectRoot, '.env'), quiet: true })
dotenv.config({ path: path.join(projectRoot, '.env.development.local'), quiet: true })
dotenv.config({ path: path.join(backendRoot, '.env'), quiet: true })

const boolFromEnv = (fallback: boolean) =>
  z
    .string()
    .optional()
    .transform((value) => (value === undefined ? fallback : !['false', '0', 'off'].includes(value.toLowerCase())))

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  JWT_SECRET: z
    .string()
    .min(16, 'JWT_SECRET must be at least 16 characters long')
    .default(() => randomBytes(32).toString('hex')),
  JWT_EXPIRES_IN: z.string().default('7d'),
  CORS_ORIGINS: z.string().default('http://localhost:3000,http://localhost:5173'),
  REDIS_URL: z.string().optional(),
  ADMIN_EMAIL: z.string().default('admin@krikbuzz.test'),
  ADMIN_PASSWORD: z.string().default('AdminPass123!'),
  DEMO_FAN_EMAIL: z.string().default('fan@krikbuzz.test'),
  DEMO_FAN_PASSWORD: z.string().default('FanPass123!'),
  // Internal Cricbuzz data service (Python FastAPI). The shared key authenticates
  // every request and protects the manual sync trigger; missing key means "not configured".
  CRICBUZZ_SERVICE_URL: z.string().url().default('http://127.0.0.1:8000'),
  CRICBUZZ_SERVICE_API_KEY: z.string().optional(),
  CRICBUZZ_SYNC_ENABLED: boolFromEnv(true),
  CRICBUZZ_SYNC_INTERVAL_MS: z.coerce.number().int().min(2000).default(30_000),
  CRICBUZZ_IDLE_SYNC_INTERVAL_MS: z.coerce.number().int().min(5000).default(900_000),
  CRICBUZZ_TIMEOUT_MS: z.coerce.number().int().min(500).default(15_000),
  // Public Cricbuzz live feed used for live match centre context (fan features on real matches).
  LIVE_MATCH_API_URL: z.string().url().default('https://cricbuzzscrapper.onrender.com'),
  AI_ENABLED: boolFromEnv(true),
  AI_MODEL: z.string().default('google/gemini-2.5-flash-lite'),
  AI_TIMEOUT_MS: z.coerce.number().int().min(500).default(6000),
  SIMULATOR_ENABLED: boolFromEnv(true),
  SIMULATOR_INTERVAL_MS: z.coerce.number().int().min(200).default(3000),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().default(60_000),
  RATE_LIMIT_MAX: z.coerce.number().int().default(6000),
  CHAT_WINDOW_MS: z.coerce.number().int().default(10_000),
  CHAT_MAX_MESSAGES: z.coerce.number().int().default(5),
  SUPABASE_URL: z.string().url().optional(),
  SUPABASE_PUBLISHABLE_KEY: z.string().min(1).optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
})

const parsed = envSchema.safeParse(process.env)
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.issues)
  throw new Error('Invalid environment configuration')
}

export const env = parsed.data

export const corsOrigins = env.CORS_ORIGINS.split(',')
  .map((origin) => origin.trim())
  .filter(Boolean)
