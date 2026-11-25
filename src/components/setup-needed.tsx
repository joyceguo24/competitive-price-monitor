/** Shown when the database is missing or behind the code. */
export function SetupNeeded() {
  return (
    <p role="alert" className="rounded-md border border-destructive/40 p-4 text-sm">
      The database is not set up. Run <code className="font-mono">npm run setup</code> and reload.
    </p>
  )
}

export function LoadingNote({ label }: Readonly<{ label: string }>) {
  return <p className="text-sm text-muted-foreground">{label}</p>
}
