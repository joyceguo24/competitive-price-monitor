import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadMatchList } from '@/db/queries/match-list'
import { createCategoryRepository } from '@/db/repositories/categories'
import type { Match } from '@/db/repositories/matches'
import type { Product } from '@/db/repositories/products'
import { priceObservations, snapshots } from '@/db/schema'
import { createMatchBench, type MatchBench } from './match-helpers'
import { createStageHarness, type StageHarness } from './stage-helpers'

const MAX_8 = 'Energizer MAX Alkaline AA Batteries (8-Pack)'
const MAX_24 = 'MAX AA Batteries (24-Pack), Double A Alkaline Batteries'
const LIMIT = 50

describe('match list', () => {
  let harness: StageHarness
  let bench: MatchBench
  let ours: Product
  let samePack: Product
  let otherPack: Product
  let otherBrand: Product
  let coinOurs: Product
  let coinTheirs: Product

  beforeEach(async () => {
    harness = createStageHarness()
    bench = createMatchBench(harness)
    ours = bench.ours({ title: MAX_8, model: 'E91BP8' })
    samePack = bench.theirs({ title: 'MAX AA Batteries (8-Pack), Double A Alkaline Batteries', model: 'E91BP8' })
    otherPack = bench.theirs({ title: MAX_24 })
    otherBrand = bench.theirs({ title: 'Coppertop AA Alkaline Batteries (8-Pack)', brand: 'Duracell' })
    coinOurs = bench.ours({ title: 'Duracell CR2032 Lithium Coin Batteries (4-Pack)', brand: 'Duracell' })
    coinTheirs = bench.theirs({ title: 'CR2032 3-Volt Lithium Coin Battery with Child Safety Features (4-Pack)', brand: 'Duracell' })
    await bench.match()
  })
  afterEach(() => harness.destroy())

  const load = (filters: Parameters<typeof loadMatchList>[1], limit = LIMIT) => loadMatchList(harness.database.db, filters, limit)
  const decide = (match: Match, decision: 'approve' | 'reject') => bench.review(match, decision, { note: 'Looked at both' })
  const recordPrice = (product: Product, priceCents: number | null, priceStatus: 'ok' | 'hidden' = 'ok') => {
    const { db } = harness.database
    const snapshot = db.insert(snapshots).values({ retailerId: product.retailerId, kind: 'listing', url: `test:${product.id}`, path: `x/${product.id}`, contentHash: `h-${product.id}`, byteSize: 1, capturedAt: harness.now(), captureMode: 'api' }).returning({ id: snapshots.id }).get()
    db.insert(priceObservations).values({ productId: product.id, snapshotId: snapshot.id, extractorVersion: 1, observedAt: harness.now(), pageKind: 'listing', priceStatus, priceCents, availability: 'in_stock' }).run()
  }

  it('counts each view and lists the pairs of the one asked for, both sides with their current attributes', () => {
    const queue = load({ view: 'queue' })
    expect(queue.counts).toEqual({ queue: 1, audit: 2, all: 4 })
    expect(queue.matching).toBe(1)
    expect(queue.hasSimulated).toBe(false)
    expect(queue.rows).toMatchObject([
      {
        matchType: 'undetermined', status: 'needs_review', rule: 'R5', reviewReason: 'llm_unavailable', needsRecheck: false, verdict: null, changes: [],
        source: { productId: coinOurs.id, title: coinOurs.title, retailerName: "Lowe's", isSimulated: false, isDelisted: false, priceCents: null, values: { brand: 'duracell', size: 'CR2032', pack_count: 4, product_line: null } },
        target: { productId: coinTheirs.id, retailerName: 'The Home Depot', values: { size: 'CR2032' } },
      },
    ])
    const audit = load({ view: 'audit' })
    // The surest pairing of a product comes first.
    expect(audit.rows.map((row) => [row.target.productId, row.matchType, row.rule, row.confidence])).toEqual([
      [samePack.id, 'exact', 'R2', 0.97],
      [otherPack.id, 'equivalent', 'R4', 0.9],
    ])
    expect(load({ view: 'all' }).rows.map((row) => row.target.productId)).toEqual([samePack.id, otherPack.id, otherBrand.id, coinTheirs.id])
  })

  it('takes a decided pair off both review lists, and keeps it under all matches with its note', () => {
    harness.advance()
    decide(bench.pair(ours, samePack) as Match, 'approve')
    decide(bench.pair(coinOurs, coinTheirs) as Match, 'reject')
    expect(load({ view: 'queue' })).toMatchObject({ counts: { queue: 0, audit: 1, all: 4 }, rows: [] })
    expect(load({ view: 'audit' }).rows.map((row) => row.target.productId)).toEqual([otherPack.id])
    expect(load({ view: 'all', matchId: bench.pair(ours, samePack)?.id }).rows).toMatchObject([{ status: 'approved', reviewNote: 'Looked at both', reviewedAt: harness.now() }])
  })

  it('puts a decision to look at again first in the queue, with what changed since', async () => {
    harness.advance()
    decide(bench.pair(ours, otherPack) as Match, 'approve')
    bench.retitle(otherPack, 'MAX AA Batteries (16-Pack), Double A Alkaline Batteries')
    harness.advance()
    await bench.match()

    const queue = load({ view: 'queue' })

    expect(queue.counts.queue).toBe(2)
    expect(queue.rows[0]).toMatchObject({ status: 'approved', needsRecheck: true, target: { productId: otherPack.id, values: { pack_count: 16 } }, changes: [{ side: 'target', field: 'pack_count', was: 24, now: 16 }] })
    expect(queue.rows[1]).toMatchObject({ status: 'needs_review', changes: [] })
  })

  it('narrows to one pair or to one product, and stops at the page limit while still counting everything', () => {
    const match = bench.pair(ours, otherBrand) as Match
    expect(load({ view: 'all', matchId: match.id })).toMatchObject({ matching: 1, counts: { all: 4 }, rows: [{ id: match.id, matchType: 'comparable' }] })
    expect(load({ view: 'queue', matchId: match.id })).toMatchObject({ matching: 0, rows: [] })
    expect(load({ view: 'all', productId: otherPack.id }).rows.map((row) => row.source.productId)).toEqual([ours.id])
    expect(load({ view: 'all', productId: ours.id }).matching).toBe(3)
    expect(load({ view: 'all', productId: 999_999 })).toMatchObject({ matching: 0, rows: [] })
    expect(load({ view: 'all' }, 2)).toMatchObject({ matching: 4, rows: [{}, {}] })
  })

  it('can leave out pairs that no longer stand, for showing what a product is paired with now', async () => {
    // The other pack is now sold by a third party: its pair is superseded by the next run.
    bench.setProduct(otherPack, { sellerType: 'third_party' })
    harness.advance()
    await bench.match()
    expect(bench.pair(ours, otherPack)).toMatchObject({ status: 'superseded' })
    expect(load({ view: 'all', productId: ours.id }).matching).toBe(3)
    expect(load({ view: 'all', productId: ours.id, inForceOnly: true }).rows.map((row) => row.target.productId).sort()).toEqual([samePack.id, otherBrand.id].sort())
    expect(load({ view: 'all', productId: otherPack.id, inForceOnly: true })).toMatchObject({ matching: 0, rows: [] })
  })

  it('shows the newest price of each side when one is shown, and says when a made-up product is involved', () => {
    recordPrice(ours, 1_098)
    recordPrice(otherPack, null, 'hidden')
    harness.database.sqlite.prepare('update products set is_simulated = 1 where id = ?').run(ours.id)
    harness.database.sqlite.prepare("update products set status = 'delisted' where id = ?").run(otherPack.id)
    const list = load({ view: 'all', productId: otherPack.id })
    expect(list.hasSimulated).toBe(true)
    expect(list.rows).toMatchObject([{ source: { priceCents: 1_098, isSimulated: true }, target: { priceCents: null, isDelisted: true } }])
  })

  it('keeps to the pairs of one root category, by our product in them, in its counts as in its list', () => {
    const { sqlite } = harness.database
    const categories = createCategoryRepository(harness.database.db)
    const bags = categories.upsertBySlug({ slug: 'trash-bags', name: 'Trash bags', parentSlug: null, matchingProfile: 'trash_bags', priority: 2, isActive: true }, harness.now()).category
    // Our coin cell is filed under the other root, as a run of it would; their product stays where it is.
    sqlite.prepare('update products set category_id = ?, is_simulated = 1 where id = ?').run(bags.id, coinOurs.id)
    const batteries = bench.categoryId

    expect(load({ view: 'queue', categoryId: batteries })).toMatchObject({ counts: { queue: 0, audit: 2, all: 3 }, matching: 0, rows: [], hasSimulated: false })
    const theirs = load({ view: 'queue', categoryId: bags.id })
    expect(theirs).toMatchObject({ counts: { queue: 1, audit: 0, all: 1 }, matching: 1, hasSimulated: true })
    expect(theirs.rows.map((row) => row.source.productId)).toEqual([coinOurs.id])
    expect(load({ view: 'all', categoryId: batteries }).rows.map((row) => row.source.productId)).toEqual([ours.id, ours.id, ours.id])

    // An address naming one pair or one product shows it whatever the category; the counts stay the category's.
    const [coinPair] = theirs.rows
    expect(load({ view: 'all', matchId: coinPair.id, categoryId: batteries })).toMatchObject({ matching: 1, counts: { all: 3 }, rows: [{ id: coinPair.id }] })
    expect(load({ view: 'all', productId: coinTheirs.id, categoryId: batteries }).rows.map((row) => row.id)).toEqual([coinPair.id])

    // A category switched off below the root takes its products' pairs out of the root's.
    const aa = categories.upsertBySlug({ slug: 'batteries-aa-test', name: 'AA', parentSlug: 'batteries', matchingProfile: 'batteries', priority: 1, isActive: false }, harness.now()).category
    sqlite.prepare('update products set category_id = ? where id = ?').run(aa.id, ours.id)
    expect(load({ view: 'all', categoryId: batteries }).counts.all).toBe(0)
    categories.setActive(aa.id, true, harness.now())
    expect(load({ view: 'all', categoryId: batteries }).counts.all).toBe(3)
  })

  it('still lists a pair whose stored evidence cannot be read', () => {
    const match = bench.pair(ours, samePack) as Match
    harness.database.sqlite.prepare("update matches set evidence = 'not json' where id = ?").run(match.id)
    expect(load({ view: 'all', matchId: match.id }).rows).toMatchObject([{ id: match.id, rule: null, verdict: null, changes: [], source: { values: { size: 'AA' } } }])
  })
})
