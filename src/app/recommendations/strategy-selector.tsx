import { ArrowDown, ArrowUp, type LucideIcon, Minus } from 'lucide-react'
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

/** One count of the strategy's changes: a cell of a three-column row, with the arrow the table uses for it. */
function Count({ icon: Icon, iconClass, value, one, many }: Readonly<{ icon: LucideIcon; iconClass: string; value: number; one: string; many: string }>) {
  return (
    <span className="flex flex-col gap-0.5 border-l px-3 py-2 first:border-l-0 first:pl-0">
      <span className="flex items-center gap-1 text-[0.6875rem] font-semibold tracking-[0.07em] text-muted-foreground uppercase">
        <Icon aria-hidden="true" className={cn('size-3.5', iconClass)} strokeWidth={2.75} />
        {value === 1 ? one : many}
      </span>
      <span className="text-2xl leading-tight tabular-nums">{value}</span>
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
      {isCurrent ? <span className="shrink-0 bg-us px-1.5 py-px text-[0.6875rem] font-semibold tracking-[0.07em] text-us-foreground uppercase">Showing</span> : null}
    </span>
  )
}

type CardProps = Readonly<{ figures: StrategyFigures; view: RecommendationsView; isCurrent: boolean; unit: string }>

function StrategyCard({ figures, view, isCurrent, unit }: CardProps) {
  return (
    <li>
      <Link
        href={recommendationsHref({ category: view.category, runId: view.runId, strategyId: figures.strategy_config_id, view: view.view, sort: view.sort })}
        aria-current={isCurrent ? 'true' : undefined}
        className={cn(cardClass, 'flex h-full flex-col gap-3 p-4 text-sm transition-colors', isCurrent ? 'border-us shadow-[inset_0_3px_0_var(--us)]' : 'hover:border-foreground/40 hover:bg-muted/50')}
      >
        <StrategyTitle figures={figures} isCurrent={isCurrent} />
        <span className="grid grid-cols-3 border-y">
          <Count icon={ArrowDown} iconClass="text-danger" value={figures.decrease} one="cut" many="cuts" />
          <Count icon={ArrowUp} iconClass="text-success" value={figures.increase} one="raise" many="raises" />
          <Count icon={Minus} iconClass="text-warning" value={figures.hold} one="hold" many="holds" />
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
        {strategyNotes(figures, unit).map((note) => (
          <span key={note} className="border-l-2 border-rule pl-2 text-xs text-muted-foreground">
            {note}
          </span>
        ))}
      </Link>
    </li>
  )
}

type SelectorProps = Readonly<{
  strategies: readonly StrategyFigures[]
  currentId: number
  view: RecommendationsView
  /** One unit of a pack in the run's category, which the notes speak of: "cell". */
  unit: string
}>

/** The strategies a run was priced under, as links: each is its own address. */
export function StrategySelector({ strategies, currentId, view, unit }: SelectorProps) {
  return (
    <section aria-labelledby="recommendations-strategy-heading" className="flex flex-col gap-3">
      <h2 id="recommendations-strategy-heading" className="text-lg font-semibold">
        Strategy
      </h2>
      <ul className="grid gap-3 md:grid-cols-2">
        {strategies.map((figures) => (
          <StrategyCard key={figures.strategy_config_id} figures={figures} view={view} isCurrent={figures.strategy_config_id === currentId} unit={unit} />
        ))}
      </ul>
      <p className="max-w-3xl text-xs text-pretty text-muted-foreground">
        The weekly figure is the sum of each price change times the product&apos;s weekly units. It assumes sales do not respond to price, and the weekly units are simulated.
      </p>
    </section>
  )
}
