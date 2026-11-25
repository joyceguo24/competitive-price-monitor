/** The one response envelope every route handler returns. */
export type ApiResponse<T> = Readonly<{
  success: boolean
  data?: T
  error?: string
  meta?: Readonly<{ total: number; page: number; limit: number }>
}>

const NO_STORE = { 'Cache-Control': 'no-store' } as const

export function apiSuccess<T>(data: T): Response {
  return Response.json({ success: true, data } satisfies ApiResponse<T>, { headers: NO_STORE })
}

export function apiFailure(error: string, status: number): Response {
  return Response.json({ success: false, error } satisfies ApiResponse<never>, { status, headers: NO_STORE })
}
