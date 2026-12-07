import { describe, expect, it } from 'vitest'
import { proposeMatches } from './engine'
import { attributeRule, identifierRule, passesBlocking } from './rules'
import type { MatchAttributes, MatchCandidate, MatchSettings } from './types'

const SETTINGS: MatchSettings = { confidence: { R1: 1, R2: 0.97, R3: 0.9, R4: 0.9, R6: 0.7, R7: 0.5 }, comparableFanOut: 3 }

const AA: MatchAttributes = {
  size: 'AA',
  chemistry: 'alkaline',
  rechargeable: 'no',
  packCount: 8,
  isPackAssumed: false,
  productLine: 'max',
  tier: 'standard',
  hasConflict: false,
}

type Overrides = Partial<Omit<MatchCandidate, 'attributes'>> & { attributes?: Partial<MatchAttributes> | null }

let nextId = 1
/** An Energizer MAX AA 8-pack unless told otherwise. */
const product = (overrides: Overrides = {}): MatchCandidate => {
  const { attributes, ...rest } = overrides
  nextId += 1
  return {
    id: nextId,
    brand: 'energizer',
    model: null,
    upc: null,
    isActive: true,
    isThirdParty: false,
    inScope: true,
    isComplete: true,
    attributes: attributes === null ? null : { ...AA, ...attributes },
    ...rest,
  }
}

const match = (source: MatchCandidate, targets: readonly MatchCandidate[]) => proposeMatches([source], targets, SETTINGS)
const summary = (source: MatchCandidate, targets: readonly MatchCandidate[]) =>
  match(source, targets).map((proposal) => [proposal.targetId, proposal.rule, proposal.matchType, proposal.confidence, proposal.reviewReason])

describe('identifier rules', () => {
  it('R1: equal barcodes are the same item, with certainty', () => {
    const [source, target] = [product({ upc: '00039800068194' }), product({ upc: '00039800068194', brand: 'eveready' })]
    expect(match(source, [target])).toMatchObject([{ rule: 'R1', matchType: 'exact', confidence: 1, method: 'upc', reviewReason: null, needsAdjudication: false, packRatioBps: 10_000 }])
  })

  it('R2: equal brand and model number are the same item', () => {
    const [source, target] = [product({ model: 'E91BP8' }), product({ model: 'E91BP8' })]
    expect(match(source, [target])).toMatchObject([{ rule: 'R2', matchType: 'exact', confidence: 0.97, method: 'brand_model', reviewReason: null }])
  })

  it('R2 does not fire on a model number shared by two pack sizes, or without a brand on both sides', () => {
    const source = product({ model: 'E91' })
    expect(identifierRule(source, product({ model: 'E91', attributes: { packCount: 24 } }))).toBeNull()
    expect(identifierRule(product({ model: 'E91', brand: null }), product({ model: 'E91', brand: null }))).toBeNull()
    expect(identifierRule(source, product({ model: 'E91', brand: 'duracell' }))).toBeNull()
    // An unknown pack count is not a conflict.
    expect(identifierRule(source, product({ model: 'E91', attributes: { packCount: null } }))).toBe('R2')
  })

  it('never treats two missing identifiers as equal', () => {
    expect(identifierRule(product(), product())).toBeNull()
    expect(identifierRule(product({ brand: null }), product({ brand: null }))).toBeNull()
  })

  it.each([
    ['a different size', { attributes: { size: 'AAA' as const } }],
    ['an unknown size', { attributes: { size: 'unknown' as const } }],
    ['a different chemistry', { attributes: { chemistry: 'lithium_primary' as const } }],
    ['a different pack count', { attributes: { packCount: 16 } }],
    ['an unknown pack count', { attributes: { packCount: null } }],
    ['a product that was never normalized', { attributes: null }],
    ['a product set aside as out of scope', { inScope: false }],
  ])('sends an identifier match with %s to review: the normalizer got one of them wrong', (_label, overrides) => {
    const [source, target] = [product({ upc: '00039800068194' }), product({ upc: '00039800068194', ...overrides })]
    expect(match(source, [target])).toMatchObject([{ rule: 'R1', matchType: 'exact', reviewReason: 'normalization_conflict' }])
  })

  it('runs regardless of scope and completeness, and takes the pair before the attribute rules can', () => {
    const source = product({ model: 'CH15MN', inScope: false, isComplete: false, attributes: { size: 'unknown' } })
    const target = product({ model: 'CH15MN', isComplete: false, attributes: { size: 'unknown' } })
    expect(summary(source, [target])).toEqual([[target.id, 'R2', 'exact', 0.97, 'normalization_conflict']])
    // Two products that are both set aside are not paired: neither is compared, so there is nothing to review.
    expect(match(source, [product({ model: 'CH15MN', inScope: false })])).toEqual([])
    const [cell, same] = [product({ upc: '00039800068194' }), product({ upc: '00039800068194' })]
    expect(match(cell, [same])).toHaveLength(1)
  })
})

describe('blocking', () => {
  it.each([
    ['size', { size: 'AAA' as const }],
    ['chemistry', { chemistry: 'lithium_primary' as const }],
    ['rechargeable flag', { rechargeable: 'yes' as const }],
  ])('never pairs products of a different %s', (_label, attributes) => {
    const [source, target] = [product(), product({ attributes })]
    expect(passesBlocking(source, target)).toBe(false)
    expect(match(source, [target])).toEqual([])
  })

  it('never lets unknown equal unknown', () => {
    const unknown = { size: 'unknown' as const }
    expect(passesBlocking(product({ attributes: unknown }), product({ attributes: unknown }))).toBe(false)
  })

  it.each([
    ['out of scope', { inScope: false }],
    ['incomplete', { isComplete: false }],
    ['not normalized', { attributes: null }],
  ])('leaves a target that is %s to the identifier rules alone', (_label, overrides) => {
    expect(match(product(), [product(overrides)])).toEqual([])
    expect(match(product(overrides), [product()])).toEqual([])
  })

  it.each([
    ['delisted', { isActive: false }],
    ['sold by a third party', { isThirdParty: true }],
  ])('proposes nothing for a product that is %s, by any rule', (_label, overrides) => {
    expect(match(product({ upc: '00039800068194' }), [product({ upc: '00039800068194', ...overrides })])).toEqual([])
    expect(match(product({ upc: '00039800068194', ...overrides }), [product({ upc: '00039800068194' })])).toEqual([])
  })
})

describe('attribute rules', () => {
  it('R3: same brand, line and pack count is the same item under another model number', () => {
    const [source, target] = [product({ model: 'E91BP8' }), product({ model: 'E91MP8' })]
    expect(match(source, [target])).toMatchObject([{ rule: 'R3', matchType: 'exact', confidence: 0.9, method: 'attributes', reviewReason: null, packRatioBps: 10_000 }])
  })

  it('R4: same brand and line in another pack size is equivalent, with the pack ratio', () => {
    const [source, target] = [product(), product({ attributes: { packCount: 24 } })]
    expect(match(source, [target])).toMatchObject([{ rule: 'R4', matchType: 'equivalent', confidence: 0.9, packRatioBps: 30_000 }])
  })

  it('R5: same brand with a line unknown on either side is left for adjudication, claiming nothing', () => {
    const lineless = { productLine: null }
    const source = product()
    const targets = [product({ attributes: lineless }), product({ attributes: { ...lineless, packCount: 4 } })]
    expect(match(source, targets)).toMatchObject([
      { rule: 'R5', matchType: 'undetermined', confidence: 0, needsAdjudication: true },
      { rule: 'R5', matchType: 'undetermined', needsAdjudication: true, packRatioBps: 5_000 },
    ])
    expect(attributeRule(product({ attributes: lineless }), product())).toBe('R5')
  })

  it('pairs nothing across two different known lines of one brand', () => {
    expect(match(product(), [product({ attributes: { productLine: 'industrial' } })])).toEqual([])
  })

  it('R6 and R7: another brand is comparable, more surely when the tiers are known and equal', () => {
    const source = product()
    const sameTier = product({ brand: 'duracell', attributes: { productLine: 'coppertop' } })
    const otherTier = product({ brand: 'rayovac', attributes: { tier: 'economy' } })
    const noTier = product({ brand: 'hdx', attributes: { tier: 'unknown', productLine: null } })
    expect(summary(source, [sameTier])).toEqual([[sameTier.id, 'R6', 'comparable', 0.7, null]])
    expect(summary(source, [otherTier])).toEqual([[otherTier.id, 'R7', 'comparable', 0.5, null]])
    expect(summary(source, [noTier])).toEqual([[noTier.id, 'R7', 'comparable', 0.5, null]])
    expect(attributeRule(product({ attributes: { tier: 'unknown' } }), product({ brand: 'hdx', attributes: { tier: 'unknown' } }))).toBe('R7')
  })

  it('proposes nothing by attributes for a product whose brand is not known: it is not known to be another brand either', () => {
    // Home Depot lists an Energizer coin cell with no brand. Called "another brand", it was offered as a comparable for our own Energizer.
    const noBrand = product({ brand: null, attributes: { productLine: null, tier: 'unknown' } })
    const [ours, another] = [product(), product({ brand: 'duracell', attributes: { productLine: 'coppertop' } })]
    expect(summary(ours, [noBrand])).toEqual([])
    expect(summary(product({ brand: null }), [noBrand, another])).toEqual([])
    expect(attributeRule(ours, noBrand)).toBeNull()
    expect(attributeRule(noBrand, ours)).toBeNull()
    // It takes no comparable place from a product that is known to be another brand.
    expect(summary(ours, [noBrand, another])).toEqual([[another.id, 'R6', 'comparable', 0.7, null]])
    // A barcode still identifies it.
    const [sameCode, itsTwin] = [product({ brand: null, upc: '00039800068194' }), product({ upc: '00039800068194' })]
    expect(summary(sameCode, [itsTwin])).toEqual([[itsTwin.id, 'R1', 'exact', 1, null]])
  })

  it.each([
    ['a conflict between sources', { hasConflict: true }, 'attribute_conflict'],
    ['an assumed pack count', { isPackAssumed: true, packCount: 1 }, 'assumed_pack_count'],
  ])('holds a result for review when either product has %s', (_label, attributes, reason) => {
    const flagged = product({ attributes })
    expect(match(flagged, [product({ attributes: { packCount: flagged.attributes?.packCount ?? 8 } })])).toMatchObject([{ reviewReason: reason }])
    expect(match(product({ brand: 'duracell' }), [flagged])).toMatchObject([{ matchType: 'comparable', reviewReason: reason }])
  })
})

describe('fan-out', () => {
  it('keeps the three best comparable targets per source: same tier first, then the closest pack size', () => {
    const source = product()
    const other = (brand: string, packCount: number, tier: MatchAttributes['tier']) => product({ brand, attributes: { packCount, tier, productLine: null } })
    const targets = [
      other('hdx', 8, 'unknown'),
      other('duracell', 24, 'standard'),
      other('rayovac', 8, 'economy'),
      other('duracell', 12, 'standard'),
      other('duracell', 4, 'standard'),
      other('acdelco', 6, 'standard'),
    ]
    const kept = match(source, targets)
    expect(kept.map((proposal) => [proposal.targetId, proposal.rule])).toEqual([
      [targets[3].id, 'R6'],
      [targets[4].id, 'R6'],
      [targets[5].id, 'R6'],
    ])
  })

  it('does not cap same-brand pairs, and gives the same result whatever order the products come in', () => {
    const source = product()
    const sameBrand = [4, 12, 16, 24, 36].map((packCount) => product({ attributes: { packCount } }))
    const others = [product({ brand: 'duracell' }), product({ brand: 'duracell' }), product({ brand: 'rayovac' }), product({ brand: 'hdx' })]
    const forward = match(source, [...sameBrand, ...others])
    const backward = match(source, [...others, ...sameBrand].toReversed())
    expect(forward).toEqual(backward)
    expect(forward.filter((proposal) => proposal.rule === 'R4')).toHaveLength(5)
    expect(forward.filter((proposal) => proposal.matchType === 'comparable')).toHaveLength(3)
    // Equal rank falls back to the lower product id.
    expect(forward.filter((proposal) => proposal.matchType === 'comparable').map((proposal) => proposal.targetId)).toEqual([others[0].id, others[1].id, others[2].id])
  })

  it('records both sides as the evidence, and returns pairs in a fixed order', () => {
    const [first, second] = [product({ model: 'E91BP8' }), product()]
    const target = product({ model: 'E91BP8', upc: '00039800068194' })
    const proposals = proposeMatches([second, first], [target], SETTINGS)
    expect(proposals.map((proposal) => [proposal.sourceId, proposal.rule])).toEqual([[first.id, 'R2'], [second.id, 'R3']])
    expect(proposals[0].target).toEqual({
      brand: 'energizer', model: 'E91BP8', upc: '00039800068194', in_scope: true, size: 'AA', chemistry: 'alkaline', rechargeable: 'no',
      pack_count: 8, pack_assumed: false, product_line: 'max', tier: 'standard', has_conflict: false,
    })
  })
})
