'use client'

import { Dices, LoaderCircle, Save } from 'lucide-react'
import { useActionState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import type { GoldenCandidateRow } from '@/db/queries/golden-page'
import { IDLE_ACTION_STATE } from '../../_pipeline/types'
import { drawGoldenSampleAction, saveGoldenLabelsAction } from './actions'
import { CHOICE_FIELD_PREFIX, CHOICE_LABELS, CHOICE_ORDER } from './fields'

function closeness(candidate: GoldenCandidateRow): string {
  if (candidate.hasSameIdentifier) return 'Same barcode or model number'
  if (candidate.isSameBrand && candidate.isSameSize) return 'Same brand and size'
  return candidate.isSameBrand ? 'Same brand' : 'Same size'
}

const Spinner = () => <LoaderCircle aria-hidden="true" className="motion-safe:animate-spin" data-icon="inline-start" />

export function DrawSampleForm() {
  const [state, action, isPending] = useActionState(drawGoldenSampleAction, IDLE_ACTION_STATE)
  return (
    <form action={action} className="flex flex-col items-start gap-2">
      <Button type="submit" size="lg" disabled={isPending} aria-busy={isPending || undefined}>
        {isPending ? <Spinner /> : <Dices aria-hidden="true" data-icon="inline-start" />}
        Draw the sample
      </Button>
      {!state.ok && (
        <p role="alert" className="text-sm font-medium text-danger-text">
          {state.message}
        </p>
      )}
    </form>
  )
}

/** The four answers for one candidate, as a row of choices. The whole label is the target, so a click anywhere on it chooses. */
function Choices({ candidate }: Readonly<{ candidate: GoldenCandidateRow }>) {
  return (
    <fieldset className="flex flex-wrap gap-1.5">
      <legend className="sr-only">{candidate.title} is</legend>
      {CHOICE_ORDER.map((choice) => (
        <label
          key={choice}
          className="flex cursor-pointer items-center gap-1.5 rounded-md border bg-card px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors hover:bg-muted has-checked:border-primary has-checked:bg-primary/10 has-checked:text-primary has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring"
        >
          <input type="radio" name={`${CHOICE_FIELD_PREFIX}${candidate.productId}`} value={choice} defaultChecked={candidate.choice === choice} className="accent-primary" />
          {CHOICE_LABELS[choice]}
        </label>
      ))}
    </fieldset>
  )
}

function CandidateRow({ candidate }: Readonly<{ candidate: GoldenCandidateRow }>) {
  return (
    <tr className="border-t border-border/70 align-top">
      <th scope="row" className="min-w-56 px-4 py-3 text-left font-medium">
        {candidate.title}
        <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
          Item {candidate.externalId} · {candidate.model === null ? 'no model number' : `Model ${candidate.model}`}
        </span>
      </th>
      <td className="px-3 py-3 text-right tabular-nums">{candidate.packCount ?? 'Not known'}</td>
      <td className="min-w-36 px-3 py-3 text-muted-foreground">
        {closeness(candidate)}
        {candidate.isNew ? (
          <Badge tone="info" size="sm" className="mt-1 flex w-fit">
            New since you labelled
          </Badge>
        ) : null}
      </td>
      <td className="px-4 py-3">
        <Choices candidate={candidate} />
      </td>
    </tr>
  )
}

const HEAD = 'px-3 py-2.5 font-medium'

function CandidateTable({ candidates }: Readonly<{ candidates: readonly GoldenCandidateRow[] }>) {
  return (
    <div className="overflow-x-auto rounded-xl border bg-card shadow-xs">
      <table className="w-full text-sm">
        <caption className="sr-only">Candidates from the other retailer, closest first</caption>
        <thead className="text-left text-xs text-muted-foreground">
          <tr className="border-b">
            <th scope="col" className={`${HEAD} pl-4`}>
              Their product
            </th>
            <th scope="col" className={`${HEAD} text-right`}>
              Cells
            </th>
            <th scope="col" className={HEAD}>
              Why shown
            </th>
            <th scope="col" className={`${HEAD} pr-4`}>
              This is
            </th>
          </tr>
        </thead>
        <tbody>
          {candidates.map((candidate) => (
            <CandidateRow key={candidate.productId} candidate={candidate} />
          ))}
        </tbody>
      </table>
    </div>
  )
}

type LabelFormProps = Readonly<{ sourceProductId: number; sourceTitle: string; candidates: readonly GoldenCandidateRow[] }>

/** One row per candidate, each with the same four choices. Nothing is stored until the form is saved. */
export function LabelForm({ sourceProductId, sourceTitle, candidates }: LabelFormProps) {
  const [state, action, isPending] = useActionState(saveGoldenLabelsAction, IDLE_ACTION_STATE)
  return (
    <form action={action} className="flex flex-col gap-3" aria-label={`Label the candidates for ${sourceTitle}`} aria-busy={isPending || undefined}>
      <input type="hidden" name="sourceProductId" value={sourceProductId} />
      <CandidateTable candidates={candidates} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="lg" disabled={isPending} aria-busy={isPending || undefined}>
          {isPending ? <Spinner /> : <Save aria-hidden="true" data-icon="inline-start" />}
          Save these labels
        </Button>
        {state.message !== null && !state.ok ? (
          <p role="alert" className="text-sm font-medium text-danger-text">
            {state.message}
          </p>
        ) : null}
      </div>
    </form>
  )
}
