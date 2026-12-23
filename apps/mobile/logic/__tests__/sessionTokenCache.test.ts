import { describe, expect, it } from 'vitest'
import { createSessionTokenCache, type TokenStore } from '../sessionTokenCache'

const memoryStore = (initial: Record<string, string> = {}): TokenStore & { data: Record<string, string> } => {
  const data = { ...initial }
  return {
    data,
    get: async (key) => data[key] ?? null,
    set: async (key, value) => {
      data[key] = value
    },
    remove: async (key) => {
      delete data[key]
    },
  }
}

describe('createSessionTokenCache', () => {
  it('saves only to the encrypted store', async () => {
    const encrypted = memoryStore()
    const plain = memoryStore({ __clerk_client_jwt: 'old' })
    const cache = createSessionTokenCache(encrypted, plain)

    await cache.saveToken('__clerk_client_jwt', 'jwt')

    expect(encrypted.data).toEqual({ __clerk_client_jwt: 'jwt' })
    expect(plain.data).toEqual({})
  })

  it('moves a token left by an older build into the encrypted store', async () => {
    const encrypted = memoryStore()
    const plain = memoryStore({ __clerk_client_jwt: 'legacy' })
    const cache = createSessionTokenCache(encrypted, plain)

    expect(await cache.getToken('__clerk_client_jwt')).toBe('legacy')
    expect(encrypted.data).toEqual({ __clerk_client_jwt: 'legacy' })
    expect(plain.data).toEqual({})
  })

  it('prefers the encrypted copy', async () => {
    const cache = createSessionTokenCache(
      memoryStore({ __clerk_client_jwt: 'secure' }),
      memoryStore({ __clerk_client_jwt: 'stale' }),
    )

    expect(await cache.getToken('__clerk_client_jwt')).toBe('secure')
  })

  it('returns null when neither store has the token', async () => {
    const cache = createSessionTokenCache(memoryStore(), memoryStore())

    expect(await cache.getToken('__clerk_client_jwt')).toBeNull()
  })

  it('clears both stores', async () => {
    const encrypted = memoryStore({ k: 'a' })
    const plain = memoryStore({ k: 'b' })
    await createSessionTokenCache(encrypted, plain).clearToken('k')

    expect(encrypted.data).toEqual({})
    expect(plain.data).toEqual({})
  })
})
