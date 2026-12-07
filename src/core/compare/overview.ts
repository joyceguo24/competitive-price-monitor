/**
 * The Compare page's overview of a run: prices by battery size, and how the
 * gaps spread (design doc 9.4, drawn after the reference screens of
 * 3 December 2026). Pure: comparison rows in, figures out.
 *
 * Prices are set side by side per cell, so a 4-pack and a 24-pack of one
 * size can be read together. A row counts only when it counts in the run's
 * own figures and both prices are known.
 */

/** The batteries' size groups, in the order the category tree lists them. Another profile brings its own groups (`src/core/profiles`). */
export const SIZE_GROUPS = ['AA', 'AAA', 'C', 'D', '9V', 'Coin and button', 'Specialty'] as const
export type SizeGroup = (typeof SIZE_GROUPS)[number]

/** A group of the overview, as a profile lists it: its key (in the address) and its name. */
export type OverviewGroup = Readonly<{ key: string; label: string }>

/** The batteries' groups: each named as it is keyed. */
export const BATTERY_GROUPS: readonly OverviewGroup[] = SIZE_GROUPS.map((group) => ({ key: group, label: group }))

const COIN_AND_BUTTON: ReadonlySet<string> = new Set([
  'CR2032',
  'CR2025',
  'CR2016',
  'CR2450',
  'CR1632',
  'CR1620',
  'CR1616',
  'CR1220',
  'CR1216',
  'LR44',
  'SR44',
  'SR621',
  'SR626',
  'SR521',
  'SR1130',
  'SR41',
])
const SPECIALTY: ReadonlySet<string> = new Set(['AAAA', 'N', 'CR2', 'CR123A', '23A', 'other'])
const OWN_GROUP: ReadonlySet<string> = new Set(['AA', 'AAA', 'C', 'D', '9V'])

/** The group a normalized size belongs to; null for an assortment or a size not known. */
export function sizeGroupOf(size: string | null): SizeGroup | null {
  if (size === null) return null
  if (OWN_GROUP.has(size)) return size as SizeGroup
  if (COIN_AND_BUTTON.has(size)) return 'Coin and button'
  return SPECIALTY.has(size) ? 'Specialty' : null
}

/** The normalized sizes of a group, for a filter. */
export function sizesOf(group: SizeGroup): readonly string[] {
  if (OWN_GROUP.has(group)) return [group]
  return [...(group === 'Coin and button' ? COIN_AND_BUTTON : SPECIALTY)]
}

export type OverviewRow = Readonly<{
  size: string | null
  packCount: number | null
  selfPriceCents: number | null
  /** The competitor's price for our pack size. */
  competitorEquivPriceCents: number | null
  gapBps: number | null
  /** True for a row in the run's figures. */
  isCounted: boolean
}>

/** A row placed in its group by the category's profile, in place of its battery size. */
export type GroupedRow = Omit<OverviewRow, 'size'> & Readonly<{ group: string | null }>

export type SizeSummary = Readonly<{
  /** The group's key: a battery size group, or another profile's group. */
  group: string
  products: number
  /** Average price per unit (a cell, a bag, a bulb, a tool), ours and theirs, in cents, rounded. */
  ourCellCents: number
  theirCellCents: number
  /** Our prices added up as a share of theirs, as the run's price index is. */
  indexBps: number
}>

const BPS = 10_000

type Priced = Readonly<{ group: string; pack: number; ours: number; theirs: number }>

const pricedOf = (row: GroupedRow): Priced | null => {
  const { group, packCount: pack, selfPriceCents: ours, competitorEquivPriceCents: theirs } = row
  if (!row.isCounted || group === null || pack === null || pack <= 0 || ours === null || theirs === null || ours <= 0 || theirs <= 0) return null
  return { group, pack, ours, theirs }
}

const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length

/** A battery row placed in its size group. */
export const groupedBySize = (row: OverviewRow): GroupedRow => ({ ...row, group: sizeGroupOf(row.size) })

/** One line a size group that has at least one counted row, in the groups' order. */
export const summarizeBySize = (rows: readonly OverviewRow[]): readonly SizeSummary[] => summarizeByGroup(rows.map(groupedBySize), SIZE_GROUPS)

/** One line a group that has at least one counted row, in the order of `groups` (a profile's group keys). */
export function summarizeByGroup(rows: readonly GroupedRow[], groups: readonly string[]): readonly SizeSummary[] {
  const priced = rows.flatMap((row) => pricedOf(row) ?? [])
  return groups.flatMap((group) => {
    const inGroup = priced.filter((row) => row.group === group)
    if (inGroup.length === 0) return []
    const ours = inGroup.reduce((sum, row) => sum + row.ours, 0)
    const theirs = inGroup.reduce((sum, row) => sum + row.theirs, 0)
    return [
      {
        group,
        products: inGroup.length,
        ourCellCents: Math.round(mean(inGroup.map((row) => row.ours / row.pack))),
        theirCellCents: Math.round(mean(inGroup.map((row) => row.theirs / row.pack))),
        indexBps: Math.round((ours * BPS) / theirs),
      },
    ]
  })
}

/** A run of gaps: from (inclusive) to (exclusive), in basis points. Null at an open end. */
export type HistogramBin = Readonly<{ fromBps: number | null; toBps: number | null; count: number }>

/**
 * The counted rows' gaps in bins of equal width, from `-limit` to `limit`,
 * with an open bin at each end for anything beyond. A gap of 0 falls in the
 * bin that starts at 0.
 */
export function gapHistogram(rows: readonly Pick<OverviewRow, 'isCounted' | 'gapBps'>[], widthBps: number, limitBps: number): readonly HistogramBin[] {
  if (widthBps <= 0 || limitBps <= 0 || limitBps % widthBps !== 0) throw new RangeError('The limit must be a positive multiple of the width')
  const gaps = rows.flatMap((row) => (row.isCounted && row.gapBps !== null ? [row.gapBps] : []))
  const steps = (2 * limitBps) / widthBps
  const inner = Array.from({ length: steps }, (_, index) => ({ fromBps: -limitBps + index * widthBps, toBps: -limitBps + (index + 1) * widthBps }))
  const bins: readonly Omit<HistogramBin, 'count'>[] = [{ fromBps: null, toBps: -limitBps }, ...inner, { fromBps: limitBps, toBps: null }]
  return bins.map((bin) => ({
    ...bin,
    count: gaps.filter((gap) => (bin.fromBps === null || gap >= bin.fromBps) && (bin.toBps === null || gap < bin.toBps)).length,
  }))
}

/** The higher and the lower of two prices, for shading a pair of cells. Null for either when they are equal or one is missing. */
export function higherOf(left: number | null, right: number | null): 'left' | 'right' | null {
  if (left === null || right === null || left === right) return null
  return left > right ? 'left' : 'right'
}
