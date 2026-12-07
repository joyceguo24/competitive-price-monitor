import { and, asc, eq, inArray, isNull, notInArray } from 'drizzle-orm'
import { z } from 'zod'
import { type StrategyParams, strategyParamsSchema } from '@/core/pricing/strategy-params'
import type { Executor } from '../connection'
import { DbError } from '../errors'
import { parseJsonColumn, serializeJsonColumn } from '../json-columns'
import { STRATEGY_TYPES, strategyConfigs } from '../schema'

const strategyConfigInputSchema = z.object({
  /** Null means the default for every category. */
  categoryId: z.number().int().positive().nullable(),
  name: z.string().trim().min(1),
  strategyType: z.enum(STRATEGY_TYPES),
  params: strategyParamsSchema,
})

export type StrategyConfigInput = z.input<typeof strategyConfigInputSchema>

export type StrategyConfig = Readonly<{
  id: number
  categoryId: number | null
  name: string
  strategyType: (typeof STRATEGY_TYPES)[number]
  params: Readonly<StrategyParams>
  isActive: boolean
  createdAt: number
}>

type StrategyConfigRow = typeof strategyConfigs.$inferSelect

function toStrategyConfig(row: StrategyConfigRow): StrategyConfig {
  return Object.freeze({
    ...row,
    params: parseJsonColumn(strategyParamsSchema, row.params, 'strategy_configs.params'),
  })
}

export function createStrategyConfigRepository(executor: Executor) {
  return Object.freeze({
    findActive: (): readonly StrategyConfig[] =>
      executor
        .select()
        .from(strategyConfigs)
        .where(eq(strategyConfigs.isActive, true))
        .orderBy(asc(strategyConfigs.id))
        .all()
        .map(toStrategyConfig),

    /** These strategies, retired ones included: a run keeps the versions it was started with. */
    findByIds: (ids: readonly number[]): readonly StrategyConfig[] =>
      ids.length === 0
        ? []
        : executor
            .select()
            .from(strategyConfigs)
            .where(inArray(strategyConfigs.id, [...ids]))
            .orderBy(asc(strategyConfigs.id))
            .all()
            .map(toStrategyConfig),

    /** Retires every active default strategy whose name is not in the given list. Returns how many changed. */
    retireDefaultsExcept: (names: readonly string[]): number =>
      executor
        .update(strategyConfigs)
        .set({ isActive: false })
        .where(
          and(
            isNull(strategyConfigs.categoryId),
            eq(strategyConfigs.isActive, true),
            notInArray(strategyConfigs.name, [...names]),
          ),
        )
        .run().changes,

    /**
     * Strategy rows are immutable. If the active version with this name
     * already holds these settings nothing changes; otherwise that version is
     * retired and a new row is inserted, so past recommendations stay explainable.
     */
    ensureVersion: (
      input: StrategyConfigInput,
      now: number,
    ): Readonly<{ config: StrategyConfig; outcome: 'inserted' | 'unchanged' }> => {
      const parsed = strategyConfigInputSchema.safeParse(input)
      if (!parsed.success) {
        throw new DbError('invalid_input', 'Strategy config input is invalid', { cause: parsed.error })
      }
      const { categoryId, name, strategyType } = parsed.data
      const params = serializeJsonColumn(strategyParamsSchema, parsed.data.params, 'strategy_configs.params')
      const sameScope = and(
        eq(strategyConfigs.name, name),
        categoryId === null ? isNull(strategyConfigs.categoryId) : eq(strategyConfigs.categoryId, categoryId),
        eq(strategyConfigs.isActive, true),
      )
      const current = executor.select().from(strategyConfigs).where(sameScope).all()
      const identical = current.find((row) => row.strategyType === strategyType && row.params === params)
      if (identical !== undefined) return { config: toStrategyConfig(identical), outcome: 'unchanged' }
      executor.update(strategyConfigs).set({ isActive: false }).where(sameScope).run()
      const row = executor
        .insert(strategyConfigs)
        .values({ categoryId, name, strategyType, params, isActive: true, createdAt: now })
        .returning()
        .get()
      return { config: toStrategyConfig(row), outcome: 'inserted' }
    },
  })
}

export type StrategyConfigRepository = ReturnType<typeof createStrategyConfigRepository>
