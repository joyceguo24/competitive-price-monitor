import { and, asc, eq, isNull, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import { drawSample, GOLDEN_ANSWERS } from '@/core/match/golden'
import { isMatchable } from '@/core/match/rules'
import type { MatchCandidate } from '@/core/match/types'
import { type Db, type Executor, writeTransaction } from './connection'
import { DbError } from './errors'
import { toMatchCandidate } from './match-candidate'
import type { Product } from './repositories/products'
import { categories, goldenLabels, goldenSources, products, retailers } from './schema'

/**
 * The golden set (design doc 7.6): which of our products a person labels, the
 * candidates each is shown, and the labels. The candidates are chosen by
 * brand and size alone, never by what the matching rules proposed, so the
 * labels can be used to check the rules.
 */

export type GoldenProduct = Readonly<{ product: Product; candidate: MatchCandidate }>

/**
 * The products of one side, batteries only: the golden set is drawn over the
 * battery sizes and labelled by brand and size, which say nothing about the
 * categories added since (4 December 2026). A product with no category yet
 * (a price sheet's) is a battery: sheets hold nothing else.
 */
const productsOf = (executor: Executor, role: 'self' | 'competitor'): readonly GoldenProduct[] =>
  executor
    .select({ product: products })
    .from(products)
    .innerJoin(retailers, eq(retailers.id, products.retailerId))
    .leftJoin(categories, eq(categories.id, products.categoryId))
    .where(and(eq(retailers.role, role), or(isNull(products.categoryId), eq(categories.matchingProfile, 'batteries'))))
    .orderBy(asc(products.id))
    .all()
    .map(({ product }) => ({ product, candidate: toMatchCandidate(product) }))

export const ourProducts = (executor: Executor): readonly GoldenProduct[] => productsOf(executor, 'self')
export const theirProducts = (executor: Executor): readonly GoldenProduct[] => productsOf(executor, 'competitor')

/** A product of ours that can be drawn: on sale, in scope, with every attribute the rules need. */
export const isDrawable = ({ candidate }: GoldenProduct): boolean => isMatchable(candidate) && candidate.inScope && candidate.isComplete && candidate.attributes !== null

/** The competitor's product carries our product's barcode or model number. A fact about the two products, not a result of the matching rules. */
export const sharesIdentifier = (source: MatchCandidate, candidate: MatchCandidate): boolean =>
  (source.upc !== null && candidate.upc === source.upc) || (source.model !== null && candidate.model === source.model)

/**
 * Every competitor product a labeller is shown for one of ours: the same
 * brand, the same battery size, or the same barcode or model number.
 * Deliberately wider than what the rules would pair, so a match the rules
 * miss can still be labelled, and a pair the rules make by identifier is
 * always one a person has judged.
 */
export function candidatesFor(source: GoldenProduct, theirs: readonly GoldenProduct[]): readonly GoldenProduct[] {
  const size = source.candidate.attributes?.size ?? null
  const { brand } = source.candidate
  return theirs.filter(
    ({ candidate }) => (brand !== null && candidate.brand === brand) || (size !== null && candidate.attributes?.size === size) || sharesIdentifier(source.candidate, candidate),
  )
}

export type DrawResult = Readonly<{ drawn: number; total: number }>

/** Draws the sample once. With a sample already drawn nothing changes: labels belong to the products they were made for. */
export function drawGoldenSample(db: Db, options: Readonly<{ count: number; seed: number }>, now: number): DrawResult {
  return writeTransaction(db, (tx) => {
    const existing = tx.select({ count: sql<number>`count(*)` }).from(goldenSources).get()?.count ?? 0
    if (existing > 0) return { drawn: 0, total: existing }
    const drawable = ourProducts(tx).filter(isDrawable)
    const sample = drawSample(
      drawable.map(({ candidate }) => ({ id: candidate.id, size: candidate.attributes?.size ?? 'unknown' })),
      options.count,
      options.seed,
    )
    if (sample.length === 0) throw new DbError('invalid_input', 'There is no product of ours to draw yet. Import a price sheet and run the pipeline first')
    tx.insert(goldenSources)
      .values(sample.map((drawn) => ({ productId: drawn.id, isHoldout: drawn.isHoldout, labelledAt: null, createdAt: now })))
      .run()
    return { drawn: sample.length, total: sample.length }
  })
}

const MAX_LABELS = 2_000
const id = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER)

export const goldenLabelsSchema = z.object({
  sourceProductId: id,
  /** One answer for every candidate the page showed, "neither" included. */
  labels: z.array(z.object({ targetProductId: id, choice: z.enum(GOLDEN_ANSWERS) })).max(MAX_LABELS),
})
export type GoldenLabelsInput = z.infer<typeof goldenLabelsSchema>

const CANDIDATES_CHANGED = 'The products to compare with changed after the page was loaded. Look at the list again before saving'

/**
 * Stores a person's answers for one product of ours, replacing any earlier
 * ones, and marks it labelled. The answers must cover exactly the candidates
 * there are now: a product that appeared since the page was loaded would
 * otherwise be recorded as "neither" without anyone having looked at it.
 */
export function saveGoldenLabels(db: Db, input: GoldenLabelsInput, now: number): void {
  writeTransaction(db, (tx) => {
    const drawn = tx.select().from(goldenSources).where(eq(goldenSources.productId, input.sourceProductId)).get()
    const source = ourProducts(tx).find(({ product }) => product.id === input.sourceProductId)
    if (drawn === undefined || source === undefined) throw new DbError('not_found', 'That product is not part of the golden set')
    const shown = new Set(candidatesFor(source, theirProducts(tx)).map(({ product }) => product.id))
    const targets = input.labels.map((label) => label.targetProductId)
    if (new Set(targets).size !== targets.length) throw new DbError('invalid_input', 'A product is answered for twice. Reload the page and try again')
    if (targets.length !== shown.size || targets.some((target) => !shown.has(target))) throw new DbError('out_of_date', CANDIDATES_CHANGED)
    tx.delete(goldenLabels).where(eq(goldenLabels.sourceProductId, input.sourceProductId)).run()
    if (input.labels.length > 0) {
      tx.insert(goldenLabels)
        .values(
          input.labels.map(({ targetProductId, choice }) => ({
            sourceProductId: input.sourceProductId,
            targetProductId,
            label: choice === 'hard_negative' ? ('neither' as const) : choice,
            isHardNegative: choice === 'hard_negative',
            createdAt: now,
            updatedAt: now,
          })),
        )
        .run()
    }
    tx.update(goldenSources).set({ labelledAt: now }).where(eq(goldenSources.productId, input.sourceProductId)).run()
  })
}
