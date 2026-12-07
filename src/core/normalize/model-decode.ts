import type { KnownChemistry, KnownSize } from './types'

/**
 * What a manufacturer's model number says by itself. Some makers put the
 * cell type in the first characters: an Energizer E91 is an alkaline AA
 * whatever the pack. This is the lowest-precedence source: it fills a size
 * or chemistry the title left out ("HDX 9V 12-Pack PDQ") and never overrides
 * one. Each prefix here was checked against collected products whose title
 * states the same size and chemistry.
 */

export type ModelDecoded = Readonly<{ size: KnownSize; chemistry: KnownChemistry }>

const decoded = (size: KnownSize, chemistry: KnownChemistry): ModelDecoded => ({ size, chemistry })

const PREFIXES: Readonly<Record<string, Readonly<Record<string, ModelDecoded>>>> = {
  energizer: {
    E91: decoded('AA', 'alkaline'),
    E92: decoded('AAA', 'alkaline'),
    E93: decoded('C', 'alkaline'),
    E95: decoded('D', 'alkaline'),
    '522': decoded('9V', 'alkaline'),
    L91: decoded('AA', 'lithium_primary'),
    L92: decoded('AAA', 'lithium_primary'),
    // Checked against Fleet Farm's descriptions of 4 December 2026 ("These alkaline batteries", "N 1.5V Alkaline",
    // "Energizer Ultimate Lithium 9 volt") and Home Depot's "Ultimate Lithium 9V Batteries", model L522BP2.
    E96: decoded('AAAA', 'alkaline'),
    E90: decoded('N', 'alkaline'),
    L522: decoded('9V', 'lithium_primary'),
    NH15: decoded('AA', 'nimh'),
    NH12: decoded('AAA', 'nimh'),
  },
  rayovac: { '815': decoded('AA', 'alkaline'), '824': decoded('AAA', 'alkaline') },
  hdx: { '7151': decoded('AA', 'alkaline'), '7171': decoded('AAA', 'alkaline'), '7181': decoded('9V', 'alkaline'), '7111': decoded('D', 'alkaline') },
}

const DIGIT = /\d/

/** The prefix must end the number part: 7151-60PDQ is an AA, 7151712032 is not. */
export function decodeModel(brandKey: string | null, modelRaw: string | null): ModelDecoded | null {
  const prefixes = brandKey === null ? undefined : PREFIXES[brandKey]
  if (prefixes === undefined || modelRaw === null) return null
  const model = modelRaw.trim().toUpperCase()
  const prefix = Object.keys(prefixes).find((candidate) => model.startsWith(candidate) && !DIGIT.test(model.charAt(candidate.length)))
  return prefix === undefined ? null : (prefixes[prefix] ?? null)
}
