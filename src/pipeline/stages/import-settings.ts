import path from 'node:path'
import type { ImportLimits } from '@/acquire/import-folder'
import type { SnapshotStore } from '@/acquire/snapshot-store'
import type { ImportSource } from '@/config/env'
import type { Db, Executor } from '@/db/connection'
import { createPriceObservationRepository } from '@/db/repositories/price-observations'
import { createProductRepository } from '@/db/repositories/products'
import type { Retailer } from '@/db/repositories/retailers'
import type { Logger } from '@/lib/logger'
import type { StageResult } from '../stage'

/**
 * What the two import stages share (design doc 5.1): where price sheets are
 * read from, the limits a sheet must keep, and the rule that keeps made-up
 * development rows apart from real prices.
 */

export type ImportSettings = Readonly<{
  /** Under the data folder: `<importFolder>/<retailer>/` holds real sheets. */
  importFolder: string
  maxFileBytes: number
  maxFiles: number
  maxRows: number
  minPriceCents: number
  maxPriceCents: number
  largeMoveBps: number
  maxIssuesPerSheet: number
  /** `archiveSuffix`: added to the retailer's archive folder, so made-up sheets are never filed among real ones. */
  simulated: Readonly<{ folder: string; fileName: string; storeNumber: string; archiveSuffix: string }>
}>

export type ImportDeps = Readonly<{
  db: Db
  snapshots: SnapshotStore
  dataDir: string
  /** `folder`: real sheets. `simulated`: only the made-up development sheet, never the real folder. */
  source: ImportSource
  settings: ImportSettings
  now: () => number
  log: Logger
}>

export type SheetLocation = Readonly<{
  root: string
  folder: string
  /** When set, the only file name that is read. */
  onlyFile: string | null
}>

/** Where this job reads sheets from. In simulated mode the real folder is never opened. */
export function locationOf(deps: ImportDeps, retailer: Retailer): SheetLocation {
  const { settings } = deps
  if (deps.source === 'simulated') return { root: deps.dataDir, folder: settings.simulated.folder, onlyFile: settings.simulated.fileName }
  return { root: path.join(deps.dataDir, settings.importFolder), folder: retailer.slug, onlyFile: null }
}

export const limitsOf = (settings: ImportSettings): ImportLimits => ({ maxFileBytes: settings.maxFileBytes, maxFiles: settings.maxFiles })

/**
 * Whether a file came from the simulated folder. This is read from the
 * archived request text, not from the current settings, so a sheet from the
 * real folder can never be read with the rules for made-up rows.
 */
export const isSimulatedFolder = (settings: ImportSettings, folder: string): boolean => folder === settings.simulated.folder

/**
 * Real and made-up prices never share a database. Returns why a sheet of one
 * kind may not be written, or null when it may. Checked when a sheet is picked
 * up and again in the transaction that writes it.
 */
export function mixedDataRefusal(executor: Executor, retailer: Retailer, isSimulatedSheet: boolean): StageResult | null {
  const counts = createProductRepository(executor).countBySimulated(retailer.id)
  const hint = 'Use a separate database (DATABASE_PATH)'
  if (isSimulatedSheet && counts.real > 0) {
    return { status: 'failed', errorCode: 'mixed_data', errorDetail: `This database holds real ${retailer.name} prices. ${hint} for the simulated sheet` }
  }
  if (!isSimulatedSheet && counts.simulated > 0) {
    return { status: 'failed', errorCode: 'mixed_data', errorDetail: `This database holds simulated ${retailer.name} prices. ${hint} for real ones` }
  }
  return null
}

/**
 * One database holds one store's prices for a retailer: a product's history
 * is not kept per store, so a second store's prices would be read as
 * corrections of the first's. Returns why a sheet may not be written for the
 * store, or null when it may. A store that was set wrong and took in nothing
 * can simply be set right.
 */
export function otherStoreRefusal(executor: Executor, retailer: Retailer, storeNumber: string): StageResult | null {
  const onFile = createPriceObservationRepository(executor).findOtherStore(retailer.id, storeNumber)
  if (onFile === null) return null
  return {
    status: 'failed',
    errorCode: 'other_store',
    errorDetail: `This database holds ${retailer.name} prices for store ${onFile}. Set LOWES_STORE_NUMBER back to ${onFile}, or use a separate database (DATABASE_PATH) for store ${storeNumber}`,
  }
}

const pad = (value: number): string => String(value).padStart(2, '0')

/** Today's date on this computer, as YYYY-MM-DD. Prices are read and typed in by a person here, on local dates. */
export function localIsoDate(ms: number): string {
  const date = new Date(ms)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}
