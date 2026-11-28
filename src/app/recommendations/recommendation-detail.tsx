import Link from 'next/link'
import type { ReactNode } from 'react'
import type { RecommendationDetail } from '@/db/queries/recommendation-list'
import { moneyText } from '../_pricing/format'
import { SimulatedBadge } from '../_pricing/simulated'
import { packText } from '../compare/labels'
import { PRODUCT_DETAIL_ID, productsHref } from '../products/search-params'
import { CostFacts, OurReading, StrategyFacts, TheirReading } from './derivation-inputs'
import { changeText, outcomeText, weeklyEffectText } from './derivation-text'
import { FLAG_LABELS, reasonText, STATUS_LABELS, STEP_LABELS } from './labels'
import { RECOMMENDATION_DETAIL_ID, recommendationsHref, type RecommendationsView } from './search-params'

type DetailProps = Readonly<{ detail: RecommendationDetail }>

function Part({ title, isSimulated = false, children }: Readonly<{ title: string; isSimulated?: boolean; children: ReactNode }>) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">
        {title}
        {isSimulated ? <SimulatedBadge /> : null}
      </h3>
      {children}
    </section>
  )
}

/** From the strategy's aim to the recommended price: every constraint that changed the number, in the order applied. */
function Working({ detail }: DetailProps) {
  const { recommendation: row, cost } = detail
  const change = changeText(row)
  const effect = weeklyEffectText(row, cost?.weeklyUnits ?? null)
  const steps = row.constraints?.steps ?? []
  const reason = reasonText(row.reasonCode, row.matchType).toLowerCase()
  return (
    <ol className="list-decimal pl-5 text-sm">
      {row.targetPriceCents === null ? <li>The strategy set no price to aim at: {reason}.</li> : <li>The strategy aims at {moneyText(row.targetPriceCents)}.</li>}
      {steps.map((step) => (
        <li key={`${step.code}-${step.before_cents}`}>
          {STEP_LABELS[step.code]}: {moneyText(step.before_cents)} becomes {moneyText(step.after_cents)}.
        </li>
      ))}
      <li>
        <strong className="font-medium">
          {outcomeText(row)}
          {change === '' ? '' : `, ${change}`}
        </strong>
        : {reason}.
      </li>
      {effect === '' ? null : (
        <li>
          Weekly margin {effect}, if sales do not respond to the price.
          <SimulatedBadge />
        </li>
      )}
    </ol>
  )
}

function Notes({ detail }: DetailProps) {
  const { constraints } = detail.recommendation
  if (constraints === null) return <p className="text-sm">The constraints stored with this recommendation could not be read.</p>
  if (constraints.flags.length === 0) return null
  return (
    <ul className="list-disc pl-5 text-sm">
      {constraints.flags.map((flag) => (
        <li key={flag}>{FLAG_LABELS[flag]}.</li>
      ))}
    </ul>
  )
}

type PanelProps = Readonly<{ detail: RecommendationDetail; view: RecommendationsView }>

/** One recommendation with everything it was derived from. */
export function RecommendationDetailPanel({ detail, view }: PanelProps) {
  const { recommendation: row } = detail
  return (
    <section id={RECOMMENDATION_DETAIL_ID} aria-labelledby="recommendation-detail-heading" className="flex scroll-mt-4 flex-col gap-5 rounded-lg border p-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="recommendation-detail-heading" className="text-lg font-medium">
            {row.product.title}
            {row.product.isSimulated ? <SimulatedBadge /> : null}
          </h2>
          <p className="text-sm text-muted-foreground">
            Item {row.product.externalId} · {packText(row.product.packCount)} · {STATUS_LABELS[row.status]} ·{' '}
            <Link href={`${productsHref({}, row.product.id)}#${PRODUCT_DETAIL_ID}`} className="underline underline-offset-4">
              Product details
            </Link>
          </p>
        </div>
        <Link href={recommendationsHref({ ...view, openId: undefined })} className="shrink-0 text-sm underline underline-offset-4" scroll={false}>
          Close
        </Link>
      </div>
      <Part title="How the price was worked out">
        <Working detail={detail} />
        <Notes detail={detail} />
      </Part>
      <Part title="Our price">
        <OurReading detail={detail} />
      </Part>
      <Part title="The competitor's price">
        <TheirReading detail={detail} />
      </Part>
      <Part title="The strategy">
        <StrategyFacts detail={detail} />
      </Part>
      <Part title="Cost and margin" isSimulated>
        <CostFacts detail={detail} />
      </Part>
    </section>
  )
}
