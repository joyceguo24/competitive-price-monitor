import type { SheetIssueView, SheetReport } from '@/db/queries/run-detail'
import { refusalLabel, SEVERITY_LABELS } from '../labels'

function IssueTable({ sheet }: Readonly<{ sheet: SheetReport }>) {
  return (
    <table className="w-full text-left text-sm">
      <caption className="mb-1 text-left text-muted-foreground">
        {sheet.issueCount === sheet.issues.length
          ? `${sheet.issueCount} ${sheet.issueCount === 1 ? 'problem' : 'problems'}. Line 1 is the header.`
          : `Showing the first ${sheet.issues.length} of ${sheet.issueCount} problems. Fix these and save the sheet again to see the rest.`}
      </caption>
      <thead className="text-muted-foreground">
        <tr>
          <th scope="col" className="py-1 pr-4 font-normal">Line</th>
          <th scope="col" className="py-1 pr-4 font-normal">Column</th>
          <th scope="col" className="py-1 pr-4 font-normal">Problem</th>
          <th scope="col" className="py-1 font-normal">What was done</th>
        </tr>
      </thead>
      <tbody>
        {sheet.issues.map((issue: SheetIssueView) => (
          <tr key={issue.id} className="border-t align-top">
            <td className="py-1.5 pr-4 tabular-nums">{issue.line}</td>
            <td className="py-1.5 pr-4 font-mono text-xs">{issue.columnName ?? 'whole row'}</td>
            <td className="py-1.5 pr-4 break-words">{issue.message}</td>
            <td className="py-1.5">{issue.severity === 'warning' && !issue.needsConfirmation ? 'Imported' : SEVERITY_LABELS[issue.severity]}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Sheet({ sheet }: Readonly<{ sheet: SheetReport }>) {
  const headingId = `sheet-${sheet.id}-heading`
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3 rounded-lg border p-4">
      <h3 id={headingId} className="text-sm font-medium break-all">
        {sheet.fileName} <span className="font-normal text-muted-foreground">({sheet.retailerName})</span>
      </h3>
      {sheet.refusalCode === null ? (
        <p className="text-sm">
          Read for store {sheet.storeNumber}. {sheet.rowsRead} rows read: {sheet.rowsImported} imported, {sheet.rowsUnchanged} already on file, {sheet.rowsRejected} left out.
          {sheet.rowsFlagged > 0 && ` ${sheet.rowsFlagged} imported ${sheet.rowsFlagged === 1 ? 'price needs' : 'prices need'} checking.`}
        </p>
      ) : (
        <p role="alert" className="text-sm">
          Nothing was imported from this sheet. {refusalLabel(sheet.refusalCode)}
          {sheet.refusalDetail === null ? '.' : `: ${sheet.refusalDetail}`}
        </p>
      )}
      {sheet.issueCount > 0 && <IssueTable sheet={sheet} />}
    </section>
  )
}

/** The price sheets a run read, each with its row problems by line and column. */
export function SheetReports({ sheets }: Readonly<{ sheets: readonly SheetReport[] }>) {
  if (sheets.length === 0) {
    return <p className="text-sm text-muted-foreground">This run read no new price sheet.</p>
  }
  return (
    <div className="flex flex-col gap-4">
      {sheets.map((sheet) => (
        <Sheet key={sheet.id} sheet={sheet} />
      ))}
    </div>
  )
}
