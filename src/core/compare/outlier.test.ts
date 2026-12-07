import { describe, expect, it } from 'vitest'
import { findOutlier } from './outlier'
import type { OutlierRules } from './types'

const RULES: OutlierRules = { thresholdBps: 3_500, minSiblingsToHold: 2, siblingPackRatioBps: { min: 5_000, max: 20_000 } }

describe('findOutlier', () => {
  it('finds nothing when the product has no other pack size', () => {
    expect(findOutlier({ priceCents: 1_488, packCount: 4 }, [], RULES)).toBeNull()
  })

  it('leaves the usual bulk discount alone', () => {
    // Energizer MAX AA at Home Depot: $1.37 a cell in the 4-pack, $1.19 in the 8-pack, $1.05 in the 16-pack.
    const fourPack = { priceCents: 548, packCount: 4 }
    const eightPack = { priceCents: 952, packCount: 8 }
    const sixteenPack = { priceCents: 1_680, packCount: 16 }
    expect(findOutlier(eightPack, [fourPack, sixteenPack], RULES)).toBeNull()
    expect(findOutlier(fourPack, [eightPack, sixteenPack], RULES)).toBeNull()
  })

  it('does not compare with a pack of a very different size', () => {
    // A 36-pack at $0.61 a cell is no evidence against a 4-pack at $1.37.
    expect(findOutlier({ priceCents: 548, packCount: 4 }, [{ priceCents: 2_196, packCount: 36 }], RULES)).toBeNull()
  })

  it('marks, without stopping, a price far from the one nearby pack: one pack cannot say which of the two is wrong', () => {
    // Ultimate Lithium AAA: $3.72 a cell in the 4-pack against $2.00 in the 8-pack.
    expect(findOutlier({ priceCents: 1_488, packCount: 4 }, [{ priceCents: 1_599, packCount: 8 }], RULES)).toEqual({
      direction: 'above',
      siblings: 1,
      holds: false,
      nearestPriceCents: 1_599,
      nearestPackCount: 8,
    })
    expect(findOutlier({ priceCents: 1_599, packCount: 8 }, [{ priceCents: 1_488, packCount: 4 }], RULES)).toMatchObject({ direction: 'below', holds: false })
  })

  it('stops a price that two nearby packs agree is out of line', () => {
    // A 4-pack listed at the price of a 24-pack.
    const finding = findOutlier({ priceCents: 2_999, packCount: 4 }, [{ priceCents: 952, packCount: 8 }, { priceCents: 548, packCount: 4 }], RULES)
    expect(finding).toEqual({ direction: 'above', siblings: 2, holds: true, nearestPriceCents: 548, nearestPackCount: 4 })
  })

  it('names the nearest pack below as well', () => {
    const finding = findOutlier({ priceCents: 200, packCount: 4 }, [{ priceCents: 952, packCount: 8 }, { priceCents: 548, packCount: 4 }], RULES)
    expect(finding).toEqual({ direction: 'below', siblings: 2, holds: true, nearestPriceCents: 952, nearestPackCount: 8 })
  })

  it('finds nothing when the nearby packs lie on both sides', () => {
    expect(findOutlier({ priceCents: 1_000, packCount: 4 }, [{ priceCents: 400, packCount: 4 }, { priceCents: 2_500, packCount: 4 }], RULES)).toBeNull()
  })

  it('counts a gap of exactly the threshold as in line', () => {
    expect(findOutlier({ priceCents: 1_350, packCount: 4 }, [{ priceCents: 1_000, packCount: 4 }], RULES)).toBeNull()
    expect(findOutlier({ priceCents: 1_351, packCount: 4 }, [{ priceCents: 1_000, packCount: 4 }], RULES)).not.toBeNull()
  })
})
