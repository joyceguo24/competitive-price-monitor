/**
 * Tunable thresholds in one place (design doc 14.1). Logic never contains a
 * threshold literal: it receives these values, and each pipeline run stores a
 * snapshot of them in `pipeline_runs.config_snapshot`.
 */

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS

export const DEFAULTS = Object.freeze({
  freshness: Object.freeze({
    /** A price older than this is stale and never drives a recommendation. */
    maxAgeMs: 10 * DAY_MS,
    /** Both sides of a comparison must be observed within this window of each other. */
    maxPairGapMs: 72 * HOUR_MS,
  }),
  serpApi: Object.freeze({
    /** Minimum gap between two calls. */
    minDelayMs: 2_000,
    /** The slowest pace a retailer's settings may ask for. Longer, and one call with its retries would not fit in a job. */
    maxPacingDelayMs: 30_000,
    /** The free plan's hourly ceiling. */
    hourlyCallLimit: 50,
    /** The most the provider returns per page. */
    pageSize: 24,
    /** Stop paginating one query after this many pages. */
    maxPagesPerQuery: 25,
    /** Pages a query is assumed to need before its first response says how many there are. */
    estimatedPagesPerQuery: 20,
    /** Product (detail) calls one run may make; the rest wait for later runs. */
    maxDetailCallsPerRun: 25,
    /**
     * Tighter caps for the categories added on 4 December 2026, whose searches
     * list hundreds of products where the batteries' list about 450: a run of
     * each costs about a twentieth of the free plan's month, on the first pages
     * (the best matches). Their titles carry what the readers need, and a
     * power tool pairs by its model number, which the search already gives, so
     * few product calls are spent.
     */
    categoryLimits: Object.freeze({
      trash_bags: Object.freeze({ maxPagesPerQuery: 8, maxDetailCallsPerRun: 5 }),
      light_bulbs: Object.freeze({ maxPagesPerQuery: 8, maxDetailCallsPerRun: 5 }),
      power_tools: Object.freeze({ maxPagesPerQuery: 6, maxDetailCallsPerRun: 3 }),
    }),
    /** A run with at least this share of its calls done carries on with a warning; below it, it stops for a decision. */
    minDoneRatioBps: 9_000,
    /** A search stops after this many of its pages failed one after another: the provider is not answering. */
    maxFailedPagesInRow: 3,
    /** Product calls stop for the run after this many failed one after another; the products are tried again in a later run. */
    maxFailedDetailCallsInRow: 3,
    /**
     * A collect job that has run this long makes no further call and ends with
     * what it has. It must leave room under `worker.jobTimeoutMs` for one last
     * call with all its retries, at the slowest pace allowed (about five minutes).
     */
    softJobLimitMs: 20 * 60 * 1_000,
    /** Retries for a transient failure (timeout, 5xx). */
    transientRetries: 2,
    /** Wait before the first retry; doubled for each one after. */
    retryDelayMs: 2_000,
    requestTimeoutMs: 60_000,
    /** A response larger than this is refused, not stored. Real ones are under 200 KB. */
    maxResponseBytes: 5_000_000,
    /** The run's product responses must yield the required fields for at least this share, or the parser has drifted. */
    minParseYieldBps: 9_000,
    /** More products than this share without a price means the parser has lost the price field. */
    maxHiddenPriceBps: 2_000,
    /**
     * A few products are stocked only at a nearby store. If more than this
     * share of a run's product responses report another store's stock, the
     * calls are not being answered for our store.
     */
    maxStockElsewhereBps: 5_000,
    /** The check above needs at least this many product responses to mean anything. */
    minStockSample: 5,
    /** A run that would delist more than this share of the active products delists none and says so. */
    maxDelistShareBps: 2_000,
  }),
  /**
   * A retailer's own pages, read directly (decision 21): one request at a
   * time, slowly, under the tool's own name, only where robots.txt allows,
   * and never again after a refusal.
   */
  direct: Object.freeze({
    /** Sent with every request. It names the tool and carries nothing personal. */
    userAgent: 'price-research-check/0.1',
    /** The name robots.txt groups are matched against. */
    robotsAgentToken: 'price-research-check',
    /** Minimum gap between two requests to the site. A retailer may ask for a slower pace, never a faster one. */
    minDelayMs: 5_000,
    /** The longest crawl delay robots.txt may ask for. One that asks for more stops the job rather than be ignored. */
    maxCrawlDelayMs: 30_000,
    requestTimeoutMs: 30_000,
    /** A larger page is refused, not stored. A real product page is about 0.9 MB, a sitemap file about 1.1 MB. */
    maxResponseBytes: 5_000_000,
    maxRedirects: 3,
    /** Product pages one run reads; the rest wait for a later run. Fleet Farm lists about 150 batteries. */
    maxProductPagesPerRun: 250,
    /** A sitemap index naming more files than this is not followed. Fleet Farm's names 30. */
    maxSitemapFiles: 60,
    /** The list of product pages is read from the sitemap again once the last reading is older than this. */
    discoveryMaxAgeMs: 7 * DAY_MS,
    /**
     * A collect job that has run this long asks for no further page and ends
     * with what it has. It leaves room under `worker.jobTimeoutMs` for one
     * last request at the slowest pace allowed.
     */
    softJobLimitMs: 25 * 60 * 1_000,
    /** Requests stop for the run after this many in a row went unanswered: a timeout, a dropped connection, a server error. */
    maxFailedInRow: 3,
    /** Below this share of product pages that carry product data, the parser no longer fits the pages. */
    minProductDataBps: 8_000,
    /** After a refusal, no collect job for the retailer starts for this long. */
    blockForMs: DAY_MS,
  }),
  priceSheet: Object.freeze({
    /** Under the data folder: `import/<retailer>/` holds the sheets to import. */
    importFolder: 'import',
    /** A sheet larger than this is refused. A year of weekly battery prices is far smaller. */
    maxFileBytes: 2_000_000,
    /** More sheets than this waiting at once is refused whole. */
    maxFiles: 20,
    maxRows: 5_000,
    /** A price outside these bounds is far more likely a typing slip than a battery price. */
    minPriceCents: 50,
    maxPriceCents: 100_000,
    /** A price that moved by more than this since the last one is flagged for confirmation. */
    largeMoveBps: 5_000,
    /** Row problems kept per sheet. A sheet with more is counted in full but listed up to here. */
    maxIssuesPerSheet: 1_000,
    /** The made-up development sheet. It lives outside the import folder and carries its own store. */
    simulated: Object.freeze({ folder: 'simulated', fileName: 'lowes-batteries-simulated.csv', storeNumber: 'SIM-0000', archiveSuffix: '-simulated' }),
  }),
  pricing: Object.freeze({
    floorMarginBps: 1_500,
    maxChangeBps: 1_500,
    beatBps: 500,
    allowedEndings: Object.freeze([97, 99] as const),
    /** An ending is admissible within the larger of these two distances from the target. */
    endingTolerance: Object.freeze({ minCents: 5, bps: 300 }),
    /** A change smaller than the larger of these two is reported as hold. */
    deadBand: Object.freeze({ minCents: 5, bps: 100 }),
    minMatchConfidence: 0.85,
    /** Competitor pack size divided by ours, in basis points: 0.5x to 2x. */
    packRatioBps: Object.freeze({ min: 5_000, max: 20_000 }),
  }),
  compare: Object.freeze({
    /** A gap smaller than this share of the competitor's price is parity. */
    parityBps: 100,
    outlier: Object.freeze({
      /**
       * How far a competitor's per-unit price must lie from every nearby pack size of the same product to be marked.
       * Set from the Home Depot prices collected on 2026-11-25, on regular prices as the rule reads them: across 60
       * pairs of neighbouring pack sizes a cell cost 13.5% more in one pack than the other at the median, 39% in
       * the widest coin-cell pair (small packs of coin cells carry the largest premium) and 45% in the widest pair
       * that still read as a volume discount (a 30-pack beside a 16-pack). The one price plainly out of line, a
       * 4-pack priced almost as high as the 8-pack, stood 86% apart. The threshold lies between the two.
       */
      thresholdBps: 5_000,
      /** With this many nearby pack sizes agreeing, the price may not move ours; with fewer it is only marked. */
      minSiblingsToHold: 2,
      /** Nearby means between half and twice the pack size, in basis points. */
      siblingPackRatioBps: Object.freeze({ min: 5_000, max: 20_000 }),
    }),
  }),
  /** Simulated cost and volume (design doc 11). Nothing here is real data. */
  simulation: Object.freeze({
    /** Margin on the first observed price, drawn evenly between the bounds, by performance tier. */
    marginBps: Object.freeze({
      economy: Object.freeze({ min: 1_800, max: 3_000 }),
      standard: Object.freeze({ min: 2_500, max: 4_000 }),
      premium: Object.freeze({ min: 3_000, max: 4_500 }),
      unknown: Object.freeze({ min: 2_200, max: 3_800 }),
    }),
    /** Weekly units before scaling, by performance tier. */
    baseWeeklyUnits: Object.freeze({ economy: 30, standard: 24, premium: 14, unknown: 20 }),
    /** The volume multiplier at each tenth of the draw, in basis points. The last steps are the long tail. */
    unitQuantilesBps: Object.freeze([2_500, 4_000, 5_200, 6_400, 7_700, 9_200, 11_000, 13_500, 17_500, 26_000, 60_000] as const),
    /** Larger packs sell fewer units. The first entry whose `maxPack` is not below the pack count applies. */
    packScale: Object.freeze([
      Object.freeze({ maxPack: 4, bps: 10_000 }),
      Object.freeze({ maxPack: 8, bps: 8_500 }),
      Object.freeze({ maxPack: 16, bps: 6_500 }),
      Object.freeze({ maxPack: 24, bps: 5_000 }),
    ] as const),
    largePackBps: 3_500,
    /** The cost file is refused above either limit. */
    maxFileBytes: 5 * 1024 * 1024,
    maxFileRows: 50_000,
  }),
  sqlite: Object.freeze({
    busyTimeoutMs: 5_000,
  }),
  normalize: Object.freeze({
    /** Products written per transaction; the job can be cancelled between batches. */
    writeBatchSize: 200,
    /** Below this share of in-scope products with complete attributes (basis points), the job ends with a warning. */
    minCompleteBps: 9_500,
    /** How many unknown brands and incomplete products one job names in the log. */
    reportLimit: 25,
  }),
  match: Object.freeze({
    /** The probability that a rule's match type is right (design doc 7.3). */
    confidence: Object.freeze({ R1: 1, R2: 0.97, R3: 0.9, R4: 0.9, R6: 0.7, R7: 0.5 }),
    /** At most this many other-brand `comparable` products are kept for one of ours. */
    comparableFanOut: 3,
    /** An adjudicator verdict at or above this confidence is taken without a person looking. */
    minAutoConfidence: 0.9,
    /** Matches written per transaction; the job can be cancelled between batches. */
    writeBatchSize: 200,
  }),
  /** The golden set a person labels to measure the matching (design doc 7.6). */
  golden: Object.freeze({
    /** How many of our products are drawn for labelling. */
    sampleSize: 40,
    /** The seed of the draw, so the same catalogue always gives the same sample. */
    seed: 20_261_125,
    /** How many near misses a person is asked to single out. */
    hardNegativeTarget: 30,
    /** Where `npm run golden:export` writes the labelled set. */
    exportPath: 'tests/golden/batteries.json',
  }),
  llm: Object.freeze({
    /** How hard the adjudicator model thinks. The task is one small comparison. */
    effort: 'low',
    /** Output tokens allowed per call, thinking included. An answer cut off at this limit goes to a person. */
    maxTokens: 4_000,
    /** A run makes at most this many adjudicator calls, whatever they cost. */
    maxCallsPerRun: 200,
    /** After this many calls of a run have failed outright (no answer at all), no more are made in that run by this worker. */
    maxFailuresPerRun: 5,
    /** Adjudicator calls in flight at once. */
    concurrency: 3,
    /** No new adjudicator call is started once the job has adjudicated for this long. */
    softLimitMs: 15 * 60 * 1_000,
    /**
     * Prices in millionths of a dollar per million tokens (input, output), as
     * published in November 2026. They are used to hold a run to its budget:
     * check them against the current price list when changing models.
     */
    priceMicrousdPerMTok: Object.freeze({
      'claude-opus-5-5': Object.freeze({ input: 4_000_000, output: 20_000_000 }),
      'claude-haiku-5-5': Object.freeze({ input: 100_000, output: 500_000 }),
    }),
    /** What of a product's text the adjudicator is shown. Anything left out is named in the request. */
    input: Object.freeze({
      specificationNames: Object.freeze(['Battery Size', 'Number in Package', 'Cell Type', 'Battery Power Type', 'Voltage', 'Battery Capacity (mAh)', 'Use Type']),
      maxTitleLength: 500,
      /** The longest brand, model, specification name or value passed on. */
      maxSpecificationLength: 200,
      /** How many left-out specifications are named; the rest are counted. */
      maxLeftOutNames: 30,
    }),
  }),
  worker: Object.freeze({
    /** How often an idle worker looks for a queued job. */
    pollIntervalMs: 1_000,
    /** How often a running job proves it is alive. */
    heartbeatIntervalMs: 10_000,
    /** A worker that has not renewed its lease for this long is treated as gone. */
    leaseTtlMs: 60_000,
    /** A single job is stopped and failed after this long, so a hung stage cannot hold a run forever. */
    jobTimeoutMs: 30 * 60 * 1_000,
    /** How long a stage that was told to stop may take to return before the worker gives up on it. */
    stageExitGraceMs: 15_000,
    /** The placeholder stage that stands in until each real stage is built. */
    noopStage: Object.freeze({ ticks: 3, tickMs: 300 }),
  }),
  dashboard: Object.freeze({
    /** How often the pipeline page asks for status while a run is in progress. */
    statusPollMs: 2_000,
    /** How often a run's page looks again while none of its jobs is busy: a job can be added to an ended run. */
    idleRunPollMs: 10_000,
    runHistoryLimit: 10,
    /** Rows the Products page shows at once; the filters narrow the rest. */
    productListLimit: 500,
    /** Pairs the Matches page shows at once; deciding a pair takes it off the review lists. */
    matchListLimit: 50,
    /** Matches listed in a product's detail. */
    productMatchLimit: 20,
    /** Price observations shown in a product's detail. */
    productHistoryLimit: 10,
    /** Row problems shown per imported sheet on a run's page; the count of the rest is stated. */
    importIssueLimit: 200,
    /** Rows on one page of the Compare table. */
    comparisonPageSize: 50,
    /** Rows on one page of the Recommendations table. */
    recommendationPageSize: 50,
    /** Rows one CSV export of recommendations may hold. A longer list is refused, never cut short without a word. */
    exportMaxRows: 20_000,
    /** The ends of the Compare page's price index gauge, in basis points: 100 (parity) sits in the middle. */
    priceIndexScaleBps: Object.freeze({ min: 8_000, max: 12_000 }),
    /** The Compare page's spread of gaps: bins this wide, from this far below parity to as far above, open beyond. */
    gapHistogram: Object.freeze({ widthBps: 500, limitBps: 3_000 }),
    /** Words of a Products search that are read; each must be found in the product. Past this, a word adds nothing. */
    maxSearchWords: 8,
  }),
})

export type Defaults = typeof DEFAULTS
