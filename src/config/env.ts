import { z } from 'zod'

/**
 * The one environment schema, validated at process start by the web app, the
 * worker and the command-line scripts. Secrets are optional here and checked
 * by the stage that needs them, so the dashboard can start without them.
 */

export const LLM_MODELS = ['claude-opus-5-5', 'claude-haiku-5-5'] as const

const MAX_LLM_RUN_CAP_USD = 100

const optionalSecret = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().trim().min(1).optional(),
)

const envSchema = z.object({
  DATABASE_PATH: z.string().trim().min(1).default('data/pricing.db'),
  DATA_DIR: z.string().trim().min(1).default('data'),
  LLM_MODEL: z.enum(LLM_MODELS).default('claude-opus-5-5'),
  LLM_RUN_CAP_USD: z.coerce.number().positive().max(MAX_LLM_RUN_CAP_USD).default(5),
  ANTHROPIC_API_KEY: optionalSecret,
  SERPAPI_KEY: optionalSecret,
  SERPAPI_MONTHLY_CALL_BUDGET: z.coerce.number().int().positive().default(250),
  SIMULATION_SEED: z.coerce.number().int().nonnegative().default(20261124),
})

export type AppEnv = Readonly<{
  databasePath: string
  dataDir: string
  llmModel: (typeof LLM_MODELS)[number]
  llmRunCapUsd: number
  anthropicApiKey: string | undefined
  serpApiKey: string | undefined
  serpApiMonthlyCallBudget: number
  simulationSeed: number
}>

export class EnvError extends Error {
  readonly variables: readonly string[]

  constructor(variables: readonly string[]) {
    // Names only: a mistyped secret must never be echoed into a log.
    super(`Invalid environment configuration. Check: ${variables.join(', ')}`)
    this.name = 'EnvError'
    this.variables = variables
  }
}

export function loadEnv(source: Readonly<Record<string, string | undefined>> = process.env): AppEnv {
  const parsed = envSchema.safeParse(source)
  if (!parsed.success) {
    const variables = [...new Set(parsed.error.issues.map((issue) => String(issue.path[0])))]
    throw new EnvError(variables)
  }
  const values = parsed.data
  return Object.freeze({
    databasePath: values.DATABASE_PATH,
    dataDir: values.DATA_DIR,
    llmModel: values.LLM_MODEL,
    llmRunCapUsd: values.LLM_RUN_CAP_USD,
    anthropicApiKey: values.ANTHROPIC_API_KEY,
    serpApiKey: values.SERPAPI_KEY,
    serpApiMonthlyCallBudget: values.SERPAPI_MONTHLY_CALL_BUDGET,
    simulationSeed: values.SIMULATION_SEED,
  })
}
