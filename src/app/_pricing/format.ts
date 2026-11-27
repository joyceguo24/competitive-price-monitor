import { cents, formatCents } from '@/core/money/money'

/** How the Compare and Recommendations pages write money, percentages and the price index. */

const BPS_PER_PERCENT = 100
const DECIMALS = 1

/** Basis points as a percentage, with one decimal where it says something: "15%", "33.3%". */
export function percentText(bps: number): string {
  return `${Number((bps / BPS_PER_PERCENT).toFixed(DECIMALS))}%`
}

/** A change in percent: "+11.1%", "-11.1%", and "0%" for one too small to show. */
export function signedPercentText(bps: number): string {
  const shown = Number((bps / BPS_PER_PERCENT).toFixed(DECIMALS))
  if (shown === 0) return '0%'
  return `${shown > 0 ? '+' : ''}${shown}%`
}

/** A price index, where 100 is parity: 10,244 basis points is "102.4". */
export function indexText(bps: number): string {
  return (bps / BPS_PER_PERCENT).toFixed(DECIMALS)
}

export const moneyText = (amountCents: number): string => formatCents(cents(amountCents))

/** A change in money: "+$1.01", "-$10.10", "$0.00". */
export function signedMoneyText(amountCents: number): string {
  return `${amountCents > 0 ? '+' : ''}${moneyText(amountCents)}`
}
