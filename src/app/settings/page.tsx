import type { Metadata } from 'next'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { PageHeader } from '@/components/page-header'
import { Card, CardHeader } from '@/components/ui/card'
import { LoadingNote, SetupNeeded } from '@/components/setup-needed'
import { DEFAULTS } from '@/config/defaults'
import { loadEnv } from '@/config/env'
import { MATCH_ALGORITHM_VERSION } from '@/core/match/types'
import { BPS_SCALE } from '@/core/money/money'
import { NORMALIZER_VERSION } from '@/core/normalize/version'
import type { PerformanceTier } from '@/core/normalize/types'
import { createStrategyConfigRepository } from '@/db/repositories/strategy-configs'
import { readDatabase } from '../_lib/web-data'
import { SimulatedBadge } from '../_pricing/simulated'
import { TIER_LABELS } from '../products/labels'
import { strategySummary } from './strategy-summary'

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
  { label: 'Two prices count as parity when they differ by less than', value: `${percent(DEFAULTS.compare.parityBps)} of the competitor's price` },
  {
    label: 'A competitor price stands apart when a cell costs',
    value: `${percent(DEFAULTS.compare.outlier.thresholdBps)} more or less than in every other pack size of the product near it`,
  },
  {
    label: 'Such a price moves none of ours when at least',
    value: `${DEFAULTS.compare.outlier.minSiblingsToHold} other pack sizes agree, or fewer when its stock is not shown either and the strategy holds a price in doubt`,
  },
]

const TIERS: readonly PerformanceTier[] = ['economy', 'standard', 'premium', 'unknown']

/** What the simulated costs and weekly units are made up from (design doc 11). None of it is real data. */
function simulationSettings(seed: number): readonly Threshold[] {
  const { marginBps, baseWeeklyUnits } = DEFAULTS.simulation
  return [
    { label: 'Seed', value: String(seed) },
    ...TIERS.map((tier) => ({
      label: `${TIER_LABELS[tier]} tier`,
      value: `margin of ${percent(marginBps[tier].min)} to ${percent(marginBps[tier].max)} on the first price seen, about ${baseWeeklyUnits[tier]} packs a week before pack size and chance`,
    })),
  ]
}

const VERSIONS: readonly Threshold[] = [
  { label: 'Normalizing rules', value: String(NORMALIZER_VERSION) },
  { label: 'Matching rules', value: String(MATCH_ALGORITHM_VERSION) },
]

function SettingList({ rows }: Readonly<{ rows: readonly Threshold[] }>) {
  return (
    <dl className="divide-y divide-border/70 text-sm">
      {rows.map((row) => (
        <div key={row.label} className="grid gap-1 px-4 py-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] sm:gap-6 sm:px-5">
          <dt className="text-muted-foreground">{row.label}</dt>
          <dd className="font-medium">{row.value}</dd>
        </div>
      ))}
    </dl>
  )
}

async function SettingsSection() {
  await connection()
  const strategies = readDatabase((db) => createStrategyConfigRepository(db).findActive())
  if (strategies === null) return <SetupNeeded />
  const env = loadEnv()
  const thresholds: readonly Threshold[] = [...THRESHOLDS, { label: 'Data API calls allowed per month', value: String(env.serpApiMonthlyCallBudget) }]
  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <Card as="section" aria-labelledby="settings-strategies-heading" className="xl:col-span-2">
        <CardHeader title="Pricing strategies" titleId="settings-strategies-heading" description="The strategies in use. The Recommendations page shows a run's prices under each of them." />
        <ul className="divide-y divide-border/70 text-sm">
          {strategies.map((strategy) => (
            <li key={strategy.id} className="px-4 py-3 sm:px-5">
              <span className="font-semibold">{strategy.name}</span>: {strategySummary(strategy.params)}
            </li>
          ))}
        </ul>
      </Card>
      <Card as="section" aria-labelledby="settings-thresholds-heading">
        <CardHeader title="Thresholds" titleId="settings-thresholds-heading" description="When a price is fresh enough, and when two prices can be compared." />
        <SettingList rows={thresholds} />
      </Card>
      <div className="flex flex-col gap-6">
        <Card as="section" aria-labelledby="settings-simulation-heading">
          <CardHeader
            title={
              <>
                Costs and weekly units
                <SimulatedBadge />
              </>
            }
            titleId="settings-simulation-heading"
            description="No real cost or sales figure is on file. Each product gets a made-up cost and weekly volume once, kept in the cost file under the data folder, where a line can be edited by hand."
          />
          <SettingList rows={simulationSettings(env.simulationSeed)} />
        </Card>
        <Card as="section" aria-labelledby="settings-versions-heading">
          <CardHeader title="Versions" titleId="settings-versions-heading" description="The versions of the normalizing and matching rules in this build." />
          <SettingList rows={VERSIONS} />
        </Card>
      </div>
    </div>
  )
}

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" description="The rules every run follows. Read-only for now: they are changed in the code and stored with each run." />
      <Suspense fallback={<LoadingNote label="Loading settings…" />}>
        <SettingsSection />
      </Suspense>
    </>
  )
}
