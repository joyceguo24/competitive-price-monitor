import { and, eq } from 'drizzle-orm'
import type { Executor } from '../connection'
import { snapshots } from '../schema'

export type Snapshot = Readonly<typeof snapshots.$inferSelect>
export type SnapshotInput = Readonly<Omit<typeof snapshots.$inferInsert, 'id'>>

/** The index of archived raw responses. Rows are never changed. */
export function createSnapshotRepository(executor: Executor) {
  const findByHashAndUrl = (contentHash: string, url: string): Snapshot | null =>
    executor
      .select()
      .from(snapshots)
      .where(and(eq(snapshots.contentHash, contentHash), eq(snapshots.url, url)))
      .get() ?? null

  return Object.freeze({
    findById: (id: number): Snapshot | null => executor.select().from(snapshots).where(eq(snapshots.id, id)).get() ?? null,

    findByHashAndUrl,

    /** The same response to the same request is stored once: the first capture is returned. */
    insertOrGet: (input: SnapshotInput): Snapshot =>
      findByHashAndUrl(input.contentHash, input.url) ?? executor.insert(snapshots).values(input).returning().get(),
  })
}

export type SnapshotRepository = ReturnType<typeof createSnapshotRepository>
