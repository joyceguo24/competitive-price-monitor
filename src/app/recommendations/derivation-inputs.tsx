import Link from 'next/link'
import type { ReactNode } from 'react'
import type { ComparisonRow, PriceReading } from '@/db/queries/comparison-list'
import type { ProfileLabels } from '@/core/profiles/types'
import type { RecommendationDetail } from '@/db/queries/recommendation-list'
import { formatDate, formatDateTime } from '@/lib/format'
import { moneyText, percentText, signedMoneyText, signedPercentText } from '../_pricing/format'
import { exclusionText, packText, POSITION_LABELS } from '../compare/labels'
import { confidenceText, MATCH_TYPE_LABELS, packRatioText } from '../matches/labels'
import { matchesHref } from '../matches/search-params'
import { AVAILABILITY_LABELS } from '../products/labels'
import { PRODUCT_DETAIL_ID, productsHref } from '../products/search-params'
import { competitorNotes, sourceText, strategySettings } from './derivation-text'
import { STRATEGY_TYPE_LABELS } from './labels'

/** What a recommendation was worked out from: the two price readings, the match, the strategy and the cost. */

type Fact = readonly [name: string, value: ReactNode]

export function Facts({ facts }: Readonly<{ facts: readonly Fact[] }>) {
  return (
    <dl className="grid grid-cols-1 gap-x-5 gap-y-1 text-sm sm:grid-cols-[minmax(7.5rem,max-content)_minmax(0,1fr)] sm:gap-y-1.5">
      {facts.map(([name, value]) => (
        <div key={name} className="contents">
          <dt className="text-muted-foreground">{name}</dt>
          <dd className="mb-1.5 break-words sm:mb-0">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

const LINK = 'font-medium text-primary underline-offset-4 hover:underline'

function readingFacts(reading: PriceReading): readonly Fact[] {
  const promotion = reading.isPromo ? ` (a promotion${reading.regularPriceCents === null ? '' : `; regular price ${moneyText(reading.regularPriceCents)}`})` : ''
  return [
    ['Price read', reading.priceCents === null ? 'No price' : `${moneyText(reading.priceCents)}${promotion}`],
    // A price sheet gives a date, not a time.
    ['Read', reading.isDated ? formatDate(reading.observedAt) : formatDateTime(reading.observedAt)],
    ['Store', reading.storeId ?? 'Not recorded'],
    ['Stock', AVAILABILITY_LABELS[reading.availability]],
    ['From', sourceText(reading.source)],
  ]
}

type DetailProps = Readonly<{ detail: RecommendationDetail }>

export function OurReading({ detail }: DetailProps) {
  const { comparison, recommendation } = detail
  if (comparison === null) return <p className="text-sm">The run compared nothing for this product, so no price of ours was taken.</p>
  if (comparison.ours === null) return <p className="text-sm">No price of ours is on record for this run.</p>
  const used = recommendation.currentPriceCents === null ? `Not used: ${exclusionText(comparison.exclusionReason ?? 'self_price_missing').toLowerCase()}` : moneyText(recommendation.currentPriceCents)
  return <Facts facts={[...readingFacts(comparison.ours), ['Taken as our current price', used]]} />
}

const MATCH_STATUS_TEXT: Readonly<Record<string, string>> = { approved: 'approved by a person', auto_accepted: 'accepted without a person' }

function matchText(match: NonNullable<ComparisonRow['match']>): string {
  const status = match.status === null ? '' : (MATCH_STATUS_TEXT[match.status] ?? match.status.replaceAll('_', ' '))
  // A person's approval stands whatever was estimated before it.
  const sureness = match.status === 'approved' || match.confidence === null ? '' : `${confidenceText(match.confidence)} sure, `
  return `${sureness}${status}, as it stood when the run compared`
}

function comparedFacts(comparison: ComparisonRow, units: string): readonly Fact[] {
  if (comparison.competitorEquivPriceCents === null) return []
  const gap = comparison.gapCents === null || comparison.gapBps === null ? [] : ([['Gap', `${signedMoneyText(comparison.gapCents)} (${signedPercentText(comparison.gapBps)}): ${POSITION_LABELS[comparison.position].toLowerCase()}`]] as const)
  return [['For our pack size', `${moneyText(comparison.competitorEquivPriceCents)} ${packRatioText(comparison.match?.packRatioBps ?? null, units)}`.trim()], ...gap]
}

function TheirNotes({ comparison, reasonCode, unit }: Readonly<{ comparison: ComparisonRow; reasonCode: string; unit: string }>) {
  const notes = competitorNotes(comparison, reasonCode, unit)
  if (notes.length === 0) return null
  return (
    <ul className="list-disc pl-5 text-sm">
      {notes.map((note) => (
        <li key={note}>{note}</li>
      ))}
    </ul>
  )
}

type TheirProps = DetailProps &
  Readonly<{
    /** The run's category's words for a unit of a pack. */
    labels: Pick<ProfileLabels, 'unit' | 'units'>
    /** The category's slug for the links to other pages; undefined for the default category. */
    category: string | undefined
  }>

export function TheirReading({ detail, labels, category }: TheirProps) {
  const { comparison, recommendation } = detail
  if (comparison === null) return <p className="text-sm">The run compared nothing for this product.</p>
  if (comparison.match === null) return <p className="text-sm">No accepted match at {comparison.competitorName}.</p>
  const { match, target, theirs } = comparison
  const product: readonly Fact[] =
    target === null
      ? []
      : [
          [
            'Product',
            <>
              <Link href={`${productsHref({ category }, target.id)}#${PRODUCT_DETAIL_ID}`} className={LINK}>
                {target.title}
              </Link>{' '}
              · Item {target.externalId} · {packText(target.packCount)}
            </>,
          ],
        ]
  const matched: Fact = [
    'Match',
    <>
      <Link href={matchesHref({ view: 'all', matchId: match.id, category })} className={LINK}>
        {match.type === null ? 'Match' : MATCH_TYPE_LABELS[match.type]}
      </Link>
      : {matchText(match)}
    </>,
  ]
  return (
    <div className="flex flex-col gap-2">
      <Facts facts={[...product, matched, ...(theirs === null ? [] : readingFacts(theirs)), ...comparedFacts(comparison, labels.units)]} />
      {theirs === null ? <p className="text-sm">No usable price of theirs was read for this run.</p> : null}
      <TheirNotes comparison={comparison} reasonCode={recommendation.reasonCode} unit={labels.unit} />
    </div>
  )
}

export function StrategyFacts({ detail }: DetailProps) {
  const { strategy } = detail
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm">
        {strategy.name}: {STRATEGY_TYPE_LABELS[strategy.strategyType].toLowerCase()}.{strategy.isActive ? '' : ' This version is no longer in use.'}
      </p>
      {strategy.params === null ? <p className="text-sm">The settings of this strategy version could not be read.</p> : <Facts facts={strategySettings(strategy.strategyType, strategy.params)} />}
    </div>
  )
}

export function CostFacts({ detail }: DetailProps) {
  const { recommendation, cost } = detail
  if (recommendation.unitCostCents === null) return <p className="text-sm">No cost was on file for the product when the run priced it, so its margin floor could not be checked.</p>
  const floor = recommendation.constraints?.floor_price_cents ?? null
  const facts: readonly Fact[] = [
    ['Unit cost used', moneyText(recommendation.unitCostCents)],
    ...(floor === null ? [] : ([['Lowest price the margin floor allows', moneyText(floor)]] as const)),
    ...(recommendation.marginBeforeBps === null ? [] : ([['Margin at the current price', percentText(recommendation.marginBeforeBps)]] as const)),
    ...(recommendation.marginAfterBps === null ? [] : ([['Margin at the recommended price', percentText(recommendation.marginAfterBps)]] as const)),
    ...(cost === null
      ? []
      : ([
          ['Weekly units', String(cost.weeklyUnits)],
          ['On file since', `${formatDate(cost.generatedAt)}, worked out from a first price of ${moneyText(cost.basisPriceCents)}`],
        ] as const)),
  ]
  return (
    <div className="flex flex-col gap-2">
      <Facts facts={facts} />
      {cost !== null && cost.unitCostCents !== recommendation.unitCostCents ? (
        <p className="text-sm">The cost on file is now {moneyText(cost.unitCostCents)}: it was changed after this run priced the product.</p>
      ) : null}
    </div>
  )
}
