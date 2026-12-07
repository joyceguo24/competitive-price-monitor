/**
 * The text that names an imported file in `fetch_tasks.url` and
 * `snapshots.url`: `import:<folder>/<file name>`. Pure, like the request
 * text of an API call, so every layer names a file the same way.
 */

const SCHEME = 'import:'
const FOLDER_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export class ImportRequestError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ImportRequestError'
  }
}

export type ImportRequest = Readonly<{ folder: string; name: string }>

const isFileName = (name: string): boolean => name !== '' && name !== '.' && name !== '..' && !/[/\\\0]/.test(name)

export function importRequest(folder: string, name: string): string {
  if (!FOLDER_NAME.test(folder)) throw new ImportRequestError('The folder name is not valid')
  if (!isFileName(name)) throw new ImportRequestError('The file name is not valid')
  return `${SCHEME}${folder}/${encodeURIComponent(name)}`
}

export function parseImportRequest(text: string): ImportRequest {
  const [folder, encoded, ...rest] = text.startsWith(SCHEME) ? text.slice(SCHEME.length).split('/') : []
  if (folder === undefined || encoded === undefined || rest.length > 0 || !FOLDER_NAME.test(folder)) {
    throw new ImportRequestError('Not an import request')
  }
  let name: string
  try {
    name = decodeURIComponent(encoded)
  } catch {
    throw new ImportRequestError('Not an import request')
  }
  if (!isFileName(name)) throw new ImportRequestError('Not an import request')
  return { folder, name }
}
