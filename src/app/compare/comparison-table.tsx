import Link from 'next/link'
import type { ComparisonRow } from '@/db/queries/comparison-list'
import { moneyText, signedMoneyText, signedPercentText } from '../_pricing/format'
import { SimulatedBadge } from '../_pricing/simulated'
import { MATCH_TYPE_LABELS } from '../matches/labels'
import { matchesHref } from '../matches/search-params'
import { PRODUCT_DETAIL_ID, productsHref } from '../products/search-params'
import { COMPARISON_FLAG_LABELS, exclusionText, packText, POSITION_LABELS } from './labels'

const CELL = 'py-1.5 pr-4 align-top'
const MONEY = `${CELL} whitespace-nowrap tabular-nums`
const BADGE = 'mr-1 inline-block rounded border px-1 text-xs'
const productHref = (productId: number): string => `${productsHref({}, productId)}#${PRODUCT_DETAIL_ID}`

function OurProduct({ row }: Readonly<{ row: ComparisonRow }>) {
  return (
    <th scope="row" className={`${CELL} font-normal`}>
      <Link href={productHref(row.product.id)} className="underline-offset-4 hover:underline">
        {row.product.title}
      </Link>
      {row.product.isSimulated ? <SimulatedBadge /> : null}
      <span className="block text-xs text-muted-foreground">
        Item {row.product.externalId} · {packText(row.product.packCount)}
      </span>
    </th>
  )
}

function TheirProduct({ row }: Readonly<{ row: ComparisonRow }>) {
  if (row.match === null) return <td className={`${CELL} text-muted-foreground`}>None</td>
  return (
    <td className={CELL}>
      {row.target === null ? (
        <span className="text-muted-foreground">The matched product is no longer on file</span>
      ) : (
        <Link href={productHref(row.target.id)} className="underline-offset-4 hover:underline">
          {row.target.title}
        </Link>
      )}
      <span className="block text-xs text-muted-foreground">
        {row.target === null ? '' : `${packText(row.target.packCount)} · `}
        <Link href={matchesHref({ view: 'all', matchId: row.match.id })} className="underline underline-offset-4">
          {row.match.type === null ? 'Match' : MATCH_TYPE_LABELS[row.match.type]}
        </Link>
      </span>
    </td>
  )
}

function TheirPrice({ row }: Readonly<{ row: ComparisonRow }>) {
  const regular = row.details?.competitor_regular_price_cents ?? null
  return (
    <td className={MONEY}>
      {row.competitorPriceCents === null ? '' : moneyText(row.competitorPriceCents)}
      {regular === null ? null : <span className="block text-xs text-muted-foreground">was {moneyText(regular)}</span>}
    </td>
  )
}

function Gap({ row }: Readonly<{ row: ComparisonRow }>) {
  if (row.gapCents === null || row.gapBps === null) return <td className={MONEY} />
  return (
    <td className={MONEY}>
      {signedMoneyText(row.gapCents)}
      <span className="block text-xs text-muted-foreground">{signedPercentText(row.gapBps)}</span>
    </td>
  )
}

/** Where we stand for a counted row; why the row is not counted otherwise. */
function Standing({ row }: Readonly<{ row: ComparisonRow }>) {
  const flags = row.details?.flags ?? []
  return (
    <td className="py-1.5 align-top">
      {row.exclusionReason === null ? POSITION_LABELS[row.position] : exclusionText(row.exclusionReason)}
      {flags.length === 0 ? null : (
        <span className="mt-1 block">
          {flags.map((flag) => (
            <span key={flag} className={BADGE}>
              {COMPARISON_FLAG_LABELS[flag]}
            </span>
          ))}
        </span>
      )}
    </td>
  )
}

export function ComparisonTable({ rows }: Readonly<{ rows: readonly ComparisonRow[] }>) {
  return (
    <table className="w-full text-left text-sm">
      <caption className="sr-only">Our products against the competitor&apos;s price for the same pack size</caption>
      <thead className="text-muted-foreground">
        <tr>
          <th className="py-1 pr-4 font-normal">Our product</th>
          <th className="py-1 pr-4 font-normal">Their product</th>
          <th className="py-1 pr-4 font-normal">Our price</th>
          <th className="py-1 pr-4 font-normal">Their price</th>
          <th className="py-1 pr-4 font-normal">Theirs for our pack</th>
          <th className="py-1 pr-4 font-normal">Gap</th>
          <th className="py-1 font-normal">Standing</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id} className="border-t">
            <OurProduct row={row} />
            <TheirProduct row={row} />
            <td className={MONEY}>{row.selfPriceCents === null ? '' : moneyText(row.selfPriceCents)}</td>
            <TheirPrice row={row} />
            <td className={MONEY}>{row.competitorEquivPriceCents === null ? '' : moneyText(row.competitorEquivPriceCents)}</td>
            <Gap row={row} />
            <Standing row={row} />
          </tr>
        ))}
      </tbody>
    </table>
  )
}
