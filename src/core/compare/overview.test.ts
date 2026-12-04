import { describe, expect, it } from 'vitest'
import {
  BATTERY_GROUPS,
  gapHistogram,
  type GroupedRow,
  higherOf,
  type OverviewRow,
  SIZE_GROUPS,
  sizeGroupOf,
  sizesOf,
  summarizeByGroup,
  summarizeBySize,
} from './overview'

const row = (fields: Partial<OverviewRow>): OverviewRow => ({ size: 'AA', packCount: 4, selfPriceCents: 400, competitorEquivPriceCents: 500, gapBps: -2_000, isCounted: true, ...fields })

describe('size groups', () => {
  it('puts each normalized size in the group the category tree names', () => {
    expect(['AA', 'AAA', 'C', 'D', '9V'].map(sizeGroupOf)).toEqual(['AA', 'AAA', 'C', 'D', '9V'])
    expect(['CR2032', 'LR44', 'SR44'].map(sizeGroupOf)).toEqual(['Coin and button', 'Coin and button', 'Coin and button'])
    expect(['AAAA', 'N', 'CR123A', '23A', 'other'].map(sizeGroupOf)).toEqual(['Specialty', 'Specialty', 'Specialty', 'Specialty', 'Specialty'])
    expect([null, 'multiple', 'unknown'].map(sizeGroupOf)).toEqual([null, null, null])
  })

  it('names the sizes of each group, and every group maps back to itself', () => {
    expect(sizesOf('AA')).toEqual(['AA'])
    expect(sizesOf('Coin and button')).toContain('CR2032')
    expect(sizesOf('Specialty')).toContain('23A')
    for (const group of SIZE_GROUPS) expect(sizesOf(group).every((size) => sizeGroupOf(size) === group)).toBe(true)
  })
})

describe('prices by size', () => {
  it('averages the price per cell on each side and adds the prices up for the index, size by size', () => {
    const rows = [
      row({ size: 'AA', packCount: 4, selfPriceCents: 400, competitorEquivPriceCents: 500 }),
      row({ size: 'AA', packCount: 20, selfPriceCents: 1_600, competitorEquivPriceCents: 1_500 }),
      row({ size: 'CR2032', packCount: 2, selfPriceCents: 439, competitorEquivPriceCents: 497 }),
    ]
    expect(summarizeBySize(rows)).toEqual([
      // (100 + 80) / 2 = 90 a cell ours; (125 + 75) / 2 = 100 theirs; 2000 / 2000 = 100.0.
      { group: 'AA', products: 2, ourCellCents: 90, theirCellCents: 100, indexBps: 10_000 },
      { group: 'Coin and button', products: 1, ourCellCents: 220, theirCellCents: 249, indexBps: 8_833 },
    ])
  })

  it('leaves out a row not counted, one missing a price, a pack or a size, and lists no empty group', () => {
    const rows = [
      row({ isCounted: false }),
      row({ selfPriceCents: null }),
      row({ competitorEquivPriceCents: 0 }),
      row({ packCount: null }),
      row({ packCount: 0 }),
      row({ size: 'multiple' }),
    ]
    expect(summarizeBySize(rows)).toEqual([])
  })
})

describe('prices by another profile\'s groups', () => {
  const grouped = (group: string | null, packCount: number, ours: number, theirs: number): GroupedRow => ({
    group,
    packCount,
    selfPriceCents: ours,
    competitorEquivPriceCents: theirs,
    gapBps: null,
    isCounted: true,
  })

  it('summarizes in the order the profile lists its groups, per unit of the pack, and leaves out a row with no group', () => {
    const rows = [grouped('contractor', 20, 2_000, 2_400), grouped('kitchen', 80, 1_600, 2_000), grouped(null, 1, 100, 100)]
    expect(summarizeByGroup(rows, ['kitchen', 'wastebasket', 'contractor'])).toEqual([
      { group: 'kitchen', products: 1, ourCellCents: 20, theirCellCents: 25, indexBps: 8_000 },
      { group: 'contractor', products: 1, ourCellCents: 100, theirCellCents: 120, indexBps: 8_333 },
    ])
  })

  it('names the batteries\' groups as they are keyed', () => {
    expect(BATTERY_GROUPS.map((group) => group.label)).toEqual([...SIZE_GROUPS])
  })
})

describe('the spread of the gaps', () => {
  it('counts the counted gaps in bins of equal width, open at both ends', () => {
    const rows = [-4_000, -3_000, -2_999, -1, 0, 499, 500, 2_999, 3_000, 9_000].map((gapBps) => row({ gapBps }))
    const bins = gapHistogram([...rows, row({ gapBps: 100, isCounted: false }), row({ gapBps: null })], 1_000, 3_000)
    expect(bins.map((bin) => [bin.fromBps, bin.toBps, bin.count])).toEqual([
      [null, -3_000, 1],
      [-3_000, -2_000, 2],
      [-2_000, -1_000, 0],
      [-1_000, 0, 1],
      [0, 1_000, 3],
      [1_000, 2_000, 0],
      [2_000, 3_000, 1],
      [3_000, null, 2],
    ])
  })

  it('refuses bins that do not fit the range', () => {
    expect(() => gapHistogram([], 700, 3_000)).toThrow(RangeError)
    expect(() => gapHistogram([], 0, 3_000)).toThrow(RangeError)
    expect(() => gapHistogram([], 500, 0)).toThrow(RangeError)
  })
})

describe('the higher of two prices', () => {
  it('names the higher side, and neither when they are equal or one is missing', () => {
    expect(higherOf(500, 400)).toBe('left')
    expect(higherOf(400, 500)).toBe('right')
    expect(higherOf(400, 400)).toBeNull()
    expect(higherOf(null, 400)).toBeNull()
    expect(higherOf(400, null)).toBeNull()
  })
})
