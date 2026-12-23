import { describe, expect, it, vi } from 'vitest'
import { fetchDeployedBuild, isNewBuild } from './appUpdate'

const reply = (status: number, body: unknown) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch

describe('isNewBuild', () => {
  it('is an update only when the deployed build differs from the running one', () => {
    expect(isNewBuild('build_1', 'build_2')).toBe(true)
    expect(isNewBuild('build_1', 'build_1')).toBe(false)
  })

  it('is no update when the deployed build is unknown, as offline', () => {
    expect(isNewBuild('build_1', undefined)).toBe(false)
    expect(isNewBuild('', 'build_2')).toBe(false)
  })
})

describe('fetchDeployedBuild', () => {
  it('reads the deployed build without any cache', async () => {
    const fetchFn = reply(200, { build: 'build_2' })

    expect(await fetchDeployedBuild('/version.json', fetchFn)).toBe('build_2')
    expect(fetchFn).toHaveBeenCalledWith('/version.json', { cache: 'no-store' })
  })

  it('has no answer offline, on a missing file, or on an unreadable reply', async () => {
    const offline = vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    }) as unknown as typeof fetch

    expect(await fetchDeployedBuild('/version.json', offline)).toBeUndefined()
    expect(await fetchDeployedBuild('/version.json', reply(404, {}))).toBeUndefined()
    expect(await fetchDeployedBuild('/version.json', reply(200, { build: 3 }))).toBeUndefined()
    expect(await fetchDeployedBuild('/version.json', reply(200, null))).toBeUndefined()
  })
})
