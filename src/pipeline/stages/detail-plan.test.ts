import { describe, expect, it } from 'vitest'
import { orderDetailCandidates } from './detail-plan'

type Known = { inScope: boolean | null; attributesComplete: boolean; brandNorm?: string | null }
const candidate = (externalId: string, known: Known | null) => ({ externalId, known: known === null ? null : { brandNorm: 'energizer', ...known } })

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

  it('puts a compared product with no known brand next: ahead of the complete ones, and never ahead of a missing attribute', () => {
    const ordered = orderDetailCandidates([
      candidate('complete', { inScope: true, attributesComplete: true }),
      candidate('no-brand-1', { inScope: true, attributesComplete: true, brandNorm: null }),
      // Not compared: its missing brand costs nothing, so it is not moved up.
      candidate('set-aside', { inScope: false, attributesComplete: true, brandNorm: null }),
      candidate('gap', { inScope: true, attributesComplete: false }),
      candidate('no-brand-2', { inScope: true, attributesComplete: true, brandNorm: null }),
      // Missing both: it is in the first group, once.
      candidate('gap-and-no-brand', { inScope: true, attributesComplete: false, brandNorm: null }),
      // Not normalized yet: nothing is known to be missing, so it keeps its place among the rest.
      candidate('not-normalized', { inScope: null, attributesComplete: false, brandNorm: null }),
    ])
    expect(ordered.map((each) => each.externalId)).toEqual(['gap', 'gap-and-no-brand', 'no-brand-1', 'no-brand-2', 'complete', 'set-aside', 'not-normalized'])
  })

  it('returns an empty list as it is', () => {
    expect(orderDetailCandidates([])).toEqual([])
  })
})
