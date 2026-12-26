import { generateText, Output } from 'ai'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createGroq } from '@ai-sdk/groq'
import type { z } from 'zod'
import { env } from '../config/env'
import { logger } from '../utils/logger'

export class AiUnavailableError extends Error {
  constructor(message = 'No AI provider is configured') {
    super(message)
    this.name = 'AiUnavailableError'
  }
}

export type AiProviderName = 'google' | 'groq' | 'gateway'

type ModelArg = Parameters<typeof generateText>[0]['model']

interface ResolvedModel {
  provider: AiProviderName
  model: string
  instance: ModelArg
  cacheKey: string
}

const disabledProviderKeys = new Set<string>()

function isAuthError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return /api key not valid|api_key_invalid|invalid api key|incorrect api key|unauthorized|permission denied/i.test(
    message,
  )
}

function handleProviderError(resolved: ResolvedModel, error: unknown): never {
  if (isAuthError(error)) {
    if (!disabledProviderKeys.has(resolved.cacheKey)) {
      disabledProviderKeys.add(resolved.cacheKey)
      logger.info('ai', `AI provider "${resolved.provider}" rejected credentials; using deterministic fallback`)
    }
    throw new AiUnavailableError(`AI provider "${resolved.provider}" credentials were rejected`)
  }
  throw error
}

/**
 * Provider selection is driven purely by environment credentials:
 *   GEMINI_API_KEY (or GOOGLE_GENERATIVE_AI_API_KEY) -> Google Gemini
 *   GROQ_API_KEY                                     -> Groq
 *   AI_GATEWAY_API_KEY                               -> Vercel AI Gateway
 * When none is present (or a key is rejected) the app runs in deterministic
 * fallback mode: template commentary, rule-based moderation and database-only
 * answers, so every feature keeps working without an LLM.
 */
function resolveModel(): ResolvedModel | null {
  if (!env.AI_ENABLED) return null

  const geminiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY)?.trim()
  if (geminiKey) {
    const modelId = process.env.GEMINI_MODEL || 'gemini-2.5-flash-lite'
    const cacheKey = `google:${geminiKey.slice(-6)}:${modelId}`
    if (!disabledProviderKeys.has(cacheKey)) {
      return {
        provider: 'google',
        model: modelId,
        instance: createGoogleGenerativeAI({ apiKey: geminiKey })(modelId) as unknown as ModelArg,
        cacheKey,
      }
    }
  }

  const groqKey = process.env.GROQ_API_KEY?.trim()
  if (groqKey) {
    // Text-only Groq models answer without reasoning tokens; gpt-oss models can spend a
    // small maxOutputTokens budget on reasoning and return empty commentary.
    const modelId = process.env.GROQ_MODEL || 'qwen/qwen3.8-27b'
    const cacheKey = `groq:${groqKey.slice(-6)}:${modelId}`
    if (!disabledProviderKeys.has(cacheKey)) {
      return {
        provider: 'groq',
        model: modelId,
        instance: createGroq({ apiKey: groqKey })(modelId) as unknown as ModelArg,
        cacheKey,
      }
    }
  }

  const gatewayKey = process.env.AI_GATEWAY_API_KEY?.trim()
  if (gatewayKey) {
    const modelId = env.AI_MODEL
    const cacheKey = `gateway:${gatewayKey.slice(-6)}:${modelId}`
    if (!disabledProviderKeys.has(cacheKey)) {
      // A plain "provider/model" string routes through the Vercel AI Gateway.
      return { provider: 'gateway', model: modelId, instance: modelId as unknown as ModelArg, cacheKey }
    }
  }

  return null
}

export function getAiStatus(): { available: boolean; provider: AiProviderName | 'none'; model: string | null } {
  const resolved = resolveModel()
  return resolved
    ? { available: true, provider: resolved.provider, model: resolved.model }
    : { available: false, provider: 'none', model: null }
}

export function isAiAvailable(): boolean {
  return resolveModel() !== null
}

export interface AiTextOptions {
  system?: string
  prompt: string
  maxOutputTokens?: number
  temperature?: number
}

export async function aiGenerateText(options: AiTextOptions): Promise<string> {
  const resolved = resolveModel()
  if (!resolved) throw new AiUnavailableError()

  try {
    const { text } = await generateText({
      model: resolved.instance,
      system: options.system,
      prompt: options.prompt,
      maxOutputTokens: options.maxOutputTokens ?? 160,
      temperature: options.temperature ?? 0.7,
      timeout: env.AI_TIMEOUT_MS,
    })
    return text.trim()
  } catch (error) {
    handleProviderError(resolved, error)
  }
}

export interface AiObjectOptions<T> extends AiTextOptions {
  schema: z.ZodType<T>
}

export async function aiGenerateObject<T>(options: AiObjectOptions<T>): Promise<T> {
  const resolved = resolveModel()
  if (!resolved) throw new AiUnavailableError()

  try {
    const { output } = await generateText({
      model: resolved.instance,
      system: options.system,
      prompt: options.prompt,
      output: Output.object({ schema: options.schema }),
      maxOutputTokens: options.maxOutputTokens ?? 200,
      temperature: options.temperature ?? 0.1,
      timeout: env.AI_TIMEOUT_MS,
    })
    return output as T
  } catch (error) {
    handleProviderError(resolved, error)
  }
}
