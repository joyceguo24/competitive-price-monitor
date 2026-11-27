import type { Metadata } from 'next'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { PageHeader } from '@/components/page-header'
import { LoadingNote, SetupNeeded } from '@/components/setup-needed'
import { DEFAULTS } from '@/config/defaults'
import { loadEnv } from '@/config/env'
import { MATCH_ALGORITHM_VERSION } from '@/core/match/types'
import { BPS_SCALE } from '@/core/money/money'
import { NORMALIZER_VERSION } from '@/core/normalize/version'
import type { PerformanceTier } from '@/core/normalize/types'
import { createStrategyConfigRepository, type StrategyConfig } from '@/db/repositories/strategy-configs'
import { readDatabase } from '../_lib/web-data'
import { SimulatedBadge } from '../_pricing/simulated'
import { TIER_LABELS } from '../products/labels'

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
    value: `${DEFAULTS.compare.outlier.minSiblingsToHold} other pack sizes agree`,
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
    <dl className="text-sm">
      {rows.map((row) => (
        <div key={row.label} className="flex flex-wrap justify-between gap-2 border-t py-1.5 first:border-t-0">
          <dt className="text-muted-foreground">{row.label}</dt>
          <dd>{row.value}</dd>
        </div>
      ))}
    </dl>
  )
}

function describeStrategy(strategy: StrategyConfig): string {
  const { params } = strategy
  const endings = params.allowed_endings.map((ending) => `.${String(ending).padStart(2, '0')}`).join(' or ')
  return `${percent(params.floor_margin_bps)} margin floor, at most ${percent(params.max_change_bps)} change per run, prices end in ${endings}`
}

async function SettingsSection() {
  await connection()
  const strategies = readDatabase((db) => createStrategyConfigRepository(db).findActive())
  if (strategies === null) return <SetupNeeded />
  const env = loadEnv()
  const thresholds: readonly Threshold[] = [...THRESHOLDS, { label: 'Data API calls allowed per month', value: String(env.serpApiMonthlyCallBudget) }]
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
        <SettingList rows={thresholds} />
      </section>
      <section aria-labelledby="simulation-heading">
        <h2 id="simulation-heading" className="mb-2 text-lg font-medium">
          Costs and weekly units
          <SimulatedBadge />
        </h2>
        <p className="mb-2 max-w-2xl text-sm text-muted-foreground">
          No real cost or sales figure is on file. Each product gets a made-up cost and weekly volume once, kept in the cost file under the data folder, where a line can be edited by hand.
        </p>
        <SettingList rows={simulationSettings(env.simulationSeed)} />
      </section>
      <section aria-labelledby="versions-heading">
        <h2 id="versions-heading" className="mb-2 text-lg font-medium">
          Versions
        </h2>
        <SettingList rows={VERSIONS} />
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
