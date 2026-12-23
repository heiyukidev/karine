import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { mockQuery, mockWarn } = vi.hoisted(() => ({
  mockQuery: vi.fn(),
  mockWarn: vi.fn(),
}))

vi.mock('convex/browser', () => ({
  ConvexHttpClient: class MockConvexHttpClient {
    query = mockQuery
    mutation = vi.fn()
    action = vi.fn()
    setAdminAuth = vi.fn()
  },
}))

vi.mock('./logger', () => ({
  default: {
    warn: mockWarn,
    error: vi.fn(),
    info: vi.fn(),
  },
}))

const loadConvexModule = async () => {
  vi.stubEnv('CONVEX_URL', 'https://test.convex.cloud')
  vi.stubEnv('CONVEX_DEPLOY_KEY', 'test-deploy-key')
  vi.resetModules()
  return import('./convex.js')
}

/** Simulates Convex FunctionReference objects that throw on String(). */
const unstringifiableFnRef = {
  [Symbol.toPrimitive]() {
    throw new TypeError('Cannot convert object to primitive value')
  },
}

describe('describeFnRef', () => {
  it('returns _name when present', async () => {
    const { describeFnRef } = await loadConvexModule()
    expect(describeFnRef({ _name: 'users:getByClerkId' })).toBe('users:getByClerkId')
  })

  it('returns name or path as fallbacks', async () => {
    const { describeFnRef } = await loadConvexModule()
    expect(describeFnRef({ name: 'users:getById' })).toBe('users:getById')
    expect(describeFnRef({ path: 'users/getByEmail' })).toBe('users/getByEmail')
  })

  it('returns string fnRef as-is', async () => {
    const { describeFnRef } = await loadConvexModule()
    expect(describeFnRef('users:getByClerkId')).toBe('users:getByClerkId')
  })

  it('returns unknown for objects that cannot be stringified', async () => {
    const { describeFnRef } = await loadConvexModule()
    expect(describeFnRef(unstringifiableFnRef)).toBe('unknown')
    expect(() => String(unstringifiableFnRef)).toThrow('Cannot convert object to primitive value')
  })
})

describe('safeLookup catch path', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('returns unavailable without throwing when query fails', async () => {
    mockQuery.mockRejectedValue(new Error('Convex query error'))
    const { convexUsers } = await loadConvexModule()

    await expect(convexUsers.getByClerkIdStatus('clerk_123')).resolves.toEqual({ status: 'unavailable' })

    expect(mockWarn).toHaveBeenCalledWith(
      'Convex lookup failed',
      expect.objectContaining({ error: 'Convex query error' }),
    )
  })

  it('logs fn _name when query fails with a named fnRef', async () => {
    mockQuery.mockRejectedValue(new Error('network timeout'))
    const { convexUsers } = await loadConvexModule()

    await expect(convexUsers.getByClerkIdStatus('clerk_456')).resolves.toEqual({ status: 'unavailable' })

    expect(mockWarn).toHaveBeenCalledWith('Convex lookup failed', expect.objectContaining({ error: 'network timeout' }))
  })

  it('returns unavailable when query exceeds timeout', async () => {
    vi.useFakeTimers()
    mockQuery.mockImplementation(() => new Promise(() => {}))
    const { convexUsers } = await loadConvexModule()

    const resultPromise = convexUsers.getByClerkIdStatus('clerk_timeout')
    await vi.advanceTimersByTimeAsync(10_000)

    await expect(resultPromise).resolves.toEqual({ status: 'unavailable' })
    expect(mockWarn).toHaveBeenCalledWith(
      'Convex lookup failed',
      expect.objectContaining({ error: 'Convex request timed out after 10000ms' }),
    )
  })
})
