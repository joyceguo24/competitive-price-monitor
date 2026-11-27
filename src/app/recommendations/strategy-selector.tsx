import Link from 'next/link'
import type { StrategyFigures } from '@/db/queries/pricing-run'
import { signedMoneyText } from '../_pricing/format'
import { SimulatedBadge } from '../_pricing/simulated'
import { STRATEGY_TYPE_LABELS } from './labels'
import { recommendationsHref, type RecommendationsView } from './search-params'

const CARD = 'flex flex-col gap-1 rounded-lg border p-4 text-sm'
const count = (value: number, one: string, many: string): string => `${value} ${value === 1 ? one : many}`

function StrategyCard({ figures, view, isCurrent }: Readonly<{ figures: StrategyFigures; view: RecommendationsView; isCurrent: boolean }>) {
  return (
    <li>
      <Link
        href={recommendationsHref({ runId: view.runId, strategyId: figures.strategy_config_id, view: view.view, sort: view.sort })}
        aria-current={isCurrent ? 'true' : undefined}
        className={isCurrent ? `${CARD} bg-muted` : `${CARD} hover:bg-muted`}
      >
        <span className="text-base font-medium">
          {figures.name}
          {figures.isActive ? null : <span className="ml-2 rounded border px-1 text-xs font-normal">Version no longer in use</span>}
        </span>
        <span className="text-muted-foreground">{STRATEGY_TYPE_LABELS[figures.strategyType]}</span>
        <span>
          {count(figures.decrease, 'cut', 'cuts')} · {count(figures.increase, 'raise', 'raises')} · {count(figures.hold, 'hold', 'holds')}
        </span>
        <span className="tabular-nums">
          Weekly margin if every change is made: {signedMoneyText(figures.opportunity_cents)}
          <SimulatedBadge />
        </span>
        <span className="text-muted-foreground tabular-nums">
          From raises {signedMoneyText(figures.increase_cents)}, from cuts {signedMoneyText(figures.decrease_cents)}
        </span>
        {figures.floor_corrections === 0 ? null : <span>{count(figures.floor_corrections, 'price is', 'prices are')} below the margin floor now and raised to it.</span>}
        {figures.other_pack_moves === 0 ? null : (
          <span>{count(figures.other_pack_moves, 'change rests', 'changes rest')} on a match with another pack size, where the price of a cell differs by pack size alone.</span>
        )}
      </Link>
    </li>
  )
}

type SelectorProps = Readonly<{ strategies: readonly StrategyFigures[]; currentId: number; view: RecommendationsView }>

/** The strategies a run was priced under, as links: each is its own address. */
export function StrategySelector({ strategies, currentId, view }: SelectorProps) {
  return (
    <section aria-labelledby="strategies-heading" className="flex flex-col gap-2">
      <h2 id="strategies-heading" className="text-base font-medium">
        Strategy
      </h2>
      <ul className="grid gap-3 sm:grid-cols-2">
        {strategies.map((figures) => (
          <StrategyCard key={figures.strategy_config_id} figures={figures} view={view} isCurrent={figures.strategy_config_id === currentId} />
        ))}
      </ul>
      <p className="max-w-2xl text-sm text-muted-foreground">
        The weekly figure is the sum of each price change times the product&apos;s weekly units. It assumes sales do not respond to price, and the weekly units are simulated.
      </p>
    </section>
  )
}
