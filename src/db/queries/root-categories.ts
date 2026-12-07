import { and, asc, eq, isNull } from 'drizzle-orm'
import { profileIdOf } from '@/core/profiles/registry'
import type { ProfileId } from '@/core/profiles/types'
import type { Executor } from '../connection'
import { categories } from '../schema'

/** A top-level category: a run collects, matches and compares one, with its profile. */
export type RootCategory = Readonly<{ id: number; slug: string; name: string; profile: ProfileId }>

/**
 * The root categories switched on, by priority then id: what the pages that
 * show one category at a time offer, the first being the default. One that is
 * switched off is not offered, as it can start no run.
 */
export function listRootCategories(executor: Executor): readonly RootCategory[] {
  return executor
    .select({ id: categories.id, slug: categories.slug, name: categories.name, matchingProfile: categories.matchingProfile })
    .from(categories)
    .where(and(isNull(categories.parentId), eq(categories.isActive, true)))
    .orderBy(asc(categories.priority), asc(categories.id))
    .all()
    .map((row) => ({ id: row.id, slug: row.slug, name: row.name, profile: profileIdOf(row.matchingProfile) }))
}
