import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import type { Executor } from '@/db/connection'
import { createSnapshotRepository, type Snapshot } from '@/db/repositories/snapshots'
import { redactSecrets, redactSecretValues } from '@/lib/logger'

/**
 * The archive of raw responses (design doc 5.2): acquire once, parse many
 * times. A response is written to disk before anything reads it, files are
 * named by the hash of their content and never changed, and credentials are
 * removed before the hash is taken.
 */

export type SnapshotCapture = Readonly<{
  retailerId: number
  retailerSlug: string
  kind: Snapshot['kind']
  /** The request without its key. */
  url: string
  body: string
  storeIdSeen: string | null
  capturedAt: number
  captureMode: Snapshot['captureMode']
  /** The archive file's extension. Responses are JSON; a price sheet is kept as the CSV it is; a retailer's own pages as the HTML, XML or text they are. */
  extension?: ArchiveExtension
}>

export type ArchiveExtension = 'json' | 'csv' | 'html' | 'xml' | 'txt'

/**
 * Kept compressed on disk. A retailer's own page is about a megabyte of HTML,
 * nearly all of it markup, and a run reads over a hundred of them. The hash is
 * still taken of the text, so a file is checked against what it holds.
 */
const COMPRESSED: ReadonlySet<ArchiveExtension> = new Set(['html', 'xml'])
const GZIP_SUFFIX = '.gz'

/** A file the archive was asked to touch lies outside its folder. */
export class SnapshotPathError extends Error {
  constructor() {
    super('An archive path leaves the archive folder')
    this.name = 'SnapshotPathError'
  }
}

export class SnapshotIntegrityError extends Error {
  constructor(snapshotId: number) {
    super(`Archived response ${snapshotId} does not match its recorded hash`)
    this.name = 'SnapshotIntegrityError'
  }
}

export type SnapshotStore = Readonly<{
  /** Writes the file, then the index row. `executor` lets the row join the caller's transaction. */
  save: (executor: Executor, capture: SnapshotCapture) => Snapshot
  /** Reads an archived response, refusing one whose content no longer matches its hash. */
  read: (snapshot: Snapshot) => string
}>

const hashOf = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex')

/**
 * The hash a body will be archived under. Credentials are removed first, so
 * this is the hash of what is stored, not of the bytes that arrived.
 */
export const contentHashOf = (body: string, captureMode: Snapshot['captureMode']): string => hashOf(storedBody(body, captureMode))

/**
 * A body as it is archived. A response may quote the request, key and all, so
 * anything shaped like a credential goes. A hand-entered sheet was never near
 * a request: only the configured credentials themselves are removed from it,
 * and the rest is kept exactly as it was saved.
 */
const storedBody = (body: string, captureMode: Snapshot['captureMode']): string =>
  captureMode === 'import' ? redactSecretValues(body) : redactSecrets(body)

const fileContent = (body: string, compressed: boolean): string | Buffer => (compressed ? gzipSync(Buffer.from(body, 'utf8')) : body)

/**
 * A compressed file that no longer opens, or that unpacks to more than the
 * text it was stored from, is as untrustworthy as one whose hash is wrong.
 */
const unzipped = (content: Buffer, snapshot: Snapshot): string => {
  try {
    return gunzipSync(content, { maxOutputLength: Math.max(1, snapshot.byteSize) }).toString('utf8')
  } catch {
    throw new SnapshotIntegrityError(snapshot.id)
  }
}

const monthFolder = (at: number): string => new Date(at).toISOString().slice(0, 7)

const FOLDER_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export function createSnapshotStore(rawDirectory: string): SnapshotStore {
  const root = path.resolve(rawDirectory)
  /** The absolute path of an archive file, refusing anything that would land outside the archive. */
  const locate = (relativePath: string): string => {
    const target = path.resolve(root, relativePath)
    if (!target.startsWith(`${root}${path.sep}`)) throw new SnapshotPathError()
    return target
  }

  const writeOnce = (relativePath: string, content: string | Buffer): void => {
    const target = locate(relativePath)
    mkdirSync(path.dirname(target), { recursive: true })
    // Write beside the target and rename: a crash can leave a stray temp file, never half a response.
    const temporary = `${target}.${process.pid}.tmp`
    writeFileSync(temporary, content)
    renameSync(temporary, target)
  }

  return Object.freeze({
    save: (executor: Executor, capture: SnapshotCapture): Snapshot => {
      if (!FOLDER_NAME.test(capture.retailerSlug)) throw new SnapshotPathError()
      const body = storedBody(capture.body, capture.captureMode)
      const url = redactSecrets(capture.url)
      const contentHash = hashOf(body)
      const snapshots = createSnapshotRepository(executor)
      const existing = snapshots.findByHashAndUrl(contentHash, url)
      if (existing !== null) return existing
      const extension = capture.extension ?? 'json'
      const compressed = COMPRESSED.has(extension)
      const fileName = `${capture.kind}-${contentHash}.${extension}${compressed ? GZIP_SUFFIX : ''}`
      const relativePath = path.posix.join(capture.retailerSlug, monthFolder(capture.capturedAt), fileName)
      writeOnce(relativePath, fileContent(body, compressed))
      return snapshots.insertOrGet({
        retailerId: capture.retailerId,
        kind: capture.kind,
        url,
        path: relativePath,
        contentHash,
        byteSize: Buffer.byteLength(body, 'utf8'),
        storeIdSeen: capture.storeIdSeen,
        capturedAt: capture.capturedAt,
        captureMode: capture.captureMode,
      })
    },

    read: (snapshot: Snapshot): string => {
      const file = locate(snapshot.path)
      const body = snapshot.path.endsWith(GZIP_SUFFIX) ? unzipped(readFileSync(file), snapshot) : readFileSync(file, 'utf8')
      if (hashOf(body) !== snapshot.contentHash) throw new SnapshotIntegrityError(snapshot.id)
      return body
    },
  })
}
