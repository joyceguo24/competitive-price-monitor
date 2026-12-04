import { FileSpreadsheet } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Callout } from '@/components/ui/callout'
import { cardClass } from '@/components/ui/card'
import type { SheetIssueView, SheetReport } from '@/db/queries/run-detail'
import { cn } from '@/lib/utils'
import { refusalLabel, SEVERITY_LABELS } from '../labels'

function IssueTable({ sheet }: Readonly<{ sheet: SheetReport }>) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-left text-sm">
        <caption className="border-b bg-muted/40 px-3 py-2 text-left text-xs text-muted-foreground">
          {sheet.issueCount === sheet.issues.length
            ? `${sheet.issueCount} ${sheet.issueCount === 1 ? 'problem' : 'problems'}. Line 1 is the header.`
            : `Showing the first ${sheet.issues.length} of ${sheet.issueCount} problems. Fix these and save the sheet again to see the rest.`}
        </caption>
        <thead className="text-xs text-muted-foreground">
          <tr>
            <th scope="col" className="px-3 py-2 font-medium">
              Line
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Column
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Problem
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              What was done
            </th>
          </tr>
        </thead>
        <tbody>
          {sheet.issues.map((issue: SheetIssueView) => {
            const imported = issue.severity === 'warning' && !issue.needsConfirmation
            return (
              <tr key={issue.id} className="border-t border-border/70 align-top">
                <td className="px-3 py-2 tabular-nums">{issue.line}</td>
                <td className="px-3 py-2 font-mono text-xs">{issue.columnName ?? 'whole row'}</td>
                <td className="px-3 py-2 break-words">{issue.message}</td>
                <td className="px-3 py-2">
                  <Badge tone={imported ? 'neutral' : issue.severity === 'error' ? 'danger' : 'warning'} size="sm">
                    {imported ? 'Imported' : SEVERITY_LABELS[issue.severity]}
                  </Badge>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function Sheet({ sheet }: Readonly<{ sheet: SheetReport }>) {
  const headingId = `sheet-${sheet.id}-heading`
  return (
    <section aria-labelledby={headingId} className={cn(cardClass, 'flex flex-col gap-3 p-4')}>
      <h3 id={headingId} className="flex flex-wrap items-center gap-2 text-sm font-semibold break-all">
        <FileSpreadsheet aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        {sheet.fileName} <span className="font-normal text-muted-foreground">({sheet.retailerName})</span>
      </h3>
      {sheet.refusalCode === null ? (
        <p className="text-sm">
          Read for store {sheet.storeNumber}. {sheet.rowsRead} rows read: {sheet.rowsImported} imported, {sheet.rowsUnchanged} already on file, {sheet.rowsRejected} left out.
          {sheet.rowsFlagged > 0 && ` ${sheet.rowsFlagged} imported ${sheet.rowsFlagged === 1 ? 'price needs' : 'prices need'} checking.`}
        </p>
      ) : (
        <Callout tone="danger" role="alert">
          <p>
            Nothing was imported from this sheet. {refusalLabel(sheet.refusalCode)}
            {sheet.refusalDetail === null ? '.' : `: ${sheet.refusalDetail}`}
          </p>
        </Callout>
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
