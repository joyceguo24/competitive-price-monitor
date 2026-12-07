import Link from 'next/link'
import type { ReactNode } from 'react'
import { Badge } from '@/components/ui/badge'
import { Callout } from '@/components/ui/callout'
import { PanelSection } from '@/components/ui/panel-layout'
import { SidePanel } from '@/components/ui/side-panel'
import type { ProfileLabels } from '@/core/profiles/types'
import type { RecommendationDetail } from '@/db/queries/recommendation-list'
import { cn } from '@/lib/utils'
import { moneyText } from '../_pricing/format'
import { SimulatedBadge } from '../_pricing/simulated'
import { packText } from '../compare/labels'
import { PRODUCT_DETAIL_ID, productsHref } from '../products/search-params'
import { CostFacts, OurReading, StrategyFacts, TheirReading } from './derivation-inputs'
import { changeText, outcomeText, weeklyEffectText } from './derivation-text'
import { ACTION_LABELS, FLAG_LABELS, reasonText, STATUS_LABELS, STEP_LABELS } from './labels'
import { ACTION_STYLES } from './recommendation-table'
import { RECOMMENDATION_DETAIL_ID, recommendationsHref, type RecommendationsView } from './search-params'

type DetailProps = Readonly<{ detail: RecommendationDetail }>

/** A part of the derivation. A part whose figures rest on the simulated costs says so beside its heading. */
function Part({ title, isSimulated = false, children }: Readonly<{ title: string; isSimulated?: boolean; children: ReactNode }>) {
  return (
    <PanelSection
      title={
        <>
          {title}
          {isSimulated ? <SimulatedBadge /> : null}
        </>
      }
    >
      {children}
    </PanelSection>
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
    <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm marker:text-muted-foreground">
      {row.targetPriceCents === null ? <li>The strategy set no price to aim at: {reason}.</li> : <li>The strategy aims at {moneyText(row.targetPriceCents)}.</li>}
      {steps.map((step) => (
        <li key={`${step.code}-${step.before_cents}`}>
          {STEP_LABELS[step.code]}: {moneyText(step.before_cents)} becomes {moneyText(step.after_cents)}.
        </li>
      ))}
      <li>
        <strong className="font-semibold">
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
    <ul className="flex list-disc flex-col gap-1 border-l-[3px] border-rule bg-muted py-2 pr-3 pl-7 text-sm">
      {constraints.flags.map((flag) => (
        <li key={flag}>{FLAG_LABELS[flag]}.</li>
      ))}
    </ul>
  )
}

/** The answer first: the action, and the price before and after it. */
function Outcome({ detail }: DetailProps) {
  const { recommendation: row } = detail
  const { tone, icon: Icon } = ACTION_STYLES[row.action]
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border bg-muted px-4 py-3">
      <Badge tone={tone}>
        <Icon aria-hidden="true" />
        {ACTION_LABELS[row.action]}
      </Badge>
      <p className="flex items-baseline gap-2 text-lg font-semibold tabular-nums">
        <span className={cn(row.action !== 'hold' && 'text-muted-foreground line-through decoration-1')}>{row.currentPriceCents === null ? 'No price' : moneyText(row.currentPriceCents)}</span>
        {row.action === 'hold' || row.recommendedPriceCents === null ? null : (
          <>
            <span aria-hidden="true" className="text-muted-foreground">
              →
            </span>
            <span className="sr-only"> to </span>
            <span>{moneyText(row.recommendedPriceCents)}</span>
          </>
        )}
      </p>
    </div>
  )
}

type PanelProps = Readonly<{
  detail: RecommendationDetail
  view: RecommendationsView
  /** The run's category's words for a unit of a pack: "cell" and "cells". */
  labels: Pick<ProfileLabels, 'unit' | 'units'>
}>

/** One recommendation with everything it was derived from, in a panel beside the table. */
export function RecommendationDetailPanel({ detail, view, labels }: PanelProps) {
  const { recommendation: row } = detail
  const header = (
    <>
      <h2 id="recommendation-detail-heading" className="text-base font-semibold text-pretty">
        {row.product.title}
        {row.product.isSimulated ? <SimulatedBadge /> : null}
      </h2>
      <p className="mt-0.5 text-xs text-muted-foreground">
        Item {row.product.externalId} · {packText(row.product.packCount)} · {STATUS_LABELS[row.status]} ·{' '}
        <Link href={`${productsHref({ category: view.category }, row.product.id)}#${PRODUCT_DETAIL_ID}`} className="font-medium text-primary underline-offset-4 hover:underline">
          Product details
        </Link>
      </p>
    </>
  )
  return (
    <SidePanel id={RECOMMENDATION_DETAIL_ID} labelledBy="recommendation-detail-heading" closeHref={recommendationsHref({ ...view, openId: undefined })} openKey={row.id} header={header}>
      <div className="flex flex-col gap-5">
        {/* The panel can cover the page's own note, so it carries its own: every margin and floor here rests on a made-up cost. */}
        <Callout tone="simulated">
          <p>Costs and weekly units are simulated, so the margin floor, the margins and the weekly figure here are illustrative.</p>
        </Callout>
        <Outcome detail={detail} />
        <Part title="How the price was worked out">
          <Working detail={detail} />
          <Notes detail={detail} />
        </Part>
        <Part title="Our price">
          <OurReading detail={detail} />
        </Part>
        <Part title="The competitor's price">
          <TheirReading detail={detail} labels={labels} category={view.category} />
        </Part>
        <Part title="The strategy">
          <StrategyFacts detail={detail} />
        </Part>
        <Part title="Cost and margin" isSimulated>
          <CostFacts detail={detail} />
        </Part>
      </div>
    </SidePanel>
  )
}
