import { z } from 'zod'
import { DbError } from './errors'

/**
 * JSON columns are stored as text, carry a `schema_version`, and pass through
 * a zod schema on every read and write (design doc 4.1).
 */

export const allowedHostsSchema = z.object({
  schema_version: z.literal(1),
  hosts: z.array(z.string().trim().min(1)),
})
export type AllowedHosts = z.infer<typeof allowedHostsSchema>

export const pacingSchema = z.object({
  schema_version: z.literal(1),
  min_delay_ms: z.number().int().nonnegative(),
  max_pages_per_query: z.number().int().positive(),
})
export type Pacing = z.infer<typeof pacingSchema>

export function parseJsonColumn<T>(schema: z.ZodType<T>, text: string, column: string): T {
  try {
    return schema.parse(JSON.parse(text))
  } catch (error) {
    throw new DbError('invalid_json_column', `Stored JSON in ${column} does not match its schema`, { cause: error })
  }
}

export function serializeJsonColumn<T>(schema: z.ZodType<T>, value: unknown, column: string): string {
  const parsed = schema.safeParse(value)
  if (!parsed.success) {
    throw new DbError('invalid_json_column', `Value for ${column} does not match its schema`, { cause: parsed.error })
  }
  return JSON.stringify(parsed.data)
}
