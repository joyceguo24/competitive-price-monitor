import { describe, expect, it } from 'vitest'
import { strategyNotes } from './strategy-notes'

/** A strategy as seeded: it acts on the same item only. */
const NONE = { floor_corrections: 0, other_pack_moves: 0, reasons: {}, actsOn: ['exact'] } as const

describe('strategy notes', () => {
  it('says nothing when the counts need no comment', () => {
    expect(strategyNotes(NONE, 'cell')).toEqual([])
    expect(strategyNotes({ ...NONE, reasons: { match_competitor: 12, no_match: 3, within_dead_band: 4, match_type_not_allowed: 0 } }, 'cell')).toEqual([])
  })

  it('says how many prices are raised to the margin floor', () => {
    expect(strategyNotes({ ...NONE, floor_corrections: 1 }, 'cell')).toEqual(['1 price is below the margin floor now and raised to it.'])
    expect(strategyNotes({ ...NONE, floor_corrections: 6 }, 'cell')).toEqual(['6 prices are below the margin floor now and raised to it.'])
  })

  it('says how many changes rest on another pack size, under a strategy that acts on one', () => {
    const wider = { ...NONE, actsOn: ['exact', 'equivalent'] } as const
    expect(strategyNotes({ ...wider, other_pack_moves: 1 }, 'cell')).toEqual(['1 change rests on a match with another pack size, where the price of a cell differs by pack size alone.'])
    expect(strategyNotes({ ...wider, other_pack_moves: 17 }, 'cell')).toEqual(['17 changes rest on a match with another pack size, where the price of a cell differs by pack size alone.'])
  })

  it('says how many prices hold because the strategy does not act on their only match, and names the kinds it leaves alone', () => {
    expect(strategyNotes({ ...NONE, reasons: { match_type_not_allowed: 1 } }, 'cell')).toEqual(['1 price holds because its only match is another pack size or a comparable product, which this strategy does not act on.'])
    expect(strategyNotes({ ...NONE, reasons: { match_type_not_allowed: 26 } }, 'cell')).toEqual(['26 prices hold because their only match is another pack size or a comparable product, which this strategy does not act on.'])
    // A version that acts on another pack size leaves only the comparable products alone.
    expect(strategyNotes({ ...NONE, actsOn: ['exact', 'equivalent'], reasons: { match_type_not_allowed: 6 } }, 'cell')).toEqual(['6 prices hold because their only match is a comparable product, which this strategy does not act on.'])
  })

  it('names no kind when it cannot tell which the strategy leaves alone', () => {
    const generic = ['2 prices hold because their only match is of a kind this strategy does not act on.']
    // The strategy is gone, or its settings cannot be read.
    expect(strategyNotes({ ...NONE, actsOn: null, reasons: { match_type_not_allowed: 2 } }, 'cell')).toEqual(generic)
    expect(strategyNotes({ ...NONE, actsOn: ['exact', 'equivalent', 'comparable'], reasons: { match_type_not_allowed: 2 } }, 'cell')).toEqual(generic)
  })

  it('says how many prices hold on a competitor price in doubt', () => {
    expect(strategyNotes({ ...NONE, reasons: { competitor_price_in_doubt: 1 } }, 'cell')).toEqual(['1 price holds because the competitor’s price is in doubt: it stands apart from another pack size, and its stock is not shown.'])
    expect(strategyNotes({ ...NONE, reasons: { competitor_price_in_doubt: 2 } }, 'cell')).toEqual(['2 prices hold because the competitor’s price is in doubt: it stands apart from another pack size, and its stock is not shown.'])
  })

  it('speaks of the unit of the run’s category, with its article', () => {
    const wider = { ...NONE, actsOn: ['exact', 'equivalent'], other_pack_moves: 2 } as const
    expect(strategyNotes(wider, 'bag')).toEqual(['2 changes rest on a match with another pack size, where the price of a bag differs by pack size alone.'])
    expect(strategyNotes(wider, 'item')).toEqual(['2 changes rest on a match with another pack size, where the price of an item differs by pack size alone.'])
  })

  it('gives the notes in one order: the floor, the changes, then the holds', () => {
    const notes = strategyNotes({ floor_corrections: 2, other_pack_moves: 3, actsOn: ['exact', 'equivalent'], reasons: { competitor_price_in_doubt: 1, match_type_not_allowed: 4 } }, 'cell')
    expect(notes.map((note) => note.split(' ').slice(0, 3).join(' '))).toEqual(['2 prices are', '3 changes rest', '4 prices hold', '1 price holds'])
  })
})
