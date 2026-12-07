import { describe, expect, it } from 'vitest'
import { EnvError, loadEnv } from './env'

describe('loadEnv', () => {
  it('applies defaults when nothing is set', () => {
    const env = loadEnv({})
    expect(env).toEqual({
      databasePath: 'data/pricing.db',
      dataDir: 'data',
      llmModel: 'claude-opus-5-5',
      llmRunCapUsd: 5,
      anthropicApiKey: undefined,
      serpApiKey: undefined,
      serpApiMonthlyCallBudget: 250,
      acquireReplayDelayMs: 0,
      lowesImportSource: 'folder',
      selfRetailer: 'fleetfarm',
      simulationSeed: 20261124,
    })
  })

  it('reads whose prices are ours, and refuses a retailer it does not know', () => {
    expect(loadEnv({ SELF_RETAILER: 'lowes' }).selfRetailer).toBe('lowes')
    expect(loadEnv({ SELF_RETAILER: ' ' }).selfRetailer).toBe('fleetfarm')
    expect(() => loadEnv({ SELF_RETAILER: 'walmart' })).toThrow(EnvError)
  })

  it('reads a Home Depot store to pin only with its zip code, and only as digits', () => {
    expect(loadEnv({ HOMEDEPOT_STORE_ID: '6891', HOMEDEPOT_STORE_ZIP: '10451' }).homeDepotStore).toEqual({ id: '6891', zip: '10451' })
    expect(loadEnv({ HOMEDEPOT_STORE_ID: '', HOMEDEPOT_STORE_ZIP: '' }).homeDepotStore).toBeUndefined()
    for (const values of [{ HOMEDEPOT_STORE_ID: '6891' }, { HOMEDEPOT_STORE_ZIP: '10451' }, { HOMEDEPOT_STORE_ID: 'x1', HOMEDEPOT_STORE_ZIP: '10451' }, { HOMEDEPOT_STORE_ID: '6891', HOMEDEPOT_STORE_ZIP: '1045' }]) {
      expect(() => loadEnv(values), JSON.stringify(values)).toThrow(EnvError)
    }
  })

  it('reads how long a saved response takes to arrive, and refuses a wait that is not sensible', () => {
    expect(loadEnv({ ACQUIRE_REPLAY_DELAY_MS: '1500' }).acquireReplayDelayMs).toBe(1_500)
    expect(loadEnv({ ACQUIRE_REPLAY_DELAY_MS: '' }).acquireReplayDelayMs).toBe(0)
    for (const value of ['-1', '1.5', 'soon', '60001']) {
      expect(() => loadEnv({ ACQUIRE_REPLAY_DELAY_MS: value }), value).toThrow(EnvError)
    }
  })

  it('reads and coerces every variable', () => {
    const env = loadEnv({
      DATABASE_PATH: '/tmp/x.db',
      DATA_DIR: '/tmp/data',
      LLM_MODEL: 'claude-haiku-5-5',
      LLM_RUN_CAP_USD: '2.5',
      ANTHROPIC_API_KEY: 'test-anthropic',
      SERPAPI_KEY: 'test-serpapi',
      SERPAPI_MONTHLY_CALL_BUDGET: '1000',
      SIMULATION_SEED: '7',
    })
    expect(env.databasePath).toBe('/tmp/x.db')
    expect(env.llmModel).toBe('claude-haiku-5-5')
    expect(env.llmRunCapUsd).toBe(2.5)
    expect(env.anthropicApiKey).toBe('test-anthropic')
    expect(env.serpApiKey).toBe('test-serpapi')
    expect(env.serpApiMonthlyCallBudget).toBe(1000)
    expect(env.simulationSeed).toBe(7)
  })

  it('treats blank optional keys as unset', () => {
    const env = loadEnv({ ANTHROPIC_API_KEY: '', SERPAPI_KEY: '   ' })
    expect(env.anthropicApiKey).toBeUndefined()
    expect(env.serpApiKey).toBeUndefined()
  })

  it('returns a frozen object', () => {
    expect(Object.isFrozen(loadEnv({}))).toBe(true)
  })

  it('names every bad variable without echoing its value', () => {
    const attempt = () =>
      loadEnv({ LLM_RUN_CAP_USD: 'secret-looking-value', SERPAPI_MONTHLY_CALL_BUDGET: '-3', SIMULATION_SEED: '1.5' })
    expect(attempt).toThrow(EnvError)
    try {
      attempt()
    } catch (error) {
      const envError = error as EnvError
      expect([...envError.variables].sort()).toEqual([
        'LLM_RUN_CAP_USD',
        'SERPAPI_MONTHLY_CALL_BUDGET',
        'SIMULATION_SEED',
      ])
      expect(envError.message).not.toContain('secret-looking-value')
    }
  })

  it('rejects an LLM model outside the allowed list', () => {
    expect(() => loadEnv({ LLM_MODEL: 'some-other-model' })).toThrow(EnvError)
  })

  it('reads the Lowe\'s store number as text and where price sheets come from', () => {
    expect(loadEnv({})).toMatchObject({ lowesStoreNumber: undefined, lowesImportSource: 'folder' })
    expect(loadEnv({ LOWES_STORE_NUMBER: ' 0432 ', LOWES_IMPORT_SOURCE: 'simulated' })).toMatchObject({
      lowesStoreNumber: '0432',
      lowesImportSource: 'simulated',
    })
    expect(loadEnv({ LOWES_STORE_NUMBER: '  ', LOWES_IMPORT_SOURCE: ' ' })).toMatchObject({ lowesStoreNumber: undefined, lowesImportSource: 'folder' })
  })

  it.each([
    ['LOWES_STORE_NUMBER', 'SIM-0000'],
    ['LOWES_STORE_NUMBER', '12 34'],
    ['LOWES_STORE_NUMBER', '1234567'],
    ['LOWES_IMPORT_SOURCE', 'anywhere'],
  ])('rejects %s=%s', (name, value) => {
    expect(() => loadEnv({ [name]: value })).toThrow(new EnvError([name]))
  })
})
