import type { Metadata } from 'next'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { PageHeader } from '@/components/page-header'
import { LoadingNote, SetupNeeded } from '@/components/setup-needed'
import { DEFAULTS } from '@/config/defaults'
import { loadEnv } from '@/config/env'
import { BPS_SCALE } from '@/core/money/money'
import { createStrategyConfigRepository, type StrategyConfig } from '@/db/repositories/strategy-configs'
import { readDatabase } from '../_lib/web-data'

export const metadata: Metadata = { title: 'Settings' }

const BPS_PER_PERCENT = 100
const HOUR_MS = 3_600_000
const DAY_MS = 24 * HOUR_MS

const percent = (bps: number) => `${bps / BPS_PER_PERCENT}%`

type Threshold = Readonly<{ label: string; value: string }>

const THRESHOLDS: readonly Threshold[] = [
  { label: 'A price is too old to use after', value: `${DEFAULTS.freshness.maxAgeMs / DAY_MS} days` },
  {
    label: 'Both prices in a comparison must be collected within',
    value: `${DEFAULTS.freshness.maxPairGapMs / HOUR_MS} hours of each other`,
  },
  { label: 'Lowest match confidence that can drive a price', value: String(DEFAULTS.pricing.minMatchConfidence) },
  {
    label: 'Pack sizes that can be compared',
    value: `${DEFAULTS.pricing.packRatioBps.min / BPS_SCALE}x to ${DEFAULTS.pricing.packRatioBps.max / BPS_SCALE}x ours`,
  },
]

function describeStrategy(strategy: StrategyConfig): string {
  const { params } = strategy
  const endings = params.allowed_endings.map((ending) => `.${String(ending).padStart(2, '0')}`).join(' or ')
  return `${percent(params.floor_margin_bps)} margin floor, at most ${percent(params.max_change_bps)} change per run, prices end in ${endings}`
}

async function SettingsSection() {
  await connection()
  const strategies = readDatabase((db) => createStrategyConfigRepository(db).findActive())
  if (strategies === null) return <SetupNeeded />
  const thresholds: readonly Threshold[] = [
    ...THRESHOLDS,
    { label: 'Data API calls allowed per month', value: String(loadEnv().serpApiMonthlyCallBudget) },
  ]
  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="strategies-heading">
        <h2 id="strategies-heading" className="mb-2 text-lg font-medium">
          Pricing strategies
        </h2>
        <ul className="text-sm">
          {strategies.map((strategy) => (
            <li key={strategy.id} className="border-t py-1.5 first:border-t-0">
              <span className="font-medium">{strategy.name}</span>: {describeStrategy(strategy)}
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="thresholds-heading">
        <h2 id="thresholds-heading" className="mb-2 text-lg font-medium">
          Thresholds
        </h2>
        <dl className="text-sm">
          {thresholds.map((threshold) => (
            <div key={threshold.label} className="flex flex-wrap justify-between gap-2 border-t py-1.5 first:border-t-0">
              <dt className="text-muted-foreground">{threshold.label}</dt>
              <dd>{threshold.value}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  )
}

export default function SettingsPage() {
  return (
    <>
      <PageHeader
        title="Settings"
        description="The rules every run follows. Read-only for now: they are changed in the code and stored with each run."
      />
      <Suspense fallback={<LoadingNote label="Loading settings" />}>
        <SettingsSection />
      </Suspense>
    </>
  )
}
