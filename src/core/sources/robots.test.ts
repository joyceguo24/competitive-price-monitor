import { describe, expect, it } from 'vitest'
import { isPathAllowed, matchesPattern, MAX_ROBOTS_CHARS, parseRobots } from './robots'

const AGENT = 'price-research-check'

/** Fleet Farm's robots.txt as read on 4 December 2026, shortened. */
const FLEET_FARM = `User-Agent: *
Allow: /
Disallow: /api/
Disallow: /account/
Disallow: /cart
Disallow: /checkout/
Disallow: /builder/
Disallow: /*?sort=
Disallow: /*&sort=
Disallow: /*?pageSize=
Disallow: /*?bn=
Disallow: /*?utm_
Disallow: /*sitewide/
Disallow: /quickview/
Disallow: /browse/
Disallow: /search/
Disallow: /hvhapply?jobSeqNo

Host: https://www.fleetfarm.com
Sitemap: https://www.fleetfarm.com/sitemap.xml
`

describe('robots.txt', () => {
  const fleetFarm = parseRobots(FLEET_FARM, AGENT)

  it('allows the product pages, the category pages and the sitemap, and nothing that is disallowed', () => {
    expect(isPathAllowed(fleetFarm, '/detail/duracell-coppertop-aa-batteries-20-pk/0000000068567')).toBe(true)
    expect(isPathAllowed(fleetFarm, '/category/home-household/electronics/batteries')).toBe(true)
    expect(isPathAllowed(fleetFarm, '/sitemap.xml')).toBe(true)
    expect(isPathAllowed(fleetFarm, '/sitemap/12.xml')).toBe(true)
    expect(isPathAllowed(fleetFarm, '/search/batteries')).toBe(false)
    expect(isPathAllowed(fleetFarm, '/browse/batteries')).toBe(false)
    expect(isPathAllowed(fleetFarm, '/api/products')).toBe(false)
    // A pattern is a prefix: /cart also covers what starts with it.
    expect(isPathAllowed(fleetFarm, '/cartridges/x')).toBe(false)
    expect(isPathAllowed(fleetFarm, '/category/batteries?sort=price')).toBe(false)
    expect(isPathAllowed(fleetFarm, '/category/batteries?page=2&sort=price')).toBe(false)
    expect(isPathAllowed(fleetFarm, '/category/batteries?page=2')).toBe(true)
    expect(isPathAllowed(fleetFarm, '/detail/x/1?utm_source=mail')).toBe(false)
    expect(isPathAllowed(fleetFarm, '/a/sitewide/b')).toBe(false)
    expect(fleetFarm.sitemaps).toEqual(['https://www.fleetfarm.com/sitemap.xml'])
    expect(fleetFarm.crawlDelaySeconds).toBeNull()
  })

  it('takes the group that names the crawler over the one for every crawler', () => {
    const text = `User-agent: *\nDisallow: /\n\nUser-agent: Price-Research-Check\nDisallow: /private\nCrawl-delay: 7\n`
    const robots = parseRobots(text, AGENT)
    expect(isPathAllowed(robots, '/detail/x')).toBe(true)
    expect(isPathAllowed(robots, '/private/x')).toBe(false)
    expect(robots.crawlDelaySeconds).toBe(7)
    expect(isPathAllowed(parseRobots(text, 'other-bot'), '/detail/x')).toBe(false)
  })

  it('reads agent lines that follow one another as one group, and two groups for one agent as one', () => {
    const text = `User-agent: a\nUser-agent: *\nDisallow: /one\n\nUser-agent: *\nDisallow: /two\n`
    const robots = parseRobots(text, AGENT)
    expect(isPathAllowed(robots, '/one')).toBe(false)
    expect(isPathAllowed(robots, '/two')).toBe(false)
    expect(isPathAllowed(robots, '/three')).toBe(true)
  })

  it('lets the longest matching pattern decide, and an allow win a tie', () => {
    const robots = parseRobots(`User-agent: *\nDisallow: /shop\nAllow: /shop/batteries\nDisallow: /same\nAllow: /same\n`, AGENT)
    expect(isPathAllowed(robots, '/shop/tools')).toBe(false)
    expect(isPathAllowed(robots, '/shop/batteries/aa')).toBe(true)
    expect(isPathAllowed(robots, '/same')).toBe(true)
  })

  it('anchors a pattern that ends with $, and reads * as any run of characters', () => {
    const robots = parseRobots(`User-agent: *\nDisallow: /*.pdf$\nDisallow: /a*b\n`, AGENT)
    expect(isPathAllowed(robots, '/files/manual.pdf')).toBe(false)
    expect(isPathAllowed(robots, '/files/manual.pdf?x=1')).toBe(true)
    expect(isPathAllowed(robots, '/axxb')).toBe(false)
    expect(isPathAllowed(robots, '/ax')).toBe(true)
  })

  it('allows everything when nothing applies: no file, no group for anyone, or an empty disallow', () => {
    expect(isPathAllowed(parseRobots('', AGENT), '/anything')).toBe(true)
    expect(isPathAllowed(parseRobots('User-agent: other\nDisallow: /\n', AGENT), '/anything')).toBe(true)
    expect(isPathAllowed(parseRobots('User-agent: *\nDisallow:\n', AGENT), '/anything')).toBe(true)
  })

  it('ignores comments, blank lines, unknown keys and a crawl delay that is not a number', () => {
    const robots = parseRobots(`# comment\nUser-agent: * # everyone\nFoo: bar\nnot a rule\nCrawl-delay: soon\nDisallow: /x # no\n`, AGENT)
    expect(isPathAllowed(robots, '/x')).toBe(false)
    expect(robots.crawlDelaySeconds).toBeNull()
  })

  it('always allows robots.txt itself', () => {
    expect(isPathAllowed(parseRobots('User-agent: *\nDisallow: /\n', AGENT), '/robots.txt')).toBe(true)
  })

  it('escapes characters that mean something in a regular expression', () => {
    const robots = parseRobots('User-agent: *\nDisallow: /hvhapply?jobSeqNo\nDisallow: /a.b\n', AGENT)
    expect(isPathAllowed(robots, '/hvhapply?jobSeqNo=4')).toBe(false)
    expect(isPathAllowed(robots, '/hvhapplyxjobSeqNo')).toBe(true)
    expect(isPathAllowed(robots, '/axb')).toBe(true)
  })

  it('takes a group only for the crawler\'s own token, not for a shorter name or an empty one', () => {
    const text = 'User-agent: *\nDisallow: /all\n\nUser-agent: price\nDisallow: /\n\nUser-agent:\nDisallow: /\n'
    const robots = parseRobots(text, AGENT)
    expect(isPathAllowed(robots, '/detail/x')).toBe(true)
    expect(isPathAllowed(robots, '/all')).toBe(false)
  })

  it('takes a group that names the crawler as its user agent reads, version and all', () => {
    const robots = parseRobots('User-agent: *\nDisallow: /private\n\nUser-agent: price-research-check/0.1\nDisallow: /\n', AGENT)
    expect(isPathAllowed(robots, '/detail/x')).toBe(false)
  })

  it('reads no further than the first 500 KiB of a file', () => {
    const padding = '#'.repeat(MAX_ROBOTS_CHARS)
    const robots = parseRobots(`User-agent: *\nDisallow: /early\n${padding}\nDisallow: /late\n`, AGENT)
    expect(isPathAllowed(robots, '/early')).toBe(false)
    expect(isPathAllowed(robots, '/late')).toBe(true)
  })
})

describe('robots.txt patterns', () => {
  it.each([
    ['/cart', '/cartridges/x', true],
    ['/cart', '/car', false],
    ['/cart$', '/cart', true],
    ['/cart$', '/cart/x', false],
    ['/*?sort=', '/category/x?page=2&sort=1', false],
    ['/*?sort=', '/category/x?sort=1', true],
    ['/*.pdf$', '/files/a.pdf', true],
    ['/*.pdf$', '/files/a.pdf?x', false],
    ['/a*b*c', '/a-b-c-d', true],
    ['/a*b*c', '/a-c-b', false],
    ['/a*b$', '/ab', true],
    ['/a*ab$', '/ab', false],
    ['*', '/anything', true],
    ['', '/anything', true],
  ])('%s against %s: %s', (pattern, path, expected) => {
    expect(matchesPattern(pattern, path)).toBe(expected)
  })

  it('stays quick whatever the pattern holds: many wildcards against a long path that does not match', () => {
    const pattern = `/${'*a'.repeat(40)}*z`
    const path = `/detail/${'a'.repeat(5_000)}-batteries/123`
    const started = performance.now()
    expect(matchesPattern(pattern, path)).toBe(false)
    expect(performance.now() - started).toBeLessThan(50)
  })
})

