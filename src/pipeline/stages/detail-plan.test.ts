import { describe, expect, it } from 'vitest'
import { orderDetailCandidates } from './detail-plan'

const candidate = (externalId: string, known: { inScope: boolean | null; attributesComplete: boolean } | null) => ({ externalId, known })

describe('orderDetailCandidates', () => {
  it('puts compared products with a missing attribute first and keeps the search order otherwise', () => {
    const ordered = orderDetailCandidates([
      candidate('new', null),
      candidate('complete', { inScope: true, attributesComplete: true }),
      candidate('gap-1', { inScope: true, attributesComplete: false }),
      // Not normalized yet: nobody has said it is compared, so it is not moved up.
      candidate('unscoped', { inScope: null, attributesComplete: false }),
      candidate('gap-2', { inScope: true, attributesComplete: false }),
    ])
    expect(ordered.map((each) => each.externalId)).toEqual(['gap-1', 'gap-2', 'new', 'complete', 'unscoped'])
  })

  it('returns an empty list as it is', () => {
    expect(orderDetailCandidates([])).toEqual([])
  })
})
