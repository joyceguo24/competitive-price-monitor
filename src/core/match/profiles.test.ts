import { describe, expect, it } from 'vitest'
import { proposeMatches } from './engine'
import { attributeRule } from './rules'
import type { MatchAttributes, MatchCandidate, MatchSettings } from './types'

/**
 * Matching outside batteries (4 December 2026): the three keys hold another
 * profile's values, a barcode or model number is trusted unless a value was
 * read differently on each side, and a power tool line names many tools.
 */

const SETTINGS: MatchSettings = { confidence: { R1: 1, R2: 0.97, R3: 0.9, R4: 0.9, R6: 0.7, R7: 0.5 }, comparableFanOut: 3 }

/** A Milwaukee M18 FUEL hammer drill, bare tool. */
const DRILL: MatchAttributes = {
  size: 'hammer_drill',
  chemistry: '18_20v',
  rechargeable: 'tool_only',
  packCount: 1,
  isPackAssumed: false,
  productLine: 'm18_fuel',
  tier: 'premium',
  hasConflict: false,
}

/** A Glad ForceFlex 13 gallon kitchen drawstring bag, 80 to the box. */
const BAG: MatchAttributes = {
  size: '13_gal',
  chemistry: 'kitchen',
  rechargeable: 'drawstring',
  packCount: 80,
  isPackAssumed: false,
  productLine: 'forceflex',
  tier: 'standard',
  hasConflict: false,
}

type Overrides = Partial<Omit<MatchCandidate, 'attributes'>> & { attributes?: Partial<MatchAttributes> | null }

let nextId = 1
const candidateOf =
  (profile: MatchCandidate['profile'], brand: string, base: MatchAttributes) =>
  (overrides: Overrides = {}): MatchCandidate => {
    const { attributes, ...rest } = overrides
    nextId += 1
    return {
      id: nextId,
      profile,
      brand,
      model: null,
      upc: null,
      isActive: true,
      isThirdParty: false,
      inScope: true,
      isComplete: true,
      attributes: attributes === null ? null : { ...base, ...attributes },
      ...rest,
    }
  }

const tool = candidateOf('power_tools', 'milwaukee', DRILL)
const bag = candidateOf('trash_bags', 'glad', BAG)

const summary = (source: MatchCandidate, targets: readonly MatchCandidate[]) =>
  proposeMatches([source], targets, SETTINGS).map((proposal) => [proposal.rule, proposal.matchType, proposal.reviewReason])

describe('power tools: only a barcode or a model number makes the same item', () => {
  it('pairs the same model number as the same item, with no person needed', () => {
    expect(summary(tool({ model: '290420' }), [tool({ model: '290420' })])).toEqual([['R2', 'exact', null]])
  })

  it('trusts the model number when a title did not say the voltage or the kind of tool', () => {
    const source = tool({ model: '290420', isComplete: false, attributes: { chemistry: 'unknown', size: 'unknown' } })
    expect(summary(source, [tool({ model: '290420' })])).toEqual([['R2', 'exact', null]])
  })

  it('sends the pair to a person when the two titles disagree on what the tool is', () => {
    expect(summary(tool({ model: '290420' }), [tool({ model: '290420', attributes: { size: 'drill_driver' } })])).toEqual([['R2', 'exact', 'normalization_conflict']])
  })

  it('sends the pair to a person when a kit and a bare tool share a model number, or a pack count is not known', () => {
    expect(summary(tool({ model: '2904' }), [tool({ model: '2904', attributes: { rechargeable: 'kit' } })])).toEqual([['R2', 'exact', 'normalization_conflict']])
    expect(summary(tool({ upc: '00045242606432' }), [tool({ upc: '00045242606432', attributes: { packCount: null } })])).toEqual([['R1', 'exact', 'normalization_conflict']])
  })

  it('makes two tools of one brand, line and kind a comparable at most: the line holds many tools', () => {
    const [source, target] = [tool({ model: '290420' }), tool({ model: '290320' })]
    expect(attributeRule(source, target)).toBe('R6')
    expect(attributeRule(source, tool({ model: '290320', attributes: { tier: 'unknown' } }))).toBe('R7')
    expect(summary(source, [target])).toEqual([['R6', 'comparable', null]])
  })

  it('compares a DeWalt drill with a Milwaukee drill of the same voltage class as a comparable', () => {
    const dewalt = candidateOf('power_tools', 'dewalt', { ...DRILL, productLine: '20v_max_xr' })
    expect(summary(tool({ model: '290420' }), [dewalt({ model: 'DCD996B' })])).toEqual([['R6', 'comparable', null]])
  })
})

describe('trash bags: one line of one capacity, type and closure is one item', () => {
  it('pairs the same line in the same count as the same item, and in another count as another pack size', () => {
    expect(summary(bag(), [bag()])).toEqual([['R3', 'exact', null]])
    expect(summary(bag(), [bag({ attributes: { packCount: 40 } })])).toEqual([['R4', 'equivalent', null]])
  })

  it('never pairs two capacities, two bag types or two closures', () => {
    expect(summary(bag(), [bag({ attributes: { size: '30_gal' } })])).toEqual([])
    expect(summary(bag(), [bag({ attributes: { chemistry: 'contractor' } })])).toEqual([])
    expect(summary(bag(), [bag({ attributes: { rechargeable: 'flap_tie' } })])).toEqual([])
  })

  it('trusts a barcode when a title left the closure unread, but not when the counts differ', () => {
    expect(summary(bag({ upc: '00012587788393' }), [bag({ upc: '00012587788393', isComplete: false, attributes: { rechargeable: 'unknown' } })])).toEqual([['R1', 'exact', null]])
    expect(summary(bag({ upc: '00012587788393' }), [bag({ upc: '00012587788393', attributes: { packCount: 40 } })])).toEqual([['R1', 'exact', 'normalization_conflict']])
  })
})

describe('batteries keep their strict reading', () => {
  it('still sends a model match with an unknown size to a person', () => {
    const battery = candidateOf(undefined, 'energizer', { ...DRILL, size: 'AA', chemistry: 'alkaline', rechargeable: 'no', packCount: 8, productLine: 'max', tier: 'standard' })
    expect(summary(battery({ model: 'E91BP8' }), [battery({ model: 'E91BP8', attributes: { size: 'unknown' } })])).toEqual([['R2', 'exact', 'normalization_conflict']])
  })
})
