import { TriangleAlert } from 'lucide-react'
import Link from 'next/link'
import { Badge } from '@/components/ui/badge'
import { Callout } from '@/components/ui/callout'
import { cardClass } from '@/components/ui/card'
import { divideRounded } from '@/core/money/money'
import type { MatchRow, MatchSide } from '@/db/queries/match-list'
import { formatDateTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import { SimulatedBadge } from '../_pricing/simulated'
import type { SlotName } from '@/core/profiles/types'
import { withArticle } from '../_profiles/articles'
import { labelsFor, perPackText } from '../_profiles/labels'
import { moneyText, packCountText, TIER_LABELS } from '../products/labels'
import { PRODUCT_DETAIL_ID, productsHref } from '../products/search-params'
import { basisChangeText, confidenceBadgeText, confidenceText, MATCH_TYPE_LABELS, packRatioText, reviewReasonText, ruleText, statusText } from './labels'
import { ReviewForm } from './review-form'
import { MATCH_STATUS_TONES, matchTypeTone } from './tones'

type AttributeRow = Readonly<{ name: string; ours: string; theirs: string; differs: boolean }>

const UNKNOWN = 'Unknown'
const attribute = (name: string, ours: string, theirs: string): AttributeRow => ({ name, ours, theirs, differs: ours !== UNKNOWN && theirs !== UNKNOWN && ours !== theirs })

/** "$10.98 ($1.37 a cell)", or why there is no figure. */
function priceText(side: MatchSide): string {
  if (side.priceCents === null) return 'No price shown'
  const count = side.values.pack_count
  const unit = labelsFor(side.profile).unit
  const perUnit = count === null || count <= 1 ? '' : ` (${moneyText(divideRounded(side.priceCents, count, 'half_away_from_zero'))} ${withArticle(unit)})`
  return `${moneyText(side.priceCents)}${perUnit}`
}

function rowsOf({ source, target }: Pick<MatchRow, 'source' | 'target'>): readonly AttributeRow[] {
  const [ours, theirs] = [source.values, target.values]
  const labels = labelsFor(source.profile)
  const slot = (name: SlotName): AttributeRow => attribute(labels.slots[name], labels.value(name, ours[name]), labels.value(name, theirs[name]))
  return [
    attribute('Brand', ours.brand ?? UNKNOWN, theirs.brand ?? UNKNOWN),
    slot('size'),
    slot('chemistry'),
    slot('rechargeable'),
    attribute(perPackText(labels), packCountText(ours.pack_count), packCountText(theirs.pack_count)),
    attribute('Product line', ours.product_line ?? UNKNOWN, theirs.product_line ?? UNKNOWN),
    attribute('Tier', TIER_LABELS[ours.tier], TIER_LABELS[theirs.tier]),
    attribute('Model', ours.model ?? UNKNOWN, theirs.model ?? UNKNOWN),
    attribute('Barcode', ours.upc ?? UNKNOWN, theirs.upc ?? UNKNOWN),
    { name: 'Latest price', ours: priceText(source), theirs: priceText(target), differs: false },
  ]
}

/** The category's slug for the links to the Products page; undefined for the default category. */
type InCategory = Readonly<{ category: string | undefined }>

function SideHeading({ side, category }: Readonly<{ side: MatchSide }> & InCategory) {
  return (
    <th scope="col" className="px-2 py-2 align-top font-normal break-words">
      <span className="block text-xs text-muted-foreground">
        {side.retailerName}, item {side.externalId}
      </span>
      <Link href={`${productsHref({ category }, side.productId)}#${PRODUCT_DETAIL_ID}`} className="font-semibold text-foreground underline-offset-4 hover:text-primary hover:underline">
        {side.title}
      </Link>
      {side.isSimulated || side.isDelisted ? (
        <span className="mt-1 flex flex-wrap gap-1">
          {side.isSimulated ? <SimulatedBadge className="ml-0" /> : null}
          {side.isDelisted ? (
            <Badge tone="warning" size="sm">
              No longer listed
            </Badge>
          ) : null}
        </span>
      ) : null}
    </th>
  )
}

function Comparison({ match, category }: Readonly<{ match: MatchRow }> & InCategory) {
  return (
    <table className="w-full table-fixed text-left text-sm">
      <caption className="sr-only">Our product beside the competitor&apos;s, attribute by attribute</caption>
      <colgroup>
        <col className="w-[24%] sm:w-[20%]" />
        <col />
        <col />
        <col className="w-10 sm:w-24" />
      </colgroup>
      <thead>
        <tr>
          <td />
          <SideHeading side={match.source} category={category} />
          <SideHeading side={match.target} category={category} />
          <td />
        </tr>
      </thead>
      <tbody>
        {rowsOf(match).map((row) => (
          <tr key={row.name} className={cn('border-t border-border/70', row.differs && 'bg-warning-bg')}>
            <th scope="row" className="py-2 pr-2 align-top text-xs font-medium text-muted-foreground sm:text-sm">
              {row.name}
            </th>
            <td className="px-2 py-2 align-top break-words">{row.ours}</td>
            <td className="px-2 py-2 align-top break-words">{row.theirs}</td>
            <td className="py-2 pl-1 align-top">
              {row.differs ? (
                <Badge tone="warning" size="sm">
                  <TriangleAlert aria-hidden="true" />
                  <span className="max-sm:sr-only">Differs</span>
                </Badge>
              ) : (
                ''
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** For a decided pair that a later run flagged: what changed since the decision. */
function ChangesSince({ match }: Readonly<{ match: MatchRow }>) {
  if (!match.needsRecheck) return null
  return (
    <Callout tone="warning" role="note" title={`Look at this again: a product changed after this pair was ${match.status === 'approved' ? 'approved' : 'rejected'}.`}>
      {match.changes.length === 0 ? (
        <p>The values have since gone back to what they were. Decide again to clear this.</p>
      ) : (
        <ul className="mt-1 list-disc pl-5">
          {match.changes.map((change) => {
            const [was, now] = [basisChangeText(change.field, change.was, match.source.profile), basisChangeText(change.field, change.now, match.source.profile)]
            return (
              <li key={`${change.side}-${change.field}`}>
                {change.side === 'source' ? match.source.retailerName : match.target.retailerName}: {was.name} was {was.value}, now {now.value}
              </li>
            )
          })}
        </ul>
      )}
    </Callout>
  )
}

function Line({ label, children }: Readonly<{ label: string; children: React.ReactNode }>) {
  return (
    <p>
      <span className="font-medium text-muted-foreground">{label}: </span>
      {children}
    </p>
  )
}

function Evidence({ match }: Readonly<{ match: MatchRow }>) {
  const { verdict } = match
  return (
    <div className="flex flex-col gap-1.5 border-l-[3px] border-rule bg-muted px-3.5 py-2.5 text-sm">
      <Line label="Why paired">
        {match.rule === null ? 'The stored evidence for this pair cannot be read.' : ruleText(match.rule, match.source.profile)} {packRatioText(match.packRatioBps, labelsFor(match.source.profile).units)}
      </Line>
      {match.reviewReason === null ? null : <Line label="Why it needs a person">{reviewReasonText(match.reviewReason, match.source.profile)}</Line>}
      {verdict === null ? null : (
        <div>
          <Line label="The adjudicator said">
            {verdict.relationship === 'not_match' ? 'not a match' : MATCH_TYPE_LABELS[verdict.relationship].toLowerCase()}, {confidenceText(verdict.confidence)} sure. {verdict.rationale}
          </Line>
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
        <Line label="Decided">
          {formatDateTime(match.reviewedAt)}
          {match.reviewNote === null ? '' : `. Note: ${match.reviewNote}`}
        </Line>
      )}
    </div>
  )
}

export function MatchCard({ match, category }: Readonly<{ match: MatchRow }> & InCategory) {
  const headingId = `match-${match.id}-heading`
  const pairName = `${match.source.title} and ${match.target.title}`
  const sure = confidenceBadgeText(match)
  return (
    <article id={`match-${match.id}`} aria-labelledby={headingId} className={cn(cardClass, 'scroll-mt-20 overflow-hidden')}>
      <h2 id={headingId} className="flex flex-wrap items-center gap-2 border-b px-4 py-3 text-sm font-semibold">
        <span className="sr-only">{pairName}: </span>
        <Badge tone={matchTypeTone(match.matchType)} size="md">
          {MATCH_TYPE_LABELS[match.matchType]}
        </Badge>
        <Badge tone={MATCH_STATUS_TONES[match.status]}>{statusText(match)}</Badge>
        {sure === '' ? null : <Badge tone="outline">{sure}</Badge>}
        {match.needsRecheck ? <Badge tone="warning">Look again</Badge> : null}
      </h2>
      <div className="flex flex-col gap-4 px-4 py-4">
        <ChangesSince match={match} />
        <Comparison match={match} category={category} />
        <Evidence match={match} />
      </div>
      <div className="border-t bg-muted/30 px-4 py-3">
        {match.status === 'superseded' ? (
          <p className="text-sm text-muted-foreground">The matching no longer pairs these two products, so there is nothing to decide.</p>
        ) : (
          <ReviewForm match={{ id: match.id, updatedAt: match.updatedAt, basisKey: match.basisKey, matchType: match.matchType }} pairName={pairName} />
        )}
      </div>
    </article>
  )
}
