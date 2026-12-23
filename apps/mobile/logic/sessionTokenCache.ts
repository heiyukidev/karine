export type TokenStore = {
  get: (key: string) => Promise<string | null>
  set: (key: string, value: string) => Promise<void>
  remove: (key: string) => Promise<void>
}

export type SessionTokenCache = {
  getToken: (key: string) => Promise<string | null>
  saveToken: (key: string, value: string) => Promise<void>
  clearToken: (key: string) => Promise<void>
}

/**
 * Clerk's session token cache, kept in the encrypted store. Builds before this one wrote the token
 * to the plain store, so a read that misses the encrypted store moves any plain copy across and
 * deletes it, which keeps those users signed in.
 */
export const createSessionTokenCache = (encrypted: TokenStore, legacyPlain: TokenStore): SessionTokenCache => ({
  async getToken(key) {
    const stored = await encrypted.get(key)
    if (stored !== null) return stored
    const legacy = await legacyPlain.get(key)
    if (legacy === null) return null
    await encrypted.set(key, legacy)
    await legacyPlain.remove(key)
    return legacy
  },
  async saveToken(key, value) {
    await encrypted.set(key, value)
    await legacyPlain.remove(key)
  },
  async clearToken(key) {
    await encrypted.remove(key)
    await legacyPlain.remove(key)
  },
})
