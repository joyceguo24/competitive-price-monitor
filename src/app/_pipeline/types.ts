import type { PipelineStatus } from '@/db/queries/pipeline-status'

/** What the pipeline page and its polling endpoint exchange. */
export type DashboardStatus = PipelineStatus & Readonly<{ workerRunning: boolean }>

export type ActionState = Readonly<{ ok: boolean; message: string | null }>

export const IDLE_ACTION_STATE: ActionState = Object.freeze({ ok: true, message: null })

export const STATUS_ENDPOINT = '/api/pipeline/status'

/** The run card's heading: where the focus goes once a run has been started from the page. */
export const RUN_HEADING_ID = 'pipeline-run-heading'
