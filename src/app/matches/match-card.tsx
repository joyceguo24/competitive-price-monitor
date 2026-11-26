import Link from 'next/link'
import { divideRounded } from '@/core/money/money'
import type { MatchRow, MatchSide } from '@/db/queries/match-list'
import { formatDateTime } from '@/lib/format'
import { CHEMISTRY_LABELS, moneyText, packCountText, RECHARGEABLE_LABELS, sizeText, TIER_LABELS } from '../products/labels'
import { BASIS_FIELD_LABELS, confidenceText, MATCH_TYPE_LABELS, packRatioText, reviewReasonText, RULE_TEXT, statusText } from './labels'
import { ReviewForm } from './review-form'

const BADGE = 'ml-2 rounded border px-1 text-xs font-normal'
const CELL = 'py-1 pr-4 align-top'

type AttributeRow = Readonly<{ name: string; ours: string; theirs: string; differs: boolean }>

const UNKNOWN = 'Unknown'
const attribute = (name: string, ours: string, theirs: string): AttributeRow => ({ name, ours, theirs, differs: ours !== UNKNOWN && theirs !== UNKNOWN && ours !== theirs })

/** "$10.98 ($1.37 a cell)", or why there is no figure. */
function priceText(side: MatchSide): string {
  if (side.priceCents === null) return 'No price shown'
  const count = side.values.pack_count
  const perCell = count === null || count <= 1 ? '' : ` (${moneyText(divideRounded(side.priceCents, count, 'half_away_from_zero'))} a cell)`
  return `${moneyText(side.priceCents)}${perCell}`
}

function rowsOf({ source, target }: Pick<MatchRow, 'source' | 'target'>): readonly AttributeRow[] {
  const [ours, theirs] = [source.values, target.values]
  return [
    attribute('Brand', ours.brand ?? UNKNOWN, theirs.brand ?? UNKNOWN),
    attribute('Size', sizeText(ours.size), sizeText(theirs.size)),
    attribute('Chemistry', CHEMISTRY_LABELS[ours.chemistry], CHEMISTRY_LABELS[theirs.chemistry]),
    attribute('Rechargeable', RECHARGEABLE_LABELS[ours.rechargeable], RECHARGEABLE_LABELS[theirs.rechargeable]),
    attribute('Cells per pack', packCountText(ours.pack_count), packCountText(theirs.pack_count)),
    attribute('Product line', ours.product_line ?? UNKNOWN, theirs.product_line ?? UNKNOWN),
    attribute('Tier', TIER_LABELS[ours.tier], TIER_LABELS[theirs.tier]),
    attribute('Model', ours.model ?? UNKNOWN, theirs.model ?? UNKNOWN),
    attribute('Barcode', ours.upc ?? UNKNOWN, theirs.upc ?? UNKNOWN),
    { name: 'Latest price', ours: priceText(source), theirs: priceText(target), differs: false },
  ]
}

function SideHeading({ side }: Readonly<{ side: MatchSide }>) {
  return (
    <th scope="col" className="w-2/5 py-1 pr-4 align-top font-normal">
      <span className="block text-xs text-muted-foreground">
        {side.retailerName}, item {side.externalId}
      </span>
      <Link href={`/products?product=${side.productId}#product-detail`} className="font-medium underline-offset-4 hover:underline">
        {side.title}
      </Link>
      {side.isSimulated ? <span className={BADGE}>Simulated</span> : null}
      {side.isDelisted ? <span className={BADGE}>No longer listed</span> : null}
    </th>
  )
}

function Comparison({ match }: Readonly<{ match: MatchRow }>) {
  return (
    <table className="w-full text-left text-sm">
      <caption className="sr-only">Our product beside the competitor&apos;s, attribute by attribute</caption>
      <thead>
        <tr>
          <td />
          <SideHeading side={match.source} />
          <SideHeading side={match.target} />
          <td />
        </tr>
      </thead>
      <tbody>
        {rowsOf(match).map((row) => (
          <tr key={row.name} className="border-t">
            <th scope="row" className={`${CELL} font-normal text-muted-foreground`}>
              {row.name}
            </th>
            <td className={CELL}>{row.ours}</td>
            <td className={CELL}>{row.theirs}</td>
            <td className="py-1 align-top text-xs">{row.differs ? 'Differs' : ''}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

const valueText = (value: string | number | null): string => (value === null ? 'unknown' : String(value))

/** For a decided pair that a later run flagged: what changed since the decision. */
function ChangesSince({ match }: Readonly<{ match: MatchRow }>) {
  if (!match.needsRecheck) return null
  return (
    <div role="note" className="rounded-md border border-dashed p-3 text-sm">
      <p className="font-medium">Look at this again: a product changed after this pair was {match.status === 'approved' ? 'approved' : 'rejected'}.</p>
      {match.changes.length === 0 ? (
        <p className="text-muted-foreground">The values have since gone back to what they were. Decide again to clear this.</p>
      ) : (
        <ul className="mt-1 list-disc pl-5">
          {match.changes.map((change) => (
            <li key={`${change.side}-${change.field}`}>
              {change.side === 'source' ? match.source.retailerName : match.target.retailerName}: {BASIS_FIELD_LABELS[change.field]} was {valueText(change.was)}, now {valueText(change.now)}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Evidence({ match }: Readonly<{ match: MatchRow }>) {
  const { verdict } = match
  return (
    <div className="flex flex-col gap-1 text-sm">
      <p>
        <span className="text-muted-foreground">Why paired: </span>
        {match.rule === null ? 'The stored evidence for this pair cannot be read.' : RULE_TEXT[match.rule]} {packRatioText(match.packRatioBps)}
      </p>
      {match.reviewReason === null ? null : (
        <p>
          <span className="text-muted-foreground">Why it needs a person: </span>
          {reviewReasonText(match.reviewReason)}
        </p>
      )}
      {verdict === null ? null : (
        <div>
          <p>
            <span className="text-muted-foreground">The adjudicator said: </span>
            {verdict.relationship === 'not_match' ? 'not a match' : MATCH_TYPE_LABELS[verdict.relationship].toLowerCase()}, {confidenceText(verdict.confidence)} sure. {verdict.rationale}
          </p>
          {verdict.differences.length === 0 ? null : (
            <ul className="list-disc pl-5 text-muted-foreground">
              {verdict.differences.map((difference) => (
                <li key={difference}>{difference}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {match.reviewedAt === null ? null : (
        <p>
          <span className="text-muted-foreground">Decided: </span>
          {formatDateTime(match.reviewedAt)}
          {match.reviewNote === null ? '' : `. Note: ${match.reviewNote}`}
        </p>
      )}
    </div>
  )
}

export function MatchCard({ match }: Readonly<{ match: MatchRow }>) {
  const headingId = `match-${match.id}-heading`
  const pairName = `${match.source.title} and ${match.target.title}`
  return (
    <article id={`match-${match.id}`} aria-labelledby={headingId} className="flex scroll-mt-4 flex-col gap-3 rounded-lg border p-4">
      <h2 id={headingId} className="text-sm font-medium">
        <span className="sr-only">{pairName}: </span>
        {MATCH_TYPE_LABELS[match.matchType]}
        <span className={BADGE}>{statusText(match)}</span>
        {match.status === 'needs_review' && match.matchType === 'undetermined' ? null : <span className={BADGE}>{confidenceText(match.confidence)} sure</span>}
        {match.needsRecheck ? <span className={BADGE}>Look again</span> : null}
      </h2>
      <ChangesSince match={match} />
      <Comparison match={match} />
      <Evidence match={match} />
      {match.status === 'superseded' ? (
        <p className="text-sm text-muted-foreground">The matching no longer pairs these two products, so there is nothing to decide.</p>
      ) : (
        <ReviewForm match={{ id: match.id, updatedAt: match.updatedAt, basisKey: match.basisKey, matchType: match.matchType }} pairName={pairName} />
      )}
    </article>
  )
}
