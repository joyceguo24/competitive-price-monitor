import { asc } from 'drizzle-orm'
import type { GoldenAnswer } from '@/core/match/golden'
import { goldenFileSchema, type GoldenFile } from '@/core/match/golden-file'
import type { Executor } from '../connection'
import { candidatesFor, isDrawable, ourProducts, sharesIdentifier, theirProducts, type GoldenProduct } from '../golden-set'
import { goldenLabels, goldenSources, retailers } from '../schema'

/** What the golden-set page shows, and the labelled set as a file (design doc 7.6). */

export type GoldenItem = Readonly<{
  productId: number
  title: string
  externalId: string
  /** The model number as the retailer gives it. Two lines of one brand can share a size and a title; this tells them apart. */
  model: string | null
  brand: string | null
  size: string | null
  packCount: number | null
  productLine: string | null
}>

export type GoldenSourceRow = GoldenItem & Readonly<{ isHoldout: boolean; isLabelled: boolean }>
/** `isNew`: not among the candidates when the product was last labelled, so nobody has answered for it yet. */
export type GoldenCandidateRow = GoldenItem & Readonly<{ isSameBrand: boolean; isSameSize: boolean; hasSameIdentifier: boolean; choice: GoldenAnswer; isNew: boolean }>

export type GoldenPage = Readonly<{
  /** Products of ours that could be drawn, for the note shown before a sample exists. */
  drawable: number
  sources: readonly GoldenSourceRow[]
  labelled: number
  hardNegatives: number
  /** Our side holds made-up development products. */
  hasSimulated: boolean
  /** The product being labelled: the one asked for, or else the first not yet labelled. */
  current: (GoldenSourceRow & Readonly<{ candidates: readonly GoldenCandidateRow[] }>) | null
}>

const toItem = ({ product, candidate }: GoldenProduct): GoldenItem => ({
  productId: product.id,
  title: product.title,
  externalId: product.externalId,
  model: product.modelRaw,
  brand: candidate.brand,
  size: candidate.attributes?.size ?? null,
  packCount: candidate.attributes?.packCount ?? null,
  productLine: candidate.attributes?.productLine ?? null,
})

/** Closest first: the same barcode or model number, then the same brand and size, then the same brand, then the same size; by title within each. */
function toCandidateRows(source: GoldenProduct, theirs: readonly GoldenProduct[], answers: ReadonlyMap<number, GoldenAnswer>, isLabelled: boolean): readonly GoldenCandidateRow[] {
  const size = source.candidate.attributes?.size ?? null
  const rank = (row: GoldenCandidateRow): number => (row.hasSameIdentifier ? 0 : row.isSameBrand && row.isSameSize ? 1 : row.isSameBrand ? 2 : 3)
  return candidatesFor(source, theirs)
    .map((candidate) => {
      const item = toItem(candidate)
      return {
        ...item,
        isSameBrand: item.brand !== null && item.brand === source.candidate.brand,
        isSameSize: item.size !== null && item.size === size,
        hasSameIdentifier: sharesIdentifier(source.candidate, candidate.candidate),
        choice: answers.get(item.productId) ?? ('neither' as const),
        isNew: isLabelled && !answers.has(item.productId),
      }
    })
    .sort((left, right) => rank(left) - rank(right) || left.title.localeCompare(right.title) || left.productId - right.productId)
}

const answerOf = (label: typeof goldenLabels.$inferSelect): GoldenAnswer => (label.isHardNegative ? 'hard_negative' : label.label)

type Stored = Readonly<{ sources: readonly (typeof goldenSources.$inferSelect)[]; labels: readonly (typeof goldenLabels.$inferSelect)[] }>

const loadStored = (executor: Executor): Stored => ({
  sources: executor.select().from(goldenSources).orderBy(asc(goldenSources.id)).all(),
  labels: executor.select().from(goldenLabels).orderBy(asc(goldenLabels.id)).all(),
})

export function loadGoldenPage(executor: Executor, sourceProductId?: number): GoldenPage {
  const { sources, labels } = loadStored(executor)
  const ours = ourProducts(executor)
  const byId = new Map(ours.map((item) => [item.product.id, item]))
  const rows = sources.flatMap((drawn) => {
    const item = byId.get(drawn.productId)
    return item === undefined ? [] : [{ item, row: { ...toItem(item), isHoldout: drawn.isHoldout, isLabelled: drawn.labelledAt !== null } }]
  })
  const open = rows.find(({ row }) => row.productId === sourceProductId) ?? rows.find(({ row }) => !row.isLabelled) ?? null
  const answers = new Map(labels.filter((label) => label.sourceProductId === open?.row.productId).map((label) => [label.targetProductId, answerOf(label)]))
  return {
    drawable: ours.filter(isDrawable).length,
    sources: rows.map(({ row }) => row),
    labelled: rows.filter(({ row }) => row.isLabelled).length,
    hardNegatives: labels.filter((label) => label.isHardNegative).length,
    hasSimulated: rows.some(({ item }) => item.product.isSimulated),
    current: open === null ? null : { ...open.row, candidates: toCandidateRows(open.item, theirProducts(executor), answers, open.row.isLabelled) },
  }
}

/**
 * The labelled part of the golden set as a file: products as the rules read
 * them now, and each pair a person answered for. Only stored answers go in:
 * a product that turned up after a product of ours was labelled is no part of
 * the set until someone has looked at it.
 */
export function buildGoldenFile(executor: Executor): GoldenFile {
  const { sources, labels } = loadStored(executor)
  const all = new Map([...ourProducts(executor), ...theirProducts(executor)].map((item) => [item.product.id, item]))
  const slugs = new Map(executor.select({ id: retailers.id, slug: retailers.slug }).from(retailers).all().map((retailer) => [retailer.id, retailer.slug]))
  const labelled = sources.flatMap((drawn) => {
    const source = all.get(drawn.productId)
    const answered = labels.filter((label) => label.sourceProductId === drawn.productId && all.has(label.targetProductId)).sort((left, right) => left.targetProductId - right.targetProductId)
    return drawn.labelledAt === null || source === undefined ? [] : [{ drawn, source, answered }]
  })
  const usedIds = [...new Set(labelled.flatMap(({ source, answered }) => [source.product.id, ...answered.map((label) => label.targetProductId)]))].sort((left, right) => left - right)
  return goldenFileSchema.parse({
    schema_version: 1,
    simulated: labelled.some(({ source }) => source.product.isSimulated),
    products: usedIds.flatMap((productId) => {
      const item = all.get(productId)
      if (item === undefined) return []
      // The file's own fields, named: it holds batteries alone and keeps its shape whatever a match candidate gains (a profile, 4 December 2026).
      const { id, brand, model, upc, isActive, isThirdParty, inScope, isComplete, attributes } = item.candidate
      const key = `${slugs.get(item.product.retailerId) ?? 'unknown'}:${item.product.externalId}`
      return [{ id, key, title: item.product.title, brand, model, upc, isActive, isThirdParty, inScope, isComplete, attributes }]
    }),
    sources: labelled.map(({ drawn, source, answered }) => ({
      product_id: source.product.id,
      is_holdout: drawn.isHoldout,
      candidates: answered.map((label) => ({ product_id: label.targetProductId, label: label.label, is_hard_negative: label.isHardNegative })),
    })),
  })
}
