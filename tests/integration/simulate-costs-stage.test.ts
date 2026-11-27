import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULTS } from '@/config/defaults'
import { COST_FILE_HEADER, parseCostFile } from '@/core/costs/cost-file'
import { simulateCost } from '@/core/costs/simulate'
import { StageInterrupt } from '@/pipeline/stage'
import { createPricingBench, DAY_MS, TEST_SEED, type PricingBench } from './pricing-helpers'
import { createStageHarness, type StageHarness } from './stage-helpers'

const MAX_ROWS = 1_000
/** File modes: nobody may read; the owner may read and list but not write; the owner may do everything. */
const NO_ACCESS = 0o000
const READ_ONLY_FOLDER = 0o500
const OWNER_ACCESS = 0o700

describe('simulate costs stage', () => {
  let harness: StageHarness
  let bench: PricingBench
  const filePath = () => path.join(harness.dataDir, 'simulated', 'costs.batteries.csv')
  const fileText = () => readFileSync(filePath(), 'utf8')
  const fileRows = () => {
    const parsed = parseCostFile(fileText(), MAX_ROWS)
    if (!parsed.ok) throw new Error(`cost file refused: ${parsed.code}`)
    return parsed.rows
  }
  const writeFile = (text: string) => {
    mkdirSync(path.dirname(filePath()), { recursive: true })
    writeFileSync(filePath(), text)
  }
  const expected = (externalId: string, basisPriceCents: number, packCount: number | null = 4) =>
    simulateCost({ externalId, basisPriceCents, performanceTier: 'unknown', packCount }, TEST_SEED, DEFAULTS.simulation)

  beforeEach(() => {
    harness = createStageHarness()
    bench = createPricingBench(harness)
  })

  afterEach(() => {
    harness.destroy()
  })

  it('gives each priced product a cost line and a cost row, drawn from its first usable price', async () => {
    const steady = bench.ours({ title: 'Steady' })
    bench.price(steady, { cents: 1_000, at: harness.now() - 3 * DAY_MS })
    bench.price(steady, { cents: 1_200, at: harness.now() - DAY_MS })
    const promoted = bench.ours({ title: 'First seen on promotion, "8-Pack"', pack: 8 })
    bench.price(promoted, { cents: 899, regularCents: 1_099, isPromo: true })
    const hiddenFirst = bench.ours({ title: 'Hidden at first' })
    bench.price(hiddenFirst, { status: 'hidden', at: harness.now() - 2 * DAY_MS })
    bench.price(hiddenFirst, { cents: 700, at: harness.now() - DAY_MS })

    const result = await bench.simulateCosts()

    expect(result).toEqual({
      status: 'succeeded',
      stats: { priced_products: 3, costs_generated: 3, costs_restored: 0, costs_loaded: 3, costs_updated: 0, costs_unchanged: 0, without_price: 0, unknown_items: 0 },
    })
    const drawn = [expected(steady.externalId, 1_000), expected(promoted.externalId, 1_099, 8), expected(hiddenFirst.externalId, 700)]
    expect(bench.costs()).toEqual(
      [steady, promoted, hiddenFirst].map((product, index) => ({
        productId: product.id,
        unitCostCents: drawn[index].unitCostCents,
        weeklyUnits: drawn[index].weeklyUnits,
        source: 'simulated',
        seed: TEST_SEED,
        basisPriceCents: [1_000, 1_099, 700][index],
        generatedAt: harness.now(),
      })),
    )
    // The margin of an unknown tier lies between 22% and 38% of the first price.
    expect(bench.costs()[0].unitCostCents).toBeGreaterThanOrEqual(620)
    expect(bench.costs()[0].unitCostCents).toBeLessThanOrEqual(780)
    expect(fileText().startsWith(`${COST_FILE_HEADER}\n`)).toBe(true)
    expect(fileRows()).toEqual(
      [steady, promoted, hiddenFirst].map((product, index) => ({
        itemNumber: product.externalId,
        title: product.title,
        basisPriceCents: [1_000, 1_099, 700][index],
        unitCostCents: drawn[index].unitCostCents,
        weeklyUnits: drawn[index].weeklyUnits,
        seed: TEST_SEED,
        generatedAt: harness.now(),
      })),
    )
  })

  it('leaves out a product that is not priced or has no usable price, and counts the second kind', async () => {
    const noPrice = bench.ours()
    bench.price(noPrice, { status: 'unavailable' })
    bench.price(bench.ours({ inScope: false }), { cents: 500 })
    bench.price(bench.ours({ status: 'delisted' }), { cents: 500 })
    bench.price(bench.theirs(), { cents: 500 })

    const result = await bench.simulateCosts()

    expect(result).toMatchObject({ status: 'succeeded', stats: { priced_products: 1, costs_generated: 0, without_price: 1 } })
    expect(bench.costs()).toEqual([])
    expect(existsSync(filePath())).toBe(false)
  })

  it('changes nothing when it runs again', async () => {
    bench.price(bench.ours(), { cents: 1_000 })
    bench.price(bench.ours(), { cents: 2_400 })
    await bench.simulateCosts()
    const text = fileText()
    const rows = bench.costs()
    harness.advance()

    const again = await bench.simulateCosts()

    expect(again).toMatchObject({ status: 'succeeded', stats: { costs_generated: 0, costs_restored: 0, costs_loaded: 0, costs_updated: 0, costs_unchanged: 2 } })
    expect(fileText()).toBe(text)
    expect(bench.costs()).toEqual(rows)
  })

  it('keeps the first cost when the price moves afterwards', async () => {
    const ours = bench.ours()
    bench.price(ours, { cents: 1_000, at: harness.now() - 2 * DAY_MS })
    await bench.simulateCosts()
    const [before] = bench.costs()
    bench.price(ours, { cents: 1_500 })

    await bench.simulateCosts()

    expect(bench.costs()).toEqual([before])
  })

  it('adds a line for a new product and leaves every line that was there as it was, a hand edit included', async () => {
    const first = bench.ours()
    bench.price(first, { cents: 1_000 })
    await bench.simulateCosts()
    const [original] = fileRows()
    // A person corrects the cost and the volume, and leaves the file without its last line break.
    const edited = fileText().replace(`,${(original.unitCostCents / 100).toFixed(2)},${original.weeklyUnits},`, ',1.23,77,').trimEnd()
    expect(edited).not.toBe(fileText().trimEnd())
    writeFile(edited)
    const added = bench.ours()
    bench.price(added, { cents: 2_000 })
    harness.advance()

    const result = await bench.simulateCosts()

    expect(result).toMatchObject({ status: 'succeeded', stats: { costs_generated: 1, costs_loaded: 1, costs_updated: 1, costs_unchanged: 0 } })
    expect(fileText().startsWith(`${edited}\n`)).toBe(true)
    expect(fileRows().map((row) => row.itemNumber)).toEqual([first.externalId, added.externalId])
    expect(bench.costs().map((cost) => [cost.productId, cost.unitCostCents, cost.weeklyUnits])).toEqual([
      [first.id, 123, 77],
      [added.id, expected(added.externalId, 2_000).unitCostCents, expected(added.externalId, 2_000).weeklyUnits],
    ])
  })

  it('puts back a line that went missing with the numbers on record, not a new draw', async () => {
    const ours = bench.ours()
    bench.price(ours, { cents: 1_000, at: harness.now() - 2 * DAY_MS })
    await bench.simulateCosts()
    const rows = fileRows()
    const costs = bench.costs()
    rmSync(filePath())
    // An older price turns up later: a new draw would start from it.
    bench.price(ours, { cents: 400, at: harness.now() - 5 * DAY_MS })
    harness.advance()

    const result = await bench.simulateCosts()

    expect(result).toMatchObject({ status: 'succeeded', stats: { costs_generated: 0, costs_restored: 1, costs_unchanged: 1 } })
    expect(fileRows()).toEqual(rows)
    expect(bench.costs()).toEqual(costs)
  })

  it('writes the header again when the file was emptied', async () => {
    bench.price(bench.ours(), { cents: 1_000 })
    writeFile('\n')

    await bench.simulateCosts()

    expect(fileText().startsWith(`${COST_FILE_HEADER}\n`)).toBe(true)
    expect(fileRows()).toHaveLength(1)
  })

  it('refuses a file with a line it cannot read, names the line, and changes nothing', async () => {
    const ours = bench.ours()
    bench.price(ours, { cents: 1_000 })
    const broken = `${COST_FILE_HEADER}\n${ours.externalId},Title,10.00,not money,5,${TEST_SEED},2026-11-24T00:00:00.000Z\n`
    writeFile(broken)

    const result = await bench.simulateCosts()

    expect(result).toMatchObject({ status: 'failed', errorCode: 'cost_file_invalid' })
    expect(result.errorDetail).toContain('line 2: bad_unit_cost')
    expect(fileText()).toBe(broken)
    expect(bench.costs()).toEqual([])
  })

  it('refuses a file that is not a cost file, and one above the size limit', async () => {
    bench.price(bench.ours(), { cents: 1_000 })
    writeFile('item,cost\n1,2\n')
    expect(await bench.simulateCosts()).toMatchObject({ status: 'failed', errorCode: 'cost_file_invalid', errorDetail: expect.stringContaining('wrong_header at line 1') })

    expect(await bench.simulateCosts({ maxFileBytes: 4 })).toMatchObject({ status: 'failed', errorCode: 'cost_file_too_large' })
    expect(bench.costs()).toEqual([])
  })

  it('refuses a folder standing where the cost file should be, without reading it', async () => {
    bench.price(bench.ours(), { cents: 1_000 })
    mkdirSync(filePath(), { recursive: true })
    expect(await bench.simulateCosts()).toMatchObject({ status: 'failed', errorCode: 'cost_file_not_a_file', errorDetail: expect.stringContaining('not a plain file') })
    expect(bench.costs()).toEqual([])
  })

  it('says so when the cost file cannot be read, and changes nothing', async () => {
    bench.price(bench.ours(), { cents: 1_000 })
    writeFile(`${COST_FILE_HEADER}\n`)
    chmodSync(filePath(), NO_ACCESS)
    try {
      expect(await bench.simulateCosts()).toMatchObject({ status: 'failed', errorCode: 'cost_file_unreadable', errorDetail: expect.stringContaining('could not be read') })
      expect(bench.costs()).toEqual([])
    } finally {
      chmodSync(filePath(), OWNER_ACCESS)
    }
  })

  it('refuses a cost file that is not saved as UTF-8, and leaves every byte of it as it was', async () => {
    bench.price(bench.ours(), { cents: 1_000 })
    // "Duracell®" as a spreadsheet saves it in a Windows encoding: the sign is the single byte AE, which is not UTF-8.
    const bytes = Buffer.concat([
      Buffer.from(`${COST_FILE_HEADER}\nSIM-9999,Duracell`, 'utf8'),
      Buffer.from([0xae]),
      Buffer.from(` AA,10.00,6.00,5,${TEST_SEED},2026-11-24T00:00:00.000Z\n`, 'utf8'),
    ])
    mkdirSync(path.dirname(filePath()), { recursive: true })
    writeFileSync(filePath(), bytes)

    const result = await bench.simulateCosts()

    // Read leniently, the sign would become a replacement mark and be written back in place of the owner's byte.
    expect(result).toMatchObject({ status: 'failed', errorCode: 'cost_file_unreadable', errorDetail: expect.stringContaining('not saved as UTF-8') })
    expect(readFileSync(filePath()).equals(bytes)).toBe(true)
    expect(bench.costs()).toEqual([])
  })

  it('reads a file saved as "CSV UTF-8" with its byte-order mark, and keeps the mark when it adds a line', async () => {
    const ours = bench.ours()
    bench.price(ours, { cents: 1_000 })
    const marked = `\uFEFF${COST_FILE_HEADER}\n`
    writeFile(marked)

    const result = await bench.simulateCosts()

    expect(result).toMatchObject({ status: 'succeeded', stats: { costs_generated: 1 } })
    expect(fileText().startsWith(marked)).toBe(true)
    expect(bench.costs()).toHaveLength(1)
  })

  it('says so when the cost file cannot be written, and loads no cost', async () => {
    bench.price(bench.ours(), { cents: 1_000 })
    const folder = path.dirname(filePath())
    mkdirSync(folder, { recursive: true })
    chmodSync(folder, READ_ONLY_FOLDER)
    try {
      expect(await bench.simulateCosts()).toMatchObject({ status: 'failed', errorCode: 'cost_file_not_written', errorDetail: expect.stringContaining('could not be written') })
      expect(bench.costs()).toEqual([])
      expect(existsSync(filePath())).toBe(false)
    } finally {
      chmodSync(folder, OWNER_ACCESS)
    }
  })

  it('skips a line for an item we do not sell, and counts it', async () => {
    const ours = bench.ours()
    bench.price(ours, { cents: 1_000 })
    const theirs = bench.theirs()
    writeFile(`${COST_FILE_HEADER}\nGONE-1,Dropped long ago,10.00,7.00,5,${TEST_SEED},2026-11-24T00:00:00.000Z\n${theirs.externalId},Not ours,10.00,7.00,5,${TEST_SEED},2026-11-24T00:00:00.000Z\n`)

    const result = await bench.simulateCosts()

    expect(result).toMatchObject({ status: 'succeeded', stats: { costs_generated: 1, costs_loaded: 1, unknown_items: 2 } })
    expect(bench.costs().map((cost) => cost.productId)).toEqual([ours.id])
  })

  it('loads a line for a product that is out of scope today, so its cost is there when it is priced again', async () => {
    const paused = bench.ours({ inScope: false })
    writeFile(`${COST_FILE_HEADER}\n${paused.externalId},Paused,10.00,7.00,5,${TEST_SEED},2026-11-24T00:00:00.000Z\n`)

    const result = await bench.simulateCosts()

    expect(result).toMatchObject({ status: 'succeeded', stats: { priced_products: 0, costs_loaded: 1, unknown_items: 0 } })
    expect(bench.costs()).toMatchObject([{ productId: paused.id, unitCostCents: 700, weeklyUnits: 5, basisPriceCents: 1_000 }])
  })

  it('does nothing in a run that has no retailer of ours', async () => {
    bench.price(bench.ours(), { cents: 1_000 })
    const job = bench.jobOf('simulate_costs')
    const config = JSON.parse(harness.database.sqlite.prepare('select config_snapshot as config from pipeline_runs where id = ?').pluck().get(job.pipelineRunId) as string)
    const withoutUs = { ...config, plan: config.plan.filter((step: { retailerId: number | null }) => step.retailerId !== harness.lowes.id) }
    harness.database.sqlite.prepare('update pipeline_runs set config_snapshot = ? where id = ?').run(JSON.stringify(withoutUs), job.pipelineRunId)

    expect(await bench.simulateCosts({}, job)).toEqual({ status: 'succeeded', stats: { priced_products: 0 } })
    expect(existsSync(filePath())).toBe(false)
  })

  it('writes nothing once the job is no longer its own', async () => {
    bench.price(bench.ours(), { cents: 1_000 })
    const taken = new AbortController()
    taken.abort()

    await expect(bench.simulateCosts({}, undefined, { signal: taken.signal })).rejects.toBeInstanceOf(StageInterrupt)

    expect(existsSync(filePath())).toBe(false)
    expect(bench.costs()).toEqual([])
  })

  it('fails a job that names no run, and a category no file could be named after', async () => {
    const job = bench.jobOf('simulate_costs')
    expect(await bench.simulateCosts({}, { ...job, pipelineRunId: 9_999 })).toMatchObject({ status: 'failed', errorCode: 'bad_job' })

    harness.database.sqlite.prepare('update categories set slug = ? where id = ?').run('../elsewhere', bench.categoryId)
    expect(await bench.simulateCosts({}, job)).toMatchObject({ status: 'failed', errorCode: 'bad_category' })
  })
})
