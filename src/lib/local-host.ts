/**
 * The dashboard has no sign-in and is meant for this computer only. Binding
 * to 127.0.0.1 stops other machines; this check also stops a web page that
 * points its own domain name at 127.0.0.1 (DNS rebinding), because such a
 * request arrives carrying that foreign name in its Host header.
 */

const LOCAL_HOSTNAMES: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '[::1]'])
const HOST_HEADER_PATTERN = /^[A-Za-z0-9.\-[\]:]+$/

/** True when a Host header names this computer. A missing or malformed header is not local. */
export function isLocalHost(hostHeader: string | null | undefined): boolean {
  if (hostHeader === null || hostHeader === undefined || !HOST_HEADER_PATTERN.test(hostHeader)) return false
  try {
    return LOCAL_HOSTNAMES.has(new URL(`http://${hostHeader}`).hostname)
  } catch {
    return false
  }
}
