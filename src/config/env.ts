import { z } from 'zod'

/**
 * The one environment schema, validated at process start by the web app, the
 * worker and the command-line scripts. Secrets are optional here and checked
 * by the stage that needs them, so the dashboard can start without them.
 */

export const LLM_MODELS = ['claude-opus-5-5', 'claude-haiku-5-5'] as const

/** `folder`: real price sheets from the import folder. `simulated`: the made-up development sheet, never real prices. */
export const IMPORT_SOURCES = ['folder', 'simulated'] as const
export type ImportSource = (typeof IMPORT_SOURCES)[number]

/**
 * Whose prices are "ours" in this database (decision 21). `fleetfarm`: Fleet
 * Farm, read from its own site. `lowes`: Lowe's, from hand-entered sheets.
 * One database holds one; the seed refuses to add a second.
 */
export const SELF_RETAILERS = ['fleetfarm', 'lowes'] as const
export type SelfRetailer = (typeof SELF_RETAILERS)[number]

const LOWES_STORE_NUMBER = /^\d{1,6}$/
const HOME_DEPOT_STORE = /^\d{1,6}$/
const ZIP_CODE = /^\d{5}$/
const MAX_LLM_RUN_CAP_USD = 100
const MAX_DETAIL_CALLS_PER_RUN = 250
const MAX_REPLAY_DELAY_MS = 60_000

const blankAsMissing = (value: unknown): unknown => (typeof value === 'string' && value.trim() === '' ? undefined : value)

const optionalSecret = z.preprocess(blankAsMissing, z.string().trim().min(1).optional())

const envSchema = z.object({
  DATABASE_PATH: z.string().trim().min(1).default('data/pricing.db'),
  DATA_DIR: z.string().trim().min(1).default('data'),
  LLM_MODEL: z.enum(LLM_MODELS).default('claude-opus-5-5'),
  LLM_RUN_CAP_USD: z.coerce.number().positive().max(MAX_LLM_RUN_CAP_USD).default(5),
  ANTHROPIC_API_KEY: optionalSecret,
  SERPAPI_KEY: optionalSecret,
  SERPAPI_MONTHLY_CALL_BUDGET: z.coerce.number().int().positive().default(250),
  SERPAPI_MAX_DETAIL_CALLS_PER_RUN: z.coerce.number().int().nonnegative().max(MAX_DETAIL_CALLS_PER_RUN).optional(),
  ACQUIRE_REPLAY_DIR: optionalSecret,
  ACQUIRE_REPLAY_DELAY_MS: z.preprocess((value) => (typeof value === 'string' && value.trim() === '' ? undefined : value), z.coerce.number().int().min(0).max(MAX_REPLAY_DELAY_MS).default(0)),
  /** Digits only, kept as text: a store number can start with a zero. */
  LOWES_STORE_NUMBER: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.string().trim().regex(LOWES_STORE_NUMBER).optional(),
  ),
  LOWES_IMPORT_SOURCE: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.enum(IMPORT_SOURCES).default('folder'),
  ),
  SELF_RETAILER: z.preprocess(blankAsMissing, z.enum(SELF_RETAILERS).default('fleetfarm')),
  /** Pins the Home Depot store in place of the seeded one; the browser tests use it for their saved responses. */
  HOMEDEPOT_STORE_ID: z.preprocess(blankAsMissing, z.string().trim().regex(HOME_DEPOT_STORE).optional()),
  HOMEDEPOT_STORE_ZIP: z.preprocess(blankAsMissing, z.string().trim().regex(ZIP_CODE).optional()),
  SIMULATION_SEED: z.coerce.number().int().nonnegative().default(20261124),
}).refine((values) => (values.HOMEDEPOT_STORE_ID === undefined) === (values.HOMEDEPOT_STORE_ZIP === undefined), {
  message: 'Set both or neither',
  path: ['HOMEDEPOT_STORE_ZIP'],
})

export type AppEnv = Readonly<{
  databasePath: string
  dataDir: string
  llmModel: (typeof LLM_MODELS)[number]
  llmRunCapUsd: number
  anthropicApiKey: string | undefined
  serpApiKey: string | undefined
  serpApiMonthlyCallBudget: number
  /** Overrides the default cap on product calls per run. */
  serpApiMaxDetailCallsPerRun: number | undefined
  /** When set, collection answers from saved responses instead of the network: each retailer's from `<folder>/<retailer slug>/`. */
  acquireReplayDir: string | undefined
  /** How long each saved response takes to arrive, in milliseconds, so a replayed run lasts long enough to watch and to cancel. Live calls are untouched. */
  acquireReplayDelayMs: number
  /** The Lowe's store the hand-entered prices are read from. Applied to the database by the seed. */
  lowesStoreNumber: string | undefined
  lowesImportSource: ImportSource
  /** Whose prices are ours in this database. */
  selfRetailer: SelfRetailer
  /** The Home Depot store to pin, when it is not the seeded one. */
  homeDepotStore: Readonly<{ id: string; zip: string }> | undefined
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
    serpApiMaxDetailCallsPerRun: values.SERPAPI_MAX_DETAIL_CALLS_PER_RUN,
    acquireReplayDir: values.ACQUIRE_REPLAY_DIR,
    acquireReplayDelayMs: values.ACQUIRE_REPLAY_DELAY_MS,
    lowesStoreNumber: values.LOWES_STORE_NUMBER,
    lowesImportSource: values.LOWES_IMPORT_SOURCE,
    selfRetailer: values.SELF_RETAILER,
    homeDepotStore:
      values.HOMEDEPOT_STORE_ID === undefined || values.HOMEDEPOT_STORE_ZIP === undefined
        ? undefined
        : Object.freeze({ id: values.HOMEDEPOT_STORE_ID, zip: values.HOMEDEPOT_STORE_ZIP }),
    simulationSeed: values.SIMULATION_SEED,
  })
}
