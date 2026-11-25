import { type NextRequest, NextResponse } from 'next/server'
import { isLocalHost } from '@/lib/local-host'

const HTTP_FORBIDDEN = 403

/**
 * Runs before every request, pages, actions and static files alike (no
 * matcher, on purpose). Anything not addressed to this computer by name is
 * refused. See `isLocalHost` for why.
 */
export function proxy(request: NextRequest): NextResponse {
  const forwardedHost = request.headers.get('x-forwarded-host')
  const isLocal = isLocalHost(request.headers.get('host')) && (forwardedHost === null || isLocalHost(forwardedHost))
  if (!isLocal) {
    return new NextResponse('Forbidden: this dashboard only answers on this computer.', { status: HTTP_FORBIDDEN })
  }
  return NextResponse.next()
}
