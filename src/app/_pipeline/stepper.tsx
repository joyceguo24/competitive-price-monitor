import Link from 'next/link'
import { STAGE_LABELS } from '@/core/runs/plan'
import type { StepStatus, StepView } from '@/core/runs/stepper'
import type { SetupCheck } from '@/db/queries/pipeline-status'
import { formatDuration } from '@/lib/format'
import { cn } from '@/lib/utils'

const STATUS_LABELS: Readonly<Record<StepStatus, string>> = {
  not_started: 'Not started',
  queued: 'Waiting',
  running: 'Running',
  stalled: 'Stalled',
  succeeded: 'Done',
  failed: 'Failed',
  blocked: 'Needs a decision',
  cancelled: 'Cancelled',
}

const STATUS_STYLES: Readonly<Record<StepStatus, string>> = {
  not_started: 'border-border text-muted-foreground',
  queued: 'border-border text-foreground',
  running: 'border-primary bg-primary text-primary-foreground',
  stalled: 'border-destructive text-destructive',
  succeeded: 'border-foreground/40 bg-muted text-foreground',
  failed: 'border-destructive bg-destructive/10 text-destructive',
  blocked: 'border-destructive text-destructive',
  cancelled: 'border-border bg-muted text-muted-foreground',
}

function StatusBadge({ label, className }: Readonly<{ label: string; className: string }>) {
  return <span className={cn('rounded-full border px-2 py-0.5 text-xs font-medium', className)}>{label}</span>
}

function StepShell(props: Readonly<{ index: number; label: string; statusLabel: string; children: React.ReactNode }>) {
  return (
    <li aria-label={`${props.label}: ${props.statusLabel}`} className="flex min-w-0 flex-col gap-2 rounded-lg border p-4">
      <p className="text-xs text-muted-foreground">Step {props.index}</p>
      <h3 className="text-sm font-medium">{props.label}</h3>
      {props.children}
    </li>
  )
}

function describeProgress(step: StepView): string | null {
  if (step.jobsTotal === 0) return 'Nothing to do'
  const jobs = `${step.jobsDone} of ${step.jobsTotal} ${step.jobsTotal === 1 ? 'job' : 'jobs'}`
  if (step.currentStage === null) return step.status === 'not_started' ? null : jobs
  const stage = STAGE_LABELS[step.currentStage]
  const tasks = step.taskTotal === null ? '' : `, ${step.taskDone} of ${step.taskTotal}`
  return `${jobs}. ${stage}${tasks}`
}

function JobStep({ step, index, runId }: Readonly<{ step: StepView; index: number; runId: number | null }>) {
  const statusLabel = STATUS_LABELS[step.status]
  const progress = describeProgress(step)
  const duration = formatDuration(step.durationMs)
  return (
    <StepShell index={index} label={step.label} statusLabel={statusLabel}>
      <div>
        <StatusBadge label={statusLabel} className={STATUS_STYLES[step.status]} />
      </div>
      {progress !== null && <p className="text-xs text-muted-foreground">{progress}</p>}
      {duration !== null && <p className="text-xs text-muted-foreground tabular-nums">{duration}</p>}
      {step.hasWarning && (
        <p className="text-xs">
          Finished with something to check: an item was left out, or a price needs confirming.
          {runId === null ? null : (
            <>
              {' '}
              <Link href={`/runs/${runId}`} className="underline underline-offset-4">
                See the details
              </Link>
            </>
          )}
        </p>
      )}
      {step.status === 'stalled' && (
        <p className="text-xs text-destructive">No sign of life from the worker for over a minute.</p>
      )}
      {step.errorCode !== null && (
        <p className="text-xs break-words text-destructive">
          {step.errorCode}
          {step.errorDetail === null ? '' : `: ${step.errorDetail}`}
        </p>
      )}
    </StepShell>
  )
}

function SetupStep({ setup }: Readonly<{ setup: SetupCheck }>) {
  const statusLabel = setup.isReady ? 'Ready' : 'Needs attention'
  return (
    <StepShell index={1} label="Categories" statusLabel={statusLabel}>
      <div>
        <StatusBadge
          label={statusLabel}
          className={setup.isReady ? STATUS_STYLES.succeeded : 'border-foreground/40 text-foreground'}
        />
      </div>
      {setup.issues.length > 0 && (
        <ul className="list-disc pl-4 text-xs text-muted-foreground">
          {setup.issues.map((issue) => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
      )}
      <Link href="/categories" className="text-xs underline underline-offset-4">
        Open categories
      </Link>
    </StepShell>
  )
}

/** The five pipeline steps: the category setup, then the four that run jobs. */
export function Stepper({ setup, steps, runId }: Readonly<{ setup: SetupCheck; steps: readonly StepView[]; runId: number | null }>) {
  return (
    <ol aria-label="Pipeline steps" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
      <SetupStep setup={setup} />
      {steps.map((step, position) => (
        <JobStep key={step.key} step={step} index={position + 2} runId={runId} />
      ))}
    </ol>
  )
}
