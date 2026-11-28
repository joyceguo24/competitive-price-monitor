import Link from 'next/link'
import type { RecommendationRow, RecommendationSort } from '@/db/queries/recommendation-list'
import { moneyText, percentText, signedMoneyText } from '../_pricing/format'
import { SimulatedBadge } from '../_pricing/simulated'
import { packText } from '../compare/labels'
import { ACTION_LABELS, FLAG_LABELS, reasonText, STEP_LABELS } from './labels'
import { RECOMMENDATION_DETAIL_ID, recommendationsHref, type RecommendationsView } from './search-params'

const CELL = 'py-1.5 pr-4 align-top'
const MONEY = `${CELL} whitespace-nowrap tabular-nums`
const HEAD = 'py-1 pr-4 align-bottom font-normal'
const BADGE = 'mr-1 mt-0.5 inline-block rounded border px-1 text-xs'
/** The two columns of running text share what the columns of figures leave. */
const PRODUCT_WIDTH = 'w-[24%]'
const CONSTRAINTS_WIDTH = 'w-[26%]'

/** The direction each order runs in, for assistive technology. The two by size put the largest first whatever its sign, which is neither up nor down. */
const SORT_DIRECTION: Readonly<Record<RecommendationSort, 'ascending' | 'other'>> = { effect: 'other', change: 'other', margin: 'ascending', title: 'ascending' }

type HeadProps = Readonly<{ label: string; sort: RecommendationSort; view: RecommendationsView; isSimulated?: boolean; width?: string }>

/** A column heading that orders the table by its column. */
function SortableHead({ label, sort, view, isSimulated = false, width = '' }: HeadProps) {
  const isCurrent = view.sort === sort
  return (
    <th className={`${HEAD} ${width}`.trim()} aria-sort={isCurrent ? SORT_DIRECTION[sort] : undefined}>
      <Link href={recommendationsHref({ ...view, sort, page: 1, openId: undefined })} className={isCurrent ? 'font-medium text-foreground underline underline-offset-4' : 'underline underline-offset-4'}>
        {label}
      </Link>
      {isSimulated ? <SimulatedBadge /> : null}
    </th>
  )
}

function Recommended({ row }: Readonly<{ row: RecommendationRow }>) {
  if (row.recommendedPriceCents === null) return <td className={MONEY} />
  const change = row.currentPriceCents === null ? null : row.recommendedPriceCents - row.currentPriceCents
  return (
    <td className={MONEY}>
      {moneyText(row.recommendedPriceCents)}
      {change === null || change === 0 ? null : <span className="block text-xs text-muted-foreground">{signedMoneyText(change)}</span>}
    </td>
  )
}

function Margin({ row }: Readonly<{ row: RecommendationRow }>) {
  // Without a cost there is no margin; with a cost but no usable price of ours there is none either, and the Action column says why.
  if (row.marginBeforeBps === null) return <td className={`${CELL} text-muted-foreground`}>{row.unitCostCents === null ? 'No cost on file' : ''}</td>
  return (
    <td className={MONEY}>
      {percentText(row.marginBeforeBps)}
      {row.marginAfterBps === null || row.marginAfterBps === row.marginBeforeBps ? '' : ` → ${percentText(row.marginAfterBps)}`}
    </td>
  )
}

/** Every constraint that changed the number, in the order applied, then what a reader should know. */
function Constraints({ row }: Readonly<{ row: RecommendationRow }>) {
  const { constraints } = row
  if (constraints === null) return <td className="py-1.5 align-top text-muted-foreground">Could not be read</td>
  return (
    <td className="py-1.5 align-top">
      {constraints.steps.map((step) => (
        <span key={`${step.code}-${step.before_cents}`} className="block">
          {STEP_LABELS[step.code]}:{' '}
          <span className="whitespace-nowrap tabular-nums">
            {moneyText(step.before_cents)} → {moneyText(step.after_cents)}
          </span>
        </span>
      ))}
      {constraints.flags.map((flag) => (
        <span key={flag} className={BADGE}>
          {FLAG_LABELS[flag]}
        </span>
      ))}
    </td>
  )
}

type TableProps = Readonly<{ rows: readonly RecommendationRow[]; view: RecommendationsView; openId: number | undefined }>

export function RecommendationTable({ rows, view, openId }: TableProps) {
  return (
    <table className="w-full text-left text-sm">
      <caption className="sr-only">Recommended prices under the chosen strategy. A heading link orders the table by its column.</caption>
      <thead className="text-muted-foreground">
        <tr>
          <SortableHead label="Product" sort="title" view={view} width={PRODUCT_WIDTH} />
          <th className={HEAD}>Current</th>
          <th className={HEAD}>Competitor, for our pack</th>
          <SortableHead label="Recommended" sort="change" view={view} />
          <th className={HEAD}>Action</th>
          <SortableHead label="Margin before and after" sort="margin" view={view} isSimulated />
          <SortableHead label="Weekly margin" sort="effect" view={view} isSimulated />
          <th className={`py-1 align-bottom font-normal ${CONSTRAINTS_WIDTH}`}>Constraints applied</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id} className="border-t" aria-current={row.id === openId ? 'true' : undefined}>
            <th scope="row" className={`${CELL} font-normal`}>
              <Link href={`${recommendationsHref({ ...view, openId: row.id })}#${RECOMMENDATION_DETAIL_ID}`} className="underline-offset-4 hover:underline">
                {row.product.title}
              </Link>
              {row.product.isSimulated ? <SimulatedBadge /> : null}
              <span className="block text-xs text-muted-foreground">
                Item {row.product.externalId} · {packText(row.product.packCount)}
              </span>
            </th>
            <td className={MONEY}>{row.currentPriceCents === null ? '' : moneyText(row.currentPriceCents)}</td>
            <td className={MONEY}>{row.competitorEquivPriceCents === null ? '' : moneyText(row.competitorEquivPriceCents)}</td>
            <Recommended row={row} />
            <td className={CELL}>
              {ACTION_LABELS[row.action]}
              <span className="block text-xs text-muted-foreground">{reasonText(row.reasonCode, row.matchType)}</span>
            </td>
            <Margin row={row} />
            <td className={MONEY}>{row.estWeeklyMarginDeltaCents === null ? '' : signedMoneyText(row.estWeeklyMarginDeltaCents)}</td>
            <Constraints row={row} />
          </tr>
        ))}
      </tbody>
    </table>
  )
}
