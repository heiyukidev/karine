import { describe, expect, it } from 'vitest'
import { deviceDatabase, READ_DURING_SETUP } from '../deviceDatabase'

type Db = { id: number }

/** Fake opens whose setup finishes only when the test says so. */
const fakeIo = (opts: { setUpFails?: boolean } = {}) => {
  const open = new Set<Db>()
  let next = 0
  let setUps = 0
  const pendingSetUps: Array<() => void> = []
  const connect = (): Db => {
    const db = { id: next++ }
    open.add(db)
    return db
  }
  return {
    open,
    setUps: () => setUps,
    finishSetUps: () => {
      for (const finish of pendingSetUps.splice(0)) finish()
    },
    io: {
      openAsync: async () => connect(),
      openSync: connect,
      setUp: () =>
        new Promise<void>((resolve, reject) => {
          setUps++
          pendingSetUps.push(() => (opts.setUpFails ? reject(new Error('setup failed')) : resolve()))
        }),
      close: async (db: Db) => {
        open.delete(db)
      },
    },
  }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('deviceDatabase', () => {
  it('reads through the prepared connection', async () => {
    const fake = fakeIo()
    const database = deviceDatabase(fake.io)
    const prepared = database.prepare()
    await settle()
    fake.finishSetUps()
    await prepared
    expect([...fake.open]).toEqual([database.get()])
  })

  it('shares one setup between calls made at once', async () => {
    const fake = fakeIo()
    const database = deviceDatabase(fake.io)
    const both = Promise.all([database.prepare(), database.prepare()])
    await settle()
    fake.finishSetUps()
    await both
    expect(fake.open.size).toBe(1)
    expect(fake.setUps()).toBe(1)
  })

  it('refuses a read while setup runs instead of opening a second connection', async () => {
    const fake = fakeIo()
    const database = deviceDatabase(fake.io)
    const prepared = database.prepare()
    expect(() => database.get()).toThrow(READ_DURING_SETUP)
    await settle()
    expect(() => database.get()).toThrow(READ_DURING_SETUP)
    fake.finishSetUps()
    await prepared
    expect([...fake.open]).toEqual([database.get()])
  })

  it('opens nothing more when setup starts after a read', async () => {
    const fake = fakeIo()
    const database = deviceDatabase(fake.io)
    const read = database.get()
    await database.prepare()
    expect([...fake.open]).toEqual([read])
    expect(fake.setUps()).toBe(0)
  })

  it('closes what a failed setup opened, then reads through one sync open', async () => {
    const fake = fakeIo({ setUpFails: true })
    const database = deviceDatabase(fake.io)
    const prepared = database.prepare()
    await settle()
    fake.finishSetUps()
    await expect(prepared).rejects.toThrow('setup failed')
    expect(fake.open.size).toBe(0)
    const read = database.get()
    expect([...fake.open]).toEqual([read])
  })

  it('runs setup again after a failure', async () => {
    const fake = fakeIo({ setUpFails: true })
    const database = deviceDatabase(fake.io)
    const first = database.prepare()
    await settle()
    fake.finishSetUps()
    await expect(first).rejects.toThrow('setup failed')
    const second = database.prepare()
    await settle()
    fake.finishSetUps()
    await expect(second).rejects.toThrow('setup failed')
    expect(fake.setUps()).toBe(2)
    expect(fake.open.size).toBe(0)
  })
})
