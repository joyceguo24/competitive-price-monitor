import { ArrowDown, ArrowUp, Check, Info, type LucideIcon, Minus } from 'lucide-react'
import Link from 'next/link'
import { Badge } from '@/components/ui/badge'
import { cardClass } from '@/components/ui/card'
import type { StrategyFigures } from '@/db/queries/pricing-run'
import { cn } from '@/lib/utils'
import { signedMoneyText } from '../_pricing/format'
import { SimulatedBadge } from '../_pricing/simulated'
import { effectTone } from '../_pricing/tones'
import { STRATEGY_TYPE_LABELS } from './labels'
import { recommendationsHref, type RecommendationsView } from './search-params'
import { strategyNotes } from './strategy-notes'

function Count({ icon: Icon, value, one, many }: Readonly<{ icon: LucideIcon; value: number; one: string; many: string }>) {
  return (
    <span className="flex flex-col gap-0.5 rounded-lg bg-muted/60 px-3 py-2">
      <span className="flex items-center gap-1 text-xs text-muted-foreground">
        <Icon aria-hidden="true" className="size-3.5" />
        {value === 1 ? one : many}
      </span>
      <span className="text-xl font-semibold tabular-nums">{value}</span>
    </span>
  )
}

/** The strategy's name and kind first, so the card's name starts with the strategy's; "Showing" marks the one on screen. */
function StrategyTitle({ figures, isCurrent }: Readonly<{ figures: StrategyFigures; isCurrent: boolean }>) {
  return (
    <span className="flex items-start justify-between gap-3">
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="flex flex-wrap items-center gap-2 text-base font-semibold">
          {figures.name}
          {figures.isActive ? null : (
            <Badge tone="warning" size="sm">
              Version no longer in use
            </Badge>
          )}
        </span>
        <span className="text-muted-foreground">{STRATEGY_TYPE_LABELS[figures.strategyType]}</span>
      </span>
      {isCurrent ? (
        <Badge tone="accent">
          <Check aria-hidden="true" />
          Showing
        </Badge>
      ) : null}
    </span>
  )
}

function StrategyCard({ figures, view, isCurrent }: Readonly<{ figures: StrategyFigures; view: RecommendationsView; isCurrent: boolean }>) {
  return (
    <li>
      <Link
        href={recommendationsHref({ runId: view.runId, strategyId: figures.strategy_config_id, view: view.view, sort: view.sort })}
        aria-current={isCurrent ? 'true' : undefined}
        className={cn(cardClass, 'flex h-full flex-col gap-3 p-4 text-sm transition-[border-color,box-shadow]', isCurrent ? 'border-primary ring-1 ring-primary' : 'hover:border-primary/40 hover:shadow-sm')}
      >
        <StrategyTitle figures={figures} isCurrent={isCurrent} />
        <span className="grid grid-cols-3 gap-2">
          <Count icon={ArrowDown} value={figures.decrease} one="cut" many="cuts" />
          <Count icon={ArrowUp} value={figures.increase} one="raise" many="raises" />
          <Count icon={Minus} value={figures.hold} one="hold" many="holds" />
        </span>
        <span className="flex flex-col gap-0.5">
          <span className="tabular-nums">
            Weekly margin if every change is made: <strong className={cn('font-semibold', effectTone(figures.opportunity_cents))}>{signedMoneyText(figures.opportunity_cents)}</strong>
            <SimulatedBadge />
          </span>
          <span className="text-xs text-muted-foreground tabular-nums">
            From raises {signedMoneyText(figures.increase_cents)}, from cuts {signedMoneyText(figures.decrease_cents)}
          </span>
        </span>
        {strategyNotes(figures).map((note) => (
          <span key={note} className="flex gap-1.5 text-xs text-muted-foreground">
            <Info aria-hidden="true" className="mt-px size-3.5 shrink-0" />
            <span>{note}</span>
          </span>
        ))}
      </Link>
    </li>
  )
}

type SelectorProps = Readonly<{ strategies: readonly StrategyFigures[]; currentId: number; view: RecommendationsView }>

/** The strategies a run was priced under, as links: each is its own address. */
export function StrategySelector({ strategies, currentId, view }: SelectorProps) {
  return (
    <section aria-labelledby="recommendations-strategy-heading" className="flex flex-col gap-3">
      <h2 id="recommendations-strategy-heading" className="text-base font-semibold">
        Strategy
      </h2>
      <ul className="grid gap-3 md:grid-cols-2">
        {strategies.map((figures) => (
          <StrategyCard key={figures.strategy_config_id} figures={figures} view={view} isCurrent={figures.strategy_config_id === currentId} />
        ))}
      </ul>
      <p className="max-w-3xl text-xs text-pretty text-muted-foreground">
        The weekly figure is the sum of each price change times the product&apos;s weekly units. It assumes sales do not respond to price, and the weekly units are simulated.
      </p>
    </section>
  )
}
