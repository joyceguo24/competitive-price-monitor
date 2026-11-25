// P0.0 feasibility spike for Home Depot. Throwaway: nothing here ships.
//
// Opens the installed Chrome, visible, with its real user agent and a profile
// kept in spike/.chrome-profile. No stealth, no proxies, no interaction with
// any challenge. Loads the given URLs one at a time, at least 10 s apart, and
// stops at the first page that looks like a refusal.
//
// Usage: node hd-spike.mjs <run-name> <url> [<url> ...]

import { chromium } from 'playwright-core'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const PROFILE_DIR = path.join(HERE, '.chrome-profile')
const FIXTURE_DIR = path.join(HERE, 'fixtures', 'homedepot')
const ALLOWED_HOST = 'www.homedepot.com'
const DISALLOWED_PATH = /\/s\/|Ntt-|Ntk-|Search\?|AjaxNavigation|\/compare\?|\/p\/qv\/|\/b\/Featured-Products/
const MIN_GAP_MS = 10_000
const JITTER_MS = 4_000
const SETTLE_TIMEOUT_MS = 30_000
const BLOCK_PATTERNS = [/access denied/i, /something went wrong/i, /robot or human/i]

const say = (line) => process.stdout.write(`${line}\n`)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function assertAllowed(url) {
  const parsed = new URL(url)
  if (parsed.hostname !== ALLOWED_HOST) throw new Error(`Not a Home Depot URL: ${url}`)
  if (DISALLOWED_PATH.test(parsed.pathname + parsed.search)) {
    throw new Error(`robots.txt disallows this path: ${url}`)
  }
}

function slugFor(index, url) {
  const parsed = new URL(url)
  const tail = (parsed.pathname + parsed.search).replace(/[^a-zA-Z0-9]+/g, '-').slice(0, 80)
  return `${String(index + 1).padStart(2, '0')}${tail}`
}

// Waits for the page to become a real page. Never clicks or types anything.
async function settle(page) {
  const deadline = Date.now() + SETTLE_TIMEOUT_MS
  let state = { title: '', textLength: 0, sample: '' }
  while (Date.now() < deadline) {
    state = await page
      .evaluate(() => ({
        title: document.title,
        textLength: document.body ? document.body.innerText.length : 0,
        sample: document.body ? document.body.innerText.slice(0, 300) : '',
      }))
      .catch(() => state)
    if (/error page|access denied/i.test(state.title)) return { ...state, outcome: 'refused' }
    if (state.textLength > 1500) return { ...state, outcome: 'loaded' }
    await sleep(1500)
  }
  const refused = BLOCK_PATTERNS.some((p) => p.test(state.title) || p.test(state.sample))
  return { ...state, outcome: refused ? 'refused' : 'stuck' }
}

// Scrolls to the bottom in steps so lazily loaded sections render.
async function scrollThrough(page) {
  for (let step = 0; step < 8; step += 1) {
    await page.mouse.wheel(0, 1400)
    await sleep(700)
  }
  await page.evaluate(() => window.scrollTo(0, 0))
  await sleep(500)
}

// Runs inside the page. Reports where data can be read from; changes nothing.
function inspectPage() {
  const text = document.body ? document.body.innerText : ''
  const jsonLd = [...document.querySelectorAll('script[type="application/ld+json"]')].map((node) => {
    try {
      return JSON.parse(node.textContent)
    } catch {
      return { parseError: true }
    }
  })
  const productLinks = new Map()
  for (const anchor of document.querySelectorAll('a[href*="/p/"]')) {
    const href = anchor.href.split('?')[0]
    const label = anchor.innerText.trim().replace(/\s+/g, ' ')
    if (!productLinks.has(href) || (label && !productLinks.get(href))) productLinks.set(href, label.slice(0, 140))
  }
  const categoryLinks = new Map()
  for (const anchor of document.querySelectorAll('a[href*="/b/"]')) {
    if (/Batter/i.test(anchor.href)) categoryLinks.set(anchor.href.split('?')[0], anchor.innerText.trim().slice(0, 80))
  }
  const labelled = {}
  for (const label of ['Internet #', 'Model #', 'Store SKU #', 'Store SO SKU #', 'UPC']) {
    const match = text.match(new RegExp(`${label.replace('#', '\\s?#')}\\s*:?\\s*([A-Za-z0-9-]+)`))
    if (match) labelled[label] = match[1]
  }
  const testIds = {}
  for (const node of document.querySelectorAll('[data-testid]')) {
    const id = node.getAttribute('data-testid')
    testIds[id] = (testIds[id] || 0) + 1
  }
  return {
    title: document.title,
    h1: document.querySelector('h1') ? document.querySelector('h1').innerText.trim() : null,
    textLength: text.length,
    storeHeader: (text.match(/\n([A-Za-z .'-]{3,30})\n+\s*\d{1,2}(?:AM|PM)\n+\s*(\d{5})/) || []).slice(1, 3),
    resultCountText: (text.match(/([\d,]+)\s+(?:Results|results|items)/) || [null])[0],
    dollarAmounts: (text.match(/\$\s?\d+(?:\.\d{2})?/g) || []).length,
    outOfStockMentions: (text.match(/out of stock|unavailable|sold out/gi) || []).length,
    promoMentions: (text.match(/Save \$|% off|Was \$|Special Buy|Bulk Price/gi) || []).length,
    embeddedState: ['__APOLLO_STATE__', '__NEXT_DATA__', '__THD_STATE__', '__PRELOADED_STATE__'].filter((key) => key in window),
    jsonLd,
    labelled,
    productLinks: [...productLinks.entries()].slice(0, 60),
    categoryLinks: [...categoryLinks.entries()].slice(0, 60),
    testIds: Object.entries(testIds)
      .filter(([id]) => /price|pod|product|pagin|avail|fulfil|brand|model|spec|store/i.test(id))
      .slice(0, 80),
    nextPageLinks: [...document.querySelectorAll('a[href*="Nao="]')].map((a) => a.href).slice(0, 8),
  }
}

async function visit(page, url, index) {
  const apiCalls = new Map()
  const onResponse = (response) => {
    const target = response.url()
    if (!target.includes('graphql')) return
    const opname = new URL(target).searchParams.get('opname') || 'unknown'
    apiCalls.set(opname, (apiCalls.get(opname) || 0) + 1)
  }
  page.on('response', onResponse)
  const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 })
  const settled = await settle(page)
  const result = {
    url,
    finalUrl: page.url(),
    httpStatus: response ? response.status() : null,
    outcome: settled.outcome,
    titleAtSettle: settled.title,
  }
  if (settled.outcome !== 'loaded') {
    page.off('response', onResponse)
    return { ...result, sample: settled.sample }
  }
  await scrollThrough(page)
  const details = await page.evaluate(inspectPage)
  const slug = slugFor(index, url)
  await writeFile(path.join(FIXTURE_DIR, `${slug}.html`), await page.content(), 'utf8')
  page.off('response', onResponse)
  return { ...result, fixture: `${slug}.html`, pageApiCalls: Object.fromEntries(apiCalls), ...details }
}

async function main() {
  const [runName, ...urls] = process.argv.slice(2)
  if (!runName || urls.length === 0) throw new Error('Usage: node hd-spike.mjs <run-name> <url> [<url> ...]')
  urls.forEach(assertAllowed)
  await mkdir(FIXTURE_DIR, { recursive: true })

  const context = await chromium.launchPersistentContext(PROFILE_DIR, {
    channel: 'chrome',
    headless: false,
    viewport: null,
  })
  const page = context.pages()[0] || (await context.newPage())
  const results = []
  try {
    const webdriverFlag = await page.evaluate(() => navigator.webdriver)
    const userAgent = await page.evaluate(() => navigator.userAgent)
    say(`browser: webdriver=${webdriverFlag} ua=${userAgent}`)
    for (const [index, url] of urls.entries()) {
      if (index > 0) await sleep(MIN_GAP_MS + Math.floor(Math.random() * JITTER_MS))
      const result = await visit(page, url, index)
      results.push(result)
      say(`${index + 1}/${urls.length} ${result.outcome} http=${result.httpStatus} "${result.titleAtSettle}" ${url}`)
      if (result.outcome !== 'loaded') {
        say('Stopping: the site did not serve this page. No further requests.')
        break
      }
    }
  } finally {
    await writeFile(path.join(FIXTURE_DIR, `summary-${runName}.json`), JSON.stringify(results, null, 2), 'utf8')
    await context.close()
  }
}

main().catch((error) => {
  process.stderr.write(`spike failed: ${error.message}\n`)
  process.exitCode = 1
})
