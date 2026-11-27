'use client'

import { useActionState } from 'react'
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

export function DrawSampleForm() {
  const [state, action, isPending] = useActionState(drawGoldenSampleAction, IDLE_ACTION_STATE)
  return (
    <form action={action} className="flex flex-col items-start gap-2">
      <Button type="submit" size="sm" disabled={isPending}>
        Draw the sample
      </Button>
      {!state.ok && (
        <p role="alert" className="text-sm text-destructive">
          {state.message}
        </p>
      )}
    </form>
  )
}

type LabelFormProps = Readonly<{ sourceProductId: number; sourceTitle: string; candidates: readonly GoldenCandidateRow[] }>

/** One row per candidate, each with the same four choices. Nothing is stored until the form is saved. */
export function LabelForm({ sourceProductId, sourceTitle, candidates }: LabelFormProps) {
  const [state, action, isPending] = useActionState(saveGoldenLabelsAction, IDLE_ACTION_STATE)
  return (
    <form action={action} className="flex flex-col gap-3" aria-label={`Label the candidates for ${sourceTitle}`}>
      <input type="hidden" name="sourceProductId" value={sourceProductId} />
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-sm">
          <caption className="sr-only">Candidates from the other retailer, closest first</caption>
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">Their product</th>
              <th scope="col" className="px-3 py-2 font-medium">Cells</th>
              <th scope="col" className="px-3 py-2 font-medium">Why shown</th>
              <th scope="col" className="px-3 py-2 font-medium">This is</th>
            </tr>
          </thead>
          <tbody>
            {candidates.map((candidate) => (
              <tr key={candidate.productId} className="border-t align-top">
                <th scope="row" className="px-3 py-2 text-left font-normal">
                  {candidate.title}
                  <span className="block text-xs text-muted-foreground">
                    Item {candidate.externalId} · {candidate.model === null ? 'no model number' : `Model ${candidate.model}`}
                  </span>
                </th>
                <td className="px-3 py-2 tabular-nums">{candidate.packCount ?? 'Not known'}</td>
                <td className="px-3 py-2 text-muted-foreground">
                  {closeness(candidate)}
                  {candidate.isNew ? <strong className="block font-medium text-foreground">New since you labelled</strong> : null}
                </td>
                <td className="px-3 py-2">
                  <fieldset className="flex flex-wrap gap-x-4 gap-y-1">
                    <legend className="sr-only">{candidate.title} is</legend>
                    {CHOICE_ORDER.map((choice) => (
                      <label key={choice} className="flex items-center gap-1.5 whitespace-nowrap">
                        <input type="radio" name={`${CHOICE_FIELD_PREFIX}${candidate.productId}`} value={choice} defaultChecked={candidate.choice === choice} />
                        {CHOICE_LABELS[choice]}
                      </label>
                    ))}
                  </fieldset>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" disabled={isPending}>
          Save these labels
        </Button>
        {state.message !== null && !state.ok ? (
          <p role="alert" className="text-sm text-destructive">
            {state.message}
          </p>
        ) : null}
      </div>
    </form>
  )
}
