import { z } from 'zod'

/**
 * The settings stored in `strategy_configs.params`. Money is integer cents and
 * every ratio is integer basis points.
 */

export const STRATEGY_PARAMS_VERSION = 1
export const ELIGIBLE_MATCH_TYPES = ['exact', 'equivalent', 'comparable'] as const

const BPS_MAX = 10_000
const bps = z.number().int().min(0).max(BPS_MAX)
const toleranceSchema = z.object({ min_cents: z.number().int().min(0), bps })

export const strategyParamsSchema = z
  .object({
    schema_version: z.literal(STRATEGY_PARAMS_VERSION),
    /** Undercut for beat_pct, in basis points of the competitor price. */
    beat_bps: bps,
    /** Undercut for beat_abs, in cents. */
    beat_cents: z.number().int().min(0),
    /** Lowest allowed gross margin on price. */
    floor_margin_bps: z.number().int().min(0).max(BPS_MAX - 1),
    /** Largest allowed move either way in one run. */
    max_change_bps: z.number().int().min(1).max(BPS_MAX),
    /** Allowed cent endings, for example 97 and 99. Empty turns the rule off. */
    allowed_endings: z.array(z.number().int().min(0).max(99)),
    ending_tolerance: toleranceSchema,
    dead_band: toleranceSchema,
    eligible_match_types: z.array(z.enum(ELIGIBLE_MATCH_TYPES)).min(1),
    min_confidence: z.number().min(0).max(1),
    /** Competitor pack size divided by ours. */
    pack_ratio_bps: z.object({ min: z.number().int().positive(), max: z.number().int().positive() }),
    allow_increase: z.boolean(),
    /**
     * Hold our price when the competitor's price is out of line with one nearby
     * pack size and its stock is not shown. Either doubt alone only marks the
     * recommendation. A version stored before this setting existed did not
     * hold, so it reads as off. It is stored without the key all the same, so
     * seeding the setting as off writes a new version over it that means the
     * same: one row more, and no recommendation differs.
     */
    hold_price_in_doubt: z.boolean().default(false),
  })
  .refine((params) => params.pack_ratio_bps.min <= params.pack_ratio_bps.max, {
    message: 'pack_ratio_bps.min must not exceed pack_ratio_bps.max',
    path: ['pack_ratio_bps'],
  })
  .refine((params) => new Set(params.allowed_endings).size === params.allowed_endings.length, {
    message: 'allowed_endings must not repeat',
    path: ['allowed_endings'],
  })
  // A change smaller than the dead-band is not made, so a limit at or below it would hold every price for ever.
  .refine((params) => params.max_change_bps > params.dead_band.bps, {
    message: 'max_change_bps must exceed dead_band.bps, or no price could ever move',
    path: ['max_change_bps'],
  })

export type StrategyParams = z.infer<typeof strategyParamsSchema>
