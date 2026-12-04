import { asc, eq } from 'drizzle-orm'
import { z } from 'zod'
import type { Executor } from '../connection'
import { DbError } from '../errors'
import { allowedHostsSchema, type Pacing, pacingSchema, parseJsonColumn, serializeJsonColumn } from '../json-columns'
import { ACQUIRE_MODES, RETAILER_ROLES, retailers } from '../schema'

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const JSON_VERSION = 1

const retailerInputSchema = z.object({
  slug: z.string().regex(SLUG_PATTERN),
  name: z.string().trim().min(1),
  baseUrl: z.url(),
  role: z.enum(RETAILER_ROLES),
  allowedHosts: z.array(z.string().trim().min(1)),
  storeId: z.string().trim().min(1).nullable(),
  storeZip: z.string().trim().min(1).nullable(),
  acquireMode: z.enum(ACQUIRE_MODES),
  pacing: pacingSchema.omit({ schema_version: true }).nullable(),
  isActive: z.boolean(),
})

export type RetailerInput = z.input<typeof retailerInputSchema>

export type Retailer = Readonly<
  Omit<z.output<typeof retailerInputSchema>, 'allowedHosts' | 'pacing'> & {
    id: number
    allowedHosts: readonly string[]
    pacing: Readonly<Pacing> | null
    blockedUntil: number | null
    createdAt: number
    updatedAt: number
  }
>

type RetailerRow = typeof retailers.$inferSelect

function toRetailer(row: RetailerRow): Retailer {
  return Object.freeze({
    id: row.id,
    slug: row.slug,
    name: row.name,
    baseUrl: row.baseUrl,
    role: row.role,
    allowedHosts: parseJsonColumn(allowedHostsSchema, row.allowedHosts, 'retailers.allowed_hosts').hosts,
    storeId: row.storeId,
    storeZip: row.storeZip,
    acquireMode: row.acquireMode,
    pacing: row.pacing === null ? null : parseJsonColumn(pacingSchema, row.pacing, 'retailers.pacing'),
    blockedUntil: row.blockedUntil,
    isActive: row.isActive,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  })
}

function toColumns(input: z.output<typeof retailerInputSchema>) {
  return {
    slug: input.slug,
    name: input.name,
    baseUrl: input.baseUrl,
    role: input.role,
    allowedHosts: serializeJsonColumn(
      allowedHostsSchema,
      { schema_version: JSON_VERSION, hosts: input.allowedHosts },
      'retailers.allowed_hosts',
    ),
    storeId: input.storeId,
    storeZip: input.storeZip,
    acquireMode: input.acquireMode,
    pacing:
      input.pacing === null
        ? null
        : serializeJsonColumn(pacingSchema, { schema_version: JSON_VERSION, ...input.pacing }, 'retailers.pacing'),
    isActive: input.isActive,
  }
}

export type UpsertOutcome = 'inserted' | 'updated' | 'unchanged'

export function createRetailerRepository(executor: Executor) {
  const findBySlug = (slug: string): Retailer | null => {
    const row = executor.select().from(retailers).where(eq(retailers.slug, slug)).get()
    return row === undefined ? null : toRetailer(row)
  }

  return Object.freeze({
    findAll: (): readonly Retailer[] => executor.select().from(retailers).orderBy(asc(retailers.slug)).all().map(toRetailer),

    findById: (id: number): Retailer | null => {
      const row = executor.select().from(retailers).where(eq(retailers.id, id)).get()
      return row === undefined ? null : toRetailer(row)
    },

    findBySlug,

    /** Inserts or updates by slug. A row that already holds these values is left untouched. */
    upsertBySlug: (input: RetailerInput, now: number): Readonly<{ retailer: Retailer; outcome: UpsertOutcome }> => {
      const parsed = retailerInputSchema.safeParse(input)
      if (!parsed.success) {
        throw new DbError('invalid_input', 'Retailer input is invalid', { cause: parsed.error })
      }
      const columns = toColumns(parsed.data)
      const existing = executor.select().from(retailers).where(eq(retailers.slug, columns.slug)).get()
      if (existing === undefined) {
        const row = executor
          .insert(retailers)
          .values({ ...columns, createdAt: now, updatedAt: now })
          .returning()
          .get()
        return { retailer: toRetailer(row), outcome: 'inserted' }
      }
      const isUnchanged = Object.entries(columns).every(
        ([key, value]) => existing[key as keyof typeof columns] === value,
      )
      if (isUnchanged) return { retailer: toRetailer(existing), outcome: 'unchanged' }
      const row = executor
        .update(retailers)
        .set({ ...columns, updatedAt: now })
        .where(eq(retailers.id, existing.id))
        .returning()
        .get()
      return { retailer: toRetailer(row), outcome: 'updated' }
    },

    /** Switches a retailer off: no new run collects from it. Its rows stay. */
    deactivate: (id: number, now: number): void => {
      executor.update(retailers).set({ isActive: false, updatedAt: now }).where(eq(retailers.id, id)).run()
    },

    /** No collect job for the retailer is taken up before this moment: it refused us, and is left alone for a while. */
    blockUntil: (id: number, until: number, now: number): void => {
      executor.update(retailers).set({ blockedUntil: until, updatedAt: now }).where(eq(retailers.id, id)).run()
    },
  })
}

export type RetailerRepository = ReturnType<typeof createRetailerRepository>
