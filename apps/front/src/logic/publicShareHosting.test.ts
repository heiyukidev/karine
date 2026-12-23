import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import type { Server } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { map } from 'lodash'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp } from '../../server/createApp.mjs'

const INDEX = '<!doctype html><title>Karine</title>\n'
const ASSET = 'console.log(1)\n'

describe('public share hosting', () => {
  let server: Server
  let base: string
  let root: string

  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'karine-front-'))
    await writeFile(path.join(root, 'index.html'), INDEX)
    await writeFile(path.join(root, 'asset.js'), ASSET)
    const app = createApp({ staticRoot: root })
    server = app.listen(0)
    await once(server, 'listening')
    const address = server.address()
    if (address === null || typeof address === 'string') {
      throw new Error('expected a tcp port')
    }
    base = `http://127.0.0.1:${address.port}`
  })

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()))
    })
    await rm(root, { recursive: true, force: true })
  })

  it('sends noindex on public Task and List links for GET and HEAD', async () => {
    await Promise.all(
      map(['/p/abc', '/l/abc', '/P/abc', '/L/abc'], async (sharePath) => {
        const get = await fetch(`${base}${sharePath}`)
        expect(get.status).toBe(200)
        expect(get.headers.get('x-robots-tag')).toBe('noindex, nofollow')
        expect(await get.text()).toBe(INDEX)

        const head = await fetch(`${base}${sharePath}`, { method: 'HEAD' })
        expect(head.status).toBe(200)
        expect(head.headers.get('x-robots-tag')).toBe('noindex, nofollow')
        expect(await head.text()).toBe('')
      }),
    )
  })

  it('answers HEAD on other client routes without noindex', async () => {
    const head = await fetch(`${base}/org/abc/home`, { method: 'HEAD' })
    expect(head.status).toBe(200)
    expect(head.headers.get('x-robots-tag')).toBeNull()
    expect(head.headers.get('content-type')).toContain('text/html')
  })

  it('does not mark ordinary routes noindex', async () => {
    const login = await fetch(`${base}/login`)
    expect(login.status).toBe(200)
    expect(login.headers.get('x-robots-tag')).toBeNull()
  })

  // Vitest's interop hides CommonJS named-export errors that crash `node index.js` on Railway.
  it('loads in plain Node', () => {
    const serverModule = path.resolve(__dirname, '../../server/createApp.mjs')
    expect(() => execFileSync(process.execPath, ['-e', `import(${JSON.stringify(serverModule)})`])).not.toThrow()
  })

  it('serves a real file for HEAD instead of the SPA shell', async () => {
    const head = await fetch(`${base}/asset.js`, { method: 'HEAD' })
    expect(head.status).toBe(200)
    expect(head.headers.get('x-robots-tag')).toBeNull()
    expect(head.headers.get('content-type')).toContain('javascript')
  })
})
