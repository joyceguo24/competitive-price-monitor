import { CircleAlert, LoaderCircle, TriangleAlert } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { type BadgeTone, StatusDot } from '@/components/ui/badge'
import { ProgressBar } from '@/components/ui/progress-bar'
import { STAGE_LABELS } from '@/core/runs/plan'
import type { StepStatus, StepView } from '@/core/runs/stepper'
import type { SetupCheck } from '@/db/queries/pipeline-status'
import { formatDuration } from '@/lib/format'
import { STEP_TONES, stepProgress } from './tones'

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

/** The step's state in words, after a square of its colour; a spinner while it runs. */
function StatusLine({ status, statusLabel, tone }: Readonly<{ status: StepStatus | null; statusLabel: string; tone: BadgeTone }>) {
  return (
    <p className="flex items-center gap-1.5 text-[0.8125rem] font-medium">
      {status === 'running' ? <LoaderCircle aria-hidden="true" className="size-3.5 text-primary motion-safe:animate-spin" /> : <StatusDot tone={tone} />}
      {statusLabel}
    </p>
  )
}

type ShellProps = Readonly<{ index: number; label: string; status: StepStatus | null; statusLabel: string; tone: BadgeTone; children: ReactNode }>

/** One step: a column of the strip, numbered, named by its label and state for a screen reader. */
function StepShell({ index, label, status, statusLabel, tone, children }: ShellProps) {
  return (
    <li aria-label={`${label}: ${statusLabel}`} className="flex min-w-0 flex-col gap-2.5 border-r border-b px-4 py-3.5">
      <div className="flex items-center gap-2">
        <span aria-hidden="true" className="flex size-5 shrink-0 items-center justify-center bg-navy text-[0.6875rem] font-semibold text-navy-foreground tabular-nums">
          {index}
        </span>
        <h3 className="text-sm font-semibold">{label}</h3>
      </div>
      <StatusLine status={status} statusLabel={statusLabel} tone={tone} />
      {children}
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

const BAR_TONES: Partial<Record<StepStatus, 'accent' | 'success' | 'warning' | 'danger' | 'muted'>> = { succeeded: 'success', failed: 'danger', stalled: 'warning', blocked: 'warning', cancelled: 'muted' }

function StepNotes({ step, runId }: Readonly<{ step: StepView; runId: number | null }>) {
  return (
    <>
      {step.hasWarning && (
        <p className="flex gap-1.5 text-xs text-warning-text">
          <TriangleAlert aria-hidden="true" className="mt-px size-3.5 shrink-0" />
          <span>
            Finished with something to check.
            {runId === null ? null : (
              <>
                {' '}
                <Link href={`/runs/${runId}`} className="font-medium underline underline-offset-4">
                  See the details
                </Link>
              </>
            )}
          </span>
        </p>
      )}
      {step.status === 'stalled' && <p className="text-xs text-warning-text">No sign of life from the worker for over a minute.</p>}
      {step.errorCode !== null && (
        <p className="flex gap-1.5 text-xs break-words text-danger-text">
          <CircleAlert aria-hidden="true" className="mt-px size-3.5 shrink-0" />
          <span className="min-w-0">
            <span translate="no" className="font-mono">
              {step.errorCode}
            </span>
            {step.errorDetail === null ? '' : `: ${step.errorDetail}`}
          </span>
        </p>
      )}
    </>
  )
}

function JobStep({ step, index, runId }: Readonly<{ step: StepView; index: number; runId: number | null }>) {
  const statusLabel = STATUS_LABELS[step.status]
  const progress = describeProgress(step)
  const duration = formatDuration(step.durationMs)
  const bar = stepProgress(step)
  return (
    <StepShell index={index} label={step.label} status={step.status} statusLabel={statusLabel} tone={STEP_TONES[step.status]}>
      {step.jobsTotal > 0 && <ProgressBar value={bar.done} max={bar.total} label={`${step.label} progress`} tone={BAR_TONES[step.status] ?? 'accent'} />}
      {(progress !== null || duration !== null) && (
        <div className="flex flex-col gap-0.5 text-xs text-muted-foreground">
          {progress !== null && <p>{progress}</p>}
          {duration !== null && <p className="tabular-nums">{duration}</p>}
        </div>
      )}
      <StepNotes step={step} runId={runId} />
    </StepShell>
  )
}

function SetupStep({ setup }: Readonly<{ setup: SetupCheck }>) {
  const statusLabel = setup.isReady ? 'Ready' : 'Needs attention'
  return (
    <StepShell index={1} label="Categories" status={setup.isReady ? 'succeeded' : 'stalled'} statusLabel={statusLabel} tone={setup.isReady ? 'success' : 'warning'}>
      {setup.issues.length > 0 && (
        <ul className="flex list-disc flex-col gap-0.5 pl-4 text-xs text-muted-foreground">
          {setup.issues.map((issue) => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
      )}
      <Link href="/categories" className="text-xs font-medium text-primary underline-offset-4 hover:underline">
        Open categories
      </Link>
    </StepShell>
  )
}

/** The five pipeline steps: the category setup, then the four that run jobs. */
export function Stepper({ setup, steps, runId }: Readonly<{ setup: SetupCheck; steps: readonly StepView[]; runId: number | null }>) {
  return (
    <ol aria-label="Pipeline steps" className="grid grid-cols-1 border-t border-l bg-card sm:grid-cols-2 lg:grid-cols-5">
      <SetupStep setup={setup} />
      {steps.map((step, position) => (
        <JobStep key={step.key} step={step} index={position + 2} runId={runId} />
      ))}
    </ol>
  )
}
