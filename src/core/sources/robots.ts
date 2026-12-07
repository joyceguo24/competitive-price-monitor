/**
 * Reads a site's robots.txt (RFC 9309) for one crawler, and says whether a
 * path may be fetched. Pure: text in, rules out.
 *
 * The group for the crawler's own token is used when there is one, the `*`
 * group otherwise; several groups for the same agent are read as one. Among
 * the rules that match a path the longest pattern wins, and an `allow` wins a
 * tie. `*` matches any run of characters and a final `$` anchors the end.
 */

export type RobotsRule = Readonly<{ allow: boolean; pattern: string }>

export type RobotsRules = Readonly<{
  rules: readonly RobotsRule[]
  /** Sitemaps the file names, for any agent. */
  sitemaps: readonly string[]
  /** The pause the file asks for between requests, in seconds, when it asks for one. */
  crawlDelaySeconds: number | null
}>

type Line = Readonly<{ key: string; value: string }>

type Group = Readonly<{ agents: readonly string[]; rules: readonly RobotsRule[]; crawlDelaySeconds: number | null }>

const ANY_AGENT = '*'
const ROBOTS_PATH = '/robots.txt'
/** RFC 9309 asks a crawler to read at least 500 KiB of the file; anything past it is left unread. */
export const MAX_ROBOTS_CHARS = 500 * 1024

const readLine = (raw: string): Line | null => {
  const text = raw.replace(/#.*$/, '').trim()
  const colon = text.indexOf(':')
  if (colon <= 0) return null
  return { key: text.slice(0, colon).trim().toLowerCase(), value: text.slice(colon + 1).trim() }
}

const parseDelay = (value: string): number | null => {
  const seconds = Number(value)
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : null
}

type Reading = Readonly<{ done: readonly Group[]; open: Group | null; inRules: boolean }>

const EMPTY_GROUP: Group = Object.freeze({ agents: [], rules: [], crawlDelaySeconds: null })

const closed = (reading: Reading): readonly Group[] =>
  reading.open === null || reading.open.agents.length === 0 ? reading.done : [...reading.done, reading.open]

/** One line read into the groups so far. An agent line after rules opens a new group. */
function readInto(reading: Reading, { key, value }: Line): Reading {
  const open = reading.open ?? EMPTY_GROUP
  if (key === 'user-agent') {
    const agent = value.toLowerCase()
    if (reading.inRules) return { done: closed(reading), open: { ...EMPTY_GROUP, agents: [agent] }, inRules: false }
    return { ...reading, open: { ...open, agents: [...open.agents, agent] } }
  }
  if (key === 'allow' || key === 'disallow') {
    // An empty disallow forbids nothing; an empty allow says nothing.
    const rules = value === '' ? open.rules : [...open.rules, { allow: key === 'allow', pattern: value }]
    return { ...reading, open: { ...open, rules }, inRules: true }
  }
  if (key === 'crawl-delay') return { ...reading, open: { ...open, crawlDelaySeconds: parseDelay(value) }, inRules: true }
  return reading
}

/** Splits the file into groups: agent lines that follow one another open a group, and the rules after them belong to it. */
const readGroups = (lines: readonly Line[]): readonly Group[] => closed(lines.reduce<Reading>(readInto, { done: [], open: null, inRules: false }))

/** The product token an agent line names: "price-research-check" in "price-research-check/0.1", as a site copies it from its logs. */
const productTokenOf = (agent: string): string => /^[a-z_-]+/.exec(agent)?.[0] ?? ''

/** True when the agent line names this crawler: its product token, compared without regard to case (RFC 9309, 2.2.1). */
const namesAgent = (agent: string, token: string): boolean => agent !== ANY_AGENT && productTokenOf(agent) !== '' && productTokenOf(agent) === token.toLowerCase()

export function parseRobots(text: string, agentToken: string): RobotsRules {
  const lines = text
    .slice(0, MAX_ROBOTS_CHARS)
    .split(/\r?\n/)
    .flatMap((raw) => readLine(raw) ?? [])
  const sitemaps = lines.filter((line) => line.key === 'sitemap' && line.value !== '').map((line) => line.value)
  const groups = readGroups(lines)
  const own = groups.filter((group) => group.agents.some((agent) => namesAgent(agent, agentToken)))
  const chosen = own.length > 0 ? own : groups.filter((group) => group.agents.includes(ANY_AGENT))
  return {
    rules: chosen.flatMap((group) => group.rules),
    sitemaps,
    crawlDelaySeconds: chosen.map((group) => group.crawlDelaySeconds).find((delay) => delay !== null) ?? null,
  }
}

/**
 * Whether a pattern matches a path from its start. Each `*` matches any run
 * of characters, and a final `$` anchors the end. Matched piece by piece,
 * leftmost first, which is enough for `*` and keeps the time linear in the
 * path whatever the pattern holds: the site writes both, so neither may be
 * able to make a check slow.
 */
export function matchesPattern(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith('$')
  const [first = '', ...rest] = (anchored ? pattern.slice(0, -1) : pattern).split('*')
  if (!path.startsWith(first)) return false
  if (rest.length === 0) return !anchored || path.length === first.length
  const middle = rest.slice(0, -1)
  const last = rest.at(-1) ?? ''
  const afterMiddle = middle.reduce<number | null>((at, piece) => {
    if (at === null) return null
    const found = path.indexOf(piece, at)
    return found < 0 ? null : found + piece.length
  }, first.length)
  if (afterMiddle === null) return false
  if (anchored) return path.length - last.length >= afterMiddle && path.endsWith(last)
  return path.indexOf(last, afterMiddle) >= 0
}

/** Whether the path (with its query) may be fetched. robots.txt itself always may. */
export function isPathAllowed(robots: RobotsRules, pathAndQuery: string): boolean {
  if (pathAndQuery === ROBOTS_PATH) return true
  const matching = robots.rules.filter((rule) => matchesPattern(rule.pattern, pathAndQuery))
  const winner = matching.reduce<RobotsRule | null>((best, rule) => {
    if (best === null || rule.pattern.length > best.pattern.length) return rule
    return rule.pattern.length === best.pattern.length && rule.allow ? rule : best
  }, null)
  return winner === null || winner.allow
}
